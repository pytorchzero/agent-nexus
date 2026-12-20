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
    var method = String(opts.method || 'GET').trim().toUpperCase() || 'GET';
    var canHaveBody = method !== 'GET' && method !== 'HEAD';
    var hasRawBody = canHaveBody && opts.rawBody !== undefined && opts.rawBody !== null;
    var hasJsonBody = canHaveBody && opts.body !== undefined;
    if ((hasRawBody || hasJsonBody) && !headers['Content-Type']) {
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
      method: method,
      headers: headers,
      mode: 'cors',
      signal: controller ? controller.signal : undefined
    };
    if (hasRawBody) {
      fetchOpts.body = opts.rawBody;
    } else if (hasJsonBody) {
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
    buildAuthenticatedServerDownloadUrl: function (serverInput, apiPathWithQuery) {
      return buildAuthenticatedServerDownloadUrl(serverInput, apiPathWithQuery);
    },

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
          { id: 'daemon', label: '智枢台节点服务就绪', status: 'fail', latencyMs: 0, detail: '远端 Agent 离线' }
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
          ? { id: 'daemon', label: '智枢台节点服务就绪', status: 'fail', latencyMs: 0, detail: '未检测到 mcp-relay-agent，请执行一键初始化' }
          : { id: 'daemon', label: '智枢台节点服务就绪', status: 'pass', latencyMs: 5, detail: 'agent v' + (server.agentVersion || '1.2.0') + ' · stdio-bridge active' };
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
                    { id: 'daemon', label: '智枢台节点服务就绪', status: 'pass', latencyMs: 2, detail: 'agent v' + (h.agentVersion || '1.3.1') }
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
        { id: 'daemon', label: '智枢台节点服务就绪', status: 'pass', latencyMs: 4, detail: 'agent v1.2.0 (' + method + ') · stdio-bridge ready' }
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
      title: '智枢台测试告警',
      severity: 'info',
      message: '这是一条来自智枢台的测试告警通知，用于验证通道连通性。',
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

  /* ---- Migration, Archive Export, Super-Gateway & Magpie Sync APIs ---- */

  function resolveServerAuthToken(srv) {
    var selfHosted = isSelfHostServer(srv);
    if (selfHosted) {
      return (
        (global.MCPRelay && global.MCPRelay.auth && typeof global.MCPRelay.auth.getSessionToken === 'function' && global.MCPRelay.auth.getSessionToken()) ||
        (srv && srv.token) ||
        (global.MCPRelay && global.MCPRelay.gatewayInfo && global.MCPRelay.gatewayInfo.gatewayToken) ||
        ''
      );
    }
    return (
      (srv && srv.token) ||
      (global.MCPRelay && global.MCPRelay.gatewayInfo && global.MCPRelay.gatewayInfo.gatewayToken) ||
      ''
    );
  }

  function buildAuthenticatedServerDownloadUrl(serverInput, apiPathWithQuery) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    var cleanPath = String(apiPathWithQuery || '');
    if (cleanPath && cleanPath.charAt(0) !== '/') cleanPath = '/' + cleanPath;
    var selfHosted = isSelfHostServer(srv);
    var base = (selfHosted && isHttpOrigin()) ? global.location.origin : getServerGatewayBaseUrl(srv);
    if (!base) {
      base = isHttpOrigin() ? global.location.origin : 'http://127.0.0.1:8443';
    }
    var fullUrl = String(base).replace(/\/+$/, '') + cleanPath;
    var authToken = resolveServerAuthToken(srv);
    if (authToken) {
      var sep = fullUrl.indexOf('?') >= 0 ? '&' : '?';
      fullUrl += sep + 'token=' + encodeURIComponent(authToken);
    }
    return fullUrl;
  }

  adapter.getSuperGatewayUrl = function (serverInput) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    if (!srv) {
      var fallbackBase =
        (global.MCPRelay && global.MCPRelay.gatewayInfo && global.MCPRelay.gatewayInfo.publicUrl) ||
        (isHttpOrigin() ? global.location.origin : '') ||
        'http://127.0.0.1:8443';
      return String(fallbackBase).replace(/\/+$/, '') + '/mcp/all';
    }
    return getMcpExposedUrl(srv, 'all');
  };

  adapter.getSingleMcpExportUrl = function (serverInput, mcpId, opts) {
    var srv = resolveServer(serverInput);
    var stored = (mcpId && typeof mcpId === 'object') ? mcpId : findStoredMcp(mcpId);
    if (!srv && stored && stored.serverId) {
      var st = getStore();
      if (st) srv = st.getServerById(stored.serverId);
    }
    if (!srv) srv = resolveAiTargetServer(null);
    var remoteId = (mcpId && typeof mcpId === 'object')
      ? (mcpId.remoteId || mcpId.slug || mcpId.id)
      : getRemoteMcpId(mcpId);
    var incRt = (opts && opts.includeRuntime) ? '1' : '0';
    var pathWithQuery =
      '/api/mcps/' +
      encodeURIComponent(String(remoteId || 'mcp')) +
      '/export-archive?includeRuntime=' +
      incRt;
    return buildAuthenticatedServerDownloadUrl(srv, pathWithQuery);
  };

  var mockMigrationProgressState = {
    active: false,
    status: 'idle',
    phase: 'idle',
    currentItem: '',
    completedCount: 0,
    totalCount: 0,
    percent: 0,
    logLines: [],
    startedAt: null,
    finishedAt: null,
    error: null
  };

  adapter.fetchMigrationPreview = function (serverInput) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    if (!srv) return Promise.reject(new Error('请先选择目标服务器节点'));

    if (isLiveMode()) {
      return liveFetch(srv, '/api/migration/preview', { method: 'GET', timeoutMs: 20000 }).then(function (res) {
        var d = res.data || {};
        var rawList = Array.isArray(d.instances) ? d.instances : (Array.isArray(d.mcps) ? d.mcps : []);
        return Object.assign({ ok: true, instances: rawList, mcps: rawList }, d);
      });
    }

    return sleep(180).then(function () {
      var st = getStore();
      var state = st ? st.getState() : {};
      var allMcps = Array.isArray(state.mcps) ? state.mcps : [];
      var serverMcps = allMcps.filter(function (m) { return m.serverId === srv.id; });
      if (!serverMcps.length && allMcps.length) serverMcps = allMcps;

      var totalPure = 0;
      var totalFull = 0;
      var instances = serverMcps.map(function (m, idx) {
        var toolsCnt = m.toolsCount != null ? m.toolsCount : (Array.isArray(m.tools) ? m.tools.length : 0);
        var pureBytes = 148000 + ((idx + 1) * 215000);
        var runtimeBytes = (m.command === 'python3' || m.command === 'uv' || m.command === 'uvx')
          ? (64 * 1024 * 1024 + idx * 12 * 1024 * 1024)
          : (42 * 1024 * 1024 + idx * 9 * 1024 * 1024);
        totalPure += pureBytes;
        totalFull += (pureBytes + runtimeBytes);
        return {
          id: m.remoteId || m.id,
          localId: m.id,
          slug: m.slug || sanitizeSlug(m.name),
          name: m.name || m.slug,
          version: m.version || '1.0.0',
          status: m.status || 'running',
          transport: m.transport || 'stdio',
          exposedProtocol: m.exposedProtocol || 'stdio->HTTP',
          command: m.command || 'node',
          toolsCount: toolsCnt,
          slimBytes: pureBytes,
          totalBytes: pureBytes + runtimeBytes,
          sizeBytes: pureBytes,
          pureBytes: pureBytes,
          runtimeBytes: runtimeBytes,
          fullBytes: pureBytes + runtimeBytes,
          deployDir: m.deployDir || ((srv.deployRoot || '/opt/mcp-relay') + '/instances/' + (m.slug || 'mcp'))
        };
      });

      var stateBytes = 96 * 1024;
      var cronBytes = 8 * 1024;
      var magpieBytes = 68 * 1024;
      var uploadsBytes = 14 * 1024 * 1024;

      return {
        ok: true,
        nodeId: srv.name || 'mock-relay-node',
        version: srv.agentVersion || '2.0.0',
        agentVersion: srv.agentVersion || '2.0.0',
        deployRoot: srv.deployRoot || '/opt/mcp-relay',
        instances: instances,
        mcps: instances,
        hasWorkbenchState: true,
        workbenchStateBytes: stateBytes,
        hasCronJobs: true,
        cronJobsBytes: cronBytes,
        hasMagpieRepo: true,
        magpieBytes: magpieBytes,
        uploadsTotalBytes: uploadsBytes,
        totalEstimatedSlimBytes: totalPure + stateBytes + cronBytes + magpieBytes,
        totalEstimatedFullBytes: totalFull + uploadsBytes + stateBytes + cronBytes + magpieBytes,
        workbenchState: {
          exists: true,
          sizeBytes: stateBytes,
          skillsCount: (state.skills || []).length,
          vaultSecretsCount: (state.vaultSecrets || []).length,
          cronJobsCount: (state.cronJobs || []).length,
          alertWebhooksCount: (state.alertWebhooks || []).length
        },
        magpie: {
          exists: true,
          snapshotsCount: mockMagpieRepo.snapshots.length,
          sizeBytes: magpieBytes
        },
        uploads: {
          exists: true,
          filesCount: 2,
          sizeBytes: uploadsBytes
        },
        estimatedPureBytes: totalPure + stateBytes + cronBytes + magpieBytes,
        estimatedFullBytes: totalFull + stateBytes + cronBytes + magpieBytes,
        capturedAt: new Date().toISOString()
      };
    });
  };

  adapter.getMigrationBundleDownloadUrl = function (serverInput, opts) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    var o = opts || {};
    var toFlag = function (val, defaultTrue) {
      if (val === undefined || val === null) return defaultTrue ? '1' : '0';
      if (val === '0' || val === 0 || val === false) return '0';
      return '1';
    };
    var slugsParam = 'all';
    if (Array.isArray(o.slugs)) {
      slugsParam = o.slugs.length ? o.slugs.join(',') : 'none';
    } else if (typeof o.slugs === 'string' && o.slugs.trim()) {
      slugsParam = o.slugs.trim();
    }

    var query = [
      'includeInstances=' + toFlag(o.includeInstances, true),
      'includeUploads=' + toFlag(o.includeUploads, false),
      'includeState=' + toFlag(o.includeState, true),
      'includeMagpie=' + toFlag(o.includeMagpie, true),
      'includeRuntime=' + toFlag(o.includeRuntime, false),
      'slugs=' + encodeURIComponent(slugsParam)
    ].join('&');

    return buildAuthenticatedServerDownloadUrl(srv, '/api/migration/export-bundle?' + query);
  };

  adapter.uploadMigrationBundle = function (serverInput, file, opts, onUploadProgress) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    if (!srv) return Promise.reject(new Error('请先选择目标服务器节点'));
    if (!file) return Promise.reject(new Error('请先选择全量迁移归档包 (.tar.gz / .tgz)'));

    var o = opts || {};
    var toFlag = function (val, defaultTrue) {
      if (val === undefined || val === null) return defaultTrue ? '1' : '0';
      if (val === '0' || val === 0 || val === false) return '0';
      return '1';
    };

    var query = [
      'autoStart=' + toFlag(o.autoStart, true),
      'runInstall=' + toFlag(o.runInstall, true),
      'overwriteExisting=' + toFlag(o.overwriteExisting, true),
      'importState=' + toFlag(o.importState, true),
      'importMagpie=' + toFlag(o.importMagpie !== undefined ? o.importMagpie : o.importState, true),
      'filename=' + encodeURIComponent(file.name || 'migration-bundle.tar.gz')
    ].join('&');

    if (!isLiveMode()) {
      var st = getStore();
      var mcps = (st ? st.getState().mcps : []).filter(function (m) { return m.serverId === srv.id; });
      if (!mcps.length && st) mcps = st.getState().mcps.slice(0, 4);
      var totalBytes = Math.max(1024 * 256, Number(file.size) || (4 * 1024 * 1024));
      var startMs = Date.now();

      mockMigrationProgressState = {
        active: true,
        status: 'running',
        phase: 'uploading',
        currentItem: file.name || 'migration-bundle.tar.gz',
        completedCount: 0,
        totalCount: Math.max(2, mcps.length),
        percent: 5,
        logLines: [
          '[' + nowTimeLabel() + '] 正在接收跨机迁移包 ' + (file.name || 'migration-bundle.tar.gz') + ' ...'
        ],
        startedAt: new Date().toISOString(),
        finishedAt: null,
        error: null
      };

      var emitUp = function (pct) {
        if (typeof onUploadProgress === 'function') {
          var loaded = Math.round((totalBytes * pct) / 100);
          var elapsedSec = Math.max(0.15, (Date.now() - startMs) / 1000);
          var speedMbps = Number((loaded / (1024 * 1024) / elapsedSec).toFixed(2)) || 28.4;
          try {
            onUploadProgress({ loaded: loaded, total: totalBytes, percent: pct, speedMbps: speedMbps });
          } catch (_) {}
        }
      };

      emitUp(18);
      return sleep(260).then(function () {
        emitUp(56);
        return sleep(260);
      }).then(function () {
        emitUp(92);
        return sleep(220);
      }).then(function () {
        emitUp(100);
        mockMigrationProgressState.phase = 'extracting';
        mockMigrationProgressState.percent = 30;
        mockMigrationProgressState.currentItem = 'manifest.json & instances/*';
        mockMigrationProgressState.logLines.push('[' + nowTimeLabel() + '] 二进制流接收完成，校验 tar.gz 归档结构通过，正在流式解包...');
        return sleep(450);
      }).then(function () {
        mockMigrationProgressState.phase = 'restoring_state';
        mockMigrationProgressState.percent = 52;
        mockMigrationProgressState.currentItem = 'workbench-state.json & magpie-sync';
        if (toFlag(o.importState, true) === '1') {
          mockMigrationProgressState.logLines.push('[' + nowTimeLabel() + '] 已同步恢复工作台配置并自动重写新节点网关地址 (' + getServerGatewayBaseUrl(srv) + ')');
        }
        if (toFlag(o.importMagpie !== undefined ? o.importMagpie : o.importState, true) === '1') {
          mockMigrationProgressState.logLines.push('[' + nowTimeLabel() + '] 已恢复 Magpie 远程同步仓库 (master + ' + mockMagpieRepo.snapshots.length + ' 个设备快照)');
        }
        return sleep(480);
      }).then(function () {
        mockMigrationProgressState.phase = 'installing_deps';
        mockMigrationProgressState.percent = 76;
        var firstSlug = (mcps[0] && mcps[0].slug) || 'filesystem';
        mockMigrationProgressState.currentItem = firstSlug;
        mockMigrationProgressState.completedCount = Math.max(1, Math.floor(mcps.length / 2));
        if (toFlag(o.runInstall, true) === '1') {
          mockMigrationProgressState.logLines.push('[' + nowTimeLabel() + '] 正在执行依赖重建 (npm install --omit=dev / uv sync / deploy.sh)...');
        } else {
          mockMigrationProgressState.logLines.push('[' + nowTimeLabel() + '] 已按选项跳过依赖安装脚本');
        }
        return sleep(520);
      }).then(function () {
        mockMigrationProgressState.phase = 'starting_mcps';
        mockMigrationProgressState.percent = 92;
        mockMigrationProgressState.completedCount = mcps.length || 2;
        mockMigrationProgressState.currentItem = 'MCP initialize handshake';
        if (toFlag(o.autoStart, true) === '1') {
          mcps.forEach(function (m) {
            if (st && m.status !== 'running') {
              st.updateMcp(m.id, {
                status: 'running',
                pid: 16000 + Math.floor(Math.random() * 20000),
                uptimeSec: 2,
                cpuPct: 2.4,
                memoryMb: 48
              });
            }
          });
          mockMigrationProgressState.logLines.push('[' + nowTimeLabel() + '] 已拉起全部 ' + (mcps.length || 2) + ' 个 MCP 守护进程，JSON-RPC initialize & tools/list 握手全部通过！');
        }
        return sleep(380);
      }).then(function () {
        var durMs = Math.max(1, Date.now() - startMs);
        mockMigrationProgressState.active = false;
        mockMigrationProgressState.status = 'completed';
        mockMigrationProgressState.phase = 'completed';
        mockMigrationProgressState.percent = 100;
        mockMigrationProgressState.currentItem = '全部迁移重部署任务已完成';
        mockMigrationProgressState.finishedAt = new Date().toISOString();
        mockMigrationProgressState.logLines.push('[' + nowTimeLabel() + '] 跨机一键重部署成功完成 (' + durMs + 'ms) · 超级网关 ' + adapter.getSuperGatewayUrl(srv) + ' 已就绪');
        logConsole('SUCCESS', srv.name, 'migration', '[Mock] 全量迁移包上传并一键重部署完成 (' + (mcps.length || 2) + ' 个 MCP 实例)', 'logs');
        var cnt = mcps.length || 2;
        var isStarted = toFlag(o.autoStart, true) === '1';
        var isState = toFlag(o.importState, true) === '1';
        var isMagpie = toFlag(o.importMagpie !== undefined ? o.importMagpie : o.importState, true) === '1';
        return {
          ok: true,
          nodeId: srv.name,
          restoredMcps: cnt,
          startedMcps: isStarted ? cnt : 0,
          restoredState: isState,
          restoredMagpie: isMagpie,
          errors: [],
          restoredCount: cnt,
          startedCount: isStarted ? cnt : 0,
          installedCount: toFlag(o.runInstall, true) === '1' ? cnt : 0,
          stateRestored: isState,
          magpieRestored: isMagpie,
          superGatewayUrl: adapter.getSuperGatewayUrl(srv),
          durationMs: durMs,
          instances: mcps.map(function (m) {
            return { slug: m.slug, name: m.name, status: 'running', toolsCount: m.toolsCount || 0 };
          })
        };
      });
    }

    var selfHosted = isSelfHostServer(srv);
    var base = getServerGatewayBaseUrl(srv);
    if (!base && !(selfHosted && isHttpOrigin())) {
      return Promise.reject(new Error('服务器网关地址未配置完整'));
    }
    var cleanPath = '/api/migration/import-bundle?' + query;
    var url = (selfHosted && isHttpOrigin()) ? (global.location.origin + cleanPath) : (base + cleanPath);
    var authToken = resolveServerAuthToken(srv);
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

      if (xhr.upload && typeof onUploadProgress === 'function') {
        xhr.upload.onprogress = function (ev) {
          if (!ev.lengthComputable) return;
          var pct = ev.total > 0 ? Math.min(100, Math.round((ev.loaded / ev.total) * 100)) : 50;
          var elapsedSec = Math.max(0.25, (Date.now() - startMs) / 1000);
          var speedMbps = Number((ev.loaded / (1024 * 1024) / elapsedSec).toFixed(2));
          try {
            onUploadProgress({ loaded: ev.loaded, total: ev.total, percent: pct, speedMbps: speedMbps });
          } catch (_) {}
        };
      }

      xhr.onload = function () {
        var parsed = {};
        try { parsed = JSON.parse(xhr.responseText || '{}'); } catch (_) {}
        if (xhr.status >= 200 && xhr.status < 300 && parsed && parsed.ok !== false) {
          logConsole('SUCCESS', srv.name, 'migration', '跨机迁移包重部署完成: ' + (file.name || 'bundle.tar.gz'), 'logs');
          resolve(Object.assign({ ok: true }, parsed));
        } else {
          var errMsg = (parsed && (parsed.error || parsed.message)) || ('迁移包导入失败 (HTTP ' + xhr.status + ')');
          logConsole('ERROR', srv.name, 'migration', errMsg, 'logs');
          reject(new Error(errMsg));
        }
      };
      xhr.onerror = function () {
        reject(new Error('网络中断，迁移包流式上传与重部署请求失败'));
      };
      xhr.onabort = function () {
        reject(new Error('迁移包上传已取消'));
      };
      xhr.send(file);
    });
  };

  adapter.fetchMigrationProgress = function (serverInput) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    if (!srv) return Promise.resolve({ ok: false, phase: 'idle', status: 'idle', logLines: [] });

    if (isLiveMode()) {
      return liveFetch(srv, '/api/migration/progress', { method: 'GET', timeoutMs: 8000 }).then(function (res) {
        var d = res.data || {};
        var inner = (d.progress && typeof d.progress === 'object') ? d.progress : {};
        return Object.assign({ ok: true, logLines: [] }, inner, d);
      });
    }

    return Promise.resolve(Object.assign({ ok: true }, mockMigrationProgressState, {
      logLines: (mockMigrationProgressState.logLines || []).slice()
    }));
  };

  /* ---- Magpie Remote Sync & Multi-Device Visual Merge APIs ---- */

  function quickTextHash(str) {
    var s = String(str || '').replace(/\r\n/g, '\n');
    var h1 = 0x811c9dc5;
    var h2 = 5381;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul ? Math.imul(h1, 0x01000193) : ((h1 * 0x01000193) | 0);
      h2 = (((h2 << 5) + h2) ^ c) | 0;
    }
    return ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')).slice(0, 12);
  }

  function normalizeMagpieFilesArray(inputFiles) {
    var list = [];
    if (Array.isArray(inputFiles)) {
      inputFiles.forEach(function (item) {
        if (!item || !item.path) return;
        var p = String(item.path).replace(/\\/g, '/').replace(/^\/+/, '');
        var content = String(item.content == null ? '' : item.content);
        var bytes = content.length;
        list.push({
          path: p,
          content: content,
          encoding: item.encoding || 'utf8',
          size: item.size != null ? Number(item.size) : bytes,
          bytes: bytes,
          hash: item.hash || quickTextHash(content),
          updatedAt: item.updatedAt || new Date().toISOString()
        });
      });
    } else if (inputFiles && typeof inputFiles === 'object') {
      Object.keys(inputFiles).forEach(function (k) {
        var val = inputFiles[k];
        var p = String(k).replace(/\\/g, '/').replace(/^\/+/, '');
        var content = (val && typeof val === 'object' && val.content !== undefined)
          ? String(val.content)
          : String(val == null ? '' : val);
        var bytes = content.length;
        list.push({
          path: p,
          content: content,
          encoding: 'utf8',
          size: bytes,
          bytes: bytes,
          hash: quickTextHash(content),
          updatedAt: new Date().toISOString()
        });
      });
    }
    list.sort(function (a, b) { return a.path.localeCompare(b.path); });
    return list;
  }

  function buildMagpieFileMap(filesArr) {
    var map = {};
    (filesArr || []).forEach(function (f) {
      map[f.path] = f.content;
    });
    return map;
  }

  function computeMagpieBundleMeta(filesArr) {
    var totalBytes = 0;
    var sigParts = [];
    (filesArr || []).forEach(function (f) {
      totalBytes += (Number(f.bytes || f.size) || String(f.content || '').length);
      sigParts.push(f.path + ':' + (f.hash || quickTextHash(f.content)));
    });
    return {
      fileCount: (filesArr || []).length,
      totalBytes: totalBytes,
      hash: quickTextHash(sigParts.join('|'))
    };
  }

  function createSeededMockMagpieRepo() {
    var tBase = new Date(Date.now() - 3600 * 1000 * 18).toISOString();
    var tWin = new Date(Date.now() - 3600 * 1000 * 3).toISOString();
    var tWsl = new Date(Date.now() - 3600 * 1000 * 1).toISOString();

    var masterMap = {
      'providers.json': JSON.stringify({
        version: 1,
        defaultProvider: 'anthropic-relay',
        timeoutMs: 45000,
        providers: [
          {
            id: 'anthropic-relay',
            name: 'Anthropic Claude Relay',
            protocol: 'anthropic',
            baseUrl: 'https://api.anthropic.com',
            model: 'claude-sonnet-4-20250514',
            apiKeyRef: '${VAULT.ANTHROPIC_API_KEY}',
            enabled: true
          },
          {
            id: 'openai-prod',
            name: 'OpenAI Production',
            protocol: 'openai',
            baseUrl: 'https://api.openai.com/v1',
            model: 'gpt-4.1',
            apiKeyRef: '${VAULT.OPENAI_API_KEY}',
            enabled: true
          }
        ]
      }, null, 2),
      'library.json': JSON.stringify({
        version: 1,
        mcpServers: {
          'mcp-relay-all': {
            transport: 'streamable-http',
            url: 'http://10.0.8.12:8443/mcp/all',
            headers: { Authorization: 'Bearer ${VAULT.MCP_RELAY_TOKEN}' },
            description: '统一聚合超级网关 (/mcp/all) — 自动聚合节点全部运行中 MCP 工具'
          },
          'filesystem-local': {
            transport: 'stdio',
            command: 'npx',
            args: ['-y', '@modelcontextprotocol/server-filesystem', '/workspace']
          }
        },
        prompts: [
          { id: 'sre-triage', title: 'SRE 线上排障分析', tags: ['ops', 'mcp'] }
        ]
      }, null, 2),
      'plugins.json': JSON.stringify({
        installed: [
          { id: 'mcp-super-bridge', version: '1.4.0', enabled: true },
          { id: 'webdav-auto-backup', version: '1.1.2', enabled: true }
        ]
      }, null, 2),
      'applied.json': JSON.stringify({
        targets: {
          'claude-code': { enabled: true, configPath: '~/.claude.json', lastAppliedAt: tBase },
          'cursor': { enabled: true, configPath: '~/.cursor/mcp.json', lastAppliedAt: tBase },
          'codex': { enabled: true, configPath: '~/.codex/config.toml', lastAppliedAt: tBase }
        }
      }, null, 2),
      'settings.json': JSON.stringify({
        theme: 'system',
        autoSyncOnStartup: true,
        backupBeforeApply: true,
        backupRetentionCount: 15,
        preferSuperGateway: true
      }, null, 2),
      'notes/eda-env.md': [
        '# EDA & MCP Multi-Device Environment Notes',
        '',
        '## Unified Super-Gateway Routing',
        '- Primary Endpoint: `http://10.0.8.12:8443/mcp/all`',
        '- Waveform Viewer: `gtkwave`',
        '',
        '## Verification Baseline',
        '- Simulator: `verilator --binary -j 8 --Wall`',
        '- SystemVerilog Standard: `IEEE 1800-2017`'
      ].join('\n') + '\n'
    };

    // Snapshot 1: Desktop-Win11 (modifies providers.json [CONFLICT #1], library.json, settings.json, notes/eda-env.md [CONFLICT #2])
    var winMap = {
      'providers.json': JSON.stringify({
        version: 1,
        defaultProvider: 'claude-opus-win11',
        timeoutMs: 60000,
        providers: [
          {
            id: 'anthropic-relay',
            name: 'Anthropic Claude Relay',
            protocol: 'anthropic',
            baseUrl: 'https://api.anthropic.com',
            model: 'claude-sonnet-4-20250514',
            apiKeyRef: '${VAULT.ANTHROPIC_API_KEY}',
            enabled: true
          },
          {
            id: 'claude-opus-win11',
            name: 'Claude Opus 4.6 (Desktop Workstation)',
            protocol: 'anthropic',
            baseUrl: 'https://api.anthropic.com',
            model: 'claude-opus-4-6',
            apiKeyRef: '${VAULT.ANTHROPIC_API_KEY}',
            enabled: true
          },
          {
            id: 'openai-prod',
            name: 'OpenAI Production',
            protocol: 'openai',
            baseUrl: 'https://api.openai.com/v1',
            model: 'gpt-4.1',
            apiKeyRef: '${VAULT.OPENAI_API_KEY}',
            enabled: true
          }
        ]
      }, null, 2),
      'library.json': JSON.stringify({
        version: 1,
        mcpServers: {
          'mcp-relay-all': {
            transport: 'streamable-http',
            url: 'http://10.0.8.12:8443/mcp/all',
            headers: { Authorization: 'Bearer ${VAULT.MCP_RELAY_TOKEN}' },
            description: '统一聚合超级网关 (/mcp/all) — 自动聚合节点全部运行中 MCP 工具'
          },
          'filesystem-local': {
            transport: 'stdio',
            command: 'npx',
            args: ['-y', '@modelcontextprotocol/server-filesystem', 'D:/Projects']
          }
        },
        prompts: [
          { id: 'sre-triage', title: 'SRE 线上排障分析', tags: ['ops', 'mcp'] },
          { id: 'ui-light-dark-review', title: '双主题 UI 对比度走查', tags: ['frontend', 'design'] }
        ]
      }, null, 2),
      'plugins.json': masterMap['plugins.json'],
      'applied.json': JSON.stringify({
        targets: {
          'claude-code': { enabled: true, configPath: 'C:/Users/dev/.claude.json', lastAppliedAt: tWin },
          'cursor': { enabled: true, configPath: 'C:/Users/dev/.cursor/mcp.json', lastAppliedAt: tWin },
          'antigravity': { enabled: true, configPath: 'C:/Users/dev/.gemini/antigravity/mcp_config.json', lastAppliedAt: tWin }
        }
      }, null, 2),
      'settings.json': JSON.stringify({
        theme: 'light',
        autoSyncOnStartup: true,
        backupBeforeApply: true,
        backupRetentionCount: 20,
        preferSuperGateway: true
      }, null, 2),
      'notes/eda-env.md': [
        '# EDA & MCP Multi-Device Environment Notes',
        '',
        '## Unified Super-Gateway Routing',
        '- Primary Endpoint: `https://relay.dev-workstation.local:8443/mcp/all`',
        '- Waveform Viewer: `gtkwave.exe --dark --rcvar "fontname_signals JetBrains Mono 10"`',
        '',
        '## Verification Baseline',
        '- Simulator: `verilator --binary -j 8 --Wall`',
        '- SystemVerilog Standard: `IEEE 1800-2017`',
        '- Windows Deployer Helper: `http://127.0.0.1:17880`'
      ].join('\n') + '\n'
    };

    // Snapshot 2: Rocky-EDA-WSL (modifies providers.json [CONFLICT #1], plugins.json, notes/eda-env.md [CONFLICT #2])
    var wslMap = {
      'providers.json': JSON.stringify({
        version: 1,
        defaultProvider: 'vllm-eda-intranet',
        timeoutMs: 120000,
        providers: [
          {
            id: 'anthropic-relay',
            name: 'Anthropic Claude Relay',
            protocol: 'anthropic',
            baseUrl: 'https://api.anthropic.com',
            model: 'claude-sonnet-4-20250514',
            apiKeyRef: '${VAULT.ANTHROPIC_API_KEY}',
            enabled: true
          },
          {
            id: 'openai-prod',
            name: 'OpenAI Production',
            protocol: 'openai',
            baseUrl: 'https://api.openai.com/v1',
            model: 'gpt-4.1',
            apiKeyRef: '${VAULT.OPENAI_API_KEY}',
            enabled: true
          },
          {
            id: 'vllm-eda-intranet',
            name: 'EDA Intranet vLLM (RTL & UVM Coder)',
            protocol: 'openai',
            baseUrl: 'http://10.20.8.50:8000/v1',
            model: 'Qwen2.5-Coder-32B-EDA',
            apiKeyRef: '${VAULT.EDA_VLLM_KEY}',
            enabled: true
          }
        ]
      }, null, 2),
      'library.json': masterMap['library.json'],
      'plugins.json': JSON.stringify({
        installed: [
          { id: 'mcp-super-bridge', version: '1.4.0', enabled: true },
          { id: 'webdav-auto-backup', version: '1.1.2', enabled: true },
          { id: 'dvt-rtl-diagnostics', version: '2.0.1', enabled: true }
        ]
      }, null, 2),
      'applied.json': masterMap['applied.json'],
      'settings.json': masterMap['settings.json'],
      'notes/eda-env.md': [
        '# EDA & MCP Multi-Device Environment Notes',
        '',
        '## Unified Super-Gateway Routing',
        '- Primary Endpoint: `http://172.18.0.1:8443/mcp/all`',
        '- Waveform Viewer: `verdi -ssf build/sim_top.fsdb -nologo &`',
        '',
        '## Verification Baseline',
        '- Simulator: `vcs -full64 -sverilog +v2k -debug_access+all`',
        '- SystemVerilog Standard: `IEEE 1800-2017`',
        '- DVT Eclipse Home: `/opt/eda/amiq/dvt_eclipse`'
      ].join('\n') + '\n'
    };

    var masterFiles = normalizeMagpieFilesArray(masterMap);
    var masterMeta = computeMagpieBundleMeta(masterFiles);

    var winFiles = normalizeMagpieFilesArray(winMap);
    var winMeta = computeMagpieBundleMeta(winFiles);

    var wslFiles = normalizeMagpieFilesArray(wslMap);
    var wslMeta = computeMagpieBundleMeta(wslFiles);

    return {
      master: {
        id: 'master',
        name: 'master',
        deviceName: 'master',
        revision: 3,
        updatedAt: tBase,
        lastMergedFrom: 'Initial Baseline',
        message: 'Seeded Magpie master configuration baseline',
        fileCount: masterMeta.fileCount,
        totalBytes: masterMeta.totalBytes,
        hash: masterMeta.hash,
        files: masterFiles,
        fileMap: buildMagpieFileMap(masterFiles)
      },
      snapshots: [
        {
          id: 'snap-desktop-win11',
          deviceName: 'Desktop-Win11',
          name: 'Desktop-Win11',
          label: 'Desktop-Win11',
          platform: 'win32',
          os: 'Windows 11 Pro x64',
          sourcePath: 'C:\\Users\\dev\\.magpie',
          note: '主力 Win11 工作站 — 新增 Claude Opus 4.6 路由与双主题 Prompt，更新本地网关地址',
          message: '主力 Win11 工作站 — 新增 Claude Opus 4.6 路由与双主题 Prompt',
          createdAt: tWin,
          pushedAt: tWin,
          updatedAt: tWin,
          fileCount: winMeta.fileCount,
          totalBytes: winMeta.totalBytes,
          hash: winMeta.hash,
          files: winFiles,
          fileMap: buildMagpieFileMap(winFiles)
        },
        {
          id: 'snap-rocky-eda-wsl',
          deviceName: 'Rocky-EDA-WSL',
          name: 'Rocky-EDA-WSL',
          label: 'Rocky-EDA-WSL',
          platform: 'linux',
          os: 'Rocky Linux 9.4 (WSL2 / EDA)',
          sourcePath: '~/.magpie',
          note: 'EDA 芯片验证环境 — 新增内网 vLLM RTL 模型、DVT 插件与 Verdi/VCS 环境笔记',
          message: 'EDA 芯片验证环境 — 新增内网 vLLM RTL 模型与 Verdi/VCS 笔记',
          createdAt: tWsl,
          pushedAt: tWsl,
          updatedAt: tWsl,
          fileCount: wslMeta.fileCount,
          totalBytes: wslMeta.totalBytes,
          hash: wslMeta.hash,
          files: wslFiles,
          fileMap: buildMagpieFileMap(wslFiles)
        }
      ],
      webdavFiles: masterFiles.map(function (f) {
        return {
          path: f.path,
          href: '/webdav/' + f.path,
          sizeBytes: f.size,
          sha256: f.hash,
          updatedAt: tBase
        };
      }),
      webdavHistory: [
        {
          id: 'webdav-bak-001',
          historyId: 'webdav-bak-001',
          path: 'providers.json',
          originalPath: 'providers.json',
          filename: 'magpie-backup-20260418-213000.tar.gz',
          name: 'providers.json (Desktop-Win11 PUT 前快照)',
          deviceName: 'Desktop-Win11',
          sizeBytes: winMap['providers.json'].length,
          fileCount: winMeta.fileCount,
          sha256: winMeta.hash,
          hash: winMeta.hash,
          createdAt: tWin,
          backedUpAt: tWin,
          reason: 'WebDAV PUT 自动防覆盖快照 (Desktop-Win11)',
          files: winFiles
        },
        {
          id: 'webdav-bak-002',
          historyId: 'webdav-bak-002',
          path: 'notes/eda-env.md',
          originalPath: 'notes/eda-env.md',
          filename: 'magpie-backup-20260417-184500.tar.gz',
          name: 'notes/eda-env.md (Rocky-EDA-WSL PUT 前快照)',
          deviceName: 'Rocky-EDA-WSL',
          sizeBytes: wslMap['notes/eda-env.md'].length,
          fileCount: wslMeta.fileCount,
          sha256: wslMeta.hash,
          hash: wslMeta.hash,
          createdAt: tBase,
          backedUpAt: tBase,
          reason: 'WebDAV PUT 自动防覆盖快照 (Rocky-EDA-WSL)',
          files: masterFiles
        }
      ],
      mergeHistory: [
        {
          id: 'mcommit-003',
          revision: 3,
          message: 'Initialize multi-device Magpie sync repository baseline',
          sourceDevices: ['Desktop-Win11', 'Rocky-EDA-WSL'],
          author: 'admin',
          fileCount: masterMeta.fileCount,
          hash: masterMeta.hash,
          createdAt: tBase
        }
      ],
      github: {
        configured: false,
        repo: '',
        branch: 'main',
        subDir: 'magpie',
        lastSyncedAt: null,
        lastCommitSha: '',
        lastDirection: ''
      }
    };
  }

  var mockMagpieRepo = createSeededMockMagpieRepo();

  function cloneJsonSafe(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  adapter.fetchMagpieOverview = function (serverInput) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    if (isLiveMode()) {
      if (!srv) return Promise.reject(new Error('请先选择目标服务器节点'));
      return liveFetch(srv, '/api/magpie/overview', { method: 'GET', timeoutMs: 15000 }).then(function (res) {
        var d = res.data || {};
        if (Array.isArray(d.webdavHistory)) {
          d.webdavHistory = d.webdavHistory.map(function (h) {
            return Object.assign({}, h, {
              id: h.id || h.historyId,
              historyId: h.historyId || h.id,
              path: h.path || h.originalPath || h.filename,
              originalPath: h.originalPath || h.path || h.filename,
              createdAt: h.createdAt || h.backedUpAt,
              backedUpAt: h.backedUpAt || h.createdAt
            });
          });
        }
        return Object.assign({ ok: true }, d);
      });
    }

    return sleep(140).then(function () {
      var gwBase = srv ? getServerGatewayBaseUrl(srv) : 'http://127.0.0.1:8443';
      var webdavEndpoint = (gwBase || 'http://127.0.0.1:8443').replace(/\/+$/, '') + '/webdav/';
      var webdavList = cloneJsonSafe(mockMagpieRepo.webdavHistory).map(function (item) {
        var copy = Object.assign({}, item);
        delete copy.files;
        return copy;
      });
      return {
        ok: true,
        nodeId: (srv && srv.name) || 'mock-relay-node',
        repoDir: ((srv && srv.deployRoot) || '/opt/mcp-relay') + '/magpie-sync',
        webdavUrl: webdavEndpoint,
        revision: mockMagpieRepo.master.revision,
        updatedAt: mockMagpieRepo.master.updatedAt,
        master: cloneJsonSafe(mockMagpieRepo.master),
        snapshots: cloneJsonSafe(mockMagpieRepo.snapshots),
        webdavFiles: cloneJsonSafe(mockMagpieRepo.webdavFiles || []),
        webdavHistory: webdavList,
        webdav: {
          enabled: true,
          endpointUrl: webdavEndpoint,
          history: webdavList
        },
        mergeHistory: cloneJsonSafe(mockMagpieRepo.mergeHistory),
        commits: cloneJsonSafe(mockMagpieRepo.mergeHistory),
        github: cloneJsonSafe(mockMagpieRepo.github)
      };
    });
  };

  adapter.fetchMagpieSnapshot = function (serverInput, snapshotId) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    var targetId = String(snapshotId || 'master').trim() || 'master';

    if (isLiveMode()) {
      if (!srv) return Promise.reject(new Error('请先选择目标服务器节点'));
      return liveFetch(srv, '/api/magpie/snapshots/' + encodeURIComponent(targetId), {
        method: 'GET',
        timeoutMs: 15000
      }).then(function (res) {
        var d = res.data || {};
        var snap = (d.snapshot && typeof d.snapshot === 'object') ? d.snapshot : d;
        return Object.assign({ ok: true, snapshot: snap }, snap, d);
      });
    }

    return sleep(110).then(function () {
      if (targetId === 'master') {
        var mCopy = cloneJsonSafe(mockMagpieRepo.master);
        return Object.assign({ ok: true, snapshot: mCopy }, mCopy);
      }
      var found = mockMagpieRepo.snapshots.find(function (s) {
        return s.id === targetId || s.deviceName === targetId || s.name === targetId;
      });
      if (!found) {
        throw new Error('未找到 Magpie 快照: ' + targetId);
      }
      var sCopy = cloneJsonSafe(found);
      return Object.assign({ ok: true, snapshot: sCopy }, sCopy);
    });
  };

  function compressJsonBodyIfLarge(obj, thresholdBytes) {
    var limit = (typeof thresholdBytes === 'number' && thresholdBytes >= 0) ? thresholdBytes : (64 * 1024);
    var jsonStr = typeof obj === 'string' ? obj : JSON.stringify(obj);
    var rawLen = jsonStr.length;
    if (
      rawLen >= limit &&
      typeof global.CompressionStream === 'function' &&
      typeof global.Response === 'function' &&
      typeof global.Blob === 'function'
    ) {
      return Promise.resolve().then(function () {
        var rawBlob = new global.Blob([jsonStr]);
        if (typeof rawBlob.stream !== 'function') {
          return { body: jsonStr, gzipped: false, rawBytes: rawLen, wireBytes: rawLen };
        }
        var stream = rawBlob.stream().pipeThrough(new global.CompressionStream('gzip'));
        return new global.Response(stream).arrayBuffer().then(function (ab) {
          var gzBuf = new Uint8Array(ab);
          return {
            body: gzBuf,
            gzipped: true,
            rawBytes: rawLen,
            wireBytes: gzBuf.byteLength
          };
        });
      }).catch(function () {
        return { body: jsonStr, gzipped: false, rawBytes: rawLen, wireBytes: rawLen };
      });
    }
    return Promise.resolve({
      body: jsonStr,
      gzipped: false,
      rawBytes: rawLen,
      wireBytes: rawLen
    });
  }

  function postJsonWithRetryAndGzip(server, path, bodyObj, timeoutMs, maxRetries) {
    var retries = (typeof maxRetries === 'number' && maxRetries >= 0) ? maxRetries : 2;
    var backoffs = [600, 1400, 2600];

    return compressJsonBodyIfLarge(bodyObj).then(function (prepared) {
      var forcePlainFallback = false;

      function attemptSend(attempt) {
        var useGzip = Boolean(prepared.gzipped && !forcePlainFallback);
        var reqHeaders = { 'Content-Type': 'application/json' };
        if (useGzip) {
          reqHeaders['Content-Encoding'] = 'gzip';
        }
        var payloadToSend = useGzip
          ? prepared.body
          : (typeof prepared.body === 'string' ? prepared.body : JSON.stringify(bodyObj));
        var sentWireBytes = useGzip
          ? prepared.wireBytes
          : (typeof payloadToSend === 'string' ? payloadToSend.length : prepared.rawBytes);

        return liveFetch(server, path, {
          method: 'POST',
          rawBody: payloadToSend,
          headers: reqHeaders,
          timeoutMs: timeoutMs || 60000
        }).then(function (res) {
          res.gzipped = useGzip;
          res.rawBytes = prepared.rawBytes;
          res.wireBytes = sentWireBytes;
          return res;
        }).catch(function (err) {
          if (useGzip && err && err.status === 415) {
            forcePlainFallback = true;
            return attemptSend(attempt);
          }
          var isRetryable = Boolean(
            err && (
              err.code === 'ENETWORK' ||
              err.code === 'ETIMEDOUT' ||
              err.status >= 500 ||
              err.status === 429 ||
              err.status === 408
            )
          );
          if (isRetryable && attempt < retries) {
            var delayMs = backoffs[attempt] || 2000;
            return sleep(delayMs).then(function () {
              return attemptSend(attempt + 1);
            });
          }
          throw err;
        });
      }

      return attemptSend(0);
    });
  }

  var HEX64_RE = /^[0-9a-f]{64}$/i;

  function utf8StringToBytesAdapter(str) {
    var s = String(str == null ? '' : str);
    if (typeof TextEncoder === 'function') {
      return new TextEncoder().encode(s);
    }
    var out = [];
    for (var i = 0; i < s.length; i++) {
      var code = s.charCodeAt(i);
      if (code < 0x80) out.push(code);
      else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      else if (code >= 0xd800 && code <= 0xdbff && i + 1 < s.length) {
        var next = s.charCodeAt(++i);
        var cp = 0x10000 + (((code & 0x3ff) << 10) | (next & 0x3ff));
        out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
      } else {
        out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
      }
    }
    return new Uint8Array(out);
  }

  function base64StringToBytesAdapter(b64) {
    try {
      var clean = String(b64 || '').replace(/\s+/g, '');
      if (typeof global.atob === 'function') {
        var bin = global.atob(clean);
        var out = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) & 0xff;
        return out;
      }
    } catch (_) {}
    return new Uint8Array(0);
  }

  function sha256BytesFallbackSync(inputBytes) {
    function rotr(n, x) { return (x >>> n) | (x << (32 - n)); }
    var K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    var src = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes || []);
    var bitLen = src.length * 8;
    var padLen = ((src.length + 9 + 63) & ~63);
    var buf = new Uint8Array(padLen);
    buf.set(src, 0);
    buf[src.length] = 0x80;
    var hiBits = Math.floor(bitLen / 0x100000000);
    var loBits = bitLen >>> 0;
    buf[padLen - 8] = (hiBits >>> 24) & 0xff;
    buf[padLen - 7] = (hiBits >>> 16) & 0xff;
    buf[padLen - 6] = (hiBits >>> 8) & 0xff;
    buf[padLen - 5] = hiBits & 0xff;
    buf[padLen - 4] = (loBits >>> 24) & 0xff;
    buf[padLen - 3] = (loBits >>> 16) & 0xff;
    buf[padLen - 2] = (loBits >>> 8) & 0xff;
    buf[padLen - 1] = loBits & 0xff;

    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var W = new Int32Array(64);
    for (var off = 0; off < padLen; off += 64) {
      for (var t = 0; t < 16; t++) {
        var idx = off + t * 4;
        W[t] = (buf[idx] << 24) | (buf[idx + 1] << 16) | (buf[idx + 2] << 8) | buf[idx + 3];
      }
      for (var t2 = 16; t2 < 64; t2++) {
        var s0 = rotr(7, W[t2 - 15]) ^ rotr(18, W[t2 - 15]) ^ (W[t2 - 15] >>> 3);
        var s1 = rotr(17, W[t2 - 2]) ^ rotr(19, W[t2 - 2]) ^ (W[t2 - 2] >>> 10);
        W[t2] = (W[t2 - 16] + s0 + W[t2 - 7] + s1) | 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (var j = 0; j < 64; j++) {
        var S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
        var ch = (e & f) ^ (~e & g);
        var temp1 = (h + S1 + ch + K[j] + W[j]) | 0;
        var S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var temp2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + temp1) | 0;
        d = c; c = b; b = a; a = (temp1 + temp2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    var hex = '';
    for (var k = 0; k < 8; k++) {
      hex += (H[k] >>> 0).toString(16).padStart(8, '0');
    }
    return hex;
  }

  function sha256BytesAsyncAdapter(bytes) {
    if (global.crypto && global.crypto.subtle && typeof global.crypto.subtle.digest === 'function') {
      try {
        return global.crypto.subtle.digest('SHA-256', bytes).then(function (ab) {
          var arr = new Uint8Array(ab);
          var hex = '';
          for (var i = 0; i < arr.length; i++) {
            hex += arr[i].toString(16).padStart(2, '0');
          }
          return hex;
        }).catch(function () {
          return sha256BytesFallbackSync(bytes);
        });
      } catch (_) {}
    }
    return Promise.resolve(sha256BytesFallbackSync(bytes));
  }

  function prepareMagpieFilesWithHashesAsync(body, emitProg) {
    var rawInput = body.files !== undefined ? body.files : (body.fileMap || []);
    var rawList = [];
    if (Array.isArray(rawInput)) {
      rawList = rawInput;
    } else if (rawInput && typeof rawInput === 'object') {
      Object.keys(rawInput).forEach(function (k) {
        var v = rawInput[k];
        if (v && typeof v === 'object' && v.content !== undefined) {
          rawList.push(Object.assign({ path: k }, v));
        } else {
          rawList.push({ path: k, content: String(v == null ? '' : v), encoding: 'utf8' });
        }
      });
    }

    var prepared = [];
    var needHashIndices = [];
    for (var i = 0; i < rawList.length; i++) {
      var item = rawList[i];
      if (!item || !item.path) continue;
      var p = String(item.path).trim().replace(/\\/g, '/').replace(/^\/+/, '');
      if (!p) continue;
      var enc = item.encoding === 'base64' ? 'base64' : 'utf8';
      var content = String(item.content == null ? '' : item.content);
      var hasValidSha = typeof item.sha256 === 'string' && HEX64_RE.test(item.sha256);
      var hasValidSize = typeof item.sizeBytes === 'number' && item.sizeBytes >= 0;
      var rec = {
        path: p,
        content: content,
        encoding: enc,
        sizeBytes: hasValidSize ? item.sizeBytes : (typeof item.size === 'number' && item.size >= 0 ? item.size : -1),
        sha256: hasValidSha ? item.sha256.toLowerCase() : ''
      };
      if (!hasValidSha || rec.sizeBytes < 0) {
        needHashIndices.push(prepared.length);
      }
      prepared.push(rec);
    }

    function computeTotalBytes() {
      var sum = 0;
      for (var k = 0; k < prepared.length; k++) {
        sum += Math.max(0, Number(prepared[k].sizeBytes) || 0);
      }
      return sum;
    }

    if (needHashIndices.length === 0) {
      return Promise.resolve({ files: prepared, totalRawBytes: computeTotalBytes() });
    }

    var BATCH_SIZE = 50;
    var totalNeed = needHashIndices.length;

    function runHashBatch(offset) {
      if (offset >= totalNeed) {
        return Promise.resolve({ files: prepared, totalRawBytes: computeTotalBytes() });
      }
      var slice = needHashIndices.slice(offset, offset + BATCH_SIZE);
      return Promise.all(slice.map(function (targetIdx) {
        var r = prepared[targetIdx];
        var bytes = r.encoding === 'base64'
          ? base64StringToBytesAdapter(r.content)
          : utf8StringToBytesAdapter(r.content);
        r.sizeBytes = bytes.byteLength;
        return sha256BytesAsyncAdapter(bytes).then(function (hex) {
          r.sha256 = hex;
        });
      })).then(function () {
        var doneCount = Math.min(totalNeed, offset + slice.length);
        emitProg({
          phase: 'hashing',
          percent: Math.min(4, Math.max(1, Math.round((doneCount / totalNeed) * 4))),
          done: doneCount,
          total: totalNeed
        });
        if (offset + BATCH_SIZE < totalNeed) {
          return sleep(0).then(function () {
            return runHashBatch(offset + BATCH_SIZE);
          });
        }
        return { files: prepared, totalRawBytes: computeTotalBytes() };
      });
    }

    return runHashBatch(0);
  }

  function uploadMagpiePayloadLive(srv, endpointPath, body, onProgress) {
    function emitProg(info) {
      if (typeof onProgress === 'function') {
        try { onProgress(info); } catch (_) {}
      }
    }

    return prepareMagpieFilesWithHashesAsync(body, emitProg).then(function (prep) {
      var files = prep.files;
      var totalRawBytes = prep.totalRawBytes;
      var fullBody = Object.assign({}, body, { files: files });
      delete fullBody.fileMap;

      var useChunked = files.length > 0 && (totalRawBytes > 128 * 1024 || files.length > 20);
      if (!useChunked) {
        emitProg({
          phase: 'uploading',
          percent: 15,
          totalFiles: files.length,
          reusedCount: 0,
          uploadedFiles: 0,
          totalMissingFiles: files.length,
          wireBytesSent: 0
        });
        return postJsonWithRetryAndGzip(srv, endpointPath, fullBody, 60000, 2).then(function (res) {
          emitProg({
            phase: 'done',
            percent: 100,
            totalFiles: files.length,
            reusedCount: 0,
            uploadedFiles: files.length,
            totalMissingFiles: files.length,
            wireBytesSent: res.wireBytes || 0
          });
          return res;
        });
      }

      var uniqueHashes = [];
      var seenHash = {};
      for (var i = 0; i < files.length; i++) {
        var h = files[i].sha256;
        if (h && !seenHash[h]) {
          seenHash[h] = 1;
          uniqueHashes.push(h);
        }
      }

      var wireBytesSent = 0;
      emitProg({
        phase: 'checking',
        percent: 5,
        totalFiles: files.length,
        uniqueHashes: uniqueHashes.length,
        wireBytesSent: 0
      });

      return postJsonWithRetryAndGzip(srv, '/api/magpie/check-blobs', { hashes: uniqueHashes }, 30000, 2).then(
        function (chkRes) {
          wireBytesSent += (chkRes.wireBytes || 0);
          var chkData = chkRes.data || {};
          var missingSet = {};
          if (Array.isArray(chkData.missing)) {
            chkData.missing.forEach(function (mh) { if (mh) missingSet[String(mh).toLowerCase()] = 1; });
          } else if (Array.isArray(chkData.missingHashes)) {
            chkData.missingHashes.forEach(function (mh) { if (mh) missingSet[String(mh).toLowerCase()] = 1; });
          } else if (Array.isArray(chkData.present) || Array.isArray(chkData.existing)) {
            var presentMap = {};
            (chkData.present || chkData.existing || []).forEach(function (ph) {
              if (ph) presentMap[String(ph).toLowerCase()] = 1;
            });
            uniqueHashes.forEach(function (uh) {
              if (!presentMap[uh]) missingSet[uh] = 1;
            });
          } else {
            uniqueHashes.forEach(function (uh) { missingSet[uh] = 1; });
          }

          var missingBlobs = [];
          var queuedBlobHash = {};
          for (var fIdx = 0; fIdx < files.length; fIdx++) {
            var fileRec = files[fIdx];
            if (missingSet[fileRec.sha256] && !queuedBlobHash[fileRec.sha256]) {
              queuedBlobHash[fileRec.sha256] = 1;
              missingBlobs.push({
                sha256: fileRec.sha256,
                encoding: fileRec.encoding,
                sizeBytes: fileRec.sizeBytes,
                content: fileRec.content
              });
            }
          }

          var totalMissingFiles = missingBlobs.length;
          var reusedCount = Math.max(0, files.length - totalMissingFiles);
          var MAX_CHUNK_RAW_BYTES = Math.floor(2.5 * 1024 * 1024);
          var MAX_CHUNK_FILES = 150;
          var chunks = [];
          var curChunk = [];
          var curBytes = 0;

          for (var bIdx = 0; bIdx < missingBlobs.length; bIdx++) {
            var blobItem = missingBlobs[bIdx];
            var itemRawLen = Math.max(Number(blobItem.sizeBytes) || 0, String(blobItem.content || '').length);
            if (curChunk.length > 0 && (curChunk.length >= MAX_CHUNK_FILES || (curBytes + itemRawLen) > MAX_CHUNK_RAW_BYTES)) {
              chunks.push(curChunk);
              curChunk = [];
              curBytes = 0;
            }
            curChunk.push(blobItem);
            curBytes += itemRawLen;
          }
          if (curChunk.length > 0) chunks.push(curChunk);

          var totalChunks = chunks.length;
          var uploadedFiles = 0;

          function uploadNextChunk(cIdx) {
            if (cIdx >= totalChunks) {
              if (totalChunks === 0) {
                emitProg({
                  phase: 'uploading',
                  percent: 88,
                  chunkIndex: 0,
                  totalChunks: 0,
                  reusedCount: reusedCount,
                  uploadedFiles: 0,
                  totalMissingFiles: 0,
                  wireBytesSent: wireBytesSent
                });
              }
              return Promise.resolve();
            }
            if (cIdx === 0) {
              emitProg({
                phase: 'uploading',
                percent: 10,
                chunkIndex: 1,
                totalChunks: totalChunks,
                reusedCount: reusedCount,
                uploadedFiles: 0,
                totalMissingFiles: totalMissingFiles,
                wireBytesSent: wireBytesSent
              });
            }
            var chunk = chunks[cIdx];
            return postJsonWithRetryAndGzip(srv, '/api/magpie/upload-blobs', { blobs: chunk }, 60000, 2).then(function (upRes) {
              uploadedFiles += chunk.length;
              wireBytesSent += (upRes.wireBytes || 0);
              var pct = Math.round(10 + ((cIdx + 1) / totalChunks) * 78);
              emitProg({
                phase: 'uploading',
                percent: pct,
                chunkIndex: cIdx + 1,
                totalChunks: totalChunks,
                reusedCount: reusedCount,
                uploadedFiles: uploadedFiles,
                totalMissingFiles: totalMissingFiles,
                wireBytesSent: wireBytesSent
              });
              return uploadNextChunk(cIdx + 1);
            });
          }

          return uploadNextChunk(0).then(function () {
            emitProg({
              phase: 'committing',
              percent: 92,
              chunkIndex: totalChunks,
              totalChunks: totalChunks,
              reusedCount: reusedCount,
              uploadedFiles: totalMissingFiles,
              totalMissingFiles: totalMissingFiles,
              wireBytesSent: wireBytesSent
            });

            var manifestFiles = files.map(function (f) {
              return {
                path: f.path,
                encoding: f.encoding,
                sizeBytes: f.sizeBytes,
                sha256: f.sha256,
                blobOnly: true
              };
            });
            var manifestBody = Object.assign({}, fullBody, { files: manifestFiles });

            return postJsonWithRetryAndGzip(srv, endpointPath, manifestBody, 60000, 2).catch(function (commitErr) {
              var isMissingBlob = Boolean(
                commitErr && (
                  commitErr.status === 409 ||
                  (commitErr.data && commitErr.data.code === 'MISSING_BLOB') ||
                  /MISSING_BLOB/i.test(String(commitErr.message || ''))
                )
              );
              if (isMissingBlob) {
                return postJsonWithRetryAndGzip(srv, endpointPath, fullBody, 120000, 2);
              }
              throw commitErr;
            }).then(function (commitRes) {
              wireBytesSent += (commitRes.wireBytes || 0);
              emitProg({
                phase: 'done',
                percent: 100,
                chunkIndex: totalChunks,
                totalChunks: totalChunks,
                reusedCount: reusedCount,
                uploadedFiles: totalMissingFiles,
                totalMissingFiles: totalMissingFiles,
                wireBytesSent: wireBytesSent
              });
              return commitRes;
            });
          });
        },
        function (chkErr) {
          if (chkErr && (chkErr.status === 404 || chkErr.status === 405 || chkErr.status === 501)) {
            emitProg({
              phase: 'uploading',
              percent: 18,
              totalFiles: files.length,
              reusedCount: 0,
              uploadedFiles: 0,
              totalMissingFiles: files.length,
              wireBytesSent: 0
            });
            return postJsonWithRetryAndGzip(srv, endpointPath, fullBody, 120000, 2).then(function (fallbackRes) {
              emitProg({
                phase: 'done',
                percent: 100,
                totalFiles: files.length,
                reusedCount: 0,
                uploadedFiles: files.length,
                totalMissingFiles: files.length,
                wireBytesSent: fallbackRes.wireBytes || 0
              });
              return fallbackRes;
            });
          }
          throw chkErr;
        }
      );
    });
  }

  adapter.pushMagpieSnapshot = function (serverInput, payload, onProgress) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    var body = payload && typeof payload === 'object' ? payload : {};
    function emitProg(info) {
      if (typeof onProgress === 'function') {
        try { onProgress(info); } catch (_) {}
      }
    }

    if (isLiveMode()) {
      if (!srv) return Promise.reject(new Error('请先选择目标服务器节点'));
      return uploadMagpiePayloadLive(srv, '/api/magpie/snapshots', body, onProgress).then(function (res) {
        var d = res.data || {};
        logConsole('SUCCESS', srv.name, 'magpie-sync', '已上传设备快照至远端仓库: ' + (body.deviceName || body.name || 'device'), 'logs');
        return Object.assign({ ok: true }, d);
      });
    }

    emitProg({ phase: 'uploading', percent: 25 });
    return sleep(220).then(function () {
      var devName = String(body.deviceName || body.name || body.label || 'Local-Workstation').trim() || 'Local-Workstation';
      var filesInput = body.files !== undefined ? body.files : (body.fileMap || {});
      var filesArr = normalizeMagpieFilesArray(filesInput);
      if (!filesArr.length) {
        throw new Error('快照中未包含任何有效的 Magpie 配置文件');
      }
      var meta = computeMagpieBundleMeta(filesArr);
      var nowIso = new Date().toISOString();
      var snapId = body.id || ('snap-' + sanitizeSlug(devName));
      var existingIdx = mockMagpieRepo.snapshots.findIndex(function (s) {
        return s.id === snapId || s.deviceName.toLowerCase() === devName.toLowerCase();
      });
      var snapObj = {
        id: existingIdx >= 0 ? mockMagpieRepo.snapshots[existingIdx].id : snapId,
        deviceName: devName,
        name: devName,
        label: devName,
        platform: body.platform || 'win32',
        os: body.os || body.platform || 'Local Workstation',
        sourcePath: body.sourcePath || '~/.magpie',
        note: String(body.note || body.message || '从工作台上传的设备配置快照'),
        message: String(body.message || body.note || '从工作台上传的设备配置快照'),
        createdAt: existingIdx >= 0 ? mockMagpieRepo.snapshots[existingIdx].createdAt : nowIso,
        pushedAt: nowIso,
        updatedAt: nowIso,
        fileCount: meta.fileCount,
        totalBytes: meta.totalBytes,
        hash: meta.hash,
        files: filesArr,
        fileMap: buildMagpieFileMap(filesArr)
      };
      if (existingIdx >= 0) {
        mockMagpieRepo.snapshots[existingIdx] = snapObj;
      } else {
        mockMagpieRepo.snapshots.unshift(snapObj);
      }
      var promoted = Boolean(body.promoteToMaster);
      if (promoted) {
        var nextRev = (Number(mockMagpieRepo.master.revision) || 1) + 1;
        mockMagpieRepo.master = {
          id: 'master',
          name: 'master',
          deviceName: devName,
          label: String(body.label || snapObj.note),
          revision: nextRev,
          updatedAt: nowIso,
          lastMergedFrom: devName,
          message: String(body.label || snapObj.message),
          fileCount: meta.fileCount,
          totalBytes: meta.totalBytes,
          hash: meta.hash,
          files: filesArr,
          fileMap: buildMagpieFileMap(filesArr)
        };
      }
      emitProg({ phase: 'done', percent: 100, uploadedFiles: meta.fileCount, totalMissingFiles: meta.fileCount, wireBytesSent: meta.totalBytes });
      logConsole('SUCCESS', (srv && srv.name) || 'mock', 'magpie-sync', '[Mock] 已推送 Magpie 设备快照: ' + devName + ' (' + meta.fileCount + ' 个文件)', 'logs');
      return {
        ok: true,
        promotedToMaster: promoted,
        revision: mockMagpieRepo.master.revision,
        master: cloneJsonSafe(mockMagpieRepo.master),
        snapshot: cloneJsonSafe(snapObj),
        snapshots: cloneJsonSafe(mockMagpieRepo.snapshots)
      };
    });
  };

  adapter.commitMagpieMerge = function (serverInput, payload, onProgress) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    var body = payload && typeof payload === 'object' ? payload : {};
    function emitProg(info) {
      if (typeof onProgress === 'function') {
        try { onProgress(info); } catch (_) {}
      }
    }

    if (isLiveMode()) {
      if (!srv) return Promise.reject(new Error('请先选择目标服务器节点'));
      return uploadMagpiePayloadLive(srv, '/api/magpie/commit-merge', body, onProgress).then(function (res) {
        var d = res.data || {};
        logConsole('SUCCESS', srv.name, 'magpie-sync', '已提交合并结果至远端 Magpie master 主干', 'logs');
        return Object.assign({ ok: true }, d);
      });
    }

    emitProg({ phase: 'uploading', percent: 25 });
    return sleep(260).then(function () {
      var filesInput = body.files !== undefined ? body.files : (body.fileMap || mockMagpieRepo.master.files);
      var filesArr = normalizeMagpieFilesArray(filesInput);
      if (!filesArr.length) {
        throw new Error('合并提交内容不能为空');
      }
      var meta = computeMagpieBundleMeta(filesArr);
      var nowIso = new Date().toISOString();
      var nextRev = (Number(mockMagpieRepo.master.revision) || 1) + 1;
      var msg = String(body.label || body.message || body.commitMessage || body.note || ('Merge multi-device Magpie configuration (rev ' + nextRev + ')'));
      var sourceDev = String(body.sourceDevice || 'Workbench-Merge');
      var baseIds = Array.isArray(body.baseSnapshotIds) ? body.baseSnapshotIds : [];
      var srcDevices = Array.isArray(body.sourceDevices)
        ? body.sourceDevices
        : (baseIds.length ? baseIds : [sourceDev]);

      mockMagpieRepo.master = {
        id: 'master',
        name: 'master',
        deviceName: sourceDev,
        label: msg,
        revision: nextRev,
        updatedAt: nowIso,
        lastMergedFrom: srcDevices.join(' + '),
        message: msg,
        fileCount: meta.fileCount,
        totalBytes: meta.totalBytes,
        hash: meta.hash,
        files: filesArr,
        fileMap: buildMagpieFileMap(filesArr)
      };

      var mergeSnap = {
        id: 'merge-v' + nextRev + '-' + Date.now().toString(36).slice(-4),
        revision: nextRev,
        deviceName: sourceDev,
        name: sourceDev,
        label: 'v' + nextRev + ' · ' + msg,
        kind: 'merge',
        baseSnapshotIds: baseIds,
        createdAt: nowIso,
        updatedAt: nowIso,
        fileCount: meta.fileCount,
        totalBytes: meta.totalBytes,
        hash: meta.hash,
        files: filesArr,
        fileMap: buildMagpieFileMap(filesArr)
      };
      mockMagpieRepo.snapshots.unshift(mergeSnap);

      var commitRec = {
        id: 'mcommit-00' + nextRev,
        revision: nextRev,
        message: msg,
        sourceDevices: srcDevices,
        author: 'admin',
        fileCount: meta.fileCount,
        hash: meta.hash,
        createdAt: nowIso
      };
      mockMagpieRepo.mergeHistory.unshift(commitRec);

      emitProg({ phase: 'done', percent: 100, uploadedFiles: meta.fileCount, totalMissingFiles: meta.fileCount, wireBytesSent: meta.totalBytes });
      logConsole('SUCCESS', (srv && srv.name) || 'mock', 'magpie-sync', '[Mock] Magpie master 合并提交完成 (rev ' + nextRev + ', ' + meta.fileCount + ' 文件)', 'logs');
      return {
        ok: true,
        revision: nextRev,
        master: cloneJsonSafe(mockMagpieRepo.master),
        snapshot: cloneJsonSafe(mergeSnap),
        commit: cloneJsonSafe(commitRec)
      };
    });
  };

  adapter.deleteMagpieSnapshot = function (serverInput, snapshotId) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    var targetId = String(snapshotId || '').trim();
    if (!targetId) return Promise.reject(new Error('未指定要删除的快照 ID'));

    if (isLiveMode()) {
      if (!srv) return Promise.reject(new Error('请先选择目标服务器节点'));
      return liveFetch(srv, '/api/magpie/snapshots/' + encodeURIComponent(targetId), {
        method: 'DELETE',
        timeoutMs: 15000
      }).then(function (res) {
        logConsole('WARN', srv.name, 'magpie-sync', '已删除远端 Magpie 快照: ' + targetId, 'logs');
        return Object.assign({ ok: true, deletedId: targetId }, res.data || {});
      });
    }

    return sleep(140).then(function () {
      mockMagpieRepo.snapshots = mockMagpieRepo.snapshots.filter(function (s) {
        return s.id !== targetId && s.deviceName !== targetId;
      });
      logConsole('WARN', (srv && srv.name) || 'mock', 'magpie-sync', '[Mock] 已删除设备快照: ' + targetId, 'logs');
      return { ok: true, deletedId: targetId };
    });
  };

  adapter.getMagpieExportTarUrl = function (serverInput, target) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    var pathWithQuery = '/api/magpie/export-tar?target=master';
    if (typeof target === 'string' && target.trim()) {
      pathWithQuery = '/api/magpie/export-tar?target=' + encodeURIComponent(target.trim());
    } else if (target && typeof target === 'object') {
      var parts = [];
      Object.keys(target).forEach(function (k) {
        if (target[k] !== undefined && target[k] !== null && target[k] !== '') {
          parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(target[k])));
        }
      });
      pathWithQuery = '/api/magpie/export-tar' + (parts.length ? ('?' + parts.join('&')) : '?target=master');
    }
    return buildAuthenticatedServerDownloadUrl(srv, pathWithQuery);
  };

  adapter.restoreMagpieWebdavHistory = function (serverInput, historyId) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    var reqBody = (historyId && typeof historyId === 'object')
      ? Object.assign({}, historyId)
      : { historyId: String(historyId || ''), id: String(historyId || '') };

    if (isLiveMode()) {
      if (!srv) return Promise.reject(new Error('请先选择目标服务器节点'));
      return liveFetch(srv, '/api/magpie/webdav-restore', {
        method: 'POST',
        body: reqBody,
        timeoutMs: 30000
      }).then(function (res) {
        logConsole('SUCCESS', srv.name, 'magpie-sync', '已从 WebDAV 历史归档恢复快照: ' + (reqBody.historyId || reqBody.id), 'logs');
        return Object.assign({ ok: true }, res.data || {});
      });
    }

    return sleep(220).then(function () {
      var hid = reqBody.historyId || reqBody.id;
      var item = mockMagpieRepo.webdavHistory.find(function (h) {
        return h.id === hid || h.historyId === hid || h.filename === hid;
      }) || mockMagpieRepo.webdavHistory[0];
      if (!item) {
        throw new Error('未找到对应的 WebDAV 历史备份归档');
      }
      var nowIso = new Date().toISOString();
      var restoredPath = item.originalPath || item.path || 'providers.json';
      var restoredWebdavFile = {
        path: restoredPath,
        href: '/webdav/' + restoredPath,
        sizeBytes: item.sizeBytes || 1024,
        sha256: item.sha256 || item.hash || '',
        updatedAt: nowIso
      };
      if (!Array.isArray(mockMagpieRepo.webdavFiles)) mockMagpieRepo.webdavFiles = [];
      var wIdx = mockMagpieRepo.webdavFiles.findIndex(function (f) { return f.path === restoredPath; });
      if (wIdx >= 0) mockMagpieRepo.webdavFiles[wIdx] = restoredWebdavFile;
      else mockMagpieRepo.webdavFiles.unshift(restoredWebdavFile);

      logConsole('SUCCESS', (srv && srv.name) || 'mock', 'magpie-sync', '[Mock] 已从 WebDAV 历史备份恢复文件: ' + restoredPath, 'logs');
      return {
        ok: true,
        historyId: item.historyId || item.id,
        restoredPath: restoredPath,
        restored: restoredWebdavFile
      };
    });
  };

  adapter.syncMagpieGithub = function (serverInput, payload) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    var st = getStore();
    var rawBody = payload && typeof payload === 'object' ? Object.assign({}, payload) : {};
    var resolvedBody = (st && typeof st.resolveVaultReferences === 'function')
      ? st.resolveVaultReferences(rawBody)
      : rawBody;

    if (isLiveMode()) {
      if (!srv) return Promise.reject(new Error('请先选择目标服务器节点'));
      return liveFetch(srv, '/api/magpie/github-sync', {
        method: 'POST',
        body: resolvedBody,
        timeoutMs: 60000
      }).then(function (res) {
        var d = res.data || {};
        logConsole('SUCCESS', srv.name, 'magpie-sync', 'Magpie GitHub 远程仓库同步成功 (' + (resolvedBody.direction || resolvedBody.action || 'push') + ')', 'logs');
        return Object.assign({ ok: true }, d);
      });
    }

    return sleep(420).then(function () {
      var fullRepo = resolvedBody.owner && resolvedBody.repo
        ? (resolvedBody.owner + '/' + resolvedBody.repo)
        : String(resolvedBody.repo || mockMagpieRepo.github.repo || 'user/magpie-config-backup').trim();
      var branch = String(resolvedBody.branch || mockMagpieRepo.github.branch || 'main').trim() || 'main';
      var folder = String(resolvedBody.folder || resolvedBody.subDir || 'magpie-sync');
      var direction = String(resolvedBody.direction || resolvedBody.action || 'push').toLowerCase();
      var nowIso = new Date().toISOString();
      var sha = quickTextHash(fullRepo + ':' + nowIso).slice(0, 7);
      mockMagpieRepo.github = {
        configured: Boolean(fullRepo),
        repo: fullRepo,
        branch: branch,
        subDir: folder,
        lastSyncedAt: nowIso,
        lastCommitSha: sha,
        lastDirection: direction
      };
      var pulledSnap = null;
      if (direction === 'pull') {
        var pulledFiles = cloneJsonSafe(mockMagpieRepo.master.files);
        var pMeta = computeMagpieBundleMeta(pulledFiles);
        pulledSnap = {
          id: 'snap-gh-' + Date.now().toString(36),
          deviceName: 'GitHub:' + fullRepo,
          name: 'GitHub:' + fullRepo,
          label: '从 GitHub ' + branch + ':' + folder + ' 拉取快照',
          kind: 'github',
          createdAt: nowIso,
          updatedAt: nowIso,
          fileCount: pMeta.fileCount,
          totalBytes: pMeta.totalBytes,
          hash: pMeta.hash,
          files: pulledFiles,
          fileMap: buildMagpieFileMap(pulledFiles)
        };
        mockMagpieRepo.snapshots.unshift(pulledSnap);
      }
      logConsole('SUCCESS', (srv && srv.name) || 'mock', 'magpie-sync', '[Mock] GitHub (' + fullRepo + '@' + branch + ') ' + direction + ' 同步完成 · commit ' + sha, 'logs');
      return {
        ok: true,
        direction: direction,
        repo: fullRepo,
        repoUrl: 'https://github.com/' + fullRepo,
        branch: branch,
        commitSha: sha,
        filesCount: mockMagpieRepo.master.files.length,
        filesSynced: mockMagpieRepo.master.files.length,
        snapshot: pulledSnap ? cloneJsonSafe(pulledSnap) : null,
        syncedAt: nowIso,
        github: cloneJsonSafe(mockMagpieRepo.github)
      };
    });
  };

  adapter.scanLocalMagpieViaDeployer = function (deployerUrl, opts) {
    var base = String(deployerUrl || 'http://127.0.0.1:17880').trim().replace(/\/+$/, '');
    var includeSignins = Boolean(opts && opts.includeSignins);
    var includeSkills = Boolean(opts && opts.includeSkills);
    var qs = '?includeSignins=' + (includeSignins ? '1' : '0') + '&includeSkills=' + (includeSkills ? '1' : '0');
    return global.fetch(base + '/api/magpie/local-scan' + qs, {
      method: 'GET',
      headers: { Accept: 'application/json' }
    }).then(
      function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok || (data && data.ok === false)) {
            throw new Error((data && (data.error || data.message)) || ('本地 Deployer 扫描失败 (HTTP ' + res.status + ')'));
          }
          var d = data || {};
          var dir = d.configDir || d.magpieDir || d.dir || '';
          return Object.assign({ ok: true, deployerUrl: base, configDir: dir, magpieDir: dir }, d);
        });
      },
      function () {
        if (!isLiveMode()) {
          var sampleFiles = cloneJsonSafe((mockMagpieRepo.snapshots[0] && mockMagpieRepo.snapshots[0].files) || mockMagpieRepo.master.files);
          if (includeSkills) {
            sampleFiles.push({
              path: 'library/skills/code-review-pro/SKILL.md',
              encoding: 'utf8',
              content: '---\nname: code-review-pro\nversion: 1.4.2\ndescription: 自动化 PR 代码审查与安全漏洞检查规范\n---\n\n# Code Review Pro\n',
              size: 132,
              bytes: 132
            });
          }
          return {
            ok: true,
            exists: true,
            deployerUrl: base,
            configDir: '~/.config/magpie',
            magpieDir: '~/.config/magpie',
            deviceName: 'Local-Dev-PC',
            skillsSummary: {
              skillFoldersCount: 2,
              totalFiles: 3
            },
            files: sampleFiles
          };
        }
        throw new Error('无法连接本机 Deployer (' + base + ')，请先在当前电脑启动 agent-nexus-deployer，或直接使用浏览器拖拽/选择本地 ~/.config/magpie 目录');
      }
    );
  };

  adapter.scanLocalMagpieSkills = function (deployerUrl) {
    var base = String(deployerUrl || 'http://127.0.0.1:17880').trim().replace(/\/+$/, '');
    function buildMockSkillsResult() {
      var mockSkills = [
        {
          slug: 'code-review-pro',
          name: 'code-review-pro',
          version: '1.4.2',
          description: '从本机 Magpie library/skills 提取的 PR 代码审查、安全漏洞排查与架构异味检查规范',
          tags: ['magpie', 'review', 'security'],
          files: [
            {
              path: 'SKILL.md',
              encoding: 'utf8',
              content: [
                '---',
                'name: code-review-pro',
                'version: 1.4.2',
                'description: 自动化 PR 代码审查、安全漏洞扫描与架构异味检查规范',
                'tags: [magpie, review, security]',
                '---',
                '',
                '# Code Review Pro',
                '',
                '1. 优先排查权限绕过、命令注入、路径穿越与密钥硬编码。',
                '2. 核查并发竞态、未关闭句柄与错误处理吞异常。'
              ].join('\n')
            },
            {
              path: 'references/checklist.md',
              encoding: 'utf8',
              content: '# Security Review Checklist\n- Input validation & path normalization\n- Constant-time token verification\n'
            }
          ]
        },
        {
          slug: 'rtl-verilator-triage',
          name: 'rtl-verilator-triage',
          version: '2.0.1',
          description: 'SystemVerilog / Verilator 仿真告警分级与时序违例自动定位技能包',
          tags: ['magpie', 'eda', 'rtl'],
          files: [
            {
              path: 'SKILL.md',
              encoding: 'utf8',
              content: [
                '---',
                'name: rtl-verilator-triage',
                'version: 2.0.1',
                'description: SystemVerilog / Verilator 仿真告警分级与时序违例自动定位技能包',
                'tags: [magpie, eda, rtl]',
                '---',
                '',
                '# RTL & Verilator Triage',
                '',
                '- Run `verilator --lint-only -Wall` before synthesis and classify latch/width warnings.'
              ].join('\n')
            }
          ]
        }
      ];
      var totalFiles = 0;
      var totalBytes = 0;
      mockSkills.forEach(function (sk) {
        (sk.files || []).forEach(function (f) {
          totalFiles++;
          totalBytes += String(f.content || '').length;
        });
      });
      return {
        ok: true,
        deployerUrl: base,
        magpieDir: '~/.config/magpie',
        deviceName: 'Local-Dev-PC',
        totalSkills: mockSkills.length,
        totalFiles: totalFiles,
        totalBytes: totalBytes,
        skippedBinaryOrLargeCount: 0,
        skills: mockSkills
      };
    }

    return global.fetch(base + '/api/magpie/local-skills', {
      method: 'GET',
      headers: { Accept: 'application/json' }
    }).then(
      function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok || (data && data.ok === false)) {
            if (!isLiveMode() && res.status === 404) {
              return buildMockSkillsResult();
            }
            throw new Error((data && (data.error || data.message)) || ('扫描本机 Magpie Skills 失败 (HTTP ' + res.status + ')'));
          }
          var d = data || {};
          var skillsArr = Array.isArray(d.skills) ? d.skills : [];
          var dir = d.magpieDir || d.configDir || d.dir || '~/.config/magpie';
          var totalFiles = typeof d.totalFiles === 'number'
            ? d.totalFiles
            : skillsArr.reduce(function (acc, s) { return acc + (Array.isArray(s && s.files) ? s.files.length : 0); }, 0);
          var totalBytes = typeof d.totalBytes === 'number'
            ? d.totalBytes
            : skillsArr.reduce(function (acc, s) {
                return acc + (Array.isArray(s && s.files)
                  ? s.files.reduce(function (a, f) { return a + (Number(f && f.sizeBytes) || String((f && f.content) || '').length); }, 0)
                  : 0);
              }, 0);
          return Object.assign({
            ok: true,
            deployerUrl: base,
            magpieDir: dir,
            deviceName: d.deviceName || d.hostname || 'Local-Workstation',
            totalSkills: typeof d.totalSkills === 'number' ? d.totalSkills : skillsArr.length,
            totalFiles: totalFiles,
            totalBytes: totalBytes,
            skippedBinaryOrLargeCount: Number(d.skippedBinaryOrLargeCount || d.skippedCount || 0) || 0,
            skills: skillsArr
          }, d, {
            ok: true,
            magpieDir: dir,
            skills: skillsArr
          });
        });
      },
      function () {
        if (!isLiveMode()) {
          return buildMockSkillsResult();
        }
        throw new Error('无法连接本机 Deployer (' + base + ') 提取 Magpie Skills');
      }
    );
  };

  adapter.applyLocalMagpieViaDeployer = function (deployerUrl, files) {
    var base = String(deployerUrl || 'http://127.0.0.1:17880').trim().replace(/\/+$/, '');
    var reqBody;
    if (Array.isArray(files)) {
      reqBody = { files: files, fileMap: buildMagpieFileMap(normalizeMagpieFilesArray(files)), backup: true };
    } else if (files && typeof files === 'object' && (Array.isArray(files.files) || (files.files && typeof files.files === 'object') || files.fileMap)) {
      reqBody = Object.assign({ backup: true }, files);
    } else if (files && typeof files === 'object') {
      var norm = normalizeMagpieFilesArray(files);
      reqBody = { files: norm, fileMap: buildMagpieFileMap(norm), backup: true };
    } else {
      return Promise.reject(new Error('未提供要写入本机的 Magpie 配置文件列表'));
    }

    return global.fetch(base + '/api/magpie/local-apply', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify(reqBody)
    }).then(
      function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok || (data && data.ok === false)) {
            throw new Error((data && (data.error || data.message)) || ('写入本机 ~/.config/magpie 失败 (HTTP ' + res.status + ')'));
          }
          var d = data || {};
          var dir = d.configDir || d.magpieDir || '';
          return Object.assign({ ok: true, deployerUrl: base, configDir: dir, magpieDir: dir }, d);
        });
      },
      function () {
        if (!isLiveMode()) {
          var cnt = Array.isArray(reqBody.files) ? reqBody.files.length : 0;
          return {
            ok: true,
            deployerUrl: base,
            writtenCount: cnt,
            backupCount: cnt,
            configDir: '~/.config/magpie',
            magpieDir: '~/.config/magpie'
          };
        }
        throw new Error('无法连接本机 Deployer (' + base + ')，请先启动 agent-nexus-deployer 或下载 .tar.gz 解压至 ~/.config/magpie');
      }
    );
  };

  /* ============================================================================
   * v2.2 Methods: Virtual Gateway Groups, Local Clients Discovery/Sync,
   * Scoped Client Tokens, Reverse-Proxy Health Check & Auto-Backups
   * ========================================================================== */

  function generateRandomHex(byteCount) {
    var count = Math.max(4, Number(byteCount) || 18);
    var hex = '';
    if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
      var arr = new Uint8Array(count);
      global.crypto.getRandomValues(arr);
      for (var i = 0; i < arr.length; i++) {
        hex += arr[i].toString(16).padStart(2, '0');
      }
      return hex;
    }
    for (var j = 0; j < count; j++) {
      hex += Math.floor(Math.random() * 256).toString(16).padStart(2, '0');
    }
    return hex;
  }

  function sanitizeGatewayGroupSlug(rawVal) {
    var clean = String(rawVal || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^[-_]+|[-_]+$/g, '')
      .slice(0, 48);
    return clean || 'group';
  }

  function normalizeGatewayGroupsResult(raw) {
    var src = (raw && typeof raw === 'object') ? raw : {};
    var rawExcluded = Array.isArray(src.superGatewayExcludedSlugs)
      ? src.superGatewayExcludedSlugs
      : (Array.isArray(src.excludedSlugs) ? src.excludedSlugs : []);
    var exSeen = {};
    var superGatewayExcludedSlugs = [];
    for (var i = 0; i < rawExcluded.length; i++) {
      var exSlug = sanitizeGatewayGroupSlug(rawExcluded[i]);
      if (exSlug && exSlug !== 'group' && !exSeen[exSlug]) {
        exSeen[exSlug] = 1;
        superGatewayExcludedSlugs.push(exSlug);
      } else if (String(rawExcluded[i] || '').trim().toLowerCase() === 'group' && !exSeen.group) {
        exSeen.group = 1;
        superGatewayExcludedSlugs.push('group');
      }
    }

    var rawGroups = [];
    if (Array.isArray(src.groups)) {
      rawGroups = src.groups;
    } else if (src.groups && typeof src.groups === 'object') {
      rawGroups = Object.keys(src.groups).map(function (k) {
        return Object.assign({ slug: k }, src.groups[k] || {});
      });
    }

    var grpSeen = {};
    var groups = [];
    for (var g = 0; g < rawGroups.length; g++) {
      var item = rawGroups[g];
      if (!item || typeof item !== 'object') continue;
      var rawKey = String(item.slug || item.id || item.key || item.name || '').trim();
      if (!rawKey) continue;
      var gSlug = sanitizeGatewayGroupSlug(rawKey);
      if (!gSlug || gSlug === 'all' || grpSeen[gSlug]) continue;
      grpSeen[gSlug] = 1;

      var rawMembers = Array.isArray(item.mcpSlugs)
        ? item.mcpSlugs
        : (Array.isArray(item.slugs) ? item.slugs : (Array.isArray(item.mcps) ? item.mcps : []));
      var mSeen = {};
      var members = [];
      for (var m = 0; m < rawMembers.length; m++) {
        var mRaw = String(rawMembers[m] || '').trim();
        if (!mRaw) continue;
        var ms = sanitizeSlug(mRaw);
        if (ms && !mSeen[ms]) {
          mSeen[ms] = 1;
          members.push(ms);
        }
      }

      groups.push({
        slug: gSlug,
        name: String(item.name || item.label || gSlug).trim() || gSlug,
        description: String(item.description || '').trim(),
        enabled: item.enabled !== false,
        mcpSlugs: members,
        slugs: members.slice()
      });
    }

    return {
      ok: true,
      superGatewayExcludedSlugs: superGatewayExcludedSlugs,
      groups: groups
    };
  }

  var mockGatewayGroupsByServer = {};

  function getOrSeedMockGatewayGroups(srv) {
    var key = (srv && srv.id) || 'default';
    if (!mockGatewayGroupsByServer[key]) {
      var st = getStore();
      var serverMcps = (st && srv)
        ? (st.getState().mcps || []).filter(function (m) { return m && m.serverId === srv.id; })
        : [];
      var slugs = serverMcps.map(function (m) { return sanitizeSlug(m.slug || m.name); }).filter(Boolean);
      var coreMembers = slugs.length > 0 ? slugs.slice(0, Math.min(3, slugs.length)) : ['filesystem', 'git', 'fetch'];
      mockGatewayGroupsByServer[key] = {
        superGatewayExcludedSlugs: [],
        groups: [
          {
            slug: 'dev-core',
            name: '核心研发工具组',
            description: '聚合代码检索、文件系统与常用开发 MCP 工具，精简上下文 Token 占用',
            enabled: true,
            mcpSlugs: coreMembers,
            slugs: coreMembers.slice()
          }
        ]
      };
    }
    return mockGatewayGroupsByServer[key];
  }

  /* 1. adapter.getGroupGatewayUrl(serverInput, groupSlug) */
  adapter.getGroupGatewayUrl = function (serverInput, groupSlug) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    var cleanSlug = sanitizeGatewayGroupSlug(groupSlug);
    var base = '';
    if (srv && isSelfHostServer(srv)) {
      base =
        (global.MCPRelay && global.MCPRelay.gatewayInfo && global.MCPRelay.gatewayInfo.publicUrl) ||
        getServerGatewayBaseUrl(srv) ||
        (isHttpOrigin() ? global.location.origin : '') ||
        'http://127.0.0.1:8443';
    } else if (srv) {
      base = getServerGatewayBaseUrl(srv);
    }
    if (!base) {
      base =
        (global.MCPRelay && global.MCPRelay.gatewayInfo && global.MCPRelay.gatewayInfo.publicUrl) ||
        (isHttpOrigin() ? global.location.origin : '') ||
        'http://127.0.0.1:8443';
    }
    return String(base).replace(/\/+$/, '') + '/mcp/group/' + encodeURIComponent(cleanSlug);
  };

  /* 2. adapter.getGatewayGroups & adapter.saveGatewayGroups */
  adapter.getGatewayGroups = function (serverInput) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    if (isLiveMode()) {
      if (!srv) return Promise.reject(new Error('请先选择目标服务器节点'));
      return liveFetch(srv, '/api/gateway-groups', { method: 'GET', timeoutMs: 12000 }).then(function (res) {
        return normalizeGatewayGroupsResult(res.data);
      });
    }
    return sleep(100).then(function () {
      return cloneJsonSafe(normalizeGatewayGroupsResult(getOrSeedMockGatewayGroups(srv)));
    });
  };

  adapter.saveGatewayGroups = function (serverInput, payload) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    var normalizedPayload = normalizeGatewayGroupsResult(payload);
    var reqBody = {
      superGatewayExcludedSlugs: normalizedPayload.superGatewayExcludedSlugs,
      groups: normalizedPayload.groups
    };

    if (isLiveMode()) {
      if (!srv) return Promise.reject(new Error('请先选择目标服务器节点'));
      return liveFetch(srv, '/api/gateway-groups', {
        method: 'PUT',
        body: reqBody,
        timeoutMs: 15000
      }).then(function (res) {
        var saved = normalizeGatewayGroupsResult(res.data || reqBody);
        logConsole('SUCCESS', srv.name, 'gateway-groups', '已更新虚拟分组网关配置 (' + saved.groups.length + ' 个分组)', 'logs');
        return saved;
      });
    }

    return sleep(140).then(function () {
      var key = (srv && srv.id) || 'default';
      mockGatewayGroupsByServer[key] = cloneJsonSafe(reqBody);
      logConsole('SUCCESS', (srv && srv.name) || 'mock', 'gateway-groups', '[Mock] 已保存虚拟分组网关配置 (' + reqBody.groups.length + ' 个分组)', 'logs');
      return cloneJsonSafe(normalizeGatewayGroupsResult(reqBody));
    });
  };

  /* 3. adapter.discoverLocalClients & adapter.syncToLocalClients */
  function normalizeLocalDeployerBaseUrl(deployerUrl) {
    return String(deployerUrl || 'http://127.0.0.1:17880').trim().replace(/\/+$/, '') || 'http://127.0.0.1:17880';
  }

  function buildLocalDeployerUnreachableError(baseUrl) {
    return new Error(
      '无法连接本机 Deployer 桥接服务 (' + baseUrl + ')，请确认 agent-nexus-deployer.exe 已在本机启动并监听 127.0.0.1:17880'
    );
  }

  function normalizeLocalClientTargetItem(raw, idx) {
    var t = (raw && typeof raw === 'object') ? raw : {};
    var rawEnv = String(t.env || t.environment || t.platform || '').trim();
    var distro = String(t.distro || t.wslDistro || '').trim();
    if (!distro && /^wsl[:\s·-]+(.+)$/i.test(rawEnv)) {
      distro = rawEnv.replace(/^wsl[:\s·-]+/i, '').trim();
    }
    var mcpFile = String(t.mcpConfigFile || t.mcpConfigPath || t.configPath || t.mcpPath || '').trim();
    var skillsDir = String(t.skillsDir || t.skillDir || '').trim();
    var rulesFile = String(t.rulesFile || t.ruleFile || '').trim();
    var homeDir = String(t.homeDir || '').trim();
    var isWsl = Boolean(
      t.isWsl ||
      t.wsl ||
      distro ||
      /^wsl/i.test(rawEnv) ||
      /^\\\\wsl/i.test(mcpFile || skillsDir || homeDir)
    );
    var env = isWsl ? 'wsl' : (rawEnv.toLowerCase() === 'unix' ? 'unix' : 'windows');
    var envGroupKey = isWsl ? ('wsl:' + (distro || 'WSL')) : 'windows';
    var envLabel = isWsl ? (distro ? ('WSL · ' + distro) : 'WSL 子系统') : 'Windows 本机';
    var rawClient = String(t.client || t.clientType || t.clientId || '').trim().toLowerCase();
    var clientName = String(t.clientName || t.label || t.name || '').trim();
    if (!clientName) {
      if (rawClient.indexOf('claude') >= 0) clientName = 'Claude Code';
      else if (rawClient.indexOf('codex') >= 0) clientName = 'Codex';
      else if (rawClient.indexOf('antigravity') >= 0) clientName = 'Antigravity';
      else if (rawClient.indexOf('cursor') >= 0) clientName = 'Cursor';
      else if (rawClient.indexOf('agent') >= 0) clientName = 'Shared .agents';
      else clientName = 'Client ' + ((idx || 0) + 1);
    }
    var id = String(t.id || t.targetId || (envGroupKey + ':' + (rawClient || idx || 0)));
    var supportsMcp = t.supportsMcp !== undefined
      ? Boolean(t.supportsMcp)
      : Boolean(mcpFile && rawClient !== 'agents' && rawClient !== '.agents');

    return Object.assign({}, t, {
      id: id,
      targetId: id,
      env: env,
      isWsl: isWsl,
      distro: distro || null,
      user: t.user || (isWsl ? 'eda' : 'dev'),
      envGroupKey: envGroupKey,
      envLabel: envLabel,
      client: rawClient || clientName.toLowerCase(),
      clientType: rawClient || clientName.toLowerCase(),
      clientName: clientName,
      label: String(t.label || clientName),
      homeDir: homeDir,
      baseDir: String(t.baseDir || ''),
      skillsDir: skillsDir,
      rulesFile: rulesFile,
      mcpConfigFile: mcpFile || null,
      mcpConfigPath: mcpFile,
      configPath: mcpFile,
      supportsMcp: supportsMcp,
      detected: t.detected !== false && t.exists !== false && t.installed !== false,
      existingSkillsCount: Number(t.existingSkillsCount) || 0
    });
  }

  function buildMockLocalClientTargets() {
    var winHome = 'C:\\Users\\dev';
    var wslHome = '\\\\wsl.localhost\\Rocky-EDA\\home\\eda';
    var rawTargets = [
      {
        id: 'win:claude',
        env: 'windows',
        distro: null,
        user: 'dev',
        client: 'claude',
        clientName: 'Claude Code',
        label: 'Claude Code',
        homeDir: winHome,
        baseDir: winHome + '\\.claude',
        skillsDir: winHome + '\\.claude\\skills',
        rulesFile: winHome + '\\.claude\\CLAUDE.md',
        mcpConfigFile: winHome + '\\.claude.json',
        supportsMcp: true,
        detected: true,
        existingSkillsCount: 5
      },
      {
        id: 'win:codex',
        env: 'windows',
        distro: null,
        user: 'dev',
        client: 'codex',
        clientName: 'Codex',
        label: 'Codex',
        homeDir: winHome,
        baseDir: winHome + '\\.codex',
        skillsDir: winHome + '\\.codex\\skills',
        rulesFile: winHome + '\\.codex\\AGENTS.md',
        mcpConfigFile: winHome + '\\.codex\\config.toml',
        supportsMcp: true,
        detected: true,
        existingSkillsCount: 3
      },
      {
        id: 'win:antigravity',
        env: 'windows',
        distro: null,
        user: 'dev',
        client: 'antigravity',
        clientName: 'Antigravity',
        label: 'Antigravity',
        homeDir: winHome,
        baseDir: winHome + '\\.gemini',
        skillsDir: winHome + '\\.gemini\\config\\skills',
        rulesFile: winHome + '\\.gemini\\GEMINI.md',
        mcpConfigFile: winHome + '\\.gemini\\antigravity\\mcp_config.json',
        supportsMcp: true,
        detected: true,
        existingSkillsCount: 4
      },
      {
        id: 'win:cursor',
        env: 'windows',
        distro: null,
        user: 'dev',
        client: 'cursor',
        clientName: 'Cursor',
        label: 'Cursor',
        homeDir: winHome,
        baseDir: winHome + '\\.cursor',
        skillsDir: winHome + '\\.cursor\\skills',
        rulesFile: winHome + '\\.cursor\\rules\\agent-nexus.mdc',
        mcpConfigFile: winHome + '\\.cursor\\mcp.json',
        supportsMcp: true,
        detected: true,
        existingSkillsCount: 2
      },
      {
        id: 'win:agents',
        env: 'windows',
        distro: null,
        user: 'dev',
        client: 'agents',
        clientName: 'Shared .agents',
        label: 'Shared .agents',
        homeDir: winHome,
        baseDir: winHome + '\\.agents',
        skillsDir: winHome + '\\.agents\\skills',
        rulesFile: winHome + '\\.agents\\AGENTS.md',
        mcpConfigFile: null,
        supportsMcp: false,
        detected: true,
        existingSkillsCount: 6
      },
      {
        id: 'wsl:Rocky-EDA:eda:claude',
        env: 'wsl',
        distro: 'Rocky-EDA',
        user: 'eda',
        client: 'claude',
        clientName: 'Claude Code',
        label: 'Claude Code',
        homeDir: wslHome,
        baseDir: wslHome + '\\.claude',
        skillsDir: wslHome + '\\.claude\\skills',
        rulesFile: wslHome + '\\.claude\\CLAUDE.md',
        mcpConfigFile: wslHome + '\\.claude.json',
        supportsMcp: true,
        detected: true,
        existingSkillsCount: 4
      },
      {
        id: 'wsl:Rocky-EDA:eda:codex',
        env: 'wsl',
        distro: 'Rocky-EDA',
        user: 'eda',
        client: 'codex',
        clientName: 'Codex',
        label: 'Codex',
        homeDir: wslHome,
        baseDir: wslHome + '\\.codex',
        skillsDir: wslHome + '\\.codex\\skills',
        rulesFile: wslHome + '\\.codex\\AGENTS.md',
        mcpConfigFile: wslHome + '\\.codex\\config.toml',
        supportsMcp: true,
        detected: true,
        existingSkillsCount: 3
      },
      {
        id: 'wsl:Rocky-EDA:eda:antigravity',
        env: 'wsl',
        distro: 'Rocky-EDA',
        user: 'eda',
        client: 'antigravity',
        clientName: 'Antigravity',
        label: 'Antigravity',
        homeDir: wslHome,
        baseDir: wslHome + '\\.gemini',
        skillsDir: wslHome + '\\.gemini\\config\\skills',
        rulesFile: wslHome + '\\.gemini\\GEMINI.md',
        mcpConfigFile: wslHome + '\\.gemini\\antigravity\\mcp_config.json',
        supportsMcp: true,
        detected: true,
        existingSkillsCount: 2
      },
      {
        id: 'wsl:Rocky-EDA:eda:cursor',
        env: 'wsl',
        distro: 'Rocky-EDA',
        user: 'eda',
        client: 'cursor',
        clientName: 'Cursor',
        label: 'Cursor',
        homeDir: wslHome,
        baseDir: wslHome + '\\.cursor',
        skillsDir: wslHome + '\\.cursor\\skills',
        rulesFile: wslHome + '\\.cursor\\rules\\agent-nexus.mdc',
        mcpConfigFile: wslHome + '\\.cursor\\mcp.json',
        supportsMcp: true,
        detected: true,
        existingSkillsCount: 2
      },
      {
        id: 'wsl:Rocky-EDA:eda:agents',
        env: 'wsl',
        distro: 'Rocky-EDA',
        user: 'eda',
        client: 'agents',
        clientName: 'Shared .agents',
        label: 'Shared .agents',
        homeDir: wslHome,
        baseDir: wslHome + '\\.agents',
        skillsDir: wslHome + '\\.agents\\skills',
        rulesFile: wslHome + '\\.agents\\AGENTS.md',
        mcpConfigFile: null,
        supportsMcp: false,
        detected: true,
        existingSkillsCount: 5
      }
    ];
    return rawTargets.map(normalizeLocalClientTargetItem);
  }

  adapter.discoverLocalClients = function (deployerUrl) {
    var base = normalizeLocalDeployerBaseUrl(deployerUrl);
    if (typeof global.fetch !== 'function') {
      if (!isLiveMode()) {
        var offlineTargets = buildMockLocalClientTargets();
        return Promise.resolve({
          ok: true,
          deployerUrl: base,
          hostName: 'DEV-WORKSTATION',
          platform: 'win32',
          wslDistros: ['Rocky-EDA'],
          targets: offlineTargets,
          clients: offlineTargets
        });
      }
      return Promise.reject(buildLocalDeployerUnreachableError(base));
    }

    return global.fetch(base + '/api/local-clients/discover', {
      method: 'GET',
      headers: { Accept: 'application/json' }
    }).then(
      function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok || (data && data.ok === false)) {
            throw new Error((data && (data.error || data.message)) || ('探测本机与 WSL 客户端失败 (HTTP ' + res.status + ')'));
          }
          var d = data || {};
          var rawArr = Array.isArray(d.targets)
            ? d.targets
            : (Array.isArray(d.clients) ? d.clients : []);
          var normTargets = rawArr.map(normalizeLocalClientTargetItem);
          return Object.assign({
            ok: true,
            deployerUrl: base,
            hostName: d.hostName || 'Local-Workstation',
            platform: d.platform || 'win32',
            wslDistros: Array.isArray(d.wslDistros) ? d.wslDistros : [],
            targets: normTargets,
            clients: normTargets
          }, d, {
            ok: true,
            deployerUrl: base,
            targets: normTargets,
            clients: normTargets
          });
        });
      },
      function () {
        if (!isLiveMode()) {
          var mockTargets = buildMockLocalClientTargets();
          return {
            ok: true,
            mock: true,
            deployerUrl: base,
            hostName: 'DEV-WORKSTATION',
            platform: 'win32',
            wslDistros: ['Rocky-EDA'],
            targets: mockTargets,
            clients: mockTargets
          };
        }
        throw buildLocalDeployerUnreachableError(base);
      }
    );
  };

  adapter.syncToLocalClients = function (deployerUrl, payload) {
    var base = normalizeLocalDeployerBaseUrl(deployerUrl);
    var reqBody = (payload && typeof payload === 'object') ? payload : {};
    var jsonStr = JSON.stringify(reqBody);

    function buildMockSyncResponse() {
      var mockTargets = buildMockLocalClientTargets();
      var targetMap = {};
      mockTargets.forEach(function (t) { targetMap[t.id] = t; });
      var targetIds = Array.isArray(reqBody.targetIds) ? reqBody.targetIds : [];
      var skillsArr = Array.isArray(reqBody.skills) ? reqBody.skills : [];
      var totalSkillFiles = 0;
      skillsArr.forEach(function (sk) {
        totalSkillFiles += Array.isArray(sk && sk.files) ? sk.files.length : 1;
      });
      var rulesCount = reqBody.rules && typeof reqBody.rules === 'object'
        ? (Array.isArray(reqBody.rules) ? reqBody.rules.length : Object.keys(reqBody.rules).length)
        : 0;
      var gwCount = Array.isArray(reqBody.mcpGateways) ? reqBody.mcpGateways.length : 0;
      var nowIso = new Date().toISOString();
      var bakDir = 'C:\\Users\\dev\\.agent-nexus\\client-backups\\' + nowIso.replace(/[:.]/g, '-');

      var results = targetIds.map(function (tid) {
        var matched = targetMap[tid] || {
          id: tid,
          label: tid,
          env: /^wsl:/i.test(String(tid)) ? 'wsl' : 'windows',
          distro: /^wsl:([^:]+)/i.test(String(tid)) ? String(tid).split(':')[1] : null,
          mcpConfigPath: '',
          supportsMcp: !/agents$/i.test(String(tid))
        };
        var injectedGw = matched.supportsMcp ? gwCount : 0;
        return {
          id: tid,
          targetId: tid,
          label: matched.label,
          env: matched.env,
          distro: matched.distro,
          configPath: matched.mcpConfigPath || matched.skillsDir || '',
          skillsWritten: skillsArr.length,
          filesWritten: totalSkillFiles,
          rulesWritten: rulesCount > 0 ? 1 : 0,
          gatewaysInjected: injectedGw,
          backupCreated: true,
          status: 'ok',
          ok: true
        };
      });

      return {
        ok: true,
        mock: true,
        deployerUrl: base,
        backupDir: bakDir,
        syncedAt: nowIso,
        results: results
      };
    }

    if (typeof global.fetch !== 'function') {
      if (!isLiveMode()) {
        return sleep(180).then(buildMockSyncResponse);
      }
      return Promise.reject(buildLocalDeployerUnreachableError(base));
    }

    return compressJsonBodyIfLarge(jsonStr, 64 * 1024 + 1).then(function (prepared) {
      function doPost(useGzip) {
        var headers = {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        };
        var bodyToSend = jsonStr;
        if (useGzip && prepared.gzipped) {
          headers['Content-Encoding'] = 'gzip';
          bodyToSend = prepared.body;
        }
        return global.fetch(base + '/api/local-clients/sync', {
          method: 'POST',
          headers: headers,
          body: bodyToSend
        }).then(function (res) {
          if (!res.ok && useGzip && prepared.gzipped && (res.status === 400 || res.status === 415)) {
            return doPost(false);
          }
          return res;
        });
      }

      return doPost(Boolean(prepared.gzipped)).then(
        function (res) {
          return res.json().catch(function () { return {}; }).then(function (data) {
            if (!res.ok || (data && data.ok === false)) {
              throw new Error((data && (data.error || data.message)) || ('同步至本机与 WSL 客户端失败 (HTTP ' + res.status + ')'));
            }
            var d = data || {};
            var rawResults = Array.isArray(d.results) ? d.results : [];
            var normResults = rawResults.map(function (r) {
              var item = (r && typeof r === 'object') ? r : {};
              var status = item.status || (item.ok === false ? 'error' : 'ok');
              var isOk = item.ok !== undefined ? Boolean(item.ok) : (status !== 'error');
              return Object.assign({}, item, {
                id: item.targetId || item.id || '',
                targetId: item.targetId || item.id || '',
                status: status,
                ok: isOk,
                backupCreated: Boolean(d.backupDir || item.backupCreated || item.backedUp || item.backupPath),
                message: item.message || (!isOk && item.error ? String(item.error) : '')
              });
            });
            return Object.assign({
              ok: true,
              deployerUrl: base,
              syncedAt: d.syncedAt || new Date().toISOString(),
              results: normResults
            }, d, {
              ok: true,
              deployerUrl: base,
              results: normResults
            });
          });
        },
        function () {
          if (!isLiveMode()) {
            return buildMockSyncResponse();
          }
          throw buildLocalDeployerUnreachableError(base);
        }
      );
    });
  };

  /* 4. Scoped Client Tokens (/api/tokens) */
  var mockScopedTokensByServer = {};

  function getOrSeedMockScopedTokens(srv) {
    var key = (srv && srv.id) || 'default';
    if (!mockScopedTokensByServer[key]) {
      var nowMs = Date.now();
      mockScopedTokensByServer[key] = [
        {
          id: 'tok_win11_dev01',
          name: 'Desktop-Win11 主力工作站',
          prefix: 'anx_client_9e4f...',
          scopes: ['mcp:call', 'webdav:rw', 'skills:read'],
          allowedMcps: ['*'],
          expiresAt: new Date(nowMs + 90 * 86400 * 1000).toISOString(),
          createdAt: new Date(nowMs - 5 * 86400 * 1000).toISOString(),
          lastUsedAt: new Date(nowMs - 12 * 60 * 1000).toISOString(),
          lastIp: '10.0.8.24',
          callCount: 148,
          enabled: true
        },
        {
          id: 'tok_rocky_eda02',
          name: 'WSL Rocky-EDA 验证环境',
          prefix: 'anx_client_3b7a...',
          scopes: ['mcp:call', 'skills:read'],
          allowedMcps: ['filesystem', 'git'],
          expiresAt: null,
          createdAt: new Date(nowMs - 14 * 86400 * 1000).toISOString(),
          lastUsedAt: new Date(nowMs - 2 * 3600 * 1000).toISOString(),
          lastIp: '172.22.144.1',
          callCount: 63,
          enabled: true
        }
      ];
    }
    return mockScopedTokensByServer[key];
  }

  function normalizeScopedTokenRecord(raw) {
    var t = (raw && typeof raw === 'object') ? raw : {};
    var scopes = Array.isArray(t.scopes) && t.scopes.length
      ? t.scopes.map(function (s) { return String(s || '').trim(); }).filter(Boolean)
      : ['mcp:call'];
    var allowedMcps = Array.isArray(t.allowedMcps) && t.allowedMcps.length
      ? t.allowedMcps.map(function (s) { return String(s || '').trim(); }).filter(Boolean)
      : ['*'];
    return Object.assign({}, t, {
      id: String(t.id || t.tokenId || ('tok_' + generateRandomHex(6))),
      name: String(t.name || '未命名客户端令牌').trim() || '未命名客户端令牌',
      prefix: String(t.prefix || 'anx_client_...'),
      scopes: scopes,
      allowedMcps: allowedMcps,
      expiresAt: t.expiresAt || null,
      createdAt: t.createdAt || new Date().toISOString(),
      lastUsedAt: t.lastUsedAt || null,
      lastIp: t.lastIp || null,
      callCount: Number(t.callCount) || 0,
      enabled: t.enabled !== false
    });
  }

  function normalizeScopedTokensListResponse(raw) {
    var d = (raw && typeof raw === 'object') ? raw : {};
    var rawList = Array.isArray(d.items)
      ? d.items
      : (Array.isArray(d.tokens) ? d.tokens : (Array.isArray(raw) ? raw : []));
    var list = rawList.map(normalizeScopedTokenRecord);
    return Object.assign({}, d, {
      ok: true,
      items: list,
      tokens: list
    });
  }

  adapter.listScopedTokens = function (serverInput) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    if (isLiveMode()) {
      if (!srv) return Promise.reject(new Error('请先选择目标服务器节点'));
      return liveFetch(srv, '/api/tokens', { method: 'GET', timeoutMs: 12000 }).then(function (res) {
        return normalizeScopedTokensListResponse(res.data);
      });
    }
    return sleep(100).then(function () {
      var list = cloneJsonSafe(getOrSeedMockScopedTokens(srv));
      return normalizeScopedTokensListResponse({ items: list });
    });
  };

  adapter.createScopedToken = function (serverInput, payload) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    var body = (payload && typeof payload === 'object') ? payload : {};
    var cleanName = String(body.name || '').trim();
    if (!cleanName) {
      return Promise.reject(new Error('令牌名称不能为空'));
    }

    if (isLiveMode()) {
      if (!srv) return Promise.reject(new Error('请先选择目标服务器节点'));
      return liveFetch(srv, '/api/tokens', {
        method: 'POST',
        body: body,
        timeoutMs: 15000
      }).then(function (res) {
        var d = res.data || {};
        var rawTok = typeof d.token === 'string'
          ? d.token
          : (typeof d.rawToken === 'string' ? d.rawToken : '');
        var item = d.item
          ? normalizeScopedTokenRecord(d.item)
          : (d.token && typeof d.token === 'object' ? normalizeScopedTokenRecord(d.token) : null);
        var list = Array.isArray(d.items)
          ? d.items.map(normalizeScopedTokenRecord)
          : (Array.isArray(d.tokens) ? d.tokens.map(normalizeScopedTokenRecord) : (item ? [item] : []));
        logConsole('SUCCESS', srv.name, 'vault-tokens', '已签发客户端受限令牌: ' + cleanName, 'logs');
        return Object.assign({}, d, {
          ok: true,
          token: rawTok,
          rawToken: rawTok,
          item: item,
          items: list,
          tokens: list
        });
      });
    }

    return sleep(150).then(function () {
      var list = getOrSeedMockScopedTokens(srv);
      var rawToken = 'anx_client_' + generateRandomHex(18);
      var expiresAt = null;
      var days = body.expiresInDays !== undefined ? Number(body.expiresInDays) : Number(body.expireDays || 0);
      if (isFinite(days) && days > 0) {
        expiresAt = new Date(Date.now() + Math.round(days * 86400 * 1000)).toISOString();
      } else if (typeof body.expiresAt === 'string' && body.expiresAt.trim()) {
        expiresAt = body.expiresAt.trim();
      }
      var rec = normalizeScopedTokenRecord({
        id: 'tok_' + generateRandomHex(6),
        name: cleanName,
        prefix: rawToken.slice(0, 15) + '...',
        scopes: Array.isArray(body.scopes) && body.scopes.length ? body.scopes : ['mcp:call'],
        allowedMcps: Array.isArray(body.allowedMcps) && body.allowedMcps.length ? body.allowedMcps : ['*'],
        expiresAt: expiresAt,
        createdAt: new Date().toISOString(),
        lastUsedAt: null,
        lastIp: null,
        callCount: 0,
        enabled: true
      });
      list.unshift(rec);
      var clonedList = cloneJsonSafe(list);
      logConsole('SUCCESS', (srv && srv.name) || 'mock', 'vault-tokens', '[Mock] 已签发客户端受限令牌: ' + cleanName, 'logs');
      return {
        ok: true,
        token: rawToken,
        rawToken: rawToken,
        item: cloneJsonSafe(rec),
        items: clonedList,
        tokens: clonedList
      };
    });
  };

  adapter.updateScopedToken = function (serverInput, tokenId, patch) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    var id = tokenId;
    var body = patch;
    if (tokenId && typeof tokenId === 'object') {
      body = tokenId;
      id = tokenId.id || tokenId.tokenId;
    }
    var cleanId = String(id || '').trim();
    if (!cleanId) {
      return Promise.reject(new Error('缺少待更新的客户端令牌 ID'));
    }
    var patchObj = (body && typeof body === 'object') ? Object.assign({}, body) : {};

    if (isLiveMode()) {
      if (!srv) return Promise.reject(new Error('请先选择目标服务器节点'));
      return liveFetch(srv, '/api/tokens/' + encodeURIComponent(cleanId), {
        method: 'PATCH',
        body: patchObj,
        timeoutMs: 12000
      }).then(function (res) {
        var d = res.data || {};
        var item = d.item ? normalizeScopedTokenRecord(d.item) : null;
        var list = Array.isArray(d.items)
          ? d.items.map(normalizeScopedTokenRecord)
          : (Array.isArray(d.tokens) ? d.tokens.map(normalizeScopedTokenRecord) : (item ? [item] : []));
        return Object.assign({}, d, {
          ok: true,
          item: item,
          items: list,
          tokens: list
        });
      });
    }

    return sleep(110).then(function () {
      var list = getOrSeedMockScopedTokens(srv);
      var idx = list.findIndex(function (t) { return t.id === cleanId; });
      if (idx < 0) {
        throw new Error('未找到指定的客户端令牌: ' + cleanId);
      }
      var updated = normalizeScopedTokenRecord(Object.assign({}, list[idx], patchObj, { id: cleanId }));
      list[idx] = updated;
      var clonedList = cloneJsonSafe(list);
      return {
        ok: true,
        item: cloneJsonSafe(updated),
        items: clonedList,
        tokens: clonedList
      };
    });
  };

  adapter.deleteScopedToken = function (serverInput, tokenId) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    var cleanId = String((tokenId && typeof tokenId === 'object') ? (tokenId.id || tokenId.tokenId) : (tokenId || '')).trim();
    if (!cleanId) {
      return Promise.reject(new Error('缺少待吊销的客户端令牌 ID'));
    }

    if (isLiveMode()) {
      if (!srv) return Promise.reject(new Error('请先选择目标服务器节点'));
      return liveFetch(srv, '/api/tokens/' + encodeURIComponent(cleanId), {
        method: 'DELETE',
        timeoutMs: 12000
      }).then(function (res) {
        var d = res.data || {};
        var list = Array.isArray(d.items)
          ? d.items.map(normalizeScopedTokenRecord)
          : (Array.isArray(d.tokens) ? d.tokens.map(normalizeScopedTokenRecord) : []);
        logConsole('WARN', srv.name, 'vault-tokens', '已吊销并删除客户端令牌: ' + cleanId, 'logs');
        return Object.assign({
          ok: true,
          deletedId: cleanId,
          items: list,
          tokens: list
        }, d, {
          ok: true,
          deletedId: d.deletedId || cleanId,
          items: list,
          tokens: list
        });
      });
    }

    return sleep(110).then(function () {
      var list = getOrSeedMockScopedTokens(srv);
      var filtered = list.filter(function (t) { return t.id !== cleanId; });
      mockScopedTokensByServer[(srv && srv.id) || 'default'] = filtered;
      var clonedList = cloneJsonSafe(filtered);
      logConsole('WARN', (srv && srv.name) || 'mock', 'vault-tokens', '[Mock] 已吊销客户端受限令牌: ' + cleanId, 'logs');
      return {
        ok: true,
        deletedId: cleanId,
        items: clonedList,
        tokens: clonedList
      };
    });
  };

  /* 5. Reverse-Proxy & SSE Keepalive Health Check (/api/ops/reverse-proxy-check) */
  function buildMockRecommendedNginxConf(srv) {
    var host = String((srv && srv.host) || 'agent-nexus.example.com')
      .trim()
      .replace(/^https?:\/\//i, '')
      .replace(/[:/].*$/, '');
    if (!host || host === '127.0.0.1' || host === 'localhost') {
      host = 'agent-nexus.example.com';
    }
    var port = Number(srv && srv.gatewayPort) || 8443;
    return [
      '# AgentNexus (智枢台) Production Nginx Reverse-Proxy Configuration',
      'server {',
      '    listen 80;',
      '    listen [::]:80;',
      '    server_name ' + host + ';',
      '    return 301 https://$host$request_uri;',
      '}',
      '',
      'server {',
      '    listen 443 ssl http2;',
      '    listen [::]:443 ssl http2;',
      '    server_name ' + host + ';',
      '',
      '    ssl_certificate     /etc/letsencrypt/live/' + host + '/fullchain.pem;',
      '    ssl_certificate_key /etc/letsencrypt/live/' + host + '/privkey.pem;',
      '    ssl_protocols       TLSv1.2 TLSv1.3;',
      '',
      '    client_max_body_size 10g;',
      '    chunked_transfer_encoding on;',
      '',
      '    location /mcp/ {',
      '        proxy_pass http://127.0.0.1:' + port + ';',
      '        proxy_http_version 1.1;',
      '        proxy_set_header Connection "";',
      '        proxy_set_header Host $host;',
      '        proxy_set_header X-Real-IP $remote_addr;',
      '        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;',
      '        proxy_set_header X-Forwarded-Proto $scheme;',
      '        proxy_buffering off;',
      '        proxy_cache off;',
      '        proxy_request_buffering off;',
      '        proxy_read_timeout 3600s;',
      '        proxy_send_timeout 3600s;',
      '    }',
      '',
      '    location /webdav/ {',
      '        proxy_pass http://127.0.0.1:' + port + ';',
      '        proxy_http_version 1.1;',
      '        proxy_set_header Host $host;',
      '        proxy_set_header X-Real-IP $remote_addr;',
      '        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;',
      '        proxy_set_header X-Forwarded-Proto $scheme;',
      '        client_max_body_size 10g;',
      '        proxy_buffering off;',
      '        proxy_request_buffering off;',
      '        proxy_read_timeout 3600s;',
      '        proxy_send_timeout 3600s;',
      '    }',
      '',
      '    location / {',
      '        proxy_pass http://127.0.0.1:' + port + ';',
      '        proxy_http_version 1.1;',
      '        proxy_set_header Host $host;',
      '        proxy_set_header X-Real-IP $remote_addr;',
      '        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;',
      '        proxy_set_header X-Forwarded-Proto $scheme;',
      '        proxy_buffering off;',
      '        proxy_read_timeout 3600s;',
      '    }',
      '}'
    ].join('\n');
  }

  adapter.checkReverseProxy = function (serverInput) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    if (isLiveMode()) {
      if (!srv) return Promise.reject(new Error('请先选择目标服务器节点'));
      return liveFetch(srv, '/api/ops/reverse-proxy-check', {
        method: 'GET',
        timeoutMs: 15000
      }).then(function (res) {
        var d = res.data || {};
        var ngDetected = Boolean(d.nginxDetected || (d.nginx && d.nginx.installed));
        var p80 = Boolean(d.port80Listening);
        var p443 = Boolean(d.port443Listening);
        var ngRunning = d.nginxRunning !== undefined
          ? Boolean(d.nginxRunning)
          : Boolean((d.nginx && d.nginx.running) || (ngDetected && (p80 || p443)));
        return Object.assign({
          ok: true,
          checkedAt: new Date().toISOString(),
          nginxDetected: ngDetected,
          nginxRunning: ngRunning,
          port80Listening: p80,
          port443Listening: p443,
          checks: Array.isArray(d.checks) ? d.checks : [],
          recommendedNginxConf: d.recommendedNginxConf || buildMockRecommendedNginxConf(srv)
        }, d, {
          ok: true,
          nginxDetected: ngDetected,
          nginxRunning: ngRunning
        });
      });
    }

    return sleep(180).then(function () {
      return {
        ok: true,
        checkedAt: new Date().toISOString(),
        nginxDetected: true,
        nginxRunning: true,
        nginx: {
          installed: true,
          running: true,
          version: 'nginx/1.24.0',
          configPath: '/etc/nginx/conf.d/agent-nexus.conf'
        },
        port80Listening: true,
        port443Listening: true,
        checks: [
          {
            id: 'nginx_presence',
            label: 'Nginx 反向代理与端口监听 (80/443)',
            status: 'pass',
            currentValue: 'nginx/1.24.0 · 80 & 443 监听中',
            detail: '已检测到 Nginx (nginx -T) · 端口 80=监听中, 443=监听中'
          },
          {
            id: 'proxy_buffering',
            label: 'MCP SSE 流式响应零缓冲 (proxy_buffering off / X-Accel-Buffering)',
            status: 'pass',
            currentValue: 'proxy_buffering off;',
            detail: 'Nginx 已配置 proxy_buffering off; 且 AgentNexus 自动输出 X-Accel-Buffering: no 响应头'
          },
          {
            id: 'client_max_body_size',
            label: '大体积归档与 WebDAV 流式上传限额 (client_max_body_size)',
            status: 'pass',
            currentValue: '10g',
            detail: '已检测到 client_max_body_size 10g;，支持大体积 MCP 归档与 WebDAV 流式备份'
          },
          {
            id: 'proxy_read_timeout',
            label: '长连接与长耗时工具超时 (proxy_read_timeout)',
            status: 'pass',
            currentValue: '3600s',
            detail: '已检测到 proxy_read_timeout 3600s; (3600s)，长连接 SSE 与长耗时编译/RAG 工具稳定'
          },
          {
            id: 'tls_https',
            label: 'HTTPS / TLS 与 Cloudflare 边缘代理状态',
            status: 'pass',
            currentValue: 'TLSv1.3 Active',
            detail: 'TLS / HTTPS 已就绪 · HTTP/1.1 长连接透传头正常'
          }
        ],
        recommendedNginxConf: buildMockRecommendedNginxConf(srv)
      };
    });
  };

  /* 6. Automated Server Core Backups (/api/backups) */
  var mockBackupsByServer = {};

  function formatBackupStampCompact(dateObj) {
    var d = dateObj || new Date();
    return (
      d.getFullYear() +
      String(d.getMonth() + 1).padStart(2, '0') +
      String(d.getDate()).padStart(2, '0') +
      '-' +
      String(d.getHours()).padStart(2, '0') +
      String(d.getMinutes()).padStart(2, '0') +
      String(d.getSeconds()).padStart(2, '0')
    );
  }

  function getOrSeedMockBackups(srv) {
    var key = (srv && srv.id) || 'default';
    if (!mockBackupsByServer[key]) {
      var t1 = new Date(Date.now() - 4 * 3600 * 1000);
      var t2 = new Date(Date.now() - 28 * 3600 * 1000);
      var f1 = 'backup-' + formatBackupStampCompact(t1) + '.tar.gz';
      var f2 = 'backup-' + formatBackupStampCompact(t2) + '.tar.gz';
      mockBackupsByServer[key] = {
        config: {
          enabled: true,
          intervalHours: 24,
          retentionCount: 7,
          github: {
            enabled: false,
            repo: '',
            branch: 'main',
            dir: 'backups',
            hasToken: false
          }
        },
        items: [
          {
            id: f1,
            filename: f1,
            sizeBytes: 184320,
            createdAt: t1.toISOString(),
            sha256: 'a84c91e307d52b6f1940e82c7d1a5b93c4e2f1089d3b7a6c5e1f2049b8a7c6d5',
            githubSynced: false
          },
          {
            id: f2,
            filename: f2,
            sizeBytes: 176128,
            createdAt: t2.toISOString(),
            sha256: '5c2e9f1b4a807d3e6c1a90f2b4d8e7c3a1f5092b6d4c8e1a3f7b902d5e6c4a18',
            githubSynced: false
          }
        ]
      };
    }
    return mockBackupsByServer[key];
  }

  function normalizeBackupArchiveItem(raw) {
    var a = (raw && typeof raw === 'object') ? raw : {};
    var fname = String(a.filename || a.name || a.id || 'backup.tar.gz').trim() || 'backup.tar.gz';
    return Object.assign({}, a, {
      id: String(a.id || fname),
      filename: fname,
      sizeBytes: Number(a.sizeBytes !== undefined ? a.sizeBytes : (a.size || a.bytes || 0)) || 0,
      createdAt: a.createdAt || a.ts || a.mtime || new Date().toISOString(),
      sha256: String(a.sha256 || a.hash || ''),
      githubSynced: Boolean(a.githubSynced || a.pushedToGithub)
    });
  }

  function normalizeBackupsEnvelope(raw, fallbackConfig) {
    var d = (raw && typeof raw === 'object') ? raw : {};
    var rawCfg = (d.config && typeof d.config === 'object') ? d.config : (fallbackConfig || {});
    var gh = (rawCfg.github && typeof rawCfg.github === 'object') ? rawCfg.github : {};
    var repo = String(gh.repo || rawCfg.githubRepo || '').trim();
    var config = Object.assign({}, rawCfg, {
      enabled: rawCfg.enabled !== undefined ? Boolean(rawCfg.enabled) : true,
      intervalHours: Math.max(1, Number(rawCfg.intervalHours || rawCfg.interval) || 24),
      retentionCount: Math.max(1, Number(rawCfg.retentionCount || rawCfg.maxBackups || rawCfg.keepCount) || 7),
      github: Object.assign({}, gh, {
        enabled: gh.enabled !== undefined ? Boolean(gh.enabled) : Boolean(repo),
        repo: repo,
        branch: String(gh.branch || rawCfg.githubBranch || 'main').trim() || 'main',
        dir: String(gh.dir || gh.subDir || gh.path || rawCfg.githubDir || 'backups').trim() || 'backups',
        hasToken: Boolean(
          gh.hasToken ||
          gh.tokenMasked ||
          rawCfg.hasGithubToken ||
          (typeof gh.token === 'string' && gh.token.length > 0) ||
          (typeof rawCfg.githubToken === 'string' && rawCfg.githubToken.length > 0)
        )
      })
    });

    var rawList = Array.isArray(d.items)
      ? d.items
      : (Array.isArray(d.backups)
          ? d.backups
          : (Array.isArray(d.archives) ? d.archives : []));
    var list = rawList.map(normalizeBackupArchiveItem);

    return Object.assign({}, d, {
      ok: true,
      config: config,
      items: list,
      backups: list
    });
  }

  adapter.getBackupsInfo = function (serverInput) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    if (isLiveMode()) {
      if (!srv) return Promise.reject(new Error('请先选择目标服务器节点'));
      return liveFetch(srv, '/api/backups', { method: 'GET', timeoutMs: 15000 }).then(function (res) {
        return normalizeBackupsEnvelope(res.data);
      });
    }
    return sleep(110).then(function () {
      var mockState = getOrSeedMockBackups(srv);
      return normalizeBackupsEnvelope(cloneJsonSafe(mockState), mockState.config);
    });
  };

  adapter.saveBackupConfig = function (serverInput, payload) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    var st = getStore();
    var rawBody = (payload && typeof payload === 'object') ? cloneJsonSafe(payload) : {};
    if (st && typeof st.resolveVaultReferences === 'function') {
      if (typeof rawBody.githubToken === 'string' && rawBody.githubToken) {
        rawBody.githubToken = st.resolveVaultReferences(rawBody.githubToken);
      }
      if (rawBody.github && typeof rawBody.github.token === 'string' && rawBody.github.token) {
        rawBody.github.token = st.resolveVaultReferences(rawBody.github.token);
      }
    }

    if (isLiveMode()) {
      if (!srv) return Promise.reject(new Error('请先选择目标服务器节点'));
      return liveFetch(srv, '/api/backups/config', {
        method: 'PUT',
        body: rawBody,
        timeoutMs: 15000
      }).then(function (res) {
        var d = res.data || {};
        var hasList = Array.isArray(d.items) || Array.isArray(d.backups) || Array.isArray(d.archives);
        var norm = normalizeBackupsEnvelope(d, rawBody);
        logConsole('SUCCESS', srv.name, 'backups', '已更新服务端核心资产自动备份策略', 'logs');
        if (!hasList) {
          delete norm.items;
          delete norm.backups;
        }
        return norm;
      });
    }

    return sleep(140).then(function () {
      var mockState = getOrSeedMockBackups(srv);
      var ghIn = (rawBody.github && typeof rawBody.github === 'object') ? rawBody.github : {};
      var repo = String(ghIn.repo || rawBody.githubRepo || mockState.config.github.repo || '').trim();
      var hasTok = Boolean(
        rawBody.githubToken ||
        ghIn.token ||
        ghIn.hasToken ||
        mockState.config.github.hasToken
      );
      mockState.config = {
        enabled: rawBody.enabled !== undefined ? Boolean(rawBody.enabled) : mockState.config.enabled,
        intervalHours: Math.max(1, Number(rawBody.intervalHours) || mockState.config.intervalHours || 24),
        retentionCount: Math.max(1, Number(rawBody.retentionCount || rawBody.maxBackups || rawBody.keepCount) || mockState.config.retentionCount || 7),
        github: {
          enabled: Boolean(repo),
          repo: repo,
          branch: String(ghIn.branch || rawBody.githubBranch || mockState.config.github.branch || 'main').trim() || 'main',
          dir: String(ghIn.dir || ghIn.subDir || rawBody.githubDir || mockState.config.github.dir || 'backups').trim() || 'backups',
          hasToken: hasTok
        }
      };
      logConsole('SUCCESS', (srv && srv.name) || 'mock', 'backups', '[Mock] 已保存服务端自动备份策略', 'logs');
      return normalizeBackupsEnvelope(cloneJsonSafe(mockState), mockState.config);
    });
  };

  adapter.runBackupNow = function (serverInput) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    if (isLiveMode()) {
      if (!srv) return Promise.reject(new Error('请先选择目标服务器节点'));
      return liveFetch(srv, '/api/backups/run', {
        method: 'POST',
        body: {},
        timeoutMs: 60000
      }).then(function (res) {
        var d = res.data || {};
        var created = (d.backup || d.item) ? normalizeBackupArchiveItem(d.backup || d.item) : null;
        var hasList = Array.isArray(d.items) || Array.isArray(d.backups) || Array.isArray(d.archives);
        var norm = normalizeBackupsEnvelope(d);
        logConsole('SUCCESS', srv.name, 'backups', '已创建服务端核心资产快照' + (created ? (': ' + created.filename) : ''), 'logs');
        var out = Object.assign({}, d, {
          ok: true,
          backup: created,
          item: created
        });
        if (hasList) {
          out.items = norm.items;
          out.backups = norm.items;
        }
        return out;
      });
    }

    return sleep(240).then(function () {
      var mockState = getOrSeedMockBackups(srv);
      var now = new Date();
      var fname = 'backup-' + formatBackupStampCompact(now) + '.tar.gz';
      var created = normalizeBackupArchiveItem({
        id: fname,
        filename: fname,
        sizeBytes: 188416 + Math.floor(Math.random() * 16384),
        createdAt: now.toISOString(),
        sha256: generateRandomHex(32),
        githubSynced: Boolean(mockState.config.github && mockState.config.github.repo && mockState.config.github.hasToken)
      });
      mockState.items.unshift(created);
      var keep = Math.max(1, Number(mockState.config.retentionCount) || 7);
      if (mockState.items.length > keep) {
        mockState.items = mockState.items.slice(0, keep);
      }
      var list = cloneJsonSafe(mockState.items);
      logConsole('SUCCESS', (srv && srv.name) || 'mock', 'backups', '[Mock] 已创建服务端快照: ' + fname, 'logs');
      return {
        ok: true,
        config: cloneJsonSafe(mockState.config),
        backup: cloneJsonSafe(created),
        item: cloneJsonSafe(created),
        items: list,
        backups: list
      };
    });
  };

  adapter.restoreBackup = function (serverInput, backupId) {
    var srv = resolveServer(serverInput) || resolveAiTargetServer(serverInput);
    var cleanId = String((backupId && typeof backupId === 'object') ? (backupId.id || backupId.filename) : (backupId || '')).trim();
    if (!cleanId) {
      return Promise.reject(new Error('未指定要回滚恢复的快照归档 ID'));
    }

    if (isLiveMode()) {
      if (!srv) return Promise.reject(new Error('请先选择目标服务器节点'));
      return liveFetch(srv, '/api/backups/restore/' + encodeURIComponent(cleanId), {
        method: 'POST',
        body: {},
        timeoutMs: 60000
      }).then(function (res) {
        var d = res.data || {};
        logConsole('WARN', srv.name, 'backups', '已从服务端快照归档回滚恢复核心状态: ' + cleanId, 'logs');
        return Object.assign({
          ok: true,
          restoredId: cleanId
        }, d);
      });
    }

    return sleep(260).then(function () {
      var mockState = getOrSeedMockBackups(srv);
      var found = mockState.items.find(function (x) {
        return x.id === cleanId || x.filename === cleanId;
      });
      if (!found) {
        throw new Error('未找到指定的服务端备份快照: ' + cleanId);
      }
      logConsole('WARN', (srv && srv.name) || 'mock', 'backups', '[Mock] 已从备份快照回滚恢复: ' + found.filename, 'logs');
      return {
        ok: true,
        restoredId: found.id,
        restored: found.filename
      };
    });
  };

  global.MCPRelay.adapter = adapter;
})(window);
