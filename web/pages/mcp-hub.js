(function () {
  'use strict';

  if (!window.MCPRelay || typeof window.MCPRelay.registerPage !== 'function') {
    console.error('[mcp-hub] window.MCPRelay.registerPage is not available.');
    return;
  }

  /* =========================================================================
   * 1. Constants, Sample Local MCP Package & Presets
   * ========================================================================= */

  var SAMPLE_ECHO_PACKAGE_JSON = JSON.stringify(
    {
      name: 'echo-tools-mcp',
      version: '1.0.0',
      description: '零依赖本地示例 MCP 服务（支持 echo、远端时间与文本统计，可直接用于 Live Agent 实测）',
      main: 'index.js',
      type: 'commonjs',
      scripts: {
        start: 'node index.js'
      }
    },
    null,
    2
  );

  var SAMPLE_ECHO_INDEX_JS = [
    "'use strict';",
    "const readline = require('readline');",
    "const crypto = require('crypto');",
    "const os = require('os');",
    '',
    'const SERVER_INFO = { name: "echo-tools-mcp", version: "1.0.0" };',
    'const TOOLS = [',
    '  {',
    '    name: "echo",',
    '    description: "回显输入文本并附带远端节点时间戳，可用于验证 stdio->HTTP 桥接链路",',
    '    inputSchema: {',
    '      type: "object",',
    '      properties: {',
    '        message: { type: "string", description: "要回显的消息内容" },',
    '        uppercase: { type: "boolean", description: "是否转换为大写", default: false }',
    '      },',
    '      required: ["message"]',
    '    }',
    '  },',
    '  {',
    '    name: "server_time",',
    '    description: "获取远端宿主节点的当前系统时间、主机名与运行环境信息",',
    '    inputSchema: {',
    '      type: "object",',
    '      properties: {',
    '        format: { type: "string", enum: ["iso", "unix", "locale"], default: "iso" }',
    '      }',
    '    }',
    '  },',
    '  {',
    '    name: "text_stats",',
    '    description: "统计文本字符数、词数、行数并计算 SHA-256 摘要",',
    '    inputSchema: {',
    '      type: "object",',
    '      properties: {',
    '        text: { type: "string", description: "待分析的文本内容" }',
    '      },',
    '      required: ["text"]',
    '    }',
    '  }',
    '];',
    '',
    'const RESOURCES = [',
    '  {',
    '    uri: "echo://runtime-info",',
    '    name: "Remote Host Runtime Info",',
    '    mimeType: "application/json",',
    '    description: "当前 MCP 运行所在主机的 Node.js 与 OS 概要信息"',
    '  }',
    '];',
    '',
    'const PROMPTS = [',
    '  {',
    '    name: "verify_relay_link",',
    '    description: "生成验证远端智枢台链路连通性的诊断提示词",',
    '    arguments: [{ name: "target", description: "目标节点名称", required: false }]',
    '  }',
    '];',
    '',
    'function send(msg) {',
    '  process.stdout.write(JSON.stringify(msg) + "\\n");',
    '}',
    '',
    'function handleRequest(req) {',
    '  if (!req || typeof req !== "object") return;',
    '  const id = req.id;',
    '  const method = req.method;',
    '  const params = req.params || {};',
    '  if (method === "notifications/initialized" || id === undefined || id === null) return;',
    '',
    '  try {',
    '    if (method === "initialize") {',
    '      return send({',
    '        jsonrpc: "2.0",',
    '        id,',
    '        result: {',
    '          protocolVersion: params.protocolVersion || "2024-11-05",',
    '          capabilities: { tools: {}, resources: {}, prompts: {} },',
    '          serverInfo: SERVER_INFO',
    '        }',
    '      });',
    '    }',
    '    if (method === "ping") {',
    '      return send({ jsonrpc: "2.0", id, result: {} });',
    '    }',
    '    if (method === "tools/list") {',
    '      return send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });',
    '    }',
    '    if (method === "resources/list") {',
    '      return send({ jsonrpc: "2.0", id, result: { resources: RESOURCES } });',
    '    }',
    '    if (method === "resources/read") {',
    '      const info = {',
    '        hostname: os.hostname(),',
    '        platform: process.platform,',
    '        arch: process.arch,',
    '        nodeVersion: process.version,',
    '        pid: process.pid,',
    '        uptimeSec: Math.round(process.uptime())',
    '      };',
    '      return send({',
    '        jsonrpc: "2.0",',
    '        id,',
    '        result: {',
    '          contents: [{ uri: params.uri || "echo://runtime-info", mimeType: "application/json", text: JSON.stringify(info, null, 2) }]',
    '        }',
    '      });',
    '    }',
    '    if (method === "prompts/list") {',
    '      return send({ jsonrpc: "2.0", id, result: { prompts: PROMPTS } });',
    '    }',
    '    if (method === "prompts/get") {',
    '      const target = (params.arguments && params.arguments.target) || os.hostname();',
    '      return send({',
    '        jsonrpc: "2.0",',
    '        id,',
    '        result: {',
    '          description: "Relay verification prompt",',
    '          messages: [{ role: "user", content: { type: "text", text: "请调用 echo 与 server_time 工具验证节点 " + target + " 的 MCP 网关状态。" } }]',
    '        }',
    '      });',
    '    }',
    '    if (method === "tools/call") {',
    '      const name = params.name;',
    '      const args = params.arguments || {};',
    '      if (name === "echo") {',
    '        const raw = String(args.message == null ? "" : args.message);',
    '        const text = args.uppercase ? raw.toUpperCase() : raw;',
    '        const payload = { echoed: text, host: os.hostname(), timestamp: new Date().toISOString() };',
    '        return send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] } });',
    '      }',
    '      if (name === "server_time") {',
    '        const now = new Date();',
    '        const fmt = args.format || "iso";',
    '        const formatted = fmt === "unix" ? String(Math.floor(now.getTime() / 1000)) : (fmt === "locale" ? now.toLocaleString() : now.toISOString());',
    '        const payload = { time: formatted, format: fmt, hostname: os.hostname(), node: process.version, uptimeSec: Math.round(process.uptime()) };',
    '        return send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] } });',
    '      }',
    '      if (name === "text_stats") {',
    '        const input = String(args.text == null ? "" : args.text);',
    '        const words = input.trim() ? input.trim().split(/\\s+/).length : 0;',
    '        const lines = input ? input.split(/\\r?\\n/).length : 0;',
    '        const sha256 = crypto.createHash("sha256").update(input, "utf8").digest("hex");',
    '        const payload = { chars: input.length, bytes: Buffer.byteLength(input, "utf8"), words, lines, sha256 };',
    '        return send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] } });',
    '      }',
    '      return send({ jsonrpc: "2.0", id, error: { code: -32601, message: "Unknown tool: " + name } });',
    '    }',
    '    return send({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found: " + method } });',
    '  } catch (err) {',
    '    return send({ jsonrpc: "2.0", id, error: { code: -32603, message: err && err.message ? err.message : String(err) } });',
    '  }',
    '}',
    '',
    'const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });',
    'rl.on("line", (line) => {',
    '  const trimmed = line.trim();',
    '  if (!trimmed) return;',
    '  try { handleRequest(JSON.parse(trimmed)); } catch (_) {}',
    '});',
    'process.stderr.write("[echo-tools-mcp] stdio MCP server ready\\n");'
  ].join('\n');

  var SAMPLE_MCP_JSON = JSON.stringify(
    {
      mcpServers: {
        filesystem: {
          command: 'npx',
          args: ['-y', '@modelcontextprotocol/server-filesystem', '/data/workspace'],
          env: {
            NODE_ENV: 'production',
            LOG_LEVEL: 'info'
          }
        },
        memory: {
          command: 'npx',
          args: ['-y', '@modelcontextprotocol/server-memory'],
          env: {
            MEMORY_FILE_PATH: '/opt/mcp-relay/data/memory.json'
          }
        }
      }
    },
    null,
    2
  );

  var PACKAGE_PRESETS = [
    { kind: 'npx', spec: '@modelcontextprotocol/server-everything', extra: '', label: 'everything (npx)' },
    { kind: 'npx', spec: '@modelcontextprotocol/server-memory', extra: '', label: 'memory (npx)' },
    { kind: 'uvx', spec: 'mcp-server-fetch', extra: '', label: 'fetch (uvx)' },
    { kind: 'uvx', spec: 'mcp-server-git', extra: '--repository /data/repo', label: 'git (uvx)' },
    { kind: 'git', spec: 'https://github.com/modelcontextprotocol/servers.git', extra: '', label: 'Git 示例仓库' }
  ];

  var DEFAULT_PIPELINE_STEPS = [
    { id: 'validate', num: 1, label: '1. 打包校验', defaultDetail: '等待校验本地包完整性与启动入口' },
    { id: 'transfer', num: 2, label: '2. Agent 传输', defaultDetail: '通过安全网关向目标节点推送代码包' },
    { id: 'install', num: 3, label: '3. 依赖安装', defaultDetail: '在远端工作目录执行运行时依赖安装' },
    { id: 'bridge', num: 4, label: '4. 协议桥接与守护', defaultDetail: '注册守护进程并暴露统一 HTTP / SSE 网关' },
    { id: 'handshake', num: 5, label: '5. MCP 握手通过', defaultDetail: '执行 initialize 与 tools/list 能力探测' }
  ];

  var CLIENT_CONFIG_META = [
    { id: 'antigravity', label: 'Antigravity', pathHint: '~/.gemini/antigravity/mcp_config.json' },
    { id: 'claude', label: 'Claude Desktop', pathHint: '~/Library/Application Support/Claude/claude_desktop_config.json' },
    { id: 'cursor', label: 'Cursor', pathHint: '.cursor/mcp.json' },
    { id: 't3-code', label: 'T3 Code', pathHint: '~/.t3/mcp_servers.json' }
  ];

  var BINARY_EXTENSIONS = /\.(zip|gz|tgz|tar|7z|rar|png|jpe?g|gif|webp|ico|pdf|wasm|node|so|dll|dylib|exe|bin|woff2?|ttf|eot|mp3|mp4|sqlite3?|db)$/i;

  /* =========================================================================
   * 2. Persistent Local Page State (Preserved across Store Re-renders)
   * ========================================================================= */

  var envRowSeq = 1;

  function createFreshSteps() {
    return DEFAULT_PIPELINE_STEPS.map(function (s) {
      return {
        id: s.id,
        num: s.num,
        label: s.label,
        status: 'idle', // 'idle' | 'pending' | 'running' | 'done' | 'error'
        progress: 0,
        durationMs: null,
        detail: s.defaultDetail
      };
    });
  }

  function createInitialDraft(settings) {
    var s = settings || {};
    return {
      activeTab: 'files', // 'files' | 'mcp-json' | 'package'
      sourceType: 'files', // 'files' | 'archive' | 'mcp-json' | 'package'
      sourceLabel: '',
      files: [], // { path, content, encoding, size }
      skippedCount: 0,
      archiveName: '',
      archiveBase64: '',
      archiveFile: null,
      remoteArchivePath: '',
      archiveSize: 0,
      sshUploading: false,
      sshUploadProgress: 0,
      sshUploadText: '',
      detectedRuntime: '',
      detectedSummary: '',
      fileListExpanded: false,
      mcpJsonRaw: '',
      mcpJsonEntries: [],
      mcpJsonSelectedKey: '',
      mcpJsonError: '',
      pkgKind: 'npx', // 'npx' | 'uvx' | 'git'
      pkgSpec: '',
      pkgExtraArgs: '',
      pkgGitBranch: '',
      name: '',
      slug: '',
      slugTouched: false,
      version: '1.0.0',
      description: '',
      selectedServerIds: [],
      serversInitialized: false,
      transport: s.defaultTransport || 'stdio',
      bridgeMode: s.defaultBridgeMode || 'auto-http',
      upstreamPort: 3001,
      command: '',
      argsText: '',
      installCmd: '',
      envRows: [], // { id, key, value, masked }
      autoRestart: true,
      advancedOpen: false
    };
  }

  var pageState = {
    workspaceTab: 'runtime', // 'runtime' | 'deploy'
    draft: null,
    pipeline: {
      status: 'idle', // 'idle' | 'running' | 'success' | 'error'
      steps: createFreshSteps(),
      batch: [],
      currentServerName: '',
      lastDeployedMcpId: null,
      lastDeployedName: '',
      lastTotalMs: 0,
      errorMessage: ''
    },
    filters: {
      search: '',
      serverId: 'all',
      status: 'all',
      viewMode: 'cards'
    },
    syncing: false,
    autoRefresh: true,
    autoRefreshSec: 5,
    autoRefreshTimer: null,
    sshPollTimer: null,
    isPointerDown: false,
    pendingSilentRefresh: false,
    lastAutoSyncAt: '',
    busyMcps: {},
    gatewayGroupsCache: {},
    activeDrawer: null,
    lastServerSelectSig: '',
    lastServersSig: '',
    lastActiveServerId: '',
    mountedContainer: null,
    mountedCtx: null
  };

  /* =========================================================================
   * 3. Scoped Styles (Stitch v2 Minimalist Dark Workbench Aesthetic)
   * ========================================================================= */

  function injectStyles() {
    if (document.getElementById('page-mcp-hub-styles')) return;
    var style = document.createElement('style');
    style.id = 'page-mcp-hub-styles';
    style.textContent = [
      '.mh-root { display: flex; flex-direction: column; gap: 28px; }',
      '.mh-root .material-symbols-outlined { font-size: 18px; line-height: 1; vertical-align: middle; user-select: none; }',
      '.mh-mono { font-family: var(--font-mono, "JetBrains Mono", monospace); font-variant-numeric: tabular-nums; }',
      '.mh-pane { display: flex; flex-direction: column; gap: 28px; }',
      '.mh-pane.is-hidden { display: none; }',

      /* Top-Level Workspace Segmented Switcher Bar */
      '.mh-workspace-bar { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }',
      '.mh-ws-tabs { display: inline-flex; align-items: center; background: var(--bg-inset); border: 1px solid var(--border-default); border-radius: 10px; padding: 4px; gap: 4px; }',
      '.mh-ws-tab { appearance: none; border: 1px solid transparent; background: transparent; color: var(--text-secondary); font-family: var(--font-body); font-size: 13px; font-weight: 500; padding: 7px 18px; border-radius: 7px; cursor: pointer; transition: background 150ms ease, color 150ms ease, border-color 150ms ease; white-space: nowrap; line-height: 1.25; }',
      '.mh-ws-tab:hover { color: var(--text-primary); }',
      '.mh-ws-tab.is-active { background: var(--bg-elevated); color: var(--text-primary); border-color: var(--border-default); }',
      '.mh-ws-status { display: inline-flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--text-secondary); white-space: nowrap; letter-spacing: -0.005em; }',
      '.mh-ws-dot { width: 7px; height: 7px; border-radius: 9999px; display: inline-block; flex-shrink: 0; }',
      '.mh-ws-dot.is-emerald { background: var(--emerald); }',
      '.mh-ws-dot.is-amber { background: var(--amber); }',
      '.mh-ws-dot.is-cyan { background: var(--accent); }',
      '.mh-ws-dot.is-muted { background: var(--text-muted); }',
      '.mh-ws-dot.is-empty { background: transparent; border: 1.5px solid var(--text-muted); width: 8px; height: 8px; }',

      /* Airy Borderless 4-Metric Summary Strip */
      '.mh-metric-strip { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); border-top: 1px solid var(--border-subtle); border-bottom: 1px solid var(--border-subtle); padding: 20px 0; }',
      '.mh-metric-item { display: flex; flex-direction: column; gap: 8px; padding: 2px 24px; min-width: 0; }',
      '.mh-metric-item:first-child { padding-left: 0; }',
      '.mh-metric-item:not(:first-child) { border-left: 1px solid var(--border-subtle); }',
      '.mh-metric-label { font-size: 12px; font-weight: 400; color: var(--text-muted); line-height: 1.3; }',
      '.mh-metric-value { font-family: var(--font-display); font-variant-numeric: tabular-nums; font-size: 26px; font-weight: 600; line-height: 1.15; letter-spacing: -0.025em; color: var(--text-primary); }',
      '.mh-metric-unit { font-size: 19px; font-weight: 500; color: var(--text-secondary); margin-left: 1px; }',
      '@media (max-width: 900px) { .mh-metric-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); padding: 12px 0; } .mh-metric-item { padding: 14px 20px; } .mh-metric-item:nth-child(odd) { padding-left: 0; border-left: none; } .mh-metric-item:nth-child(n+3) { border-top: 1px solid var(--border-subtle); } }',
      '@media (max-width: 520px) { .mh-metric-strip { grid-template-columns: minmax(0, 1fr); } .mh-metric-item { padding: 12px 0; border-left: none !important; } .mh-metric-item:not(:first-child) { border-top: 1px solid var(--border-subtle); } }',

      /* Deploy Workspace 2-Column Split */
      '.mh-deploy-split { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(300px, 0.7fr); gap: 28px; align-items: start; }',
      '@media (max-width: 1080px) { .mh-deploy-split { grid-template-columns: minmax(0, 1fr); } }',
      '.mh-panel { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 28px; display: flex; flex-direction: column; gap: 20px; min-width: 0; }',
      '.mh-panel-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }',
      '.mh-panel-title { display: inline-flex; align-items: center; gap: 8px; font-family: var(--font-display); font-size: 15px; font-weight: 600; color: var(--text-primary); letter-spacing: -0.015em; margin: 0; }',
      '.mh-panel-title .material-symbols-outlined { color: var(--text-secondary); font-size: 18px; }',
      '.mh-section-title { font-family: var(--font-display); font-size: 15px; font-weight: 600; color: var(--text-primary); letter-spacing: -0.015em; margin: 0; }',

      /* Highlight flash when focusing upload panel */
      '@keyframes mhPulseOutline { 0% { box-shadow: 0 0 0 0 var(--accent-soft); border-color: var(--accent); } 50% { box-shadow: 0 0 0 3px var(--accent-soft); border-color: var(--accent); } 100% { box-shadow: none; border-color: var(--border-default); } }',
      '.mh-highlight-pulse { animation: mhPulseOutline 1.1s ease 1; }',

      /* Segmented Controls */
      '.mh-seg { display: inline-flex; align-items: center; background: var(--bg-inset); border: 1px solid var(--border-default); border-radius: 8px; padding: 3px; gap: 3px; }',
      '.mh-seg-btn { appearance: none; border: 1px solid transparent; background: transparent; color: var(--text-secondary); font-family: var(--font-body); font-size: 12.5px; font-weight: 500; padding: 6px 12px; border-radius: 6px; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; transition: background 150ms ease, color 150ms ease, border-color 150ms ease; white-space: nowrap; }',
      '.mh-seg-btn:hover { color: var(--text-primary); }',
      '.mh-seg-btn.is-active { background: var(--bg-elevated); color: var(--text-primary); border-color: var(--border-default); }',
      'html[data-theme="light"] .mh-ws-tab.is-active, html[data-theme="light"] .mh-seg-btn.is-active { background: var(--bg-card); box-shadow: 0 1px 2px rgba(15,23,42,0.06); }',

      /* Dropzone */
      '.mh-dropzone { border: 1px dashed var(--border-strong); background: var(--bg-inset); border-radius: 10px; padding: 22px 20px; transition: border-color 150ms ease, background 150ms ease; }',
      '.mh-dropzone:hover { border-color: var(--border-accent); }',
      '.mh-dropzone.is-dragover { border-color: var(--accent); background: var(--accent-soft); }',
      '.mh-dropzone-top { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }',
      '.mh-dropzone-info { display: flex; align-items: center; gap: 14px; min-width: min(100%, 360px); flex: 1 1 360px; }',
      '.mh-dropzone-icon { width: 44px; height: 44px; border-radius: 10px; background: var(--bg-elevated); border: 1px solid var(--border-default); color: var(--accent); display: flex; align-items: center; justify-content: center; flex-shrink: 0; }',
      '.mh-dropzone-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.mh-dropzone-foot { margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--border-subtle); display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }',
      '.mh-file-list { margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--border-subtle); max-height: 150px; overflow-y: auto; display: flex; flex-direction: column; gap: 5px; }',
      '.mh-file-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 6px 10px; border-radius: 6px; background: var(--bg-card); border: 1px solid var(--border-subtle); font-family: var(--font-mono); font-size: 11.5px; color: var(--text-secondary); }',
      '.mh-file-row-path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-primary); }',

      /* Form Grids & Inputs (Airy 40px Inputs) */
      '.mh-field-label { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; font-weight: 500; color: var(--text-secondary); margin-bottom: 8px; }',
      '.mh-identity-grid { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1.1fr) minmax(0, 0.7fr); gap: 14px; }',
      '@media (max-width: 680px) { .mh-identity-grid { grid-template-columns: minmax(0, 1fr); } }',
      '.mh-two-col { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }',
      '@media (max-width: 720px) { .mh-two-col { grid-template-columns: minmax(0, 1fr); } }',
      '.mh-input, .mh-select, .mh-textarea { width: 100%; box-sizing: border-box; background: var(--bg-inset); border: 1px solid var(--border-default); border-radius: 8px; color: var(--text-primary); font-family: var(--font-body); font-size: 13px; padding: 8px 12px; transition: border-color 150ms ease, box-shadow 150ms ease; outline: none; }',
      '.mh-input, .mh-select { min-height: 40px; }',
      '.mh-input:focus, .mh-select:focus, .mh-textarea:focus { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-soft); }',
      '.mh-input::placeholder, .mh-textarea::placeholder { color: var(--text-muted); }',
      '.mh-textarea { font-family: var(--font-mono); font-size: 12.5px; line-height: 1.6; padding: 12px 14px; resize: vertical; }',

      /* Server Multi-Select Chips */
      '.mh-chip-wrap { display: flex; flex-wrap: wrap; gap: 8px; }',
      '.mh-server-chip { appearance: none; background: var(--bg-inset); border: 1px solid var(--border-default); border-radius: 8px; padding: 7px 12px; color: var(--text-secondary); font-family: var(--font-mono); font-size: 12px; cursor: pointer; display: inline-flex; align-items: center; gap: 7px; transition: all 150ms ease; }',
      '.mh-server-chip:hover { border-color: var(--border-strong); color: var(--text-primary); }',
      '.mh-server-chip.is-selected { background: var(--bg-elevated); border-color: var(--border-accent); color: var(--text-primary); font-weight: 500; }',
      '.mh-server-chip.is-bare.is-selected { background: var(--amber-soft); border-color: color-mix(in srgb, var(--amber) 45%, transparent); color: var(--amber); }',
      '.mh-server-chip.is-offline.is-selected { background: var(--rose-soft); border-color: color-mix(in srgb, var(--rose) 45%, transparent); color: var(--rose); }',
      '.mh-chip-meta { font-size: 11px; color: var(--text-muted); }',

      /* Warning / Notice Banners */
      '.mh-banner { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 11px 14px; border-radius: 8px; font-size: 12.5px; line-height: 1.45; }',
      '.mh-banner.is-amber { background: var(--amber-soft); border: 1px solid color-mix(in srgb, var(--amber) 32%, transparent); color: var(--amber); }',
      '.mh-banner.is-rose { background: var(--rose-soft); border: 1px solid color-mix(in srgb, var(--rose) 32%, transparent); color: var(--rose); }',
      '.mh-banner.is-cyan { background: var(--accent-soft); border: 1px solid var(--border-accent); color: var(--accent); }',
      '.mh-banner-main { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 200px; }',

      /* Gateway Preview Bar */
      '.mh-gateway-bar { background: var(--bg-inset); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 11px 14px; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.mh-gateway-url { display: flex; align-items: center; gap: 8px; font-family: var(--font-mono); font-size: 12px; min-width: 0; flex: 1; }',
      '.mh-gateway-url-val { color: var(--accent); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.mh-gateway-meta { display: inline-flex; align-items: center; gap: 10px; font-family: var(--font-mono); font-size: 11.5px; color: var(--text-muted); flex-shrink: 0; }',

      /* Collapsible Advanced Config */
      '.mh-advanced-box { border: 1px solid var(--border-subtle); border-radius: 10px; background: var(--bg-inset); overflow: hidden; }',
      '.mh-advanced-toggle { width: 100%; appearance: none; border: none; background: transparent; padding: 12px 14px; display: flex; align-items: center; justify-content: space-between; gap: 10px; color: var(--text-secondary); font-family: var(--font-body); font-size: 12.5px; font-weight: 500; cursor: pointer; transition: background 150ms ease, color 150ms ease; }',
      '.mh-advanced-toggle:hover { background: var(--bg-elevated); color: var(--text-primary); }',
      '.mh-advanced-body { padding: 18px; border-top: 1px solid var(--border-subtle); display: flex; flex-direction: column; gap: 16px; background: var(--bg-card); }',
      '.mh-env-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr) auto auto; gap: 8px; align-items: center; }',

      /* Calm Subtle Pre-flight Checklist Strip */
      '.mh-upload-footer { display: flex; flex-direction: column; gap: 16px; padding-top: 18px; border-top: 1px solid var(--border-subtle); }',
      '.mh-preflight-strip { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 20px; padding: 11px 14px; border-radius: 8px; background: var(--bg-inset); border: 1px solid var(--border-subtle); }',
      '.mh-preflight-item { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; line-height: 1.35; color: var(--text-muted); }',
      '.mh-preflight-item .material-symbols-outlined { font-size: 14px; flex-shrink: 0; }',
      '.mh-preflight-item.is-pass { color: var(--text-secondary); }',
      '.mh-preflight-item.is-pass .material-symbols-outlined { color: var(--emerald); }',
      '.mh-preflight-item.is-pending { color: var(--text-muted); }',
      '.mh-preflight-item.is-pending .material-symbols-outlined { color: var(--text-muted); opacity: 0.7; }',
      '.mh-preflight-item.is-warn { color: var(--text-secondary); }',
      '.mh-preflight-item.is-warn .material-symbols-outlined { color: var(--amber); }',
      '.mh-preflight-item.is-fail { color: var(--rose); }',
      '.mh-preflight-item.is-fail .material-symbols-outlined { color: var(--rose); }',
      '.mh-upload-cta-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',

      /* Pipeline Stepper */
      '.mh-pipeline-list { display: flex; flex-direction: column; gap: 18px; padding: 4px 0; }',
      '.mh-step-item { display: flex; align-items: flex-start; gap: 13px; position: relative; }',
      '.mh-step-item:not(:last-child)::after { content: ""; position: absolute; left: 13px; top: 30px; bottom: -16px; width: 1px; background: var(--border-default); }',
      '.mh-step-item.is-done:not(:last-child)::after { background: color-mix(in srgb, var(--emerald) 45%, transparent); }',
      '.mh-step-circle { width: 27px; height: 27px; border-radius: 9999px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; border: 1px solid var(--border-default); background: var(--bg-inset); color: var(--text-muted); font-family: var(--font-mono); font-size: 11px; font-weight: 600; z-index: 1; }',
      '.mh-step-item.is-done .mh-step-circle { background: var(--emerald-soft); border-color: color-mix(in srgb, var(--emerald) 50%, transparent); color: var(--emerald); }',
      '.mh-step-item.is-running .mh-step-circle { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); }',
      '.mh-step-item.is-error .mh-step-circle { background: var(--rose-soft); border-color: color-mix(in srgb, var(--rose) 50%, transparent); color: var(--rose); }',
      '.mh-step-content { flex: 1; min-width: 0; padding-top: 2px; }',
      '.mh-step-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
      '.mh-step-title { font-size: 13px; font-weight: 500; color: var(--text-primary); }',
      '.mh-step-item.is-idle .mh-step-title, .mh-step-item.is-pending .mh-step-title { color: var(--text-secondary); }',
      '.mh-step-item.is-running .mh-step-title { color: var(--accent); }',
      '.mh-step-item.is-error .mh-step-title { color: var(--rose); }',
      '.mh-step-time { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); font-variant-numeric: tabular-nums; }',
      '.mh-step-item.is-done .mh-step-time { color: var(--emerald); }',
      '.mh-step-item.is-running .mh-step-time { color: var(--accent); }',
      '.mh-step-detail { font-family: var(--font-mono); font-size: 11.5px; color: var(--text-muted); margin-top: 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.mh-step-progress { height: 4px; border-radius: 9999px; background: var(--bg-elevated); overflow: hidden; margin-top: 8px; }',
      '.mh-step-progress-fill { height: 100%; border-radius: 9999px; background: var(--accent); transition: width 220ms ease; }',
      '.mh-step-item.is-done .mh-step-progress-fill { background: var(--emerald); }',
      '.mh-pipeline-foot { display: flex; flex-direction: column; gap: 12px; padding-top: 16px; border-top: 1px solid var(--border-subtle); }',
      '.mh-pipeline-foot-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }',
      '.mh-batch-row { display: flex; flex-wrap: wrap; gap: 6px; }',

      /* Runtime Matrix Toolbar */
      '.mh-runtime-section { display: flex; flex-direction: column; gap: 20px; }',
      '.mh-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }',
      '.mh-toolbar-left { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }',
      '.mh-toolbar-count { font-family: var(--font-mono); font-size: 12px; color: var(--text-muted); }',
      '.mh-toolbar-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.mh-search-box { position: relative; display: flex; align-items: center; }',
      '.mh-search-box .material-symbols-outlined { position: absolute; left: 11px; font-size: 15px; color: var(--text-muted); pointer-events: none; }',
      '.mh-toolbar-input { height: 36px; min-height: 36px; width: 208px; padding: 6px 12px 6px 33px; background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 8px; color: var(--text-primary); font-size: 12.5px; outline: none; transition: border-color 150ms ease, box-shadow 150ms ease; }',
      '.mh-toolbar-input:focus { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-soft); }',
      '.mh-toolbar-input::placeholder { color: var(--text-muted); }',
      '.mh-toolbar-select { height: 36px; min-height: 36px; width: auto; min-width: 112px; padding: 6px 10px; background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 8px; color: var(--text-secondary); font-size: 12.5px; cursor: pointer; outline: none; transition: border-color 150ms ease, color 150ms ease; }',
      '.mh-toolbar-select:hover { border-color: var(--border-strong); color: var(--text-primary); }',
      '.mh-toolbar-select:focus { border-color: var(--accent); }',
      '.mh-btn-toolbar { height: 36px; padding: 0 11px; background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 8px; color: var(--text-secondary); font-size: 12.5px; }',
      '.mh-btn-toolbar:hover:not(:disabled) { border-color: var(--border-strong); color: var(--text-primary); background: var(--bg-elevated); }',
      '.mh-view-seg { display: inline-flex; align-items: center; height: 36px; background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 8px; padding: 3px; gap: 2px; }',
      '.mh-view-seg .mh-seg-btn { height: 28px; padding: 0 8px; border-radius: 5px; }',

      /* Calm, Spacious MCP Service Cards */
      '.mh-cards-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; }',
      '@media (max-width: 1220px) { .mh-cards-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }',
      '@media (max-width: 740px) { .mh-cards-grid { grid-template-columns: minmax(0, 1fr); } }',
      '.mh-mcp-card { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 24px; display: flex; flex-direction: column; gap: 16px; transition: border-color 160ms ease, background 160ms ease; min-width: 0; }',
      '.mh-mcp-card:hover { border-color: var(--border-strong); }',
      '.mh-mcp-card.is-stopped { opacity: 0.78; }',
      '.mh-mcp-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-width: 0; }',
      '.mh-mcp-title-wrap { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1; }',
      '.mh-mcp-name { font-family: var(--font-display); font-size: 15px; font-weight: 600; color: var(--text-primary); cursor: pointer; background: none; border: none; padding: 0; text-align: left; letter-spacing: -0.015em; transition: color 150ms ease; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.mh-mcp-name:hover { color: var(--accent); }',
      '.mh-mcp-server { font-family: var(--font-mono); font-size: 12px; color: var(--text-muted); flex-shrink: 0; white-space: nowrap; }',
      '.mh-mcp-ver { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); }',
      '.mh-endpoint-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; background: var(--bg-inset); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 9px 12px; min-width: 0; }',
      '.mh-endpoint-text { font-family: var(--font-mono); font-size: 12px; color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.mh-caps-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; font-family: var(--font-mono); font-size: 12px; color: var(--text-muted); }',
      '.mh-caps-group { display: inline-flex; align-items: center; gap: 8px; }',
      '.mh-caps-group strong { color: var(--text-primary); font-weight: 500; margin-left: 2px; }',
      '.mh-sep { color: var(--text-muted); opacity: 0.55; }',
      '.mh-mcp-proto { font-family: var(--font-mono); font-size: 11.5px; color: var(--text-muted); white-space: nowrap; }',
      '.mh-card-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding-top: 2px; }',
      '.mh-card-metrics { display: inline-flex; align-items: center; gap: 8px; font-family: var(--font-mono); font-size: 11.5px; color: var(--text-muted); white-space: nowrap; }',
      '.mh-card-metrics span { color: var(--text-secondary); }',
      '.mh-card-actions { display: inline-flex; align-items: center; gap: 2px; flex-shrink: 0; }',
      '.mh-icon-btn { appearance: none; border: 1px solid transparent; background: transparent; color: var(--text-muted); width: 28px; height: 28px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; transition: background 150ms ease, color 150ms ease, border-color 150ms ease; padding: 0; }',
      '.mh-icon-btn:hover:not(:disabled) { background: var(--bg-elevated); color: var(--text-primary); }',
      '.mh-icon-btn.is-accent:hover:not(:disabled) { color: var(--accent); }',
      '.mh-icon-btn.is-emerald:hover:not(:disabled) { color: var(--emerald); }',
      '.mh-icon-btn.is-danger:hover:not(:disabled) { color: var(--rose); }',
      '.mh-icon-btn:disabled { opacity: 0.4; cursor: not-allowed; }',

      /* Status Dots & Badges */
      '.mh-dot { width: 7px; height: 7px; border-radius: 9999px; display: inline-block; flex-shrink: 0; }',
      '.mh-dot.is-emerald { background: var(--emerald); }',
      '.mh-dot.is-amber { background: var(--amber); }',
      '.mh-dot.is-rose { background: var(--rose); }',
      '.mh-dot.is-cyan { background: var(--accent); }',
      '.mh-dot.is-pulse { box-shadow: 0 0 0 0 var(--emerald-soft); animation: mhDotPulse 2.4s infinite; }',
      '.mh-dot.is-amber.is-pulse { animation: mhDotPulseAmber 2.4s infinite; }',
      '@keyframes mhDotPulse { 0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--emerald) 45%, transparent); } 70% { box-shadow: 0 0 0 5px transparent; } 100% { box-shadow: 0 0 0 0 transparent; } }',
      '@keyframes mhDotPulseAmber { 0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--amber) 45%, transparent); } 70% { box-shadow: 0 0 0 5px transparent; } 100% { box-shadow: 0 0 0 0 transparent; } }',
      '@keyframes mhSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }',
      '.mh-spin { animation: mhSpin 0.9s linear infinite; display: inline-block; }',
      '@media (prefers-reduced-motion: reduce) { .mh-dot.is-pulse, .mh-spin, .mh-highlight-pulse { animation: none !important; } }',
      'html[data-reduced-motion="true"] .mh-dot.is-pulse, html[data-reduced-motion="true"] .mh-spin, html[data-reduced-motion="true"] .mh-highlight-pulse { animation: none !important; }',

      '.mh-pill { display: inline-flex; align-items: center; gap: 4px; padding: 3px 9px; border-radius: 9999px; font-family: var(--font-mono); font-size: 11px; font-weight: 500; line-height: 1.35; white-space: nowrap; border: 1px solid var(--border-default); background: var(--bg-elevated); color: var(--text-secondary); }',
      '.mh-pill.is-violet { background: var(--violet-soft); border-color: color-mix(in srgb, var(--violet) 30%, transparent); color: var(--violet); }',
      '.mh-pill.is-emerald { background: var(--emerald-soft); border-color: color-mix(in srgb, var(--emerald) 30%, transparent); color: var(--emerald); }',
      '.mh-pill.is-amber { background: var(--amber-soft); border-color: color-mix(in srgb, var(--amber) 30%, transparent); color: var(--amber); }',
      '.mh-pill.is-rose { background: var(--rose-soft); border-color: color-mix(in srgb, var(--rose) 30%, transparent); color: var(--rose); }',
      '.mh-pill.is-cyan { background: var(--accent-soft); border-color: var(--border-accent); color: var(--accent); }',

      /* Table View */
      '.mh-table-wrap { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; overflow-x: auto; }',
      '.mh-table { width: 100%; border-collapse: collapse; font-size: 13px; }',
      '.mh-table th { text-align: left; padding: 12px 16px; font-family: var(--font-mono); font-size: 11px; font-weight: 500; color: var(--text-muted); border-bottom: 1px solid var(--border-default); background: var(--bg-inset); white-space: nowrap; }',
      '.mh-table td { padding: 14px 16px; border-bottom: 1px solid var(--border-subtle); vertical-align: middle; color: var(--text-primary); }',
      '.mh-table tbody tr:last-child td { border-bottom: none; }',
      '.mh-table tbody tr:hover td { background: var(--bg-elevated); }',
      '.mh-spark-svg { width: 82px; height: 22px; flex-shrink: 0; display: block; }',

      /* Buttons */
      '.mh-btn { appearance: none; display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 8px 14px; border-radius: 8px; font-family: var(--font-body); font-size: 13px; font-weight: 500; cursor: pointer; border: 1px solid var(--border-default); background: var(--bg-elevated); color: var(--text-primary); transition: all 150ms ease; white-space: nowrap; }',
      '.mh-btn:hover:not(:disabled) { border-color: var(--border-strong); }',
      '.mh-btn:disabled { opacity: 0.45; cursor: not-allowed; }',
      '.mh-btn-sm { padding: 6px 11px; font-size: 12px; border-radius: 7px; }',
      '.mh-btn-primary { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); font-weight: 600; }',
      '.mh-btn-primary:hover:not(:disabled) { background: var(--accent-hover); border-color: var(--accent-hover); }',
      '.mh-btn-ghost { background: transparent; border-color: var(--border-default); color: var(--text-secondary); }',
      '.mh-btn-ghost:hover:not(:disabled) { background: var(--bg-elevated); color: var(--text-primary); border-color: var(--border-strong); }',
      '.mh-btn-danger { background: var(--rose-soft); border-color: color-mix(in srgb, var(--rose) 35%, transparent); color: var(--rose); }',
      '.mh-btn-danger:hover:not(:disabled) { border-color: var(--rose); }',

      /* Toggle Switch */
      '.mh-toggle { display: inline-flex; align-items: center; gap: 9px; cursor: pointer; font-size: 12.5px; color: var(--text-primary); user-select: none; }',
      '.mh-toggle-track { width: 34px; height: 18px; border-radius: 9999px; background: var(--bg-elevated); border: 1px solid var(--border-default); position: relative; transition: background 150ms ease, border-color 150ms ease; flex-shrink: 0; }',
      '.mh-toggle-track::after { content: ""; position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 9999px; background: var(--text-secondary); transition: transform 150ms ease, background 150ms ease; }',
      '.mh-toggle input { position: absolute; opacity: 0; width: 0; height: 0; }',
      '.mh-toggle input:checked + .mh-toggle-track { background: var(--accent-soft); border-color: var(--accent); }',
      '.mh-toggle input:checked + .mh-toggle-track::after { transform: translateX(16px); background: var(--accent); }',

      /* Drawer Interior */
      '.mh-drawer-wrap { display: flex; flex-direction: column; gap: 16px; }',
      '.mh-drawer-tabs { display: flex; align-items: center; gap: 4px; border-bottom: 1px solid var(--border-default); padding-bottom: 10px; flex-wrap: wrap; }',
      '.mh-drawer-tab { appearance: none; border: 1px solid transparent; background: transparent; color: var(--text-secondary); font-family: var(--font-body); font-size: 12.5px; font-weight: 500; padding: 6px 12px; border-radius: 7px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; transition: all 150ms ease; }',
      '.mh-drawer-tab:hover { color: var(--text-primary); background: var(--bg-elevated); }',
      '.mh-drawer-tab.is-active { background: var(--bg-elevated); border-color: var(--border-default); color: var(--text-primary); }',
      '.mh-kv-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }',
      '@media (max-width: 540px) { .mh-kv-grid { grid-template-columns: minmax(0, 1fr); } }',
      '.mh-kv-item { background: var(--bg-inset); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 10px 12px; min-width: 0; }',
      '.mh-kv-k { font-size: 11px; color: var(--text-muted); margin-bottom: 4px; }',
      '.mh-kv-v { font-family: var(--font-mono); font-size: 12px; color: var(--text-primary); word-break: break-all; }',
      '.mh-tool-list { display: flex; flex-direction: column; gap: 6px; max-height: 200px; overflow-y: auto; }',
      '.mh-tool-item { appearance: none; width: 100%; text-align: left; background: var(--bg-inset); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 9px 11px; cursor: pointer; transition: all 150ms ease; display: flex; flex-direction: column; gap: 3px; }',
      '.mh-tool-item:hover { border-color: var(--border-strong); background: var(--bg-elevated); }',
      '.mh-tool-item.is-selected { background: var(--accent-soft); border-color: var(--accent); }',
      '.mh-tool-item-name { font-family: var(--font-mono); font-size: 12px; font-weight: 600; color: var(--text-primary); display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
      '.mh-tool-item.is-selected .mh-tool-item-name { color: var(--accent); }',
      '.mh-tool-item-desc { font-size: 11.5px; color: var(--text-secondary); line-height: 1.4; }',
      '.mh-code-slot { background: var(--bg-inset); border: 1px solid var(--border-default); border-radius: 8px; padding: 12px 14px; font-family: var(--font-mono); font-size: 11.5px; line-height: 1.6; color: var(--text-primary); overflow-x: auto; max-height: 300px; overflow-y: auto; white-space: pre; margin: 0; tab-size: 2; }',
      '.mh-log-viewport { background: var(--bg-inset); border: 1px solid var(--border-default); border-radius: 8px; padding: 12px 14px; font-family: var(--font-mono); font-size: 11.5px; line-height: 1.65; max-height: 340px; overflow-y: auto; display: flex; flex-direction: column; gap: 3px; }',
      '.mh-log-line { display: flex; align-items: baseline; gap: 8px; word-break: break-word; }',
      '.mh-log-ts { color: var(--text-muted); flex-shrink: 0; }',
      '.mh-log-lvl { font-weight: 600; flex-shrink: 0; min-width: 42px; }',
      '.mh-log-lvl.INFO { color: var(--accent); }',
      '.mh-log-lvl.WARN { color: var(--amber); }',
      '.mh-log-lvl.ERROR { color: var(--rose); }',
      '.mh-log-src { color: var(--violet); flex-shrink: 0; }',
      '.mh-log-msg { color: var(--text-primary); flex: 1; }',
      '.mh-schema-chips { display: flex; flex-wrap: wrap; gap: 6px; }',

      /* Serene Centered Empty State */
      '.mh-empty-box { background: var(--bg-card); border: 1px dashed var(--border-default); border-radius: 12px; padding: 56px 24px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 12px; color: var(--text-secondary); }',
      '.mh-empty-icon { width: 48px; height: 48px; border-radius: 12px; background: var(--bg-inset); border: 1px solid var(--border-default); display: flex; align-items: center; justify-content: center; color: var(--text-muted); margin-bottom: 2px; }',
      '.mh-empty-title { font-family: var(--font-display); font-size: 15px; font-weight: 600; color: var(--text-primary); letter-spacing: -0.015em; }',
      '.mh-empty-desc { font-size: 13px; color: var(--text-muted); max-width: 420px; line-height: 1.6; }',
      '.mh-empty-actions { display: flex; align-items: center; justify-content: center; gap: 10px; flex-wrap: wrap; margin-top: 6px; }',

      /* Super-Gateway (/mcp/all) Callout Bar */
      '.mh-super-gw { background: linear-gradient(90deg, var(--accent-soft), var(--bg-card) 52%); border: 1px solid var(--border-accent); border-radius: 12px; padding: 15px 18px; display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }',
      '.mh-super-gw-left { display: flex; align-items: flex-start; gap: 12px; flex: 1 1 340px; min-width: 0; }',
      '.mh-super-gw-icon { width: 36px; height: 36px; border-radius: 9px; background: var(--bg-card); border: 1px solid var(--border-accent); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; margin-top: 1px; }',
      '.mh-super-gw-title { font-family: var(--font-display); font-size: 13.5px; font-weight: 600; color: var(--text-primary); display: flex; align-items: center; gap: 8px; flex-wrap: wrap; line-height: 1.35; }',
      '.mh-super-gw-sub { font-size: 12px; color: var(--text-secondary); line-height: 1.5; margin-top: 3px; }',
      '.mh-super-gw-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; flex-shrink: 0; max-width: 100%; }',
      '.mh-super-gw-chip { font-family: var(--font-mono); font-size: 12px; color: var(--accent); background: var(--bg-inset); border: 1px solid var(--border-default); border-radius: 7px; padding: 6px 11px; max-width: 300px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',

      /* Migration & Bundle Export/Import Modal */
      '.mh-mig-wrap { display: flex; flex-direction: column; gap: 16px; color: var(--text-primary); }',
      '.mh-mig-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 11px 14px; border-radius: 10px; background: var(--bg-inset); border: 1px solid var(--border-default); }',
      '.mh-mig-tabs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px; padding: 4px; border-radius: 9px; background: var(--bg-inset); border: 1px solid var(--border-default); }',
      '.mh-mig-tab { appearance: none; border: 1px solid transparent; background: transparent; color: var(--text-secondary); font-family: var(--font-body); font-size: 12.5px; font-weight: 500; padding: 8px 12px; border-radius: 6px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px; transition: all 150ms ease; text-align: center; }',
      '.mh-mig-tab:hover { color: var(--text-primary); }',
      '.mh-mig-tab.is-active { background: var(--bg-card); color: var(--accent); border-color: var(--border-accent); font-weight: 600; }',
      '.mh-mig-list { max-height: 196px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; padding: 8px; border-radius: 9px; background: var(--bg-inset); border: 1px solid var(--border-default); }',
      '.mh-mig-item { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 7px 10px; border-radius: 7px; background: var(--bg-card); border: 1px solid var(--border-subtle); font-size: 12.5px; }',
      '.mh-mig-opts { display: flex; flex-direction: column; gap: 9px; padding: 12px 14px; border-radius: 9px; background: var(--bg-inset); border: 1px solid var(--border-subtle); }',
      '.mh-mig-check { display: flex; align-items: flex-start; gap: 9px; font-size: 12.5px; color: var(--text-primary); line-height: 1.45; cursor: pointer; user-select: none; }',
      '.mh-mig-check input[type="checkbox"] { margin-top: 2px; accent-color: var(--accent); cursor: pointer; flex-shrink: 0; }',
      '.mh-mig-quick-grid { display: flex; flex-wrap: wrap; gap: 7px; }',
      '.mh-mig-quick-btn { appearance: none; display: inline-flex; align-items: center; gap: 5px; padding: 5px 10px; border-radius: 7px; background: var(--bg-inset); border: 1px solid var(--border-default); color: var(--text-secondary); font-family: var(--font-mono); font-size: 11.5px; cursor: pointer; transition: all 140ms ease; }',
      '.mh-mig-quick-btn:hover { border-color: var(--border-accent); color: var(--accent); background: var(--accent-soft); }',
      '.mh-mig-progress-box { padding: 14px; border-radius: 10px; background: var(--bg-inset); border: 1px solid var(--border-accent); display: flex; flex-direction: column; gap: 10px; }',
      '.mh-mig-summary { padding: 16px; border-radius: 10px; background: var(--emerald-soft); border: 1px solid var(--emerald-border); display: flex; flex-direction: column; gap: 10px; }',

      /* Virtual Gateway Groups & Local/WSL Client Injection Modals */
      '.mh-gwg-section { display: flex; flex-direction: column; gap: 10px; padding: 14px 16px; border-radius: 10px; background: var(--bg-inset); border: 1px solid var(--border-default); }',
      '.mh-gwg-sec-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; flex-wrap: wrap; }',
      '.mh-gwg-sec-title { font-family: var(--font-display); font-size: 13.5px; font-weight: 600; color: var(--text-primary); display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.mh-gwg-sec-sub { font-size: 12px; color: var(--text-secondary); line-height: 1.5; margin-top: 2px; }',
      '.mh-gwg-mcp-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; max-height: 188px; overflow-y: auto; padding-right: 2px; }',
      '@media (max-width: 640px) { .mh-gwg-mcp-grid { grid-template-columns: minmax(0, 1fr); } }',
      '.mh-gwg-mcp-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 11px; border-radius: 8px; background: var(--bg-card); border: 1px solid var(--border-default); cursor: pointer; transition: border-color 140ms ease, background 140ms ease; user-select: none; }',
      '.mh-gwg-mcp-row:hover { border-color: var(--border-strong); }',
      '.mh-gwg-mcp-row.is-included { border-color: var(--border-accent); }',
      '.mh-gwg-mcp-row.is-excluded { opacity: 0.85; background: var(--bg-elevated); }',
      '.mh-gwg-mcp-row input[type="checkbox"] { accent-color: var(--accent); width: 15px; height: 15px; flex-shrink: 0; cursor: pointer; }',
      '.mh-gwg-group-list { display: flex; flex-direction: column; gap: 10px; max-height: 260px; overflow-y: auto; padding-right: 2px; }',
      '.mh-gwg-group-card { display: flex; flex-direction: column; gap: 10px; padding: 12px 14px; border-radius: 9px; background: var(--bg-card); border: 1px solid var(--border-default); }',
      '.mh-gwg-group-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }',
      '.mh-gwg-url-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding: 7px 10px; border-radius: 7px; background: var(--bg-inset); border: 1px solid var(--border-subtle); font-family: var(--font-mono); font-size: 11.5px; color: var(--accent); }',
      '.mh-gwg-create-box { display: flex; flex-direction: column; gap: 10px; padding: 12px 14px; border-radius: 9px; background: var(--bg-card); border: 1px dashed var(--border-strong); }',
      '.mh-gwg-chip-pick { appearance: none; display: inline-flex; align-items: center; gap: 5px; padding: 4px 9px; border-radius: 6px; font-family: var(--font-mono); font-size: 11.5px; background: var(--bg-inset); border: 1px solid var(--border-default); color: var(--text-secondary); cursor: pointer; transition: all 130ms ease; }',
      '.mh-gwg-chip-pick:hover { border-color: var(--border-strong); color: var(--text-primary); }',
      '.mh-gwg-chip-pick.is-selected { background: var(--accent-soft); border-color: var(--border-accent); color: var(--accent); font-weight: 500; }',
      '.mh-lcs-env-group { display: flex; flex-direction: column; gap: 8px; }',
      '.mh-lcs-env-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; font-weight: 600; color: var(--text-secondary); }',
      '.mh-lcs-client-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }',
      '@media (max-width: 640px) { .mh-lcs-client-grid { grid-template-columns: minmax(0, 1fr); } }',
      '.mh-lcs-client-card { display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px; border-radius: 9px; background: var(--bg-card); border: 1px solid var(--border-default); cursor: pointer; transition: border-color 130ms ease, background 130ms ease; user-select: none; }',
      '.mh-lcs-client-card:hover { border-color: var(--border-strong); }',
      '.mh-lcs-client-card.is-selected { border-color: var(--border-accent); background: var(--accent-soft); }',
      '.mh-lcs-client-card input[type="checkbox"] { margin-top: 2px; accent-color: var(--accent); width: 15px; height: 15px; flex-shrink: 0; cursor: pointer; }'
    ].join('\n');
    document.head.appendChild(style);
  }

  /* =========================================================================
   * 4. Defensive Helpers & Formatters
   * ========================================================================= */

  function esc(str) {
    if (window.MCPRelay && window.MCPRelay.ui && typeof window.MCPRelay.ui.escapeHtml === 'function') {
      return window.MCPRelay.ui.escapeHtml(str == null ? '' : String(str));
    }
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(ctx, msg, type) {
    if (ctx && ctx.ui && typeof ctx.ui.toast === 'function') {
      ctx.ui.toast(msg, type || 'info');
    }
  }

  function copyText(ctx, text, label) {
    if (ctx && ctx.ui && typeof ctx.ui.copyText === 'function') {
      return ctx.ui.copyText(text, label || '已复制');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () {
        toast(ctx, label || '已复制', 'success');
        return true;
      });
    }
    return Promise.resolve(false);
  }

  function formatCompactNumber(num) {
    var n = Number(num) || 0;
    if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    return String(Math.round(n));
  }

  function formatBytes(bytes) {
    var b = Number(bytes) || 0;
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
    if (b < 1024 * 1024 * 1024) return (b / (1024 * 1024)).toFixed(2) + ' MB';
    return (b / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
  }

  function formatMs(ms) {
    if (ms == null || isNaN(ms)) return '';
    if (ms >= 1000) return (ms / 1000).toFixed(1) + 's';
    return Math.round(ms) + 'ms';
  }

  function formatDuration(ctx, seconds) {
    var s = Number(seconds) || 0;
    if (s <= 0) return '--';
    if (ctx && ctx.ui && typeof ctx.ui.formatDuration === 'function') {
      return ctx.ui.formatDuration(s);
    }
    var d = Math.floor(s / 86400);
    var h = Math.floor((s % 86400) / 3600);
    var m = Math.floor((s % 3600) / 60);
    if (d > 0) return d + 'd ' + h + 'h';
    if (h > 0) return h + 'h ' + m + 'm';
    return Math.max(1, m) + 'm';
  }

  function formatRelativeTime(ctx, iso) {
    if (!iso) return '--';
    if (ctx && ctx.ui && typeof ctx.ui.formatRelativeTime === 'function') {
      return ctx.ui.formatRelativeTime(iso);
    }
    try {
      return new Date(iso).toLocaleString();
    } catch (_) {
      return String(iso);
    }
  }

  function renderSparklineSvg(ctx, values, color) {
    var cleaned = Array.isArray(values)
      ? values.map(function (v) { var n = Number(v); return isFinite(n) ? n : 0; })
      : [];
    var pts = cleaned.length >= 2
      ? cleaned
      : (cleaned.length === 1 ? [cleaned[0], cleaned[0]] : [12, 16, 14, 18, 15, 19, 17, 20]);
    if (ctx && ctx.ui && typeof ctx.ui.renderSparkline === 'function') {
      return ctx.ui.renderSparkline(pts, color || 'var(--accent)');
    }
    var min = Math.min.apply(null, pts);
    var max = Math.max.apply(null, pts);
    var span = (max - min) || 1;
    var w = 82;
    var h = 22;
    var coords = pts.map(function (v, idx) {
      var x = (idx / (pts.length - 1)) * (w - 4) + 2;
      var y = h - 3 - ((v - min) / span) * (h - 6);
      return (isFinite(x) ? x : 2).toFixed(1) + ',' + (isFinite(y) ? y : h / 2).toFixed(1);
    });
    return (
      '<svg class="mh-spark-svg" viewBox="0 0 ' + w + ' ' + h + '" fill="none" aria-hidden="true">' +
      '<polyline points="' + coords.join(' ') + '" stroke="' + esc(color || 'var(--accent)') + '" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />' +
      '</svg>'
    );
  }

  function hasSelectionInside(el) {
    if (!el || typeof window.getSelection !== 'function') return false;
    var sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
    var anchor = sel.anchorNode;
    var focus = sel.focusNode;
    return Boolean((anchor && el.contains(anchor)) || (focus && el.contains(focus)));
  }

  function canBackgroundRefreshMatrix(container) {
    if (!container) return false;
    if (pageState.isPointerDown) {
      pageState.pendingSilentRefresh = true;
      return false;
    }
    var slot = container.querySelector('[data-slot="runtime-matrix"]');
    if (slot && hasSelectionInside(slot)) return false;
    return true;
  }

  function canBackgroundRefreshDrawer(ds) {
    if (!ds || !ds.bodyEl || !document.body.contains(ds.bodyEl)) return false;
    if (pageState.isPointerDown) {
      pageState.pendingSilentRefresh = true;
      return false;
    }
    if (hasSelectionInside(ds.bodyEl)) return false;
    var act = document.activeElement;
    if (act && ds.bodyEl.contains(act) && /^(INPUT|TEXTAREA|SELECT)$/.test(act.tagName)) {
      return false;
    }
    return true;
  }

  function computeServersSig(state) {
    var list = (state && Array.isArray(state.servers)) ? state.servers : [];
    return list.map(function (s) {
      return [s.id, s.name, s.agentState, s.host, s.gatewayPort, s.gatewayProtocol, s.latencyMs].join(':');
    }).join('|');
  }

  function slugify(text) {
    return String(text || '')
      .trim()
      .replace(/^@[^/]+\//, '')
      .replace(/\.(zip|tgz|tar\.gz|js|mjs|cjs|py|json)$/i, '')
      .replace(/-mcp$/i, '')
      .replace(/^mcp-server-/i, '')
      .replace(/^server-/i, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
  }

  function parseArgsString(str) {
    var s = String(str || '').trim();
    if (!s) return [];
    if (s.charAt(0) === '[') {
      try {
        var parsed = JSON.parse(s);
        if (Array.isArray(parsed)) return parsed.map(String);
      } catch (_) {}
    }
    var args = [];
    var re = /"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'|(\S+)/g;
    var m;
    while ((m = re.exec(s)) !== null) {
      args.push(m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]);
    }
    return args;
  }

  function formatArgsString(arr) {
    if (!Array.isArray(arr) || !arr.length) return '';
    return arr
      .map(function (a) {
        var s = String(a);
        return /\s/.test(s) ? '"' + s.replace(/"/g, '\\"') + '"' : s;
      })
      .join(' ');
  }

  function getExposedProtocolLabel(transport, bridgeMode) {
    if (transport === 'stdio') {
      return bridgeMode === 'auto-sse' ? 'stdio→SSE' : 'stdio→HTTP';
    }
    if (transport === 'sse') return 'SSE';
    return 'Streamable HTTP';
  }

  function formatProtocolDisplay(mcp) {
    var raw = (mcp && mcp.exposedProtocol) || getExposedProtocolLabel(mcp && mcp.transport, mcp && mcp.bridgeMode);
    return String(raw || 'Streamable HTTP').replace(/->/g, '→');
  }

  function getExposedUrlPreview(adapter, server, draft) {
    var slug = (draft.slug || 'my-mcp').trim() || 'my-mcp';
    var base = '';
    if (server && adapter && typeof adapter.getMcpExposedUrl === 'function') {
      base = adapter.getMcpExposedUrl(server, slug);
    } else if (server) {
      var proto = server.gatewayProtocol || 'https';
      var host = server.host || server.name || '127.0.0.1';
      var port = server.gatewayPort || 8443;
      base = proto + '://' + host + ':' + port + '/mcp/' + slug;
    } else {
      base = 'https://<server>:8443/mcp/' + slug;
    }
    var needsSseSuffix = (draft.transport === 'stdio' && draft.bridgeMode === 'auto-sse') || draft.transport === 'sse';
    if (needsSseSuffix && !/\/sse$/i.test(base)) {
      return base + '/sse';
    }
    return base;
  }

  function getServerStatusMeta(agentState) {
    if (agentState === 'ready') return { dot: 'is-emerald', label: 'Ready', tone: 'emerald' };
    if (agentState === 'bare') return { dot: 'is-amber', label: '未初始化', tone: 'amber' };
    if (agentState === 'degraded') return { dot: 'is-amber', label: '告警', tone: 'amber' };
    return { dot: 'is-rose', label: '离线', tone: 'rose' };
  }

  function getMcpStatusMeta(status) {
    if (status === 'running') return { dot: 'is-emerald is-pulse', label: '运行中', tone: 'emerald' };
    if (status === 'degraded') return { dot: 'is-amber is-pulse', label: '告警', tone: 'amber' };
    if (status === 'deploying') return { dot: 'is-cyan is-pulse', label: '部署中', tone: 'cyan' };
    return { dot: 'is-rose', label: '已停止', tone: 'rose' };
  }

  function getStateSafe(ctx) {
    var st = ctx && ctx.store && typeof ctx.store.getState === 'function' ? ctx.store.getState() : {};
    return {
      servers: Array.isArray(st.servers) ? st.servers : [],
      mcps: Array.isArray(st.mcps) ? st.mcps : [],
      settings: st.settings || {},
      activeServerId: st.activeServerId || ''
    };
  }

  function findServer(state, serverId) {
    for (var i = 0; i < state.servers.length; i++) {
      if (state.servers[i].id === serverId) return state.servers[i];
    }
    return null;
  }

  function findMcp(state, mcpId) {
    for (var i = 0; i < state.mcps.length; i++) {
      if (state.mcps[i].id === mcpId) return state.mcps[i];
    }
    return null;
  }

  function ensureDraft(state, routeParams) {
    if (!pageState.draft) {
      pageState.draft = createInitialDraft(state.settings);
    }
    var draft = pageState.draft;
    var validIds = state.servers.map(function (s) { return s.id; });
    draft.selectedServerIds = draft.selectedServerIds.filter(function (id) {
      return validIds.indexOf(id) !== -1;
    });

    if (routeParams && routeParams.serverId && validIds.indexOf(routeParams.serverId) !== -1) {
      draft.selectedServerIds = [routeParams.serverId];
      draft.serversInitialized = true;
    } else if (!draft.serversInitialized || draft.selectedServerIds.length === 0) {
      if (state.activeServerId && validIds.indexOf(state.activeServerId) !== -1) {
        draft.selectedServerIds = [state.activeServerId];
      } else {
        var readySrv = state.servers.filter(function (s) { return s.agentState === 'ready'; })[0];
        if (readySrv) draft.selectedServerIds = [readySrv.id];
        else if (state.servers[0]) draft.selectedServerIds = [state.servers[0].id];
      }
      draft.serversInitialized = true;
    }
    return draft;
  }

  /* =========================================================================
   * 5. File Reading, Drag/Drop & Package Auto-Detection
   * ========================================================================= */

  function getIgnorePatterns(settings) {
    var raw = (settings && settings.ignorePatterns) || '.git, node_modules, .venv, __pycache__, .DS_Store';
    return raw
      .split(',')
      .map(function (p) { return p.trim().toLowerCase(); })
      .filter(Boolean);
  }

  function shouldIgnorePath(relPath, patterns) {
    var segs = String(relPath || '').replace(/\\/g, '/').split('/');
    for (var i = 0; i < segs.length; i++) {
      var seg = segs[i].toLowerCase();
      if (!seg) continue;
      for (var j = 0; j < patterns.length; j++) {
        if (seg === patterns[j]) return true;
      }
    }
    return false;
  }

  function readFileAsText(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(reader.error || new Error('读取文件失败')); };
      reader.readAsText(file, 'utf-8');
    });
  }

  function readFileAsBase64(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var res = String(reader.result || '');
        var idx = res.indexOf(',');
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      reader.onerror = function () { reject(reader.error || new Error('读取二进制文件失败')); };
      reader.readAsDataURL(file);
    });
  }

  function traverseEntry(entry, prefix) {
    return new Promise(function (resolve) {
      if (entry.isFile) {
        entry.file(
          function (file) {
            resolve([{ file: file, relPath: prefix ? prefix + '/' + file.name : file.name }]);
          },
          function () { resolve([]); }
        );
      } else if (entry.isDirectory) {
        var dirReader = entry.createReader();
        var collected = [];
        function readBatch() {
          dirReader.readEntries(
            function (entries) {
              if (!entries || entries.length === 0) {
                Promise.all(
                  collected.map(function (child) {
                    return traverseEntry(child, prefix ? prefix + '/' + entry.name : entry.name);
                  })
                ).then(function (nested) {
                  var flat = [];
                  nested.forEach(function (arr) { flat = flat.concat(arr); });
                  resolve(flat);
                });
              } else {
                collected = collected.concat(Array.prototype.slice.call(entries));
                readBatch();
              }
            },
            function () { resolve([]); }
          );
        }
        readBatch();
      } else {
        resolve([]);
      }
    });
  }

  function extractDroppedEntries(dataTransfer) {
    if (dataTransfer && dataTransfer.items && dataTransfer.items.length > 0) {
      var entries = [];
      for (var i = 0; i < dataTransfer.items.length; i++) {
        var item = dataTransfer.items[i];
        if (typeof item.webkitGetAsEntry === 'function') {
          var ent = item.webkitGetAsEntry();
          if (ent) entries.push(ent);
        }
      }
      if (entries.length > 0) {
        return Promise.all(entries.map(function (e) { return traverseEntry(e, ''); })).then(function (groups) {
          var all = [];
          groups.forEach(function (g) { all = all.concat(g); });
          return all;
        });
      }
    }
    var list = dataTransfer && dataTransfer.files ? Array.prototype.slice.call(dataTransfer.files) : [];
    return Promise.resolve(
      list.map(function (f) {
        return { file: f, relPath: f.webkitRelativePath || f.name };
      })
    );
  }

  function handleSelectedFileItems(items, container, ctx) {
    if (!items || !items.length) return;
    var state = getStateSafe(ctx);
    var draft = ensureDraft(state);
    var ignoreList = getIgnorePatterns(state.settings);

    // Detect single archive (.zip / .tgz / .tar.gz / .tar) -> Zero-Base64 Raw Binary Streaming (up to 10GB)
    if (items.length === 1 && /\.(zip|tgz|tar\.gz|tar)$/i.test(items[0].file.name)) {
      var arcFile = items[0].file;
      if (arcFile.size > 10 * 1024 * 1024 * 1024) {
        toast(ctx, '单个归档包超过 10GB 流式直传上限，请改用「走本机 SSH 通道直传」', 'error');
        return;
      }
      draft.activeTab = 'files';
      draft.sourceType = 'archive';
      draft.archiveName = arcFile.name;
      draft.archiveFile = arcFile;
      draft.archiveBase64 = '';
      draft.remoteArchivePath = '';
      draft.archiveSize = arcFile.size;
      draft.files = [];
      draft.skippedCount = 0;
      draft.sourceLabel = arcFile.name;
      draft.detectedRuntime = /\.(tgz|tar\.gz|tar)$/i.test(arcFile.name) ? 'TAR 归档 · 二进制流直传' : 'ZIP 归档 · 二进制流直传';
      var verMatch = arcFile.name.match(/v?(\d+\.\d+(?:\.\d+)?)/i);
      var cleanName = arcFile.name.replace(/\.(zip|tgz|tar\.gz|tar)$/i, '').replace(/[-_]?v?\d+\.\d+(?:\.\d+)?$/i, '');
      draft.name = cleanName || 'custom-mcp';
      if (!draft.slugTouched || !draft.slug) draft.slug = slugify(draft.name) || 'custom';
      if (verMatch) draft.version = verMatch[1].split('.').length === 2 ? verMatch[1] + '.0' : verMatch[1];
      if (!draft.command || (draft.command === 'node' && draft.argsText === 'index.js')) {
        draft.command = 'auto';
        draft.argsText = '';
      }
      draft.detectedSummary =
        '已挂载本地包 ' + arcFile.name + ' (' + formatBytes(arcFile.size) + ') · 部署时走二进制流直传（零 Base64 膨胀），服务端自动解包并识别 deploy.sh / package.json / Python 入口';
      syncIdentityInputs(container);
      renderUploadPanels(container, ctx);
      toast(ctx, '已挂载本地归档包 ' + arcFile.name + ' (' + formatBytes(arcFile.size) + ')', 'success');
      return;
    }

    // Filter ignored paths & detect common top-level folder
    var kept = [];
    var skipped = 0;
    items.forEach(function (it) {
      var normalized = String(it.relPath || it.file.name).replace(/\\/g, '/').replace(/^\/+/, '');
      if (shouldIgnorePath(normalized, ignoreList)) {
        skipped++;
      } else {
        kept.push({ file: it.file, relPath: normalized });
      }
    });

    if (!kept.length) {
      toast(ctx, '所选文件全部命中忽略规则（如 node_modules / .git），未找到可上传代码文件', 'warning');
      return;
    }

    var totalBytes = kept.reduce(function (acc, it) { return acc + (it.file.size || 0); }, 0);
    if (totalBytes > 48 * 1024 * 1024) {
      toast(ctx, '所选代码总大小 (' + formatBytes(totalBytes) + ') 超过 48MB 上限，请排除构建产物或大文件', 'error');
      return;
    }

    // Strip common root directory name if all files share one folder prefix
    var rootFolder = '';
    var firstParts = kept[0].relPath.split('/');
    if (firstParts.length > 1) {
      var candidate = firstParts[0];
      var allShare = kept.every(function (it) { return it.relPath.indexOf(candidate + '/') === 0; });
      if (allShare) {
        rootFolder = candidate;
        kept = kept.map(function (it) {
          return { file: it.file, relPath: it.relPath.slice(candidate.length + 1) };
        });
      }
    }

    Promise.all(
      kept.map(function (it) {
        var isBin = BINARY_EXTENSIONS.test(it.relPath);
        var p = isBin ? readFileAsBase64(it.file) : readFileAsText(it.file);
        return p.then(function (content) {
          return {
            path: it.relPath,
            content: content,
            encoding: isBin ? 'base64' : 'utf8',
            size: it.file.size || content.length
          };
        });
      })
    )
      .then(function (fileRecords) {
        draft.activeTab = 'files';
        draft.sourceType = 'files';
        draft.archiveName = '';
        draft.archiveBase64 = '';
        draft.archiveFile = null;
        draft.remoteArchivePath = '';
        draft.archiveSize = 0;
        draft.files = fileRecords;
        draft.skippedCount = skipped;
        applyDetectedFilesMetadata(draft, fileRecords, rootFolder, state.settings);
        syncIdentityInputs(container);
        renderUploadPanels(container, ctx);
        toast(ctx, '已解析 ' + fileRecords.length + ' 个本地文件 (' + formatBytes(totalBytes) + ')', 'success');
      })
      .catch(function (err) {
        toast(ctx, '读取本地文件失败: ' + (err && err.message ? err.message : err), 'error');
      });
  }

  function applyDetectedFilesMetadata(draft, files, rootFolder, settings) {
    var byName = {};
    files.forEach(function (f) {
      var lower = f.path.toLowerCase();
      byName[lower] = f;
    });

    var detectedName = rootFolder || '';
    var detectedVersion = '1.0.0';
    var detectedDesc = '';
    var detectedCmd = '';
    var detectedArgs = [];
    var detectedInstall = '';
    var detectedRuntime = '本地源码';
    var detectedSummary = '';
    var detectedEnv = null;

    var pkgFile = byName['package.json'];
    var mcpJsonFile = byName['mcp.json'];
    var pyProjectFile = byName['pyproject.toml'];
    var reqFile = byName['requirements.txt'];

    if (mcpJsonFile && mcpJsonFile.encoding === 'utf8') {
      var parsedMcp = parseMcpJsonText(mcpJsonFile.content);
      if (parsedMcp.entries.length > 0) {
        var firstEntry = parsedMcp.entries[0];
        detectedName = detectedName || firstEntry.key;
        detectedCmd = firstEntry.command || '';
        detectedArgs = firstEntry.args || [];
        detectedEnv = firstEntry.env || null;
        detectedRuntime = 'mcp.json 清单';
        detectedSummary = '检测到 mcp.json，已提取入口命令 ' + (detectedCmd || 'default');
      }
    }

    if (pkgFile && pkgFile.encoding === 'utf8') {
      try {
        var pkg = JSON.parse(pkgFile.content);
        if (pkg.name) detectedName = String(pkg.name).replace(/^@[^/]+\//, '');
        if (pkg.version) detectedVersion = String(pkg.version);
        if (pkg.description) detectedDesc = String(pkg.description);
        var mainEntry = pkg.main || '';
        if (!mainEntry && pkg.bin) {
          if (typeof pkg.bin === 'string') mainEntry = pkg.bin;
          else if (typeof pkg.bin === 'object') mainEntry = pkg.bin[Object.keys(pkg.bin)[0]] || '';
        }
        if (!mainEntry) {
          var jsCandidate = files.filter(function (f) { return /^(dist\/|src\/)?(index|server|main)\.(m|c)?js$/i.test(f.path); })[0] ||
            files.filter(function (f) { return /\.(m|c)?js$/i.test(f.path); })[0];
          mainEntry = jsCandidate ? jsCandidate.path : 'index.js';
        }
        mainEntry = mainEntry.replace(/^\.\//, '');
        if (!detectedCmd) {
          detectedCmd = 'node';
          detectedArgs = [mainEntry];
        }
        var hasDeps = pkg.dependencies && Object.keys(pkg.dependencies).length > 0;
        detectedInstall = hasDeps ? 'npm install --omit=dev' : '';
        detectedRuntime = 'Node.js';
        detectedSummary = '检测到 package.json (' + (pkg.name || 'node-mcp') + ')，入口 ' + mainEntry + (hasDeps ? '，含外部依赖' : '，零外部依赖');
      } catch (_) {}
    } else if (pyProjectFile || reqFile) {
      if (pyProjectFile && pyProjectFile.encoding === 'utf8') {
        var nameM = pyProjectFile.content.match(/name\s*=\s*["']([^"']+)["']/);
        var verM = pyProjectFile.content.match(/version\s*=\s*["']([^"']+)["']/);
        var descM = pyProjectFile.content.match(/description\s*=\s*["']([^"']+)["']/);
        if (nameM) detectedName = nameM[1];
        if (verM) detectedVersion = verM[1];
        if (descM) detectedDesc = descM[1];
      }
      var pyCandidate = files.filter(function (f) { return /(server|main|app|__main__)\.py$/i.test(f.path); })[0] ||
        files.filter(function (f) { return /\.py$/i.test(f.path); })[0];
      var pyEntry = pyCandidate ? pyCandidate.path : 'server.py';
      if (!detectedCmd) {
        detectedCmd = pyProjectFile ? 'uv' : 'python3';
        detectedArgs = pyProjectFile ? ['run', pyEntry] : [pyEntry];
      }
      detectedInstall = pyProjectFile ? 'uv sync' : 'pip install -r requirements.txt';
      detectedRuntime = pyProjectFile ? 'Python / uv' : 'Python 3';
      detectedSummary = '检测到 ' + (pyProjectFile ? 'pyproject.toml' : 'requirements.txt') + '，入口 ' + pyEntry;
    } else if (!detectedCmd) {
      var anyJs = files.filter(function (f) { return /\.(m|c)?js$/i.test(f.path); })[0];
      var anyPy = files.filter(function (f) { return /\.py$/i.test(f.path); })[0];
      if (anyJs) {
        detectedName = detectedName || anyJs.path.replace(/\.(m|c)?js$/i, '');
        detectedCmd = 'node';
        detectedArgs = [anyJs.path];
        detectedRuntime = 'Node.js 脚本';
        detectedSummary = '检测到 JavaScript 入口文件 ' + anyJs.path;
      } else if (anyPy) {
        detectedName = detectedName || anyPy.path.replace(/\.py$/i, '');
        detectedCmd = 'python3';
        detectedArgs = [anyPy.path];
        detectedRuntime = 'Python 脚本';
        detectedSummary = '检测到 Python 入口文件 ' + anyPy.path;
      } else {
        detectedName = detectedName || files[0].path.replace(/\.[^.]+$/, '');
        detectedSummary = '已读取 ' + files.length + ' 个文件，请在高级配置中确认启动命令';
      }
    }

    draft.name = detectedName || 'local-mcp';
    draft.slug = slugify(draft.name) || 'local-mcp';
    draft.slugTouched = false;
    draft.version = detectedVersion || '1.0.0';
    draft.description = detectedDesc || '';
    draft.command = detectedCmd;
    draft.argsText = formatArgsString(detectedArgs);
    draft.installCmd = detectedInstall;
    draft.detectedRuntime = detectedRuntime;
    draft.detectedSummary = detectedSummary;
    draft.sourceLabel = (rootFolder || draft.name) + ' (' + files.length + ' 个文件)';
    if (detectedEnv) {
      setDraftEnvFromObject(draft, detectedEnv, settings);
    }
  }

  function setDraftEnvFromObject(draft, envObj, settings) {
    var maskDefault = !settings || settings.maskSecretsByDefault !== false;
    draft.envRows = Object.keys(envObj || {}).map(function (k) {
      return {
        id: 'env_' + (envRowSeq++),
        key: k,
        value: String(envObj[k] == null ? '' : envObj[k]),
        masked: maskDefault
      };
    });
  }

  function applyRemoteStagedArchive(draft, remoteArchivePath, fileName, sizeBytes, channelLabel, container, ctx) {
    var baseName = fileName || String(remoteArchivePath || '').split(/[\\/]/).pop() || 'package.tar.gz';
    draft.activeTab = 'files';
    draft.sourceType = 'archive';
    draft.archiveName = baseName;
    draft.archiveFile = null;
    draft.archiveBase64 = '';
    draft.remoteArchivePath = remoteArchivePath;
    draft.archiveSize = Number(sizeBytes) || 0;
    draft.files = [];
    draft.skippedCount = 0;
    draft.sourceLabel = baseName;
    draft.detectedRuntime = channelLabel || 'SSH 通道已落盘';
    var verMatch = baseName.match(/v?(\d+\.\d+(?:\.\d+)?)/i);
    var cleanName = baseName.replace(/\.(zip|tgz|tar\.gz|tar)$/i, '').replace(/[-_]?v?\d+\.\d+(?:\.\d+)?$/i, '');
    draft.name = cleanName || 'custom-mcp';
    if (!draft.slugTouched || !draft.slug) draft.slug = slugify(draft.name) || 'custom';
    if (verMatch) draft.version = verMatch[1].split('.').length === 2 ? verMatch[1] + '.0' : verMatch[1];
    if (!draft.command || (draft.command === 'node' && draft.argsText === 'index.js')) {
      draft.command = 'auto';
      draft.argsText = '';
    }
    draft.detectedSummary =
      '服务端路径就绪: ' + remoteArchivePath + (sizeBytes ? ' (' + formatBytes(sizeBytes) + ')' : '') + ' · 点击开始部署即可直接在服务端原地解包并自动识别 deploy.sh / 启动入口';
    syncIdentityInputs(container);
    renderUploadPanels(container, ctx);
  }

  function discoverLocalDeployerBridge() {
    var ports = [17880, 17881, 17882, 17883];
    var idx = 0;
    function tryPort() {
      if (idx >= ports.length) return Promise.resolve(null);
      var base = 'http://127.0.0.1:' + ports[idx++];
      var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      var t = ctrl ? setTimeout(function () { ctrl.abort(); }, 900) : null;
      return fetch(base + '/api/info', { method: 'GET', signal: ctrl ? ctrl.signal : undefined })
        .then(function (r) {
          if (t) clearTimeout(t);
          if (!r.ok) return tryPort();
          return r.json().then(function (d) {
            return (d && d.ok) ? base : tryPort();
          });
        })
        .catch(function () {
          if (t) clearTimeout(t);
          return tryPort();
        });
    }
    return tryPort();
  }

  function getSelectedOrDefaultTargetServer(state, draft) {
    var servers = state.servers || [];
    var firstSelId = (draft && Array.isArray(draft.selectedServerIds) && draft.selectedServerIds[0]) || state.activeServerId;
    return (
      servers.find(function (s) { return s.id === firstSelId; }) ||
      servers.find(function (s) { return s.isDefault; }) ||
      servers[0] ||
      null
    );
  }

  function triggerSshChannelUpload(container, ctx) {
    var state = getStateSafe(ctx);
    var draft = ensureDraft(state);
    if (draft.sshUploading) {
      toast(ctx, '当前已有 SSH 通道传输任务正在进行中', 'info');
      return;
    }
    var targetSrv = getSelectedOrDefaultTargetServer(state, draft);
    if (!targetSrv) {
      toast(ctx, '请先选择目标服务器节点', 'warning');
      return;
    }

    discoverLocalDeployerBridge().then(function (bridgeBase) {
      if (!bridgeBase) {
        // Fallback: open guided SCP command + server staged archive picker modal
        openRemoteArchivePickerModal(container, ctx, true);
        return;
      }

      toast(ctx, '已连接本机 Deployer SSH 通道，请在弹出的系统窗口中选择离线包...', 'info');
      fetch(bridgeBase + '/api/local/pick-file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      })
        .then(function (r) { return r.json(); })
        .then(function (picked) {
          if (!picked || !picked.ok) {
            throw new Error((picked && picked.error) || '唤起本机文件选择器失败');
          }
          if (picked.canceled) return null;

          draft.sshUploading = true;
          draft.sshUploadProgress = 3;
          draft.sshUploadText = '正在通过本机 OpenSSH SCP 直传 ' + picked.fileName + ' (' + formatBytes(picked.sizeBytes) + ')...';
          renderUploadSourceBody(container);

          return fetch(bridgeBase + '/api/ssh/upload-package', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              localFilePath: picked.filePath,
              host: targetSrv.host || window.location.hostname,
              sshPort: targetSrv.sshPort || 22,
              sshUser: targetSrv.sshUser || 'root',
              deployRoot: targetSrv.deployRoot || '/opt/mcp-relay'
            })
          })
            .then(function (r) { return r.json(); })
            .then(function (jobRes) {
              if (!jobRes || !jobRes.ok || !jobRes.jobId) {
                throw new Error((jobRes && jobRes.error) || '启动 SSH 通道传输失败');
              }
              if (pageState.sshPollTimer) {
                window.clearTimeout(pageState.sshPollTimer);
                pageState.sshPollTimer = null;
              }
              return new Promise(function (resolve, reject) {
                function poll() {
                  pageState.sshPollTimer = null;
                  if (!pageState.mountedContainer) {
                    reject(new Error('页面已卸载，已停止轮询'));
                    return;
                  }
                  fetch(bridgeBase + '/api/ssh/upload-package/' + encodeURIComponent(jobRes.jobId))
                    .then(function (r) { return r.json(); })
                    .then(function (st) {
                      if (!pageState.mountedContainer) return;
                      if (!st || !st.ok) {
                        reject(new Error((st && st.error) || '查询 SSH 传输进度失败'));
                        return;
                      }
                      draft.sshUploadProgress = st.percent || 5;
                      var sentMb = ((st.sentBytes || 0) / (1024 * 1024)).toFixed(1);
                      var totMb = ((st.totalBytes || 0) / (1024 * 1024)).toFixed(1);
                      draft.sshUploadText =
                        'SSH 加密通道直传 ' + st.fileName + ': ' + sentMb + ' / ' + totMb + ' MB' +
                        (st.speedMbps ? ' · ' + st.speedMbps + ' MB/s' : '');
                      if (pageState.mountedContainer) {
                        renderUploadSourceBody(pageState.mountedContainer);
                      }

                      if (st.status === 'done') {
                        resolve(st);
                      } else if (st.status === 'failed') {
                        reject(new Error(st.error || 'SSH 通道传输失败'));
                      } else {
                        pageState.sshPollTimer = window.setTimeout(poll, 1000);
                      }
                    })
                    .catch(reject);
                }
                pageState.sshPollTimer = window.setTimeout(poll, 800);
              });
            });
        })
        .then(function (doneJob) {
          draft.sshUploading = false;
          if (!doneJob) {
            renderUploadSourceBody(container);
            return;
          }
          applyRemoteStagedArchive(
            draft,
            doneJob.remoteArchivePath,
            doneJob.fileName,
            doneJob.totalBytes,
            '⚡ SSH 通道已直传 (' + (doneJob.speedMbps || '--') + ' MB/s)',
            container,
            ctx
          );
          toast(ctx, 'SSH 通道直传完成：' + doneJob.fileName + '，点击「开始部署」即可原地解包上线！', 'success');
        })
        .catch(function (err) {
          draft.sshUploading = false;
          renderUploadSourceBody(container);
          toast(ctx, 'SSH 通道直传失败: ' + (err && err.message ? err.message : err), 'error');
        });
    });
  }

  function openRemoteArchivePickerModal(container, ctx, showSshGuide) {
    if (!ctx || !ctx.ui || typeof ctx.ui.openModal !== 'function') return;
    var state = getStateSafe(ctx);
    var draft = ensureDraft(state);
    var targetSrv = getSelectedOrDefaultTargetServer(state, draft);
    var deployRoot = (targetSrv && targetSrv.deployRoot) || '/opt/mcp-relay';
    var uploadsDir = deployRoot.replace(/\/+$/, '') + '/uploads';
    var hostForScp = (targetSrv && targetSrv.host) || window.location.hostname || 'server-ip';
    var sshPort = Number(targetSrv && targetSrv.sshPort) || 22;
    var sshUser = (targetSrv && targetSrv.sshUser) || 'root';
    var scpCmd =
      'scp' + (sshPort !== 22 ? ' -P ' + sshPort : '') +
      ' "D:\\path\\to\\your_mcp_bundle.tar.gz" ' +
      sshUser + '@' + hostForScp + ':' + uploadsDir + '/';

    ctx.ui.openModal({
      title: showSshGuide ? '通过本机 SSH / SCP 通道或服务端路径挂载大包' : '挂载服务端已上传归档包 / 本地路径',
      subtitle: '支持任意 GB 级超大离线包（如 DVT / 自带 JDK 或虚拟环境归档包），零浏览器内存开销',
      width: 620,
      render: function (bodyEl, close) {
        bodyEl.innerHTML =
          '<div style="display:flex;flex-direction:column;gap:14px;">' +
          (showSshGuide
            ? '<div style="padding:12px 14px;border-radius:9px;background:var(--accent-soft);border:1px solid var(--border-accent);font-size:12.5px;line-height:1.6;color:var(--text-primary);">' +
              '  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:4px;"><span style="font-weight:600;">方式 A：启动本机 <code class="mh-mono">agent-nexus-deployer.exe</code> 即可一键弹窗选文件走 SSH 直传</span><a class="wb-btn wb-btn-sm wb-btn-primary" href="/downloads/agent-nexus-deployer.exe" download="agent-nexus-deployer.exe" style="text-decoration:none"><span class="material-symbols-outlined" style="font-size:14px">download</span><span>下载本机助手 EXE</span></a></div>' +
              '  <div style="color:var(--text-secondary);">检测到本机 <code class="mh-mono">127.0.0.1:17880</code> 未运行 Deployer。你可双击打开 <code class="mh-mono">agent-nexus-deployer.exe</code> 后重新点击「走 SSH 通道直传」，或直接在终端执行下方 <code class="mh-mono">scp</code> 命令（也可以直接点页面上的「选择文件/大包」走 10GB 网页二进制流直传）：</div>' +
              '  <div style="display:flex;align-items:center;gap:8px;margin-top:8px;">' +
              '    <input type="text" class="wb-input mh-mono" readonly value="' + esc(scpCmd) + '" style="flex:1;font-size:11.5px;" />' +
              '    <button type="button" class="wb-btn wb-btn-sm" data-modal-copy-scp>复制 SCP 命令</button>' +
              '  </div>' +
              '</div>'
            : '') +
          '<div>' +
          '  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">' +
          '    <span style="font-size:12.5px;font-weight:600;color:var(--text-primary);">服务端 <code class="mh-mono">' + esc(uploadsDir) + '</code> 已上传归档包</span>' +
          '    <button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-modal-refresh-uploads>刷新列表</button>' +
          '  </div>' +
          '  <div data-modal-uploads-list style="max-height:180px;overflow:auto;border:1px solid var(--border-default);border-radius:8px;padding:8px;background:var(--bg-inset);font-size:12px;color:var(--text-muted);">正在扫描服务端上传目录...</div>' +
          '</div>' +
          '<div>' +
          '  <label style="display:block;font-size:12.5px;font-weight:600;color:var(--text-primary);margin-bottom:6px;">或直接填写服务器上任意位置的归档包路径 (.tar.gz / .tgz / .zip / .tar)</label>' +
          '  <input type="text" class="wb-input mh-mono" data-modal-remote-path placeholder="例如: ' + esc(uploadsDir) + '/dvt_mcp.tar.gz 或 /root/dvt_mcp.tar.gz" value="' + esc(draft.remoteArchivePath || '') + '" />' +
          '</div>' +
          '<div style="display:flex;justify-content:flex-end;gap:10px;margin-top:4px;">' +
          '  <button type="button" class="wb-btn wb-btn-ghost" data-modal-cancel>取消</button>' +
          '  <button type="button" class="wb-btn wb-btn-primary" data-modal-apply-path>挂载此服务端路径</button>' +
          '</div>' +
          '</div>';

        var listEl = bodyEl.querySelector('[data-modal-uploads-list]');
        var pathInp = bodyEl.querySelector('[data-modal-remote-path]');

        function loadList() {
          if (!ctx.adapter || typeof ctx.adapter.listUploadedArchives !== 'function' || !targetSrv) {
            listEl.innerHTML = '暂无可扫描的目标节点';
            return;
          }
          listEl.innerHTML = '正在读取 ' + esc(uploadsDir) + ' ...';
          ctx.adapter.listUploadedArchives(targetSrv).then(function (res) {
            var files = (res && res.files) || [];
            if (!files.length) {
              listEl.innerHTML = '目录为空（将文件通过 SSH / SCP 传至 ' + esc(uploadsDir) + ' 后点刷新即可直接点选）';
              return;
            }
            listEl.innerHTML = files.map(function (f) {
              return (
                '<div data-pick-staged="' + esc(f.remoteArchivePath) + '" data-pick-name="' + esc(f.fileName) + '" data-pick-size="' + esc(String(f.sizeBytes || 0)) + '" style="display:flex;align-items:center;justify-content:space-between;padding:7px 10px;border-radius:6px;cursor:pointer;border:1px solid transparent;margin-bottom:4px;background:var(--bg-card);">' +
                '  <span class="mh-mono" style="color:var(--text-primary);font-weight:500;">' + esc(f.fileName) + '</span>' +
                '  <span style="color:var(--text-secondary);">' + esc(formatBytes(f.sizeBytes || 0)) + ' · 点击选用</span>' +
                '</div>'
              );
            }).join('');
          }).catch(function (err) {
            listEl.innerHTML = '读取失败: ' + esc((err && err.message) || '');
          });
        }

        loadList();

        var copyBtn = bodyEl.querySelector('[data-modal-copy-scp]');
        if (copyBtn) {
          copyBtn.addEventListener('click', function () {
            copyText(ctx, scpCmd, '已复制 SCP 上传命令');
          });
        }
        bodyEl.querySelector('[data-modal-refresh-uploads]').addEventListener('click', loadList);
        bodyEl.querySelector('[data-modal-cancel]').addEventListener('click', close);

        listEl.addEventListener('click', function (ev) {
          var row = ev.target.closest('[data-pick-staged]');
          if (!row) return;
          var p = row.getAttribute('data-pick-staged');
          var n = row.getAttribute('data-pick-name');
          var sz = Number(row.getAttribute('data-pick-size')) || 0;
          applyRemoteStagedArchive(draft, p, n, sz, '服务端已落盘包', container, ctx);
          toast(ctx, '已选用服务端归档包: ' + n, 'success');
          close();
        });

        bodyEl.querySelector('[data-modal-apply-path]').addEventListener('click', function () {
          var val = String(pathInp.value || '').trim();
          if (!val) {
            toast(ctx, '请填写或点选服务端归档包路径', 'warning');
            return;
          }
          var fname = val.split(/[\\/]/).pop();
          applyRemoteStagedArchive(draft, val, fname, 0, '服务端指定路径', container, ctx);
          toast(ctx, '已挂载服务端归档路径: ' + val, 'success');
          close();
        });
      }
    });
  }

  function loadSampleEchoPackage(container, ctx) {
    var state = getStateSafe(ctx);
    var draft = ensureDraft(state);
    var sampleFiles = [
      {
        path: 'package.json',
        content: SAMPLE_ECHO_PACKAGE_JSON,
        encoding: 'utf8',
        size: SAMPLE_ECHO_PACKAGE_JSON.length
      },
      {
        path: 'index.js',
        content: SAMPLE_ECHO_INDEX_JS,
        encoding: 'utf8',
        size: SAMPLE_ECHO_INDEX_JS.length
      }
    ];
    draft.activeTab = 'files';
    draft.sourceType = 'files';
    draft.archiveName = '';
    draft.archiveBase64 = '';
    draft.archiveFile = null;
    draft.remoteArchivePath = '';
    draft.archiveSize = 0;
    draft.files = sampleFiles;
    draft.skippedCount = 0;
    applyDetectedFilesMetadata(draft, sampleFiles, 'echo-tools-mcp', state.settings);
    draft.transport = 'stdio';
    draft.bridgeMode = state.settings.defaultBridgeMode || 'auto-http';
    draft.envRows = [
      {
        id: 'env_' + (envRowSeq++),
        key: 'NODE_ENV',
        value: 'production',
        masked: false
      }
    ];
    syncIdentityInputs(container);
    renderUploadPanels(container, ctx);
    toast(ctx, '已载入零依赖示例包 echo-tools-mcp（可直接部署并实测 Live Agent 握手与工具调用）', 'success');
  }

  /* =========================================================================
   * 6. mcp.json Parser & Git / npx / uvx Auto-Derivation
   * ========================================================================= */

  function parseMcpJsonText(raw) {
    var trimmed = String(raw || '').trim();
    if (!trimmed) return { entries: [], error: '' };
    try {
      var parsed = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { entries: [], error: '顶层必须是 JSON 对象（例如 {"mcpServers": { ... }}）' };
      }
      var map = parsed.mcpServers || parsed.servers;
      var entries = [];
      if (map && typeof map === 'object' && !Array.isArray(map)) {
        Object.keys(map).forEach(function (key) {
          var cfg = map[key];
          if (cfg && typeof cfg === 'object') {
            entries.push(normalizeMcpJsonEntry(key, cfg));
          }
        });
      } else if (parsed.command || parsed.url || parsed.serverUrl) {
        entries.push(normalizeMcpJsonEntry(parsed.name || 'custom-mcp', parsed));
      } else {
        return { entries: [], error: '未找到 mcpServers / servers 字典或有效的 command/url 字段' };
      }
      if (!entries.length) {
        return { entries: [], error: 'mcpServers 中没有可部署的服务条目' };
      }
      return { entries: entries, error: '' };
    } catch (err) {
      return { entries: [], error: 'JSON 语法错误: ' + (err && err.message ? err.message : String(err)) };
    }
  }

  function normalizeMcpJsonEntry(key, cfg) {
    var url = cfg.url || cfg.serverUrl || '';
    var transport = 'stdio';
    if (url) {
      transport = /\/sse(\?|$)/i.test(url) ? 'sse' : 'streamable-http';
    } else if (cfg.transport === 'sse' || cfg.transport === 'streamable-http') {
      transport = cfg.transport;
    }
    return {
      key: key,
      command: cfg.command ? String(cfg.command) : '',
      args: Array.isArray(cfg.args) ? cfg.args.map(String) : [],
      env: cfg.env && typeof cfg.env === 'object' ? cfg.env : {},
      url: url,
      transport: transport
    };
  }

  function applyMcpJsonEntry(draft, entry, settings) {
    if (!entry) return;
    draft.sourceType = 'mcp-json';
    draft.mcpJsonSelectedKey = entry.key;
    draft.name = entry.key.indexOf('mcp') === -1 ? entry.key + '-mcp' : entry.key;
    draft.slug = slugify(entry.key) || 'mcp-service';
    draft.slugTouched = false;
    draft.command = entry.command || '';
    draft.argsText = formatArgsString(entry.args || []);
    draft.installCmd = '';
    draft.transport = entry.transport || 'stdio';
    if (draft.transport === 'stdio' && draft.bridgeMode === 'passthrough') {
      draft.bridgeMode = (settings && settings.defaultBridgeMode) || 'auto-http';
    }
    draft.sourceLabel = 'mcp.json (' + entry.key + ')';
    draft.description = '通过 mcp.json 导入的远程托管 MCP 服务';
    setDraftEnvFromObject(draft, entry.env, settings);
  }

  function deriveFromPackageSpec(draft) {
    var spec = String(draft.pkgSpec || '').trim();
    var extra = parseArgsString(draft.pkgExtraArgs);
    draft.sourceType = 'package';
    if (!spec) {
      draft.sourceLabel = '';
      return;
    }
    if (draft.pkgKind === 'npx') {
      draft.command = 'npx';
      draft.argsText = formatArgsString(['-y', spec].concat(extra));
      draft.installCmd = '';
      var npxBase = spec.replace(/^@[^/]+\//, '').replace(/@[^@]+$/, '');
      draft.name = npxBase.indexOf('mcp') === -1 ? npxBase + '-mcp' : npxBase;
      if (!draft.slugTouched) draft.slug = slugify(npxBase) || 'npx-mcp';
      draft.sourceLabel = 'npx ' + spec;
      draft.description = '通过 npx 动态拉取并托管运行的 MCP 服务';
    } else if (draft.pkgKind === 'uvx') {
      draft.command = 'uvx';
      draft.argsText = formatArgsString([spec].concat(extra));
      draft.installCmd = '';
      var uvxBase = spec.replace(/[=<>!~].*$/, '');
      draft.name = uvxBase.indexOf('mcp') === -1 ? uvxBase + '-mcp' : uvxBase;
      if (!draft.slugTouched) draft.slug = slugify(uvxBase) || 'uvx-mcp';
      draft.sourceLabel = 'uvx ' + spec;
      draft.description = '通过 uvx 隔离 Python 环境托管运行的 MCP 服务';
    } else {
      var repoName = spec.replace(/\/+$/, '').split('/').pop().replace(/\.git$/i, '') || 'git-mcp';
      var branchPart = draft.pkgGitBranch ? ' -b ' + draft.pkgGitBranch.trim() : '';
      draft.installCmd = 'git clone --depth 1' + branchPart + ' ' + spec + ' . && (test -f package.json && npm install --omit=dev || true)';
      draft.command = 'node';
      draft.argsText = extra.length ? formatArgsString(extra) : 'index.js';
      draft.name = repoName.indexOf('mcp') === -1 ? repoName + '-mcp' : repoName;
      if (!draft.slugTouched) draft.slug = slugify(repoName) || 'git-mcp';
      draft.sourceLabel = 'git ' + repoName;
      draft.description = '从 Git 仓库拉取并部署的 MCP 服务 (' + spec + ')';
    }
  }

  /* =========================================================================
   * 7. Pre-flight Validation
   * ========================================================================= */

  function validatePreflight(draft, state) {
    var selectedServers = draft.selectedServerIds
      .map(function (id) { return findServer(state, id); })
      .filter(Boolean);

    var bareServers = selectedServers.filter(function (s) { return s.agentState === 'bare'; });
    var offlineServers = selectedServers.filter(function (s) { return s.agentState === 'offline'; });
    var allReady = selectedServers.length > 0 && bareServers.length === 0 && offlineServers.length === 0;

    // 1. Source / Command readiness
    var sourceOk = false;
    var sourceStatus = 'pass';
    var sourceText = '代码包与入口就绪';
    if (draft.activeTab === 'files') {
      sourceOk = draft.files.length > 0 || !!draft.archiveFile || !!draft.remoteArchivePath || !!draft.archiveBase64 || !!draft.command.trim();
      if (!sourceOk) {
        sourceStatus = 'pending';
        sourceText = '待选择本地包或示例';
      }
    } else if (draft.activeTab === 'mcp-json') {
      sourceOk = !draft.mcpJsonError && draft.mcpJsonEntries.length > 0 && !!draft.command.trim();
      if (draft.mcpJsonError) {
        sourceStatus = 'fail';
        sourceText = 'mcp.json 格式错误';
      } else if (!sourceOk) {
        sourceStatus = 'pending';
        sourceText = '待粘贴有效 mcp.json';
      }
    } else {
      sourceOk = !!draft.pkgSpec.trim() && !!draft.command.trim();
      if (!sourceOk) {
        sourceStatus = 'pending';
        sourceText = '待输入包名或 Git 地址';
      }
    }

    // 2. Target nodes Agent Ready
    var nodeStatus = 'pass';
    var nodeText = '目标节点就绪 (' + selectedServers.length + ')';
    if (selectedServers.length === 0) {
      nodeStatus = 'pending';
      nodeText = '待选择目标节点';
    } else if (bareServers.length > 0) {
      nodeStatus = 'warn';
      nodeText = bareServers[0].name + ' 需初始化 Agent';
    } else if (offlineServers.length > 0) {
      nodeStatus = 'fail';
      nodeText = offlineServers[0].name + ' 节点离线';
    }

    // 3. Slug validation & conflict check
    var slugVal = String(draft.slug || '').trim();
    var slugSyntaxOk = /^[a-z0-9][a-z0-9-]{0,47}$/.test(slugVal);
    var conflictingMcps = [];
    if (slugSyntaxOk && selectedServers.length > 0) {
      conflictingMcps = state.mcps.filter(function (m) {
        return m.slug === slugVal && draft.selectedServerIds.indexOf(m.serverId) !== -1;
      });
    }
    var slugStatus = !slugVal ? 'pending' : !slugSyntaxOk ? 'fail' : conflictingMcps.length > 0 ? 'warn' : 'pass';
    var slugText = !slugVal
      ? '待填写路由 Slug'
      : !slugSyntaxOk
      ? 'Slug 仅支持小写字母/数字/-'
      : conflictingMcps.length > 0
      ? 'Slug 已有实例（覆盖升级）'
      : 'Slug 路由校验通过';

    // 4. Required fields
    var fieldsOk = Boolean(draft.name.trim() && slugSyntaxOk && (draft.command.trim() || draft.transport !== 'stdio'));
    var fieldsStatus = fieldsOk ? 'pass' : 'pending';
    var fieldsText = fieldsOk ? '必填参数完整' : '待补充服务名与命令';

    var checks = [
      { id: 'source', status: sourceStatus, text: sourceText },
      { id: 'nodes', status: nodeStatus, text: nodeText },
      { id: 'slug', status: slugStatus, text: slugText },
      { id: 'fields', status: fieldsStatus, text: fieldsText }
    ];

    var canDeploy = sourceOk && allReady && slugSyntaxOk && fieldsOk && pageState.pipeline.status !== 'running';

    return {
      checks: checks,
      canDeploy: canDeploy,
      selectedServers: selectedServers,
      bareServers: bareServers,
      offlineServers: offlineServers,
      hasConflict: conflictingMcps.length > 0
    };
  }

  /* =========================================================================
   * 8. Rendering Functions (Slot-based, Zero Focus Loss)
   * ========================================================================= */

  function renderPageSkeleton(container) {
    container.innerHTML =
      '<div class="mh-root">' +
      '  <div class="mh-workspace-bar">' +
      '    <div class="mh-ws-tabs" role="tablist" aria-label="工作区视图">' +
      '      <button type="button" class="mh-ws-tab is-active" data-workspace-tab="runtime" role="tab" aria-selected="true">运行态服务</button>' +
      '      <button type="button" class="mh-ws-tab" data-workspace-tab="deploy" role="tab" aria-selected="false">上传与部署</button>' +
      '    </div>' +
      '    <div class="mh-ws-status" data-slot="ws-status"></div>' +
      '  </div>' +
      '  <div class="mh-pane" data-pane="runtime">' +
      '    <section data-slot="kpi"></section>' +
      '    <section class="mh-runtime-section">' +
      '      <div class="mh-toolbar">' +
      '        <div class="mh-toolbar-left">' +
      '          <h2 class="mh-section-title">远程 MCP 工作状态</h2>' +
      '          <span data-slot="runtime-count" class="mh-toolbar-count"></span>' +
      '        </div>' +
      '        <div class="mh-toolbar-right">' +
      '          <div class="mh-search-box">' +
      '            <span class="material-symbols-outlined">search</span>' +
      '            <input type="text" class="mh-toolbar-input" data-filter="search" placeholder="过滤服务名称..." autocomplete="off" />' +
      '          </div>' +
      '          <select class="mh-toolbar-select" data-filter="server" aria-label="按节点筛选"></select>' +
      '          <select class="mh-toolbar-select" data-filter="status" aria-label="按状态筛选">' +
      '            <option value="all">全部状态</option>' +
      '            <option value="running">运行中</option>' +
      '            <option value="stopped">已停止</option>' +
      '            <option value="degraded">告警</option>' +
      '          </select>' +
      '          <button type="button" class="mh-btn mh-btn-toolbar" data-action="toggle-auto-refresh" title="每 5 秒自动从服务端同步 MCP 调用次数、P95 延迟、内存与实时日志">' +
      '            <span class="mh-ws-dot is-emerald" data-role="auto-refresh-dot"></span>' +
      '            <span data-role="auto-refresh-label">自动刷新 5s</span>' +
      '          </button>' +
      '          <button type="button" class="mh-btn mh-btn-toolbar" data-action="sync-remote" title="立即从远端 Agent 拉取最新 MCP 实例与调用指标">' +
      '            <span class="material-symbols-outlined" data-role="sync-icon" style="font-size:15px;">sync</span>' +
      '            <span>同步</span>' +
      '          </button>' +
      '          <button type="button" class="mh-btn mh-btn-toolbar" data-action="open-migration-modal" title="整机压缩包导出 (.tar.gz) 与跨服务器一键重部署">' +
      '            <span class="material-symbols-outlined" style="font-size:15px;color:var(--accent);">folder_zip</span>' +
      '            <span>导出全部 / 迁移</span>' +
      '          </button>' +
      '          <div data-slot="view-switch"></div>' +
      '        </div>' +
      '      </div>' +
      '      <div data-slot="super-gateway" style="display:none;"></div>' +
      '      <div data-slot="runtime-matrix"></div>' +
      '    </section>' +
      '  </div>' +
      '  <div class="mh-pane is-hidden" data-pane="deploy">' +
      '    <section class="mh-deploy-split">' +
      '      <div class="mh-panel" id="mh-upload-panel">' +
      '        <div class="mh-panel-head">' +
      '          <h2 class="mh-panel-title">' +
      '            <span class="material-symbols-outlined">upload_file</span>' +
      '            <span>本地 MCP 上传与分发</span>' +
      '          </h2>' +
      '          <div data-slot="upload-tabs"></div>' +
      '        </div>' +
      '        <div data-slot="upload-source-body"></div>' +
      '        <div class="mh-identity-grid">' +
      '          <div>' +
      '            <label class="mh-field-label"><span>MCP 服务名称</span></label>' +
      '            <input type="text" class="mh-input" data-input="name" placeholder="例如 echo-tools-mcp" autocomplete="off" />' +
      '          </div>' +
      '          <div>' +
      '            <label class="mh-field-label"><span>网关路由 Slug</span><span data-slot="slug-hint" class="mh-mono" style="font-size:10.5px;color:var(--text-muted);">/mcp/:slug</span></label>' +
      '            <input type="text" class="mh-input mh-mono" data-input="slug" placeholder="例如 echo-tools" autocomplete="off" />' +
      '          </div>' +
      '          <div>' +
      '            <label class="mh-field-label"><span>版本号</span></label>' +
      '            <input type="text" class="mh-input mh-mono" data-input="version" placeholder="1.0.0" autocomplete="off" />' +
      '          </div>' +
      '        </div>' +
      '        <div data-slot="upload-servers"></div>' +
      '        <div data-slot="upload-protocol"></div>' +
      '        <div data-slot="gateway-preview"></div>' +
      '        <div data-slot="upload-advanced"></div>' +
      '        <div class="mh-upload-footer">' +
      '          <div data-slot="preflight" class="mh-preflight-strip"></div>' +
      '          <div class="mh-upload-cta-row">' +
      '            <span class="mh-mono" style="font-size:11.5px;color:var(--text-muted);" data-slot="deploy-hint">支持单节点或多节点并发下发</span>' +
      '            <div data-slot="deploy-cta" style="display:flex;align-items:center;gap:10px;"></div>' +
      '          </div>' +
      '        </div>' +
      '      </div>' +
      '      <div class="mh-panel" data-slot="pipeline"></div>' +
      '    </section>' +
      '  </div>' +
      '</div>';
  }

  function renderWorkspaceStatus(container, state) {
    if (!container) return;
    var slot = container.querySelector('[data-slot="ws-status"]');
    if (!slot) return;
    var mcps = state.mcps;
    var running = mcps.filter(function (m) { return m.status === 'running'; }).length;
    var degraded = mcps.filter(function (m) { return m.status === 'degraded'; }).length;

    if (pageState.pipeline.status === 'running') {
      slot.innerHTML =
        '<span class="mh-ws-dot is-cyan"></span>' +
        '<span>正在部署 ' + esc(pageState.pipeline.lastDeployedName || 'MCP 服务') + '...</span>';
      return;
    }

    if (mcps.length === 0) {
      slot.innerHTML =
        '<span class="mh-ws-dot is-empty"></span>' +
        '<span style="color:var(--text-muted);">尚未部署服务</span>';
      return;
    }

    if (running > 0) {
      slot.innerHTML =
        '<span class="mh-ws-dot is-emerald"></span>' +
        '<span>' + running + ' 个实例运行中' + (degraded > 0 ? ' · ' + degraded + ' 告警' : '') + '</span>';
      return;
    }

    if (degraded > 0) {
      slot.innerHTML =
        '<span class="mh-ws-dot is-amber"></span>' +
        '<span>' + degraded + ' 个实例告警</span>';
      return;
    }

    slot.innerHTML =
      '<span class="mh-ws-dot is-muted"></span>' +
      '<span style="color:var(--text-muted);">' + mcps.length + ' 个实例已停止</span>';
  }

  function syncWorkspaceTabDOM(container, ctx) {
    if (!container) return;
    var activeTab = pageState.workspaceTab === 'deploy' ? 'deploy' : 'runtime';
    var tabBtns = container.querySelectorAll('[data-workspace-tab]');
    for (var i = 0; i < tabBtns.length; i++) {
      var isAct = tabBtns[i].getAttribute('data-workspace-tab') === activeTab;
      tabBtns[i].classList.toggle('is-active', isAct);
      tabBtns[i].setAttribute('aria-selected', isAct ? 'true' : 'false');
    }
    var runtimePane = container.querySelector('[data-pane="runtime"]');
    var deployPane = container.querySelector('[data-pane="deploy"]');
    if (runtimePane) runtimePane.classList.toggle('is-hidden', activeTab !== 'runtime');
    if (deployPane) deployPane.classList.toggle('is-hidden', activeTab !== 'deploy');
    if (ctx) {
      renderWorkspaceStatus(container, getStateSafe(ctx));
    }
  }

  function switchWorkspaceTab(tab, container, ctx, highlightUpload) {
    var targetContainer = container || pageState.mountedContainer;
    var targetCtx = ctx || pageState.mountedCtx;
    pageState.workspaceTab = tab === 'deploy' ? 'deploy' : 'runtime';
    if (!targetContainer) return;
    syncWorkspaceTabDOM(targetContainer, targetCtx);
    if (pageState.workspaceTab === 'deploy') {
      syncIdentityInputs(targetContainer);
      if (highlightUpload) {
        var panel = document.getElementById('mh-upload-panel');
        if (panel) {
          panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
          panel.classList.remove('mh-highlight-pulse');
          void panel.offsetWidth;
          panel.classList.add('mh-highlight-pulse');
        }
      }
    }
  }

  function syncIdentityInputs(container) {
    var draft = pageState.draft;
    if (!draft || !container) return;
    var nameEl = container.querySelector('[data-input="name"]');
    var slugEl = container.querySelector('[data-input="slug"]');
    var verEl = container.querySelector('[data-input="version"]');
    if (nameEl && document.activeElement !== nameEl) nameEl.value = draft.name || '';
    if (slugEl && document.activeElement !== slugEl) slugEl.value = draft.slug || '';
    if (verEl && document.activeElement !== verEl) verEl.value = draft.version || '1.0.0';
  }

  function renderKpiSlot(container, state) {
    var slot = container.querySelector('[data-slot="kpi"]');
    if (!slot) return;
    var mcps = state.mcps;
    var servers = state.servers;

    var runningMcps = mcps.filter(function (m) { return m.status === 'running'; });
    var readyServers = servers.filter(function (s) { return s.agentState === 'ready'; });
    var totalCalls = mcps.reduce(function (sum, m) { return sum + (Number(m.requests24h) || 0); }, 0);

    var latSource = runningMcps.length ? runningMcps : mcps;
    var latVals = latSource
      .map(function (m) { return Number(m.p95LatencyMs) || 0; })
      .filter(function (v) { return v > 0; });
    var avgP95 = latVals.length
      ? Math.round(latVals.reduce(function (a, b) { return a + b; }, 0) / latVals.length)
      : 0;

    slot.innerHTML =
      '<div class="mh-metric-strip">' +
      '  <div class="mh-metric-item">' +
      '    <div class="mh-metric-label">运行中 MCP</div>' +
      '    <div class="mh-metric-value">' + runningMcps.length + '/' + mcps.length + '</div>' +
      '  </div>' +
      '  <div class="mh-metric-item">' +
      '    <div class="mh-metric-label">Agent 就绪节点</div>' +
      '    <div class="mh-metric-value">' + readyServers.length + '/' + servers.length + '</div>' +
      '  </div>' +
      '  <div class="mh-metric-item">' +
      '    <div class="mh-metric-label">24h 工具调用</div>' +
      '    <div class="mh-metric-value">' + esc(formatCompactNumber(totalCalls)) + '</div>' +
      '  </div>' +
      '  <div class="mh-metric-item">' +
      '    <div class="mh-metric-label">平均 P95 延迟</div>' +
      '    <div class="mh-metric-value">' + (avgP95 > 0 ? avgP95 + '<span class="mh-metric-unit">ms</span>' : '--') + '</div>' +
      '  </div>' +
      '</div>';
  }

  function renderUploadTabs(container) {
    var slot = container.querySelector('[data-slot="upload-tabs"]');
    if (!slot) return;
    var tab = pageState.draft.activeTab;
    slot.innerHTML =
      '<div class="mh-seg" role="tablist">' +
      '  <button type="button" class="mh-seg-btn' + (tab === 'files' ? ' is-active' : '') + '" data-upload-tab="files">本地包 / 目录拖拽</button>' +
      '  <button type="button" class="mh-seg-btn' + (tab === 'mcp-json' ? ' is-active' : '') + '" data-upload-tab="mcp-json">粘贴 mcp.json</button>' +
      '  <button type="button" class="mh-seg-btn' + (tab === 'package' ? ' is-active' : '') + '" data-upload-tab="package">Git / npx / uvx</button>' +
      '</div>';
  }

  function renderUploadSourceBody(container) {
    var slot = container.querySelector('[data-slot="upload-source-body"]');
    if (!slot) return;
    var draft = pageState.draft;

    if (draft.activeTab === 'files') {
      var hasFiles = draft.files.length > 0;
      var hasArchive = !!(draft.archiveFile || draft.remoteArchivePath || draft.archiveBase64);
      var totalSize = hasArchive
        ? draft.archiveSize
        : draft.files.reduce(function (s, f) { return s + (f.size || 0); }, 0);

      var fileListHtml = '';
      if (hasFiles && draft.fileListExpanded) {
        fileListHtml =
          '<div class="mh-file-list">' +
          draft.files
            .map(function (f) {
              return (
                '<div class="mh-file-row">' +
                '  <span class="mh-file-row-path">' + esc(f.path) + '</span>' +
                '  <span style="flex-shrink:0;color:var(--text-muted);">' + esc(formatBytes(f.size)) + (f.encoding === 'base64' ? ' · bin' : '') + '</span>' +
                '</div>'
              );
            })
            .join('') +
          '</div>';
      }

      var sshBannerHtml = '';
      if (draft.sshUploading) {
        var sshPct = Math.min(100, Math.max(2, Number(draft.sshUploadProgress) || 2));
        sshBannerHtml =
          '<div style="margin-top:10px;padding:10px 12px;border-radius:8px;background:var(--accent-soft);border:1px solid var(--border-accent);">' +
          '  <div style="display:flex;align-items:center;justify-content:space-between;font-size:12px;font-weight:600;color:var(--accent);margin-bottom:6px;">' +
          '    <span>⚡ ' + esc(draft.sshUploadText || '正在通过本机 SSH / SCP 加密通道直传至服务端...') + '</span>' +
          '    <span class="mh-mono">' + sshPct + '%</span>' +
          '  </div>' +
          '  <div class="mh-step-progress"><div class="mh-step-progress-fill" style="width:' + sshPct + '%;"></div></div>' +
          '</div>';
      }

      slot.innerHTML =
        '<div class="mh-dropzone" data-role="dropzone">' +
        '  <input type="file" multiple data-role="file-input" style="display:none;" />' +
        '  <input type="file" webkitdirectory directory multiple data-role="dir-input" style="display:none;" />' +
        '  <div class="mh-dropzone-top">' +
        '    <div class="mh-dropzone-info">' +
        '      <div class="mh-dropzone-icon">' +
        '        <span class="material-symbols-outlined">' + (hasFiles || hasArchive ? 'inventory_2' : 'cloud_upload') + '</span>' +
        '      </div>' +
        '      <div style="min-width:0;flex:1;">' +
        (hasFiles || hasArchive
          ? '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
            '  <span class="mh-mono" style="font-size:13px;font-weight:600;color:var(--text-primary);">' + esc(draft.sourceLabel || draft.name) + '</span>' +
            '  <span class="mh-pill is-emerald">已就绪' + (totalSize > 0 ? ' · ' + esc(formatBytes(totalSize)) : '') + '</span>' +
            (draft.detectedRuntime ? '<span class="mh-pill">' + esc(draft.detectedRuntime) + '</span>' : '') +
            (draft.skippedCount > 0 ? '<span class="mh-pill">已忽略 ' + draft.skippedCount + ' 项</span>' : '') +
            '</div>' +
            '<div style="font-size:12px;color:var(--text-secondary);margin-top:4px;">' + esc(draft.detectedSummary) + '</div>'
          : '<div style="font-size:13.5px;font-weight:500;color:var(--text-primary);">拖拽项目目录、源码或超大 .tar.gz / .zip 离线包（支持 10GB 二进制流 &amp; 本机 SSH 直传）</div>' +
            '<div style="font-size:12px;color:var(--text-muted);margin-top:4px;">自动解包并识别 <code class="mh-mono" style="color:var(--text-secondary);">deploy.sh</code> / <code class="mh-mono" style="color:var(--text-secondary);">package.json</code> / <code class="mh-mono" style="color:var(--text-secondary);">pyproject.toml</code> / <code class="mh-mono" style="color:var(--text-secondary);">mcp.json</code></div>') +
        '      </div>' +
        '    </div>' +
        '    <div class="mh-dropzone-actions">' +
        '      <button type="button" class="mh-btn mh-btn-sm" data-action="ssh-channel-upload" style="color:var(--accent);border-color:var(--border-accent);font-weight:600;" title="唤起本机 Deployer 原生文件选择器并通过 OpenSSH SCP 加密通道直传超大包">' +
        '        <span class="material-symbols-outlined" style="font-size:15px;">terminal</span>' +
        '        <span>走 SSH 通道直传</span>' +
        '      </button>' +
        '      <button type="button" class="mh-btn mh-btn-sm" data-action="pick-files"><span class="material-symbols-outlined" style="font-size:15px;">description</span><span>选择文件/大包</span></button>' +
        '      <button type="button" class="mh-btn mh-btn-sm" data-action="pick-dir"><span class="material-symbols-outlined" style="font-size:15px;">folder_open</span><span>选择目录</span></button>' +
        '      <button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-action="pick-remote-archive" title="直接挂载服务器上已上传的离线包路径"><span class="material-symbols-outlined" style="font-size:15px;">dns</span><span>服务端路径</span></button>' +
        (hasFiles
          ? '<button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-action="toggle-file-list">' + (draft.fileListExpanded ? '收起清单' : '查看文件 (' + draft.files.length + ')') + '</button>'
          : '') +
        (hasFiles || hasArchive
          ? '<button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-action="clear-files" title="清空已选文件">清空</button>'
          : '') +
        '    </div>' +
        '  </div>' +
        sshBannerHtml +
        '  <div class="mh-dropzone-foot">' +
        '    <span style="font-size:12px;color:var(--text-muted);">支持数百 MB ~ GB 级离线包（如 DVT / 自带运行时包）：可直接选文件走二进制流，或点「走 SSH 通道直传」</span>' +
        '    <button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-action="load-sample" style="color:var(--accent);border-color:var(--border-accent);">' +
        '      <span class="material-symbols-outlined" style="font-size:15px;">science</span>' +
        '      <span>加载示例包 (echo-tools-mcp)</span>' +
        '    </button>' +
        '  </div>' +
        fileListHtml +
        '</div>';
      return;
    }

    if (draft.activeTab === 'mcp-json') {
      var statusHint = '';
      if (draft.mcpJsonError) {
        statusHint = '<span style="font-size:12px;color:var(--rose);">' + esc(draft.mcpJsonError) + '</span>';
      } else if (draft.mcpJsonEntries.length > 0) {
        statusHint = '<span style="font-size:12px;color:var(--emerald);">解析成功 · 检测到 ' + draft.mcpJsonEntries.length + ' 个服务条目</span>';
      } else {
        statusHint = '<span style="font-size:12px;color:var(--text-muted);">支持 Claude Desktop / Cursor / Antigravity 标准 mcp.json</span>';
      }

      var entriesHtml = '';
      if (draft.mcpJsonEntries.length > 0) {
        entriesHtml =
          '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px;">' +
          '  <span style="font-size:12px;color:var(--text-secondary);">选择要部署的条目:</span>' +
          draft.mcpJsonEntries
            .map(function (ent) {
              var active = ent.key === draft.mcpJsonSelectedKey;
              return (
                '<button type="button" class="mh-server-chip' + (active ? ' is-selected' : '') + '" data-pick-mcp-entry="' + esc(ent.key) + '">' +
                '  <span>' + esc(ent.key) + '</span>' +
                '  <span class="mh-chip-meta">' + esc(ent.command || ent.transport) + '</span>' +
                '</button>'
              );
            })
            .join('') +
          '</div>';
      }

      slot.innerHTML =
        '<div style="display:flex;flex-direction:column;gap:10px;">' +
        '  <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">' +
        '    <div data-slot="mcp-json-status">' + statusHint + '</div>' +
        '    <button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-action="fill-sample-json" style="color:var(--accent);">填入示例 mcp.json</button>' +
        '  </div>' +
        '  <textarea class="mh-textarea" rows="6" data-input="mcp-json" placeholder=\'{"mcpServers": { "filesystem": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "/data"] } }}\'>' + esc(draft.mcpJsonRaw) + '</textarea>' +
        '  <div data-slot="mcp-json-entries">' + entriesHtml + '</div>' +
        '</div>';
      return;
    }

    // Tab 3: Git / npx / uvx
    var placeholder =
      draft.pkgKind === 'npx'
        ? '@modelcontextprotocol/server-everything'
        : draft.pkgKind === 'uvx'
        ? 'mcp-server-fetch'
        : 'https://github.com/org/my-mcp-server.git';

    var cmdPreview = draft.command
      ? '$ ' + draft.command + (draft.argsText ? ' ' + draft.argsText : '')
      : '$ 输入包名或仓库地址后自动推导启动命令';

    slot.innerHTML =
      '<div style="display:flex;flex-direction:column;gap:14px;background:var(--bg-inset);border:1px solid var(--border-default);border-radius:10px;padding:18px;">' +
      '  <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">' +
      '    <div class="mh-seg">' +
      '      <button type="button" class="mh-seg-btn' + (draft.pkgKind === 'npx' ? ' is-active' : '') + '" data-pkg-kind="npx">npx (Node)</button>' +
      '      <button type="button" class="mh-seg-btn' + (draft.pkgKind === 'uvx' ? ' is-active' : '') + '" data-pkg-kind="uvx">uvx (Python)</button>' +
      '      <button type="button" class="mh-seg-btn' + (draft.pkgKind === 'git' ? ' is-active' : '') + '" data-pkg-kind="git">Git 仓库</button>' +
      '    </div>' +
      '    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
      PACKAGE_PRESETS.map(function (p, idx) {
        return '<button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-pkg-preset="' + idx + '" style="font-size:11.5px;padding:4px 9px;">' + esc(p.label) + '</button>';
      }).join('') +
      '    </div>' +
      '  </div>' +
      '  <div class="mh-two-col">' +
      '    <div>' +
      '      <label class="mh-field-label"><span>' + (draft.pkgKind === 'git' ? 'Git 仓库 URL' : '包名称 (' + draft.pkgKind + ')') + '</span></label>' +
      '      <input type="text" class="mh-input mh-mono" data-input="pkg-spec" value="' + esc(draft.pkgSpec) + '" placeholder="' + esc(placeholder) + '" autocomplete="off" />' +
      '    </div>' +
      '    <div>' +
      '      <label class="mh-field-label"><span>' + (draft.pkgKind === 'git' ? '分支 / 启动入口参数 (可选)' : '附加启动参数 (可选)') + '</span></label>' +
      '      <input type="text" class="mh-input mh-mono" data-input="pkg-extra" value="' + esc(draft.pkgExtraArgs) + '" placeholder="' + (draft.pkgKind === 'git' ? 'dist/index.js' : '/data/workspace') + '" autocomplete="off" />' +
      '    </div>' +
      '  </div>' +
      '  <div class="mh-endpoint-bar" data-slot="pkg-cmd-preview">' +
      '    <span class="mh-endpoint-text" style="color:var(--accent);">' + esc(cmdPreview) + '</span>' +
      '    <span class="mh-mcp-proto">' + esc(draft.pkgKind.toUpperCase()) + '</span>' +
      '  </div>' +
      '</div>';
  }

  function renderUploadServers(container, state) {
    var slot = container.querySelector('[data-slot="upload-servers"]');
    if (!slot) return;
    var draft = pageState.draft;
    var validation = validatePreflight(draft, state);

    if (!state.servers.length) {
      slot.innerHTML =
        '<div class="mh-banner is-amber">' +
        '  <div class="mh-banner-main">' +
        '    <span class="material-symbols-outlined">warning</span>' +
        '    <span>当前尚未配置远端 Linux 服务器节点，请先添加服务器。</span>' +
        '  </div>' +
        '  <button type="button" class="mh-btn mh-btn-sm" data-action="goto-servers">前往服务器配置 →</button>' +
        '</div>';
      return;
    }

    var chipsHtml = state.servers
      .map(function (srv) {
        var selected = draft.selectedServerIds.indexOf(srv.id) !== -1;
        var st = getServerStatusMeta(srv.agentState);
        var stateClass = srv.agentState === 'bare' ? ' is-bare' : srv.agentState === 'offline' ? ' is-offline' : '';
        var metaHint = srv.agentState === 'ready' && srv.latencyMs ? srv.latencyMs + 'ms' : st.label;
        return (
          '<button type="button" class="mh-server-chip' + (selected ? ' is-selected' : '') + stateClass + '" data-toggle-server="' + esc(srv.id) + '">' +
          '  <span class="mh-dot ' + st.dot + '"></span>' +
          '  <span>' + esc(srv.name) + '</span>' +
          '  <span class="mh-chip-meta">' + esc(metaHint) + '</span>' +
          '</button>'
        );
      })
      .join('');

    var warningsHtml = '';
    if (validation.bareServers.length > 0) {
      var bare = validation.bareServers[0];
      warningsHtml +=
        '<div class="mh-banner is-amber" style="margin-top:10px;">' +
        '  <div class="mh-banner-main">' +
        '    <span class="material-symbols-outlined">construction</span>' +
        '    <span>节点 <strong class="mh-mono">' + esc(bare.name) + '</strong> 尚未初始化智枢台节点服务（裸机状态），无法直接接收部署。</span>' +
        '  </div>' +
        '  <button type="button" class="mh-btn mh-btn-sm" data-bootstrap-server="' + esc(bare.id) + '" style="border-color:color-mix(in srgb, var(--amber) 45%, transparent);color:var(--amber);">去初始化该节点 Agent →</button>' +
        '</div>';
    }
    if (validation.offlineServers.length > 0) {
      var off = validation.offlineServers[0];
      warningsHtml +=
        '<div class="mh-banner is-rose" style="margin-top:10px;">' +
        '  <div class="mh-banner-main">' +
        '    <span class="material-symbols-outlined">cloud_off</span>' +
        '    <span>节点 <strong class="mh-mono">' + esc(off.name) + '</strong> 当前处于离线状态，请先检查网络或重新测试连通性。</span>' +
        '  </div>' +
        '  <button type="button" class="mh-btn mh-btn-sm" data-inspect-server="' + esc(off.id) + '" style="border-color:color-mix(in srgb, var(--rose) 45%, transparent);color:var(--rose);">前往节点诊断 →</button>' +
        '</div>';
    }

    slot.innerHTML =
      '<div>' +
      '  <div class="mh-field-label">' +
      '    <span>目标 Linux 节点 (支持多选批量分发)</span>' +
      '    <span class="mh-mono" style="font-size:11px;color:var(--text-muted);">已选 ' + draft.selectedServerIds.length + ' / ' + state.servers.length + '</span>' +
      '  </div>' +
      '  <div class="mh-chip-wrap">' + chipsHtml + '</div>' +
      warningsHtml +
      '</div>';
  }

  function renderUploadProtocol(container) {
    var slot = container.querySelector('[data-slot="upload-protocol"]');
    if (!slot) return;
    var draft = pageState.draft;
    var isStdio = draft.transport === 'stdio';

    slot.innerHTML =
      '<div class="mh-two-col">' +
      '  <div>' +
      '    <label class="mh-field-label"><span>MCP 原生传输协议</span><span class="mh-mcp-proto">' + esc(getExposedProtocolLabel(draft.transport, draft.bridgeMode)) + '</span></label>' +
      '    <div class="mh-seg" style="width:100%;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));min-height:40px;align-items:stretch;">' +
      '      <button type="button" class="mh-seg-btn' + (draft.transport === 'stdio' ? ' is-active' : '') + '" data-transport="stdio" style="justify-content:center;">stdio 本地型</button>' +
      '      <button type="button" class="mh-seg-btn' + (draft.transport === 'streamable-http' ? ' is-active' : '') + '" data-transport="streamable-http" style="justify-content:center;">Streamable HTTP</button>' +
      '      <button type="button" class="mh-seg-btn' + (draft.transport === 'sse' ? ' is-active' : '') + '" data-transport="sse" style="justify-content:center;">SSE</button>' +
      '    </div>' +
      '  </div>' +
      '  <div>' +
      (isStdio
        ? '<label class="mh-field-label"><span>远端协议自动桥接</span><span style="font-size:11px;color:var(--text-muted);">Agent 内置 Bridge</span></label>' +
          '<select class="mh-select mh-mono" data-select="bridge-mode">' +
          '  <option value="auto-http"' + (draft.bridgeMode !== 'auto-sse' ? ' selected' : '') + '>stdio → Streamable HTTP (推荐)</option>' +
          '  <option value="auto-sse"' + (draft.bridgeMode === 'auto-sse' ? ' selected' : '') + '>stdio → SSE 兼容模式</option>' +
          '</select>'
        : '<label class="mh-field-label"><span>上游监听端口 (反代直通)</span><span style="font-size:11px;color:var(--text-muted);">passthrough</span></label>' +
          '<input type="number" class="mh-input mh-mono" data-input="upstream-port" min="1024" max="65535" value="' + esc(draft.upstreamPort || 3001) + '" placeholder="3001" />') +
      '  </div>' +
      '</div>';
  }

  function renderGatewayPreview(container, state, ctx) {
    var slot = container.querySelector('[data-slot="gateway-preview"]');
    if (!slot) return;
    var draft = pageState.draft;
    var primarySrv = draft.selectedServerIds.length ? findServer(state, draft.selectedServerIds[0]) : null;
    var url = getExposedUrlPreview(ctx.adapter, primarySrv, draft);
    var extraCount = Math.max(0, draft.selectedServerIds.length - 1);
    var port = primarySrv ? primarySrv.gatewayPort || 8443 : 8443;
    var isTls = !primarySrv || primarySrv.gatewayProtocol !== 'http';

    slot.innerHTML =
      '<div class="mh-gateway-bar">' +
      '  <div class="mh-gateway-url">' +
      '    <span style="color:var(--text-muted);flex-shrink:0;">网关预览</span>' +
      '    <span class="mh-gateway-url-val" title="' + esc(url) + '">' + esc(url) + '</span>' +
      (extraCount > 0 ? '<span class="mh-mcp-proto" style="color:var(--accent);">+' + extraCount + ' 节点</span>' : '') +
      '  </div>' +
      '  <div class="mh-gateway-meta">' +
      '    <span>:' + esc(port) + '</span>' +
      '    <span class="mh-sep">·</span>' +
      '    <span style="color:' + (isTls ? 'var(--emerald)' : 'var(--amber)') + ';">' + (isTls ? 'TLS 就绪' : 'HTTP 内网') + '</span>' +
      '    <button type="button" class="mh-icon-btn is-accent" data-copy-text="' + esc(url) + '" title="复制预览端点 URL"><span class="material-symbols-outlined" style="font-size:15px;">content_copy</span></button>' +
      '  </div>' +
      '</div>';
  }

  function renderUploadAdvanced(container, state) {
    var slot = container.querySelector('[data-slot="upload-advanced"]');
    if (!slot) return;
    var draft = pageState.draft;
    var primarySrv = draft.selectedServerIds.length ? findServer(state, draft.selectedServerIds[0]) : null;
    var pmLabel = (primarySrv && primarySrv.processManager) || state.settings.defaultProcessManager || 'systemd';
    var summary = (draft.command ? draft.command + (draft.argsText ? ' ' + draft.argsText : '') : '未设置命令') + ' · ' + draft.envRows.length + ' ENV';

    var bodyHtml = '';
    if (draft.advancedOpen) {
      var envRowsHtml = draft.envRows.length
        ? draft.envRows
            .map(function (row) {
              return (
                '<div class="mh-env-row" data-env-id="' + esc(row.id) + '">' +
                '  <input type="text" class="mh-input mh-mono" data-env-field="key" value="' + esc(row.key) + '" placeholder="ENV_KEY" autocomplete="off" />' +
                '  <input type="' + (row.masked ? 'password' : 'text') + '" class="mh-input mh-mono" data-env-field="value" value="' + esc(row.value) + '" placeholder="变量值" autocomplete="off" />' +
                '  <button type="button" class="mh-icon-btn" data-env-toggle-mask="' + esc(row.id) + '" title="' + (row.masked ? '显示明文' : '掩码隐藏') + '">' +
                '    <span class="material-symbols-outlined" style="font-size:16px;">' + (row.masked ? 'visibility' : 'visibility_off') + '</span>' +
                '  </button>' +
                '  <button type="button" class="mh-icon-btn is-danger" data-env-remove="' + esc(row.id) + '" title="删除此环境变量">' +
                '    <span class="material-symbols-outlined" style="font-size:16px;">close</span>' +
                '  </button>' +
                '</div>'
              );
            })
            .join('')
        : '<div style="font-size:12px;color:var(--text-muted);padding:4px 0;">暂无自定义环境变量，点击右侧按钮添加（如 API Key、数据目录路径）。</div>';

      bodyHtml =
        '<div class="mh-advanced-body">' +
        '  <div class="mh-two-col">' +
        '    <div>' +
        '      <label class="mh-field-label"><span>启动命令</span></label>' +
        '      <input type="text" class="mh-input mh-mono" data-input="command" value="' + esc(draft.command) + '" placeholder="node / python3 / npx / uvx" autocomplete="off" />' +
        '    </div>' +
        '    <div>' +
        '      <label class="mh-field-label"><span>启动参数</span><span style="font-size:10.5px;color:var(--text-muted);">空格分隔或 JSON 数组</span></label>' +
        '      <input type="text" class="mh-input mh-mono" data-input="args" value="' + esc(draft.argsText) + '" placeholder="dist/index.js /data/workspace" autocomplete="off" />' +
        '    </div>' +
        '  </div>' +
        '  <div class="mh-two-col">' +
        '    <div>' +
        '      <label class="mh-field-label"><span>依赖安装命令（可选）</span></label>' +
        '      <input type="text" class="mh-input mh-mono" data-input="installCmd" value="' + esc(draft.installCmd) + '" placeholder="npm install --omit=dev / uv sync" autocomplete="off" />' +
        '    </div>' +
        '    <div>' +
        '      <label class="mh-field-label"><span>服务说明</span></label>' +
        '      <input type="text" class="mh-input" data-input="description" value="' + esc(draft.description) + '" placeholder="简要描述此 MCP 的用途" autocomplete="off" />' +
        '    </div>' +
        '  </div>' +
        '  <div>' +
        '    <div class="mh-field-label">' +
        '      <span>环境变量</span>' +
        '      <button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-action="add-env-row">' +
        '        <span class="material-symbols-outlined" style="font-size:14px;">add</span><span>添加变量</span>' +
        '      </button>' +
        '    </div>' +
        '    <div style="display:flex;flex-direction:column;gap:8px;">' + envRowsHtml + '</div>' +
        '  </div>' +
        '  <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--border-subtle);">' +
        '    <label class="mh-toggle">' +
        '      <input type="checkbox" data-check="auto-restart"' + (draft.autoRestart ? ' checked' : '') + ' />' +
        '      <span class="mh-toggle-track"></span>' +
        '      <span>进程异常退出时自动拉起守护</span>' +
        '    </label>' +
        '    <span class="mh-mcp-proto">守护模式 · ' + esc(pmLabel) + '</span>' +
        '  </div>' +
        '</div>';
    }

    slot.innerHTML =
      '<div class="mh-advanced-box">' +
      '  <button type="button" class="mh-advanced-toggle" data-action="toggle-advanced">' +
      '    <span style="display:inline-flex;align-items:center;gap:8px;">' +
      '      <span class="material-symbols-outlined" style="font-size:16px;">tune</span>' +
      '      <span>高级部署配置（启动命令 / 依赖安装 / 环境变量 / 自动重启）</span>' +
      '    </span>' +
      '    <span style="display:inline-flex;align-items:center;gap:10px;">' +
      '      <span class="mh-mono" style="font-size:11.5px;color:var(--text-muted);max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(summary) + '</span>' +
      '      <span class="material-symbols-outlined" style="font-size:17px;">' + (draft.advancedOpen ? 'expand_less' : 'expand_more') + '</span>' +
      '    </span>' +
      '  </button>' +
      bodyHtml +
      '</div>';
  }

  function renderPreflightAndCta(container, state) {
    var draft = pageState.draft;
    var res = validatePreflight(draft, state);

    var slugHint = container.querySelector('[data-slot="slug-hint"]');
    if (slugHint) {
      if (res.hasConflict) {
        slugHint.textContent = '覆盖更新已有实例';
        slugHint.style.color = 'var(--amber)';
      } else if (draft.slug && !/^[a-z0-9][a-z0-9-]{0,47}$/.test(draft.slug.trim())) {
        slugHint.textContent = '仅限小写/数字/-';
        slugHint.style.color = 'var(--rose)';
      } else {
        slugHint.textContent = '/mcp/' + (draft.slug || ':slug');
        slugHint.style.color = 'var(--text-muted)';
      }
    }

    var pfSlot = container.querySelector('[data-slot="preflight"]');
    if (pfSlot) {
      pfSlot.innerHTML = res.checks
        .map(function (c) {
          var icon =
            c.status === 'pass'
              ? 'check_circle'
              : c.status === 'warn'
              ? 'info'
              : c.status === 'fail'
              ? 'cancel'
              : 'radio_button_unchecked';
          return (
            '<span class="mh-preflight-item is-' + c.status + '">' +
            '  <span class="material-symbols-outlined">' + icon + '</span>' +
            '  <span>' + esc(c.text) + '</span>' +
            '</span>'
          );
        })
        .join('');
    }

    var hintSlot = container.querySelector('[data-slot="deploy-hint"]');
    if (hintSlot) {
      var passCnt = res.checks.filter(function (c) { return c.status === 'pass' || c.status === 'warn'; }).length;
      hintSlot.textContent = res.canDeploy
        ? '预检已就绪，点击右侧按钮开始部署'
        : '部署预检进度 ' + passCnt + '/' + res.checks.length;
    }

    var ctaSlot = container.querySelector('[data-slot="deploy-cta"]');
    if (ctaSlot) {
      var deploying = pageState.pipeline.status === 'running';
      var count = res.selectedServers.length;
      var btnLabel = deploying
        ? '正在部署...'
        : count > 1
        ? '上传并批量部署 (' + count + ' 节点)'
        : res.hasConflict
        ? '上传并覆盖部署'
        : '上传并部署';

      ctaSlot.innerHTML =
        '<button type="button" class="mh-btn mh-btn-ghost" data-action="reset-draft"' + (deploying ? ' disabled' : '') + '>重置</button>' +
        '<button type="button" class="mh-btn mh-btn-primary" data-action="deploy-submit"' + (res.canDeploy ? '' : ' disabled') + '>' +
        '  <span class="material-symbols-outlined' + (deploying ? ' mh-spin' : '') + '" style="font-size:16px;">' + (deploying ? 'progress_activity' : 'cloud_done') + '</span>' +
        '  <span>' + esc(btnLabel) + '</span>' +
        '</button>';
    }
  }

  function renderUploadPanels(container, ctx) {
    var state = getStateSafe(ctx);
    renderUploadTabs(container);
    renderUploadSourceBody(container);
    renderUploadServers(container, state);
    renderUploadProtocol(container);
    renderGatewayPreview(container, state, ctx);
    renderUploadAdvanced(container, state);
    renderPreflightAndCta(container, state);
  }

  function renderPipelineSlot(container, state) {
    var slot = container.querySelector('[data-slot="pipeline"]');
    if (!slot) return;
    var pipe = pageState.pipeline;

    var statusText = '<span class="mh-mcp-proto">就绪待命</span>';
    if (pipe.status === 'running') {
      statusText = '<span class="mh-pill is-cyan"><span class="material-symbols-outlined mh-spin" style="font-size:12px;">progress_activity</span><span>部署执行中</span></span>';
    } else if (pipe.status === 'success' && pipe.errorMessage) {
      statusText = '<span class="mh-pill is-amber">部分节点失败 · ' + esc(formatMs(pipe.lastTotalMs)) + '</span>';
    } else if (pipe.status === 'success') {
      statusText = '<span class="mh-pill is-emerald">部署成功 · ' + esc(formatMs(pipe.lastTotalMs)) + '</span>';
    } else if (pipe.status === 'error') {
      statusText = '<span class="mh-pill is-rose">部署中断</span>';
    }

    var batchHtml = '';
    if (pipe.batch.length > 0) {
      batchHtml =
        '<div class="mh-batch-row">' +
        pipe.batch
          .map(function (b) {
            var cls = b.status === 'done' ? 'is-emerald' : b.status === 'running' ? 'is-cyan' : b.status === 'error' ? 'is-rose' : '';
            var glyph = b.status === 'done' ? 'check' : b.status === 'running' ? 'sync' : b.status === 'error' ? 'close' : 'radio_button_unchecked';
            return (
              '<span class="mh-pill ' + cls + '">' +
              '  <span class="material-symbols-outlined' + (b.status === 'running' ? ' mh-spin' : '') + '" style="font-size:12px;">' + glyph + '</span>' +
              '  <span>' + esc(b.serverName) + '</span>' +
              '</span>'
            );
          })
          .join('') +
        '</div>';
    }

    var stepsHtml = pipe.steps
      .map(function (st, idx) {
        var circleInner = String(st.num);
        if (st.status === 'done') {
          circleInner = '<span class="material-symbols-outlined" style="font-size:14px;">' + (idx === 4 ? 'verified' : 'check') + '</span>';
        } else if (st.status === 'running') {
          circleInner = '<span class="material-symbols-outlined mh-spin" style="font-size:14px;">progress_activity</span>';
        } else if (st.status === 'error') {
          circleInner = '<span class="material-symbols-outlined" style="font-size:14px;">close</span>';
        }

        var showProgress = idx === 1 && (st.status === 'running' || st.status === 'done' || st.progress > 0);
        var pct = st.status === 'done' ? 100 : Math.min(100, Math.max(0, st.progress || 0));
        var titleSuffix = idx === 1 && showProgress ? ' ' + pct + '%' : '';

        return (
          '<div class="mh-step-item is-' + esc(st.status) + '">' +
          '  <div class="mh-step-circle">' + circleInner + '</div>' +
          '  <div class="mh-step-content">' +
          '    <div class="mh-step-top">' +
          '      <span class="mh-step-title">' + esc(st.label + titleSuffix) + '</span>' +
          '      <span class="mh-step-time">' + (st.durationMs != null ? esc(formatMs(st.durationMs)) : st.status === 'running' ? '进行中...' : '') + '</span>' +
          '    </div>' +
          (showProgress
            ? '<div class="mh-step-progress"><div class="mh-step-progress-fill" style="width:' + pct + '%;"></div></div>'
            : '') +
          '    <div class="mh-step-detail" title="' + esc(st.detail) + '">' + esc(st.detail) + '</div>' +
          '  </div>' +
          '</div>'
        );
      })
      .join('');

    var lastDeployedMcp = pipe.lastDeployedMcpId ? findMcp(state, pipe.lastDeployedMcpId) : null;

    slot.innerHTML =
      '<div class="mh-panel-head">' +
      '  <h2 class="mh-panel-title">' +
      '    <span class="material-symbols-outlined">account_tree</span>' +
      '    <span>实时部署流水线</span>' +
      '  </h2>' +
      '  ' + statusText +
      '</div>' +
      batchHtml +
      (pipe.errorMessage && pipe.status !== 'running'
        ? '<div class="mh-banner is-rose" style="padding:9px 12px;font-size:12px;display:flex;align-items:flex-start;justify-content:space-between;gap:10px;">' +
          '  <span style="flex:1;min-width:0;word-break:break-word;">' + esc(pipe.errorMessage) + '</span>' +
          '  <button type="button" class="mh-btn mh-btn-sm" data-action="goto-ai-doctor" style="flex-shrink:0;padding:4px 9px;font-size:11.5px;background:var(--bg-card);color:var(--rose);border-color:var(--rose-border);">' +
          '    <span class="material-symbols-outlined" style="font-size:14px;">psychology</span>' +
          '    <span>AI 诊断</span>' +
          '  </button>' +
          '</div>'
        : '') +
      '<div class="mh-pipeline-list">' + stepsHtml + '</div>' +
      '<div class="mh-pipeline-foot">' +
      '  <div class="mh-pipeline-foot-row">' +
      '    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
      '      <button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-action="open-console-logs">' +
      '        <span class="material-symbols-outlined" style="font-size:15px;">terminal</span>' +
      '        <span>部署日志</span>' +
      '      </button>' +
      '      <button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-action="open-console-transfers">' +
      '        <span class="material-symbols-outlined" style="font-size:15px;">swap_vert</span>' +
      '        <span>传输队列</span>' +
      '      </button>' +
      '    </div>' +
      (lastDeployedMcp
        ? ''
        : '<span class="mh-mono" style="font-size:11px;color:var(--text-muted);">5 阶段全链路托管</span>') +
      '  </div>' +
      (lastDeployedMcp
        ? '<div class="mh-pipeline-foot-row" style="padding-top:4px;">' +
          '  <button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-workspace-tab="runtime">查看运行态服务</button>' +
          '  <button type="button" class="mh-btn mh-btn-sm" data-inspect-mcp="' + esc(lastDeployedMcp.id) + '" data-inspect-tab="inspector" style="color:var(--accent);border-color:var(--border-accent);">' +
          '    <span class="material-symbols-outlined" style="font-size:15px;">troubleshoot</span>' +
          '    <span>调试 ' + esc(lastDeployedMcp.name) + ' →</span>' +
          '  </button>' +
          '</div>'
        : '') +
      '</div>';
  }

  function syncRuntimeToolbarControls(container, state) {
    // 1. Server filter dropdown (only rebuild when server list signature changes)
    var selectEl = container.querySelector('[data-filter="server"]');
    if (selectEl) {
      var sig = state.servers
        .map(function (s) {
          var cnt = state.mcps.filter(function (m) { return m.serverId === s.id; }).length;
          return s.id + ':' + s.name + ':' + cnt;
        })
        .join('|');
      if (sig !== pageState.lastServerSelectSig || selectEl.options.length === 0) {
        pageState.lastServerSelectSig = sig;
        var opts = '<option value="all">全部节点</option>';
        state.servers.forEach(function (s) {
          var cnt = state.mcps.filter(function (m) { return m.serverId === s.id; }).length;
          opts += '<option value="' + esc(s.id) + '">' + esc(s.name) + (cnt > 0 ? ' (' + cnt + ')' : '') + '</option>';
        });
        selectEl.innerHTML = opts;
      }
      if (pageState.filters.serverId !== 'all' && !findServer(state, pageState.filters.serverId)) {
        pageState.filters.serverId = 'all';
      }
      selectEl.value = pageState.filters.serverId;
    }

    // 2. Search input sync only if not focused
    var searchEl = container.querySelector('[data-filter="search"]');
    if (searchEl && document.activeElement !== searchEl && searchEl.value !== pageState.filters.search) {
      searchEl.value = pageState.filters.search;
    }

    // 3. Status dropdown sync
    var statusSelectEl = container.querySelector('[data-filter="status"]');
    if (statusSelectEl && statusSelectEl.value !== pageState.filters.status) {
      statusSelectEl.value = pageState.filters.status;
    }

    // 4. Sync icon spin state & auto-refresh toggle pill
    var syncIcon = container.querySelector('[data-role="sync-icon"]');
    if (syncIcon) {
      syncIcon.classList.toggle('mh-spin', !!pageState.syncing);
    }
    var autoDot = container.querySelector('[data-role="auto-refresh-dot"]');
    var autoLabel = container.querySelector('[data-role="auto-refresh-label"]');
    var autoBtn = container.querySelector('[data-action="toggle-auto-refresh"]');
    if (autoDot && autoLabel) {
      var isLive = !!(state.settings && state.settings.connectionMode === 'live');
      var activeAuto = !!(pageState.autoRefresh && isLive);
      autoDot.className = 'mh-ws-dot ' + (activeAuto ? 'is-emerald' : 'is-muted');
      autoLabel.textContent = activeAuto ? ('自动刷新 ' + pageState.autoRefreshSec + 's') : (isLive ? '自动刷新已暂停' : '自动刷新');
      if (autoBtn) {
        autoBtn.style.borderColor = activeAuto ? 'var(--emerald-border, rgba(16,185,129,0.35))' : '';
      }
    }

    // 5. View switcher (cards / table)
    var viewSlot = container.querySelector('[data-slot="view-switch"]');
    if (viewSlot) {
      var vm = pageState.filters.viewMode;
      viewSlot.innerHTML =
        '<div class="mh-view-seg">' +
        '  <button type="button" class="mh-seg-btn' + (vm === 'cards' ? ' is-active' : '') + '" data-view-mode="cards" title="卡片视图"><span class="material-symbols-outlined" style="font-size:16px;">grid_view</span></button>' +
        '  <button type="button" class="mh-seg-btn' + (vm === 'table' ? ' is-active' : '') + '" data-view-mode="table" title="列表视图"><span class="material-symbols-outlined" style="font-size:16px;">table_rows</span></button>' +
        '</div>';
    }
  }

  function getFilteredMcps(state) {
    var q = pageState.filters.search.trim().toLowerCase();
    var srvFilter = pageState.filters.serverId;
    var stFilter = pageState.filters.status;

    return state.mcps.filter(function (m) {
      if (srvFilter !== 'all' && m.serverId !== srvFilter) return false;
      if (stFilter !== 'all' && m.status !== stFilter) return false;
      if (q) {
        var srv = findServer(state, m.serverId);
        var hay = [
          m.name,
          m.slug,
          m.description,
          m.endpointUrl,
          m.exposedProtocol,
          srv ? srv.name : ''
        ];
        if (Array.isArray(m.tools)) {
          m.tools.forEach(function (t) {
            hay.push(t.name, t.description);
          });
        }
        var joined = hay.filter(Boolean).join(' ').toLowerCase();
        if (joined.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function resolveRuntimeTargetServer(state) {
    var servers = (state && Array.isArray(state.servers)) ? state.servers : [];
    if (!servers.length) return null;
    if (pageState.filters && pageState.filters.serverId && pageState.filters.serverId !== 'all') {
      var byFilter = findServer(state, pageState.filters.serverId);
      if (byFilter) return byFilter;
    }
    if (state.activeServerId) {
      var activeSrv = findServer(state, state.activeServerId);
      if (activeSrv) return activeSrv;
    }
    var readySrv = servers.filter(function (s) { return s.agentState === 'ready'; })[0];
    return readySrv || servers[0];
  }

  function renderSuperGatewaySlot(container, state, ctx) {
    if (!container) return;
    var slot = container.querySelector('[data-slot="super-gateway"]');
    if (!slot) return;

    if (!state.servers.length) {
      slot.style.display = 'none';
      slot.innerHTML = '';
      return;
    }

    var targetSrv = resolveRuntimeTargetServer(state);
    if (!targetSrv) {
      slot.style.display = 'none';
      slot.innerHTML = '';
      return;
    }

    var nodeMcps = state.mcps.filter(function (m) { return m.serverId === targetSrv.id; });
    if (!nodeMcps.length && pageState.filters.serverId === 'all') {
      nodeMcps = state.mcps;
    }
    var cachedGroupsCfg = pageState.gatewayGroupsCache && pageState.gatewayGroupsCache[targetSrv.id];
    var excludedSet = {};
    if (cachedGroupsCfg && Array.isArray(cachedGroupsCfg.superGatewayExcludedSlugs)) {
      cachedGroupsCfg.superGatewayExcludedSlugs.forEach(function (s) {
        if (s) excludedSet[String(s).toLowerCase()] = 1;
      });
    }
    var runningMcps = nodeMcps.filter(function (m) {
      if (m.status !== 'running' && m.status !== 'degraded') return false;
      var sl = String(m.slug || slugify(m.name) || '').toLowerCase();
      return !excludedSet[sl];
    });
    var runningCount = runningMcps.length;
    var totalTools = runningMcps.reduce(function (sum, m) {
      var tc = m.toolsCount != null ? Number(m.toolsCount) : (Array.isArray(m.tools) ? m.tools.length : 0);
      return sum + (tc || 0);
    }, 0);
    var excludedCount = cachedGroupsCfg && Array.isArray(cachedGroupsCfg.superGatewayExcludedSlugs)
      ? cachedGroupsCfg.superGatewayExcludedSlugs.length
      : 0;
    var groupsCount = cachedGroupsCfg && Array.isArray(cachedGroupsCfg.groups)
      ? cachedGroupsCfg.groups.length
      : 0;

    var superUrl = (ctx && ctx.adapter && typeof ctx.adapter.getSuperGatewayUrl === 'function')
      ? ctx.adapter.getSuperGatewayUrl(targetSrv)
      : ((targetSrv.gatewayProtocol || 'http') + '://' + (targetSrv.host || '127.0.0.1') + ':' + (targetSrv.gatewayPort || 8443) + '/mcp/all');

    slot.style.display = '';
    slot.innerHTML =
      '<div class="mh-super-gw">' +
      '  <div class="mh-super-gw-left">' +
      '    <div class="mh-super-gw-icon"><span class="material-symbols-outlined" style="font-size:20px;">all_inclusive</span></div>' +
      '    <div style="min-width:0;flex:1;">' +
      '      <div class="mh-super-gw-title">' +
      '        <span>统一聚合超级网关 (/mcp/all)</span>' +
      (state.servers.length > 1 ? '<span class="mh-pill is-cyan">' + esc(targetSrv.name) + '</span>' : '') +
      '        <span class="mh-pill is-emerald"><span class="material-symbols-outlined" style="font-size:12px;">bolt</span><span>&lt; 2ms 内存热缓存已启用</span></span>' +
      (groupsCount > 0 ? '<span class="mh-pill is-violet">' + groupsCount + ' 个分组网关</span>' : '') +
      (excludedCount > 0 ? '<span class="mh-pill is-amber">已过滤 ' + excludedCount + ' 个重型服务</span>' : '') +
      '      </div>' +
      '      <div class="mh-super-gw-sub">已动态聚合当前节点 <strong>' + runningCount + '</strong> 个运行中服务的 <strong>' + totalTools + '</strong> 个 Tools — 在 Claude Code / Cursor / Codex / Magpie 中仅需配置这 1 个地址，后续新增 MCP 自动生效</div>' +
      '    </div>' +
      '  </div>' +
      '  <div class="mh-super-gw-right">' +
      '    <code class="mh-super-gw-chip" title="' + esc(superUrl) + '">' + esc(superUrl) + '</code>' +
      '    <button type="button" class="mh-btn mh-btn-sm" data-copy-text="' + esc(superUrl) + '">' +
      '      <span class="material-symbols-outlined" style="font-size:14px;">content_copy</span>' +
      '      <span>复制聚合地址</span>' +
      '    </button>' +
      '    <button type="button" class="mh-btn mh-btn-sm" data-action="open-gateway-groups" data-server-id="' + esc(targetSrv.id) + '">' +
      '      <span class="material-symbols-outlined" style="font-size:14px;">account_tree</span>' +
      '      <span>分组路由与过滤</span>' +
      '    </button>' +
      '    <button type="button" class="mh-btn mh-btn-sm" data-action="push-gateway-local-clients" data-server-id="' + esc(targetSrv.id) + '">' +
      '      <span class="material-symbols-outlined" style="font-size:14px;">devices</span>' +
      '      <span>下发至本机 + WSL</span>' +
      '    </button>' +
      '    <button type="button" class="mh-btn mh-btn-primary mh-btn-sm" data-action="open-super-gateway-config" data-server-id="' + esc(targetSrv.id) + '">' +
      '      <span class="material-symbols-outlined" style="font-size:14px;">integration_instructions</span>' +
      '      <span>一键接入配置</span>' +
      '    </button>' +
      '  </div>' +
      '</div>';
  }

  function renderRuntimeMatrix(container, state, ctx) {
    syncRuntimeToolbarControls(container, state);
    renderSuperGatewaySlot(container, state, ctx);
    var filtered = getFilteredMcps(state);
    var hasActiveFilter = !!(pageState.filters.search || pageState.filters.serverId !== 'all' || pageState.filters.status !== 'all');

    var countBadge = container.querySelector('[data-slot="runtime-count"]');
    if (countBadge) {
      countBadge.textContent = hasActiveFilter ? filtered.length + ' / ' + state.mcps.length : '';
    }

    var slot = container.querySelector('[data-slot="runtime-matrix"]');
    if (!slot) return;

    if (state.mcps.length === 0) {
      var noServers = state.servers.length === 0;
      slot.innerHTML =
        '<div class="mh-empty-box">' +
        '  <div class="mh-empty-icon"><span class="material-symbols-outlined" style="font-size:22px;">deployed_code</span></div>' +
        '  <div class="mh-empty-title">尚未部署任何 MCP 服务</div>' +
        '  <div class="mh-empty-desc">' +
        (noServers
          ? '请先配置至少一台远端 Linux 服务器并初始化 Agent，随后即可上传本地 MCP 代码包并托管运行。'
          : '上传本地 MCP 项目目录、粘贴 mcp.json 或通过 npx / uvx 一键托管至远端节点，自动桥接为 Streamable HTTP / SSE 网关。') +
        '  </div>' +
        '  <div class="mh-empty-actions">' +
        '    <button type="button" class="mh-btn mh-btn-primary" data-action="goto-deploy">' +
        '      <span class="material-symbols-outlined" style="font-size:16px;">upload</span>' +
        '      <span>上传第一个 MCP</span>' +
        '    </button>' +
        (noServers
          ? '<button type="button" class="mh-btn mh-btn-ghost" data-action="goto-servers">' +
            '  <span class="material-symbols-outlined" style="font-size:16px;">dns</span>' +
            '  <span>前往配置服务器</span>' +
            '</button>'
          : '<button type="button" class="mh-btn mh-btn-ghost" data-action="load-sample-and-deploy">' +
            '  <span class="material-symbols-outlined" style="font-size:16px;">science</span>' +
            '  <span>载入示例包体验</span>' +
            '</button>') +
        '  </div>' +
        '</div>';
      return;
    }

    if (!filtered.length) {
      slot.innerHTML =
        '<div class="mh-empty-box" style="padding:44px 24px;">' +
        '  <div class="mh-empty-icon"><span class="material-symbols-outlined" style="font-size:22px;">search</span></div>' +
        '  <div class="mh-empty-title">未找到匹配的 MCP 实例</div>' +
        '  <div class="mh-empty-desc">尝试调整搜索关键词、目标节点或运行状态筛选条件。</div>' +
        '  <div class="mh-empty-actions">' +
        '    <button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-action="clear-filters">清除筛选条件</button>' +
        '  </div>' +
        '</div>';
      return;
    }

    var showSparks = state.settings.showSparklines !== false;

    if (pageState.filters.viewMode === 'table') {
      var prevTableWrap = slot.querySelector('.mh-table-wrap');
      var prevScrollLeft = prevTableWrap ? prevTableWrap.scrollLeft : 0;
      slot.innerHTML = renderTableView(filtered, state, ctx, showSparks);
      if (prevScrollLeft > 0) {
        var nextTableWrap = slot.querySelector('.mh-table-wrap');
        if (nextTableWrap) nextTableWrap.scrollLeft = prevScrollLeft;
      }
    } else {
      slot.innerHTML = renderCardsView(filtered, state, ctx);
    }
  }

  function renderCardActionButtons(mcp) {
    var busy = !!pageState.busyMcps[mcp.id];
    var isRunning = mcp.status === 'running' || mcp.status === 'degraded';
    return (
      '<div class="mh-card-actions">' +
      '  <button type="button" class="mh-icon-btn is-accent" data-inspect-mcp="' + esc(mcp.id) + '" data-inspect-tab="inspector" title="调试与详情">' +
      '    <span class="material-symbols-outlined" style="font-size:16px;">troubleshoot</span>' +
      '  </button>' +
      '  <button type="button" class="mh-icon-btn is-accent" data-export-mcp="' + esc(mcp.id) + '" title="导出离线压缩包 (.tar.gz)">' +
      '    <span class="material-symbols-outlined" style="font-size:16px;">download</span>' +
      '  </button>' +
      '  <button type="button" class="mh-icon-btn" data-mcp-control="restart" data-mcp-id="' + esc(mcp.id) + '" title="重启实例"' + (busy ? ' disabled' : '') + '>' +
      '    <span class="material-symbols-outlined' + (busy ? ' mh-spin' : '') + '" style="font-size:16px;">restart_alt</span>' +
      '  </button>' +
      (isRunning
        ? '<button type="button" class="mh-icon-btn is-danger" data-mcp-control="stop" data-mcp-id="' + esc(mcp.id) + '" title="停止实例"' + (busy ? ' disabled' : '') + '><span class="material-symbols-outlined" style="font-size:16px;">stop_circle</span></button>'
        : '<button type="button" class="mh-icon-btn is-emerald" data-mcp-control="start" data-mcp-id="' + esc(mcp.id) + '" title="启动实例"' + (busy ? ' disabled' : '') + '><span class="material-symbols-outlined" style="font-size:16px;">play_circle</span></button>') +
      '  <button type="button" class="mh-icon-btn is-danger" data-delete-mcp="' + esc(mcp.id) + '" title="删除实例"' + (busy ? ' disabled' : '') + '>' +
      '    <span class="material-symbols-outlined" style="font-size:16px;">delete_outline</span>' +
      '  </button>' +
      '</div>'
    );
  }

  function renderQuickActionButtons(mcp) {
    var busy = !!pageState.busyMcps[mcp.id];
    var isRunning = mcp.status === 'running' || mcp.status === 'degraded';
    return (
      '<div class="mh-card-actions">' +
      '  <button type="button" class="mh-icon-btn is-accent" data-inspect-mcp="' + esc(mcp.id) + '" data-inspect-tab="inspector" title="Tools Inspector 调试"><span class="material-symbols-outlined" style="font-size:16px;">troubleshoot</span></button>' +
      '  <button type="button" class="mh-icon-btn" data-inspect-mcp="' + esc(mcp.id) + '" data-inspect-tab="logs" title="查看实例日志"><span class="material-symbols-outlined" style="font-size:16px;">terminal</span></button>' +
      '  <button type="button" class="mh-icon-btn is-accent" data-export-mcp="' + esc(mcp.id) + '" title="导出离线压缩包 (.tar.gz)"><span class="material-symbols-outlined" style="font-size:16px;">download</span></button>' +
      '  <button type="button" class="mh-icon-btn" data-mcp-control="restart" data-mcp-id="' + esc(mcp.id) + '" title="重启实例"' + (busy ? ' disabled' : '') + '><span class="material-symbols-outlined' + (busy ? ' mh-spin' : '') + '" style="font-size:16px;">restart_alt</span></button>' +
      (isRunning
        ? '<button type="button" class="mh-icon-btn is-danger" data-mcp-control="stop" data-mcp-id="' + esc(mcp.id) + '" title="停止实例"' + (busy ? ' disabled' : '') + '><span class="material-symbols-outlined" style="font-size:16px;">stop_circle</span></button>'
        : '<button type="button" class="mh-icon-btn is-emerald" data-mcp-control="start" data-mcp-id="' + esc(mcp.id) + '" title="启动实例"' + (busy ? ' disabled' : '') + '><span class="material-symbols-outlined" style="font-size:16px;">play_circle</span></button>') +
      '  <button type="button" class="mh-icon-btn" data-redeploy-mcp="' + esc(mcp.id) + '" title="重新部署（载入配置到上传区）"><span class="material-symbols-outlined" style="font-size:16px;">publish</span></button>' +
      '  <button type="button" class="mh-icon-btn is-danger" data-delete-mcp="' + esc(mcp.id) + '" title="删除 MCP 实例"' + (busy ? ' disabled' : '') + '><span class="material-symbols-outlined" style="font-size:16px;">delete_outline</span></button>' +
      '</div>'
    );
  }

  function renderCardsView(mcps, state, ctx) {
    var html = mcps
      .map(function (mcp) {
        var srv = findServer(state, mcp.serverId);
        var srvName = srv ? srv.name : mcp.serverId || 'unknown';
        var st = getMcpStatusMeta(mcp.status);
        var toolsCnt = mcp.toolsCount != null ? mcp.toolsCount : (Array.isArray(mcp.tools) ? mcp.tools.length : 0);
        var resCnt = mcp.resourcesCount != null ? mcp.resourcesCount : (Array.isArray(mcp.resources) ? mcp.resources.length : 0);
        var cpu = mcp.status === 'stopped' ? 0 : Number(mcp.cpuPct) || 0;
        var ram = mcp.status === 'stopped' ? 0 : Number(mcp.memoryMb) || 0;
        var endpoint = mcp.endpointUrl || (srv ? getExposedUrlPreview(ctx.adapter, srv, mcp) : '--');
        var protoLabel = formatProtocolDisplay(mcp);

        return (
          '<article class="mh-mcp-card' + (mcp.status === 'stopped' ? ' is-stopped' : '') + '">' +
          '  <div class="mh-mcp-head">' +
          '    <div class="mh-mcp-title-wrap">' +
          '      <span class="mh-dot ' + st.dot + '" title="' + esc(st.label) + '"></span>' +
          '      <button type="button" class="mh-mcp-name" data-inspect-mcp="' + esc(mcp.id) + '" data-inspect-tab="overview" title="' + esc(mcp.name) + '">' + esc(mcp.name) + '</button>' +
          '    </div>' +
          '    <span class="mh-mcp-server" title="所属节点 ' + esc(srvName) + '">' + esc(srvName) + '</span>' +
          '  </div>' +
          '  <div class="mh-endpoint-bar">' +
          '    <span class="mh-endpoint-text" title="' + esc(endpoint) + '">' + esc(endpoint) + '</span>' +
          '    <button type="button" class="mh-icon-btn is-accent" data-copy-text="' + esc(endpoint) + '" title="复制接入端点" style="width:24px;height:24px;">' +
          '      <span class="material-symbols-outlined" style="font-size:14px;">content_copy</span>' +
          '    </button>' +
          '  </div>' +
          '  <div class="mh-caps-row">' +
          '    <div class="mh-caps-group">' +
          '      <span>Tools <strong>' + toolsCnt + '</strong></span>' +
          '      <span class="mh-sep">·</span>' +
          '      <span>24h 调用 <strong>' + esc(formatCompactNumber(Number(mcp.requests24h) || 0)) + '</strong></span>' +
          (mcp.p95LatencyMs > 0 ? '<span class="mh-sep">·</span><span>P95 <strong>' + Math.round(mcp.p95LatencyMs) + 'ms</strong></span>' : '') +
          '    </div>' +
          '    <span class="mh-mcp-proto">' + esc(protoLabel) + '</span>' +
          '  </div>' +
          (mcp.lastToolName && mcp.lastCallAt
            ? '  <div class="mh-mono" style="font-size:11px;color:var(--text-muted);display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 8px;border-radius:6px;background:var(--bg-inset);">' +
              '    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="最近调用工具: ' + esc(mcp.lastToolName) + '">⚡ 最近: <strong style="color:var(--text-secondary);font-weight:600;">' + esc(mcp.lastToolName) + '</strong>' + (mcp.lastCallLatencyMs ? ' (' + Math.round(mcp.lastCallLatencyMs) + 'ms)' : '') + '</span>' +
              '    <span style="flex-shrink:0;">' + esc(formatRelativeTime(ctx, mcp.lastCallAt)) + '</span>' +
              '  </div>'
            : '') +
          '  <div class="mh-card-foot">' +
          '    <div class="mh-card-metrics">' +
          (mcp.status === 'stopped'
            ? '<span>已停止</span>'
            : 'RAM <span>' + Math.round(ram) + 'MB</span><span class="mh-sep">·</span>运行 <span>' + esc(formatDuration(ctx, mcp.uptimeSec)) + '</span>') +
          '    </div>' +
          '    ' + renderCardActionButtons(mcp) +
          '  </div>' +
          '</article>'
        );
      })
      .join('');
    return '<div class="mh-cards-grid">' + html + '</div>';
  }

  function renderTableView(mcps, state, ctx, showSparks) {
    var rows = mcps
      .map(function (mcp) {
        var srv = findServer(state, mcp.serverId);
        var srvName = srv ? srv.name : mcp.serverId || 'unknown';
        var st = getMcpStatusMeta(mcp.status);
        var toolsCnt = mcp.toolsCount != null ? mcp.toolsCount : (Array.isArray(mcp.tools) ? mcp.tools.length : 0);
        var resCnt = mcp.resourcesCount != null ? mcp.resourcesCount : (Array.isArray(mcp.resources) ? mcp.resources.length : 0);
        var prmCnt = mcp.promptsCount != null ? mcp.promptsCount : (Array.isArray(mcp.prompts) ? mcp.prompts.length : 0);
        var cpu = mcp.status === 'stopped' ? 0 : Number(mcp.cpuPct) || 0;
        var ram = mcp.status === 'stopped' ? 0 : Number(mcp.memoryMb) || 0;
        var endpoint = mcp.endpointUrl || '--';
        var p95Text = mcp.status === 'stopped' || !mcp.p95LatencyMs ? '--' : mcp.p95LatencyMs + 'ms';
        var uptimeText = mcp.status === 'stopped' ? '已停止' : formatDuration(ctx, mcp.uptimeSec);

        return (
          '<tr>' +
          '  <td>' +
          '    <div style="display:flex;align-items:center;gap:10px;">' +
          '      <span class="mh-dot ' + st.dot + '" title="' + esc(st.label) + '"></span>' +
          '      <div>' +
          '        <div style="display:flex;align-items:center;gap:7px;">' +
          '          <button type="button" class="mh-mcp-name" style="font-size:13.5px;" data-inspect-mcp="' + esc(mcp.id) + '" data-inspect-tab="overview">' + esc(mcp.name) + '</button>' +
          (mcp.version ? '<span class="mh-mcp-ver">v' + esc(mcp.version) + '</span>' : '') +
          '        </div>' +
          (mcp.description ? '<div style="font-size:11.5px;color:var(--text-muted);max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(mcp.description) + '</div>' : '') +
          '      </div>' +
          '    </div>' +
          '  </td>' +
          '  <td><span class="mh-mcp-server">' + esc(srvName) + '</span></td>' +
          '  <td>' +
          '    <div style="display:flex;align-items:center;gap:8px;max-width:300px;">' +
          '      <span class="mh-mcp-proto">' + esc(formatProtocolDisplay(mcp)) + '</span>' +
          '      <span class="mh-sep">·</span>' +
          '      <span class="mh-endpoint-text" title="' + esc(endpoint) + '">' + esc(endpoint) + '</span>' +
          '      <button type="button" class="mh-icon-btn is-accent" data-copy-text="' + esc(endpoint) + '" title="复制端点" style="width:24px;height:24px;"><span class="material-symbols-outlined" style="font-size:14px;">content_copy</span></button>' +
          '    </div>' +
          '  </td>' +
          '  <td class="mh-mono" style="font-size:12px;color:var(--text-secondary);white-space:nowrap;">' + toolsCnt + 'T · ' + resCnt + 'R · ' + prmCnt + 'P</td>' +
          '  <td class="mh-mono" style="font-size:12px;white-space:nowrap;">' +
          '    <div style="color:var(--text-secondary);">调用 <strong>' + esc(formatCompactNumber(Number(mcp.requests24h) || 0)) + '</strong> · ' + Math.round(ram) + 'MB</div>' +
          '    <div style="font-size:11px;color:var(--text-muted);">' + esc(uptimeText) + ' · P95 ' + esc(p95Text) + (mcp.lastToolName ? ' · ' + esc(mcp.lastToolName) : '') + '</div>' +
          '  </td>' +
          (showSparks ? '<td>' + renderSparklineSvg(ctx, mcp.sparkline, mcp.status === 'stopped' ? 'var(--text-muted)' : 'var(--accent)') + '</td>' : '') +
          '  <td style="text-align:right;">' + renderQuickActionButtons(mcp) + '</td>' +
          '</tr>'
        );
      })
      .join('');

    return (
      '<div class="mh-table-wrap">' +
      '  <table class="mh-table">' +
      '    <thead>' +
      '      <tr>' +
      '        <th>服务与版本</th>' +
      '        <th>所属节点</th>' +
      '        <th>协议与统一端点</th>' +
      '        <th>能力 (T/R/P)</th>' +
      '        <th>资源 / 延迟</th>' +
      (showSparks ? '<th>趋势</th>' : '') +
      '        <th style="text-align:right;">操作</th>' +
      '      </tr>' +
      '    </thead>' +
      '    <tbody>' + rows + '</tbody>' +
      '  </table>' +
      '</div>'
    );
  }

  /* =========================================================================
   * 9. Deploy Pipeline Execution (Single & Multi-Server Batch)
   * ========================================================================= */

  function mapStepIdToIndex(stepOrId) {
    if (typeof stepOrId === 'number') return Math.min(4, Math.max(0, stepOrId));
    var id = String(stepOrId || '').toLowerCase();
    if (id.indexOf('valid') !== -1 || id.indexOf('pack') !== -1 || id === '0') return 0;
    if (id.indexOf('trans') !== -1 || id.indexOf('upload') !== -1 || id.indexOf('extract') !== -1 || id === '1') return 1;
    if (id.indexOf('install') !== -1 || id.indexOf('dep') !== -1 || id === '2') return 2;
    if (id.indexOf('start') !== -1 || id.indexOf('bridge') !== -1 || id.indexOf('daemon') !== -1 || id === '3') return 3;
    if (id.indexOf('hand') !== -1 || id.indexOf('verify') !== -1 || id.indexOf('inspect') !== -1 || id === '4') return 4;
    return -1;
  }

  function buildDeployPayload(draft, server) {
    var envObj = {};
    draft.envRows.forEach(function (r) {
      var k = String(r.key || '').trim();
      if (k) envObj[k] = String(r.value == null ? '' : r.value);
    });

    var sourceType = draft.sourceType;
    if (draft.activeTab === 'mcp-json') sourceType = 'mcp-json';
    else if (draft.activeTab === 'package') sourceType = 'package';
    else if (draft.archiveFile || draft.remoteArchivePath || draft.archiveBase64) sourceType = 'archive';
    else sourceType = 'files';

    return {
      name: draft.name.trim(),
      slug: draft.slug.trim(),
      version: draft.version.trim() || '1.0.0',
      description: draft.description.trim() || ('部署于 ' + server.name + ' 的远程 MCP 服务'),
      sourceType: sourceType,
      sourceLabel: draft.sourceLabel || (draft.archiveName || draft.name.trim()),
      files: sourceType === 'files'
        ? draft.files.map(function (f) {
            return { path: f.path, content: f.content, encoding: f.encoding || 'utf8' };
          })
        : [],
      archiveName: sourceType === 'archive' ? draft.archiveName : '',
      archiveFile: sourceType === 'archive' ? (draft.archiveFile || null) : null,
      remoteArchivePath: sourceType === 'archive' ? (draft.remoteArchivePath || '') : '',
      archiveBase64: sourceType === 'archive' ? draft.archiveBase64 : '',
      transport: draft.transport,
      bridgeMode: draft.transport === 'stdio' ? draft.bridgeMode : 'passthrough',
      upstreamPort: draft.transport === 'stdio' ? 0 : (Number(draft.upstreamPort) || 3001),
      command: draft.command.trim() || (sourceType === 'archive' ? 'auto' : 'node'),
      args: parseArgsString(draft.argsText),
      env: envObj,
      installCmd: draft.installCmd.trim(),
      autoRestart: !!draft.autoRestart
    };
  }

  function upsertInstanceInStore(ctx, server, instance) {
    if (!instance || !ctx || !ctx.store) return null;
    var state = getStateSafe(ctx);
    var existingById = instance.id ? findMcp(state, instance.id) : null;
    if (existingById) return existingById.id;
    var existing = state.mcps.filter(function (m) {
      return m.slug === instance.slug && m.serverId === (instance.serverId || server.id);
    })[0];
    var normalized = Object.assign({}, instance, {
      serverId: instance.serverId || server.id
    });
    if (existing) {
      if (typeof ctx.store.updateMcp === 'function') {
        ctx.store.updateMcp(existing.id, normalized);
      }
      return existing.id;
    }
    if (typeof ctx.store.addMcp === 'function') {
      var created = ctx.store.addMcp(normalized);
      return (created && created.id) || normalized.id;
    }
    return normalized.id;
  }

  function runDeploy(container, ctx) {
    var state = getStateSafe(ctx);
    var draft = ensureDraft(state);
    var check = validatePreflight(draft, state);
    if (!check.canDeploy) {
      toast(ctx, '请先完成预检清单中的必填项并确保目标节点 Agent 就绪', 'warning');
      return;
    }

    var targets = check.selectedServers;
    var pipe = pageState.pipeline;
    var startAll = Date.now();

    pipe.status = 'running';
    pipe.errorMessage = '';
    pipe.lastDeployedMcpId = null;
    pipe.lastDeployedName = draft.name.trim();
    pipe.batch = targets.map(function (srv) {
      return { serverId: srv.id, serverName: srv.name, status: 'pending', error: '' };
    });

    renderWorkspaceStatus(container, state);
    renderPreflightAndCta(container, state);
    renderPipelineSlot(container, state);

    var successCount = 0;
    var lastMcpId = null;

    var chain = Promise.resolve();
    targets.forEach(function (srv, batchIdx) {
      chain = chain.then(function () {
        pipe.batch[batchIdx].status = 'running';
        pipe.currentServerName = srv.name;
        pipe.steps = createFreshSteps().map(function (s, i) {
          s.status = i === 0 ? 'running' : 'pending';
          if (i === 0) s.detail = '正在校验 ' + draft.name.trim() + ' → ' + srv.name;
          return s;
        });
        renderPipelineSlot(container, getStateSafe(ctx));

        var payload = buildDeployPayload(draft, srv);

        function handleStep(arg0, arg1, arg2) {
          var stepIdx = -1;
          var stStatus = 'running';
          var stDetail = '';
          var stDuration = null;
          var stProgress = null;

          if (arg0 && typeof arg0 === 'object') {
            stepIdx = arg0.index != null ? Number(arg0.index) : mapStepIdToIndex(arg0.id || arg0.step || arg0.label);
            stStatus = arg0.status || 'running';
            stDetail = arg0.detail || arg0.message || '';
            stDuration = arg0.durationMs != null ? arg0.durationMs : null;
            stProgress = arg0.progress != null ? arg0.progress : null;
          } else {
            stepIdx = mapStepIdToIndex(arg0);
            stStatus = arg1 || 'running';
            stDetail = arg2 || '';
          }

          if (stepIdx < 0 || stepIdx >= pipe.steps.length) return;
          for (var j = 0; j < stepIdx; j++) {
            if (pipe.steps[j].status === 'pending' || pipe.steps[j].status === 'running') {
              pipe.steps[j].status = 'done';
              if (j === 1) pipe.steps[j].progress = 100;
            }
          }
          var targetStep = pipe.steps[stepIdx];
          if (stStatus === 'success' || stStatus === 'completed') targetStep.status = 'done';
          else if (stStatus === 'fail') targetStep.status = 'error';
          else targetStep.status = stStatus;
          if (stDetail) targetStep.detail = stDetail;
          if (stDuration != null) targetStep.durationMs = stDuration;
          if (stepIdx === 1) {
            targetStep.progress = stProgress != null ? stProgress : (targetStep.status === 'done' ? 100 : 68);
          }
          if (pageState.mountedContainer) {
            renderPipelineSlot(pageState.mountedContainer, getStateSafe(ctx));
          }
        }

        return ctx.adapter
          .deployMcp(srv, payload, handleStep)
          .then(function (res) {
            if (!res || res.ok === false) {
              throw new Error((res && (res.error || res.message)) || 'Agent 返回部署失败');
            }
            if (Array.isArray(res.steps)) {
              res.steps.forEach(function (rs, idx) {
                var sIdx = mapStepIdToIndex(rs.id || idx);
                if (sIdx >= 0 && pipe.steps[sIdx]) {
                  pipe.steps[sIdx].status = rs.status === 'error' || rs.status === 'fail' ? 'error' : 'done';
                  if (rs.durationMs != null) pipe.steps[sIdx].durationMs = rs.durationMs;
                  if (rs.detail || rs.message) pipe.steps[sIdx].detail = rs.detail || rs.message;
                }
              });
            }
            pipe.steps.forEach(function (st, idx) {
              if (st.status !== 'error') st.status = 'done';
              if (idx === 1) st.progress = 100;
            });
            if (res.instance) {
              var tc = res.instance.toolsCount != null ? res.instance.toolsCount : (Array.isArray(res.instance.tools) ? res.instance.tools.length : 0);
              var rc = res.instance.resourcesCount != null ? res.instance.resourcesCount : (Array.isArray(res.instance.resources) ? res.instance.resources.length : 0);
              pipe.steps[4].detail = 'initialize -> ' + tc + ' tools, ' + rc + ' resources 已就绪';
              lastMcpId = upsertInstanceInStore(ctx, srv, res.instance);
            }
            pipe.batch[batchIdx].status = 'done';
            successCount++;
          })
          .catch(function (err) {
            var msg = err && err.message ? err.message : String(err);
            pipe.batch[batchIdx].status = 'error';
            pipe.batch[batchIdx].error = msg;
            pipe.errorMessage = '[' + srv.name + '] ' + msg;
            var marked = false;
            pipe.steps.forEach(function (st) {
              if (!marked && st.status === 'running') {
                st.status = 'error';
                st.detail = msg;
                marked = true;
              }
            });
            if (!marked) {
              pipe.steps[pipe.steps.length - 1].status = 'error';
              pipe.steps[pipe.steps.length - 1].detail = msg;
            }
          });
      });
    });

    chain.then(function () {
      pipe.lastTotalMs = Date.now() - startAll;
      pipe.lastDeployedMcpId = lastMcpId;
      pipe.status = successCount === targets.length ? 'success' : (successCount > 0 ? 'success' : 'error');
      var latestState = getStateSafe(ctx);
      if (pageState.mountedContainer) {
        renderWorkspaceStatus(pageState.mountedContainer, latestState);
        renderPipelineSlot(pageState.mountedContainer, latestState);
        renderPreflightAndCta(pageState.mountedContainer, latestState);
        renderKpiSlot(pageState.mountedContainer, latestState);
        renderRuntimeMatrix(pageState.mountedContainer, latestState, ctx);
      }
      if (successCount === targets.length) {
        toast(ctx, '已成功部署 ' + draft.name.trim() + ' 到 ' + successCount + ' 个远端节点', 'success');
      } else if (successCount > 0) {
        toast(ctx, '部分节点部署成功 (' + successCount + '/' + targets.length + ')，请查看流水线错误详情', 'warning');
      } else {
        toast(ctx, '部署失败: ' + (pipe.errorMessage || '请检查远端 Agent 状态'), 'error');
      }
    });
  }

  /* =========================================================================
   * 10. Runtime Controls, Sync & Redeploy Prefill
   * ========================================================================= */

  function triggerSyncRemote(ctx, silent) {
    if (pageState.syncing) return;
    if (silent && pageState.pipeline && pageState.pipeline.status === 'running') return;
    var state = getStateSafe(ctx);
    if (silent && (!state.settings || state.settings.connectionMode !== 'live')) return;
    var targets =
      pageState.filters.serverId !== 'all'
        ? [findServer(state, pageState.filters.serverId)].filter(Boolean)
        : state.servers.filter(function (s) { return s.agentState === 'ready'; });

    if (!targets.length) {
      if (!silent) toast(ctx, '当前没有可同步的 Agent Ready 节点', 'warning');
      return;
    }

    pageState.syncing = true;
    if (!silent && pageState.mountedContainer) syncRuntimeToolbarControls(pageState.mountedContainer, state);

    var syncedTotal = 0;
    var failedNodes = [];
    var anyChanged = false;

    Promise.all(
      targets.map(function (srv) {
        return ctx.adapter
          .syncServerMcps(srv, { silent: !!silent })
          .then(function (res) {
            if (res && res.ok && Array.isArray(res.instances)) {
              if (res.changed) anyChanged = true;
              if (!silent) {
                res.instances.forEach(function (inst) {
                  upsertInstanceInStore(ctx, srv, inst);
                });
              }
              syncedTotal += res.instances.length;
            } else if (res && res.ok === false) {
              failedNodes.push(srv.name);
            }
          })
          .catch(function () {
            failedNodes.push(srv.name);
          });
      })
    ).then(function () {
      pageState.syncing = false;
      pageState.lastAutoSyncAt = new Date().toISOString();
      var latest = getStateSafe(ctx);
      if (pageState.mountedContainer) {
        if (!silent) {
          renderWorkspaceStatus(pageState.mountedContainer, latest);
          renderKpiSlot(pageState.mountedContainer, latest);
          renderRuntimeMatrix(pageState.mountedContainer, latest, ctx);
        } else if (anyChanged && canBackgroundRefreshMatrix(pageState.mountedContainer)) {
          renderWorkspaceStatus(pageState.mountedContainer, latest);
          renderKpiSlot(pageState.mountedContainer, latest);
          renderRuntimeMatrix(pageState.mountedContainer, latest, ctx);
        }
      }
      if (silent && pageState.activeDrawer && pageState.activeDrawer.tab === 'logs' && !pageState.activeDrawer.loadingLogs) {
        loadDrawerLogs(ctx, true);
      }
      if (!silent) {
        if (failedNodes.length) {
          toast(ctx, '同步完成 (' + syncedTotal + ' 实例)，部分节点不可达: ' + failedNodes.join(', '), 'warning');
        } else {
          toast(ctx, '已同步 ' + targets.length + ' 个节点的远端 MCP 列表 (' + syncedTotal + ' 实例)', 'success');
        }
      }
    });
  }

  function handleMcpControl(ctx, mcpId, action) {
    var state = getStateSafe(ctx);
    var mcp = findMcp(state, mcpId);
    if (!mcp) return;
    var srv = findServer(state, mcp.serverId);
    if (!srv) {
      toast(ctx, '找不到该 MCP 所属的服务器节点', 'error');
      return;
    }
    var actionLabels = { start: '启动', stop: '停止', restart: '重启' };
    pageState.busyMcps[mcpId] = action;
    if (pageState.mountedContainer) renderRuntimeMatrix(pageState.mountedContainer, state, ctx);

    ctx.adapter
      .controlMcp(srv, mcpId, action)
      .then(function (res) {
        delete pageState.busyMcps[mcpId];
        if (!res || res.ok === false) {
          throw new Error((res && res.error) || '操作失败');
        }
        var expectedStatus = action === 'stop' ? 'stopped' : 'running';
        var currentMcp = findMcp(getStateSafe(ctx), mcpId);
        if (currentMcp && currentMcp.status !== expectedStatus) {
          var patch = res.instance || {};
          if (!patch.status) {
            patch.status = expectedStatus;
            if (action === 'stop') {
              patch.cpuPct = 0;
              patch.memoryMb = 0;
              patch.pid = null;
            } else if (action === 'restart') {
              patch.uptimeSec = 1;
            }
          }
          if (ctx.store && typeof ctx.store.updateMcp === 'function') {
            ctx.store.updateMcp(mcpId, patch);
          }
        } else if (pageState.mountedContainer) {
          var refreshed = getStateSafe(ctx);
          renderWorkspaceStatus(pageState.mountedContainer, refreshed);
          renderKpiSlot(pageState.mountedContainer, refreshed);
          renderRuntimeMatrix(pageState.mountedContainer, refreshed, ctx);
        }
        toast(ctx, '已' + (actionLabels[action] || action) + ' ' + mcp.name, 'success');
        if (pageState.activeDrawer && pageState.activeDrawer.mcpId === mcpId) {
          renderDrawerContent(ctx);
        }
      })
      .catch(function (err) {
        delete pageState.busyMcps[mcpId];
        if (pageState.mountedContainer) renderRuntimeMatrix(pageState.mountedContainer, getStateSafe(ctx), ctx);
        toast(ctx, (actionLabels[action] || action) + '失败: ' + (err && err.message ? err.message : err), 'error');
      });
  }

  function handleDeleteMcp(ctx, mcpId, onDeleted) {
    var state = getStateSafe(ctx);
    var mcp = findMcp(state, mcpId);
    if (!mcp) return;
    var srv = findServer(state, mcp.serverId);

    var confirmPromise =
      ctx.ui && typeof ctx.ui.confirm === 'function'
        ? ctx.ui.confirm({
            title: '删除远程 MCP 实例',
            message: '确认停止并移除 ' + mcp.name + ' (' + (srv ? srv.name : mcp.serverId) + ') 吗？该操作会清理远端守护配置与网关路由。',
            confirmText: '确认删除',
            cancelText: '取消',
            danger: true
          })
        : Promise.resolve(window.confirm('确认删除 ' + mcp.name + ' 吗？'));

    confirmPromise.then(function (confirmed) {
      if (!confirmed) return;
      pageState.busyMcps[mcpId] = 'delete';
      if (pageState.mountedContainer) renderRuntimeMatrix(pageState.mountedContainer, getStateSafe(ctx), ctx);

      var op = srv && ctx.adapter && typeof ctx.adapter.controlMcp === 'function'
        ? ctx.adapter.controlMcp(srv, mcpId, 'delete')
        : Promise.resolve({ ok: true });

      op.then(function () {
        delete pageState.busyMcps[mcpId];
        var stillExists = !!findMcp(getStateSafe(ctx), mcpId);
        if (stillExists && ctx.store && typeof ctx.store.deleteMcp === 'function') {
          ctx.store.deleteMcp(mcpId);
        }
        toast(ctx, '已删除 MCP 实例 ' + mcp.name, 'success');
        if (typeof onDeleted === 'function') onDeleted();
      }).catch(function (err) {
        delete pageState.busyMcps[mcpId];
        if (pageState.mountedContainer) renderRuntimeMatrix(pageState.mountedContainer, getStateSafe(ctx), ctx);
        toast(ctx, '删除失败: ' + (err && err.message ? err.message : err), 'error');
      });
    });
  }

  function prefillForRedeploy(container, ctx, mcpId) {
    var state = getStateSafe(ctx);
    var mcp = findMcp(state, mcpId);
    if (!mcp) return;
    var draft = ensureDraft(state);

    draft.files = [];
    draft.archiveFile = null;
    draft.remoteArchivePath = '';
    draft.archiveBase64 = '';
    draft.archiveName = '';
    draft.archiveSize = 0;
    draft.skippedCount = 0;

    draft.name = mcp.name || '';
    draft.slug = mcp.slug || slugify(mcp.name);
    draft.slugTouched = true;
    draft.version = mcp.version || '1.0.0';
    draft.description = mcp.description || '';
    draft.selectedServerIds = mcp.serverId ? [mcp.serverId] : draft.selectedServerIds;
    draft.transport = mcp.transport || 'stdio';
    draft.bridgeMode = mcp.bridgeMode || 'auto-http';
    draft.command = mcp.command || 'node';
    draft.argsText = formatArgsString(mcp.args || []);
    draft.autoRestart = mcp.autoRestart !== false;
    draft.advancedOpen = true;
    setDraftEnvFromObject(draft, mcp.env || {}, state.settings);

    if (mcp.sourceType === 'package') {
      draft.activeTab = 'package';
      draft.sourceType = 'package';
      draft.pkgKind = mcp.command === 'uvx' ? 'uvx' : mcp.command === 'npx' ? 'npx' : 'git';
      draft.pkgSpec = Array.isArray(mcp.args) ? (mcp.args[0] === '-y' ? (mcp.args[1] || '') : (mcp.args[0] || '')) : '';
    } else if (mcp.sourceType === 'mcp-json') {
      draft.activeTab = 'mcp-json';
      draft.sourceType = 'mcp-json';
      var obj = { mcpServers: {} };
      obj.mcpServers[mcp.slug || mcp.name] = { command: mcp.command, args: mcp.args || [], env: mcp.env || {} };
      draft.mcpJsonRaw = JSON.stringify(obj, null, 2);
      var parsed = parseMcpJsonText(draft.mcpJsonRaw);
      draft.mcpJsonEntries = parsed.entries;
      draft.mcpJsonSelectedKey = parsed.entries[0] ? parsed.entries[0].key : '';
      draft.mcpJsonError = parsed.error;
    } else {
      draft.activeTab = 'files';
      draft.sourceType = 'files';
      draft.sourceLabel = mcp.sourceLabel || (mcp.name + ' (重新部署配置)');
      draft.detectedSummary = '已从现有运行实例载入配置，可直接点击重新部署或拖入新版代码包覆盖';
    }

    syncIdentityInputs(container);
    renderUploadPanels(container, ctx);
    switchWorkspaceTab('deploy', container, ctx, true);
    toast(ctx, '已载入 ' + mcp.name + ' 的配置到上传区，可直接修改或重新上传部署', 'info');
  }

  function focusUploadSection() {
    switchWorkspaceTab('deploy', pageState.mountedContainer, pageState.mountedCtx, true);
  }

  /* =========================================================================
   * 11. Slide-Over MCP Detail & Tool Inspector Drawer (4 Tabs)
   * ========================================================================= */

  function generateSampleArgsFromSchema(schema) {
    if (!schema || typeof schema !== 'object') return {};
    var props = schema.properties || {};
    var req = Array.isArray(schema.required) ? schema.required : [];
    var out = {};
    Object.keys(props).forEach(function (k) {
      var p = props[k] || {};
      var isReq = req.indexOf(k) !== -1;
      if (p.default !== undefined) {
        out[k] = p.default;
      } else if (Array.isArray(p.enum) && p.enum.length) {
        out[k] = p.enum[0];
      } else if (p.type === 'number' || p.type === 'integer') {
        out[k] = 10;
      } else if (p.type === 'boolean') {
        out[k] = false;
      } else if (p.type === 'array') {
        out[k] = [];
      } else if (p.type === 'object') {
        out[k] = {};
      } else if (isReq || Object.keys(props).length <= 3) {
        out[k] = k === 'path' ? '/data/workspace/README.md' : k === 'message' ? 'Hello from AgentNexus' : k === 'query' ? 'mcp protocol' : 'sample_' + k;
      }
    });
    return out;
  }

  function resolveEffectiveServerToken(srv) {
    if (!srv) return '';
    var isSelf = Boolean(srv.isSelfHost === true || srv.id === 'srv-self-host');
    if (isSelf) {
      return String(
        (window.MCPRelay && window.MCPRelay.gatewayInfo && window.MCPRelay.gatewayInfo.gatewayToken) ||
        srv.token ||
        (window.MCPRelay && window.MCPRelay.auth && typeof window.MCPRelay.auth.getSessionToken === 'function' && window.MCPRelay.auth.getSessionToken()) ||
        ''
      );
    }
    return String(srv.token || '');
  }

  function fallbackGenerateClientConfig(adapter, server, mcp, clientType) {
    if (adapter && typeof adapter.generateClientConfig === 'function') {
      try {
        var res = adapter.generateClientConfig(server, mcp, clientType);
        if (res) return typeof res === 'string' ? res : JSON.stringify(res, null, 2);
      } catch (_) {}
    }
    var url = mcp.endpointUrl || getExposedUrlPreview(adapter, server, mcp);
    var token = resolveEffectiveServerToken(server) || '<YOUR_SERVER_TOKEN>';
    var key = mcp.slug || mcp.name;
    var entry =
      clientType === 'antigravity'
        ? { serverUrl: url, headers: { Authorization: 'Bearer ' + token } }
        : { url: url, transport: mcp.transport === 'sse' || mcp.bridgeMode === 'auto-sse' ? 'sse' : 'streamable-http', headers: { Authorization: 'Bearer ' + token } };
    var wrap = { mcpServers: {} };
    wrap.mcpServers[key] = entry;
    return JSON.stringify(wrap, null, 2);
  }

  function openMcpDrawer(ctx, mcpId, initialTab) {
    var state = getStateSafe(ctx);
    var mcp = findMcp(state, mcpId);
    if (!mcp) return;
    var srv = findServer(state, mcp.serverId);
    var st = getMcpStatusMeta(mcp.status);

    var firstTool = Array.isArray(mcp.tools) && mcp.tools[0] ? mcp.tools[0] : null;
    var drawerState = {
      mcpId: mcpId,
      tab: initialTab || 'overview',
      selectedToolName: firstTool ? firstTool.name : '',
      argsText: firstTool ? JSON.stringify(generateSampleArgsFromSchema(firstTool.inputSchema), null, 2) : '{}',
      argsError: '',
      toolResult: null,
      callingTool: false,
      inspecting: false,
      showRawSchema: false,
      clientType: 'antigravity',
      maskConfigToken: false,
      revealEnv: !(state.settings && state.settings.maskSecretsByDefault !== false),
      logLevel: 'ALL',
      logSearch: '',
      logs: Array.isArray(mcp.logs) ? mcp.logs.slice() : [],
      loadingLogs: false,
      bodyEl: null,
      close: null
    };

    pageState.activeDrawer = drawerState;

    ctx.ui.openDrawer({
      title: mcp.name + (mcp.version ? ' v' + mcp.version : ''),
      subtitle: (srv ? srv.name : mcp.serverId) + ' · ' + (mcp.endpointUrl || ''),
      badge: { text: st.label + ' · ' + formatProtocolDisplay(mcp), tone: st.tone },
      width: 660,
      render: function (bodyEl, close) {
        drawerState.bodyEl = bodyEl;
        drawerState.close = close;
        bindDrawerEvents(bodyEl, ctx);
        renderDrawerContent(ctx);
        if (drawerState.tab === 'logs') {
          loadDrawerLogs(ctx);
        }
        return function onDrawerClose() {
          if (pageState.activeDrawer === drawerState) {
            pageState.activeDrawer = null;
          }
        };
      }
    });
  }

  function loadDrawerLogs(ctx, silent) {
    var ds = pageState.activeDrawer;
    if (!ds) return;
    var state = getStateSafe(ctx);
    var mcp = findMcp(state, ds.mcpId);
    if (!mcp) return;
    var srv = findServer(state, mcp.serverId);
    if (!srv || !ctx.adapter || typeof ctx.adapter.fetchMcpLogs !== 'function') {
      ds.logs = Array.isArray(mcp.logs) ? mcp.logs.slice() : [];
      renderDrawerTabBody(ctx);
      return;
    }
    if (!silent) {
      ds.loadingLogs = true;
      renderDrawerTabBody(ctx);
    } else {
      ds.loadingLogs = true;
    }
    ctx.adapter
      .fetchMcpLogs(srv, mcp.id, { silent: !!silent })
      .then(function (res) {
        ds.loadingLogs = false;
        var remoteLogs = Array.isArray(res) ? res : (res && Array.isArray(res.logs) ? res.logs : []);
        var storeLogs = Array.isArray(mcp.logs) ? mcp.logs : [];
        var seen = {};
        var merged = [];
        storeLogs.concat(remoteLogs).forEach(function (entry) {
          if (!entry) return;
          var key = (entry.ts || '') + '|' + (entry.level || '') + '|' + (entry.message || '');
          if (!seen[key]) {
            seen[key] = true;
            merged.push(entry);
          }
        });
        var changed = merged.length !== ds.logs.length;
        ds.logs = merged;
        if (!silent || (changed && canBackgroundRefreshDrawer(ds))) {
          renderDrawerTabBody(ctx);
        }
      })
      .catch(function (err) {
        ds.loadingLogs = false;
        if (!silent) {
          toast(ctx, '拉取实例日志失败: ' + (err && err.message ? err.message : err), 'warning');
          renderDrawerTabBody(ctx);
        }
      });
  }

  function renderDrawerContent(ctx) {
    var ds = pageState.activeDrawer;
    if (!ds || !ds.bodyEl || !document.body.contains(ds.bodyEl)) {
      pageState.activeDrawer = null;
      return;
    }
    var state = getStateSafe(ctx);
    var mcp = findMcp(state, ds.mcpId);
    if (!mcp) {
      if (typeof ds.close === 'function') ds.close();
      pageState.activeDrawer = null;
      return;
    }

    var tabs = [
      { id: 'overview', label: '概览与运行态', icon: 'monitoring' },
      { id: 'inspector', label: 'Tools 能力调试', icon: 'troubleshoot' },
      { id: 'config', label: '客户端接入配置', icon: 'integration_instructions' },
      { id: 'logs', label: '实例实时日志', icon: 'terminal' }
    ];

    ds.bodyEl.innerHTML =
      '<div class="mh-drawer-wrap">' +
      '  <div class="mh-drawer-tabs">' +
      tabs
        .map(function (t) {
          return (
            '<button type="button" class="mh-drawer-tab' + (ds.tab === t.id ? ' is-active' : '') + '" data-drawer-tab="' + t.id + '">' +
            '  <span class="material-symbols-outlined" style="font-size:16px;">' + t.icon + '</span>' +
            '  <span>' + t.label + '</span>' +
            '</button>'
          );
        })
        .join('') +
      '  </div>' +
      '  <div data-drawer-slot="body"></div>' +
      '</div>';

    renderDrawerTabBody(ctx);
  }

  function renderDrawerTabBody(ctx) {
    var ds = pageState.activeDrawer;
    if (!ds || !ds.bodyEl || !document.body.contains(ds.bodyEl)) return;
    var slot = ds.bodyEl.querySelector('[data-drawer-slot="body"]');
    if (!slot) return;
    var state = getStateSafe(ctx);
    var mcp = findMcp(state, ds.mcpId);
    if (!mcp) return;
    var srv = findServer(state, mcp.serverId);

    if (ds.tab === 'overview') {
      renderDrawerOverview(slot, mcp, srv, state, ctx, ds);
    } else if (ds.tab === 'inspector') {
      renderDrawerInspector(slot, mcp, srv, ctx, ds);
    } else if (ds.tab === 'config') {
      renderDrawerConfig(slot, mcp, srv, ctx, ds);
    } else {
      renderDrawerLogs(slot, mcp, ds);
    }
  }

  function renderDrawerOverview(slot, mcp, srv, state, ctx, ds) {
    var st = getMcpStatusMeta(mcp.status);
    var isRunning = mcp.status === 'running' || mcp.status === 'degraded';
    var deployPath = mcp.deployDir || ((srv && srv.deployRoot ? srv.deployRoot : '/opt/mcp-relay') + '/instances/' + (mcp.slug || mcp.id));
    var cmdFull = (mcp.command || 'node') + (Array.isArray(mcp.args) && mcp.args.length ? ' ' + formatArgsString(mcp.args) : '');
    var envMap = mcp.env && typeof mcp.env === 'object' ? mcp.env : {};
    var envKeys = Object.keys(envMap).length ? Object.keys(envMap) : (Array.isArray(mcp.envKeys) ? mcp.envKeys : []);
    var showSparks = state.settings.showSparklines !== false;

    var envHtml = envKeys.length
      ? envKeys
          .map(function (k) {
            var hasVal = Object.prototype.hasOwnProperty.call(envMap, k);
            var valText = hasVal ? (ds.revealEnv ? String(envMap[k]) : '••••••••') : '(仅远端密钥)';
            return (
              '<div class="mh-file-row">' +
              '  <span style="color:var(--accent);">' + esc(k) + '</span>' +
              '  <span style="color:var(--text-secondary);">' + esc(valText) + '</span>' +
              '</div>'
            );
          })
          .join('')
      : '<div style="font-size:12px;color:var(--text-muted);">未注入额外环境变量</div>';

    slot.innerHTML =
      '<div style="display:flex;flex-direction:column;gap:14px;">' +
      '  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:10px 12px;background:var(--bg-inset);border:1px solid var(--border-default);border-radius:var(--radius-md,6px);">' +
      '    <div style="display:flex;align-items:center;gap:8px;">' +
      '      <span class="mh-dot ' + st.dot + '"></span>' +
      '      <span style="font-weight:600;font-size:13px;">' + esc(st.label) + '</span>' +
      '      <span class="mh-mcp-proto">' + esc(formatProtocolDisplay(mcp)) + '</span>' +
      '      ' + (mcp.pid ? '<span class="mh-pill">PID ' + esc(mcp.pid) + '</span>' : '') +
      '    </div>' +
      '    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
      (isRunning
        ? '<button type="button" class="mh-btn mh-btn-sm" data-drawer-control="stop"><span class="material-symbols-outlined" style="font-size:15px;color:var(--rose);">stop_circle</span><span>停止</span></button>'
        : '<button type="button" class="mh-btn mh-btn-sm" data-drawer-control="start"><span class="material-symbols-outlined" style="font-size:15px;color:var(--emerald);">play_circle</span><span>启动</span></button>') +
      '      <button type="button" class="mh-btn mh-btn-sm" data-drawer-control="restart"><span class="material-symbols-outlined" style="font-size:15px;">restart_alt</span><span>重启</span></button>' +
      '      <button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-export-mcp="' + esc(mcp.id) + '" title="导出离线压缩包 (.tar.gz)"><span class="material-symbols-outlined" style="font-size:15px;">download</span><span>导出离线包 (.tar.gz)</span></button>' +
      '      <button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-drawer-redeploy="1"><span class="material-symbols-outlined" style="font-size:15px;">publish</span><span>重新部署</span></button>' +
      '      <button type="button" class="mh-btn mh-btn-danger mh-btn-sm" data-drawer-delete="1"><span class="material-symbols-outlined" style="font-size:15px;">delete_outline</span></button>' +
      '    </div>' +
      '  </div>' +
      '  <div class="mh-endpoint-bar">' +
      '    <span class="mh-endpoint-text">' + esc(mcp.endpointUrl || '--') + '</span>' +
      '    <button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-copy-text="' + esc(mcp.endpointUrl || '') + '">复制端点</button>' +
      '  </div>' +
      '  <div class="mh-kv-grid">' +
      '    <div class="mh-kv-item"><div class="mh-kv-k">所属节点</div><div class="mh-kv-v">' + esc(srv ? srv.name + ' (' + srv.host + ')' : mcp.serverId) + '</div></div>' +
      '    <div class="mh-kv-item"><div class="mh-kv-k">远端部署路径</div><div class="mh-kv-v">' + esc(deployPath) + '</div></div>' +
      '    <div class="mh-kv-item"><div class="mh-kv-k">启动命令</div><div class="mh-kv-v">' + esc(cmdFull) + '</div></div>' +
      '    <div class="mh-kv-item"><div class="mh-kv-k">传输与桥接策略</div><div class="mh-kv-v">' + esc((mcp.transport || 'stdio') + ' · ' + (mcp.bridgeMode || 'auto-http')) + '</div></div>' +
      '    <div class="mh-kv-item"><div class="mh-kv-k">守护进程 / 自动重启</div><div class="mh-kv-v">' + esc((mcp.processManager || 'systemd') + ' · ' + (mcp.autoRestart !== false ? '已开启' : '已关闭')) + '</div></div>' +
      '    <div class="mh-kv-item"><div class="mh-kv-k">最近部署时间</div><div class="mh-kv-v">' + esc(formatRelativeTime(ctx, mcp.deployedAt)) + '</div></div>' +
      '  </div>' +
      '  <div class="mh-kv-item" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">' +
      '    <div style="display:flex;gap:18px;flex-wrap:wrap;font-family:var(--font-mono);font-size:12px;">' +
      '      <div><div class="mh-kv-k">CPU</div><div>' + (mcp.status === 'stopped' ? '0%' : (Number(mcp.cpuPct) || 0) + '%') + '</div></div>' +
      '      <div><div class="mh-kv-k">内存</div><div>' + (mcp.status === 'stopped' ? '0 MB' : Math.round(Number(mcp.memoryMb) || 0) + ' MB') + '</div></div>' +
      '      <div><div class="mh-kv-k">24h 调用</div><div>' + esc(formatCompactNumber(mcp.requests24h || 0)) + '</div></div>' +
      '      <div><div class="mh-kv-k">P95 延迟</div><div>' + (mcp.p95LatencyMs ? mcp.p95LatencyMs + 'ms' : '--') + '</div></div>' +
      '      <div><div class="mh-kv-k">运行时长</div><div>' + esc(mcp.status === 'stopped' ? '已停止' : formatDuration(ctx, mcp.uptimeSec)) + '</div></div>' +
      '    </div>' +
      (showSparks ? renderSparklineSvg(ctx, mcp.sparkline, 'var(--accent)') : '') +
      '  </div>' +
      '  <div>' +
      '    <div class="mh-field-label">' +
      '      <span>环境变量键列表 (' + envKeys.length + ')</span>' +
      (Object.keys(envMap).length
        ? '<button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-drawer-toggle-env="1">' + (ds.revealEnv ? '隐藏明文' : '显示明文') + '</button>'
        : '') +
      '    </div>' +
      '    <div style="display:flex;flex-direction:column;gap:5px;">' + envHtml + '</div>' +
      '  </div>' +
      '</div>';
  }

  function renderDrawerInspector(slot, mcp, srv, ctx, ds) {
    var tools = Array.isArray(mcp.tools) ? mcp.tools : [];
    var resources = Array.isArray(mcp.resources) ? mcp.resources : [];
    var prompts = Array.isArray(mcp.prompts) ? mcp.prompts : [];

    var selectedTool = tools.filter(function (t) { return t.name === ds.selectedToolName; })[0] || tools[0] || null;
    if (selectedTool && ds.selectedToolName !== selectedTool.name) {
      ds.selectedToolName = selectedTool.name;
      ds.argsText = JSON.stringify(generateSampleArgsFromSchema(selectedTool.inputSchema), null, 2);
    }

    var schemaChipsHtml = '';
    if (selectedTool && selectedTool.inputSchema && selectedTool.inputSchema.properties) {
      var props = selectedTool.inputSchema.properties;
      var req = Array.isArray(selectedTool.inputSchema.required) ? selectedTool.inputSchema.required : [];
      schemaChipsHtml =
        '<div class="mh-schema-chips">' +
        Object.keys(props)
          .map(function (k) {
            var p = props[k] || {};
            var isReq = req.indexOf(k) !== -1;
            return '<span class="mh-pill' + (isReq ? ' is-cyan' : '') + '">' + esc(k) + (isReq ? '*' : '') + ': ' + esc(p.type || 'any') + '</span>';
          })
          .join('') +
        '</div>';
    }

    var toolListHtml = tools.length
      ? '<div class="mh-tool-list">' +
        tools
          .map(function (t) {
            var active = selectedTool && selectedTool.name === t.name;
            var paramCnt = t.inputSchema && t.inputSchema.properties ? Object.keys(t.inputSchema.properties).length : 0;
            return (
              '<button type="button" class="mh-tool-item' + (active ? ' is-selected' : '') + '" data-select-tool="' + esc(t.name) + '">' +
              '  <div class="mh-tool-item-name"><span>' + esc(t.name) + '</span><span class="mh-pill">' + paramCnt + ' 参数</span></div>' +
              (t.description ? '<div class="mh-tool-item-desc">' + esc(t.description) + '</div>' : '') +
              '</button>'
            );
          })
          .join('') +
        '</div>'
      : '<div class="mh-empty-box" style="padding:18px;">' +
        '  <div style="font-size:12.5px;">尚未缓存该实例的 Tools 列表</div>' +
        '  <button type="button" class="mh-btn mh-btn-sm" data-drawer-inspect-refresh="1">立即执行 tools/list 探测</button>' +
        '</div>';

    var resultHtml = '';
    if (ds.toolResult) {
      var resOk = ds.toolResult.ok !== false;
      var formattedOut = '';
      try {
        formattedOut = typeof ds.toolResult.payload === 'string' ? ds.toolResult.payload : JSON.stringify(ds.toolResult.payload, null, 2);
      } catch (_) {
        formattedOut = String(ds.toolResult.payload);
      }
      resultHtml =
        '<div style="display:flex;flex-direction:column;gap:6px;">' +
        '  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
        '    <div style="display:flex;align-items:center;gap:6px;">' +
        '      <span class="mh-pill ' + (resOk ? 'is-emerald' : 'is-rose') + '">' + (resOk ? 'tools/call 成功' : '调用出错') + '</span>' +
        (ds.toolResult.latencyMs != null ? '<span class="mh-pill">' + esc(formatMs(ds.toolResult.latencyMs)) + '</span>' : '') +
        '    </div>' +
        '    <button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-copy-result="1">复制输出 JSON</button>' +
        '  </div>' +
        '  <pre class="mh-code-slot">' + esc(formattedOut) + '</pre>' +
        '</div>';
    }

    var extrasHtml = '';
    if (resources.length || prompts.length) {
      extrasHtml =
        '<div class="mh-two-col">' +
        '  <div class="mh-kv-item">' +
        '    <div class="mh-kv-k">Resources (' + resources.length + ')</div>' +
        (resources.length
          ? resources.map(function (r) { return '<div class="mh-mono" style="font-size:11px;color:var(--text-secondary);margin-top:3px;">' + esc(r.uri || r.name) + '</div>'; }).join('')
          : '<div style="font-size:11.5px;color:var(--text-muted);">无暴露资源</div>') +
        '  </div>' +
        '  <div class="mh-kv-item">' +
        '    <div class="mh-kv-k">Prompts (' + prompts.length + ')</div>' +
        (prompts.length
          ? prompts.map(function (p) { return '<div class="mh-mono" style="font-size:11px;color:var(--text-secondary);margin-top:3px;">' + esc(p.name) + (p.description ? ' · ' + esc(p.description) : '') + '</div>'; }).join('')
          : '<div style="font-size:11.5px;color:var(--text-muted);">无提示词模板</div>') +
        '  </div>' +
        '</div>';
    }

    slot.innerHTML =
      '<div style="display:flex;flex-direction:column;gap:12px;">' +
      '  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
      '    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
      '      <span class="mh-pill is-cyan">Tools: ' + tools.length + '</span>' +
      '      <span class="mh-pill">Resources: ' + resources.length + '</span>' +
      '      <span class="mh-pill">Prompts: ' + prompts.length + '</span>' +
      '    </div>' +
      '    <button type="button" class="mh-btn mh-btn-sm" data-drawer-inspect-refresh="1"' + (ds.inspecting ? ' disabled' : '') + '>' +
      '      <span class="material-symbols-outlined' + (ds.inspecting ? ' mh-spin' : '') + '" style="font-size:15px;">sync</span>' +
      '      <span>' + (ds.inspecting ? '探测中...' : '刷新能力列表') + '</span>' +
      '    </button>' +
      '  </div>' +
      toolListHtml +
      (selectedTool
        ? '<div style="display:flex;flex-direction:column;gap:9px;padding:12px;background:var(--bg-card);border:1px solid var(--border-default);border-radius:var(--radius-md,6px);">' +
          '  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
          '    <div>' +
          '      <div class="mh-mono" style="font-size:13px;font-weight:600;color:var(--accent);">' + esc(selectedTool.name) + '</div>' +
          (selectedTool.description ? '<div style="font-size:11.5px;color:var(--text-secondary);margin-top:2px;">' + esc(selectedTool.description) + '</div>' : '') +
          '    </div>' +
          '    <button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-drawer-toggle-schema="1">' + (ds.showRawSchema ? '隐藏 Schema' : '查看 inputSchema') + '</button>' +
          '  </div>' +
          schemaChipsHtml +
          (ds.showRawSchema ? '<pre class="mh-code-slot" style="max-height:150px;">' + esc(JSON.stringify(selectedTool.inputSchema || {}, null, 2)) + '</pre>' : '') +
          '  <div>' +
          '    <div class="mh-field-label">' +
          '      <span>调用参数 (JSON)</span>' +
          '      <div style="display:flex;gap:6px;">' +
          '        <button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-drawer-format-args="1" style="padding:2px 7px;font-size:11px;">格式化</button>' +
          '        <button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-drawer-reset-args="1" style="padding:2px 7px;font-size:11px;">生成示例参数</button>' +
          '      </div>' +
          '    </div>' +
          '    <textarea class="mh-textarea" rows="5" data-drawer-input="tool-args">' + esc(ds.argsText) + '</textarea>' +
          (ds.argsError ? '<div style="font-size:11px;color:var(--rose);margin-top:4px;">' + esc(ds.argsError) + '</div>' : '') +
          '  </div>' +
          '  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
          '    <span class="mh-mono" style="font-size:11px;color:var(--text-muted);">POST /api/mcps/' + esc(mcp.id) + '/call</span>' +
          '    <button type="button" class="mh-btn mh-btn-primary mh-btn-sm" data-drawer-call-tool="1"' + (ds.callingTool ? ' disabled' : '') + '>' +
          '      <span class="material-symbols-outlined' + (ds.callingTool ? ' mh-spin' : '') + '" style="font-size:15px;">' + (ds.callingTool ? 'progress_activity' : 'play_arrow') + '</span>' +
          '      <span>' + (ds.callingTool ? '执行中...' : '执行 tools/call') + '</span>' +
          '    </button>' +
          '  </div>' +
          '</div>'
        : '') +
      resultHtml +
      extrasHtml +
      '</div>';
  }

  function renderDrawerConfig(slot, mcp, srv, ctx, ds) {
    var rawConfig = fallbackGenerateClientConfig(ctx.adapter, srv, mcp, ds.clientType);
    var displayConfig = rawConfig;
    var effectiveToken = resolveEffectiveServerToken(srv);
    if (ds.maskConfigToken && effectiveToken) {
      displayConfig = rawConfig.split(effectiveToken).join('mcpr_••••••••••••');
    }
    var activeMeta = CLIENT_CONFIG_META.filter(function (c) { return c.id === ds.clientType; })[0] || CLIENT_CONFIG_META[0];

    slot.innerHTML =
      '<div style="display:flex;flex-direction:column;gap:12px;">' +
      '  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
      '    <div class="mh-seg">' +
      CLIENT_CONFIG_META.map(function (c) {
        return '<button type="button" class="mh-seg-btn' + (ds.clientType === c.id ? ' is-active' : '') + '" data-client-type="' + c.id + '">' + esc(c.label) + '</button>';
      }).join('') +
      '    </div>' +
      '    <label class="mh-toggle" style="font-size:11.5px;color:var(--text-secondary);">' +
      '      <input type="checkbox" data-drawer-mask-token="1"' + (ds.maskConfigToken ? ' checked' : '') + ' />' +
      '      <span class="mh-toggle-track"></span>' +
      '      <span>掩码预览 Token</span>' +
      '    </label>' +
      '  </div>' +
      '  <div class="mh-endpoint-bar">' +
      '    <span class="mh-endpoint-text">目标配置文件: ' + esc(activeMeta.pathHint) + '</span>' +
      '    <button type="button" class="mh-btn mh-btn-primary mh-btn-sm" data-copy-client-config="1">' +
      '      <span class="material-symbols-outlined" style="font-size:14px;">content_copy</span>' +
      '      <span>一键复制配置</span>' +
      '    </button>' +
      '  </div>' +
      '  <pre class="mh-code-slot" style="max-height:360px;">' + esc(displayConfig) + '</pre>' +
      '  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:11.5px;color:var(--text-secondary);">' +
      '    <span>提示：点击“一键复制配置”会复制包含完整 Bearer Token 的可直接粘贴 JSON。</span>' +
      (effectiveToken
        ? '<button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-copy-text="' + esc(effectiveToken) + '">仅复制 Bearer Token</button>'
        : '') +
      '  </div>' +
      '</div>';
  }

  function renderDrawerLogs(slot, mcp, ds) {
    var q = ds.logSearch.trim().toLowerCase();
    var filtered = ds.logs.filter(function (entry) {
      if (ds.logLevel !== 'ALL' && String(entry.level || 'INFO').toUpperCase() !== ds.logLevel) return false;
      if (q) {
        var text = ((entry.ts || '') + ' ' + (entry.level || '') + ' ' + (entry.source || '') + ' ' + (entry.message || '')).toLowerCase();
        if (text.indexOf(q) === -1) return false;
      }
      return true;
    });

    var linesHtml = filtered.length
      ? filtered
          .map(function (l) {
            var lvl = String(l.level || 'INFO').toUpperCase();
            return (
              '<div class="mh-log-line">' +
              '  <span class="mh-log-ts">[' + esc(l.ts || '--:--:--') + ']</span>' +
              '  <span class="mh-log-lvl ' + esc(lvl) + '">' + esc(lvl) + '</span>' +
              '  <span class="mh-log-src">[' + esc(l.source || 'mcp') + ']</span>' +
              '  <span class="mh-log-msg">' + esc(l.message || '') + '</span>' +
              '</div>'
            );
          })
          .join('')
      : '<div style="color:var(--text-muted);padding:14px 0;text-align:center;">' + (ds.loadingLogs ? '正在从远端拉取日志...' : '暂无匹配的日志记录') + '</div>';

    // Preserve search input focus if already mounted
    var existingViewport = slot.querySelector('[data-drawer-log-viewport]');
    if (existingViewport) {
      existingViewport.innerHTML = linesHtml;
      var cntEl = slot.querySelector('[data-drawer-log-count]');
      if (cntEl) cntEl.textContent = filtered.length + ' / ' + ds.logs.length + ' 条';
      var lvlBtns = slot.querySelectorAll('[data-log-level]');
      for (var i = 0; i < lvlBtns.length; i++) {
        lvlBtns[i].classList.toggle('is-active', lvlBtns[i].getAttribute('data-log-level') === ds.logLevel);
      }
      return;
    }

    slot.innerHTML =
      '<div style="display:flex;flex-direction:column;gap:10px;">' +
      '  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
      '    <div class="mh-seg">' +
      ['ALL', 'INFO', 'WARN', 'ERROR']
        .map(function (lvl) {
          return '<button type="button" class="mh-seg-btn' + (ds.logLevel === lvl ? ' is-active' : '') + '" data-log-level="' + lvl + '">' + lvl + '</button>';
        })
        .join('') +
      '    </div>' +
      '    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
      '      <input type="text" class="mh-input" data-drawer-input="log-search" value="' + esc(ds.logSearch) + '" placeholder="搜索日志..." style="width:150px;" />' +
      '      <button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-drawer-refresh-logs="1"><span class="material-symbols-outlined' + (ds.loadingLogs ? ' mh-spin' : '') + '" style="font-size:15px;">refresh</span></button>' +
      '      <button type="button" class="mh-btn mh-btn-sm" data-drawer-export-logs="1"><span class="material-symbols-outlined" style="font-size:15px;">download</span><span>导出 .log</span></button>' +
      '    </div>' +
      '  </div>' +
      '  <div class="mh-log-viewport" data-drawer-log-viewport="1">' + linesHtml + '</div>' +
      '  <div style="display:flex;align-items:center;justify-content:space-between;font-size:11px;color:var(--text-muted);" class="mh-mono">' +
      '    <span data-drawer-log-count="1">' + filtered.length + ' / ' + ds.logs.length + ' 条</span>' +
      '    <span>GET /api/mcps/' + esc(mcp.id) + '/logs</span>' +
      '  </div>' +
      '</div>';
  }

  function exportLogsToFile(mcp, logs) {
    var content = logs
      .map(function (l) {
        return '[' + (l.ts || '--:--:--') + '] [' + String(l.level || 'INFO').toUpperCase() + '] [' + (l.source || 'mcp') + '] ' + (l.message || '');
      })
      .join('\n');
    var blob = new Blob([content || '# Empty log\n'], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = (mcp.slug || mcp.name || 'mcp') + '-' + new Date().toISOString().slice(0, 10) + '.log';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  /* =========================================================================
   * 11.5 Super-Gateway Config Modal, Single MCP Export & Migration Modal
   * ========================================================================= */

  function triggerNativeDownloadLink(url, suggestedFilename) {
    var a = document.createElement('a');
    a.href = url;
    if (suggestedFilename) {
      a.setAttribute('download', suggestedFilename);
    }
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  function triggerSingleMcpExport(ctx, mcpIdOrSlug, includeRuntime, explicitSrv) {
    if (!ctx) return;
    var state = getStateSafe(ctx);
    var mcp = findMcp(state, mcpIdOrSlug);
    if (!mcp) {
      mcp = state.mcps.filter(function (m) {
        return m.slug === mcpIdOrSlug || m.remoteId === mcpIdOrSlug;
      })[0] || null;
    }
    var srv = explicitSrv || (mcp ? findServer(state, mcp.serverId) : null) || resolveRuntimeTargetServer(state);
    if (!srv) {
      toast(ctx, '未找到目标服务器节点', 'warning');
      return;
    }

    var slug = (mcp && (mcp.slug || slugify(mcp.name))) || String(mcpIdOrSlug || 'mcp');
    var displayName = (mcp && mcp.name) || slug;
    var isLive = Boolean(state.settings && state.settings.connectionMode === 'live');

    if (isLive && ctx.adapter && typeof ctx.adapter.getSingleMcpExportUrl === 'function') {
      var dlUrl = ctx.adapter.getSingleMcpExportUrl(srv, (mcp && mcp.id) || slug, {
        includeRuntime: Boolean(includeRuntime)
      });
      var fileName = slug + (includeRuntime ? '-full.tar.gz' : '-offline.tar.gz');
      triggerNativeDownloadLink(dlUrl, fileName);
      toast(ctx, '已触发流式下载 ' + displayName + ' 离线压缩包 (' + fileName + ')', 'success');
      return;
    }

    // Mock mode preview fallback
    var mockPreview = {
      schema: 'mcp-relay-single-mcp-archive-preview',
      mode: 'mock-preview',
      note: '当前为 Mock 演示模式预览清单；切换至 Live 实连模式后将由服务端直接流式输出真实 .tar.gz 源码与配置压缩包。',
      exportedAt: new Date().toISOString(),
      includeRuntime: Boolean(includeRuntime),
      server: {
        id: srv.id,
        name: srv.name,
        host: srv.host
      },
      instance: mcp
        ? {
            slug: mcp.slug,
            name: mcp.name,
            version: mcp.version || '1.0.0',
            transport: mcp.transport || 'stdio',
            bridgeMode: mcp.bridgeMode || 'auto-http',
            command: mcp.command || 'node',
            args: mcp.args || [],
            envKeys: Object.keys(mcp.env || {}),
            toolsCount: mcp.toolsCount != null ? mcp.toolsCount : (mcp.tools || []).length,
            tools: mcp.tools || []
          }
        : { slug: slug, name: displayName }
    };
    var blob = new Blob([JSON.stringify(mockPreview, null, 2)], { type: 'application/json;charset=utf-8' });
    var blobUrl = URL.createObjectURL(blob);
    triggerNativeDownloadLink(blobUrl, slug + '-offline-preview.json');
    setTimeout(function () { URL.revokeObjectURL(blobUrl); }, 1500);
    toast(ctx, '[Mock 预览] 已导出 ' + displayName + ' 离线包清单预览（切换 Live 模式可流式下载真实 .tar.gz 压缩包）', 'info');
  }

  var SUPER_GW_CLIENTS = [
    { id: 'claude-code', label: 'Claude Code', hint: '终端一行命令接入 或 ~/.claude.json' },
    { id: 'cursor', label: 'Cursor', hint: '.cursor/mcp.json (项目或全局)' },
    { id: 'antigravity', label: 'Antigravity', hint: '~/.gemini/antigravity/mcp_config.json' },
    { id: 't3-code', label: 'T3 Code', hint: '~/.t3/mcp_servers.json' },
    { id: 'magpie', label: 'Magpie', hint: '~/.magpie/library.json (统一聚合 MCP 源)' }
  ];

  function buildSuperGatewayClientSnippet(clientType, superUrl, token) {
    var tok = token || '<YOUR_SERVER_TOKEN>';
    var authHeader = { Authorization: 'Bearer ' + tok };

    if (clientType === 'claude-code') {
      var cliCmd = 'claude mcp add --transport http mcp-relay-all "' + superUrl + '" --header "Authorization: Bearer ' + tok + '"';
      var claudeJson = JSON.stringify({
        mcpServers: {
          'mcp-relay-all': {
            type: 'http',
            url: superUrl,
            headers: authHeader
          }
        }
      }, null, 2);
      return {
        cli: cliCmd,
        json: claudeJson,
        copyPrimary: cliCmd
      };
    }

    if (clientType === 'cursor') {
      var cursorJson = JSON.stringify({
        mcpServers: {
          'mcp-relay-all': {
            url: superUrl,
            transport: 'streamable-http',
            headers: authHeader
          }
        }
      }, null, 2);
      return { cli: '', json: cursorJson, copyPrimary: cursorJson };
    }

    if (clientType === 'antigravity') {
      var agyJson = JSON.stringify({
        mcpServers: {
          'mcp-relay-all': {
            serverUrl: superUrl,
            transport: 'streamable-http',
            headers: authHeader
          }
        }
      }, null, 2);
      return { cli: '', json: agyJson, copyPrimary: agyJson };
    }

    if (clientType === 't3-code') {
      var t3Json = JSON.stringify({
        mcpServers: {
          'mcp-relay-all': {
            transport: 'http',
            url: superUrl,
            headers: authHeader,
            enabled: true
          }
        }
      }, null, 2);
      return { cli: '', json: t3Json, copyPrimary: t3Json };
    }

    // Magpie
    var magpieJson = JSON.stringify({
      mcpServers: {
        'mcp-relay-all': {
          name: '智枢台统一聚合超级网关 (/mcp/all)',
          transport: 'streamable-http',
          url: superUrl,
          headers: authHeader,
          enabled: true
        }
      }
    }, null, 2);
    return { cli: '', json: magpieJson, copyPrimary: magpieJson };
  }

  function openSuperGatewayConfigModal(ctx, initialServerId) {
    if (!ctx || !ctx.ui || typeof ctx.ui.openModal !== 'function') return;
    var state = getStateSafe(ctx);
    var defaultSrv = (initialServerId && findServer(state, initialServerId)) || resolveRuntimeTargetServer(state);
    if (!defaultSrv) {
      toast(ctx, '请先配置至少一台服务器节点', 'warning');
      return;
    }

    var modalState = {
      serverId: defaultSrv.id,
      clientType: 'claude-code',
      maskToken: false
    };

    ctx.ui.openModal({
      title: '统一聚合超级网关接入配置 (/mcp/all)',
      subtitle: '只需配置 1 个 /mcp/all 端点，自动动态汇聚该节点全部运行中 MCP 的所有 Tools、Resources 与 Prompts',
      width: 680,
      render: function (bodyEl, close) {
        function renderBody() {
          var latest = getStateSafe(ctx);
          var srv = findServer(latest, modalState.serverId) || resolveRuntimeTargetServer(latest) || defaultSrv;
          var superUrl = (ctx.adapter && typeof ctx.adapter.getSuperGatewayUrl === 'function')
            ? ctx.adapter.getSuperGatewayUrl(srv)
            : ((srv.gatewayProtocol || 'http') + '://' + (srv.host || '127.0.0.1') + ':' + (srv.gatewayPort || 8443) + '/mcp/all');
          var realToken = resolveEffectiveServerToken(srv) || '<YOUR_SERVER_TOKEN>';
          var snippet = buildSuperGatewayClientSnippet(modalState.clientType, superUrl, realToken);

          var maskStr = function (txt) {
            if (!modalState.maskToken || !realToken || realToken === '<YOUR_SERVER_TOKEN>') return txt;
            return String(txt || '').split(realToken).join('mcpr_••••••••••••');
          };

          var activeClient = SUPER_GW_CLIENTS.filter(function (c) { return c.id === modalState.clientType; })[0] || SUPER_GW_CLIENTS[0];
          var nodeMcps = latest.mcps.filter(function (m) { return m.serverId === srv.id && (m.status === 'running' || m.status === 'degraded'); });
          var toolsSum = nodeMcps.reduce(function (s, m) {
            return s + (m.toolsCount != null ? Number(m.toolsCount) : (Array.isArray(m.tools) ? m.tools.length : 0));
          }, 0);

          bodyEl.innerHTML =
            '<div style="display:flex;flex-direction:column;gap:14px;">' +
            '  <div class="mh-mig-top">' +
            '    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">' +
            '      <span class="material-symbols-outlined" style="color:var(--accent);font-size:18px;">dns</span>' +
            '      <span style="font-size:12.5px;font-weight:600;color:var(--text-primary);">聚合节点:</span>' +
            (latest.servers.length > 1
              ? '<select class="mh-toolbar-select" data-sgw-server style="height:32px;min-height:32px;">' +
                latest.servers.map(function (s) {
                  return '<option value="' + esc(s.id) + '"' + (s.id === srv.id ? ' selected' : '') + '>' + esc(s.name) + ' (' + esc(s.host || '同源节点') + ')</option>';
                }).join('') +
                '</select>'
              : '<span class="mh-mono" style="font-size:12.5px;color:var(--accent);font-weight:600;">' + esc(srv.name) + '</span>') +
            '      <span class="mh-pill is-emerald">' + nodeMcps.length + ' 服务 · ' + toolsSum + ' Tools 实时聚合中</span>' +
            '    </div>' +
            '    <label class="mh-toggle" style="font-size:12px;color:var(--text-secondary);">' +
            '      <input type="checkbox" data-sgw-mask' + (modalState.maskToken ? ' checked' : '') + ' />' +
            '      <span class="mh-toggle-track"></span>' +
            '      <span>掩码预览密钥</span>' +
            '    </label>' +
            '  </div>' +

            '  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
            '    <div class="mh-seg" style="flex-wrap:wrap;">' +
            SUPER_GW_CLIENTS.map(function (c) {
              return '<button type="button" class="mh-seg-btn' + (modalState.clientType === c.id ? ' is-active' : '') + '" data-sgw-client="' + esc(c.id) + '">' + esc(c.label) + '</button>';
            }).join('') +
            '    </div>' +
            '    <button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-sgw-copy-url="' + esc(superUrl) + '">' +
            '      <span class="material-symbols-outlined" style="font-size:14px;">content_copy</span>' +
            '      <span>仅复制 URL</span>' +
            '    </button>' +
            '  </div>' +

            (snippet.cli
              ? '<div style="display:flex;flex-direction:column;gap:6px;">' +
                '  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
                '    <span style="font-size:12px;font-weight:600;color:var(--text-primary);">方式 A：Claude Code CLI 一键添加命令（推荐，直接粘贴到终端回车）</span>' +
                '    <button type="button" class="mh-btn mh-btn-primary mh-btn-sm" data-sgw-copy-cli>' +
                '      <span class="material-symbols-outlined" style="font-size:14px;">content_copy</span>' +
                '      <span>复制 CLI 命令</span>' +
                '    </button>' +
                '  </div>' +
                '  <pre class="mh-code-slot" style="white-space:pre-wrap;word-break:break-all;max-height:110px;">' + esc(maskStr(snippet.cli)) + '</pre>' +
                '</div>'
              : '') +

            '  <div style="display:flex;flex-direction:column;gap:6px;">' +
            '    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
            '      <span style="font-size:12px;font-weight:600;color:var(--text-primary);">' + (snippet.cli ? '方式 B：JSON 配置文件 · ' : '配置文件路径 · ') + '<code class="mh-mono" style="color:var(--accent);">' + esc(activeClient.hint) + '</code></span>' +
            '      <button type="button" class="mh-btn ' + (snippet.cli ? 'mh-btn-sm' : 'mh-btn-primary mh-btn-sm') + '" data-sgw-copy-json>' +
            '        <span class="material-symbols-outlined" style="font-size:14px;">content_copy</span>' +
            '        <span>一键复制 JSON 配置</span>' +
            '      </button>' +
            '    </div>' +
            '    <pre class="mh-code-slot" style="max-height:240px;">' + esc(maskStr(snippet.json)) + '</pre>' +
            '  </div>' +

            '  <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-top:6px;border-top:1px solid var(--border-subtle);font-size:12px;color:var(--text-muted);">' +
            '    <span>自动携带真实 Bearer Token，支持子服务工具名冲突智能前缀路由与零重启热增删。</span>' +
            '    <button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-sgw-close>关闭</button>' +
            '  </div>' +
            '</div>';
        }

        renderBody();

        bodyEl.addEventListener('click', function (ev) {
          var clientBtn = ev.target.closest('[data-sgw-client]');
          if (clientBtn) {
            modalState.clientType = clientBtn.getAttribute('data-sgw-client');
            renderBody();
            return;
          }
          var copyUrlBtn = ev.target.closest('[data-sgw-copy-url]');
          if (copyUrlBtn) {
            copyText(ctx, copyUrlBtn.getAttribute('data-sgw-copy-url') || '', '已复制超级网关 /mcp/all 地址');
            return;
          }
          if (ev.target.closest('[data-sgw-copy-cli]')) {
            var latest1 = getStateSafe(ctx);
            var srv1 = findServer(latest1, modalState.serverId) || defaultSrv;
            var url1 = ctx.adapter.getSuperGatewayUrl(srv1);
            var tok1 = resolveEffectiveServerToken(srv1) || '<YOUR_SERVER_TOKEN>';
            var snip1 = buildSuperGatewayClientSnippet(modalState.clientType, url1, tok1);
            copyText(ctx, snip1.cli, '已复制 Claude Code 一键接入命令（含真实 Bearer Token）');
            return;
          }
          if (ev.target.closest('[data-sgw-copy-json]')) {
            var latest2 = getStateSafe(ctx);
            var srv2 = findServer(latest2, modalState.serverId) || defaultSrv;
            var url2 = ctx.adapter.getSuperGatewayUrl(srv2);
            var tok2 = resolveEffectiveServerToken(srv2) || '<YOUR_SERVER_TOKEN>';
            var snip2 = buildSuperGatewayClientSnippet(modalState.clientType, url2, tok2);
            copyText(ctx, snip2.json, '已复制 ' + modalState.clientType + ' JSON 接入配置（含真实 Bearer Token）');
            return;
          }
          if (ev.target.closest('[data-sgw-close]')) {
            close();
          }
        });

        bodyEl.addEventListener('change', function (ev) {
          if (ev.target.hasAttribute('data-sgw-server')) {
            modalState.serverId = ev.target.value;
            renderBody();
          } else if (ev.target.hasAttribute('data-sgw-mask')) {
            modalState.maskToken = Boolean(ev.target.checked);
            renderBody();
          }
        });
      }
    });
  }

  /* =========================================================================
   * 11.55 Virtual Gateway Groups (/mcp/group/:slug), /mcp/all Filter & Local+WSL Sync
   * ========================================================================= */

  var LOCAL_DEPLOYER_URL_KEY = 'mcp_relay_local_deployer_url_v1';
  var DEFAULT_LOCAL_DEPLOYER_URL = 'http://127.0.0.1:17880';

  function loadLocalDeployerUrl() {
    try {
      var saved = window.localStorage && window.localStorage.getItem(LOCAL_DEPLOYER_URL_KEY);
      if (saved && String(saved).trim()) {
        return String(saved).trim().replace(/\/+$/, '');
      }
    } catch (_) {}
    return DEFAULT_LOCAL_DEPLOYER_URL;
  }

  function saveLocalDeployerUrl(rawUrl) {
    var clean = String(rawUrl || '').trim().replace(/\/+$/, '') || DEFAULT_LOCAL_DEPLOYER_URL;
    try {
      if (window.localStorage) {
        window.localStorage.setItem(LOCAL_DEPLOYER_URL_KEY, clean);
      }
    } catch (_) {}
    return clean;
  }

  function sanitizeGroupSlug(val) {
    return String(val || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
  }

  function resolveServerGatewayBaseUrl(ctx, srv) {
    if (!srv) return 'http://127.0.0.1:8443';
    if (ctx && ctx.adapter && typeof ctx.adapter.getSuperGatewayUrl === 'function') {
      var sUrl = String(ctx.adapter.getSuperGatewayUrl(srv) || '').replace(/\/+$/, '');
      if (/\/mcp\/all$/i.test(sUrl)) {
        return sUrl.replace(/\/mcp\/all$/i, '');
      }
    }
    if (ctx && ctx.adapter && typeof ctx.adapter.getServerGatewayBaseUrl === 'function') {
      var b = ctx.adapter.getServerGatewayBaseUrl(srv);
      if (b) return String(b).replace(/\/+$/, '');
    }
    return ((srv.gatewayProtocol || 'http') + '://' + (srv.host || '127.0.0.1') + ':' + (srv.gatewayPort || 8443)).replace(/\/+$/, '');
  }

  function buildGroupGatewayUrl(ctx, srv, groupSlug) {
    var cleanSlug = sanitizeGroupSlug(groupSlug) || 'group';
    if (ctx && ctx.adapter && typeof ctx.adapter.getGroupGatewayUrl === 'function') {
      var gUrl = ctx.adapter.getGroupGatewayUrl(srv, cleanSlug);
      if (gUrl) return gUrl;
    }
    return resolveServerGatewayBaseUrl(ctx, srv) + '/mcp/group/' + encodeURIComponent(cleanSlug);
  }

  function normalizeGatewayGroupsPayload(raw) {
    var r = raw && typeof raw === 'object' ? raw : {};
    var rawEx = Array.isArray(r.superGatewayExcludedSlugs)
      ? r.superGatewayExcludedSlugs
      : (Array.isArray(r.excludedSlugs) ? r.excludedSlugs : []);
    var exSeen = {};
    var excluded = [];
    rawEx.forEach(function (item) {
      var s = sanitizeGroupSlug(item);
      if (s && !exSeen[s]) {
        exSeen[s] = 1;
        excluded.push(s);
      }
    });

    var rawGroups = [];
    if (Array.isArray(r.groups)) {
      rawGroups = r.groups;
    } else if (r.groups && typeof r.groups === 'object') {
      rawGroups = Object.keys(r.groups).map(function (k) {
        return Object.assign({ slug: k }, r.groups[k] || {});
      });
    }

    var groups = [];
    var grpSeen = {};
    rawGroups.forEach(function (g) {
      if (!g || typeof g !== 'object') return;
      var gSlug = sanitizeGroupSlug(g.slug || g.id || g.key || g.name);
      if (!gSlug || gSlug === 'all' || grpSeen[gSlug]) return;
      grpSeen[gSlug] = 1;
      var rawMembers = Array.isArray(g.mcpSlugs)
        ? g.mcpSlugs
        : (Array.isArray(g.slugs) ? g.slugs : (Array.isArray(g.mcps) ? g.mcps : []));
      var mSeen = {};
      var members = [];
      rawMembers.forEach(function (m) {
        var ms = sanitizeGroupSlug(m);
        if (ms && !mSeen[ms]) {
          mSeen[ms] = 1;
          members.push(ms);
        }
      });
      groups.push({
        slug: gSlug,
        name: String(g.name || g.label || gSlug).trim() || gSlug,
        description: String(g.description || '').trim(),
        mcpSlugs: members,
        slugs: members.slice()
      });
    });

    return {
      superGatewayExcludedSlugs: excluded,
      groups: groups
    };
  }

  function fetchGatewayGroupsCompat(ctx, srv) {
    if (ctx && ctx.adapter && typeof ctx.adapter.getGatewayGroups === 'function') {
      return Promise.resolve(ctx.adapter.getGatewayGroups(srv)).then(function (res) {
        var norm = normalizeGatewayGroupsPayload(res);
        if (srv && srv.id) pageState.gatewayGroupsCache[srv.id] = norm;
        return norm;
      });
    }
    var cached = srv && srv.id && pageState.gatewayGroupsCache[srv.id];
    if (cached) return Promise.resolve(normalizeGatewayGroupsPayload(cached));
    return Promise.resolve({ superGatewayExcludedSlugs: [], groups: [] });
  }

  function saveGatewayGroupsCompat(ctx, srv, payload) {
    var norm = normalizeGatewayGroupsPayload(payload);
    if (ctx && ctx.adapter && typeof ctx.adapter.saveGatewayGroups === 'function') {
      return Promise.resolve(ctx.adapter.saveGatewayGroups(srv, {
        superGatewayExcludedSlugs: norm.superGatewayExcludedSlugs,
        groups: norm.groups
      })).then(function (res) {
        var savedNorm = (res && (res.groups || res.superGatewayExcludedSlugs))
          ? normalizeGatewayGroupsPayload(res)
          : norm;
        if (srv && srv.id) pageState.gatewayGroupsCache[srv.id] = savedNorm;
        return savedNorm;
      });
    }
    if (srv && srv.id) pageState.gatewayGroupsCache[srv.id] = norm;
    return Promise.resolve(norm);
  }

  function normalizeDiscoveredLocalClient(raw, idx) {
    var t = raw && typeof raw === 'object' ? raw : {};
    var rawEnv = String(t.env || t.environment || t.platform || t.os || '').trim();
    var distro = String(t.distro || t.wslDistro || t.distroName || '').trim();
    if (!distro && /^wsl[:\s·-]+(.+)$/i.test(rawEnv)) {
      distro = rawEnv.replace(/^wsl[:\s·-]+/i, '').trim();
    }
    var pathProbe = String(t.mcpConfigPath || t.configPath || t.skillsDir || t.homeDir || '');
    var isWsl = Boolean(
      t.isWsl ||
      t.wsl ||
      distro ||
      /wsl/i.test(rawEnv) ||
      /^\\\\wsl/i.test(pathProbe)
    );
    var envGroupKey = isWsl ? ('wsl:' + (distro || 'WSL')) : 'windows';
    var envLabel = isWsl ? (distro ? ('WSL · ' + distro) : 'WSL 子系统') : 'Windows 本机';

    var rawClient = String(t.client || t.clientType || t.clientId || t.app || t.kind || t.name || '').trim().toLowerCase();
    var clientLabel = String(t.label || t.clientName || t.name || '').trim();
    if (!clientLabel || /universal\s*\(\.agents\)/i.test(clientLabel) || rawClient === 'agents' || rawClient === '.agents') {
      if (rawClient.indexOf('claude') >= 0) clientLabel = 'Claude Code';
      else if (rawClient.indexOf('codex') >= 0) clientLabel = 'Codex';
      else if (rawClient.indexOf('antigravity') >= 0) clientLabel = 'Antigravity';
      else if (rawClient.indexOf('cursor') >= 0) clientLabel = 'Cursor';
      else if (rawClient.indexOf('agent') >= 0) clientLabel = '通用 .agents';
      else clientLabel = clientLabel || ('客户端 ' + (idx + 1));
    }

    var id = String(t.id || t.targetId || (envGroupKey + ':' + (rawClient || idx)));
    var mcpPath = String(t.mcpConfigPath || t.configPath || t.mcpPath || '').trim();
    var supportsMcp = t.supportsMcp !== undefined
      ? Boolean(t.supportsMcp)
      : (rawClient !== 'agents' && rawClient !== '.agents' && rawClient !== 'universal');

    return {
      id: id,
      isWsl: isWsl,
      distro: distro,
      envGroupKey: envGroupKey,
      envLabel: envLabel,
      clientType: rawClient,
      label: clientLabel,
      mcpConfigPath: mcpPath,
      skillsDir: String(t.skillsDir || t.skillDir || '').trim(),
      supportsMcp: supportsMcp,
      detected: t.detected !== false && t.exists !== false && t.installed !== false
    };
  }

  function discoverLocalClientsCompat(ctx, deployerUrl) {
    var cleanUrl = saveLocalDeployerUrl(deployerUrl);
    if (ctx && ctx.adapter && typeof ctx.adapter.discoverLocalClients === 'function') {
      return Promise.resolve(ctx.adapter.discoverLocalClients(cleanUrl)).then(function (res) {
        var arr = Array.isArray(res && res.targets)
          ? res.targets
          : (Array.isArray(res && res.clients) ? res.clients : (Array.isArray(res) ? res : []));
        return {
          ok: true,
          deployerUrl: cleanUrl,
          targets: arr.map(normalizeDiscoveredLocalClient)
        };
      });
    }
    return window.fetch(cleanUrl + '/api/local-clients/discover', {
      method: 'GET',
      headers: { Accept: 'application/json' }
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok || (data && data.ok === false)) {
          throw new Error((data && (data.error || data.message)) || ('探测本机与 WSL 客户端失败 (HTTP ' + res.status + ')'));
        }
        var arr = Array.isArray(data.targets) ? data.targets : (Array.isArray(data.clients) ? data.clients : []);
        return {
          ok: true,
          deployerUrl: cleanUrl,
          targets: arr.map(normalizeDiscoveredLocalClient)
        };
      });
    });
  }

  function syncToLocalClientsCompat(ctx, deployerUrl, payload) {
    var cleanUrl = saveLocalDeployerUrl(deployerUrl);
    if (ctx && ctx.adapter && typeof ctx.adapter.syncToLocalClients === 'function') {
      return Promise.resolve(ctx.adapter.syncToLocalClients(cleanUrl, payload));
    }
    return window.fetch(cleanUrl + '/api/local-clients/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload || {})
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok || (data && data.ok === false)) {
          throw new Error((data && (data.error || data.message)) || ('写入本机与 WSL 客户端配置失败 (HTTP ' + res.status + ')'));
        }
        return data || { ok: true };
      });
    });
  }

  function buildGatewayMcpJsonSnippet(serverKey, gatewayUrl, token) {
    var obj = { mcpServers: {} };
    var entry = {
      url: gatewayUrl,
      transport: 'streamable-http'
    };
    if (token) {
      entry.headers = { Authorization: 'Bearer ' + token };
    }
    obj.mcpServers[serverKey] = entry;
    return JSON.stringify(obj, null, 2);
  }

  function openGatewayGroupsModal(ctx, initialServerId) {
    if (!ctx || !ctx.ui || typeof ctx.ui.openModal !== 'function') return;
    var state = getStateSafe(ctx);
    var defaultSrv = (initialServerId && findServer(state, initialServerId)) || resolveRuntimeTargetServer(state);
    if (!defaultSrv) {
      toast(ctx, '请先配置至少一台服务器节点', 'warning');
      return;
    }

    var mState = {
      serverId: defaultSrv.id,
      loading: true,
      saving: false,
      errorMsg: '',
      excludedMap: {},
      groups: [],
      newSlug: '',
      newName: '',
      newMembers: {},
      customSlugInput: '',
      disposed: false
    };

    ctx.ui.openModal({
      title: '超级网关过滤与场景分组路由',
      subtitle: '配置 /mcp/all 上下文精简过滤策略，并按研发场景创建独立的 /mcp/group/<slug> 虚拟分组网关',
      width: 780,
      render: function (bodyEl, close) {
        function getActiveSrv() {
          var latest = getStateSafe(ctx);
          return findServer(latest, mState.serverId) || resolveRuntimeTargetServer(latest) || defaultSrv;
        }

        function getNodeMcps(srv) {
          var latest = getStateSafe(ctx);
          var list = latest.mcps.filter(function (m) { return m.serverId === srv.id; });
          var seen = {};
          var out = [];
          list.forEach(function (m) {
            var sl = sanitizeGroupSlug(m.slug || slugify(m.name));
            if (!sl || seen[sl]) return;
            seen[sl] = 1;
            out.push({
              slug: sl,
              name: m.name || sl,
              status: m.status || 'stopped',
              toolsCount: m.toolsCount != null ? Number(m.toolsCount) : (Array.isArray(m.tools) ? m.tools.length : 0)
            });
          });
          // Ensure any previously excluded slugs not currently in list are still visible to toggle back
          Object.keys(mState.excludedMap).forEach(function (exSlug) {
            if (mState.excludedMap[exSlug] && !seen[exSlug]) {
              seen[exSlug] = 1;
              out.push({ slug: exSlug, name: exSlug, status: 'stopped', toolsCount: 0 });
            }
          });
          return out;
        }

        function buildCurrentPayload() {
          var excluded = Object.keys(mState.excludedMap).filter(function (k) {
            return Boolean(mState.excludedMap[k]);
          });
          var groups = mState.groups.map(function (g) {
            var cleanMembers = (g.mcpSlugs || []).slice();
            return {
              slug: g.slug,
              name: g.name || g.slug,
              description: g.description || '',
              mcpSlugs: cleanMembers,
              slugs: cleanMembers.slice()
            };
          });
          return {
            superGatewayExcludedSlugs: excluded,
            groups: groups
          };
        }

        function loadServerGroups() {
          var srv = getActiveSrv();
          mState.loading = true;
          mState.errorMsg = '';
          renderBody();
          fetchGatewayGroupsCompat(ctx, srv).then(function (cfg) {
            if (mState.disposed) return;
            mState.loading = false;
            var nextEx = {};
            (cfg.superGatewayExcludedSlugs || []).forEach(function (s) { nextEx[s] = true; });
            mState.excludedMap = nextEx;
            mState.groups = (cfg.groups || []).map(function (g) {
              return {
                slug: g.slug,
                name: g.name,
                description: g.description || '',
                mcpSlugs: (g.mcpSlugs || []).slice()
              };
            });
            renderBody();
          }).catch(function (err) {
            if (mState.disposed) return;
            mState.loading = false;
            mState.errorMsg = (err && err.message) || '读取网关分组配置失败';
            renderBody();
          });
        }

        function captureCreateInputs() {
          var slugInp = bodyEl.querySelector('[data-gwg-new-slug]');
          var nameInp = bodyEl.querySelector('[data-gwg-new-name]');
          var customInp = bodyEl.querySelector('[data-gwg-custom-slug]');
          if (slugInp) mState.newSlug = slugInp.value;
          if (nameInp) mState.newName = nameInp.value;
          if (customInp) mState.customSlugInput = customInp.value;
        }

        function renderBody() {
          if (mState.disposed) return;
          var latest = getStateSafe(ctx);
          var srv = getActiveSrv();
          var mcps = getNodeMcps(srv);
          var realToken = resolveEffectiveServerToken(srv) || '';

          var includedCount = 0;
          var includedTools = 0;
          var excludedCount = 0;
          mcps.forEach(function (m) {
            if (mState.excludedMap[m.slug]) {
              excludedCount++;
            } else {
              includedCount++;
              includedTools += (m.toolsCount || 0);
            }
          });

          var sectionAMcpsHtml = mcps.length === 0
            ? '<div style="font-size:12px;color:var(--text-muted);padding:10px 4px;">当前节点暂无已部署的 MCP 服务，部署后可在此按需排除重型服务。</div>'
            : '<div class="mh-gwg-mcp-grid">' +
              mcps.map(function (m) {
                var isExcluded = Boolean(mState.excludedMap[m.slug]);
                var isIncluded = !isExcluded;
                var dotCls = m.status === 'running' ? 'is-emerald' : (m.status === 'degraded' ? 'is-amber' : 'is-rose');
                return (
                  '<label class="mh-gwg-mcp-row ' + (isIncluded ? 'is-included' : 'is-excluded') + '">' +
                    '<div style="display:flex;align-items:center;gap:8px;min-width:0;">' +
                      '<input type="checkbox" data-gwg-include-mcp="' + esc(m.slug) + '"' + (isIncluded ? ' checked' : '') + ' />' +
                      '<span class="mh-dot ' + dotCls + '"></span>' +
                      '<div style="min-width:0;">' +
                        '<div style="font-size:12.5px;font-weight:600;color:var(--text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(m.name) + '</div>' +
                        '<div class="mh-mono" style="font-size:11px;color:var(--text-muted);">' + esc(m.slug) + ' · ' + m.toolsCount + ' 个工具</div>' +
                      '</div>' +
                    '</div>' +
                    (isIncluded
                      ? '<span class="mh-pill is-emerald">已收录</span>'
                      : '<span class="mh-pill is-amber">已排除</span>') +
                  '</label>'
                );
              }).join('') +
              '</div>';

          var allCandidateSlugs = mcps.map(function (m) { return m.slug; });
          Object.keys(mState.newMembers).forEach(function (k) {
            if (mState.newMembers[k] && allCandidateSlugs.indexOf(k) === -1) {
              allCandidateSlugs.push(k);
            }
          });

          var groupsListHtml = mState.groups.length === 0
            ? '<div style="padding:16px;border-radius:8px;background:var(--bg-card);border:1px dashed var(--border-default);text-align:center;font-size:12.5px;color:var(--text-muted);">暂未创建场景分组网关，可使用上方快捷预设或在下方新建分组（如芯片验证工具组、通用研发工具组）。</div>'
            : '<div class="mh-gwg-group-list">' +
              mState.groups.map(function (g) {
                var groupUrl = buildGroupGatewayUrl(ctx, srv, g.slug);
                var groupSlugs = Array.isArray(g.mcpSlugs) ? g.mcpSlugs : [];
                var chipPool = mcps.map(function (m) { return m.slug; });
                groupSlugs.forEach(function (gs) {
                  if (chipPool.indexOf(gs) === -1) chipPool.push(gs);
                });
                return (
                  '<div class="mh-gwg-group-card" data-gwg-card="' + esc(g.slug) + '">' +
                    '<div class="mh-gwg-group-top">' +
                      '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
                        '<span style="font-family:var(--font-display);font-size:13.5px;font-weight:600;color:var(--text-primary);">' + esc(g.name) + '</span>' +
                        '<span class="mh-pill is-cyan">/mcp/group/' + esc(g.slug) + '</span>' +
                        '<span class="mh-pill">' + groupSlugs.length + ' 个成员服务</span>' +
                      '</div>' +
                      '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
                        '<button type="button" class="mh-btn mh-btn-sm" data-gwg-copy-url="' + esc(groupUrl) + '">' +
                          '<span class="material-symbols-outlined" style="font-size:13px;">content_copy</span><span>复制地址</span>' +
                        '</button>' +
                        '<button type="button" class="mh-btn mh-btn-sm" data-gwg-copy-json="' + esc(g.slug) + '">' +
                          '<span class="material-symbols-outlined" style="font-size:13px;">code</span><span>复制 mcp.json</span>' +
                        '</button>' +
                        '<button type="button" class="mh-btn mh-btn-sm" data-gwg-push-local="' + esc(g.slug) + '">' +
                          '<span class="material-symbols-outlined" style="font-size:13px;">devices</span><span>下发本机 + WSL</span>' +
                        '</button>' +
                        '<button type="button" class="mh-btn mh-btn-danger mh-btn-sm" data-gwg-del-group="' + esc(g.slug) + '">' +
                          '<span class="material-symbols-outlined" style="font-size:13px;">delete_outline</span><span>删除</span>' +
                        '</button>' +
                      '</div>' +
                    '</div>' +
                    '<div class="mh-gwg-url-bar">' +
                      '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(groupUrl) + '</span>' +
                    '</div>' +
                    '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
                      '<span style="font-size:11.5px;color:var(--text-muted);margin-right:2px;">包含服务：</span>' +
                      (chipPool.length > 0
                        ? chipPool.map(function (sl) {
                            var active = groupSlugs.indexOf(sl) >= 0;
                            return (
                              '<button type="button" class="mh-gwg-chip-pick' + (active ? ' is-selected' : '') + '" data-gwg-toggle-member="' + esc(sl) + '" data-gwg-group="' + esc(g.slug) + '">' +
                                '<span class="material-symbols-outlined" style="font-size:12px;">' + (active ? 'check' : 'add') + '</span>' +
                                '<span>' + esc(sl) + '</span>' +
                              '</button>'
                            );
                          }).join('')
                        : '<span style="font-size:11.5px;color:var(--text-muted);">未选择成员服务</span>') +
                    '</div>' +
                  '</div>'
                );
              }).join('') +
              '</div>';

          bodyEl.innerHTML =
            '<div style="display:flex;flex-direction:column;gap:14px;">' +
              '<div class="mh-mig-top">' +
                '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">' +
                  '<span class="material-symbols-outlined" style="color:var(--accent);font-size:18px;">dns</span>' +
                  '<span style="font-size:12.5px;font-weight:600;color:var(--text-primary);">目标网关节点：</span>' +
                  (latest.servers.length > 1
                    ? '<select class="mh-toolbar-select" data-gwg-server style="height:32px;min-height:32px;">' +
                      latest.servers.map(function (s) {
                        return '<option value="' + esc(s.id) + '"' + (s.id === srv.id ? ' selected' : '') + '>' + esc(s.name) + ' (' + esc(s.host || '同源节点') + ')</option>';
                      }).join('') +
                      '</select>'
                    : '<span class="mh-mono" style="font-size:12.5px;color:var(--accent);font-weight:600;">' + esc(srv.name) + '</span>') +
                '</div>' +
                '<span class="mh-pill is-emerald"><span class="material-symbols-outlined" style="font-size:13px;">bolt</span><span>tools/list &lt; 2ms 内存热缓存已启用</span></span>' +
              '</div>' +

              (mState.errorMsg
                ? '<div class="mh-banner is-amber"><div class="mh-banner-main"><span class="material-symbols-outlined">warning</span><span>' + esc(mState.errorMsg) + '</span></div></div>'
                : '') +

              (mState.loading
                ? '<div class="mh-banner is-cyan"><div class="mh-banner-main"><span class="material-symbols-outlined mh-spin">sync</span><span>正在读取节点网关分组与上下文过滤规则…</span></div></div>'
                : '') +

              /* Section A */
              '<div class="mh-gwg-section">' +
                '<div class="mh-gwg-sec-head">' +
                  '<div>' +
                    '<div class="mh-gwg-sec-title">' +
                      '<span class="material-symbols-outlined" style="font-size:16px;color:var(--accent);">tune</span>' +
                      '<span>/mcp/all 超级网关收录过滤（节省大模型上下文）</span>' +
                      '<span class="mh-pill is-cyan">已收录 ' + includedCount + ' / ' + mcps.length + ' · ' + includedTools + ' 个工具</span>' +
                      (excludedCount > 0 ? '<span class="mh-pill is-amber">已排除 ' + excludedCount + ' 项</span>' : '') +
                    '</div>' +
                    '<div class="mh-gwg-sec-sub">取消勾选重型或低频垂类服务（如超大规模芯片文档检索），即可从 <code class="mh-mono">/mcp/all</code> 中排除以节省大模型上下文窗口；被排除服务仍可通过独立端点或下方场景分组网关按需挂载。</div>' +
                  '</div>' +
                  (mcps.length > 0
                    ? '<div style="display:flex;gap:6px;">' +
                        '<button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-gwg-act="include-all">全部收录</button>' +
                      '</div>'
                    : '') +
                '</div>' +
                sectionAMcpsHtml +
              '</div>' +

              /* Section B */
              '<div class="mh-gwg-section">' +
                '<div class="mh-gwg-sec-head">' +
                  '<div>' +
                    '<div class="mh-gwg-sec-title">' +
                      '<span class="material-symbols-outlined" style="font-size:16px;color:var(--accent);">account_tree</span>' +
                      '<span>场景分组网关 (/mcp/group/&lt;slug&gt;)</span>' +
                      '<span class="mh-pill is-violet">' + mState.groups.length + ' 个分组</span>' +
                    '</div>' +
                    '<div class="mh-gwg-sec-sub">按专业工作流划分轻量专属网关端点，每个分组均自动享受进程级内存热缓存与动态前缀路由。</div>' +
                  '</div>' +
                  '<div style="display:flex;gap:6px;flex-wrap:wrap;">' +
                    '<button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-gwg-preset="eda">+ 芯片验证工具组</button>' +
                    '<button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-gwg-preset="general">+ 通用研发工具组</button>' +
                  '</div>' +
                '</div>' +

                groupsListHtml +

                '<div class="mh-gwg-create-box">' +
                  '<div style="font-size:12px;font-weight:600;color:var(--text-primary);">新建或更新场景分组网关</div>' +
                  '<div style="display:grid;grid-template-columns:minmax(130px,0.8fr) minmax(160px,1.2fr) minmax(140px,1fr) auto;gap:8px;align-items:center;">' +
                    '<input type="text" class="mh-input mh-mono" style="min-height:34px;height:34px;font-size:12px;" data-gwg-new-slug placeholder="分组标识，如 eda" value="' + esc(mState.newSlug) + '" />' +
                    '<input type="text" class="mh-input" style="min-height:34px;height:34px;font-size:12px;" data-gwg-new-name placeholder="分组名称，如 芯片验证工具组" value="' + esc(mState.newName) + '" />' +
                    '<input type="text" class="mh-input mh-mono" style="min-height:34px;height:34px;font-size:12px;" data-gwg-custom-slug placeholder="附加服务标识，如 eda-rag-slim" value="' + esc(mState.customSlugInput) + '" />' +
                    '<button type="button" class="mh-btn mh-btn-sm" data-gwg-act="add-group" style="height:34px;">' +
                      '<span class="material-symbols-outlined" style="font-size:14px;">add</span><span>添加分组</span>' +
                    '</button>' +
                  '</div>' +
                  (allCandidateSlugs.length > 0
                    ? '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
                        '<span style="font-size:11.5px;color:var(--text-muted);">勾选分组包含的服务：</span>' +
                        allCandidateSlugs.map(function (sl) {
                          var sel = Boolean(mState.newMembers[sl]);
                          return (
                            '<button type="button" class="mh-gwg-chip-pick' + (sel ? ' is-selected' : '') + '" data-gwg-new-member="' + esc(sl) + '">' +
                              '<span class="material-symbols-outlined" style="font-size:12px;">' + (sel ? 'check' : 'add') + '</span>' +
                              '<span>' + esc(sl) + '</span>' +
                            '</button>'
                          );
                        }).join('') +
                      '</div>'
                    : '') +
                '</div>' +
              '</div>' +

              '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-top:6px;border-top:1px solid var(--border-subtle);">' +
                '<span style="font-size:12px;color:var(--text-muted);">保存后即时刷新 /mcp/all 与所有 /mcp/group/&lt;slug&gt; 路由表及内存热缓存</span>' +
                '<div style="display:flex;align-items:center;gap:8px;">' +
                  '<button type="button" class="mh-btn mh-btn-ghost" data-gwg-act="close">取消</button>' +
                  '<button type="button" class="mh-btn mh-btn-primary" data-gwg-act="save"' + (mState.saving || mState.loading ? ' disabled' : '') + '>' +
                    '<span class="material-symbols-outlined" style="font-size:15px;">save</span>' +
                    '<span>' + (mState.saving ? '正在保存…' : '保存分组与过滤配置') + '</span>' +
                  '</button>' +
                '</div>' +
              '</div>' +
            '</div>';
        }

        function upsertDraftGroup(slugRaw, nameRaw, memberSlugs) {
          var gSlug = sanitizeGroupSlug(slugRaw);
          if (!gSlug) {
            toast(ctx, '请输入有效的分组标识（英文字母、数字或连字符）', 'warning');
            return false;
          }
          if (gSlug === 'all' || gSlug === '_all') {
            toast(ctx, 'all 为超级网关保留标识，请使用其他分组标识', 'warning');
            return false;
          }
          var gName = String(nameRaw || '').trim() || gSlug;
          var dedup = [];
          var seen = {};
          (memberSlugs || []).forEach(function (s) {
            var cs = sanitizeGroupSlug(s);
            if (cs && !seen[cs]) {
              seen[cs] = 1;
              dedup.push(cs);
            }
          });
          var existingIdx = -1;
          for (var i = 0; i < mState.groups.length; i++) {
            if (mState.groups[i].slug === gSlug) { existingIdx = i; break; }
          }
          var nextObj = { slug: gSlug, name: gName, description: '', mcpSlugs: dedup };
          if (existingIdx >= 0) {
            mState.groups[existingIdx] = nextObj;
          } else {
            mState.groups.push(nextObj);
          }
          return true;
        }

        function performSave(afterSaveCb) {
          captureCreateInputs();
          var srv = getActiveSrv();
          var payload = buildCurrentPayload();
          mState.saving = true;
          mState.errorMsg = '';
          renderBody();
          saveGatewayGroupsCompat(ctx, srv, payload).then(function (saved) {
            if (mState.disposed) return;
            mState.saving = false;
            var nextEx = {};
            (saved.superGatewayExcludedSlugs || []).forEach(function (s) { nextEx[s] = true; });
            mState.excludedMap = nextEx;
            mState.groups = (saved.groups || []).map(function (g) {
              return { slug: g.slug, name: g.name, description: g.description || '', mcpSlugs: (g.mcpSlugs || []).slice() };
            });
            if (pageState.mountedContainer) {
              renderSuperGatewaySlot(pageState.mountedContainer, getStateSafe(ctx), ctx);
            }
            toast(ctx, '已保存超级网关过滤与 ' + mState.groups.length + ' 个场景分组网关', 'success');
            if (typeof afterSaveCb === 'function') {
              afterSaveCb(srv, saved);
            } else {
              renderBody();
            }
          }).catch(function (err) {
            if (mState.disposed) return;
            mState.saving = false;
            mState.errorMsg = (err && err.message) || '保存网关分组配置失败';
            toast(ctx, mState.errorMsg, 'error');
            renderBody();
          });
        }

        bodyEl.addEventListener('change', function (ev) {
          var t = ev.target;
          if (!t) return;
          if (t.hasAttribute('data-gwg-server')) {
            mState.serverId = t.value;
            loadServerGroups();
            return;
          }
          if (t.hasAttribute('data-gwg-include-mcp')) {
            captureCreateInputs();
            var mSlug = t.getAttribute('data-gwg-include-mcp');
            if (t.checked) {
              delete mState.excludedMap[mSlug];
            } else {
              mState.excludedMap[mSlug] = true;
            }
            renderBody();
          }
        });

        bodyEl.addEventListener('click', function (ev) {
          var t = ev.target;
          if (!t) return;

          var copyUrlBtn = t.closest('[data-gwg-copy-url]');
          if (copyUrlBtn) {
            copyText(ctx, copyUrlBtn.getAttribute('data-gwg-copy-url') || '', '已复制场景分组网关地址');
            return;
          }

          var copyJsonBtn = t.closest('[data-gwg-copy-json]');
          if (copyJsonBtn) {
            var cSlug = copyJsonBtn.getAttribute('data-gwg-copy-json');
            var srvNow = getActiveSrv();
            var gUrl = buildGroupGatewayUrl(ctx, srvNow, cSlug);
            var tok = resolveEffectiveServerToken(srvNow) || '';
            var jsonStr = buildGatewayMcpJsonSnippet('mcp-relay-' + cSlug, gUrl, tok);
            copyText(ctx, jsonStr, '已复制 /mcp/group/' + cSlug + ' 的 mcp.json 配置');
            return;
          }

          var pushLocalBtn = t.closest('[data-gwg-push-local]');
          if (pushLocalBtn) {
            var pSlug = pushLocalBtn.getAttribute('data-gwg-push-local');
            performSave(function (srvSaved) {
              close();
              openPushGatewayLocalClientsModal(ctx, srvSaved.id, 'group:' + pSlug);
            });
            return;
          }

          var delBtn = t.closest('[data-gwg-del-group]');
          if (delBtn) {
            captureCreateInputs();
            var dSlug = delBtn.getAttribute('data-gwg-del-group');
            mState.groups = mState.groups.filter(function (g) { return g.slug !== dSlug; });
            renderBody();
            return;
          }

          var toggleMemBtn = t.closest('[data-gwg-toggle-member]');
          if (toggleMemBtn) {
            captureCreateInputs();
            var gKey = toggleMemBtn.getAttribute('data-gwg-group');
            var mKey = toggleMemBtn.getAttribute('data-gwg-toggle-member');
            mState.groups.forEach(function (g) {
              if (g.slug !== gKey) return;
              var idx = g.mcpSlugs.indexOf(mKey);
              if (idx >= 0) g.mcpSlugs.splice(idx, 1);
              else g.mcpSlugs.push(mKey);
            });
            renderBody();
            return;
          }

          var newMemBtn = t.closest('[data-gwg-new-member]');
          if (newMemBtn) {
            captureCreateInputs();
            var nm = newMemBtn.getAttribute('data-gwg-new-member');
            mState.newMembers[nm] = !mState.newMembers[nm];
            renderBody();
            return;
          }

          var presetBtn = t.closest('[data-gwg-preset]');
          if (presetBtn) {
            captureCreateInputs();
            var pKind = presetBtn.getAttribute('data-gwg-preset');
            var nodeMcps = getNodeMcps(getActiveSrv());
            if (pKind === 'eda') {
              var edaMatches = nodeMcps
                .filter(function (m) { return /eda|rtl|verilator|chip|rag/i.test(m.slug + ' ' + m.name); })
                .map(function (m) { return m.slug; });
              if (!edaMatches.length) edaMatches = ['eda-rag-slim'];
              upsertDraftGroup('eda', '芯片验证工具组', edaMatches);
              mState.excludedMap['eda-rag-slim'] = true;
            } else if (pKind === 'general') {
              var genMatches = nodeMcps
                .filter(function (m) { return !mState.excludedMap[m.slug] && !/eda-rag/i.test(m.slug); })
                .map(function (m) { return m.slug; });
              upsertDraftGroup('general', '通用研发工具组', genMatches);
            }
            renderBody();
            return;
          }

          var actBtn = t.closest('[data-gwg-act]');
          if (!actBtn) return;
          var act = actBtn.getAttribute('data-gwg-act');
          if (act === 'include-all') {
            captureCreateInputs();
            mState.excludedMap = {};
            renderBody();
          } else if (act === 'add-group') {
            captureCreateInputs();
            var picked = Object.keys(mState.newMembers).filter(function (k) { return mState.newMembers[k]; });
            if (mState.customSlugInput.trim()) {
              mState.customSlugInput.split(/[,\s]+/).forEach(function (part) {
                var cs = sanitizeGroupSlug(part);
                if (cs && picked.indexOf(cs) === -1) picked.push(cs);
              });
            }
            if (upsertDraftGroup(mState.newSlug, mState.newName, picked)) {
              mState.newSlug = '';
              mState.newName = '';
              mState.customSlugInput = '';
              mState.newMembers = {};
              renderBody();
            }
          } else if (act === 'save') {
            performSave();
          } else if (act === 'close') {
            close();
          }
        });

        loadServerGroups();

        return function cleanupModal() {
          mState.disposed = true;
        };
      }
    });
  }

  function openPushGatewayLocalClientsModal(ctx, initialServerId, preferredGatewayChoice) {
    if (!ctx || !ctx.ui || typeof ctx.ui.openModal !== 'function') return;
    var state = getStateSafe(ctx);
    var defaultSrv = (initialServerId && findServer(state, initialServerId)) || resolveRuntimeTargetServer(state);
    if (!defaultSrv) {
      toast(ctx, '请先配置至少一台服务器节点', 'warning');
      return;
    }

    var mState = {
      serverId: defaultSrv.id,
      deployerUrl: loadLocalDeployerUrl(),
      probing: false,
      probeError: '',
      targets: [],
      selectedTargets: {},
      groups: [],
      selectedGatewayChoice: preferredGatewayChoice || 'all', // 'all' or 'group:<slug>'
      token: resolveEffectiveServerToken(defaultSrv) || '',
      showToken: false,
      syncing: false,
      syncResults: null,
      disposed: false
    };

    ctx.ui.openModal({
      title: '下发网关至本机 + WSL 客户端',
      subtitle: '自动探测 Windows 本机与所有 WSL 发行版中的智能体客户端，一键无损注入 mcpServers 配置并生成 .bak 备份',
      width: 740,
      render: function (bodyEl, close) {
        function getActiveSrv() {
          var latest = getStateSafe(ctx);
          return findServer(latest, mState.serverId) || resolveRuntimeTargetServer(latest) || defaultSrv;
        }

        function getGatewayOptions(srv) {
          var superUrl = (ctx.adapter && typeof ctx.adapter.getSuperGatewayUrl === 'function')
            ? ctx.adapter.getSuperGatewayUrl(srv)
            : (resolveServerGatewayBaseUrl(ctx, srv) + '/mcp/all');
          var opts = [
            {
              choice: 'all',
              key: 'mcp-relay-all',
              slug: 'all',
              label: '统一聚合超级网关 (/mcp/all)',
              url: superUrl
            }
          ];
          (mState.groups || []).forEach(function (g) {
            opts.push({
              choice: 'group:' + g.slug,
              key: 'mcp-relay-' + g.slug,
              slug: g.slug,
              label: g.name + ' (/mcp/group/' + g.slug + ')',
              url: buildGroupGatewayUrl(ctx, srv, g.slug)
            });
          });
          return opts;
        }

        function loadGroupsForServer() {
          var srv = getActiveSrv();
          fetchGatewayGroupsCompat(ctx, srv).then(function (cfg) {
            if (mState.disposed) return;
            mState.groups = cfg.groups || [];
            renderBody();
          }).catch(function () {});
        }

        function runDiscover() {
          var urlInp = bodyEl.querySelector('[data-lcs-url]');
          if (urlInp) mState.deployerUrl = saveLocalDeployerUrl(urlInp.value);
          mState.probing = true;
          mState.probeError = '';
          mState.syncResults = null;
          renderBody();

          discoverLocalClientsCompat(ctx, mState.deployerUrl).then(function (res) {
            if (mState.disposed) return;
            mState.probing = false;
            var mcpTargets = (res.targets || []).filter(function (t) { return t.supportsMcp; });
            mState.targets = mcpTargets;
            var nextSel = {};
            mcpTargets.forEach(function (t) {
              if (t.detected) nextSel[t.id] = true;
            });
            if (Object.keys(nextSel).length === 0 && mcpTargets[0]) {
              nextSel[mcpTargets[0].id] = true;
            }
            mState.selectedTargets = nextSel;
            renderBody();
          }).catch(function (err) {
            if (mState.disposed) return;
            mState.probing = false;
            mState.targets = [];
            mState.selectedTargets = {};
            mState.probeError = (err && err.message) || '无法连接本机部署器 (http://127.0.0.1:17880)，请确认本机已启动部署器服务';
            renderBody();
          });
        }

        function captureInputs() {
          var urlInp = bodyEl.querySelector('[data-lcs-url]');
          var tokInp = bodyEl.querySelector('[data-lcs-token]');
          if (urlInp) mState.deployerUrl = urlInp.value.trim();
          if (tokInp) mState.token = tokInp.value.trim();
        }

        function renderBody() {
          if (mState.disposed) return;
          var latest = getStateSafe(ctx);
          var srv = getActiveSrv();
          var gwOptions = getGatewayOptions(srv);
          if (!gwOptions.some(function (o) { return o.choice === mState.selectedGatewayChoice; })) {
            mState.selectedGatewayChoice = 'all';
          }
          var activeGw = gwOptions.filter(function (o) { return o.choice === mState.selectedGatewayChoice; })[0] || gwOptions[0];

          // Group targets by environment badge
          var envOrder = [];
          var envBuckets = {};
          mState.targets.forEach(function (t) {
            if (!envBuckets[t.envGroupKey]) {
              envBuckets[t.envGroupKey] = { label: t.envLabel, isWsl: t.isWsl, items: [] };
              envOrder.push(t.envGroupKey);
            }
            envBuckets[t.envGroupKey].items.push(t);
          });

          var selectedCount = mState.targets.filter(function (t) { return mState.selectedTargets[t.id]; }).length;

          var targetsHtml = '';
          if (mState.probing) {
            targetsHtml =
              '<div class="mh-banner is-cyan"><div class="mh-banner-main"><span class="material-symbols-outlined mh-spin">sync</span><span>正在探测 Windows 本机与 WSL 发行版中的智能体客户端配置…</span></div></div>';
          } else if (mState.probeError) {
            targetsHtml =
              '<div class="mh-banner is-amber"><div class="mh-banner-main"><span class="material-symbols-outlined">warning</span><span>' + esc(mState.probeError) + '</span></div></div>';
          } else if (mState.targets.length === 0) {
            targetsHtml =
              '<div style="padding:18px;border-radius:9px;background:var(--bg-card);border:1px dashed var(--border-default);text-align:center;font-size:12.5px;color:var(--text-muted);">未探测到支持 MCP 注入的本机或 WSL 客户端，请检查部署器地址后点击「重新探测」。</div>';
          } else {
            targetsHtml = envOrder.map(function (gk) {
              var grp = envBuckets[gk];
              return (
                '<div class="mh-lcs-env-group">' +
                  '<div class="mh-lcs-env-head">' +
                    '<span class="mh-pill ' + (grp.isWsl ? 'is-violet' : 'is-cyan') + '">' +
                      '<span class="material-symbols-outlined" style="font-size:13px;">' + (grp.isWsl ? 'terminal' : 'laptop_mac') + '</span>' +
                      '<span>' + esc(grp.label) + '</span>' +
                    '</span>' +
                    '<span style="font-size:11.5px;color:var(--text-muted);">' + grp.items.length + ' 个客户端</span>' +
                  '</div>' +
                  '<div class="mh-lcs-client-grid">' +
                    grp.items.map(function (t) {
                      var checked = Boolean(mState.selectedTargets[t.id]);
                      return (
                        '<label class="mh-lcs-client-card' + (checked ? ' is-selected' : '') + '">' +
                          '<input type="checkbox" data-lcs-target="' + esc(t.id) + '"' + (checked ? ' checked' : '') + ' />' +
                          '<div style="min-width:0;flex:1;display:flex;flex-direction:column;gap:3px;">' +
                            '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">' +
                              '<span style="font-size:13px;font-weight:600;color:var(--text-primary);">' + esc(t.label) + '</span>' +
                              '<span class="mh-pill ' + (t.detected ? 'is-emerald' : '') + '" style="font-size:10.5px;padding:1px 7px;">' + (t.detected ? '已就绪' : '待初始化') + '</span>' +
                            '</div>' +
                            '<div class="mh-mono" style="font-size:11px;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="' + esc(t.mcpConfigPath) + '">' +
                              esc(t.mcpConfigPath || '默认客户端配置路径') +
                            '</div>' +
                          '</div>' +
                        '</label>'
                      );
                    }).join('') +
                  '</div>' +
                '</div>'
              );
            }).join('');
          }

          var resultsHtml = '';
          if (Array.isArray(mState.syncResults) && mState.syncResults.length > 0) {
            resultsHtml =
              '<div class="mh-mig-summary">' +
                '<div style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;color:var(--emerald);">' +
                  '<span class="material-symbols-outlined" style="font-size:17px;">check_circle</span>' +
                  '<span>网关配置已成功注入所选客户端（已自动生成 .bak 备份）</span>' +
                '</div>' +
                '<div style="display:flex;flex-direction:column;gap:6px;">' +
                  mState.syncResults.map(function (r) {
                    var ok = r.ok !== false;
                    return (
                      '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:7px 10px;border-radius:7px;background:var(--bg-card);border:1px solid var(--border-subtle);font-size:12px;">' +
                        '<span style="font-weight:500;color:var(--text-primary);">' + esc(r.label || r.targetId || '客户端') + '</span>' +
                        '<span class="mh-mono" style="color:' + (ok ? 'var(--emerald)' : 'var(--rose)') + ';">' + esc(r.message || (ok ? '已写入 mcpServers 并创建 .bak 备份' : '写入失败')) + '</span>' +
                      '</div>'
                    );
                  }).join('') +
                '</div>' +
              '</div>';
          }

          bodyEl.innerHTML =
            '<div style="display:flex;flex-direction:column;gap:14px;">' +
              '<div class="mh-mig-top">' +
                '<div style="display:flex;align-items:center;gap:8px;flex:1;min-width:240px;">' +
                  '<span class="material-symbols-outlined" style="color:var(--accent);font-size:18px;">devices</span>' +
                  '<span style="font-size:12.5px;font-weight:600;color:var(--text-primary);white-space:nowrap;">本机部署器地址：</span>' +
                  '<input type="text" class="mh-input mh-mono" data-lcs-url value="' + esc(mState.deployerUrl) + '" placeholder="http://127.0.0.1:17880" style="height:34px;min-height:34px;flex:1;" />' +
                '</div>' +
                '<button type="button" class="mh-btn mh-btn-sm" data-lcs-act="discover"' + (mState.probing ? ' disabled' : '') + '>' +
                  '<span class="material-symbols-outlined' + (mState.probing ? ' mh-spin' : '') + '" style="font-size:14px;">refresh</span>' +
                  '<span>重新探测</span>' +
                '</button>' +
              '</div>' +

              '<div class="mh-banner is-cyan">' +
                '<div class="mh-banner-main">' +
                  '<span class="material-symbols-outlined" style="font-size:16px;">backup</span>' +
                  '<span>安全保护机制：覆盖写入前自动在同目录创建 <code class="mh-mono">.bak</code> 原文件备份，仅无损合并 <code class="mh-mono">mcpServers</code> 键值，WSL 客户端自动保持 LF 换行格式。</span>' +
                '</div>' +
              '</div>' +

              '<div class="mh-gwg-section">' +
                '<div class="mh-gwg-sec-title">' +
                  '<span class="material-symbols-outlined" style="font-size:16px;color:var(--accent);">hub</span>' +
                  '<span>选择要注入的网关与鉴权密钥</span>' +
                '</div>' +
                '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;">' +
                  (latest.servers.length > 1
                    ? '<div>' +
                        '<div class="mh-field-label">所属网关节点</div>' +
                        '<select class="mh-select" data-lcs-server style="min-height:36px;height:36px;">' +
                          latest.servers.map(function (s) {
                            return '<option value="' + esc(s.id) + '"' + (s.id === srv.id ? ' selected' : '') + '>' + esc(s.name) + '</option>';
                          }).join('') +
                        '</select>' +
                      '</div>'
                    : '') +
                  '<div' + (latest.servers.length <= 1 ? ' style="grid-column:1 / -1;"' : '') + '>' +
                    '<div class="mh-field-label"><span>选择网关端点（超级网关或场景分组网关）</span></div>' +
                    '<select class="mh-select mh-mono" data-lcs-gateway style="min-height:36px;height:36px;font-size:12px;">' +
                      gwOptions.map(function (o) {
                        return '<option value="' + esc(o.choice) + '"' + (o.choice === activeGw.choice ? ' selected' : '') + '>' + esc(o.label) + ' — ' + esc(o.url) + '</option>';
                      }).join('') +
                    '</select>' +
                  '</div>' +
                  '<div style="grid-column:1 / -1;">' +
                    '<div class="mh-field-label"><span>鉴权密钥（可选，留空则不写入鉴权请求头）</span></div>' +
                    '<div style="display:flex;gap:8px;">' +
                      '<input type="' + (mState.showToken ? 'text' : 'password') + '" class="mh-input mh-mono" data-lcs-token value="' + esc(mState.token) + '" placeholder="输入网关鉴权密钥（可选）" style="min-height:36px;height:36px;flex:1;" />' +
                      '<button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-lcs-act="toggle-token" title="切换显示密钥">' +
                        '<span class="material-symbols-outlined" style="font-size:15px;">' + (mState.showToken ? 'visibility_off' : 'visibility') + '</span>' +
                      '</button>' +
                    '</div>' +
                  '</div>' +
                '</div>' +
              '</div>' +

              '<div class="mh-gwg-section">' +
                '<div class="mh-gwg-sec-head">' +
                  '<div class="mh-gwg-sec-title">' +
                    '<span class="material-symbols-outlined" style="font-size:16px;color:var(--accent);">devices</span>' +
                    '<span>目标客户端（已选 ' + selectedCount + ' / ' + mState.targets.length + '）</span>' +
                  '</div>' +
                  (mState.targets.length > 0
                    ? '<div style="display:flex;gap:6px;">' +
                        '<button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-lcs-sel="all">全选</button>' +
                        '<button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-lcs-sel="none">清空</button>' +
                      '</div>'
                    : '') +
                '</div>' +
                targetsHtml +
              '</div>' +

              resultsHtml +

              '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-top:6px;border-top:1px solid var(--border-subtle);">' +
                '<span class="mh-mono" style="font-size:11.5px;color:var(--text-muted);">注入标识：' + esc(activeGw.key) + '</span>' +
                '<div style="display:flex;align-items:center;gap:8px;">' +
                  '<button type="button" class="mh-btn mh-btn-ghost" data-lcs-act="close">' + (mState.syncResults ? '完成' : '取消') + '</button>' +
                  '<button type="button" class="mh-btn mh-btn-primary" data-lcs-act="inject"' + (mState.syncing || mState.probing || selectedCount === 0 ? ' disabled' : '') + '>' +
                    '<span class="material-symbols-outlined" style="font-size:15px;">rocket_launch</span>' +
                    '<span>' + (mState.syncing ? '正在注入配置…' : ('一键注入 ' + selectedCount + ' 个客户端')) + '</span>' +
                  '</button>' +
                '</div>' +
              '</div>' +
            '</div>';
        }

        function executeInject() {
          captureInputs();
          var srv = getActiveSrv();
          var gwOptions = getGatewayOptions(srv);
          var activeGw = gwOptions.filter(function (o) { return o.choice === mState.selectedGatewayChoice; })[0] || gwOptions[0];
          var targetIds = mState.targets
            .filter(function (t) { return Boolean(mState.selectedTargets[t.id]); })
            .map(function (t) { return t.id; });
          if (!targetIds.length) {
            toast(ctx, '请至少选择 1 个目标客户端', 'warning');
            return;
          }

          var cleanToken = mState.token.trim();
          var gwPayload = {
            key: activeGw.key,
            name: activeGw.key,
            slug: activeGw.slug,
            label: activeGw.label,
            url: activeGw.url,
            endpointUrl: activeGw.url,
            transport: 'streamable-http',
            token: cleanToken,
            headers: cleanToken ? { Authorization: 'Bearer ' + cleanToken } : {}
          };

          mState.syncing = true;
          mState.syncResults = null;
          renderBody();

          syncToLocalClientsCompat(ctx, mState.deployerUrl, {
            targetIds: targetIds,
            mcpGateways: [gwPayload]
          }).then(function (res) {
            if (mState.disposed) return;
            mState.syncing = false;
            var rawResults = Array.isArray(res && res.results)
              ? res.results
              : (Array.isArray(res && res.targets) ? res.targets : null);
            if (rawResults && rawResults.length) {
              mState.syncResults = rawResults.map(function (r) {
                var matched = mState.targets.filter(function (t) { return t.id === (r.targetId || r.id); })[0];
                var title = (matched ? (matched.envLabel + ' · ' + matched.label) : '') || r.label || r.targetId || '目标客户端';
                var backupNote = (r.backupPath || r.backedUp || r.backupCreated) ? ' · 已生成 .bak 备份' : ' · 已自动备份原配置';
                return {
                  ok: r.ok !== false,
                  label: title,
                  message: r.message || ((r.configPath || (matched && matched.mcpConfigPath) || 'mcpServers') + backupNote)
                };
              });
            } else {
              mState.syncResults = targetIds.map(function (tid) {
                var matched = mState.targets.filter(function (t) { return t.id === tid; })[0];
                return {
                  ok: true,
                  label: matched ? (matched.envLabel + ' · ' + matched.label) : tid,
                  message: ((matched && matched.mcpConfigPath) || 'mcpServers') + ' · 已注入并生成 .bak 备份'
                };
              });
            }
            toast(ctx, '已成功将网关配置注入 ' + targetIds.length + ' 个本机与 WSL 客户端', 'success');
            renderBody();
          }).catch(function (err) {
            if (mState.disposed) return;
            mState.syncing = false;
            toast(ctx, '注入失败：' + ((err && err.message) || String(err)), 'error');
            renderBody();
          });
        }

        bodyEl.addEventListener('change', function (ev) {
          var t = ev.target;
          if (!t) return;
          if (t.hasAttribute('data-lcs-server')) {
            captureInputs();
            mState.serverId = t.value;
            var nextSrv = getActiveSrv();
            mState.token = resolveEffectiveServerToken(nextSrv) || '';
            loadGroupsForServer();
            renderBody();
            return;
          }
          if (t.hasAttribute('data-lcs-gateway')) {
            captureInputs();
            mState.selectedGatewayChoice = t.value;
            renderBody();
            return;
          }
          if (t.hasAttribute('data-lcs-target')) {
            captureInputs();
            var tid = t.getAttribute('data-lcs-target');
            mState.selectedTargets[tid] = Boolean(t.checked);
            renderBody();
          }
        });

        bodyEl.addEventListener('click', function (ev) {
          var t = ev.target;
          if (!t) return;

          var selBtn = t.closest('[data-lcs-sel]');
          if (selBtn) {
            captureInputs();
            var mode = selBtn.getAttribute('data-lcs-sel');
            if (mode === 'all') {
              mState.targets.forEach(function (it) { mState.selectedTargets[it.id] = true; });
            } else {
              mState.selectedTargets = {};
            }
            renderBody();
            return;
          }

          var actBtn = t.closest('[data-lcs-act]');
          if (!actBtn) return;
          var act = actBtn.getAttribute('data-lcs-act');
          if (act === 'discover') {
            runDiscover();
          } else if (act === 'toggle-token') {
            captureInputs();
            mState.showToken = !mState.showToken;
            renderBody();
          } else if (act === 'inject') {
            executeInject();
          } else if (act === 'close') {
            close();
          }
        });

        loadGroupsForServer();
        runDiscover();

        return function cleanupModal() {
          mState.disposed = true;
        };
      }
    });
  }

  var MIGRATION_PHASE_LABELS = {
    idle: '准备就绪',
    upload: '1/5 流式上传迁移包',
    uploading: '1/5 流式上传迁移包',
    receiving: '1/5 接收迁移归档流',
    extract: '2/5 校验与流式解包',
    extracting: '2/5 校验与流式解包',
    unpacking: '2/5 校验与流式解包',
    restore: '3/5 恢复工作台配置与 Magpie 仓库',
    restoring_state: '3/5 恢复工作台配置与 Magpie 仓库',
    state: '3/5 恢复工作台配置与 Magpie 仓库',
    instances: '4/5 恢复 MCP 实例目录与配置',
    install: '4/5 自动执行依赖安装 (deploy.sh / npm / uv)',
    installing: '4/5 自动执行依赖安装 (deploy.sh / npm / uv)',
    installing_deps: '4/5 自动执行依赖安装 (deploy.sh / npm / uv)',
    start: '5/5 拉起守护进程与 MCP 握手探测',
    starting: '5/5 拉起守护进程与 MCP 握手探测',
    starting_mcps: '5/5 拉起守护进程与 MCP 握手探测',
    completed: '全部迁移重部署已完成',
    done: '全部迁移重部署已完成',
    error: '迁移重部署中断',
    failed: '迁移重部署失败'
  };

  function openMigrationModal(ctx, initialTab, preferredServerId) {
    if (!ctx || !ctx.ui || typeof ctx.ui.openModal !== 'function') return;
    var initState = getStateSafe(ctx);
    if (!initState.servers.length) {
      toast(ctx, '当前尚未配置服务器节点，请先添加一台目标服务器', 'warning');
      return;
    }

    var defaultSrv =
      (preferredServerId && findServer(initState, preferredServerId)) ||
      (initState.activeServerId && findServer(initState, initState.activeServerId) && findServer(initState, initState.activeServerId).agentState === 'ready'
        ? findServer(initState, initState.activeServerId)
        : null) ||
      initState.servers.filter(function (s) { return s.agentState === 'ready'; })[0] ||
      resolveRuntimeTargetServer(initState);

    var mig = {
      tab: initialTab === 'import' ? 'import' : 'export',
      serverId: defaultSrv ? defaultSrv.id : initState.servers[0].id,
      loadingPreview: false,
      previewError: '',
      preview: null,
      selectedSlugs: {},
      slugsInitServerId: '',
      // Tab 1 Export options
      includeInstances: true,
      pureMode: true, // checked by default; unchecking sets includeRuntime=1
      includeState: true,
      includeMagpie: true,
      includeUploads: false,
      // Tab 2 Import options & live state
      bundleFile: null,
      runInstall: true,
      autoStart: true,
      importStateAndMagpie: true,
      overwriteExisting: true,
      importing: false,
      uploadPct: 0,
      uploadLoaded: 0,
      uploadTotal: 0,
      uploadSpeedMbps: 0,
      remoteProgress: null,
      importSummary: null,
      importError: '',
      pollTimer: null,
      closed: false
    };

    ctx.ui.openModal({
      title: '整机压缩包导出 / 跨服务器一键迁移 (.tar.gz)',
      subtitle: '零内存缓冲流式打包全部 MCP 源码数据、工作台全量状态与 Magpie 仓库，跨机上传全自动重建依赖并拉起服务',
      width: 760,
      render: function (bodyEl, close) {
        function stopPolling() {
          if (mig.pollTimer) {
            window.clearInterval(mig.pollTimer);
            mig.pollTimer = null;
          }
        }

        function getActiveTargetServer() {
          var st = getStateSafe(ctx);
          return findServer(st, mig.serverId) || resolveRuntimeTargetServer(st);
        }

        function getPreviewInstances() {
          if (mig.preview && Array.isArray(mig.preview.instances)) return mig.preview.instances;
          if (mig.preview && Array.isArray(mig.preview.mcps)) return mig.preview.mcps;
          var st = getStateSafe(ctx);
          var srv = getActiveTargetServer();
          return st.mcps.filter(function (m) { return !srv || m.serverId === srv.id; });
        }

        function getCheckedSlugsList(instances) {
          return instances
            .map(function (inst) { return inst.slug || inst.id; })
            .filter(function (slug) { return Boolean(slug && mig.selectedSlugs[slug]); });
        }

        function loadExportPreview(force) {
          var srv = getActiveTargetServer();
          if (!srv || !ctx.adapter || typeof ctx.adapter.fetchMigrationPreview !== 'function') return;
          if (mig.loadingPreview && !force) return;
          mig.loadingPreview = true;
          mig.previewError = '';
          renderModalDOM();

          ctx.adapter.fetchMigrationPreview(srv).then(function (res) {
            if (mig.closed) return;
            mig.loadingPreview = false;
            mig.preview = res || {};
            var list = getPreviewInstances();
            if (mig.slugsInitServerId !== srv.id) {
              mig.selectedSlugs = {};
              list.forEach(function (inst) {
                var slug = inst.slug || inst.id;
                if (slug) mig.selectedSlugs[slug] = true;
              });
              mig.slugsInitServerId = srv.id;
            }
            renderModalDOM();
          }).catch(function (err) {
            if (mig.closed) return;
            mig.loadingPreview = false;
            mig.previewError = (err && err.message) ? err.message : String(err);
            // Seed fallback checklist from local store so user can still inspect/export
            var fallbackList = getPreviewInstances();
            if (mig.slugsInitServerId !== srv.id) {
              mig.selectedSlugs = {};
              fallbackList.forEach(function (inst) {
                var slug = inst.slug || inst.id;
                if (slug) mig.selectedSlugs[slug] = true;
              });
              mig.slugsInitServerId = srv.id;
            }
            renderModalDOM();
          });
        }

        function computeEstimatedExportBytes(instances) {
          var sum = 0;
          if (mig.includeInstances) {
            instances.forEach(function (inst) {
              var slug = inst.slug || inst.id;
              if (!mig.selectedSlugs[slug]) return;
              var pureSz = Number(
                inst.slimBytes != null ? inst.slimBytes :
                (inst.pureBytes != null ? inst.pureBytes : (inst.sizeBytes || inst.estimatedBytes || inst.bytes || 0))
              ) || 0;
              var fullSz = Number(
                inst.totalBytes != null ? inst.totalBytes :
                (inst.fullBytes != null ? inst.fullBytes : (pureSz + (Number(inst.runtimeBytes) || 0)))
              ) || pureSz;
              sum += mig.pureMode ? pureSz : fullSz;
            });
          }
          if (mig.includeState && mig.preview) {
            if (mig.preview.workbenchStateBytes != null) {
              sum += (Number(mig.preview.workbenchStateBytes) || 0) + (Number(mig.preview.cronJobsBytes) || 0);
            } else if (mig.preview.workbenchState) {
              sum += Number(mig.preview.workbenchState.sizeBytes) || 0;
            }
          }
          if (mig.includeMagpie && mig.preview) {
            if (mig.preview.magpieBytes != null) {
              sum += Number(mig.preview.magpieBytes) || 0;
            } else if (mig.preview.magpie) {
              sum += Number(mig.preview.magpie.sizeBytes) || 0;
            }
          }
          if (mig.includeUploads && mig.preview) {
            if (mig.preview.uploadsTotalBytes != null) {
              sum += Number(mig.preview.uploadsTotalBytes) || 0;
            } else if (mig.preview.uploads && mig.preview.uploads.sizeBytes != null) {
              sum += Number(mig.preview.uploads.sizeBytes) || 0;
            }
          }
          return sum;
        }

        function updateLiveImportTelemetryDOM() {
          if (!mig.importing || !bodyEl || mig.closed) return;
          var upBar = bodyEl.querySelector('[data-mig-role="up-bar"]');
          var upText = bodyEl.querySelector('[data-mig-role="up-text"]');
          var upPct = bodyEl.querySelector('[data-mig-role="up-pct"]');
          if (upBar) upBar.style.width = Math.min(100, Math.max(2, mig.uploadPct || 2)) + '%';
          if (upPct) upPct.textContent = (mig.uploadPct || 0) + '%';
          if (upText) {
            var loadedStr = formatBytes(mig.uploadLoaded || 0);
            var totalStr = formatBytes(mig.uploadTotal || (mig.bundleFile && mig.bundleFile.size) || 0);
            upText.textContent =
              (mig.uploadPct >= 100 ? '归档包上传完成，服务端正在解包与重部署' : ('正在流式上传归档包: ' + loadedStr + ' / ' + totalStr)) +
              (mig.uploadSpeedMbps > 0 ? (' · ' + mig.uploadSpeedMbps + ' MB/s') : '');
          }

          var rp = mig.remoteProgress || {};
          var phaseKey = String(rp.phase || rp.status || (mig.uploadPct < 100 ? 'uploading' : 'extracting')).toLowerCase();
          var phaseLabel = MIGRATION_PHASE_LABELS[phaseKey] || ('执行阶段: ' + phaseKey);
          var phaseEl = bodyEl.querySelector('[data-mig-role="phase-label"]');
          var itemEl = bodyEl.querySelector('[data-mig-role="current-item"]');
          var countEl = bodyEl.querySelector('[data-mig-role="phase-count"]');
          var logBox = bodyEl.querySelector('[data-mig-role="log-lines"]');

          if (phaseEl) phaseEl.textContent = phaseLabel;
          if (itemEl) itemEl.textContent = rp.currentItem ? ('当前对象: ' + rp.currentItem) : '等待服务端流水线反馈...';
          if (countEl) {
            var tot = Number(rp.totalCount) || 0;
            var comp = Number(rp.completedCount) || 0;
            countEl.textContent = tot > 0 ? (comp + ' / ' + tot + ' 项') : (phaseKey.toUpperCase());
          }
          if (logBox && Array.isArray(rp.logLines) && rp.logLines.length) {
            var nearBottom = (logBox.scrollHeight - logBox.scrollTop - logBox.clientHeight) < 48;
            logBox.innerHTML = rp.logLines.map(function (line) {
              return '<div style="white-space:pre-wrap;word-break:break-word;">' + esc(typeof line === 'string' ? line : JSON.stringify(line)) + '</div>';
            }).join('');
            if (nearBottom) {
              logBox.scrollTop = logBox.scrollHeight;
            }
          }
        }

        function renderExportTabHtml(srv, state) {
          var instances = getPreviewInstances();
          var checkedSlugs = getCheckedSlugsList(instances);
          var nodeIdLabel = (mig.preview && mig.preview.nodeId) || (srv && srv.name) || 'unknown-node';
          var deployRootLabel = (mig.preview && mig.preview.deployRoot) || (srv && srv.deployRoot) || '/opt/mcp-relay';
          var estBytes = computeEstimatedExportBytes(instances);
          var allChecked = instances.length > 0 && checkedSlugs.length === instances.length;

          var checklistHtml = '';
          if (mig.loadingPreview && !mig.preview) {
            checklistHtml =
              '<div style="padding:20px;text-align:center;color:var(--text-muted);font-size:12.5px;">' +
              '  <span class="material-symbols-outlined mh-spin" style="font-size:18px;margin-right:6px;">progress_activity</span>' +
              '  <span>正在扫描节点 <code class="mh-mono">' + esc(nodeIdLabel) + '</code> 的 MCP 实例目录与体积预估...</span>' +
              '</div>';
          } else if (!instances.length) {
            checklistHtml =
              '<div style="padding:16px;text-align:center;color:var(--text-muted);font-size:12.5px;">当前节点暂无已部署的 MCP 实例（仍可打包导出工作台全量状态与 Magpie 仓库）。</div>';
          } else {
            checklistHtml =
              '<div class="mh-mig-list">' +
              instances.map(function (inst) {
                var slug = inst.slug || inst.id;
                var checked = Boolean(mig.selectedSlugs[slug]);
                var tc = inst.toolsCount != null ? Number(inst.toolsCount) : (Array.isArray(inst.tools) ? inst.tools.length : 0);
                var pureSz = Number(
                  inst.slimBytes != null ? inst.slimBytes :
                  (inst.pureBytes != null ? inst.pureBytes : (inst.sizeBytes || inst.estimatedBytes || inst.bytes || 0))
                ) || 0;
                var fullSz = Number(
                  inst.totalBytes != null ? inst.totalBytes :
                  (inst.fullBytes != null ? inst.fullBytes : (pureSz + (Number(inst.runtimeBytes) || 0)))
                ) || pureSz;
                var dispSz = mig.pureMode ? pureSz : fullSz;
                var stMeta = getMcpStatusMeta(inst.status || 'running');
                return (
                  '<label class="mh-mig-item" style="cursor:pointer;' + (!mig.includeInstances ? 'opacity:0.55;' : '') + '">' +
                  '  <div style="display:flex;align-items:center;gap:9px;min-width:0;flex:1;">' +
                  '    <input type="checkbox" data-mig-slug="' + esc(slug) + '"' + (checked ? ' checked' : '') + (!mig.includeInstances ? ' disabled' : '') + ' style="accent-color:var(--accent);" />' +
                  '    <span class="mh-dot ' + stMeta.dot + '"></span>' +
                  '    <span style="font-weight:600;color:var(--text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(inst.name || slug) + '</span>' +
                  '    <code class="mh-mono" style="font-size:11.5px;color:var(--accent);">/' + esc(slug) + '</code>' +
                  '  </div>' +
                  '  <div class="mh-mono" style="display:flex;align-items:center;gap:10px;font-size:11.5px;color:var(--text-secondary);flex-shrink:0;">' +
                  '    <span>' + tc + ' Tools</span>' +
                  (dispSz > 0 ? '<span class="mh-pill">' + esc(formatBytes(dispSz)) + '</span>' : '') +
                  '  </div>' +
                  '</label>'
                );
              }).join('') +
              '</div>';
          }

          var quickLinksHtml = '';
          if (instances.length > 0) {
            quickLinksHtml =
              '<div style="display:flex;flex-direction:column;gap:7px;padding-top:10px;border-top:1px solid var(--border-subtle);">' +
              '  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
              '    <span style="font-size:12px;font-weight:600;color:var(--text-secondary);">或单独下载指定 MCP 离线压缩包 (.tar.gz)：</span>' +
              '    <span class="mh-mono" style="font-size:11px;color:var(--text-muted);">' + (mig.pureMode ? '纯净源码包 (不含运行时缓存)' : '完整归档包 (含运行时目录)') + '</span>' +
              '  </div>' +
              '  <div class="mh-mig-quick-grid">' +
              instances.map(function (inst) {
                var slug = inst.slug || inst.id;
                var exportId = inst.localId || inst.id || slug;
                return (
                  '<button type="button" class="mh-mig-quick-btn" data-mig-single-export="' + esc(exportId) + '" title="单独下载 ' + esc(slug) + '.tar.gz">' +
                  '  <span class="material-symbols-outlined" style="font-size:13.5px;">download</span>' +
                  '  <span>' + esc(slug) + '.tar.gz</span>' +
                  '</button>'
                );
              }).join('') +
              '  </div>' +
              '</div>';
          }

          var canExport =
            (mig.includeInstances && checkedSlugs.length > 0) ||
            mig.includeState ||
            mig.includeMagpie ||
            mig.includeUploads;

          return (
            '<div style="display:flex;flex-direction:column;gap:14px;">' +
            (mig.previewError
              ? '<div class="mh-banner is-amber" style="padding:9px 12px;font-size:12px;">' +
                '  <span>远端预览接口提示：' + esc(mig.previewError) + '（已回退使用本地缓存清单，仍可直接发起流式下载）</span>' +
                '</div>'
              : '') +
            '  <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">' +
            '    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12.5px;">' +
            '      <span style="color:var(--text-secondary);">源节点 ID:</span>' +
            '      <code class="mh-mono" style="font-weight:600;color:var(--accent);">' + esc(nodeIdLabel) + '</code>' +
            '      <span class="mh-sep">·</span>' +
            '      <code class="mh-mono" style="font-size:11.5px;color:var(--text-muted);">' + esc(deployRootLabel) + '</code>' +
            '      <span class="mh-pill is-cyan">已选 ' + (mig.includeInstances ? checkedSlugs.length : 0) + ' / ' + instances.length + ' 个 MCP</span>' +
            (estBytes > 0 ? '<span class="mh-pill">预估 ' + esc(formatBytes(estBytes)) + '</span>' : '') +
            '    </div>' +
            '    <div style="display:flex;align-items:center;gap:6px;">' +
            (instances.length > 0
              ? '<button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-mig-toggle-all>' + (allChecked ? '取消全选' : '全选实例') + '</button>'
              : '') +
            '      <button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-mig-refresh-preview title="重新扫描远端目录">' +
            '        <span class="material-symbols-outlined' + (mig.loadingPreview ? ' mh-spin' : '') + '" style="font-size:14px;">refresh</span>' +
            '      </button>' +
            '    </div>' +
            '  </div>' +

            checklistHtml +

            '  <div class="mh-mig-opts">' +
            '    <label class="mh-mig-check">' +
            '      <input type="checkbox" data-mig-opt="includeInstances"' + (mig.includeInstances ? ' checked' : '') + ' />' +
            '      <span>导出已选 MCP 实例源码与数据 (自动内嵌注册表与启动参数)</span>' +
            '    </label>' +
            '    <label class="mh-mig-check">' +
            '      <input type="checkbox" data-mig-opt="pureMode"' + (mig.pureMode ? ' checked' : '') + ' />' +
            '      <span>跨机纯净模式：自动剔除 <code class="mh-mono">.venv</code> / <code class="mh-mono">node_modules</code> (体积缩小 80%+，目标服务器自动重建)</span>' +
            '    </label>' +
            '    <label class="mh-mig-check">' +
            '      <input type="checkbox" data-mig-opt="includeState"' + (mig.includeState ? ' checked' : '') + ' />' +
            '      <span>导出工作台全量状态 (Skills 技能库 / Vault 密钥 / AI 诊断配置 / Cron / 告警)</span>' +
            '    </label>' +
            '    <label class="mh-mig-check">' +
            '      <input type="checkbox" data-mig-opt="includeMagpie"' + (mig.includeMagpie ? ' checked' : '') + ' />' +
            '      <span>导出 Magpie 远程同步仓库数据</span>' +
            '    </label>' +
            '    <label class="mh-mig-check">' +
            '      <input type="checkbox" data-mig-opt="includeUploads"' + (mig.includeUploads ? ' checked' : '') + ' />' +
            '      <span>同时附带服务端 <code class="mh-mono">uploads/</code> 历史原始归档包</span>' +
            '    </label>' +
            '  </div>' +

            '  <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">' +
            '    <span style="font-size:11.5px;color:var(--text-muted);">采用 HTTP 二进制直通流式输出，支持数 GB 大包直接落盘，零浏览器内存占用</span>' +
            '    <button type="button" class="mh-btn mh-btn-primary" data-mig-download-bundle' + (canExport ? '' : ' disabled') + '>' +
            '      <span>📦 一键流式下载全量迁移包 (.tar.gz)</span>' +
            '    </button>' +
            '  </div>' +

            quickLinksHtml +
            '</div>'
          );
        }

        function renderImportTabHtml(srv) {
          var hasFile = Boolean(mig.bundleFile);
          var progressHtml = '';

          if (mig.importing) {
            var rp = mig.remoteProgress || {};
            var phaseKey = String(rp.phase || rp.status || (mig.uploadPct < 100 ? 'uploading' : 'extracting')).toLowerCase();
            var phaseLabel = MIGRATION_PHASE_LABELS[phaseKey] || ('执行阶段: ' + phaseKey);
            var logsArr = Array.isArray(rp.logLines) && rp.logLines.length
              ? rp.logLines
              : ['正在建立二进制流式传输通道并推送迁移包至 ' + (srv ? srv.name : '目标服务器') + ' ...'];

            progressHtml =
              '<div class="mh-mig-progress-box">' +
              '  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
              '    <div style="display:inline-flex;align-items:center;gap:7px;font-size:12.5px;font-weight:600;color:var(--accent);">' +
              '      <span class="material-symbols-outlined mh-spin" style="font-size:16px;">progress_activity</span>' +
              '      <span data-mig-role="up-text">正在流式上传归档包...</span>' +
              '    </div>' +
              '    <span class="mh-mono" style="font-size:12px;font-weight:600;color:var(--accent);" data-mig-role="up-pct">' + (mig.uploadPct || 0) + '%</span>' +
              '  </div>' +
              '  <div class="mh-step-progress"><div class="mh-step-progress-fill" data-mig-role="up-bar" style="width:' + Math.min(100, Math.max(2, mig.uploadPct || 2)) + '%;"></div></div>' +
              '  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-top:4px;font-size:12px;">' +
              '    <span style="font-weight:600;color:var(--text-primary);" data-mig-role="phase-label">' + esc(phaseLabel) + '</span>' +
              '    <span class="mh-mono" style="color:var(--text-muted);" data-mig-role="current-item">' + esc(rp.currentItem ? ('当前对象: ' + rp.currentItem) : '等待解包流水线...') + '</span>' +
              '    <span class="mh-pill is-cyan" data-mig-role="phase-count">' + (rp.totalCount ? ((rp.completedCount || 0) + ' / ' + rp.totalCount + ' 项') : esc(phaseKey.toUpperCase())) + '</span>' +
              '  </div>' +
              '  <div class="mh-log-viewport" data-mig-role="log-lines" style="max-height:168px;padding:10px 12px;font-size:11.5px;">' +
              logsArr.map(function (l) {
                return '<div style="white-space:pre-wrap;word-break:break-word;">' + esc(typeof l === 'string' ? l : JSON.stringify(l)) + '</div>';
              }).join('') +
              '  </div>' +
              '</div>';
          }

          var summaryHtml = '';
          if (mig.importSummary && !mig.importing) {
            var s = mig.importSummary;
            var restoredCnt = s.restoredMcps != null
              ? s.restoredMcps
              : (s.restoredCount != null ? s.restoredCount : (Array.isArray(s.instances) ? s.instances.length : 0));
            var startedCnt = s.startedMcps != null
              ? s.startedMcps
              : (s.startedCount != null ? s.startedCount : (s.runningCount != null ? s.runningCount : restoredCnt));
            var didRestoreState = s.restoredState != null ? Boolean(s.restoredState) : (s.stateRestored !== false && mig.importStateAndMagpie);
            var didRestoreMagpie = s.restoredMagpie != null ? Boolean(s.restoredMagpie) : (s.magpieRestored !== false && mig.importStateAndMagpie);
            var partialErrs = Array.isArray(s.errors) ? s.errors : [];
            var superUrl = s.superGatewayUrl || (ctx.adapter && typeof ctx.adapter.getSuperGatewayUrl === 'function' ? ctx.adapter.getSuperGatewayUrl(srv) : '');
            summaryHtml =
              '<div class="mh-mig-summary">' +
              '  <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">' +
              '    <div style="display:flex;align-items:center;gap:8px;font-size:14px;font-weight:600;color:var(--emerald);">' +
              '      <span class="material-symbols-outlined" style="font-size:20px;">check_circle</span>' +
              '      <span>跨机全自动重部署圆满完成！</span>' +
              '    </div>' +
              (s.durationMs ? '<span class="mh-pill is-emerald">耗时 ' + esc(formatMs(s.durationMs)) + '</span>' : '') +
              '  </div>' +
              '  <div style="font-size:12.5px;color:var(--text-primary);line-height:1.55;">' +
              '    已在节点 <strong class="mh-mono">' + esc((srv && srv.name) || s.nodeId || '目标节点') + '</strong> 解包恢复 <strong>' + esc(restoredCnt) + '</strong> 个 MCP 实例（已拉起 <strong>' + esc(startedCnt) + '</strong> 个守护进程并完成握手探测）' +
              (didRestoreState || didRestoreMagpie
                ? ('，并同步恢复' + [didRestoreState ? '工作台全量状态' : '', didRestoreMagpie ? 'Magpie 仓库' : ''].filter(Boolean).join('与') + '！')
                : '。') +
              '  </div>' +
              (partialErrs.length > 0
                ? '<div class="mh-banner is-amber" style="padding:8px 11px;font-size:11.5px;">' +
                  '  <span>部分项目提示 (' + partialErrs.length + ')：' + esc(partialErrs.map(function (e) { return (e.slug || e.target || 'item') + ': ' + (e.error || ''); }).join(' | ')) + '</span>' +
                  '</div>'
                : '') +
              (superUrl
                ? '<div class="mh-endpoint-bar" style="background:var(--bg-card);">' +
                  '  <span class="mh-endpoint-text" style="color:var(--accent);">新节点超级网关: ' + esc(superUrl) + '</span>' +
                  '  <button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-mig-copy="' + esc(superUrl) + '">复制 /mcp/all</button>' +
                  '</div>'
                : '') +
              '  <div style="display:flex;justify-content:flex-end;gap:8px;">' +
              '    <button type="button" class="mh-btn mh-btn-primary mh-btn-sm" data-mig-finish-view>' +
              '      <span class="material-symbols-outlined" style="font-size:15px;">verified</span>' +
              '      <span>查看运行态 MCP 服务</span>' +
              '    </button>' +
              '  </div>' +
              '</div>';
          }

          return (
            '<div style="display:flex;flex-direction:column;gap:14px;">' +
            '  <div class="mh-dropzone" data-mig-dropzone style="padding:18px;">' +
            '    <input type="file" accept=".tar.gz,.tgz,.tar,.gz,.zip,application/gzip,application/x-gzip,application/x-tar" data-mig-file-input style="display:none;" />' +
            '    <div style="display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;">' +
            '      <div style="display:flex;align-items:center;gap:12px;min-width:0;flex:1;">' +
            '        <div class="mh-dropzone-icon">' +
            '          <span class="material-symbols-outlined">' + (hasFile ? 'folder_zip' : 'backup') + '</span>' +
            '        </div>' +
            '        <div style="min-width:0;flex:1;">' +
            (hasFile
              ? '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
                '  <span class="mh-mono" style="font-size:13px;font-weight:600;color:var(--text-primary);">' + esc(mig.bundleFile.name) + '</span>' +
                '  <span class="mh-pill is-emerald">' + esc(formatBytes(mig.bundleFile.size)) + '</span>' +
                '</div>' +
                '<div style="font-size:12px;color:var(--text-secondary);margin-top:3px;">已就绪 · 将通过二进制流直传至目标节点 <strong class="mh-mono">' + esc(srv ? srv.name : '') + '</strong></div>'
              : '<div style="font-size:13px;font-weight:600;color:var(--text-primary);">拖入全量迁移包 (.tar.gz / .tgz) 或点击右侧按钮选择归档文件</div>' +
                '<div style="font-size:12px;color:var(--text-muted);margin-top:3px;">支持多 GB 级流式直传与原地解包，自动识别内嵌注册表、依赖脚本与工作台快照</div>') +
            '        </div>' +
            '      </div>' +
            '      <div style="display:flex;align-items:center;gap:8px;">' +
            '        <button type="button" class="mh-btn mh-btn-sm" data-mig-pick-file' + (mig.importing ? ' disabled' : '') + '>' +
            '          <span class="material-symbols-outlined" style="font-size:15px;">upload_file</span>' +
            '          <span>' + (hasFile ? '更换迁移包' : '选择 .tar.gz 迁移包') + '</span>' +
            '        </button>' +
            (hasFile && !mig.importing
              ? '<button type="button" class="mh-btn mh-btn-ghost mh-btn-sm" data-mig-clear-file>清空</button>'
              : '') +
            '      </div>' +
            '    </div>' +
            '  </div>' +

            '  <div class="mh-mig-opts">' +
            '    <label class="mh-mig-check">' +
            '      <input type="checkbox" data-mig-import-opt="runInstall"' + (mig.runInstall ? ' checked' : '') + (mig.importing ? ' disabled' : '') + ' />' +
            '      <span>自动执行依赖安装脚本 (<code class="mh-mono">deploy.sh</code> / <code class="mh-mono">npm</code> / <code class="mh-mono">uv</code>)</span>' +
            '    </label>' +
            '    <label class="mh-mig-check">' +
            '      <input type="checkbox" data-mig-import-opt="autoStart"' + (mig.autoStart ? ' checked' : '') + (mig.importing ? ' disabled' : '') + ' />' +
            '      <span>解包后立即启动全部 MCP 守护进程并执行握手探测</span>' +
            '    </label>' +
            '    <label class="mh-mig-check">' +
            '      <input type="checkbox" data-mig-import-opt="importStateAndMagpie"' + (mig.importStateAndMagpie ? ' checked' : '') + (mig.importing ? ' disabled' : '') + ' />' +
            '      <span>同步恢复工作台配置与 Magpie 仓库 (自动适配新服务器地址与网关 Token)</span>' +
            '    </label>' +
            '    <label class="mh-mig-check">' +
            '      <input type="checkbox" data-mig-import-opt="overwriteExisting"' + (mig.overwriteExisting ? ' checked' : '') + (mig.importing ? ' disabled' : '') + ' />' +
            '      <span>覆盖同名已有 MCP 实例</span>' +
            '    </label>' +
            '  </div>' +

            (mig.importError
              ? '<div class="mh-banner is-rose" style="padding:10px 13px;font-size:12.5px;">' +
                '  <span>重部署失败：' + esc(mig.importError) + '</span>' +
                '</div>'
              : '') +

            progressHtml +
            summaryHtml +

            '  <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">' +
            '    <span style="font-size:11.5px;color:var(--text-muted);">目标服务器: <strong class="mh-mono" style="color:var(--text-secondary);">' + esc(srv ? (srv.name + ' (' + (srv.host || '同源节点') + ':' + (srv.gatewayPort || 8443) + ')') : '--') + '</strong></span>' +
            '    <button type="button" class="mh-btn mh-btn-primary" data-mig-start-import' + (!hasFile || mig.importing ? ' disabled' : '') + '>' +
            '      <span>' + (mig.importing ? '⏳ 正在上传并全自动重部署...' : '🚀 上传并全自动重部署') + '</span>' +
            '    </button>' +
            '  </div>' +
            '</div>'
          );
        }

        function renderModalDOM() {
          if (mig.closed) return;
          var state = getStateSafe(ctx);
          var srv = getActiveTargetServer();
          var stMeta = getServerStatusMeta(srv ? srv.agentState : 'offline');
          var isMock = !(state.settings && state.settings.connectionMode === 'live');

          bodyEl.innerHTML =
            '<div class="mh-mig-wrap">' +
            '  <div class="mh-mig-top">' +
            '    <div style="display:flex;align-items:center;gap:9px;flex-wrap:wrap;">' +
            '      <span class="material-symbols-outlined" style="color:var(--accent);font-size:18px;">dns</span>' +
            '      <span style="font-size:12.5px;font-weight:600;">目标服务器节点:</span>' +
            '      <select class="mh-toolbar-select" data-mig-server style="height:34px;min-height:34px;min-width:190px;"' + (mig.importing ? ' disabled' : '') + '>' +
            state.servers.map(function (s) {
              return '<option value="' + esc(s.id) + '"' + (srv && s.id === srv.id ? ' selected' : '') + '>' + esc(s.name) + ' (' + esc(s.host || '同源节点') + ')</option>';
            }).join('') +
            '      </select>' +
            '      <span class="mh-pill ' + (stMeta.tone === 'emerald' ? 'is-emerald' : stMeta.tone === 'amber' ? 'is-amber' : 'is-rose') + '">' + esc(stMeta.label) + '</span>' +
            (isMock ? '<span class="mh-pill is-violet">Mock 沙箱模式</span>' : '') +
            '    </div>' +
            '    <span class="mh-mono" style="font-size:11.5px;color:var(--text-muted);">' + esc(srv ? ((srv.gatewayProtocol || 'http') + '://' + (srv.host || window.location.hostname || '127.0.0.1') + ':' + (srv.gatewayPort || 8443)) : '') + '</span>' +
            '  </div>' +

            '  <div class="mh-mig-tabs" role="tablist">' +
            '    <button type="button" class="mh-mig-tab' + (mig.tab === 'export' ? ' is-active' : '') + '" data-mig-tab="export"' + (mig.importing ? ' disabled' : '') + '>' +
            '      <span class="material-symbols-outlined" style="font-size:16px;">archive</span>' +
            '      <span>导出所有压缩包 (全量迁移包)</span>' +
            '    </button>' +
            '    <button type="button" class="mh-mig-tab' + (mig.tab === 'import' ? ' is-active' : '') + '" data-mig-tab="import">' +
            '      <span class="material-symbols-outlined" style="font-size:16px;">rocket_launch</span>' +
            '      <span>在当前/新服务器上传迁移包一键重部署</span>' +
            '    </button>' +
            '  </div>' +

            (mig.tab === 'export' ? renderExportTabHtml(srv, state) : renderImportTabHtml(srv)) +
            '</div>';
        }

        function handleDownloadFullBundle() {
          var state = getStateSafe(ctx);
          var srv = getActiveTargetServer();
          if (!srv) return;
          var instances = getPreviewInstances();
          var checkedSlugs = getCheckedSlugsList(instances);
          var allSelected = instances.length > 0 && checkedSlugs.length === instances.length;
          var slugsOpt = !mig.includeInstances ? 'none' : (allSelected ? 'all' : checkedSlugs);
          var isLive = Boolean(state.settings && state.settings.connectionMode === 'live');

          var bundleOpts = {
            includeInstances: mig.includeInstances,
            includeRuntime: !mig.pureMode,
            includeState: mig.includeState,
            includeMagpie: mig.includeMagpie,
            includeUploads: mig.includeUploads,
            slugs: slugsOpt
          };

          if (isLive && ctx.adapter && typeof ctx.adapter.getMigrationBundleDownloadUrl === 'function') {
            var url = ctx.adapter.getMigrationBundleDownloadUrl(srv, bundleOpts);
            var stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
            var fname = 'mcp-relay-migration-' + slugify(srv.name || 'node') + '-' + stamp + '.tar.gz';
            triggerNativeDownloadLink(url, fname);
            toast(ctx, '已触发全量迁移包流式下载 (' + fname + ')', 'success');
            return;
          }

          // Mock mode preview fallback
          var mockManifest = {
            schema: 'mcp-relay-full-migration-bundle-preview',
            mode: 'mock-preview',
            note: '当前处于 Mock 演示模式；切换至 Live 模式后将直接由服务端流式输出包含全部 MCP 源码与状态快照的真实 .tar.gz 全量迁移包。',
            exportedAt: new Date().toISOString(),
            nodeId: (mig.preview && mig.preview.nodeId) || srv.name,
            options: bundleOpts,
            includedMcps: mig.includeInstances ? checkedSlugs : []
          };
          var blob = new Blob([JSON.stringify(mockManifest, null, 2)], { type: 'application/json;charset=utf-8' });
          var blobUrl = URL.createObjectURL(blob);
          triggerNativeDownloadLink(blobUrl, 'mcp-relay-migration-' + slugify(srv.name || 'mock') + '-preview.json');
          setTimeout(function () { URL.revokeObjectURL(blobUrl); }, 1500);
          toast(ctx, '[Mock 预览] 已下载全量迁移包清单预览（切换 Live 模式可直连流式导出真实 .tar.gz 全量包）', 'info');
        }

        function handleStartImport() {
          var srv = getActiveTargetServer();
          if (!srv || !mig.bundleFile || mig.importing) return;
          if (!ctx.adapter || typeof ctx.adapter.uploadMigrationBundle !== 'function') return;

          mig.importing = true;
          mig.importError = '';
          mig.importSummary = null;
          mig.uploadPct = 1;
          mig.uploadLoaded = 0;
          mig.uploadTotal = mig.bundleFile.size || 0;
          mig.uploadSpeedMbps = 0;
          mig.remoteProgress = {
            phase: 'uploading',
            currentItem: mig.bundleFile.name,
            completedCount: 0,
            totalCount: 0,
            logLines: ['正在连接目标服务器 ' + srv.name + ' 并推送 ' + mig.bundleFile.name + ' (' + formatBytes(mig.bundleFile.size) + ') ...']
          };
          renderModalDOM();

          stopPolling();
          var pollBusy = false;
          if (typeof ctx.adapter.fetchMigrationProgress === 'function') {
            mig.pollTimer = window.setInterval(function () {
              if (mig.closed || !mig.importing || pollBusy) return;
              pollBusy = true;
              ctx.adapter.fetchMigrationProgress(srv).then(function (prog) {
                pollBusy = false;
                if (mig.closed || !mig.importing || !prog) return;
                if (prog.phase && prog.phase !== 'idle') {
                  mig.remoteProgress = prog;
                  updateLiveImportTelemetryDOM();
                } else if (Array.isArray(prog.logLines) && prog.logLines.length) {
                  mig.remoteProgress = prog;
                  updateLiveImportTelemetryDOM();
                }
              }).catch(function () {
                pollBusy = false;
              });
            }, 1000);
          }

          var importOpts = {
            runInstall: mig.runInstall,
            autoStart: mig.autoStart,
            importState: mig.importStateAndMagpie,
            importMagpie: mig.importStateAndMagpie,
            overwriteExisting: mig.overwriteExisting
          };

          ctx.adapter.uploadMigrationBundle(srv, mig.bundleFile, importOpts, function (up) {
            if (mig.closed) return;
            mig.uploadLoaded = up.loaded || 0;
            mig.uploadTotal = up.total || (mig.bundleFile && mig.bundleFile.size) || 0;
            mig.uploadPct = up.percent != null ? up.percent : 0;
            mig.uploadSpeedMbps = up.speedMbps || 0;
            updateLiveImportTelemetryDOM();
          }).then(function (res) {
            stopPolling();
            if (mig.closed) return;
            mig.importing = false;
            mig.uploadPct = 100;
            mig.importSummary = res || { ok: true };

            var syncMcpsPromise = (ctx.adapter && typeof ctx.adapter.syncServerMcps === 'function')
              ? ctx.adapter.syncServerMcps(srv).catch(function () {})
              : Promise.resolve();

            var pullStatePromise = Promise.resolve();
            if (mig.importStateAndMagpie && ctx.store) {
              if (typeof ctx.store.pullFromServer === 'function') {
                pullStatePromise = Promise.resolve(ctx.store.pullFromServer()).catch(function () {});
              } else if (
                typeof ctx.store.hydrateFromServer === 'function' &&
                getStateSafe(ctx).settings.connectionMode === 'live' &&
                ctx.adapter &&
                ctx.adapter.isSelfHostServer(srv)
              ) {
                pullStatePromise = ctx.store.hydrateFromServer().catch(function () {});
              }
            }

            return Promise.all([syncMcpsPromise, pullStatePromise]).then(function () {
              if (mig.closed) return;
              renderModalDOM();
              if (pageState.mountedContainer) {
                var latest = getStateSafe(ctx);
                renderWorkspaceStatus(pageState.mountedContainer, latest);
                renderKpiSlot(pageState.mountedContainer, latest);
                renderRuntimeMatrix(pageState.mountedContainer, latest, ctx);
              }
              toast(ctx, '跨机迁移包一键重部署完成！', 'success');
            });
          }).catch(function (err) {
            stopPolling();
            if (mig.closed) return;
            mig.importing = false;
            mig.importError = (err && err.message) ? err.message : String(err);
            renderModalDOM();
            toast(ctx, '迁移包重部署失败: ' + mig.importError, 'error');
          });
        }

        renderModalDOM();
        if (mig.tab === 'export') {
          loadExportPreview(true);
        }

        bodyEl.addEventListener('click', function (ev) {
          var tabBtn = ev.target.closest('[data-mig-tab]');
          if (tabBtn && !mig.importing) {
            mig.tab = tabBtn.getAttribute('data-mig-tab');
            renderModalDOM();
            if (mig.tab === 'export' && !mig.preview && !mig.loadingPreview) {
              loadExportPreview(true);
            }
            return;
          }

          if (ev.target.closest('[data-mig-refresh-preview]')) {
            loadExportPreview(true);
            return;
          }

          if (ev.target.closest('[data-mig-toggle-all]')) {
            var list = getPreviewInstances();
            var checkedCnt = getCheckedSlugsList(list).length;
            var selectAll = checkedCnt < list.length;
            list.forEach(function (inst) {
              var slug = inst.slug || inst.id;
              if (slug) mig.selectedSlugs[slug] = selectAll;
            });
            renderModalDOM();
            return;
          }

          if (ev.target.closest('[data-mig-download-bundle]')) {
            handleDownloadFullBundle();
            return;
          }

          var singleBtn = ev.target.closest('[data-mig-single-export]');
          if (singleBtn) {
            triggerSingleMcpExport(
              ctx,
              singleBtn.getAttribute('data-mig-single-export'),
              !mig.pureMode,
              getActiveTargetServer()
            );
            return;
          }

          if (ev.target.closest('[data-mig-pick-file]')) {
            var fi = bodyEl.querySelector('[data-mig-file-input]');
            if (fi) {
              fi.value = '';
              fi.click();
            }
            return;
          }

          if (ev.target.closest('[data-mig-clear-file]')) {
            mig.bundleFile = null;
            mig.importError = '';
            mig.importSummary = null;
            renderModalDOM();
            return;
          }

          if (ev.target.closest('[data-mig-start-import]')) {
            handleStartImport();
            return;
          }

          var copyBtn = ev.target.closest('[data-mig-copy]');
          if (copyBtn) {
            copyText(ctx, copyBtn.getAttribute('data-mig-copy') || '', '已复制超级网关 /mcp/all 地址');
            return;
          }

          if (ev.target.closest('[data-mig-finish-view]')) {
            close();
            switchWorkspaceTab('runtime', pageState.mountedContainer, ctx, false);
          }
        });

        bodyEl.addEventListener('change', function (ev) {
          var t = ev.target;
          if (t.hasAttribute('data-mig-server')) {
            mig.serverId = t.value;
            mig.preview = null;
            mig.previewError = '';
            renderModalDOM();
            if (mig.tab === 'export') {
              loadExportPreview(true);
            }
            return;
          }

          if (t.hasAttribute('data-mig-slug')) {
            var slug = t.getAttribute('data-mig-slug');
            mig.selectedSlugs[slug] = Boolean(t.checked);
            renderModalDOM();
            return;
          }

          if (t.hasAttribute('data-mig-opt')) {
            var optKey = t.getAttribute('data-mig-opt');
            mig[optKey] = Boolean(t.checked);
            renderModalDOM();
            return;
          }

          if (t.hasAttribute('data-mig-import-opt')) {
            var impKey = t.getAttribute('data-mig-import-opt');
            mig[impKey] = Boolean(t.checked);
            return;
          }

          if (t.hasAttribute('data-mig-file-input')) {
            var f = t.files && t.files[0];
            if (f) {
              mig.bundleFile = f;
              mig.importError = '';
              mig.importSummary = null;
              renderModalDOM();
            }
          }
        });

        bodyEl.addEventListener('dragover', function (ev) {
          var dz = ev.target.closest('[data-mig-dropzone]');
          if (!dz || mig.importing) return;
          ev.preventDefault();
          ev.stopPropagation();
          dz.classList.add('is-dragover');
        });

        bodyEl.addEventListener('dragleave', function (ev) {
          var dz = ev.target.closest('[data-mig-dropzone]');
          if (!dz) return;
          if (!dz.contains(ev.relatedTarget)) dz.classList.remove('is-dragover');
        });

        bodyEl.addEventListener('drop', function (ev) {
          var dz = ev.target.closest('[data-mig-dropzone]');
          if (!dz || mig.importing) return;
          ev.preventDefault();
          ev.stopPropagation();
          dz.classList.remove('is-dragover');
          var dropped = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
          if (dropped) {
            mig.bundleFile = dropped;
            mig.importError = '';
            mig.importSummary = null;
            renderModalDOM();
          }
        });

        return function onModalCleanup() {
          mig.closed = true;
          stopPolling();
        };
      }
    });
  }

  function bindDrawerEvents(bodyEl, ctx) {
    bodyEl.addEventListener('click', function (e) {
      var ds = pageState.activeDrawer;
      if (!ds) return;
      var state = getStateSafe(ctx);
      var mcp = findMcp(state, ds.mcpId);
      if (!mcp) return;
      var srv = findServer(state, mcp.serverId);

      var tabBtn = e.target.closest('[data-drawer-tab]');
      if (tabBtn) {
        ds.tab = tabBtn.getAttribute('data-drawer-tab');
        renderDrawerContent(ctx);
        if (ds.tab === 'logs') loadDrawerLogs(ctx);
        return;
      }

      var copyBtn = e.target.closest('[data-copy-text]');
      if (copyBtn) {
        copyText(ctx, copyBtn.getAttribute('data-copy-text') || '', '已复制到剪贴板');
        return;
      }

      var expMcpBtn = e.target.closest('[data-export-mcp]');
      if (expMcpBtn) {
        triggerSingleMcpExport(ctx, expMcpBtn.getAttribute('data-export-mcp'), false, srv);
        return;
      }

      var ctrlBtn = e.target.closest('[data-drawer-control]');
      if (ctrlBtn) {
        handleMcpControl(ctx, mcp.id, ctrlBtn.getAttribute('data-drawer-control'));
        return;
      }

      if (e.target.closest('[data-drawer-redeploy]')) {
        if (typeof ds.close === 'function') ds.close();
        pageState.activeDrawer = null;
        if (pageState.mountedContainer) prefillForRedeploy(pageState.mountedContainer, ctx, mcp.id);
        return;
      }

      if (e.target.closest('[data-drawer-delete]')) {
        handleDeleteMcp(ctx, mcp.id, function () {
          if (typeof ds.close === 'function') ds.close();
          pageState.activeDrawer = null;
        });
        return;
      }

      if (e.target.closest('[data-drawer-toggle-env]')) {
        ds.revealEnv = !ds.revealEnv;
        renderDrawerTabBody(ctx);
        return;
      }

      var toolBtn = e.target.closest('[data-select-tool]');
      if (toolBtn) {
        var tName = toolBtn.getAttribute('data-select-tool');
        var found = (mcp.tools || []).filter(function (t) { return t.name === tName; })[0];
        ds.selectedToolName = tName;
        ds.argsText = JSON.stringify(generateSampleArgsFromSchema(found && found.inputSchema), null, 2);
        ds.argsError = '';
        ds.toolResult = null;
        renderDrawerTabBody(ctx);
        return;
      }

      if (e.target.closest('[data-drawer-toggle-schema]')) {
        ds.showRawSchema = !ds.showRawSchema;
        renderDrawerTabBody(ctx);
        return;
      }

      if (e.target.closest('[data-drawer-format-args]')) {
        try {
          var parsed = JSON.parse(ds.argsText || '{}');
          ds.argsText = JSON.stringify(parsed, null, 2);
          ds.argsError = '';
        } catch (err) {
          ds.argsError = 'JSON 语法错误: ' + (err && err.message ? err.message : err);
        }
        renderDrawerTabBody(ctx);
        return;
      }

      if (e.target.closest('[data-drawer-reset-args]')) {
        var sel = (mcp.tools || []).filter(function (t) { return t.name === ds.selectedToolName; })[0];
        ds.argsText = JSON.stringify(generateSampleArgsFromSchema(sel && sel.inputSchema), null, 2);
        ds.argsError = '';
        renderDrawerTabBody(ctx);
        return;
      }

      if (e.target.closest('[data-drawer-inspect-refresh]')) {
        if (!srv || !ctx.adapter || typeof ctx.adapter.inspectMcp !== 'function') return;
        ds.inspecting = true;
        renderDrawerTabBody(ctx);
        ctx.adapter
          .inspectMcp(srv, mcp.id)
          .then(function (res) {
            ds.inspecting = false;
            if (res && res.ok !== false) {
              var patch = {
                tools: Array.isArray(res.tools) ? res.tools : (mcp.tools || []),
                resources: Array.isArray(res.resources) ? res.resources : (mcp.resources || []),
                prompts: Array.isArray(res.prompts) ? res.prompts : (mcp.prompts || [])
              };
              patch.toolsCount = patch.tools.length;
              patch.resourcesCount = patch.resources.length;
              patch.promptsCount = patch.prompts.length;
              if (ctx.store && typeof ctx.store.updateMcp === 'function') {
                ctx.store.updateMcp(mcp.id, patch);
              }
              toast(ctx, '探测完成: ' + patch.toolsCount + ' tools, ' + patch.resourcesCount + ' resources, ' + patch.promptsCount + ' prompts', 'success');
            } else {
              toast(ctx, '能力探测失败: ' + ((res && res.error) || '未知错误'), 'error');
            }
            renderDrawerTabBody(ctx);
          })
          .catch(function (err) {
            ds.inspecting = false;
            toast(ctx, '能力探测失败: ' + (err && err.message ? err.message : err), 'error');
            renderDrawerTabBody(ctx);
          });
        return;
      }

      if (e.target.closest('[data-drawer-call-tool]')) {
        if (!srv || !ds.selectedToolName) return;
        var parsedArgs;
        try {
          parsedArgs = ds.argsText.trim() ? JSON.parse(ds.argsText) : {};
          ds.argsError = '';
        } catch (err) {
          ds.argsError = 'JSON 参数解析失败: ' + (err && err.message ? err.message : err);
          renderDrawerTabBody(ctx);
          return;
        }
        ds.callingTool = true;
        renderDrawerTabBody(ctx);
        var t0 = Date.now();
        ctx.adapter
          .callMcpTool(srv, mcp.id, ds.selectedToolName, parsedArgs)
          .then(function (res) {
            ds.callingTool = false;
            var elapsed = res && res.latencyMs != null ? res.latencyMs : Date.now() - t0;
            ds.toolResult = {
              ok: res && res.ok !== false,
              latencyMs: elapsed,
              payload: res && res.result !== undefined ? res.result : res
            };
            if (ctx.store && typeof ctx.store.appendConsoleLog === 'function') {
              ctx.store.appendConsoleLog({
                level: ds.toolResult.ok ? 'INFO' : 'ERROR',
                server: srv.name,
                source: 'inspector',
                message: 'tools/call ' + mcp.name + '.' + ds.selectedToolName + ' (' + formatMs(elapsed) + ')',
                category: 'logs'
              });
            }
            renderDrawerTabBody(ctx);
          })
          .catch(function (err) {
            ds.callingTool = false;
            ds.toolResult = {
              ok: false,
              latencyMs: Date.now() - t0,
              payload: { error: err && err.message ? err.message : String(err) }
            };
            renderDrawerTabBody(ctx);
          });
        return;
      }

      if (e.target.closest('[data-copy-result]') && ds.toolResult) {
        var str = typeof ds.toolResult.payload === 'string' ? ds.toolResult.payload : JSON.stringify(ds.toolResult.payload, null, 2);
        copyText(ctx, str, '已复制调用结果 JSON');
        return;
      }

      var clientBtn = e.target.closest('[data-client-type]');
      if (clientBtn) {
        ds.clientType = clientBtn.getAttribute('data-client-type');
        renderDrawerTabBody(ctx);
        return;
      }

      if (e.target.closest('[data-copy-client-config]')) {
        var cfgText = fallbackGenerateClientConfig(ctx.adapter, srv, mcp, ds.clientType);
        copyText(ctx, cfgText, '已复制 ' + ds.clientType + ' 客户端接入配置');
        return;
      }

      var lvlBtn = e.target.closest('[data-log-level]');
      if (lvlBtn) {
        ds.logLevel = lvlBtn.getAttribute('data-log-level');
        renderDrawerTabBody(ctx);
        return;
      }

      if (e.target.closest('[data-drawer-refresh-logs]')) {
        loadDrawerLogs(ctx);
        return;
      }

      if (e.target.closest('[data-drawer-export-logs]')) {
        exportLogsToFile(mcp, ds.logs);
        toast(ctx, '已导出 ' + mcp.name + ' 日志文件 (.log)', 'success');
      }
    });

    bodyEl.addEventListener('input', function (e) {
      var ds = pageState.activeDrawer;
      if (!ds) return;
      var role = e.target.getAttribute('data-drawer-input');
      if (role === 'tool-args') {
        ds.argsText = e.target.value;
        ds.argsError = '';
      } else if (role === 'log-search') {
        ds.logSearch = e.target.value;
        renderDrawerTabBody(ctx);
      }
    });

    bodyEl.addEventListener('change', function (e) {
      var ds = pageState.activeDrawer;
      if (!ds) return;
      if (e.target.hasAttribute('data-drawer-mask-token')) {
        ds.maskConfigToken = !!e.target.checked;
        renderDrawerTabBody(ctx);
      }
    });
  }

  /* =========================================================================
   * 12. Main Page Event Delegation
   * ========================================================================= */

  function bindMainEvents(container, ctx) {
    function onClick(e) {
      var state = getStateSafe(ctx);
      var draft = ensureDraft(state);

      // Workspace view switcher tabs
      var wsTabBtn = e.target.closest('[data-workspace-tab]');
      if (wsTabBtn) {
        switchWorkspaceTab(wsTabBtn.getAttribute('data-workspace-tab'), container, ctx, false);
        return;
      }

      // Copy text buttons
      var copyBtn = e.target.closest('[data-copy-text]');
      if (copyBtn) {
        copyText(ctx, copyBtn.getAttribute('data-copy-text') || '', '已复制到剪贴板');
        return;
      }

      // Upload source tabs
      var upTab = e.target.closest('[data-upload-tab]');
      if (upTab) {
        draft.activeTab = upTab.getAttribute('data-upload-tab');
        if (draft.activeTab === 'files') draft.sourceType = (draft.archiveFile || draft.remoteArchivePath || draft.archiveBase64) ? 'archive' : 'files';
        else if (draft.activeTab === 'mcp-json') draft.sourceType = 'mcp-json';
        else draft.sourceType = 'package';
        renderUploadTabs(container);
        renderUploadSourceBody(container);
        renderPreflightAndCta(container, state);
        return;
      }

      // Dropzone actions
      var actBtn = e.target.closest('[data-action]');
      if (actBtn) {
        var act = actBtn.getAttribute('data-action');
        if (act === 'pick-files') {
          var fi = container.querySelector('[data-role="file-input"]');
          if (fi) { fi.value = ''; fi.click(); }
          return;
        }
        if (act === 'pick-dir') {
          var di = container.querySelector('[data-role="dir-input"]');
          if (di) { di.value = ''; di.click(); }
          return;
        }
        if (act === 'toggle-file-list') {
          draft.fileListExpanded = !draft.fileListExpanded;
          renderUploadSourceBody(container);
          return;
        }
        if (act === 'ssh-channel-upload') {
          triggerSshChannelUpload(container, ctx);
          return;
        }
        if (act === 'pick-remote-archive') {
          openRemoteArchivePickerModal(container, ctx);
          return;
        }
        if (act === 'clear-files') {
          draft.files = [];
          draft.archiveName = '';
          draft.archiveBase64 = '';
          draft.archiveFile = null;
          draft.remoteArchivePath = '';
          draft.archiveSize = 0;
          draft.skippedCount = 0;
          draft.sourceLabel = '';
          draft.detectedRuntime = '';
          draft.detectedSummary = '';
          renderUploadSourceBody(container);
          renderPreflightAndCta(container, state);
          return;
        }
        if (act === 'load-sample') {
          loadSampleEchoPackage(container, ctx);
          return;
        }
        if (act === 'load-sample-and-scroll' || act === 'load-sample-and-deploy') {
          loadSampleEchoPackage(container, ctx);
          switchWorkspaceTab('deploy', container, ctx, false);
          return;
        }
        if (act === 'goto-deploy') {
          switchWorkspaceTab('deploy', container, ctx, false);
          return;
        }
        if (act === 'fill-sample-json') {
          draft.mcpJsonRaw = SAMPLE_MCP_JSON;
          var parsed = parseMcpJsonText(draft.mcpJsonRaw);
          draft.mcpJsonEntries = parsed.entries;
          draft.mcpJsonError = parsed.error;
          if (parsed.entries[0]) applyMcpJsonEntry(draft, parsed.entries[0], state.settings);
          syncIdentityInputs(container);
          renderUploadPanels(container, ctx);
          return;
        }
        if (act === 'toggle-advanced') {
          draft.advancedOpen = !draft.advancedOpen;
          renderUploadAdvanced(container, state);
          return;
        }
        if (act === 'add-env-row') {
          draft.envRows.push({
            id: 'env_' + (envRowSeq++),
            key: '',
            value: '',
            masked: !(state.settings && state.settings.maskSecretsByDefault === false)
          });
          renderUploadAdvanced(container, state);
          return;
        }
        if (act === 'reset-draft') {
          var prevServers = draft.selectedServerIds.slice();
          pageState.draft = createInitialDraft(state.settings);
          pageState.draft.selectedServerIds = prevServers;
          pageState.draft.serversInitialized = true;
          syncIdentityInputs(container);
          renderUploadPanels(container, ctx);
          toast(ctx, '已重置部署配置表单', 'info');
          return;
        }
        if (act === 'deploy-submit') {
          runDeploy(container, ctx);
          return;
        }
        if (act === 'open-console-logs') {
          if (ctx.ui && typeof ctx.ui.openConsole === 'function') ctx.ui.openConsole('logs');
          return;
        }
        if (act === 'open-console-transfers') {
          if (ctx.ui && typeof ctx.ui.openConsole === 'function') ctx.ui.openConsole('transfers');
          return;
        }
        if (act === 'toggle-auto-refresh') {
          pageState.autoRefresh = !pageState.autoRefresh;
          syncRuntimeToolbarControls(container, state);
          if (pageState.autoRefresh) {
            triggerSyncRemote(ctx, true);
            toast(ctx, '已开启 MCP 调用与运行态每 ' + pageState.autoRefreshSec + 's 自动刷新', 'info');
          } else {
            toast(ctx, '已暂停自动刷新', 'info');
          }
          return;
        }
        if (act === 'sync-remote') {
          triggerSyncRemote(ctx, false);
          return;
        }
        if (act === 'open-super-gateway-config') {
          openSuperGatewayConfigModal(ctx, actBtn.getAttribute('data-server-id') || '');
          return;
        }
        if (act === 'open-gateway-groups') {
          openGatewayGroupsModal(ctx, actBtn.getAttribute('data-server-id') || '');
          return;
        }
        if (act === 'push-gateway-local-clients') {
          openPushGatewayLocalClientsModal(ctx, actBtn.getAttribute('data-server-id') || '');
          return;
        }
        if (act === 'open-migration-modal') {
          openMigrationModal(ctx, actBtn.getAttribute('data-migration-tab') || 'export');
          return;
        }
        if (act === 'clear-filters') {
          pageState.filters.search = '';
          pageState.filters.serverId = 'all';
          pageState.filters.status = 'all';
          renderRuntimeMatrix(container, state, ctx);
          return;
        }
        if (act === 'goto-servers') {
          if (typeof ctx.navigate === 'function') ctx.navigate('servers');
          return;
        }
        if (act === 'goto-ai-doctor') {
          if (typeof ctx.navigate === 'function') {
            ctx.navigate('ai-doctor', {
              mode: 'deploy',
              errorMessage: (pageState.pipeline && pageState.pipeline.errorMessage) || ''
            });
          }
          return;
        }
      }

      // Pick entry inside mcp.json
      var pickEntryBtn = e.target.closest('[data-pick-mcp-entry]');
      if (pickEntryBtn) {
        var key = pickEntryBtn.getAttribute('data-pick-mcp-entry');
        var entry = draft.mcpJsonEntries.filter(function (it) { return it.key === key; })[0];
        if (entry) {
          applyMcpJsonEntry(draft, entry, state.settings);
          syncIdentityInputs(container);
          renderUploadPanels(container, ctx);
        }
        return;
      }

      // Git / npx / uvx sub-mode
      var pkgKindBtn = e.target.closest('[data-pkg-kind]');
      if (pkgKindBtn) {
        draft.pkgKind = pkgKindBtn.getAttribute('data-pkg-kind');
        deriveFromPackageSpec(draft);
        syncIdentityInputs(container);
        renderUploadPanels(container, ctx);
        return;
      }

      // Git / npx / uvx presets
      var presetBtn = e.target.closest('[data-pkg-preset]');
      if (presetBtn) {
        var preset = PACKAGE_PRESETS[Number(presetBtn.getAttribute('data-pkg-preset'))];
        if (preset) {
          draft.pkgKind = preset.kind;
          draft.pkgSpec = preset.spec;
          draft.pkgExtraArgs = preset.extra || '';
          draft.slugTouched = false;
          deriveFromPackageSpec(draft);
          syncIdentityInputs(container);
          renderUploadPanels(container, ctx);
        }
        return;
      }

      // Target server multi-select chips
      var srvChip = e.target.closest('[data-toggle-server]');
      if (srvChip) {
        var sid = srvChip.getAttribute('data-toggle-server');
        var idx = draft.selectedServerIds.indexOf(sid);
        if (idx === -1) draft.selectedServerIds.push(sid);
        else draft.selectedServerIds.splice(idx, 1);
        renderUploadServers(container, state);
        renderGatewayPreview(container, state, ctx);
        renderUploadAdvanced(container, state);
        renderPreflightAndCta(container, state);
        return;
      }

      // Bare server bootstrap jump
      var bootBtn = e.target.closest('[data-bootstrap-server]');
      if (bootBtn) {
        if (typeof ctx.navigate === 'function') {
          ctx.navigate('servers', { serverId: bootBtn.getAttribute('data-bootstrap-server'), openBootstrap: true });
        }
        return;
      }

      // Offline server diagnostics jump
      var srvDiagBtn = e.target.closest('[data-inspect-server]');
      if (srvDiagBtn) {
        if (typeof ctx.navigate === 'function') {
          ctx.navigate('servers', { serverId: srvDiagBtn.getAttribute('data-inspect-server') });
        }
        return;
      }

      // Native transport selector
      var transBtn = e.target.closest('[data-transport]');
      if (transBtn) {
        draft.transport = transBtn.getAttribute('data-transport');
        if (draft.transport === 'stdio' && draft.bridgeMode === 'passthrough') {
          draft.bridgeMode = state.settings.defaultBridgeMode || 'auto-http';
        }
        renderUploadProtocol(container);
        renderGatewayPreview(container, state, ctx);
        renderPreflightAndCta(container, state);
        return;
      }

      // Env row mask toggle & delete
      var maskBtn = e.target.closest('[data-env-toggle-mask]');
      if (maskBtn) {
        var eid = maskBtn.getAttribute('data-env-toggle-mask');
        draft.envRows.forEach(function (r) { if (r.id === eid) r.masked = !r.masked; });
        renderUploadAdvanced(container, state);
        return;
      }

      var rmEnvBtn = e.target.closest('[data-env-remove]');
      if (rmEnvBtn) {
        var rid = rmEnvBtn.getAttribute('data-env-remove');
        draft.envRows = draft.envRows.filter(function (r) { return r.id !== rid; });
        renderUploadAdvanced(container, state);
        return;
      }

      // Runtime filters: status & view switcher
      var stFilterBtn = e.target.closest('[data-filter-status]');
      if (stFilterBtn) {
        pageState.filters.status = stFilterBtn.getAttribute('data-filter-status');
        renderRuntimeMatrix(container, state, ctx);
        return;
      }

      var vmBtn = e.target.closest('[data-view-mode]');
      if (vmBtn) {
        pageState.filters.viewMode = vmBtn.getAttribute('data-view-mode');
        renderRuntimeMatrix(container, state, ctx);
        return;
      }

      // MCP quick controls (start/stop/restart)
      var ctrlBtn = e.target.closest('[data-mcp-control]');
      if (ctrlBtn) {
        handleMcpControl(ctx, ctrlBtn.getAttribute('data-mcp-id'), ctrlBtn.getAttribute('data-mcp-control'));
        return;
      }

      // Single MCP offline archive (.tar.gz) export
      var exportMcpBtn = e.target.closest('[data-export-mcp]');
      if (exportMcpBtn) {
        triggerSingleMcpExport(ctx, exportMcpBtn.getAttribute('data-export-mcp'), false);
        return;
      }

      // Open MCP Detail & Inspector Drawer
      var inspBtn = e.target.closest('[data-inspect-mcp]');
      if (inspBtn) {
        openMcpDrawer(ctx, inspBtn.getAttribute('data-inspect-mcp'), inspBtn.getAttribute('data-inspect-tab') || 'overview');
        return;
      }

      // Redeploy MCP
      var redepBtn = e.target.closest('[data-redeploy-mcp]');
      if (redepBtn) {
        prefillForRedeploy(container, ctx, redepBtn.getAttribute('data-redeploy-mcp'));
        return;
      }

      // Delete MCP
      var delBtn = e.target.closest('[data-delete-mcp]');
      if (delBtn) {
        handleDeleteMcp(ctx, delBtn.getAttribute('data-delete-mcp'));
      }
    }

    function onInput(e) {
      var state = getStateSafe(ctx);
      var draft = ensureDraft(state);
      var target = e.target;

      // Filter search box (never re-renders input itself)
      if (target.getAttribute('data-filter') === 'search') {
        pageState.filters.search = target.value;
        renderRuntimeMatrix(container, state, ctx);
        return;
      }

      // Env row KV inputs (preserve focus!)
      var envField = target.getAttribute('data-env-field');
      if (envField) {
        var rowEl = target.closest('[data-env-id]');
        if (rowEl) {
          var eid = rowEl.getAttribute('data-env-id');
          draft.envRows.forEach(function (r) {
            if (r.id === eid) r[envField] = target.value;
          });
        }
        return;
      }

      var inName = target.getAttribute('data-input');
      if (!inName) return;

      if (inName === 'name') {
        draft.name = target.value;
        if (!draft.slugTouched) {
          draft.slug = slugify(draft.name);
          var slugInput = container.querySelector('[data-input="slug"]');
          if (slugInput && document.activeElement !== slugInput) slugInput.value = draft.slug;
        }
        renderGatewayPreview(container, state, ctx);
        renderPreflightAndCta(container, state);
      } else if (inName === 'slug') {
        draft.slug = target.value.toLowerCase();
        draft.slugTouched = true;
        renderGatewayPreview(container, state, ctx);
        renderPreflightAndCta(container, state);
      } else if (inName === 'version') {
        draft.version = target.value;
      } else if (inName === 'mcp-json') {
        draft.mcpJsonRaw = target.value;
        var parsed = parseMcpJsonText(draft.mcpJsonRaw);
        draft.mcpJsonEntries = parsed.entries;
        draft.mcpJsonError = parsed.error;
        if (!parsed.error && parsed.entries.length > 0) {
          var match = parsed.entries.filter(function (x) { return x.key === draft.mcpJsonSelectedKey; })[0] || parsed.entries[0];
          applyMcpJsonEntry(draft, match, state.settings);
          syncIdentityInputs(container);
          renderUploadProtocol(container);
          renderUploadAdvanced(container, state);
        }
        // Incrementally update status + entries without touching the textarea!
        var stSlot = container.querySelector('[data-slot="mcp-json-status"]');
        if (stSlot) {
          if (draft.mcpJsonError) stSlot.innerHTML = '<span style="font-size:12px;color:var(--rose);">' + esc(draft.mcpJsonError) + '</span>';
          else if (draft.mcpJsonEntries.length > 0) stSlot.innerHTML = '<span style="font-size:12px;color:var(--emerald);">解析成功 · 检测到 ' + draft.mcpJsonEntries.length + ' 个服务条目</span>';
          else stSlot.innerHTML = '<span style="font-size:12px;color:var(--text-muted);">支持 Claude Desktop / Cursor / Antigravity 标准 mcp.json</span>';
        }
        var entSlot = container.querySelector('[data-slot="mcp-json-entries"]');
        if (entSlot) {
          entSlot.innerHTML = draft.mcpJsonEntries.length
            ? '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px;"><span style="font-size:12px;color:var(--text-secondary);">选择要部署的条目:</span>' +
              draft.mcpJsonEntries
                .map(function (ent) {
                  var active = ent.key === draft.mcpJsonSelectedKey;
                  return '<button type="button" class="mh-server-chip' + (active ? ' is-selected' : '') + '" data-pick-mcp-entry="' + esc(ent.key) + '"><span>' + esc(ent.key) + '</span><span class="mh-chip-meta">' + esc(ent.command || ent.transport) + '</span></button>';
                })
                .join('') +
              '</div>'
            : '';
        }
        renderGatewayPreview(container, state, ctx);
        renderPreflightAndCta(container, state);
      } else if (inName === 'pkg-spec' || inName === 'pkg-extra') {
        if (inName === 'pkg-spec') draft.pkgSpec = target.value;
        else draft.pkgExtraArgs = target.value;
        deriveFromPackageSpec(draft);
        syncIdentityInputs(container);
        var prevSlot = container.querySelector('[data-slot="pkg-cmd-preview"]');
        if (prevSlot) {
          var cmdTxt = draft.command ? '$ ' + draft.command + (draft.argsText ? ' ' + draft.argsText : '') : '$ 输入包名或仓库地址后自动推导启动命令';
          prevSlot.innerHTML = '<span class="mh-endpoint-text" style="color:var(--accent);">' + esc(cmdTxt) + '</span><span class="mh-mcp-proto">' + esc(draft.pkgKind.toUpperCase()) + '</span>';
        }
        renderGatewayPreview(container, state, ctx);
        renderUploadAdvanced(container, state);
        renderPreflightAndCta(container, state);
      } else if (inName === 'upstream-port') {
        draft.upstreamPort = Number(target.value) || 3001;
      } else if (inName === 'command') {
        draft.command = target.value;
        renderPreflightAndCta(container, state);
      } else if (inName === 'args') {
        draft.argsText = target.value;
      } else if (inName === 'installCmd') {
        draft.installCmd = target.value;
      } else if (inName === 'description') {
        draft.description = target.value;
      }
    }

    function onChange(e) {
      var state = getStateSafe(ctx);
      var draft = ensureDraft(state);
      var target = e.target;

      // File & Folder inputs
      var role = target.getAttribute('data-role');
      if (role === 'file-input' || role === 'dir-input') {
        var list = target.files ? Array.prototype.slice.call(target.files) : [];
        if (list.length) {
          handleSelectedFileItems(
            list.map(function (f) { return { file: f, relPath: f.webkitRelativePath || f.name }; }),
            container,
            ctx
          );
        }
        return;
      }

      if (target.getAttribute('data-select') === 'bridge-mode') {
        draft.bridgeMode = target.value;
        renderUploadProtocol(container);
        renderGatewayPreview(container, state, ctx);
        return;
      }

      if (target.getAttribute('data-check') === 'auto-restart') {
        draft.autoRestart = !!target.checked;
        return;
      }

      if (target.getAttribute('data-filter') === 'server') {
        pageState.filters.serverId = target.value;
        renderRuntimeMatrix(container, state, ctx);
        return;
      }

      if (target.getAttribute('data-filter') === 'status') {
        pageState.filters.status = target.value;
        renderRuntimeMatrix(container, state, ctx);
      }
    }

    function onDragOver(e) {
      var dz = e.target.closest('[data-role="dropzone"]');
      if (!dz) return;
      e.preventDefault();
      e.stopPropagation();
      dz.classList.add('is-dragover');
    }

    function onDragLeave(e) {
      var dz = e.target.closest('[data-role="dropzone"]');
      if (!dz) return;
      if (!dz.contains(e.relatedTarget)) {
        dz.classList.remove('is-dragover');
      }
    }

    function onDrop(e) {
      var dz = e.target.closest('[data-role="dropzone"]');
      if (!dz) return;
      e.preventDefault();
      e.stopPropagation();
      dz.classList.remove('is-dragover');
      extractDroppedEntries(e.dataTransfer).then(function (entries) {
        handleSelectedFileItems(entries, container, ctx);
      });
    }

    container.addEventListener('click', onClick);
    container.addEventListener('input', onInput);
    container.addEventListener('change', onChange);
    container.addEventListener('dragenter', onDragOver);
    container.addEventListener('dragover', onDragOver);
    container.addEventListener('dragleave', onDragLeave);
    container.addEventListener('drop', onDrop);

    return function cleanup() {
      container.removeEventListener('click', onClick);
      container.removeEventListener('input', onInput);
      container.removeEventListener('change', onChange);
      container.removeEventListener('dragenter', onDragOver);
      container.removeEventListener('dragover', onDragOver);
      container.removeEventListener('dragleave', onDragLeave);
      container.removeEventListener('drop', onDrop);
    };
  }

  /* =========================================================================
   * 13. Register Page with window.MCPRelay
   * ========================================================================= */

  window.MCPRelay.registerPage({
    id: 'mcp-hub',
    group: 'workspace',
    title: 'MCP 部署与状态',
    enTitle: 'MCP Deploy & Runtime',
    description: '上传本地 MCP 并实时监控远程运行态',
    icon: 'deployed_code',
    order: 10,
    shortcut: '1',

    badge: function (state) {
      var mcps = state && Array.isArray(state.mcps) ? state.mcps : [];
      var running = mcps.filter(function (m) { return m.status === 'running'; }).length;
      return { text: String(running), tone: running > 0 ? 'cyan' : 'neutral' };
    },

    headerActions: function (ctx) {
      return [
        {
          id: 'migration-bundle',
          label: '导出全部 / 跨机迁移',
          icon: 'folder_zip',
          variant: 'ghost',
          onClick: function () {
            openMigrationModal(ctx || pageState.mountedCtx, 'export');
          }
        },
        {
          id: 'quick-upload',
          label: '上传 MCP',
          icon: 'upload',
          variant: 'primary',
          onClick: function () {
            switchWorkspaceTab('deploy', pageState.mountedContainer, ctx || pageState.mountedCtx, true);
          }
        }
      ];
    },

    mount: function (container, ctx) {
      injectStyles();
      pageState.mountedContainer = container;
      pageState.mountedCtx = ctx;
      pageState.lastServerSelectSig = '';
      pageState.isPointerDown = false;
      pageState.pendingSilentRefresh = false;

      var state = getStateSafe(ctx);
      var routeParams = (ctx && ctx.routeParams) || {};
      pageState.lastActiveServerId = state.activeServerId || '';
      pageState.lastServersSig = computeServersSig(state);
      pageState.workspaceTab = routeParams.focusUpload ? 'deploy' : 'runtime';
      ensureDraft(state, routeParams);

      renderPageSkeleton(container);
      syncWorkspaceTabDOM(container, ctx);
      syncIdentityInputs(container);
      renderKpiSlot(container, state);
      renderUploadPanels(container, ctx);
      renderPipelineSlot(container, state);
      renderRuntimeMatrix(container, state, ctx);

      var detachEvents = bindMainEvents(container, ctx);

      function onPointerDown() {
        pageState.isPointerDown = true;
      }
      function onPointerUp() {
        if (!pageState.isPointerDown) return;
        pageState.isPointerDown = false;
        if (pageState.pendingSilentRefresh) {
          pageState.pendingSilentRefresh = false;
          window.setTimeout(function () {
            if (!pageState.mountedContainer || pageState.isPointerDown) return;
            var latestState = getStateSafe(ctx);
            if (canBackgroundRefreshMatrix(pageState.mountedContainer)) {
              renderRuntimeMatrix(pageState.mountedContainer, latestState, ctx);
            }
            if (pageState.activeDrawer && canBackgroundRefreshDrawer(pageState.activeDrawer)) {
              if (pageState.activeDrawer.tab === 'overview' || pageState.activeDrawer.tab === 'logs') {
                renderDrawerTabBody(ctx);
              }
            }
          }, 0);
        }
      }
      document.addEventListener('pointerdown', onPointerDown, true);
      window.addEventListener('pointerup', onPointerUp, true);
      window.addEventListener('pointercancel', onPointerUp, true);
      window.addEventListener('blur', onPointerUp);

      // Immediate silent telemetry sync on mount + 5s auto-refresh polling when tab is visible
      if (state.settings && state.settings.connectionMode === 'live') {
        triggerSyncRemote(ctx, true);
      }
      var initRuntimeSrv = resolveRuntimeTargetServer(state);
      if (initRuntimeSrv && ctx && ctx.adapter && typeof ctx.adapter.getGatewayGroups === 'function') {
        fetchGatewayGroupsCompat(ctx, initRuntimeSrv).then(function () {
          if (pageState.mountedContainer === container) {
            renderSuperGatewaySlot(container, getStateSafe(ctx), ctx);
          }
        }).catch(function () {});
      }
      if (pageState.autoRefreshTimer) {
        window.clearInterval(pageState.autoRefreshTimer);
      }
      pageState.autoRefreshTimer = window.setInterval(function () {
        if (!pageState.autoRefresh || !pageState.mountedContainer) return;
        if (typeof document.visibilityState === 'string' && document.visibilityState === 'hidden') return;
        triggerSyncRemote(ctx, true);
      }, (pageState.autoRefreshSec || 5) * 1000);

      function onVisibilityChange() {
        if (document.visibilityState === 'visible' && pageState.autoRefresh && pageState.mountedContainer) {
          triggerSyncRemote(ctx, true);
        }
      }
      document.addEventListener('visibilitychange', onVisibilityChange);

      // Handle navigation route params smoothly after DOM paint
      if (routeParams.focusUpload || routeParams.inspectMcpId || routeParams.openMigration) {
        window.requestAnimationFrame(function () {
          if (routeParams.openMigration) {
            switchWorkspaceTab('runtime', container, ctx, false);
            var initMigTab = String(routeParams.openMigration).toLowerCase() === 'import' ? 'import' : 'export';
            openMigrationModal(ctx, initMigTab, routeParams.serverId || '');
          } else if (routeParams.focusUpload) {
            switchWorkspaceTab('deploy', container, ctx, true);
          } else if (routeParams.inspectMcpId) {
            switchWorkspaceTab('runtime', container, ctx, false);
            if (findMcp(getStateSafe(ctx), routeParams.inspectMcpId)) {
              openMcpDrawer(ctx, routeParams.inspectMcpId, routeParams.drawerTab || 'inspector');
            }
          }
        });
      }

      return function cleanup() {
        detachEvents();
        document.removeEventListener('pointerdown', onPointerDown, true);
        window.removeEventListener('pointerup', onPointerUp, true);
        window.removeEventListener('pointercancel', onPointerUp, true);
        window.removeEventListener('blur', onPointerUp);
        document.removeEventListener('visibilitychange', onVisibilityChange);
        if (pageState.autoRefreshTimer) {
          window.clearInterval(pageState.autoRefreshTimer);
          pageState.autoRefreshTimer = null;
        }
        if (pageState.sshPollTimer) {
          window.clearTimeout(pageState.sshPollTimer);
          pageState.sshPollTimer = null;
        }
        if (pageState.draft && pageState.draft.sshUploading) {
          pageState.draft.sshUploading = false;
        }
        pageState.isPointerDown = false;
        pageState.pendingSilentRefresh = false;
        if (pageState.mountedContainer === container) {
          pageState.mountedContainer = null;
          pageState.mountedCtx = null;
        }
        pageState.activeDrawer = null;
      };
    },

    onStateChange: function (rawState, container, ctx) {
      if (!container || pageState.mountedContainer !== container) return;
      var state = getStateSafe(ctx);
      var draft = ensureDraft(state);
      if (state.activeServerId && state.activeServerId !== pageState.lastActiveServerId) {
        pageState.lastActiveServerId = state.activeServerId;
        if (draft.selectedServerIds.length <= 1) {
          draft.selectedServerIds = [state.activeServerId];
        }
      }

      var nextServersSig = computeServersSig(state);
      var serversChanged = nextServersSig !== pageState.lastServersSig;
      pageState.lastServersSig = nextServersSig;

      // Incrementally refresh reactive slots ONLY (never recreating active form inputs!)
      renderWorkspaceStatus(container, state);
      renderKpiSlot(container, state);

      if (pageState.workspaceTab === 'deploy' || serversChanged) {
        renderUploadServers(container, state);
        renderGatewayPreview(container, state, ctx);
        renderPreflightAndCta(container, state);
        renderPipelineSlot(container, state);
      }

      if (canBackgroundRefreshMatrix(container)) {
        renderRuntimeMatrix(container, state, ctx);
      }

      // Keep slide-over drawer live if open (guarded against active pointer-down, text selection, or input focus)
      if (pageState.activeDrawer && pageState.activeDrawer.bodyEl && document.body.contains(pageState.activeDrawer.bodyEl)) {
        var ds = pageState.activeDrawer;
        if (ds.tab === 'overview') {
          if (canBackgroundRefreshDrawer(ds)) {
            renderDrawerTabBody(ctx);
          }
        } else if (ds.tab === 'logs') {
          var liveMcp = findMcp(state, ds.mcpId);
          if (liveMcp && Array.isArray(liveMcp.logs)) {
            var seen = {};
            var merged = [];
            ds.logs.concat(liveMcp.logs).forEach(function (entry) {
              var k = (entry.ts || '') + '|' + (entry.level || '') + '|' + (entry.message || '');
              if (!seen[k]) {
                seen[k] = true;
                merged.push(entry);
              }
            });
            if (merged.length !== ds.logs.length) {
              ds.logs = merged;
              if (canBackgroundRefreshDrawer(ds)) {
                renderDrawerTabBody(ctx);
              }
            }
          }
        }
      }
    }
  });
})();
