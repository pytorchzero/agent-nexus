(function () {
  'use strict';

  if (typeof window === 'undefined') return;
  window.MCPRelay = window.MCPRelay || {};

  var STYLE_ID = 'page-servers-styles';
  var activeController = null;

  var EDITABLE_FIELDS = [
    'name',
    'env',
    'region',
    'description',
    'host',
    'sshPort',
    'sshUser',
    'authType',
    'sshPrivateKey',
    'sshPassword',
    'sshPassphrase',
    'bastionEnabled',
    'bastionHost',
    'bastionPort',
    'bastionUser',
    'connectTimeoutMs',
    'gatewayProtocol',
    'gatewayPort',
    'token',
    'corsEnabled',
    'customHeaders',
    'deployRoot',
    'processManager',
    'nodePath',
    'pythonPath',
    'uvPath',
    'globalEnv',
    'bootstrapMethod'
  ];

  var NUMERIC_FIELDS = {
    sshPort: true,
    bastionPort: true,
    connectTimeoutMs: true,
    gatewayPort: true
  };

  var BOOLEAN_FIELDS = {
    bastionEnabled: true,
    corsEnabled: true
  };

  var ENV_OPTIONS = ['PROD', 'STAGING', 'DEV', 'CUSTOM'];

  var SUB_TABS = [
    { id: 'ssh', label: '基础与 SSH' },
    { id: 'gateway', label: '网关与令牌' },
    { id: 'bootstrap', label: '初始化与一键更新' },
    { id: 'diagnostics', label: '连接诊断' },
    { id: 'mcps', label: '已部署 MCP' }
  ];

  var PROCESS_MANAGERS = [
    { value: 'systemd', label: 'systemd (Linux 服务推荐)' },
    { value: 'pm2', label: 'PM2 (Node 进程托管)' },
    { value: 'docker', label: 'Docker Container' },
    { value: 'agent-supervisor', label: 'Agent 内置 Supervisor' }
  ];

  var BOOTSTRAP_METHODS = [
    { id: 'systemd', label: 'Systemd 一键脚本', icon: 'terminal', filename: 'bootstrap-systemd.sh' },
    { id: 'docker', label: 'Docker 容器', icon: 'deployed_code', filename: 'bootstrap-docker.sh' },
    { id: 'ssh-bridge', label: '本地 SSH Bridge', icon: 'cable', filename: 'bootstrap-ssh-bridge.sh' }
  ];

  var DEFAULT_DIAG_TEMPLATE = [
    { id: 'tcp', label: 'TCP 网关可达性', status: 'pending', latencyMs: null, detail: '等待检测' },
    { id: 'ssh', label: 'SSH 协议握手与指纹', status: 'pending', latencyMs: null, detail: '等待检测' },
    { id: 'auth', label: 'Bearer Token 鉴权', status: 'pending', latencyMs: null, detail: '等待检测' },
    { id: 'runtime', label: '远端运行时探测', status: 'pending', latencyMs: null, detail: '等待检测' },
    { id: 'daemon', label: 'MCP Relay Agent & Bridge', status: 'pending', latencyMs: null, detail: '等待检测' }
  ];

  var REMEDIATION_MAP = {
    tcp: '检查远端防火墙/安全组是否放行网关端口，并确认 Host 与端口正确；本地联调请确认协议为 http 且 agent/server.mjs 已启动。',
    ssh: '核对 SSH 端口、用户名与密钥/密码凭据；若需跳板机中转，请展开并启用 Bastion 配置，或检查本地 SSH Bridge 服务。',
    auth: '确认 Bearer Token 与远端 MCP_RELAY_TOKEN 完全一致；浏览器直连 Live 模式时请确认远端已开启 CORS 允许来源。',
    runtime: '远端缺少必要运行时（建议 Node.js >= 18、Python 3.10+ 或 uv），可在目标机安装或修正「网关与令牌」中的部署可执行路径。',
    storage: '确认 deployRoot 目录存在且运行用户具备读写权限，建议至少预留 2 GB 可用磁盘空间。',
    daemon: '该节点尚未运行 mcp-relay-agent 或桥接模块异常，请切换至「节点初始化 Bootstrap」标签页执行脚本后重新检测。'
  };

  var PRESET_TEMPLATES = [
    {
      id: 'bare-vps',
      title: 'Linux VPS (全新裸机)',
      badge: 'Bare 裸机',
      badgeTone: 'amber',
      icon: 'dns',
      summary: '全新 Ubuntu / Debian / Rocky 主机，创建后一键生成并执行 Bootstrap 初始化脚本',
      autoTest: false,
      scrollToBootstrap: true,
      defaults: function (existingServers, ui) {
        return {
          name: uniqueServerName('vps-node', existingServers),
          env: 'PROD',
          region: 'ap-southeast-1 (新加坡)',
          description: '全新 Linux VPS 裸机节点，待初始化 mcp-relay-agent',
          host: '203.0.113.20',
          sshPort: 22,
          sshUser: 'root',
          authType: 'key',
          sshPrivateKey: '',
          sshPassword: '',
          sshPassphrase: '',
          bastionEnabled: false,
          bastionHost: '',
          bastionPort: 22,
          bastionUser: 'jump',
          connectTimeoutMs: 8000,
          gatewayProtocol: 'http',
          gatewayPort: 8443,
          token: genToken(ui, 'mcpr_live_'),
          corsEnabled: true,
          customHeaders: '',
          deployRoot: '/opt/mcp-relay',
          processManager: 'systemd',
          nodePath: '/usr/local/bin/node',
          pythonPath: '/usr/bin/python3',
          uvPath: '/root/.local/bin/uv',
          globalEnv: 'NODE_ENV=production\nLOG_LEVEL=info',
          agentState: 'bare',
          agentVersion: '',
          bootstrapMethod: 'systemd',
          latencyMs: null,
          runtimes: {},
          diskFreeGb: null,
          lastCheckedAt: null,
          lastDiagnostics: []
        };
      }
    },
    {
      id: 'existing-agent',
      title: '已部署 Agent 节点 (直连测试)',
      badge: '直连 Agent',
      badgeTone: 'cyan',
      icon: 'cloud_done',
      summary: '远端已运行 mcp-relay-agent，填入网关地址与 Token 后直接握手并同步已托管 MCP',
      autoTest: true,
      scrollToBootstrap: false,
      defaults: function (existingServers, ui) {
        return {
          name: uniqueServerName('remote-agent', existingServers),
          env: 'STAGING',
          region: 'ap-east-1 (香港)',
          description: '已部署 mcp-relay-agent 的远端独立网关节点',
          host: '10.0.8.24',
          sshPort: 22,
          sshUser: 'ubuntu',
          authType: 'key',
          sshPrivateKey: '',
          sshPassword: '',
          sshPassphrase: '',
          bastionEnabled: false,
          bastionHost: '',
          bastionPort: 22,
          bastionUser: 'jump',
          connectTimeoutMs: 8000,
          gatewayProtocol: 'http',
          gatewayPort: 8443,
          token: genToken(ui, 'mcpr_stg_'),
          corsEnabled: true,
          customHeaders: 'X-Relay-Env: staging',
          deployRoot: '/opt/mcp-relay',
          processManager: 'systemd',
          nodePath: '/usr/local/bin/node',
          pythonPath: '/usr/bin/python3',
          uvPath: '/home/ubuntu/.local/bin/uv',
          globalEnv: 'NODE_ENV=staging\nLOG_LEVEL=info',
          agentState: 'bare',
          agentVersion: '',
          bootstrapMethod: 'systemd',
          latencyMs: null,
          runtimes: {},
          diskFreeGb: null,
          lastCheckedAt: null,
          lastDiagnostics: []
        };
      }
    },
    {
      id: 'local-agent',
      title: '本地测试节点 (127.0.0.1:8443)',
      badge: '1-Click 联调',
      badgeTone: 'emerald',
      icon: 'laptop_mac',
      summary: '直连本机 agent/server.mjs（HTTP 127.0.0.1:8443），开启 Live 模式即可实测真实部署与调用',
      autoTest: true,
      scrollToBootstrap: false,
      defaults: function (existingServers) {
        return {
          name: uniqueServerName('local-agent-dev', existingServers),
          env: 'DEV',
          region: 'localhost (本机联调)',
          description: '本地 mcp-relay-agent 联调测试节点（对应 agent/server.mjs）',
          host: '127.0.0.1',
          sshPort: 22,
          sshUser: 'local',
          authType: 'agent',
          sshPrivateKey: '',
          sshPassword: '',
          sshPassphrase: '',
          bastionEnabled: false,
          bastionHost: '',
          bastionPort: 22,
          bastionUser: 'jump',
          connectTimeoutMs: 5000,
          gatewayProtocol: 'http',
          gatewayPort: 8443,
          token: 'mcpr_local_dev_token',
          corsEnabled: true,
          customHeaders: '',
          deployRoot: '/tmp/mcp-relay',
          processManager: 'agent-supervisor',
          nodePath: 'node',
          pythonPath: 'python3',
          uvPath: 'uv',
          globalEnv: 'NODE_ENV=development\nLOG_LEVEL=debug',
          agentState: 'bare',
          agentVersion: '',
          bootstrapMethod: 'systemd',
          latencyMs: null,
          runtimes: {},
          diskFreeGb: null,
          lastCheckedAt: null,
          lastDiagnostics: []
        };
      }
    }
  ];

  // ---------------- Utility Helpers ----------------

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

  function genToken(ui, prefix) {
    var p = prefix || 'mcpr_live_';
    if (ui && typeof ui.generateToken === 'function') {
      return ui.generateToken(p);
    }
    if (window.MCPRelay && window.MCPRelay.ui && typeof window.MCPRelay.ui.generateToken === 'function') {
      return window.MCPRelay.ui.generateToken(p);
    }
    var chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    var out = p;
    for (var i = 0; i < 28; i++) {
      out += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return out;
  }

  function formatRelTime(ui, iso) {
    if (!iso) return '尚未检测';
    if (ui && typeof ui.formatRelativeTime === 'function') {
      try {
        return ui.formatRelativeTime(iso);
      } catch (_) {}
    }
    var diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (isNaN(diffSec)) return '未知';
    if (diffSec < 10) return '刚刚';
    if (diffSec < 60) return diffSec + ' 秒前';
    if (diffSec < 3600) return Math.floor(diffSec / 60) + ' 分钟前';
    if (diffSec < 86400) return Math.floor(diffSec / 3600) + ' 小时前';
    return Math.floor(diffSec / 86400) + ' 天前';
  }

  function formatClockNow() {
    var d = new Date();
    var pad = function (n) { return n < 10 ? '0' + n : '' + n; };
    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  function safeToast(ui, msg, type, duration) {
    if (ui && typeof ui.toast === 'function') {
      ui.toast(msg, type || 'info', duration || 3200);
    }
  }

  function safeCopy(ui, text, label) {
    if (ui && typeof ui.copyText === 'function') {
      return ui.copyText(text, label || '已复制');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () {
        safeToast(ui, label || '已复制', 'success');
        return true;
      }).catch(function () {
        safeToast(ui, '复制失败，请手动复制', 'error');
        return false;
      });
    }
    safeToast(ui, '当前环境不支持剪贴板 API', 'warning');
    return Promise.resolve(false);
  }

  function safeConfirm(ui, opts) {
    if (ui && typeof ui.confirm === 'function') {
      return ui.confirm(opts);
    }
    return Promise.resolve(window.confirm((opts.title ? opts.title + '\n\n' : '') + (opts.message || '')));
  }

  function uniqueServerName(base, servers) {
    var list = servers || [];
    var taken = {};
    for (var i = 0; i < list.length; i++) {
      taken[String(list[i].name || '').toLowerCase()] = true;
    }
    if (!taken[base.toLowerCase()]) return base;
    for (var n = 2; n < 999; n++) {
      var candidate = base + '-' + (n < 10 ? '0' + n : n);
      if (!taken[candidate.toLowerCase()]) return candidate;
    }
    return base + '-' + Date.now();
  }

  function isSelfHostNode(server) {
    return Boolean(server && (server.isSelfHost === true || server.id === 'srv-self-host'));
  }

  function getSelfHostGatewayOrigin() {
    var pub = window.MCPRelay && window.MCPRelay.gatewayInfo && window.MCPRelay.gatewayInfo.publicUrl;
    if (pub && /^https?:\/\//i.test(pub)) {
      return String(pub).replace(/\/+$/, '');
    }
    if (window.location && /^https?:$/i.test(window.location.protocol)) {
      return window.location.origin;
    }
    return 'http://127.0.0.1:8443';
  }

  function getSelfHostGatewayToken(server) {
    var gwTok = window.MCPRelay && window.MCPRelay.gatewayInfo && window.MCPRelay.gatewayInfo.gatewayToken;
    return String(gwTok || (server && server.token) || '');
  }

  function getGatewayBaseUrl(adapter, server) {
    if (isSelfHostNode(server)) {
      return getSelfHostGatewayOrigin();
    }
    if (adapter && typeof adapter.getServerGatewayBaseUrl === 'function') {
      try {
        var res = adapter.getServerGatewayBaseUrl(server);
        if (res) return res;
      } catch (_) {}
    }
    var proto = (server && server.gatewayProtocol) || 'https';
    var host = (server && server.host && String(server.host).trim()) || '<host>';
    var port = (server && server.gatewayPort) || 8443;
    return proto + '://' + host + ':' + port;
  }

  function getMcpExposedUrl(adapter, server, slug) {
    if (adapter && typeof adapter.getMcpExposedUrl === 'function') {
      try {
        var res = adapter.getMcpExposedUrl(server, slug);
        if (res) return res;
      } catch (_) {}
    }
    return getGatewayBaseUrl(adapter, server) + '/mcp/' + (slug || 'server');
  }

  function getBootstrapScript(adapter, server, method) {
    var m = method || (server && server.bootstrapMethod) || 'systemd';
    if (adapter && typeof adapter.generateBootstrapScript === 'function') {
      try {
        var out = adapter.generateBootstrapScript(server, m);
        if (out && String(out).trim()) return String(out);
      } catch (_) {}
    }
    var name = (server && server.name) || 'mcp-node';
    var host = (server && server.host) || '<your-server-ip>';
    var sshPort = (server && server.sshPort) || 22;
    var sshUser = (server && server.sshUser) || 'root';
    var port = (server && server.gatewayPort) || 8443;
    var token = (server && server.token) || '<YOUR_BEARER_TOKEN>';
    var root = (server && server.deployRoot) || '/opt/mcp-relay';
    var cors = server && server.corsEnabled === false ? '' : '*';

    if (m === 'docker') {
      return [
        '# 在目标服务器运行 mcp-relay-agent Docker 容器',
        'docker run -d --name mcp-relay-agent --restart unless-stopped \\',
        '  -p ' + port + ':' + port + ' \\',
        '  -v ' + root + ':' + root + ' \\',
        '  -e MCP_RELAY_NODE_NAME="' + name + '" \\',
        '  -e MCP_RELAY_PORT="' + port + '" \\',
        '  -e MCP_RELAY_TOKEN="' + token + '" \\',
        '  -e MCP_RELAY_DEPLOY_ROOT="' + root + '" \\',
        '  -e MCP_RELAY_CORS_ORIGIN="' + (cors || 'none') + '" \\',
        '  ghcr.io/mcp-relay/agent:latest'
      ].join('\n');
    }
    if (m === 'ssh-bridge') {
      return [
        '# 通过本地 SSH 端口转发建立安全网关通道（免公网暴露网关端口）',
        'ssh -N -p ' + sshPort + ' -L ' + port + ':127.0.0.1:' + port + ' ' + sshUser + '@' + host + ' \\',
        '  -o ServerAliveInterval=30 \\',
        '  -o ExitOnForwardFailure=yes',
        '',
        '# 远端若尚未启动 agent，可先在目标机执行：',
        'MCP_RELAY_PORT=' + port + ' MCP_RELAY_TOKEN="' + token + '" \\',
        '  MCP_RELAY_DEPLOY_ROOT="' + root + '" MCP_RELAY_CORS_ORIGIN="' + (cors || '*') + '" \\',
        '  node ' + root + '/agent/server.mjs'
      ].join('\n');
    }
    return [
      '#!/usr/bin/env bash',
      'set -euo pipefail',
      '# 一键安装并启动 mcp-relay-agent (Systemd 托管 + stdio->HTTP/SSE 协议桥接)',
      'curl -fsSL https://get.mcprelay.dev/bootstrap.sh | sudo bash -s -- \\',
      '  --node-name "' + name + '" \\',
      '  --gateway-port ' + port + ' \\',
      '  --token "' + token + '" \\',
      '  --deploy-root "' + root + '" \\',
      '  --cors-origin "' + (cors || 'none') + '" \\',
      '  --systemd-enable'
    ].join('\n');
  }

  function getStatusMeta(agentState) {
    switch (agentState) {
      case 'ready':
        return { label: 'Agent Ready', short: 'Ready', badge: 'wb-badge-emerald', tone: 'emerald', dot: 'emerald' };
      case 'bare':
        return { label: '未初始化', short: 'Bare', badge: 'wb-badge-amber', tone: 'amber', dot: 'amber' };
      case 'degraded':
        return { label: '告警', short: '告警', badge: 'wb-badge-amber', tone: 'amber', dot: 'amber' };
      case 'offline':
      default:
        return { label: '离线', short: '离线', badge: 'wb-badge-rose', tone: 'rose', dot: 'rose' };
    }
  }

  function getLatencyClass(latencyMs, agentState) {
    if (agentState === 'offline' || latencyMs == null || isNaN(Number(latencyMs))) {
      return 'srv-lat-offline';
    }
    if (agentState === 'bare') {
      return 'srv-lat-muted';
    }
    var ms = Number(latencyMs);
    if (ms <= 80) return 'srv-lat-fast';
    if (ms <= 220) return 'srv-lat-mid';
    return 'srv-lat-slow';
  }

  function summarizePrivateKey(keyText) {
    var trimmed = String(keyText || '').trim();
    if (!trimmed) {
      return { empty: true, label: '未配置私钥', type: 'None', fingerprint: '', lines: 0, bytes: 0 };
    }
    var type = 'PEM Key';
    if (/OPENSSH PRIVATE KEY/i.test(trimmed)) type = 'OpenSSH Key';
    else if (/RSA PRIVATE KEY/i.test(trimmed)) type = 'RSA Key';
    else if (/EC PRIVATE KEY/i.test(trimmed)) type = 'ECDSA Key';
    else if (/ED25519/i.test(trimmed)) type = 'Ed25519 Key';
    var lines = trimmed.split(/\r?\n/).length;
    var bytes = trimmed.length;
    var hash = 2166136261;
    for (var i = 0; i < trimmed.length; i++) {
      hash ^= trimmed.charCodeAt(i);
      hash = (hash * 16777619) >>> 0;
    }
    var fp = 'FP:' + hash.toString(16).padStart(8, '0').toUpperCase();
    return {
      empty: false,
      label: type + ' · ' + lines + ' 行 · ' + bytes + ' B',
      type: type,
      fingerprint: fp,
      lines: lines,
      bytes: bytes
    };
  }

  function downloadTextFile(filename, content) {
    try {
      var blob = new Blob([content], { type: 'text/x-shellscript;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 1000);
      return true;
    } catch (_) {
      return false;
    }
  }

  function isValidHost(host) {
    var h = String(host || '').trim();
    if (!h || h.length > 253) return false;
    if (/\s/.test(h)) return false;
    if (/^\[?[0-9a-fA-F:]+\]?$/.test(h) && h.indexOf(':') !== -1) return true;
    if (/^(\d{1,3}\.){3}\d{1,3}$/.test(h)) {
      var parts = h.split('.');
      for (var i = 0; i < parts.length; i++) {
        var n = Number(parts[i]);
        if (n < 0 || n > 255) return false;
      }
      return true;
    }
    return /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/.test(h);
  }

  function isValidPort(val) {
    if (val === '' || val === null || val === undefined) return false;
    var n = Number(val);
    return Number.isInteger(n) && n >= 1 && n <= 65535;
  }

  function validateServerForDiagnostics(server) {
    if (isSelfHostNode(server) && window.location && /^https?:$/i.test(window.location.protocol)) {
      return { valid: true, errors: [], checks: null };
    }
    var errors = [];
    var host = String(server.host || '').trim();
    var gwPortValid = isValidPort(server.gatewayPort);
    var sshPortValid = isValidPort(server.sshPort);
    var token = String(server.token || '').trim();

    if (!host) {
      errors.push({ step: 'tcp', field: 'host', message: 'Host / IP 不能为空' });
    } else if (!isValidHost(host)) {
      errors.push({ step: 'tcp', field: 'host', message: 'Host / IP 格式不合法："' + host + '"' });
    }

    if (!gwPortValid) {
      errors.push({ step: 'tcp', field: 'gatewayPort', message: '网关端口必须为 1–65535 之间的整数' });
    }

    if (!sshPortValid) {
      errors.push({ step: 'ssh', field: 'sshPort', message: 'SSH 端口必须为 1–65535 之间的整数' });
    }

    if (server.bastionEnabled) {
      if (!isValidHost(server.bastionHost)) {
        errors.push({ step: 'ssh', field: 'bastionHost', message: '已启用跳板机，但 Bastion Host 为空或非法' });
      }
      if (!isValidPort(server.bastionPort)) {
        errors.push({ step: 'ssh', field: 'bastionPort', message: '跳板机端口必须为 1–65535 之间的整数' });
      }
    }

    if (!token) {
      errors.push({ step: 'auth', field: 'token', message: 'Bearer Token 不能为空' });
    } else if (token.length < 6) {
      errors.push({ step: 'auth', field: 'token', message: 'Bearer Token 长度过短（至少 6 位字符）' });
    }

    if (errors.length === 0) {
      return { valid: true, errors: [], checks: null };
    }

    var byStep = {};
    for (var i = 0; i < errors.length; i++) {
      var e = errors[i];
      byStep[e.step] = byStep[e.step] ? byStep[e.step] + '；' + e.message : e.message;
    }

    var checks = [
      {
        id: 'tcp',
        label: 'TCP 网关可达性',
        status: byStep.tcp ? 'fail' : 'warn',
        latencyMs: 0,
        detail: byStep.tcp || '前置参数存在错误，已中止发起网络探测',
        remediation: byStep.tcp
          ? '请在「基础与 SSH」和「网关与令牌」中填写合法的 Host IP/域名及 1–65535 网关端口。'
          : '修复下方校验失败的字段后重新点击「测试连接」。'
      },
      {
        id: 'ssh',
        label: 'SSH 协议握手与指纹',
        status: byStep.ssh ? 'fail' : 'warn',
        latencyMs: 0,
        detail: byStep.ssh || '等待合法基础连接参数后执行 SSH 校验',
        remediation: byStep.ssh
          ? '请修正 SSH 端口（默认 22）或检查跳板机 Bastion Host/Port 配置。'
          : ''
      },
      {
        id: 'auth',
        label: 'Bearer Token 鉴权',
        status: byStep.auth ? 'fail' : 'warn',
        latencyMs: 0,
        detail: byStep.auth || '等待前置连通性通过后校验令牌',
        remediation: byStep.auth
          ? '请在「网关与令牌」点击「随机生成 Token」或粘贴远端 mcp-relay-agent 配置的 Bearer Token。'
          : ''
      },
      {
        id: 'runtime',
        label: '远端运行时探测',
        status: 'warn',
        latencyMs: 0,
        detail: '因前置配置校验未通过而跳过',
        remediation: ''
      },
      {
        id: 'daemon',
        label: 'MCP Relay Agent & Bridge',
        status: 'warn',
        latencyMs: 0,
        detail: '因前置配置校验未通过而跳过',
        remediation: ''
      }
    ];

    return { valid: false, errors: errors, checks: checks };
  }

  function extractEditableData(server) {
    var data = {};
    for (var i = 0; i < EDITABLE_FIELDS.length; i++) {
      var k = EDITABLE_FIELDS[i];
      var val = server ? server[k] : undefined;
      if (BOOLEAN_FIELDS[k]) {
        data[k] = Boolean(val);
      } else if (NUMERIC_FIELDS[k]) {
        data[k] = val === '' || val === null || val === undefined ? '' : Number(val);
      } else {
        data[k] = val == null ? '' : String(val);
      }
    }
    if (!data.env) data.env = 'PROD';
    if (!data.authType) data.authType = 'key';
    if (!data.gatewayProtocol) data.gatewayProtocol = 'https';
    if (!data.processManager) data.processManager = 'systemd';
    if (!data.bootstrapMethod) data.bootstrapMethod = 'systemd';
    return data;
  }

  function isDraftDifferentFromServer(draftData, server) {
    if (!draftData || !server) return false;
    var base = extractEditableData(server);
    for (var i = 0; i < EDITABLE_FIELDS.length; i++) {
      var k = EDITABLE_FIELDS[i];
      var a = draftData[k];
      var b = base[k];
      if (NUMERIC_FIELDS[k]) {
        if (String(a === '' ? '' : Number(a)) !== String(b === '' ? '' : Number(b))) return true;
      } else if (BOOLEAN_FIELDS[k]) {
        if (Boolean(a) !== Boolean(b)) return true;
      } else {
        if (String(a == null ? '' : a) !== String(b == null ? '' : b)) return true;
      }
    }
    return false;
  }

  function normalizeDiagCheck(raw, idx) {
    if (!raw || typeof raw !== 'object') {
      var tpl = DEFAULT_DIAG_TEMPLATE[idx] || { id: 'step-' + idx, label: '检测步骤 ' + (idx + 1) };
      return {
        id: tpl.id,
        label: tpl.label,
        status: 'pending',
        latencyMs: null,
        detail: String(raw || ''),
        remediation: ''
      };
    }
    var st = String(raw.status || 'pending').toLowerCase();
    if (st === 'ok' || st === 'done' || st === 'success') st = 'pass';
    else if (st === 'error' || st === 'failed') st = 'fail';
    else if (st === 'warning' || st === 'skipped') st = 'warn';

    var id = raw.id || (DEFAULT_DIAG_TEMPLATE[idx] ? DEFAULT_DIAG_TEMPLATE[idx].id : 'step-' + idx);
    var remediation = raw.remediation || '';
    if (!remediation && (st === 'fail' || st === 'warn')) {
      remediation = REMEDIATION_MAP[id] || '';
    }
    return {
      id: id,
      label: raw.label || (DEFAULT_DIAG_TEMPLATE[idx] ? DEFAULT_DIAG_TEMPLATE[idx].label : id),
      status: st,
      latencyMs: raw.latencyMs != null ? raw.latencyMs : (raw.durationMs != null ? raw.durationMs : null),
      detail: raw.detail || raw.message || '',
      remediation: remediation
    };
  }

  function normalizeBootstrapStep(raw, idx) {
    if (typeof raw === 'string') {
      return { id: 'bs-' + idx, label: raw, status: 'running', detail: '', durationMs: null };
    }
    var st = String((raw && raw.status) || 'running').toLowerCase();
    if (st === 'pass' || st === 'ok' || st === 'success') st = 'done';
    else if (st === 'fail' || st === 'failed') st = 'error';
    return {
      id: (raw && raw.id) || ('bs-' + idx),
      label: (raw && (raw.label || raw.title || raw.name)) || ('初始化步骤 ' + (idx + 1)),
      status: st,
      detail: (raw && (raw.detail || raw.message)) || '',
      durationMs: raw && (raw.durationMs != null ? raw.durationMs : raw.latencyMs != null ? raw.latencyMs : null)
    };
  }

  // ---------------- Scoped Styles (Stitch v2 Minimalist Dark Workbench) ----------------

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.srv-page {',
      '  display: flex;',
      '  gap: 36px;',
      '  align-items: flex-start;',
      '  width: 100%;',
      '  min-height: calc(100vh - 156px);',
      '  color: var(--text-primary, #F1F5F9);',
      '  font-family: var(--font-body, Inter, sans-serif);',
      '}',
      '/* Left Panel: Airy 280px Server List */',
      '.srv-master {',
      '  width: 280px;',
      '  flex: 0 0 280px;',
      '  position: sticky;',
      '  top: 0;',
      '  max-height: calc(100vh - 148px);',
      '  display: flex;',
      '  flex-direction: column;',
      '  padding-right: 24px;',
      '  border-right: 1px solid var(--border-default, rgba(255,255,255,0.07));',
      '}',
      '.srv-master-head {',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 12px;',
      '  padding-bottom: 14px;',
      '  border-bottom: 1px solid var(--border-subtle, rgba(255,255,255,0.05));',
      '}',
      '.srv-search-wrap {',
      '  position: relative;',
      '  display: flex;',
      '  align-items: center;',
      '}',
      '.srv-search-wrap .material-symbols-outlined {',
      '  position: absolute;',
      '  left: 11px;',
      '  font-size: 16px;',
      '  color: var(--text-muted, #64748B);',
      '  pointer-events: none;',
      '}',
      '.srv-search-input {',
      '  width: 100%;',
      '  height: 36px;',
      '  padding: 0 28px 0 34px;',
      '  font-size: 12.5px;',
      '  border-radius: 8px;',
      '  background: var(--bg-inset, #080A0F);',
      '  border: 1px solid var(--border-default, rgba(255,255,255,0.07));',
      '  color: var(--text-primary, #F1F5F9);',
      '  outline: none;',
      '  transition: border-color 140ms ease, box-shadow 140ms ease;',
      '}',
      '.srv-search-input::placeholder { color: var(--text-muted, #64748B); }',
      '.srv-search-input:focus {',
      '  border-color: var(--border-accent, rgba(34,211,238,0.45));',
      '  box-shadow: 0 0 0 2px var(--accent-soft, rgba(34,211,238,0.12));',
      '}',
      '.srv-search-clear {',
      '  position: absolute;',
      '  right: 6px;',
      '  background: transparent;',
      '  border: none;',
      '  color: var(--text-muted, #64748B);',
      '  cursor: pointer;',
      '  padding: 2px;',
      '  display: inline-flex;',
      '  align-items: center;',
      '  border-radius: 4px;',
      '}',
      '.srv-search-clear:hover { color: var(--text-primary, #F1F5F9); }',
      '.srv-env-pills {',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 4px;',
      '  flex-wrap: wrap;',
      '}',
      '.srv-env-pill {',
      '  padding: 4px 10px;',
      '  border-radius: 6px;',
      '  font-size: 11.5px;',
      '  font-weight: 500;',
      '  font-family: var(--font-mono, monospace);',
      '  background: transparent;',
      '  color: var(--text-muted, #64748B);',
      '  border: 1px solid transparent;',
      '  cursor: pointer;',
      '  transition: color 140ms ease, background 140ms ease, border-color 140ms ease;',
      '}',
      '.srv-env-pill:hover { color: var(--text-primary, #F1F5F9); background: var(--bg-elevated); }',
      '.srv-env-pill.is-active {',
      '  background: var(--accent-soft, rgba(34,211,238,0.12));',
      '  color: var(--accent, #22D3EE);',
      '  border-color: var(--border-accent, rgba(34,211,238,0.35));',
      '}',
      '.srv-batch-bar {',
      '  margin-top: 12px;',
      '  padding: 10px 12px;',
      '  border-radius: 8px;',
      '  background: var(--accent-soft, rgba(34,211,238,0.09));',
      '  border: 1px solid var(--border-accent, rgba(34,211,238,0.28));',
      '  font-size: 11.5px;',
      '  color: var(--accent, #22D3EE);',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 6px;',
      '}',
      '.srv-list-body {',
      '  flex: 1;',
      '  overflow-y: auto;',
      '  padding: 14px 0 8px;',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 6px;',
      '}',
      '/* Calm 2-Line Server Row */',
      '.srv-item {',
      '  position: relative;',
      '  overflow: hidden;',
      '  width: 100%;',
      '  text-align: left;',
      '  padding: 14px 16px;',
      '  border-radius: 10px;',
      '  background: transparent;',
      '  border: 1px solid transparent;',
      '  cursor: pointer;',
      '  transition: background 140ms ease, border-color 140ms ease;',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 6px;',
      '  color: inherit;',
      '}',
      '.srv-item:hover {',
      '  background: var(--bg-elevated);',
      '}',
      '.srv-item.is-selected {',
      '  background: var(--bg-elevated, #1D2130);',
      '  border-color: var(--border-default, rgba(255,255,255,0.08));',
      '}',
      '.srv-item.is-selected::before {',
      '  content: "";',
      '  position: absolute;',
      '  left: 0;',
      '  top: 0;',
      '  bottom: 0;',
      '  width: 2px;',
      '  background: var(--accent, #22D3EE);',
      '}',
      '.srv-item-line1 {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 8px;',
      '}',
      '.srv-item-ident {',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 9px;',
      '  min-width: 0;',
      '}',
      '.srv-status-dot {',
      '  width: 7px;',
      '  height: 7px;',
      '  border-radius: 9999px;',
      '  flex-shrink: 0;',
      '}',
      '.srv-status-dot.is-emerald { background: var(--emerald, #10B981); }',
      '.srv-status-dot.is-amber { background: var(--amber, #F59E0B); }',
      '.srv-status-dot.is-rose { background: var(--rose, #F43F5E); }',
      '.srv-status-dot.is-cyan { background: var(--accent, #22D3EE); box-shadow: 0 0 0 3px var(--accent-soft, rgba(34,211,238,0.18)); }',
      '.srv-item-name {',
      '  font-family: var(--font-display, Geist, sans-serif);',
      '  font-weight: 550;',
      '  font-size: 13.5px;',
      '  color: var(--text-primary, #F1F5F9);',
      '  white-space: nowrap;',
      '  overflow: hidden;',
      '  text-overflow: ellipsis;',
      '}',
      '.srv-star {',
      '  color: var(--amber, #F59E0B);',
      '  font-size: 13px !important;',
      '  opacity: 0.85;',
      '  flex-shrink: 0;',
      '}',
      '.srv-dirty-dot {',
      '  width: 6px;',
      '  height: 6px;',
      '  border-radius: 9999px;',
      '  background: var(--amber, #F59E0B);',
      '  flex-shrink: 0;',
      '}',
      '.srv-item-latency {',
      '  font-family: var(--font-mono, monospace);',
      '  font-size: 11.5px;',
      '  font-variant-numeric: tabular-nums;',
      '  flex-shrink: 0;',
      '}',
      '.srv-lat-fast { color: var(--emerald); }',
      '.srv-lat-mid { color: var(--amber); }',
      '.srv-lat-slow { color: var(--rose); }',
      '.srv-lat-muted { color: var(--text-muted, #64748B); }',
      '.srv-lat-offline { color: var(--rose); opacity: 0.82; }',
      '.srv-item-line2 {',
      '  padding-left: 16px;',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 6px;',
      '  font-family: var(--font-mono, monospace);',
      '  font-size: 11.5px;',
      '  font-variant-numeric: tabular-nums;',
      '  color: var(--text-muted, #64748B);',
      '  min-width: 0;',
      '}',
      '.srv-item-host {',
      '  white-space: nowrap;',
      '  overflow: hidden;',
      '  text-overflow: ellipsis;',
      '}',
      '.srv-item-bare-label { color: var(--amber); }',
      '.srv-sep { opacity: 0.5; flex-shrink: 0; }',
      '/* Right Panel: Focused Single-Tab Detail Workspace (max 860px) */',
      '.srv-detail {',
      '  flex: 1;',
      '  min-width: 0;',
      '  max-width: 860px;',
      '  display: flex;',
      '  flex-direction: column;',
      '}',
      '.srv-workspace {',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 24px;',
      '  width: 100%;',
      '}',
      '/* Calm Node Header */',
      '.srv-node-header {',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 16px;',
      '}',
      '.srv-node-row1 {',
      '  display: flex;',
      '  align-items: center;',
      '  flex-wrap: wrap;',
      '  gap: 12px;',
      '}',
      '.srv-node-name {',
      '  margin: 0;',
      '  font-family: var(--font-display, Geist, sans-serif);',
      '  font-size: 22px;',
      '  font-weight: 600;',
      '  letter-spacing: -0.02em;',
      '  line-height: 1.25;',
      '  color: var(--text-primary, #F1F5F9);',
      '}',
      '.srv-node-meta {',
      '  display: inline-flex;',
      '  align-items: center;',
      '  flex-wrap: wrap;',
      '  gap: 8px;',
      '  font-family: var(--font-mono, monospace);',
      '  font-size: 12px;',
      '  color: var(--text-muted, #64748B);',
      '}',
      '.srv-node-actions {',
      '  display: flex;',
      '  align-items: center;',
      '  flex-wrap: wrap;',
      '  gap: 8px;',
      '}',
      '.srv-action-divider {',
      '  width: 1px;',
      '  height: 18px;',
      '  background: var(--border-default, rgba(255,255,255,0.08));',
      '  margin: 0 4px;',
      '}',
      '.srv-act-delete {',
      '  color: var(--rose) !important;',
      '}',
      '.srv-act-delete:hover:not(:disabled) {',
      '  color: var(--rose, #F43F5E) !important;',
      '  background: var(--rose-soft, rgba(244,63,94,0.12)) !important;',
      '  border-color: var(--rose-border, rgba(244,63,94,0.24)) !important;',
      '}',
      '.srv-act-test {',
      '  background: var(--bg-card, #151822) !important;',
      '  border-color: var(--border-default, rgba(255,255,255,0.09)) !important;',
      '  color: var(--text-primary, #F1F5F9) !important;',
      '}',
      '.srv-act-test:hover:not(:disabled) {',
      '  background: var(--bg-elevated, #1D2130) !important;',
      '  border-color: var(--border-strong, rgba(255,255,255,0.16)) !important;',
      '}',
      '.srv-act-bootstrap {',
      '  background: var(--accent-soft, rgba(34,211,238,0.12)) !important;',
      '  border-color: var(--border-accent, rgba(34,211,238,0.34)) !important;',
      '  color: var(--accent, #22D3EE) !important;',
      '}',
      '.srv-act-bootstrap:hover:not(:disabled) {',
      '  background: var(--accent-soft) !important;',
      '  border-color: var(--accent, #22D3EE) !important;',
      '}',
      '/* Sleek Horizontal Underline Sub-Tab Bar */',
      '.srv-subtabs {',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 24px;',
      '  border-bottom: 1px solid var(--border-default, rgba(255,255,255,0.07));',
      '  overflow-x: auto;',
      '  scrollbar-width: none;',
      '}',
      '.srv-subtabs::-webkit-scrollbar { display: none; }',
      '.srv-subtab {',
      '  position: relative;',
      '  padding: 6px 2px 12px;',
      '  margin-bottom: -1px;',
      '  border: none;',
      '  border-bottom: 2px solid transparent;',
      '  background: transparent;',
      '  color: var(--text-secondary, #94A3B8);',
      '  font-size: 13.5px;',
      '  font-weight: 500;',
      '  white-space: nowrap;',
      '  cursor: pointer;',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 7px;',
      '  transition: color 140ms ease, border-color 140ms ease;',
      '}',
      '.srv-subtab:hover { color: var(--text-primary, #F1F5F9); }',
      '.srv-subtab.is-active {',
      '  color: var(--accent, #22D3EE);',
      '  border-bottom-color: var(--accent, #22D3EE);',
      '}',
      '.srv-tab-dot {',
      '  width: 6px;',
      '  height: 6px;',
      '  border-radius: 9999px;',
      '  flex-shrink: 0;',
      '}',
      '.srv-tab-dot.is-emerald { background: var(--emerald, #10B981); }',
      '.srv-tab-dot.is-amber { background: var(--amber, #F59E0B); }',
      '.srv-tab-dot.is-rose { background: var(--rose, #F43F5E); }',
      '.srv-tab-dot.is-cyan { background: var(--accent, #22D3EE); }',
      '.srv-tab-dot.is-muted { background: var(--text-muted, #64748B); opacity: 0.65; }',
      '.srv-tab-count {',
      '  font-family: var(--font-mono, monospace);',
      '  font-size: 11px;',
      '  color: var(--text-muted, #64748B);',
      '  padding: 1px 6px;',
      '  border-radius: 9999px;',
      '  background: var(--bg-elevated);',
      '}',
      '.srv-subtab.is-active .srv-tab-count {',
      '  color: var(--accent, #22D3EE);',
      '  background: var(--accent-soft, rgba(34,211,238,0.12));',
      '}',
      '/* Focused Single-Column Content Card */',
      '.srv-panel-card {',
      '  background: var(--bg-card, #151822);',
      '  border: 1px solid var(--border-default, rgba(255,255,255,0.07));',
      '  border-radius: 12px;',
      '  padding: 28px;',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 20px;',
      '  transition: border-color 180ms ease, box-shadow 180ms ease;',
      '}',
      '.srv-panel-card.is-highlighted {',
      '  border-color: var(--accent, #22D3EE);',
      '  box-shadow: 0 0 0 2px var(--accent-soft, rgba(34,211,238,0.2));',
      '}',
      '.srv-panel-head {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  flex-wrap: wrap;',
      '  gap: 12px;',
      '}',
      '.srv-panel-title {',
      '  margin: 0;',
      '  font-family: var(--font-display, Geist, sans-serif);',
      '  font-size: 15px;',
      '  font-weight: 600;',
      '  color: var(--text-primary, #F1F5F9);',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 8px;',
      '}',
      '.srv-panel-head-right {',
      '  display: flex;',
      '  align-items: center;',
      '  flex-wrap: wrap;',
      '  gap: 12px;',
      '  font-family: var(--font-mono, monospace);',
      '  font-size: 11.5px;',
      '  color: var(--text-muted, #64748B);',
      '}',
      '/* Airy Form Controls inside Panel Card */',
      '.srv-panel-card .wb-input,',
      '.srv-panel-card .wb-select {',
      '  height: 40px;',
      '  padding: 0 14px;',
      '  border-radius: 8px;',
      '  font-size: 13px;',
      '}',
      '.srv-panel-card .wb-select { padding-right: 32px; }',
      '.srv-panel-card .wb-textarea {',
      '  padding: 11px 14px;',
      '  border-radius: 8px;',
      '  font-size: 12.5px;',
      '}',
      '.srv-panel-card .srv-form-row { gap: 20px; }',
      '.srv-form-row {',
      '  display: grid;',
      '  gap: 14px;',
      '}',
      '.srv-cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }',
      '.srv-cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }',
      '.srv-cols-2-1 { grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); }',
      '.srv-cols-1-2 { grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); }',
      '.srv-field {',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 8px;',
      '  min-width: 0;',
      '}',
      '.srv-label-row {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 10px;',
      '  flex-wrap: wrap;',
      '}',
      '.srv-label {',
      '  font-size: 12px;',
      '  font-weight: 500;',
      '  color: var(--text-secondary, #94A3B8);',
      '}',
      '.srv-hint {',
      '  font-size: 11.5px;',
      '  color: var(--text-muted, #64748B);',
      '}',
      '.srv-divider {',
      '  height: 1px;',
      '  background: var(--border-subtle, rgba(255,255,255,0.06));',
      '  margin: 4px 0;',
      '}',
      '.srv-subsection-title {',
      '  font-size: 12px;',
      '  font-weight: 600;',
      '  letter-spacing: 0.01em;',
      '  color: var(--text-secondary, #94A3B8);',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 7px;',
      '}',
      '.srv-subsection-title .material-symbols-outlined { font-size: 16px; color: var(--accent, #22D3EE); }',
      '/* Sleek Segmented Control (40px height inside panel card) */',
      '.srv-segmented {',
      '  display: grid;',
      '  grid-auto-flow: column;',
      '  grid-auto-columns: 1fr;',
      '  padding: 3px;',
      '  border-radius: 8px;',
      '  background: var(--bg-inset, #080A0F);',
      '  border: 1px solid var(--border-default, rgba(255,255,255,0.07));',
      '  gap: 3px;',
      '}',
      '.srv-panel-card .srv-segmented { height: 40px; }',
      '.srv-seg-btn {',
      '  border: 1px solid transparent;',
      '  background: transparent;',
      '  color: var(--text-secondary, #94A3B8);',
      '  font-size: 12.5px;',
      '  font-weight: 500;',
      '  padding: 6px 10px;',
      '  border-radius: 6px;',
      '  cursor: pointer;',
      '  transition: all 140ms ease;',
      '  display: inline-flex;',
      '  align-items: center;',
      '  justify-content: center;',
      '  gap: 6px;',
      '}',
      '.srv-seg-btn:hover { color: var(--text-primary, #F1F5F9); }',
      '.srv-seg-btn.is-active {',
      '  background: var(--bg-elevated, #1D2130);',
      '  color: var(--accent, #22D3EE);',
      '  border-color: var(--border-default, rgba(255,255,255,0.08));',
      '}',
      'html[data-theme="light"] .srv-seg-btn.is-active {',
      '  background: var(--bg-card);',
      '  box-shadow: 0 1px 2px rgba(15,23,42,0.06);',
      '}',
      '/* Secret / Key Input Group */',
      '.srv-input-group {',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 8px;',
      '}',
      '.srv-panel-card .srv-input-group .wb-btn { height: 40px; padding: 0 14px; border-radius: 8px; }',
      '.srv-secret-wrap {',
      '  position: relative;',
      '  flex: 1;',
      '  min-width: 0;',
      '  display: flex;',
      '  align-items: center;',
      '}',
      '.srv-secret-wrap .wb-input {',
      '  width: 100%;',
      '  padding-right: 38px;',
      '}',
      '.srv-eye-btn {',
      '  position: absolute;',
      '  right: 8px;',
      '  background: transparent;',
      '  border: none;',
      '  color: var(--text-muted, #64748B);',
      '  cursor: pointer;',
      '  padding: 4px;',
      '  display: inline-flex;',
      '  align-items: center;',
      '  border-radius: 5px;',
      '}',
      '.srv-eye-btn:hover { color: var(--text-primary, #F1F5F9); background: var(--bg-elevated, #1D2130); }',
      '.srv-key-masked-box {',
      '  min-height: 40px;',
      '  padding: 8px 14px;',
      '  border-radius: 8px;',
      '  background: var(--bg-inset, #080A0F);',
      '  border: 1px solid var(--border-default, rgba(255,255,255,0.07));',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 12px;',
      '  font-family: var(--font-mono, monospace);',
      '  font-size: 12px;',
      '  color: var(--text-secondary, #94A3B8);',
      '}',
      '.srv-key-dots {',
      '  color: var(--text-secondary, #94A3B8);',
      '  letter-spacing: 2px;',
      '  overflow: hidden;',
      '  text-overflow: ellipsis;',
      '  white-space: nowrap;',
      '  min-width: 0;',
      '}',
      '.srv-key-empty-hint {',
      '  color: var(--text-muted, #64748B);',
      '  font-family: var(--font-body, Inter, sans-serif);',
      '  font-size: 12.5px;',
      '}',
      '.srv-agent-callout {',
      '  padding: 14px 16px;',
      '  border-radius: 10px;',
      '  background: var(--accent-soft, rgba(34,211,238,0.08));',
      '  border: 1px solid var(--border-accent, rgba(34,211,238,0.24));',
      '  display: flex;',
      '  align-items: flex-start;',
      '  gap: 10px;',
      '  font-size: 12.5px;',
      '  color: var(--text-secondary, #94A3B8);',
      '  line-height: 1.55;',
      '}',
      '.srv-agent-callout .material-symbols-outlined { color: var(--accent, #22D3EE); font-size: 18px; margin-top: 1px; }',
      '/* Custom Toggle Switch */',
      '.srv-switch-row {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 16px;',
      '  padding: 14px 16px;',
      '  border-radius: 10px;',
      '  background: var(--bg-inset, #080A0F);',
      '  border: 1px solid var(--border-default, rgba(255,255,255,0.07));',
      '}',
      '.srv-toggle {',
      '  position: relative;',
      '  width: 36px;',
      '  height: 20px;',
      '  border-radius: 9999px;',
      '  background: var(--bg-elevated, #1D2130);',
      '  border: 1px solid var(--border-default, rgba(255,255,255,0.14));',
      '  cursor: pointer;',
      '  flex-shrink: 0;',
      '  transition: background 160ms ease, border-color 160ms ease;',
      '  padding: 0;',
      '}',
      '.srv-toggle::after {',
      '  content: "";',
      '  position: absolute;',
      '  top: 2px;',
      '  left: 2px;',
      '  width: 14px;',
      '  height: 14px;',
      '  border-radius: 9999px;',
      '  background: var(--text-secondary, #94A3B8);',
      '  transition: transform 160ms ease, background 160ms ease;',
      '}',
      '.srv-toggle.is-on {',
      '  background: var(--accent, #22D3EE);',
      '  border-color: var(--accent, #22D3EE);',
      '}',
      '.srv-toggle.is-on::after {',
      '  transform: translateX(16px);',
      '  background: var(--accent-fg, #061318);',
      '}',
      '/* Collapsible Bastion Section */',
      '.srv-collapse {',
      '  border: 1px solid var(--border-default, rgba(255,255,255,0.07));',
      '  border-radius: 10px;',
      '  background: var(--bg-inset, #080A0F);',
      '  overflow: hidden;',
      '}',
      '.srv-collapse-trigger {',
      '  width: 100%;',
      '  background: transparent;',
      '  border: none;',
      '  padding: 12px 16px;',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  color: var(--text-secondary, #94A3B8);',
      '  font-size: 12.5px;',
      '  font-weight: 500;',
      '  cursor: pointer;',
      '  transition: background 140ms ease, color 140ms ease;',
      '}',
      '.srv-collapse-trigger:hover { background: var(--bg-elevated); color: var(--text-primary, #F1F5F9); }',
      '.srv-collapse-body {',
      '  padding: 16px;',
      '  border-top: 1px solid var(--border-subtle, rgba(255,255,255,0.06));',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 16px;',
      '}',
      '.srv-collapse-body.is-closed { display: none; }',
      '/* Gateway Base URL Preview */',
      '.srv-url-preview {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 10px;',
      '  height: 40px;',
      '  padding: 0 8px 0 14px;',
      '  border-radius: 8px;',
      '  background: var(--bg-inset, #080A0F);',
      '  border: 1px solid var(--border-accent, rgba(34,211,238,0.24));',
      '  font-family: var(--font-mono, monospace);',
      '  font-size: 12.5px;',
      '}',
      '.srv-url-preview-text {',
      '  color: var(--accent, #22D3EE);',
      '  overflow: hidden;',
      '  text-overflow: ellipsis;',
      '  white-space: nowrap;',
      '}',
      '/* Clean Bottom Dirty Save Bar */',
      '.srv-dirty-bar {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  flex-wrap: wrap;',
      '  gap: 12px;',
      '  padding: 12px 18px;',
      '  border-radius: 10px;',
      '  background: var(--bg-elevated, #1D2130);',
      '  border: 1px solid var(--amber-border, rgba(245,158,11,0.34));',
      '  font-size: 13px;',
      '  color: var(--text-primary, #F1F5F9);',
      '}',
      '.srv-dirty-bar.is-hidden { display: none; }',
      '.srv-dirty-bar-msg {',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 10px;',
      '}',
      '.srv-kbd-inline {',
      '  font-family: var(--font-mono, monospace);',
      '  font-size: 10.5px;',
      '  padding: 1px 5px;',
      '  border-radius: 4px;',
      '  background: var(--bg-inset);',
      '  border: 1px solid var(--border-subtle);',
      '  margin-left: 4px;',
      '}',
      '/* Bootstrap Panel */',
      '.srv-bare-callout {',
      '  padding: 16px 18px;',
      '  border-radius: 10px;',
      '  background: var(--amber-soft, rgba(245,158,11,0.09));',
      '  border: 1px solid var(--amber-border, rgba(245,158,11,0.3));',
      '  display: flex;',
      '  align-items: flex-start;',
      '  gap: 12px;',
      '  font-size: 13px;',
      '  line-height: 1.6;',
      '}',
      '.srv-bare-callout .material-symbols-outlined { color: var(--amber, #F59E0B); font-size: 20px; margin-top: 2px; }',
      '.srv-bare-callout strong { color: var(--text-primary, #F1F5F9); }',
      '.srv-bare-callout p { margin: 4px 0 0; color: var(--text-secondary, #94A3B8); font-size: 12.5px; }',
      '.srv-runtime-pills {',
      '  display: flex;',
      '  align-items: center;',
      '  flex-wrap: wrap;',
      '  gap: 6px;',
      '}',
      '.srv-rt-pill {',
      '  font-family: var(--font-mono, monospace);',
      '  font-size: 11px;',
      '  padding: 3px 9px;',
      '  border-radius: 6px;',
      '  border: 1px solid var(--border-default, rgba(255,255,255,0.08));',
      '  background: var(--bg-inset, #080A0F);',
      '  color: var(--text-muted, #64748B);',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 5px;',
      '}',
      '.srv-rt-pill.is-ok {',
      '  color: var(--emerald, #10B981);',
      '  border-color: var(--emerald-border, rgba(16,185,129,0.28));',
      '  background: var(--emerald-soft, rgba(16,185,129,0.09));',
      '}',
      '.srv-rt-pill.is-bridge {',
      '  color: var(--violet, #A78BFA);',
      '  border-color: var(--violet-border, rgba(167,139,250,0.3));',
      '  background: var(--violet-soft, rgba(167,139,250,0.1));',
      '}',
      '.srv-method-tabs {',
      '  display: flex;',
      '  align-items: center;',
      '  flex-wrap: wrap;',
      '  gap: 8px;',
      '}',
      '.srv-method-tab {',
      '  padding: 8px 14px;',
      '  border-radius: 8px;',
      '  font-size: 12.5px;',
      '  font-weight: 500;',
      '  background: var(--bg-inset, #080A0F);',
      '  border: 1px solid var(--border-default, rgba(255,255,255,0.07));',
      '  color: var(--text-secondary, #94A3B8);',
      '  cursor: pointer;',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 7px;',
      '  transition: all 140ms ease;',
      '}',
      '.srv-method-tab:hover { color: var(--text-primary, #F1F5F9); background: var(--bg-elevated, #1D2130); }',
      '.srv-method-tab.is-active {',
      '  background: var(--accent-soft, rgba(34,211,238,0.12));',
      '  color: var(--accent, #22D3EE);',
      '  border-color: var(--border-accent, rgba(34,211,238,0.36));',
      '}',
      '.srv-code-shell {',
      '  border-radius: 10px;',
      '  background: var(--bg-inset, #080A0F);',
      '  border: 1px solid var(--border-default, rgba(255,255,255,0.07));',
      '  overflow: hidden;',
      '}',
      '.srv-code-toolbar {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 10px;',
      '  padding: 9px 14px;',
      '  border-bottom: 1px solid var(--border-subtle, rgba(255,255,255,0.06));',
      '  background: var(--bg-elevated);',
      '}',
      '.srv-code-filename {',
      '  font-family: var(--font-mono, monospace);',
      '  font-size: 11.5px;',
      '  color: var(--text-muted, #64748B);',
      '}',
      '.srv-code-pre {',
      '  margin: 0;',
      '  padding: 16px 18px;',
      '  font-family: var(--font-mono, monospace);',
      '  font-size: 12.5px;',
      '  line-height: 1.7;',
      '  color: var(--text-primary, #F1F5F9);',
      '  overflow-x: auto;',
      '  white-space: pre;',
      '}',
      '.srv-bootstrap-actions {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  flex-wrap: wrap;',
      '  gap: 12px;',
      '}',
      '.srv-update-card {',
      '  background: var(--bg-card);',
      '  border: 1px solid var(--border-subtle);',
      '  border-radius: 12px;',
      '  padding: 24px 28px;',
      '  margin-bottom: 20px;',
      '}',
      '.srv-update-head {',
      '  display: flex;',
      '  align-items: flex-start;',
      '  justify-content: space-between;',
      '  gap: 14px;',
      '  flex-wrap: wrap;',
      '  margin-bottom: 16px;',
      '}',
      '.srv-update-desc {',
      '  font-size: 12.5px;',
      '  color: var(--text-secondary);',
      '  margin: 4px 0 0;',
      '  line-height: 1.55;',
      '}',
      '.srv-update-source-row {',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 10px;',
      '  flex-wrap: wrap;',
      '  margin-bottom: 14px;',
      '}',
      '.srv-update-source-row .wb-input {',
      '  flex: 1;',
      '  min-width: 260px;',
      '}',
      '.srv-update-file-pills {',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 8px;',
      '  flex-wrap: wrap;',
      '  margin-bottom: 14px;',
      '}',
      '.srv-update-file-pill {',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 6px;',
      '  padding: 4px 10px;',
      '  border-radius: 6px;',
      '  font-size: 11.5px;',
      '  background: var(--bg-inset);',
      '  border: 1px solid var(--border-subtle);',
      '  color: var(--text-secondary);',
      '}',
      '.srv-step-row {',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 10px;',
      '  padding: 10px 14px;',
      '  border-radius: 8px;',
      '  background: var(--bg-inset);',
      '  border: 1px solid var(--border-subtle);',
      '  font-size: 12.5px;',
      '}',
      '.srv-step-label {',
      '  font-weight: 500;',
      '  color: var(--text-primary);',
      '}',
      '.srv-step-detail {',
      '  margin-left: auto;',
      '  font-size: 12px;',
      '  color: var(--text-muted);',
      '  font-family: var(--font-mono);',
      '}',
      '.srv-step-list {',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 8px;',
      '}',
      '.srv-bs-step {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 12px;',
      '  padding: 11px 14px;',
      '  border-radius: 8px;',
      '  background: var(--bg-inset, #080A0F);',
      '  border: 1px solid var(--border-subtle, rgba(255,255,255,0.06));',
      '  font-size: 12.5px;',
      '}',
      '/* Diagnostics Panel */',
      '.srv-diag-list {',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 12px;',
      '}',
      '.srv-diag-row {',
      '  padding: 14px 16px;',
      '  border-radius: 10px;',
      '  background: var(--bg-inset, #080A0F);',
      '  border: 1px solid var(--border-subtle, rgba(255,255,255,0.06));',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 7px;',
      '}',
      '.srv-diag-row.is-fail { border-color: var(--rose-border, rgba(244,63,94,0.3)); }',
      '.srv-diag-row.is-warn { border-color: var(--amber-border, rgba(245,158,11,0.28)); }',
      '.srv-diag-main {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 12px;',
      '}',
      '.srv-diag-left {',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 10px;',
      '  min-width: 0;',
      '}',
      '.srv-diag-title {',
      '  font-size: 13px;',
      '  font-weight: 500;',
      '  color: var(--text-primary, #F1F5F9);',
      '}',
      '.srv-diag-right {',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 10px;',
      '  flex-shrink: 0;',
      '  font-family: var(--font-mono, monospace);',
      '  font-size: 11.5px;',
      '  font-variant-numeric: tabular-nums;',
      '}',
      '.srv-diag-detail {',
      '  font-family: var(--font-mono, monospace);',
      '  font-size: 12px;',
      '  color: var(--text-secondary, #94A3B8);',
      '  padding-left: 28px;',
      '  word-break: break-word;',
      '}',
      '.srv-diag-tip {',
      '  margin-left: 28px;',
      '  padding: 8px 12px;',
      '  border-radius: 6px;',
      '  background: var(--amber-soft, rgba(245,158,11,0.09));',
      '  border-left: 2px solid var(--amber, #F59E0B);',
      '  font-size: 12px;',
      '  color: var(--text-secondary, #94A3B8);',
      '  line-height: 1.5;',
      '}',
      '.srv-diag-row.is-fail .srv-diag-tip {',
      '  background: var(--rose-soft, rgba(244,63,94,0.09));',
      '  border-left-color: var(--rose, #F43F5E);',
      '}',
      '/* Deployed MCPs Panel */',
      '.srv-mcp-list {',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 10px;',
      '}',
      '.srv-mcp-row {',
      '  padding: 14px 16px;',
      '  border-radius: 10px;',
      '  background: var(--bg-inset, #080A0F);',
      '  border: 1px solid var(--border-subtle, rgba(255,255,255,0.06));',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 12px;',
      '  transition: border-color 140ms ease, background 140ms ease;',
      '}',
      '.srv-mcp-row:hover {',
      '  border-color: var(--border-accent, rgba(34,211,238,0.32));',
      '  background: var(--bg-elevated, #1D2130);',
      '}',
      '.srv-mcp-info {',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 5px;',
      '  min-width: 0;',
      '  flex: 1;',
      '}',
      '.srv-mcp-top {',
      '  display: flex;',
      '  align-items: center;',
      '  flex-wrap: wrap;',
      '  gap: 8px;',
      '}',
      '.srv-mcp-name {',
      '  font-family: var(--font-mono, monospace);',
      '  font-size: 13px;',
      '  font-weight: 600;',
      '  color: var(--text-primary, #F1F5F9);',
      '}',
      '.srv-mcp-endpoint {',
      '  font-family: var(--font-mono, monospace);',
      '  font-size: 11.5px;',
      '  color: var(--text-muted, #64748B);',
      '  overflow: hidden;',
      '  text-overflow: ellipsis;',
      '  white-space: nowrap;',
      '}',
      '.srv-mcp-actions {',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 8px;',
      '  flex-shrink: 0;',
      '}',
      '.srv-add-quick-btn {',
      '  width: 100%;',
      '  justify-content: center;',
      '  border-style: dashed !important;',
      '}',
      '/* Modal Styles */',
      '.srv-modal-presets {',
      '  display: grid;',
      '  grid-template-columns: repeat(3, minmax(0, 1fr));',
      '  gap: 10px;',
      '  margin-bottom: 14px;',
      '}',
      '@media (max-width: 640px) {',
      '  .srv-modal-presets { grid-template-columns: 1fr; }',
      '}',
      '.srv-preset-card {',
      '  text-align: left;',
      '  padding: 12px;',
      '  border-radius: 8px;',
      '  background: var(--bg-inset, #080A0F);',
      '  border: 1px solid var(--border-default, rgba(255,255,255,0.08));',
      '  cursor: pointer;',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 6px;',
      '  color: inherit;',
      '  transition: border-color 140ms ease, background 140ms ease;',
      '}',
      '.srv-preset-card:hover { background: var(--bg-elevated, #1D2130); }',
      '.srv-preset-card.is-selected {',
      '  background: var(--bg-elevated, #1D2130);',
      '  border-color: var(--accent, #22D3EE);',
      '  box-shadow: 0 0 0 1px var(--accent-soft, rgba(34,211,238,0.28));',
      '}',
      '.srv-preset-title {',
      '  font-family: var(--font-display, Geist, sans-serif);',
      '  font-size: 12.5px;',
      '  font-weight: 600;',
      '  color: var(--text-primary, #F1F5F9);',
      '}',
      '.srv-preset-desc {',
      '  font-size: 11px;',
      '  line-height: 1.45;',
      '  color: var(--text-muted, #64748B);',
      '}',
      '.srv-modal-form {',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 12px;',
      '}',
      '.srv-modal-checks {',
      '  display: flex;',
      '  flex-wrap: wrap;',
      '  gap: 16px;',
      '  padding: 9px 12px;',
      '  border-radius: 8px;',
      '  background: var(--bg-inset, #080A0F);',
      '  border: 1px solid var(--border-subtle, rgba(255,255,255,0.06));',
      '  font-size: 12px;',
      '  color: var(--text-secondary, #94A3B8);',
      '}',
      '.srv-checkbox-label {',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 6px;',
      '  cursor: pointer;',
      '}',
      '.srv-modal-foot {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: flex-end;',
      '  gap: 8px;',
      '  margin-top: 6px;',
      '  padding-top: 12px;',
      '  border-top: 1px solid var(--border-subtle, rgba(255,255,255,0.06));',
      '}',
      '/* Responsive Breakpoints */',
      '@media (max-width: 980px) {',
      '  .srv-page { flex-direction: column; gap: 22px; }',
      '  .srv-master {',
      '    width: 100%;',
      '    flex: none;',
      '    position: static;',
      '    max-height: 300px;',
      '    padding-right: 0;',
      '    padding-bottom: 16px;',
      '    border-right: none;',
      '    border-bottom: 1px solid var(--border-default, rgba(255,255,255,0.07));',
      '  }',
      '  .srv-detail { width: 100%; max-width: 100%; }',
      '}',
      '@media (max-width: 640px) {',
      '  .srv-panel-card { padding: 20px; }',
      '  .srv-cols-2, .srv-cols-3, .srv-cols-2-1, .srv-cols-1-2 { grid-template-columns: 1fr; }',
      '}',
      '@keyframes srvSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }',
      '.srv-spin { display: inline-block; animation: srvSpin 0.9s linear infinite; }',
      '.srv-selfhost-banner {',
      '  margin-top: 14px;',
      '  padding: 14px 16px;',
      '  border-radius: 10px;',
      '  background: var(--emerald-soft, rgba(16, 185, 129, 0.08));',
      '  border: 1px solid var(--emerald-border, rgba(16, 185, 129, 0.28));',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 11px;',
      '}',
      '.srv-selfhost-top {',
      '  display: flex;',
      '  align-items: flex-start;',
      '  justify-content: space-between;',
      '  gap: 12px;',
      '  flex-wrap: wrap;',
      '}',
      '.srv-selfhost-title {',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 8px;',
      '  font-size: 13.5px;',
      '  font-weight: 600;',
      '  color: var(--emerald, #10B981);',
      '}',
      '.srv-selfhost-desc {',
      '  margin-top: 3px;',
      '  font-size: 12px;',
      '  color: var(--text-secondary, #94A3B8);',
      '  line-height: 1.5;',
      '}',
      '.srv-selfhost-kv-grid {',
      '  display: grid;',
      '  grid-template-columns: repeat(2, minmax(0, 1fr));',
      '  gap: 10px;',
      '}',
      '@media (max-width: 780px) {',
      '  .srv-selfhost-kv-grid { grid-template-columns: 1fr; }',
      '}',
      '.srv-selfhost-kv {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 8px;',
      '  padding: 8px 11px;',
      '  border-radius: 8px;',
      '  background: var(--bg-card, #11141D);',
      '  border: 1px solid var(--border-default, rgba(255,255,255,0.08));',
      '  min-width: 0;',
      '}',
      '.srv-selfhost-kv-main {',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 2px;',
      '  min-width: 0;',
      '}',
      '.srv-selfhost-kv-label {',
      '  font-size: 11px;',
      '  color: var(--text-muted, #64748B);',
      '}',
      '.srv-selfhost-kv-val {',
      '  font-size: 12px;',
      '  color: var(--text-primary, #F1F5F9);',
      '  overflow: hidden;',
      '  text-overflow: ellipsis;',
      '  white-space: nowrap;',
      '}'
    ].join('\n');
    document.head.appendChild(style);
  }

  // ---------------- Create Server Modal ----------------

  function openCreateServerModal(ctx, onCreated, initialPresetId) {
    var ui = ctx.ui;
    var store = ctx.store;
    var initialPreset = PRESET_TEMPLATES.find(function (p) { return p.id === initialPresetId; }) || PRESET_TEMPLATES[0];
    if (!ui || typeof ui.openModal !== 'function') {
      var existing = (store.getState().servers) || [];
      var fallback = initialPreset.defaults(existing, ui);
      var createdFallback = store.addServer(fallback);
      if (onCreated) onCreated(createdFallback, { scrollToBootstrap: true, autoTest: false });
      return;
    }

    var state = store.getState();
    var servers = state.servers || [];
    var selectedPresetId = initialPreset.id;
    var formModel = initialPreset.defaults(servers, ui);
    var autoTest = initialPreset.autoTest;
    var makeDefault = servers.length === 0;

    ui.openModal({
      title: '新增独立服务器节点',
      subtitle: '每个节点拥有独立的 SSH 凭据、统一网关端口与 Bearer Token 隔离配置',
      width: 660,
      render: function (bodyEl, close) {
        function renderModalContent() {
          var presetCardsHtml = PRESET_TEMPLATES.map(function (p) {
            var active = p.id === selectedPresetId ? ' is-selected' : '';
            var toneClass = 'wb-badge-' + p.badgeTone;
            return (
              '<button type="button" class="srv-preset-card' + active + '" data-preset="' + esc(p.id) + '">' +
                '<div class="wb-row" style="justify-content:space-between;align-items:center;gap:6px;">' +
                  '<span class="material-symbols-outlined" style="font-size:18px;color:var(--accent);">' + esc(p.icon) + '</span>' +
                  '<span class="wb-badge ' + toneClass + '">' + esc(p.badge) + '</span>' +
                '</div>' +
                '<div class="srv-preset-title">' + esc(p.title) + '</div>' +
                '<div class="srv-preset-desc">' + esc(p.summary) + '</div>' +
              '</button>'
            );
          }).join('');

          var localHint = selectedPresetId === 'local-agent'
            ? '<div class="srv-agent-callout" style="margin-bottom:12px;">' +
                '<span class="material-symbols-outlined">info</span>' +
                '<div>在本机终端运行 <code class="wb-mono">node agent/server.mjs --port 8443 --token mcpr_local_dev_token</code>，并在顶部切换为 <strong>Live Mode</strong> 即可一键直连实测真实部署与工具调用。</div>' +
              '</div>'
            : '';

          var curAuth = formModel.authType || 'agent';
          var authFieldsHtml = '';
          if (curAuth === 'password') {
            authFieldsHtml =
              '<div class="srv-field">' +
                '<label class="srv-label">SSH 登录密码</label>' +
                '<input class="wb-input wb-mono" type="password" name="sshPassword" autocomplete="new-password" placeholder="输入服务器 SSH 登录密码（仅本地保存，用于 SSH Bridge 连接）" value="' + esc(formModel.sshPassword || '') + '" />' +
              '</div>';
          } else if (curAuth === 'key') {
            authFieldsHtml =
              '<div class="srv-field">' +
                '<div class="srv-label-row">' +
                  '<label class="srv-label">SSH 私钥内容 (.pem / id_ed25519)</label>' +
                  '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost" id="srv-modal-pick-key">' +
                    '<span class="material-symbols-outlined" style="font-size:14px;">upload_file</span><span>从本机文件加载</span>' +
                  '</button>' +
                '</div>' +
                '<input type="file" id="srv-modal-key-file" style="display:none;" />' +
                '<textarea class="wb-textarea wb-mono" name="sshPrivateKey" rows="3" placeholder="粘贴私钥全文（或点击右上角从本机加载）">' + esc(formModel.sshPrivateKey || '') + '</textarea>' +
                '<input class="wb-input wb-mono" type="password" name="sshPassphrase" style="margin-top:8px;" placeholder="私钥密码短语 Passphrase（无加密则留空）" value="' + esc(formModel.sshPassphrase || '') + '" />' +
              '</div>';
          } else {
            authFieldsHtml =
              '<div class="srv-agent-callout" style="margin:0;">' +
                '<span class="material-symbols-outlined">key</span>' +
                '<div>将通过本机 <code class="wb-mono">ssh-bridge.mjs</code> 自动复用你电脑的 <code class="wb-mono">~/.ssh/config</code> 与 <code class="wb-mono">ssh-agent</code> 免密密钥；若该服务器需要密码或单独私钥，请切换上方标签。</div>' +
              '</div>';
          }

          bodyEl.innerHTML =
            '<div class="srv-modal-presets">' + presetCardsHtml + '</div>' +
            localHint +
            '<form id="srv-create-form" class="srv-modal-form" autocomplete="off">' +
              '<div class="srv-form-row srv-cols-2-1">' +
                '<div class="srv-field">' +
                  '<label class="srv-label">节点名称 *</label>' +
                  '<input class="wb-input wb-mono" name="name" required placeholder="例如：agent-remote" value="' + esc(formModel.name) + '" />' +
                '</div>' +
                '<div class="srv-field">' +
                  '<label class="srv-label">环境标签</label>' +
                  '<select class="wb-select" name="env">' +
                    ENV_OPTIONS.map(function (ev) {
                      return '<option value="' + ev + '"' + (formModel.env === ev ? ' selected' : '') + '>' + ev + '</option>';
                    }).join('') +
                  '</select>' +
                '</div>' +
              '</div>' +
              '<div class="srv-form-row srv-cols-3">' +
                '<div class="srv-field" style="grid-column:span 1;">' +
                  '<label class="srv-label">网关协议</label>' +
                  '<select class="wb-select wb-mono" name="gatewayProtocol">' +
                    '<option value="https"' + (formModel.gatewayProtocol === 'https' ? ' selected' : '') + '>https://</option>' +
                    '<option value="http"' + (formModel.gatewayProtocol === 'http' ? ' selected' : '') + '>http://</option>' +
                  '</select>' +
                '</div>' +
                '<div class="srv-field">' +
                  '<label class="srv-label">Host / IP / 域名 *</label>' +
                  '<input class="wb-input wb-mono" name="host" required placeholder="47.x.x.x 或 127.0.0.1" value="' + esc(formModel.host) + '" />' +
                '</div>' +
                '<div class="srv-field">' +
                  '<label class="srv-label">网关端口 *</label>' +
                  '<input class="wb-input wb-mono" name="gatewayPort" type="number" min="1" max="65535" required value="' + esc(formModel.gatewayPort) + '" />' +
                '</div>' +
              '</div>' +
              '<div class="srv-form-row srv-cols-2">' +
                '<div class="srv-field">' +
                  '<label class="srv-label">区域 / 机房</label>' +
                  '<input class="wb-input" name="region" placeholder="例如：cn-shanghai (阿里云)" value="' + esc(formModel.region) + '" />' +
                '</div>' +
                '<div class="srv-field">' +
                  '<label class="srv-label">SSH 用户名与端口</label>' +
                  '<div class="srv-input-group">' +
                    '<input class="wb-input wb-mono" name="sshUser" style="flex:1;" placeholder="root" value="' + esc(formModel.sshUser) + '" />' +
                    '<input class="wb-input wb-mono" name="sshPort" type="number" min="1" max="65535" style="width:82px;" value="' + esc(formModel.sshPort) + '" />' +
                  '</div>' +
                '</div>' +
              '</div>' +
              '<div class="srv-field">' +
                '<div class="srv-label-row">' +
                  '<label class="srv-label">SSH 认证方式（用于测试 SSH 连通性与一键推送 Agent）</label>' +
                '</div>' +
                '<div class="srv-segmented" style="margin-bottom:10px;height:38px;">' +
                  '<button type="button" class="srv-seg-btn' + (curAuth === 'agent' ? ' is-active' : '') + '" data-modal-auth="agent">本机 SSH 密钥 / Agent</button>' +
                  '<button type="button" class="srv-seg-btn' + (curAuth === 'password' ? ' is-active' : '') + '" data-modal-auth="password">SSH 密码</button>' +
                  '<button type="button" class="srv-seg-btn' + (curAuth === 'key' ? ' is-active' : '') + '" data-modal-auth="key">SSH 私钥</button>' +
                '</div>' +
                authFieldsHtml +
              '</div>' +
              '<div class="srv-field">' +
                '<label class="srv-label">节点备注</label>' +
                '<input class="wb-input" name="description" placeholder="说明该节点的用途、承载的 MCP 类别等" value="' + esc(formModel.description) + '" />' +
              '</div>' +
              '<div class="srv-field">' +
                '<div class="srv-label-row">' +
                  '<label class="srv-label">独立 Bearer Token *</label>' +
                  '<span class="srv-hint">用于管理 API (/api/*) 与 MCP 网关 (/mcp/*) 鉴权</span>' +
                '</div>' +
                '<div class="srv-input-group">' +
                  '<input class="wb-input wb-mono" name="token" style="flex:1;" required value="' + esc(formModel.token) + '" />' +
                  '<button type="button" class="wb-btn" id="srv-modal-gen-token">' +
                    '<span class="material-symbols-outlined" style="font-size:15px;">casino</span><span>随机生成</span>' +
                  '</button>' +
                '</div>' +
              '</div>' +
              '<div class="srv-modal-checks">' +
                '<label class="srv-checkbox-label">' +
                  '<input type="checkbox" name="autoTest"' + (autoTest ? ' checked' : '') + ' />' +
                  '<span>创建后立即执行连接诊断（含 SSH 连通性测试）</span>' +
                '</label>' +
                '<label class="srv-checkbox-label">' +
                  '<input type="checkbox" name="makeDefault"' + (makeDefault ? ' checked' : '') + ' />' +
                  '<span>设为默认部署目标</span>' +
                '</label>' +
              '</div>' +
              '<div id="srv-modal-err" style="display:none;color:var(--rose);font-size:12px;"></div>' +
              '<div class="srv-modal-foot">' +
                '<button type="button" class="wb-btn wb-btn-ghost" id="srv-modal-cancel">取消</button>' +
                '<button type="submit" class="wb-btn wb-btn-primary">' +
                  '<span class="material-symbols-outlined" style="font-size:16px;">add</span><span>创建独立服务器</span>' +
                '</button>' +
              '</div>' +
            '</form>';

          function syncModalDraftFromForm() {
            var f = bodyEl.querySelector('#srv-create-form');
            if (!f) return;
            formModel.name = f.elements.name.value;
            formModel.env = f.elements.env.value;
            formModel.gatewayProtocol = f.elements.gatewayProtocol.value;
            formModel.host = f.elements.host.value;
            formModel.gatewayPort = Number(f.elements.gatewayPort.value) || 8443;
            formModel.region = f.elements.region.value;
            formModel.sshUser = f.elements.sshUser.value;
            formModel.sshPort = Number(f.elements.sshPort.value) || 22;
            formModel.description = f.elements.description.value;
            formModel.token = f.elements.token.value;
            if (f.elements.sshPassword) formModel.sshPassword = f.elements.sshPassword.value;
            if (f.elements.sshPrivateKey) formModel.sshPrivateKey = f.elements.sshPrivateKey.value;
            if (f.elements.sshPassphrase) formModel.sshPassphrase = f.elements.sshPassphrase.value;
            if (f.elements.autoTest) autoTest = Boolean(f.elements.autoTest.checked);
            if (f.elements.makeDefault) makeDefault = Boolean(f.elements.makeDefault.checked);
          }

          bodyEl.querySelectorAll('[data-modal-auth]').forEach(function (btn) {
            btn.addEventListener('click', function () {
              syncModalDraftFromForm();
              formModel.authType = btn.getAttribute('data-modal-auth');
              renderModalContent();
            });
          });

          var pickKeyBtn = bodyEl.querySelector('#srv-modal-pick-key');
          var keyFileInput = bodyEl.querySelector('#srv-modal-key-file');
          if (pickKeyBtn && keyFileInput) {
            pickKeyBtn.addEventListener('click', function () { keyFileInput.click(); });
            keyFileInput.addEventListener('change', function () {
              var file = keyFileInput.files && keyFileInput.files[0];
              if (!file) return;
              var reader = new FileReader();
              reader.onload = function () {
                formModel.sshPrivateKey = String(reader.result || '');
                var ta = bodyEl.querySelector('textarea[name="sshPrivateKey"]');
                if (ta) ta.value = formModel.sshPrivateKey;
                safeToast(ui, '已读取本地私钥文件：' + file.name, 'success');
              };
              reader.readAsText(file);
            });
          }

          bodyEl.querySelectorAll('.srv-preset-card').forEach(function (btn) {
            btn.addEventListener('click', function () {
              var pid = btn.getAttribute('data-preset');
              var found = PRESET_TEMPLATES.find(function (p) { return p.id === pid; });
              if (!found) return;
              selectedPresetId = found.id;
              formModel = found.defaults((store.getState().servers) || [], ui);
              autoTest = found.autoTest;
              renderModalContent();
            });
          });

          var form = bodyEl.querySelector('#srv-create-form');
          var genBtn = bodyEl.querySelector('#srv-modal-gen-token');
          var cancelBtn = bodyEl.querySelector('#srv-modal-cancel');
          var errEl = bodyEl.querySelector('#srv-modal-err');

          if (genBtn) {
            genBtn.addEventListener('click', function () {
              var envVal = form.elements.env.value;
              var prefix = envVal === 'PROD' ? 'mcpr_live_' : (envVal === 'DEV' ? 'mcpr_dev_' : 'mcpr_stg_');
              form.elements.token.value = genToken(ui, prefix);
              formModel.token = form.elements.token.value;
            });
          }

          if (cancelBtn) {
            cancelBtn.addEventListener('click', function () { close(); });
          }

          form.addEventListener('submit', function (ev) {
            ev.preventDefault();
            var name = String(form.elements.name.value || '').trim();
            var host = String(form.elements.host.value || '').trim();
            var gwPort = Number(form.elements.gatewayPort.value);
            var sshPort = Number(form.elements.sshPort.value || 22);
            var token = String(form.elements.token.value || '').trim();

            if (!name) {
              errEl.textContent = '请填写节点名称。';
              errEl.style.display = 'block';
              form.elements.name.focus();
              return;
            }
            if (!isValidHost(host)) {
              errEl.textContent = '请填写有效的 Host IP 或域名（不含空格）。';
              errEl.style.display = 'block';
              form.elements.host.focus();
              return;
            }
            if (!isValidPort(gwPort) || !isValidPort(sshPort)) {
              errEl.textContent = '网关端口与 SSH 端口必须在 1–65535 之间。';
              errEl.style.display = 'block';
              return;
            }
            if (token.length < 6) {
              errEl.textContent = 'Bearer Token 长度至少 6 位字符。';
              errEl.style.display = 'block';
              form.elements.token.focus();
              return;
            }

            var wantDefault = Boolean(form.elements.makeDefault.checked);
            var wantAutoTest = Boolean(form.elements.autoTest.checked);
            var presetObj = PRESET_TEMPLATES.find(function (p) { return p.id === selectedPresetId; });

            var payload = Object.assign({}, formModel, {
              name: name,
              env: form.elements.env.value || 'PROD',
              gatewayProtocol: form.elements.gatewayProtocol.value || 'https',
              host: host,
              gatewayPort: gwPort,
              sshUser: String(form.elements.sshUser.value || 'root').trim() || 'root',
              sshPort: sshPort,
              authType: formModel.authType || 'agent',
              sshPassword: form.elements.sshPassword ? form.elements.sshPassword.value : (formModel.sshPassword || ''),
              sshPrivateKey: form.elements.sshPrivateKey ? form.elements.sshPrivateKey.value : (formModel.sshPrivateKey || ''),
              sshPassphrase: form.elements.sshPassphrase ? form.elements.sshPassphrase.value : (formModel.sshPassphrase || ''),
              region: String(form.elements.region.value || '').trim(),
              description: String(form.elements.description.value || '').trim(),
              token: token,
              isDefault: wantDefault
            });

            if (wantDefault) {
              var currentServers = (store.getState().servers) || [];
              currentServers.forEach(function (s) {
                if (s.isDefault) store.updateServer(s.id, { isDefault: false });
              });
            }

            var created = store.addServer(payload);
            if (wantDefault && created && created.id && typeof store.setActiveServer === 'function') {
              store.setActiveServer(created.id);
            }

            close();
            safeToast(ui, '已新增独立服务器「' + created.name + '」', 'success');
            if (onCreated) {
              onCreated(created, {
                autoTest: wantAutoTest,
                scrollToBootstrap: Boolean(presetObj && presetObj.scrollToBootstrap && !wantAutoTest)
              });
            }
          });
        }

        renderModalContent();
      }
    });
  }

  // ---------------- Main Page Controller ----------------

  function createController(container, ctx) {
    var store = ctx.store;
    var adapter = ctx.adapter;
    var ui = ctx.ui;
    var destroyed = false;
    var autoSaveTimer = null;

    var initialState = store.getState();
    var lastStoreActiveServerId = initialState.activeServerId || null;
    var rpInit = ctx.routeParams || {};

    function pickInitialTab(routeParams) {
      if (routeParams && routeParams.openBootstrap) return 'bootstrap';
      if (routeParams && routeParams.tab) {
        var matched = SUB_TABS.find(function (t) { return t.id === routeParams.tab; });
        if (matched) return matched.id;
      }
      return 'ssh';
    }

    var uiState = {
      selectedServerId: pickInitialServerId(initialState, rpInit),
      activeTab: pickInitialTab(rpInit),
      searchQuery: '',
      envFilter: 'ALL',
      drafts: {},                  // serverId -> { data, dirty }
      revealedSecrets: {},         // `${serverId}:${field}` -> boolean
      bastionExpanded: {},         // serverId -> boolean
      bootstrapMethodByServer: {}, // serverId -> 'systemd' | 'docker' | 'ssh-bridge'
      diagRunByServer: {},         // serverId -> { running, checks, rttMs, updatedAt, error }
      bootstrapRunByServer: {},    // serverId -> { running, steps, ok, error }
      updateStateByServer: {},     // serverId -> { checking, updating, sourceBase, checkResult, steps, error }
      batchHealth: { running: false, total: 0, completed: 0 },
      batchUpdate: { running: false, total: 0, completed: 0 },
      autoSave: false,
      lastAutoSavedText: '',
      renderedPanelKey: null
    };

    function pickInitialServerId(state, routeParams) {
      var list = (state && state.servers) || [];
      if (routeParams && routeParams.serverId) {
        if (list.some(function (s) { return s.id === routeParams.serverId; })) {
          return routeParams.serverId;
        }
      }
      if (state && state.activeServerId && list.some(function (s) { return s.id === state.activeServerId; })) {
        return state.activeServerId;
      }
      var def = list.find(function (s) { return s.isDefault; });
      if (def) return def.id;
      return list.length > 0 ? list[0].id : null;
    }

    function getServers() {
      return (store.getState().servers) || [];
    }

    function getMcps() {
      return (store.getState().mcps) || [];
    }

    function getSettings() {
      return (store.getState().settings) || {};
    }

    function getServerById(id) {
      return getServers().find(function (s) { return s.id === id; }) || null;
    }

    function ensureDraft(server) {
      if (!server) return null;
      var entry = uiState.drafts[server.id];
      if (!entry) {
        entry = {
          data: extractEditableData(server),
          dirty: false
        };
        uiState.drafts[server.id] = entry;
      }
      return entry;
    }

    function getEffectiveServer(server) {
      if (!server) return null;
      var entry = ensureDraft(server);
      return Object.assign({}, server, entry.data);
    }

    function isSecretRevealed(serverId, field) {
      var key = serverId + ':' + field;
      if (uiState.revealedSecrets[key] !== undefined) {
        return Boolean(uiState.revealedSecrets[key]);
      }
      var settings = getSettings();
      return settings.maskSecretsByDefault === false;
    }

    function toggleSecretReveal(serverId, field) {
      var key = serverId + ':' + field;
      uiState.revealedSecrets[key] = !isSecretRevealed(serverId, field);
    }

    function getBootstrapMethod(server) {
      if (!server) return 'systemd';
      if (uiState.bootstrapMethodByServer[server.id]) {
        return uiState.bootstrapMethodByServer[server.id];
      }
      var entry = ensureDraft(server);
      return (entry && entry.data.bootstrapMethod) || server.bootstrapMethod || 'systemd';
    }

    function getDiagnosticsChecks(server) {
      if (!server) return DEFAULT_DIAG_TEMPLATE.map(function (c) { return Object.assign({}, c); });
      var run = uiState.diagRunByServer[server.id];
      if (run && Array.isArray(run.checks) && run.checks.length > 0) {
        return run.checks;
      }
      if (Array.isArray(server.lastDiagnostics) && server.lastDiagnostics.length > 0) {
        return server.lastDiagnostics.map(normalizeDiagCheck);
      }
      return DEFAULT_DIAG_TEMPLATE.map(function (c) { return Object.assign({}, c); });
    }

    function getDiagnosticsDotTone(server) {
      var run = uiState.diagRunByServer[server.id];
      if (run && run.running) return 'cyan';
      var checks = getDiagnosticsChecks(server);
      if (checks.some(function (c) { return c.status === 'fail'; })) return 'rose';
      if (checks.some(function (c) { return c.status === 'warn'; })) return 'amber';
      if (checks.length > 0 && checks.every(function (c) { return c.status === 'pass'; })) return 'emerald';
      return 'muted';
    }

    function updateDraftField(serverId, field, value) {
      var server = getServerById(serverId);
      if (!server) return;
      var entry = ensureDraft(server);
      if (BOOLEAN_FIELDS[field]) {
        entry.data[field] = Boolean(value);
      } else if (NUMERIC_FIELDS[field]) {
        entry.data[field] = value === '' ? '' : Number(value);
      } else {
        entry.data[field] = value;
      }
      entry.dirty = isDraftDifferentFromServer(entry.data, server);

      // Lightweight in-place updates without destroying focused inputs
      renderDirtyBar();
      syncSaveHint();
      syncGatewayPreviewAndScript();
      syncLeftCardDirtyDot(serverId);

      if (field === 'name' || field === 'env' || field === 'region') {
        renderNodeHeader();
      }
      if (field === 'bastionEnabled' || field === 'bastionHost' || field === 'bastionPort' || field === 'bastionUser') {
        syncBastionPreview();
      }

      if (uiState.autoSave && entry.dirty) {
        clearTimeout(autoSaveTimer);
        autoSaveTimer = setTimeout(function () {
          if (!destroyed) {
            saveDraft(serverId, { silent: true });
          }
        }, 650);
      }
    }

    function saveDraft(serverId, opts) {
      var silent = opts && opts.silent;
      var server = getServerById(serverId);
      if (!server) return false;
      var entry = ensureDraft(server);
      var d = entry.data;

      var name = String(d.name || '').trim();
      if (!name) {
        if (!silent) safeToast(ui, '节点名称不能为空', 'error');
        return false;
      }
      if (!isValidPort(d.sshPort)) {
        if (!silent) safeToast(ui, 'SSH 端口必须是 1–65535 之间的整数', 'error');
        return false;
      }
      if (!isValidPort(d.gatewayPort)) {
        if (!silent) safeToast(ui, '网关端口必须是 1–65535 之间的整数', 'error');
        return false;
      }
      var timeoutMs = Number(d.connectTimeoutMs || 8000);
      if (isNaN(timeoutMs) || timeoutMs < 500 || timeoutMs > 120000) {
        if (!silent) safeToast(ui, '连接超时必须在 500–120000 ms 之间', 'error');
        return false;
      }
      if (d.bastionEnabled && !isValidPort(d.bastionPort)) {
        if (!silent) safeToast(ui, '跳板机端口必须是 1–65535 之间的整数', 'error');
        return false;
      }

      var patch = {
        name: name,
        env: d.env || 'PROD',
        region: String(d.region || '').trim(),
        description: String(d.description || '').trim(),
        host: String(d.host || '').trim(),
        sshPort: Number(d.sshPort),
        sshUser: String(d.sshUser || 'root').trim() || 'root',
        authType: d.authType || 'key',
        sshPrivateKey: String(d.sshPrivateKey || ''),
        sshPassword: String(d.sshPassword || ''),
        sshPassphrase: String(d.sshPassphrase || ''),
        bastionEnabled: Boolean(d.bastionEnabled),
        bastionHost: String(d.bastionHost || '').trim(),
        bastionPort: Number(d.bastionPort || 22),
        bastionUser: String(d.bastionUser || 'jump').trim() || 'jump',
        connectTimeoutMs: timeoutMs,
        gatewayProtocol: d.gatewayProtocol || 'https',
        gatewayPort: Number(d.gatewayPort),
        token: String(d.token || '').trim(),
        corsEnabled: Boolean(d.corsEnabled),
        customHeaders: String(d.customHeaders || '').trim(),
        deployRoot: String(d.deployRoot || '/opt/mcp-relay').trim() || '/opt/mcp-relay',
        processManager: d.processManager || 'systemd',
        nodePath: String(d.nodePath || '').trim(),
        pythonPath: String(d.pythonPath || '').trim(),
        uvPath: String(d.uvPath || '').trim(),
        globalEnv: String(d.globalEnv || ''),
        bootstrapMethod: d.bootstrapMethod || 'systemd'
      };

      var updated = store.updateServer(serverId, patch) || Object.assign({}, server, patch);
      entry.data = extractEditableData(updated);
      entry.dirty = false;

      if (silent) {
        uiState.lastAutoSavedText = '已自动保存 ' + formatClockNow();
      } else {
        uiState.lastAutoSavedText = '已保存 ' + formatClockNow();
        safeToast(ui, '服务器「' + updated.name + '」配置已保存', 'success');
      }

      renderEnvPills();
      renderLeftList();
      renderNodeHeader();
      renderDirtyBar();
      syncSaveHint();
      syncGatewayPreviewAndScript();
      if (uiState.activeTab === 'mcps') {
        renderActiveTabPanel(true);
      }
      return true;
    }

    function revertDraft(serverId) {
      var server = getServerById(serverId);
      if (!server) return;
      uiState.drafts[serverId] = {
        data: extractEditableData(server),
        dirty: false
      };
      uiState.bootstrapMethodByServer[serverId] = server.bootstrapMethod || 'systemd';
      uiState.renderedPanelKey = null;
      renderRightWorkspace();
      renderLeftList();
      safeToast(ui, '已还原为上次保存的配置', 'info');
    }

    // ---------------- Build Static Shell Skeleton Once ----------------

    container.innerHTML =
      '<div class="srv-page">' +
        '<aside class="srv-master" aria-label="独立服务器列表">' +
          '<div class="srv-master-head">' +
            '<div class="srv-search-wrap">' +
              '<span class="material-symbols-outlined">search</span>' +
              '<input id="srv-search-input" class="srv-search-input" type="text" placeholder="搜索节点名称、IP..." />' +
              '<button id="srv-search-clear" class="srv-search-clear" type="button" title="清空搜索" style="display:none;">' +
                '<span class="material-symbols-outlined" style="font-size:15px;">close</span>' +
              '</button>' +
            '</div>' +
            '<div id="srv-env-pills" class="srv-env-pills"></div>' +
          '</div>' +
          '<div id="srv-batch-bar" class="srv-batch-bar" style="display:none;"></div>' +
          '<div id="srv-list-body" class="srv-list-body"></div>' +
        '</aside>' +
        '<section class="srv-detail" aria-label="服务器配置工作区">' +
          '<div id="srv-detail-empty" style="display:none;"></div>' +
          '<div id="srv-detail-workspace" class="srv-workspace">' +
            '<div id="srv-node-header"></div>' +
            '<nav id="srv-subtabs" class="srv-subtabs" role="tablist" aria-label="服务器配置分区"></nav>' +
            '<div id="srv-tab-panel" role="tabpanel"></div>' +
            '<div id="srv-dirty-bar" class="srv-dirty-bar is-hidden"></div>' +
          '</div>' +
        '</section>' +
      '</div>';

    var els = {
      searchInput: container.querySelector('#srv-search-input'),
      searchClear: container.querySelector('#srv-search-clear'),
      envPills: container.querySelector('#srv-env-pills'),
      batchBar: container.querySelector('#srv-batch-bar'),
      listBody: container.querySelector('#srv-list-body'),
      detailEmpty: container.querySelector('#srv-detail-empty'),
      detailWorkspace: container.querySelector('#srv-detail-workspace'),
      nodeHeader: container.querySelector('#srv-node-header'),
      subtabs: container.querySelector('#srv-subtabs'),
      tabPanel: container.querySelector('#srv-tab-panel'),
      dirtyBar: container.querySelector('#srv-dirty-bar')
    };

    els.searchInput.addEventListener('input', function () {
      uiState.searchQuery = els.searchInput.value;
      els.searchClear.style.display = uiState.searchQuery ? 'inline-flex' : 'none';
      renderLeftList();
    });

    els.searchClear.addEventListener('click', function () {
      uiState.searchQuery = '';
      els.searchInput.value = '';
      els.searchClear.style.display = 'none';
      els.searchInput.focus();
      renderLeftList();
    });

    // Ctrl+S / Cmd+S shortcut to save current dirty draft
    function onKeyDown(e) {
      if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === 's') {
        if (!uiState.selectedServerId) return;
        var entry = uiState.drafts[uiState.selectedServerId];
        if (entry && entry.dirty) {
          e.preventDefault();
          saveDraft(uiState.selectedServerId);
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);

    // ---------------- Render Left Panel ----------------

    function renderEnvPills() {
      var servers = getServers();
      var hasCustom = servers.some(function (s) { return String(s.env || '').toUpperCase() === 'CUSTOM'; });
      var tabs = [
        { id: 'ALL', label: '全部' },
        { id: 'PROD', label: 'PROD' },
        { id: 'STAGING', label: 'STAGING' },
        { id: 'DEV', label: 'DEV' }
      ];
      if (hasCustom) tabs.push({ id: 'CUSTOM', label: 'CUSTOM' });

      els.envPills.innerHTML = tabs.map(function (t) {
        var active = uiState.envFilter === t.id ? ' is-active' : '';
        return '<button type="button" class="srv-env-pill' + active + '" data-env="' + t.id + '">' + esc(t.label) + '</button>';
      }).join('');

      els.envPills.querySelectorAll('.srv-env-pill').forEach(function (btn) {
        btn.addEventListener('click', function () {
          uiState.envFilter = btn.getAttribute('data-env');
          renderEnvPills();
          renderLeftList();
        });
      });
    }

    function renderBatchBar() {
      if (!uiState.batchHealth.running) {
        els.batchBar.style.display = 'none';
        return;
      }
      var pct = uiState.batchHealth.total > 0
        ? Math.round((uiState.batchHealth.completed / uiState.batchHealth.total) * 100)
        : 0;
      els.batchBar.style.display = 'flex';
      els.batchBar.innerHTML =
        '<div class="wb-row" style="justify-content:space-between;align-items:center;">' +
          '<span style="display:inline-flex;align-items:center;gap:6px;">' +
            '<span class="material-symbols-outlined srv-spin" style="font-size:14px;">progress_activity</span>' +
            '<span>全部检测中...</span>' +
          '</span>' +
          '<span class="wb-mono">' + uiState.batchHealth.completed + '/' + uiState.batchHealth.total + '</span>' +
        '</div>' +
        '<div class="wb-progress" style="height:3px;">' +
          '<div class="wb-progress-bar" style="width:' + pct + '%;"></div>' +
        '</div>';
    }

    function syncLeftCardDirtyDot(serverId) {
      var card = els.listBody.querySelector('.srv-item[data-server-id="' + serverId + '"]');
      if (!card) return;
      var dot = card.querySelector('.srv-dirty-dot');
      var dirty = Boolean(uiState.drafts[serverId] && uiState.drafts[serverId].dirty);
      if (dot) dot.style.display = dirty ? 'inline-block' : 'none';
    }

    function renderLeftList() {
      var servers = getServers();
      var mcps = getMcps();
      var q = String(uiState.searchQuery || '').trim().toLowerCase();
      var envFilter = uiState.envFilter;

      var mcpCountByServer = {};
      for (var i = 0; i < mcps.length; i++) {
        var sid = mcps[i].serverId;
        mcpCountByServer[sid] = (mcpCountByServer[sid] || 0) + 1;
      }

      var filtered = servers.filter(function (s) {
        if (envFilter !== 'ALL' && String(s.env || '').toUpperCase() !== envFilter) {
          return false;
        }
        if (!q) return true;
        var hay = [s.name, s.host, s.region, s.description, s.env, s.id, String(s.gatewayPort || '')].join(' ').toLowerCase();
        return hay.indexOf(q) !== -1;
      });

      if (servers.length === 0) {
        els.listBody.innerHTML =
          '<div class="wb-empty" style="padding:32px 14px;">' +
            '<span class="material-symbols-outlined" style="font-size:26px;color:var(--text-muted);">dns</span>' +
            '<div style="font-size:12.5px;color:var(--text-secondary);margin-top:8px;">尚未配置服务器</div>' +
            '<button type="button" class="wb-btn wb-btn-sm" id="srv-list-empty-add" style="margin-top:12px;">+ 新增服务器</button>' +
          '</div>';
        var addEmptyBtn = els.listBody.querySelector('#srv-list-empty-add');
        if (addEmptyBtn) addEmptyBtn.addEventListener('click', function () { handleOpenCreateModal(); });
        return;
      }

      if (filtered.length === 0) {
        els.listBody.innerHTML =
          '<div class="wb-empty" style="padding:28px 14px;">' +
            '<span class="material-symbols-outlined" style="font-size:22px;color:var(--text-muted);">filter_list_off</span>' +
            '<div style="font-size:12px;color:var(--text-secondary);margin:8px 0 12px;">未找到匹配的节点</div>' +
            '<button type="button" class="wb-btn wb-btn-sm" id="srv-reset-filters">重置筛选</button>' +
          '</div>';
        var resetBtn = els.listBody.querySelector('#srv-reset-filters');
        if (resetBtn) {
          resetBtn.addEventListener('click', function () {
            uiState.searchQuery = '';
            uiState.envFilter = 'ALL';
            els.searchInput.value = '';
            els.searchClear.style.display = 'none';
            renderEnvPills();
            renderLeftList();
          });
        }
        return;
      }

      els.listBody.innerHTML = filtered.map(function (s) {
        var selected = s.id === uiState.selectedServerId ? ' is-selected' : '';
        var st = getStatusMeta(s.agentState);
        var mcpCount = mcpCountByServer[s.id] || 0;
        var testing = Boolean(uiState.diagRunByServer[s.id] && uiState.diagRunByServer[s.id].running);
        var dotCls = testing ? 'is-cyan' : ('is-' + st.dot);
        var selfHosted = isSelfHostNode(s);
        var latText = testing
          ? '...'
          : (selfHosted && s.latencyMs == null
              ? '同源'
              : ((s.agentState === 'offline' || s.latencyMs == null) ? '--' : (s.latencyMs + 'ms')));
        var latClass = testing ? 'srv-lat-muted' : (selfHosted && s.latencyMs == null ? 'srv-lat-fast' : getLatencyClass(s.latencyMs, s.agentState));
        var dirty = Boolean(uiState.drafts[s.id] && uiState.drafts[s.id].dirty);
        var displayHost = selfHosted
          ? ((window.location && window.location.host) || s.host || '同源主控')
          : (s.host || '未填 Host');

        var line2Html = s.agentState === 'bare'
          ? '<span class="srv-item-bare-label">未初始化</span><span class="srv-sep">·</span><span>' + mcpCount + ' MCPs</span>'
          : '<span class="srv-item-host">' + esc(displayHost) + '</span><span class="srv-sep">·</span><span>' + mcpCount + ' MCPs</span>';

        var line2Title = displayHost + (selfHosted ? ' (同源主控)' : (':' + (s.gatewayPort || 8443))) + ' · ' + mcpCount + ' MCPs';

        return (
          '<button type="button" class="srv-item' + selected + '" data-server-id="' + esc(s.id) + '">' +
            '<div class="srv-item-line1">' +
              '<div class="srv-item-ident">' +
                '<span class="srv-status-dot ' + dotCls + '"></span>' +
                '<span class="srv-item-name" title="' + esc(s.name) + '">' + esc(s.name) + '</span>' +
                (s.isDefault ? '<span class="material-symbols-outlined is-filled srv-star" title="默认部署目标">star</span>' : '') +
                '<span class="srv-dirty-dot" title="有未保存更改" style="display:' + (dirty ? 'inline-block' : 'none') + ';"></span>' +
              '</div>' +
              '<span class="srv-item-latency ' + latClass + '">' + esc(latText) + '</span>' +
            '</div>' +
            '<div class="srv-item-line2" title="' + esc(line2Title) + '">' +
              line2Html +
            '</div>' +
          '</button>'
        );
      }).join('');

      els.listBody.querySelectorAll('.srv-item').forEach(function (card) {
        card.addEventListener('click', function () {
          var sid = card.getAttribute('data-server-id');
          if (sid && sid !== uiState.selectedServerId) {
            selectServer(sid);
          }
        });
      });
    }

    function selectServer(serverId) {
      if (!getServerById(serverId)) return;
      uiState.selectedServerId = serverId;
      uiState.renderedPanelKey = null;
      renderLeftList();
      renderRightWorkspace();
    }

    function setActiveTab(tabId, opts) {
      var valid = SUB_TABS.some(function (t) { return t.id === tabId; });
      if (!valid) return;
      var changed = uiState.activeTab !== tabId;
      uiState.activeTab = tabId;
      if (changed || (opts && opts.force)) {
        uiState.renderedPanelKey = null;
      }
      renderSubTabs();
      renderActiveTabPanel(Boolean(opts && opts.force));
      if (opts && opts.highlight) {
        var card = els.tabPanel.querySelector('.srv-panel-card');
        if (card) {
          card.classList.add('is-highlighted');
          setTimeout(function () {
            if (!destroyed && card) card.classList.remove('is-highlighted');
          }, 1400);
        }
      }
    }

    // ---------------- Render Right Panel: Header, Sub-Tabs, Single Active Panel ----------------

    function renderNodeHeader() {
      var server = getServerById(uiState.selectedServerId);
      if (!server) return;
      var eff = getEffectiveServer(server);
      var st = getStatusMeta(server.agentState);
      var diagRunning = Boolean(uiState.diagRunByServer[server.id] && uiState.diagRunByServer[server.id].running);

      var selfHosted = isSelfHostNode(server);
      var metaItems = [];
      if (eff.region) metaItems.push(eff.region);
      metaItems.push(server.agentVersion ? ('agent v' + server.agentVersion) : (selfHosted ? 'server v2.0.0' : 'agent 未安装'));
      if (server.diskFreeGb != null) metaItems.push(server.diskFreeGb + ' GB free');

      var selfHostBannerHtml = '';
      if (selfHosted) {
        var realGwUrl = getSelfHostGatewayOrigin() + '/mcp/<slug>';
        var realGwToken = getSelfHostGatewayToken(server);
        var bannerTokenRevealed = isSecretRevealed(server.id, 'selfhost_banner_token');
        var maskedGwToken = realGwToken
          ? (bannerTokenRevealed
              ? realGwToken
              : (realGwToken.length > 14 ? (realGwToken.slice(0, 10) + '••••••••••••••••' + realGwToken.slice(-4)) : '••••••••••••••••••••'))
          : '（登录后由 /api/gateway-info 自动注入）';

        selfHostBannerHtml =
          '<div class="srv-selfhost-banner" id="srv-selfhost-banner">' +
            '<div class="srv-selfhost-top">' +
              '<div>' +
                '<div class="srv-selfhost-title">' +
                  '<span class="material-symbols-outlined" style="font-size:18px;">verified</span>' +
                  '<span>当前节点为网页所在的主控服务端（同源直连 · 零配置已就绪）</span>' +
                '</div>' +
                '<div class="srv-selfhost-desc">' +
                  '本网页与管理 API、统一 MCP 网关运行在同一服务端同源端口，彻底免除跨域与证书冲突；新增第 2..N 台 Linux 服务器时将自动复用本主控内置 SSH 探测与装机。' +
                '</div>' +
              '</div>' +
              '<span class="wb-badge wb-badge-emerald wb-mono">SAME-ORIGIN HOST</span>' +
            '</div>' +
            '<div class="srv-selfhost-kv-grid">' +
              '<div class="srv-selfhost-kv">' +
                '<div class="srv-selfhost-kv-main">' +
                  '<span class="srv-selfhost-kv-label">MCP Gateway Base URL（外部客户端接入地址）</span>' +
                  '<code class="srv-selfhost-kv-val wb-mono" title="' + esc(realGwUrl) + '">' + esc(realGwUrl) + '</code>' +
                '</div>' +
                '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost" id="srv-selfhost-copy-url" title="复制 MCP Gateway Base URL">' +
                  '<span class="material-symbols-outlined" style="font-size:15px;">content_copy</span>' +
                '</button>' +
              '</div>' +
              '<div class="srv-selfhost-kv">' +
                '<div class="srv-selfhost-kv-main">' +
                  '<span class="srv-selfhost-kv-label">Gateway Bearer Token（客户端 mcp.json 永久网关令牌）</span>' +
                  '<code class="srv-selfhost-kv-val wb-mono">' + esc(maskedGwToken) + '</code>' +
                '</div>' +
                '<div class="wb-row" style="gap:4px;flex-shrink:0;">' +
                  '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost" id="srv-selfhost-toggle-tok" title="' + (bannerTokenRevealed ? '隐藏网关令牌' : '显示网关令牌') + '">' +
                    '<span class="material-symbols-outlined" style="font-size:15px;">' + (bannerTokenRevealed ? 'visibility_off' : 'visibility') + '</span>' +
                  '</button>' +
                  '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost" id="srv-selfhost-copy-tok" title="复制 Gateway Bearer Token">' +
                    '<span class="material-symbols-outlined" style="font-size:15px;">content_copy</span>' +
                  '</button>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</div>';
      }

      els.nodeHeader.innerHTML =
        '<div class="srv-node-header">' +
          '<div class="srv-node-row1">' +
            '<h1 class="srv-node-name">' + esc(eff.name || server.name) + '</h1>' +
            '<span class="wb-badge ' + st.badge + '">' + esc(st.label) + '</span>' +
            (selfHosted ? '<span class="wb-badge wb-badge-cyan wb-mono">主控服务端</span>' : '') +
            '<span class="srv-node-meta">' +
              metaItems.map(function (m) { return '<span>' + esc(m) + '</span>'; }).join('<span class="srv-sep">·</span>') +
            '</span>' +
          '</div>' +
          '<div class="srv-node-actions">' +
            '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost" id="srv-act-clone">' +
              '<span class="material-symbols-outlined">content_copy</span><span>克隆</span>' +
            '</button>' +
            (selfHosted
              ? '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost srv-act-delete" id="srv-act-delete" disabled title="当前节点为网页所在的主控服务端，不可删除" style="opacity:0.42;cursor:not-allowed;">' +
                  '<span class="material-symbols-outlined">delete</span><span>删除</span>' +
                '</button>'
              : '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost srv-act-delete" id="srv-act-delete">' +
                  '<span class="material-symbols-outlined">delete</span><span>删除</span>' +
                '</button>') +
            (server.isDefault
              ? '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost" disabled title="当前已是默认部署目标">' +
                  '<span class="material-symbols-outlined is-filled" style="color:var(--amber);">star</span><span>默认目标</span>' +
                '</button>'
              : '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost" id="srv-act-default">' +
                  '<span class="material-symbols-outlined">star_outline</span><span>设为默认</span>' +
                '</button>') +
            '<span class="srv-action-divider" aria-hidden="true"></span>' +
            '<button type="button" class="wb-btn wb-btn-sm srv-act-test" id="srv-act-test"' + (diagRunning ? ' disabled' : '') + '>' +
              '<span class="material-symbols-outlined' + (diagRunning ? ' srv-spin' : '') + '">' + (diagRunning ? 'progress_activity' : 'network_check') + '</span>' +
              '<span>' + (diagRunning ? '诊断中...' : '测试连接') + '</span>' +
            '</button>' +
            '<button type="button" class="wb-btn wb-btn-sm srv-act-bootstrap" id="srv-act-bootstrap">' +
              '<span class="material-symbols-outlined">rocket_launch</span>' +
              '<span>初始化 / 更新 Agent</span>' +
            '</button>' +
          '</div>' +
        '</div>' +
        selfHostBannerHtml;

      var copySelfUrlBtn = els.nodeHeader.querySelector('#srv-selfhost-copy-url');
      if (copySelfUrlBtn) {
        copySelfUrlBtn.addEventListener('click', function () {
          safeCopy(ui, getSelfHostGatewayOrigin() + '/mcp/<slug>', 'MCP Gateway Base URL 已复制');
        });
      }
      var toggleSelfTokBtn = els.nodeHeader.querySelector('#srv-selfhost-toggle-tok');
      if (toggleSelfTokBtn) {
        toggleSelfTokBtn.addEventListener('click', function () {
          toggleSecretReveal(server.id, 'selfhost_banner_token');
          renderNodeHeader();
        });
      }
      var copySelfTokBtn = els.nodeHeader.querySelector('#srv-selfhost-copy-tok');
      if (copySelfTokBtn) {
        copySelfTokBtn.addEventListener('click', function () {
          var tok = getSelfHostGatewayToken(server);
          if (!tok) {
            safeToast(ui, '当前未获取到服务端 Gateway Bearer Token', 'warning');
            return;
          }
          safeCopy(ui, tok, 'Gateway Bearer Token 已复制');
        });
      }

      var defBtn = els.nodeHeader.querySelector('#srv-act-default');
      if (defBtn) {
        defBtn.addEventListener('click', function () { setAsDefault(server.id); });
      }
      var cloneBtn = els.nodeHeader.querySelector('#srv-act-clone');
      if (cloneBtn) {
        cloneBtn.addEventListener('click', function () { cloneServer(server.id); });
      }
      var delBtn = els.nodeHeader.querySelector('#srv-act-delete');
      if (delBtn && !selfHosted) {
        delBtn.addEventListener('click', function () { deleteServer(server.id); });
      }
      var testBtn = els.nodeHeader.querySelector('#srv-act-test');
      if (testBtn) {
        testBtn.addEventListener('click', function () {
          setActiveTab('diagnostics');
          runDiagnostics(server.id);
        });
      }
      var bsBtn = els.nodeHeader.querySelector('#srv-act-bootstrap');
      if (bsBtn) {
        bsBtn.addEventListener('click', function () {
          openBootstrapTab();
        });
      }
    }

    function renderSubTabs() {
      var server = getServerById(uiState.selectedServerId);
      if (!server) return;
      var attachedCount = getMcps().filter(function (m) { return m.serverId === server.id; }).length;
      var diagTone = getDiagnosticsDotTone(server);

      els.subtabs.innerHTML = SUB_TABS.map(function (tab) {
        var active = tab.id === uiState.activeTab;
        var extra = '';
        if (tab.id === 'bootstrap' && server.agentState === 'bare') {
          extra = '<span class="srv-tab-dot is-amber" title="尚未初始化 Agent"></span>';
        } else if (tab.id === 'diagnostics') {
          extra = '<span class="srv-tab-dot is-' + diagTone + '"></span>';
        } else if (tab.id === 'mcps') {
          extra = '<span class="srv-tab-count">' + attachedCount + '</span>';
        }
        return (
          '<button type="button" role="tab" aria-selected="' + (active ? 'true' : 'false') + '" class="srv-subtab' + (active ? ' is-active' : '') + '" data-tab="' + tab.id + '">' +
            '<span>' + esc(tab.label) + '</span>' +
            extra +
          '</button>'
        );
      }).join('');

      els.subtabs.querySelectorAll('.srv-subtab').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var nextTab = btn.getAttribute('data-tab');
          if (nextTab && nextTab !== uiState.activeTab) {
            setActiveTab(nextTab);
          }
        });
      });
    }

    function renderDirtyBar() {
      var server = getServerById(uiState.selectedServerId);
      if (!server) {
        els.dirtyBar.classList.add('is-hidden');
        return;
      }
      var entry = ensureDraft(server);
      if (!entry.dirty) {
        els.dirtyBar.classList.add('is-hidden');
        return;
      }
      els.dirtyBar.classList.remove('is-hidden');
      els.dirtyBar.innerHTML =
        '<div class="srv-dirty-bar-msg">' +
          '<span class="srv-dirty-dot" style="width:8px;height:8px;"></span>' +
          '<span><strong>有未保存更改</strong></span>' +
          '<span class="srv-hint">草稿可随时点击「测试连接」验证</span>' +
        '</div>' +
        '<div class="wb-row" style="gap:10px;">' +
          '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost" id="srv-dirty-revert">还原</button>' +
          '<button type="button" class="wb-btn wb-btn-sm wb-btn-primary" id="srv-dirty-save">' +
            '<span class="material-symbols-outlined">save</span>' +
            '<span>保存配置</span>' +
            '<span class="srv-kbd-inline">Ctrl+S</span>' +
          '</button>' +
        '</div>';

      var revBtn = els.dirtyBar.querySelector('#srv-dirty-revert');
      var savBtn = els.dirtyBar.querySelector('#srv-dirty-save');
      if (revBtn) revBtn.addEventListener('click', function () { revertDraft(server.id); });
      if (savBtn) savBtn.addEventListener('click', function () { saveDraft(server.id); });
    }

    function syncSaveHint() {
      var hintEl = els.tabPanel.querySelector('#srv-save-hint');
      var server = getServerById(uiState.selectedServerId);
      if (!hintEl || !server) return;
      var entry = ensureDraft(server);
      if (entry.dirty) {
        hintEl.innerHTML = '<span style="color:var(--amber);">未保存</span>';
      } else if (uiState.lastAutoSavedText) {
        hintEl.innerHTML = '<span style="color:var(--emerald);">' + esc(uiState.lastAutoSavedText) + '</span>';
      } else {
        hintEl.textContent = '';
      }
    }

    function bindPanelFormBasics(server) {
      els.tabPanel.querySelectorAll('[data-field]').forEach(function (el) {
        var field = el.getAttribute('data-field');
        var evt = el.tagName === 'SELECT' ? 'change' : 'input';
        el.addEventListener(evt, function () {
          updateDraftField(server.id, field, el.value);
        });
      });

      var autoSaveChk = els.tabPanel.querySelector('#srv-autosave-chk');
      if (autoSaveChk) {
        autoSaveChk.addEventListener('change', function () {
          uiState.autoSave = Boolean(autoSaveChk.checked);
          if (uiState.autoSave) {
            var curEntry = uiState.drafts[server.id];
            if (curEntry && curEntry.dirty) {
              saveDraft(server.id, { silent: true });
            } else {
              safeToast(ui, '已开启自动保存模式', 'info');
            }
          }
        });
      }
    }

    // ---------------- Tab 1: 基础与 SSH ----------------

    function renderSshTab(server) {
      var entry = ensureDraft(server);
      var d = entry.data;
      var bastionOpen = uiState.bastionExpanded[server.id] !== undefined
        ? uiState.bastionExpanded[server.id]
        : Boolean(d.bastionEnabled);
      uiState.bastionExpanded[server.id] = bastionOpen;

      els.tabPanel.innerHTML =
        '<div class="srv-panel-card" id="srv-card-ssh">' +
          '<div class="srv-panel-head">' +
            '<h2 class="srv-panel-title">SSH 连接与身份认证</h2>' +
            '<div class="srv-panel-head-right">' +
              '<span id="srv-save-hint"></span>' +
              '<label class="srv-checkbox-label" title="开启后编辑 0.65 秒自动保存">' +
                '<input type="checkbox" id="srv-autosave-chk"' + (uiState.autoSave ? ' checked' : '') + ' />' +
                '<span>自动保存</span>' +
              '</label>' +
            '</div>' +
          '</div>' +

          '<div class="srv-form-row srv-cols-2-1">' +
            '<div class="srv-field">' +
              '<label class="srv-label">Host IP / 域名</label>' +
              '<input class="wb-input wb-mono" data-field="host" value="' + esc(d.host) + '" placeholder="103.214.88.12" />' +
            '</div>' +
            '<div class="srv-field">' +
              '<label class="srv-label">SSH Port</label>' +
              '<input class="wb-input wb-mono" data-field="sshPort" type="number" min="1" max="65535" value="' + esc(d.sshPort) + '" />' +
            '</div>' +
          '</div>' +

          '<div class="srv-form-row srv-cols-2">' +
            '<div class="srv-field">' +
              '<label class="srv-label">Username</label>' +
              '<input class="wb-input wb-mono" data-field="sshUser" value="' + esc(d.sshUser) + '" placeholder="root" />' +
            '</div>' +
            '<div class="srv-field">' +
              '<label class="srv-label">连接超时 (ms)</label>' +
              '<input class="wb-input wb-mono" data-field="connectTimeoutMs" type="number" min="500" max="120000" step="500" value="' + esc(d.connectTimeoutMs) + '" />' +
            '</div>' +
          '</div>' +

          '<div class="srv-field">' +
            '<label class="srv-label">Auth Mode</label>' +
            '<div class="srv-segmented" id="srv-auth-segmented">' +
              '<button type="button" class="srv-seg-btn' + (d.authType === 'key' ? ' is-active' : '') + '" data-auth="key">SSH Key</button>' +
              '<button type="button" class="srv-seg-btn' + (d.authType === 'password' ? ' is-active' : '') + '" data-auth="password">Password</button>' +
              '<button type="button" class="srv-seg-btn' + (d.authType === 'agent' ? ' is-active' : '') + '" data-auth="agent">Agent</button>' +
            '</div>' +
          '</div>' +

          '<div id="srv-auth-fields"></div>' +

          '<div class="srv-divider"></div>' +

          '<div class="srv-subsection-title">' +
            '<span class="material-symbols-outlined">badge</span>' +
            '<span>节点基础信息</span>' +
          '</div>' +

          '<div class="srv-form-row srv-cols-2-1">' +
            '<div class="srv-field">' +
              '<label class="srv-label">节点名称</label>' +
              '<input class="wb-input wb-mono" data-field="name" value="' + esc(d.name) + '" placeholder="prod-hk-01" />' +
            '</div>' +
            '<div class="srv-field">' +
              '<label class="srv-label">环境标签</label>' +
              '<select class="wb-select" data-field="env">' +
                ENV_OPTIONS.map(function (ev) {
                  return '<option value="' + ev + '"' + (d.env === ev ? ' selected' : '') + '>' + ev + '</option>';
                }).join('') +
              '</select>' +
            '</div>' +
          '</div>' +

          '<div class="srv-form-row srv-cols-2">' +
            '<div class="srv-field">' +
              '<label class="srv-label">区域 / 机房</label>' +
              '<input class="wb-input" data-field="region" value="' + esc(d.region) + '" placeholder="ap-east-1 (香港)" />' +
            '</div>' +
            '<div class="srv-field">' +
              '<label class="srv-label">节点说明</label>' +
              '<input class="wb-input" data-field="description" value="' + esc(d.description) + '" placeholder="承载核心检索与代码 MCP" />' +
            '</div>' +
          '</div>' +

          '<div class="srv-collapse" id="srv-bastion-box">' +
            '<button type="button" class="srv-collapse-trigger" id="srv-bastion-toggle">' +
              '<span style="display:inline-flex;align-items:center;gap:8px;">' +
                '<span class="material-symbols-outlined" style="font-size:16px;color:var(--accent);">route</span>' +
                '<span>跳板机 / Bastion Jump Host 配置</span>' +
                '<span class="wb-badge ' + (d.bastionEnabled ? 'wb-badge-cyan' : 'wb-badge-neutral') + '" id="srv-bastion-pill">' + (d.bastionEnabled ? '已启用' : '未启用') + '</span>' +
              '</span>' +
              '<span class="material-symbols-outlined" id="srv-bastion-chevron" style="font-size:18px;">' + (bastionOpen ? 'expand_less' : 'expand_more') + '</span>' +
            '</button>' +
            '<div class="srv-collapse-body' + (bastionOpen ? '' : ' is-closed') + '" id="srv-bastion-body">' +
              '<div class="srv-switch-row">' +
                '<div>' +
                  '<div style="font-size:12.5px;font-weight:500;color:var(--text-primary);">启用 ProxyJump 跳板机</div>' +
                  '<div class="srv-hint">通过中转堡垒机访问内网目标服务器</div>' +
                '</div>' +
                '<button type="button" class="srv-toggle' + (d.bastionEnabled ? ' is-on' : '') + '" id="srv-bastion-switch" aria-pressed="' + (d.bastionEnabled ? 'true' : 'false') + '"></button>' +
              '</div>' +
              '<div class="srv-form-row srv-cols-2-1">' +
                '<div class="srv-field">' +
                  '<label class="srv-label">Bastion Host</label>' +
                  '<input class="wb-input wb-mono" data-field="bastionHost" value="' + esc(d.bastionHost) + '" placeholder="jump.internal.example.com" />' +
                '</div>' +
                '<div class="srv-field">' +
                  '<label class="srv-label">Port</label>' +
                  '<input class="wb-input wb-mono" data-field="bastionPort" type="number" min="1" max="65535" value="' + esc(d.bastionPort) + '" />' +
                '</div>' +
              '</div>' +
              '<div class="srv-form-row srv-cols-2">' +
                '<div class="srv-field">' +
                  '<label class="srv-label">Bastion User</label>' +
                  '<input class="wb-input wb-mono" data-field="bastionUser" value="' + esc(d.bastionUser) + '" placeholder="jump" />' +
                '</div>' +
                '<div class="srv-field">' +
                  '<label class="srv-label">ProxyJump 预览</label>' +
                  '<div class="wb-mono" id="srv-bastion-preview" style="height:40px;display:flex;align-items:center;font-size:12px;color:var(--text-muted);padding:0 12px;border-radius:8px;background:var(--bg-card);border:1px solid var(--border-subtle);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"></div>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>';

      bindPanelFormBasics(server);

      els.tabPanel.querySelectorAll('#srv-auth-segmented .srv-seg-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var mode = btn.getAttribute('data-auth');
          els.tabPanel.querySelectorAll('#srv-auth-segmented .srv-seg-btn').forEach(function (b) {
            b.classList.toggle('is-active', b === btn);
          });
          updateDraftField(server.id, 'authType', mode);
          renderAuthFields();
        });
      });

      var bastionToggle = els.tabPanel.querySelector('#srv-bastion-toggle');
      var bastionBody = els.tabPanel.querySelector('#srv-bastion-body');
      var bastionChevron = els.tabPanel.querySelector('#srv-bastion-chevron');
      if (bastionToggle) {
        bastionToggle.addEventListener('click', function () {
          var next = !uiState.bastionExpanded[server.id];
          uiState.bastionExpanded[server.id] = next;
          bastionBody.classList.toggle('is-closed', !next);
          bastionChevron.textContent = next ? 'expand_less' : 'expand_more';
        });
      }

      var bastionSwitch = els.tabPanel.querySelector('#srv-bastion-switch');
      if (bastionSwitch) {
        bastionSwitch.addEventListener('click', function () {
          var cur = Boolean(ensureDraft(server).data.bastionEnabled);
          var next = !cur;
          bastionSwitch.classList.toggle('is-on', next);
          bastionSwitch.setAttribute('aria-pressed', next ? 'true' : 'false');
          var pill = els.tabPanel.querySelector('#srv-bastion-pill');
          if (pill) {
            pill.className = 'wb-badge ' + (next ? 'wb-badge-cyan' : 'wb-badge-neutral');
            pill.textContent = next ? '已启用' : '未启用';
          }
          updateDraftField(server.id, 'bastionEnabled', next);
        });
      }

      renderAuthFields();
      syncBastionPreview();
      syncSaveHint();
    }

    function renderAuthFields() {
      var authContainer = els.tabPanel.querySelector('#srv-auth-fields');
      var server = getServerById(uiState.selectedServerId);
      if (!authContainer || !server) return;
      var d = ensureDraft(server).data;

      if (d.authType === 'key') {
        var keyRevealed = isSecretRevealed(server.id, 'key');
        var passRevealed = isSecretRevealed(server.id, 'passphrase');
        var summary = summarizePrivateKey(d.sshPrivateKey);

        authContainer.innerHTML =
          '<div style="display:flex;flex-direction:column;gap:20px;">' +
            '<div class="srv-field">' +
              '<div class="srv-label-row">' +
                '<label class="srv-label">Private Key (.pem / ed25519 / RSA)</label>' +
                '<div class="wb-row" style="gap:8px;align-items:center;">' +
                  (summary.fingerprint ? '<span class="wb-mono" style="font-size:11.5px;color:var(--emerald);">' + esc(summary.fingerprint) + '</span>' : '') +
                  '<input type="file" id="srv-key-file-input" style="display:none;" accept=".pem,.key,.ppk,text/plain,*/*" />' +
                  '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost" id="srv-load-key-file" style="height:26px;padding:0 8px;font-size:11.5px;">' +
                    '<span class="material-symbols-outlined" style="font-size:14px;">upload_file</span><span>导入 .pem</span>' +
                  '</button>' +
                  '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost" id="srv-toggle-key-vis" style="height:26px;padding:0 8px;font-size:11.5px;">' +
                    '<span class="material-symbols-outlined" style="font-size:14px;">' + (keyRevealed ? 'visibility_off' : 'visibility') + '</span>' +
                    '<span>' + (keyRevealed ? '收起' : '编辑') + '</span>' +
                  '</button>' +
                '</div>' +
              '</div>' +
              (keyRevealed
                ? '<textarea class="wb-textarea wb-mono" id="srv-key-textarea" rows="4" placeholder="-----BEGIN OPENSSH PRIVATE KEY-----&#10;...&#10;-----END OPENSSH PRIVATE KEY-----">' + esc(d.sshPrivateKey) + '</textarea>'
                : '<div class="srv-key-masked-box" title="' + esc(summary.label) + '">' +
                    (summary.empty
                      ? '<span class="srv-key-empty-hint">未配置私钥 — 点击右侧「编辑」粘贴或导入 .pem 文件</span>'
                      : '<span class="srv-key-dots">••••••••••••••••••••••••••••••••••••••••</span>') +
                    '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost" id="srv-reveal-key-inline" style="height:26px;padding:0 8px;font-size:11.5px;flex-shrink:0;">' + (summary.empty ? '粘贴私钥' : '编辑私钥') + '</button>' +
                  '</div>') +
            '</div>' +
            '<div class="srv-field">' +
              '<label class="srv-label">私钥口令 Passphrase（可选）</label>' +
              '<div class="srv-secret-wrap">' +
                '<input class="wb-input wb-mono" id="srv-passphrase-input" type="' + (passRevealed ? 'text' : 'password') + '" value="' + esc(d.sshPassphrase) + '" placeholder="若私钥未加密可留空" />' +
                '<button type="button" class="srv-eye-btn" id="srv-toggle-passphrase" title="' + (passRevealed ? '隐藏口令' : '显示口令') + '">' +
                  '<span class="material-symbols-outlined" style="font-size:16px;">' + (passRevealed ? 'visibility_off' : 'visibility') + '</span>' +
                '</button>' +
              '</div>' +
            '</div>' +
          '</div>';

        var keyTextarea = authContainer.querySelector('#srv-key-textarea');
        if (keyTextarea) {
          keyTextarea.addEventListener('input', function () {
            updateDraftField(server.id, 'sshPrivateKey', keyTextarea.value);
          });
        }

        var toggleKeyBtn = authContainer.querySelector('#srv-toggle-key-vis');
        var inlineRevealBtn = authContainer.querySelector('#srv-reveal-key-inline');
        function flipKeyReveal() {
          toggleSecretReveal(server.id, 'key');
          renderAuthFields();
          if (isSecretRevealed(server.id, 'key')) {
            var ta = authContainer.querySelector('#srv-key-textarea');
            if (ta) ta.focus();
          }
        }
        if (toggleKeyBtn) toggleKeyBtn.addEventListener('click', flipKeyReveal);
        if (inlineRevealBtn) inlineRevealBtn.addEventListener('click', flipKeyReveal);

        var fileBtn = authContainer.querySelector('#srv-load-key-file');
        var fileInput = authContainer.querySelector('#srv-key-file-input');
        if (fileBtn && fileInput) {
          fileBtn.addEventListener('click', function () { fileInput.click(); });
          fileInput.addEventListener('change', function () {
            var file = fileInput.files && fileInput.files[0];
            if (!file) return;
            if (file.size > 131072) {
              safeToast(ui, '私钥文件过大（超过 128 KB），请确认选择了正确的 .pem / 私钥文件', 'warning');
              fileInput.value = '';
              return;
            }
            var reader = new FileReader();
            reader.onload = function () {
              var text = String(reader.result || '');
              updateDraftField(server.id, 'sshPrivateKey', text);
              renderAuthFields();
              safeToast(ui, '已载入私钥文件「' + file.name + '」', 'success');
            };
            reader.onerror = function () {
              safeToast(ui, '读取私钥文件失败', 'error');
            };
            reader.readAsText(file);
            fileInput.value = '';
          });
        }

        var passInput = authContainer.querySelector('#srv-passphrase-input');
        var passToggle = authContainer.querySelector('#srv-toggle-passphrase');
        if (passInput) {
          passInput.addEventListener('input', function () {
            updateDraftField(server.id, 'sshPassphrase', passInput.value);
          });
        }
        if (passToggle && passInput) {
          passToggle.addEventListener('click', function () {
            toggleSecretReveal(server.id, 'passphrase');
            var rev = isSecretRevealed(server.id, 'passphrase');
            passInput.type = rev ? 'text' : 'password';
            passToggle.querySelector('span').textContent = rev ? 'visibility_off' : 'visibility';
          });
        }
        return;
      }

      if (d.authType === 'password') {
        var pwdRevealed = isSecretRevealed(server.id, 'password');
        authContainer.innerHTML =
          '<div class="srv-field">' +
            '<div class="srv-label-row">' +
              '<label class="srv-label">SSH 登录密码</label>' +
              '<span class="srv-hint">生产节点建议优先使用 SSH Key</span>' +
            '</div>' +
            '<div class="srv-secret-wrap">' +
              '<input class="wb-input wb-mono" id="srv-password-input" type="' + (pwdRevealed ? 'text' : 'password') + '" value="' + esc(d.sshPassword) + '" placeholder="输入远端 SSH 密码" />' +
              '<button type="button" class="srv-eye-btn" id="srv-toggle-password" title="' + (pwdRevealed ? '隐藏密码' : '显示密码') + '">' +
                '<span class="material-symbols-outlined" style="font-size:16px;">' + (pwdRevealed ? 'visibility_off' : 'visibility') + '</span>' +
              '</button>' +
            '</div>' +
          '</div>';

        var pwdInput = authContainer.querySelector('#srv-password-input');
        var pwdToggle = authContainer.querySelector('#srv-toggle-password');
        if (pwdInput) {
          pwdInput.addEventListener('input', function () {
            updateDraftField(server.id, 'sshPassword', pwdInput.value);
          });
        }
        if (pwdToggle && pwdInput) {
          pwdToggle.addEventListener('click', function () {
            toggleSecretReveal(server.id, 'password');
            var rev = isSecretRevealed(server.id, 'password');
            pwdInput.type = rev ? 'text' : 'password';
            pwdToggle.querySelector('span').textContent = rev ? 'visibility_off' : 'visibility';
          });
        }
        return;
      }

      var bridgeUrl = getSettings().sshBridgeUrl || 'http://127.0.0.1:17320';
      authContainer.innerHTML =
        '<div class="srv-agent-callout">' +
          '<span class="material-symbols-outlined">verified_user</span>' +
          '<div>' +
            '<div style="color:var(--text-primary);font-weight:500;margin-bottom:3px;">SSH Agent Forwarding 模式（零密钥落盘）</div>' +
            '<div>自动复用本机 <code class="wb-mono">SSH_AUTH_SOCK</code> / Pageant 密钥代理（或通过本地 SSH Bridge <code class="wb-mono">' + esc(bridgeUrl) + '</code> 转发认证），不在浏览器存储私钥。</div>' +
          '</div>' +
        '</div>';
    }

    function syncBastionPreview() {
      var preview = els.tabPanel.querySelector('#srv-bastion-preview');
      var server = getServerById(uiState.selectedServerId);
      if (!preview || !server) return;
      var d = ensureDraft(server).data;
      if (!d.bastionEnabled) {
        preview.textContent = '直连模式（未启用跳板机）';
        return;
      }
      var bUser = d.bastionUser || 'jump';
      var bHost = d.bastionHost || '<bastion-host>';
      var bPort = d.bastionPort || 22;
      preview.textContent = 'ssh -J ' + bUser + '@' + bHost + ':' + bPort;
    }

    // ---------------- Tab 2: 网关与令牌 ----------------

    function renderGatewayTab(server) {
      var entry = ensureDraft(server);
      var d = entry.data;
      var eff = getEffectiveServer(server);
      var selfHosted = isSelfHostNode(server);
      var effectiveTokenVal = selfHosted ? (getSelfHostGatewayToken(server) || d.token) : d.token;
      var tokenRevealed = isSecretRevealed(server.id, 'token');

      els.tabPanel.innerHTML =
        '<div class="srv-panel-card" id="srv-card-gateway">' +
          '<div class="srv-panel-head">' +
            '<h2 class="srv-panel-title">MCP 统一网关与令牌</h2>' +
            '<div class="srv-panel-head-right">' +
              '<span id="srv-save-hint"></span>' +
              '<label class="srv-checkbox-label" title="开启后编辑 0.65 秒自动保存">' +
                '<input type="checkbox" id="srv-autosave-chk"' + (uiState.autoSave ? ' checked' : '') + ' />' +
                '<span>自动保存</span>' +
              '</label>' +
              '<span class="wb-badge wb-badge-emerald wb-mono" id="srv-gw-proto-badge">' + esc(String(d.gatewayProtocol || 'https').toUpperCase()) + ' / SSE</span>' +
            '</div>' +
          '</div>' +

          '<div class="srv-form-row srv-cols-2">' +
            '<div class="srv-field">' +
              '<label class="srv-label">网关协议 (Protocol)</label>' +
              '<div class="srv-segmented" id="srv-proto-segmented">' +
                '<button type="button" class="srv-seg-btn' + (d.gatewayProtocol === 'https' ? ' is-active' : '') + '" data-proto="https">HTTPS (域名TLS)</button>' +
                '<button type="button" class="srv-seg-btn' + (d.gatewayProtocol === 'http' ? ' is-active' : '') + '" data-proto="http">HTTP (IP直连/内网)</button>' +
              '</div>' +
            '</div>' +
            '<div class="srv-field">' +
              '<label class="srv-label">统一网关端口 (Gateway Port)</label>' +
              '<input class="wb-input wb-mono" data-field="gatewayPort" type="number" min="1" max="65535" value="' + esc(d.gatewayPort) + '" placeholder="8443" />' +
            '</div>' +
          '</div>' +

          '<div class="srv-field">' +
            '<div class="srv-label-row">' +
              '<label class="srv-label">统一网关 Base URL 实时预览</label>' +
              '<span class="srv-hint wb-mono">MCP 路径: /mcp/&lt;slug&gt;</span>' +
            '</div>' +
            '<div class="srv-url-preview">' +
              '<span class="srv-url-preview-text" id="srv-gateway-preview">' + esc(selfHosted ? (getSelfHostGatewayOrigin() + '/mcp/<slug>') : getGatewayBaseUrl(adapter, eff)) + '</span>' +
              '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost" id="srv-copy-baseurl" title="复制 Base URL">' +
                '<span class="material-symbols-outlined" style="font-size:15px;">content_copy</span>' +
              '</button>' +
            '</div>' +
          '</div>' +

          '<div class="srv-field">' +
            '<div class="srv-label-row">' +
              '<label class="srv-label">Bearer Token</label>' +
              '<span class="srv-hint wb-mono">' + (selfHosted ? '由服务端 /api/gateway-info 托管 (Authorization: Bearer <token>)' : 'Authorization: Bearer &lt;token&gt;') + '</span>' +
            '</div>' +
            '<div class="srv-input-group">' +
              '<div class="srv-secret-wrap">' +
                '<input class="wb-input wb-mono" id="srv-token-input" data-field="token" type="' + (tokenRevealed ? 'text' : 'password') + '" value="' + esc(effectiveTokenVal) + '"' + (selfHosted ? ' readonly title="主控服务端 Gateway Bearer Token 由服务端环境配置托管"' : '') + ' placeholder="mcpr_live_..." />' +
                '<button type="button" class="srv-eye-btn" id="srv-toggle-token" title="' + (tokenRevealed ? '隐藏 Token' : '显示 Token') + '">' +
                  '<span class="material-symbols-outlined" style="font-size:16px;">' + (tokenRevealed ? 'visibility_off' : 'visibility') + '</span>' +
                '</button>' +
              '</div>' +
              (selfHosted
                ? ''
                : '<button type="button" class="wb-btn" id="srv-gen-token" title="随机生成高强度 Token">' +
                    '<span class="material-symbols-outlined" style="font-size:15px;">casino</span><span>随机生成</span>' +
                  '</button>') +
              '<button type="button" class="wb-btn" id="srv-copy-token" title="复制 Token">' +
                '<span class="material-symbols-outlined" style="font-size:15px;">content_copy</span><span>复制</span>' +
              '</button>' +
            '</div>' +
          '</div>' +

          '<div class="srv-switch-row">' +
            '<div>' +
              '<div style="font-size:13px;font-weight:500;color:var(--text-primary);">CORS 跨域直连开关</div>' +
              '<div class="srv-hint">开启后，本 HTML 控制台页面可直接与该远端网关通信（Access-Control-Allow-Origin）</div>' +
            '</div>' +
            '<button type="button" class="srv-toggle' + (d.corsEnabled ? ' is-on' : '') + '" id="srv-cors-switch" aria-pressed="' + (d.corsEnabled ? 'true' : 'false') + '"></button>' +
          '</div>' +

          '<div class="srv-field">' +
            '<div class="srv-label-row">' +
              '<label class="srv-label">自定义请求头 (Custom Headers)</label>' +
              '<span class="srv-hint wb-mono">每行一条 Header: Value</span>' +
            '</div>' +
            '<textarea class="wb-textarea wb-mono" rows="2" style="min-height:64px;" data-field="customHeaders" placeholder="X-Relay-Cluster: prod-apac&#10;X-Region: ap-east-1">' + esc(d.customHeaders) + '</textarea>' +
          '</div>' +

          '<div class="srv-divider"></div>' +

          '<div class="srv-subsection-title">' +
            '<span class="material-symbols-outlined">deployed_code</span>' +
            '<span>远端部署环境 (Remote Deploy Environment)</span>' +
          '</div>' +

          '<div class="srv-form-row srv-cols-2">' +
            '<div class="srv-field">' +
              '<label class="srv-label">部署根目录 (deployRoot)</label>' +
              '<input class="wb-input wb-mono" data-field="deployRoot" value="' + esc(d.deployRoot) + '" placeholder="/opt/mcp-relay" />' +
            '</div>' +
            '<div class="srv-field">' +
              '<label class="srv-label">进程托管方式 (processManager)</label>' +
              '<select class="wb-select" data-field="processManager">' +
                PROCESS_MANAGERS.map(function (pm) {
                  return '<option value="' + pm.value + '"' + (d.processManager === pm.value ? ' selected' : '') + '>' + esc(pm.label) + '</option>';
                }).join('') +
              '</select>' +
            '</div>' +
          '</div>' +

          '<div class="srv-form-row srv-cols-3">' +
            '<div class="srv-field">' +
              '<label class="srv-label">Node 路径</label>' +
              '<input class="wb-input wb-mono" data-field="nodePath" value="' + esc(d.nodePath) + '" placeholder="/usr/local/bin/node" />' +
            '</div>' +
            '<div class="srv-field">' +
              '<label class="srv-label">Python 路径</label>' +
              '<input class="wb-input wb-mono" data-field="pythonPath" value="' + esc(d.pythonPath) + '" placeholder="/usr/bin/python3" />' +
            '</div>' +
            '<div class="srv-field">' +
              '<label class="srv-label">uv 路径</label>' +
              '<input class="wb-input wb-mono" data-field="uvPath" value="' + esc(d.uvPath) + '" placeholder="/root/.local/bin/uv" />' +
            '</div>' +
          '</div>' +

          '<div class="srv-field">' +
            '<div class="srv-label-row">' +
              '<label class="srv-label">节点级全局环境变量 (Global Env)</label>' +
              '<span class="srv-hint wb-mono">每行一条 KEY=VALUE，自动注入该节点所有 MCP</span>' +
            '</div>' +
            '<textarea class="wb-textarea wb-mono" rows="3" data-field="globalEnv" placeholder="NODE_ENV=production&#10;LOG_LEVEL=info">' + esc(d.globalEnv) + '</textarea>' +
          '</div>' +
        '</div>';

      bindPanelFormBasics(server);

      els.tabPanel.querySelectorAll('#srv-proto-segmented .srv-seg-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var proto = btn.getAttribute('data-proto');
          els.tabPanel.querySelectorAll('#srv-proto-segmented .srv-seg-btn').forEach(function (b) {
            b.classList.toggle('is-active', b === btn);
          });
          var badge = els.tabPanel.querySelector('#srv-gw-proto-badge');
          if (badge) badge.textContent = proto.toUpperCase() + ' / SSE';
          updateDraftField(server.id, 'gatewayProtocol', proto);
        });
      });

      var copyBaseBtn = els.tabPanel.querySelector('#srv-copy-baseurl');
      if (copyBaseBtn) {
        copyBaseBtn.addEventListener('click', function () {
          var currentSrv = getServerById(server.id);
          if (isSelfHostNode(currentSrv)) {
            safeCopy(ui, getSelfHostGatewayOrigin() + '/mcp/<slug>', 'MCP Gateway Base URL 已复制');
            return;
          }
          var currentEff = getEffectiveServer(currentSrv);
          safeCopy(ui, getGatewayBaseUrl(adapter, currentEff), '网关 Base URL 已复制');
        });
      }

      var toggleTokenBtn = els.tabPanel.querySelector('#srv-toggle-token');
      var tokenInput = els.tabPanel.querySelector('#srv-token-input');
      if (toggleTokenBtn && tokenInput) {
        toggleTokenBtn.addEventListener('click', function () {
          toggleSecretReveal(server.id, 'token');
          var rev = isSecretRevealed(server.id, 'token');
          tokenInput.type = rev ? 'text' : 'password';
          toggleTokenBtn.title = rev ? '隐藏 Token' : '显示 Token';
          toggleTokenBtn.querySelector('span').textContent = rev ? 'visibility_off' : 'visibility';
        });
      }

      var genTokenBtn = els.tabPanel.querySelector('#srv-gen-token');
      if (genTokenBtn && tokenInput) {
        genTokenBtn.addEventListener('click', function () {
          var curData = ensureDraft(getServerById(server.id)).data;
          var prefix = curData.env === 'PROD' ? 'mcpr_live_' : (curData.env === 'DEV' ? 'mcpr_dev_' : 'mcpr_stg_');
          var fresh = genToken(ui, prefix);
          tokenInput.value = fresh;
          updateDraftField(server.id, 'token', fresh);
          safeToast(ui, '已生成新的随机 Bearer Token（记得保存并同步到远端）', 'success');
        });
      }

      var copyTokenBtn = els.tabPanel.querySelector('#srv-copy-token');
      if (copyTokenBtn && tokenInput) {
        copyTokenBtn.addEventListener('click', function () {
          if (!tokenInput.value) {
            safeToast(ui, 'Token 为空，请先输入或随机生成', 'warning');
            return;
          }
          safeCopy(ui, tokenInput.value, 'Bearer Token 已复制');
        });
      }

      var corsSwitch = els.tabPanel.querySelector('#srv-cors-switch');
      if (corsSwitch) {
        corsSwitch.addEventListener('click', function () {
          var cur = Boolean(ensureDraft(getServerById(server.id)).data.corsEnabled);
          var next = !cur;
          corsSwitch.classList.toggle('is-on', next);
          corsSwitch.setAttribute('aria-pressed', next ? 'true' : 'false');
          updateDraftField(server.id, 'corsEnabled', next);
        });
      }

      syncSaveHint();
    }

    function syncGatewayPreviewAndScript() {
      var server = getServerById(uiState.selectedServerId);
      if (!server) return;
      var eff = getEffectiveServer(server);
      var gwPreview = els.tabPanel.querySelector('#srv-gateway-preview');
      if (gwPreview) {
        gwPreview.textContent = isSelfHostNode(server) ? (getSelfHostGatewayOrigin() + '/mcp/<slug>') : getGatewayBaseUrl(adapter, eff);
      }
      var codeEl = els.tabPanel.querySelector('#srv-bootstrap-code');
      if (codeEl) {
        codeEl.textContent = getBootstrapScript(adapter, eff, getBootstrapMethod(server));
      }
    }

    // ---------------- Tab 3: 节点初始化 Bootstrap ----------------

    function renderBootstrapRuntimePills(server) {
      var rt = (server && server.runtimes) || {};
      var nodeVer = rt.node;
      var pyVer = rt.python3 || rt.python;
      var uvVer = rt.uv;
      var dockerVer = rt.docker;
      var bridgeOk = rt.bridge === 'ready' || rt.bridge === true || server.agentState === 'ready';

      var pills = [
        { label: nodeVer ? ('Node ' + nodeVer) : 'Node 未检测', cls: nodeVer ? 'is-ok' : '' },
        { label: pyVer ? ('Python ' + pyVer) : 'Python 未检测', cls: pyVer ? 'is-ok' : '' },
        { label: uvVer ? ('uv ' + uvVer) : 'uv 未检测', cls: uvVer ? 'is-ok' : '' },
        { label: dockerVer ? ('Docker ' + dockerVer) : 'Docker 未检测', cls: dockerVer ? 'is-ok' : '' },
        { label: bridgeOk ? 'stdio-bridge ready' : 'stdio-bridge 待初始化', cls: bridgeOk ? 'is-bridge' : '' }
      ];

      return pills.map(function (p) {
        return '<span class="srv-rt-pill ' + p.cls + '">' + esc(p.label) + '</span>';
      }).join('');
    }

    function renderBootstrapProgressHtml(serverId) {
      var run = uiState.bootstrapRunByServer[serverId];
      if (!run || (!run.running && (!run.steps || run.steps.length === 0) && !run.error)) {
        return '';
      }
      var stepsHtml = (run.steps || []).map(function (step) {
        var icon = 'radio_button_unchecked';
        var color = 'var(--text-muted)';
        var spin = '';
        if (step.status === 'running') {
          icon = 'progress_activity';
          color = 'var(--accent)';
          spin = ' srv-spin';
        } else if (step.status === 'done') {
          icon = 'check_circle';
          color = 'var(--emerald)';
        } else if (step.status === 'error') {
          icon = 'error';
          color = 'var(--rose)';
        }
        return (
          '<div class="srv-bs-step">' +
            '<div style="display:flex;align-items:center;gap:8px;min-width:0;">' +
              '<span class="material-symbols-outlined' + spin + '" style="font-size:16px;color:' + color + ';">' + icon + '</span>' +
              '<span style="color:var(--text-primary);font-weight:500;">' + esc(step.label) + '</span>' +
              (step.detail ? '<span class="wb-mono" style="font-size:11.5px;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(step.detail) + '</span>' : '') +
            '</div>' +
            (step.durationMs != null ? '<span class="wb-mono" style="font-size:11.5px;color:var(--text-secondary);">' + esc(step.durationMs) + 'ms</span>' : '') +
          '</div>'
        );
      }).join('');

      var errHtml = run.error
        ? '<div class="srv-diag-tip" style="margin-left:0;background:var(--rose-soft);border-left-color:var(--rose);">' + esc(run.error) + '</div>'
        : '';

      return '<div class="srv-step-list">' + stepsHtml + errHtml + '</div>';
    }

    function getUpdateState(serverId) {
      if (!uiState.updateStateByServer[serverId]) {
        uiState.updateStateByServer[serverId] = {
          checking: false,
          updating: false,
          sourceBase: (adapter && adapter.DEFAULT_UPDATE_SOURCE_BASE) || 'https://raw.githubusercontent.com/pytorchzero/mcp-relay-workbench/main/agent',
          checkResult: null,
          steps: [],
          error: null
        };
      }
      return uiState.updateStateByServer[serverId];
    }

    function renderSelfUpdateCardHtml(server) {
      var u = getUpdateState(server.id);
      var isReady = server.agentState === 'ready';
      var curVer = server.agentVersion || (isReady ? '1.2.0' : '未安装');
      var statusBadge = '<span class="wb-badge wb-badge-neutral">v' + esc(curVer) + '</span>';
      if (!isReady) {
        statusBadge = '<span class="wb-badge wb-badge-amber">需先完成首次初始化</span>';
      } else if (u.checking) {
        statusBadge = '<span class="wb-badge wb-badge-cyan"><span class="material-symbols-outlined srv-spin" style="font-size:12px;">progress_activity</span>正在比对 GitHub 源码...</span>';
      } else if (u.updating) {
        statusBadge = '<span class="wb-badge wb-badge-cyan"><span class="material-symbols-outlined srv-spin" style="font-size:12px;">progress_activity</span>正在拉取更新并重启...</span>';
      } else if (u.checkResult) {
        statusBadge = u.checkResult.hasUpdate
          ? '<span class="wb-badge wb-badge-amber">发现新版本 v' + esc(u.checkResult.remoteVersion) + '</span>'
          : '<span class="wb-badge wb-badge-emerald">已是最新 v' + esc(u.checkResult.currentVersion) + '</span>';
      }

      var filesHtml = '';
      if (u.checkResult && Array.isArray(u.checkResult.files) && u.checkResult.files.length) {
        filesHtml =
          '<div class="srv-update-file-pills">' +
            u.checkResult.files.map(function (f) {
              var dotCls = f.changed ? 'wb-dot-amber' : 'wb-dot-emerald';
              var hashStr = f.changed
                ? ((f.localHash || 'none') + ' → ' + (f.remoteHash || '?'))
                : (f.remoteHash || 'match');
              return (
                '<span class="srv-update-file-pill wb-mono">' +
                  '<span class="wb-dot ' + dotCls + '"></span>' +
                  '<span>' + esc(f.name) + '</span>' +
                  '<span style="color:var(--text-muted);">' + esc(hashStr) + '</span>' +
                '</span>'
              );
            }).join('') +
          '</div>';
      }

      var stepsHtml = '';
      if (u.steps && u.steps.length) {
        stepsHtml = '<div class="srv-step-list" style="margin-top:14px;">' + u.steps.map(function (s) {
          var icon = 'radio_button_unchecked';
          var color = 'var(--text-muted)';
          var spin = '';
          if (s.status === 'done' || s.status === 'pass') { icon = 'check_circle'; color = 'var(--emerald)'; }
          else if (s.status === 'running') { icon = 'progress_activity'; color = 'var(--accent)'; spin = ' srv-spin'; }
          else if (s.status === 'warn') { icon = 'warning'; color = 'var(--amber)'; }
          else if (s.status === 'fail') { icon = 'error'; color = 'var(--rose)'; }
          return (
            '<div class="srv-step-row">' +
              '<span class="material-symbols-outlined' + spin + '" style="color:' + color + ';font-size:17px;">' + icon + '</span>' +
              '<span class="srv-step-label">' + esc(s.label) + '</span>' +
              '<span class="srv-step-detail">' + esc(s.detail || '') + '</span>' +
            '</div>'
          );
        }).join('') + '</div>';
      }

      var errHtml = u.error
        ? '<div class="srv-diag-tip" style="margin-left:0;margin-top:12px;background:var(--rose-soft);border-left-color:var(--rose);">' + esc(u.error) + '</div>'
        : '';

      return (
        '<div class="srv-update-card" id="srv-self-update-card">' +
          '<div class="srv-update-head">' +
            '<div>' +
              '<h2 class="srv-panel-title">远端 Agent 在线一键更新 (Self-Update)</h2>' +
              '<p class="srv-update-desc">让远端 Agent 直接从 GitHub 或自定义镜像拉取最新 <code class="wb-mono">server.mjs</code> 与 <code class="wb-mono">stdio-bridge.mjs</code>，自动执行 <code class="wb-mono">node --check</code> 语法预检、备份旧版并平滑重启，后续升级无需手动 SSH。</p>' +
            '</div>' +
            statusBadge +
          '</div>' +
          '<div class="srv-update-source-row">' +
            '<input type="text" class="wb-input wb-mono" id="srv-update-source-input" value="' + esc(u.sourceBase) + '" placeholder="https://raw.githubusercontent.com/pytorchzero/mcp-relay-workbench/main/agent" />' +
            '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" id="srv-update-reset-source" title="恢复 GitHub 官方默认更新源">官方源</button>' +
          '</div>' +
          filesHtml +
          '<div class="wb-row" style="gap:10px;flex-wrap:wrap;justify-content:space-between;">' +
            '<div class="wb-row" style="gap:10px;flex-wrap:wrap;">' +
              '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" id="srv-run-self-update"' + ((!isReady || u.updating) ? ' disabled' : '') + '>' +
                '<span class="material-symbols-outlined' + (u.updating ? ' srv-spin' : '') + '" style="font-size:15px;">' + (u.updating ? 'progress_activity' : 'cloud_download') + '</span>' +
                '<span>' + (u.updating ? '正在拉取更新并重启...' : '一键拉取更新并重启 Agent') + '</span>' +
              '</button>' +
              '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" id="srv-check-self-update"' + ((!isReady || u.checking || u.updating) ? ' disabled' : '') + '>' +
                '<span class="material-symbols-outlined' + (u.checking ? ' srv-spin' : '') + '" style="font-size:15px;">' + (u.checking ? 'progress_activity' : 'refresh') + '</span>' +
                '<span>' + (u.checking ? '检查中...' : '检查版本差异') + '</span>' +
              '</button>' +
            '</div>' +
            '<span class="srv-hint wb-mono">' +
              (isReady
                ? '语法校验失败自动中止 · 替换前自动保留 .backup-* 回滚目录'
                : '首次部署请先执行下方 Bootstrap 脚本，之后即可永久一键在线更新') +
            '</span>' +
          '</div>' +
          stepsHtml +
          errHtml +
        '</div>'
      );
    }

    function runCheckAgentUpdate(serverId) {
      var srv = getServerById(serverId);
      if (!srv || !adapter || typeof adapter.checkAgentUpdate !== 'function') return;
      var u = getUpdateState(serverId);
      if (u.checking || u.updating) return;
      u.checking = true;
      u.error = null;
      if (uiState.selectedServerId === serverId && uiState.activeTab === 'bootstrap') {
        renderBootstrapTab(srv);
      }
      adapter.checkAgentUpdate(getEffectiveServer(srv), u.sourceBase).then(
        function (res) {
          if (destroyed) return;
          u.checking = false;
          u.checkResult = res;
          safeToast(
            ui,
            res.hasUpdate
              ? (srv.name + ' 发现新版本 v' + res.remoteVersion + '，可一键更新')
              : (srv.name + ' 已是最新版本 (v' + res.currentVersion + ')'),
            res.hasUpdate ? 'info' : 'success'
          );
          if (uiState.selectedServerId === serverId && uiState.activeTab === 'bootstrap') {
            renderBootstrapTab(getServerById(serverId) || srv);
          }
        },
        function (err) {
          if (destroyed) return;
          u.checking = false;
          u.error = (err && err.message) || '检查更新失败';
          safeToast(ui, srv.name + ' 检查更新失败：' + u.error, 'error');
          if (uiState.selectedServerId === serverId && uiState.activeTab === 'bootstrap') {
            renderBootstrapTab(getServerById(serverId) || srv);
          }
        }
      );
    }

    function runSelfUpdateAgent(serverId) {
      var srv = getServerById(serverId);
      if (!srv || !adapter || typeof adapter.selfUpdateAgent !== 'function') return Promise.resolve(false);
      var u = getUpdateState(serverId);
      if (u.updating) return Promise.resolve(false);
      u.updating = true;
      u.error = null;
      u.steps = [];
      if (uiState.selectedServerId === serverId && uiState.activeTab === 'bootstrap') {
        renderBootstrapTab(srv);
      }
      return adapter.selfUpdateAgent(getEffectiveServer(srv), { sourceBase: u.sourceBase, autoRestart: true }, function (step) {
        if (destroyed || !step) return;
        var idx = u.steps.findIndex(function (s) { return s.id === step.id; });
        if (idx >= 0) u.steps[idx] = step;
        else u.steps.push(step);
        if (uiState.selectedServerId === serverId && uiState.activeTab === 'bootstrap') {
          var card = els.tabPanel.querySelector('#srv-self-update-card');
          if (card) renderBootstrapTab(getServerById(serverId) || srv);
        }
      }).then(
        function (res) {
          if (destroyed) return true;
          u.updating = false;
          u.checkResult = {
            hasUpdate: false,
            currentVersion: res.liveVersion || res.nextVersion || '1.3.0',
            remoteVersion: res.liveVersion || res.nextVersion || '1.3.0',
            files: []
          };
          safeToast(ui, srv.name + ' Agent 已更新至 v' + (res.liveVersion || res.nextVersion || '1.3.0') + (res.recovered ? ' 并恢复在线' : ''), 'success');
          if (uiState.selectedServerId === serverId && uiState.activeTab === 'bootstrap') {
            renderBootstrapTab(getServerById(serverId) || srv);
          }
          renderNodeHeader();
          renderLeftList();
          return true;
        },
        function (err) {
          if (destroyed) return false;
          u.updating = false;
          u.error = (err && err.message) || '自更新失败';
          safeToast(ui, srv.name + ' 自更新失败：' + u.error, 'error');
          if (uiState.selectedServerId === serverId && uiState.activeTab === 'bootstrap') {
            renderBootstrapTab(getServerById(serverId) || srv);
          }
          return false;
        }
      );
    }

    function runBatchSelfUpdate() {
      var readyList = getServers().filter(function (s) { return s.agentState === 'ready'; });
      if (readyList.length === 0) {
        safeToast(ui, '当前没有在线就绪（Agent Ready）的远端节点可更新', 'info');
        return;
      }
      if (uiState.batchUpdate.running) return;
      uiState.batchUpdate = { running: true, total: readyList.length, completed: 0 };
      safeToast(ui, '开始批量在线更新 ' + readyList.length + ' 台在线节点 Agent...', 'info');
      var okCount = 0;
      var chain = Promise.resolve();
      readyList.forEach(function (srv) {
        chain = chain.then(function () {
          if (destroyed) return;
          return runSelfUpdateAgent(srv.id).then(function (ok) {
            if (ok) okCount++;
            uiState.batchUpdate.completed++;
          });
        });
      });
      chain.then(function () {
        uiState.batchUpdate.running = false;
        if (destroyed) return;
        safeToast(ui, '批量更新完成：' + okCount + '/' + readyList.length + ' 台节点成功更新并重启', okCount === readyList.length ? 'success' : 'warning');
      }).catch(function (err) {
        uiState.batchUpdate.running = false;
        if (!destroyed) {
          safeToast(ui, '批量更新异常中断：' + ((err && err.message) || '未知错误'), 'error');
        }
      });
    }

    function renderBootstrapTab(server) {
      var eff = getEffectiveServer(server);
      var method = getBootstrapMethod(server);
      var methodObj = BOOTSTRAP_METHODS.find(function (m) { return m.id === method; }) || BOOTSTRAP_METHODS[0];
      var script = getBootstrapScript(adapter, eff, method);
      var run = uiState.bootstrapRunByServer[server.id] || {};
      var isBare = server.agentState === 'bare' || server.agentState === 'offline';

      var bareCallout = isBare
        ? '<div class="srv-bare-callout">' +
            '<span class="material-symbols-outlined">warning_amber</span>' +
            '<div>' +
              '<strong>' + (server.agentState === 'bare' ? '该节点为全新裸机（尚未初始化 Agent）' : '该节点当前离线或 Agent 未响应') + '</strong>' +
              '<p>远端服务器需要运行轻量守护进程 <code class="wb-mono">mcp-relay-agent</code>，完成本地 MCP 上传与依赖安装、子进程托管与实时日志采集，以及 <code class="wb-mono">stdio → Streamable HTTP / SSE</code> 协议桥接。</p>' +
            '</div>' +
          '</div>'
        : '';

      var selfUpdateHtml = renderSelfUpdateCardHtml(server);
      var bootstrapCardHtml =
        '<div class="srv-panel-card" id="srv-bootstrap-inner">' +
          '<div class="srv-panel-head">' +
            '<h2 class="srv-panel-title">首次部署脚本 (Bootstrap Remote Agent)</h2>' +
            '<div class="srv-runtime-pills" id="srv-runtime-pills">' + renderBootstrapRuntimePills(server) + '</div>' +
          '</div>' +
          bareCallout +
          '<div class="srv-method-tabs" id="srv-bootstrap-tabs">' +
            BOOTSTRAP_METHODS.map(function (m) {
              var active = m.id === method ? ' is-active' : '';
              return (
                '<button type="button" class="srv-method-tab' + active + '" data-method="' + m.id + '">' +
                  '<span class="material-symbols-outlined" style="font-size:15px;">' + m.icon + '</span>' +
                  '<span>' + esc(m.label) + '</span>' +
                '</button>'
              );
            }).join('') +
          '</div>' +
          '<div class="srv-code-shell">' +
            '<div class="srv-code-toolbar">' +
              '<span class="srv-code-filename" id="srv-bootstrap-filename">' + esc(methodObj.filename) + ' · 自动拉取最新源码并联动令牌</span>' +
              '<div class="wb-row" style="gap:8px;">' +
                '<button type="button" class="wb-btn wb-btn-sm" id="srv-copy-script">' +
                  '<span class="material-symbols-outlined" style="font-size:14px;">content_copy</span><span>复制脚本</span>' +
                '</button>' +
                '<button type="button" class="wb-btn wb-btn-sm" id="srv-download-script">' +
                  '<span class="material-symbols-outlined" style="font-size:14px;">download</span><span>下载 bootstrap.sh</span>' +
                '</button>' +
              '</div>' +
            '</div>' +
            '<pre class="srv-code-pre" id="srv-bootstrap-code">' + esc(script) + '</pre>' +
          '</div>' +
          '<div class="srv-bootstrap-actions">' +
            '<div class="wb-row" style="gap:10px;flex-wrap:wrap;">' +
              '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" id="srv-run-bootstrap"' + (run.running ? ' disabled' : '') + '>' +
                '<span class="material-symbols-outlined' + (run.running ? ' srv-spin' : '') + '" style="font-size:15px;">' + (run.running ? 'progress_activity' : 'rocket_launch') + '</span>' +
                '<span>' + (run.running ? '正在初始化并握手验证...' : (server.agentState === 'ready' ? '重新验证 Agent 握手' : '执行初始化 / 验证 Agent 握手')) + '</span>' +
              '</button>' +
              '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" id="srv-open-console">' +
                '<span class="material-symbols-outlined" style="font-size:15px;">terminal</span><span>打开底部日志抽屉</span>' +
              '</button>' +
            '</div>' +
            '<span class="srv-hint wb-mono" id="srv-bootstrap-mode-hint">' +
              (getSettings().connectionMode === 'live'
                ? 'Live 模式：首次安装请复制脚本在远端执行，之后可用上方卡片一键在线更新'
                : 'Mock 模式：点击后模拟完整远端初始化并置为 Agent Ready') +
            '</span>' +
          '</div>' +
          '<div id="srv-bootstrap-progress">' + renderBootstrapProgressHtml(server.id) + '</div>' +
        '</div>';

      els.tabPanel.innerHTML = isBare ? (bootstrapCardHtml + '<div style="height:20px;"></div>' + selfUpdateHtml) : (selfUpdateHtml + bootstrapCardHtml);

      var srcInput = els.tabPanel.querySelector('#srv-update-source-input');
      if (srcInput) {
        srcInput.addEventListener('input', function () {
          getUpdateState(server.id).sourceBase = srcInput.value;
        });
      }
      var resetSrcBtn = els.tabPanel.querySelector('#srv-update-reset-source');
      if (resetSrcBtn) {
        resetSrcBtn.addEventListener('click', function () {
          var defSrc = (adapter && adapter.DEFAULT_UPDATE_SOURCE_BASE) || 'https://raw.githubusercontent.com/pytorchzero/mcp-relay-workbench/main/agent';
          getUpdateState(server.id).sourceBase = defSrc;
          if (srcInput) srcInput.value = defSrc;
        });
      }
      var checkUpdBtn = els.tabPanel.querySelector('#srv-check-self-update');
      if (checkUpdBtn) {
        checkUpdBtn.addEventListener('click', function () {
          runCheckAgentUpdate(server.id);
        });
      }
      var runUpdBtn = els.tabPanel.querySelector('#srv-run-self-update');
      if (runUpdBtn) {
        runUpdBtn.addEventListener('click', function () {
          runSelfUpdateAgent(server.id);
        });
      }

      els.tabPanel.querySelectorAll('.srv-method-tab').forEach(function (tab) {
        tab.addEventListener('click', function () {
          var nextMethod = tab.getAttribute('data-method');
          uiState.bootstrapMethodByServer[server.id] = nextMethod;
          updateDraftField(server.id, 'bootstrapMethod', nextMethod);
          renderBootstrapTab(getServerById(server.id) || server);
        });
      });

      var copyBtn = els.tabPanel.querySelector('#srv-copy-script');
      if (copyBtn) {
        copyBtn.addEventListener('click', function () {
          var curCode = els.tabPanel.querySelector('#srv-bootstrap-code');
          safeCopy(ui, curCode ? curCode.textContent : script, 'Bootstrap 初始化脚本已复制');
        });
      }

      var dlBtn = els.tabPanel.querySelector('#srv-download-script');
      if (dlBtn) {
        dlBtn.addEventListener('click', function () {
          var curCode = els.tabPanel.querySelector('#srv-bootstrap-code');
          var safeName = String(eff.name || 'node').replace(/[^a-zA-Z0-9_-]+/g, '-');
          var ok = downloadTextFile('mcp-relay-bootstrap-' + safeName + '.sh', curCode ? curCode.textContent : script);
          safeToast(ui, ok ? '已开始下载 bootstrap.sh' : '下载失败，请使用复制脚本', ok ? 'success' : 'error');
        });
      }

      var runBtn = els.tabPanel.querySelector('#srv-run-bootstrap');
      if (runBtn) {
        runBtn.addEventListener('click', function () {
          runBootstrap(server.id);
        });
      }

      var consoleBtn = els.tabPanel.querySelector('#srv-open-console');
      if (consoleBtn) {
        consoleBtn.addEventListener('click', function () {
          if (ui && typeof ui.openConsole === 'function') ui.openConsole('logs');
        });
      }
    }

    // ---------------- Tab 4: 连接诊断 ----------------

    function renderDiagnosticsTab(server) {
      var run = uiState.diagRunByServer[server.id];
      var checks = getDiagnosticsChecks(server);
      var running = Boolean(run && run.running);
      var failCount = checks.filter(function (c) { return c.status === 'fail'; }).length;
      var warnCount = checks.filter(function (c) { return c.status === 'warn'; }).length;
      var passCount = checks.filter(function (c) { return c.status === 'pass'; }).length;

      var summaryBadge = '<span class="wb-badge wb-badge-neutral">待检测</span>';
      if (running) {
        summaryBadge = '<span class="wb-badge wb-badge-cyan"><span class="material-symbols-outlined srv-spin" style="font-size:12px;">progress_activity</span>检测中</span>';
      } else if (failCount > 0) {
        summaryBadge = '<span class="wb-badge wb-badge-rose">' + failCount + ' 项失败</span>';
      } else if (warnCount > 0) {
        summaryBadge = '<span class="wb-badge wb-badge-amber">' + warnCount + ' 项告警</span>';
      } else if (passCount > 0 && passCount === checks.length) {
        summaryBadge = '<span class="wb-badge wb-badge-emerald">' + passCount + '/' + checks.length + ' 全部通过</span>';
      }

      var rowsHtml = checks.map(function (c, idx) {
        var icon = 'radio_button_unchecked';
        var iconColor = 'var(--text-muted)';
        var badgeHtml = '<span class="wb-badge wb-badge-neutral">待测</span>';
        var rowCls = '';
        var spin = '';

        if (c.status === 'running') {
          icon = 'progress_activity';
          iconColor = 'var(--accent)';
          spin = ' srv-spin';
          badgeHtml = '<span class="wb-badge wb-badge-cyan">检测中</span>';
        } else if (c.status === 'pass') {
          icon = 'check_circle';
          iconColor = 'var(--emerald)';
          badgeHtml = '<span class="wb-badge wb-badge-emerald">PASS</span>';
        } else if (c.status === 'warn') {
          icon = 'warning';
          iconColor = 'var(--amber)';
          rowCls = ' is-warn';
          badgeHtml = '<span class="wb-badge wb-badge-amber">WARN</span>';
        } else if (c.status === 'fail') {
          icon = 'cancel';
          iconColor = 'var(--rose)';
          rowCls = ' is-fail';
          badgeHtml = '<span class="wb-badge wb-badge-rose">FAIL</span>';
        }

        var latHtml = c.latencyMs != null && c.status !== 'pending' && c.status !== 'running'
          ? '<span style="color:var(--text-muted);">' + esc(c.latencyMs) + 'ms</span>'
          : '';

        var tipHtml = (c.status === 'fail' || c.status === 'warn') && c.remediation
          ? '<div class="srv-diag-tip"><strong>修复建议：</strong>' + esc(c.remediation) + '</div>'
          : '';

        return (
          '<div class="srv-diag-row' + rowCls + '">' +
            '<div class="srv-diag-main">' +
              '<div class="srv-diag-left">' +
                '<span class="material-symbols-outlined' + spin + '" style="font-size:18px;color:' + iconColor + ';">' + icon + '</span>' +
                '<span class="srv-diag-title">' + (idx + 1) + '. ' + esc(c.label) + '</span>' +
              '</div>' +
              '<div class="srv-diag-right">' +
                latHtml +
                badgeHtml +
              '</div>' +
            '</div>' +
            (c.detail ? '<div class="srv-diag-detail">' + esc(c.detail) + '</div>' : '') +
            tipHtml +
          '</div>'
        );
      }).join('');

      var checkedText = formatRelTime(ui, (run && run.updatedAt) || server.lastCheckedAt);
      var bridgeBannerHtml =
        '<div id="srv-ssh-bridge-banner" class="srv-agent-callout" style="margin-bottom:14px;justify-content:space-between;align-items:center;">' +
          '<div style="display:flex;align-items:center;gap:10px;">' +
            '<span class="material-symbols-outlined" id="srv-ssh-bridge-icon" style="color:var(--text-muted);">cable</span>' +
            '<div id="srv-ssh-bridge-text">正在检测本机 SSH Bridge (127.0.0.1:17320) 状态…</div>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">' +
            '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost" id="srv-copy-bridge-cmd" style="display:none;">' +
              '<span class="material-symbols-outlined" style="font-size:14px;">content_copy</span><span>复制启动命令</span>' +
            '</button>' +
          '</div>' +
        '</div>';

      els.tabPanel.innerHTML =
        '<div class="srv-panel-card" id="srv-card-diagnostics">' +
          '<div class="srv-panel-head">' +
            '<h2 class="srv-panel-title">连接诊断结果 (SSH + Agent 校验)</h2>' +
            '<div class="srv-panel-head-right">' +
              summaryBadge +
              '<span>' + esc(checkedText) + '</span>' +
              '<button type="button" class="wb-btn wb-btn-sm" id="srv-diag-rerun"' + (running ? ' disabled' : '') + '>' +
                '<span class="material-symbols-outlined' + (running ? ' srv-spin' : '') + '" style="font-size:15px;">refresh</span>' +
                '<span>重新检测</span>' +
              '</button>' +
            '</div>' +
          '</div>' +
          bridgeBannerHtml +
          '<div class="srv-diag-list">' + rowsHtml + '</div>' +
        '</div>';

      var rerunBtn = els.tabPanel.querySelector('#srv-diag-rerun');
      if (rerunBtn) {
        rerunBtn.addEventListener('click', function () {
          runDiagnostics(server.id);
        });
      }

      var gotoBsBtn = els.tabPanel.querySelector('#srv-copy-bridge-cmd');
      if (gotoBsBtn) {
        gotoBsBtn.addEventListener('click', function () {
          openBootstrapTab();
        });
      }

      if (adapter && typeof adapter.checkSshBridgeHealth === 'function') {
        adapter.checkSshBridgeHealth(1500, server).then(function (br) {
          if (destroyed || uiState.activeTab !== 'diagnostics' || uiState.selectedServerId !== server.id) return;
          var iconEl = els.tabPanel.querySelector('#srv-ssh-bridge-icon');
          var textEl = els.tabPanel.querySelector('#srv-ssh-bridge-text');
          var copyEl = els.tabPanel.querySelector('#srv-copy-bridge-cmd');
          if (!textEl) return;
          if (br && br.available) {
            if (iconEl) iconEl.style.color = 'var(--emerald)';
            if (br.mode === 'cloud-agent') {
              textEl.innerHTML = '<strong>云端免下载 SSH 跳板已就绪</strong>（由在线节点 <code class="wb-mono">' + esc(br.relayName) + '</code> 代连）— 无需在本机下载任何程序，可直接测试新裸机 SSH 密码/私钥并一键远程安装 Node.js 与 Agent。';
            } else {
              textEl.innerHTML = '<strong>本机 SSH Bridge 已就绪</strong>（<code class="wb-mono">' + esc(br.bridgeUrl) + '</code>）— 支持直接验证真实 SSH 密码/私钥并一键装机。';
            }
            if (copyEl) copyEl.style.display = 'none';
          } else {
            if (iconEl) iconEl.style.color = 'var(--accent)';
            textEl.innerHTML = '<strong>首台服务器免本地下载引导</strong> — 纯网页无法直连原生 SSH 端口；第 1 台全新机器（哪怕没装 Node.js）只需去「初始化与一键更新」复制全自动脚本到服务器粘贴一次。第 1 台上线后，后续新增所有裸机都由它直接在云端代测 SSH 并一键装机！';
            if (copyEl) {
              copyEl.innerHTML = '<span class="material-symbols-outlined" style="font-size:14px;">rocket_launch</span><span>去复制首台装机脚本</span>';
              copyEl.style.display = '';
            }
          }
        });
      }
    }

    // ---------------- Tab 5: 已部署 MCP ----------------

    function renderDeployedMcpsTab(server) {
      var attached = getMcps().filter(function (m) { return m.serverId === server.id; });
      var runningCount = attached.filter(function (m) { return m.status === 'running'; }).length;

      var bodyHtml = '';
      if (attached.length === 0) {
        bodyHtml =
          '<div class="wb-empty" style="padding:36px 16px;">' +
            '<span class="material-symbols-outlined" style="font-size:30px;color:var(--text-muted);">deployed_code</span>' +
            '<div style="font-size:13.5px;font-weight:500;color:var(--text-secondary);margin-top:8px;">该节点暂未部署 MCP 实例</div>' +
            '<div style="font-size:12.5px;color:var(--text-muted);margin:6px 0 18px;">' +
              (server.agentState === 'bare'
                ? '请先初始化远端 Agent，就绪后即可从 MCP 部署工作台上传本地 MCP 到此节点。'
                : '可直接将本地 stdio / HTTP / SSE MCP 一键上传并托管到此节点。') +
            '</div>' +
            '<div class="wb-row" style="gap:10px;justify-content:center;flex-wrap:wrap;">' +
              (server.agentState === 'bare'
                ? '<button type="button" class="wb-btn wb-btn-sm" id="srv-empty-goto-bs">前往初始化 Agent</button>'
                : '') +
              '<button type="button" class="wb-btn wb-btn-sm wb-btn-primary" id="srv-empty-deploy-mcp">+ 部署新 MCP 到此节点</button>' +
            '</div>' +
          '</div>';
      } else {
        bodyHtml =
          '<div class="srv-mcp-list">' +
            attached.map(function (mcp) {
              var dotColor = 'var(--text-muted)';
              var pulseCls = '';
              if (mcp.status === 'running') {
                dotColor = 'var(--emerald)';
                pulseCls = ' wb-dot-pulse';
              } else if (mcp.status === 'degraded' || mcp.status === 'deploying') {
                dotColor = 'var(--amber)';
              } else if (mcp.status === 'stopped') {
                dotColor = 'var(--rose)';
              }
              var toolsCount = mcp.toolsCount != null ? mcp.toolsCount : (Array.isArray(mcp.tools) ? mcp.tools.length : 0);
              var protoLabel = mcp.exposedProtocol || mcp.transport || 'MCP';
              var epUrl = mcp.endpointUrl || getMcpExposedUrl(adapter, server, mcp.slug);

              return (
                '<div class="srv-mcp-row">' +
                  '<div class="srv-mcp-info">' +
                    '<div class="srv-mcp-top">' +
                      '<span class="wb-dot' + pulseCls + '" style="background:' + dotColor + ';width:8px;height:8px;border-radius:9999px;display:inline-block;flex-shrink:0;"></span>' +
                      '<span class="srv-mcp-name">' + esc(mcp.name) + '</span>' +
                      (mcp.version ? '<span class="wb-mono" style="font-size:11px;color:var(--text-muted);">v' + esc(mcp.version) + '</span>' : '') +
                      '<span class="wb-badge wb-badge-violet wb-mono">' + esc(protoLabel) + '</span>' +
                      '<span class="wb-badge wb-badge-neutral wb-mono">' + toolsCount + ' Tools</span>' +
                    '</div>' +
                    '<div class="srv-mcp-endpoint" title="' + esc(epUrl) + '">' + esc(epUrl) + '</div>' +
                  '</div>' +
                  '<div class="srv-mcp-actions">' +
                    '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost srv-mcp-copy-ep" data-ep="' + esc(epUrl) + '" title="复制接入 URL">' +
                      '<span class="material-symbols-outlined" style="font-size:15px;">content_copy</span>' +
                    '</button>' +
                    '<button type="button" class="wb-btn wb-btn-sm srv-mcp-manage" data-mcp-id="' + esc(mcp.id) + '">' +
                      '<span>前往管理 →</span>' +
                    '</button>' +
                  '</div>' +
                '</div>'
              );
            }).join('') +
          '</div>' +
          '<button type="button" class="wb-btn wb-btn-sm srv-add-quick-btn" id="srv-foot-deploy-mcp">' +
            '<span class="material-symbols-outlined" style="font-size:15px;">upload</span>' +
            '<span>+ 部署新 MCP 到此节点</span>' +
          '</button>';
      }

      els.tabPanel.innerHTML =
        '<div class="srv-panel-card" id="srv-card-mcps">' +
          '<div class="srv-panel-head">' +
            '<h2 class="srv-panel-title">已部署 MCP 实例</h2>' +
            '<div class="srv-panel-head-right">' +
              '<span class="wb-badge ' + (runningCount > 0 ? 'wb-badge-emerald' : 'wb-badge-neutral') + ' wb-mono">' + runningCount + ' / ' + attached.length + ' Running</span>' +
              '<button type="button" class="wb-btn wb-btn-sm" id="srv-head-deploy-mcp">+ 部署新 MCP</button>' +
            '</div>' +
          '</div>' +
          bodyHtml +
        '</div>';

      function goDeployHere() {
        if (typeof ctx.navigate === 'function') {
          ctx.navigate('mcp-hub', { serverId: server.id, focusUpload: true });
        }
      }

      var headDeploy = els.tabPanel.querySelector('#srv-head-deploy-mcp');
      var emptyDeploy = els.tabPanel.querySelector('#srv-empty-deploy-mcp');
      var footDeploy = els.tabPanel.querySelector('#srv-foot-deploy-mcp');
      var emptyBs = els.tabPanel.querySelector('#srv-empty-goto-bs');
      if (headDeploy) headDeploy.addEventListener('click', goDeployHere);
      if (emptyDeploy) emptyDeploy.addEventListener('click', goDeployHere);
      if (footDeploy) footDeploy.addEventListener('click', goDeployHere);
      if (emptyBs) emptyBs.addEventListener('click', openBootstrapTab);

      els.tabPanel.querySelectorAll('.srv-mcp-manage').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var mcpId = btn.getAttribute('data-mcp-id');
          if (typeof ctx.navigate === 'function') {
            ctx.navigate('mcp-hub', { serverId: server.id, inspectMcpId: mcpId });
          }
        });
      });

      els.tabPanel.querySelectorAll('.srv-mcp-copy-ep').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var ep = btn.getAttribute('data-ep');
          safeCopy(ui, ep, 'MCP Endpoint URL 已复制');
        });
      });
    }

    function renderActiveTabPanel(force) {
      var server = getServerById(uiState.selectedServerId);
      if (!server) return;
      var key = server.id + ':' + uiState.activeTab;

      // Focus-safe: do not tear down editable form tabs unless forced or server/tab changed
      if (!force && uiState.renderedPanelKey === key && (uiState.activeTab === 'ssh' || uiState.activeTab === 'gateway')) {
        syncSaveHint();
        return;
      }

      if (uiState.activeTab === 'ssh') {
        renderSshTab(server);
      } else if (uiState.activeTab === 'gateway') {
        renderGatewayTab(server);
      } else if (uiState.activeTab === 'bootstrap') {
        renderBootstrapTab(server);
      } else if (uiState.activeTab === 'diagnostics') {
        renderDiagnosticsTab(server);
      } else if (uiState.activeTab === 'mcps') {
        renderDeployedMcpsTab(server);
      }

      uiState.renderedPanelKey = key;
    }

    function renderRightWorkspace() {
      var servers = getServers();
      var server = getServerById(uiState.selectedServerId);
      if (!server && servers.length > 0) {
        uiState.selectedServerId = servers[0].id;
        server = servers[0];
      }

      if (!server) {
        els.detailWorkspace.style.display = 'none';
        els.detailEmpty.style.display = 'block';
        els.detailEmpty.innerHTML =
          '<div class="srv-panel-card">' +
            '<div class="wb-empty" style="padding:52px 24px;">' +
              '<span class="material-symbols-outlined" style="font-size:40px;color:var(--accent);">dns</span>' +
              '<h2 style="margin:12px 0 8px;font-family:var(--font-display);font-size:18px;font-weight:600;">尚未配置任何远端服务器节点</h2>' +
              '<p style="margin:0 0 20px;font-size:13px;color:var(--text-secondary);max-width:440px;">你可以新增一台全新 Linux VPS、连接已部署 Agent 的远端节点，或一键添加本机联调节点 (127.0.0.1:8443)。</p>' +
              '<button type="button" class="wb-btn wb-btn-primary" id="srv-zero-add-btn">' +
                '<span>+ 新增服务器</span>' +
              '</button>' +
            '</div>' +
          '</div>';
        var zBtn = els.detailEmpty.querySelector('#srv-zero-add-btn');
        if (zBtn) zBtn.addEventListener('click', function () { handleOpenCreateModal(); });
        return;
      }

      els.detailEmpty.style.display = 'none';
      els.detailWorkspace.style.display = 'flex';

      renderNodeHeader();
      renderSubTabs();
      renderActiveTabPanel(false);
      renderDirtyBar();
    }

    // ---------------- Actions ----------------

    function setAsDefault(serverId) {
      var target = getServerById(serverId);
      if (!target) return;
      store.updateServer(serverId, { isDefault: true });
      if (typeof store.setActiveServer === 'function') {
        store.setActiveServer(serverId);
      }
      safeToast(ui, '已将「' + target.name + '」设为默认部署目标', 'success');
      renderLeftList();
      renderNodeHeader();
    }

    function cloneServer(serverId) {
      if (typeof store.cloneServer !== 'function') {
        safeToast(ui, '当前版本不支持克隆操作', 'error');
        return;
      }
      var cloned = store.cloneServer(serverId);
      if (cloned && cloned.id) {
        safeToast(ui, '已克隆服务器配置「' + cloned.name + '」', 'success');
        selectServer(cloned.id);
      }
    }

    function deleteServer(serverId) {
      var target = getServerById(serverId);
      if (!target) return;
      if (isSelfHostNode(target)) {
        safeToast(ui, '当前节点为网页所在的主控服务端，不可删除', 'warning');
        return;
      }
      var attached = getMcps().filter(function (m) { return m.serverId === serverId; });
      var previewNames = attached.slice(0, 3).map(function (m) { return m.name; }).join('、');
      var extra = attached.length > 3 ? ' 等' : '';

      var message = attached.length > 0
        ? '确定要删除独立服务器「' + target.name + '」(' + (target.host || '未填 Host') + ') 吗？该节点当前关联了 ' + attached.length + ' 个已部署 MCP 实例（' + previewNames + extra + '），删除后这些 MCP 的工作台记录也将一并移除，且不可撤销。'
        : '确定要删除独立服务器「' + target.name + '」(' + (target.host || '未填 Host') + ') 吗？该节点当前关联 0 个 MCP 实例，删除后不可撤销。';

      safeConfirm(ui, {
        title: '删除服务器节点',
        message: message,
        confirmText: '确认删除',
        cancelText: '取消',
        danger: true
      }).then(function (ok) {
        if (!ok || destroyed) return;
        delete uiState.drafts[serverId];
        delete uiState.diagRunByServer[serverId];
        delete uiState.bootstrapRunByServer[serverId];
        store.deleteServer(serverId);

        var remaining = getServers();
        uiState.selectedServerId = remaining.length > 0 ? remaining[0].id : null;
        uiState.renderedPanelKey = null;
        renderEnvPills();
        renderLeftList();
        renderRightWorkspace();
        safeToast(ui, '已删除服务器「' + target.name + '」', 'info');
      });
    }

    function openBootstrapTab() {
      setActiveTab('bootstrap', { highlight: true });
    }

    function logConsole(level, serverName, source, message, category) {
      if (typeof store.appendConsoleLog === 'function') {
        store.appendConsoleLog({
          level: level || 'INFO',
          server: serverName || 'cluster',
          source: source || 'servers',
          message: message,
          category: category || 'diagnostics'
        });
      }
    }

    function runDiagnostics(serverId, opts) {
      var quiet = opts && opts.quiet;
      var switchTab = opts && opts.switchTab !== undefined ? opts.switchTab : !quiet;
      var server = getServerById(serverId);
      if (!server) return Promise.resolve({ ok: false });

      if (switchTab && uiState.selectedServerId === serverId && uiState.activeTab !== 'diagnostics') {
        setActiveTab('diagnostics');
      }

      var draftServer = getEffectiveServer(server);
      var validation = validateServerForDiagnostics(draftServer);

      if (!validation.valid) {
        uiState.diagRunByServer[serverId] = {
          running: false,
          checks: validation.checks,
          rttMs: null,
          updatedAt: new Date().toISOString()
        };
        var summaryMsg = validation.errors.map(function (e) { return e.message; }).join('；');
        logConsole('WARN', draftServer.name, 'diagnostics', '连接诊断前置校验未通过：' + summaryMsg, 'diagnostics');
        if (!quiet) {
          safeToast(ui, '配置校验未通过：' + validation.errors[0].message, 'warning', 4200);
        }
        if (uiState.selectedServerId === serverId) {
          renderSubTabs();
          if (uiState.activeTab === 'diagnostics') {
            renderActiveTabPanel(true);
            var diagCard = els.tabPanel.querySelector('#srv-card-diagnostics');
            if (diagCard) {
              diagCard.classList.add('is-highlighted');
              setTimeout(function () { if (!destroyed) diagCard.classList.remove('is-highlighted'); }, 1400);
            }
          }
        }
        return Promise.resolve({ ok: false, checks: validation.checks });
      }

      var workingChecks = DEFAULT_DIAG_TEMPLATE.map(function (c, i) {
        return {
          id: c.id,
          label: c.label,
          status: i === 0 ? 'running' : 'pending',
          latencyMs: null,
          detail: i === 0 ? '正在发起探测...' : '排队中...',
          remediation: ''
        };
      });

      uiState.diagRunByServer[serverId] = {
        running: true,
        checks: workingChecks,
        rttMs: null,
        updatedAt: null
      };

      if (uiState.selectedServerId === serverId) {
        renderNodeHeader();
        renderSubTabs();
        if (uiState.activeTab === 'diagnostics') {
          renderActiveTabPanel(true);
        }
      }
      renderLeftList();

      function handleStep(arg1, arg2, arg3) {
        if (destroyed) return;
        if (Array.isArray(arg1)) {
          workingChecks = arg1.map(normalizeDiagCheck);
        } else if (arg1 && typeof arg1 === 'object') {
          var norm = normalizeDiagCheck(arg1, workingChecks.length);
          var idx = workingChecks.findIndex(function (c) { return c.id === norm.id; });
          if (idx !== -1) {
            workingChecks[idx] = norm;
            if (norm.status !== 'running' && idx + 1 < workingChecks.length && workingChecks[idx + 1].status === 'pending') {
              workingChecks[idx + 1].status = 'running';
              workingChecks[idx + 1].detail = '正在检测...';
            }
          } else {
            workingChecks.push(norm);
          }
        } else if (typeof arg1 === 'string') {
          var found = workingChecks.find(function (c) { return c.id === arg1 || c.label === arg1; });
          if (found) {
            found.status = arg2 === 'ok' ? 'pass' : (arg2 || 'running');
            if (arg3) found.detail = String(arg3);
          }
        }
        uiState.diagRunByServer[serverId].checks = workingChecks.slice();
        if (uiState.selectedServerId === serverId && uiState.activeTab === 'diagnostics') {
          renderActiveTabPanel(true);
        }
      }

      var callPromise;
      if (adapter && typeof adapter.testServerConnection === 'function') {
        try {
          callPromise = Promise.resolve(adapter.testServerConnection(draftServer, handleStep));
        } catch (syncErr) {
          callPromise = Promise.reject(syncErr);
        }
      } else {
        callPromise = Promise.reject(new Error('Adapter testServerConnection 未就绪'));
      }

      return callPromise.then(function (res) {
        if (destroyed) return res;
        var rawChecks = (res && Array.isArray(res.checks) && res.checks.length > 0)
          ? res.checks.map(normalizeDiagCheck)
          : workingChecks.map(normalizeDiagCheck);

        var finalChecks = rawChecks.slice();
        if (finalChecks.length < 4 && !(res && res.ok)) {
          var seen = {};
          finalChecks.forEach(function (c) { seen[c.id] = true; });
          DEFAULT_DIAG_TEMPLATE.forEach(function (tpl) {
            if (!seen[tpl.id]) {
              finalChecks.push({
                id: tpl.id,
                label: tpl.label,
                status: 'warn',
                latencyMs: 0,
                detail: '因前置阶段未通过而跳过',
                remediation: ''
              });
            }
          });
        }

        var ok = Boolean(res && res.ok);
        var rtt = res && res.rttMs != null ? res.rttMs : null;
        var nowIso = new Date().toISOString();

        var nextAgentState = (res && res.agentState)
          ? res.agentState
          : (ok ? 'ready' : (finalChecks[0] && finalChecks[0].status === 'pass' ? 'bare' : 'offline'));

        uiState.diagRunByServer[serverId] = {
          running: false,
          checks: finalChecks,
          rttMs: rtt,
          updatedAt: nowIso
        };

        var storePatch = {
          lastCheckedAt: nowIso,
          lastDiagnostics: finalChecks,
          agentState: nextAgentState
        };
        if (rtt != null) storePatch.latencyMs = rtt;
        if (res && res.runtimes && Object.keys(res.runtimes).length > 0) {
          storePatch.runtimes = res.runtimes;
        }
        if (res && res.agentVersion) {
          storePatch.agentVersion = res.agentVersion;
        }
        store.updateServer(serverId, storePatch);

        if (!quiet) {
          if (ok) {
            safeToast(ui, '「' + draftServer.name + '」连接诊断通过' + (rtt != null ? ' (' + rtt + 'ms)' : ''), 'success');
          } else {
            safeToast(ui, '「' + draftServer.name + '」连接诊断未完全通过，请查看修复建议', 'warning', 4200);
          }
        }

        renderLeftList();
        if (uiState.selectedServerId === serverId) {
          renderNodeHeader();
          renderSubTabs();
          if (uiState.activeTab === 'diagnostics') {
            renderActiveTabPanel(true);
          } else if (uiState.activeTab === 'bootstrap') {
            var rtContainer = els.tabPanel.querySelector('#srv-runtime-pills');
            var latestSrv = getServerById(serverId);
            if (rtContainer && latestSrv) {
              rtContainer.innerHTML = renderBootstrapRuntimePills(latestSrv);
            }
          }
        }
        return res;
      }).catch(function (err) {
        if (destroyed) return { ok: false };
        var errMsg = (err && err.message) ? err.message : String(err || '网络请求失败');
        var failChecks = workingChecks.map(function (c, i) {
          if (i === 0) {
            return normalizeDiagCheck({
              id: c.id,
              label: c.label,
              status: 'fail',
              latencyMs: 0,
              detail: '连接异常：' + errMsg,
              remediation: '请确认目标网关已监听、防火墙放行端口，并在 Live 模式下确认远端开启了 CORS 跨域响应头。'
            }, i);
          }
          return normalizeDiagCheck({
            id: c.id,
            label: c.label,
            status: 'warn',
            latencyMs: 0,
            detail: '因前置连接中断而跳过',
            remediation: ''
          }, i);
        });

        var nowIso = new Date().toISOString();
        uiState.diagRunByServer[serverId] = {
          running: false,
          checks: failChecks,
          rttMs: null,
          updatedAt: nowIso
        };
        store.updateServer(serverId, {
          lastCheckedAt: nowIso,
          agentState: 'offline',
          latencyMs: null,
          lastDiagnostics: failChecks
        });
        logConsole('ERROR', draftServer.name, 'diagnostics', '诊断请求失败：' + errMsg, 'diagnostics');
        if (!quiet) {
          safeToast(ui, '连接测试失败：' + errMsg, 'error', 4200);
        }
        renderLeftList();
        if (uiState.selectedServerId === serverId) {
          renderNodeHeader();
          renderSubTabs();
          if (uiState.activeTab === 'diagnostics') {
            renderActiveTabPanel(true);
          }
        }
        return { ok: false, error: errMsg };
      });
    }

    function runBatchHealthCheck() {
      if (uiState.batchHealth.running) {
        safeToast(ui, '批量健康检测正在进行中...', 'info');
        return;
      }
      var servers = getServers();
      if (servers.length === 0) {
        safeToast(ui, '当前没有可检测的服务器节点', 'warning');
        return;
      }

      uiState.batchHealth = {
        running: true,
        total: servers.length,
        completed: 0
      };
      renderBatchBar();
      logConsole('INFO', 'cluster', 'health-check', '开始对 ' + servers.length + ' 台独立服务器执行批量健康检测...', 'diagnostics');

      var readyTotal = 0;
      var failTotal = 0;
      var chain = Promise.resolve();

      servers.forEach(function (srv) {
        chain = chain.then(function () {
          if (destroyed) return;
          return runDiagnostics(srv.id, { quiet: true, switchTab: false }).then(function (res) {
            if (destroyed) return;
            if (res && res.ok) readyTotal++;
            else failTotal++;
            uiState.batchHealth.completed++;
            renderBatchBar();
          });
        });
      });

      chain.then(function () {
        if (destroyed) return;
        uiState.batchHealth.running = false;
        renderBatchBar();
        renderLeftList();
        renderNodeHeader();
        renderSubTabs();
        var summary = '批量健康检测完成：' + readyTotal + ' 台就绪' + (failTotal > 0 ? '，' + failTotal + ' 台需处理' : '');
        logConsole(failTotal > 0 ? 'WARN' : 'INFO', 'cluster', 'health-check', summary, 'diagnostics');
        safeToast(ui, summary, failTotal > 0 ? 'warning' : 'success', 4000);
      });
    }

    function runBootstrap(serverId) {
      var server = getServerById(serverId);
      if (!server) return;

      var entry = ensureDraft(server);
      var eff = getEffectiveServer(server);
      var validation = validateServerForDiagnostics(eff);
      if (!validation.valid) {
        safeToast(ui, '初始化前请先完善配置：' + validation.errors[0].message, 'warning', 4200);
        runDiagnostics(serverId, { quiet: true, switchTab: true });
        return;
      }

      if (entry.dirty) {
        if (!saveDraft(serverId, { silent: true })) return;
        server = getServerById(serverId);
        eff = getEffectiveServer(server);
      }

      var method = getBootstrapMethod(server);
      var steps = [];

      uiState.bootstrapRunByServer[serverId] = {
        running: true,
        steps: steps,
        ok: null,
        error: null
      };

      if (ui && typeof ui.openConsole === 'function') {
        ui.openConsole('logs');
      }

      if (uiState.selectedServerId === serverId && uiState.activeTab === 'bootstrap') {
        renderActiveTabPanel(true);
      }

      function onStep(arg1, arg2, arg3) {
        if (destroyed) return;
        if (Array.isArray(arg1)) {
          steps = arg1.map(normalizeBootstrapStep);
        } else if (arg1 && typeof arg1 === 'object') {
          var norm = normalizeBootstrapStep(arg1, steps.length);
          var idx = steps.findIndex(function (s) { return s.id === norm.id || s.label === norm.label; });
          if (idx !== -1) {
            steps[idx] = norm;
          } else {
            for (var j = 0; j < steps.length; j++) {
              if (steps[j].status === 'running') steps[j].status = 'done';
            }
            steps.push(norm);
          }
        } else if (typeof arg1 === 'string') {
          var label = arg1;
          var st = arg2 || 'done';
          steps.push(normalizeBootstrapStep({ label: label, status: st, detail: arg3 || '' }, steps.length));
        }

        uiState.bootstrapRunByServer[serverId].steps = steps.slice();
        if (uiState.selectedServerId === serverId && uiState.activeTab === 'bootstrap') {
          var prog = els.tabPanel.querySelector('#srv-bootstrap-progress');
          if (prog) prog.innerHTML = renderBootstrapProgressHtml(serverId);
        }
      }

      var callPromise;
      if (adapter && typeof adapter.bootstrapServer === 'function') {
        try {
          callPromise = Promise.resolve(adapter.bootstrapServer(eff, method, onStep));
        } catch (syncErr) {
          callPromise = Promise.reject(syncErr);
        }
      } else {
        callPromise = Promise.reject(new Error('Adapter bootstrapServer 未就绪'));
      }

      callPromise.then(function (res) {
        if (destroyed) return;
        var ok = Boolean(res && res.ok);
        if (ok) {
          steps = steps.map(function (s) {
            return Object.assign({}, s, { status: s.status === 'error' ? 'error' : 'done' });
          });
          if (steps.length === 0) {
            steps.push({ id: 'ready', label: 'mcp-relay-agent 握手成功，stdio->HTTP/SSE 桥接已就绪', status: 'done', detail: 'v' + ((res && res.agentVersion) || '1.2.0'), durationMs: null });
          }
          uiState.bootstrapRunByServer[serverId] = {
            running: false,
            steps: steps,
            ok: true,
            error: null
          };

          var latestSrv = getServerById(serverId) || server;
          var nextPatch = {
            agentState: 'ready',
            agentVersion: (res && res.agentVersion) || latestSrv.agentVersion || '1.2.0',
            bootstrapMethod: method,
            lastCheckedAt: latestSrv.lastCheckedAt || new Date().toISOString()
          };
          if (res && res.runtimes && Object.keys(res.runtimes).length > 0) {
            nextPatch.runtimes = res.runtimes;
          } else if (!latestSrv.runtimes || Object.keys(latestSrv.runtimes).length === 0) {
            nextPatch.runtimes = { node: 'v22.11.0', python3: '3.12.3', uv: '0.5.14', docker: '27.3.1', bridge: 'ready' };
          }
          if (latestSrv.latencyMs == null) nextPatch.latencyMs = 22;

          store.updateServer(serverId, nextPatch);
          delete uiState.diagRunByServer[serverId];
          safeToast(ui, '节点「' + eff.name + '」Agent 初始化成功，已就绪可部署 MCP！', 'success', 4200);
        } else {
          var errText = (res && res.error)
            ? res.error
            : '尚未检测到远端 mcp-relay-agent 响应：请先复制上方初始化脚本到目标主机运行，确认端口放行后再点击验证握手。';
          uiState.bootstrapRunByServer[serverId] = {
            running: false,
            steps: steps.map(function (s) { return s.status === 'running' ? Object.assign({}, s, { status: 'error' }) : s; }),
            ok: false,
            error: errText
          };
          safeToast(ui, '未能与远端 Agent 完成握手，请检查远端脚本执行状态', 'warning', 4500);
        }

        renderLeftList();
        if (uiState.selectedServerId === serverId) {
          renderNodeHeader();
          renderSubTabs();
          if (uiState.activeTab === 'bootstrap' || uiState.activeTab === 'diagnostics' || uiState.activeTab === 'mcps') {
            renderActiveTabPanel(true);
          }
        }
      }).catch(function (err) {
        if (destroyed) return;
        var msg = (err && err.message) ? err.message : String(err || '初始化异常');
        uiState.bootstrapRunByServer[serverId] = {
          running: false,
          steps: steps.map(function (s) { return s.status === 'running' ? Object.assign({}, s, { status: 'error' }) : s; }),
          ok: false,
          error: msg
        };
        safeToast(ui, '节点初始化未完成：' + msg, 'warning', 4600);
        if (uiState.selectedServerId === serverId && uiState.activeTab === 'bootstrap') {
          renderActiveTabPanel(true);
        }
      });
    }

    function handleOpenCreateModal(presetId) {
      openCreateServerModal(ctx, function (created, opts) {
        if (destroyed || !created) return;
        uiState.selectedServerId = created.id;
        uiState.renderedPanelKey = null;
        if (opts && opts.autoTest) {
          uiState.activeTab = 'diagnostics';
        } else if (opts && opts.scrollToBootstrap) {
          uiState.activeTab = 'bootstrap';
        } else {
          uiState.activeTab = 'ssh';
        }
        renderEnvPills();
        renderLeftList();
        renderRightWorkspace();
        if (opts && opts.autoTest) {
          runDiagnostics(created.id);
        } else if (opts && opts.scrollToBootstrap) {
          setTimeout(function () {
            if (!destroyed) openBootstrapTab();
          }, 60);
        }
      }, typeof presetId === 'string' ? presetId : undefined);
    }

    // ---------------- External Store Change Handling (Focus-Safe) ----------------

    function handleExternalStateChange(state) {
      if (destroyed) return;
      var servers = (state && state.servers) || [];

      if (state && state.activeServerId && state.activeServerId !== lastStoreActiveServerId) {
        lastStoreActiveServerId = state.activeServerId;
        if (servers.some(function (s) { return s.id === state.activeServerId; })) {
          uiState.selectedServerId = state.activeServerId;
          uiState.renderedPanelKey = null;
          renderEnvPills();
          renderLeftList();
          renderRightWorkspace();
          return;
        }
      }

      if (uiState.selectedServerId && !servers.some(function (s) { return s.id === uiState.selectedServerId; })) {
        uiState.selectedServerId = servers.length > 0 ? servers[0].id : null;
        uiState.renderedPanelKey = null;
        renderEnvPills();
        renderLeftList();
        renderRightWorkspace();
        return;
      }

      if (!uiState.selectedServerId && servers.length > 0) {
        uiState.selectedServerId = servers[0].id;
        uiState.renderedPanelKey = null;
        renderEnvPills();
        renderLeftList();
        renderRightWorkspace();
        return;
      }

      // Incremental focus-safe updates ONLY — NEVER tear down active SSH / Gateway inputs while typing!
      renderLeftList();

      var selected = getServerById(uiState.selectedServerId);
      if (!selected) return;

      var draftEntry = uiState.drafts[selected.id];
      if (draftEntry && !draftEntry.dirty) {
        draftEntry.data = extractEditableData(selected);
        if (uiState.activeTab === 'ssh' || uiState.activeTab === 'gateway') {
          var activeEl = document.activeElement;
          els.tabPanel.querySelectorAll('[data-field]').forEach(function (el) {
            if (el === activeEl) return;
            var f = el.getAttribute('data-field');
            var nextVal = draftEntry.data[f] == null ? '' : String(draftEntry.data[f]);
            if (el.value !== nextVal) {
              el.value = nextVal;
            }
          });
        }
      }

      renderNodeHeader();
      renderSubTabs();

      if (uiState.activeTab === 'mcps') {
        renderActiveTabPanel(true);
      } else if (uiState.activeTab === 'bootstrap') {
        var rtEl = els.tabPanel.querySelector('#srv-runtime-pills');
        if (rtEl) rtEl.innerHTML = renderBootstrapRuntimePills(selected);
        var modeHintEl = els.tabPanel.querySelector('#srv-bootstrap-mode-hint');
        if (modeHintEl) {
          modeHintEl.textContent = getSettings().connectionMode === 'live'
            ? 'Live 模式：请先在远端运行脚本，再点击按钮验证握手'
            : 'Mock 模式：点击后模拟完整远端初始化并置为 Agent Ready';
        }
      } else if (uiState.activeTab === 'diagnostics') {
        var activeDiag = uiState.diagRunByServer[selected.id];
        if (!activeDiag || !activeDiag.running) {
          renderActiveTabPanel(true);
        }
      }
    }

    // ---------------- Initial Render & Route Params ----------------

    renderEnvPills();
    renderBatchBar();
    renderLeftList();
    renderRightWorkspace();

    if (rpInit.serverId) {
      var selectedCard = els.listBody.querySelector('.srv-item[data-server-id="' + rpInit.serverId + '"]');
      if (selectedCard && typeof selectedCard.scrollIntoView === 'function') {
        try { selectedCard.scrollIntoView({ block: 'nearest' }); } catch (_) {}
      }
    }
    if (rpInit.openBootstrap) {
      setTimeout(function () {
        if (!destroyed) openBootstrapTab();
      }, 60);
    }
    if (rpInit.createNew) {
      setTimeout(function () {
        if (!destroyed) handleOpenCreateModal(rpInit.preset);
      }, 60);
    }

    function cleanup() {
      destroyed = true;
      clearTimeout(autoSaveTimer);
      window.removeEventListener('keydown', onKeyDown);
      if (activeController && activeController._id === controller._id) {
        activeController = null;
      }
    }

    var controller = {
      _id: Date.now() + Math.random(),
      openCreateModal: handleOpenCreateModal,
      runBatchHealthCheck: runBatchHealthCheck,
      runBatchSelfUpdate: runBatchSelfUpdate,
      onStateChange: handleExternalStateChange,
      cleanup: cleanup
    };

    activeController = controller;
    return controller;
  }

  // ---------------- Page Registration ----------------

  if (typeof window.MCPRelay.registerPage === 'function') {
    window.MCPRelay.registerPage({
      id: 'servers',
      group: 'workspace',
      title: '服务器配置',
      enTitle: 'Remote Servers & Agent',
      description: '独立管理多台远端服务器 SSH/网关凭证、初始化远程 Agent 与 5 步连接诊断',
      icon: 'dns',
      order: 20,
      shortcut: '2',
      badge: function (state) {
        var servers = (state && state.servers) || [];
        var total = servers.length;
        var ready = servers.filter(function (s) { return s.agentState === 'ready'; }).length;
        return {
          text: ready + '/' + total,
          tone: total > 0 && ready === total ? 'emerald' : 'cyan'
        };
      },
      headerActions: function (ctx) {
        return [
          {
            id: 'servers-batch-health',
            label: '全部检测',
            icon: 'vital_signs',
            variant: 'ghost',
            onClick: function () {
              if (activeController) {
                activeController.runBatchHealthCheck();
              } else {
                safeToast(ctx.ui, '请先切换到服务器配置页面', 'info');
              }
            }
          },
          {
            id: 'servers-batch-update',
            label: '一键更新全部节点',
            icon: 'cloud_download',
            variant: 'ghost',
            onClick: function () {
              if (activeController) {
                activeController.runBatchSelfUpdate();
              } else {
                safeToast(ctx.ui, '请先切换到服务器配置页面', 'info');
              }
            }
          },
          {
            id: 'servers-add-new',
            label: '+ 新增服务器',
            variant: 'primary',
            onClick: function () {
              if (activeController) {
                activeController.openCreateModal();
              } else {
                openCreateServerModal(ctx);
              }
            }
          }
        ];
      },
      mount: function (container, ctx) {
        injectStyles();
        var controller = createController(container, ctx);
        return function () {
          controller.cleanup();
        };
      },
      onStateChange: function (state) {
        if (activeController) {
          activeController.onStateChange(state);
        }
      }
    });
  }
})();
