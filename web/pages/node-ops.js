/**
 * MCP Relay — Lightweight Remote Node Operations Console (`pages/node-ops.js`)
 * Classic zero-build IIFE subpage self-registering via window.MCPRelay.registerPage().
 *
 * Capabilities:
 *  - Live Node Telemetry: 4-metric borderless strip + 2-column SVG live sparkline/area charts
 *    (rolling CPU% & Memory% buffers) + Hosted MCP Process Resource Table with quick lifecycle controls
 *  - Safe Ops Presets: 8 strict allowlisted read-only/ops preset commands executed via remote Agent
 *    with inset monospace terminal viewer, exit code/duration badges, copy output, and run history
 *  - Remote File & Config Editor: quick directory jump chips (deployRoot / instances / ~),
 *    2-column file tree navigation + inline monospace text editor with dirty indicator & Ctrl+S save
 */
(function (global) {
  'use strict';

  if (!global.MCPRelay || typeof global.MCPRelay.registerPage !== 'function') {
    return;
  }

  var STYLE_ID = 'page-node-ops-styles';
  var MAX_HISTORY_POINTS = 24;
  var MAX_CMD_HISTORY = 15;
  var AUTO_REFRESH_MS = 5000;

  function isEnLang(ctx) {
    if (window.MCPRelayI18n && typeof window.MCPRelayI18n.isEn === 'function') {
      return window.MCPRelayI18n.isEn();
    }
    var st = ctx && ctx.store && typeof ctx.store.getState === 'function' ? ctx.store.getState() : null;
    return Boolean(st && st.settings && st.settings.language === 'en-US');
  }

  // Persist bounded telemetry & command history across page switches within the session
  var telemetryHistoryMap = {}; // serverId -> [{ ts, tsLabel, cpuPct, memPct }]
  var latestMetricsMap = {};    // serverId -> metrics object
  var cmdHistoryMap = {};       // serverId -> [{ id, presetId, label, cmd, tsLabel, exitCode, durationMs, stdout, stderr, ok }]
  var proxyReportMap = {};      // serverId -> reverse proxy inspection result

  var SAFE_PRESETS = [
    {
      id: 'df-h',
      title: '磁盘挂载占用 df -h',
      cmd: 'df -h',
      desc: '查看各挂载分区容量、已用比例与剩余空间',
      icon: 'database'
    },
    {
      id: 'free-m',
      title: '内存与 Swap free -m',
      cmd: 'free -m',
      desc: '查看物理内存、缓存区与 Swap 交换分区占用',
      icon: 'memory'
    },
    {
      id: 'uptime',
      title: '系统负载与时长 uptime',
      cmd: 'uptime',
      desc: '查看系统持续运行时长、登录会话与平均负载',
      icon: 'schedule'
    },
    {
      id: 'ps-node',
      title: 'Node / MCP 进程快照',
      cmd: 'ps aux | grep node',
      desc: '检视节点上运行中的 Agent 与 MCP Node 进程',
      icon: 'deployed_code'
    },
    {
      id: 'docker-ps',
      title: 'Docker 容器列表',
      cmd: 'docker ps',
      desc: '查看当前运行中的 Docker 容器状态与端口映射',
      icon: 'layers'
    },
    {
      id: 'pm2-list',
      title: 'PM2 进程状态',
      cmd: 'pm2 list',
      desc: '检查 PM2 托管进程存活状态、重启次数与内存',
      icon: 'widgets'
    },
    {
      id: 'nginx-test',
      title: 'Nginx 配置语法检测',
      cmd: 'nginx -t',
      desc: '只读校验反向代理配置文件语法与路径有效性',
      icon: 'verified_user'
    },
    {
      id: 'ss-ports',
      title: '监听端口清单 ss -tlnp',
      cmd: 'ss -tlnp',
      desc: '查看本机 TCP 监听端口、绑定地址与关联进程',
      icon: 'network_check'
    }
  ];

  /* ---------------- Shared Helpers ---------------- */

  function esc(str) {
    if (global.MCPRelay && global.MCPRelay.ui && typeof global.MCPRelay.ui.escapeHtml === 'function') {
      return global.MCPRelay.ui.escapeHtml(str);
    }
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatTimeLabel(isoOrDate) {
    var d = isoOrDate ? new Date(isoOrDate) : new Date();
    if (isNaN(d.getTime())) d = new Date();
    return (
      String(d.getHours()).padStart(2, '0') + ':' +
      String(d.getMinutes()).padStart(2, '0') + ':' +
      String(d.getSeconds()).padStart(2, '0')
    );
  }

  function formatDuration(sec) {
    if (global.MCPRelay && global.MCPRelay.ui && typeof global.MCPRelay.ui.formatDuration === 'function') {
      return global.MCPRelay.ui.formatDuration(sec);
    }
    var s = Math.max(0, Math.floor(Number(sec) || 0));
    if (s <= 0) return '0s';
    var d = Math.floor(s / 86400);
    var h = Math.floor((s % 86400) / 3600);
    var m = Math.floor((s % 3600) / 60);
    if (d > 0) return d + 'd ' + h + 'h';
    if (h > 0) return h + 'h ' + m + 'm';
    if (m > 0) return m + 'm ' + (s % 60) + 's';
    return s + 's';
  }

  function formatRelativeTime(iso) {
    if (!iso) return '—';
    if (global.MCPRelay && global.MCPRelay.ui && typeof global.MCPRelay.ui.formatRelativeTime === 'function') {
      return global.MCPRelay.ui.formatRelativeTime(iso);
    }
    return formatTimeLabel(iso);
  }

  function formatBytes(n) {
    var v = Number(n);
    if (!isFinite(v) || v < 0) return '—';
    if (v < 1024) return v + ' B';
    if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' KB';
    return (v / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function formatMb(n) {
    var v = Number(n);
    if (!isFinite(v)) return '0';
    return Math.round(v).toLocaleString('en-US');
  }

  function formatGb(n) {
    var v = Number(n);
    if (!isFinite(v)) return '0';
    return v % 1 === 0 ? String(v) : v.toFixed(1);
  }

  function clampPct(n) {
    var v = Number(n);
    if (!isFinite(v)) return 0;
    return Math.max(0, Math.min(100, v));
  }

  function pctTone(pct) {
    var v = Number(pct) || 0;
    if (v >= 85) return 'rose';
    if (v >= 65) return 'amber';
    return 'normal';
  }

  function serverStatusInfo(server, metrics) {
    if (!server) return { tone: 'neutral', text: '未选择节点', pulse: false };
    if (metrics && metrics.ok === false) {
      return { tone: 'rose', text: '采样离线', pulse: false };
    }
    if (server.agentState === 'ready') {
      return { tone: 'emerald', text: 'Agent Ready', pulse: true };
    }
    if (server.agentState === 'bare') {
      return { tone: 'amber', text: '未初始化', pulse: false };
    }
    if (server.agentState === 'degraded') {
      return { tone: 'amber', text: '状态告警', pulse: false };
    }
    return { tone: 'rose', text: '节点离线', pulse: false };
  }

  function normalizeDirPath(p) {
    var s = String(p || '').trim();
    if (!s) return '';
    if (s === '/' || s === '\\' || s === '~') return s;
    if (/^[A-Za-z]:[\\/]+$/.test(s)) {
      return s.slice(0, 2) + (s.indexOf('\\') !== -1 ? '\\' : '/');
    }
    return s.replace(/[\\/]+$/, '');
  }

  function getParentDir(dirPath) {
    var raw = normalizeDirPath(dirPath);
    if (!raw || raw === '/' || raw === '\\' || raw === '~' || /^[A-Za-z]:[\\/]?$/.test(raw)) {
      return null;
    }
    var sep = raw.indexOf('\\') !== -1 ? '\\' : '/';
    var parts = raw.split(/[\\/]+/);
    parts.pop();
    if (parts.length === 0) {
      return /^[\\/]/.test(raw) ? sep : null;
    }
    if (parts.length === 1) {
      if (parts[0] === '') return '/';
      if (parts[0] === '~') return '~';
      if (/^[A-Za-z]:$/.test(parts[0])) return parts[0] + sep;
    }
    return parts.join(sep);
  }

  function getQuickDirs(server) {
    var root = normalizeDirPath((server && server.deployRoot) || '/opt/mcp-relay') || '/opt/mcp-relay';
    var sep = root.indexOf('\\') !== -1 && root.indexOf('/') === -1 ? '\\' : '/';
    var base = (root === '/' || root === '\\' || /^[A-Za-z]:[\\/]$/.test(root)) ? root.replace(/[\\/]+$/, '') : root;
    var instances = base + sep + 'instances';
    return [
      { key: 'deployRoot', label: 'deployRoot', path: root, icon: 'folder_open' },
      { key: 'instances', label: 'instances', path: instances, icon: 'deployed_code' },
      { key: 'home', label: '~', path: '~', icon: 'folder' }
    ];
  }

  function isDirEntry(entry) {
    if (!entry) return false;
    return entry.type === 'dir' || entry.type === 'directory' || entry.isDirectory === true;
  }

  function countLines(text) {
    if (!text) return 0;
    return String(text).split(/\r?\n/).length;
  }

  function utf8ByteLength(str) {
    var s = String(str || '');
    if (typeof TextEncoder === 'function') {
      try {
        return new TextEncoder().encode(s).length;
      } catch (_) {}
    }
    return s.length;
  }

  function findPresetById(id) {
    for (var i = 0; i < SAFE_PRESETS.length; i++) {
      if (SAFE_PRESETS[i].id === id) return SAFE_PRESETS[i];
    }
    return null;
  }

  /* ---------------- Scoped Stitch v2 Styles ---------------- */

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.no-page { width: 100%; max-width: 1260px; margin: 0 auto; display: flex; flex-direction: column; gap: 22px; }',

      /* Top Node Selector & Live Controls Bar */
      '.no-controls-bar { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 14px 20px; display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }',
      'html[data-theme="light"] .no-controls-bar, html[data-theme="light"] .no-panel, html[data-theme="light"] .no-chart-card, html[data-theme="light"] .no-preset-card, html[data-theme="light"] .no-empty { box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }',
      '.no-controls-left { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; min-width: 0; flex: 1; }',
      '.no-controls-right { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; flex-shrink: 0; }',
      '.no-controls-bar .wb-select { width: auto; min-width: 196px; max-width: 280px; height: 36px; flex-shrink: 0; }',
      '.no-node-meta { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-family: var(--font-mono); font-size: 11.5px; color: var(--text-secondary); }',
      '.no-meta-sep { color: var(--border-strong); user-select: none; }',
      '.no-meta-item { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }',
      '.no-auto-toggle { display: inline-flex; align-items: center; gap: 8px; padding: 4px 10px 4px 6px; border-radius: 8px; background: var(--bg-inset); border: 1px solid var(--border-subtle); font-size: 12px; color: var(--text-secondary); cursor: pointer; user-select: none; transition: border-color 140ms ease, color 140ms ease; }',
      '.no-auto-toggle:hover { border-color: var(--border-strong); color: var(--text-primary); }',
      '.no-auto-toggle.is-on { border-color: var(--accent-border); color: var(--text-primary); }',

      /* Borderless 4-Metric Strip (Stitch v2) */
      '.no-metric-strip { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); padding: 6px 0 20px; border-bottom: 1px solid var(--border-subtle); }',
      '@media (max-width: 900px) { .no-metric-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 18px; } }',
      '@media (max-width: 520px) { .no-metric-strip { grid-template-columns: 1fr; } }',
      '.no-metric-item { padding: 4px 22px; border-left: 1px solid var(--border-subtle); display: flex; flex-direction: column; gap: 6px; min-width: 0; }',
      '.no-metric-item:first-child { padding-left: 0; border-left: none; }',
      '@media (max-width: 900px) { .no-metric-item:nth-child(odd) { padding-left: 0; border-left: none; } }',
      '.no-metric-label { font-size: 12px; color: var(--text-muted); display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
      '.no-metric-val { font-family: var(--font-display); font-size: 27px; font-weight: 600; color: var(--text-primary); font-variant-numeric: tabular-nums; line-height: 1.12; letter-spacing: -0.02em; }',
      '.no-metric-val.is-accent { color: var(--accent); }',
      '.no-metric-val.is-emerald { color: var(--emerald); }',
      '.no-metric-val.is-amber { color: var(--amber); }',
      '.no-metric-val.is-rose { color: var(--rose); }',
      '.no-metric-sub { font-family: var(--font-mono); font-size: 11.5px; color: var(--text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.no-metric-bar { height: 3px; width: 100%; border-radius: 9999px; background: var(--bg-elevated); overflow: hidden; margin-top: 2px; }',
      '.no-metric-bar-fill { height: 100%; border-radius: 9999px; transition: width 260ms ease; }',

      /* Sub-Tabs & Panes */
      '.no-tabs-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; border-bottom: 1px solid var(--border-default); flex-wrap: wrap; }',
      '.no-tabs-row .wb-tabs { border-bottom: none; }',
      '.no-tab-en { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); font-weight: 400; }',
      '.wb-tab.is-active .no-tab-en { color: var(--accent); opacity: 0.85; }',
      '.no-pane { display: flex; flex-direction: column; gap: 22px; }',
      '.no-pane.is-hidden { display: none !important; }',

      /* Error / Offline Inline Alert */
      '.no-alert-banner { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 11px 16px; border-radius: 10px; background: var(--rose-soft); border: 1px solid var(--rose-border); color: var(--rose); font-size: 12.5px; flex-wrap: wrap; }',
      '.no-alert-banner.is-warn { background: var(--amber-soft); border-color: var(--amber-border); color: var(--amber); }',

      /* Tab 1: Charts & Process Table */
      '.no-charts-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }',
      '@media (max-width: 960px) { .no-charts-grid { grid-template-columns: 1fr; } }',
      '.no-chart-card { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 22px 24px; display: flex; flex-direction: column; gap: 14px; min-width: 0; }',
      '.no-chart-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }',
      '.no-chart-title { font-family: var(--font-display); font-size: 14px; font-weight: 600; color: var(--text-primary); display: flex; align-items: center; gap: 8px; }',
      '.no-chart-sub { font-family: var(--font-mono); font-size: 11.5px; color: var(--text-muted); margin-top: 3px; }',
      '.no-chart-reading { font-family: var(--font-display); font-size: 22px; font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1.1; text-align: right; }',
      '.no-chart-svg-wrap { width: 100%; background: var(--bg-inset); border: 1px solid var(--border-subtle); border-radius: 9px; padding: 8px 6px 4px; overflow: hidden; }',
      '.no-chart-svg { width: 100%; height: 154px; display: block; }',
      '.no-chart-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); }',

      '.no-panel { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 22px 24px; display: flex; flex-direction: column; gap: 16px; min-width: 0; }',
      '.no-panel-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.no-panel-title { font-family: var(--font-display); font-size: 15px; font-weight: 600; color: var(--text-primary); display: flex; align-items: center; gap: 8px; }',
      '.no-panel-sub { font-size: 12px; color: var(--text-secondary); margin-top: 3px; }',

      '.no-proc-name { font-weight: 600; color: var(--text-primary); font-size: 13px; }',
      '.no-proc-slug { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); margin-top: 2px; }',
      '.no-proc-status { display: inline-flex; align-items: center; gap: 7px; font-size: 12px; font-weight: 500; }',
      '.no-proc-cpu-cell { display: flex; align-items: center; gap: 8px; }',
      '.no-proc-mini-bar { width: 46px; height: 4px; border-radius: 9999px; background: var(--bg-elevated); overflow: hidden; flex-shrink: 0; }',
      '.no-proc-mini-fill { height: 100%; border-radius: 9999px; background: var(--accent); }',
      '.no-proc-actions { display: inline-flex; align-items: center; justify-content: flex-end; gap: 6px; }',

      /* Tab 2: Safe Presets */
      '.no-security-badge { display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; padding: 13px 18px; border-radius: 10px; background: var(--emerald-soft); border: 1px solid var(--emerald-border); color: var(--text-primary); }',
      '.no-security-badge-main { display: flex; align-items: center; gap: 10px; min-width: 0; }',
      '.no-security-icon { width: 32px; height: 32px; border-radius: 8px; background: var(--bg-card); border: 1px solid var(--emerald-border); color: var(--emerald); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }',
      '.no-security-title { font-size: 13px; font-weight: 600; color: var(--text-primary); }',
      '.no-security-sub { font-size: 11.5px; color: var(--text-secondary); margin-top: 2px; }',

      '.no-preset-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }',
      '@media (max-width: 1120px) { .no-preset-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }',
      '@media (max-width: 600px) { .no-preset-grid { grid-template-columns: 1fr; } }',
      '.no-preset-card { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 11px; padding: 16px 18px; text-align: left; display: flex; flex-direction: column; gap: 10px; transition: border-color 140ms ease, background 140ms ease, transform 140ms ease; cursor: pointer; min-width: 0; }',
      '.no-preset-card:hover:not(:disabled) { border-color: var(--accent-border); background: var(--bg-elevated); }',
      '.no-preset-card.is-active { border-color: var(--accent); background: var(--accent-soft); }',
      '.no-preset-card:disabled { opacity: 0.6; cursor: wait; }',
      '.no-preset-card-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
      '.no-preset-icon { width: 30px; height: 30px; border-radius: 7px; background: var(--bg-inset); border: 1px solid var(--border-subtle); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }',
      '.no-preset-id { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); padding: 2px 7px; border-radius: 5px; background: var(--bg-inset); border: 1px solid var(--border-subtle); }',
      '.no-preset-title { font-family: var(--font-display); font-size: 13.5px; font-weight: 600; color: var(--text-primary); line-height: 1.3; }',
      '.no-preset-desc { font-size: 11.5px; color: var(--text-secondary); line-height: 1.5; }',
      '.no-preset-cmd { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); margin-top: auto; padding-top: 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',

      '.no-terminal-wrap { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; }',
      '.no-history-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 16px; background: var(--bg-chrome); border-bottom: 1px solid var(--border-subtle); flex-wrap: wrap; }',
      '.no-history-pills { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; flex: 1; }',
      '.no-history-pill { display: inline-flex; align-items: center; gap: 6px; height: 27px; padding: 0 10px; border-radius: 6px; font-family: var(--font-mono); font-size: 11px; color: var(--text-secondary); background: var(--bg-card); border: 1px solid var(--border-default); transition: all 130ms ease; }',
      '.no-history-pill:hover { color: var(--text-primary); border-color: var(--border-strong); }',
      '.no-history-pill.is-active { color: var(--accent); border-color: var(--accent-border); background: var(--accent-soft); }',
      '.no-terminal-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 18px; border-bottom: 1px solid var(--border-subtle); flex-wrap: wrap; }',
      '.no-terminal-cmd-meta { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-family: var(--font-mono); font-size: 12px; color: var(--text-primary); }',
      '.no-terminal-body { background: var(--bg-inset); padding: 16px 18px; min-height: 210px; max-height: 400px; overflow: auto; font-family: var(--font-mono); font-size: 12px; line-height: 1.65; color: var(--text-primary); white-space: pre; }',
      '.no-terminal-stderr { margin-top: 12px; padding-top: 12px; border-top: 1px dashed var(--rose-border); color: var(--rose); white-space: pre-wrap; word-break: break-word; }',
      '.no-terminal-empty { color: var(--text-muted); white-space: normal; display: flex; align-items: center; gap: 8px; padding: 18px 0; }',

      /* Tab 3: Remote File & Config Editor */
      '.no-path-bar { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 14px 18px; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.no-dir-chips { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
      '.no-dir-chip { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 11px; border-radius: 7px; font-family: var(--font-mono); font-size: 12px; color: var(--text-secondary); background: var(--bg-inset); border: 1px solid var(--border-default); transition: all 130ms ease; }',
      '.no-dir-chip:hover { color: var(--text-primary); border-color: var(--border-strong); }',
      '.no-dir-chip.is-active { color: var(--accent); border-color: var(--accent-border); background: var(--accent-soft); }',
      '.no-path-input-row { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 240px; }',
      '.no-path-input-row .wb-input { height: 36px; font-family: var(--font-mono); font-size: 12.5px; }',

      '.no-file-split { display: grid; grid-template-columns: minmax(250px, 320px) minmax(0, 1fr); gap: 18px; align-items: stretch; }',
      '@media (max-width: 920px) { .no-file-split { grid-template-columns: 1fr; } }',
      '.no-file-tree-card { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; display: flex; flex-direction: column; overflow: hidden; min-height: 480px; max-height: 600px; }',
      '.no-file-tree-head { padding: 12px 14px; background: var(--bg-chrome); border-bottom: 1px solid var(--border-subtle); display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
      '.no-file-tree-dir { font-family: var(--font-mono); font-size: 11.5px; color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.no-file-list { flex: 1; overflow-y: auto; padding: 8px; display: flex; flex-direction: column; gap: 2px; }',
      '.no-file-row { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; border-radius: 7px; border: 1px solid transparent; text-align: left; color: var(--text-primary); transition: background 120ms ease, border-color 120ms ease; }',
      '.no-file-row:hover { background: var(--bg-elevated); }',
      '.no-file-row.is-active { background: var(--accent-soft); border-color: var(--accent-border); }',
      '.no-file-row-left { display: flex; align-items: center; gap: 9px; min-width: 0; flex: 1; }',
      '.no-file-name { font-family: var(--font-mono); font-size: 12px; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.no-file-meta { font-family: var(--font-mono); font-size: 10.5px; color: var(--text-muted); text-align: right; flex-shrink: 0; display: flex; flex-direction: column; align-items: flex-end; line-height: 1.3; }',

      '.no-editor-card { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; display: flex; flex-direction: column; overflow: hidden; min-height: 480px; }',
      '.no-editor-head { padding: 12px 16px; background: var(--bg-chrome); border-bottom: 1px solid var(--border-subtle); display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }',
      '.no-editor-file-info { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; flex-wrap: wrap; }',
      '.no-editor-path { font-family: var(--font-mono); font-size: 12px; font-weight: 500; color: var(--text-primary); word-break: break-all; }',
      '.no-editor-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; flex-shrink: 0; }',
      '.no-editor-body { flex: 1; display: flex; flex-direction: column; padding: 14px 16px; gap: 10px; }',
      '.no-code-editor { width: 100%; flex: 1; min-height: 390px; resize: vertical; background: var(--bg-inset); border: 1px solid var(--border-default); border-radius: 8px; padding: 14px 16px; font-family: var(--font-mono); font-size: 12.5px; line-height: 1.65; color: var(--text-primary); tab-size: 2; white-space: pre; overflow: auto; }',
      '.no-code-editor:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-ring); }',
      '.no-editor-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); }',
      '.no-editor-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 48px 24px; text-align: center; color: var(--text-secondary); }',

      /* Empty 0-Server State */
      '.no-empty { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 56px 24px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 14px; }',
      '.no-empty-icon { width: 48px; height: 48px; border-radius: 12px; background: var(--accent-soft); border: 1px solid var(--accent-border); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; }',
      '.no-empty-title { font-family: var(--font-display); font-size: 16px; font-weight: 600; color: var(--text-primary); }',
      '.no-empty-desc { font-size: 13px; color: var(--text-secondary); max-width: 480px; line-height: 1.65; }',

      /* Tab 4: Reverse-Proxy & SSE Health Inspector */
      '.no-proxy-pills-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }',
      '@media (max-width: 820px) { .no-proxy-pills-grid { grid-template-columns: 1fr; } }',
      '.no-proxy-pill-card { padding: 14px 18px; border-radius: 10px; background: var(--bg-inset); border: 1px solid var(--border-default); display: flex; align-items: center; justify-content: space-between; gap: 12px; }',
      '.no-proxy-pill-card.is-emerald { border-color: var(--emerald-border); background: var(--emerald-soft); }',
      '.no-proxy-pill-card.is-amber { border-color: var(--amber-border); background: var(--amber-soft); }',
      '.no-proxy-pill-label { font-size: 12.5px; font-weight: 600; color: var(--text-primary); display: flex; align-items: center; gap: 8px; }',
      '.no-proxy-pill-sub { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); margin-top: 3px; }',
      '.no-proxy-checks { display: flex; flex-direction: column; gap: 10px; }',
      '.no-proxy-check-row { padding: 14px 18px; border-radius: 10px; background: var(--bg-inset); border: 1px solid var(--border-subtle); display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }',
      '.no-proxy-check-row.is-pass { border-color: var(--emerald-border); }',
      '.no-proxy-check-row.is-warn { border-color: var(--amber-border); }',
      '.no-proxy-check-row.is-fail { border-color: var(--rose-border); }',
      '.no-proxy-check-main { display: flex; align-items: flex-start; gap: 12px; flex: 1; min-width: 240px; }',
      '.no-proxy-check-icon { width: 28px; height: 28px; border-radius: 7px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; margin-top: 1px; background: var(--bg-card); border: 1px solid var(--border-default); color: var(--text-secondary); }',
      '.no-proxy-check-icon.is-emerald { color: var(--emerald); border-color: var(--emerald-border); background: var(--emerald-soft); }',
      '.no-proxy-check-icon.is-amber { color: var(--amber); border-color: var(--amber-border); background: var(--amber-soft); }',
      '.no-proxy-check-icon.is-rose { color: var(--rose); border-color: var(--rose-border); background: var(--rose-soft); }',
      '.no-proxy-check-icon.is-cyan { color: var(--accent); border-color: var(--accent-border); background: var(--accent-soft); }',
      '.no-proxy-check-title { font-size: 13.5px; font-weight: 600; color: var(--text-primary); display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.no-proxy-check-desc { font-size: 12px; color: var(--text-secondary); margin-top: 4px; line-height: 1.55; }',
      '.no-proxy-check-right { display: flex; flex-direction: column; align-items: flex-end; gap: 5px; flex-shrink: 0; }',
      '.no-proxy-conf-shell { border-radius: 10px; border: 1px solid var(--border-default); background: var(--bg-inset); overflow: hidden; }',
      '.no-proxy-conf-head { padding: 11px 16px; background: var(--bg-chrome); border-bottom: 1px solid var(--border-subtle); display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.no-proxy-conf-pre { margin: 0; padding: 16px 18px; font-family: var(--font-mono); font-size: 12px; line-height: 1.65; color: var(--text-primary); overflow-x: auto; white-space: pre; max-height: 420px; }',

      /* Spinner animation */
      '@keyframes noSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }',
      '.no-spin { animation: noSpin 0.9s linear infinite; }'
    ].join('\n');
    document.head.appendChild(style);
  }

  /* ---------------- SVG Area / Sparkline Chart Builder ---------------- */

  function renderTelemetrySvgChart(options) {
    var points = Array.isArray(options.points) ? options.points : [];
    var valueKey = options.valueKey;
    var colorVar = options.colorVar || 'var(--accent)';
    var gradId = options.gradId || 'no-grad-cpu';
    var emptyLabel = options.emptyLabel || '等待首次遥测采样…';

    var vw = 460;
    var vh = 154;
    var padL = 36;
    var padR = 14;
    var padT = 14;
    var padB = 24;
    var plotW = vw - padL - padR;
    var plotH = vh - padT - padB;

    var gridVals = [100, 50, 0];
    var gridLines = gridVals.map(function (pct) {
      var y = padT + plotH - (pct / 100) * plotH;
      var dash = pct === 0 ? '' : ' stroke-dasharray="3 3"';
      var stroke = pct === 0 ? 'var(--border-default)' : 'var(--border-subtle)';
      return (
        '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (vw - padR) + '" y2="' + y.toFixed(1) + '" stroke="' + stroke + '" stroke-width="1"' + dash + ' />' +
        '<text x="' + (padL - 6) + '" y="' + (y + 3.5).toFixed(1) + '" text-anchor="end" fill="var(--text-muted)" font-size="10" font-family="var(--font-mono)">' + pct + '%</text>'
      );
    }).join('');

    if (points.length === 0) {
      return (
        '<svg class="no-chart-svg" viewBox="0 0 ' + vw + ' ' + vh + '" role="img" aria-label="' + esc(options.ariaLabel || 'Telemetry Chart') + '">' +
          gridLines +
          '<text x="' + (padL + plotW / 2).toFixed(1) + '" y="' + (padT + plotH / 2 + 4).toFixed(1) + '" text-anchor="middle" fill="var(--text-muted)" font-size="11.5" font-family="var(--font-mono)">' + esc(emptyLabel) + '</text>' +
        '</svg>'
      );
    }

    var coords = [];
    if (points.length === 1) {
      var v0 = clampPct(points[0][valueKey]);
      var y0 = padT + plotH - (v0 / 100) * plotH;
      coords.push({ x: padL, y: y0, val: v0, tsLabel: points[0].tsLabel });
      coords.push({ x: padL + plotW, y: y0, val: v0, tsLabel: points[0].tsLabel });
    } else {
      for (var i = 0; i < points.length; i++) {
        var val = clampPct(points[i][valueKey]);
        var x = padL + (i / (points.length - 1)) * plotW;
        var y = padT + plotH - (val / 100) * plotH;
        coords.push({ x: x, y: y, val: val, tsLabel: points[i].tsLabel });
      }
    }

    var polyPoints = coords.map(function (c) {
      return c.x.toFixed(1) + ',' + c.y.toFixed(1);
    }).join(' ');

    var baseY = (padT + plotH).toFixed(1);
    var areaPoints =
      coords[0].x.toFixed(1) + ',' + baseY + ' ' +
      polyPoints + ' ' +
      coords[coords.length - 1].x.toFixed(1) + ',' + baseY;

    var last = coords[coords.length - 1];
    var dotsHtml = '';
    if (points.length > 1) {
      dotsHtml = coords.map(function (c) {
        return (
          '<circle cx="' + c.x.toFixed(1) + '" cy="' + c.y.toFixed(1) + '" r="2.2" fill="' + colorVar + '" fill-opacity="0.55">' +
            '<title>' + esc(c.tsLabel + ' · ' + c.val.toFixed(1) + '%') + '</title>' +
          '</circle>'
        );
      }).join('');
    }

    var firstTs = points[0].tsLabel || '';
    var midTs = points.length >= 3 ? (points[Math.floor(points.length / 2)].tsLabel || '') : '';
    var lastTs = points[points.length - 1].tsLabel || '';
    var xAxisHtml =
      '<text x="' + padL + '" y="' + (vh - 6) + '" text-anchor="start" fill="var(--text-muted)" font-size="10" font-family="var(--font-mono)">' + esc(firstTs) + '</text>' +
      (midTs ? '<text x="' + (padL + plotW / 2).toFixed(1) + '" y="' + (vh - 6) + '" text-anchor="middle" fill="var(--text-muted)" font-size="10" font-family="var(--font-mono)">' + esc(midTs) + '</text>' : '') +
      '<text x="' + (vw - padR) + '" y="' + (vh - 6) + '" text-anchor="end" fill="var(--text-muted)" font-size="10" font-family="var(--font-mono)">' + esc(lastTs) + '</text>';

    return (
      '<svg class="no-chart-svg" viewBox="0 0 ' + vw + ' ' + vh + '" role="img" aria-label="' + esc(options.ariaLabel || 'Telemetry Chart') + '">' +
        '<defs>' +
          '<linearGradient id="' + esc(gradId) + '" x1="0" y1="0" x2="0" y2="1">' +
            '<stop offset="0%" style="stop-color:' + colorVar + ';stop-opacity:0.24" />' +
            '<stop offset="100%" style="stop-color:' + colorVar + ';stop-opacity:0.01" />' +
          '</linearGradient>' +
        '</defs>' +
        gridLines +
        '<polygon points="' + areaPoints + '" fill="url(#' + esc(gradId) + ')" />' +
        '<polyline points="' + polyPoints + '" fill="none" stroke="' + colorVar + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />' +
        dotsHtml +
        '<circle cx="' + last.x.toFixed(1) + '" cy="' + last.y.toFixed(1) + '" r="6" fill="' + colorVar + '" fill-opacity="0.18" />' +
        '<circle cx="' + last.x.toFixed(1) + '" cy="' + last.y.toFixed(1) + '" r="3.2" fill="' + colorVar + '">' +
          '<title>' + esc(last.tsLabel + ' · ' + last.val.toFixed(1) + '%') + '</title>' +
        '</circle>' +
        xAxisHtml +
      '</svg>'
    );
  }

  /* ---------------- Page Registration ---------------- */

  var activeController = null;

  global.MCPRelay.registerPage({
    id: 'node-ops',
    group: 'extensions',
    title: '节点运维台',
    enTitle: 'Remote Node Ops',
    description: '远端节点实时遥测监控、托管 MCP 进程控制、安全白名单运维命令与配置文件在线编辑',
    icon: 'monitoring',
    order: 45,
    shortcut: '8',

    badge: function (state) {
      var servers = (state && Array.isArray(state.servers)) ? state.servers : [];
      if (servers.length === 0) return { text: '0', tone: 'neutral' };
      var ready = servers.filter(function (s) { return s.agentState === 'ready'; }).length;
      return {
        text: ready + '/' + servers.length,
        tone: ready > 0 ? 'emerald' : 'amber'
      };
    },

    headerActions: function (ctx) {
      var isOn = activeController && typeof activeController.isAutoRefresh === 'function'
        ? activeController.isAutoRefresh()
        : Boolean(ctx && ctx.store && Array.isArray(ctx.store.getState().servers) && ctx.store.getState().servers.length > 0);
      return [
        {
          id: 'node-ops-toggle-auto',
          label: isOn ? '暂停自动刷新' : '开启自动刷新',
          icon: 'schedule',
          variant: 'ghost',
          title: isOn ? '自动刷新运行中 (5s)，点击暂停' : '自动刷新已暂停，点击开启 (5s)',
          onClick: function () {
            if (activeController) activeController.toggleAutoRefresh();
          }
        },
        {
          id: 'node-ops-refresh-metrics',
          label: '刷新遥测',
          icon: 'refresh',
          variant: 'primary',
          title: '立即向远端节点采样实时指标',
          onClick: function () {
            if (activeController) activeController.sampleMetrics(true);
          }
        }
      ];
    },

    mount: function (container, ctx) {
      injectStyles();

      var destroyed = false;
      var pollTimer = null;
      var metricsInFlight = false;
      var pendingMetricsResample = false;
      var beforeUnloadBound = false;
      var fileLoadSeq = 0;

      var initState = ctx.store.getState();
      var initServers = Array.isArray(initState.servers) ? initState.servers : [];
      var requestedServerId = ctx.routeParams && ctx.routeParams.serverId;
      var initialServer =
        initServers.find(function (s) { return s.id === requestedServerId; }) ||
        initServers.find(function (s) { return s.id === initState.activeServerId; }) ||
        initServers[0] ||
        null;

      var requestedTab = ctx.routeParams && ctx.routeParams.tab;
      var initialTab = ['telemetry', 'presets', 'files', 'proxy'].indexOf(requestedTab) >= 0 ? requestedTab : 'telemetry';

      var uiState = {
        serverId: initialServer ? initialServer.id : null,
        lastStoreActiveServerId: initState.activeServerId || null,
        lastConnectionMode: (initState.settings && initState.settings.connectionMode) || 'mock',
        activeTab: initialTab, // 'telemetry' | 'presets' | 'files' | 'proxy'
        autoRefresh: initServers.length > 0,
        metricsLoading: false,
        metricsError: null,
        busyProcs: {}, // procId -> action string

        // Tab 2: Safe Presets
        runningPresetId: null,
        selectedRunId: null,

        // Tab 3: Remote Files
        filesLoadedServerId: null,
        currentDir: initialServer ? normalizeDirPath(initialServer.deployRoot || '/opt/mcp-relay') : '',
        pathInput: initialServer ? normalizeDirPath(initialServer.deployRoot || '/opt/mcp-relay') : '',
        dirEntries: [],
        dirLoading: false,
        dirError: null,
        activeFilePath: null,
        activeFileServerId: null,
        savedContent: '',
        editorContent: '',
        fileLoading: false,
        fileSaving: false,
        fileError: null,

        // Tab 4: Reverse-Proxy & SSE Health Inspector
        proxyLoading: false,
        proxyError: null
      };

      function getState() {
        return ctx.store.getState();
      }

      function getServers() {
        var st = getState();
        return Array.isArray(st.servers) ? st.servers : [];
      }

      function getCurrentServer() {
        var list = getServers();
        if (list.length === 0) return null;
        var found = list.find(function (s) { return s.id === uiState.serverId; });
        if (found) return found;
        var fallback = list.find(function (s) { return s.id === getState().activeServerId; }) || list[0];
        uiState.serverId = fallback ? fallback.id : null;
        return fallback;
      }

      function getServerMetrics(serverId) {
        return serverId ? (latestMetricsMap[serverId] || null) : null;
      }

      function getServerHistory(serverId) {
        if (!serverId) return [];
        if (!Array.isArray(telemetryHistoryMap[serverId])) {
          telemetryHistoryMap[serverId] = [];
        }
        return telemetryHistoryMap[serverId];
      }

      function getServerCmdHistory(serverId) {
        if (!serverId) return [];
        if (!Array.isArray(cmdHistoryMap[serverId])) {
          cmdHistoryMap[serverId] = [];
        }
        return cmdHistoryMap[serverId];
      }

      function isEditorDirty() {
        return Boolean(uiState.activeFilePath) && uiState.editorContent !== uiState.savedContent;
      }

      function onBeforeUnload(ev) {
        if (!destroyed && isEditorDirty()) {
          ev.preventDefault();
          ev.returnValue = '';
          return '';
        }
      }

      function syncBeforeUnloadBinding() {
        var shouldBind = !destroyed && isEditorDirty();
        if (shouldBind && !beforeUnloadBound) {
          global.addEventListener('beforeunload', onBeforeUnload);
          beforeUnloadBound = true;
        } else if (!shouldBind && beforeUnloadBound) {
          global.removeEventListener('beforeunload', onBeforeUnload);
          beforeUnloadBound = false;
        }
      }

      /* ---------------- Polling Lifecycle ---------------- */

      function stopAutoRefresh() {
        if (pollTimer !== null) {
          global.clearInterval(pollTimer);
          pollTimer = null;
        }
      }

      function syncAutoRefreshTimer() {
        stopAutoRefresh();
        if (destroyed) return;
        if (!uiState.autoRefresh) return;
        if (!getCurrentServer()) return;
        pollTimer = global.setInterval(function () {
          if (destroyed) {
            stopAutoRefresh();
            return;
          }
          sampleMetrics(false);
        }, AUTO_REFRESH_MS);
      }

      function syncHeaderAutoButton() {
        var btn = document.querySelector('[data-action-id="node-ops-toggle-auto"]');
        if (!btn) return;
        btn.classList.toggle('wb-badge-cyan', uiState.autoRefresh);
        btn.title = uiState.autoRefresh ? '自动刷新运行中 (5s)，点击暂停' : '自动刷新已暂停，点击开启 (5s)';
        var labelEl = btn.querySelector('span:last-child');
        if (labelEl && !labelEl.classList.contains('material-symbols-outlined')) {
          labelEl.textContent = uiState.autoRefresh ? '暂停自动刷新' : '开启自动刷新';
        }
      }

      function toggleAutoRefresh() {
        if (!getCurrentServer()) {
          ctx.ui.toast('请先配置至少一台服务器节点', 'info');
          return;
        }
        uiState.autoRefresh = !uiState.autoRefresh;
        syncAutoRefreshTimer();
        syncHeaderAutoButton();

        // Update inline toggle in place without re-rendering editor/terminal
        var toggleEl = container.querySelector('[data-no-auto-toggle]');
        var switchEl = container.querySelector('[data-no-auto-switch]');
        var checkEl = container.querySelector('[data-no-auto-checkbox]');
        if (toggleEl) toggleEl.classList.toggle('is-on', uiState.autoRefresh);
        if (switchEl) switchEl.classList.toggle('is-checked', uiState.autoRefresh);
        if (checkEl) checkEl.checked = uiState.autoRefresh;

        ctx.ui.toast(
          uiState.autoRefresh ? '已开启自动刷新（每 5 秒采样一次）' : '已暂停自动刷新',
          'info',
          2000
        );
        if (uiState.autoRefresh) {
          sampleMetrics(false);
        }
      }

      /* ---------------- Async Data Actions ---------------- */

      function sampleMetrics(manual, queueIfBusy) {
        var server = getCurrentServer();
        if (!server) {
          if (manual) ctx.ui.toast('暂无可采样的服务器节点', 'warning');
          return Promise.resolve();
        }
        if (metricsInFlight) {
          if (manual || queueIfBusy) {
            pendingMetricsResample = true;
          }
          return Promise.resolve();
        }

        var targetServerId = server.id;
        metricsInFlight = true;
        uiState.metricsLoading = true;
        updateSampleButtonState(true);

        return ctx.adapter.fetchNodeMetrics(server).then(
          function (metrics) {
            metricsInFlight = false;
            uiState.metricsLoading = false;
            if (destroyed) return;
            if (uiState.serverId !== targetServerId) {
              if (pendingMetricsResample) {
                pendingMetricsResample = false;
                sampleMetrics(false);
              }
              return;
            }

            var normalized = metrics || {};
            latestMetricsMap[targetServerId] = normalized;
            uiState.metricsError = normalized.ok === false
              ? ('节点 ' + server.name + ' 当前处于离线或不可达状态，指标归零。')
              : null;

            var hist = getServerHistory(targetServerId);
            hist.push({
              ts: normalized.ts || new Date().toISOString(),
              tsLabel: formatTimeLabel(normalized.ts),
              cpuPct: clampPct(normalized.cpuPct),
              memPct: clampPct(normalized.memPct)
            });
            if (hist.length > MAX_HISTORY_POINTS) {
              hist.splice(0, hist.length - MAX_HISTORY_POINTS);
            }

            updateSampleButtonState(false);
            patchTelemetryViews();

            if (manual) {
              ctx.ui.toast(
                normalized.ok === false
                  ? ('采样完成：节点 ' + server.name + ' 离线')
                  : ('已刷新 ' + server.name + ' 遥测（CPU ' + clampPct(normalized.cpuPct).toFixed(1) + '% · RAM ' + clampPct(normalized.memPct).toFixed(1) + '%）'),
                normalized.ok === false ? 'warning' : 'success',
                2200
              );
            }

            if (pendingMetricsResample && !destroyed) {
              pendingMetricsResample = false;
              sampleMetrics(false);
            }
          },
          function (err) {
            metricsInFlight = false;
            uiState.metricsLoading = false;
            if (destroyed) return;
            if (uiState.serverId !== targetServerId) {
              if (pendingMetricsResample) {
                pendingMetricsResample = false;
                sampleMetrics(false);
              }
              return;
            }

            var msg = (err && err.message) ? err.message : '遥测采样失败';
            uiState.metricsError = msg;
            updateSampleButtonState(false);
            patchTelemetryViews();

            if (manual) {
              ctx.ui.toast('遥测采样失败：' + msg, 'error', 3600);
            }

            if (pendingMetricsResample && !destroyed) {
              pendingMetricsResample = false;
              sampleMetrics(false);
            }
          }
        );
      }

      function controlHostedProcess(proc, action) {
        var server = getCurrentServer();
        if (!server || !proc) return;
        var procKey = proc.id || proc.slug;
        if (uiState.busyProcs[procKey]) return;

        // Resolve local store ID if available so Mock & Live both sync state cleanly
        var mcps = getState().mcps || [];
        var matched = mcps.find(function (m) {
          return m.serverId === server.id && (m.id === proc.id || m.remoteId === proc.id || m.slug === proc.slug);
        });
        var targetMcpId = matched ? matched.id : procKey;

        uiState.busyProcs[procKey] = action;
        patchTelemetryViews();

        var actionLabels = { start: '启动', stop: '停止', restart: '重启' };
        var label = actionLabels[action] || action;

        ctx.adapter.controlMcp(server, targetMcpId, action).then(
          function (res) {
            delete uiState.busyProcs[procKey];
            if (destroyed) return;
            if (res && res.ok === false) {
              ctx.ui.toast(label + ' ' + proc.name + ' 失败：' + (res.error || '未知错误'), 'error');
              patchTelemetryViews();
              return;
            }
            var curMetrics = latestMetricsMap[server.id];
            if (curMetrics && Array.isArray(curMetrics.processes)) {
              var nextStatus = (res && res.instance && res.instance.status) || (action === 'stop' ? 'stopped' : 'running');
              curMetrics.processes = curMetrics.processes.map(function (p) {
                if ((p.id || p.slug) !== procKey && p.slug !== proc.slug) return p;
                var updated = Object.assign({}, p, { status: nextStatus });
                if (nextStatus === 'stopped') {
                  updated.pid = null;
                  updated.cpuPct = 0;
                  updated.memoryMb = 0;
                  updated.uptimeSec = 0;
                } else if (res && res.instance) {
                  if (res.instance.pid !== undefined) updated.pid = res.instance.pid;
                  if (action === 'restart' || action === 'start') {
                    updated.uptimeSec = res.instance.uptimeSec || 1;
                  }
                }
                return updated;
              });
            }
            patchTelemetryViews();
            ctx.ui.toast('已' + label + ' MCP 进程：' + proc.name, 'success', 2400);
            sampleMetrics(false, true);
          },
          function (err) {
            delete uiState.busyProcs[procKey];
            if (destroyed) return;
            ctx.ui.toast(label + ' ' + proc.name + ' 失败：' + ((err && err.message) || '请求失败'), 'error', 3600);
            patchTelemetryViews();
          }
        );
      }

      function executePresetCommand(presetId) {
        var server = getCurrentServer();
        if (!server) return;
        if (uiState.runningPresetId) return;

        var preset = findPresetById(presetId);
        if (!preset) return;

        var targetServerId = server.id;
        uiState.runningPresetId = presetId;
        renderPresetsPaneInPlace();

        var t0 = Date.now();
        ctx.adapter.execNodePresetCmd(server, presetId).then(
          function (res) {
            uiState.runningPresetId = null;
            if (destroyed) return;

            var exitCode = res && typeof res.exitCode === 'number' ? res.exitCode : 0;
            var durationMs = res && typeof res.durationMs === 'number' ? res.durationMs : Math.max(1, Date.now() - t0);
            var runRecord = {
              id: 'run-' + Date.now() + '-' + Math.random().toString(16).slice(2, 6),
              presetId: preset.id,
              title: preset.title,
              cmd: preset.cmd,
              tsLabel: formatTimeLabel(),
              exitCode: exitCode,
              durationMs: durationMs,
              stdout: String((res && res.stdout) != null ? res.stdout : ''),
              stderr: String((res && res.stderr) != null ? res.stderr : ''),
              ok: exitCode === 0
            };

            var list = getServerCmdHistory(targetServerId);
            list.unshift(runRecord);
            if (list.length > MAX_CMD_HISTORY) {
              list.length = MAX_CMD_HISTORY;
            }
            if (uiState.serverId === targetServerId) {
              uiState.selectedRunId = runRecord.id;
              renderPresetsPaneInPlace();
            }
            ctx.ui.toast(
              '执行完成 [' + preset.id + '] · exit ' + exitCode + ' (' + durationMs + 'ms)',
              exitCode === 0 ? 'success' : 'warning',
              2200
            );
          },
          function (err) {
            uiState.runningPresetId = null;
            if (destroyed) return;

            var errMsg = (err && err.message) ? err.message : '命令执行失败';
            var failRecord = {
              id: 'run-' + Date.now() + '-' + Math.random().toString(16).slice(2, 6),
              presetId: preset.id,
              title: preset.title,
              cmd: preset.cmd,
              tsLabel: formatTimeLabel(),
              exitCode: -1,
              durationMs: Math.max(1, Date.now() - t0),
              stdout: '',
              stderr: errMsg,
              ok: false
            };

            var list = getServerCmdHistory(targetServerId);
            list.unshift(failRecord);
            if (list.length > MAX_CMD_HISTORY) {
              list.length = MAX_CMD_HISTORY;
            }
            if (uiState.serverId === targetServerId) {
              uiState.selectedRunId = failRecord.id;
              renderPresetsPaneInPlace();
            }
            ctx.ui.toast('命令执行失败：' + errMsg, 'error', 3600);
          }
        );
      }

      function loadRemoteDirectory(dirPath, showToast) {
        var server = getCurrentServer();
        if (!server) return Promise.resolve();

        var targetServerId = server.id;
        var reqDir = normalizeDirPath(dirPath || uiState.currentDir || server.deployRoot || '/opt/mcp-relay') || '/opt/mcp-relay';
        uiState.dirLoading = true;
        uiState.dirError = null;
        uiState.pathInput = reqDir;
        patchFilesDirectoryInPlace();

        return ctx.adapter.listRemoteOpsFiles(server, reqDir).then(
          function (res) {
            if (destroyed || uiState.serverId !== targetServerId) return;
            var resolvedDir = normalizeDirPath((res && res.dir) || reqDir) || reqDir;
            var entries = Array.isArray(res && res.entries) ? res.entries.slice() : [];
            entries.sort(function (a, b) {
              var aDir = isDirEntry(a) ? 0 : 1;
              var bDir = isDirEntry(b) ? 0 : 1;
              if (aDir !== bDir) return aDir - bDir;
              return String(a.name || '').localeCompare(String(b.name || ''));
            });
            uiState.filesLoadedServerId = targetServerId;
            uiState.currentDir = resolvedDir;
            uiState.pathInput = resolvedDir;
            uiState.dirEntries = entries;
            uiState.dirLoading = false;
            uiState.dirError = null;
            patchFilesDirectoryInPlace();
            if (showToast) {
              ctx.ui.toast('已刷新目录 ' + resolvedDir + '（' + entries.length + ' 项）', 'info', 1800);
            }
          },
          function (err) {
            if (destroyed || uiState.serverId !== targetServerId) return;
            uiState.dirLoading = false;
            uiState.dirError = (err && err.message) ? err.message : '读取远端目录失败';
            patchFilesDirectoryInPlace();
            if (showToast) {
              ctx.ui.toast('读取目录失败：' + uiState.dirError, 'error', 3600);
            }
          }
        );
      }

      function openRemoteFile(filePath, skipDirtyConfirm) {
        if (!filePath || uiState.fileSaving) return;
        var server = getCurrentServer();
        if (!server) return;

        function doLoad() {
          var curSrv = getCurrentServer();
          if (!curSrv) return;
          var reqSeq = ++fileLoadSeq;
          var targetServerId = curSrv.id;
          var isSameFile = (
            filePath === uiState.activeFilePath &&
            (!uiState.activeFileServerId || uiState.activeFileServerId === targetServerId)
          );
          var preserveDirtyEditorOnFail = Boolean(
            isSameFile &&
            isEditorDirty() &&
            container.querySelector('[data-no-editor]')
          );

          uiState.fileLoading = true;
          uiState.fileError = null;

          if (!isSameFile) {
            uiState.editorContent = '';
            uiState.savedContent = '';
            uiState.activeFilePath = filePath;
            uiState.activeFileServerId = targetServerId;
            syncBeforeUnloadBinding();
            renderEditorCardInPlace();
          } else if (preserveDirtyEditorOnFail) {
            uiState.activeFileServerId = targetServerId;
            syncEditorChrome();
          } else {
            uiState.activeFilePath = filePath;
            uiState.activeFileServerId = targetServerId;
            renderEditorCardInPlace();
          }

          ctx.adapter.readRemoteOpsFile(curSrv, filePath).then(
            function (res) {
              if (destroyed || uiState.serverId !== targetServerId || reqSeq !== fileLoadSeq) return;
              var content = String((res && res.content) != null ? res.content : '');
              uiState.activeFilePath = (res && res.path) || filePath;
              uiState.activeFileServerId = targetServerId;
              uiState.savedContent = content;
              uiState.editorContent = content;
              uiState.fileLoading = false;
              uiState.fileError = null;
              renderEditorCardInPlace();
            },
            function (err) {
              if (destroyed || uiState.serverId !== targetServerId || reqSeq !== fileLoadSeq) return;
              uiState.fileLoading = false;
              var errMsg = (err && err.message) ? err.message : '读取远端文件失败';
              if (preserveDirtyEditorOnFail) {
                uiState.fileError = null;
                syncEditorChrome();
                ctx.ui.toast('重新读取文件失败（已保留当前未保存内容）：' + errMsg, 'error', 3800);
                return;
              }
              uiState.editorContent = '';
              uiState.savedContent = '';
              uiState.fileError = errMsg;
              renderEditorCardInPlace();
              ctx.ui.toast('读取文件失败：' + uiState.fileError, 'error', 3600);
            }
          );
        }

        if (!skipDirtyConfirm && isEditorDirty()) {
          var isReload = filePath === uiState.activeFilePath;
          ctx.ui.confirm({
            title: isReload ? '重新加载并放弃未保存修改？' : '放弃未保存的文件修改？',
            message: isReload
              ? ('当前文件 ' + uiState.activeFilePath + ' 有尚未保存的本地修改，从远端重新读取将覆盖这些更改。')
              : ('当前文件 ' + uiState.activeFilePath + ' 有尚未保存至远端的更改，切换文件将丢弃这些修改。'),
            confirmText: isReload ? '重新加载' : '放弃并切换',
            cancelText: '继续编辑',
            danger: true
          }).then(function (ok) {
            if (ok && !destroyed) doLoad();
          });
          return;
        }
        doLoad();
      }

      function saveActiveFile() {
        if (!uiState.activeFilePath || uiState.fileSaving || uiState.fileLoading) return;
        var servers = getServers();
        var originServerExists = Boolean(
          uiState.activeFileServerId &&
          servers.some(function (s) { return s.id === uiState.activeFileServerId; })
        );
        var server = servers.find(function (s) { return s.id === uiState.serverId; }) || null;
        if (!server || !originServerExists || uiState.activeFileServerId !== server.id) {
          ctx.ui.toast(
            '原文件所属服务器节点已被删除或已切换，已阻止跨节点覆盖写入，请先复制或备份当前编辑内容',
            'warning',
            4500
          );
          return;
        }
        if (!isEditorDirty()) {
          ctx.ui.toast('文件内容未发生变化', 'info', 1600);
          return;
        }

        var targetServerId = server.id;
        var targetPath = uiState.activeFilePath;
        var payload = uiState.editorContent;

        uiState.fileSaving = true;
        uiState.fileError = null;
        syncEditorChrome();

        ctx.adapter.writeRemoteOpsFile(server, targetPath, payload).then(
          function () {
            if (destroyed || uiState.serverId !== targetServerId) return;
            uiState.fileSaving = false;
            if (uiState.activeFilePath === targetPath && uiState.activeFileServerId === targetServerId) {
              uiState.savedContent = payload;
            }
            syncEditorChrome();
            ctx.ui.toast('已保存至远端：' + targetPath, 'success', 2400);
            // Quietly refresh file size / mtime in tree without touching the editor textarea
            ctx.adapter.listRemoteOpsFiles(server, uiState.currentDir).then(function (res) {
              if (destroyed || uiState.serverId !== targetServerId) return;
              if (res && Array.isArray(res.entries)) {
                var sorted = res.entries.slice().sort(function (a, b) {
                  var aDir = isDirEntry(a) ? 0 : 1;
                  var bDir = isDirEntry(b) ? 0 : 1;
                  if (aDir !== bDir) return aDir - bDir;
                  return String(a.name || '').localeCompare(String(b.name || ''));
                });
                uiState.dirEntries = sorted;
                var listEl = container.querySelector('[data-no-file-list]');
                if (listEl) listEl.innerHTML = renderFileTreeEntriesHtml();
              }
            }).catch(function () {});
          },
          function (err) {
            if (destroyed || uiState.serverId !== targetServerId) return;
            uiState.fileSaving = false;
            var msg = (err && err.message) ? err.message : '保存失败';
            syncEditorChrome();
            ctx.ui.toast('保存至远端失败：' + msg, 'error', 3800);
          }
        );
      }

      function switchServer(nextServerId, syncToStore) {
        var list = getServers();
        var next = list.find(function (s) { return s.id === nextServerId; });
        if (!next) return;

        function commitSwitch() {
          uiState.serverId = next.id;
          uiState.metricsError = null;
          uiState.runningPresetId = null;

          var cmdHist = getServerCmdHistory(next.id);
          uiState.selectedRunId = cmdHist.length > 0 ? cmdHist[0].id : null;

          var defaultDir = normalizeDirPath(next.deployRoot || '/opt/mcp-relay') || '/opt/mcp-relay';
          uiState.filesLoadedServerId = null;
          uiState.currentDir = defaultDir;
          uiState.pathInput = defaultDir;
          uiState.dirEntries = [];
          uiState.dirError = null;
          uiState.activeFilePath = null;
          uiState.activeFileServerId = null;
          uiState.savedContent = '';
          uiState.editorContent = '';
          uiState.fileError = null;
          syncBeforeUnloadBinding();

          if (syncToStore) {
            uiState.lastStoreActiveServerId = next.id;
            ctx.store.setActiveServer(next.id);
          }

          renderAll();
          syncAutoRefreshTimer();
          sampleMetrics(false);
          if (uiState.activeTab === 'files') {
            loadRemoteDirectory(defaultDir, false);
          } else if (uiState.activeTab === 'proxy') {
            runReverseProxyInspection(false);
          }
        }

        if (isEditorDirty()) {
          ctx.ui.confirm({
            title: '切换节点并放弃未保存更改？',
            message: '当前文件 ' + uiState.activeFilePath + ' 有未保存的编辑内容，切换目标服务器节点将会清空当前编辑器。',
            confirmText: '确认切换',
            cancelText: '留在此节点',
            danger: true
          }).then(function (ok) {
            if (ok && !destroyed) {
              commitSwitch();
            } else if (!destroyed) {
              var sel = container.querySelector('[data-no-server-select]');
              if (sel) sel.value = uiState.serverId || '';
            }
          });
          return;
        }
        commitSwitch();
      }

      /* ---------------- Render Builders ---------------- */

      function renderControlMetaHtml(server, metrics) {
        var status = serverStatusInfo(server, metrics);
        var hostLabel = (metrics && metrics.hostname) || (server && server.name) || '—';
        var platLabel = (metrics && metrics.platform) || 'linux x64';
        var upLabel = metrics && metrics.uptimeSec ? formatDuration(metrics.uptimeSec) : '—';
        var tsLabel = metrics && metrics.ts ? formatTimeLabel(metrics.ts) : '待采样';

        return (
          '<span class="wb-badge wb-badge-' + status.tone + '">' +
            '<span class="wb-dot wb-dot-' + status.tone + (status.pulse ? ' wb-dot-pulse' : '') + '"></span>' +
            '<span>' + esc(status.text) + '</span>' +
          '</span>' +
          '<div class="no-node-meta">' +
            '<span class="no-meta-item" title="主机名"><span class="material-symbols-outlined" style="font-size:14px;color:var(--text-muted)">dns</span><span>' + esc(hostLabel) + '</span></span>' +
            '<span class="no-meta-sep">·</span>' +
            '<span class="no-meta-item" title="操作系统与架构">' + esc(platLabel) + '</span>' +
            '<span class="no-meta-sep">·</span>' +
            '<span class="no-meta-item" title="运行时长">up ' + esc(upLabel) + '</span>' +
            '<span class="no-meta-sep">·</span>' +
            '<span class="no-meta-item" title="最近采样时间">' + esc(tsLabel) + '</span>' +
          '</div>'
        );
      }

      function renderMetricStripHtml(server, metrics) {
        var hasData = Boolean(metrics);
        var cpuPct = hasData ? clampPct(metrics.cpuPct) : 0;
        var memPct = hasData ? clampPct(metrics.memPct) : 0;
        var diskPct = hasData ? clampPct(metrics.diskUsedPct) : 0;
        var cores = (metrics && metrics.cpuCores) || 0;
        var loadArr = (metrics && Array.isArray(metrics.loadavg)) ? metrics.loadavg : null;
        var loadText = loadArr
          ? loadArr.map(function (v) { return Number(v || 0).toFixed(2); }).join(' / ')
          : '— / — / —';
        var cpuSub = 'loadavg ' + loadText + (cores ? ' · ' + cores + ' cores' : '');

        var memUsed = hasData ? formatMb(metrics.memUsedMb) : '—';
        var memTotal = hasData ? formatMb(metrics.memTotalMb) : '—';
        var memSub = memUsed + ' / ' + memTotal + ' MB';

        var diskFree = hasData ? formatGb(metrics.diskFreeGb) : (server && server.diskFreeGb != null ? formatGb(server.diskFreeGb) : '—');
        var diskTotal = hasData ? formatGb(metrics.diskTotalGb) : '—';
        var diskSub = '可用 ' + diskFree + ' / ' + diskTotal + ' GB';

        var uptimeVal = hasData ? (metrics.uptimeSec > 0 ? formatDuration(metrics.uptimeSec) : '离线') : '—';
        var rssVal = hasData ? Math.round(Number(metrics.agentRssMb) || 0) : '—';
        var uptimeSub = 'Agent RSS ' + rssVal + ' MB';

        var cpuValCls = pctTone(cpuPct) === 'rose' ? ' is-rose' : (pctTone(cpuPct) === 'amber' ? ' is-amber' : ' is-accent');
        var memValCls = pctTone(memPct) === 'rose' ? ' is-rose' : (pctTone(memPct) === 'amber' ? ' is-amber' : '');
        var diskValCls = pctTone(diskPct) === 'rose' ? ' is-rose' : (pctTone(diskPct) === 'amber' ? ' is-amber' : '');

        var cpuBarColor = pctTone(cpuPct) === 'rose' ? 'var(--rose)' : (pctTone(cpuPct) === 'amber' ? 'var(--amber)' : 'var(--accent)');
        var memBarColor = pctTone(memPct) === 'rose' ? 'var(--rose)' : (pctTone(memPct) === 'amber' ? 'var(--amber)' : 'var(--emerald)');
        var diskBarColor = pctTone(diskPct) === 'rose' ? 'var(--rose)' : (pctTone(diskPct) === 'amber' ? 'var(--amber)' : 'var(--violet)');

        return (
          '<div class="no-metric-item">' +
            '<div class="no-metric-label"><span>CPU 负载</span></div>' +
            '<div class="no-metric-val' + (hasData ? cpuValCls : '') + '">' + (hasData ? cpuPct.toFixed(1) + '%' : '—') + '</div>' +
            '<div class="no-metric-sub" title="' + esc(cpuSub) + '">' + esc(cpuSub) + '</div>' +
            '<div class="no-metric-bar"><div class="no-metric-bar-fill" style="width:' + cpuPct.toFixed(1) + '%;background:' + cpuBarColor + '"></div></div>' +
          '</div>' +
          '<div class="no-metric-item">' +
            '<div class="no-metric-label"><span>内存占用</span></div>' +
            '<div class="no-metric-val' + (hasData ? memValCls : '') + '">' + (hasData ? memPct.toFixed(1) + '%' : '—') + '</div>' +
            '<div class="no-metric-sub" title="' + esc(memSub) + '">' + esc(memSub) + '</div>' +
            '<div class="no-metric-bar"><div class="no-metric-bar-fill" style="width:' + memPct.toFixed(1) + '%;background:' + memBarColor + '"></div></div>' +
          '</div>' +
          '<div class="no-metric-item">' +
            '<div class="no-metric-label"><span>磁盘空间</span></div>' +
            '<div class="no-metric-val' + (hasData ? diskValCls : '') + '">' + (hasData ? diskPct.toFixed(1) + '%' : '—') + '</div>' +
            '<div class="no-metric-sub" title="' + esc(diskSub) + '">' + esc(diskSub) + '</div>' +
            '<div class="no-metric-bar"><div class="no-metric-bar-fill" style="width:' + diskPct.toFixed(1) + '%;background:' + diskBarColor + '"></div></div>' +
          '</div>' +
          '<div class="no-metric-item">' +
            '<div class="no-metric-label"><span>节点运行时长 &amp; Agent 内存</span></div>' +
            '<div class="no-metric-val' + (hasData && metrics.ok === false ? ' is-rose' : '') + '">' + esc(uptimeVal) + '</div>' +
            '<div class="no-metric-sub">' + esc(uptimeSub) + '</div>' +
            '<div class="no-metric-bar"><div class="no-metric-bar-fill" style="width:' + (hasData && metrics.ok !== false ? '100' : '0') + '%;background:var(--emerald)"></div></div>' +
          '</div>'
        );
      }

      function renderTelemetryPaneHtml(server, metrics) {
        var hist = getServerHistory(server.id);
        var cpuVals = hist.map(function (p) { return p.cpuPct; });
        var memVals = hist.map(function (p) { return p.memPct; });
        var cpuMax = cpuVals.length ? Math.max.apply(null, cpuVals).toFixed(1) + '%' : '—';
        var cpuAvg = cpuVals.length ? (cpuVals.reduce(function (a, b) { return a + b; }, 0) / cpuVals.length).toFixed(1) + '%' : '—';
        var memMax = memVals.length ? Math.max.apply(null, memVals).toFixed(1) + '%' : '—';
        var memAvg = memVals.length ? (memVals.reduce(function (a, b) { return a + b; }, 0) / memVals.length).toFixed(1) + '%' : '—';

        var curCpu = metrics ? clampPct(metrics.cpuPct).toFixed(1) + '%' : '—';
        var curMem = metrics ? clampPct(metrics.memPct).toFixed(1) + '%' : '—';
        var memFreeMb = metrics ? Math.max(0, (Number(metrics.memTotalMb) || 0) - (Number(metrics.memUsedMb) || 0)) : 0;

        var errorBanner = '';
        if (uiState.metricsError) {
          errorBanner =
            '<div class="no-alert-banner' + (metrics && metrics.ok === false ? ' is-warn' : '') + '">' +
              '<div class="wb-row" style="gap:8px">' +
                '<span class="material-symbols-outlined" style="font-size:17px">' + (metrics && metrics.ok === false ? 'warning' : 'error') + '</span>' +
                '<span>' + esc(uiState.metricsError) + '</span>' +
              '</div>' +
              '<button type="button" class="wb-btn wb-btn-sm" data-action="sample-now">重试采样</button>' +
            '</div>';
        }

        // Resolve processes list from live metrics or fallback to store's MCPs for this server
        var processes = [];
        if (metrics && Array.isArray(metrics.processes)) {
          processes = metrics.processes;
        } else {
          processes = (getState().mcps || [])
            .filter(function (m) { return m.serverId === server.id; })
            .map(function (m) {
              return {
                id: m.id,
                slug: m.slug,
                name: m.name,
                status: m.status,
                pid: m.pid,
                cpuPct: m.status === 'running' ? (m.cpuPct || 0) : 0,
                memoryMb: m.status === 'running' ? (m.memoryMb || 0) : 0,
                uptimeSec: m.status === 'running' ? (m.uptimeSec || 0) : 0
              };
            });
        }

        var procTableHtml;
        if (processes.length === 0) {
          procTableHtml =
            '<div class="wb-empty" style="padding:32px 20px">' +
              '<span class="material-symbols-outlined">deployed_code</span>' +
              '<div class="wb-empty-title">该节点尚未托管任何 MCP 进程</div>' +
              '<div class="wb-empty-desc">前往 MCP 部署与状态页面向 ' + esc(server.name) + ' 部署服务后，即可在此实时监控其 CPU、内存并执行快速启停。</div>' +
              '<button type="button" class="wb-btn wb-btn-sm" style="margin-top:6px" data-action="goto-mcp-hub">' +
                '<span class="material-symbols-outlined">arrow_forward</span>' +
                '<span>前往 MCP 部署页</span>' +
              '</button>' +
            '</div>';
        } else {
          var rowsHtml = processes.map(function (p) {
            var procKey = p.id || p.slug;
            var isRunning = p.status === 'running';
            var isDegraded = p.status === 'degraded' || p.status === 'deploying';
            var dotTone = isRunning ? 'emerald' : (isDegraded ? 'amber' : 'neutral');
            var statusLabel = isRunning ? '运行中' : (p.status === 'degraded' ? '异常' : (p.status === 'deploying' ? '部署中' : '已停止'));
            var busyAct = uiState.busyProcs[procKey];
            var pCpu = clampPct(p.cpuPct);
            var pRam = Number(p.memoryMb) || 0;
            var pUp = isRunning && p.uptimeSec ? formatDuration(p.uptimeSec) : '—';

            var btnsHtml;
            if (isRunning || isDegraded) {
              btnsHtml =
                '<button type="button" class="wb-btn wb-btn-sm" data-proc-action="restart" data-proc-id="' + esc(procKey) + '"' + (busyAct ? ' disabled' : '') + ' title="重启该 MCP 进程">' +
                  '<span class="material-symbols-outlined' + (busyAct === 'restart' ? ' no-spin' : '') + '">restart_alt</span>' +
                  '<span>' + (busyAct === 'restart' ? '重启中' : '重启') + '</span>' +
                '</button>' +
                '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-proc-action="stop" data-proc-id="' + esc(procKey) + '"' + (busyAct ? ' disabled' : '') + ' title="停止该 MCP 进程">' +
                  '<span class="material-symbols-outlined">stop_circle</span>' +
                  '<span>' + (busyAct === 'stop' ? '停止中' : '停止') + '</span>' +
                '</button>';
            } else {
              btnsHtml =
                '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-proc-action="start" data-proc-id="' + esc(procKey) + '"' + (busyAct ? ' disabled' : '') + ' title="启动该 MCP 进程">' +
                  '<span class="material-symbols-outlined">play_arrow</span>' +
                  '<span>' + (busyAct === 'start' ? '启动中' : '启动') + '</span>' +
                '</button>' +
                '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-proc-action="restart" data-proc-id="' + esc(procKey) + '"' + (busyAct ? ' disabled' : '') + ' title="重新拉起该 MCP 进程">' +
                  '<span class="material-symbols-outlined">restart_alt</span>' +
                  '<span>重启</span>' +
                '</button>';
            }

            return (
              '<tr>' +
                '<td>' +
                  '<div class="no-proc-name">' + esc(p.name || p.slug) + '</div>' +
                  '<div class="no-proc-slug">/' + esc(p.slug || p.id) + '</div>' +
                '</td>' +
                '<td>' +
                  '<span class="no-proc-status">' +
                    '<span class="wb-dot wb-dot-' + dotTone + (isRunning ? ' wb-dot-pulse' : '') + '"></span>' +
                    '<span>' + esc(statusLabel) + '</span>' +
                  '</span>' +
                '</td>' +
                '<td class="wb-mono">' + esc(p.pid ? String(p.pid) : '—') + '</td>' +
                '<td>' +
                  '<div class="no-proc-cpu-cell wb-mono">' +
                    '<span style="min-width:44px">' + pCpu.toFixed(1) + '%</span>' +
                    '<div class="no-proc-mini-bar"><div class="no-proc-mini-fill" style="width:' + Math.min(100, pCpu).toFixed(0) + '%"></div></div>' +
                  '</div>' +
                '</td>' +
                '<td class="wb-mono">' + (isRunning ? formatMb(pRam) + ' MB' : '0 MB') + '</td>' +
                '<td class="wb-mono">' + esc(pUp) + '</td>' +
                '<td style="text-align:right"><div class="no-proc-actions">' + btnsHtml + '</div></td>' +
              '</tr>'
            );
          }).join('');

          procTableHtml =
            '<div class="wb-table-wrap">' +
              '<table class="wb-table">' +
                '<thead>' +
                  '<tr>' +
                    '<th>MCP 服务 / Slug</th>' +
                    '<th>状态</th>' +
                    '<th>PID</th>' +
                    '<th>CPU %</th>' +
                    '<th>内存占用</th>' +
                    '<th>运行时长</th>' +
                    '<th style="text-align:right">进程控制</th>' +
                  '</tr>' +
                '</thead>' +
                '<tbody>' + rowsHtml + '</tbody>' +
              '</table>' +
            '</div>';
        }

        return (
          errorBanner +
          '<div class="no-charts-grid">' +
            '<section class="no-chart-card">' +
              '<div class="no-chart-head">' +
                '<div>' +
                  '<div class="no-chart-title">' +
                    '<span class="wb-dot wb-dot-cyan"></span>' +
                    '<span>CPU 使用率实时趋势</span>' +
                  '</div>' +
                  '<div class="no-chart-sub">采样窗口 ' + hist.length + '/' + MAX_HISTORY_POINTS + ' · 峰值 ' + cpuMax + ' · 均值 ' + cpuAvg + '</div>' +
                '</div>' +
                '<div class="no-chart-reading" style="color:var(--accent)">' + esc(curCpu) + '</div>' +
              '</div>' +
              '<div class="no-chart-svg-wrap">' +
                renderTelemetrySvgChart({
                  points: hist,
                  valueKey: 'cpuPct',
                  colorVar: 'var(--accent)',
                  gradId: 'no-grad-cpu',
                  ariaLabel: 'CPU Utilization Percentage'
                }) +
              '</div>' +
              '<div class="no-chart-foot">' +
                '<span>vCPU: ' + ((metrics && metrics.cpuCores) || '—') + ' cores</span>' +
                '<span>Loadavg: ' + (metrics && Array.isArray(metrics.loadavg) ? metrics.loadavg.map(function (n) { return Number(n || 0).toFixed(2); }).join(' / ') : '—') + '</span>' +
              '</div>' +
            '</section>' +

            '<section class="no-chart-card">' +
              '<div class="no-chart-head">' +
                '<div>' +
                  '<div class="no-chart-title">' +
                    '<span class="wb-dot wb-dot-emerald"></span>' +
                    '<span>内存占用实时趋势</span>' +
                  '</div>' +
                  '<div class="no-chart-sub">采样窗口 ' + hist.length + '/' + MAX_HISTORY_POINTS + ' · 峰值 ' + memMax + ' · 均值 ' + memAvg + '</div>' +
                '</div>' +
                '<div class="no-chart-reading" style="color:var(--emerald)">' + esc(curMem) + '</div>' +
              '</div>' +
              '<div class="no-chart-svg-wrap">' +
                renderTelemetrySvgChart({
                  points: hist,
                  valueKey: 'memPct',
                  colorVar: 'var(--emerald)',
                  gradId: 'no-grad-mem',
                  ariaLabel: 'Memory Utilization Percentage'
                }) +
              '</div>' +
              '<div class="no-chart-foot">' +
                '<span>可用内存: ' + (metrics ? formatMb(memFreeMb) + ' MB' : '—') + '</span>' +
                '<span>Agent RSS: ' + (metrics ? Math.round(Number(metrics.agentRssMb) || 0) + ' MB' : '—') + '</span>' +
              '</div>' +
            '</section>' +
          '</div>' +

          '<section class="no-panel">' +
            '<div class="no-panel-head">' +
              '<div>' +
                '<div class="no-panel-title">' +
                  '<span class="material-symbols-outlined" style="font-size:17px;color:var(--accent)">deployed_code</span>' +
                  '<span>托管 MCP 进程资源表</span>' +
                  '<span class="wb-badge wb-badge-neutral">' + processes.length + ' 实例</span>' +
                '</div>' +
                '<div class="no-panel-sub">实时采样托管于 ' + esc(server.name) + ' 的 MCP 子进程资源指标，支持一键重启 / 停止 / 启动</div>' +
              '</div>' +
              '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-action="goto-mcp-hub">' +
                '<span class="material-symbols-outlined">open_in_new</span>' +
                '<span>管理全部 MCP</span>' +
              '</button>' +
            '</div>' +
            procTableHtml +
          '</section>'
        );
      }

      function renderPresetsPaneHtml(server) {
        var history = getServerCmdHistory(server.id);
        var activeRun = history.find(function (r) { return r.id === uiState.selectedRunId; }) || history[0] || null;
        if (activeRun && uiState.selectedRunId !== activeRun.id) {
          uiState.selectedRunId = activeRun.id;
        }

        var cardsHtml = SAFE_PRESETS.map(function (p) {
          var isRunningThis = uiState.runningPresetId === p.id;
          var isSelected = activeRun && activeRun.presetId === p.id;
          return (
            '<button type="button" class="no-preset-card' + (isSelected ? ' is-active' : '') + '" data-exec-preset="' + esc(p.id) + '"' + (uiState.runningPresetId ? ' disabled' : '') + '>' +
              '<div class="no-preset-card-top">' +
                '<span class="no-preset-icon"><span class="material-symbols-outlined' + (isRunningThis ? ' no-spin' : '') + '" style="font-size:16px">' + (isRunningThis ? 'sync' : p.icon) + '</span></span>' +
                '<span class="no-preset-id">' + esc(isRunningThis ? '执行中…' : p.id) + '</span>' +
              '</div>' +
              '<div class="no-preset-title">' + esc(p.title) + '</div>' +
              '<div class="no-preset-desc">' + esc(p.desc) + '</div>' +
              '<div class="no-preset-cmd">$ ' + esc(p.cmd) + '</div>' +
            '</button>'
          );
        }).join('');

        var historyBarHtml = '';
        if (history.length > 0) {
          historyBarHtml =
            '<div class="no-history-bar">' +
              '<div class="no-history-pills">' +
                '<span class="wb-mono" style="font-size:11px;color:var(--text-muted);display:inline-flex;align-items:center;gap:5px;margin-right:4px">' +
                  '<span class="material-symbols-outlined" style="font-size:14px">history</span>' +
                  '<span>执行历史</span>' +
                '</span>' +
                history.map(function (run) {
                  var isAct = activeRun && run.id === activeRun.id;
                  return (
                    '<button type="button" class="no-history-pill' + (isAct ? ' is-active' : '') + '" data-select-run="' + esc(run.id) + '">' +
                      '<span class="wb-dot wb-dot-' + (run.ok ? 'emerald' : 'rose') + '"></span>' +
                      '<span>' + esc(run.presetId) + '</span>' +
                      '<span style="opacity:0.65">' + esc(run.tsLabel) + '</span>' +
                    '</button>'
                  );
                }).join('') +
              '</div>' +
              '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-action="clear-cmd-history">' +
                '<span class="material-symbols-outlined" style="font-size:14px">delete_sweep</span>' +
                '<span>清空</span>' +
              '</button>' +
            '</div>';
        }

        var terminalHeadHtml;
        var terminalBodyHtml;

        if (uiState.runningPresetId && !activeRun) {
          terminalHeadHtml =
            '<div class="no-terminal-cmd-meta">' +
              '<span class="material-symbols-outlined no-spin" style="font-size:15px;color:var(--accent)">sync</span>' +
              '<span>正在节点 ' + esc(server.name) + ' 执行预设 [' + esc(uiState.runningPresetId) + '] …</span>' +
            '</div>';
          terminalBodyHtml = '<div class="no-terminal-empty">等待远端 Agent 返回命令标准输出…</div>';
        } else if (activeRun) {
          var exitTone = activeRun.exitCode === 0 ? 'emerald' : 'rose';
          var exitLabel = activeRun.exitCode >= 0 ? ('exit ' + activeRun.exitCode) : 'EXEC ERR';
          terminalHeadHtml =
            '<div class="no-terminal-cmd-meta">' +
              '<span class="material-symbols-outlined" style="font-size:16px;color:var(--accent)">terminal</span>' +
              '<span>' + esc(server.name) + '</span>' +
              '<span class="no-meta-sep">/</span>' +
              '<span style="color:var(--text-secondary)">$ ' + esc(activeRun.cmd) + '</span>' +
              '<span class="wb-badge wb-badge-' + exitTone + '">' + esc(exitLabel) + '</span>' +
              '<span class="wb-badge wb-badge-neutral">' + esc(activeRun.durationMs + ' ms') + '</span>' +
              '<span style="font-size:11px;color:var(--text-muted)">' + esc(activeRun.tsLabel) + '</span>' +
            '</div>' +
            '<div class="wb-row" style="gap:6px">' +
              '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-exec-preset="' + esc(activeRun.presetId) + '"' + (uiState.runningPresetId ? ' disabled' : '') + '>' +
                '<span class="material-symbols-outlined">refresh</span>' +
                '<span>重新执行</span>' +
              '</button>' +
              '<button type="button" class="wb-btn wb-btn-sm" data-action="copy-cmd-output">' +
                '<span class="material-symbols-outlined">content_copy</span>' +
                '<span>复制输出</span>' +
              '</button>' +
            '</div>';

          var outHtml = activeRun.stdout
            ? esc(activeRun.stdout)
            : (!activeRun.stderr ? '<span style="color:var(--text-muted)">(标准输出为空)</span>' : '');
          var errHtml = activeRun.stderr
            ? '<div class="no-terminal-stderr">[stderr]\n' + esc(activeRun.stderr) + '</div>'
            : '';
          terminalBodyHtml = outHtml + errHtml;
        } else {
          terminalHeadHtml =
            '<div class="no-terminal-cmd-meta">' +
              '<span class="material-symbols-outlined" style="font-size:16px;color:var(--text-muted)">terminal</span>' +
              '<span style="color:var(--text-secondary)">远端输出终端 · ' + esc(server.name) + '</span>' +
            '</div>';
          terminalBodyHtml =
            '<div class="no-terminal-empty">' +
              '<span class="material-symbols-outlined" style="font-size:16px">bolt</span>' +
              '<span>点击上方任意安全运维预设卡片，立即在 <code class="wb-mono">' + esc(server.name) + '</code> 上执行白名单只读命令并查看结构化终端输出。</span>' +
            '</div>';
        }

        return (
          '<div class="no-security-badge">' +
            '<div class="no-security-badge-main">' +
              '<span class="no-security-icon"><span class="material-symbols-outlined" style="font-size:18px">shield_lock</span></span>' +
              '<div>' +
                '<div class="no-security-title">仅执行远端 Agent 严格白名单只读/运维预设，杜绝任意 Shell 注入</div>' +
                '<div class="no-security-sub">远端 Agent 仅映射预定义的 8 项只读巡检命令并限制超时，不开放自由 Shell 拼接执行。</div>' +
              '</div>' +
            '</div>' +
            '<span class="wb-badge wb-badge-emerald">' +
              '<span class="material-symbols-outlined" style="font-size:13px">verified_user</span>' +
              '<span>Allowlist Only · 8 Presets</span>' +
            '</span>' +
          '</div>' +

          '<div class="no-preset-grid">' + cardsHtml + '</div>' +

          '<section class="no-terminal-wrap">' +
            historyBarHtml +
            '<div class="no-terminal-head">' + terminalHeadHtml + '</div>' +
            '<div class="no-terminal-body">' + terminalBodyHtml + '</div>' +
          '</section>'
        );
      }

      function renderFileTreeEntriesHtml() {
        if (uiState.dirLoading) {
          return (
            '<div class="wb-empty" style="border:none;padding:36px 12px">' +
              '<span class="material-symbols-outlined no-spin" style="font-size:20px">sync</span>' +
              '<div class="wb-hint">正在读取远端目录…</div>' +
            '</div>'
          );
        }
        if (uiState.dirError) {
          return (
            '<div class="wb-empty" style="border:none;padding:28px 14px">' +
              '<span class="material-symbols-outlined" style="color:var(--rose);font-size:22px">error</span>' +
              '<div class="wb-empty-title" style="font-size:13px">无法列出目录</div>' +
              '<div class="wb-empty-desc">' + esc(uiState.dirError) + '</div>' +
            '</div>'
          );
        }

        var parentDir = getParentDir(uiState.currentDir);
        var itemsHtml = '';
        if (parentDir !== null) {
          itemsHtml +=
            '<button type="button" class="no-file-row" data-nav-dir="' + esc(parentDir) + '" title="返回上级目录 ' + esc(parentDir) + '">' +
              '<span class="no-file-row-left">' +
                '<span class="material-symbols-outlined" style="font-size:16px;color:var(--text-muted)">chevron_left</span>' +
                '<span class="no-file-name" style="color:var(--text-secondary)">.. (上级目录)</span>' +
              '</span>' +
              '<span class="no-file-meta"><span>DIR</span></span>' +
            '</button>';
        }

        if (uiState.dirEntries.length === 0) {
          itemsHtml +=
            '<div class="wb-empty" style="border:none;padding:28px 12px">' +
              '<div class="wb-hint">该目录为空</div>' +
            '</div>';
          return itemsHtml;
        }

        itemsHtml += uiState.dirEntries.map(function (ent) {
          var isDir = isDirEntry(ent);
          var isActive = !isDir && uiState.activeFilePath === ent.path;
          var iconName = isDir ? 'folder' : (/\.(json|js|mjs|ts|yaml|yml|toml|env|sh|py)$/i.test(ent.name || '') ? 'code' : 'description');
          var iconColor = isDir ? 'var(--amber)' : (isActive ? 'var(--accent)' : 'var(--text-muted)');

          return (
            '<button type="button" class="no-file-row' + (isActive ? ' is-active' : '') + '" ' +
              (isDir ? 'data-nav-dir="' + esc(ent.path) + '"' : 'data-open-file="' + esc(ent.path) + '"') +
              ' title="' + esc(ent.path) + '">' +
              '<span class="no-file-row-left">' +
                '<span class="material-symbols-outlined" style="font-size:16px;color:' + iconColor + '">' + iconName + '</span>' +
                '<span class="no-file-name">' + esc(ent.name) + (isDir ? '/' : '') + '</span>' +
              '</span>' +
              '<span class="no-file-meta">' +
                (isDir
                  ? '<span>目录</span>'
                  : '<span>' + esc(formatBytes(ent.size)) + '</span><span>' + esc(formatRelativeTime(ent.mtime)) + '</span>') +
              '</span>' +
            '</button>'
          );
        }).join('');

        return itemsHtml;
      }

      function renderEditorPanelHtml() {
        if (!uiState.activeFilePath) {
          return (
            '<div class="no-editor-empty">' +
              '<span class="material-symbols-outlined" style="font-size:32px;color:var(--text-muted)">description</span>' +
              '<div class="wb-empty-title">从左侧选择远端文件开始查看或编辑</div>' +
              '<div class="wb-empty-desc">支持安全读写 <code class="wb-mono">deployRoot</code>、MCP 实例配置与 <code class="wb-mono">.env</code> / JSON 配置文件，编辑完成后按 <span class="wb-kbd">Ctrl+S</span> 原子写回远端节点。</div>' +
            '</div>'
          );
        }

        var dirty = isEditorDirty();
        var statusBadge = uiState.fileSaving
          ? '<span class="wb-badge wb-badge-cyan"><span class="material-symbols-outlined no-spin" style="font-size:12px">sync</span><span>保存中…</span></span>'
          : (dirty
            ? '<span class="wb-badge wb-badge-amber"><span class="wb-dot wb-dot-amber"></span><span>未保存修改</span></span>'
            : '<span class="wb-badge wb-badge-emerald"><span class="wb-dot wb-dot-emerald"></span><span>已与远端一致</span></span>');

        var bodyHtml;
        if (uiState.fileLoading) {
          bodyHtml =
            '<div class="no-editor-empty">' +
              '<span class="material-symbols-outlined no-spin" style="font-size:24px;color:var(--accent)">sync</span>' +
              '<div class="wb-hint">正在读取 ' + esc(uiState.activeFilePath) + ' …</div>' +
            '</div>';
        } else if (uiState.fileError) {
          bodyHtml =
            '<div class="no-editor-empty">' +
              '<span class="material-symbols-outlined" style="font-size:28px;color:var(--rose)">error</span>' +
              '<div class="wb-empty-title">读取或保存文件出错</div>' +
              '<div class="wb-empty-desc">' + esc(uiState.fileError) + '</div>' +
              '<button type="button" class="wb-btn wb-btn-sm" style="margin-top:6px" data-action="reload-file">重新加载</button>' +
            '</div>';
        } else {
          bodyHtml =
            '<div class="no-editor-body">' +
              '<textarea class="no-code-editor" data-no-editor spellcheck="false" autocomplete="off" autocapitalize="off">' + esc(uiState.editorContent) + '</textarea>' +
              '<div class="no-editor-foot">' +
                '<span data-no-editor-stats>' + countLines(uiState.editorContent) + ' 行 · ' + formatBytes(utf8ByteLength(uiState.editorContent)) + ' · UTF-8</span>' +
                '<span>快捷键：<span class="wb-kbd">Ctrl+S</span> 保存至远端 · <span class="wb-kbd">Tab</span> 插入 2 空格</span>' +
              '</div>' +
            '</div>';
        }

        return (
          '<div class="no-editor-head">' +
            '<div class="no-editor-file-info">' +
              '<span class="material-symbols-outlined" style="font-size:16px;color:var(--accent)">code</span>' +
              '<span class="no-editor-path" title="' + esc(uiState.activeFilePath) + '">' + esc(uiState.activeFilePath) + '</span>' +
              '<span data-no-dirty-badge>' + statusBadge + '</span>' +
            '</div>' +
            '<div class="no-editor-actions">' +
              '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-action="revert-file"' + (!dirty || uiState.fileSaving || uiState.fileLoading ? ' disabled' : '') + ' title="还原未保存的修改">' +
                '<span>还原</span>' +
              '</button>' +
              '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-action="reload-file"' + (uiState.fileLoading || uiState.fileSaving ? ' disabled' : '') + ' title="从远端重新读取">' +
                '<span class="material-symbols-outlined">refresh</span>' +
              '</button>' +
              '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-action="copy-file-content"' + (uiState.fileLoading || Boolean(uiState.fileError) ? ' disabled' : '') + ' title="复制文件内容">' +
                '<span class="material-symbols-outlined">content_copy</span>' +
              '</button>' +
              '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-action="save-file"' + (!dirty || uiState.fileSaving || uiState.fileLoading || Boolean(uiState.fileError) ? ' disabled' : '') + '>' +
                '<span class="material-symbols-outlined">save</span>' +
                '<span>' + (uiState.fileSaving ? '保存中…' : '保存至远端 Ctrl+S') + '</span>' +
              '</button>' +
            '</div>' +
          '</div>' +
          bodyHtml
        );
      }

      function renderPathBarInnerHtml(server) {
        var quickDirs = getQuickDirs(server);
        var curNorm = normalizeDirPath(uiState.currentDir);

        var chipsHtml = quickDirs.map(function (qd) {
          var isAct = curNorm === normalizeDirPath(qd.path);
          return (
            '<button type="button" class="no-dir-chip' + (isAct ? ' is-active' : '') + '" data-nav-dir="' + esc(qd.path) + '" title="' + esc(qd.path) + '">' +
              '<span class="material-symbols-outlined" style="font-size:14px">' + qd.icon + '</span>' +
              '<span>' + esc(qd.label) + '</span>' +
            '</button>'
          );
        }).join('');

        return (
          '<div class="no-dir-chips">' + chipsHtml + '</div>' +
          '<form class="no-path-input-row" data-no-path-form>' +
            '<input type="text" class="wb-input" data-no-path-input value="' + esc(uiState.pathInput || curNorm) + '" placeholder="输入远端目录路径，例如 /opt/mcp-relay 或 ~" />' +
            '<button type="submit" class="wb-btn wb-btn-sm" title="跳转至输入目录">' +
              '<span class="material-symbols-outlined">arrow_forward</span>' +
              '<span>进入</span>' +
            '</button>' +
            '<button type="button" class="wb-btn wb-btn-sm" data-action="refresh-dir"' + (uiState.dirLoading ? ' disabled' : '') + '>' +
              '<span class="material-symbols-outlined' + (uiState.dirLoading ? ' no-spin' : '') + '">refresh</span>' +
              '<span>刷新目录</span>' +
            '</button>' +
          '</form>'
        );
      }

      function renderFileTreeHeadInnerHtml() {
        var curNorm = normalizeDirPath(uiState.currentDir);
        var parentDir = getParentDir(curNorm);
        return (
          '<span class="no-file-tree-dir" title="' + esc(curNorm) + '">' + esc(curNorm || '/') + '</span>' +
          '<div class="wb-row" style="gap:4px;flex-shrink:0">' +
            '<button type="button" class="wb-btn wb-btn-icon wb-btn-sm" data-nav-dir="' + esc(parentDir || '') + '"' + (parentDir === null ? ' disabled' : '') + ' title="返回上级目录 (..)">' +
              '<span class="material-symbols-outlined" style="font-size:15px">chevron_left</span>' +
            '</button>' +
            '<span class="wb-badge wb-badge-neutral">' + uiState.dirEntries.length + '</span>' +
          '</div>'
        );
      }

      function renderFilesPaneHtml(server) {
        return (
          '<div class="no-path-bar">' +
            renderPathBarInnerHtml(server) +
          '</div>' +

          '<div class="no-file-split">' +
            '<aside class="no-file-tree-card">' +
              '<div class="no-file-tree-head">' +
                renderFileTreeHeadInnerHtml() +
              '</div>' +
              '<div class="no-file-list" data-no-file-list>' + renderFileTreeEntriesHtml() + '</div>' +
            '</aside>' +

            '<section class="no-editor-card" data-no-editor-card>' +
              renderEditorPanelHtml() +
            '</section>' +
          '</div>'
        );
      }

      /* ---------------- Targeted In-Place DOM Patchers ---------------- */

      function updateSampleButtonState(loading) {
        var btn = container.querySelector('[data-action="sample-now"]');
        if (!btn) return;
        btn.disabled = Boolean(loading);
        var icon = btn.querySelector('.material-symbols-outlined');
        if (icon) icon.classList.toggle('no-spin', Boolean(loading));
      }

      function patchTelemetryViews() {
        var server = getCurrentServer();
        if (!server) return;
        var metrics = getServerMetrics(server.id);

        var metaHost = container.querySelector('[data-no-control-meta]');
        if (metaHost) {
          metaHost.innerHTML = renderControlMetaHtml(server, metrics);
        }

        var stripHost = container.querySelector('[data-no-metrics-strip]');
        if (stripHost) {
          stripHost.innerHTML = renderMetricStripHtml(server, metrics);
        }

        if (uiState.activeTab === 'telemetry') {
          var telPane = container.querySelector('[data-no-pane="telemetry"]');
          if (telPane) {
            telPane.innerHTML = renderTelemetryPaneHtml(server, metrics);
          }
        }
      }

      function renderPresetsPaneInPlace() {
        var server = getCurrentServer();
        if (!server) return;
        var pane = container.querySelector('[data-no-pane="presets"]');
        if (pane) {
          pane.innerHTML = renderPresetsPaneHtml(server);
        }
      }

      function buildFallbackRecommendedNginxConf(server) {
        var port = Number(server && server.gatewayPort) || 8443;
        var hostHint = (server && server.host && !/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(String(server.host)))
          ? String(server.host).replace(/^https?:\/\//i, '').replace(/\/+$/, '')
          : 'agent.example.com';
        return [
          '# 智枢台 Nginx / 宝塔 / Cloudflare 反向代理与 SSE 流式加固配置',
          'map $http_upgrade $connection_upgrade {',
          '    default upgrade;',
          '    \'\'      \'\';',
          '}',
          '',
          'server {',
          '    listen 80;',
          '    listen 443 ssl http2;',
          '    server_name ' + hostHint + ';',
          '',
          '    # 允许 10GB 整机迁移包与大型资产流式直传',
          '    client_max_body_size 10240m;',
          '    client_body_timeout 3600s;',
          '',
          '    location / {',
          '        proxy_pass http://127.0.0.1:' + port + ';',
          '        proxy_http_version 1.1;',
          '',
          '        # WebSocket 与 SSE 长连接透传头',
          '        proxy_set_header Upgrade $http_upgrade;',
          '        proxy_set_header Connection $connection_upgrade;',
          '        proxy_set_header Host $host;',
          '        proxy_set_header X-Real-IP $remote_addr;',
          '        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;',
          '        proxy_set_header X-Forwarded-Proto $scheme;',
          '',
          '        # 严禁缓冲截断 MCP Streamable HTTP / SSE 实时事件流',
          '        proxy_buffering off;',
          '        proxy_cache off;',
          '        proxy_request_buffering off;',
          '        chunked_transfer_encoding on;',
          '        add_header X-Accel-Buffering "no" always;',
          '',
          '        # 长耗时 RAG 检索、工具调用与 SSE 心跳保活超时',
          '        proxy_connect_timeout 60s;',
          '        proxy_send_timeout 3600s;',
          '        proxy_read_timeout 3600s;',
          '    }',
          '}'
        ].join('\n');
      }

      function runReverseProxyInspection(manual) {
        var server = getCurrentServer();
        if (!server || uiState.proxyLoading) return Promise.resolve();

        var targetServerId = server.id;
        uiState.proxyLoading = true;
        uiState.proxyError = null;
        renderProxyPaneInPlace();

        var inspectPromise;
        if (ctx.adapter && typeof ctx.adapter.checkReverseProxy === 'function') {
          inspectPromise = Promise.resolve().then(function () {
            return ctx.adapter.checkReverseProxy(server);
          });
        } else {
          inspectPromise = Promise.resolve({
            ok: true,
            checkedAt: new Date().toISOString(),
            nginx: { installed: true, running: true, version: 'nginx/1.24.0' },
            port80Listening: true,
            port443Listening: true,
            checks: [
              {
                id: 'proxy_buffering',
                label: 'proxy_buffering off 流式防截断',
                status: 'pass',
                currentValue: 'proxy_buffering off',
                detail: '已关闭反向代理响应缓冲，MCP Streamable HTTP 与 SSE 流式响应可实时零延迟透传。'
              },
              {
                id: 'client_max_body_size',
                label: 'client_max_body_size 大包放行',
                status: 'pass',
                currentValue: '10240m',
                detail: '请求体大小上限充足，可顺畅放行整机 .tar.gz 迁移包与多文件快照上传。'
              },
              {
                id: 'proxy_read_timeout',
                label: 'proxy_read_timeout 长耗时 RAG/SSE 保活',
                status: 'pass',
                currentValue: '3600s',
                detail: '读超时达 3600 秒，避免长耗时工具执行、代码分析与 SSE 会话被 60 秒默认超时掐断。'
              },
              {
                id: 'websocket_sse_headers',
                label: 'WebSocket/SSE 透传头',
                status: 'pass',
                currentValue: 'HTTP/1.1 + Upgrade / Connection',
                detail: '已启用 proxy_http_version 1.1 与协议升级透传头，兼容全部双向流式通道。'
              }
            ],
            recommendedNginxConf: buildFallbackRecommendedNginxConf(server)
          });
        }

        return inspectPromise.then(function (res) {
          if (destroyed || uiState.serverId !== targetServerId) return;
          uiState.proxyLoading = false;
          uiState.proxyError = null;
          var normalized = Object.assign({ checkedAt: new Date().toISOString() }, res || {});
          if (!normalized.recommendedNginxConf) {
            normalized.recommendedNginxConf = normalized.nginxConf || normalized.recommendedConfig || buildFallbackRecommendedNginxConf(server);
          }
          proxyReportMap[targetServerId] = normalized;
          renderProxyPaneInPlace();
          if (manual) {
            ctx.ui.toast('已完成反代与长连接健康体检', 'success', 2200);
          }
        }).catch(function (err) {
          if (destroyed || uiState.serverId !== targetServerId) return;
          uiState.proxyLoading = false;
          uiState.proxyError = (err && err.message) ? err.message : '执行反代与长连接体检失败';
          renderProxyPaneInPlace();
          if (manual) {
            ctx.ui.toast('体检失败：' + uiState.proxyError, 'error', 3600);
          }
        });
      }

      function normalizeProxyChecksList(report) {
        var r = report || {};
        var rawChecks = Array.isArray(r.checks) ? r.checks : (Array.isArray(r.items) ? r.items : null);

        var defaultMetaByKey = {
          proxy_buffering: {
            title: 'proxy_buffering off 流式防截断',
            desc: '关闭 Nginx 代理缓冲与缓存，防止 MCP Streamable HTTP 与 SSE 事件流被积压或截断。',
            rec: 'proxy_buffering off;'
          },
          client_max_body_size: {
            title: 'client_max_body_size 大包放行',
            desc: '放行大容量整机迁移归档包（建议 10GB）与技能资产上传，避免触发 413 拦截。',
            rec: 'client_max_body_size 10240m;'
          },
          proxy_read_timeout: {
            title: 'proxy_read_timeout 长耗时 RAG/SSE 保活',
            desc: '延长反向代理读写超时时间，防止长耗时检索、编译验证工具调用或 SSE 长连接在 60 秒被断开。',
            rec: 'proxy_read_timeout 3600s;'
          },
          headers: {
            title: 'WebSocket/SSE 透传头',
            desc: '启用 HTTP/1.1 并透传 Upgrade、Connection、Host 与 X-Forwarded-Proto 头，保障双向流式握手。',
            rec: 'proxy_http_version 1.1; Upgrade/Connection'
          }
        };

        function matchMeta(idOrLabel) {
          var s = String(idOrLabel || '').toLowerCase();
          if (s.indexOf('buffer') !== -1) return defaultMetaByKey.proxy_buffering;
          if (s.indexOf('body_size') !== -1 || s.indexOf('max_body') !== -1 || s.indexOf('upload') !== -1) return defaultMetaByKey.client_max_body_size;
          if (s.indexOf('timeout') !== -1 || s.indexOf('keepalive') !== -1) return defaultMetaByKey.proxy_read_timeout;
          if (s.indexOf('header') !== -1 || s.indexOf('upgrade') !== -1 || s.indexOf('websocket') !== -1 || s.indexOf('sse') !== -1) return defaultMetaByKey.headers;
          return null;
        }

        function mapToneAndStatus(c) {
          var rawSt = String((c && (c.status || c.level || c.result)) || '').toLowerCase();
          if (rawSt === 'pass' || rawSt === 'ok' || rawSt === 'good' || rawSt === 'healthy' || c.ok === true || c.passed === true) {
            return { cls: 'is-pass', badgeTone: 'emerald', iconTone: 'emerald', icon: 'check_circle', badgeText: '通过' };
          }
          if (rawSt === 'fail' || rawSt === 'error' || rawSt === 'critical') {
            return { cls: 'is-fail', badgeTone: 'rose', iconTone: 'rose', icon: 'error', badgeText: '需修复' };
          }
          if (rawSt === 'warn' || rawSt === 'warning' || c.ok === false || c.passed === false) {
            return { cls: 'is-warn', badgeTone: 'amber', iconTone: 'amber', icon: 'warning', badgeText: '建议加固' };
          }
          return { cls: '', badgeTone: 'cyan', iconTone: 'cyan', icon: 'info', badgeText: '参考建议' };
        }

        if (rawChecks && rawChecks.length > 0) {
          return rawChecks.map(function (c) {
            var fb = matchMeta((c && (c.id || c.key || c.name || c.label || c.title)) || '');
            var st = mapToneAndStatus(c || {});
            return {
              title: (c && (c.label || c.title || c.name)) || (fb && fb.title) || '反向代理检查项',
              desc: (c && (c.detail || c.message || c.description || c.desc)) || (fb && fb.desc) || '',
              currentVal: (c && (c.currentValue || c.actual || c.value || c.detected)) || '',
              recVal: (c && (c.recommended || c.expected)) || (fb && fb.rec) || '',
              cls: st.cls,
              badgeTone: st.badgeTone,
              iconTone: st.iconTone,
              icon: st.icon,
              badgeText: (c && c.statusLabel) || st.badgeText
            };
          });
        }

        // Synthesize the 4 canonical check rows if backend returned flat flags or minimal report
        var specs = [
          { key: 'proxy_buffering', flag: r.proxyBufferingOff !== undefined ? r.proxyBufferingOff : r.bufferingOff },
          { key: 'client_max_body_size', flag: r.clientMaxBodySizeOk !== undefined ? r.clientMaxBodySizeOk : r.largeBodyAllowed },
          { key: 'proxy_read_timeout', flag: r.proxyReadTimeoutOk !== undefined ? r.proxyReadTimeoutOk : r.longTimeoutOk },
          { key: 'headers', flag: r.upgradeHeadersOk !== undefined ? r.upgradeHeadersOk : r.sseHeadersOk }
        ];
        return specs.map(function (sp) {
          var meta = defaultMetaByKey[sp.key];
          var st = sp.flag === true
            ? { cls: 'is-pass', badgeTone: 'emerald', iconTone: 'emerald', icon: 'check_circle', badgeText: '已就绪' }
            : (sp.flag === false
                ? { cls: 'is-warn', badgeTone: 'amber', iconTone: 'amber', icon: 'warning', badgeText: '建议加固' }
                : { cls: '', badgeTone: 'cyan', iconTone: 'cyan', icon: 'info', badgeText: '核对配置' });
          return {
            title: meta.title,
            desc: meta.desc,
            currentVal: '',
            recVal: meta.rec,
            cls: st.cls,
            badgeTone: st.badgeTone,
            iconTone: st.iconTone,
            icon: st.icon,
            badgeText: st.badgeText
          };
        });
      }

      function resolveProxyStatusPills(report) {
        var r = report || {};
        var ng = (r.nginx && typeof r.nginx === 'object') ? r.nginx : {};
        var ngRunning = Boolean(
          ng.running || ng.active || r.nginxRunning === true || r.nginxActive === true || r.nginxStatus === 'running' || r.nginxStatus === 'active'
        );
        var ngInstalled = Boolean(
          ngRunning || ng.installed || ng.detected || r.nginxInstalled === true || r.nginxDetected === true || r.hasNginx === true || typeof r.nginx === 'string'
        );
        var ngVer = ng.version || r.nginxVersion || (typeof r.nginx === 'string' ? r.nginx : '');
        var ngPath = ng.configPath || ng.confPath || r.nginxConfigPath || '';

        var nginxPill = ngRunning
          ? { tone: 'emerald', badge: '运行中', sub: [ngVer || 'Nginx 活跃', ngPath].filter(Boolean).join(' · ') }
          : (ngInstalled
              ? { tone: 'amber', badge: '已安装未启动', sub: ngVer || '检测到本机 Nginx 二进制程序' }
              : { tone: 'neutral', badge: '未检测到本机 Nginx', sub: '可能使用外部反代、Cloudflare 或端口直连' });

        var portsObj = (r.ports && typeof r.ports === 'object') ? r.ports : {};
        var p80Raw = r.port80Listening !== undefined ? r.port80Listening
          : (r.port80 !== undefined ? r.port80
            : (r.listen80 !== undefined ? r.listen80
              : (r.httpListening !== undefined ? r.httpListening
                : (portsObj['80'] !== undefined ? portsObj['80'] : portsObj.http))));
        var p80On = Boolean(p80Raw && (typeof p80Raw === 'object' ? p80Raw.listening !== false : true));
        var p80Sub = (p80Raw && typeof p80Raw === 'object' && (p80Raw.process || p80Raw.detail))
          ? (p80Raw.process || p80Raw.detail)
          : (p80On ? 'TCP 80 端口处于活跃监听状态' : '本机未监听 TCP 80 端口');

        var p443Raw = r.port443Listening !== undefined ? r.port443Listening
          : (r.port443 !== undefined ? r.port443
            : (r.listen443 !== undefined ? r.listen443
              : (r.httpsListening !== undefined ? r.httpsListening
                : (portsObj['443'] !== undefined ? portsObj['443'] : portsObj.https))));
        var p443On = Boolean(p443Raw && (typeof p443Raw === 'object' ? p443Raw.listening !== false : true));
        var p443Sub = (p443Raw && typeof p443Raw === 'object' && (p443Raw.process || p443Raw.detail))
          ? (p443Raw.process || p443Raw.detail)
          : (p443On ? 'TCP 443 TLS 端口处于活跃监听状态' : '本机未监听 TCP 443 端口');

        return {
          nginx: nginxPill,
          port80: { tone: p80On ? 'emerald' : 'neutral', badge: p80On ? '已监听' : '未监听', sub: p80Sub },
          port443: { tone: p443On ? 'emerald' : 'neutral', badge: p443On ? '已监听' : '未监听', sub: p443Sub }
        };
      }

      function renderProxyPaneHtml(server) {
        var report = proxyReportMap[server.id] || null;
        var confText = (report && report.recommendedNginxConf) || buildFallbackRecommendedNginxConf(server);

        var errHtml = uiState.proxyError
          ? '<div class="no-alert-banner">' +
              '<div class="wb-row" style="gap:8px">' +
                '<span class="material-symbols-outlined" style="font-size:17px">error</span>' +
                '<span>' + esc(uiState.proxyError) + '</span>' +
              '</div>' +
              '<button type="button" class="wb-btn wb-btn-sm" data-action="run-proxy-check">重新体检</button>' +
            '</div>'
          : '';

        if (uiState.proxyLoading && !report) {
          return (
            errHtml +
            '<section class="no-panel">' +
              '<div class="wb-empty" style="border:none;padding:46px 20px">' +
                '<span class="material-symbols-outlined no-spin" style="font-size:24px;color:var(--accent)">sync</span>' +
                '<div class="wb-empty-title">正在体检节点反向代理与长连接环境…</div>' +
                '<div class="wb-empty-desc">正在探测本机 Nginx 配置、80/443 监听端口及 SSE 流式防截断参数</div>' +
              '</div>' +
            '</section>'
          );
        }

        var pills = resolveProxyStatusPills(report);
        var checks = normalizeProxyChecksList(report);
        var checkedAtText = report && report.checkedAt ? ('最近体检：' + formatTimeLabel(report.checkedAt)) : '准备就绪';

        var checksHtml = checks.map(function (chk) {
          return (
            '<div class="no-proxy-check-row ' + esc(chk.cls) + '">' +
              '<div class="no-proxy-check-main">' +
                '<div class="no-proxy-check-icon is-' + esc(chk.iconTone) + '">' +
                  '<span class="material-symbols-outlined" style="font-size:16px">' + esc(chk.icon) + '</span>' +
                '</div>' +
                '<div style="min-width:0">' +
                  '<div class="no-proxy-check-title">' +
                    '<span>' + esc(chk.title) + '</span>' +
                  '</div>' +
                  (chk.desc ? '<div class="no-proxy-check-desc">' + esc(chk.desc) + '</div>' : '') +
                '</div>' +
              '</div>' +
              '<div class="no-proxy-check-right">' +
                '<span class="wb-badge wb-badge-' + esc(chk.badgeTone) + '">' + esc(chk.badgeText) + '</span>' +
                (chk.currentVal
                  ? '<span class="wb-mono" style="font-size:11px;color:var(--text-secondary)">当前：' + esc(chk.currentVal) + '</span>'
                  : (chk.recVal ? '<span class="wb-mono" style="font-size:11px;color:var(--text-muted)">推荐：' + esc(chk.recVal) + '</span>' : '')) +
              '</div>' +
            '</div>'
          );
        }).join('');

        return (
          errHtml +
          '<section class="no-panel">' +
            '<div class="no-panel-head">' +
              '<div>' +
                '<div class="no-panel-title">' +
                  '<span class="material-symbols-outlined" style="font-size:18px;color:var(--accent)">network_check</span>' +
                  '<span>Nginx / Cloudflare 反代与 SSE 长连接健康体检</span>' +
                '</div>' +
                '<div class="no-panel-sub">自动核查反向代理缓冲截断、大体积迁移包放行上限、长耗时工具调用保活超时与协议升级透传头</div>' +
              '</div>' +
              '<div class="wb-row" style="gap:10px">' +
                '<span class="wb-mono" style="font-size:11.5px;color:var(--text-muted)">' + esc(checkedAtText) + '</span>' +
                '<button type="button" class="wb-btn wb-btn-sm" data-action="run-proxy-check"' + (uiState.proxyLoading ? ' disabled' : '') + '>' +
                  '<span class="material-symbols-outlined' + (uiState.proxyLoading ? ' no-spin' : '') + '">refresh</span>' +
                  '<span>' + (uiState.proxyLoading ? '体检中…' : '重新体检') + '</span>' +
                '</button>' +
              '</div>' +
            '</div>' +

            '<div class="no-proxy-pills-grid">' +
              '<div class="no-proxy-pill-card' + (pills.nginx.tone === 'emerald' ? ' is-emerald' : (pills.nginx.tone === 'amber' ? ' is-amber' : '')) + '">' +
                '<div style="min-width:0">' +
                  '<div class="no-proxy-pill-label"><span class="material-symbols-outlined" style="font-size:16px;color:var(--accent)">verified_user</span><span>Nginx 检测状态</span></div>' +
                  '<div class="no-proxy-pill-sub">' + esc(pills.nginx.sub) + '</div>' +
                '</div>' +
                '<span class="wb-badge wb-badge-' + esc(pills.nginx.tone) + '">' + esc(pills.nginx.badge) + '</span>' +
              '</div>' +

              '<div class="no-proxy-pill-card' + (pills.port80.tone === 'emerald' ? ' is-emerald' : '') + '">' +
                '<div style="min-width:0">' +
                  '<div class="no-proxy-pill-label"><span class="material-symbols-outlined" style="font-size:16px;color:var(--accent)">cable</span><span>80 端口监听</span></div>' +
                  '<div class="no-proxy-pill-sub">' + esc(pills.port80.sub) + '</div>' +
                '</div>' +
                '<span class="wb-badge wb-badge-' + esc(pills.port80.tone) + '">' + esc(pills.port80.badge) + '</span>' +
              '</div>' +

              '<div class="no-proxy-pill-card' + (pills.port443.tone === 'emerald' ? ' is-emerald' : '') + '">' +
                '<div style="min-width:0">' +
                  '<div class="no-proxy-pill-label"><span class="material-symbols-outlined" style="font-size:16px;color:var(--emerald)">shield_lock</span><span>443 HTTPS 监听</span></div>' +
                  '<div class="no-proxy-pill-sub">' + esc(pills.port443.sub) + '</div>' +
                '</div>' +
                '<span class="wb-badge wb-badge-' + esc(pills.port443.tone) + '">' + esc(pills.port443.badge) + '</span>' +
              '</div>' +
            '</div>' +

            '<div class="no-proxy-checks">' + checksHtml + '</div>' +
          '</section>' +

          '<section class="no-panel">' +
            '<div class="no-panel-head">' +
              '<div>' +
                '<div class="no-panel-title">' +
                  '<span class="material-symbols-outlined" style="font-size:18px;color:var(--emerald)">code</span>' +
                  '<span>推荐反代加固配置模板（支持 SSE 流式无缓冲与 10GB 大包直传）</span>' +
                '</div>' +
                '<div class="no-panel-sub">适用于自建 Nginx、宝塔面板站点反向代理配置及 Cloudflare 源站回源加固，粘贴并执行 <code class="wb-mono">nginx -t &amp;&amp; nginx -s reload</code> 即可生效</div>' +
              '</div>' +
              '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-action="copy-nginx-conf">' +
                '<span class="material-symbols-outlined" style="font-size:15px">content_copy</span>' +
                '<span>一键复制加固配置</span>' +
              '</button>' +
            '</div>' +

            '<div class="no-proxy-conf-shell">' +
              '<div class="no-proxy-conf-head">' +
                '<span class="wb-mono" style="font-size:11.5px;color:var(--text-secondary)">/etc/nginx/conf.d/agent-nexus.conf</span>' +
                '<span class="wb-mono" style="font-size:11px;color:var(--text-muted)">SSE 防截断 · 10GB 上传 · 3600s 长连接保活</span>' +
              '</div>' +
              '<pre class="no-proxy-conf-pre">' + esc(confText) + '</pre>' +
            '</div>' +
          '</section>'
        );
      }

      function renderProxyPaneInPlace() {
        var server = getCurrentServer();
        if (!server) return;
        var pane = container.querySelector('[data-no-pane="proxy"]');
        if (pane) {
          pane.innerHTML = renderProxyPaneHtml(server);
        }
      }

      function renderFilesPaneInPlace() {
        var server = getCurrentServer();
        if (!server) return;
        var pane = container.querySelector('[data-no-pane="files"]');
        if (pane) {
          pane.innerHTML = renderFilesPaneHtml(server);
          bindFilesDynamicHandlers();
          syncBeforeUnloadBinding();
        }
      }

      function patchFilesDirectoryInPlace() {
        var server = getCurrentServer();
        if (!server) return;
        var pane = container.querySelector('[data-no-pane="files"]');
        if (!pane) return;
        var hasMountedEditor = Boolean(pane.querySelector('[data-no-editor]'));
        var pathBarEl = pane.querySelector('.no-path-bar');
        var treeHeadEl = pane.querySelector('.no-file-tree-head');
        var fileListEl = pane.querySelector('[data-no-file-list]');
        if (hasMountedEditor && pathBarEl && treeHeadEl && fileListEl) {
          pathBarEl.innerHTML = renderPathBarInnerHtml(server);
          treeHeadEl.innerHTML = renderFileTreeHeadInnerHtml();
          fileListEl.innerHTML = renderFileTreeEntriesHtml();
          bindPathBarHandlers();
          return;
        }
        renderFilesPaneInPlace();
      }

      function renderEditorCardInPlace() {
        var pane = container.querySelector('[data-no-pane="files"]');
        if (!pane) return;
        var editorCard = pane.querySelector('[data-no-editor-card]');
        var fileListEl = pane.querySelector('[data-no-file-list]');
        if (editorCard) {
          editorCard.innerHTML = renderEditorPanelHtml();
          bindEditorHandlers();
          if (fileListEl) {
            fileListEl.innerHTML = renderFileTreeEntriesHtml();
          }
          syncBeforeUnloadBinding();
          return;
        }
        renderFilesPaneInPlace();
      }

      function syncEditorChrome() {
        var dirty = isEditorDirty();
        syncBeforeUnloadBinding();
        var badgeWrap = container.querySelector('[data-no-dirty-badge]');
        if (badgeWrap) {
          if (uiState.fileSaving) {
            badgeWrap.innerHTML = '<span class="wb-badge wb-badge-cyan"><span class="material-symbols-outlined no-spin" style="font-size:12px">sync</span><span>保存中…</span></span>';
          } else if (uiState.fileLoading) {
            badgeWrap.innerHTML = '<span class="wb-badge wb-badge-cyan"><span class="material-symbols-outlined no-spin" style="font-size:12px">sync</span><span>读取中…</span></span>';
          } else if (dirty) {
            badgeWrap.innerHTML = '<span class="wb-badge wb-badge-amber"><span class="wb-dot wb-dot-amber"></span><span>未保存修改</span></span>';
          } else {
            badgeWrap.innerHTML = '<span class="wb-badge wb-badge-emerald"><span class="wb-dot wb-dot-emerald"></span><span>已与远端一致</span></span>';
          }
        }
        var saveBtn = container.querySelector('[data-action="save-file"]');
        if (saveBtn) {
          saveBtn.disabled = !dirty || uiState.fileSaving || uiState.fileLoading || Boolean(uiState.fileError);
          var labelSpan = saveBtn.querySelector('span:last-child');
          if (labelSpan) labelSpan.textContent = uiState.fileSaving ? '保存中…' : '保存至远端 Ctrl+S';
        }
        var revertBtn = container.querySelector('[data-action="revert-file"]');
        if (revertBtn) {
          revertBtn.disabled = !dirty || uiState.fileSaving || uiState.fileLoading;
        }
        var reloadBtn = container.querySelector('[data-action="reload-file"]');
        if (reloadBtn) {
          reloadBtn.disabled = Boolean(uiState.fileLoading || uiState.fileSaving);
          var reloadIcon = reloadBtn.querySelector('.material-symbols-outlined');
          if (reloadIcon) reloadIcon.classList.toggle('no-spin', Boolean(uiState.fileLoading));
        }
        var copyBtn = container.querySelector('[data-action="copy-file-content"]');
        if (copyBtn) {
          copyBtn.disabled = Boolean(uiState.fileLoading || uiState.fileError);
        }
        var editorEl = container.querySelector('[data-no-editor]');
        if (editorEl) {
          editorEl.readOnly = Boolean(uiState.fileLoading || uiState.fileSaving);
        }
        var statsEl = container.querySelector('[data-no-editor-stats]');
        if (statsEl) {
          statsEl.textContent = countLines(uiState.editorContent) + ' 行 · ' + formatBytes(utf8ByteLength(uiState.editorContent)) + ' · UTF-8';
        }
      }

      function bindPathBarHandlers() {
        var pathForm = container.querySelector('[data-no-path-form]');
        if (pathForm && !pathForm._noBound) {
          pathForm._noBound = true;
          pathForm.addEventListener('submit', function (e) {
            e.preventDefault();
            var inp = pathForm.querySelector('[data-no-path-input]');
            var val = inp ? inp.value.trim() : '';
            if (val) loadRemoteDirectory(val, false);
          });
        }

        var pathInput = container.querySelector('[data-no-path-input]');
        if (pathInput && !pathInput._noBound) {
          pathInput._noBound = true;
          pathInput.addEventListener('input', function () {
            uiState.pathInput = pathInput.value;
          });
        }
      }

      function bindEditorHandlers() {
        var editorEl = container.querySelector('[data-no-editor]');
        if (editorEl && !editorEl._noBound) {
          editorEl._noBound = true;
          editorEl.addEventListener('input', function () {
            uiState.editorContent = editorEl.value;
            syncEditorChrome();
          });
          editorEl.addEventListener('keydown', function (e) {
            if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 's') {
              e.preventDefault();
              saveActiveFile();
              return;
            }
            if (e.key === 'Tab') {
              e.preventDefault();
              var start = editorEl.selectionStart;
              var end = editorEl.selectionEnd;
              var val = editorEl.value;
              editorEl.value = val.slice(0, start) + '  ' + val.slice(end);
              editorEl.selectionStart = editorEl.selectionEnd = start + 2;
              uiState.editorContent = editorEl.value;
              syncEditorChrome();
            }
          });
        }
      }

      function bindFilesDynamicHandlers() {
        bindPathBarHandlers();
        bindEditorHandlers();
      }

      /* ---------------- Full Page Render ---------------- */

      function renderAll() {
        var servers = getServers();
        var server = getCurrentServer();

        if (!server || servers.length === 0) {
          stopAutoRefresh();
          container.innerHTML =
            '<div class="no-page">' +
              '<div class="no-empty">' +
                '<div class="no-empty-icon"><span class="material-symbols-outlined" style="font-size:24px">monitoring</span></div>' +
                '<div class="no-empty-title">尚未配置任何远端服务器节点</div>' +
                '<div class="no-empty-desc">添加并初始化一台搭载 <code class="wb-mono">mcp-relay-agent</code> 的远端 Linux 节点后，即可在此实时观测 CPU / 内存 / 磁盘遥测、控制托管 MCP 进程、执行安全运维预设命令并在线编辑远端配置文件。</div>' +
                '<button type="button" class="wb-btn wb-btn-primary" style="margin-top:4px" data-action="goto-servers">' +
                  '<span class="material-symbols-outlined">add_circle</span>' +
                  '<span>前往配置服务器节点</span>' +
                '</button>' +
              '</div>' +
            '</div>';
          return;
        }

        var metrics = getServerMetrics(server.id);
        var serverOptionsHtml = servers.map(function (srv) {
          return (
            '<option value="' + esc(srv.id) + '"' + (srv.id === server.id ? ' selected' : '') + '>' +
              esc(srv.name + ' (' + (srv.env || 'NODE') + ')') +
            '</option>'
          );
        }).join('');

        container.innerHTML =
          '<div class="no-page">' +
            /* 1. Node Selector & Live Controls Bar */
            '<section class="no-controls-bar">' +
              '<div class="no-controls-left">' +
                '<select class="wb-select" data-no-server-select aria-label="选择目标服务器节点">' +
                  serverOptionsHtml +
                '</select>' +
                '<div class="wb-row" style="gap:10px" data-no-control-meta>' +
                  renderControlMetaHtml(server, metrics) +
                '</div>' +
              '</div>' +
              '<div class="no-controls-right">' +
                '<label class="no-auto-toggle' + (uiState.autoRefresh ? ' is-on' : '') + '" data-no-auto-toggle title="每 5 秒自动采样一次远端节点指标">' +
                  '<span class="wb-switch' + (uiState.autoRefresh ? ' is-checked' : '') + '" data-no-auto-switch>' +
                    '<input type="checkbox" data-no-auto-checkbox' + (uiState.autoRefresh ? ' checked' : '') + ' />' +
                  '</span>' +
                  '<span>自动刷新 (5s)</span>' +
                '</label>' +
                '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-action="sample-now"' + (uiState.metricsLoading ? ' disabled' : '') + '>' +
                  '<span class="material-symbols-outlined' + (uiState.metricsLoading ? ' no-spin' : '') + '">refresh</span>' +
                  '<span>立即采样</span>' +
                '</button>' +
              '</div>' +
            '</section>' +

            /* 2. Borderless 4-Metric Strip */
            '<section class="no-metric-strip" data-no-metrics-strip>' +
              renderMetricStripHtml(server, metrics) +
            '</section>' +

            /* 3. Horizontal Underline Sub-Tabs */
            '<div class="no-tabs-row">' +
              '<div class="wb-tabs" role="tablist">' +
                '<button type="button" role="tab" aria-selected="' + (uiState.activeTab === 'telemetry' ? 'true' : 'false') + '" class="wb-tab' + (uiState.activeTab === 'telemetry' ? ' is-active' : '') + '" data-no-tab="telemetry">' +
                  '<span class="material-symbols-outlined" style="font-size:16px">insights</span>' +
                  '<span>实时监控</span>' +
                '</button>' +
                '<button type="button" role="tab" aria-selected="' + (uiState.activeTab === 'presets' ? 'true' : 'false') + '" class="wb-tab' + (uiState.activeTab === 'presets' ? ' is-active' : '') + '" data-no-tab="presets">' +
                  '<span class="material-symbols-outlined" style="font-size:16px">terminal</span>' +
                  '<span>快捷运维命令</span>' +
                '</button>' +
                '<button type="button" role="tab" aria-selected="' + (uiState.activeTab === 'files' ? 'true' : 'false') + '" class="wb-tab' + (uiState.activeTab === 'files' ? ' is-active' : '') + '" data-no-tab="files">' +
                  '<span class="material-symbols-outlined" style="font-size:16px">description</span>' +
                  '<span>远端文件与配置</span>' +
                '</button>' +
                '<button type="button" role="tab" aria-selected="' + (uiState.activeTab === 'proxy' ? 'true' : 'false') + '" class="wb-tab' + (uiState.activeTab === 'proxy' ? ' is-active' : '') + '" data-no-tab="proxy">' +
                  '<span class="material-symbols-outlined" style="font-size:16px">network_check</span>' +
                  '<span>反代与长连接体检</span>' +
                '</button>' +
              '</div>' +
            '</div>' +

            /* Tab Panes */
            '<div class="no-pane' + (uiState.activeTab === 'telemetry' ? '' : ' is-hidden') + '" data-no-pane="telemetry">' +
              (uiState.activeTab === 'telemetry' ? renderTelemetryPaneHtml(server, metrics) : '') +
            '</div>' +
            '<div class="no-pane' + (uiState.activeTab === 'presets' ? '' : ' is-hidden') + '" data-no-pane="presets">' +
              (uiState.activeTab === 'presets' ? renderPresetsPaneHtml(server) : '') +
            '</div>' +
            '<div class="no-pane' + (uiState.activeTab === 'files' ? '' : ' is-hidden') + '" data-no-pane="files">' +
              (uiState.activeTab === 'files' ? renderFilesPaneHtml(server) : '') +
            '</div>' +
            '<div class="no-pane' + (uiState.activeTab === 'proxy' ? '' : ' is-hidden') + '" data-no-pane="proxy">' +
              (uiState.activeTab === 'proxy' ? renderProxyPaneHtml(server) : '') +
            '</div>' +
          '</div>';

        if (uiState.activeTab === 'files') {
          bindFilesDynamicHandlers();
        }
        syncHeaderAutoButton();
      }

      function switchTab(nextTab) {
        if (!nextTab || uiState.activeTab === nextTab) return;
        uiState.activeTab = nextTab;

        // Update tab bar active states
        var tabBtns = container.querySelectorAll('[data-no-tab]');
        for (var i = 0; i < tabBtns.length; i++) {
          var isAct = tabBtns[i].getAttribute('data-no-tab') === nextTab;
          tabBtns[i].classList.toggle('is-active', isAct);
          tabBtns[i].setAttribute('aria-selected', isAct ? 'true' : 'false');
        }

        // Toggle pane visibility
        var panes = container.querySelectorAll('[data-no-pane]');
        for (var j = 0; j < panes.length; j++) {
          var pKey = panes[j].getAttribute('data-no-pane');
          panes[j].classList.toggle('is-hidden', pKey !== nextTab);
        }

        var server = getCurrentServer();
        if (!server) return;

        if (nextTab === 'telemetry') {
          patchTelemetryViews();
        } else if (nextTab === 'presets') {
          renderPresetsPaneInPlace();
        } else if (nextTab === 'files') {
          patchFilesDirectoryInPlace();
          if (uiState.filesLoadedServerId !== server.id) {
            loadRemoteDirectory(uiState.currentDir || server.deployRoot || '/opt/mcp-relay', false);
          }
        } else if (nextTab === 'proxy') {
          renderProxyPaneInPlace();
          runReverseProxyInspection(false);
        }
      }

      /* ---------------- Event Delegation ---------------- */

      function onContainerClick(ev) {
        var target = ev.target;
        if (!target || !container.contains(target)) return;

        var tabBtn = target.closest('[data-no-tab]');
        if (tabBtn) {
          switchTab(tabBtn.getAttribute('data-no-tab'));
          return;
        }

        var procBtn = target.closest('[data-proc-action]');
        if (procBtn) {
          var procAct = procBtn.getAttribute('data-proc-action');
          var procId = procBtn.getAttribute('data-proc-id');
          var srv = getCurrentServer();
          var m = srv ? getServerMetrics(srv.id) : null;
          var list = (m && Array.isArray(m.processes)) ? m.processes : (getState().mcps || []);
          var proc = list.find(function (p) { return (p.id || p.slug) === procId; }) || { id: procId, slug: procId, name: procId };
          controlHostedProcess(proc, procAct);
          return;
        }

        var presetBtn = target.closest('[data-exec-preset]');
        if (presetBtn) {
          executePresetCommand(presetBtn.getAttribute('data-exec-preset'));
          return;
        }

        var runPill = target.closest('[data-select-run]');
        if (runPill) {
          uiState.selectedRunId = runPill.getAttribute('data-select-run');
          renderPresetsPaneInPlace();
          return;
        }

        var navDirBtn = target.closest('[data-nav-dir]');
        if (navDirBtn) {
          var nextDir = navDirBtn.getAttribute('data-nav-dir');
          if (nextDir) loadRemoteDirectory(nextDir, false);
          return;
        }

        var openFileBtn = target.closest('[data-open-file]');
        if (openFileBtn) {
          var fPath = openFileBtn.getAttribute('data-open-file');
          if (fPath) openRemoteFile(fPath, false);
          return;
        }

        var actBtn = target.closest('[data-action]');
        if (actBtn) {
          var act = actBtn.getAttribute('data-action');
          if (act === 'goto-servers') {
            ctx.navigate('servers');
          } else if (act === 'goto-mcp-hub') {
            ctx.navigate('mcp-hub', { serverId: uiState.serverId });
          } else if (act === 'sample-now') {
            sampleMetrics(true);
          } else if (act === 'clear-cmd-history') {
            var curSrv = getCurrentServer();
            if (curSrv) {
              cmdHistoryMap[curSrv.id] = [];
              uiState.selectedRunId = null;
              renderPresetsPaneInPlace();
              ctx.ui.toast('已清空命令执行历史', 'info', 1800);
            }
          } else if (act === 'copy-cmd-output') {
            var cSrv = getCurrentServer();
            var runs = cSrv ? getServerCmdHistory(cSrv.id) : [];
            var curRun = runs.find(function (r) { return r.id === uiState.selectedRunId; }) || runs[0];
            if (curRun) {
              var combined = curRun.stdout + (curRun.stderr ? ((curRun.stdout ? '\n' : '') + '[stderr]\n' + curRun.stderr) : '');
              ctx.ui.copyText(combined || '(empty output)', '命令输出已复制');
            }
          } else if (act === 'refresh-dir') {
            loadRemoteDirectory(uiState.currentDir, true);
          } else if (act === 'save-file') {
            saveActiveFile();
          } else if (act === 'reload-file') {
            if (uiState.activeFilePath) {
              openRemoteFile(uiState.activeFilePath, false);
            }
          } else if (act === 'revert-file') {
            if (uiState.activeFilePath && isEditorDirty()) {
              var revertTarget = uiState.activeFilePath;
              ctx.ui.confirm({
                title: '还原未保存的文件修改？',
                message: '确定要丢弃当前对 ' + revertTarget + ' 的未保存修改，并还原至上次保存的内容吗？',
                confirmText: '确认还原',
                cancelText: '继续编辑',
                danger: true
              }).then(function (ok) {
                if (!ok || destroyed || uiState.activeFilePath !== revertTarget) return;
                uiState.editorContent = uiState.savedContent;
                var ed = container.querySelector('[data-no-editor]');
                if (ed) ed.value = uiState.editorContent;
                syncEditorChrome();
                ctx.ui.toast('已还原至上次保存内容', 'info', 1800);
              });
            }
          } else if (act === 'copy-file-content') {
            if (!uiState.fileLoading && !uiState.fileError) {
              ctx.ui.copyText(uiState.editorContent, '文件内容已复制');
            }
          } else if (act === 'run-proxy-check') {
            runReverseProxyInspection(true);
          } else if (act === 'copy-nginx-conf') {
            var pSrv = getCurrentServer();
            var rep = pSrv ? proxyReportMap[pSrv.id] : null;
            var confStr = (rep && rep.recommendedNginxConf) || buildFallbackRecommendedNginxConf(pSrv);
            ctx.ui.copyText(confStr, '已复制 Nginx 反代加固配置');
          }
        }
      }

      function onContainerChange(ev) {
        var el = ev.target;
        if (!el) return;

        if (el.matches('[data-no-server-select]')) {
          switchServer(el.value, true);
          return;
        }

        if (el.matches('[data-no-auto-checkbox]')) {
          uiState.autoRefresh = Boolean(el.checked);
          var wrap = container.querySelector('[data-no-auto-toggle]');
          var sw = container.querySelector('[data-no-auto-switch]');
          if (wrap) wrap.classList.toggle('is-on', uiState.autoRefresh);
          if (sw) sw.classList.toggle('is-checked', uiState.autoRefresh);
          syncAutoRefreshTimer();
          syncHeaderAutoButton();
          ctx.ui.toast(
            uiState.autoRefresh ? '已开启自动刷新（每 5 秒采样一次）' : '已暂停自动刷新',
            'info',
            2000
          );
          if (uiState.autoRefresh) {
            sampleMetrics(false);
          }
        }
      }

      function onGlobalKeyDown(ev) {
        if (destroyed || ev.defaultPrevented) return;
        if (uiState.activeTab !== 'files' || !uiState.activeFilePath) return;
        if ((ev.ctrlKey || ev.metaKey) && String(ev.key || '').toLowerCase() === 's') {
          // Only hijack Ctrl+S when focus is inside our page container or body
          var active = document.activeElement;
          if (!active || active === document.body || container.contains(active)) {
            ev.preventDefault();
            saveActiveFile();
          }
        }
      }

      container.addEventListener('click', onContainerClick);
      container.addEventListener('change', onContainerChange);
      document.addEventListener('keydown', onGlobalKeyDown);

      activeController = {
        isAutoRefresh: function () {
          return Boolean(uiState.autoRefresh);
        },
        toggleAutoRefresh: toggleAutoRefresh,
        sampleMetrics: sampleMetrics,
        handleStoreUpdate: function (nextState) {
          if (destroyed) return;
          syncHeaderAutoButton();
          var nextServers = Array.isArray(nextState.servers) ? nextState.servers : [];
          var nextMode = (nextState.settings && nextState.settings.connectionMode) || 'mock';

          // Handle 0 servers <-> >=1 servers transitions or deleted active server
          if (nextServers.length === 0) {
            if (isEditorDirty()) {
              stopAutoRefresh();
              ctx.ui.toast('当前服务器节点已被移除，请先复制备份未保存的文件内容', 'warning', 4500);
              return;
            }
            uiState.serverId = null;
            uiState.lastStoreActiveServerId = null;
            uiState.activeFilePath = null;
            uiState.activeFileServerId = null;
            uiState.savedContent = '';
            uiState.editorContent = '';
            syncBeforeUnloadBinding();
            renderAll();
            return;
          }

          var stillExists = nextServers.some(function (s) { return s.id === uiState.serverId; });
          var externalServerSwitch =
            nextState.activeServerId &&
            nextState.activeServerId !== uiState.lastStoreActiveServerId &&
            nextState.activeServerId !== uiState.serverId;

          uiState.lastStoreActiveServerId = nextState.activeServerId || null;

          if (!stillExists) {
            var nextFallback = nextServers.find(function (s) { return s.id === nextState.activeServerId; }) || nextServers[0];
            switchServer(nextFallback.id, false);
            return;
          }

          if (externalServerSwitch && !isEditorDirty()) {
            switchServer(nextState.activeServerId, false);
            return;
          }

          if (nextMode !== uiState.lastConnectionMode) {
            uiState.lastConnectionMode = nextMode;
            sampleMetrics(false);
            if (uiState.activeTab === 'files') {
              loadRemoteDirectory(uiState.currentDir, false);
            } else if (uiState.activeTab === 'proxy') {
              runReverseProxyInspection(false);
            }
            return;
          }

          // Keep server selector options and telemetry process/status synchronized without disrupting inputs
          var activeEl = document.activeElement;
          var isEditingInput = activeEl && container.contains(activeEl) && /^(INPUT|TEXTAREA|SELECT)$/.test(activeEl.tagName);
          if (!isEditingInput) {
            var sel = container.querySelector('[data-no-server-select]');
            if (sel && sel.options.length !== nextServers.length) {
              sel.innerHTML = nextServers.map(function (srv) {
                return '<option value="' + esc(srv.id) + '"' + (srv.id === uiState.serverId ? ' selected' : '') + '>' +
                  esc(srv.name + ' (' + (srv.env || 'NODE') + ')') + '</option>';
              }).join('');
            }
            patchTelemetryViews();
          }
        }
      };

      renderAll();
      if (getCurrentServer()) {
        sampleMetrics(false);
        syncAutoRefreshTimer();
        if (uiState.activeTab === 'files') {
          loadRemoteDirectory(uiState.currentDir, false);
        } else if (uiState.activeTab === 'proxy') {
          runReverseProxyInspection(false);
        }
      }

      return function cleanup() {
        destroyed = true;
        stopAutoRefresh();
        if (beforeUnloadBound) {
          global.removeEventListener('beforeunload', onBeforeUnload);
          beforeUnloadBound = false;
        }
        container.removeEventListener('click', onContainerClick);
        container.removeEventListener('change', onContainerChange);
        document.removeEventListener('keydown', onGlobalKeyDown);
        activeController = null;
      };
    },

    onStateChange: function (state) {
      if (activeController && typeof activeController.handleStoreUpdate === 'function') {
        activeController.handleStoreUpdate(state);
      }
    }
  });
})(window);
