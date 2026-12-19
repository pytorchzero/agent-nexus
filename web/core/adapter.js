(function (global) {
  'use strict';

  global.MCPRelay = global.MCPRelay || {};

  function getStore() {
    return global.MCPRelay.store;
  }

  function isLiveMode() {
    var st = getStore();
    var settings = st ? st.getState().settings : null;
    return Boolean(settings && settings.connectionMode === 'live');
  }

  function sleep(ms) {
    return new Promise(function (resolve) {
      global.setTimeout(resolve, ms);
    });
  }

  function nowTimeLabel() {
    var d = new Date();
    return (
      String(d.getHours()).padStart(2, '0') + ':' +
      String(d.getMinutes()).padStart(2, '0') + ':' +
      String(d.getSeconds()).padStart(2, '0')
    );
  }

  function sanitizeSlug(value) {
    var s = String(value || 'mcp-service')
      .toLowerCase()
      .replace(/-mcp$/, '')
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return s || 'mcp-service';
  }

  function shellQuote(value) {
    return "'" + String(value == null ? '' : value).replace(/'/g, "'\\''") + "'";
  }

  function resolveServer(serverOrId) {
    if (!serverOrId) return null;
    if (typeof serverOrId === 'string') {
      var st = getStore();
      return st ? st.getServerById(serverOrId) : null;
    }
    return serverOrId;
  }

  function isHttpOrigin() {
    return Boolean(global.location && /^https?:$/i.test(global.location.protocol));
  }

  function isSelfHostServer(srv) {
    var resolved = resolveServer(srv);
    return Boolean(resolved && (resolved.isSelfHost || resolved.id === 'srv-self-host'));
  }

  function getServerGatewayBaseUrl(server) {
    var srv = resolveServer(server);
    if (!srv) return '';
    if (isSelfHostServer(srv) && isHttpOrigin()) {
      return global.location.origin;
    }
    var proto = srv.gatewayProtocol === 'http' ? 'http' : 'https';
    var host = String(srv.host || '')
      .trim()
      .replace(/^https?:\/\//i, '')
      .replace(/\/+$/, '');
    var port = Number(srv.gatewayPort) || 8443;
    if (!host) return '';
    return proto + '://' + host + ':' + port;
  }

  function getMcpExposedUrl(server, slug) {
    var srv = resolveServer(server);
    if (!srv) return '';
    if (isSelfHostServer(srv)) {
      return (
        (
          (global.MCPRelay && global.MCPRelay.gatewayInfo && global.MCPRelay.gatewayInfo.publicUrl) ||
          (isHttpOrigin() ? global.location.origin : '') ||
          'http://127.0.0.1:8443'
        ).replace(/\/+$/, '') +
        '/mcp/' +
        sanitizeSlug(slug)
      );
    }
    var base = getServerGatewayBaseUrl(srv);
    if (!base) return '';
    return base + '/mcp/' + sanitizeSlug(slug);
  }

  function computeExposedProtocol(transport, bridgeMode) {
    if (transport === 'stdio') {
      return bridgeMode === 'auto-sse' ? 'stdio->SSE' : 'stdio->HTTP';
    }
    if (transport === 'sse') return 'SSE';
    return 'Streamable HTTP';
  }

  function parseCustomHeaders(raw) {
    var headers = {};
    if (!raw || typeof raw !== 'string') return headers;
    var forbidden = { host: 1, origin: 1, 'content-length': 1, connection: 1, 'user-agent': 1 };
    raw.split(/\r?\n/).forEach(function (line) {
      var idx = line.indexOf(':');
      if (idx <= 0) return;
      var key = line.slice(0, idx).trim();
      var val = line.slice(idx + 1).trim();
      if (key && val && !forbidden[key.toLowerCase()]) {
        headers[key] = val;
      }
    });
    return headers;
  }

  function validateServerConfig(server) {
    if (!server) {
      return { ok: false, field: 'server', message: '未选择目标服务器节点' };
    }
    if (isSelfHostServer(server) && isHttpOrigin()) {
      return { ok: true };
    }
    var host = String(server.host || '').trim();
    if (!host) {
      return { ok: false, field: 'host', message: '主机 IP 或域名不能为空' };
    }
    if (/\s/.test(host)) {
      return { ok: false, field: 'host', message: '主机地址包含非法空白字符: ' + host };
    }
    var gwPort = Number(server.gatewayPort);
    if (!isFinite(gwPort) || gwPort < 1 || gwPort > 65535) {
      return { ok: false, field: 'gatewayPort', message: '网关端口必须在 1–65535 之间' };
    }
    if (server.sshPort !== undefined && server.sshPort !== '') {
      var sshPort = Number(server.sshPort);
      if (!isFinite(sshPort) || sshPort < 1 || sshPort > 65535) {
        return { ok: false, field: 'sshPort', message: 'SSH 端口必须在 1–65535 之间' };
      }
    }
    if (!String(server.token || '').trim()) {
      return { ok: false, field: 'token', message: 'Gateway Bearer Token 未配置' };
    }
    return { ok: true };
  }

  function logConsole(level, serverName, source, message, category) {
    var st = getStore();
    if (!st) return;
    st.appendConsoleLog({
      level: level || 'INFO',
      server: serverName || 'workbench',
      source: source || 'adapter',
      message: message,
      category: category || 'logs'
    });
  }

  /* ---- Live HTTP Fetch Helper ---- */

  function liveFetch(server, path, options) {
    var srv = resolveServer(server);
    var selfHosted = isSelfHostServer(srv);
    var base = getServerGatewayBaseUrl(srv);
    if (!base && !(selfHosted && isHttpOrigin())) {
      return Promise.reject(new Error('服务器网关地址未配置完整'));
    }

    var opts = options || {};
    var st = getStore();
    var settings = st ? st.getState().settings : {};
    var timeoutMs = opts.timeoutMs || Number(srv && srv.connectTimeoutMs) || Number(settings.requestTimeoutMs) || 10000;
    var cleanPath = String(path || '');
    if (cleanPath && cleanPath.charAt(0) !== '/') cleanPath = '/' + cleanPath;
    var url = (selfHosted && isHttpOrigin()) ? (global.location.origin + cleanPath) : (base + cleanPath);

    var headers = Object.assign(
      { Accept: 'application/json' },
      parseCustomHeaders(srv && srv.customHeaders),
      opts.headers || {}
    );
    var authToken = '';
    if (selfHosted) {
      authToken =
        (global.MCPRelay && global.MCPRelay.auth && typeof global.MCPRelay.auth.getSessionToken === 'function' && global.MCPRelay.auth.getSessionToken()) ||
        (srv && srv.token) ||
        (global.MCPRelay && global.MCPRelay.gatewayInfo && global.MCPRelay.gatewayInfo.gatewayToken) ||
        '';
    } else if (srv && srv.token) {
      authToken = srv.token;
    }
    if (authToken) {
      headers['Authorization'] = 'Bearer ' + authToken;
      headers['X-MCP-Relay-Token'] = authToken;
    }
    if (opts.body !== undefined && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = null;
    if (controller) {
      timer = global.setTimeout(function () {
        controller.abort();
      }, timeoutMs);
    }

    var fetchOpts = {
      method: opts.method || 'GET',
      headers: headers,
      mode: 'cors',
      signal: controller ? controller.signal : undefined
    };
    if (opts.body !== undefined) {
      fetchOpts.body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
    }

    var t0 = Date.now();
    return global.fetch(url, fetchOpts).then(
      function (res) {
        if (timer) global.clearTimeout(timer);
        var elapsed = Math.max(1, Date.now() - t0);
        return res.text().then(function (rawText) {
          var data = null;
          if (rawText) {
            try {
              data = JSON.parse(rawText);
            } catch (e) {
              data = { raw: rawText };
            }
          }
          if (!res.ok) {
            var errMsg = (data && (data.error || data.message)) || ('HTTP ' + res.status + ' ' + res.statusText);
            var err = new Error(errMsg);
            err.status = res.status;
            err.data = data;
            err.elapsed = elapsed;
            throw err;
          }
          return { data: data || {}, status: res.status, elapsed: elapsed };
        });
      },
      function (err) {
        if (timer) global.clearTimeout(timer);
        if (err && err.name === 'AbortError') {
          var timeoutErr = new Error('连接超时 (' + timeoutMs + 'ms): ' + url);
          timeoutErr.code = 'ETIMEDOUT';
          throw timeoutErr;
        }
        var netErr = new Error('无法访问远端 Agent (' + url + ')，请确认服务已启动、防火墙放行端口且启用 CORS');
        netErr.code = 'ENETWORK';
        netErr.cause = err;
        throw netErr;
      }
    );
  }

  function normalizeLiveMcp(server, raw, existing) {
    var slug = sanitizeSlug(raw.slug || raw.name || raw.id);
    var tools = Array.isArray(raw.tools) ? raw.tools : (existing && existing.tools) || [];
    var resources = Array.isArray(raw.resources) ? raw.resources : (existing && existing.resources) || [];
    var prompts = Array.isArray(raw.prompts) ? raw.prompts : (existing && existing.prompts) || [];
    var transport = raw.transport || (existing && existing.transport) || 'stdio';
    var bridgeMode = raw.bridgeMode || (existing && existing.bridgeMode) || 'auto-http';
    var localId = (existing && existing.id) || ('live-' + server.id + '-' + sanitizeSlug(raw.id || slug));

    var envObj = {};
    if (raw.env && typeof raw.env === 'object') {
      envObj = raw.env;
    } else if (existing && existing.env) {
      envObj = existing.env;
    } else if (Array.isArray(raw.envKeys)) {
      raw.envKeys.forEach(function (k) { envObj[k] = '****'; });
    }

    return {
      id: localId,
      remoteId: raw.id || slug,
      deployDir: raw.deployDir || (existing && existing.deployDir) || '',
      slug: slug,
      name: raw.name || raw.id || slug,
      version: raw.version || (existing && existing.version) || '1.0.0',
      description: raw.description || (existing && existing.description) || '',
      serverId: server.id,
      status: raw.status || 'running',
      sourceType: raw.sourceType || (existing && existing.sourceType) || 'files',
      sourceLabel: raw.sourceLabel || raw.deployDir || (existing && existing.sourceLabel) || slug,
      transport: transport,
      bridgeMode: bridgeMode,
      exposedProtocol: raw.exposedProtocol || computeExposedProtocol(transport, bridgeMode),
      endpointUrl: isSelfHostServer(server) ? getMcpExposedUrl(server, slug) : (raw.endpointUrl || getMcpExposedUrl(server, slug)),
      command: raw.command || (existing && existing.command) || 'node',
      args: Array.isArray(raw.args) ? raw.args : ((existing && existing.args) || []),
      env: envObj,
      processManager: raw.processManager || server.processManager || 'agent-supervisor',
      autoRestart: raw.autoRestart !== undefined ? Boolean(raw.autoRestart) : true,
      pid: raw.pid !== undefined ? raw.pid : null,
      toolsCount: raw.toolsCount !== undefined ? raw.toolsCount : tools.length,
      resourcesCount: raw.resourcesCount !== undefined ? raw.resourcesCount : resources.length,
      promptsCount: raw.promptsCount !== undefined ? raw.promptsCount : prompts.length,
      tools: tools,
      resources: resources,
      prompts: prompts,
      cpuPct: raw.cpuPct !== undefined ? Number(raw.cpuPct) : 0,
      memoryMb: raw.memoryMb !== undefined ? Number(raw.memoryMb) : 0,
      uptimeSec: raw.uptimeSec !== undefined ? Number(raw.uptimeSec) : 0,
      requests24h: raw.requests24h !== undefined ? Number(raw.requests24h) : 0,
      totalToolCalls: raw.totalToolCalls !== undefined ? Number(raw.totalToolCalls) : ((existing && existing.totalToolCalls) || 0),
      lastCallAt: raw.lastCallAt !== undefined ? raw.lastCallAt : ((existing && existing.lastCallAt) || null),
      lastToolName: raw.lastToolName !== undefined ? String(raw.lastToolName || '') : ((existing && existing.lastToolName) || ''),
      lastCallLatencyMs: raw.lastCallLatencyMs !== undefined ? Number(raw.lastCallLatencyMs) : ((existing && existing.lastCallLatencyMs) || 0),
      lastCallStatus: raw.lastCallStatus !== undefined ? String(raw.lastCallStatus || 'ok') : ((existing && existing.lastCallStatus) || 'ok'),
      p95LatencyMs: raw.p95LatencyMs !== undefined ? Number(raw.p95LatencyMs) : 0,
      sparkline: Array.isArray(raw.sparkline) && raw.sparkline.length
        ? raw.sparkline
        : ((existing && existing.sparkline) || [18, 22, 20, 24, 21, 25, 23, 20, 22, 24, 21, raw.p95LatencyMs || 22]),
      deployedAt: raw.deployedAt || (existing && existing.deployedAt) || new Date().toISOString(),
      lastError: raw.lastError !== undefined ? raw.lastError : null,
      logs: Array.isArray(raw.logs) ? raw.logs : ((existing && existing.logs) || [])
    };
  }

  function findStoredMcp(mcpId) {
    var st = getStore();
    if (!st) return null;
    return st.getMcpById(mcpId);
  }

  function getRemoteMcpId(mcpId) {
    var mcp = findStoredMcp(mcpId);
    if (!mcp) return mcpId;
    return mcp.remoteId || mcp.slug || mcp.id;
  }

  /* ---- Mock Generators for Deploy & Tool Calls ---- */

  function generateDiscoveredCapabilities(payload) {
    var nameLower = String((payload && (payload.name || payload.slug)) || 'custom').toLowerCase();
    var slug = sanitizeSlug(payload && (payload.slug || payload.name));

    if (nameLower.indexOf('redis') >= 0 || nameLower.indexOf('cache') >= 0) {
      return {
        tools: [
          { name: 'redis_get', description: '读取指定 Key 的缓存值', inputSchema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] } },
          { name: 'redis_scan', description: '按前缀模式扫描键空间', inputSchema: { type: 'object', properties: { pattern: { type: 'string', default: '*' }, count: { type: 'number', default: 50 } } } },
          { name: 'redis_info', description: '查看 Redis 内存与命中率指标', inputSchema: { type: 'object', properties: { section: { type: 'string', default: 'memory' } } } }
        ],
        resources: [{ uri: 'redis://cluster/stats', name: 'Redis Keyspace Metrics' }],
        prompts: [{ name: 'analyze_hot_keys', description: '排查高 QPS 热键与过期策略' }]
      };
    }

    if (nameLower.indexOf('docker') >= 0 || nameLower.indexOf('k8s') >= 0 || nameLower.indexOf('kube') >= 0) {
      return {
        tools: [
          { name: 'list_containers', description: '列出运行中的容器与健康状态', inputSchema: { type: 'object', properties: { all: { type: 'boolean', default: false } } } },
          { name: 'inspect_logs', description: '拉取容器最近标准输出日志', inputSchema: { type: 'object', properties: { container: { type: 'string' }, tail: { type: 'number', default: 100 } }, required: ['container'] } },
          { name: 'container_stats', description: '采样容器 CPU / 内存占用', inputSchema: { type: 'object', properties: { container: { type: 'string' } }, required: ['container'] } }
        ],
        resources: [{ uri: 'docker://engine/info', name: 'Container Runtime Overview' }],
        prompts: [{ name: 'triage_crashloop', description: '分析容器重启日志并给出排障建议' }]
      };
    }

    return {
      tools: [
        {
          name: slug.replace(/-/g, '_') + '_status',
          description: '返回 ' + (payload.name || slug) + ' 运行态健康信息与版本',
          inputSchema: { type: 'object', properties: { verbose: { type: 'boolean', default: true } } }
        },
        {
          name: slug.replace(/-/g, '_') + '_query',
          description: '向 ' + (payload.name || slug) + ' 提交结构化检索或执行参数',
          inputSchema: {
            type: 'object',
            properties: {
              input: { type: 'string', description: '输入参数或表达式' },
              limit: { type: 'number', default: 10 }
            },
            required: ['input']
          }
        },
        {
          name: slug.replace(/-/g, '_') + '_validate',
          description: '校验输入配置或任务负载是否合法',
          inputSchema: {
            type: 'object',
            properties: { payload: { type: 'string', description: '待校验 JSON 或文本' } },
            required: ['payload']
          }
        }
      ],
      resources: [
        { uri: 'mcp://' + slug + '/manifest', name: (payload.name || slug) + ' Manifest' }
      ],
      prompts: [
        { name: 'quick_start_' + slug.replace(/-/g, '_'), description: '引导客户端调用 ' + (payload.name || slug) + ' 的常用工具链' }
      ]
    };
  }

  function synthesizeMockToolResult(server, mcp, toolName, argsObj) {
    var args = argsObj && typeof argsObj === 'object' ? argsObj : {};
    var nowIso = new Date().toISOString();

    if (toolName === 'read_file') {
      var targetPath = args.path || '/data/workspace/package.json';
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            path: targetPath,
            encoding: args.encoding || 'utf8',
            bytes: 412,
            preview: '{\n  "name": "mcp-relay-workspace",\n  "version": "1.4.2",\n  "type": "module",\n  "scripts": { "start": "node dist/index.js" }\n}'
          }, null, 2)
        }],
        isError: false,
        _meta: { server: server.name, mcp: mcp.name, executedAt: nowIso }
      };
    }

    if (toolName === 'list_directory' || toolName === 'directory_tree') {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            path: args.path || '/data/workspace',
            entries: [
              { name: 'package.json', type: 'file', size: 1248 },
              { name: 'README.md', type: 'file', size: 4820 },
              { name: 'src/', type: 'dir', children: 14 },
              { name: 'dist/', type: 'dir', children: 6 }
            ]
          }, null, 2)
        }],
        isError: false,
        _meta: { server: server.name, mcp: mcp.name, executedAt: nowIso }
      };
    }

    if (toolName === 'query_readonly') {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            sql: args.sql || 'SELECT id, service, status, p95_ms FROM deployments LIMIT 3',
            rowCount: 3,
            rows: [
              { id: 1041, service: 'filesystem-mcp', status: 'running', p95_ms: 28 },
              { id: 1042, service: 'postgres-mcp', status: 'running', p95_ms: 36 },
              { id: 1043, service: 'github-mcp', status: 'running', p95_ms: 62 }
            ]
          }, null, 2)
        }],
        isError: false,
        _meta: { server: server.name, mcp: mcp.name, executedAt: nowIso }
      };
    }

    if (toolName === 'list_pull_requests') {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            repo: (args.owner || 'org') + '/' + (args.repo || 'mcp-relay'),
            state: args.state || 'open',
            pullRequests: [
              { number: 148, title: 'feat(bridge): support Streamable HTTP session resume', author: 'dev-ops', checks: 'passing' },
              { number: 145, title: 'fix(agent): clean up orphan stdio child process on SIGTERM', author: 'infra-bot', checks: 'passing' }
            ]
          }, null, 2)
        }],
        isError: false,
        _meta: { server: server.name, mcp: mcp.name, executedAt: nowIso }
      };
    }

    if (toolName === 'fetch_url' || toolName === 'fetch_markdown') {
      return {
        content: [{
          type: 'text',
          text: '# Fetched Document\n\n- **Source**: ' + (args.url || 'https://modelcontextprotocol.io/specification') + '\n- **Status**: 200 OK\n- **Content-Length**: 14.2 KB\n\n> Model Context Protocol (MCP) standardizes how LLM clients connect to external tools, resources, and prompts over stdio, Streamable HTTP, and SSE.'
        }],
        isError: false,
        _meta: { server: server.name, mcp: mcp.name, executedAt: nowIso }
      };
    }

    if (toolName === 'brave_web_search') {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            query: args.query || 'Model Context Protocol Streamable HTTP',
            results: [
              { title: 'MCP Specification — Streamable HTTP Transport', url: 'https://modelcontextprotocol.io/docs/concepts/transports', snippet: 'Streamable HTTP replaces legacy SSE-only endpoints with unified POST/GET JSON-RPC streaming.' },
              { title: 'Deploying Remote MCP Servers on Linux', url: 'https://github.com/modelcontextprotocol/servers', snippet: 'Reference implementations for filesystem, postgres, github, and fetch servers.' }
            ]
          }, null, 2)
        }],
        isError: false,
        _meta: { server: server.name, mcp: mcp.name, executedAt: nowIso }
      };
    }

    return {
      content: [{
        type: 'text',
        text: JSON.stringify({
          ok: true,
          tool: toolName,
          mcp: mcp.name,
          server: server.name,
          endpoint: mcp.endpointUrl,
          echoArguments: args,
          timestamp: nowIso
        }, null, 2)
      }],
      isError: false,
      _meta: { server: server.name, mcp: mcp.name, executedAt: nowIso }
    };
  }

  /* ---- Core Adapter Methods ---- */

  var adapter = {
    isSelfHostServer: isSelfHostServer,
    getServerGatewayBaseUrl: getServerGatewayBaseUrl,
    getMcpExposedUrl: getMcpExposedUrl,

    testServerConnection: function (serverInput, onStep) {
      var server = resolveServer(serverInput);
      var st = getStore();
      var notifyStep = function (step) {
        if (typeof onStep === 'function') {
          try { onStep(step); } catch (e) {}
        }
      };

      var validation = validateServerConfig(server);
      if (!validation.ok) {
        var failedChecks = [
          {
            id: validation.field === 'token' ? 'auth' : 'tcp',
            label: validation.field === 'token' ? 'Bearer Token 鉴权' : '配置参数校验',
            status: 'fail',
            latencyMs: 0,
            detail: validation.message
          }
        ];
        notifyStep(failedChecks[0]);
        if (server && st && server.id) {
          st.updateServer(server.id, {
            lastCheckedAt: new Date().toISOString(),
            lastDiagnostics: failedChecks
          });
        }
        logConsole('ERROR', (server && server.name) || 'unknown', 'diagnostics', validation.message, 'diagnostics');
        return Promise.resolve({
          ok: false,
          rttMs: null,
          checks: failedChecks,
          agentState: (server && server.agentState) || 'offline',
          runtimes: (server && server.runtimes) || {},
          error: validation.message
        });
      }

      if (isLiveMode()) {
        return runLiveDiagnostics(server, notifyStep);
      }
      return runMockDiagnostics(server, notifyStep);
    },

    bootstrapServer: function (serverInput, method, onStep) {
      var server = resolveServer(serverInput);
      var bootMethod = method || (server && server.bootstrapMethod) || 'systemd';
      var notifyStep = function (step) {
        if (typeof onStep === 'function') {
          try { onStep(step); } catch (e) {}
        }
      };

      var validation = validateServerConfig(server);
      if (!validation.ok) {
        logConsole('ERROR', (server && server.name) || 'unknown', 'bootstrap', validation.message, 'logs');
        return Promise.reject(new Error(validation.message));
      }

      if (isLiveMode()) {
        return runLiveBootstrap(server, bootMethod, notifyStep);
      }
      return runMockBootstrap(server, bootMethod, notifyStep);
    },

    syncServerMcps: function (serverInput, opts) {
      var server = resolveServer(serverInput);
      var st = getStore();
      var silent = Boolean(opts && opts.silent);
      if (!server) return Promise.resolve({ ok: false, instances: [] });

      if (!isLiveMode()) {
        var localList = st ? st.getState().mcps.filter(function (m) { return m.serverId === server.id; }) : [];
        return sleep(180).then(function () {
          return { ok: true, instances: localList };
        });
      }

      return liveFetch(server, '/api/mcps', { method: 'GET' }).then(function (res) {
        var rawInstances = Array.isArray(res.data && res.data.instances) ? res.data.instances : [];
        var currentMcps = st ? st.getState().mcps : [];
        var synced = rawInstances.map(function (raw) {
          var normSlug = sanitizeSlug(raw.slug || raw.name || raw.id);
          var expectedLocalId = 'live-' + server.id + '-' + sanitizeSlug(raw.id || normSlug);
          var existing = currentMcps.find(function (m) {
            return m.serverId === server.id && (
              m.id === expectedLocalId ||
              (raw.id && m.remoteId === raw.id) ||
              m.slug === normSlug ||
              (raw.slug && m.slug === raw.slug) ||
              (raw.id && m.id === raw.id)
            );
          });
          return normalizeLiveMcp(server, raw, existing);
        });

        var batchRes = { changed: false, structuralChange: false, instances: synced };
        if (st && typeof st.syncServerMcpsBatch === 'function') {
          batchRes = st.syncServerMcpsBatch(server.id, synced, { silent: silent });
        }

        if (!silent || batchRes.structuralChange) {
          logConsole('INFO', server.name, 'sync', '已从远端 Agent 同步 ' + synced.length + ' 个 MCP 实例', 'logs');
        }
        return { ok: true, instances: batchRes.instances || synced, changed: batchRes.changed };
      });
    },

    deployMcp: function (serverInput, payload, onStep) {
      var server = resolveServer(serverInput);
      var st = getStore();
      var notifyStep = function (step) {
        if (typeof onStep === 'function') {
          try { onStep(step); } catch (e) {}
        }
      };

      if (!server) {
        return Promise.reject(new Error('请先选择有效的目标服务器节点'));
      }
      if (!payload || !String(payload.name || '').trim()) {
        return Promise.reject(new Error('MCP 服务名称不能为空'));
      }

      var cleanName = String(payload.name).trim();
      var slug = sanitizeSlug(payload.slug || cleanName);
      var transport = payload.transport || (st ? st.getState().settings.defaultTransport : 'stdio');
      var bridgeMode = payload.bridgeMode || (st ? st.getState().settings.defaultBridgeMode : 'auto-http');
      var txId = 'tx-' + Date.now() + '-' + Math.random().toString(16).slice(2, 6);
      var sourceLabel = payload.sourceLabel || payload.archiveName || cleanName;

      if (isLiveMode()) {
        return runLiveDeploy(server, payload, { cleanName: cleanName, slug: slug, transport: transport, bridgeMode: bridgeMode, txId: txId, sourceLabel: sourceLabel }, notifyStep);
      }
      return runMockDeploy(server, payload, { cleanName: cleanName, slug: slug, transport: transport, bridgeMode: bridgeMode, txId: txId, sourceLabel: sourceLabel }, notifyStep);
    },

    controlMcp: function (serverInput, mcpId, action) {
      var server = resolveServer(serverInput);
      var st = getStore();
      var mcp = findStoredMcp(mcpId);
      if (!server && mcp && st) {
        server = st.getServerById(mcp.serverId);
      }

      if (!isLiveMode()) {
        return sleep(260).then(function () {
          if (!mcp) {
            return { ok: false, error: '未找到目标 MCP 实例' };
          }
          var srvName = (server && server.name) || 'local';
          if (action === 'delete') {
            st.deleteMcp(mcp.id);
            logConsole('WARN', srvName, 'lifecycle', '已卸载并移除 MCP 实例 ' + mcp.name, 'logs');
            return { ok: true, deletedId: mcp.id };
          }
          if (action === 'stop') {
            var stopped = st.updateMcp(mcp.id, {
              status: 'stopped',
              pid: null,
              cpuPct: 0,
              memoryMb: 0,
              uptimeSec: 0,
              p95LatencyMs: 0
            });
            st.appendMcpLog(mcp.id, { level: 'INFO', source: 'supervisor', message: 'Process stopped gracefully (SIGTERM, exit 0)' });
            logConsole('INFO', srvName, 'lifecycle', '已停止 ' + mcp.name, 'logs');
            return { ok: true, instance: stopped };
          }
          if (action === 'start' || action === 'restart') {
            var newPid = 12000 + Math.floor(Math.random() * 38000);
            var running = st.updateMcp(mcp.id, {
              status: 'running',
              pid: newPid,
              cpuPct: Number((2.2 + Math.random() * 6.5).toFixed(1)),
              memoryMb: 42 + Math.floor(Math.random() * 58),
              uptimeSec: 2,
              p95LatencyMs: 22 + Math.floor(Math.random() * 24),
              lastError: null
            });
            st.appendMcpLog(mcp.id, {
              level: 'INFO',
              source: 'supervisor',
              message: (action === 'restart' ? 'Restarted ' : 'Started ') + mcp.name + ' (PID ' + newPid + ') · bridge ready at ' + running.endpointUrl
            });
            logConsole('SUCCESS', srvName, 'lifecycle', (action === 'restart' ? '重启成功: ' : '启动成功: ') + mcp.name + ' (PID ' + newPid + ')', 'logs');
            return { ok: true, instance: running };
          }
          return { ok: false, error: '不支持的操作: ' + action };
        });
      }

      if (!server) {
        return Promise.reject(new Error('无法确定 MCP 所属服务器'));
      }
      var remoteId = encodeURIComponent(getRemoteMcpId(mcpId));
      if (action === 'delete') {
        return liveFetch(server, '/api/mcps/' + remoteId, { method: 'DELETE' }).then(function () {
          if (st && mcp) st.deleteMcp(mcp.id);
          logConsole('WARN', server.name, 'lifecycle', '已从远端删除 MCP: ' + ((mcp && mcp.name) || mcpId), 'logs');
          return { ok: true, deletedId: mcpId };
        });
      }
      return liveFetch(server, '/api/mcps/' + remoteId + '/' + action, { method: 'POST' }).then(function (res) {
        var inst = res.data && res.data.instance ? normalizeLiveMcp(server, res.data.instance, mcp) : null;
        if (inst && st && mcp) {
          st.updateMcp(mcp.id, inst);
        }
        logConsole('SUCCESS', server.name, 'lifecycle', '远端执行 ' + action + ' 成功: ' + ((mcp && mcp.name) || mcpId), 'logs');
        return { ok: true, instance: inst || (mcp && st.getMcpById(mcp.id)) };
      });
    },

    fetchMcpLogs: function (serverInput, mcpId, opts) {
      var server = resolveServer(serverInput);
      var st = getStore();
      var mcp = findStoredMcp(mcpId);
      var silent = Boolean(opts && opts.silent);
      if (!server && mcp && st) {
        server = st.getServerById(mcp.serverId);
      }

      if (!isLiveMode()) {
        return sleep(140).then(function () {
          if (!mcp) return [];
          var logs = Array.isArray(mcp.logs) ? mcp.logs.slice() : [];
          if (mcp.status === 'running') {
            var hb = {
              ts: nowTimeLabel(),
              level: 'INFO',
              source: 'bridge',
              message: 'Health probe OK · endpoint ' + mcp.endpointUrl + ' (P95 ' + (mcp.p95LatencyMs || 28) + 'ms)'
            };
            if (st) {
              var prevSkipMock = global.__mcpRelaySkipNextCloudAutoPush;
              try {
                if (silent) global.__mcpRelaySkipNextCloudAutoPush = true;
                st.appendMcpLog(mcp.id, hb);
              } finally {
                global.__mcpRelaySkipNextCloudAutoPush = prevSkipMock;
              }
            }
            logs.push(hb);
          }
          return logs;
        });
      }

      if (!server) return Promise.resolve([]);
      var remoteId = encodeURIComponent(getRemoteMcpId(mcpId));
      return liveFetch(server, '/api/mcps/' + remoteId + '/logs?tail=200', { method: 'GET' }).then(function (res) {
        var logs = Array.isArray(res.data && res.data.logs) ? res.data.logs : [];
        if (st && mcp) {
          var prevSkip = global.__mcpRelaySkipNextCloudAutoPush;
          try {
            if (silent) global.__mcpRelaySkipNextCloudAutoPush = true;
            st.updateMcp(mcp.id, { logs: logs });
          } finally {
            global.__mcpRelaySkipNextCloudAutoPush = prevSkip;
          }
        }
        return logs;
      });
    },

    inspectMcp: function (serverInput, mcpId) {
      var server = resolveServer(serverInput);
      var st = getStore();
      var mcp = findStoredMcp(mcpId);
      if (!server && mcp && st) {
        server = st.getServerById(mcp.serverId);
      }

      if (!isLiveMode()) {
        return sleep(260).then(function () {
          if (!mcp) {
            return { ok: false, tools: [], resources: [], prompts: [], error: 'MCP 实例不存在' };
          }
          if (mcp.status === 'stopped') {
            return { ok: false, tools: mcp.tools || [], resources: mcp.resources || [], prompts: mcp.prompts || [], error: '服务当前处于停止状态，请先启动再执行实时探测' };
          }
          logConsole('INFO', (server && server.name) || 'local', 'inspector', 'MCP initialize & tools/list 完成: ' + mcp.name + ' (' + (mcp.tools || []).length + ' tools)', 'logs');
          return {
            ok: true,
            tools: mcp.tools || [],
            resources: mcp.resources || [],
            prompts: mcp.prompts || [],
            serverInfo: { name: mcp.name, version: mcp.version, protocolVersion: '2025-03-26' }
          };
        });
      }

      if (!server) {
        return Promise.reject(new Error('无法确定 MCP 所属服务器'));
      }
      var remoteId = encodeURIComponent(getRemoteMcpId(mcpId));
      return liveFetch(server, '/api/mcps/' + remoteId + '/inspect', { method: 'POST' }).then(function (res) {
        var data = res.data || {};
        var tools = Array.isArray(data.tools) ? data.tools : [];
        var resources = Array.isArray(data.resources) ? data.resources : [];
        var prompts = Array.isArray(data.prompts) ? data.prompts : [];
        if (st && mcp) {
          st.updateMcp(mcp.id, {
            tools: tools,
            resources: resources,
            prompts: prompts,
            toolsCount: tools.length,
            resourcesCount: resources.length,
            promptsCount: prompts.length
          });
        }
        logConsole('SUCCESS', server.name, 'inspector', '已实时刷新 ' + ((mcp && mcp.name) || mcpId) + ' 能力清单 (' + tools.length + ' tools)', 'logs');
        return {
          ok: true,
          tools: tools,
          resources: resources,
          prompts: prompts,
          serverInfo: data.serverInfo || null
        };
      });
    },

    callMcpTool: function (serverInput, mcpId, toolName, argsObj) {
      var server = resolveServer(serverInput);
      var st = getStore();
      var mcp = findStoredMcp(mcpId);
      if (!server && mcp && st) {
        server = st.getServerById(mcp.serverId);
      }

      if (!isLiveMode()) {
        var latencyMs = 22 + Math.floor(Math.random() * 64);
        return sleep(Math.min(480, 140 + latencyMs * 2)).then(function () {
          if (!mcp) {
            return { ok: false, latencyMs: 0, error: '未找到 MCP 实例' };
          }
          if (mcp.status === 'stopped') {
            return { ok: false, latencyMs: 0, error: 'MCP 服务未运行，请先启动服务' };
          }
          var result = synthesizeMockToolResult(server || { name: 'mock-node' }, mcp, toolName, argsObj);
          var nextSpark = (Array.isArray(mcp.sparkline) ? mcp.sparkline.slice(-11) : []).concat([latencyMs]);
          st.updateMcp(mcp.id, {
            requests24h: (Number(mcp.requests24h) || 0) + 1,
            p95LatencyMs: Math.round(((Number(mcp.p95LatencyMs) || latencyMs) * 0.7) + latencyMs * 0.3),
            sparkline: nextSpark
          });
          st.appendMcpLog(mcp.id, {
            level: 'INFO',
            source: 'rpc',
            message: 'tools/call ' + toolName + ' args=' + JSON.stringify(argsObj || {}) + ' -> 200 OK (' + latencyMs + 'ms)'
          });
          if (typeof st.appendAuditEvent === 'function') {
            st.appendAuditEvent({
              serverId: (server && server.id) || mcp.serverId || '',
              serverName: (server && server.name) || 'mock',
              type: 'tool_call',
              actor: 'workbench-playground',
              target: mcp.name + ' :: ' + toolName,
              status: 'ok',
              latencyMs: latencyMs,
              detail: '工具调用成功'
            });
          }
          logConsole('INFO', (server && server.name) || 'mock', 'rpc', mcp.name + ' :: ' + toolName + '() -> OK (' + latencyMs + 'ms)', 'logs');
          return { ok: true, latencyMs: latencyMs, result: result };
        });
      }

      if (!server) {
        return Promise.reject(new Error('无法确定 MCP 所属服务器'));
      }
      var remoteId = encodeURIComponent(getRemoteMcpId(mcpId));
      return liveFetch(server, '/api/mcps/' + remoteId + '/call', {
        method: 'POST',
        body: { toolName: toolName, arguments: argsObj || {} }
      }).then(function (res) {
        var data = res.data || {};
        var latencyMs = data.latencyMs !== undefined ? data.latencyMs : res.elapsed;
        if (st && mcp) {
          var nextSpark = (Array.isArray(mcp.sparkline) ? mcp.sparkline.slice(-11) : []).concat([latencyMs]);
          st.updateMcp(mcp.id, {
            requests24h: (Number(mcp.requests24h) || 0) + 1,
            sparkline: nextSpark
          });
        }
        logConsole('SUCCESS', server.name, 'rpc', ((mcp && mcp.name) || mcpId) + ' :: ' + toolName + '() -> ' + latencyMs + 'ms', 'logs');
        return { ok: true, latencyMs: latencyMs, result: data.result !== undefined ? data.result : data };
      });
    },

    generateBootstrapScript: function (serverInput, method) {
      var server = resolveServer(serverInput) || {};
      var bootMethod = method || server.bootstrapMethod || 'systemd';
      var name = server.name || 'linux-node';
      var host = server.host || '127.0.0.1';
      var port = Number(server.gatewayPort) || 8443;
      var proto = server.gatewayProtocol === 'http' ? 'http' : 'https';
      var token = server.token || 'mcpr_live_replace_with_token';
      var deployRoot = server.deployRoot || '/opt/mcp-relay';
      var corsOrigin = server.corsEnabled !== false ? '*' : 'null';
      var sshUser = server.sshUser || 'root';
      var sshPort = Number(server.sshPort) || 22;

      var rawBase = 'https://raw.githubusercontent.com/pytorchzero/mcp-relay-workbench/main/agent';

      if (bootMethod === 'docker') {
        return [
          '# MCP Relay Agent — Docker 一键部署 (' + name + ')',
          'mkdir -p ' + shellQuote(deployRoot + '/agent') + ' ' + shellQuote(deployRoot + '/instances'),
          'curl -fsSL ' + rawBase + '/server.mjs -o ' + shellQuote(deployRoot + '/agent/server.mjs'),
          'curl -fsSL ' + rawBase + '/stdio-bridge.mjs -o ' + shellQuote(deployRoot + '/agent/stdio-bridge.mjs'),
          'curl -fsSL ' + rawBase + '/package.json -o ' + shellQuote(deployRoot + '/agent/package.json'),
          'docker rm -f mcp-relay-agent 2>/dev/null || true',
          'docker run -d \\',
          '  --name mcp-relay-agent \\',
          '  --restart unless-stopped \\',
          '  -p ' + port + ':' + port + ' \\',
          '  -v ' + shellQuote(deployRoot) + ':' + shellQuote(deployRoot) + ' \\',
          '  -e MCP_RELAY_NODE_ID=' + shellQuote(name) + ' \\',
          '  -e MCP_RELAY_PORT=' + port + ' \\',
          '  -e MCP_RELAY_TOKEN=' + shellQuote(token) + ' \\',
          '  -e MCP_RELAY_ROOT=' + shellQuote(deployRoot) + ' \\',
          '  -e MCP_RELAY_CORS_ORIGIN=' + shellQuote(corsOrigin) + ' \\',
          '  node:22-alpine node ' + shellQuote(deployRoot + '/agent/server.mjs'),
          '',
          '# 验证健康检查（后续可在工作台「初始化与更新」中一键在线自更新，无需再次 SSH）',
          'curl -sk -H "Authorization: Bearer ' + token + '" ' + proto + '://' + host + ':' + port + '/api/health'
        ].join('\n');
      }

      if (bootMethod === 'ssh-bridge') {
        var st = getStore();
        var bridgeUrl = (st && st.getState().settings.sshBridgeUrl) || 'http://127.0.0.1:17320';
        var bridgePayload = JSON.stringify({
          name: name,
          host: host,
          sshPort: sshPort,
          sshUser: sshUser,
          authType: server.authType || 'key',
          gatewayPort: port,
          deployRoot: deployRoot,
          token: token,
          corsOrigin: corsOrigin
        }, null, 2);

        return [
          '# 方式 A：通过本机 Local SSH Bridge 自动安装并拉起 Agent (' + name + ')',
          'curl -sS -X POST ' + shellQuote(bridgeUrl.replace(/\/+$/, '') + '/api/bootstrap') + ' \\',
          '  -H "Content-Type: application/json" \\',
          '  -d ' + shellQuote(bridgePayload),
          '',
          '# 方式 B：直接通过本机 SSH 推送 agent/ 目录并后台启动',
          'ssh -p ' + sshPort + ' ' + sshUser + '@' + host + ' "mkdir -p ' + deployRoot + '/agent ' + deployRoot + '/instances" && \\',
          'scp -P ' + sshPort + ' ./agent/server.mjs ./agent/stdio-bridge.mjs ./agent/package.json ' + sshUser + '@' + host + ':' + deployRoot + '/agent/ && \\',
          'ssh -p ' + sshPort + ' ' + sshUser + '@' + host + ' \\',
          '  "MCP_RELAY_PORT=' + port + ' MCP_RELAY_TOKEN=' + token + ' MCP_RELAY_ROOT=' + deployRoot + ' MCP_RELAY_CORS_ORIGIN=' + corsOrigin + ' nohup node ' + deployRoot + '/agent/server.mjs > ' + deployRoot + '/agent.log 2>&1 &"'
        ].join('\n');
      }

      // Default: systemd Bash install script (works on 100% blank Linux VPS: auto-installs Node 22 LTS if missing + China mirror fallback!)
      var mirrorRawBase = 'https://ghfast.top/' + rawBase;
      return [
        '#!/usr/bin/env bash',
        'set -euo pipefail',
        '# ==============================================================',
        '# MCP Relay Agent 全自动零依赖装机脚本 — Node: ' + name,
        '# 支持全新空白 Linux：若未安装 Node.js (>=18) 将自动安装 Node v22 LTS',
        '# 自动兼容海外 GitHub 官方源与国内镜像加速，无需在本机下载任何文件',
        '# ==============================================================',
        'export PATH="$PATH:/usr/local/bin:$HOME/.local/node22/bin"',
        'export MCP_RELAY_NODE_ID=' + shellQuote(name),
        'export MCP_RELAY_PORT=' + port,
        'export MCP_RELAY_TOKEN=' + shellQuote(token),
        'export MCP_RELAY_ROOT=' + shellQuote(deployRoot),
        'export MCP_RELAY_CORS_ORIGIN=' + shellQuote(corsOrigin),
        'RAW_BASE=' + shellQuote(rawBase),
        'MIRROR_BASE=' + shellQuote(mirrorRawBase),
        '',
        '# 1. 若远端未安装 Node.js >= 18，自动安装官方独立二进制包（优先国内 npmmirror / 自动回退 nodejs.org）',
        'NODE_BIN="$(command -v node || echo "")"',
        'NODE_MAJOR=0',
        'if [ -n "$NODE_BIN" ]; then NODE_MAJOR="$($NODE_BIN -v | sed -E \'s/^v([0-9]+).*/\\1/\')"; fi',
        'if [ -z "$NODE_BIN" ] || [ "$NODE_MAJOR" -lt 18 ] 2>/dev/null; then',
        '  echo "[MCP Relay] 检测到远端未安装 Node.js >= 18，正在自动安装 Node.js v22.14.0 LTS..."',
        '  case "$(uname -m)" in x86_64|amd64) NARCH="x64" ;; aarch64|arm64) NARCH="arm64" ;; *) echo "不支持的架构: $(uname -m)"; exit 1 ;; esac',
        '  TARBALL="node-v22.14.0-linux-${NARCH}.tar.xz"',
        '  curl -fsSL --connect-timeout 8 "https://npmmirror.com/mirrors/node/v22.14.0/${TARBALL}" -o "/tmp/${TARBALL}" || \\',
        '    curl -fsSL --connect-timeout 12 "https://nodejs.org/dist/v22.14.0/${TARBALL}" -o "/tmp/${TARBALL}"',
        '  sudo tar -xJf "/tmp/${TARBALL}" -C /usr/local --strip-components=1',
        '  rm -f "/tmp/${TARBALL}"',
        '  NODE_BIN="/usr/local/bin/node"',
        'fi',
        '',
        '# 2. 自动拉取最新 Agent 核心程序（GitHub 官方源失败时自动切换镜像源）',
        'sudo mkdir -p "$MCP_RELAY_ROOT/agent" "$MCP_RELAY_ROOT/instances" /etc/mcp-relay',
        'for FILE in server.mjs stdio-bridge.mjs package.json; do',
        '  sudo curl -fsSL --connect-timeout 8 "$RAW_BASE/$FILE" -o "$MCP_RELAY_ROOT/agent/$FILE" || \\',
        '    sudo curl -fsSL --connect-timeout 12 "$MIRROR_BASE/$FILE" -o "$MCP_RELAY_ROOT/agent/$FILE"',
        'done',
        '',
        'cat <<EOF | sudo tee /etc/mcp-relay/agent.env >/dev/null',
        'MCP_RELAY_NODE_ID=' + name,
        'MCP_RELAY_PORT=' + port,
        'MCP_RELAY_TOKEN=' + token,
        'MCP_RELAY_ROOT=' + deployRoot,
        'MCP_RELAY_CORS_ORIGIN=' + corsOrigin,
        'EOF',
        'sudo chmod 600 /etc/mcp-relay/agent.env',
        '',
        '# 3. 注册并启动 systemd 守护服务',
        'cat <<EOF | sudo tee /etc/systemd/system/mcp-relay-agent.service >/dev/null',
        '[Unit]',
        'Description=MCP Relay Remote Agent (' + name + ')',
        'After=network-online.target',
        'Wants=network-online.target',
        '',
        '[Service]',
        'Type=simple',
        'Environment=PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
        'EnvironmentFile=/etc/mcp-relay/agent.env',
        'WorkingDirectory=' + deployRoot,
        'ExecStart=${NODE_BIN} ' + deployRoot + '/agent/server.mjs',
        'Restart=always',
        'RestartSec=3',
        '',
        '[Install]',
        'WantedBy=multi-user.target',
        'EOF',
        '',
        'sudo systemctl daemon-reload',
        'sudo systemctl enable --now mcp-relay-agent.service',
        'sleep 1',
        'curl -fsSk -H "Authorization: Bearer $MCP_RELAY_TOKEN" http://127.0.0.1:' + port + '/api/health'
      ].join('\n');
    },

    generateClientConfig: function (serverInput, mcp, clientType) {
      var server = resolveServer(serverInput);
      var st = getStore();
      if (!server && mcp && st) {
        server = st.getServerById(mcp.serverId);
      }

      var slug = sanitizeSlug((mcp && (mcp.slug || mcp.name)) || 'mcp-service');
      var selfHosted = isSelfHostServer(server);
      var baseUrl = selfHosted
        ? getMcpExposedUrl(server, slug)
        : ((mcp && mcp.endpointUrl) || getMcpExposedUrl(server, slug) || ('https://127.0.0.1:8443/mcp/' + slug));
      var isSse = Boolean(mcp && (mcp.exposedProtocol === 'SSE' || mcp.exposedProtocol === 'stdio->SSE' || mcp.transport === 'sse'));
      var endpointUrl = isSse && !/\/sse$/i.test(baseUrl) ? baseUrl + '/sse' : baseUrl;
      var token = selfHosted
        ? ((global.MCPRelay && global.MCPRelay.gatewayInfo && global.MCPRelay.gatewayInfo.gatewayToken) || (server && server.token) || 'YOUR_MCP_RELAY_TOKEN')
        : ((server && server.token) || 'YOUR_MCP_RELAY_TOKEN');
      var headers = { Authorization: 'Bearer ' + token };
      var target = String(clientType || 'antigravity').toLowerCase();

      var configObj;
      if (target === 'claude') {
        configObj = {
          mcpServers: {}
        };
        configObj.mcpServers[slug] = {
          type: isSse ? 'sse' : 'http',
          url: endpointUrl,
          headers: headers
        };
      } else if (target === 'cursor') {
        configObj = {
          mcpServers: {}
        };
        configObj.mcpServers[slug] = {
          url: endpointUrl,
          transport: isSse ? 'sse' : 'streamable-http',
          headers: headers
        };
      } else if (target === 't3-code') {
        configObj = {
          mcpServers: {}
        };
        configObj.mcpServers[slug] = {
          transport: isSse ? 'sse' : 'http',
          url: endpointUrl,
          headers: headers,
          enabled: true
        };
      } else {
        // Default: antigravity
        configObj = {
          mcpServers: {}
        };
        configObj.mcpServers[slug] = {
          serverUrl: endpointUrl,
          transport: isSse ? 'sse' : 'streamable-http',
          headers: headers
        };
      }

      return JSON.stringify(configObj, null, 2);
    }
  };

  /* ---- Internal Mock & Live Pipelines ---- */

  function runMockDiagnostics(server, notifyStep) {
    var st = getStore();
    var host = String(server.host || '').trim();
    var isOffline = server.agentState === 'offline' && host === '45.77.109.22';
    var isBare = server.agentState === 'bare';
    var checks = [];

    logConsole('INFO', server.name, 'diagnostics', '开始执行 5 阶段连通性诊断 -> ' + host + ':' + server.gatewayPort, 'diagnostics');

    var tcpLatency = isOffline ? (Number(server.connectTimeoutMs) || 8000) : (6 + Math.floor(Math.random() * 14));
    var sshLatency = 12 + Math.floor(Math.random() * 26);

    return sleep(220).then(function () {
      var step1 = isOffline
        ? { id: 'tcp', label: 'TCP 网关可达性', status: 'fail', latencyMs: tcpLatency, detail: 'ETIMEDOUT: ' + host + ':' + server.gatewayPort + ' 无响应' }
        : { id: 'tcp', label: 'TCP 网关可达性', status: 'pass', latencyMs: tcpLatency, detail: host + ':' + (isBare ? server.sshPort + ' SSH open' : server.gatewayPort + ' gateway open') };
      checks.push(step1);
      notifyStep(step1);
      if (isOffline) {
        var skipped = [
          { id: 'ssh', label: 'SSH 协议握手与指纹', status: 'fail', latencyMs: 0, detail: '跳过：TCP 握手失败' },
          { id: 'auth', label: 'Bearer Token 鉴权', status: 'fail', latencyMs: 0, detail: '跳过：网关不可达' },
          { id: 'runtime', label: '远端运行时探测', status: 'fail', latencyMs: 0, detail: '跳过：节点离线' },
          { id: 'daemon', label: 'MCP Relay Agent 就绪', status: 'fail', latencyMs: 0, detail: '远端 Agent 离线' }
        ];
        skipped.forEach(function (c) { checks.push(c); notifyStep(c); });
        if (st && server.id) {
          st.updateServer(server.id, {
            agentState: 'offline',
            latencyMs: null,
            lastCheckedAt: new Date().toISOString(),
            lastDiagnostics: checks
          });
        }
        logConsole('ERROR', server.name, 'diagnostics', '诊断失败: ' + step1.detail, 'diagnostics');
        return { ok: false, rttMs: null, checks: checks, agentState: 'offline', runtimes: server.runtimes || {} };
      }

      return sleep(240).then(function () {
        var step2 = {
          id: 'ssh',
          label: 'SSH 协议握手与指纹',
          status: 'pass',
          latencyMs: sshLatency,
          detail: server.bastionEnabled && server.bastionHost
            ? ('Via bastion ' + server.bastionHost + ' · ED25519 verified')
            : ('SSH ' + server.sshUser + '@' + host + ':' + server.sshPort + ' · ED25519 verified')
        };
        checks.push(step2);
        notifyStep(step2);
        return sleep(200);
      }).then(function () {
        var step3 = isBare
          ? { id: 'auth', label: 'Bearer Token 鉴权', status: 'warn', latencyMs: 0, detail: '网关端口 :' + server.gatewayPort + ' 未监听，等待初始化' }
          : { id: 'auth', label: 'Bearer Token 鉴权', status: 'pass', latencyMs: 4, detail: 'Bearer Token SHA256 鉴权通过' };
        checks.push(step3);
        notifyStep(step3);
        return sleep(220);
      }).then(function () {
        var rt = Object.assign({ node: 'v22.11.0', python3: '3.12.3', uv: '0.5.14', docker: '27.3.1', bridge: isBare ? 'not_installed' : 'ready' }, server.runtimes || {});
        var step4 = {
          id: 'runtime',
          label: '远端运行时探测',
          status: 'pass',
          latencyMs: 28,
          detail: 'Node ' + (rt.node || 'v22.11') + ' · Python ' + (rt.python3 || '3.12') + (rt.uv ? ' · uv ' + rt.uv : '')
        };
        checks.push(step4);
        notifyStep(step4);
        return sleep(200).then(function () { return rt; });
      }).then(function (rt) {
        var step5 = isBare
          ? { id: 'daemon', label: 'MCP Relay Agent 就绪', status: 'fail', latencyMs: 0, detail: '未检测到 mcp-relay-agent，请执行一键初始化' }
          : { id: 'daemon', label: 'MCP Relay Agent 就绪', status: 'pass', latencyMs: 5, detail: 'agent v' + (server.agentVersion || '1.2.0') + ' · stdio-bridge active' };
        checks.push(step5);
        notifyStep(step5);

        var nextAgentState = isBare ? 'bare' : 'ready';
        var rttMs = sshLatency;
        if (st && server.id) {
          st.updateServer(server.id, {
            agentState: nextAgentState,
            agentVersion: isBare ? '' : (server.agentVersion || '1.2.0'),
            latencyMs: rttMs,
            runtimes: rt,
            lastCheckedAt: new Date().toISOString(),
            lastDiagnostics: checks
          });
        }
        logConsole(
          isBare ? 'WARN' : 'SUCCESS',
          server.name,
          'diagnostics',
          isBare
            ? ('SSH 可达 (' + rttMs + 'ms)，但 Agent 尚未安装，建议立即执行一键初始化')
            : ('5/5 项检查通过 · RTT ' + rttMs + 'ms · Agent Ready'),
          'diagnostics'
        );
        return { ok: !isBare, rttMs: rttMs, checks: checks, agentState: nextAgentState, runtimes: rt };
      });
    });
  }

  function getSshBridgeUrl() {
    var st = getStore();
    var raw = (st && st.getState().settings && st.getState().settings.sshBridgeUrl) || 'http://127.0.0.1:17320';
    return String(raw).trim().replace(/\/+$/, '');
  }

  function buildSshBridgePayload(server) {
    return {
      name: server.name || server.host || 'node',
      host: server.host || '',
      sshPort: Number(server.sshPort) || 22,
      sshUser: server.sshUser || 'root',
      authType: server.authType || 'agent',
      sshPrivateKey: server.sshPrivateKey || '',
      sshPassword: server.sshPassword || '',
      sshPassphrase: server.sshPassphrase || '',
      bastionEnabled: Boolean(server.bastionEnabled),
      bastionHost: server.bastionHost || '',
      bastionPort: Number(server.bastionPort) || 22,
      bastionUser: server.bastionUser || 'jump',
      connectTimeoutMs: Number(server.connectTimeoutMs) || 8000,
      gatewayProtocol: server.gatewayProtocol === 'http' ? 'http' : 'https',
      gatewayPort: Number(server.gatewayPort) || 8443,
      deployRoot: server.deployRoot || '/opt/mcp-relay',
      token: server.token || '',
      corsEnabled: server.corsEnabled !== false
    };
  }

  function checkSshBridgeHealth(timeoutMs, targetServer) {
    var st = getStore();
    var bridgeUrl = getSshBridgeUrl();
    if (typeof global.fetch !== 'function') {
      return Promise.resolve({ available: false, mode: 'none', bridgeUrl: bridgeUrl });
    }

    // Self-host server uses direct same-origin HTTP APIs (/api/diagnostics & /api/health), no SSH relay needed
    if (targetServer && isSelfHostServer(targetServer)) {
      return Promise.resolve({ available: false, mode: 'same-origin-self', bridgeUrl: isHttpOrigin() ? global.location.origin : '' });
    }

    // 0. For secondary remote nodes (!isSelfHostServer(srv)): prefer same-origin host server's built-in SSH!
    function probeSameOriginMaster() {
      if (!isHttpOrigin()) return Promise.resolve(null);
      var sessionToken =
        (global.MCPRelay && global.MCPRelay.auth && typeof global.MCPRelay.auth.getSessionToken === 'function' && global.MCPRelay.auth.getSessionToken()) ||
        (global.MCPRelay && global.MCPRelay.gatewayInfo && global.MCPRelay.gatewayInfo.gatewayToken) ||
        '';
      var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      var tmr = ctrl ? global.setTimeout(function () { ctrl.abort(); }, timeoutMs || 1800) : null;
      var hdrs = { Accept: 'application/json' };
      if (sessionToken) {
        hdrs['Authorization'] = 'Bearer ' + sessionToken;
        hdrs['X-MCP-Relay-Token'] = sessionToken;
      }
      return global.fetch(global.location.origin + '/api/health', {
        method: 'GET',
        headers: hdrs,
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (r) {
        if (tmr) global.clearTimeout(tmr);
        if (!r.ok) return null;
        return r.json().then(function (d) {
          if (d && d.ok !== false && d.sshRelaySupported !== false) {
            return {
              available: true,
              mode: 'cloud-agent',
              relayName: '当前主控服务端',
              bridgeUrl: global.location.origin,
              token: sessionToken,
              bridgeVersion: d.agentVersion || d.version || '2.0.0'
            };
          }
          return null;
        }).catch(function () { return null; });
      }, function () {
        if (tmr) global.clearTimeout(tmr);
        return null;
      });
    }

    // 1. Secondary fallback: any other already-online Cloud Agent
    var candidates = [];
    if (st) {
      var allServers = st.getState().servers || [];
      allServers.forEach(function (s) {
        if (!s || isSelfHostServer(s) || s.agentState !== 'ready' || !s.host || !s.token) return;
        if (!targetServer || s.id !== targetServer.id) candidates.unshift(s);
        else candidates.push(s);
      });
    }

    function probeCloudCandidate(idx) {
      if (idx >= candidates.length) return Promise.resolve(null);
      var cand = candidates[idx];
      var baseUrl = cand.customBaseUrl || getServerGatewayBaseUrl(cand);
      if (!baseUrl) return probeCloudCandidate(idx + 1);
      var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      var tmr = ctrl ? global.setTimeout(function () { ctrl.abort(); }, timeoutMs || 1800) : null;
      return global.fetch(baseUrl + '/api/health', {
        method: 'GET',
        mode: 'cors',
        headers: {
          Accept: 'application/json',
          Authorization: 'Bearer ' + cand.token,
          'X-MCP-Relay-Token': cand.token
        },
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (r) {
        if (tmr) global.clearTimeout(tmr);
        if (!r.ok) return probeCloudCandidate(idx + 1);
        return r.json().then(function (d) {
          if (d && d.ok && d.sshRelaySupported) {
            return {
              available: true,
              mode: 'cloud-agent',
              relayName: cand.name || d.hostname || '云端在线节点',
              bridgeUrl: baseUrl,
              token: cand.token,
              bridgeVersion: d.agentVersion || '2.0.0'
            };
          }
          return probeCloudCandidate(idx + 1);
        }).catch(function () { return probeCloudCandidate(idx + 1); });
      }, function () {
        if (tmr) global.clearTimeout(tmr);
        return probeCloudCandidate(idx + 1);
      });
    }

    return probeSameOriginMaster().then(function (masterRelay) {
      if (masterRelay) return masterRelay;
      return probeCloudCandidate(0);
    }).then(function (cloudRelay) {
      if (cloudRelay) return cloudRelay;

      // 2. Fallback: optional local 127.0.0.1:17320 SSH Bridge if user happens to run it
      if (!bridgeUrl) return { available: false, mode: 'none', bridgeUrl: '' };
      var controller = typeof AbortController === 'function' ? new AbortController() : null;
      var timer = controller ? global.setTimeout(function () { controller.abort(); }, timeoutMs || 1000) : null;
      return global.fetch(bridgeUrl + '/api/health', {
        method: 'GET',
        mode: 'cors',
        signal: controller ? controller.signal : undefined
      }).then(
        function (res) {
          if (timer) global.clearTimeout(timer);
          if (!res.ok) return { available: false, mode: 'none', bridgeUrl: bridgeUrl };
          return res.json().then(function (d) {
            return {
              available: Boolean(d && d.ok),
              mode: 'local-bridge',
              relayName: '本机 SSH Bridge',
              bridgeUrl: bridgeUrl,
              token: '',
              bridgeVersion: (d && d.bridgeVersion) || '1.0.0',
              sshVersion: (d && d.sshVersion) || ''
            };
          }).catch(function () { return { available: false, mode: 'none', bridgeUrl: bridgeUrl }; });
        },
        function () {
          if (timer) global.clearTimeout(timer);
          return { available: false, mode: 'none', bridgeUrl: bridgeUrl };
        }
      );
    });
  }

  function buildRelayHeaders(relay) {
    var h = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (relay && relay.token) {
      h['Authorization'] = 'Bearer ' + relay.token;
      h['X-MCP-Relay-Token'] = relay.token;
    }
    return h;
  }

  adapter.checkSshBridgeHealth = checkSshBridgeHealth;

  function runLiveDiagnostics(server, notifyStep) {
    var st = getStore();
    logConsole('INFO', server.name, 'diagnostics', 'Live Mode 开始链路诊断 -> ' + server.host + ' (SSH :' + (server.sshPort || 22) + ' / Gateway :' + server.gatewayPort + ')', 'diagnostics');

    return checkSshBridgeHealth(1500, server).then(function (bridge) {
      if (bridge.available) {
        var relayLabel = bridge.mode === 'cloud-agent' ? ('云端节点 ' + bridge.relayName) : bridge.relayName;
        logConsole('INFO', server.name, 'diagnostics', '正通过 [' + relayLabel + '] 执行真实 SSH 鉴权与远端环境探测...', 'diagnostics');
        return global.fetch(bridge.bridgeUrl + '/api/ssh/test', {
          method: 'POST',
          mode: 'cors',
          headers: buildRelayHeaders(bridge),
          body: JSON.stringify(buildSshBridgePayload(server))
        }).then(function (res) {
          return res.json().then(function (data) { return { okHttp: res.ok, data: data || {} }; });
        }).then(function (wrapped) {
          var d = wrapped.data || {};
          var checks = Array.isArray(d.checks) ? d.checks : [];
          checks.forEach(notifyStep);
          var nextState = d.agentState || (d.sshOk ? 'bare' : 'offline');
          var rt = Object.assign({ node: null, python3: null, uv: null, docker: null, bridge: nextState === 'ready' ? 'ready' : 'not_installed' }, d.runtimes || {});
          if (st && server.id) {
            st.updateServer(server.id, {
              agentState: nextState,
              agentVersion: d.agentVersion || (nextState === 'ready' ? (server.agentVersion || '1.3.1') : ''),
              latencyMs: d.rttMs !== undefined ? d.rttMs : server.latencyMs,
              runtimes: rt,
              diskFreeGb: d.diskFreeGb !== undefined && d.diskFreeGb !== null ? d.diskFreeGb : server.diskFreeGb,
              lastCheckedAt: new Date().toISOString(),
              lastDiagnostics: checks
            });
          }
          logConsole(
            nextState === 'ready' ? 'SUCCESS' : (d.sshOk ? 'WARN' : 'ERROR'),
            server.name,
            'diagnostics',
            nextState === 'ready'
              ? ('SSH 与 Agent 网关全部通过 · RTT ' + (d.rttMs || 0) + 'ms · v' + (d.agentVersion || '1.3.1'))
              : (d.sshOk
                  ? ('SSH 连通与鉴权通过 (' + (d.rttMs || 0) + 'ms)，远端尚未安装 Agent，直接点击「初始化与一键更新」即可自动安装 Node.js 与 Agent')
                  : ('SSH 连接失败: ' + (d.error || '请核对 IP、端口与密钥/密码'))),
            'diagnostics'
          );
          return {
            ok: nextState === 'ready',
            sshOk: Boolean(d.sshOk),
            rttMs: d.rttMs || null,
            checks: checks,
            agentState: nextState,
            runtimes: rt,
            viaSshBridge: true,
            relayMode: bridge.mode,
            relayName: bridge.relayName,
            error: d.error || null
          };
        });
      }

      // 0 online relay nodes so far -> probe target's Agent HTTP/HTTPS gateway directly
      return liveFetch(server, '/api/diagnostics', { method: 'POST' })
        .catch(function (firstErr) {
          // Smart auto-heal: if user left gatewayProtocol as 'https' on a raw IP running plain HTTP (and current page is not https:), auto-try http://
          var pageIsHttps = Boolean(global.location && global.location.protocol === 'https:');
          if (server.gatewayProtocol === 'https' && !pageIsHttps && firstErr && firstErr.code === 'ENETWORK') {
            var httpClone = Object.assign({}, server, { gatewayProtocol: 'http' });
            return liveFetch(httpClone, '/api/diagnostics', { method: 'POST' }).then(function (okRes) {
              server = httpClone;
              if (st && server.id) st.updateServer(server.id, { gatewayProtocol: 'http' });
              logConsole('INFO', server.name, 'diagnostics', '检测到远端使用 HTTP 协议直连，已自动将网关协议从 https:// 修正为 http://', 'diagnostics');
              return okRes;
            }, function () { throw firstErr; });
          }
          throw firstErr;
        })
        .catch(function (err) {
          if (err && err.status === 404) {
            return liveFetch(server, '/api/health', { method: 'GET' }).then(function (hRes) {
              var h = hRes.data || {};
              return {
                elapsed: hRes.elapsed,
                data: {
                  ok: true,
                  rttMs: hRes.elapsed,
                  agentVersion: h.agentVersion || '1.3.1',
                  runtimes: h.runtimes || {},
                  diskFreeGb: h.diskFreeGb,
                  checks: [
                    { id: 'tcp', label: 'TCP 网关可达性', status: 'pass', latencyMs: hRes.elapsed, detail: getServerGatewayBaseUrl(server) + ' reachable' },
                    { id: 'auth', label: 'Bearer Token 鉴权', status: 'pass', latencyMs: 2, detail: 'Token accepted by /api/health' },
                    { id: 'runtime', label: '远端运行时探测', status: 'pass', latencyMs: 8, detail: 'Node ' + ((h.runtimes && h.runtimes.node) || 'detected') },
                    { id: 'daemon', label: 'MCP Relay Agent 就绪', status: 'pass', latencyMs: 2, detail: 'agent v' + (h.agentVersion || '1.3.1') }
                  ]
                }
              };
            });
          }
          throw err;
        })
        .then(function (diagRes) {
          return liveFetch(server, '/api/health', { method: 'GET' })
            .catch(function () { return { data: {} }; })
            .then(function (healthRes) {
              var d = diagRes.data || {};
              var h = healthRes.data || {};
              var checks = Array.isArray(d.checks) ? d.checks : [];
              checks.forEach(notifyStep);
              var rttMs = d.rttMs !== undefined ? d.rttMs : diagRes.elapsed;
              var runtimes = Object.assign({ bridge: 'ready' }, h.runtimes || d.runtimes || {});
              var agentVersion = h.agentVersion || d.agentVersion || '1.3.1';
              if (st && server.id) {
                st.updateServer(server.id, {
                  agentState: 'ready',
                  agentVersion: agentVersion,
                  latencyMs: rttMs,
                  runtimes: runtimes,
                  diskFreeGb: h.diskFreeGb !== undefined ? h.diskFreeGb : server.diskFreeGb,
                  lastCheckedAt: new Date().toISOString(),
                  lastDiagnostics: checks
                });
              }
              logConsole('SUCCESS', server.name, 'diagnostics', 'Live Agent 诊断通过 · RTT ' + rttMs + 'ms · v' + agentVersion, 'diagnostics');
              return { ok: true, rttMs: rttMs, checks: checks, agentState: 'ready', runtimes: runtimes };
            });
        })
        .catch(function (err) {
          var isAuthErr = err && (err.status === 401 || err.status === 403);
          var isMixed = Boolean(global.location && global.location.protocol === 'https:' && server.gatewayProtocol === 'http');
          var checks = isAuthErr
            ? [
                { id: 'tcp', label: 'Agent 网关可达性', status: 'pass', latencyMs: err.elapsed || 20, detail: getServerGatewayBaseUrl(server) + ' reachable' },
                { id: 'auth', label: 'Bearer Token 鉴权', status: 'fail', latencyMs: 0, detail: '401/403 Token 校验失败，请检查密钥' }
              ]
            : [
                {
                  id: 'ssh',
                  label: '首台裸机引导提示 (SSH :' + (server.sshPort || 22) + ')',
                  status: 'warn',
                  latencyMs: 0,
                  detail: '当前尚无任何已上线的云端节点可代发 SSH 请求（纯静态网页本身不能直连 SSH 端口）。首台裸机请切到「初始化与一键更新」复制全自动脚本到服务器粘贴一次（若无 Node.js 也会自动安装）；首台上线后，后续所有新裸机即可直接从网页免下载测 SSH 并一键装机！'
                },
                {
                  id: 'tcp',
                  label: 'Agent 网关直连探测 (:' + (server.gatewayPort || 8443) + ')',
                  status: 'fail',
                  latencyMs: 0,
                  detail: isMixed
                    ? ('HTTPS 网页无法请求 http://' + server.host + ':' + server.gatewayPort + '（浏览器 Mixed Content 限制）；首台节点部署后建议配 HTTPS 域名反代，或用 http://' + server.host + ':' + server.gatewayPort + ' 访问')
                    : ('远端 :' + (server.gatewayPort || 8443) + ' 尚未启动 Agent — 请先执行一次「初始化与一键更新」脚本')
                }
              ];
          checks.forEach(notifyStep);
          if (st && server.id) {
            st.updateServer(server.id, {
              agentState: isAuthErr ? 'degraded' : (server.agentState === 'bare' ? 'bare' : 'offline'),
              latencyMs: isAuthErr ? (err.elapsed || 20) : null,
              lastCheckedAt: new Date().toISOString(),
              lastDiagnostics: checks
            });
          }
          logConsole('WARN', server.name, 'diagnostics', '目标节点尚未启动 Agent: ' + err.message, 'diagnostics');
          return {
            ok: false,
            sshOk: false,
            rttMs: null,
            checks: checks,
            agentState: isAuthErr ? 'degraded' : (server.agentState === 'bare' ? 'bare' : 'offline'),
            runtimes: server.runtimes || {},
            error: err.message
          };
        });
    });
  }

  function runMockBootstrap(server, method, notifyStep) {
    var st = getStore();
    var stages = [
      { id: 'ssh', label: '建立 SSH 会话与权限校验', detail: 'Connected to ' + server.sshUser + '@' + server.host + ':' + server.sshPort },
      { id: 'runtime', label: '检测远端 Node.js / Python / Docker 运行时', detail: 'Node v22.11.0 · Python 3.12.3 · uv 0.5.14 ready' },
      { id: 'install', label: '部署 mcp-relay-agent (' + method + ')', detail: 'Installed agent v1.2.0 into ' + (server.deployRoot || '/opt/mcp-relay') },
      { id: 'config', label: '写入网关密钥、端口与 CORS 策略', detail: 'Listening on :' + server.gatewayPort + ' (Bearer Token active)' },
      { id: 'verify', label: '执行 /api/health 握手验证', detail: '200 OK · stdio-bridge initialized' }
    ];

    logConsole('INFO', server.name, 'bootstrap', '开始以 [' + method + '] 方式初始化节点 ' + server.host + ' ...', 'logs');

    var chain = Promise.resolve();
    stages.forEach(function (stage) {
      chain = chain.then(function () {
        notifyStep({ id: stage.id, label: stage.label, status: 'running', detail: '执行中...' });
        return sleep(360).then(function () {
          notifyStep({ id: stage.id, label: stage.label, status: 'done', detail: stage.detail });
          logConsole('INFO', server.name, 'bootstrap', stage.label + ' — ' + stage.detail, 'logs');
        });
      });
    });

    return chain.then(function () {
      var runtimes = {
        node: (server.runtimes && server.runtimes.node) || 'v22.11.0',
        python3: (server.runtimes && server.runtimes.python3) || '3.12.3',
        uv: (server.runtimes && server.runtimes.uv) || '0.5.14',
        docker: (server.runtimes && server.runtimes.docker) || '27.3.1',
        bridge: 'ready'
      };
      var latency = server.latencyMs || (12 + Math.floor(Math.random() * 16));
      var freshChecks = [
        { id: 'tcp', label: 'TCP 网关可达性', status: 'pass', latencyMs: Math.max(4, Math.round(latency / 2)), detail: server.host + ':' + server.gatewayPort + ' open' },
        { id: 'ssh', label: 'SSH 协议握手与指纹', status: 'pass', latencyMs: latency, detail: 'ED25519 verified' },
        { id: 'auth', label: 'Bearer Token 鉴权', status: 'pass', latencyMs: 3, detail: 'Gateway token verified' },
        { id: 'runtime', label: '远端运行时探测', status: 'pass', latencyMs: 26, detail: 'Node ' + runtimes.node + ' · Python ' + runtimes.python3 + ' · uv ' + runtimes.uv },
        { id: 'daemon', label: 'MCP Relay Agent 就绪', status: 'pass', latencyMs: 4, detail: 'agent v1.2.0 (' + method + ') · stdio-bridge ready' }
      ];

      if (st && server.id) {
        st.updateServer(server.id, {
          agentState: 'ready',
          agentVersion: '1.2.0',
          bootstrapMethod: method,
          latencyMs: latency,
          runtimes: runtimes,
          lastCheckedAt: new Date().toISOString(),
          lastDiagnostics: freshChecks
        });
      }
      logConsole('SUCCESS', server.name, 'bootstrap', '节点初始化完成！mcp-relay-agent v1.2.0 已就绪 (' + getServerGatewayBaseUrl(server) + ')', 'logs');
      logConsole('SUCCESS', server.name, 'bootstrap', '节点状态已切换为 Agent Ready (RTT ' + latency + 'ms)', 'diagnostics');
      return { ok: true, agentVersion: '1.2.0', runtimes: runtimes };
    });
  }

  function runLiveBootstrap(server, method, notifyStep) {
    var st = getStore();
    notifyStep({ id: 'probe', label: '检测可用云端主控节点 / SSH 通道', status: 'running', detail: getServerGatewayBaseUrl(server) });

    return checkSshBridgeHealth(1500, server).then(function (bridge) {
      if (bridge.available) {
        var relayLabel = bridge.mode === 'cloud-agent' ? ('云端节点 ' + bridge.relayName) : bridge.relayName;
        notifyStep({ id: 'probe', label: '已连接 [' + relayLabel + '] 免下载装机通道', status: 'done', detail: '若目标裸机无 Node.js 将自动安装 v22 LTS 并推送启动 Agent' });
        notifyStep({ id: 'ssh-bridge', label: 'SSH 自动安装运行时并启动守护服务', status: 'running', detail: server.sshUser + '@' + server.host + ':' + (server.sshPort || 22) });
        return global.fetch(bridge.bridgeUrl + '/api/bootstrap', {
          method: 'POST',
          mode: 'cors',
          headers: buildRelayHeaders(bridge),
          body: JSON.stringify(buildSshBridgePayload(server))
        }).then(function (res) {
          return res.json().then(function (data) { return { okHttp: res.ok, data: data || {} }; });
        }).then(function (wrapped) {
          var d = wrapped.data || {};
          if (!wrapped.okHttp || !d.ok) {
            throw new Error(d.error || 'SSH 自动装机失败');
          }
          if (Array.isArray(d.steps)) {
            d.steps.forEach(notifyStep);
          }
          notifyStep({ id: 'ssh-bridge', label: '远程一键装机完成', status: 'done', detail: 'agent v' + (d.agentVersion || '1.3.1') + ' (' + (d.mode || 'systemd') + ')' });
          if (st && server.id) {
            st.updateServer(server.id, {
              agentState: 'ready',
              agentVersion: d.agentVersion || '1.3.1',
              bootstrapMethod: method || 'systemd',
              runtimes: d.runtimes || server.runtimes,
              diskFreeGb: d.diskFreeGb !== undefined && d.diskFreeGb !== null ? d.diskFreeGb : server.diskFreeGb,
              lastCheckedAt: new Date().toISOString()
            });
          }
          logConsole('SUCCESS', server.name, 'bootstrap', '已通过 [' + relayLabel + '] 免下载装机并启动 Agent v' + (d.agentVersion || '1.3.1'), 'logs');
          return { ok: true, agentVersion: d.agentVersion || '1.3.1', runtimes: d.runtimes || {}, publicReachable: d.publicReachable };
        });
      }

      // Fallback: probe Agent /api/health directly (if user already pasted the 1-line script on their 1st server)
      return liveFetch(server, '/api/health', { method: 'GET', timeoutMs: 4000 })
        .then(function (res) {
          var h = res.data || {};
          var runtimes = Object.assign({ bridge: 'ready' }, h.runtimes || {});
          notifyStep({ id: 'probe', label: '远端 Agent 已在线', status: 'done', detail: 'v' + (h.agentVersion || '1.3.1') + ' (' + res.elapsed + 'ms)' });
          if (st && server.id) {
            st.updateServer(server.id, {
              agentState: 'ready',
              agentVersion: h.agentVersion || '1.3.1',
              bootstrapMethod: method,
              latencyMs: res.elapsed,
              runtimes: runtimes,
              diskFreeGb: h.diskFreeGb !== undefined ? h.diskFreeGb : server.diskFreeGb,
              lastCheckedAt: new Date().toISOString()
            });
          }
          logConsole('SUCCESS', server.name, 'bootstrap', '已验证远端 Live Agent 就绪 (v' + (h.agentVersion || '1.3.1') + ')', 'logs');
          return { ok: true, agentVersion: h.agentVersion || '1.3.1', runtimes: runtimes };
        })
        .catch(function () {
          var msg = '这是你的第 1 台服务器（当前尚无已上线的云端主控节点代发 SSH）。无需在本机下载任何文件，直接复制上方全自动脚本到目标服务器粘贴一次即可（即使服务器没有 Node.js 也会自动安装）；第 1 台上线后，以后添加第 2..N 台裸机都可直接在网页里一键远程装机！';
          notifyStep({ id: 'probe', label: '首台裸机请粘贴上方全自动脚本执行一次', status: 'fail', detail: msg });
          logConsole('WARN', server.name, 'bootstrap', msg, 'logs');
          throw new Error(msg);
        });
    });
  }

  function runMockDeploy(server, payload, meta, notifyStep) {
    var st = getStore();
    if (server.agentState === 'offline') {
      var errOffline = new Error('目标节点 ' + server.name + ' 当前处于离线状态，无法部署');
      logConsole('ERROR', server.name, 'deploy', errOffline.message, 'logs');
      return Promise.reject(errOffline);
    }
    if (server.agentState === 'bare') {
      var errBare = new Error('目标节点 ' + server.name + ' 尚未初始化 mcp-relay-agent，请先前往服务器配置页执行一键初始化');
      logConsole('WARN', server.name, 'deploy', errBare.message, 'logs');
      return Promise.reject(errBare);
    }

    var stepsOut = [];
    var exposedProtocol = computeExposedProtocol(meta.transport, meta.bridgeMode);
    var endpointUrl = getMcpExposedUrl(server, meta.slug);

    logConsole('INFO', server.name, 'deploy', '开始部署 ' + meta.cleanName + ' (' + exposedProtocol + ') -> ' + server.name, 'logs');
    if (st) {
      st.upsertTransfer({
        id: meta.txId,
        name: meta.sourceLabel,
        serverName: server.name,
        progress: 8,
        speed: '2.4 MB/s',
        status: 'uploading'
      });
    }

    var stepDefs = [
      { id: 'validate', label: '打包与安全校验', ms: 260, detail: 'SHA256 校验通过 · ' + meta.sourceLabel, progress: 22 },
      { id: 'extract', label: 'Agent 传输与解压工作目录', ms: 420, detail: '已写入 ' + (server.deployRoot || '/opt/mcp-relay') + '/instances/' + meta.slug, progress: 64 },
      { id: 'install', label: '安装依赖与运行时校验', ms: 460, detail: (payload.command === 'uvx' || payload.command === 'python3') ? 'uv/python 虚拟环境就绪' : 'npm ci --omit=dev 完成', progress: 84 },
      { id: 'start', label: '启动托管守护与协议桥接', ms: 340, detail: server.processManager + ' 守护已启动 · ' + exposedProtocol, progress: 96 },
      { id: 'handshake', label: 'MCP Initialize 握手与工具发现', ms: 280, detail: 'Endpoint ' + endpointUrl + ' 就绪', progress: 100 }
    ];

    var chain = Promise.resolve();
    stepDefs.forEach(function (def) {
      chain = chain.then(function () {
        notifyStep({ id: def.id, label: def.label, status: 'running', detail: '处理中...', progress: def.progress });
        return sleep(def.ms).then(function () {
          var completed = { id: def.id, label: def.label, status: 'done', durationMs: def.ms, detail: def.detail, progress: def.progress };
          stepsOut.push(completed);
          notifyStep(completed);
          if (st) {
            st.upsertTransfer({
              id: meta.txId,
              progress: def.progress,
              speed: def.progress >= 100 ? '6.8 MB/s' : (3.2 + Math.random() * 5.4).toFixed(1) + ' MB/s',
              status: def.progress >= 100 ? 'done' : 'uploading'
            });
          }
          logConsole('INFO', server.name, 'deploy', '[' + def.id + '] ' + def.label + ' — ' + def.detail, 'logs');
        });
      });
    });

    return chain.then(function () {
      var caps = generateDiscoveredCapabilities(payload);
      var existing = st ? st.getState().mcps.find(function (m) {
        return m.serverId === server.id && m.slug === meta.slug;
      }) : null;

      var parsedArgs = Array.isArray(payload.args)
        ? payload.args
        : (typeof payload.args === 'string' && payload.args.trim() ? payload.args.trim().split(/\s+/) : ['index.js']);

      var mcpPatch = {
        slug: meta.slug,
        name: meta.cleanName,
        version: payload.version || '1.0.0',
        description: payload.description || ('托管于 ' + server.name + ' 的远程 MCP 服务'),
        serverId: server.id,
        status: 'running',
        sourceType: payload.sourceType || 'files',
        sourceLabel: meta.sourceLabel,
        transport: meta.transport,
        bridgeMode: meta.bridgeMode,
        exposedProtocol: exposedProtocol,
        endpointUrl: endpointUrl,
        command: payload.command || 'node',
        args: parsedArgs,
        env: payload.env && typeof payload.env === 'object' ? payload.env : {},
        processManager: payload.processManager || server.processManager || 'systemd',
        autoRestart: payload.autoRestart !== undefined ? Boolean(payload.autoRestart) : true,
        pid: 20000 + Math.floor(Math.random() * 29000),
        tools: caps.tools,
        resources: caps.resources,
        prompts: caps.prompts,
        toolsCount: caps.tools.length,
        resourcesCount: caps.resources.length,
        promptsCount: caps.prompts.length,
        cpuPct: Number((1.8 + Math.random() * 4.5).toFixed(1)),
        memoryMb: 36 + Math.floor(Math.random() * 42),
        uptimeSec: 1,
        requests24h: existing ? (existing.requests24h || 0) + 1 : 1,
        p95LatencyMs: 20 + Math.floor(Math.random() * 22),
        deployedAt: new Date().toISOString(),
        lastError: null,
        logs: [
          { ts: nowTimeLabel(), level: 'INFO', source: 'deploy', message: 'Deployed ' + meta.sourceLabel + ' -> ' + (server.deployRoot || '/opt/mcp-relay') + '/instances/' + meta.slug },
          { ts: nowTimeLabel(), level: 'INFO', source: 'bridge', message: exposedProtocol + ' gateway listening at ' + endpointUrl },
          { ts: nowTimeLabel(), level: 'INFO', source: 'handshake', message: 'MCP initialize OK -> ' + caps.tools.length + ' tools, ' + caps.resources.length + ' resources discovered' }
        ]
      };

      var instance = existing && st ? st.updateMcp(existing.id, mcpPatch) : (st ? st.addMcp(mcpPatch) : mcpPatch);
      if (st && typeof st.appendAuditEvent === 'function') {
        st.appendAuditEvent({
          serverId: server.id,
          serverName: server.name,
          type: 'deploy',
          actor: 'workbench',
          target: instance.name + ' (' + exposedProtocol + ')',
          status: 'ok',
          latencyMs: 1760,
          detail: 'Mock 部署完成 -> ' + instance.endpointUrl
        });
      }
      logConsole('SUCCESS', server.name, 'deploy', '部署成功: ' + instance.name + ' -> ' + instance.endpointUrl + ' (' + instance.toolsCount + ' tools)', 'logs');
      return { ok: true, instance: instance, steps: stepsOut };
    });
  }

  adapter.listUploadedArchives = function (serverInput) {
    var srv = resolveServer(serverInput);
    if (!srv) return Promise.reject(new Error('请先选择目标服务器节点'));
    if (!isLiveMode()) {
      return Promise.resolve({ ok: true, uploadsDir: '/opt/mcp-relay/uploads', files: [] });
    }
    return liveFetch(srv, '/api/mcps/uploads', { method: 'GET', timeoutMs: 12000 }).then(function (res) {
      var d = res.data || {};
      return {
        ok: true,
        uploadsDir: d.uploadsDir || ((srv.deployRoot || '/opt/mcp-relay') + '/uploads'),
        files: Array.isArray(d.files) ? d.files : []
      };
    });
  };

  adapter.uploadArchiveStream = function (serverInput, file, onProgress) {
    var srv = resolveServer(serverInput);
    if (!srv) return Promise.reject(new Error('请先选择目标服务器节点'));
    if (!file) return Promise.reject(new Error('未提供要上传的归档文件'));

    var selfHosted = isSelfHostServer(srv);
    var base = getServerGatewayBaseUrl(srv);
    if (!base && !(selfHosted && isHttpOrigin())) {
      return Promise.reject(new Error('服务器网关地址未配置完整'));
    }
    var cleanPath = '/api/mcps/upload-archive?filename=' + encodeURIComponent(file.name || 'package.tar.gz');
    var url = (selfHosted && isHttpOrigin()) ? (global.location.origin + cleanPath) : (base + cleanPath);

    var authToken = '';
    if (selfHosted) {
      authToken =
        (global.MCPRelay && global.MCPRelay.auth && typeof global.MCPRelay.auth.getSessionToken === 'function' && global.MCPRelay.auth.getSessionToken()) ||
        (srv && srv.token) ||
        (global.MCPRelay && global.MCPRelay.gatewayInfo && global.MCPRelay.gatewayInfo.gatewayToken) ||
        '';
    } else if (srv && srv.token) {
      authToken = srv.token;
    }

    var customHeaders = parseCustomHeaders(srv && srv.customHeaders);

    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      var startMs = Date.now();
      xhr.open('POST', url, true);
      Object.keys(customHeaders).forEach(function (hk) {
        try { xhr.setRequestHeader(hk, customHeaders[hk]); } catch (_) {}
      });
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      if (authToken) {
        xhr.setRequestHeader('Authorization', 'Bearer ' + authToken);
        xhr.setRequestHeader('X-MCP-Relay-Token', authToken);
      }

      if (xhr.upload && typeof onProgress === 'function') {
        xhr.upload.onprogress = function (ev) {
          if (!ev.lengthComputable) return;
          var pct = ev.total > 0 ? Math.min(99, Math.round((ev.loaded / ev.total) * 100)) : 50;
          var elapsedSec = Math.max(0.25, (Date.now() - startMs) / 1000);
          var speedMbps = Number((ev.loaded / (1024 * 1024) / elapsedSec).toFixed(2));
          onProgress({ loaded: ev.loaded, total: ev.total, percent: pct, speedMbps: speedMbps });
        };
      }

      xhr.onload = function () {
        var parsed = {};
        try { parsed = JSON.parse(xhr.responseText || '{}'); } catch (_) {}
        if (xhr.status >= 200 && xhr.status < 300 && parsed && parsed.ok !== false) {
          resolve(parsed);
        } else {
          reject(new Error((parsed && (parsed.error || parsed.message)) || ('流式上传失败 (HTTP ' + xhr.status + ')')));
        }
      };
      xhr.onerror = function () {
        reject(new Error('网络中断，大文件二进制流式上传失败'));
      };
      xhr.onabort = function () {
        reject(new Error('上传已取消'));
      };
      xhr.send(file);
    });
  };

  function runLiveDeploy(server, payload, meta, notifyStep) {
    var st = getStore();
    var deployBody = null;
    var pollTimer = null;
    var pollInFlight = false;
    var deployFinished = false;
    var lastLoggedLine = '';
    var lastActiveStepId = 'extract';

    function stopDeployPolling() {
      deployFinished = true;
      if (pollTimer) {
        global.clearInterval(pollTimer);
        pollTimer = null;
      }
    }

    notifyStep({ id: 'validate', label: '打包与安全校验', status: 'done', detail: meta.sourceLabel, progress: 15 });

    var rawEnv = payload.env && typeof payload.env === 'object' ? Object.assign({}, payload.env) : {};
    var resolvedEnv = (st && typeof st.resolveVaultReferences === 'function') ? st.resolveVaultReferences(rawEnv) : rawEnv;

    var prepareArchivePromise = Promise.resolve(payload.remoteArchivePath || '');
    if (!payload.remoteArchivePath && payload.archiveFile) {
      var fSizeMb = (payload.archiveFile.size / (1024 * 1024)).toFixed(1);
      notifyStep({
        id: 'extract',
        label: '二进制流式直传离线包 (' + fSizeMb + ' MB)',
        status: 'running',
        detail: '准备流式写入服务端磁盘 (零 Base64 膨胀)...',
        progress: 2
      });
      if (st) {
        st.upsertTransfer({
          id: meta.txId,
          name: payload.archiveFile.name || meta.sourceLabel,
          serverName: server.name,
          progress: 2,
          speed: '0 MB/s',
          status: 'uploading'
        });
      }
      prepareArchivePromise = adapter.uploadArchiveStream(server, payload.archiveFile, function (prog) {
        var sentMb = (prog.loaded / (1024 * 1024)).toFixed(1);
        var totMb = (prog.total / (1024 * 1024)).toFixed(1);
        var spd = prog.speedMbps + ' MB/s';
        notifyStep({
          id: 'extract',
          label: '二进制流式直传中',
          status: 'running',
          detail: sentMb + ' MB / ' + totMb + ' MB · ' + spd,
          progress: prog.percent
        });
        if (st) {
          st.upsertTransfer({
            id: meta.txId,
            name: payload.archiveFile.name || meta.sourceLabel,
            serverName: server.name,
            progress: prog.percent,
            speed: spd,
            status: 'uploading'
          });
        }
      }).then(function (upRes) {
        return upRes.remoteArchivePath || '';
      });
    } else {
      notifyStep({
        id: 'extract',
        label: payload.remoteArchivePath ? '挂载已上传归档包并解压' : '上传至远端 Agent 并执行部署流水线',
        status: 'running',
        detail: payload.remoteArchivePath || (getServerGatewayBaseUrl(server) + '/api/mcps/deploy'),
        progress: 45
      });
      if (st) {
        st.upsertTransfer({
          id: meta.txId,
          name: meta.sourceLabel,
          serverName: server.name,
          progress: 40,
          speed: payload.remoteArchivePath ? 'SSH Staged' : 'Streaming...',
          status: 'uploading'
        });
      }
    }

    return prepareArchivePromise.then(function (resolvedRemoteArchivePath) {
      if (payload.archiveFile && resolvedRemoteArchivePath) {
        notifyStep({
          id: 'extract',
          label: '服务端解包与安装初始化中',
          status: 'running',
          detail: '流式上传已完成 -> 正在解压并配置 ' + resolvedRemoteArchivePath,
          progress: 65
        });
      }

      var body = {
        name: meta.cleanName,
        slug: meta.slug,
        version: payload.version || '1.0.0',
        description: payload.description || '',
        sourceType: payload.sourceType || (resolvedRemoteArchivePath ? 'archive' : 'files'),
        files: Array.isArray(payload.files) ? payload.files : [],
        archiveName: payload.archiveName || '',
        archiveBase64: resolvedRemoteArchivePath ? '' : (payload.archiveBase64 || ''),
        remoteArchivePath: resolvedRemoteArchivePath || '',
        transport: meta.transport,
        bridgeMode: meta.bridgeMode,
        upstreamPort: Number(payload.upstreamPort) || 0,
        command: payload.command || 'auto',
        args: Array.isArray(payload.args)
          ? payload.args
          : (typeof payload.args === 'string' && payload.args.trim() ? payload.args.trim().split(/\s+/) : []),
        env: resolvedEnv,
        installCmd: payload.installCmd || '',
        autoRestart: payload.autoRestart !== undefined ? Boolean(payload.autoRestart) : true
      };
      deployBody = body;

      logConsole('INFO', server.name, 'deploy', '正在通过 Live Agent 部署 ' + meta.cleanName + ' ...', 'logs');

      pollTimer = global.setInterval(function () {
        if (deployFinished || pollInFlight) return;
        pollInFlight = true;
        liveFetch(server, '/api/mcps/deploy-progress/' + encodeURIComponent(meta.slug), {
          method: 'GET',
          timeoutMs: 4000
        }).then(
          function (pollRes) {
            pollInFlight = false;
            if (deployFinished) return;
            var prog = pollRes && pollRes.data && pollRes.data.progress;
            if (!prog) return;
            if (Array.isArray(prog.steps)) {
              prog.steps.forEach(function (step) {
                if (!step) return;
                if (step.status === 'running' || step.status === 'done' || step.status === 'error') {
                  if (step.status === 'running' || step.status === 'error') {
                    lastActiveStepId = step.id || lastActiveStepId;
                  }
                  var pct = step.status === 'done'
                    ? 100
                    : (step.id === 'extract' ? 65 : step.id === 'install' ? 78 : step.id === 'start' ? 88 : 94);
                  notifyStep({
                    id: step.id,
                    label: step.label,
                    status: step.status,
                    detail: step.detail || '',
                    durationMs: step.durationMs,
                    progress: pct
                  });
                  if (st && step.status === 'running') {
                    st.upsertTransfer({
                      id: meta.txId,
                      progress: pct,
                      speed: step.id === 'extract' ? 'Extracting...' : (step.id === 'install' ? 'Installing...' : (step.id === 'start' ? 'Starting...' : 'Handshake...')),
                      status: 'uploading'
                    });
                  }
                }
              });
            }
            if (prog.latestLine && prog.latestLine !== lastLoggedLine) {
              lastLoggedLine = prog.latestLine;
              logConsole('INFO', server.name, 'deploy', '[' + meta.slug + '] ' + prog.latestLine, 'logs');
            }
          },
          function () {
            pollInFlight = false;
          }
        );
      }, 1000);

      return liveFetch(server, '/api/mcps/deploy', {
        method: 'POST',
        body: body,
        timeoutMs: 620000
      });
    }).then(
      function (res) {
        stopDeployPolling();
        var data = res.data || {};
        var steps = Array.isArray(data.steps) ? data.steps : [];
        steps.forEach(function (step) {
          notifyStep(step);
        });
        var existing = st ? st.getState().mcps.find(function (m) {
          return m.serverId === server.id && (m.slug === meta.slug || (data.instance && m.remoteId === data.instance.id));
        }) : null;
        var normalized = normalizeLiveMcp(server, data.instance || deployBody || {}, existing);
        // Preserve ${VAULT.*} reference syntax in local workbench state for Vault dependency tracking
        if (rawEnv && Object.keys(rawEnv).length > 0) {
          normalized.env = Object.assign({}, normalized.env || {}, rawEnv);
        }
        var saved = existing && st ? st.updateMcp(existing.id, normalized) : (st ? st.addMcp(normalized) : normalized);
        if (st) {
          st.upsertTransfer({ id: meta.txId, progress: 100, speed: 'Done', status: 'done' });
        }
        logConsole('SUCCESS', server.name, 'deploy', 'Live 部署成功: ' + saved.name + ' -> ' + saved.endpointUrl, 'logs');
        return { ok: true, instance: saved, steps: steps };
      },
      function (err) {
        stopDeployPolling();
        if (err && err.data && Array.isArray(err.data.steps) && err.data.steps.length > 0) {
          err.data.steps.forEach(function (step) {
            notifyStep(step);
          });
        } else {
          notifyStep({ id: lastActiveStepId || 'extract', label: '远端部署失败', status: 'fail', detail: err.message });
        }
        if (st) {
          st.upsertTransfer({ id: meta.txId, status: 'error', speed: 'Failed' });
        }
        logConsole('ERROR', server.name, 'deploy', 'Live 部署失败 (' + meta.cleanName + '): ' + err.message, 'logs');
        throw err;
      }
    );
  }

  /* ---- Cross-Machine Skill Sync APIs ---- */

  adapter.listRemoteSkills = function (server, targetDir) {
    if (!server) return Promise.reject(new Error('请先选择目标服务器节点'));
    var dir = String(targetDir || '~/.claude/skills').trim() || '~/.claude/skills';
    if (isLiveMode()) {
      return liveFetch(server, '/api/skills?targetDir=' + encodeURIComponent(dir), { method: 'GET', timeoutMs: 12000 })
        .then(function (res) {
          var d = res.data || {};
          return { ok: true, targetDir: d.targetDir || dir, resolvedDir: d.resolvedDir || dir, skills: Array.isArray(d.skills) ? d.skills : [] };
        });
    }
    // Mock simulation based on store syncMap
    return sleep(220).then(function () {
      var st = getStore();
      var all = (st && st.getState().skills) || [];
      var list = [];
      all.forEach(function (sk) {
        var entry = sk.syncMap && sk.syncMap[server.id];
        if (entry) {
          list.push({
            slug: sk.slug,
            name: sk.name,
            version: sk.version,
            description: sk.description,
            tags: sk.tags || [],
            hash: entry.hash || sk.hash,
            fileCount: (sk.files || []).length,
            totalBytes: sk.totalBytes || 0,
            updatedAt: entry.syncedAt || sk.updatedAt
          });
        }
      });
      return { ok: true, targetDir: dir, resolvedDir: '/root/' + dir.replace(/^~\/?/, ''), skills: list };
    });
  };

  adapter.pushSkillsToServer = function (server, skills, targetDirs) {
    if (!server) return Promise.reject(new Error('请先选择目标服务器节点'));
    var list = Array.isArray(skills) ? skills : [skills];
    var dirs = Array.isArray(targetDirs) && targetDirs.length > 0 ? targetDirs : ['~/.claude/skills'];
    var st = getStore();

    if (isLiveMode()) {
      logConsole('INFO', server.name, 'skill-sync', '正在推送 ' + list.length + ' 个 Skill 至 ' + dirs.join(', ') + ' ...', 'logs');
      return liveFetch(server, '/api/skills/push', {
        method: 'POST',
        body: {
          targetDirs: dirs,
          skills: list.map(function (sk) {
            return { slug: sk.slug, files: sk.files || [] };
          })
        },
        timeoutMs: 30000
      }).then(function (res) {
        var data = res.data || {};
        var results = Array.isArray(data.results) ? data.results : [];
        if (st && typeof st.upsertSkillSync === 'function') {
          list.forEach(function (sk) {
            var matched = results.find(function (r) { return r.slug === sk.slug; });
            st.upsertSkillSync(sk.id, server.id, {
              hash: (matched && matched.hash) || sk.hash,
              targetDirs: dirs.slice(),
              syncedAt: (matched && matched.syncedAt) || new Date().toISOString()
            });
          });
        }
        logConsole('SUCCESS', server.name, 'skill-sync', '已推送 ' + list.length + ' 个 Skill 至 ' + server.name + ' (' + dirs.length + ' 个目标目录)', 'logs');
        return { ok: true, results: results };
      });
    }

    return sleep(360).then(function () {
      var nowIso = new Date().toISOString();
      var results = [];
      list.forEach(function (sk) {
        if (st && typeof st.upsertSkillSync === 'function') {
          st.upsertSkillSync(sk.id, server.id, { hash: sk.hash, targetDirs: dirs.slice(), syncedAt: nowIso });
        }
        dirs.forEach(function (d) {
          results.push({ slug: sk.slug, targetDir: d, hash: sk.hash, filesWritten: (sk.files || []).length, syncedAt: nowIso });
        });
      });
      logConsole('SUCCESS', server.name, 'skill-sync', '[Mock] 已推送 ' + list.length + ' 个 Skill 至 ' + server.name + ' (' + dirs.join(', ') + ')', 'logs');
      return { ok: true, results: results };
    });
  };

  adapter.pullSkillFromServer = function (server, slug, targetDir) {
    if (!server) return Promise.reject(new Error('请先选择目标服务器节点'));
    var dir = String(targetDir || '~/.claude/skills').trim() || '~/.claude/skills';
    var st = getStore();
    if (isLiveMode()) {
      return liveFetch(server, '/api/skills/pull', {
        method: 'POST',
        body: { slug: slug, targetDir: dir },
        timeoutMs: 20000
      }).then(function (res) {
        var sk = res.data && res.data.skill;
        if (!sk) throw new Error('远端未返回 Skill 内容');
        var saved = st && typeof st.addSkill === 'function' ? st.addSkill(sk) : sk;
        if (st && typeof st.upsertSkillSync === 'function') {
          st.upsertSkillSync(saved.id, server.id, { hash: saved.hash, targetDirs: [dir], syncedAt: new Date().toISOString() });
        }
        logConsole('SUCCESS', server.name, 'skill-sync', '已从 ' + server.name + ' 拉取 Skill: ' + saved.slug, 'logs');
        return { ok: true, skill: saved };
      });
    }

    return sleep(260).then(function () {
      var existing = st && st.getState().skills.find(function (s) { return s.slug === slug; });
      if (!existing) throw new Error('Mock 节点上未找到 Skill: ' + slug);
      if (st && typeof st.upsertSkillSync === 'function') {
        st.upsertSkillSync(existing.id, server.id, { hash: existing.hash, targetDirs: [dir], syncedAt: new Date().toISOString() });
      }
      logConsole('SUCCESS', server.name, 'skill-sync', '[Mock] 已拉取 Skill: ' + slug, 'logs');
      return { ok: true, skill: existing };
    });
  };

  adapter.deleteRemoteSkill = function (server, slug, targetDir) {
    if (!server) return Promise.reject(new Error('请先选择目标服务器节点'));
    var dir = String(targetDir || '~/.claude/skills').trim() || '~/.claude/skills';
    var st = getStore();
    if (isLiveMode()) {
      return liveFetch(server, '/api/skills/' + encodeURIComponent(slug) + '?targetDir=' + encodeURIComponent(dir), {
        method: 'DELETE',
        timeoutMs: 12000
      }).then(function () {
        if (st && typeof st.upsertSkillSync === 'function') {
          st.upsertSkillSync(slug, server.id, null);
        }
        return { ok: true, deletedSlug: slug };
      });
    }
    return sleep(200).then(function () {
      if (st && typeof st.upsertSkillSync === 'function') {
        st.upsertSkillSync(slug, server.id, null);
      }
      return { ok: true, deletedSlug: slug };
    });
  };

  /* ---- Extended Modules APIs (Agent Configs, Vault Rotation, Cron, Ops, Audit, Alerts) ---- */

  var mockOpsFilesStore = {};

  adapter.pushAgentConfigToServer = function (serverInput, payload) {
    var server = resolveServer(serverInput);
    if (!server) return Promise.reject(new Error('请先选择目标服务器节点'));
    var body = payload || {};
    var files = Array.isArray(body.files) ? body.files : [];
    var targetDirs = Array.isArray(body.targetDirs) && body.targetDirs.length ? body.targetDirs : ['~'];

    if (isLiveMode()) {
      logConsole('INFO', server.name, 'agent-configs', '正在推送 ' + files.length + ' 份 Agent 配置文件至 ' + server.name + ' ...', 'logs');
      return liveFetch(server, '/api/agent-configs/push', {
        method: 'POST',
        body: { files: files, targetDirs: targetDirs },
        timeoutMs: 20000
      }).then(function (res) {
        var d = res.data || {};
        logConsole('SUCCESS', server.name, 'agent-configs', '已推送 ' + files.length + ' 份配置至 ' + server.name, 'logs');
        return { ok: true, written: Array.isArray(d.written) ? d.written : [], syncedAt: d.syncedAt || new Date().toISOString() };
      });
    }

    return sleep(280).then(function () {
      var nowIso = new Date().toISOString();
      var written = [];
      targetDirs.forEach(function (dir) {
        files.forEach(function (f) {
          var p = String(f.path || 'CLAUDE.md');
          written.push({ path: dir === '~' ? ('~/' + p.replace(/^~\//, '')) : (dir.replace(/\/+$/, '') + '/' + p.replace(/^\/+/, '')), bytes: String(f.content || '').length });
        });
      });
      logConsole('SUCCESS', server.name, 'agent-configs', '[Mock] 已推送 ' + written.length + ' 个配置文件至 ' + server.name, 'logs');
      return { ok: true, written: written, syncedAt: nowIso };
    });
  };

  adapter.updateMcpEnvAndRestart = function (serverInput, mcpId, envPatch) {
    var server = resolveServer(serverInput);
    var st = getStore();
    var mcp = findStoredMcp(mcpId);
    if (!server && mcp && st) server = st.getServerById(mcp.serverId);
    if (!server) return Promise.reject(new Error('无法确定 MCP 所属服务器节点'));

    var patchObj = envPatch && typeof envPatch === 'object' ? Object.assign({}, envPatch) : {};
    var resolvedPatch = (st && typeof st.resolveVaultReferences === 'function')
      ? st.resolveVaultReferences(patchObj)
      : patchObj;

    if (isLiveMode()) {
      var remoteId = encodeURIComponent(getRemoteMcpId(mcpId));
      return liveFetch(server, '/api/mcps/' + remoteId + '/env', {
        method: 'POST',
        body: { env: resolvedPatch, restart: true },
        timeoutMs: 30000
      }).then(function (res) {
        var d = res.data || {};
        if (st && mcp) {
          var nextEnv = Object.assign({}, mcp.env || {}, patchObj);
          var inst = d.instance ? normalizeLiveMcp(server, d.instance, mcp) : null;
          st.updateMcp(mcp.id, Object.assign({}, inst || {}, { env: nextEnv }));
        }
        logConsole('SUCCESS', server.name, 'vault', '已更新环境变量并热重启: ' + ((mcp && mcp.name) || mcpId), 'logs');
        return { ok: true, instance: (mcp && st) ? st.getMcpById(mcp.id) : (d.instance || null), restarted: true };
      });
    }

    return sleep(320).then(function () {
      if (!mcp) return { ok: false, error: '未找到目标 MCP 实例' };
      var nextEnv = Object.assign({}, mcp.env || {}, patchObj);
      var newPid = mcp.status === 'stopped' ? null : (14000 + Math.floor(Math.random() * 32000));
      var updated = st.updateMcp(mcp.id, { env: nextEnv, pid: newPid, status: mcp.status === 'stopped' ? 'stopped' : 'running', uptimeSec: 1 });
      st.appendMcpLog(mcp.id, { level: 'INFO', source: 'vault', message: 'Env rotated (' + Object.keys(patchObj).join(', ') + ') and restarted (PID ' + (newPid || '-') + ')' });
      if (typeof st.appendAuditEvent === 'function') {
        st.appendAuditEvent({
          serverId: server.id,
          serverName: server.name,
          type: 'lifecycle',
          actor: 'vault-rotation',
          target: mcp.name,
          status: 'ok',
          latencyMs: 310,
          detail: '密钥轮换完成并热重启 (' + Object.keys(patchObj).join(', ') + ')'
        });
      }
      logConsole('SUCCESS', server.name, 'vault', '[Mock] 已更新环境变量并重启 ' + mcp.name, 'logs');
      return { ok: true, instance: updated, restarted: true };
    });
  };

  adapter.listCronJobs = function (serverInput) {
    var server = resolveServer(serverInput);
    var st = getStore();
    if (!server) return Promise.resolve({ ok: true, jobs: [] });
    if (isLiveMode()) {
      return liveFetch(server, '/api/cron', { method: 'GET', timeoutMs: 10000 }).then(function (res) {
        var jobs = Array.isArray(res.data && res.data.jobs) ? res.data.jobs : [];
        return { ok: true, jobs: jobs };
      });
    }
    return sleep(150).then(function () {
      var jobs = (st ? st.getState().cronJobs || [] : []).filter(function (j) { return j.serverId === server.id; });
      return { ok: true, jobs: jobs };
    });
  };

  adapter.saveCronJob = function (serverInput, job) {
    var server = resolveServer(serverInput);
    var st = getStore();
    var jobObj = Object.assign({}, job || {});
    if (server && !jobObj.serverId) jobObj.serverId = server.id;

    if (isLiveMode() && server) {
      return liveFetch(server, '/api/cron', { method: 'POST', body: jobObj, timeoutMs: 15000 }).then(function (res) {
        var savedRemote = (res.data && res.data.job) || jobObj;
        var saved = st && typeof st.addCronJob === 'function' ? st.addCronJob(Object.assign({}, savedRemote, { serverId: server.id })) : savedRemote;
        logConsole('SUCCESS', server.name, 'cron', '已同步定时任务至远端 Agent: ' + saved.name, 'logs');
        return { ok: true, job: saved };
      });
    }

    return sleep(180).then(function () {
      var saved = st && typeof st.addCronJob === 'function' ? st.addCronJob(jobObj) : jobObj;
      logConsole('SUCCESS', (server && server.name) || 'local', 'cron', '[Mock] 已保存定时任务: ' + saved.name, 'logs');
      return { ok: true, job: saved };
    });
  };

  adapter.deleteCronJob = function (serverInput, jobId) {
    var server = resolveServer(serverInput);
    var st = getStore();
    if (isLiveMode() && server) {
      return liveFetch(server, '/api/cron/' + encodeURIComponent(jobId), { method: 'DELETE', timeoutMs: 10000 }).then(function () {
        if (st && typeof st.deleteCronJob === 'function') st.deleteCronJob(jobId);
        logConsole('WARN', server.name, 'cron', '已从远端删除定时任务: ' + jobId, 'logs');
        return { ok: true, deletedId: jobId };
      });
    }
    return sleep(140).then(function () {
      if (st && typeof st.deleteCronJob === 'function') st.deleteCronJob(jobId);
      return { ok: true, deletedId: jobId };
    });
  };

  adapter.runCronJobNow = function (serverInput, jobId) {
    var server = resolveServer(serverInput);
    var st = getStore();
    var job = st ? (st.getState().cronJobs || []).find(function (j) { return j.id === jobId; }) : null;
    if (!server && job && st) server = st.getServerById(job.serverId);

    if (isLiveMode() && server) {
      return liveFetch(server, '/api/cron/' + encodeURIComponent(jobId) + '/run', { method: 'POST', timeoutMs: 60000 }).then(function (res) {
        var d = res.data || {};
        if (st && job && typeof st.updateCronJob === 'function') {
          st.updateCronJob(job.id, {
            lastRunAt: d.ranAt || new Date().toISOString(),
            lastStatus: d.ok === false ? 'error' : 'ok',
            lastLatencyMs: d.latencyMs || res.elapsed,
            lastOutput: typeof d.output === 'string' ? d.output : JSON.stringify(d.results || d, null, 2),
            runCount: (Number(job.runCount) || 0) + 1
          });
        }
        logConsole(d.ok === false ? 'ERROR' : 'SUCCESS', server.name, 'cron', '立即执行定时任务 ' + ((job && job.name) || jobId) + ' (' + (d.latencyMs || res.elapsed) + 'ms)', 'logs');
        return { ok: d.ok !== false, latencyMs: d.latencyMs || res.elapsed, results: d.results || [], output: d.output || JSON.stringify(d.results || d, null, 2) };
      });
    }

    return sleep(340).then(function () {
      if (!job) return { ok: false, error: '未找到定时任务' };
      var steps = Array.isArray(job.steps) ? job.steps : [];
      var results = steps.map(function (step) {
        var mcp = st ? (st.getState().mcps.find(function (m) { return m.id === step.mcpId || m.slug === step.mcpSlug; })) : null;
        return {
          mcpSlug: step.mcpSlug || (mcp && mcp.slug) || 'mcp',
          toolName: step.toolName || 'ping',
          ok: true,
          latencyMs: 25 + Math.floor(Math.random() * 40),
          result: synthesizeMockToolResult(server || { name: 'mock-node' }, mcp || { name: step.mcpSlug || 'mcp', endpointUrl: '' }, step.toolName, step.arguments || {})
        };
      });
      var totalMs = results.reduce(function (acc, r) { return acc + r.latencyMs; }, 0) || 32;
      var outputStr = JSON.stringify(results.map(function (r) { return { tool: r.mcpSlug + '::' + r.toolName, ok: r.ok, latencyMs: r.latencyMs }; }), null, 2);
      if (st && typeof st.updateCronJob === 'function') {
        st.updateCronJob(job.id, {
          lastRunAt: new Date().toISOString(),
          lastStatus: 'ok',
          lastLatencyMs: totalMs,
          lastOutput: outputStr,
          runCount: (Number(job.runCount) || 0) + 1
        });
      }
      if (st && typeof st.appendAuditEvent === 'function') {
        st.appendAuditEvent({
          serverId: (server && server.id) || job.serverId || '',
          serverName: (server && server.name) || 'mock',
          type: 'cron',
          actor: 'manual-trigger',
          target: job.name,
          status: 'ok',
          latencyMs: totalMs,
          detail: '手动触发完成 (' + results.length + ' 步)'
        });
      }
      logConsole('SUCCESS', (server && server.name) || 'mock', 'cron', '[Mock] 定时任务执行完成: ' + job.name + ' (' + totalMs + 'ms)', 'logs');
      return { ok: true, latencyMs: totalMs, results: results, output: outputStr };
    });
  };

  adapter.fetchNodeMetrics = function (serverInput) {
    var server = resolveServer(serverInput);
    var st = getStore();
    if (!server) return Promise.reject(new Error('请先选择目标服务器节点'));

    if (isLiveMode()) {
      return liveFetch(server, '/api/ops/metrics', { method: 'GET', timeoutMs: 10000 }).then(function (res) {
        return Object.assign({ ok: true }, res.data || {});
      });
    }

    return sleep(180).then(function () {
      var hosted = (st ? st.getState().mcps : []).filter(function (m) { return m.serverId === server.id; });
      var isOff = server.agentState === 'offline';
      var cpuPct = isOff ? 0 : Number((14 + Math.random() * 26).toFixed(1));
      var memTotalMb = 8192;
      var memUsedMb = isOff ? 0 : (2400 + Math.floor(Math.random() * 1400));
      var diskTotalGb = 200;
      var diskFreeGb = Number(server.diskFreeGb) || 64.2;
      return {
        ok: !isOff,
        hostname: server.name,
        platform: 'linux x64',
        cpuCores: 4,
        cpuPct: cpuPct,
        loadavg: isOff ? [0, 0, 0] : [Number((0.35 + Math.random() * 0.6).toFixed(2)), 0.52, 0.48],
        memTotalMb: memTotalMb,
        memUsedMb: memUsedMb,
        memPct: isOff ? 0 : Number(((memUsedMb / memTotalMb) * 100).toFixed(1)),
        diskTotalGb: diskTotalGb,
        diskFreeGb: diskFreeGb,
        diskUsedPct: Number((((diskTotalGb - diskFreeGb) / diskTotalGb) * 100).toFixed(1)),
        uptimeSec: isOff ? 0 : (86400 * 14 + Math.floor(Date.now() / 1000) % 86400),
        agentRssMb: isOff ? 0 : 44,
        processes: hosted.map(function (m) {
          return {
            id: m.id,
            slug: m.slug,
            name: m.name,
            status: m.status,
            pid: m.pid,
            cpuPct: m.status === 'running' ? (m.cpuPct || 3.2) : 0,
            memoryMb: m.status === 'running' ? (m.memoryMb || 48) : 0,
            uptimeSec: m.status === 'running' ? (m.uptimeSec || 3600) : 0
          };
        }),
        ts: new Date().toISOString()
      };
    });
  };

  adapter.listRemoteOpsFiles = function (serverInput, dir) {
    var server = resolveServer(serverInput);
    if (!server) return Promise.reject(new Error('请先选择目标服务器节点'));
    var reqDir = String(dir || '').trim();
    if (isLiveMode()) {
      return liveFetch(server, '/api/ops/files?dir=' + encodeURIComponent(reqDir), { method: 'GET', timeoutMs: 10000 }).then(function (res) {
        return Object.assign({ ok: true }, res.data || {});
      });
    }
    return sleep(150).then(function () {
      var root = server.deployRoot || '/opt/mcp-relay';
      var baseDir = reqDir || root;
      var entries = [
        { name: 'agent-config.json', path: baseDir.replace(/\/+$/, '') + '/agent-config.json', type: 'file', size: 428, mtime: new Date().toISOString() },
        { name: 'registry.json', path: baseDir.replace(/\/+$/, '') + '/registry.json', type: 'file', size: 2840, mtime: new Date().toISOString() },
        { name: 'cron-jobs.json', path: baseDir.replace(/\/+$/, '') + '/cron-jobs.json', type: 'file', size: 1120, mtime: new Date().toISOString() },
        { name: '.env', path: baseDir.replace(/\/+$/, '') + '/.env', type: 'file', size: 196, mtime: new Date().toISOString() },
        { name: 'instances', path: baseDir.replace(/\/+$/, '') + '/instances', type: 'dir', size: 0, mtime: new Date().toISOString() }
      ];
      return { ok: true, dir: baseDir, entries: entries };
    });
  };

  adapter.readRemoteOpsFile = function (serverInput, filePath) {
    var server = resolveServer(serverInput);
    if (!server) return Promise.reject(new Error('请先选择目标服务器节点'));
    if (isLiveMode()) {
      return liveFetch(server, '/api/ops/file?path=' + encodeURIComponent(filePath), { method: 'GET', timeoutMs: 12000 }).then(function (res) {
        return Object.assign({ ok: true }, res.data || {});
      });
    }
    return sleep(140).then(function () {
      var key = server.id + '::' + filePath;
      if (Object.prototype.hasOwnProperty.call(mockOpsFilesStore, key)) {
        return { ok: true, path: filePath, content: mockOpsFilesStore[key], bytes: mockOpsFilesStore[key].length };
      }
      var content = filePath.indexOf('.env') >= 0
        ? 'NODE_ENV=production\nLOG_LEVEL=info\nTZ=Asia/Shanghai\nMCP_RELAY_PORT=' + (server.gatewayPort || 8443) + '\n'
        : JSON.stringify({ node: server.name, deployRoot: server.deployRoot || '/opt/mcp-relay', port: server.gatewayPort || 8443, cors: true, updatedAt: new Date().toISOString() }, null, 2);
      return { ok: true, path: filePath, content: content, bytes: content.length };
    });
  };

  adapter.writeRemoteOpsFile = function (serverInput, filePath, content) {
    var server = resolveServer(serverInput);
    if (!server) return Promise.reject(new Error('请先选择目标服务器节点'));
    if (isLiveMode()) {
      return liveFetch(server, '/api/ops/file', {
        method: 'PUT',
        body: { path: filePath, content: String(content || '') },
        timeoutMs: 15000
      }).then(function (res) {
        logConsole('SUCCESS', server.name, 'ops', '已保存远端文件: ' + filePath, 'logs');
        return Object.assign({ ok: true }, res.data || {});
      });
    }
    return sleep(180).then(function () {
      var str = String(content || '');
      mockOpsFilesStore[server.id + '::' + filePath] = str;
      logConsole('SUCCESS', server.name, 'ops', '[Mock] 已保存远端文件: ' + filePath + ' (' + str.length + ' B)', 'logs');
      return { ok: true, path: filePath, bytes: str.length };
    });
  };

  adapter.execNodePresetCmd = function (serverInput, presetId) {
    var server = resolveServer(serverInput);
    if (!server) return Promise.reject(new Error('请先选择目标服务器节点'));
    if (isLiveMode()) {
      return liveFetch(server, '/api/ops/exec', {
        method: 'POST',
        body: { presetId: presetId },
        timeoutMs: 20000
      }).then(function (res) {
        logConsole('INFO', server.name, 'ops', '执行快捷运维命令 [' + presetId + '] -> exit ' + ((res.data && res.data.exitCode) || 0), 'logs');
        return Object.assign({ ok: true }, res.data || {});
      });
    }
    return sleep(240).then(function () {
      var mockOutputs = {
        'df-h': 'Filesystem      Size  Used Avail Use% Mounted on\n/dev/vda1       200G  136G   64G  68% /\ntmpfs           4.0G   12M  4.0G   1% /dev/shm',
        'free-m': '               total        used        free      shared  buff/cache   available\nMem:            8192        2840        1910         124        3442        4960\nSwap:           2048           0        2048',
        'uptime': ' 14:28:11 up 14 days,  6:42,  1 user,  load average: 0.42, 0.51, 0.48',
        'ps-node': 'USER       PID %CPU %MEM    VSZ   RSS COMMAND\nroot     18102  0.8  0.5 842100 45120 node /opt/mcp-relay/agent/server.mjs\nroot     18422  4.2  0.6 781220 49152 node dist/index.js /data/workspace',
        'docker-ps': 'CONTAINER ID   IMAGE            STATUS          PORTS                    NAMES\n9a2f8c1d4b0e   node:22-alpine   Up 14 days      0.0.0.0:8443->8443/tcp   mcp-relay-agent',
        'pm2-list': '┌────┬─────────────────┬─────────┬──────┬──────────┐\n│ id │ name            │ status  │ cpu  │ memory   │\n├────┼─────────────────┼─────────┼──────┼──────────┤\n│ 0  │ mcp-relay-agent │ online  │ 0.6% │ 44.2mb   │\n└────┴─────────────────┴─────────┴──────┴──────────┘',
        'nginx-test': 'nginx: the configuration file /etc/nginx/nginx.conf syntax is ok\nnginx: configuration file /etc/nginx/nginx.conf test is successful',
        'ss-ports': 'State   Recv-Q  Send-Q  Local Address:Port   Peer Address:Port  Process\nLISTEN  0       511     0.0.0.0:8443         0.0.0.0:*          users:(("node",pid=18102,fd=21))\nLISTEN  0       128     0.0.0.0:22           0.0.0.0:*          users:(("sshd",pid=912,fd=3))'
      };
      if (!Object.prototype.hasOwnProperty.call(mockOutputs, presetId)) {
        return Promise.reject(new Error('不允许执行未在安全白名单内的命令预设: ' + presetId));
      }
      return { ok: true, presetId: presetId, exitCode: 0, stdout: mockOutputs[presetId], stderr: '', durationMs: 42 };
    });
  };

  adapter.fetchAuditEvents = function (serverInput, limit, opts) {
    var server = resolveServer(serverInput);
    var st = getStore();
    var lim = Math.min(500, Math.max(10, Number(limit) || 200));
    var silent = Boolean(opts && opts.silent);

    if (isLiveMode() && server) {
      return liveFetch(server, '/api/audit?limit=' + lim, { method: 'GET', timeoutMs: 10000 }).then(function (res) {
        var rawEvents = Array.isArray(res.data && res.data.events) ? res.data.events : [];
        var normalized = rawEvents.map(function (ev) {
          return Object.assign({}, ev, { serverId: ev.serverId || server.id, serverName: ev.serverName || server.name });
        });
        if (st && typeof st.setAuditEvents === 'function') {
          var prevSkip = Boolean(global.__mcpRelaySkipNextCloudAutoPush);
          try {
            if (silent) global.__mcpRelaySkipNextCloudAutoPush = true;
            var existing = (st.getState().auditEvents || []).filter(function (e) { return e.serverId !== server.id; });
            st.setAuditEvents(normalized.concat(existing));
          } finally {
            global.__mcpRelaySkipNextCloudAutoPush = prevSkip;
          }
        }
        return { ok: true, events: normalized };
      });
    }

    return sleep(140).then(function () {
      var all = (st ? st.getState().auditEvents : []) || [];
      var filtered = server ? all.filter(function (e) { return !e.serverId || e.serverId === server.id; }) : all;
      return { ok: true, events: filtered.slice(0, lim) };
    });
  };

  adapter.sendAlertWebhookTest = function (serverInput, webhook, samplePayload) {
    var server = resolveServer(serverInput);
    var st = getStore();
    var wh = Object.assign({}, webhook || {});
    if (st && typeof st.resolveVaultReferences === 'function') {
      if (wh.secret) wh.secret = st.resolveVaultReferences(wh.secret);
      if (wh.url) wh.url = st.resolveVaultReferences(wh.url);
    }
    var payload = samplePayload || {
      title: 'MCP Relay 测试告警',
      severity: 'info',
      message: '这是一条来自 MCP Relay Workbench 的测试告警通知，用于验证通道连通性。',
      node: (server && server.name) || 'workbench',
      ts: new Date().toISOString()
    };

    if (isLiveMode() && server) {
      return liveFetch(server, '/api/alerts/test', {
        method: 'POST',
        body: { webhook: wh, samplePayload: payload },
        timeoutMs: 15000
      }).then(function (res) {
        var d = res.data || {};
        var statusText = 'HTTP ' + (d.httpStatus || 200) + ' (' + (d.latencyMs || res.elapsed) + 'ms)';
        if (st && webhook && webhook.id && typeof st.updateAlertWebhook === 'function') {
          st.updateAlertWebhook(webhook.id, { lastSentAt: new Date().toISOString(), lastStatus: statusText });
        }
        logConsole('SUCCESS', server.name, 'alerts', '测试告警推送成功 [' + (wh.name || wh.channel) + '] -> ' + statusText, 'logs');
        return { ok: true, httpStatus: d.httpStatus || 200, latencyMs: d.latencyMs || res.elapsed, responsePreview: d.responsePreview || 'OK' };
      });
    }

    return sleep(260).then(function () {
      if (!wh.url || !/^https?:\/\//i.test(wh.url)) {
        return Promise.reject(new Error('Webhook URL 必须以 http:// 或 https:// 开头'));
      }
      var statusText = '200 OK (Mock 模拟送达)';
      if (st && webhook && webhook.id && typeof st.updateAlertWebhook === 'function') {
        st.updateAlertWebhook(webhook.id, { lastSentAt: new Date().toISOString(), lastStatus: statusText });
      }
      logConsole('SUCCESS', (server && server.name) || 'mock', 'alerts', '[Mock] 已推送测试告警至 ' + (wh.name || wh.channel), 'logs');
      return { ok: true, httpStatus: 200, latencyMs: 84, responsePreview: '{"code":0,"msg":"success (mock)"}' };
    });
  };

  /* ---- Remote Agent One-Click Self-Update & Restart ---- */

  adapter.DEFAULT_UPDATE_SOURCE_BASE = 'https://raw.githubusercontent.com/pytorchzero/mcp-relay-workbench/main/agent';

  adapter.checkAgentUpdate = function (serverInput, sourceBase) {
    var server = resolveServer(serverInput);
    if (!server) return Promise.reject(new Error('请先选择目标服务器节点'));
    var base = String(sourceBase || adapter.DEFAULT_UPDATE_SOURCE_BASE).trim().replace(/\/+$/, '');

    if (isLiveMode()) {
      return liveFetch(server, '/api/agent/check-update?sourceBase=' + encodeURIComponent(base), {
        method: 'GET',
        timeoutMs: 20000
      }).then(function (res) {
        var d = res.data || {};
        logConsole(
          d.hasUpdate ? 'WARN' : 'INFO',
          server.name,
          'self-update',
          d.hasUpdate
            ? ('检测到新版本可用: v' + (d.currentVersion || '?') + ' → v' + (d.remoteVersion || '?'))
            : ('当前已是最新版本 v' + (d.currentVersion || '?')),
          'logs'
        );
        return Object.assign({ ok: true }, d);
      });
    }

    return sleep(260).then(function () {
      var curVer = server.agentVersion || '1.2.0';
      var remoteVer = '1.3.0';
      var hasUpdate = curVer !== remoteVer;
      return {
        ok: true,
        sourceBase: base,
        currentVersion: curVer,
        remoteVersion: remoteVer,
        hasUpdate: hasUpdate,
        supervisor: server.processManager || 'systemd',
        files: [
          { name: 'server.mjs', localHash: hasUpdate ? 'a1b2c3d4e5f6' : 'f9e8d7c6b5a4', remoteHash: 'f9e8d7c6b5a4', changed: hasUpdate, remoteBytes: 128400 },
          { name: 'stdio-bridge.mjs', localHash: '887766554433', remoteHash: '887766554433', changed: false, remoteBytes: 24600 }
        ],
        checkedAt: new Date().toISOString()
      };
    });
  };

  adapter.selfUpdateAgent = function (serverInput, options, onStep) {
    var server = resolveServer(serverInput);
    var st = getStore();
    if (!server) return Promise.reject(new Error('请先选择目标服务器节点'));
    var opts = options || {};
    var base = String(opts.sourceBase || adapter.DEFAULT_UPDATE_SOURCE_BASE).trim().replace(/\/+$/, '');
    var autoRestart = opts.autoRestart !== false;
    var notifyStep = function (step) {
      if (typeof onStep === 'function') {
        try { onStep(step); } catch (e) {}
      }
    };

    if (!isLiveMode()) {
      var prevVer = server.agentVersion || '1.2.0';
      var nextVer = '1.3.0';
      var stages = [
        { id: 'fetch', label: '从更新源拉取最新 Agent 源码', detail: base + ' (server.mjs, stdio-bridge.mjs)' },
        { id: 'verify', label: '执行 node --check 语法与完整性预检', detail: '全部模块语法校验通过，已自动备份旧版本' },
        { id: 'swap', label: '原子替换远端 Agent 核心文件', detail: 'v' + prevVer + ' → v' + nextVer + ' 写入完成' },
        { id: 'restart', label: '触发 Agent 平滑重启并等待恢复在线', detail: '健康探测 /api/health 200 OK (v' + nextVer + ')' }
      ];
      var chain = Promise.resolve();
      stages.forEach(function (stage) {
        chain = chain.then(function () {
          notifyStep({ id: stage.id, label: stage.label, status: 'running', detail: '执行中...' });
          return sleep(320).then(function () {
            notifyStep({ id: stage.id, label: stage.label, status: 'done', detail: stage.detail });
          });
        });
      });
      return chain.then(function () {
        if (st && server.id) {
          st.updateServer(server.id, {
            agentState: 'ready',
            agentVersion: nextVer,
            lastCheckedAt: new Date().toISOString()
          });
          if (typeof st.appendAuditEvent === 'function') {
            st.appendAuditEvent({
              serverId: server.id,
              serverName: server.name,
              type: 'lifecycle',
              actor: 'self-update',
              target: 'mcp-relay-agent',
              status: 'ok',
              latencyMs: 1280,
              detail: '[Mock] 在线更新完成 v' + prevVer + ' → v' + nextVer
            });
          }
        }
        logConsole('SUCCESS', server.name, 'self-update', '[Mock] Agent 已完成自更新并重启 (v' + nextVer + ')', 'logs');
        return {
          ok: true,
          previousVersion: prevVer,
          nextVersion: nextVer,
          supervisor: server.processManager || 'systemd',
          restarting: autoRestart,
          recovered: true
        };
      });
    }

    // Live Mode: POST /api/agent/self-update -> poll /api/health until recovered
    notifyStep({ id: 'fetch', label: '从更新源拉取并校验最新 Agent 源码', status: 'running', detail: base });
    logConsole('INFO', server.name, 'self-update', '正在触发远端 Agent 一键自更新 (' + base + ') ...', 'logs');

    return liveFetch(server, '/api/agent/self-update', {
      method: 'POST',
      body: { sourceBase: base, autoRestart: autoRestart },
      timeoutMs: 45000
    }).then(
      function (res) {
        var d = res.data || {};
        notifyStep({
          id: 'fetch',
          label: '从更新源拉取并校验最新 Agent 源码',
          status: 'done',
          detail: '拉取 ' + ((d.updatedFiles && d.updatedFiles.length) || 2) + ' 个文件并通过 node --check'
        });
        notifyStep({
          id: 'swap',
          label: '已备份旧版本并替换核心文件',
          status: 'done',
          detail: 'v' + (d.previousVersion || '?') + ' → v' + (d.nextVersion || '?') + ' · 托管模式: ' + (d.supervisor || 'standalone')
        });

        if (!autoRestart) {
          if (st && server.id && d.nextVersion) {
            st.updateServer(server.id, { agentVersion: d.nextVersion });
          }
          return Object.assign({ ok: true, recovered: true }, d);
        }

        notifyStep({
          id: 'restart',
          label: '等待远端 Agent 重启并恢复 /api/health',
          status: 'running',
          detail: '进程平滑重启中，自动轮询健康检查...'
        });

        var deadline = Date.now() + 20000;
        function pollHealth() {
          return sleep(900).then(function () {
            return liveFetch(server, '/api/health', { method: 'GET', timeoutMs: 3000 }).then(
              function (hRes) {
                var h = hRes.data || {};
                var liveVer = h.agentVersion || d.nextVersion || server.agentVersion;
                notifyStep({
                  id: 'restart',
                  label: '远端 Agent 已重启恢复在线',
                  status: 'done',
                  detail: 'v' + liveVer + ' · RTT ' + hRes.elapsed + 'ms · uptime ' + (h.uptimeSec || 0) + 's'
                });
                if (st && server.id) {
                  st.updateServer(server.id, {
                    agentState: 'ready',
                    agentVersion: liveVer,
                    latencyMs: hRes.elapsed,
                    lastCheckedAt: new Date().toISOString()
                  });
                }
                logConsole('SUCCESS', server.name, 'self-update', '远端 Agent 自更新并重启恢复成功 (v' + liveVer + ')', 'logs');
                return Object.assign({ ok: true, recovered: true, liveVersion: liveVer }, d);
              },
              function () {
                if (Date.now() < deadline) return pollHealth();
                notifyStep({
                  id: 'restart',
                  label: '文件已更新，等待守护进程拉起超时',
                  status: 'warn',
                  detail: '请稍后点击「测试连接」确认，或检查 systemd/Docker 日志'
                });
                logConsole('WARN', server.name, 'self-update', '文件已替换，但 20s 内未检测到恢复响应，请稍后重试健康检测', 'logs');
                return Object.assign({ ok: true, recovered: false }, d);
              }
            );
          });
        }

        return pollHealth();
      },
      function (err) {
        notifyStep({ id: 'fetch', label: '远端自更新失败（原文件已保持未改动）', status: 'fail', detail: err.message });
        logConsole('ERROR', server.name, 'self-update', '自更新失败: ' + err.message, 'logs');
        throw err;
      }
    );
  };

  /* ---- Server-Proxied Multi-Provider AI Diagnostics APIs ---- */

  function resolveProviderApiKey(provider) {
    var rawKey = (provider && typeof provider.apiKey === 'string') ? provider.apiKey.trim() : '';
    if (!rawKey) return '';
    var st = getStore();
    if (st && typeof st.resolveVaultReferences === 'function') {
      var resolvedObj = st.resolveVaultReferences({ k: rawKey });
      if (resolvedObj && typeof resolvedObj.k === 'string') {
        return resolvedObj.k;
      }
    }
    return rawKey;
  }

  function resolveAiTargetServer(serverInput) {
    var srv = resolveServer(serverInput);
    if (srv) return srv;
    var st = getStore();
    if (!st) return null;
    var state = st.getState();
    if (state && state.activeServerId) {
      srv = st.getServerById(state.activeServerId);
      if (srv) return srv;
    }
    return (state && Array.isArray(state.servers) && state.servers[0]) || null;
  }

  adapter.testAiProvider = function (serverInput, providerCfg) {
    var server = resolveAiTargetServer(serverInput);
    var cfg = providerCfg && typeof providerCfg === 'object' ? providerCfg : {};
    var resolvedProvider = Object.assign({}, cfg, {
      protocol: String(cfg.protocol || 'openai').trim().toLowerCase() || 'openai',
      baseUrl: String(cfg.baseUrl || '').trim(),
      model: String(cfg.model || '').trim(),
      apiKey: resolveProviderApiKey(cfg)
    });

    if (!resolvedProvider.baseUrl || !/^https?:\/\//i.test(resolvedProvider.baseUrl)) {
      return Promise.reject(new Error('AI Base URL 必须以 http:// 或 https:// 开头'));
    }
    if (!resolvedProvider.model) {
      return Promise.reject(new Error('AI 模型名称 (Model) 不能为空'));
    }
    var isLocalOllama = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::|\/|$)/i.test(resolvedProvider.baseUrl);
    if (!resolvedProvider.apiKey && !isLocalOllama) {
      return Promise.reject(new Error('API Key 不能为空（可填写明文密钥或 ${VAULT.*} 引用）'));
    }

    if (!isLiveMode()) {
      return sleep(320).then(function () {
        logConsole('SUCCESS', (server && server.name) || 'mock', 'ai-doctor', '[Mock] AI 模型连通性测试通过: ' + resolvedProvider.model + ' (320ms)', 'diagnostics');
        return {
          ok: true,
          latencyMs: 320,
          model: cfg.model || resolvedProvider.model,
          replyPreview: 'OK (Mock Mode)'
        };
      });
    }

    if (!server) {
      return Promise.reject(new Error('请先选择有效的目标服务器节点'));
    }

    return liveFetch(server, '/api/ai/test', {
      method: 'POST',
      body: { provider: resolvedProvider },
      timeoutMs: 30000
    }).then(function (res) {
      var d = res.data || {};
      var latencyMs = d.latencyMs !== undefined ? d.latencyMs : res.elapsed;
      logConsole('SUCCESS', server.name, 'ai-doctor', 'AI 模型连通性探测通过: ' + (d.model || resolvedProvider.model) + ' (' + latencyMs + 'ms)', 'diagnostics');
      return {
        ok: true,
        latencyMs: latencyMs,
        model: d.model || resolvedProvider.model,
        replyPreview: d.replyPreview || 'OK'
      };
    });
  };

  adapter.runAiDiagnosis = function (serverInput, payload) {
    var server = resolveAiTargetServer(serverInput);
    var st = getStore();
    var reqPayload = payload && typeof payload === 'object' ? Object.assign({}, payload) : {};
    var rawProvider = reqPayload.provider && typeof reqPayload.provider === 'object' ? reqPayload.provider : {};
    var resolvedProvider = Object.assign({}, rawProvider, {
      protocol: String(rawProvider.protocol || 'openai').trim().toLowerCase() || 'openai',
      baseUrl: String(rawProvider.baseUrl || '').trim(),
      model: String(rawProvider.model || '').trim(),
      apiKey: resolveProviderApiKey(rawProvider)
    });

    if (!resolvedProvider.baseUrl || !/^https?:\/\//i.test(resolvedProvider.baseUrl)) {
      return Promise.reject(new Error('请先配置有效的 AI Base URL (http:// 或 https://)'));
    }
    if (!resolvedProvider.model) {
      return Promise.reject(new Error('请先配置有效的 AI 模型名称 (Model)'));
    }
    var isLocalOllama = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::|\/|$)/i.test(resolvedProvider.baseUrl);
    if (!resolvedProvider.apiKey && !isLocalOllama) {
      return Promise.reject(new Error('请先配置 AI API Key 或绑定密钥保险箱 ${VAULT.*}'));
    }

    if (isLiveMode()) {
      if (!server) {
        return Promise.reject(new Error('请先选择有效的目标服务器节点'));
      }
      var liveBody = Object.assign({}, reqPayload, {
        provider: resolvedProvider,
        targetMcpId: reqPayload.targetMcpId ? getRemoteMcpId(reqPayload.targetMcpId) : ''
      });
      logConsole('INFO', server.name, 'ai-doctor', '正在采集服务端脱敏快照并调用 ' + resolvedProvider.model + ' 执行智能诊断...', 'diagnostics');
      return liveFetch(server, '/api/ai/diagnose', {
        method: 'POST',
        body: liveBody,
        timeoutMs: 120000
      }).then(function (res) {
        var d = res.data || {};
        var latencyMs = d.latencyMs !== undefined ? d.latencyMs : res.elapsed;
        logConsole('SUCCESS', server.name, 'ai-doctor', 'AI 智能诊断完成 (' + (d.model || resolvedProvider.model) + ', ' + latencyMs + 'ms)', 'diagnostics');
        return {
          ok: true,
          reply: d.reply || '',
          model: d.model || resolvedProvider.model,
          latencyMs: latencyMs,
          usage: d.usage || null,
          snapshotMeta: d.snapshotMeta || null
        };
      });
    }

    // Mock Sandbox Mode: build structured SRE & MCP diagnostic Markdown report from live Mock store
    return sleep(580).then(function () {
      var allMcps = (st && st.getState().mcps) || [];
      var hostedMcps = server ? allMcps.filter(function (m) { return m.serverId === server.id; }) : allMcps;
      var targetMcp = reqPayload.targetMcpId ? findStoredMcp(reqPayload.targetMcpId) : null;
      var errMcps = hostedMcps.filter(function (m) { return m.status === 'error' || m.lastError; });
      var stoppedMcps = hostedMcps.filter(function (m) { return m.status === 'stopped'; });
      var audits = (st && st.getState().auditEvents) || [];
      var nodeName = (server && server.name) || 'mock-node';
      var focusMcp = targetMcp || errMcps[0] || stoppedMcps[0] || hostedMcps[0] || null;
      var userQ = String(reqPayload.userPrompt || '').trim();

      var reportLines = [
        '### 🎯 核心结论与根因',
        userQ ? ('- **针对您的问题**：「' + userQ + '」') : ('- **节点全量巡检对象**：`' + nodeName + '`（Mock 沙盒仿真诊断）'),
        '- **宿主机资源基线**：CPU 4 核 (`LoadAvg: 0.42, 0.51, 0.48`)，内存 `2840 MB / 8192 MB (可用 4960 MB)`，Swap 零抖动，根分区 `/` 可用 `64.2 GB`，运行时 `Node v22.11.0 · Python 3.12.3 · uv 0.5.14` 均健康在线。',
        focusMcp
          ? ('- **重点 MCP 实例状态 (`' + focusMcp.slug + '`)**：当前状态为 **`' + focusMcp.status + '`**，暴露协议 `' + (focusMcp.exposedProtocol || 'stdio->HTTP') + '`，已发现 `' + (focusMcp.toolsCount || 0) + '` 个工具，环境变量键名 `[' + (Object.keys(focusMcp.env || {}).join(', ') || '无') + ']`（敏感值已由服务端自动脱敏）。' + (focusMcp.lastError ? ('检测到最近错误：`' + focusMcp.lastError + '`。') : '最近健康探针与 JSON-RPC 握手延迟稳定在 `' + (focusMcp.p95LatencyMs || 24) + 'ms`。'))
          : ('- **托管 MCP 概览**：当前节点共注册 `' + hostedMcps.length + '` 个 MCP 实例，其中异常实例 `' + errMcps.length + '` 个。'),
        '',
        '### 🛠️ 具体修复步骤与命令',
        focusMcp && (focusMcp.status !== 'running' || focusMcp.lastError)
          ? ('1. **检查环境变量与保险箱引用**：确认 `' + focusMcp.slug + '` 所需的 `[' + (Object.keys(focusMcp.env || {}).join(', ') || 'API_KEY') + ']` 已在「密钥保险箱 (Vault)」中配置有效值，并在卡片操作栏执行**热更新环境变量并重启**。\n2. **排查 stdio 标准输出纯净度**：确保启动命令 `' + (focusMcp.command || 'node') + ' ' + ((focusMcp.args || []).join(' ')) + '` 不会向 `stdout` 打印非 JSON-RPC 调试横幅（所有业务日志应写往 `stderr`）。\n3. **执行实时能力重探测**：在工作台点击 `' + focusMcp.name + '` 的「探测 / Inspect」触发 `initialize` 与 `tools/list` 握手验证。')
          : ('1. **连通性与协议桥接验证**：可在「在线调试台 (Playground)」选择 `' + ((focusMcp && focusMcp.name) || '目标 MCP') + '` 执行一次低开销只读 Tool 调用，核验端到端 JSON-RPC 延迟。\n2. **宿主机快速巡检命令**：可在「节点运维 (Node Ops)」一键执行预设白名单命令 `free -m`、`df -h` 与 `ss-ports` 二次确认端口监听状态。'),
        '',
        '### 🛡️ 预防与调优建议',
        '- **凭据零明文治理**：统一采用 `${VAULT.SECRET_NAME}` 占位符绑定第三方 API Key / 数据库连接串，利用工作台一键轮换避免明文落盘。',
        '- **守护自愈与告警联动**：保持核心 MCP 实例 `autoRestart: true`，并在「告警通知」模块配置飞书 / 钉钉 / Webhook 通道与 Cron 定时健康巡检任务。'
      ];

      if (st && typeof st.appendAuditEvent === 'function') {
        st.appendAuditEvent({
          serverId: (server && server.id) || '',
          serverName: nodeName,
          type: 'ai_diagnose',
          actor: 'workbench-ai-doctor',
          target: focusMcp ? ('mcp:' + focusMcp.slug) : ('node:' + nodeName),
          status: 'ok',
          latencyMs: 580,
          detail: '[Mock] AI 智能诊断完成 (' + resolvedProvider.model + ')'
        });
      }
      logConsole('SUCCESS', nodeName, 'ai-doctor', '[Mock] AI 智能诊断报告已生成 (' + resolvedProvider.model + ')', 'diagnostics');

      return {
        ok: true,
        reply: reportLines.join('\n'),
        model: resolvedProvider.model,
        latencyMs: 580,
        usage: { prompt_tokens: 860, completion_tokens: 420, total_tokens: 1280 },
        snapshotMeta: {
          nodeId: nodeName,
          mcpsCount: hostedMcps.length,
          errorMcpsCount: errMcps.length,
          auditEventsCount: Math.min(20, audits.length),
          freeMemMb: 4960,
          totalMemMb: 8192
        }
      };
    });
  };

  global.MCPRelay.adapter = adapter;
})(window);
