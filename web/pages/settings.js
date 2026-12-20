(function () {
  'use strict';

  if (!window.MCPRelay || typeof window.MCPRelay.registerPage !== 'function') {
    return;
  }

  var STYLE_ID = 'page-settings-styles';
  var DEMO_EXT_ID = 'audit-preview';
  var DEFAULT_IGNORE_PATTERNS = '.git, node_modules, .venv, __pycache__, .DS_Store';

  var CATEGORIES = [
    { id: 'appearance', label: '外观' },
    { id: 'general', label: '通用与连接' },
    { id: 'cloud', label: '服务端与密码' },
    { id: 'deploy', label: '部署默认策略' },
    { id: 'security', label: '安全与数据管理' },
    { id: 'extensions', label: '子页面扩展注册表' }
  ];

  var THEME_VARIANTS = [
    {
      id: 'obsidian',
      name: '深邃暗黑',
      hex: '#0E1017',
      surface: '#0C0E15',
      dot: '#1B2030',
      textColor: '#F1F5F9',
      hexColor: '#94A3B8',
      dotBorder: 'rgba(255,255,255,0.22)'
    },
    {
      id: 'carbon',
      name: '暗夜炭黑',
      hex: '#101013',
      surface: '#111216',
      dot: '#282930',
      textColor: '#FAFAFA',
      hexColor: '#A1A1AA',
      dotBorder: 'rgba(255,255,255,0.22)'
    },
    {
      id: 'plum',
      name: '微光紫黑',
      hex: '#130F1D',
      surface: '#161124',
      dot: '#5B3FA8',
      textColor: '#F4F1FA',
      hexColor: '#ABA3C2',
      dotBorder: 'rgba(255,255,255,0.22)'
    },
    {
      id: 'light',
      name: '清爽浅色',
      hex: '#F1F4F9',
      surface: '#F8FAFC',
      dot: '#E2E8F0',
      textColor: '#0F172A',
      hexColor: '#64748B',
      dotBorder: 'rgba(15,23,42,0.18)'
    }
  ];

  var ACCENT_PRESETS = [
    { hex: '#22D3EE', name: '电光青', en: 'Electric Cyan', checkColor: '#061318' },
    { hex: '#3B82F6', name: '极客蓝', en: 'Cobalt Blue', checkColor: '#FFFFFF' },
    { hex: '#D92672', name: '玫瑰红', en: 'Rose Magenta', checkColor: '#FFFFFF' },
    { hex: '#10B981', name: '翡翠绿', en: 'Emerald', checkColor: '#061318' },
    { hex: '#F59E0B', name: '琥珀橙', en: 'Amber', checkColor: '#061318' }
  ];

  var DENSITY_OPTIONS = [
    { value: 'compact', label: '紧凑' },
    { value: 'comfortable', label: '标准' },
    { value: 'spacious', label: '宽松' }
  ];

  var FONT_SIZE_OPTIONS = [
    { value: 13, label: '13px' },
    { value: 13.5, label: '13.5px' },
    { value: 14.5, label: '14.5px' }
  ];

  var MONO_FONT_OPTIONS = [
    { value: 'JetBrains Mono', label: 'JetBrains Mono', stack: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace" },
    { value: 'Fira Code', label: 'Fira Code', stack: "'Fira Code', ui-monospace, SFMono-Regular, monospace" },
    { value: 'Cascadia Code', label: 'Cascadia Code', stack: "'Cascadia Code', ui-monospace, SFMono-Regular, monospace" },
    { value: 'monospace', label: 'System Monospace', stack: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" }
  ];

  var POLL_OPTIONS = [
    { value: 0, label: '关闭' },
    { value: 15, label: '15s' },
    { value: 30, label: '30s' },
    { value: 60, label: '60s' }
  ];

  var IDLE_OPTIONS = [
    { value: 0, label: '关闭空闲锁定提醒' },
    { value: 15, label: '15 分钟无操作提示' },
    { value: 30, label: '30 分钟无操作提示' },
    { value: 60, label: '60 分钟无操作提示' },
    { value: 120, label: '2 小时无操作提示' }
  ];

  var TRANSPORT_OPTIONS = [
    { value: 'stdio', label: 'stdio' },
    { value: 'streamable-http', label: 'streamable-http' },
    { value: 'sse', label: 'sse' }
  ];

  var BRIDGE_MODE_OPTIONS = [
    { value: 'auto-http', label: 'auto-http — stdio 自动桥接为 Streamable HTTP' },
    { value: 'auto-sse', label: 'auto-sse — stdio 自动桥接为 SSE 端点' },
    { value: 'passthrough', label: 'passthrough — 原生 HTTP/SSE 反向代理透传' }
  ];

  var PROCESS_MANAGER_OPTIONS = [
    { value: 'systemd', label: 'systemd — Linux 系统守护进程' },
    { value: 'pm2', label: 'pm2 — Node.js 进程守护管理器' },
    { value: 'docker', label: 'docker — 独立容器运行时隔离' },
    { value: 'agent-supervisor', label: 'agent-supervisor — Agent 内置轻量托管' }
  ];

  var EXTENSION_TEMPLATE_CODE = [
    "(function () {",
    "  'use strict';",
    "",
    "  window.MCPRelay.registerPage({",
    "    id: 'protocol-inspector',",
    "    group: 'extensions',              // 'workspace' | 'extensions' | 'system'",
    "    title: '协议流量分析',",
    "    enTitle: 'Protocol Inspector',",
    "    description: '实时抓包与回放 JSON-RPC 2.0 MCP 工具调用流量',",
    "    icon: 'troubleshoot',             // Material Symbols Outlined",
    "    order: 60,",
    "    shortcut: '5',                    // Alt+5 & Ctrl+K 快捷直达",
    "    badge: (state) => ({",
    "      text: String((state.mcps || []).length),",
    "      tone: 'violet'",
    "    }),",
    "    headerActions: (ctx) => [",
    "      {",
    "        id: 'clear-trace',",
    "        label: '清空抓包',",
    "        icon: 'delete_sweep',",
    "        variant: 'ghost',",
    "        onClick: () => ctx.ui.toast('已清空当前追踪缓冲区', 'info')",
    "      }",
    "    ],",
    "    mount(container, ctx) {",
    "      const state = ctx.store.getState();",
    "      container.innerHTML = `<div class=\"wb-card\">",
    "        <div class=\"wb-card-header\">",
    "          <div class=\"wb-card-title\">自定义扩展子页面已挂载</div>",
    "        </div>",
    "        <div class=\"wb-card-body\">",
    "          当前连接模式：<code class=\"wb-mono\">${ctx.ui.escapeHtml(state.settings.connectionMode)}</code>",
    "        </div>",
    "      </div>`;",
    "      return () => { /* 卸载清理定时器与监听器 */ };",
    "    },",
    "    onStateChange(state, container, ctx) {",
    "      // Store 状态变更时按需增量更新 DOM",
    "    }",
    "  });",
    "})();"
  ].join('\n');

  var GROUP_ORDER = { workspace: 0, extensions: 1, system: 2 };
  var GROUP_META = {
    workspace: { label: 'Workspace', tone: 'cyan' },
    extensions: { label: 'Extensions', tone: 'violet' },
    system: { label: 'System', tone: 'neutral' }
  };

  function safeEscape(ctx, str) {
    if (ctx && ctx.ui && typeof ctx.ui.escapeHtml === 'function') {
      return ctx.ui.escapeHtml(String(str == null ? '' : str));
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

  function normalizeHex(val) {
    if (typeof val !== 'string') return null;
    var trimmed = val.trim();
    if (!trimmed) return null;
    if (trimmed.charAt(0) !== '#') trimmed = '#' + trimmed;
    if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
      return trimmed.toUpperCase();
    }
    return null;
  }

  function normalizeSettings(raw) {
    var s = raw || {};
    return {
      themeVariant: s.themeVariant || 'light',
      accentColor: normalizeHex(s.accentColor) || '#22D3EE',
      density: s.density || 'comfortable',
      monoFont: s.monoFont || 'JetBrains Mono',
      fontSize: typeof s.fontSize === 'number' ? s.fontSize : Number(s.fontSize) || 13.5,
      sidebarCollapsed: Boolean(s.sidebarCollapsed),
      showSparklines: s.showSparklines !== false,
      reducedMotion: Boolean(s.reducedMotion),
      connectionMode: s.connectionMode === 'live' ? 'live' : 'mock',
      sshBridgeUrl: typeof s.sshBridgeUrl === 'string' ? s.sshBridgeUrl : 'http://127.0.0.1:17320',
      defaultPage: s.defaultPage || 'mcp-hub',
      language: s.language === 'en-US' ? 'en-US' : 'zh-CN',
      localMcpDir: typeof s.localMcpDir === 'string' ? s.localMcpDir : '~/mcp-servers',
      healthPollIntervalSec: typeof s.healthPollIntervalSec === 'number' ? s.healthPollIntervalSec : 30,
      requestTimeoutMs: typeof s.requestTimeoutMs === 'number' && s.requestTimeoutMs > 0 ? s.requestTimeoutMs : 10000,
      notifyOnDeploy: s.notifyOnDeploy !== false,
      notifyOnOffline: s.notifyOnOffline !== false,
      defaultTransport: s.defaultTransport || 'stdio',
      defaultBridgeMode: s.defaultBridgeMode || 'auto-http',
      defaultProcessManager: s.defaultProcessManager || 'systemd',
      autoCompressUpload: s.autoCompressUpload !== false,
      autoRollbackOnFail: s.autoRollbackOnFail !== false,
      ignorePatterns: typeof s.ignorePatterns === 'string' ? s.ignorePatterns : DEFAULT_IGNORE_PATTERNS,
      maskSecretsByDefault: s.maskSecretsByDefault !== false,
      autoLockMinutes: typeof s.autoLockMinutes === 'number' ? s.autoLockMinutes : 0
    };
  }

  function getMonoStack(fontName) {
    for (var i = 0; i < MONO_FONT_OPTIONS.length; i++) {
      if (MONO_FONT_OPTIONS[i].value === fontName) {
        return MONO_FONT_OPTIONS[i].stack;
      }
    }
    return 'var(--font-mono)';
  }

  function formatDateStamp() {
    var d = new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return '' + y + m + day;
  }

  function formatTimeHMS() {
    var d = new Date();
    return (
      String(d.getHours()).padStart(2, '0') +
      ':' +
      String(d.getMinutes()).padStart(2, '0') +
      ':' +
      String(d.getSeconds()).padStart(2, '0')
    );
  }

  function countIgnorePatterns(raw) {
    if (!raw || typeof raw !== 'string') return 0;
    return raw
      .split(/[,\n\r]+/)
      .map(function (p) { return p.trim(); })
      .filter(Boolean).length;
  }

  function normalizeSectionParam(section) {
    if (!section || typeof section !== 'string') return null;
    var lower = section.toLowerCase().trim();
    if (lower === 'plugins' || lower === 'plugin' || lower === 'registry' || lower === 'extension') {
      return 'extensions';
    }
    if (lower === 'theme' || lower === 'ui') {
      return 'appearance';
    }
    if (lower === 'backup' || lower === 'data') {
      return 'security';
    }
    if (lower === 'sync' || lower === 'gist' || lower === 'cloud-sync' || lower === 'server' || lower === 'password' || lower === 'persistence') {
      return 'cloud';
    }
    for (var i = 0; i < CATEGORIES.length; i++) {
      if (CATEGORIES[i].id === lower) return lower;
    }
    return null;
  }

  function getSortedPages(ctx) {
    var list = [];
    if (ctx && typeof ctx.pages === 'function') {
      list = ctx.pages() || [];
    } else if (window.MCPRelay && typeof window.MCPRelay.getPages === 'function') {
      list = window.MCPRelay.getPages() || [];
    }
    return list.slice().sort(function (a, b) {
      var ga = GROUP_ORDER[a.group] != null ? GROUP_ORDER[a.group] : 99;
      var gb = GROUP_ORDER[b.group] != null ? GROUP_ORDER[b.group] : 99;
      if (ga !== gb) return ga - gb;
      var oa = typeof a.order === 'number' ? a.order : 100;
      var ob = typeof b.order === 'number' ? b.order : 100;
      if (oa !== ob) return oa - ob;
      return String(a.id || '').localeCompare(String(b.id || ''));
    });
  }

  function getPagesSignature(pages, ctx) {
    var langTag = isEnLang(ctx) ? 'en' : 'zh';
    return langTag + '::' + pages
      .map(function (p) {
        return [p.id, p.group, p.title, p.enTitle, p.shortcut, p.order].join(':');
      })
      .join('|');
  }

  function findScrollParent(el) {
    var cur = el;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      var style = window.getComputedStyle(cur);
      var ov = style.overflowY;
      if ((ov === 'auto' || ov === 'scroll') && cur.scrollHeight >= cur.clientHeight) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return null;
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.st-page {',
      '  max-width: 1040px;',
      '  margin: 0 auto;',
      '  padding: 4px 0 56px;',
      '  color: var(--text-primary);',
      '  font-family: var(--font-body);',
      '}',

      /* Calm Page Header */
      '.st-header {',
      '  display: flex;',
      '  align-items: flex-end;',
      '  justify-content: space-between;',
      '  gap: 20px;',
      '  margin-bottom: 32px;',
      '  flex-wrap: wrap;',
      '}',
      '.st-header-title {',
      '  margin: 0;',
      '  font-family: var(--font-display);',
      '  font-size: 22px;',
      '  font-weight: 600;',
      '  letter-spacing: -0.025em;',
      '  color: var(--text-primary);',
      '  line-height: 1.3;',
      '}',
      '.st-header-sub {',
      '  margin: 6px 0 0;',
      '  font-size: 13px;',
      '  color: var(--text-secondary);',
      '  line-height: 1.55;',
      '}',
      '.st-ver-pill {',
      '  font-family: var(--font-mono);',
      '  font-size: 11.5px;',
      '  color: var(--text-muted);',
      '  padding: 4px 10px;',
      '  border-radius: 6px;',
      '  background: var(--bg-card);',
      '  border: 1px solid var(--border-subtle);',
      '  white-space: nowrap;',
      '}',

      /* Centered 2-Column Layout */
      '.st-layout {',
      '  display: grid;',
      '  grid-template-columns: 196px minmax(0, 1fr);',
      '  gap: 36px;',
      '  align-items: start;',
      '}',

      /* Ultra-clean Borderless Left Rail */
      '.st-nav-rail {',
      '  position: sticky;',
      '  top: 12px;',
      '  display: flex;',
      '  flex-direction: column;',
      '}',
      '.st-nav-list {',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 6px;',
      '}',
      '.st-cat-btn {',
      '  width: 100%;',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 6px;',
      '  padding: 9px 11px 9px 12px;',
      '  border-radius: 8px;',
      '  border: 1px solid transparent;',
      '  background: transparent;',
      '  color: var(--text-secondary);',
      '  font-family: var(--font-body);',
      '  font-size: 12.5px;',
      '  font-weight: 450;',
      '  letter-spacing: -0.01em;',
      '  text-align: left;',
      '  cursor: pointer;',
      '  transition: background 150ms ease, color 150ms ease, border-color 150ms ease;',
      '}',
      '.st-cat-btn:hover {',
      '  background: var(--bg-elevated);',
      '  color: var(--text-primary);',
      '}',
      '.st-cat-btn.is-active {',
      '  background: var(--bg-card);',
      '  border-color: var(--border-subtle);',
      '  color: var(--accent);',
      '  font-weight: 500;',
      '}',
      '.st-cat-label {',
      '  overflow: hidden;',
      '  text-overflow: ellipsis;',
      '  white-space: nowrap;',
      '  min-width: 0;',
      '}',
      '.st-cat-dot {',
      '  width: 5.5px;',
      '  height: 5.5px;',
      '  border-radius: 9999px;',
      '  background: var(--accent);',
      '  opacity: 0;',
      '  transform: scale(0.5);',
      '  flex-shrink: 0;',
      '  transition: opacity 150ms ease, transform 150ms ease;',
      '}',
      '.st-cat-btn.is-active .st-cat-dot {',
      '  opacity: 1;',
      '  transform: scale(1);',
      '}',
      '.st-rail-footer {',
      '  margin-top: 22px;',
      '  padding-top: 14px;',
      '  border-top: 1px solid var(--border-subtle);',
      '}',
      '.st-rail-toggle {',
      '  width: 100%;',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 6px;',
      '  padding: 6px 12px;',
      '  border-radius: 6px;',
      '  border: none;',
      '  background: transparent;',
      '  color: var(--text-muted);',
      '  font-size: 12px;',
      '  font-weight: 450;',
      '  text-align: left;',
      '  cursor: pointer;',
      '  transition: color 140ms ease, background 140ms ease;',
      '}',
      '.st-rail-toggle:hover {',
      '  color: var(--text-secondary);',
      '  background: var(--bg-elevated);',
      '}',
      '.st-rail-toggle .material-symbols-outlined {',
      '  font-size: 15px;',
      '  opacity: 0.75;',
      '}',

      /* Right Content Area & Generous Section Card */
      '.st-content {',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 24px;',
      '  min-width: 0;',
      '}',
      '.st-section {',
      '  scroll-margin-top: 20px;',
      '  background: var(--bg-card);',
      '  border: 1px solid var(--border-default);',
      '  border-radius: 12px;',
      '  padding: 28px 32px;',
      '  display: flex;',
      '  flex-direction: column;',
      '  transition: border-color 180ms ease, box-shadow 220ms ease;',
      '}',
      '.st-section.is-hidden {',
      '  display: none;',
      '}',
      '.st-section.is-flashing {',
      '  border-color: var(--border-accent);',
      '  box-shadow: 0 0 0 1px var(--accent-soft);',
      '}',
      '.st-sec-head {',
      '  padding-bottom: 20px;',
      '  border-bottom: 1px solid var(--border-subtle);',
      '}',
      '.st-sec-title {',
      '  margin: 0;',
      '  font-family: var(--font-display);',
      '  font-size: 16px;',
      '  font-weight: 600;',
      '  letter-spacing: -0.015em;',
      '  color: var(--text-primary);',
      '  line-height: 1.35;',
      '}',
      '.st-sec-desc {',
      '  margin: 5px 0 0;',
      '  font-size: 13px;',
      '  color: var(--text-secondary);',
      '  line-height: 1.5;',
      '}',

      /* Spacious Horizontal Divider Rows */
      '.st-row {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 24px;',
      '  padding: 22px 0;',
      '  border-bottom: 1px solid var(--border-subtle);',
      '}',
      '.st-row:last-child {',
      '  border-bottom: none;',
      '  padding-bottom: 0;',
      '}',
      '.st-row.is-stack {',
      '  flex-direction: column;',
      '  align-items: stretch;',
      '  gap: 16px;',
      '}',
      '.st-row-top {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 20px;',
      '  flex-wrap: wrap;',
      '}',
      '.st-row-info {',
      '  flex: 1;',
      '  min-width: 200px;',
      '}',
      '.st-row-control {',
      '  flex-shrink: 0;',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: flex-end;',
      '  gap: 10px;',
      '  flex-wrap: wrap;',
      '}',
      '.st-field-label {',
      '  display: block;',
      '  font-size: 13.5px;',
      '  font-weight: 500;',
      '  color: var(--text-primary);',
      '  line-height: 1.4;',
      '  margin: 0 0 4px;',
      '}',
      '.st-field-desc {',
      '  font-size: 12.5px;',
      '  color: var(--text-muted);',
      '  line-height: 1.5;',
      '}',

      /* Uniform 40px Controls inside Settings */
      '.st-page .wb-input,',
      '.st-page .wb-select {',
      '  height: 40px;',
      '  padding: 0 14px;',
      '  border-radius: 8px;',
      '  font-size: 13px;',
      '}',
      '.st-page .wb-select {',
      '  padding-right: 34px;',
      '  background-position: right 12px center;',
      '}',
      '.st-page .wb-textarea {',
      '  padding: 12px 14px;',
      '  border-radius: 8px;',
      '  font-size: 12.5px;',
      '  line-height: 1.6;',
      '}',
      '.st-control-w {',
      '  width: 268px;',
      '  max-width: 100%;',
      '}',
      '.st-control-w-lg {',
      '  width: 316px;',
      '  max-width: 100%;',
      '}',
      '.st-control-w-sm {',
      '  width: 176px;',
      '  max-width: 100%;',
      '}',

      /* Minimalist Theme Variant Cards (Dark + Daylight Light) */
      '.st-theme-grid {',
      '  display: grid;',
      '  grid-template-columns: repeat(4, minmax(0, 1fr));',
      '  gap: 12px;',
      '}',
      '@media (max-width: 900px) {',
      '  .st-theme-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }',
      '}',
      '.st-theme-card {',
      '  display: flex;',
      '  flex-direction: column;',
      '  justify-content: space-between;',
      '  gap: 18px;',
      '  min-height: 106px;',
      '  padding: 16px 18px;',
      '  border-radius: 10px;',
      '  border: 1px solid var(--border-default);',
      '  text-align: left;',
      '  cursor: pointer;',
      '  transition: border-color 150ms ease, box-shadow 150ms ease, transform 150ms ease;',
      '}',
      '.st-theme-card:hover {',
      '  border-color: var(--border-strong);',
      '}',
      '.st-theme-card.is-active {',
      '  border-color: var(--accent);',
      '  box-shadow: inset 0 0 0 1px var(--accent-soft);',
      '}',
      '.st-theme-top {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 8px;',
      '}',
      '.st-theme-swatch {',
      '  width: 16px;',
      '  height: 16px;',
      '  border-radius: 9999px;',
      '  border: 1px solid rgba(255, 255, 255, 0.22);',
      '  flex-shrink: 0;',
      '}',
      '.st-theme-check {',
      '  font-size: 18px;',
      '  color: var(--accent);',
      '  opacity: 0;',
      '  transition: opacity 150ms ease;',
      '  flex-shrink: 0;',
      '}',
      '.st-theme-card.is-active .st-theme-check {',
      '  opacity: 1;',
      '}',
      '.st-theme-name {',
      '  font-size: 13.5px;',
      '  font-weight: 500;',
      '  color: var(--text-primary);',
      '  line-height: 1.35;',
      '}',
      '.st-theme-hex {',
      '  font-family: var(--font-mono);',
      '  font-size: 12px;',
      '  color: var(--text-muted);',
      '  margin-top: 3px;',
      '}',

      /* Accent Swatches + Custom Color */
      '.st-accent-bar {',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 12px;',
      '  flex-wrap: wrap;',
      '}',
      '.st-accent-dot {',
      '  position: relative;',
      '  width: 28px;',
      '  height: 28px;',
      '  border-radius: 9999px;',
      '  border: 1px solid var(--border-strong);',
      '  cursor: pointer;',
      '  display: inline-flex;',
      '  align-items: center;',
      '  justify-content: center;',
      '  transition: transform 140ms ease, box-shadow 140ms ease;',
      '}',
      '.st-accent-dot:hover {',
      '  transform: scale(1.07);',
      '}',
      '.st-accent-dot.is-active {',
      '  box-shadow: 0 0 0 2px var(--bg-card), 0 0 0 3.5px var(--swatch-hex, var(--accent));',
      '}',
      '.st-accent-dot .material-symbols-outlined {',
      '  font-size: 14px;',
      '  opacity: 0;',
      '}',
      '.st-accent-dot.is-active .material-symbols-outlined {',
      '  opacity: 1;',
      '}',
      '.st-accent-sep {',
      '  width: 1px;',
      '  height: 20px;',
      '  background: var(--border-default);',
      '  margin: 0 2px;',
      '}',
      '.st-custom-color {',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 7px;',
      '  height: 36px;',
      '  padding: 0 10px 0 6px;',
      '  border-radius: 9999px;',
      '  background: var(--bg-inset);',
      '  border: 1px solid var(--border-default);',
      '}',
      '.st-custom-color:focus-within {',
      '  border-color: var(--accent);',
      '  box-shadow: 0 0 0 2px var(--accent-soft);',
      '}',
      '.st-color-picker-wrap {',
      '  position: relative;',
      '  width: 22px;',
      '  height: 22px;',
      '  border-radius: 9999px;',
      '  overflow: hidden;',
      '  border: 1px solid var(--border-strong);',
      '  flex-shrink: 0;',
      '}',
      '.st-color-picker {',
      '  position: absolute;',
      '  inset: -4px;',
      '  width: 30px;',
      '  height: 30px;',
      '  padding: 0;',
      '  border: none;',
      '  background: transparent;',
      '  cursor: pointer;',
      '}',
      '.st-hex-input {',
      '  width: 68px;',
      '  border: none;',
      '  background: transparent;',
      '  color: var(--text-primary);',
      '  font-family: var(--font-mono);',
      '  font-size: 12px;',
      '  text-transform: uppercase;',
      '  outline: none;',
      '}',

      /* Segmented Control (40px height) */
      '.st-segmented {',
      '  display: inline-flex;',
      '  align-items: center;',
      '  min-height: 40px;',
      '  padding: 3px;',
      '  gap: 3px;',
      '  border-radius: 8px;',
      '  background: var(--bg-inset);',
      '  border: 1px solid var(--border-default);',
      '  flex-wrap: wrap;',
      '}',
      '.st-seg-btn {',
      '  height: 32px;',
      '  padding: 0 13px;',
      '  border-radius: 6px;',
      '  border: 1px solid transparent;',
      '  background: transparent;',
      '  color: var(--text-secondary);',
      '  font-family: var(--font-body);',
      '  font-size: 12.5px;',
      '  font-weight: 500;',
      '  cursor: pointer;',
      '  white-space: nowrap;',
      '  transition: background 140ms ease, color 140ms ease, border-color 140ms ease;',
      '}',
      '.st-seg-btn:hover {',
      '  color: var(--text-primary);',
      '}',
      '.st-seg-btn.is-active {',
      '  background: var(--bg-elevated);',
      '  color: var(--accent);',
      '  border-color: var(--border-accent);',
      '}',

      /* Monospace Live Preview */
      '.st-mono-preview {',
      '  padding: 12px 16px;',
      '  border-radius: 8px;',
      '  background: var(--bg-inset);',
      '  border: 1px solid var(--border-subtle);',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 6px;',
      '}',
      '.st-mono-preview-head {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  font-size: 11px;',
      '  color: var(--text-muted);',
      '  font-family: var(--font-mono);',
      '}',
      '.st-mono-preview-line {',
      '  font-size: 12.5px;',
      '  line-height: 1.55;',
      '  font-variant-numeric: tabular-nums;',
      '  overflow-x: auto;',
      '  white-space: nowrap;',
      '  color: var(--text-primary);',
      '}',
      '.st-tok-ok { color: var(--emerald); }',
      '.st-tok-acc { color: var(--accent); }',
      '.st-tok-vio { color: var(--violet); }',
      '.st-tok-amb { color: var(--amber); }',
      '.st-tok-mut { color: var(--text-muted); }',
      '.st-cloud-status {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 12px;',
      '  padding: 14px 16px;',
      '  border-radius: 10px;',
      '  background: var(--bg-inset);',
      '  border: 1px solid var(--border-default);',
      '  margin-bottom: 6px;',
      '  flex-wrap: wrap;',
      '}',
      '.st-cloud-status.is-synced { border-color: var(--emerald-border); }',
      '.st-cloud-status.is-error { border-color: var(--rose-border); }',
      '.st-cloud-status.is-syncing { border-color: var(--accent-border); }',
      '.st-cloud-input-row {',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 8px;',
      '  width: 100%;',
      '}',
      '.st-cloud-input-row .wb-input { flex: 1; min-width: 0; }',
      '.st-pw-grid {',
      '  display: grid;',
      '  grid-template-columns: repeat(2, minmax(0, 1fr));',
      '  gap: 14px;',
      '}',
      '@media (max-width: 720px) {',
      '  .st-pw-grid { grid-template-columns: 1fr; }',
      '}',
      '.st-cloud-panel.is-hidden { display: none !important; }',
      '.st-cloud-tip {',
      '  font-size: 12px;',
      '  color: var(--text-muted);',
      '  line-height: 1.55;',
      '}',
      '.st-cloud-tip a {',
      '  color: var(--accent);',
      '  text-decoration: underline;',
      '  text-underline-offset: 2px;',
      '}',

      /* Toggle Switch */
      '.st-switch {',
      '  position: relative;',
      '  width: 42px;',
      '  height: 24px;',
      '  flex-shrink: 0;',
      '  border-radius: 9999px;',
      '  border: 1px solid var(--border-strong);',
      '  background: var(--bg-inset);',
      '  cursor: pointer;',
      '  padding: 0;',
      '  transition: background 150ms ease, border-color 150ms ease;',
      '}',
      '.st-switch-knob {',
      '  position: absolute;',
      '  top: 3px;',
      '  left: 3px;',
      '  width: 16px;',
      '  height: 16px;',
      '  border-radius: 9999px;',
      '  background: var(--text-secondary);',
      '  transition: transform 150ms ease, background 150ms ease;',
      '}',
      '.st-switch.is-on {',
      '  background: var(--accent-soft);',
      '  border-color: var(--border-accent);',
      '}',
      '.st-switch.is-on .st-switch-knob {',
      '  transform: translateX(18px);',
      '  background: var(--accent);',
      '}',

      /* Calm Inline Callout */
      '.st-callout {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 16px;',
      '  padding: 16px 18px;',
      '  border-radius: 10px;',
      '  background: var(--bg-inset);',
      '  border: 1px solid var(--border-subtle);',
      '  flex-wrap: wrap;',
      '}',
      '.st-callout.is-live {',
      '  border-color: var(--border-accent);',
      '}',
      '.st-callout.is-ext {',
      '  border-color: rgba(167, 139, 250, 0.24);',
      '}',
      '.st-callout-main {',
      '  display: flex;',
      '  align-items: flex-start;',
      '  gap: 12px;',
      '  flex: 1;',
      '  min-width: 240px;',
      '}',
      '.st-callout-icon {',
      '  font-size: 18px;',
      '  margin-top: 2px;',
      '  flex-shrink: 0;',
      '  color: var(--accent);',
      '}',
      '.st-callout.is-ext .st-callout-icon {',
      '  color: var(--violet);',
      '}',
      '.st-callout-title {',
      '  font-size: 13px;',
      '  font-weight: 500;',
      '  color: var(--text-primary);',
      '  margin-bottom: 3px;',
      '}',
      '.st-callout-body {',
      '  font-size: 12px;',
      '  color: var(--text-secondary);',
      '  line-height: 1.55;',
      '}',
      '.st-callout-actions {',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 8px;',
      '  flex-wrap: wrap;',
      '}',

      /* Input With Unit */
      '.st-input-group {',
      '  position: relative;',
      '  display: flex;',
      '  align-items: center;',
      '}',
      '.st-input-group .wb-input {',
      '  width: 100%;',
      '  padding-right: 42px;',
      '}',
      '.st-input-unit {',
      '  position: absolute;',
      '  right: 13px;',
      '  font-family: var(--font-mono);',
      '  font-size: 11.5px;',
      '  color: var(--text-muted);',
      '  pointer-events: none;',
      '}',

      /* Quiet Link & Helper Meta */
      '.st-link-btn {',
      '  border: none;',
      '  background: transparent;',
      '  color: var(--accent);',
      '  font-size: 12px;',
      '  cursor: pointer;',
      '  padding: 4px 8px;',
      '  border-radius: 6px;',
      '  transition: background 140ms ease;',
      '}',
      '.st-link-btn:hover {',
      '  background: var(--accent-soft);',
      '}',
      '.st-meta-mono {',
      '  font-family: var(--font-mono);',
      '  font-size: 12px;',
      '  color: var(--text-muted);',
      '}',

      /* Security Checkbox & Action Controls */
      '.st-checkbox-row {',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 9px;',
      '  font-size: 13px;',
      '  color: var(--text-primary);',
      '  cursor: pointer;',
      '  user-select: none;',
      '  flex-wrap: wrap;',
      '}',
      '.st-checkbox-row input[type="checkbox"] {',
      '  width: 15px;',
      '  height: 15px;',
      '  accent-color: var(--accent);',
      '  cursor: pointer;',
      '}',
      '.st-actions-inline {',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 10px;',
      '  flex-wrap: wrap;',
      '}',
      '.st-btn-danger-ghost {',
      '  height: var(--control-h, 38px);',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 6px;',
      '  padding: 0 14px;',
      '  border-radius: var(--radius-sm, 6px);',
      '  border: 1px solid rgba(244, 63, 94, 0.34);',
      '  background: transparent;',
      '  color: var(--rose);',
      '  font-size: 12.5px;',
      '  font-weight: 500;',
      '  cursor: pointer;',
      '  white-space: nowrap;',
      '  transition: background 140ms ease, border-color 140ms ease;',
      '}',
      '.st-btn-danger-ghost:hover {',
      '  background: var(--rose-soft);',
      '  border-color: var(--rose);',
      '}',

      /* Page Registry Table */
      '.st-table-wrap {',
      '  border: 1px solid var(--border-default);',
      '  border-radius: 10px;',
      '  overflow-x: auto;',
      '  background: var(--bg-inset);',
      '}',
      '.st-reg-table {',
      '  width: 100%;',
      '  border-collapse: collapse;',
      '  font-size: 12.5px;',
      '}',
      '.st-reg-table th {',
      '  text-align: left;',
      '  padding: 11px 14px;',
      '  font-size: 11px;',
      '  font-weight: 600;',
      '  text-transform: uppercase;',
      '  letter-spacing: 0.04em;',
      '  color: var(--text-muted);',
      '  border-bottom: 1px solid var(--border-subtle);',
      '  background: var(--bg-chrome);',
      '  white-space: nowrap;',
      '}',
      '.st-reg-table td {',
      '  padding: 12px 14px;',
      '  border-bottom: 1px solid var(--border-subtle);',
      '  vertical-align: middle;',
      '  color: var(--text-primary);',
      '}',
      '.st-reg-table tbody tr:last-child td {',
      '  border-bottom: none;',
      '}',
      '.st-reg-table tbody tr:hover {',
      '  background: var(--bg-elevated);',
      '}',
      '.st-page-cell {',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 10px;',
      '}',
      '.st-page-cell-icon {',
      '  font-size: 16px;',
      '  color: var(--text-secondary);',
      '}',
      '.st-page-cell-sub {',
      '  font-size: 11.5px;',
      '  color: var(--text-muted);',
      '  margin-top: 1px;',
      '}',
      '.st-kbd {',
      '  display: inline-flex;',
      '  align-items: center;',
      '  padding: 2px 7px;',
      '  border-radius: 4px;',
      '  background: var(--bg-elevated);',
      '  border: 1px solid var(--border-default);',
      '  font-family: var(--font-mono);',
      '  font-size: 11px;',
      '  color: var(--text-secondary);',
      '}',

      /* Extension Template Code Panel */
      '.st-code-panel {',
      '  border-radius: 10px;',
      '  background: var(--bg-inset);',
      '  border: 1px solid var(--border-default);',
      '  overflow: hidden;',
      '}',
      '.st-code-head {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 10px;',
      '  padding: 10px 14px;',
      '  background: var(--bg-chrome);',
      '  border-bottom: 1px solid var(--border-subtle);',
      '  font-family: var(--font-mono);',
      '  font-size: 11.5px;',
      '  color: var(--text-secondary);',
      '}',
      '.st-code-pre {',
      '  margin: 0;',
      '  padding: 14px 16px;',
      '  overflow-x: auto;',
      '  font-family: var(--font-mono);',
      '  font-size: 12px;',
      '  line-height: 1.65;',
      '  color: var(--text-primary);',
      '  tab-size: 2;',
      '}',

      /* Import Config Modal */
      '.st-modal-stack {',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 16px;',
      '}',
      '.st-drop-bar {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 12px;',
      '  padding: 14px 16px;',
      '  border-radius: 10px;',
      '  background: var(--bg-inset);',
      '  border: 1px dashed var(--border-default);',
      '  flex-wrap: wrap;',
      '}',
      '.st-drop-bar.is-drag {',
      '  border-color: var(--accent);',
      '  background: var(--accent-soft);',
      '}',
      '.st-import-status {',
      '  font-size: 12px;',
      '  padding: 10px 12px;',
      '  border-radius: 8px;',
      '  background: var(--bg-inset);',
      '  border: 1px solid var(--border-subtle);',
      '  color: var(--text-secondary);',
      '}',
      '.st-import-status.is-ok {',
      '  border-color: rgba(16, 185, 129, 0.35);',
      '  background: var(--emerald-soft);',
      '  color: var(--emerald);',
      '}',
      '.st-import-status.is-err {',
      '  border-color: rgba(244, 63, 94, 0.4);',
      '  background: var(--rose-soft);',
      '  color: var(--rose);',
      '}',
      '.st-modal-footer {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: flex-end;',
      '  gap: 10px;',
      '  padding-top: 6px;',
      '}',

      /* Skill Offload Storage Indicator & Automated Server Core Backups Card */
      '.st-offload-pill-box {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 12px;',
      '  padding: 12px 16px;',
      '  border-radius: 10px;',
      '  background: var(--bg-inset);',
      '  border: 1px solid var(--border-subtle);',
      '  margin-top: 10px;',
      '  flex-wrap: wrap;',
      '}',
      '.st-offload-pill-box.is-offloaded {',
      '  border-color: var(--emerald-border);',
      '  background: var(--emerald-soft);',
      '}',
      '.st-backup-card {',
      '  margin-top: 6px;',
      '  padding: 20px 22px;',
      '  border-radius: 11px;',
      '  background: var(--bg-inset);',
      '  border: 1px solid var(--border-default);',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 18px;',
      '}',
      '.st-backup-card-head {',
      '  display: flex;',
      '  align-items: flex-start;',
      '  justify-content: space-between;',
      '  gap: 14px;',
      '  flex-wrap: wrap;',
      '  padding-bottom: 14px;',
      '  border-bottom: 1px solid var(--border-subtle);',
      '}',
      '.st-backup-subbox {',
      '  padding: 14px 16px;',
      '  border-radius: 9px;',
      '  background: var(--bg-card);',
      '  border: 1px solid var(--border-subtle);',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 12px;',
      '}',
      '.st-backup-list {',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 8px;',
      '}',
      '.st-backup-item {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 12px;',
      '  padding: 11px 14px;',
      '  border-radius: 8px;',
      '  background: var(--bg-card);',
      '  border: 1px solid var(--border-default);',
      '  flex-wrap: wrap;',
      '}',
      '.st-backup-item:hover {',
      '  border-color: var(--border-strong);',
      '}',
      '.st-backup-meta {',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 8px;',
      '  flex-wrap: wrap;',
      '  font-family: var(--font-mono);',
      '  font-size: 11.5px;',
      '  color: var(--text-muted);',
      '  margin-top: 3px;',
      '}',

      /* Hot-mounted Audit Preview Extension */
      '.st-audit-kpis {',
      '  display: grid;',
      '  grid-template-columns: repeat(4, minmax(0, 1fr));',
      '  gap: 14px;',
      '  margin-bottom: 20px;',
      '}',
      '.st-audit-kpi {',
      '  padding: 16px 18px;',
      '  border-radius: 12px;',
      '  background: var(--bg-card);',
      '  border: 1px solid var(--border-default);',
      '}',
      '.st-audit-kpi-label {',
      '  font-size: 12px;',
      '  color: var(--text-muted);',
      '}',
      '.st-audit-kpi-val {',
      '  font-family: var(--font-mono);',
      '  font-size: 20px;',
      '  font-weight: 600;',
      '  color: var(--text-primary);',
      '  margin-top: 6px;',
      '  font-variant-numeric: tabular-nums;',
      '}',

      /* Responsive Adjustments */
      '@media (max-width: 960px) {',
      '  .st-layout {',
      '    grid-template-columns: minmax(0, 1fr);',
      '    gap: 20px;',
      '  }',
      '  .st-nav-rail {',
      '    position: static;',
      '    gap: 10px;',
      '  }',
      '  .st-nav-list {',
      '    flex-direction: row;',
      '    overflow-x: auto;',
      '    padding-bottom: 4px;',
      '  }',
      '  .st-cat-btn {',
      '    width: auto;',
      '    flex-shrink: 0;',
      '  }',
      '  .st-rail-footer {',
      '    margin-top: 4px;',
      '    padding-top: 10px;',
      '  }',
      '  .st-rail-toggle {',
      '    width: auto;',
      '  }',
      '  .st-section {',
      '    padding: 22px 20px;',
      '  }',
      '  .st-row {',
      '    flex-direction: column;',
      '    align-items: stretch;',
      '    gap: 14px;',
      '  }',
      '  .st-row-control {',
      '    justify-content: flex-start;',
      '  }',
      '  .st-control-w,',
      '  .st-control-w-lg {',
      '    width: 100%;',
      '  }',
      '  .st-audit-kpis {',
      '    grid-template-columns: repeat(2, minmax(0, 1fr));',
      '  }',
      '}',
      '@media (max-width: 680px) {',
      '  .st-theme-grid,',
      '  .st-audit-kpis {',
      '    grid-template-columns: minmax(0, 1fr);',
      '  }',
      '}'
    ].join('\n');
    document.head.appendChild(style);
  }

  function renderHighlightedTemplate(ctx) {
    var e = function (s) { return safeEscape(ctx, s); };
    return [
      "<span class='st-tok-mut'>(function () {</span>",
      "  <span class='st-tok-ok'>'use strict'</span>;",
      "",
      "  <span class='st-tok-vio'>window.MCPRelay</span>.<span class='st-tok-acc'>registerPage</span>({",
      "    id: <span class='st-tok-ok'>'protocol-inspector'</span>,",
      "    group: <span class='st-tok-ok'>'extensions'</span>,              <span class='st-tok-mut'>// 'workspace' | 'extensions' | 'system'</span>",
      "    title: <span class='st-tok-ok'>'协议流量分析'</span>,",
      "    enTitle: <span class='st-tok-ok'>'Protocol Inspector'</span>,",
      "    description: <span class='st-tok-ok'>'实时抓包与回放 JSON-RPC 2.0 MCP 工具调用流量'</span>,",
      "    icon: <span class='st-tok-ok'>'troubleshoot'</span>,             <span class='st-tok-mut'>// Material Symbols Outlined</span>",
      "    order: <span class='st-tok-amb'>60</span>,",
      "    shortcut: <span class='st-tok-ok'>'5'</span>,                    <span class='st-tok-mut'>// Alt+5 &amp; Ctrl+K 快捷直达</span>",
      "    badge: (state) =&gt; ({ text: String((state.mcps || []).length), tone: <span class='st-tok-ok'>'violet'</span> }),",
      "    headerActions: (ctx) =&gt; [",
      "      { id: <span class='st-tok-ok'>'clear-trace'</span>, label: <span class='st-tok-ok'>'清空抓包'</span>, icon: <span class='st-tok-ok'>'delete_sweep'</span>, variant: <span class='st-tok-ok'>'ghost'</span>, onClick: () =&gt; {} }",
      "    ],",
      "    <span class='st-tok-acc'>mount</span>(container, ctx) {",
      "      <span class='st-tok-vio'>const</span> state = ctx.store.getState();",
      "      container.innerHTML = <span class='st-tok-ok'>`&lt;div class=\"wb-card\"&gt;...&lt;/div&gt;`</span>;",
      "      <span class='st-tok-vio'>return</span> () =&gt; { <span class='st-tok-mut'>/* 卸载清理逻辑 */</span> };",
      "    },",
      "    <span class='st-tok-acc'>onStateChange</span>(state, container, ctx) {",
      "      <span class='st-tok-mut'>// Store 变更时增量更新页面状态</span>",
      "    }",
      "  });",
      "<span class='st-tok-mut'>})();</span>"
    ].join('\n').replace(/__UNUSED__/g, e(''));
  }

  function renderThemeSwatchesHtml(currentTheme, ctx) {
    return THEME_VARIANTS.map(function (t) {
      var active = t.id === currentTheme;
      return (
        '<button type="button" class="st-theme-card' + (active ? ' is-active' : '') + '" data-theme-variant="' + t.id + '" aria-pressed="' + String(active) + '" style="background:' + t.surface + ';">' +
          '<div class="st-theme-top">' +
            '<span class="st-theme-swatch" style="background:' + t.dot + ';border-color:' + (t.dotBorder || 'rgba(255,255,255,0.22)') + ';"></span>' +
            '<span class="material-symbols-outlined st-theme-check">check_circle</span>' +
          '</div>' +
          '<div>' +
            '<div class="st-theme-name" style="color:' + (t.textColor || '#F1F5F9') + ';">' + safeEscape(ctx, t.name) + '</div>' +
            '<div class="st-theme-hex" style="color:' + (t.hexColor || '#94A3B8') + ';">' + safeEscape(ctx, t.hex) + '</div>' +
          '</div>' +
        '</button>'
      );
    }).join('');
  }

  function renderAccentBarHtml(currentAccent, ctx) {
    var norm = normalizeHex(currentAccent) || '#22D3EE';
    var en = isEnLang(ctx);
    var dots = ACCENT_PRESETS.map(function (a) {
      var active = norm === a.hex.toUpperCase();
      var colorName = en ? a.en : a.name;
      return (
        '<button type="button" class="st-accent-dot' + (active ? ' is-active' : '') + '"' +
          ' data-accent-preset="' + a.hex + '"' +
          ' title="' + safeEscape(ctx, colorName + ' ' + a.hex) + '"' +
          ' aria-label="' + safeEscape(ctx, colorName + ' ' + a.hex) + '"' +
          ' aria-pressed="' + String(active) + '"' +
          ' style="background:' + a.hex + ';--swatch-hex:' + a.hex + ';">' +
          '<span class="material-symbols-outlined" style="color:' + (a.checkColor || '#061318') + ';">check</span>' +
        '</button>'
      );
    }).join('');

    return (
      '<div class="st-accent-bar">' +
        dots +
        '<span class="st-accent-sep" aria-hidden="true"></span>' +
        '<div class="st-custom-color" title="自定义十六进制强调色">' +
          '<span class="st-color-picker-wrap" style="background:' + safeEscape(ctx, norm) + ';" data-role="custom-color-preview">' +
            '<input type="color" class="st-color-picker" data-role="accent-color-picker" value="' + safeEscape(ctx, norm.toLowerCase()) + '" aria-label="选择自定义强调色" />' +
          '</span>' +
          '<input type="text" class="st-hex-input" data-role="accent-hex-input" value="' + safeEscape(ctx, norm) + '" maxlength="7" spellcheck="false" aria-label="自定义强调色 HEX" />' +
        '</div>' +
      '</div>'
    );
  }

  function renderSegmentedHtml(attrName, options, activeVal, ctx) {
    return (
      '<div class="st-segmented" role="group">' +
      options.map(function (opt) {
        var active = String(opt.value) === String(activeVal);
        return (
          '<button type="button" class="st-seg-btn' + (active ? ' is-active' : '') + '"' +
            ' data-seg-key="' + safeEscape(ctx, attrName) + '"' +
            ' data-seg-val="' + safeEscape(ctx, opt.value) + '"' +
            ' aria-pressed="' + String(active) + '">' +
            safeEscape(ctx, opt.label) +
          '</button>'
        );
      }).join('') +
      '</div>'
    );
  }

  function renderToggleRowHtml(key, title, desc, checked, ctx) {
    var on = Boolean(checked);
    return (
      '<div class="st-row">' +
        '<div class="st-row-info">' +
          '<div class="st-field-label">' + safeEscape(ctx, title) + '</div>' +
          '<div class="st-field-desc">' + safeEscape(ctx, desc) + '</div>' +
        '</div>' +
        '<div class="st-row-control">' +
          '<button type="button" role="switch" aria-checked="' + String(on) + '" class="st-switch' + (on ? ' is-on' : '') + '" data-toggle-key="' + safeEscape(ctx, key) + '" aria-label="' + safeEscape(ctx, title) + '">' +
            '<span class="st-switch-knob"></span>' +
          '</button>' +
        '</div>' +
      '</div>'
    );
  }

  function renderAdapterCalloutHtml(state, settings) {
    var servers = Array.isArray(state.servers) ? state.servers : [];
    var readyCount = servers.filter(function (s) { return s.agentState === 'ready'; }).length;
    var isLive = settings.connectionMode === 'live';

    if (isLive) {
      return (
        '<div class="st-callout is-live">' +
          '<div class="st-callout-main">' +
            '<span class="material-symbols-outlined st-callout-icon">cloud_done</span>' +
            '<div>' +
              '<div class="st-callout-title">Live Remote Agent 直连模式已启用（' + readyCount + '/' + servers.length + ' 台节点就绪）</div>' +
              '<div class="st-callout-body">' +
                '直接通过 <code class="wb-mono">HTTP/HTTPS + Bearer Token + CORS</code> 调用每台节点的 <code class="wb-mono">mcp-relay-agent</code> 管理接口（<code class="wb-mono">/api/health</code>、<code class="wb-mono">/api/mcps/deploy</code>、<code class="wb-mono">/mcp/:slug</code>），无需额外中转后端。' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="st-callout-actions">' +
            '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-action="goto-add-local-agent">' +
              '<span class="material-symbols-outlined" style="font-size:15px;">dns</span>' +
              '<span>添加本地测试 Agent</span>' +
            '</button>' +
          '</div>' +
        '</div>'
      );
    }

    return (
      '<div class="st-callout">' +
        '<div class="st-callout-main">' +
          '<span class="material-symbols-outlined st-callout-icon">science</span>' +
          '<div>' +
            '<div class="st-callout-title">当前运行于 Mock 模拟演示模式（零网络副作用）</div>' +
            '<div class="st-callout-body">' +
              '所有部署流水线、日志流与工具调用均由内置仿真适配器即时响应。切换至 <code class="wb-mono">Live Remote Agent</code> 后将直连真实远端或本机 <code class="wb-mono">mcp-relay-agent</code>。' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="st-callout-actions">' +
          '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-action="goto-add-local-agent">' +
            '<span class="material-symbols-outlined" style="font-size:15px;">add_circle</span>' +
            '<span>添加本地测试 Agent</span>' +
          '</button>' +
        '</div>' +
      '</div>'
    );
  }

  function renderDefaultPageOptionsHtml(pages, currentDefault, ctx) {
    var en = isEnLang(ctx);
    return pages.map(function (p) {
      var selected = p.id === currentDefault ? ' selected' : '';
      var pageTitle = en ? (p.enTitle || p.title || p.id) : (p.title || p.id);
      var label = pageTitle + ' (' + p.id + ')';
      return '<option value="' + safeEscape(ctx, p.id) + '"' + selected + '>' + safeEscape(ctx, label) + '</option>';
    }).join('');
  }

  function renderPageRegistryRowsHtml(pages, ctx) {
    if (!pages.length) {
      return '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:20px;">暂无已注册子页面</td></tr>';
    }
    var en = isEnLang(ctx);
    return pages.map(function (p) {
      var gm = GROUP_META[p.group] || { label: p.group || 'custom', tone: 'neutral' };
      var isHotExt = p.id === DEMO_EXT_ID || p.group === 'extensions';
      var isCurrent = p.id === 'settings';
      var statusBadge = isHotExt
        ? '<span class="wb-badge wb-badge-violet">热插拔扩展</span>'
        : (isCurrent
            ? '<span class="wb-badge wb-badge-cyan">当前活动</span>'
            : '<span class="wb-badge wb-badge-emerald">内置就绪</span>');
      var shortcutHtml = p.shortcut
        ? '<kbd class="st-kbd">Alt+' + safeEscape(ctx, p.shortcut) + '</kbd>'
        : '<span style="color:var(--text-muted);">—</span>';
      var actionBtn = isCurrent
        ? '<span style="font-size:12px;color:var(--text-muted);">当前页</span>'
        : '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-nav-page="' + safeEscape(ctx, p.id) + '">打开</button>';
      var displayTitle = en ? (p.enTitle || p.title || p.id) : (p.title || p.id);

      return (
        '<tr>' +
          '<td><code class="wb-mono" style="color:var(--accent);font-weight:500;">' + safeEscape(ctx, p.id) + '</code></td>' +
          '<td><span class="wb-badge wb-badge-' + gm.tone + '">' + safeEscape(ctx, gm.label) + '</span></td>' +
          '<td>' +
            '<div class="st-page-cell">' +
              '<span class="material-symbols-outlined st-page-cell-icon">' + safeEscape(ctx, p.icon || 'widgets') + '</span>' +
              '<div>' +
                '<div style="font-weight:500;">' + safeEscape(ctx, displayTitle) + '</div>' +
              '</div>' +
            '</div>' +
          '</td>' +
          '<td>' + shortcutHtml + '</td>' +
          '<td><span class="wb-mono" style="color:var(--text-secondary);">' + safeEscape(ctx, typeof p.order === 'number' ? p.order : 100) + '</span></td>' +
          '<td>' + statusBadge + '</td>' +
          '<td style="text-align:right;">' + actionBtn + '</td>' +
        '</tr>'
      );
    }).join('');
  }

  function renderDemoExtBannerHtml(isMounted) {
    if (isMounted) {
      return (
        '<div class="st-callout is-ext">' +
          '<div class="st-callout-main">' +
            '<span class="material-symbols-outlined st-callout-icon">extension</span>' +
            '<div>' +
              '<div class="st-callout-title">示例扩展页「审计活动流」已热挂载至 Extensions 分组</div>' +
              '<div class="st-callout-body">现在可直接从左侧导航栏 <code class="wb-mono">Extensions</code> 或按下 <code class="wb-mono">Ctrl+K</code> / <code class="wb-mono">Alt+4</code> 访问 <code class="wb-mono">audit-preview</code> 子页面。</div>' +
            '</div>' +
          '</div>' +
          '<div class="st-callout-actions">' +
            '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-nav-page="' + DEMO_EXT_ID + '">' +
              '<span class="material-symbols-outlined" style="font-size:15px;">open_in_new</span>' +
              '<span>打开审计活动流</span>' +
            '</button>' +
            '<button type="button" class="st-btn-danger-ghost" data-action="toggle-demo-ext" style="height:var(--control-h-sm,30px);padding:0 11px;font-size:12px;">' +
              '<span class="material-symbols-outlined" style="font-size:15px;">delete_sweep</span>' +
              '<span>卸载示例扩展页</span>' +
            '</button>' +
          '</div>' +
        '</div>'
      );
    }

    return (
      '<div class="st-callout is-ext">' +
        '<div class="st-callout-main">' +
          '<span class="material-symbols-outlined st-callout-icon">extension</span>' +
          '<div>' +
            '<div class="st-callout-title">动态扩展能力实时演示</div>' +
            '<div class="st-callout-body">一键调用 <code class="wb-mono">window.MCPRelay.registerPage()</code> 将完整的「审计活动流」子页面热挂载进左侧边栏与命令面板，无需刷新或构建。</div>' +
          '</div>' +
        '</div>' +
        '<div class="st-callout-actions">' +
          '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-action="toggle-demo-ext">' +
            '<span class="material-symbols-outlined" style="font-size:15px;">add_box</span>' +
            '<span>热挂载示例扩展页（审计活动流）</span>' +
          '</button>' +
        '</div>' +
      '</div>'
    );
  }

  function getAuditEvents(state) {
    var list = [];
    var con = state && state.console ? state.console : {};
    var logRows = Array.isArray(con.logs) ? con.logs : [];
    var diagRows = Array.isArray(con.diagnostics) ? con.diagnostics : [];
    var transferRows = Array.isArray(con.transfers) ? con.transfers : [];

    for (var i = logRows.length - 1; i >= 0; i--) {
      var l = logRows[i] || {};
      list.push({
        ts: l.ts || l.time || l.timestamp || formatTimeHMS(),
        level: String(l.level || 'INFO').toUpperCase(),
        category: 'logs',
        server: l.server || 'workbench',
        source: l.source || 'system',
        message: l.message || ''
      });
    }

    for (var d = diagRows.length - 1; d >= 0; d--) {
      var dg = diagRows[d] || {};
      list.push({
        ts: dg.ts || dg.time || dg.timestamp || formatTimeHMS(),
        level: String(dg.level || 'INFO').toUpperCase(),
        category: 'diagnostics',
        server: dg.server || 'workbench',
        source: dg.source || 'diag',
        message: dg.message || ''
      });
    }

    for (var t = 0; t < transferRows.length; t++) {
      var tx = transferRows[t] || {};
      list.push({
        ts: tx.startedAt ? String(tx.startedAt).slice(11, 19) : formatTimeHMS(),
        level: tx.status === 'error' ? 'ERROR' : (tx.status === 'done' ? 'SUCCESS' : 'INFO'),
        category: 'transfers',
        server: tx.serverName || 'cluster',
        source: 'transfer',
        message: (tx.name || 'package.zip') + ' · ' + (tx.progress != null ? tx.progress + '%' : '') + (tx.speed ? ' (' + tx.speed + ')' : '')
      });
    }

    var servers = Array.isArray(state && state.servers) ? state.servers : [];
    var mcps = Array.isArray(state && state.mcps) ? state.mcps : [];

    if (list.length < 4) {
      mcps.slice(0, 4).forEach(function (m) {
        var srv = servers.find(function (s) { return s.id === m.serverId; });
        list.push({
          ts: m.deployedAt ? String(m.deployedAt).slice(11, 19) : '14:18:02',
          level: m.status === 'running' ? 'INFO' : (m.status === 'degraded' ? 'WARN' : 'INFO'),
          category: 'transfers',
          server: srv ? srv.name : (m.serverId || 'cluster'),
          source: 'deploy',
          message: 'MCP 实例 ' + (m.name || m.slug) + ' (' + (m.exposedProtocol || m.transport) + ') 状态：' + (m.status || 'running')
        });
      });
      servers.slice(0, 3).forEach(function (s) {
        list.push({
          ts: s.lastCheckedAt ? String(s.lastCheckedAt).slice(11, 19) : '14:20:00',
          level: s.agentState === 'ready' ? 'INFO' : 'WARN',
          category: 'diagnostics',
          server: s.name || s.host,
          source: 'health',
          message: '节点心跳检测 (' + (s.host || '-') + ':' + (s.gatewayPort || 8443) + ') · Agent ' + (s.agentState || 'unknown') + ' · RTT ' + (s.latencyMs != null ? s.latencyMs + 'ms' : '--')
        });
      });
    }

    return list;
  }

  function registerDemoAuditPage() {
    window.MCPRelay.registerPage({
      id: DEMO_EXT_ID,
      group: 'extensions',
      title: '审计活动流',
      enTitle: 'Audit Activity Stream',
      description: '由设置页热挂载的示例扩展子页面，展示实时操作审计、传输与诊断事件流',
      icon: 'receipt_long',
      order: 50,
      shortcut: '4',
      badge: function (state) {
        return { text: String(getAuditEvents(state).length), tone: 'violet' };
      },
      headerActions: function (pCtx) {
        return [
          {
            id: 'audit-emit-sample',
            label: '模拟写入审计事件',
            icon: 'add_task',
            variant: 'ghost',
            onClick: function () {
              var st = pCtx.store.getState();
              var activeSrv = (st.servers || []).find(function (s) { return s.id === st.activeServerId; }) || (st.servers || [])[0];
              if (typeof pCtx.store.appendConsoleLog === 'function') {
                pCtx.store.appendConsoleLog({
                  level: 'INFO',
                  server: activeSrv ? activeSrv.name : 'local-node',
                  source: 'audit-ext',
                  category: 'diagnostics',
                  message: '扩展插件审计记录：校验 Gateway Bearer Token 与工具元数据签名通过'
                });
              }
              if (pCtx.ui && typeof pCtx.ui.toast === 'function') {
                pCtx.ui.toast('已追加一条实时审计事件', 'success');
              }
            }
          },
          {
            id: 'audit-open-settings',
            label: '返回扩展注册表',
            icon: 'extension',
            variant: 'primary',
            onClick: function () {
              pCtx.navigate('settings', { section: 'extensions' });
            }
          }
        ];
      },
      mount: function (pContainer, pCtx) {
        injectStyles();
        var activeCat = 'all';
        var query = '';

        var isAuditComposing = false;

        function renderAuditRowsHtml(events) {
          var filtered = events.filter(function (ev) {
            if (activeCat !== 'all' && ev.category !== activeCat) return false;
            if (query) {
              var hay = (ev.server + ' ' + ev.source + ' ' + ev.message + ' ' + ev.level).toLowerCase();
              if (hay.indexOf(query.toLowerCase()) === -1) return false;
            }
            return true;
          });

          if (!filtered.length) {
            return '<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--text-muted);">没有匹配当前筛选条件的审计事件</td></tr>';
          }

          return filtered.map(function (ev) {
            var lvlTone = ev.level === 'ERROR' ? 'rose' : (ev.level === 'WARN' ? 'amber' : 'emerald');
            return (
              '<tr>' +
                '<td><span class="wb-mono" style="color:var(--text-muted);">' + safeEscape(pCtx, ev.ts) + '</span></td>' +
                '<td><span class="wb-badge wb-badge-' + lvlTone + '">' + safeEscape(pCtx, ev.level) + '</span></td>' +
                '<td><span class="wb-badge wb-badge-neutral">' + safeEscape(pCtx, ev.category) + '</span></td>' +
                '<td><code class="wb-mono" style="color:var(--accent);">' + safeEscape(pCtx, ev.server) + '</code></td>' +
                '<td><span class="wb-mono" style="color:var(--text-secondary);">' + safeEscape(pCtx, ev.source) + '</span></td>' +
                '<td>' + safeEscape(pCtx, ev.message) + '</td>' +
              '</tr>'
            );
          }).join('');
        }

        function patchAuditRows() {
          var tbody = pContainer.querySelector('[data-audit-tbody]');
          if (!tbody) return;
          var st = pCtx.store.getState();
          tbody.innerHTML = renderAuditRowsHtml(getAuditEvents(st));
        }

        function renderAudit() {
          var st = pCtx.store.getState();
          var settings = normalizeSettings(st.settings);
          var events = getAuditEvents(st);
          var runningMcps = (st.mcps || []).filter(function (m) { return m.status === 'running'; }).length;

          pContainer.innerHTML =
            '<div class="st-page">' +
              '<div class="st-header">' +
                '<div>' +
                  '<h1 class="st-header-title">审计活动流</h1>' +
                  '<p class="st-header-sub">运行时通过 <code class="wb-mono">window.MCPRelay.registerPage({ id: \'audit-preview\', group: \'extensions\' })</code> 动态注册的示例扩展子页面。</p>' +
                '</div>' +
                '<div class="st-actions-inline">' +
                  '<button type="button" class="st-btn-danger-ghost" data-audit-action="unmount" style="height:var(--control-h-sm,30px);padding:0 12px;font-size:12px;">' +
                    '<span class="material-symbols-outlined" style="font-size:15px;">delete_sweep</span>' +
                    '<span>卸载并返回设置</span>' +
                  '</button>' +
                '</div>' +
              '</div>' +

              '<div class="st-audit-kpis">' +
                '<div class="st-audit-kpi"><div class="st-audit-kpi-label">审计事件记录</div><div class="st-audit-kpi-val">' + events.length + '</div></div>' +
                '<div class="st-audit-kpi"><div class="st-audit-kpi-label">纳管服务器节点</div><div class="st-audit-kpi-val">' + (st.servers || []).length + '</div></div>' +
                '<div class="st-audit-kpi"><div class="st-audit-kpi-label">运行中 MCP</div><div class="st-audit-kpi-val" style="color:var(--emerald);">' + runningMcps + '</div></div>' +
                '<div class="st-audit-kpi"><div class="st-audit-kpi-label">通信适配器</div><div class="st-audit-kpi-val" style="color:var(--accent);">' + (settings.connectionMode === 'live' ? 'LIVE' : 'MOCK') + '</div></div>' +
              '</div>' +

              '<section class="st-section">' +
                '<div class="st-sec-head">' +
                  '<div class="st-row-top">' +
                    '<div>' +
                      '<h2 class="st-sec-title">实时工作台事件时间线</h2>' +
                      '<p class="st-sec-desc">按分类或关键词过滤控制台日志、部署传输与节点诊断事件</p>' +
                    '</div>' +
                    '<div class="st-actions-inline">' +
                      '<div class="st-segmented">' +
                        ['all', 'logs', 'transfers', 'diagnostics'].map(function (c) {
                          var lbl = c === 'all' ? '全部' : (c === 'logs' ? '日志' : (c === 'transfers' ? '部署传输' : '连接诊断'));
                          return '<button type="button" class="st-seg-btn' + (activeCat === c ? ' is-active' : '') + '" data-audit-cat="' + c + '">' + lbl + '</button>';
                        }).join('') +
                      '</div>' +
                      '<input type="text" class="wb-input" data-audit-search value="' + safeEscape(pCtx, query) + '" placeholder="搜索节点、模块或消息..." style="width:220px;" />' +
                    '</div>' +
                  '</div>' +
                '</div>' +
                '<div class="st-row is-stack" style="border-bottom:none;padding-bottom:0;">' +
                  '<div class="st-table-wrap">' +
                    '<table class="st-reg-table">' +
                      '<thead><tr><th>时间</th><th>级别</th><th>分类</th><th>节点</th><th>来源</th><th>审计详情</th></tr></thead>' +
                      '<tbody data-audit-tbody>' +
                        renderAuditRowsHtml(events) +
                      '</tbody>' +
                    '</table>' +
                  '</div>' +
                '</div>' +
              '</section>' +
            '</div>';
        }

        function onClick(ev) {
          var catBtn = ev.target.closest('[data-audit-cat]');
          if (catBtn) {
            activeCat = catBtn.getAttribute('data-audit-cat') || 'all';
            var catBtns = pContainer.querySelectorAll('[data-audit-cat]');
            for (var i = 0; i < catBtns.length; i++) {
              catBtns[i].classList.toggle('is-active', catBtns[i].getAttribute('data-audit-cat') === activeCat);
            }
            patchAuditRows();
            return;
          }
          var actBtn = ev.target.closest('[data-audit-action="unmount"]');
          if (actBtn) {
            if (typeof window.MCPRelay.unregisterPage === 'function') {
              window.MCPRelay.unregisterPage(DEMO_EXT_ID);
              if (pCtx.ui && typeof pCtx.ui.toast === 'function') {
                pCtx.ui.toast('已卸载示例扩展页「审计活动流」', 'info');
              }
            }
            pCtx.navigate('settings', { section: 'extensions' });
          }
        }

        function onCompositionStart(ev) {
          if (ev.target && ev.target.matches('[data-audit-search]')) {
            isAuditComposing = true;
          }
        }

        function onCompositionEnd(ev) {
          if (ev.target && ev.target.matches('[data-audit-search]')) {
            isAuditComposing = false;
            query = ev.target.value || '';
            patchAuditRows();
          }
        }

        function onInput(ev) {
          if (ev.target && ev.target.matches('[data-audit-search]')) {
            query = ev.target.value || '';
            if (!isAuditComposing) {
              patchAuditRows();
            }
          }
        }

        renderAudit();
        pContainer.addEventListener('click', onClick);
        pContainer.addEventListener('compositionstart', onCompositionStart);
        pContainer.addEventListener('compositionend', onCompositionEnd);
        pContainer.addEventListener('input', onInput);
        pContainer._auditRender = renderAudit;
        pContainer._auditPatchRows = patchAuditRows;

        return function () {
          pContainer.removeEventListener('click', onClick);
          pContainer.removeEventListener('compositionstart', onCompositionStart);
          pContainer.removeEventListener('compositionend', onCompositionEnd);
          pContainer.removeEventListener('input', onInput);
          delete pContainer._auditRender;
          delete pContainer._auditPatchRows;
        };
      },
      onStateChange: function (pState, pContainer) {
        if (pContainer && typeof pContainer._auditRender === 'function') {
          var activeEl = document.activeElement;
          if (!activeEl || !activeEl.matches('[data-audit-search]')) {
            pContainer._auditRender();
          } else if (typeof pContainer._auditPatchRows === 'function') {
            pContainer._auditPatchRows();
          }
        }
      }
    });
  }

  function triggerJsonDownload(ctx, maskSecrets) {
    try {
      var exported = ctx.store.exportConfig({ maskSecrets: Boolean(maskSecrets) });
      var jsonText = typeof exported === 'string' ? exported : JSON.stringify(exported, null, 2);
      var filename = 'mcp-relay-backup-' + formatDateStamp() + '.json';
      var blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 1500);

      if (typeof ctx.store.appendConsoleLog === 'function') {
        ctx.store.appendConsoleLog({
          level: 'INFO',
          server: 'workbench',
          source: 'settings',
          category: 'logs',
          message: '已导出工作台配置备份 ' + filename + (maskSecrets ? '（凭据已脱敏）' : '（包含完整凭据）')
        });
      }
      if (ctx.ui && typeof ctx.ui.toast === 'function') {
        ctx.ui.toast('已导出 ' + filename + (maskSecrets ? '（已脱敏）' : ''), 'success');
      }
    } catch (err) {
      if (ctx.ui && typeof ctx.ui.toast === 'function') {
        ctx.ui.toast('导出配置失败：' + (err && err.message ? err.message : String(err)), 'error');
      }
    }
  }

  function openImportConfigModal(ctx, onImported) {
    if (!ctx.ui || typeof ctx.ui.openModal !== 'function') {
      return;
    }

    ctx.ui.openModal({
      title: '导入工作台配置 JSON',
      subtitle: '上传先前导出的 mcp-relay-backup-*.json 文件，或直接粘贴配置内容进行校验导入',
      width: 580,
      render: function (bodyEl, close) {
        bodyEl.innerHTML =
          '<div class="st-modal-stack">' +
            '<div class="st-drop-bar" data-role="drop-zone">' +
              '<div>' +
                '<div style="font-size:13px;font-weight:500;color:var(--text-primary);">选择本地备份文件 (.json)</div>' +
                '<div style="font-size:12px;color:var(--text-muted);margin-top:2px;">支持拖拽文件到此区域，或点击右侧按钮选取</div>' +
              '</div>' +
              '<label class="wb-btn wb-btn-ghost wb-btn-sm" style="cursor:pointer;">' +
                '<span class="material-symbols-outlined" style="font-size:15px;">upload_file</span>' +
                '<span>选择 JSON 文件</span>' +
                '<input type="file" accept=".json,application/json" data-role="file-input" style="display:none;" />' +
              '</label>' +
            '</div>' +
            '<div>' +
              '<label class="st-field-label">配置 JSON 内容</label>' +
              '<textarea class="wb-textarea wb-mono" data-role="json-textarea" rows="10" spellcheck="false" placeholder=\'{"servers": [...], "mcps": [...], "settings": {...}}\' style="width:100%;font-size:12px;line-height:1.55;"></textarea>' +
            '</div>' +
            '<div class="st-import-status" data-role="validation-box">等待输入或选择配置 JSON 文件…</div>' +
            '<div class="st-modal-footer">' +
              '<button type="button" class="wb-btn wb-btn-ghost" data-role="cancel-btn">取消</button>' +
              '<button type="button" class="wb-btn wb-btn-primary" data-role="confirm-btn" disabled>' +
                '<span class="material-symbols-outlined" style="font-size:15px;">check</span>' +
                '<span>验证并导入</span>' +
              '</button>' +
            '</div>' +
          '</div>';

        var dropZone = bodyEl.querySelector('[data-role="drop-zone"]');
        var fileInput = bodyEl.querySelector('[data-role="file-input"]');
        var textarea = bodyEl.querySelector('[data-role="json-textarea"]');
        var statusBox = bodyEl.querySelector('[data-role="validation-box"]');
        var cancelBtn = bodyEl.querySelector('[data-role="cancel-btn"]');
        var confirmBtn = bodyEl.querySelector('[data-role="confirm-btn"]');

        function isPlainObj(val) {
          return Boolean(val && typeof val === 'object' && !Array.isArray(val));
        }

        function unwrapConfigRoot(parsed) {
          if (isPlainObj(parsed.state)) return parsed.state;
          if (isPlainObj(parsed.data)) return parsed.data;
          return parsed;
        }

        function validateText() {
          var raw = (textarea.value || '').trim();
          if (!raw) {
            statusBox.className = 'st-import-status';
            statusBox.textContent = '等待输入或选择配置 JSON 文件…';
            confirmBtn.disabled = true;
            return false;
          }
          try {
            var parsed = JSON.parse(raw);
            if (!isPlainObj(parsed)) {
              throw new Error('根节点必须为 JSON 对象');
            }
            var root = unwrapConfigRoot(parsed);
            if (!isPlainObj(root)) {
              throw new Error('配置数据节点必须为 JSON 对象');
            }

            var hasServers = Array.isArray(root.servers);
            var hasMcps = Array.isArray(root.mcps);
            var hasSkills = Array.isArray(root.skills);
            var hasVaultSecrets = Array.isArray(root.vaultSecrets);
            var hasAiConfig = isPlainObj(root.aiConfig);
            var hasAiReports = Array.isArray(root.aiReports);
            var hasAgentRules = Array.isArray(root.agentRules);
            var hasAgentProfiles = Array.isArray(root.agentProfiles);
            var hasCronJobs = Array.isArray(root.cronJobs);
            var hasAlertWebhooks = Array.isArray(root.alertWebhooks);
            var hasCatalogCustom = Array.isArray(root.catalogCustom);
            var hasSettings = isPlainObj(root.settings);

            var hasAnySlice =
              hasServers ||
              hasMcps ||
              hasSkills ||
              hasVaultSecrets ||
              hasAiConfig ||
              hasAiReports ||
              hasAgentRules ||
              hasAgentProfiles ||
              hasCronJobs ||
              hasAlertWebhooks ||
              hasCatalogCustom ||
              hasSettings;

            if (!hasAnySlice) {
              throw new Error('未检测到有效的配置数据字段（servers、mcps、skills、vaultSecrets、aiConfig、settings 等）');
            }

            var summaryParts = [];
            if (hasServers) summaryParts.push(root.servers.length + ' 台服务器');
            if (hasMcps) summaryParts.push(root.mcps.length + ' 个 MCP 实例');
            if (hasSkills && (root.skills.length > 0 || summaryParts.length === 0)) summaryParts.push(root.skills.length + ' 个 Skill');
            if (hasVaultSecrets && (root.vaultSecrets.length > 0 || summaryParts.length === 0)) summaryParts.push(root.vaultSecrets.length + ' 项密钥');
            if (hasAgentRules && (root.agentRules.length > 0 || summaryParts.length === 0)) summaryParts.push(root.agentRules.length + ' 份 Agent 规范');
            if (hasAgentProfiles && (root.agentProfiles.length > 0 || summaryParts.length === 0)) summaryParts.push(root.agentProfiles.length + ' 个 Profile');
            if (hasCronJobs && (root.cronJobs.length > 0 || summaryParts.length === 0)) summaryParts.push(root.cronJobs.length + ' 个定时任务');
            if (hasAlertWebhooks && (root.alertWebhooks.length > 0 || summaryParts.length === 0)) summaryParts.push(root.alertWebhooks.length + ' 个告警通道');
            if (hasCatalogCustom && (root.catalogCustom.length > 0 || summaryParts.length === 0)) summaryParts.push(root.catalogCustom.length + ' 个私有模板');
            if (hasAiConfig) summaryParts.push('AI 诊断配置');
            if (hasAiReports && (root.aiReports.length > 0 || summaryParts.length === 0)) summaryParts.push(root.aiReports.length + ' 份 AI 报告');
            if (hasSettings) summaryParts.push('工作台偏好设置');

            statusBox.className = 'st-import-status is-ok';
            statusBox.textContent = 'JSON 校验通过：检测到 ' + summaryParts.join(' · ');
            confirmBtn.disabled = false;
            return true;
          } catch (err) {
            statusBox.className = 'st-import-status is-err';
            statusBox.textContent = '解析错误：' + (err && err.message ? err.message : String(err));
            confirmBtn.disabled = true;
            return false;
          }
        }

        function readFile(file) {
          if (!file) return;
          var reader = new FileReader();
          reader.onload = function () {
            textarea.value = String(reader.result || '');
            validateText();
          };
          reader.onerror = function () {
            statusBox.className = 'st-import-status is-err';
            statusBox.textContent = '读取本地文件失败，请重试或直接粘贴 JSON 文本。';
          };
          reader.readAsText(file, 'utf-8');
        }

        fileInput.addEventListener('change', function () {
          if (fileInput.files && fileInput.files[0]) {
            readFile(fileInput.files[0]);
          }
        });

        dropZone.addEventListener('dragover', function (ev) {
          ev.preventDefault();
          dropZone.classList.add('is-drag');
        });
        dropZone.addEventListener('dragleave', function () {
          dropZone.classList.remove('is-drag');
        });
        dropZone.addEventListener('drop', function (ev) {
          ev.preventDefault();
          dropZone.classList.remove('is-drag');
          var files = ev.dataTransfer && ev.dataTransfer.files;
          if (files && files[0]) {
            readFile(files[0]);
          }
        });

        textarea.addEventListener('input', validateText);
        cancelBtn.addEventListener('click', close);

        confirmBtn.addEventListener('click', function () {
          if (!validateText()) return;
          var raw = textarea.value.trim();
          try {
            var parsed = JSON.parse(raw);
            var root = unwrapConfigRoot(parsed);
            var res = null;
            try {
              res = ctx.store.importConfig(root);
            } catch (importErr) {
              var onlyAiSlices = (isPlainObj(root.aiConfig) || Array.isArray(root.aiReports)) &&
                !Array.isArray(root.servers) &&
                !Array.isArray(root.mcps) &&
                !Array.isArray(root.skills) &&
                !Array.isArray(root.vaultSecrets) &&
                !Array.isArray(root.agentRules) &&
                !Array.isArray(root.agentProfiles) &&
                !Array.isArray(root.cronJobs) &&
                !Array.isArray(root.alertWebhooks) &&
                !Array.isArray(root.catalogCustom) &&
                !isPlainObj(root.settings);
              if (!onlyAiSlices) throw importErr;
            }
            if (res && typeof res === 'object' && res.ok === false) {
              statusBox.className = 'st-import-status is-err';
              statusBox.textContent = '导入失败：' + (res.error || '配置格式不受支持');
              return;
            }
            if (isPlainObj(root.aiConfig) && typeof ctx.store.updateAiConfig === 'function') {
              ctx.store.updateAiConfig(root.aiConfig);
            }
            if (Array.isArray(root.aiReports) && typeof ctx.store.clearAiReports === 'function' && typeof ctx.store.addAiReport === 'function') {
              var curReports = ctx.store.getState().aiReports || [];
              if (curReports.length !== root.aiReports.length || (root.aiReports[0] && (!curReports[0] || curReports[0].id !== root.aiReports[0].id))) {
                ctx.store.clearAiReports();
                for (var ri = root.aiReports.length - 1; ri >= 0; ri--) {
                  if (root.aiReports[ri]) ctx.store.addAiReport(root.aiReports[ri]);
                }
              }
            }
            if (typeof ctx.store.appendConsoleLog === 'function') {
              ctx.store.appendConsoleLog({
                level: 'INFO',
                server: 'workbench',
                source: 'settings',
                category: 'logs',
                message: '已成功导入 JSON 备份配置并刷新工作台状态'
              });
            }
            close();
            if (typeof onImported === 'function') onImported();
            if (ctx.ui && typeof ctx.ui.toast === 'function') {
              ctx.ui.toast('工作台配置已成功导入并立即生效', 'success');
            }
          } catch (err) {
            statusBox.className = 'st-import-status is-err';
            statusBox.textContent = '导入失败：' + (err && err.message ? err.message : String(err));
          }
        });
      }
    });
  }

  function estimateStorageKb(state) {
    try {
      var raw = window.localStorage.getItem('mcp_relay_workbench_state_v2');
      if (raw) {
        return Math.max(1, Math.round((raw.length * 2) / 1024));
      }
      var approx = JSON.stringify(state || {});
      return Math.max(1, Math.round((approx.length * 2) / 1024));
    } catch (e) {
      return 4;
    }
  }

  var activeController = null;

  window.MCPRelay.registerPage({
    id: 'settings',
    group: 'system',
    title: '设置',
    enTitle: 'Settings & Extensions',
    description: '配置暗黑主题、通信适配器模式、部署默认策略、数据安全备份及可扩展子页面注册表',
    icon: 'tune',
    order: 100,
    shortcut: '3',
    headerActions: function (ctx) {
      return [
        {
          id: 'settings-save-prefs',
          label: '保存偏好',
          icon: 'check',
          variant: 'primary',
          onClick: function () {
            if (activeController && typeof activeController.flushPendingInputs === 'function') {
              activeController.flushPendingInputs();
            }
            if (ctx.store && typeof ctx.store.saveToServerNow === 'function' && ctx.store.getState().settings.connectionMode !== 'mock') {
              ctx.store.saveToServerNow().catch(function () {});
            }
            if (ctx.ui && typeof ctx.ui.toast === 'function') {
              ctx.ui.toast('偏好设置已保存并同步至服务端', 'success');
            }
          }
        }
      ];
    },

    mount: function (container, ctx) {
      injectStyles();

      var state = ctx.store.getState();
      var settings = normalizeSettings(state.settings);
      var pages = getSortedPages(ctx);
      var isDemoMounted = pages.some(function (p) { return p.id === DEMO_EXT_ID; });

      var requestedSection = normalizeSectionParam(ctx.routeParams && (ctx.routeParams.section || ctx.routeParams.tab));
      var activeCategory = requestedSection || 'appearance';
      var showAllSections = false; // Focused single-section view by default (Stitch v2)
      var exportMaskSecrets = settings.maskSecretsByDefault;
      var lastPagesSig = getPagesSignature(pages, ctx);
      var lastRouteSection = requestedSection;
      var scrollLockUntil = 0;
      var debounceTimers = {};
      var flashTimer = null;
      var observer = null;

      function sectionHiddenClass(secId) {
        return !showAllSections && activeCategory !== secId ? ' is-hidden' : '';
      }

      container.innerHTML =
        '<div class="st-page">' +
          '<div class="st-header">' +
            '<div>' +
              '<h1 class="st-header-title">工作台设置与服务端管理</h1>' +
              '<p class="st-header-sub">配置深浅色主题、同源服务端实时持久化、管理员登录密码及可扩展子页面注册表。</p>' +
            '</div>' +
            '<span class="st-ver-pill">v2.0</span>' +
          '</div>' +

          '<div class="st-layout">' +
            '<!-- Ultra-clean Borderless Left Category Rail -->' +
            '<aside class="st-nav-rail" aria-label="设置分类导航">' +
              '<nav class="st-nav-list">' +
                CATEGORIES.map(function (cat) {
                  var isAct = cat.id === activeCategory;
                  return (
                    '<button type="button" class="st-cat-btn' + (isAct ? ' is-active' : '') + '" data-cat="' + cat.id + '" title="' + safeEscape(ctx, cat.label) + '">' +
                      '<span class="st-cat-label">' + safeEscape(ctx, cat.label) + '</span>' +
                      '<span class="st-cat-dot" aria-hidden="true"></span>' +
                    '</button>'
                  );
                }).join('') +
              '</nav>' +

              '<div class="st-rail-footer">' +
                '<button type="button" class="st-rail-toggle" data-action="toggle-show-all" aria-pressed="false">' +
                  '<span class="material-symbols-outlined" data-role="view-mode-icon">expand_more</span>' +
                  '<span data-role="view-mode-label">查看全部设置</span>' +
                '</button>' +
              '</div>' +
            '</aside>' +

            '<!-- Right Focused Settings Card -->' +
            '<div class="st-content">' +

              '<!-- 1. 外观 Appearance -->' +
              '<section class="st-section' + sectionHiddenClass('appearance') + '" id="settings-sec-appearance" data-section="appearance">' +
                '<div class="st-sec-head">' +
                  '<h2 class="st-sec-title">外观与主题</h2>' +
                  '<p class="st-sec-desc">自定义工作台深色/浅色主题、强调色、字体与界面密度，所有更改实时生效</p>' +
                '</div>' +

                '<div class="st-row is-stack">' +
                  '<div>' +
                    '<div class="st-field-label">主题模式与变体</div>' +
                    '<div class="st-field-desc">提供 3 款暗黑工作台变体与 1 款清爽浅色模式，支持顶栏一键切换</div>' +
                  '</div>' +
                  '<div class="st-theme-grid" data-role="theme-grid">' +
                    renderThemeSwatchesHtml(settings.themeVariant, ctx) +
                  '</div>' +
                '</div>' +

                '<div class="st-row">' +
                  '<div class="st-row-info">' +
                    '<div class="st-field-label">主强调色</div>' +
                    '<div class="st-field-desc">用于激活状态指示、焦点边框与主要操作按钮，支持自定义色值</div>' +
                  '</div>' +
                  '<div class="st-row-control" data-role="accent-bar-wrap">' +
                    renderAccentBarHtml(settings.accentColor, ctx) +
                  '</div>' +
                '</div>' +

                '<div class="st-row">' +
                  '<div class="st-row-info">' +
                    '<div class="st-field-label">界面密度</div>' +
                    '<div class="st-field-desc">调整表格行高、卡片内边距与列表紧凑度</div>' +
                  '</div>' +
                  '<div class="st-row-control">' +
                    renderSegmentedHtml('density', DENSITY_OPTIONS, settings.density, ctx) +
                  '</div>' +
                '</div>' +

                '<div class="st-row">' +
                  '<div class="st-row-info">' +
                    '<div class="st-field-label">全局字号</div>' +
                    '<div class="st-field-desc">调节界面正文与配置表单的基准字体大小</div>' +
                  '</div>' +
                  '<div class="st-row-control">' +
                    renderSegmentedHtml('fontSize', FONT_SIZE_OPTIONS, settings.fontSize, ctx) +
                  '</div>' +
                '</div>' +

                '<div class="st-row is-stack">' +
                  '<div class="st-row-top">' +
                    '<div class="st-row-info">' +
                      '<label class="st-field-label" for="st-mono-font-select">等宽字体</label>' +
                      '<div class="st-field-desc">应用于日志流、命令终端与 JSON 配置编辑器</div>' +
                    '</div>' +
                    '<div class="st-row-control">' +
                      '<select id="st-mono-font-select" class="wb-select wb-mono st-control-w" data-setting-select="monoFont">' +
                        MONO_FONT_OPTIONS.map(function (f) {
                          return '<option value="' + safeEscape(ctx, f.value) + '"' + (settings.monoFont === f.value ? ' selected' : '') + '>' + safeEscape(ctx, f.label) + '</option>';
                        }).join('') +
                      '</select>' +
                    '</div>' +
                  '</div>' +
                  '<div class="st-mono-preview">' +
                    '<div class="st-mono-preview-head">' +
                      '<span>LIVE MONOSPACE PREVIEW</span>' +
                      '<span data-role="mono-preview-label">' + safeEscape(ctx, settings.monoFont) + ' · tabular-nums</span>' +
                    '</div>' +
                    '<div class="st-mono-preview-line" data-role="mono-preview-line" style="font-family:' + getMonoStack(settings.monoFont) + ';">' +
                      '<span class="st-tok-ok">200 OK</span>  ' +
                      '<span class="st-tok-acc">103.214.88.12:8443</span>  ' +
                      '<span class="st-tok-vio">stdio -&gt; HTTP</span>  ' +
                      'RTT=<span class="st-tok-amb">24ms</span>  ' +
                      'tools=<span class="st-tok-acc">08</span>  ' +
                      '<span class="st-tok-mut">token !== null &amp;&amp; bridge =&gt; ready</span>' +
                    '</div>' +
                  '</div>' +
                '</div>' +

                renderToggleRowHtml('sidebarCollapsed', '侧边栏默认收起', '保持左侧导航栏为紧凑图标模式，释放更多画布空间', settings.sidebarCollapsed, ctx) +
                renderToggleRowHtml('showSparklines', '显示实时 Sparkline 趋势图', '在运行态卡片中展示延迟趋势微图表', settings.showSparklines, ctx) +
                renderToggleRowHtml('reducedMotion', '减弱动态效果', '禁用过渡动画与微交互', settings.reducedMotion, ctx) +
              '</section>' +

              '<!-- 2. 通用与连接 General -->' +
              '<section class="st-section' + sectionHiddenClass('general') + '" id="settings-sec-general" data-section="general">' +
                '<div class="st-sec-head">' +
                  '<h2 class="st-sec-title">通用与通信连接</h2>' +
                  '<p class="st-sec-desc">配置远端 Agent 通信适配器模式、本地 SSH 桥接地址、健康检查与通知偏好</p>' +
                '</div>' +

                '<div class="st-row is-stack">' +
                  '<div class="st-row-top">' +
                    '<div class="st-row-info">' +
                      '<div class="st-field-label">通信适配器模式</div>' +
                      '<div class="st-field-desc">在内置仿真演示与真实远端 mcp-relay-agent 直连之间切换</div>' +
                    '</div>' +
                    '<div class="st-row-control">' +
                      renderSegmentedHtml(
                        'connectionMode',
                        [
                          { value: 'mock', label: 'Mock 模拟演示' },
                          { value: 'live', label: 'Live Remote Agent 直连' }
                        ],
                        settings.connectionMode,
                        ctx
                      ) +
                    '</div>' +
                  '</div>' +
                  '<div data-role="adapter-callout-wrap">' +
                    renderAdapterCalloutHtml(state, settings) +
                  '</div>' +
                '</div>' +

                '<div class="st-row">' +
                  '<div class="st-row-info">' +
                    '<label class="st-field-label" for="st-ssh-bridge">Local SSH Bridge URL（可选）</label>' +
                    '<div class="st-field-desc">用于裸机节点通过本机 SSH 桥接自动下发 Bootstrap 脚本</div>' +
                  '</div>' +
                  '<div class="st-row-control">' +
                    '<input id="st-ssh-bridge" type="text" class="wb-input wb-mono st-control-w" data-setting-input="sshBridgeUrl" value="' + safeEscape(ctx, settings.sshBridgeUrl) + '" placeholder="http://127.0.0.1:17320" />' +
                  '</div>' +
                '</div>' +

                '<div class="st-row">' +
                  '<div class="st-row-info">' +
                    '<label class="st-field-label" for="st-default-page">默认启动子页面</label>' +
                    '<div class="st-field-desc">打开工作台时自动进入的首页，实时同步所有已注册子页面</div>' +
                  '</div>' +
                  '<div class="st-row-control">' +
                    '<select id="st-default-page" class="wb-select st-control-w" data-setting-select="defaultPage" data-role="default-page-select">' +
                      renderDefaultPageOptionsHtml(pages, settings.defaultPage, ctx) +
                    '</select>' +
                  '</div>' +
                '</div>' +

                '<div class="st-row">' +
                  '<div class="st-row-info">' +
                    '<label class="st-field-label" for="st-lang-select">界面语言</label>' +
                    '<div class="st-field-desc">选择工作台显示语言（纯简体中文或纯英文，互不混排）</div>' +
                  '</div>' +
                  '<div class="st-row-control">' +
                    '<select id="st-lang-select" class="wb-select st-control-w" data-setting-select="language">' +
                      '<option value="zh-CN"' + (settings.language === 'zh-CN' ? ' selected' : '') + '>简体中文</option>' +
                      '<option value="en-US"' + (settings.language === 'en-US' ? ' selected' : '') + '>English</option>' +
                    '</select>' +
                  '</div>' +
                '</div>' +

                '<div class="st-row">' +
                  '<div class="st-row-info">' +
                    '<label class="st-field-label" for="st-local-dir">本地 MCP 默认扫描目录</label>' +
                    '<div class="st-field-desc">上传或导入本地 MCP 服务项目时的默认路径提示</div>' +
                  '</div>' +
                  '<div class="st-row-control">' +
                    '<input id="st-local-dir" type="text" class="wb-input wb-mono st-control-w" data-setting-input="localMcpDir" value="' + safeEscape(ctx, settings.localMcpDir) + '" placeholder="~/mcp-servers" />' +
                  '</div>' +
                '</div>' +

                '<div class="st-row">' +
                  '<div class="st-row-info">' +
                    '<div class="st-field-label">自动健康检查轮询间隔</div>' +
                    '<div class="st-field-desc">定期探测受管服务器与运行中 MCP 实例的存活状态</div>' +
                  '</div>' +
                  '<div class="st-row-control">' +
                    renderSegmentedHtml('healthPollIntervalSec', POLL_OPTIONS, settings.healthPollIntervalSec, ctx) +
                  '</div>' +
                '</div>' +

                '<div class="st-row">' +
                  '<div class="st-row-info">' +
                    '<label class="st-field-label" for="st-timeout">请求超时时间</label>' +
                    '<div class="st-field-desc">远端 Agent 管理接口与心跳探测的最长等待时间</div>' +
                  '</div>' +
                  '<div class="st-row-control">' +
                    '<div class="st-input-group st-control-w-sm">' +
                      '<input id="st-timeout" type="number" min="1000" max="120000" step="500" class="wb-input wb-mono" data-setting-input="requestTimeoutMs" value="' + safeEscape(ctx, settings.requestTimeoutMs) + '" />' +
                      '<span class="st-input-unit">ms</span>' +
                    '</div>' +
                  '</div>' +
                '</div>' +

                renderToggleRowHtml('notifyOnDeploy', '部署完成提醒', 'MCP 上传安装并完成握手校验后推送通知提示', settings.notifyOnDeploy, ctx) +
                renderToggleRowHtml('notifyOnOffline', '节点掉线告警', '当已托管服务器 Agent 心跳失败或延迟异常时发出警告', settings.notifyOnOffline, ctx) +
              '</section>' +

              '<!-- 2.5 服务端持久化与管理员密码修改 -->' +
              '<section class="st-section' + sectionHiddenClass('cloud') + '" id="settings-sec-cloud" data-section="cloud">' +
                '<div class="st-sec-head">' +
                  '<h2 class="st-sec-title">服务端持久化与管理员密码修改</h2>' +
                  '<p class="st-sec-desc">所有服务器节点、MCP 配置、Skill 资产与密钥保险箱均实时保存在同源服务端（换电脑登录即刻恢复），无需配置任何外部第三方 Token</p>' +
                '</div>' +

                '<div class="st-cloud-status" data-role="cloud-status-box" style="margin-top:18px;"></div>' +
                '<div class="st-offload-pill-box" data-role="skill-offload-box"></div>' +

                '<div class="st-row">' +
                  '<div class="st-row-info">' +
                    '<div class="st-field-label">手动服务端持久化同步</div>' +
                    '<div class="st-field-desc">日常修改会在 0.8 秒内自动防抖写入服务端 <code class="wb-mono">/api/workbench/state</code>；你也可以随时手动立即同步或从服务端重新拉取</div>' +
                  '</div>' +
                  '<div class="st-row-control">' +
                    '<button type="button" class="wb-btn" data-action="server-sync-pull">' +
                      '<span class="material-symbols-outlined" style="font-size:16px;">cloud_download</span>' +
                      '<span>从服务端重新拉取</span>' +
                    '</button>' +
                    '<button type="button" class="wb-btn wb-btn-primary" data-action="server-sync-push">' +
                      '<span class="material-symbols-outlined" style="font-size:16px;">cloud_upload</span>' +
                      '<span>立即同步至服务端</span>' +
                    '</button>' +
                  '</div>' +
                '</div>' +

                '<div class="st-row is-stack">' +
                  '<div>' +
                    '<div class="st-field-label">修改服务端登录密码</div>' +
                    '<div class="st-field-desc">通过同源 <code class="wb-mono">POST /api/auth/password</code> 在线更新主控服务端管理员用户名与登录密码（PBKDF2-SHA256 加盐加密落盘）</div>' +
                  '</div>' +

                  '<form id="st-server-password-form" class="st-modal-stack" autocomplete="off" style="margin-top:4px;">' +
                    '<div class="st-pw-grid">' +
                      '<div>' +
                        '<label class="st-field-label" for="st-srv-pw-user">管理员用户名</label>' +
                        '<input id="st-srv-pw-user" name="newUsername" class="wb-input" type="text" placeholder="默认 admin（留空保持不变）" style="width:100%;" />' +
                      '</div>' +
                      '<div>' +
                        '<label class="st-field-label" for="st-srv-pw-cur">当前登录密码 *</label>' +
                        '<div class="st-cloud-input-row">' +
                          '<input id="st-srv-pw-cur" name="currentPassword" class="wb-input" type="password" required placeholder="输入当前正在使用的服务端密码" autocomplete="current-password" />' +
                          '<button type="button" class="wb-btn wb-btn-icon" data-toggle-secret="st-srv-pw-cur" title="显示/隐藏当前密码">' +
                            '<span class="material-symbols-outlined">visibility</span>' +
                          '</button>' +
                        '</div>' +
                      '</div>' +
                      '<div>' +
                        '<label class="st-field-label" for="st-srv-pw-new">新登录密码 *</label>' +
                        '<div class="st-cloud-input-row">' +
                          '<input id="st-srv-pw-new" name="newPassword" class="wb-input" type="password" required minlength="6" placeholder="至少 6 位新密码" autocomplete="new-password" />' +
                          '<button type="button" class="wb-btn wb-btn-icon" data-toggle-secret="st-srv-pw-new" title="显示/隐藏新密码">' +
                            '<span class="material-symbols-outlined">visibility</span>' +
                          '</button>' +
                        '</div>' +
                      '</div>' +
                      '<div>' +
                        '<label class="st-field-label" for="st-srv-pw-confirm">确认新密码 *</label>' +
                        '<div class="st-cloud-input-row">' +
                          '<input id="st-srv-pw-confirm" name="confirmPassword" class="wb-input" type="password" required minlength="6" placeholder="再次输入新密码" autocomplete="new-password" />' +
                          '<button type="button" class="wb-btn wb-btn-icon" data-toggle-secret="st-srv-pw-confirm" title="显示/隐藏确认密码">' +
                            '<span class="material-symbols-outlined">visibility</span>' +
                          '</button>' +
                        '</div>' +
                      '</div>' +
                    '</div>' +
                    '<div class="st-import-status" data-role="server-pw-status" style="display:none;"></div>' +
                    '<div style="display:flex;justify-content:flex-end;">' +
                      '<button type="submit" class="wb-btn wb-btn-primary" data-role="server-pw-submit">' +
                        '<span class="material-symbols-outlined" style="font-size:16px;">key</span>' +
                        '<span>更新服务端登录密码</span>' +
                      '</button>' +
                    '</div>' +
                  '</form>' +
                '</div>' +

                '<div class="st-row is-stack" id="st-server-backups-row">' +
                  '<div class="st-backup-card" data-role="server-backups-card">' +
                    '<div class="st-backup-card-head">' +
                      '<div style="display:flex;align-items:flex-start;gap:11px;min-width:0;flex:1;">' +
                        '<span class="material-symbols-outlined" style="font-size:20px;color:var(--accent);margin-top:2px;">backup</span>' +
                        '<div style="min-width:0;">' +
                          '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
                            '<span style="font-family:var(--font-display);font-size:15px;font-weight:600;color:var(--text-primary);">服务端核心资产定时备份</span>' +
                            '<span class="wb-badge wb-badge-neutral" data-role="bak-status-badge">读取中…</span>' +
                          '</div>' +
                          '<div class="st-field-desc" style="margin-top:4px;">定时打包工作台状态、密钥保险库、客户端受限令牌、技能资产与配置库为服务端归档快照，支持推送私有仓库与一键回滚恢复</div>' +
                        '</div>' +
                      '</div>' +
                      '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-action="refresh-server-backups" title="刷新服务端备份归档列表">' +
                        '<span class="material-symbols-outlined" style="font-size:15px;" data-role="bak-refresh-icon">refresh</span>' +
                        '<span>刷新</span>' +
                      '</button>' +
                    '</div>' +

                    '<div class="st-backup-subbox">' +
                      '<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;">' +
                        '<div>' +
                          '<div class="st-field-label" style="margin-bottom:2px;">启用服务端定时自动备份</div>' +
                          '<div class="st-field-desc">按设定周期自动在服务端生成带校验摘要的压缩归档，并自动滚动清理超期旧快照</div>' +
                        '</div>' +
                        '<button type="button" role="switch" aria-checked="false" class="st-switch" data-action="toggle-bak-enabled" data-role="bak-enabled-switch" aria-label="启用服务端定时自动备份">' +
                          '<span class="st-switch-knob"></span>' +
                        '</button>' +
                      '</div>' +

                      '<div class="st-pw-grid">' +
                        '<div>' +
                          '<label class="st-field-label" for="st-bak-interval">自动备份周期</label>' +
                          '<select id="st-bak-interval" class="wb-select" data-role="bak-interval" style="width:100%;">' +
                            '<option value="12">每 12 小时</option>' +
                            '<option value="24" selected>每 24 小时</option>' +
                            '<option value="72">每 72 小时</option>' +
                            '<option value="168">每周</option>' +
                          '</select>' +
                        '</div>' +
                        '<div>' +
                          '<label class="st-field-label" for="st-bak-retention">本地归档保留份数</label>' +
                          '<select id="st-bak-retention" class="wb-select" data-role="bak-retention" style="width:100%;">' +
                            '<option value="3">保留最近 3 份</option>' +
                            '<option value="7" selected>保留最近 7 份</option>' +
                            '<option value="14">保留最近 14 份</option>' +
                            '<option value="30">保留最近 30 份</option>' +
                          '</select>' +
                        '</div>' +
                      '</div>' +
                    '</div>' +

                    '<div class="st-backup-subbox">' +
                      '<div>' +
                        '<div class="st-field-label" style="margin-bottom:2px;">私有 GitHub 异地备份目标（可选）</div>' +
                        '<div class="st-field-desc">配置后每次创建快照将同步推送到指定的私有仓库分支目录，支持填写密钥保险库占位引用 <code class="wb-mono">${VAULT.GITHUB_TOKEN}</code></div>' +
                      '</div>' +
                      '<div class="st-pw-grid">' +
                        '<div>' +
                          '<label class="st-field-label" for="st-bak-gh-repo">仓库地址 (owner/repo)</label>' +
                          '<input id="st-bak-gh-repo" type="text" class="wb-input wb-mono" data-role="bak-gh-repo" placeholder="例如 octocat/agent-nexus-backups" style="width:100%;" />' +
                        '</div>' +
                        '<div>' +
                          '<label class="st-field-label" for="st-bak-gh-branch">分支</label>' +
                          '<input id="st-bak-gh-branch" type="text" class="wb-input wb-mono" data-role="bak-gh-branch" placeholder="main" value="main" style="width:100%;" />' +
                        '</div>' +
                        '<div>' +
                          '<label class="st-field-label" for="st-bak-gh-dir">目录</label>' +
                          '<input id="st-bak-gh-dir" type="text" class="wb-input wb-mono" data-role="bak-gh-dir" placeholder="backups" value="backups" style="width:100%;" />' +
                        '</div>' +
                        '<div>' +
                          '<label class="st-field-label" for="st-bak-gh-token">GitHub Token</label>' +
                          '<div class="st-cloud-input-row">' +
                            '<input id="st-bak-gh-token" type="password" class="wb-input wb-mono" data-role="bak-gh-token" placeholder="ghp_... 或 ${VAULT.GITHUB_TOKEN}" autocomplete="new-password" />' +
                            '<button type="button" class="wb-btn wb-btn-icon" data-toggle-secret="st-bak-gh-token" title="显示或隐藏令牌">' +
                              '<span class="material-symbols-outlined">visibility</span>' +
                            '</button>' +
                          '</div>' +
                        '</div>' +
                      '</div>' +
                    '</div>' +

                    '<div class="st-import-status" data-role="bak-op-status" style="display:none;"></div>' +

                    '<div style="display:flex;align-items:center;justify-content:flex-end;gap:10px;flex-wrap:wrap;">' +
                      '<button type="button" class="wb-btn" data-action="save-backup-config" data-role="bak-save-btn">' +
                        '<span class="material-symbols-outlined" style="font-size:16px;">save</span>' +
                        '<span>保存备份策略</span>' +
                      '</button>' +
                      '<button type="button" class="wb-btn wb-btn-primary" data-action="run-backup-now" data-role="bak-run-btn">' +
                        '<span class="material-symbols-outlined" style="font-size:16px;">backup</span>' +
                        '<span>立即创建服务端快照</span>' +
                      '</button>' +
                    '</div>' +

                    '<div>' +
                      '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;flex-wrap:wrap;">' +
                        '<span class="st-field-label" style="margin:0;">近期服务端快照归档</span>' +
                        '<span class="st-meta-mono" data-role="bak-archives-count">0 份归档</span>' +
                      '</div>' +
                      '<div class="st-backup-list" data-role="bak-archives-list">' +
                        '<div style="padding:18px;border-radius:8px;background:var(--bg-card);border:1px dashed var(--border-default);text-align:center;font-size:12.5px;color:var(--text-muted);">正在读取服务端核心资产备份记录…</div>' +
                      '</div>' +
                    '</div>' +
                  '</div>' +
                '</div>' +
              '</section>' +

              '<!-- 3. 部署默认策略 Deploy -->' +
              '<section class="st-section' + sectionHiddenClass('deploy') + '" id="settings-sec-deploy" data-section="deploy">' +
                '<div class="st-sec-head">' +
                  '<h2 class="st-sec-title">上传与部署默认策略</h2>' +
                  '<p class="st-sec-desc">预置新部署 MCP 服务的传输协议、桥接暴露模式、进程托管方式与文件打包忽略规则</p>' +
                '</div>' +

                '<div class="st-row">' +
                  '<div class="st-row-info">' +
                    '<div class="st-field-label">默认传输协议</div>' +
                    '<div class="st-field-desc">新建上传任务时自动选中的源服务通信方式</div>' +
                  '</div>' +
                  '<div class="st-row-control">' +
                    renderSegmentedHtml('defaultTransport', TRANSPORT_OPTIONS, settings.defaultTransport, ctx) +
                  '</div>' +
                '</div>' +

                '<div class="st-row">' +
                  '<div class="st-row-info">' +
                    '<label class="st-field-label" for="st-bridge-mode">默认协议桥接模式</label>' +
                    '<div class="st-field-desc">将本地 stdio 服务自动转换或透传为远端网络端点</div>' +
                  '</div>' +
                  '<div class="st-row-control">' +
                    '<select id="st-bridge-mode" class="wb-select st-control-w-lg" data-setting-select="defaultBridgeMode">' +
                      BRIDGE_MODE_OPTIONS.map(function (o) {
                        return '<option value="' + safeEscape(ctx, o.value) + '"' + (settings.defaultBridgeMode === o.value ? ' selected' : '') + '>' + safeEscape(ctx, o.label) + '</option>';
                      }).join('') +
                    '</select>' +
                  '</div>' +
                '</div>' +

                '<div class="st-row">' +
                  '<div class="st-row-info">' +
                    '<label class="st-field-label" for="st-proc-mgr">默认进程管理器</label>' +
                    '<div class="st-field-desc">远端服务器托管 MCP 守护进程时默认采用的运行时</div>' +
                  '</div>' +
                  '<div class="st-row-control">' +
                    '<select id="st-proc-mgr" class="wb-select st-control-w-lg" data-setting-select="defaultProcessManager">' +
                      PROCESS_MANAGER_OPTIONS.map(function (o) {
                        return '<option value="' + safeEscape(ctx, o.value) + '"' + (settings.defaultProcessManager === o.value ? ' selected' : '') + '>' + safeEscape(ctx, o.label) + '</option>';
                      }).join('') +
                    '</select>' +
                  '</div>' +
                '</div>' +

                renderToggleRowHtml('autoCompressUpload', '上传前自动打包压缩', '批量上传本地目录时剔除忽略文件并合并压缩传输负载', settings.autoCompressUpload, ctx) +
                renderToggleRowHtml('autoRollbackOnFail', '部署失败自动回滚到上一版本', '启动失败或 MCP Initialize 握手超时时自动恢复旧版进程', settings.autoRollbackOnFail, ctx) +

                '<div class="st-row is-stack">' +
                  '<div class="st-row-top">' +
                    '<div class="st-row-info">' +
                      '<label class="st-field-label" for="st-ignore-patterns">上传忽略规则</label>' +
                      '<div class="st-field-desc">使用逗号或换行分隔，上传本地目录时自动排除这些路径以缩减传输体积</div>' +
                    '</div>' +
                    '<div class="st-row-control">' +
                      '<span class="st-meta-mono" data-role="ignore-count">' + countIgnorePatterns(settings.ignorePatterns) + ' 条规则</span>' +
                      '<button type="button" class="st-link-btn" data-action="reset-ignore">恢复默认</button>' +
                    '</div>' +
                  '</div>' +
                  '<textarea id="st-ignore-patterns" class="wb-textarea wb-mono" data-setting-input="ignorePatterns" rows="3" spellcheck="false" style="width:100%;">' + safeEscape(ctx, settings.ignorePatterns) + '</textarea>' +
                '</div>' +
              '</section>' +

              '<!-- 4. 安全与数据管理 Security -->' +
              '<section class="st-section' + sectionHiddenClass('security') + '" id="settings-sec-security" data-section="security">' +
                '<div class="st-sec-head">' +
                  '<h2 class="st-sec-title">安全与数据管理</h2>' +
                  '<p class="st-sec-desc">管理管理员登录门禁、空闲自动锁屏、凭据掩码与 JSON 配置备份恢复</p>' +
                '</div>' +

                '<div class="st-row">' +
                  '<div class="st-row-info">' +
                    '<div class="st-field-label">管理员登录门禁 <span class="wb-badge wb-badge-emerald wb-mono" style="margin-left:6px" data-role="auth-user-badge">已解锁</span></div>' +
                    '<div class="st-field-desc" data-role="auth-meta-desc">采用 PBKDF2-SHA256 本地派生哈希校验，开源仓库不保存任何明文账号密码</div>' +
                  '</div>' +
                  '<div class="st-row-control">' +
                    '<button type="button" class="wb-btn" data-action="auth-change-cred">' +
                      '<span class="material-symbols-outlined" style="font-size:16px;">key</span>' +
                      '<span>修改账号密码</span>' +
                    '</button>' +
                    '<button type="button" class="wb-btn" data-action="auth-lock-now">' +
                      '<span class="material-symbols-outlined" style="font-size:16px;">lock</span>' +
                      '<span>立即锁定</span>' +
                    '</button>' +
                  '</div>' +
                '</div>' +

                renderToggleRowHtml('maskSecretsByDefault', '默认自动掩码敏感凭据 (Token / 私钥)', '在服务器卡片、Bootstrap 脚本与日志面板中隐藏明文密钥', settings.maskSecretsByDefault, ctx) +

                '<div class="st-row">' +
                  '<div class="st-row-info">' +
                    '<label class="st-field-label" for="st-idle-notice">会话空闲自动锁屏</label>' +
                    '<div class="st-field-desc">长时间无操作时自动清空当前会话并返回登录门禁界面</div>' +
                  '</div>' +
                  '<div class="st-row-control">' +
                    '<select id="st-idle-notice" class="wb-select st-control-w" data-setting-select="autoLockMinutes">' +
                      IDLE_OPTIONS.map(function (o) {
                        return '<option value="' + o.value + '"' + (Number(settings.autoLockMinutes) === o.value ? ' selected' : '') + '>' + safeEscape(ctx, o.label) + '</option>';
                      }).join('') +
                    '</select>' +
                  '</div>' +
                '</div>' +

                '<div class="st-row is-stack">' +
                  '<div class="st-row-top">' +
                    '<div class="st-row-info">' +
                      '<div class="st-field-label">工作台配置备份与恢复</div>' +
                      '<div class="st-field-desc">导出全部服务器、MCP 配置与偏好为本地 JSON 文件，或从备份恢复</div>' +
                    '</div>' +
                    '<span class="st-meta-mono" data-role="storage-snapshot">' +
                      (state.servers || []).length + ' 台服务器 · ' + (state.mcps || []).length + ' 个 MCP · ~' + estimateStorageKb(state) + ' KB' +
                    '</span>' +
                  '</div>' +

                  '<label class="st-checkbox-row">' +
                    '<input type="checkbox" data-role="export-mask-secrets"' + (exportMaskSecrets ? ' checked' : '') + ' />' +
                    '<span>导出时脱敏 Token 与 SSH 私钥</span>' +
                    '<span style="font-size:12px;color:var(--text-muted);">（推荐用于跨团队共享，保留结构但隐藏敏感密钥）</span>' +
                  '</label>' +

                  '<div class="st-actions-inline">' +
                    '<button type="button" class="wb-btn" data-action="export-json">' +
                      '<span class="material-symbols-outlined" style="font-size:16px;">download</span>' +
                      '<span>导出配置 JSON</span>' +
                    '</button>' +
                    '<button type="button" class="wb-btn" data-action="import-json">' +
                      '<span class="material-symbols-outlined" style="font-size:16px;">upload</span>' +
                      '<span>导入配置 JSON</span>' +
                    '</button>' +
                    '<button type="button" class="wb-btn wb-btn-ghost" data-action="goto-server-backups">' +
                      '<span class="material-symbols-outlined" style="font-size:16px;">backup</span>' +
                      '<span>服务端核心资产定时备份</span>' +
                    '</button>' +
                  '</div>' +

                  '<div class="st-callout is-live" style="margin-top:6px;">' +
                    '<div class="st-callout-main">' +
                      '<span class="material-symbols-outlined st-callout-icon">folder_zip</span>' +
                      '<div>' +
                        '<div class="st-callout-title" style="font-weight:600;">整机 MCP 压缩包导出与跨服务器一键迁移 (.tar.gz)</div>' +
                        '<div class="st-callout-body">' +
                          '上方 <strong>导出配置 JSON</strong> 仅备份轻量工作台元数据（节点清单、Skills、Vault 密钥引用与偏好，不含远端服务器磁盘上的 MCP 源码）；如需换服务器搬家或离线归档，请使用 <strong>全量 .tar.gz 迁移包</strong>：零内存缓冲流式打包全部 MCP 源码与运行数据（自动剔除 <code class="wb-mono">.venv</code> / <code class="wb-mono">node_modules</code> 缩减 80%+ 体积）并内嵌工作台状态与 Magpie 仓库，上传至新服务器即可一键重装依赖并自动拉起全部服务。' +
                        '</div>' +
                      '</div>' +
                    '</div>' +
                    '<div class="st-callout-actions">' +
                      '<button type="button" class="wb-btn" data-action="goto-migration-export">' +
                        '<span>📦 打包导出全部 MCP 压缩包</span>' +
                      '</button>' +
                      '<button type="button" class="wb-btn wb-btn-primary" data-action="goto-migration-import">' +
                        '<span>🚀 上传迁移包一键重部署</span>' +
                      '</button>' +
                    '</div>' +
                  '</div>' +
                '</div>' +

                '<div class="st-row">' +
                  '<div class="st-row-info">' +
                    '<div class="st-field-label">演示沙箱与数据重置</div>' +
                    '<div class="st-field-desc">「仅清演示数据」不会影响你自己的服务器；清空或载入演示前均会自动保留本地撤销备份且不会自动覆盖云端</div>' +
                  '</div>' +
                  '<div class="st-row-control" style="flex-wrap:wrap;justify-content:flex-end;">' +
                    '<button type="button" class="wb-btn" data-action="clear-demo-only">' +
                      '<span class="material-symbols-outlined" style="font-size:16px;">auto_fix_high</span>' +
                      '<span>仅清演示数据</span>' +
                    '</button>' +
                    '<button type="button" class="wb-btn" data-action="load-demo">' +
                      '<span class="material-symbols-outlined" style="font-size:16px;">science</span>' +
                      '<span>载入演示数据</span>' +
                    '</button>' +
                    '<button type="button" class="wb-btn" data-action="restore-undo-backup" data-role="restore-undo-btn"' + ((ctx.store && typeof ctx.store.getUndoBackup === 'function' && ctx.store.getUndoBackup()) ? '' : ' style="display:none;"') + '>' +
                      '<span class="material-symbols-outlined" style="font-size:16px;">history</span>' +
                      '<span>恢复清空前备份</span>' +
                    '</button>' +
                    '<button type="button" class="st-btn-danger-ghost" data-action="clear-all">' +
                      '<span class="material-symbols-outlined" style="font-size:16px;">delete_sweep</span>' +
                      '<span>清空全部数据</span>' +
                    '</button>' +
                  '</div>' +
                '</div>' +
              '</section>' +

              '<!-- 5. 子页面扩展注册表 Extensions -->' +
              '<section class="st-section' + sectionHiddenClass('extensions') + '" id="settings-sec-extensions" data-section="extensions">' +
                '<div class="st-sec-head">' +
                  '<h2 class="st-sec-title">子页面扩展注册表</h2>' +
                  '<p class="st-sec-desc">所有工作台模块均通过统一 Page Registry 声明加载（当前已注册 <span data-role="ext-count-text">' + pages.length + '</span> 个子页面），支持热插拔挂载</p>' +
                '</div>' +

                '<div class="st-row is-stack">' +
                  '<div data-role="demo-ext-banner">' +
                    renderDemoExtBannerHtml(isDemoMounted) +
                  '</div>' +
                '</div>' +

                '<div class="st-row is-stack">' +
                  '<div>' +
                    '<div class="st-field-label">已注册子页面</div>' +
                    '<div class="st-field-desc">实时同步左侧边栏与命令面板中激活的内置模块与运行时扩展</div>' +
                  '</div>' +
                  '<div class="st-table-wrap">' +
                    '<table class="st-reg-table">' +
                      '<thead>' +
                        '<tr>' +
                          '<th>ID</th>' +
                          '<th>分组</th>' +
                          '<th>页面标题</th>' +
                          '<th>快捷键</th>' +
                          '<th>排序</th>' +
                          '<th>状态</th>' +
                          '<th style="text-align:right;">跳转</th>' +
                        '</tr>' +
                      '</thead>' +
                      '<tbody data-role="registry-tbody">' +
                        renderPageRegistryRowsHtml(pages, ctx) +
                      '</tbody>' +
                    '</table>' +
                  '</div>' +
                '</div>' +

                '<div class="st-row is-stack">' +
                  '<div>' +
                    '<div class="st-field-label">自定义子页面注册模板</div>' +
                    '<div class="st-field-desc">零编译架构下调用 <code class="wb-mono">window.MCPRelay.registerPage()</code> 即可挂载新的扩展模块</div>' +
                  '</div>' +
                  '<div class="st-code-panel">' +
                    '<div class="st-code-head">' +
                      '<span>pages/my-extension.js · window.MCPRelay.registerPage()</span>' +
                      '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-action="copy-template">' +
                        '<span class="material-symbols-outlined" style="font-size:14px;">content_copy</span>' +
                        '<span>复制模板</span>' +
                      '</button>' +
                    '</div>' +
                    '<pre class="st-code-pre"><code>' + renderHighlightedTemplate(ctx) + '</code></pre>' +
                  '</div>' +
                '</div>' +
              '</section>' +

            '</div>' +
          '</div>' +
        '</div>';

      function setActiveCategoryUI(catId) {
        activeCategory = catId;
        var btns = container.querySelectorAll('.st-cat-btn');
        for (var i = 0; i < btns.length; i++) {
          var isAct = btns[i].getAttribute('data-cat') === catId;
          btns[i].classList.toggle('is-active', isAct);
        }
        applyViewMode();
        if (catId === 'cloud' || showAllSections) {
          ensureBackupsInfoLoaded(false);
        }
      }

      function applyViewMode() {
        var toggleBtn = container.querySelector('[data-action="toggle-show-all"]');
        var labelEl = container.querySelector('[data-role="view-mode-label"]');
        var iconEl = container.querySelector('[data-role="view-mode-icon"]');

        if (toggleBtn) {
          toggleBtn.setAttribute('aria-pressed', String(showAllSections));
        }
        if (labelEl) {
          labelEl.textContent = showAllSections ? '聚焦单项' : '查看全部设置';
        }
        if (iconEl) {
          var nextIcon = showAllSections ? 'expand_less' : 'expand_more';
          if (iconEl.getAttribute('data-icon') !== nextIcon) {
            iconEl.textContent = nextIcon;
          }
        }

        var sections = container.querySelectorAll('.st-section');
        for (var j = 0; j < sections.length; j++) {
          var secId = sections[j].getAttribute('data-section');
          sections[j].classList.toggle('is-hidden', !showAllSections && secId !== activeCategory);
        }
      }

      function navigateToSection(catId, options) {
        var opts = options || {};
        var norm = normalizeSectionParam(catId);
        if (!norm) return;
        setActiveCategoryUI(norm);

        var target = container.querySelector('#settings-sec-' + norm);
        if (!target) return;

        if (showAllSections) {
          scrollLockUntil = Date.now() + 750;
          var currentSettings = normalizeSettings(ctx.store.getState().settings);
          var behavior = (opts.instant || currentSettings.reducedMotion) ? 'auto' : 'smooth';
          try {
            target.scrollIntoView({ behavior: behavior, block: 'start' });
          } catch (e) {
            target.scrollIntoView(true);
          }

          if (opts.flash !== false) {
            var allSecs = container.querySelectorAll('.st-section.is-flashing');
            for (var i = 0; i < allSecs.length; i++) {
              allSecs[i].classList.remove('is-flashing');
            }
            target.classList.add('is-flashing');
            if (flashTimer) clearTimeout(flashTimer);
            flashTimer = setTimeout(function () {
              target.classList.remove('is-flashing');
            }, 950);
          }
        } else {
          var scrollParent = findScrollParent(container);
          if (scrollParent && scrollParent.scrollTop > 40) {
            scrollParent.scrollTop = 0;
          }
        }
      }

      function refreshRegistryUI(nextSettings) {
        var curPages = getSortedPages(ctx);
        var curSig = getPagesSignature(curPages, ctx);
        var mountedNow = curPages.some(function (p) { return p.id === DEMO_EXT_ID; });

        var extCountText = container.querySelector('[data-role="ext-count-text"]');
        if (extCountText) extCountText.textContent = String(curPages.length);

        if (curSig !== lastPagesSig) {
          lastPagesSig = curSig;
          var tbody = container.querySelector('[data-role="registry-tbody"]');
          if (tbody) tbody.innerHTML = renderPageRegistryRowsHtml(curPages, ctx);

          var banner = container.querySelector('[data-role="demo-ext-banner"]');
          if (banner) banner.innerHTML = renderDemoExtBannerHtml(mountedNow);

          var defSelect = container.querySelector('[data-role="default-page-select"]');
          if (defSelect && document.activeElement !== defSelect) {
            defSelect.innerHTML = renderDefaultPageOptionsHtml(curPages, nextSettings.defaultPage, ctx);
          }
        }
      }

      function syncDomWithState(nextState, nextCtx) {
        var curCtx = nextCtx || ctx;
        var ns = normalizeSettings(nextState && nextState.settings);

        // Theme swatches
        var themeCards = container.querySelectorAll('[data-theme-variant]');
        for (var i = 0; i < themeCards.length; i++) {
          var tActive = themeCards[i].getAttribute('data-theme-variant') === ns.themeVariant;
          themeCards[i].classList.toggle('is-active', tActive);
          themeCards[i].setAttribute('aria-pressed', String(tActive));
        }

        // Accent presets + custom color picker
        var accDots = container.querySelectorAll('[data-accent-preset]');
        for (var j = 0; j < accDots.length; j++) {
          var aActive = accDots[j].getAttribute('data-accent-preset').toUpperCase() === ns.accentColor.toUpperCase();
          accDots[j].classList.toggle('is-active', aActive);
          accDots[j].setAttribute('aria-pressed', String(aActive));
        }
        var colorPicker = container.querySelector('[data-role="accent-color-picker"]');
        if (colorPicker && document.activeElement !== colorPicker) {
          colorPicker.value = ns.accentColor.toLowerCase();
        }
        var colorPreview = container.querySelector('[data-role="custom-color-preview"]');
        if (colorPreview) {
          colorPreview.style.background = ns.accentColor;
        }
        var hexInput = container.querySelector('[data-role="accent-hex-input"]');
        if (hexInput && document.activeElement !== hexInput) {
          hexInput.value = ns.accentColor;
        }

        // Segmented controls
        var segBtns = container.querySelectorAll('[data-seg-key]');
        for (var k = 0; k < segBtns.length; k++) {
          var sKey = segBtns[k].getAttribute('data-seg-key');
          var sVal = segBtns[k].getAttribute('data-seg-val');
          var sAct = String(ns[sKey]) === String(sVal);
          segBtns[k].classList.toggle('is-active', sAct);
          segBtns[k].setAttribute('aria-pressed', String(sAct));
        }

        // Toggle switches
        var switches = container.querySelectorAll('[data-toggle-key]');
        for (var t = 0; t < switches.length; t++) {
          var tKey = switches[t].getAttribute('data-toggle-key');
          var tOn = Boolean(ns[tKey]);
          switches[t].classList.toggle('is-on', tOn);
          switches[t].setAttribute('aria-checked', String(tOn));
        }

        // Selects
        var selects = container.querySelectorAll('[data-setting-select]');
        for (var s = 0; s < selects.length; s++) {
          var selKey = selects[s].getAttribute('data-setting-select');
          if (document.activeElement !== selects[s] && ns[selKey] != null) {
            selects[s].value = String(ns[selKey]);
          }
        }

        // Text / Number / Textarea inputs
        var inputs = container.querySelectorAll('[data-setting-input]');
        for (var u = 0; u < inputs.length; u++) {
          var inKey = inputs[u].getAttribute('data-setting-input');
          if (document.activeElement !== inputs[u] && ns[inKey] != null) {
            inputs[u].value = String(ns[inKey]);
          }
        }

        // Monospace preview bar
        var monoLabel = container.querySelector('[data-role="mono-preview-label"]');
        if (monoLabel) monoLabel.textContent = ns.monoFont + ' · tabular-nums';
        var monoLine = container.querySelector('[data-role="mono-preview-line"]');
        if (monoLine) monoLine.style.fontFamily = getMonoStack(ns.monoFont);

        // Adapter callout
        var calloutWrap = container.querySelector('[data-role="adapter-callout-wrap"]');
        if (calloutWrap) calloutWrap.innerHTML = renderAdapterCalloutHtml(nextState, ns);

        // Ignore patterns count
        var ignoreCountEl = container.querySelector('[data-role="ignore-count"]');
        if (ignoreCountEl) {
          var patSource = container.querySelector('[data-setting-input="ignorePatterns"]');
          ignoreCountEl.textContent = countIgnorePatterns(patSource ? patSource.value : ns.ignorePatterns) + ' 条规则';
        }

        // Storage snapshot
        var storageSnap = container.querySelector('[data-role="storage-snapshot"]');
        if (storageSnap) {
          storageSnap.textContent =
            (nextState.servers || []).length + ' 台服务器 · ' +
            (nextState.mcps || []).length + ' 个 MCP · ~' +
            estimateStorageKb(nextState) + ' KB';
        }

        // Undo backup restore button
        var undoBtn = container.querySelector('[data-role="restore-undo-btn"]');
        if (undoBtn) {
          var undoSnap = (curCtx.store && typeof curCtx.store.getUndoBackup === 'function')
            ? curCtx.store.getUndoBackup()
            : null;
          undoBtn.style.display = undoSnap ? '' : 'none';
        }

        // Page Registry & Default Page options
        refreshRegistryUI(ns);
        syncServerPersistenceUI();

        // Handle routeParams section/tab if updated externally
        var rpSection = normalizeSectionParam(curCtx.routeParams && (curCtx.routeParams.section || curCtx.routeParams.tab));
        if (rpSection && rpSection !== lastRouteSection) {
          lastRouteSection = rpSection;
          navigateToSection(rpSection, { flash: showAllSections });
        }
      }

      function commitInputElement(el) {
        var key = el.getAttribute('data-setting-input');
        if (!key) return;
        var patch = {};
        if (key === 'requestTimeoutMs') {
          var num = parseInt(el.value, 10);
          if (isNaN(num)) num = 10000;
          num = Math.max(1000, Math.min(120000, num));
          el.value = String(num);
          patch[key] = num;
        } else {
          patch[key] = el.value;
        }
        ctx.store.updateSettings(patch);
      }

      function flushPendingInputs() {
        var keys = Object.keys(debounceTimers);
        for (var i = 0; i < keys.length; i++) {
          clearTimeout(debounceTimers[keys[i]]);
          delete debounceTimers[keys[i]];
        }
        var inputs = container.querySelectorAll('[data-setting-input]');
        for (var j = 0; j < inputs.length; j++) {
          commitInputElement(inputs[j]);
        }
      }

      function onContainerClick(ev) {
        var target = ev.target;

        // Category navigation
        var catBtn = target.closest('[data-cat]');
        if (catBtn) {
          navigateToSection(catBtn.getAttribute('data-cat'), { flash: showAllSections });
          return;
        }

        // Dark theme swatch
        var themeBtn = target.closest('[data-theme-variant]');
        if (themeBtn) {
          var variant = themeBtn.getAttribute('data-theme-variant');
          ctx.store.updateSettings({ themeVariant: variant });
          return;
        }

        // Accent preset dot
        var accentBtn = target.closest('[data-accent-preset]');
        if (accentBtn) {
          var hex = accentBtn.getAttribute('data-accent-preset');
          ctx.store.updateSettings({ accentColor: hex });
          return;
        }

        // Segmented control
        var segBtn = target.closest('[data-seg-key]');
        if (segBtn) {
          var segKey = segBtn.getAttribute('data-seg-key');
          var rawVal = segBtn.getAttribute('data-seg-val');
          var parsedVal = rawVal;
          if (segKey === 'fontSize' || segKey === 'healthPollIntervalSec') {
            parsedVal = Number(rawVal);
          }
          var patch = {};
          patch[segKey] = parsedVal;
          ctx.store.updateSettings(patch);
          if (segKey === 'connectionMode' && ctx.ui && typeof ctx.ui.toast === 'function') {
            ctx.ui.toast(
              parsedVal === 'live'
                ? '已切换为 Live Remote Agent 直连模式'
                : '已切换为 Mock 模拟演示模式',
              parsedVal === 'live' ? 'success' : 'info'
            );
          }
          return;
        }

        // Toggle switch
        var switchBtn = target.closest('[data-toggle-key]');
        if (switchBtn) {
          var tKey = switchBtn.getAttribute('data-toggle-key');
          var curVal = switchBtn.getAttribute('aria-checked') === 'true';
          var tPatch = {};
          tPatch[tKey] = !curVal;
          ctx.store.updateSettings(tPatch);
          return;
        }

        // Navigate to another subpage from Registry table or Demo banner
        var navBtn = target.closest('[data-nav-page]');
        if (navBtn) {
          var destId = navBtn.getAttribute('data-nav-page');
          if (destId) ctx.navigate(destId);
          return;
        }

        // Named actions
        var actionBtn = target.closest('[data-action]');
        if (actionBtn) {
          var act = actionBtn.getAttribute('data-action');

          if (act === 'toggle-show-all') {
            showAllSections = !showAllSections;
            applyViewMode();
            if (showAllSections) {
              ensureBackupsInfoLoaded(false);
              navigateToSection(activeCategory, { instant: true, flash: false });
            } else {
              var sp = findScrollParent(container);
              if (sp) sp.scrollTop = 0;
            }
            return;
          }

          if (act === 'goto-server-backups') {
            navigateToSection('cloud', { flash: true });
            ensureBackupsInfoLoaded(false);
            var bakRow = container.querySelector('#st-server-backups-row');
            if (bakRow && typeof bakRow.scrollIntoView === 'function') {
              setTimeout(function () {
                try { bakRow.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) {}
              }, 80);
            }
            return;
          }

          if (act === 'toggle-bak-enabled') {
            backupUiState.enabled = !backupUiState.enabled;
            syncBackupFormControls(false);
            return;
          }

          if (act === 'refresh-server-backups') {
            loadServerBackupsInfo(true);
            return;
          }

          if (act === 'save-backup-config') {
            handleSaveBackupConfig();
            return;
          }

          if (act === 'run-backup-now') {
            handleRunBackupNow();
            return;
          }

          if (act === 'restore-server-backup') {
            var archiveName = actionBtn.getAttribute('data-archive-name') || actionBtn.getAttribute('data-archive-id') || '';
            var archiveId = actionBtn.getAttribute('data-archive-id') || archiveName;
            if (archiveId) {
              handleRestoreServerBackup(archiveId, archiveName || archiveId);
            }
            return;
          }

          if (act === 'goto-add-local-agent') {
            ctx.navigate('servers', { createNew: true, preset: 'local-agent', focusAdd: true });
            return;
          }

          if (act === 'reset-ignore') {
            ctx.store.updateSettings({ ignorePatterns: DEFAULT_IGNORE_PATTERNS });
            var ta = container.querySelector('[data-setting-input="ignorePatterns"]');
            if (ta) ta.value = DEFAULT_IGNORE_PATTERNS;
            if (ctx.ui && typeof ctx.ui.toast === 'function') {
              ctx.ui.toast('已恢复默认上传忽略规则', 'info');
            }
            return;
          }

          if (act === 'auth-lock-now') {
            if (window.MCPRelay && window.MCPRelay.auth) {
              window.MCPRelay.auth.lock('你已手动锁定工作台，请重新登录');
            }
            return;
          }

          if (act === 'auth-change-cred') {
            navigateToSection('cloud', { flash: true });
            var focusCurPw = container.querySelector('#st-srv-pw-cur');
            if (focusCurPw && typeof focusCurPw.focus === 'function') {
              setTimeout(function () { focusCurPw.focus(); }, 80);
            }
            return;
          }

          if (act === 'export-json') {
            triggerJsonDownload(ctx, exportMaskSecrets);
            return;
          }

          if (act === 'import-json') {
            openImportConfigModal(ctx, function () {
              syncDomWithState(ctx.store.getState());
            });
            return;
          }

          if (act === 'goto-migration-export') {
            ctx.navigate('mcp-hub', { openMigration: 'export' });
            return;
          }

          if (act === 'goto-migration-import') {
            ctx.navigate('mcp-hub', { openMigration: 'import' });
            return;
          }

          if (act === 'clear-demo-only') {
            if (typeof ctx.store.clearDemoDataOnly === 'function') {
              var resDemo = ctx.store.clearDemoDataOnly();
              syncDomWithState(ctx.store.getState());
              if (ctx.ui && typeof ctx.ui.toast === 'function') {
                ctx.ui.toast(
                  resDemo.removedCount > 0
                    ? ('已清除 ' + resDemo.removedCount + ' 条演示数据，保留了你的 ' + resDemo.remainingServers + ' 台真实服务器')
                    : ('当前没有演示数据，已保留你的 ' + resDemo.remainingServers + ' 台服务器'),
                  'success'
                );
              }
            }
            return;
          }

          if (act === 'restore-undo-backup') {
            if (typeof ctx.store.restoreUndoBackup === 'function') {
              var restored = ctx.store.restoreUndoBackup();
              if (restored && restored.ok) {
                syncDomWithState(ctx.store.getState());
                if (ctx.ui && typeof ctx.ui.toast === 'function') {
                  ctx.ui.toast('已恢复备份：' + restored.serversCount + ' 台服务器、' + restored.mcpsCount + ' 个 MCP、' + restored.skillsCount + ' 个 Skill', 'success');
                }
              } else if (ctx.ui && typeof ctx.ui.toast === 'function') {
                ctx.ui.toast((restored && restored.error) || '没有可恢复的本地备份', 'warn');
              }
            }
            return;
          }

          if (act === 'load-demo' || act === 'reset-demo') {
            Promise.resolve(
              ctx.ui && typeof ctx.ui.confirm === 'function'
                ? ctx.ui.confirm({
                    title: '载入演示沙箱数据？',
                    message: '将载入示例服务器与 MCP 实例并切换为 Mock 模式。系统会自动先为你保留本地撤销备份，且演示数据不会自动覆盖你的云端同步。',
                    confirmText: '载入演示数据',
                    cancelText: '取消',
                    danger: false
                  })
                : window.confirm('确定要载入演示沙箱数据吗？')
            ).then(function (ok) {
              if (!ok) return;
              if (typeof ctx.store.loadDemoData === 'function') {
                ctx.store.loadDemoData();
              } else {
                ctx.store.resetDemoData();
              }
              var next = ctx.store.getState();
              exportMaskSecrets = normalizeSettings(next.settings).maskSecretsByDefault;
              var cb = container.querySelector('[data-role="export-mask-secrets"]');
              if (cb) cb.checked = exportMaskSecrets;
              var undoBtn = container.querySelector('[data-role="restore-undo-btn"]');
              if (undoBtn && typeof ctx.store.getUndoBackup === 'function' && ctx.store.getUndoBackup()) {
                undoBtn.style.display = '';
              }
              syncDomWithState(next);
              if (ctx.ui && typeof ctx.ui.toast === 'function') {
                ctx.ui.toast('已载入演示数据（原数据已保留本地恢复点，未覆盖云端）', 'info');
              }
            });
            return;
          }

          if (act === 'clear-all') {
            var curSt = ctx.store.getState();
            var srvNames = (curSt.servers || []).map(function (s) { return s.name; }).slice(0, 4).join('、');
            var warnTarget = (curSt.servers || []).length > 0
              ? ('将删除你当前的 ' + curSt.servers.length + ' 台服务器（' + srvNames + (curSt.servers.length > 4 ? ' 等' : '') + '）及全部本地配置。系统会自动保留一份本地恢复快照，且不会自动覆盖云端备份。')
              : '此操作将清除所有本地记录并恢复为空白 Live 生产工作台（保留外观主题设置）。';
            Promise.resolve(
              ctx.ui && typeof ctx.ui.confirm === 'function'
                ? ctx.ui.confirm({
                    title: '清空全部本地服务器与配置？',
                    message: warnTarget,
                    confirmText: '确认清空',
                    cancelText: '取消',
                    danger: true
                  })
                : window.confirm('确定要清空全部本地服务器与配置吗？')
            ).then(function (ok) {
              if (!ok) return;
              if (typeof ctx.store.clearAllData === 'function') {
                ctx.store.clearAllData();
              }
              var next = ctx.store.getState();
              exportMaskSecrets = normalizeSettings(next.settings).maskSecretsByDefault;
              var cb = container.querySelector('[data-role="export-mask-secrets"]');
              if (cb) cb.checked = exportMaskSecrets;
              var undoBtn = container.querySelector('[data-role="restore-undo-btn"]');
              if (undoBtn && typeof ctx.store.getUndoBackup === 'function' && ctx.store.getUndoBackup()) {
                undoBtn.style.display = '';
              }
              syncDomWithState(next);
              if (ctx.ui && typeof ctx.ui.toast === 'function') {
                ctx.ui.toast('已清空本地数据（可点「恢复清空前备份」撤销，云端未被覆盖）', 'success');
              }
            });
            return;
          }

          if (act === 'toggle-demo-ext') {
            var currentlyMounted = getSortedPages(ctx).some(function (p) { return p.id === DEMO_EXT_ID; });
            if (!currentlyMounted) {
              registerDemoAuditPage();
              if (typeof ctx.store.appendConsoleLog === 'function') {
                ctx.store.appendConsoleLog({
                  level: 'INFO',
                  server: 'workbench',
                  source: 'registry',
                  category: 'logs',
                  message: '热挂载示例扩展子页面：audit-preview（审计活动流 · Extensions 分组）'
                });
              }
              if (ctx.ui && typeof ctx.ui.toast === 'function') {
                ctx.ui.toast('已热挂载扩展页「审计活动流」— 可在左侧 Extensions 或 Ctrl+K 打开', 'success');
              }
            } else {
              if (typeof window.MCPRelay.unregisterPage === 'function') {
                window.MCPRelay.unregisterPage(DEMO_EXT_ID);
                if (typeof ctx.store.appendConsoleLog === 'function') {
                  ctx.store.appendConsoleLog({
                    level: 'INFO',
                    server: 'workbench',
                    source: 'registry',
                    category: 'logs',
                    message: '已卸载示例扩展子页面：audit-preview'
                  });
                }
                if (ctx.ui && typeof ctx.ui.toast === 'function') {
                  ctx.ui.toast('已卸载示例扩展页「审计活动流」', 'info');
                }
              } else if (ctx.ui && typeof ctx.ui.toast === 'function') {
                ctx.ui.toast('当前工作台内核未暴露 unregisterPage 方法', 'warning');
              }
            }
            lastPagesSig = '';
            refreshRegistryUI(normalizeSettings(ctx.store.getState().settings));
            return;
          }

          if (act === 'copy-template') {
            if (ctx.ui && typeof ctx.ui.copyText === 'function') {
              ctx.ui.copyText(EXTENSION_TEMPLATE_CODE, '子页面注册模板已复制');
            }
            return;
          }

          if (act === 'server-sync-push') {
            if (!ctx.store || typeof ctx.store.saveToServerNow !== 'function') return;
            actionBtn.disabled = true;
            ctx.store.saveToServerNow().then(function () {
              actionBtn.disabled = false;
              syncServerPersistenceUI();
              if (ctx.ui && typeof ctx.ui.toast === 'function') {
                ctx.ui.toast('已立即同步全部工作台状态至服务端', 'success');
              }
            }).catch(function (err) {
              actionBtn.disabled = false;
              syncServerPersistenceUI();
              if (ctx.ui && typeof ctx.ui.toast === 'function') {
                ctx.ui.toast((err && err.message) || '同步至服务端失败', 'error', 4200);
              }
            });
            return;
          }

          if (act === 'server-sync-pull') {
            if (!ctx.store || typeof ctx.store.hydrateFromServer !== 'function') return;
            actionBtn.disabled = true;
            ctx.store.hydrateFromServer().then(function (res) {
              actionBtn.disabled = false;
              syncServerPersistenceUI();
              syncDomWithState(ctx.store.getState());
              if (ctx.ui && typeof ctx.ui.toast === 'function') {
                if (res && res.ok) {
                  ctx.ui.toast('已从服务端重新拉取 ' + res.serversCount + ' 台服务器与 ' + res.mcpsCount + ' 个 MCP', 'success');
                } else {
                  ctx.ui.toast((res && res.error) || '当前为离线预览模式，无法从服务端拉取', 'warning');
                }
              }
            }).catch(function (err) {
              actionBtn.disabled = false;
              syncServerPersistenceUI();
              if (ctx.ui && typeof ctx.ui.toast === 'function') {
                ctx.ui.toast((err && err.message) || '从服务端重新拉取失败', 'error', 4200);
              }
            });
            return;
          }
        }

        // Toggle password visibility for secret inputs
        var visBtn = target.closest('[data-toggle-secret]');
        if (visBtn) {
          var targetId = visBtn.getAttribute('data-toggle-secret');
          var inp = targetId ? container.querySelector('#' + targetId) : null;
          if (inp) {
            var showing = inp.type === 'text';
            inp.type = showing ? 'password' : 'text';
            var ico = visBtn.querySelector('.material-symbols-outlined');
            if (ico) ico.textContent = showing ? 'visibility' : 'visibility_off';
          }
          return;
        }
      }

      function syncServerPersistenceUI() {
        var box = container.querySelector('[data-role="cloud-status-box"]');
        if (!box) return;
        var st = ctx.store.getState();
        var sync = (ctx.store && typeof ctx.store.getServerSyncStatus === 'function')
          ? ctx.store.getServerSyncStatus()
          : { state: 'offline', lastSavedAt: null, error: null };
        var gw = (window.MCPRelay && window.MCPRelay.gatewayInfo) || {};
        var isMock = st && st.settings && st.settings.connectionMode === 'mock';
        var deployRoot = gw.deployRoot || '/opt/mcp-relay';
        var stateFile = deployRoot.replace(/\/+$/, '') + '/workbench-state.json';
        var nodeLabel = gw.nodeId || (window.location && window.location.host) || '同源服务端';

        var toneCls = '';
        var dotTone = 'neutral';
        var badgeCls = 'wb-badge-neutral';
        var badgeText = 'OFFLINE';
        var titleText = '本地离线预览模式';

        if (isMock) {
          dotTone = 'amber';
          badgeCls = 'wb-badge-amber';
          badgeText = 'MOCK SANDBOX';
          titleText = '当前处于演示沙箱模式（已自动暂停覆盖服务端状态）';
        } else if (sync.state === 'saving') {
          toneCls = 'is-syncing';
          dotTone = 'cyan';
          badgeCls = 'wb-badge-cyan';
          badgeText = 'SAVING...';
          titleText = '保存中... 正在写入同源服务端持久化存储';
        } else if (sync.state === 'error') {
          toneCls = 'is-error';
          dotTone = 'rose';
          badgeCls = 'wb-badge-rose';
          badgeText = 'SYNC ERROR';
          titleText = '服务端持久化同步异常：' + (sync.error || '请检查服务端运行状态');
        } else if (sync.state === 'synced') {
          toneCls = 'is-synced';
          dotTone = 'emerald';
          badgeCls = 'wb-badge-emerald';
          badgeText = 'SERVER SYNCED';
          titleText = '服务端实时持久化已同步（' + nodeLabel + '）';
        }

        var timeStr = sync.lastSavedAt && ctx.ui && typeof ctx.ui.formatRelativeTime === 'function'
          ? ctx.ui.formatRelativeTime(sync.lastSavedAt)
          : (sync.lastSavedAt || '刚刚');

        box.className = 'st-cloud-status ' + toneCls;
        box.innerHTML =
          '<div style="display:flex;align-items:center;gap:10px;min-width:0;">' +
            '<span class="wb-dot wb-dot-' + dotTone + (sync.state === 'saving' ? ' wb-dot-pulse' : '') + '"></span>' +
            '<div style="min-width:0;">' +
              '<div style="font-size:13px;font-weight:500;color:var(--text-primary);">' + safeEscape(ctx, titleText) + '</div>' +
              '<div style="font-size:11.5px;color:var(--text-muted);margin-top:2px;">' +
                '服务端存储：<code class="wb-mono">' + safeEscape(ctx, stateFile) + '</code> · ' +
                safeEscape(ctx, (st.servers || []).length + ' 台节点 / ' + (st.mcps || []).length + ' 个 MCP · 最近同步：' + timeStr) +
              '</div>' +
            '</div>' +
          '</div>' +
          '<span class="wb-badge ' + badgeCls + ' wb-mono">' + badgeText + '</span>';

        var userInp = container.querySelector('#st-srv-pw-user');
        if (userInp && document.activeElement !== userInp && !userInp.value) {
          var sess = window.MCPRelay && window.MCPRelay.auth && typeof window.MCPRelay.auth.getSession === 'function'
            ? window.MCPRelay.auth.getSession()
            : null;
          userInp.value = (sess && sess.username) || 'admin';
        }

        syncSkillOffloadIndicator(st);
      }

      function formatByteSizeHuman(bytes) {
        var n = Number(bytes) || 0;
        if (n <= 0) return '0 B';
        if (n < 1024) return n + ' B';
        if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
        return (n / (1024 * 1024)).toFixed(2) + ' MB';
      }

      function syncSkillOffloadIndicator(st) {
        var offloadBox = container.querySelector('[data-role="skill-offload-box"]');
        if (!offloadBox) return;
        var skills = Array.isArray(st && st.skills) ? st.skills : [];
        var totalFiles = 0;
        var totalBytes = 0;
        for (var i = 0; i < skills.length; i++) {
          var sk = skills[i];
          if (!sk) continue;
          var files = Array.isArray(sk.files) ? sk.files : [];
          totalFiles += files.length;
          if (typeof sk.totalBytes === 'number' && sk.totalBytes > 0) {
            totalBytes += sk.totalBytes;
          } else {
            for (var j = 0; j < files.length; j++) {
              if (files[j] && files[j].content) totalBytes += String(files[j].content).length;
            }
          }
        }
        var serverReportedBytes = backupUiState.serverSkillBytes > 0 ? backupUiState.serverSkillBytes : totalBytes;
        var isSlimActive = serverReportedBytes > Math.floor(1.5 * 1024 * 1024);
        offloadBox.className = 'st-offload-pill-box' + (skills.length > 0 ? ' is-offloaded' : '');
        offloadBox.innerHTML =
          '<div style="display:flex;align-items:center;gap:10px;min-width:0;">' +
            '<span class="material-symbols-outlined" style="font-size:18px;color:' + (skills.length > 0 ? 'var(--emerald)' : 'var(--text-muted)') + ';flex-shrink:0;">hard_drive</span>' +
            '<div style="min-width:0;">' +
              '<div style="font-size:12.5px;font-weight:600;color:var(--text-primary);">技能资产服务端卸载存储指示</div>' +
              '<div style="font-size:11.5px;color:var(--text-secondary);margin-top:2px;">' +
                safeEscape(
                  ctx,
                  '已纳管 ' + skills.length + ' 个技能包（共 ' + totalFiles + ' 个文件 · ' + formatByteSizeHuman(serverReportedBytes) + '）· ' +
                  (isSlimActive
                    ? '已自动启用大体积浏览器缓存瘦身，完整文件卸载保存于服务端磁盘'
                    : '全量持久化于服务端独立存储，不受浏览器本地 5MB 配额限制')
                ) +
              '</div>' +
            '</div>' +
          '</div>' +
          '<span class="wb-badge ' + (skills.length > 0 ? 'wb-badge-emerald' : 'wb-badge-neutral') + '">' +
            (isSlimActive ? '服务端卸载已激活' : '服务端独立落盘') +
          '</span>';
      }

      /* ---------------- Automated Server Core Backups Logic ---------------- */

      var fallbackBackupState = {
        config: {
          enabled: false,
          intervalHours: 24,
          retentionCount: 7,
          github: { repo: '', branch: 'main', dir: 'backups', hasToken: false }
        },
        archives: []
      };

      var backupUiState = {
        loadedOnce: false,
        loading: false,
        saving: false,
        runningNow: false,
        restoringId: '',
        enabled: false,
        intervalHours: 24,
        retentionCount: 7,
        ghRepo: '',
        ghBranch: 'main',
        ghDir: 'backups',
        ghTokenMasked: false,
        archives: [],
        serverSkillBytes: 0
      };

      function resolveBackupTargetServer() {
        var st = ctx.store.getState();
        var servers = Array.isArray(st.servers) ? st.servers : [];
        var active = (ctx.store && typeof ctx.store.getActiveServer === 'function')
          ? ctx.store.getActiveServer()
          : null;
        if (active) return active;
        var selfSrv = servers.find(function (s) { return s.isSelfHost || s.id === 'srv-self-host'; });
        return selfSrv || servers[0] || null;
      }

      function parseIntervalHoursVal(raw) {
        if (typeof raw === 'string') {
          var s = raw.trim().toLowerCase();
          if (s === '12h' || s === '12') return 12;
          if (s === '24h' || s === '1d' || s === 'daily' || s === '24') return 24;
          if (s === '72h' || s === '3d' || s === '72') return 72;
          if (s === '168h' || s === '7d' || s === 'weekly' || s === '1w' || s === '168') return 168;
        }
        var num = Number(raw);
        if (isFinite(num) && num > 0) {
          if (num > 1000) num = Math.round(num / 3600000);
          if ([12, 24, 72, 168].indexOf(num) >= 0) return num;
          return num;
        }
        return 24;
      }

      function setBackupOpStatus(message, kind) {
        var box = container.querySelector('[data-role="bak-op-status"]');
        if (!box) return;
        if (!message) {
          box.style.display = 'none';
          box.textContent = '';
          return;
        }
        box.style.display = 'block';
        box.className = 'st-import-status' + (kind === 'ok' ? ' is-ok' : (kind === 'err' ? ' is-err' : ''));
        box.textContent = message;
      }

      function syncBackupFormControls(overwriteInputs) {
        var badgeEl = container.querySelector('[data-role="bak-status-badge"]');
        if (badgeEl) {
          if (backupUiState.loading && !backupUiState.loadedOnce) {
            badgeEl.className = 'wb-badge wb-badge-neutral';
            badgeEl.textContent = '读取中…';
          } else if (backupUiState.enabled) {
            badgeEl.className = 'wb-badge wb-badge-emerald';
            var ivText = backupUiState.intervalHours === 168 ? '每周' : ('每 ' + backupUiState.intervalHours + ' 小时');
            badgeEl.textContent = '已启用 · ' + ivText;
          } else {
            badgeEl.className = 'wb-badge wb-badge-neutral';
            badgeEl.textContent = '定时未开启';
          }
        }

        var sw = container.querySelector('[data-role="bak-enabled-switch"]');
        if (sw) {
          sw.classList.toggle('is-on', Boolean(backupUiState.enabled));
          sw.setAttribute('aria-checked', String(Boolean(backupUiState.enabled)));
        }

        if (overwriteInputs) {
          var ivSel = container.querySelector('[data-role="bak-interval"]');
          if (ivSel) {
            var ivStr = String(backupUiState.intervalHours || 24);
            if (!ivSel.querySelector('option[value="' + ivStr + '"]')) {
              var optIv = document.createElement('option');
              optIv.value = ivStr;
              optIv.textContent = '每 ' + ivStr + ' 小时';
              ivSel.appendChild(optIv);
            }
            ivSel.value = ivStr;
          }

          var retSel = container.querySelector('[data-role="bak-retention"]');
          if (retSel) {
            var retStr = String(backupUiState.retentionCount || 7);
            if (!retSel.querySelector('option[value="' + retStr + '"]')) {
              var optRet = document.createElement('option');
              optRet.value = retStr;
              optRet.textContent = '保留最近 ' + retStr + ' 份';
              retSel.appendChild(optRet);
            }
            retSel.value = retStr;
          }

          var repoInp = container.querySelector('[data-role="bak-gh-repo"]');
          if (repoInp) repoInp.value = backupUiState.ghRepo || '';
          var branchInp = container.querySelector('[data-role="bak-gh-branch"]');
          if (branchInp) branchInp.value = backupUiState.ghBranch || 'main';
          var dirInp = container.querySelector('[data-role="bak-gh-dir"]');
          if (dirInp) dirInp.value = backupUiState.ghDir || 'backups';
          var tokInp = container.querySelector('[data-role="bak-gh-token"]');
          if (tokInp) {
            tokInp.value = '';
            tokInp.placeholder = backupUiState.ghTokenMasked
              ? '已保存令牌（留空保持不变，或输入新令牌）'
              : 'ghp_... 或 ${VAULT.GITHUB_TOKEN}';
          }
        }

        renderBackupArchivesList();
      }

      function renderBackupArchivesList() {
        var listEl = container.querySelector('[data-role="bak-archives-list"]');
        var countEl = container.querySelector('[data-role="bak-archives-count"]');
        if (!listEl) return;

        var list = Array.isArray(backupUiState.archives) ? backupUiState.archives : [];
        if (countEl) countEl.textContent = list.length + ' 份归档';

        if (backupUiState.loading && !backupUiState.loadedOnce) {
          listEl.innerHTML = '<div style="padding:18px;border-radius:8px;background:var(--bg-card);border:1px dashed var(--border-default);text-align:center;font-size:12.5px;color:var(--text-muted);">正在从服务端加载备份归档列表…</div>';
          return;
        }

        if (!list.length) {
          listEl.innerHTML = '<div style="padding:20px;border-radius:8px;background:var(--bg-card);border:1px dashed var(--border-default);text-align:center;font-size:12.5px;color:var(--text-muted);">服务端暂无历史快照归档，点击上方「立即创建服务端快照」可生成首份备份包。</div>';
          return;
        }

        listEl.innerHTML = list.map(function (arc) {
          var fname = String(arc.filename || arc.name || arc.id || 'backup.tar.gz');
          var aid = String(arc.id || fname);
          var sizeLabel = formatByteSizeHuman(arc.sizeBytes !== undefined ? arc.sizeBytes : (arc.size || arc.bytes || 0));
          var rawTime = arc.createdAt || arc.ts || arc.timestamp || arc.mtime || '';
          var relTime = (rawTime && ctx.ui && typeof ctx.ui.formatRelativeTime === 'function')
            ? ctx.ui.formatRelativeTime(rawTime)
            : '';
          var fullTime = '';
          if (rawTime) {
            var dt = new Date(rawTime);
            if (!isNaN(dt.getTime())) {
              fullTime = dt.getFullYear() + '-' +
                String(dt.getMonth() + 1).padStart(2, '0') + '-' +
                String(dt.getDate()).padStart(2, '0') + ' ' +
                String(dt.getHours()).padStart(2, '0') + ':' +
                String(dt.getMinutes()).padStart(2, '0') + ':' +
                String(dt.getSeconds()).padStart(2, '0');
            } else {
              fullTime = String(rawTime);
            }
          }
          var shaRaw = String(arc.sha256 || arc.hash || '').trim();
          var shaPrefix = shaRaw ? shaRaw.slice(0, 12) : '';
          var isRestoring = backupUiState.restoringId === aid;

          return (
            '<div class="st-backup-item">' +
              '<div style="min-width:0;flex:1;">' +
                '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
                  '<span class="material-symbols-outlined" style="font-size:16px;color:var(--accent);">folder_zip</span>' +
                  '<span class="wb-mono" style="font-size:13px;font-weight:600;color:var(--text-primary);word-break:break-all;">' + safeEscape(ctx, fname) + '</span>' +
                  (shaPrefix ? '<span class="wb-badge wb-badge-neutral wb-mono" title="' + safeEscape(ctx, 'SHA-256: ' + shaRaw) + '">SHA-256: ' + safeEscape(ctx, shaPrefix) + '</span>' : '') +
                  (arc.githubSynced || arc.pushedToGithub ? '<span class="wb-badge wb-badge-emerald">已同步 GitHub</span>' : '') +
                '</div>' +
                '<div class="st-backup-meta">' +
                  '<span>体积 ' + safeEscape(ctx, sizeLabel) + '</span>' +
                  (fullTime ? '<span>·</span><span>' + safeEscape(ctx, fullTime) + (relTime ? ' (' + safeEscape(ctx, relTime) + ')' : '') + '</span>' : '') +
                '</div>' +
              '</div>' +
              '<button type="button" class="wb-btn wb-btn-sm" data-action="restore-server-backup" data-archive-id="' + safeEscape(ctx, aid) + '" data-archive-name="' + safeEscape(ctx, fname) + '"' + (backupUiState.restoringId ? ' disabled' : '') + '>' +
                '<span class="material-symbols-outlined' + (isRestoring ? ' wb-spin' : '') + '" style="font-size:15px;">' + (isRestoring ? 'sync' : 'restore') + '</span>' +
                '<span>' + (isRestoring ? '恢复中…' : '回滚恢复') + '</span>' +
              '</button>' +
            '</div>'
          );
        }).join('');
      }

      function applyBackupsResponse(res, overwriteForm) {
        var d = res && typeof res === 'object' ? res : {};
        var cfg = (d.config && typeof d.config === 'object')
          ? d.config
          : ((d.policy && typeof d.policy === 'object')
              ? d.policy
              : ((d.schedule && typeof d.schedule === 'object') ? d.schedule : d));

        if (cfg.enabled !== undefined) backupUiState.enabled = Boolean(cfg.enabled);
        if (cfg.intervalHours !== undefined || cfg.interval !== undefined) {
          backupUiState.intervalHours = parseIntervalHoursVal(cfg.intervalHours !== undefined ? cfg.intervalHours : cfg.interval);
        }
        var retRaw = cfg.retentionCount !== undefined ? cfg.retentionCount
          : (cfg.maxBackups !== undefined ? cfg.maxBackups
            : (cfg.keepCount !== undefined ? cfg.keepCount : cfg.retention));
        if (retRaw !== undefined && Number(retRaw) > 0) {
          backupUiState.retentionCount = Number(retRaw);
        }

        var gh = (cfg.github && typeof cfg.github === 'object') ? cfg.github : {};
        var repoVal = gh.repo || cfg.githubRepo || '';
        if (gh.owner && repoVal && repoVal.indexOf('/') === -1) {
          repoVal = gh.owner + '/' + repoVal;
        }
        backupUiState.ghRepo = String(repoVal || '').trim();
        backupUiState.ghBranch = String(gh.branch || cfg.githubBranch || 'main').trim() || 'main';
        backupUiState.ghDir = String(gh.dir || gh.subDir || gh.path || cfg.githubDir || 'backups').trim() || 'backups';
        backupUiState.ghTokenMasked = Boolean(
          gh.hasToken || gh.tokenMasked || cfg.hasGithubToken ||
          (typeof gh.token === 'string' && gh.token.length > 0) ||
          (typeof cfg.githubToken === 'string' && cfg.githubToken.length > 0)
        );

        var rawList = Array.isArray(d.backups) ? d.backups
          : (Array.isArray(d.archives) ? d.archives
            : (Array.isArray(d.items) ? d.items
              : (Array.isArray(d.files) ? d.files
                : (Array.isArray(d.history) ? d.history : null))));
        if (rawList) {
          backupUiState.archives = rawList;
        }

        var srvSkillBytes = Number(
          (d.storage && (d.storage.skillsBytes || d.storage.skillBytes)) ||
          (d.skillStorage && d.skillStorage.totalBytes) ||
          d.skillsBytes || 0
        );
        if (srvSkillBytes > 0) {
          backupUiState.serverSkillBytes = srvSkillBytes;
          syncSkillOffloadIndicator(ctx.store.getState());
        }

        syncBackupFormControls(Boolean(overwriteForm));
      }

      function loadServerBackupsInfo(manual) {
        if (backupUiState.loading) return Promise.resolve();
        var srv = resolveBackupTargetServer();
        backupUiState.loading = true;
        var refIcon = container.querySelector('[data-role="bak-refresh-icon"]');
        if (refIcon) refIcon.classList.add('wb-spin');

        var p;
        if (ctx.adapter && typeof ctx.adapter.getBackupsInfo === 'function') {
          p = Promise.resolve().then(function () {
            return ctx.adapter.getBackupsInfo(srv);
          });
        } else {
          p = Promise.resolve({
            ok: true,
            config: fallbackBackupState.config,
            backups: fallbackBackupState.archives.slice()
          });
        }

        return p.then(function (res) {
          backupUiState.loading = false;
          backupUiState.loadedOnce = true;
          if (refIcon) refIcon.classList.remove('wb-spin');
          applyBackupsResponse(res, true);
          if (manual && ctx.ui && typeof ctx.ui.toast === 'function') {
            ctx.ui.toast('已刷新服务端备份配置与归档清单', 'info', 1800);
          }
        }).catch(function (err) {
          backupUiState.loading = false;
          backupUiState.loadedOnce = true;
          if (refIcon) refIcon.classList.remove('wb-spin');
          var msg = (err && err.message) ? err.message : '读取服务端备份信息失败';
          setBackupOpStatus(msg, 'err');
          renderBackupArchivesList();
          syncBackupFormControls(false);
          if (manual && ctx.ui && typeof ctx.ui.toast === 'function') {
            ctx.ui.toast(msg, 'error', 3600);
          }
        });
      }

      function ensureBackupsInfoLoaded(force) {
        if (force || !backupUiState.loadedOnce) {
          loadServerBackupsInfo(false);
        }
      }

      function collectBackupConfigPayload() {
        var ivSel = container.querySelector('[data-role="bak-interval"]');
        var retSel = container.querySelector('[data-role="bak-retention"]');
        var repoInp = container.querySelector('[data-role="bak-gh-repo"]');
        var branchInp = container.querySelector('[data-role="bak-gh-branch"]');
        var dirInp = container.querySelector('[data-role="bak-gh-dir"]');
        var tokInp = container.querySelector('[data-role="bak-gh-token"]');

        var intervalHours = ivSel ? (Number(ivSel.value) || 24) : backupUiState.intervalHours;
        var retentionCount = retSel ? (Number(retSel.value) || 7) : backupUiState.retentionCount;
        var ghRepo = repoInp ? repoInp.value.trim() : '';
        var ghBranch = (branchInp ? branchInp.value.trim() : '') || 'main';
        var ghDir = (dirInp ? dirInp.value.trim() : '') || 'backups';
        var ghTokenRaw = tokInp ? tokInp.value.trim() : '';
        var resolvedToken = (ghTokenRaw && ctx.store && typeof ctx.store.resolveVaultReferences === 'function')
          ? ctx.store.resolveVaultReferences(ghTokenRaw)
          : ghTokenRaw;

        backupUiState.intervalHours = intervalHours;
        backupUiState.retentionCount = retentionCount;
        backupUiState.ghRepo = ghRepo;
        backupUiState.ghBranch = ghBranch;
        backupUiState.ghDir = ghDir;

        var ghObj = {
          enabled: Boolean(ghRepo),
          repo: ghRepo,
          branch: ghBranch,
          dir: ghDir,
          subDir: ghDir,
          path: ghDir
        };
        if (resolvedToken) {
          ghObj.token = resolvedToken;
          ghObj.tokenRef = ghTokenRaw;
        }

        var payload = {
          enabled: Boolean(backupUiState.enabled),
          intervalHours: intervalHours,
          retentionCount: retentionCount,
          maxBackups: retentionCount,
          keepCount: retentionCount,
          github: ghObj,
          githubRepo: ghRepo,
          githubBranch: ghBranch,
          githubDir: ghDir
        };
        if (resolvedToken) {
          payload.githubToken = resolvedToken;
        }
        return payload;
      }

      function handleSaveBackupConfig() {
        if (backupUiState.saving) return;
        var payload = collectBackupConfigPayload();
        if (payload.githubRepo && !/^[^/\s]+\/[^/\s]+$/.test(payload.githubRepo)) {
          setBackupOpStatus('私有 GitHub 仓库格式须为 owner/repo，例如 octocat/agent-nexus-backups', 'err');
          return;
        }

        var srv = resolveBackupTargetServer();
        var saveBtn = container.querySelector('[data-role="bak-save-btn"]');
        backupUiState.saving = true;
        if (saveBtn) saveBtn.disabled = true;
        setBackupOpStatus('正在保存服务端定时备份策略…', '');

        var savePromise;
        if (ctx.adapter && typeof ctx.adapter.saveBackupConfig === 'function') {
          savePromise = Promise.resolve().then(function () {
            return ctx.adapter.saveBackupConfig(srv, payload);
          });
        } else {
          fallbackBackupState.config = {
            enabled: payload.enabled,
            intervalHours: payload.intervalHours,
            retentionCount: payload.retentionCount,
            github: {
              repo: payload.githubRepo,
              branch: payload.githubBranch,
              dir: payload.githubDir,
              hasToken: Boolean(payload.githubToken || backupUiState.ghTokenMasked)
            }
          };
          savePromise = Promise.resolve({ ok: true, config: fallbackBackupState.config });
        }

        savePromise.then(function (res) {
          backupUiState.saving = false;
          if (saveBtn) saveBtn.disabled = false;
          if (payload.githubToken) backupUiState.ghTokenMasked = true;
          applyBackupsResponse(res, true);
          setBackupOpStatus('定时备份策略已保存并同步至服务端', 'ok');
          if (ctx.ui && typeof ctx.ui.toast === 'function') {
            ctx.ui.toast('已保存服务端核心资产备份策略', 'success');
          }
        }).catch(function (err) {
          backupUiState.saving = false;
          if (saveBtn) saveBtn.disabled = false;
          var msg = (err && err.message) ? err.message : '保存备份策略失败';
          setBackupOpStatus(msg, 'err');
          if (ctx.ui && typeof ctx.ui.toast === 'function') {
            ctx.ui.toast(msg, 'error', 3800);
          }
        });
      }

      function handleRunBackupNow() {
        if (backupUiState.runningNow) return;
        var srv = resolveBackupTargetServer();
        var runBtn = container.querySelector('[data-role="bak-run-btn"]');
        backupUiState.runningNow = true;
        if (runBtn) runBtn.disabled = true;
        setBackupOpStatus('正在创建服务端核心资产快照归档…', '');

        var runPromise;
        if (ctx.adapter && typeof ctx.adapter.runBackupNow === 'function') {
          runPromise = Promise.resolve().then(function () {
            return ctx.adapter.runBackupNow(srv);
          });
        } else {
          var now = new Date();
          var tsPart = formatDateStamp() + '-' +
            String(now.getHours()).padStart(2, '0') +
            String(now.getMinutes()).padStart(2, '0') +
            String(now.getSeconds()).padStart(2, '0');
          var newArc = {
            id: 'backup-' + tsPart + '.tar.gz',
            filename: 'backup-' + tsPart + '.tar.gz',
            sizeBytes: Math.max(4096, estimateStorageKb(ctx.store.getState()) * 1024),
            createdAt: now.toISOString(),
            sha256: '9f2a8c1d4b0e7e5a3c91f08b'
          };
          fallbackBackupState.archives.unshift(newArc);
          fallbackBackupState.archives = fallbackBackupState.archives.slice(0, backupUiState.retentionCount || 7);
          runPromise = Promise.resolve({ ok: true, backup: newArc, backups: fallbackBackupState.archives.slice() });
        }

        runPromise.then(function (res) {
          backupUiState.runningNow = false;
          if (runBtn) runBtn.disabled = false;
          var createdName = (res && ((res.backup && (res.backup.filename || res.backup.name)) || res.filename)) || '';
          setBackupOpStatus('服务端快照已创建完成' + (createdName ? ('：' + createdName) : ''), 'ok');
          if (ctx.ui && typeof ctx.ui.toast === 'function') {
            ctx.ui.toast('已创建服务端核心资产快照' + (createdName ? ('：' + createdName) : ''), 'success');
          }
          if (res && (Array.isArray(res.backups) || Array.isArray(res.archives))) {
            applyBackupsResponse(res, false);
          } else {
            loadServerBackupsInfo(false);
          }
        }).catch(function (err) {
          backupUiState.runningNow = false;
          if (runBtn) runBtn.disabled = false;
          var msg = (err && err.message) ? err.message : '创建服务端快照失败';
          setBackupOpStatus(msg, 'err');
          if (ctx.ui && typeof ctx.ui.toast === 'function') {
            ctx.ui.toast(msg, 'error', 3800);
          }
        });
      }

      function handleRestoreServerBackup(archiveId, archiveName) {
        if (backupUiState.restoringId) return;
        var confirmPromise = (ctx.ui && typeof ctx.ui.confirm === 'function')
          ? ctx.ui.confirm({
              title: '确认回滚恢复服务端快照？',
              subtitle: archiveName,
              message: '即将使用归档「' + archiveName + '」覆盖并恢复服务端核心工作台状态、密钥保险库、客户端受限令牌、技能资产与配置库。确认立即执行回滚恢复吗？',
              confirmText: '确认回滚恢复',
              cancelText: '取消',
              danger: true
            })
          : Promise.resolve(window.confirm('确认回滚恢复服务端快照 ' + archiveName + ' 吗？'));

        confirmPromise.then(function (ok) {
          if (!ok) return;
          var srv = resolveBackupTargetServer();
          backupUiState.restoringId = archiveId;
          renderBackupArchivesList();
          setBackupOpStatus('正在从归档 ' + archiveName + ' 回滚恢复服务端状态…', '');

          var restorePromise;
          if (ctx.adapter && typeof ctx.adapter.restoreBackup === 'function') {
            restorePromise = Promise.resolve().then(function () {
              return ctx.adapter.restoreBackup(srv, archiveId);
            });
          } else {
            restorePromise = Promise.resolve({ ok: true, restored: archiveName });
          }

          restorePromise.then(function () {
            var hydratePromise = (ctx.store && typeof ctx.store.hydrateFromServer === 'function')
              ? ctx.store.hydrateFromServer().catch(function () { return null; })
              : Promise.resolve(null);
            return hydratePromise.then(function () {
              backupUiState.restoringId = '';
              renderBackupArchivesList();
              syncServerPersistenceUI();
              syncDomWithState(ctx.store.getState());
              setBackupOpStatus('已成功从快照 ' + archiveName + ' 回滚恢复并重新加载工作台状态', 'ok');
              if (ctx.ui && typeof ctx.ui.toast === 'function') {
                ctx.ui.toast('已成功回滚恢复服务端快照：' + archiveName, 'success', 3800);
              }
              loadServerBackupsInfo(false);
            });
          }).catch(function (err) {
            backupUiState.restoringId = '';
            renderBackupArchivesList();
            var msg = (err && err.message) ? err.message : '回滚恢复服务端快照失败';
            setBackupOpStatus(msg, 'err');
            if (ctx.ui && typeof ctx.ui.toast === 'function') {
              ctx.ui.toast(msg, 'error', 4200);
            }
          });
        });
      }

      function onContainerChange(ev) {
        var el = ev.target;
        if (!el) return;

        if (el.matches('[data-role="export-mask-secrets"]')) {
          exportMaskSecrets = Boolean(el.checked);
          return;
        }

        if (el.matches('[data-setting-select]')) {
          var selKey = el.getAttribute('data-setting-select');
          var val = el.value;
          if (selKey === 'autoLockMinutes') {
            val = Number(val) || 0;
          }
          var patch = {};
          patch[selKey] = val;
          ctx.store.updateSettings(patch);
          return;
        }

        if (el.matches('[data-setting-input]')) {
          var inKey = el.getAttribute('data-setting-input');
          if (debounceTimers[inKey]) {
            clearTimeout(debounceTimers[inKey]);
            delete debounceTimers[inKey];
          }
          commitInputElement(el);
          return;
        }

        if (el.matches('[data-role="accent-hex-input"]')) {
          var valid = normalizeHex(el.value);
          if (valid) {
            ctx.store.updateSettings({ accentColor: valid });
          } else {
            el.value = normalizeSettings(ctx.store.getState().settings).accentColor;
            if (ctx.ui && typeof ctx.ui.toast === 'function') {
              ctx.ui.toast('请输入有效的 6 位十六进制颜色，例如 #22D3EE', 'warning');
            }
          }
        }
      }

      function onContainerInput(ev) {
        var el = ev.target;
        if (!el) return;

        if (el.matches('[data-role="accent-color-picker"]')) {
          var picked = normalizeHex(el.value);
          if (picked) {
            ctx.store.updateSettings({ accentColor: picked });
          }
          return;
        }

        if (el.matches('[data-role="accent-hex-input"]')) {
          var typed = normalizeHex(el.value);
          if (typed) {
            ctx.store.updateSettings({ accentColor: typed });
          }
          return;
        }

        if (el.matches('[data-setting-input]')) {
          var key = el.getAttribute('data-setting-input');
          if (key === 'ignorePatterns') {
            var countBadge = container.querySelector('[data-role="ignore-count"]');
            if (countBadge) countBadge.textContent = countIgnorePatterns(el.value) + ' 条规则';
          }
          if (debounceTimers[key]) clearTimeout(debounceTimers[key]);
          debounceTimers[key] = setTimeout(function () {
            delete debounceTimers[key];
            commitInputElement(el);
          }, 350);
        }
      }

      container.addEventListener('click', onContainerClick);
      container.addEventListener('change', onContainerChange);
      container.addEventListener('input', onContainerInput);

      // Scroll-spy for left category rail (active only when all sections are expanded)
      if (typeof window.IntersectionObserver === 'function') {
        var scrollRoot = findScrollParent(container);
        observer = new IntersectionObserver(
          function (entries) {
            if (!showAllSections || Date.now() < scrollLockUntil) return;
            var best = null;
            for (var i = 0; i < entries.length; i++) {
              if (entries[i].isIntersecting) {
                if (!best || entries[i].intersectionRatio > best.intersectionRatio) {
                  best = entries[i];
                }
              }
            }
            if (best && best.target) {
              var sec = best.target.getAttribute('data-section');
              if (sec && sec !== activeCategory) {
                activeCategory = sec;
                var btns = container.querySelectorAll('.st-cat-btn');
                for (var j = 0; j < btns.length; j++) {
                  btns[j].classList.toggle('is-active', btns[j].getAttribute('data-cat') === sec);
                }
                if (sec === 'cloud') {
                  ensureBackupsInfoLoaded(false);
                }
              }
            }
          },
          {
            root: scrollRoot,
            rootMargin: '-12% 0px -65% 0px',
            threshold: [0.05, 0.25, 0.6]
          }
        );
        var secEls = container.querySelectorAll('.st-section');
        for (var sIdx = 0; sIdx < secEls.length; sIdx++) {
          observer.observe(secEls[sIdx]);
        }
      }

      var controller = {
        syncDomWithState: syncDomWithState,
        flushPendingInputs: flushPendingInputs,
        getExportMaskSecrets: function () { return exportMaskSecrets; }
      };
      activeController = controller;
      container._settingsController = controller;

      function syncAuthInfoUI() {
        var authApi = window.MCPRelay && window.MCPRelay.auth;
        if (!authApi || typeof authApi.getAccountInfo !== 'function') return;
        var info = authApi.getAccountInfo();
        var badgeEl = container.querySelector('[data-role="auth-user-badge"]');
        if (badgeEl) {
          badgeEl.textContent = info.username ? ('当前：' + info.username) : '已解锁';
        }
        var descEl = container.querySelector('[data-role="auth-meta-desc"]');
        if (descEl) {
          var modeLabel = info.mode === 'preview' ? '本地离线预览' : '同源服务端 PBKDF2-SHA256 认证';
          descEl.textContent = '当前认证方式：' + modeLabel + ' · 服务端零明文密码存储';
        }
      }

      var pwForm = container.querySelector('#st-server-password-form');
      if (pwForm) {
        pwForm.addEventListener('submit', function (ev) {
          ev.preventDefault();
          var authApi = window.MCPRelay && window.MCPRelay.auth;
          var statusEl = container.querySelector('[data-role="server-pw-status"]');
          var submitBtn = container.querySelector('[data-role="server-pw-submit"]');
          if (!authApi || typeof authApi.changeServerPassword !== 'function') return;

          var fd = new FormData(pwForm);
          var rawUsername = String(fd.get('newUsername') || '');
          var newUsername = rawUsername.trim();
          var currentPassword = String(fd.get('currentPassword') || '');
          var newPassword = String(fd.get('newPassword') || '');
          var confirmPassword = String(fd.get('confirmPassword') || '');

          if ((rawUsername.length > 0 || newUsername.length > 0) && newUsername.length < 2) {
            if (statusEl) {
              statusEl.style.display = 'block';
              statusEl.className = 'st-import-status is-err';
              statusEl.textContent = '管理员用户名去除首尾空格后至少需要 2 个字符';
            }
            return;
          }
          if (!currentPassword) {
            if (statusEl) {
              statusEl.style.display = 'block';
              statusEl.className = 'st-import-status is-err';
              statusEl.textContent = '请输入当前登录密码';
            }
            return;
          }
          if (newPassword.length < 6) {
            if (statusEl) {
              statusEl.style.display = 'block';
              statusEl.className = 'st-import-status is-err';
              statusEl.textContent = '新登录密码长度至少需要 6 位';
            }
            return;
          }
          if (newPassword !== confirmPassword) {
            if (statusEl) {
              statusEl.style.display = 'block';
              statusEl.className = 'st-import-status is-err';
              statusEl.textContent = '两次输入的新登录密码不一致';
            }
            return;
          }

          if (submitBtn) submitBtn.disabled = true;
          if (statusEl) {
            statusEl.style.display = 'block';
            statusEl.className = 'st-import-status';
            statusEl.textContent = '正在向服务端提交密码更新请求…';
          }

          authApi.changeServerPassword(currentPassword, newPassword, newUsername).then(function (res) {
            if (submitBtn) submitBtn.disabled = false;
            var curInp = container.querySelector('#st-srv-pw-cur');
            var newInp = container.querySelector('#st-srv-pw-new');
            var cfmInp = container.querySelector('#st-srv-pw-confirm');
            if (curInp) curInp.value = '';
            if (newInp) newInp.value = '';
            if (cfmInp) cfmInp.value = '';
            if (statusEl) {
              statusEl.style.display = 'block';
              statusEl.className = 'st-import-status is-ok';
              statusEl.textContent = '服务端管理员凭据已更新（当前用户名：' + ((res && res.username) || newUsername || 'admin') + '）';
            }
            syncAuthInfoUI();
            if (ctx.ui && typeof ctx.ui.toast === 'function') {
              ctx.ui.toast('服务端登录密码已成功修改', 'success');
            }
          }).catch(function (err) {
            if (submitBtn) submitBtn.disabled = false;
            var errMsg = (err && err.message) || '修改服务端登录密码失败';
            if (statusEl) {
              statusEl.style.display = 'block';
              statusEl.className = 'st-import-status is-err';
              statusEl.textContent = errMsg;
            }
            if (ctx.ui && typeof ctx.ui.toast === 'function') {
              ctx.ui.toast(errMsg, 'error', 4200);
            }
          });
        });
      }

      function onSyncStatusEvent() {
        syncServerPersistenceUI();
      }
      window.addEventListener('mcprelay:syncstatus', onSyncStatusEvent);

      applyViewMode();
      syncServerPersistenceUI();
      syncAuthInfoUI();
      if (activeCategory === 'cloud' || showAllSections) {
        ensureBackupsInfoLoaded(false);
      }

      return function cleanup() {
        window.removeEventListener('mcprelay:syncstatus', onSyncStatusEvent);
        container.removeEventListener('click', onContainerClick);
        container.removeEventListener('change', onContainerChange);
        container.removeEventListener('input', onContainerInput);
        if (observer) {
          observer.disconnect();
          observer = null;
        }
        if (flashTimer) {
          clearTimeout(flashTimer);
          flashTimer = null;
        }
        var tKeys = Object.keys(debounceTimers);
        for (var i = 0; i < tKeys.length; i++) {
          clearTimeout(debounceTimers[tKeys[i]]);
        }
        if (activeController === controller) {
          activeController = null;
        }
        delete container._settingsController;
      };
    },

    onStateChange: function (state, container, nextCtx) {
      if (container && container._settingsController) {
        container._settingsController.syncDomWithState(state, nextCtx);
      }
    }
  });
})();
