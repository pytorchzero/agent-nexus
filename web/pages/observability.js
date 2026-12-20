/**
 * MCP Relay — Audit & Alert Center (`pages/observability.js`)
 * Classic zero-build IIFE subpage self-registering via window.MCPRelay.registerPage().
 *
 * Capabilities:
 *  - Borderless 4-metric observability strip (total events, OK rate, error/warn & auth blocks, avg latency + active channels)
 *  - Pure inline SVG activity stacked bar chart + event type & top target breakdown
 *  - Multi-dimensional audit log filtering (search, server, event type, status pills), live remote fetch & CSV/JSON Blob export
 *  - Slide-over audit detail inspector drawer with full raw JSON view & quick-filter pivots
 *  - Server-side Webhook alert channels (Feishu / DingTalk / WeCom / Telegram / Discord / Bark / Generic)
 *    with ${VAULT.KEY} helper chips, URL masking, enable/disable switch, and live CORS-free test dispatch via mcp-relay-agent
 */
(function (global) {
  'use strict';

  if (!global.MCPRelay || typeof global.MCPRelay.registerPage !== 'function') {
    return;
  }

  var STYLE_ID = 'page-observability-styles';

  var EVENT_TYPES = [
    { id: 'tool_call', label: '工具调用', code: 'tool_call', tone: 'cyan', color: 'var(--accent)' },
    { id: 'deploy', label: '部署', code: 'deploy', tone: 'emerald', color: 'var(--emerald)' },
    { id: 'auth_fail', label: '鉴权拦截', code: 'auth_fail', tone: 'rose', color: 'var(--rose)' },
    { id: 'lifecycle', label: '生命周期', code: 'lifecycle', tone: 'violet', color: 'var(--violet)' },
    { id: 'skill_sync', label: 'Skill 同步', code: 'skill_sync', tone: 'cyan', color: 'var(--cyan)' },
    { id: 'cron', label: '定时任务', code: 'cron', tone: 'amber', color: 'var(--amber)' },
    { id: 'ai_diagnose', label: 'AI 诊断', code: 'ai_diagnose', tone: 'violet', color: 'var(--violet)' },
    { id: 'magpie_sync', label: 'Magpie 同步', code: 'magpie_sync', tone: 'emerald', color: 'var(--emerald)' },
    { id: 'migration', label: '整机迁移', code: 'migration', tone: 'cyan', color: 'var(--accent)' }
  ];

  var EVENT_TYPE_MAP = {};
  EVENT_TYPES.forEach(function (t) { EVENT_TYPE_MAP[t.id] = t; });

  var ALERT_CHANNELS = [
    {
      id: 'feishu',
      label: '飞书',
      shortLabel: '飞书',
      tone: 'cyan',
      placeholder: 'https://open.feishu.cn/open-apis/bot/v2/hook/xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',
      secretLabel: '加签密钥 Secret（可选）',
      secretPlaceholder: '例如 ${VAULT.FEISHU_ALERT_SIGN_KEY} 或飞书机器人签名密钥',
      hint: '支持飞书群自定义机器人，填写签名校验 Secret 后由远端 Agent 自动计算 HMAC-SHA256 签名。'
    },
    {
      id: 'dingtalk',
      label: '钉钉',
      shortLabel: '钉钉',
      tone: 'cyan',
      placeholder: 'https://oapi.dingtalk.com/robot/send?access_token=xxxxxxxxxxxxxxxx',
      secretLabel: '加签密钥 SEC...（可选）',
      secretPlaceholder: '例如 ${VAULT.DINGTALK_SIGN_SECRET} 或 SEC 开头的加签密钥',
      hint: '支持钉钉自定义机器人安全加签，远端 Agent 自动追加 timestamp 与 sign 参数发送 Markdown 卡片。'
    },
    {
      id: 'wecom',
      label: '企业微信',
      shortLabel: '企业微信',
      tone: 'emerald',
      placeholder: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=xxxxxxxx-xxxx-xxxx-xxxx',
      secretLabel: '自定义校验 Token（可选）',
      secretPlaceholder: '企业微信群机器人一般无需额外密钥，可留空',
      hint: '支持企业微信群机器人 Webhook，自动封装高亮 Markdown 告警消息并免受浏览器跨域拦截。'
    },
    {
      id: 'telegram',
      label: 'Telegram',
      shortLabel: 'Telegram',
      tone: 'cyan',
      placeholder: 'https://api.telegram.org/bot${VAULT.TELEGRAM_BOT_TOKEN}/sendMessage?chat_id=-1001234567890',
      secretLabel: 'Chat ID 或 Bot Secret（可选）',
      secretPlaceholder: '若 URL 未携带 chat_id，可在此填写目标 Chat ID 或 ${VAULT.TG_CHAT_ID}',
      hint: '支持在 URL 或 Secret 中引用 ${VAULT.KEY}，由远端节点发起 Telegram Bot API 请求。'
    },
    {
      id: 'discord',
      label: 'Discord',
      shortLabel: 'Discord',
      tone: 'violet',
      placeholder: 'https://discord.com/api/webhooks/000000000000000000/xxxxxxxxxxxxxxxxxxxx',
      secretLabel: '可选扩展签名 Secret',
      secretPlaceholder: 'Discord Webhook 通常自带令牌，可留空',
      hint: '自动以 Discord Embed 卡片推送告警，根据 severity 自动区分颜色与字段摘要。'
    },
    {
      id: 'bark',
      label: 'Bark',
      shortLabel: 'Bark',
      tone: 'amber',
      placeholder: 'https://api.day.app/YourDeviceKey/',
      secretLabel: '推送分组 / Auth Token（可选）',
      secretPlaceholder: '可选：自建 Bark 服务的 Bearer Token 或 ${VAULT.BARK_TOKEN}',
      hint: '适用于 iOS Bark 即时推送，自动填充标题、告警正文与分组标识。'
    },
    {
      id: 'generic',
      label: '通用 Webhook',
      shortLabel: '通用',
      tone: 'neutral',
      placeholder: 'https://hooks.example.com/v1/mcp-relay/alerts',
      secretLabel: 'HMAC 签名密钥 / Bearer Token（可选）',
      secretPlaceholder: '例如 ${VAULT.WEBHOOK_SIGNING_SECRET}',
      hint: '向任意 HTTP(S) 端点发送标准 JSON POST 负载，填写 Secret 后附加签名校验头。'
    }
  ];

  var ALERT_CHANNEL_MAP = {};
  ALERT_CHANNELS.forEach(function (c) { ALERT_CHANNEL_MAP[c.id] = c; });

  var ALERT_EVENTS = [
    { id: 'node_offline', label: '节点离线', desc: 'Agent 心跳超时或网关不可达', tone: 'rose' },
    { id: 'mcp_crash', label: 'MCP 崩溃', desc: '子进程异常退出或健康检查连续失败', tone: 'rose' },
    { id: 'auth_fail', label: '鉴权拦截', desc: '检测到非法 Bearer Token 或 401/403 拒绝', tone: 'amber' },
    { id: 'deploy_done', label: '部署完成', desc: '新 MCP 实例上线或更新成功', tone: 'emerald' },
    { id: 'cron_fail', label: '定时任务失败', desc: '远端调度作业执行报错或超时', tone: 'amber' }
  ];

  var ALERT_EVENT_MAP = {};
  ALERT_EVENTS.forEach(function (e) { ALERT_EVENT_MAP[e.id] = e; });

  /* ---------------- Shared Formatting & Security Helpers ---------------- */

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

  function isEnLang(ctx) {
    if (window.MCPRelayI18n && typeof window.MCPRelayI18n.isEn === 'function') {
      return window.MCPRelayI18n.isEn();
    }
    var st = ctx && ctx.store && typeof ctx.store.getState === 'function' ? ctx.store.getState() : null;
    return Boolean(st && st.settings && st.settings.language === 'en-US');
  }

  function formatRelative(iso) {
    if (global.MCPRelay && global.MCPRelay.ui && typeof global.MCPRelay.ui.formatRelativeTime === 'function') {
      return global.MCPRelay.ui.formatRelativeTime(iso);
    }
    return iso ? String(iso) : '从未';
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function formatTimestampShort(iso) {
    if (!iso) return '--';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return (
      pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
      pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds())
    );
  }

  function formatHourMinute(ms) {
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '--:--';
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function formatFileStamp() {
    var d = new Date();
    return (
      d.getFullYear() +
      pad2(d.getMonth() + 1) +
      pad2(d.getDate()) + '-' +
      pad2(d.getHours()) +
      pad2(d.getMinutes())
    );
  }

  function maskSegment(seg) {
    var s = String(seg || '');
    if (s.indexOf('${VAULT.') >= 0) return s;
    if (s.length <= 8) return '••••';
    return s.slice(0, 4) + '••••' + s.slice(-4);
  }

  function maskWebhookUrl(rawUrl) {
    var str = String(rawUrl || '').trim();
    if (!str) return '未配置 Webhook URL';
    if (/^\$\{VAULT\.[A-Z0-9_]+\}$/.test(str)) return str;
    try {
      var parsed = new URL(str);
      var pathParts = parsed.pathname.split('/').map(function (part, idx, arr) {
        if (!part) return part;
        var rawPart = part;
        try { rawPart = decodeURIComponent(part); } catch (_) {}
        if (rawPart.indexOf('${VAULT.') >= 0) return rawPart;
        if (rawPart.indexOf('bot') === 0 && rawPart.indexOf(':') > 3) {
          return 'bot' + maskSegment(rawPart.slice(3));
        }
        if (idx === arr.length - 1 && rawPart.length >= 10) {
          return maskSegment(rawPart);
        }
        if (idx === arr.length - 2 && rawPart.length >= 16) {
          return maskSegment(rawPart);
        }
        return part;
      });
      var maskedQuery = '';
      if (parsed.search) {
        var pairs = parsed.search.slice(1).split('&').map(function (kv) {
          var eq = kv.indexOf('=');
          if (eq < 0) return kv;
          var k = kv.slice(0, eq);
          var v = kv.slice(eq + 1);
          var rawV = v;
          try { rawV = decodeURIComponent(v); } catch (_) {}
          if (rawV.indexOf('${VAULT.') >= 0) {
            return k + '=' + rawV;
          }
          if (/(token|key|secret|sign|auth)/i.test(k)) {
            return k + '=' + maskSegment(rawV);
          }
          return k + '=' + v;
        });
        maskedQuery = '?' + pairs.join('&');
      }
      return parsed.origin + pathParts.join('/') + maskedQuery;
    } catch (_) {
      if (str.length <= 28) return str;
      return str.slice(0, 20) + '••••' + str.slice(-6);
    }
  }

  function getEventTypeMeta(type) {
    return EVENT_TYPE_MAP[type] || {
      id: type || 'other',
      label: type || '其他',
      code: type || 'other',
      tone: 'neutral',
      color: 'var(--text-muted)'
    };
  }

  function getStatusMeta(status, ctx) {
    var en = isEnLang(ctx);
    if (status === 'error') return { label: en ? 'Error' : '错误', shortLabel: en ? 'Error' : '错误', tone: 'rose' };
    if (status === 'warn') return { label: en ? 'Warn' : '告警', shortLabel: en ? 'Warn' : '告警', tone: 'amber' };
    return { label: en ? 'OK' : '正常', shortLabel: en ? 'OK' : '正常', tone: 'emerald' };
  }

  function getChannelMeta(channel) {
    return ALERT_CHANNEL_MAP[channel] || ALERT_CHANNEL_MAP.generic;
  }

  function getEventSubMeta(eventId) {
    return ALERT_EVENT_MAP[eventId] || { id: eventId, label: eventId, desc: '', tone: 'neutral' };
  }

  function csvEscape(val) {
    var s = String(val == null ? '' : val);
    if (/[",\r\n]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function triggerBlobDownload(filename, content, mimeType) {
    var blob = new Blob([content], { type: mimeType });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    global.setTimeout(function () {
      if (a.parentNode) a.parentNode.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
  }

  /* ---------------- Scoped Stitch v2 Airy Styles (Dark + Daylight Light) ---------------- */

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.obs-page { max-width: 1260px; width: 100%; margin: 0 auto; display: flex; flex-direction: column; gap: 24px; }',

      /* Borderless 4-Metric Strip (Stitch v2) */
      '.obs-metric-strip { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); padding: 4px 0 20px; border-bottom: 1px solid var(--border-subtle); }',
      '@media (max-width: 900px) { .obs-metric-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 18px; } }',
      '@media (max-width: 520px) { .obs-metric-strip { grid-template-columns: 1fr; } }',
      '.obs-metric-item { padding: 4px 22px; border-left: 1px solid var(--border-subtle); display: flex; flex-direction: column; gap: 6px; min-width: 0; }',
      '.obs-metric-item:first-child { padding-left: 0; border-left: none; }',
      '@media (max-width: 900px) { .obs-metric-item:nth-child(3) { padding-left: 0; border-left: none; } }',
      '@media (max-width: 520px) { .obs-metric-item { padding-left: 0; border-left: none; } }',
      '.obs-metric-label { font-size: 12px; color: var(--text-muted); display: flex; align-items: center; gap: 6px; }',
      '.obs-metric-val-row { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }',
      '.obs-metric-val { font-family: var(--font-display); font-size: 26px; font-weight: 600; color: var(--text-primary); font-variant-numeric: tabular-nums; line-height: 1.15; }',
      '.obs-metric-val.is-accent { color: var(--accent); }',
      '.obs-metric-val.is-emerald { color: var(--emerald); }',
      '.obs-metric-val.is-amber { color: var(--amber); }',
      '.obs-metric-val.is-rose { color: var(--rose); }',
      '.obs-metric-sub { font-size: 11.5px; color: var(--text-secondary); display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.obs-metric-link { color: var(--accent); font-size: 11.5px; font-weight: 500; display: inline-flex; align-items: center; gap: 4px; }',
      '.obs-metric-link:hover { text-decoration: underline; }',

      /* Horizontal Underline Sub-Tabs */
      '.obs-tab-bar { display: flex; align-items: center; justify-content: space-between; gap: 16px; border-bottom: 1px solid var(--border-default); flex-wrap: wrap; }',
      '.obs-tabs { display: flex; align-items: center; gap: 6px; margin-bottom: -1px; }',
      '.obs-tab { position: relative; padding: 10px 4px 12px; margin-right: 20px; font-size: 13.5px; font-weight: 500; color: var(--text-secondary); display: inline-flex; align-items: center; gap: 8px; border-bottom: 2px solid transparent; transition: color 140ms ease, border-color 140ms ease; white-space: nowrap; }',
      '.obs-tab:hover { color: var(--text-primary); }',
      '.obs-tab.is-active { color: var(--accent); border-bottom-color: var(--accent); }',
      '.obs-tab-en { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); font-weight: 400; }',
      '.obs-tab.is-active .obs-tab-en { color: var(--accent); opacity: 0.8; }',
      '.obs-tab-count { font-family: var(--font-mono); font-size: 11px; padding: 1px 7px; border-radius: 9999px; background: var(--bg-elevated); border: 1px solid var(--border-subtle); color: var(--text-secondary); }',
      '.obs-tab.is-active .obs-tab-count { background: var(--accent-soft); border-color: var(--accent-border); color: var(--accent); }',
      '.obs-tab-meta { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; color: var(--text-muted); padding-bottom: 8px; }',

      /* Panes */
      '.obs-pane { display: flex; flex-direction: column; gap: 22px; }',
      '.obs-pane.is-hidden { display: none !important; }',

      /* Calm Telemetry Cards (2 side-by-side) */
      '.obs-telemetry-grid { display: grid; grid-template-columns: minmax(0, 1.18fr) minmax(0, 1fr); gap: 20px; }',
      '@media (max-width: 1020px) { .obs-telemetry-grid { grid-template-columns: 1fr; } }',
      '.obs-card { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 24px; display: flex; flex-direction: column; gap: 18px; min-width: 0; }',
      'html[data-theme="light"] .obs-card, html[data-theme="light"] .obs-hook-card, html[data-theme="light"] .obs-table-shell { box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }',
      '.obs-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.obs-card-title { font-family: var(--font-display); font-size: 14.5px; font-weight: 600; color: var(--text-primary); display: inline-flex; align-items: center; gap: 8px; }',
      '.obs-card-sub { font-size: 12px; color: var(--text-muted); margin-top: 3px; }',
      '.obs-legend { display: inline-flex; align-items: center; gap: 12px; flex-wrap: wrap; font-size: 11.5px; color: var(--text-secondary); }',
      '.obs-legend-item { display: inline-flex; align-items: center; gap: 5px; }',

      /* SVG Chart Container */
      '.obs-chart-wrap { width: 100%; min-height: 174px; display: flex; align-items: center; justify-content: center; }',
      '.obs-svg { width: 100%; height: 174px; display: block; overflow: visible; }',
      '.obs-bar-col { transition: opacity 120ms ease; }',
      '.obs-bar-col:hover { opacity: 0.85; }',
      '.obs-chart-empty { width: 100%; padding: 44px 16px; border-radius: 8px; background: var(--bg-inset); border: 1px dashed var(--border-default); text-align: center; font-size: 12.5px; color: var(--text-muted); }',

      /* Type Breakdown & Top Targets */
      '.obs-breakdown-list { display: flex; flex-direction: column; gap: 9px; }',
      '.obs-breakdown-row { display: grid; grid-template-columns: 118px minmax(0, 1fr) 48px; align-items: center; gap: 10px; padding: 3px 6px; margin: 0 -6px; border-radius: 6px; cursor: pointer; transition: background 120ms ease; }',
      '.obs-breakdown-row:hover { background: var(--bg-elevated); }',
      '.obs-breakdown-row.is-active { background: var(--accent-soft); }',
      '.obs-breakdown-name { font-size: 12px; color: var(--text-secondary); display: flex; align-items: center; gap: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.obs-bar-track { width: 100%; height: 6px; border-radius: 9999px; background: var(--bg-inset); overflow: hidden; border: 1px solid var(--border-subtle); }',
      '.obs-bar-fill { height: 100%; border-radius: 9999px; transition: width 220ms ease; }',
      '.obs-breakdown-count { font-family: var(--font-mono); font-size: 11.5px; color: var(--text-secondary); text-align: right; font-variant-numeric: tabular-nums; }',
      '.obs-targets-head { font-size: 11.5px; font-weight: 500; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; padding-top: 12px; border-top: 1px solid var(--border-subtle); display: flex; align-items: center; justify-content: space-between; }',
      '.obs-target-list { display: flex; flex-direction: column; gap: 6px; }',
      '.obs-target-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 6px 8px; border-radius: 7px; background: var(--bg-inset); border: 1px solid var(--border-subtle); cursor: pointer; transition: border-color 120ms ease; }',
      '.obs-target-row:hover { border-color: var(--border-strong); }',
      '.obs-target-name { font-family: var(--font-mono); font-size: 11.5px; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; display: inline-flex; align-items: center; gap: 7px; }',
      '.obs-target-meta { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); flex-shrink: 0; display: inline-flex; align-items: center; gap: 8px; }',

      /* Filter Toolbar */
      '.obs-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.obs-toolbar-left { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 260px; flex-wrap: wrap; }',
      '.obs-toolbar-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; flex-shrink: 0; }',
      '.obs-search-wrap { position: relative; flex: 1; min-width: 200px; max-width: 310px; }',
      '.obs-search-wrap .material-symbols-outlined { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); font-size: 16px; color: var(--text-muted); pointer-events: none; }',
      '.obs-search-wrap .wb-input { width: 100%; height: 38px; padding-left: 34px; }',
      '.obs-toolbar .wb-select { width: auto; height: 38px; min-width: 132px; flex-shrink: 0; }',
      '.obs-status-pills { display: inline-flex; align-items: center; gap: 3px; padding: 3px; height: 38px; border-radius: 8px; background: var(--bg-card); border: 1px solid var(--border-default); flex-shrink: 0; }',
      '.obs-status-pill { height: 30px; padding: 0 10px; border-radius: 6px; font-size: 12px; font-weight: 500; color: var(--text-secondary); display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; transition: background 120ms ease, color 120ms ease; }',
      '.obs-status-pill:hover { color: var(--text-primary); }',
      '.obs-status-pill.is-active { background: var(--bg-elevated); color: var(--text-primary); }',
      '.obs-status-pill.is-active[data-status-pill="ok"] { color: var(--emerald); background: var(--emerald-soft); }',
      '.obs-status-pill.is-active[data-status-pill="warn"] { color: var(--amber); background: var(--amber-soft); }',
      '.obs-status-pill.is-active[data-status-pill="error"] { color: var(--rose); background: var(--rose-soft); }',

      /* Export Dropdown */
      '.obs-export-wrap { position: relative; }',
      '.obs-export-menu { position: absolute; top: calc(100% + 6px); right: 0; min-width: 196px; background: var(--bg-card); border: 1px solid var(--border-strong); border-radius: 10px; padding: 6px; z-index: var(--z-dropdown); display: none; box-shadow: 0 12px 30px rgba(0, 0, 0, 0.28); }',
      '.obs-export-wrap.is-open .obs-export-menu { display: flex; flex-direction: column; gap: 2px; }',
      'html[data-theme="light"] .obs-export-menu { box-shadow: 0 12px 28px rgba(15, 23, 42, 0.12); }',
      '.obs-export-item { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; border-radius: 7px; font-size: 12.5px; color: var(--text-primary); text-align: left; transition: background 120ms ease; }',
      '.obs-export-item:hover { background: var(--bg-elevated); }',
      '.obs-export-item-left { display: inline-flex; align-items: center; gap: 8px; }',

      /* Audit Table */
      '.obs-table-shell { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; overflow: hidden; }',
      '.obs-table-head-bar { padding: 14px 20px; border-bottom: 1px solid var(--border-subtle); display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.obs-table-scroll { width: 100%; overflow-x: auto; }',
      '.obs-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }',
      '.obs-table th { text-align: left; padding: 10px 14px; font-family: var(--font-mono); font-size: 11px; font-weight: 500; color: var(--text-muted); background: var(--bg-inset); border-bottom: 1px solid var(--border-subtle); white-space: nowrap; }',
      '.obs-table td { padding: 12px 14px; border-bottom: 1px solid var(--border-subtle); color: var(--text-primary); vertical-align: middle; }',
      '.obs-table tbody tr { cursor: pointer; transition: background 120ms ease; }',
      '.obs-table tbody tr:hover td { background: var(--bg-elevated); }',
      '.obs-table tbody tr:last-child td { border-bottom: none; }',
      '.obs-ts-cell { white-space: nowrap; }',
      '.obs-ts-main { font-family: var(--font-mono); font-size: 12px; color: var(--text-primary); }',
      '.obs-ts-rel { font-size: 11px; color: var(--text-muted); margin-top: 2px; }',
      '.obs-srv-pill { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 6px; font-family: var(--font-mono); font-size: 11px; background: var(--bg-inset); border: 1px solid var(--border-default); color: var(--text-secondary); white-space: nowrap; }',
      '.obs-status-cell { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; font-size: 12px; font-weight: 500; }',
      '.obs-status-cell.is-emerald { color: var(--emerald); }',
      '.obs-status-cell.is-amber { color: var(--amber); }',
      '.obs-status-cell.is-rose { color: var(--rose); }',
      '.obs-latency { font-family: var(--font-mono); font-size: 12px; text-align: right; white-space: nowrap; color: var(--text-secondary); font-variant-numeric: tabular-nums; }',
      '.obs-latency.is-amber { color: var(--amber); }',
      '.obs-latency.is-rose { color: var(--rose); }',
      '.obs-detail-cell { max-width: 280px; color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',

      /* Alerts Tab — Helper Banner, Toolbar & Webhook Cards */
      '.obs-callout { background: var(--bg-card); border: 1px solid var(--border-default); border-left: 3px solid var(--accent); border-radius: 10px; padding: 16px 20px; display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }',
      '.obs-callout-body { display: flex; align-items: flex-start; gap: 12px; flex: 1; min-width: 260px; }',
      '.obs-callout-title { font-size: 13px; font-weight: 600; color: var(--text-primary); margin-bottom: 4px; }',
      '.obs-callout-desc { font-size: 12.5px; color: var(--text-secondary); line-height: 1.6; }',
      '.obs-alerts-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; }',
      '.obs-alerts-toolbar-left { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }',
      '.obs-alerts-toolbar .wb-select { width: auto; height: 38px; min-width: 210px; flex-shrink: 0; }',

      '.obs-hook-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }',
      '@media (max-width: 920px) { .obs-hook-grid { grid-template-columns: 1fr; } }',
      '.obs-hook-card { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 24px; display: flex; flex-direction: column; gap: 16px; transition: border-color 140ms ease, opacity 140ms ease; min-width: 0; }',
      '.obs-hook-card:hover { border-color: var(--border-strong); }',
      '.obs-hook-card.is-disabled { opacity: 0.72; }',
      '.obs-hook-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }',
      '.obs-hook-identity { display: flex; align-items: center; gap: 12px; min-width: 0; }',
      '.obs-hook-icon { width: 38px; height: 38px; border-radius: 10px; background: var(--bg-inset); border: 1px solid var(--border-default); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }',
      '.obs-hook-icon.is-emerald { color: var(--emerald); border-color: var(--emerald-border); background: var(--emerald-soft); }',
      '.obs-hook-icon.is-violet { color: var(--violet); border-color: var(--violet-border); background: var(--violet-soft); }',
      '.obs-hook-icon.is-amber { color: var(--amber); border-color: var(--amber-border); background: var(--amber-soft); }',
      '.obs-hook-icon.is-cyan { color: var(--accent); border-color: var(--accent-border); background: var(--accent-soft); }',
      '.obs-hook-name { font-family: var(--font-display); font-size: 15px; font-weight: 600; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.obs-hook-url-box { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; border-radius: 8px; background: var(--bg-inset); border: 1px solid var(--border-subtle); font-family: var(--font-mono); font-size: 11.5px; color: var(--text-secondary); min-width: 0; }',
      '.obs-hook-url-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }',
      '.obs-hook-events { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
      '.obs-event-chip { font-family: var(--font-mono); font-size: 11px; padding: 3px 8px; border-radius: 6px; background: var(--bg-inset); border: 1px solid var(--border-default); color: var(--text-secondary); display: inline-flex; align-items: center; gap: 5px; }',
      '.obs-hook-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding-top: 12px; border-top: 1px solid var(--border-subtle); flex-wrap: wrap; }',
      '.obs-hook-last { font-size: 11.5px; color: var(--text-muted); display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }',
      '.obs-hook-actions { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }',

      /* Empty State */
      '.obs-empty { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 52px 24px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 12px; }',
      '.obs-empty-icon { width: 46px; height: 46px; border-radius: 12px; background: var(--accent-soft); border: 1px solid var(--accent-border); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; }',
      '.obs-empty-title { font-family: var(--font-display); font-size: 15.5px; font-weight: 600; color: var(--text-primary); }',
      '.obs-empty-desc { font-size: 13px; color: var(--text-secondary); max-width: 480px; line-height: 1.6; }',
      '.obs-empty-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: center; margin-top: 6px; }',

      /* Modal Form & Vault Chips */
      '.obs-form { display: flex; flex-direction: column; gap: 16px; }',
      '.obs-form .wb-input, .obs-form .wb-select { height: 40px; }',
      '.obs-channel-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }',
      '@media (max-width: 560px) { .obs-channel-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }',
      '.obs-channel-opt { padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border-default); background: var(--bg-inset); color: var(--text-secondary); font-size: 12px; font-weight: 500; text-align: center; transition: all 120ms ease; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.obs-channel-opt:hover { border-color: var(--border-strong); color: var(--text-primary); }',
      '.obs-channel-opt.is-active { background: var(--accent-soft); border-color: var(--accent-border); color: var(--accent); }',
      '.obs-vault-chips { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 6px; }',
      '.obs-vault-chip { font-family: var(--font-mono); font-size: 11px; padding: 3px 8px; border-radius: 6px; background: var(--accent-soft); border: 1px solid var(--accent-border); color: var(--accent); display: inline-flex; align-items: center; gap: 4px; transition: opacity 120ms ease; }',
      '.obs-vault-chip:hover { opacity: 0.85; }',
      '.obs-check-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }',
      '@media (max-width: 520px) { .obs-check-grid { grid-template-columns: 1fr; } }',
      '.obs-check-item { display: flex; align-items: flex-start; gap: 9px; padding: 10px 12px; border-radius: 8px; background: var(--bg-inset); border: 1px solid var(--border-default); cursor: pointer; transition: border-color 120ms ease, background 120ms ease; }',
      '.obs-check-item:hover { border-color: var(--border-strong); }',
      '.obs-check-item.is-checked { border-color: var(--accent-border); background: var(--accent-soft); }',
      '.obs-check-item input[type="checkbox"] { margin-top: 2px; accent-color: var(--accent); flex-shrink: 0; }',
      '.obs-check-title { font-size: 12.5px; font-weight: 500; color: var(--text-primary); display: flex; align-items: center; gap: 6px; }',
      '.obs-check-desc { font-size: 11px; color: var(--text-muted); margin-top: 2px; line-height: 1.4; }',
      '.obs-modal-footer { display: flex; align-items: center; justify-content: flex-end; gap: 10px; padding-top: 12px; border-top: 1px solid var(--border-subtle); }',

      /* Drawer Detail Grid */
      '.obs-kv-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }',
      '.obs-kv-box { padding: 10px 12px; border-radius: 8px; background: var(--bg-inset); border: 1px solid var(--border-subtle); min-width: 0; }',
      '.obs-kv-label { font-size: 11px; color: var(--text-muted); margin-bottom: 4px; }',
      '.obs-kv-val { font-size: 12.5px; color: var(--text-primary); word-break: break-all; }'
    ].join('\n');
    document.head.appendChild(style);
  }

  /* ---------------- SVG Telemetry Chart & Breakdown Builders ---------------- */

  function buildActivityBuckets(events) {
    var list = Array.isArray(events) ? events : [];
    var bucketCount = 12;
    var now = Date.now();
    var timestamps = [];
    for (var i = 0; i < list.length; i++) {
      var parsed = Date.parse(list[i].ts);
      if (!isNaN(parsed)) timestamps.push(parsed);
    }

    var maxMs = timestamps.length ? Math.max(now, Math.max.apply(null, timestamps)) : now;
    var minMs = timestamps.length ? Math.min.apply(null, timestamps) : (now - 4 * 3600000);
    var rawSpan = Math.max(3600000, maxMs - minMs);

    // Choose a clean human-friendly range window
    var presetRanges = [
      { ms: 3600000, label: '近 1 小时' },
      { ms: 4 * 3600000, label: '近 4 小时' },
      { ms: 6 * 3600000, label: '近 6 小时' },
      { ms: 12 * 3600000, label: '近 12 小时' },
      { ms: 24 * 3600000, label: '近 24 小时' },
      { ms: 72 * 3600000, label: '近 3 天' },
      { ms: 168 * 3600000, label: '近 7 天' }
    ];
    var chosen = presetRanges[presetRanges.length - 1];
    for (var r = 0; r < presetRanges.length; r++) {
      if (rawSpan <= presetRanges[r].ms * 0.96) {
        chosen = presetRanges[r];
        break;
      }
    }
    var rangeMs = Math.max(chosen.ms, rawSpan * 1.05);
    var startMs = maxMs - rangeMs;
    var stepMs = rangeMs / bucketCount;

    var buckets = [];
    for (var b = 0; b < bucketCount; b++) {
      buckets.push({
        startMs: startMs + b * stepMs,
        endMs: startMs + (b + 1) * stepMs,
        ok: 0,
        warn: 0,
        error: 0,
        total: 0
      });
    }

    for (var j = 0; j < list.length; j++) {
      var ev = list[j];
      var t = Date.parse(ev.ts);
      if (isNaN(t)) continue;
      var idx = Math.floor((t - startMs) / stepMs);
      if (idx < 0) idx = 0;
      if (idx >= bucketCount) idx = bucketCount - 1;
      var bucket = buckets[idx];
      if (ev.status === 'error') bucket.error++;
      else if (ev.status === 'warn') bucket.warn++;
      else bucket.ok++;
      bucket.total++;
    }

    return {
      buckets: buckets,
      rangeLabel: timestamps.length ? chosen.label : '近 4 小时',
      startMs: startMs,
      endMs: maxMs
    };
  }

  function renderActivitySvg(events) {
    var list = Array.isArray(events) ? events : [];
    if (list.length === 0) {
      return '<div class="obs-chart-empty">暂无审计事件数据 — 点击右上角「同步远端审计」从节点拉取日志，或在 Mock 模式下查看趋势。</div>';
    }

    var data = buildActivityBuckets(list);
    var buckets = data.buckets;
    var maxTotal = 1;
    for (var i = 0; i < buckets.length; i++) {
      if (buckets[i].total > maxTotal) maxTotal = buckets[i].total;
    }

    var svgW = 520;
    var svgH = 172;
    var padLeft = 28;
    var padRight = 10;
    var padTop = 14;
    var padBottom = 26;
    var plotW = svgW - padLeft - padRight;
    var plotH = svgH - padTop - padBottom;
    var slotW = plotW / buckets.length;
    var barW = Math.min(26, Math.max(12, slotW * 0.56));

    // Horizontal gridlines (0, mid, max)
    var midVal = Math.ceil(maxTotal / 2);
    var gridLevels = maxTotal > 1 ? [0, midVal, maxTotal] : [0, maxTotal];
    var gridSvg = gridLevels.map(function (lv) {
      var y = padTop + plotH - (lv / maxTotal) * plotH;
      return (
        '<line x1="' + padLeft + '" y1="' + y.toFixed(1) + '" x2="' + (svgW - padRight) + '" y2="' + y.toFixed(1) + '" ' +
          'stroke="var(--border-subtle)" stroke-width="1"' + (lv > 0 ? ' stroke-dasharray="3 3"' : '') + ' />' +
        '<text x="' + (padLeft - 6) + '" y="' + (y + 3.5).toFixed(1) + '" text-anchor="end" fill="var(--text-muted)" font-family="var(--font-mono)" font-size="10">' + lv + '</text>'
      );
    }).join('');

    var barsSvg = buckets.map(function (b, idx) {
      var cx = padLeft + idx * slotW + slotW / 2;
      var x = cx - barW / 2;
      var tooltip = formatHourMinute(b.startMs) + '–' + formatHourMinute(b.endMs) +
        ' · 总计 ' + b.total + ' (正常 ' + b.ok + ', 告警 ' + b.warn + ', 错误 ' + b.error + ')';

      if (b.total === 0) {
        return (
          '<g class="obs-bar-col">' +
            '<title>' + esc(tooltip) + '</title>' +
            '<rect x="' + x.toFixed(1) + '" y="' + (padTop + plotH - 2).toFixed(1) + '" width="' + barW.toFixed(1) + '" height="2" rx="1" fill="var(--border-default)" />' +
          '</g>'
        );
      }

      var segs = [];
      var curY = padTop + plotH;
      var gap = 1.5;
      var parts = [
        { count: b.ok, fill: 'var(--accent)' },
        { count: b.warn, fill: 'var(--amber)' },
        { count: b.error, fill: 'var(--rose)' }
      ].filter(function (p) { return p.count > 0; });

      var totalGap = (parts.length - 1) * gap;
      var maxAvailH = Math.max(4, plotH - totalGap);
      var targetBarH = Math.min(maxAvailH, Math.max(6, (b.total / maxTotal) * maxAvailH));
      var rawHeights = parts.map(function (part) {
        return Math.max(3.5, (part.count / b.total) * targetBarH);
      });
      var sumH = rawHeights.reduce(function (acc, v) { return acc + v; }, 0);
      var scale = sumH > maxAvailH ? (maxAvailH / sumH) : 1;

      parts.forEach(function (part, pIdx) {
        var h = rawHeights[pIdx] * scale;
        curY -= h;
        segs.push(
          '<rect x="' + x.toFixed(1) + '" y="' + curY.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="2.5" fill="' + part.fill + '" />'
        );
        curY -= gap;
      });

      return '<g class="obs-bar-col"><title>' + esc(tooltip) + '</title>' + segs.join('') + '</g>';
    }).join('');

    // X-axis tick labels (start, 1/3, 2/3, end)
    var xTickIndices = [0, 4, 8, buckets.length - 1];
    var xLabelsSvg = xTickIndices.map(function (bi, pos) {
      var b = buckets[bi];
      var cx = padLeft + bi * slotW + slotW / 2;
      var anchor = pos === 0 ? 'start' : (pos === xTickIndices.length - 1 ? 'end' : 'middle');
      var lx = pos === 0 ? padLeft : (pos === xTickIndices.length - 1 ? (svgW - padRight) : cx);
      var label = pos === xTickIndices.length - 1 ? formatHourMinute(b.endMs) : formatHourMinute(b.startMs);
      return '<text x="' + lx.toFixed(1) + '" y="' + (svgH - 6) + '" text-anchor="' + anchor + '" fill="var(--text-muted)" font-family="var(--font-mono)" font-size="10">' + esc(label) + '</text>';
    }).join('');

    return (
      '<svg class="obs-svg" viewBox="0 0 ' + svgW + ' ' + svgH + '" role="img" aria-label="审计事件活跃度趋势图">' +
        gridSvg +
        barsSvg +
        xLabelsSvg +
      '</svg>'
    );
  }

  function renderBreakdownCard(events, activeTypeFilter) {
    var list = Array.isArray(events) ? events : [];
    var typeCounts = {};
    var targetMap = {};

    list.forEach(function (ev) {
      var t = ev.type || 'other';
      typeCounts[t] = (typeCounts[t] || 0) + 1;
      var target = String(ev.target || '').trim();
      if (target) {
        if (!targetMap[target]) {
          targetMap[target] = { target: target, count: 0, totalMs: 0, errors: 0 };
        }
        targetMap[target].count++;
        targetMap[target].totalMs += Number(ev.latencyMs) || 0;
        if (ev.status === 'error' || ev.type === 'auth_fail') targetMap[target].errors++;
      }
    });

    var maxTypeCount = 1;
    EVENT_TYPES.forEach(function (et) {
      if ((typeCounts[et.id] || 0) > maxTypeCount) maxTypeCount = typeCounts[et.id];
    });

    var typeRowsHtml = EVENT_TYPES.map(function (et) {
      var cnt = typeCounts[et.id] || 0;
      var pct = list.length ? Math.round((cnt / maxTypeCount) * 100) : 0;
      var isSelected = activeTypeFilter === et.id;
      return (
        '<div class="obs-breakdown-row' + (isSelected ? ' is-active' : '') + '" data-quick-type="' + esc(et.id) + '" title="点击按 ' + esc(et.label) + ' 筛选">' +
          '<div class="obs-breakdown-name">' +
            '<span class="wb-dot wb-dot-' + esc(et.tone) + '"></span>' +
            '<span>' + esc(et.label) + '</span>' +
          '</div>' +
          '<div class="obs-bar-track">' +
            '<div class="obs-bar-fill" style="width:' + pct + '%;background:' + et.color + '"></div>' +
          '</div>' +
          '<div class="obs-breakdown-count">' + cnt + '</div>' +
        '</div>'
      );
    }).join('');

    var topTargets = Object.keys(targetMap)
      .map(function (k) { return targetMap[k]; })
      .sort(function (a, b) { return b.count - a.count || b.errors - a.errors; })
      .slice(0, 4);

    var topTargetsHtml = topTargets.length === 0
      ? '<div style="font-size:12px;color:var(--text-muted);padding:8px 0">暂无调用目标记录</div>'
      : '<div class="obs-target-list">' + topTargets.map(function (item) {
          var avg = item.count ? Math.round(item.totalMs / item.count) : 0;
          var dotTone = item.errors > 0 ? 'rose' : 'emerald';
          return (
            '<div class="obs-target-row" data-quick-target="' + esc(item.target) + '" title="点击按该目标检索审计记录">' +
              '<span class="obs-target-name">' +
                '<span class="wb-dot wb-dot-' + dotTone + '"></span>' +
                '<span>' + esc(item.target) + '</span>' +
              '</span>' +
              '<span class="obs-target-meta">' +
                '<span>' + avg + 'ms</span>' +
                '<span class="wb-badge wb-badge-' + (item.errors > 0 ? 'rose' : 'neutral') + '" style="padding:1px 6px">' + item.count + ' 次</span>' +
              '</span>' +
            '</div>'
          );
        }).join('') + '</div>';

    return (
      '<div class="obs-card">' +
        '<div class="obs-card-head">' +
          '<div>' +
            '<div class="obs-card-title">' +
              '<span class="material-symbols-outlined" style="font-size:16px;color:var(--accent)">insights</span>' +
              '<span>事件类型分布与高频目标</span>' +
            '</div>' +
            '<div class="obs-card-sub">点击任一类型或目标可快速联动下方审计明细</div>' +
          '</div>' +
          '<span class="wb-badge wb-badge-neutral">' + list.length + ' 条</span>' +
        '</div>' +
        '<div class="obs-breakdown-list">' + typeRowsHtml + '</div>' +
        '<div class="obs-targets-head">' +
          '<span>Top Targets</span>' +
          '<span>平均延迟 / 次数</span>' +
        '</div>' +
        topTargetsHtml +
      '</div>'
    );
  }

  /* ---------------- Page Controller & Registration ---------------- */

  var activeApi = null;

  global.MCPRelay.registerPage({
    id: 'observability',
    group: 'extensions',
    title: '审计与告警',
    enTitle: 'Audit & Alert Center',
    description: '调用审计事件流、趋势遥测与多通道 Webhook 异常告警中心',
    icon: 'vital_signs',
    order: 50,
    shortcut: '9',

    badge: function (state) {
      var events = (state && Array.isArray(state.auditEvents)) ? state.auditEvents : [];
      var hooks = (state && Array.isArray(state.alertWebhooks)) ? state.alertWebhooks : [];
      var alertCount = 0;
      for (var i = 0; i < events.length; i++) {
        if (events[i] && (events[i].status === 'error' || events[i].type === 'auth_fail')) {
          alertCount++;
        }
      }
      if (alertCount > 0) {
        return { text: String(alertCount), tone: 'rose' };
      }
      var enabledHooks = hooks.filter(function (h) { return h && h.enabled; }).length;
      return { text: String(enabledHooks), tone: enabledHooks > 0 ? 'cyan' : 'neutral' };
    },

    headerActions: function () {
      return [
        {
          id: 'obs-add-webhook',
          label: '新增告警通道',
          icon: 'add',
          variant: 'ghost',
          onClick: function () {
            if (activeApi) activeApi.openWebhookModal(null);
          }
        },
        {
          id: 'obs-sync-audit',
          label: '同步远端审计',
          icon: 'sync',
          variant: 'primary',
          onClick: function () {
            if (activeApi) activeApi.syncRemoteAudit();
          }
        }
      ];
    },

    mount: function (container, ctx) {
      injectStyles();

      var initParams = (ctx && ctx.routeParams) || {};
      var uiState = {
        activeTab: initParams.tab === 'alerts' ? 'alerts' : 'audit', // 'audit' | 'alerts'
        search: initParams.search || '',
        serverFilter: initParams.serverId || 'all',
        typeFilter: initParams.type || 'all',
        statusFilter: initParams.status || 'all',
        selectedDispatchServerId: '',
        syncingAudit: false,
        auditPersistent: true,
        autoRefresh: true,
        autoRefreshSec: 5,
        lastAuditSyncAt: null,
        exportMenuOpen: false,
        testingHookIds: {} // hookId -> boolean
      };

      var destroyed = false;
      var lastRenderedAuditSig = '';

      function renderPersistentAuditBadgeHtml(state) {
        var isLive = Boolean(state && state.settings && state.settings.connectionMode === 'live');
        if (!isLive || !uiState.auditPersistent || uiState.activeTab !== 'audit') {
          return '';
        }
        return (
          '<span class="wb-badge wb-badge-emerald" title="审计事件实时落盘保存至服务端 audit-log.jsonl，服务重启后历史记录不丢失">' +
            '<span class="material-symbols-outlined" style="font-size:13px">hard_drive</span>' +
            '服务端持久化日志 (audit-log.jsonl)' +
          '</span>'
        );
      }

      function computeAuditSig(state) {
        var list = getFilteredEvents(state);
        var first = list[0] ? (list[0].id + ':' + list[0].ts) : '';
        var last = list.length > 1 ? (list[list.length - 1].id + ':' + list[list.length - 1].ts) : '';
        var isLive = Boolean(state && state.settings && state.settings.connectionMode === 'live');
        return list.length + '|' + (state.auditEvents ? state.auditEvents.length : 0) + '|' + first + '|' + last + '|' + (isLive ? '1' : '0') + '|' + (uiState.auditPersistent ? '1' : '0');
      }

      function getState() {
        return ctx.store.getState();
      }

      function resolveDefaultDispatchServer(state) {
        var servers = state.servers || [];
        if (uiState.selectedDispatchServerId) {
          var existing = servers.find(function (s) { return s.id === uiState.selectedDispatchServerId; });
          if (existing) return existing;
        }
        var active = ctx.store.getActiveServer ? ctx.store.getActiveServer() : null;
        if (active && active.agentState === 'ready') return active;
        var firstReady = servers.find(function (s) { return s.agentState === 'ready'; });
        return firstReady || active || servers[0] || null;
      }

      function getFilteredEvents(state) {
        var events = Array.isArray(state.auditEvents) ? state.auditEvents : [];
        var q = uiState.search.trim().toLowerCase();
        return events.filter(function (ev) {
          if (!ev) return false;
          if (uiState.serverFilter !== 'all') {
            var matchSrv = ev.serverId === uiState.serverFilter || ev.serverName === uiState.serverFilter;
            if (!matchSrv) return false;
          }
          if (uiState.typeFilter !== 'all' && ev.type !== uiState.typeFilter) {
            return false;
          }
          if (uiState.statusFilter !== 'all' && ev.status !== uiState.statusFilter) {
            return false;
          }
          if (q) {
            var hay = [ev.target, ev.actor, ev.detail, ev.serverName, ev.type, ev.id].join(' ').toLowerCase();
            if (hay.indexOf(q) === -1) return false;
          }
          return true;
        });
      }

      function hasActiveFilters() {
        return Boolean(
          uiState.search.trim() ||
          uiState.serverFilter !== 'all' ||
          uiState.typeFilter !== 'all' ||
          uiState.statusFilter !== 'all'
        );
      }

      /* ---------------- Render Sections ---------------- */

      function renderMetricStripHtml(state) {
        var events = Array.isArray(state.auditEvents) ? state.auditEvents : [];
        var hooks = Array.isArray(state.alertWebhooks) ? state.alertWebhooks : [];

        var total = events.length;
        var okCount = 0;
        var warnCount = 0;
        var errorCount = 0;
        var authFailCount = 0;
        var latencySum = 0;
        var latencyCount = 0;

        for (var i = 0; i < events.length; i++) {
          var ev = events[i];
          if (!ev) continue;
          if (ev.status === 'error') errorCount++;
          else if (ev.status === 'warn') warnCount++;
          else okCount++;
          if (ev.type === 'auth_fail') authFailCount++;
          var ms = Number(ev.latencyMs);
          if (isFinite(ms) && ms > 0) {
            latencySum += ms;
            latencyCount++;
          }
        }

        var anomalyCount = errorCount + warnCount;
        var okRateNum = total > 0 ? (okCount / total) * 100 : null;
        var okRateText = okRateNum !== null ? okRateNum.toFixed(1) + '%' : '--';
        var okTone = okRateNum === null ? '' : (okRateNum >= 95 ? ' is-emerald' : (okRateNum >= 80 ? ' is-amber' : ' is-rose'));

        var anomalyTone = errorCount > 0 ? ' is-rose' : (warnCount > 0 ? ' is-amber' : '');
        var avgLatency = latencyCount > 0 ? Math.round(latencySum / latencyCount) : 0;
        var enabledHooks = hooks.filter(function (h) { return h && h.enabled; }).length;

        return (
          '<div class="obs-metric-strip">' +
            '<div class="obs-metric-item">' +
              '<div class="obs-metric-label">审计事件总数</div>' +
              '<div class="obs-metric-val-row">' +
                '<div class="obs-metric-val">' + total + '</div>' +
              '</div>' +
              '<div class="obs-metric-sub">' +
                '<span>' + (total > 0 ? ('最新事件 ' + esc(formatRelative(events[0].ts))) : '等待同步远端审计日志') + '</span>' +
              '</div>' +
            '</div>' +

            '<div class="obs-metric-item">' +
              '<div class="obs-metric-label">调用成功率</div>' +
              '<div class="obs-metric-val-row">' +
                '<div class="obs-metric-val' + okTone + '">' + okRateText + '</div>' +
              '</div>' +
              '<div class="obs-metric-sub">' +
                '<span>正常 ' + okCount + ' / 共 ' + total + ' 条</span>' +
              '</div>' +
            '</div>' +

            '<div class="obs-metric-item">' +
              '<div class="obs-metric-label">异常 / 鉴权拦截</div>' +
              '<div class="obs-metric-val-row">' +
                '<div class="obs-metric-val' + anomalyTone + '">' + anomalyCount + '</div>' +
                (authFailCount > 0 ? '<span class="wb-badge wb-badge-rose">拦截 ' + authFailCount + '</span>' : '') +
              '</div>' +
              '<div class="obs-metric-sub">' +
                '<span>' + errorCount + ' 错误 · ' + warnCount + ' 告警</span>' +
              '</div>' +
            '</div>' +

            '<div class="obs-metric-item">' +
              '<div class="obs-metric-label">平均调用延迟 · 告警通道</div>' +
              '<div class="obs-metric-val-row">' +
                '<div class="obs-metric-val' + (avgLatency > 500 ? ' is-amber' : ' is-accent') + '">' + (latencyCount > 0 ? (avgLatency + ' ms') : '--') + '</div>' +
              '</div>' +
              '<div class="obs-metric-sub">' +
                '<span class="wb-dot wb-dot-' + (enabledHooks > 0 ? 'emerald' : 'neutral') + '"></span>' +
                '<span>活跃通道 ' + enabledHooks + ' / ' + hooks.length + '</span>' +
                '<button type="button" class="obs-metric-link" data-obs-tab="alerts">管理通道 →</button>' +
              '</div>' +
            '</div>' +
          '</div>'
        );
      }

      function renderTelemetryHtml(state) {
        var filtered = getFilteredEvents(state);
        var activityMeta = buildActivityBuckets(filtered);
        return (
          '<div class="obs-telemetry-grid">' +
            '<div class="obs-card">' +
              '<div class="obs-card-head">' +
                '<div>' +
                  '<div class="obs-card-title">' +
                    '<span class="material-symbols-outlined" style="font-size:16px;color:var(--accent)">vital_signs</span>' +
                    '<span>事件活跃度时间分布</span>' +
                  '</div>' +
                  '<div class="obs-card-sub">' + esc(activityMeta.rangeLabel) + ' · 按 12 个时间桶聚合统计</div>' +
                '</div>' +
                '<div class="obs-legend">' +
                  '<span class="obs-legend-item"><span class="wb-dot wb-dot-accent"></span>正常</span>' +
                  '<span class="obs-legend-item"><span class="wb-dot wb-dot-amber"></span>告警</span>' +
                  '<span class="obs-legend-item"><span class="wb-dot wb-dot-rose"></span>错误</span>' +
                '</div>' +
              '</div>' +
              '<div class="obs-chart-wrap">' + renderActivitySvg(filtered) + '</div>' +
            '</div>' +
            renderBreakdownCard(filtered, uiState.typeFilter) +
          '</div>'
        );
      }

      function renderAuditTableHtml(state) {
        var allEvents = Array.isArray(state.auditEvents) ? state.auditEvents : [];
        var filtered = getFilteredEvents(state);

        if (allEvents.length === 0) {
          return (
            '<div class="obs-empty">' +
              '<div class="obs-empty-icon"><span class="material-symbols-outlined" style="font-size:24px">vital_signs</span></div>' +
              '<div class="obs-empty-title">暂无审计日志记录</div>' +
              '<div class="obs-empty-desc">远端 <code class="wb-mono">mcp-relay-agent</code> 会自动记录工具调用、部署变更、鉴权拦截与定时任务运行日志。点击下方按钮从已就绪节点拉取最新审计流。</div>' +
              '<div class="obs-empty-actions">' +
                '<button type="button" class="wb-btn wb-btn-primary" data-action="sync-remote-audit"' + (uiState.syncingAudit ? ' disabled' : '') + '>' +
                  '<span class="material-symbols-outlined' + (uiState.syncingAudit ? ' wb-spin' : '') + '" style="font-size:16px">sync</span>' +
                  '<span>' + (uiState.syncingAudit ? '正在拉取远端审计…' : '从远端拉取审计') + '</span>' +
                '</button>' +
                '<button type="button" class="wb-btn" data-obs-tab="alerts">' +
                  '<span class="material-symbols-outlined" style="font-size:16px">notifications</span>' +
                  '<span>配置 Webhook 告警通道</span>' +
                '</button>' +
              '</div>' +
            '</div>'
          );
        }

        if (filtered.length === 0) {
          return (
            '<div class="obs-empty" style="padding:38px 20px">' +
              '<span class="material-symbols-outlined" style="font-size:28px;color:var(--text-muted)">filter_list_off</span>' +
              '<div class="obs-empty-title">没有符合当前筛选条件的审计事件</div>' +
              '<div class="obs-empty-desc">当前共保存 ' + allEvents.length + ' 条审计记录，可重置筛选条件查看全部事件。</div>' +
              '<div class="obs-empty-actions">' +
                '<button type="button" class="wb-btn wb-btn-sm" data-action="reset-filters">重置全部筛选</button>' +
              '</div>' +
            '</div>'
          );
        }

        var rowsHtml = filtered.map(function (ev) {
          var typeMeta = getEventTypeMeta(ev.type);
          var stMeta = getStatusMeta(ev.status, ctx);
          var ms = Number(ev.latencyMs) || 0;
          var latCls = ms >= 1000 ? ' is-rose' : (ms >= 150 ? ' is-amber' : '');
          return (
            '<tr data-inspect-event="' + esc(ev.id) + '" title="点击查看完整审计详情与原始 JSON">' +
              '<td class="obs-ts-cell">' +
                '<div class="obs-ts-main">' + esc(formatTimestampShort(ev.ts)) + '</div>' +
                '<div class="obs-ts-rel">' + esc(formatRelative(ev.ts)) + '</div>' +
              '</td>' +
              '<td>' +
                '<span class="obs-srv-pill">' +
                  '<span class="material-symbols-outlined" style="font-size:12px;color:var(--text-muted)">dns</span>' +
                  '<span>' + esc(ev.serverName || ev.serverId || 'workbench') + '</span>' +
                '</span>' +
              '</td>' +
              '<td>' +
                '<span class="wb-badge wb-badge-' + esc(typeMeta.tone) + '">' + esc(typeMeta.label) + '</span>' +
              '</td>' +
              '<td class="wb-mono" style="font-size:12px;color:var(--text-secondary);white-space:nowrap">' + esc(ev.actor || '-') + '</td>' +
              '<td class="wb-mono" style="font-size:12px;color:var(--text-primary);white-space:nowrap">' + esc(ev.target || '-') + '</td>' +
              '<td>' +
                '<span class="obs-status-cell is-' + esc(stMeta.tone) + '">' +
                  '<span class="wb-dot wb-dot-' + esc(stMeta.tone) + '"></span>' +
                  '<span>' + esc(stMeta.shortLabel) + '</span>' +
                '</span>' +
              '</td>' +
              '<td class="obs-latency' + latCls + '">' + ms + ' ms</td>' +
              '<td class="obs-detail-cell">' + esc(ev.detail || '-') + '</td>' +
            '</tr>'
          );
        }).join('');

        return (
          '<div class="obs-table-shell">' +
            '<div class="obs-table-head-bar">' +
              '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">' +
                '<span style="font-family:var(--font-display);font-size:14px;font-weight:600;color:var(--text-primary)">审计事件流</span>' +
                '<span class="wb-badge wb-badge-neutral">显示 ' + filtered.length + ' / ' + allEvents.length + ' 条</span>' +
                (hasActiveFilters() ? '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-action="reset-filters"><span class="material-symbols-outlined" style="font-size:14px">filter_list_off</span><span>清除筛选</span></button>' : '') +
              '</div>' +
              '<span style="font-size:11.5px;color:var(--text-muted)">点击任意行可在右侧抽屉检查完整 JSON 负载</span>' +
            '</div>' +
            '<div class="obs-table-scroll">' +
              '<table class="obs-table">' +
                '<thead>' +
                  '<tr>' +
                    '<th>时间</th>' +
                    '<th>节点</th>' +
                    '<th>事件类型</th>' +
                    '<th>触发者</th>' +
                    '<th>调用目标</th>' +
                    '<th>状态</th>' +
                    '<th style="text-align:right">延迟</th>' +
                    '<th>详情</th>' +
                  '</tr>' +
                '</thead>' +
                '<tbody>' + rowsHtml + '</tbody>' +
              '</table>' +
            '</div>' +
          '</div>'
        );
      }

      function renderAuditPaneHtml(state) {
        var servers = state.servers || [];
        var events = state.auditEvents || [];
        var filteredCount = getFilteredEvents(state).length;

        // Build server filter options including any server present in audit events
        var seenSrv = {};
        var serverOptions = [];
        servers.forEach(function (s) {
          seenSrv[s.id] = true;
          serverOptions.push({ id: s.id, label: s.name + (s.agentState === 'ready' ? '' : ' (' + s.agentState + ')') });
        });
        events.forEach(function (ev) {
          var key = ev.serverId || ev.serverName;
          if (key && !seenSrv[key]) {
            seenSrv[key] = true;
            serverOptions.push({ id: key, label: ev.serverName || key });
          }
        });

        var statusPills = [
          { id: 'all', label: '全部' },
          { id: 'ok', label: '正常' },
          { id: 'warn', label: '告警' },
          { id: 'error', label: '错误' }
        ];

        return (
          '<div data-obs-telemetry>' + renderTelemetryHtml(state) + '</div>' +

          '<div class="obs-toolbar">' +
            '<div class="obs-toolbar-left">' +
              '<div class="obs-search-wrap">' +
                '<span class="material-symbols-outlined">search</span>' +
                '<input type="text" class="wb-input" data-obs-search placeholder="搜索 Target、Actor 或详情..." value="' + esc(uiState.search) + '" />' +
              '</div>' +

              '<select class="wb-select" data-obs-server-filter aria-label="按服务器筛选">' +
                '<option value="all"' + (uiState.serverFilter === 'all' ? ' selected' : '') + '>全部节点</option>' +
                serverOptions.map(function (opt) {
                  return '<option value="' + esc(opt.id) + '"' + (uiState.serverFilter === opt.id ? ' selected' : '') + '>' + esc(opt.label) + '</option>';
                }).join('') +
              '</select>' +

              '<select class="wb-select" data-obs-type-filter aria-label="按事件类型筛选">' +
                '<option value="all"' + (uiState.typeFilter === 'all' ? ' selected' : '') + '>全部类型</option>' +
                EVENT_TYPES.map(function (et) {
                  return '<option value="' + esc(et.id) + '"' + (uiState.typeFilter === et.id ? ' selected' : '') + '>' + esc(et.label) + '</option>';
                }).join('') +
              '</select>' +

              '<div class="obs-status-pills" role="group" aria-label="按状态筛选">' +
                statusPills.map(function (sp) {
                  return (
                    '<button type="button" class="obs-status-pill' + (uiState.statusFilter === sp.id ? ' is-active' : '') + '" data-status-pill="' + sp.id + '">' +
                      esc(sp.label) +
                    '</button>'
                  );
                }).join('') +
              '</div>' +
            '</div>' +

            '<div class="obs-toolbar-right">' +
              '<button type="button" class="wb-btn" data-action="toggle-auto-refresh" title="每 5 秒自动同步最新 MCP 调用与审计日志">' +
                '<span class="wb-dot wb-dot-' + (uiState.autoRefresh ? 'emerald' : 'neutral') + '"></span>' +
                '<span>' + (uiState.autoRefresh ? ('自动刷新 ' + uiState.autoRefreshSec + 's') : '自动刷新已暂停') + '</span>' +
              '</button>' +
              '<button type="button" class="wb-btn" data-action="sync-remote-audit"' + (uiState.syncingAudit ? ' disabled' : '') + '>' +
                '<span class="material-symbols-outlined' + (uiState.syncingAudit ? ' wb-spin' : '') + '" style="font-size:15px">sync</span>' +
                '<span>' + (uiState.syncingAudit ? '拉取中…' : '立即同步') + '</span>' +
              '</button>' +

              '<div class="obs-export-wrap' + (uiState.exportMenuOpen ? ' is-open' : '') + '" data-obs-export-wrap>' +
                '<button type="button" class="wb-btn" data-action="toggle-export-menu" aria-haspopup="menu" aria-expanded="' + (uiState.exportMenuOpen ? 'true' : 'false') + '">' +
                  '<span class="material-symbols-outlined" style="font-size:15px">download</span>' +
                  '<span>导出 CSV / JSON</span>' +
                  '<span class="material-symbols-outlined" style="font-size:15px;color:var(--text-muted)">expand_more</span>' +
                '</button>' +
                '<div class="obs-export-menu" role="menu">' +
                  '<button type="button" class="obs-export-item" data-action="export-csv" role="menuitem">' +
                    '<span class="obs-export-item-left"><span class="material-symbols-outlined" style="font-size:15px;color:var(--emerald)">receipt_long</span><span>导出 CSV 表格</span></span>' +
                    '<span class="wb-mono" style="font-size:11px;color:var(--text-muted)">' + filteredCount + '</span>' +
                  '</button>' +
                  '<button type="button" class="obs-export-item" data-action="export-json" role="menuitem">' +
                    '<span class="obs-export-item-left"><span class="material-symbols-outlined" style="font-size:15px;color:var(--accent)">code</span><span>导出 JSON 文件</span></span>' +
                    '<span class="wb-mono" style="font-size:11px;color:var(--text-muted)">' + filteredCount + '</span>' +
                  '</button>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</div>' +

          '<div data-obs-table>' + renderAuditTableHtml(state) + '</div>'
        );
      }

      function renderAlertsPaneHtml(state) {
        var hooks = Array.isArray(state.alertWebhooks) ? state.alertWebhooks : [];
        var servers = state.servers || [];
        var dispatchSrv = resolveDefaultDispatchServer(state);
        if (dispatchSrv) {
          uiState.selectedDispatchServerId = dispatchSrv.id;
        }
        var isLive = state.settings && state.settings.connectionMode === 'live';

        var serverSelectOptions = servers.length === 0
          ? '<option value="">' + (isLive ? '暂无可用节点（请先添加服务器）' : '本地 Mock 模拟派发器') + '</option>'
          : servers.map(function (srv) {
              var stateLabel = srv.agentState === 'ready' ? 'Ready' : (srv.agentState || 'unknown');
              return (
                '<option value="' + esc(srv.id) + '"' + (dispatchSrv && dispatchSrv.id === srv.id ? ' selected' : '') + '>' +
                  esc(srv.name + ' (' + stateLabel + ')') +
                '</option>'
              );
            }).join('');

        var helperBannerHtml =
          '<div class="obs-callout">' +
            '<div class="obs-callout-body">' +
              '<span class="material-symbols-outlined" style="font-size:20px;color:var(--accent);margin-top:1px">security</span>' +
              '<div>' +
                '<div class="obs-callout-title">服务端免跨域告警派发 · 支持密钥保险库引用</div>' +
                '<div class="obs-callout-desc">' +
                  '测试与实时告警均由远端 <code class="wb-mono">mcp-relay-agent</code> 通过 <code class="wb-mono">POST /api/alerts/test</code> 代发，彻底规避浏览器向飞书 / 钉钉 / 企业微信 / Telegram / Discord / Bark 发起请求时的 CORS 跨域拦截。Webhook URL 与签名密钥均支持使用 <code class="wb-mono">${VAULT.KEY}</code> 语法从密钥保险库动态解析。' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-action="goto-vault">' +
              '<span class="material-symbols-outlined" style="font-size:15px">shield_lock</span>' +
              '<span>打开密钥保险库</span>' +
            '</button>' +
          '</div>';

        var toolbarHtml =
          '<div class="obs-alerts-toolbar">' +
            '<div class="obs-alerts-toolbar-left">' +
              '<span style="font-size:12.5px;color:var(--text-secondary);display:inline-flex;align-items:center;gap:6px">' +
                '<span class="material-symbols-outlined" style="font-size:16px;color:var(--text-muted)">dns</span>' +
                '<span>告警测试派发节点</span>' +
              '</span>' +
              '<select class="wb-select" data-obs-dispatch-server aria-label="选择告警派发节点">' +
                serverSelectOptions +
              '</select>' +
              '<span class="wb-badge wb-badge-' + (isLive ? 'emerald' : 'violet') + '">' +
                (isLive ? 'Live Agent 真实派发' : 'Mock 安全模拟') +
              '</span>' +
            '</div>' +
            '<button type="button" class="wb-btn wb-btn-primary" data-action="add-webhook">' +
              '<span class="material-symbols-outlined" style="font-size:16px">add</span>' +
              '<span>新增告警通道</span>' +
            '</button>' +
          '</div>';

        var cardsHtml;
        if (hooks.length === 0) {
          cardsHtml =
            '<div class="obs-empty">' +
              '<div class="obs-empty-icon"><span class="material-symbols-outlined" style="font-size:24px">webhook</span></div>' +
              '<div class="obs-empty-title">尚未配置任何 Webhook 告警通道</div>' +
              '<div class="obs-empty-desc">支持飞书、钉钉、企业微信、Telegram、Discord、Bark 与自定义 Generic Webhook，在节点离线、MCP 崩溃或鉴权拦截时第一时间推送通知。</div>' +
              '<div class="obs-empty-actions">' +
                '<button type="button" class="wb-btn wb-btn-primary" data-action="add-webhook">' +
                  '<span class="material-symbols-outlined" style="font-size:16px">add</span>' +
                  '<span>新增第一个告警通道</span>' +
                '</button>' +
              '</div>' +
            '</div>';
        } else {
          cardsHtml = '<div class="obs-hook-grid">' + hooks.map(function (hook) {
            var chMeta = getChannelMeta(hook.channel);
            var isTesting = Boolean(uiState.testingHookIds[hook.id]);
            var hasVaultRef = /\$\{VAULT\.[A-Z0-9_]+\}/.test(String(hook.secret || '') + ' ' + String(hook.url || ''));
            var hasSecret = Boolean(String(hook.secret || '').trim());
            var statusStr = String(hook.lastStatus || '');
            var lastStatusTone = !statusStr
              ? 'neutral'
              : (/(fail|error|失败|4\d\d|5\d\d)/i.test(statusStr) ? 'rose' : 'emerald');

            var eventChips = (Array.isArray(hook.events) ? hook.events : []).map(function (evId) {
              var em = getEventSubMeta(evId);
              return (
                '<span class="obs-event-chip" title="' + esc(em.desc || em.id) + '">' +
                  '<span class="wb-dot wb-dot-' + esc(em.tone) + '"></span>' +
                  '<span>' + esc(evId) + '</span>' +
                '</span>'
              );
            }).join('');

            return (
              '<article class="obs-hook-card' + (hook.enabled ? '' : ' is-disabled') + '">' +
                '<div class="obs-hook-head">' +
                  '<div class="obs-hook-identity">' +
                    '<div class="obs-hook-icon is-' + esc(chMeta.tone) + '">' +
                      '<span class="material-symbols-outlined" style="font-size:19px">webhook</span>' +
                    '</div>' +
                    '<div style="min-width:0">' +
                      '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
                        '<div class="obs-hook-name">' + esc(hook.name) + '</div>' +
                        '<span class="wb-badge wb-badge-' + esc(chMeta.tone) + '">' + esc(chMeta.label) + '</span>' +
                      '</div>' +
                      '<div style="font-size:11.5px;color:var(--text-muted);margin-top:3px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
                        '<span>' + (hook.enabled ? '已启用接收告警' : '已暂停接收告警') + '</span>' +
                        (hasVaultRef
                          ? '<span class="wb-badge wb-badge-cyan" style="padding:1px 6px;font-size:10px"><span class="material-symbols-outlined" style="font-size:11px">shield_lock</span>Vault 引用</span>'
                          : (hasSecret ? '<span class="wb-badge wb-badge-neutral" style="padding:1px 6px;font-size:10px"><span class="material-symbols-outlined" style="font-size:11px">key</span>已配置签名</span>' : '')) +
                      '</div>' +
                    '</div>' +
                  '</div>' +

                  '<button type="button" class="wb-switch' + (hook.enabled ? ' is-checked' : '') + '" ' +
                    'role="switch" aria-checked="' + (hook.enabled ? 'true' : 'false') + '" ' +
                    'data-toggle-hook="' + esc(hook.id) + '" title="' + (hook.enabled ? '点击暂停通道' : '点击启用通道') + '">' +
                  '</button>' +
                '</div>' +

                '<div class="obs-hook-url-box" title="已脱敏展示的 Webhook 端点">' +
                  '<span class="obs-hook-url-text">' + esc(maskWebhookUrl(hook.url)) + '</span>' +
                  '<span class="material-symbols-outlined" style="font-size:14px;color:var(--text-muted);flex-shrink:0">shield_lock</span>' +
                '</div>' +

                '<div class="obs-hook-events">' +
                  (eventChips || '<span style="font-size:11.5px;color:var(--text-muted)">未订阅任何事件</span>') +
                '</div>' +

                '<div class="obs-hook-foot">' +
                  '<div class="obs-hook-last">' +
                    '<span class="material-symbols-outlined" style="font-size:14px">history</span>' +
                    '<span>' + (hook.lastSentAt ? ('上次推送：' + esc(formatRelative(hook.lastSentAt))) : '尚未发送测试') + '</span>' +
                    (statusStr ? '<span class="wb-badge wb-badge-' + lastStatusTone + '" style="padding:1px 7px;font-size:10.5px">' + esc(statusStr) + '</span>' : '') +
                  '</div>' +
                  '<div class="obs-hook-actions">' +
                    '<button type="button" class="wb-btn wb-btn-sm" data-test-hook="' + esc(hook.id) + '"' + (isTesting ? ' disabled' : '') + '>' +
                      '<span class="material-symbols-outlined' + (isTesting ? ' wb-spin' : '') + '" style="font-size:14px">' + (isTesting ? 'progress_activity' : 'send') + '</span>' +
                      '<span>' + (isTesting ? '发送中…' : '发送测试告警') + '</span>' +
                    '</button>' +
                    '<button type="button" class="wb-btn wb-btn-icon wb-btn-sm" data-edit-hook="' + esc(hook.id) + '" title="编辑通道">' +
                      '<span class="material-symbols-outlined" style="font-size:15px">edit_note</span>' +
                    '</button>' +
                    '<button type="button" class="wb-btn wb-btn-icon wb-btn-sm" data-delete-hook="' + esc(hook.id) + '" title="删除通道" style="color:var(--rose)">' +
                      '<span class="material-symbols-outlined" style="font-size:15px">delete_outline</span>' +
                    '</button>' +
                  '</div>' +
                '</div>' +
              '</article>'
            );
          }).join('') + '</div>';
        }

        return helperBannerHtml + toolbarHtml + cardsHtml;
      }

      function renderAll() {
        var state = getState();
        var eventsCount = (state.auditEvents || []).length;
        var hooks = state.alertWebhooks || [];
        var enabledHooksCount = hooks.filter(function (h) { return h && h.enabled; }).length;

        var syncMetaText = uiState.lastAuditSyncAt
          ? ('上次远端拉取：' + formatRelative(uiState.lastAuditSyncAt))
          : ((state.settings && state.settings.connectionMode === 'live') ? 'Live 远端审计流' : 'Mock 演示审计数据');

        container.innerHTML =
          '<div class="obs-page">' +
            '<div data-obs-metrics>' + renderMetricStripHtml(state) + '</div>' +

            '<div class="obs-tab-bar">' +
              '<div class="obs-tabs" role="tablist">' +
                '<button type="button" class="obs-tab' + (uiState.activeTab === 'audit' ? ' is-active' : '') + '" role="tab" aria-selected="' + (uiState.activeTab === 'audit' ? 'true' : 'false') + '" data-obs-tab="audit">' +
                  '<span>审计与趋势</span>' +
                  '<span class="obs-tab-count" data-obs-audit-count>' + eventsCount + '</span>' +
                '</button>' +
                '<button type="button" class="obs-tab' + (uiState.activeTab === 'alerts' ? ' is-active' : '') + '" role="tab" aria-selected="' + (uiState.activeTab === 'alerts' ? 'true' : 'false') + '" data-obs-tab="alerts">' +
                  '<span>Webhook 告警通道</span>' +
                  '<span class="obs-tab-count">' + enabledHooksCount + '/' + hooks.length + '</span>' +
                '</button>' +
              '</div>' +
              '<div class="obs-tab-meta">' +
                '<span data-obs-persist-badge>' + renderPersistentAuditBadgeHtml(state) + '</span>' +
                '<span class="wb-dot wb-dot-' + ((state.settings && state.settings.connectionMode === 'live') ? 'emerald' : 'violet') + '"></span>' +
                '<span data-obs-sync-meta>' + esc(syncMetaText) + '</span>' +
              '</div>' +
            '</div>' +

            '<div class="obs-pane' + (uiState.activeTab === 'audit' ? '' : ' is-hidden') + '" data-obs-pane="audit">' +
              (uiState.activeTab === 'audit' ? renderAuditPaneHtml(state) : '') +
            '</div>' +
            '<div class="obs-pane' + (uiState.activeTab === 'alerts' ? '' : ' is-hidden') + '" data-obs-pane="alerts">' +
              (uiState.activeTab === 'alerts' ? renderAlertsPaneHtml(state) : '') +
            '</div>' +
          '</div>';

        bindInputs();
      }

      // Partial update while user is typing in search or during 5s silent auto-refresh (preserves IME composition, open dropdowns & scroll)
      function refreshAuditDynamicSections(onlyIfChanged) {
        if (destroyed) return;
        var state = getState();
        var nextSig = computeAuditSig(state);
        var countEl = container.querySelector('[data-obs-audit-count]');
        if (countEl) countEl.textContent = String((state.auditEvents || []).length);
        var persistBadgeEl = container.querySelector('[data-obs-persist-badge]');
        if (persistBadgeEl) {
          persistBadgeEl.innerHTML = renderPersistentAuditBadgeHtml(state);
        }
        var metaEl = container.querySelector('[data-obs-sync-meta]');
        if (metaEl && uiState.lastAuditSyncAt) {
          var isLiveNow = state.settings && state.settings.connectionMode === 'live';
          metaEl.textContent = (isLiveNow ? 'Live 远端实时通道' : 'Mock 演示沙箱') + ' · 上次同步 ' + formatRelative(uiState.lastAuditSyncAt);
        }
        if (onlyIfChanged && nextSig === lastRenderedAuditSig) {
          return;
        }
        lastRenderedAuditSig = nextSig;
        var metricsEl = container.querySelector('[data-obs-metrics]');
        if (metricsEl) metricsEl.innerHTML = renderMetricStripHtml(state);
        var telEl = container.querySelector('[data-obs-telemetry]');
        if (telEl) telEl.innerHTML = renderTelemetryHtml(state);
        var tblEl = container.querySelector('[data-obs-table]');
        if (tblEl) tblEl.innerHTML = renderAuditTableHtml(state);

        // Keep export counts up to date inside dropdown
        var filteredCount = getFilteredEvents(state).length;
        container.querySelectorAll('.obs-export-item .wb-mono').forEach(function (el) {
          el.textContent = String(filteredCount);
        });
      }

      function bindInputs() {
        var searchInp = container.querySelector('[data-obs-search]');
        if (searchInp) {
          searchInp.addEventListener('input', function () {
            uiState.search = searchInp.value;
            refreshAuditDynamicSections();
          });
        }

        var srvSel = container.querySelector('[data-obs-server-filter]');
        if (srvSel) {
          srvSel.addEventListener('change', function () {
            uiState.serverFilter = srvSel.value;
            renderAll();
          });
        }

        var typeSel = container.querySelector('[data-obs-type-filter]');
        if (typeSel) {
          typeSel.addEventListener('change', function () {
            uiState.typeFilter = typeSel.value;
            renderAll();
          });
        }

        var dispatchSel = container.querySelector('[data-obs-dispatch-server]');
        if (dispatchSel) {
          dispatchSel.addEventListener('change', function () {
            uiState.selectedDispatchServerId = dispatchSel.value;
          });
        }
      }

      /* ---------------- Audit Detail Drawer ---------------- */

      function openAuditDetailDrawer(eventId) {
        var state = getState();
        var ev = (state.auditEvents || []).find(function (item) { return item && item.id === eventId; });
        if (!ev || !ctx.ui || typeof ctx.ui.openDrawer !== 'function') return;

        var typeMeta = getEventTypeMeta(ev.type);
        var stMeta = getStatusMeta(ev.status, ctx);
        var rawJson = JSON.stringify(ev, null, 2);

        ctx.ui.openDrawer({
          title: ev.target || typeMeta.label,
          subtitle: (ev.serverName || ev.serverId || 'workbench') + ' · ' + formatTimestampShort(ev.ts),
          badge: { text: stMeta.label, tone: stMeta.tone },
          width: 560,
          render: function (bodyEl, close) {
            bodyEl.innerHTML =
              '<div class="obs-kv-grid">' +
                '<div class="obs-kv-box">' +
                  '<div class="obs-kv-label">事件 ID</div>' +
                  '<div class="obs-kv-val wb-mono">' + esc(ev.id) + '</div>' +
                '</div>' +
                '<div class="obs-kv-box">' +
                  '<div class="obs-kv-label">发生时间</div>' +
                  '<div class="obs-kv-val wb-mono">' + esc(formatTimestampShort(ev.ts)) + ' <span style="color:var(--text-muted)">(' + esc(formatRelative(ev.ts)) + ')</span></div>' +
                '</div>' +
                '<div class="obs-kv-box">' +
                  '<div class="obs-kv-label">所属节点</div>' +
                  '<div class="obs-kv-val wb-mono">' + esc(ev.serverName || ev.serverId || 'workbench') + '</div>' +
                '</div>' +
                '<div class="obs-kv-box">' +
                  '<div class="obs-kv-label">事件类型</div>' +
                  '<div class="obs-kv-val"><span class="wb-badge wb-badge-' + esc(typeMeta.tone) + '">' + esc(typeMeta.label) + ' · ' + esc(typeMeta.code) + '</span></div>' +
                '</div>' +
                '<div class="obs-kv-box">' +
                  '<div class="obs-kv-label">触发者</div>' +
                  '<div class="obs-kv-val wb-mono">' + esc(ev.actor || '-') + '</div>' +
                '</div>' +
                '<div class="obs-kv-box">' +
                  '<div class="obs-kv-label">调用耗时</div>' +
                  '<div class="obs-kv-val wb-mono">' + (Number(ev.latencyMs) || 0) + ' ms</div>' +
                '</div>' +
              '</div>' +

              '<div style="margin-bottom:16px">' +
                '<div class="obs-kv-label" style="margin-bottom:6px">事件摘要</div>' +
                '<div style="padding:12px 14px;border-radius:8px;background:var(--bg-inset);border:1px solid var(--border-default);font-size:13px;line-height:1.6;color:var(--text-primary);word-break:break-word">' +
                  esc(ev.detail || '无附加详情') +
                '</div>' +
              '</div>' +

              '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px">' +
                '<span class="obs-kv-label" style="margin:0">原始事件 JSON 负载</span>' +
                '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
                  (ev.target ? '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-drawer-filter-target>按此目标筛选</button>' : '') +
                  (ev.serverId ? '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-drawer-filter-srv>仅看此节点</button>' : '') +
                  '<button type="button" class="wb-btn wb-btn-sm" data-drawer-copy-json><span class="material-symbols-outlined" style="font-size:14px">content_copy</span><span>复制 JSON</span></button>' +
                '</div>' +
              '</div>' +
              '<pre class="wb-code-block" style="max-height:360px;overflow:auto">' + esc(rawJson) + '</pre>';

            var copyBtn = bodyEl.querySelector('[data-drawer-copy-json]');
            if (copyBtn) {
              copyBtn.addEventListener('click', function () {
                ctx.ui.copyText(rawJson, '已复制审计事件 JSON');
              });
            }
            var filterTargetBtn = bodyEl.querySelector('[data-drawer-filter-target]');
            if (filterTargetBtn) {
              filterTargetBtn.addEventListener('click', function () {
                uiState.activeTab = 'audit';
                uiState.search = ev.target || '';
                close();
                renderAll();
              });
            }
            var filterSrvBtn = bodyEl.querySelector('[data-drawer-filter-srv]');
            if (filterSrvBtn) {
              filterSrvBtn.addEventListener('click', function () {
                uiState.activeTab = 'audit';
                uiState.serverFilter = ev.serverId;
                close();
                renderAll();
              });
            }
          }
        });
      }

      /* ---------------- Create / Edit Webhook Modal ---------------- */

      function openWebhookModal(hookId) {
        if (!ctx.ui || typeof ctx.ui.openModal !== 'function') return;
        var state = getState();
        var existing = hookId
          ? (state.alertWebhooks || []).find(function (w) { return w && w.id === hookId; })
          : null;
        var isEdit = Boolean(existing);

        var draft = {
          name: existing ? existing.name : '',
          channel: existing ? existing.channel : 'feishu',
          url: existing ? existing.url : '',
          secret: existing ? (existing.secret || '') : '',
          enabled: existing ? Boolean(existing.enabled) : true,
          events: existing && Array.isArray(existing.events)
            ? existing.events.slice()
            : ['node_offline', 'mcp_crash', 'auth_fail']
        };

        var vaultSecrets = Array.isArray(state.vaultSecrets) ? state.vaultSecrets.slice() : [];
        // Prioritize webhook-category vault secrets first
        vaultSecrets.sort(function (a, b) {
          var aw = a && a.category === 'webhook' ? 0 : 1;
          var bw = b && b.category === 'webhook' ? 0 : 1;
          return aw - bw;
        });

        ctx.ui.openModal({
          title: isEdit ? '编辑告警通道' : '新增 Webhook 告警通道',
          subtitle: '支持飞书 / 钉钉 / 企业微信 / Telegram / Discord / Bark 与 Generic Webhook',
          width: 600,
          render: function (bodyEl, close) {
            function buildVaultChipsHtml() {
              var keys = vaultSecrets.slice(0, 5).map(function (s) { return s.key; });
              if (keys.length === 0) {
                keys = ['ALERT_WEBHOOK_SECRET', 'FEISHU_ALERT_SIGN_KEY'];
              }
              return keys.map(function (k) {
                var tokenRef = '${VAULT.' + k + '}';
                return (
                  '<button type="button" class="obs-vault-chip" data-insert-vault="' + esc(tokenRef) + '" title="点击插入密钥保险库引用">' +
                    '<span class="material-symbols-outlined" style="font-size:12px">shield_lock</span>' +
                    '<span>' + esc(tokenRef) + '</span>' +
                  '</button>'
                );
              }).join('');
            }

            function renderForm() {
              var chMeta = getChannelMeta(draft.channel);

              var channelOptsHtml = ALERT_CHANNELS.map(function (ch) {
                return (
                  '<button type="button" class="obs-channel-opt' + (draft.channel === ch.id ? ' is-active' : '') + '" data-pick-channel="' + esc(ch.id) + '">' +
                    esc(ch.shortLabel) +
                  '</button>'
                );
              }).join('');

              var eventsHtml = ALERT_EVENTS.map(function (ev) {
                var checked = draft.events.indexOf(ev.id) >= 0;
                return (
                  '<label class="obs-check-item' + (checked ? ' is-checked' : '') + '">' +
                    '<input type="checkbox" name="events" value="' + esc(ev.id) + '"' + (checked ? ' checked' : '') + ' />' +
                    '<div style="min-width:0">' +
                      '<div class="obs-check-title">' +
                        '<span>' + esc(ev.label) + '</span>' +
                        '<span class="wb-mono" style="font-size:10.5px;color:var(--text-muted)">' + esc(ev.id) + '</span>' +
                      '</div>' +
                      '<div class="obs-check-desc">' + esc(ev.desc) + '</div>' +
                    '</div>' +
                  '</label>'
                );
              }).join('');

              bodyEl.innerHTML =
                '<form class="obs-form" id="obs-webhook-form" autocomplete="off">' +
                  '<div class="wb-field">' +
                    '<label class="wb-label" for="obs-wh-name">通道名称 *</label>' +
                    '<input id="obs-wh-name" name="name" class="wb-input" required placeholder="例如：飞书核心运维告警群" value="' + esc(draft.name) + '" />' +
                  '</div>' +

                  '<div class="wb-field">' +
                    '<label class="wb-label">渠道预设</label>' +
                    '<div class="obs-channel-grid">' + channelOptsHtml + '</div>' +
                    '<div class="wb-hint" style="margin-top:2px">' + esc(chMeta.hint) + '</div>' +
                  '</div>' +

                  '<div class="wb-field">' +
                    '<label class="wb-label" for="obs-wh-url">Webhook URL *</label>' +
                    '<input id="obs-wh-url" name="url" class="wb-input wb-mono" required placeholder="' + esc(chMeta.placeholder) + '" value="' + esc(draft.url) + '" />' +
                  '</div>' +

                  '<div class="wb-field">' +
                    '<label class="wb-label" for="obs-wh-secret">' +
                      '<span>' + esc(chMeta.secretLabel) + '</span>' +
                      '<span class="wb-hint">支持 ${VAULT.KEY}</span>' +
                    '</label>' +
                    '<input id="obs-wh-secret" name="secret" class="wb-input wb-mono" placeholder="' + esc(chMeta.secretPlaceholder) + '" value="' + esc(draft.secret) + '" />' +
                    '<div class="obs-vault-chips">' +
                      '<span style="font-size:11px;color:var(--text-muted)">快捷引用：</span>' +
                      buildVaultChipsHtml() +
                    '</div>' +
                  '</div>' +

                  '<div class="wb-field">' +
                    '<label class="wb-label">订阅告警事件（多选）*</label>' +
                    '<div class="obs-check-grid">' + eventsHtml + '</div>' +
                  '</div>' +

                  '<div style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;border-radius:8px;background:var(--bg-inset);border:1px solid var(--border-subtle)">' +
                    '<div>' +
                      '<div style="font-size:12.5px;font-weight:500;color:var(--text-primary)">启用此告警通道</div>' +
                      '<div style="font-size:11.5px;color:var(--text-muted)">暂停后将保留配置，但不会触发自动推送</div>' +
                    '</div>' +
                    '<button type="button" class="wb-switch' + (draft.enabled ? ' is-checked' : '') + '" id="obs-wh-enabled-switch" role="switch" aria-checked="' + (draft.enabled ? 'true' : 'false') + '"></button>' +
                  '</div>' +

                  '<div class="obs-modal-footer">' +
                    '<button type="button" class="wb-btn wb-btn-ghost" data-wh-cancel>取消</button>' +
                    '<button type="submit" class="wb-btn wb-btn-primary">' +
                      '<span class="material-symbols-outlined" style="font-size:15px">check</span>' +
                      '<span>' + (isEdit ? '保存通道修改' : '创建告警通道') + '</span>' +
                    '</button>' +
                  '</div>' +
                '</form>';

              function syncInputsToDraft() {
                var n = bodyEl.querySelector('#obs-wh-name');
                var u = bodyEl.querySelector('#obs-wh-url');
                var s = bodyEl.querySelector('#obs-wh-secret');
                if (n) draft.name = n.value;
                if (u) draft.url = u.value;
                if (s) draft.secret = s.value;
                var checked = [];
                bodyEl.querySelectorAll('input[name="events"]:checked').forEach(function (cb) {
                  checked.push(cb.value);
                });
                draft.events = checked;
              }

              bodyEl.querySelectorAll('[data-pick-channel]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                  syncInputsToDraft();
                  draft.channel = btn.getAttribute('data-pick-channel');
                  renderForm();
                });
              });

              bodyEl.querySelectorAll('[data-insert-vault]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                  var ref = btn.getAttribute('data-insert-vault');
                  var secInput = bodyEl.querySelector('#obs-wh-secret');
                  if (secInput) {
                    secInput.value = ref;
                    draft.secret = ref;
                    secInput.focus();
                  }
                });
              });

              bodyEl.querySelectorAll('input[name="events"]').forEach(function (cb) {
                cb.addEventListener('change', function () {
                  var wrap = cb.closest('.obs-check-item');
                  if (wrap) wrap.classList.toggle('is-checked', cb.checked);
                });
              });

              var sw = bodyEl.querySelector('#obs-wh-enabled-switch');
              if (sw) {
                sw.addEventListener('click', function () {
                  draft.enabled = !draft.enabled;
                  sw.classList.toggle('is-checked', draft.enabled);
                  sw.setAttribute('aria-checked', draft.enabled ? 'true' : 'false');
                });
              }

              var cancelBtn = bodyEl.querySelector('[data-wh-cancel]');
              if (cancelBtn) {
                cancelBtn.addEventListener('click', close);
              }

              var form = bodyEl.querySelector('#obs-webhook-form');
              if (form) {
                form.addEventListener('submit', function (e) {
                  e.preventDefault();
                  syncInputsToDraft();

                  var cleanName = draft.name.trim();
                  var cleanUrl = draft.url.trim();
                  var cleanSecret = draft.secret.trim();

                  if (!cleanName) {
                    ctx.ui.toast('请填写告警通道名称', 'warning');
                    return;
                  }
                  if (!cleanUrl || (!/^https?:\/\//i.test(cleanUrl) && !/\$\{VAULT\.[A-Z0-9_]+\}/.test(cleanUrl))) {
                    ctx.ui.toast('Webhook URL 必须以 http:// 或 https:// 开头（或引用 ${VAULT.KEY}）', 'warning');
                    return;
                  }
                  if (!draft.events.length) {
                    ctx.ui.toast('请至少勾选 1 个订阅告警事件', 'warning');
                    return;
                  }

                  if (isEdit) {
                    ctx.store.updateAlertWebhook(existing.id, {
                      name: cleanName,
                      channel: draft.channel,
                      url: cleanUrl,
                      secret: cleanSecret,
                      enabled: draft.enabled,
                      events: draft.events.slice()
                    });
                    ctx.ui.toast('已更新告警通道「' + cleanName + '」', 'success');
                  } else {
                    ctx.store.addAlertWebhook({
                      name: cleanName,
                      channel: draft.channel,
                      url: cleanUrl,
                      secret: cleanSecret,
                      enabled: draft.enabled,
                      events: draft.events.slice()
                    });
                    ctx.ui.toast('已新增告警通道「' + cleanName + '」', 'success');
                  }
                  uiState.activeTab = 'alerts';
                  close();
                  renderAll();
                });
              }
            }

            renderForm();
          }
        });
      }

      /* ---------------- Async Operations (Sync Audit & Test Webhook) ---------------- */

      function syncRemoteAudit(silent) {
        if (uiState.syncingAudit) return;
        var state = getState();
        var servers = state.servers || [];
        var isLive = state.settings && state.settings.connectionMode === 'live';
        if (silent && !isLive) return;

        var targets = [];
        if (uiState.serverFilter !== 'all') {
          var picked = servers.find(function (s) { return s.id === uiState.serverFilter || s.name === uiState.serverFilter; });
          if (picked) {
            targets = [picked];
          } else {
            targets = servers.filter(function (s) { return s.agentState === 'ready'; });
          }
        } else {
          targets = servers.filter(function (s) { return s.agentState === 'ready'; });
          if (targets.length === 0) {
            var active = ctx.store.getActiveServer ? ctx.store.getActiveServer() : servers[0];
            if (active) targets = [active];
          }
        }

        if (targets.length === 0) {
          if (silent) return;
          if (!isLive) {
            // Mock mode with no servers: still call adapter with null to refresh local audit slice
            uiState.syncingAudit = true;
            renderAll();
            ctx.adapter.fetchAuditEvents(null, 200).then(function (res) {
              uiState.syncingAudit = false;
              uiState.lastAuditSyncAt = new Date().toISOString();
              var count = (res && Array.isArray(res.events)) ? res.events.length : 0;
              ctx.ui.toast('Mock 模式已刷新审计记录：共 ' + count + ' 条', 'info');
              renderAll();
            }).catch(function (err) {
              uiState.syncingAudit = false;
              ctx.ui.toast('拉取审计失败：' + (err && err.message ? err.message : '未知错误'), 'error');
              renderAll();
            });
            return;
          }
          ctx.ui.toast('暂无可用服务器节点，请先在「服务器配置」中初始化节点', 'warning');
          return;
        }

        uiState.syncingAudit = true;
        if (!silent) renderAll();

        var totalFetched = 0;
        var okNodes = 0;
        var failedNodes = [];
        var anyLiveRes = false;
        var persistentFlag = true;

        // Fetch sequentially so store updates remain strictly deterministic
        var chain = Promise.resolve();
        targets.forEach(function (srv) {
          chain = chain.then(function () {
            return ctx.adapter.fetchAuditEvents(srv, 200, { silent: !!silent }).then(
              function (res) {
                var list = (res && Array.isArray(res.events)) ? res.events : [];
                if (isLive && res && typeof res === 'object') {
                  anyLiveRes = true;
                  if (res.persistent === false) {
                    persistentFlag = false;
                  }
                }
                totalFetched += list.length;
                okNodes++;
              },
              function (err) {
                failedNodes.push(srv.name + ': ' + ((err && err.message) || '请求失败'));
              }
            );
          });
        });

        chain.then(function () {
          uiState.syncingAudit = false;
          if (destroyed) return;
          if (isLive && anyLiveRes) {
            uiState.auditPersistent = persistentFlag;
          }
          uiState.lastAuditSyncAt = new Date().toISOString();
          if (!silent) {
            if (okNodes > 0 && failedNodes.length === 0) {
              ctx.ui.toast('已从 ' + okNodes + ' 台节点同步 ' + totalFetched + ' 条审计事件', 'success');
            } else if (okNodes > 0) {
              ctx.ui.toast('部分同步完成（' + okNodes + '/' + targets.length + ' 台成功，拉取 ' + totalFetched + ' 条）；失败：' + failedNodes[0], 'warning', 4500);
            } else {
              ctx.ui.toast('拉取远端审计失败：' + (failedNodes[0] || '节点无响应'), 'error', 4500);
            }
            renderAll();
          } else if (uiState.activeTab === 'audit') {
            refreshAuditDynamicSections(true);
          }
        });
      }

      function sendTestAlert(hookId) {
        var state = getState();
        var hook = (state.alertWebhooks || []).find(function (w) { return w && w.id === hookId; });
        if (!hook || uiState.testingHookIds[hookId]) return;

        var isLive = state.settings && state.settings.connectionMode === 'live';
        var dispatchSrv = resolveDefaultDispatchServer(state);
        if (isLive && !dispatchSrv) {
          ctx.ui.toast('Live 模式需要至少 1 台就绪的远端 Agent 节点来代发 Webhook 告警', 'warning', 3800);
          return;
        }

        uiState.testingHookIds[hookId] = true;
        renderAll();

        var chMeta = getChannelMeta(hook.channel);
        var samplePayload = {
          title: '智枢台测试告警',
          severity: 'info',
          event: 'test_alert',
          message: '来自审计与告警中心的连通性测试 — 通道「' + hook.name + '」(' + chMeta.label + ') 验证正常。',
          node: dispatchSrv ? dispatchSrv.name : 'workbench-mock',
          channel: hook.channel,
          ts: new Date().toISOString()
        };

        ctx.adapter.sendAlertWebhookTest(dispatchSrv, hook, samplePayload).then(
          function (res) {
            delete uiState.testingHookIds[hookId];
            var code = (res && res.httpStatus) || 200;
            var ms = (res && res.latencyMs) || 0;
            ctx.ui.toast('测试告警已送达「' + hook.name + '」· HTTP ' + code + ' (' + ms + 'ms)', 'success', 3600);
            renderAll();
          },
          function (err) {
            delete uiState.testingHookIds[hookId];
            var msg = (err && err.message) ? err.message : '请求失败';
            ctx.store.updateAlertWebhook(hook.id, {
              lastSentAt: new Date().toISOString(),
              lastStatus: '发送失败: ' + msg.slice(0, 48)
            });
            ctx.ui.toast('测试告警发送失败：' + msg, 'error', 4200);
            renderAll();
          }
        );
      }

      function exportAudit(format) {
        var state = getState();
        var filtered = getFilteredEvents(state);
        uiState.exportMenuOpen = false;
        var wrap = container.querySelector('[data-obs-export-wrap]');
        if (wrap) wrap.classList.remove('is-open');

        if (filtered.length === 0) {
          ctx.ui.toast('当前没有可导出的审计事件', 'warning');
          return;
        }

        var stamp = formatFileStamp();
        if (format === 'csv') {
          var headers = ['id', 'ts', 'serverName', 'serverId', 'type', 'actor', 'target', 'status', 'latencyMs', 'detail'];
          var lines = [headers.join(',')];
          filtered.forEach(function (ev) {
            lines.push([
              csvEscape(ev.id),
              csvEscape(ev.ts),
              csvEscape(ev.serverName),
              csvEscape(ev.serverId),
              csvEscape(ev.type),
              csvEscape(ev.actor),
              csvEscape(ev.target),
              csvEscape(ev.status),
              csvEscape(ev.latencyMs),
              csvEscape(ev.detail)
            ].join(','));
          });
          triggerBlobDownload('mcp-relay-audit-' + stamp + '.csv', '\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8');
          ctx.ui.toast('已导出 ' + filtered.length + ' 条审计事件 (CSV)', 'success');
        } else {
          var payload = {
            exportedAt: new Date().toISOString(),
            total: filtered.length,
            filters: {
              search: uiState.search,
              server: uiState.serverFilter,
              type: uiState.typeFilter,
              status: uiState.statusFilter
            },
            events: filtered
          };
          triggerBlobDownload('mcp-relay-audit-' + stamp + '.json', JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
          ctx.ui.toast('已导出 ' + filtered.length + ' 条审计事件 (JSON)', 'success');
        }
      }

      /* ---------------- Event Delegation ---------------- */

      function onDocumentClick(ev) {
        if (!uiState.exportMenuOpen) return;
        var wrap = container.querySelector('[data-obs-export-wrap]');
        if (wrap && !wrap.contains(ev.target)) {
          uiState.exportMenuOpen = false;
          wrap.classList.remove('is-open');
          var trigger = wrap.querySelector('[data-action="toggle-export-menu"]');
          if (trigger) trigger.setAttribute('aria-expanded', 'false');
        }
      }

      function onContainerClick(ev) {
        var target = ev.target;
        if (!target || !container.contains(target)) return;

        var tabBtn = target.closest('[data-obs-tab]');
        if (tabBtn) {
          var nextTab = tabBtn.getAttribute('data-obs-tab');
          if (nextTab === 'audit' || nextTab === 'alerts') {
            uiState.activeTab = nextTab;
            uiState.exportMenuOpen = false;
            renderAll();
          }
          return;
        }

        var pillBtn = target.closest('[data-status-pill]');
        if (pillBtn) {
          uiState.statusFilter = pillBtn.getAttribute('data-status-pill');
          renderAll();
          return;
        }

        var quickType = target.closest('[data-quick-type]');
        if (quickType) {
          var tId = quickType.getAttribute('data-quick-type');
          uiState.typeFilter = uiState.typeFilter === tId ? 'all' : tId;
          renderAll();
          return;
        }

        var quickTarget = target.closest('[data-quick-target]');
        if (quickTarget) {
          var tgt = quickTarget.getAttribute('data-quick-target');
          uiState.search = uiState.search === tgt ? '' : tgt;
          renderAll();
          return;
        }

        var inspectRow = target.closest('[data-inspect-event]');
        if (inspectRow) {
          openAuditDetailDrawer(inspectRow.getAttribute('data-inspect-event'));
          return;
        }

        var toggleHookBtn = target.closest('[data-toggle-hook]');
        if (toggleHookBtn) {
          var hId = toggleHookBtn.getAttribute('data-toggle-hook');
          var hook = (getState().alertWebhooks || []).find(function (w) { return w && w.id === hId; });
          if (hook) {
            var nextEnabled = !hook.enabled;
            ctx.store.updateAlertWebhook(hook.id, { enabled: nextEnabled });
            ctx.ui.toast((nextEnabled ? '已启用告警通道：' : '已暂停告警通道：') + hook.name, 'info', 2000);
            renderAll();
          }
          return;
        }

        var testHookBtn = target.closest('[data-test-hook]');
        if (testHookBtn) {
          sendTestAlert(testHookBtn.getAttribute('data-test-hook'));
          return;
        }

        var editHookBtn = target.closest('[data-edit-hook]');
        if (editHookBtn) {
          openWebhookModal(editHookBtn.getAttribute('data-edit-hook'));
          return;
        }

        var delHookBtn = target.closest('[data-delete-hook]');
        if (delHookBtn) {
          var delId = delHookBtn.getAttribute('data-delete-hook');
          var delHook = (getState().alertWebhooks || []).find(function (w) { return w && w.id === delId; });
          ctx.ui.confirm({
            title: '删除 Webhook 告警通道？',
            message: '确认删除告警通道「' + (delHook ? delHook.name : delId) + '」吗？删除后将不再向该地址推送异常通知。',
            confirmText: '确认删除',
            danger: true
          }).then(function (ok) {
            if (!ok) return;
            ctx.store.deleteAlertWebhook(delId);
            ctx.ui.toast('已删除告警通道', 'info');
            renderAll();
          });
          return;
        }

        var actBtn = target.closest('[data-action]');
        if (actBtn) {
          var action = actBtn.getAttribute('data-action');
          if (action === 'toggle-auto-refresh') {
            uiState.autoRefresh = !uiState.autoRefresh;
            renderAll();
            if (uiState.autoRefresh) {
              syncRemoteAudit(true);
              ctx.ui.toast('已开启审计流每 ' + uiState.autoRefreshSec + 's 自动刷新', 'info', 2000);
            } else {
              ctx.ui.toast('已暂停自动刷新', 'info', 1800);
            }
          } else if (action === 'sync-remote-audit') {
            syncRemoteAudit(false);
          } else if (action === 'reset-filters') {
            uiState.search = '';
            uiState.serverFilter = 'all';
            uiState.typeFilter = 'all';
            uiState.statusFilter = 'all';
            renderAll();
          } else if (action === 'toggle-export-menu') {
            ev.stopPropagation();
            uiState.exportMenuOpen = !uiState.exportMenuOpen;
            var wrap = container.querySelector('[data-obs-export-wrap]');
            if (wrap) {
              wrap.classList.toggle('is-open', uiState.exportMenuOpen);
              actBtn.setAttribute('aria-expanded', uiState.exportMenuOpen ? 'true' : 'false');
            }
          } else if (action === 'export-csv') {
            exportAudit('csv');
          } else if (action === 'export-json') {
            exportAudit('json');
          } else if (action === 'add-webhook') {
            openWebhookModal(null);
          } else if (action === 'goto-vault') {
            ctx.navigate('vault');
          }
        }
      }

      container.addEventListener('click', onContainerClick);
      document.addEventListener('click', onDocumentClick);

      activeApi = {
        openWebhookModal: openWebhookModal,
        syncRemoteAudit: syncRemoteAudit,
        fetchRemoteAudit: syncRemoteAudit,
        refreshFromStore: function () {
          if (destroyed) return;
          if (uiState.activeTab === 'audit' && container.querySelector('[data-obs-table]')) {
            refreshAuditDynamicSections(true);
            return;
          }
          var activeEl = document.activeElement;
          if (activeEl && container.contains(activeEl) && /^(INPUT|TEXTAREA|SELECT)$/.test(activeEl.tagName)) {
            return;
          }
          renderAll();
        }
      };

      renderAll();
      lastRenderedAuditSig = computeAuditSig(getState());
      if (getState().settings && getState().settings.connectionMode === 'live') {
        syncRemoteAudit(true);
      }
      var autoAuditTimer = window.setInterval(function () {
        if (destroyed || !uiState.autoRefresh || uiState.activeTab !== 'audit') return;
        if (typeof document.visibilityState === 'string' && document.visibilityState === 'hidden') return;
        syncRemoteAudit(true);
      }, (uiState.autoRefreshSec || 5) * 1000);

      return function cleanup() {
        destroyed = true;
        window.clearInterval(autoAuditTimer);
        container.removeEventListener('click', onContainerClick);
        document.removeEventListener('click', onDocumentClick);
        activeApi = null;
      };
    },

    onStateChange: function (state, container) {
      if (!container || !activeApi) return;
      activeApi.refreshFromStore();
    }
  });
})(window);
