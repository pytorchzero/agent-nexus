/**
 * MCP Relay — AI Ops & Intelligent Diagnostics (`pages/ai-doctor.js`)
 * Classic zero-build IIFE subpage self-registering via window.MCPRelay.registerPage().
 *
 * Capabilities:
 *  - Multi-provider LLM configuration with 10 built-in presets (DeepSeek, Qwen, SiliconFlow,
 *    OpenAI, Google Gemini, Anthropic Claude, Kimi, Zhipu GLM, OpenRouter, Custom/Ollama)
 *  - Native Secret Vault integration: 1-click `${VAULT.KEY}` binding & 1-click plaintext-to-Vault migration
 *  - 6 one-click DevOps diagnostic scenarios (Deploy, MCP Handshake, Linux Resource/Swap,
 *    Security Audit, Tool Schema/Latency, Freeform Copilot) + 1-click Full Health Inspection
 *  - Automatic secret/token redaction before LLM dispatch, multi-turn follow-up conversation,
 *    XSS-safe Markdown report renderer with per-block 1-click code copy, and persistent report archive
 */
(function () {
  'use strict';

  var global = typeof window !== 'undefined' ? window : this;
  if (!global || !global.MCPRelay || typeof global.MCPRelay.registerPage !== 'function') {
    return;
  }

  var STYLE_ID = 'page-ai-doctor-styles';
  var DAY_MS = 86400000;
  var VAULT_EXACT_RE = /^\$\{VAULT\.([A-Z0-9_]+)\}$/;
  var VAULT_ANY_RE = /\$\{VAULT\.([A-Z0-9_]+)\}/g;
  var SENSITIVE_ENV_RE = /(token|secret|api_?key|access_?key|private_?key|password|passwd|pwd|dsn|auth)/i;

  /* ==========================================================================
     10 Built-in Popular Provider Presets
     ========================================================================== */

  var PROVIDER_PRESETS = [
    {
      id: 'deepseek',
      name: 'DeepSeek (深度求索)',
      shortName: 'DeepSeek',
      badge: '推荐 · 高性价比推理',
      tone: 'cyan',
      protocol: 'openai',
      baseUrl: 'https://api.deepseek.com/v1',
      models: ['deepseek-chat', 'deepseek-reasoner'],
      defaultVaultKey: 'DEEPSEEK_API_KEY',
      keyPlaceholder: 'sk-... 或绑定 ${VAULT.DEEPSEEK_API_KEY}',
      desc: '擅长 Linux 报错栈推理、Python/Node 依赖冲突排查与结构化命令生成'
    },
    {
      id: 'qwen',
      name: '通义千问 Qwen (阿里云百炼)',
      shortName: '通义千问 / 阿里云百炼',
      badge: '国内直连低延迟',
      tone: 'cyan',
      protocol: 'openai',
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      models: ['qwen-plus', 'qwen-max', 'qwen3-coder-plus', 'qwen-turbo'],
      defaultVaultKey: 'DASHSCOPE_API_KEY',
      keyPlaceholder: 'sk-... 或绑定 ${VAULT.DASHSCOPE_API_KEY}',
      desc: '阿里云百炼兼容接口，国内服务器免代理高速直连，qwen3-coder 适合脚本诊断'
    },
    {
      id: 'siliconflow',
      name: '硅基流动 (SiliconFlow)',
      shortName: '硅基流动 SiliconFlow',
      badge: '开源模型聚合',
      tone: 'violet',
      protocol: 'openai',
      baseUrl: 'https://api.siliconflow.cn/v1',
      models: ['deepseek-ai/DeepSeek-V3', 'deepseek-ai/DeepSeek-R1', 'Qwen/Qwen2.5-Coder-32B-Instruct'],
      defaultVaultKey: 'SILICONFLOW_API_KEY',
      keyPlaceholder: 'sk-... 或绑定 ${VAULT.SILICONFLOW_API_KEY}',
      desc: '一站式调用满血 DeepSeek-V3 / R1 与 Qwen2.5-Coder，国内云主机访问稳定'
    },
    {
      id: 'openai',
      name: 'OpenAI',
      shortName: 'OpenAI',
      badge: 'GPT-4.1 / gpt-4.1-mini',
      tone: 'emerald',
      protocol: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      models: ['gpt-4.1', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4o-mini'],
      defaultVaultKey: 'OPENAI_API_KEY',
      keyPlaceholder: 'sk-proj-... 或绑定 ${VAULT.OPENAI_API_KEY}',
      desc: '官方标准 OpenAI Chat Completions 接口，精准审查 MCP JSON Schema'
    },
    {
      id: 'gemini',
      name: 'Google Gemini',
      shortName: 'Google Gemini',
      badge: '长上下文日志分析',
      tone: 'cyan',
      protocol: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      models: ['gemini-2.5-pro', 'gemini-2.5-flash'],
      defaultVaultKey: 'GEMINI_API_KEY',
      keyPlaceholder: 'AIza... 或绑定 ${VAULT.GEMINI_API_KEY}',
      desc: '原生 Gemini generateContent 协议，超大上下文适合一次性吞吐长篇日志快照'
    },
    {
      id: 'anthropic',
      name: 'Anthropic Claude',
      shortName: 'Anthropic Claude',
      badge: 'Claude Sonnet 4.5',
      tone: 'amber',
      protocol: 'anthropic',
      baseUrl: 'https://api.anthropic.com',
      models: ['claude-sonnet-4-5', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'],
      defaultVaultKey: 'ANTHROPIC_API_KEY',
      keyPlaceholder: 'sk-ant-... 或绑定 ${VAULT.ANTHROPIC_API_KEY}',
      desc: '原生 Anthropic Messages 协议，深度代码排障与复杂运维架构重构能力极强'
    },
    {
      id: 'kimi',
      name: 'Kimi (Moonshot 月之暗面)',
      shortName: 'Kimi 月之暗面',
      badge: 'Kimi K2',
      tone: 'violet',
      protocol: 'openai',
      baseUrl: 'https://api.moonshot.cn/v1',
      models: ['kimi-k2-0711-preview', 'moonshot-v1-32k'],
      defaultVaultKey: 'MOONSHOT_API_KEY',
      keyPlaceholder: 'sk-... 或绑定 ${VAULT.MOONSHOT_API_KEY}',
      desc: 'Kimi K2 旗舰Agentic模型，兼容 OpenAI 协议，中文长日志总结清晰'
    },
    {
      id: 'zhipu',
      name: '智谱清言 (GLM BigModel)',
      shortName: '智谱 GLM',
      badge: 'GLM-4.5',
      tone: 'emerald',
      protocol: 'openai',
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      models: ['glm-4.5', 'glm-4-plus', 'glm-4-flash'],
      defaultVaultKey: 'ZHIPU_API_KEY',
      keyPlaceholder: '填入智谱 API Key 或 ${VAULT.ZHIPU_API_KEY}',
      desc: '智谱开放平台 OpenAI 兼容端点，glm-4-flash 可用作零成本高频快速巡检'
    },
    {
      id: 'openrouter',
      name: 'OpenRouter (聚合网关)',
      shortName: 'OpenRouter',
      badge: '全球多模型路由',
      tone: 'neutral',
      protocol: 'openai',
      baseUrl: 'https://openrouter.ai/api/v1',
      models: ['anthropic/claude-sonnet-4', 'google/gemini-2.5-pro', 'deepseek/deepseek-chat'],
      defaultVaultKey: 'OPENROUTER_API_KEY',
      keyPlaceholder: 'sk-or-v1-... 或绑定 ${VAULT.OPENROUTER_API_KEY}',
      desc: '单一 API Key 统一路由调用 Claude / Gemini / DeepSeek 等数百款主流模型'
    },
    {
      id: 'ollama',
      name: '自定义 OpenAI 兼容 / Ollama 本地',
      shortName: 'Ollama / 自定义网关',
      badge: '私有化内网免密',
      tone: 'neutral',
      protocol: 'openai',
      baseUrl: 'http://127.0.0.1:11434/v1',
      models: ['qwen2.5:14b', 'llama3.3'],
      defaultVaultKey: 'CUSTOM_LLM_API_KEY',
      keyPlaceholder: '本地 Ollama 可留空；内网 vLLM / LiteLLM 可填密钥',
      noKeyRequired: true,
      desc: '连接本机或内网 Ollama / vLLM / OneAPI / NewAPI 私有推理服务，数据不出内网'
    }
  ];

  var PRESET_MAP = {};
  PROVIDER_PRESETS.forEach(function (p) {
    PRESET_MAP[p.id] = p;
  });

  var QUICK_BANNER_PRESETS = [
    { id: 'deepseek', label: 'DeepSeek' },
    { id: 'qwen', label: '通义千问 / 阿里云百炼' },
    { id: 'siliconflow', label: '硅基流动 SiliconFlow' },
    { id: 'openai', label: 'OpenAI' },
    { id: 'gemini', label: 'Google Gemini' },
    { id: 'anthropic', label: 'Anthropic Claude' },
    { id: 'kimi', label: 'Kimi / 智谱 GLM' }
  ];

  var PROTOCOL_META = {
    openai: { label: 'OpenAI 兼容接口', shortLabel: 'OpenAI', tone: 'cyan' },
    anthropic: { label: 'Anthropic Messages', shortLabel: 'Anthropic', tone: 'amber' },
    gemini: { label: 'Google Gemini Native', shortLabel: 'Gemini', tone: 'violet' }
  };

  /* ==========================================================================
     6 One-Click Diagnostic Scenarios + Full Health Check
     ========================================================================== */

  var SCENARIOS = [
    {
      id: 'deploy',
      emoji: '🚨',
      title: '部署失败与安装排障',
      shortLabel: '部署排障',
      icon: 'rocket_launch',
      tone: 'rose',
      desc: '聚焦 deploy.sh / pip / uv / npm 报错、国内镜像源超时、systemd 环境变量缺失与解包冲突。',
      buildPrompt: function (ctxInfo) {
        var targetLabel = ctxInfo.mcp ? ('实例「' + ctxInfo.mcp.name + '」') : ('节点「' + ctxInfo.serverName + '」');
        return (
          '请针对 ' + targetLabel + ' 执行【部署失败与安装环境深度排障】：\n' +
          '1. 检查最近部署流水线与控制台错误日志，定位 deploy.sh / pip / uv / npm 安装失败或超时根因；\n' +
          '2. 检查是否存在国内网络镜像源超时、Python 虚拟环境 / Node 版本不兼容、压缩包解压目录层级错误或权限问题；\n' +
          '3. 检查 systemd / 守护进程工作目录与环境变量注入是否缺失，并给出可直接复制执行的 Linux 修复命令。'
        );
      }
    },
    {
      id: 'mcp',
      emoji: '💥',
      title: 'MCP 实例异常与握手诊断',
      shortLabel: '实例握手诊断',
      icon: 'bug_report',
      tone: 'amber',
      desc: '检查指定 MCP 进程（如 eda_rag_slim）的 stderr 日志、JSON-RPC initialize 超时与依赖缺失。',
      buildPrompt: function (ctxInfo) {
        var mcpName = ctxInfo.mcp
          ? (ctxInfo.mcp.name + ' (' + (ctxInfo.mcp.exposedProtocol || ctxInfo.mcp.transport || 'stdio') + ')')
          : '当前异常或已挂载的 MCP 实例（如 eda_rag_slim 等）';
        var errHint = (ctxInfo.mcp && ctxInfo.mcp.lastError)
          ? ('\n已知最近报错信息：' + ctxInfo.mcp.lastError)
          : '';
        return (
          '请对 ' + mcpName + ' 执行【MCP 进程运行态与协议握手深度诊断】：' + errHint + '\n' +
          '1. 分析进程启动命令 (command/args)、stderr 报错栈、退出码或反复重启原因；\n' +
          '2. 排查 JSON-RPC initialize / tools/list 握手超时（如 stdout 混入非 JSON 调试日志、缓冲未 flush、端口未就绪或依赖包缺失）；\n' +
          '3. 给出分步验证与一键热修复方案。'
        );
      }
    },
    {
      id: 'resource',
      emoji: '🖥️',
      title: '服务器内存 / Swap / 磁盘体检',
      shortLabel: '资源与 Swap 体检',
      icon: 'memory',
      tone: 'cyan',
      desc: '分析 Linux 节点物理内存、Swap 压力、磁盘空间与守护进程开销，给出扩容与限流命令。',
      buildPrompt: function (ctxInfo) {
        return (
          '请对 Linux 节点「' + ctxInfo.serverName + '」执行【内存 / Swap / 磁盘与进程开销体检】：\n' +
          '1. 评估物理内存占用、Swap 配置与换页压力（防范 Python / RAG / Node 编译或推理触发 OOM Killer）；\n' +
          '2. 检查磁盘剩余空间、上传归档缓存 (/opt/mcp-relay/uploads) 与日志膨胀风险；\n' +
          '3. 审计各 MCP 子进程 RSS 内存与 CPU 开销，给出创建/调优 Swap、systemd MemoryMax 限流与磁盘清理的具体命令。'
        );
      }
    },
    {
      id: 'security',
      emoji: '🔐',
      title: '密钥与网关安全巡检',
      shortLabel: '密钥与安全巡检',
      icon: 'shield_lock',
      tone: 'emerald',
      desc: '扫描明文环境变量（建议迁移 ${VAULT.*}）、401 鉴权失败审计记录与端口暴露风险。',
      buildPrompt: function (ctxInfo) {
        return (
          '请对节点「' + ctxInfo.serverName + '」及当前工作台配置执行【密钥与网关安全合规巡检】：\n' +
          '1. 扫描所有 MCP 环境变量中仍以明文配置的敏感凭据（API_KEY / TOKEN / PASSWORD / DSN），列出迁移至 ${VAULT.*} 密钥保险库清单；\n' +
          '2. 分析最近 401/403 鉴权拦截 (auth_fail) 审计事件与即将过期/已过期的保险库密钥；\n' +
          '3. 检查网关端口暴露、TLS / Nginx 反向代理与 Bearer Token 轮换加固建议。'
        );
      }
    },
    {
      id: 'schema',
      emoji: '⚡',
      title: '工具 Schema 与调用延迟优化',
      shortLabel: 'Schema 与延迟优化',
      icon: 'bolt',
      tone: 'violet',
      desc: '审查已挂载 MCP 的 tools[] 参数定义清晰度与 P95 响应耗时瓶颈。',
      buildPrompt: function (ctxInfo) {
        var targetScope = ctxInfo.mcp ? ('实例「' + ctxInfo.mcp.name + '」') : '当前节点所有已挂载 MCP 实例';
        return (
          '请审查 ' + targetScope + ' 的【MCP Tools JSON Schema 质量与调用延迟瓶颈】：\n' +
          '1. 检查 tools[] 的名称规范、description 语义清晰度、inputSchema 字段类型与 required 约束，指出容易导致大模型误传参的设计缺陷并给出优化示例；\n' +
          '2. 结合 P95 响应耗时与工具调用审计记录，定位高延迟调用瓶颈（冷启动、重型 I/O、缺少连接池或超时保护）并给出优化方案。'
        );
      }
    },
    {
      id: 'copilot',
      emoji: '💬',
      title: '自由运维问答 Copilot',
      shortLabel: '自由运维问答',
      icon: 'chat',
      tone: 'neutral',
      desc: '自定义输入任何 Linux / MCP / Docker / Nginx / EDA RAG 运维问题并支持多轮追问。',
      buildPrompt: function (ctxInfo) {
        var targetLabel = ctxInfo.mcp
          ? ('节点「' + ctxInfo.serverName + '」上的实例「' + ctxInfo.mcp.name + '」')
          : ('节点「' + ctxInfo.serverName + '」');
        return (
          '请结合当前 ' + targetLabel + ' 的运行态快照，帮我分析以下运维问题并给出可直接落地的操作命令：\n'
        );
      }
    }
  ];

  var SCENARIO_MAP = {};
  SCENARIOS.forEach(function (s) {
    SCENARIO_MAP[s.id] = s;
  });

  var FOLLOW_UP_CHIPS = [
    '请给出可直接复制执行的完整 Linux 修复命令',
    '修复完成后如何通过命令行与健康检查验证已恢复？',
    '如何修改 systemd 配置或环境变量防止该问题再次发生？',
    '请帮我总结一份简明的故障根因 (RCA) 说明'
  ];

  /* ==========================================================================
     Shared Formatting, Hydration & Security Helpers
     ========================================================================== */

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

  function hydrateIcons(root) {
    if (root && global.MCPRelayIcons && typeof global.MCPRelayIcons.hydrate === 'function') {
      global.MCPRelayIcons.hydrate(root);
    }
  }

  function deepClone(obj) {
    if (obj === undefined) return undefined;
    return JSON.parse(JSON.stringify(obj));
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function formatTimestamp(iso) {
    if (!iso) return '--';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return (
      d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
      pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds())
    );
  }

  function formatRelative(iso) {
    if (global.MCPRelay && global.MCPRelay.ui && typeof global.MCPRelay.ui.formatRelativeTime === 'function') {
      return global.MCPRelay.ui.formatRelativeTime(iso);
    }
    return formatTimestamp(iso);
  }

  function normalizeVaultKey(raw) {
    return String(raw || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'AI_PROVIDER_API_KEY';
  }

  function allocateUniqueVaultKey(baseRawKey, secretValue, state) {
    var baseKey = normalizeVaultKey(baseRawKey);
    var secrets = Array.isArray(state && state.vaultSecrets) ? state.vaultSecrets : [];
    var candidate = baseKey;
    var suffix = 2;
    while (true) {
      var existing = secrets.find(function (s) { return s && s.key === candidate; });
      if (!existing || String(existing.value || '') === String(secretValue || '')) {
        return candidate;
      }
      candidate = baseKey + '_' + suffix;
      suffix++;
    }
  }

  function isLocalNoAuthProvider(provider) {
    if (!provider) return false;
    var url = String(provider.baseUrl || '').trim();
    if (provider.preset === 'ollama') return true;
    return /^https?:\/\/(127\.0\.0\.1|localhost|0\.0\.0\.0|\[::1\]|host\.docker\.internal)(:\d+)?(\/|$)/i.test(url) && url.indexOf('11434') >= 0;
  }

  function isProviderReady(provider) {
    if (!provider || provider.enabled === false) return false;
    var key = String(provider.apiKey || '').trim();
    return Boolean(key) || isLocalNoAuthProvider(provider);
  }

  function getActiveProvider(state) {
    var aiCfg = (state && state.aiConfig) || {};
    var list = Array.isArray(aiCfg.providers) ? aiCfg.providers : [];
    if (!list.length) return null;
    var found = list.find(function (p) { return p && p.id === aiCfg.activeProviderId; });
    return found || list[0] || null;
  }

  function getProtocolMeta(protocol) {
    return PROTOCOL_META[protocol] || PROTOCOL_META.openai;
  }

  function getScenarioMeta(mode) {
    if (mode === 'full_check') {
      return {
        id: 'full_check',
        emoji: '🩺',
        title: '一键全栈健康体检',
        shortLabel: '全面体检',
        icon: 'health_and_safety',
        tone: 'cyan'
      };
    }
    return SCENARIO_MAP[mode] || {
      id: mode || 'copilot',
      emoji: '🤖',
      title: 'AI 运维诊断',
      shortLabel: '智能诊断',
      icon: 'psychology',
      tone: 'cyan'
    };
  }

  function maskApiKeyDisplay(apiKey) {
    var raw = String(apiKey || '').trim();
    if (!raw) return { kind: 'empty', text: '未配置密钥' };
    var m = VAULT_EXACT_RE.exec(raw);
    if (m) {
      return { kind: 'vault', vaultKey: m[1], text: raw };
    }
    if (raw.indexOf('${VAULT.') >= 0) {
      return { kind: 'vault', vaultKey: '', text: raw };
    }
    if (raw.length <= 8) {
      return { kind: 'masked', text: raw.slice(0, 2) + '••••••' };
    }
    var prefix = raw.slice(0, Math.min(6, raw.indexOf('-') > 0 ? raw.indexOf('-') + 1 : 4));
    return { kind: 'masked', text: prefix + '••••••••' + raw.slice(-4) };
  }

  function resolveProviderForCall(provider, store) {
    var copy = Object.assign({}, provider || {});
    var rawKey = String(copy.apiKey || '').trim();
    if (!rawKey) {
      if (isLocalNoAuthProvider(copy)) {
        copy.apiKey = 'ollama';
        return { ok: true, provider: copy, missingVaultKey: null };
      }
      return { ok: false, provider: copy, missingVaultKey: null };
    }

    var state = store ? store.getState() : {};
    var secrets = Array.isArray(state.vaultSecrets) ? state.vaultSecrets : [];
    var secretMap = {};
    secrets.forEach(function (s) {
      if (s && s.key) secretMap[s.key] = String(s.value || '');
    });

    var missingKey = null;
    VAULT_ANY_RE.lastIndex = 0;
    var resolved = rawKey.replace(VAULT_ANY_RE, function (full, k) {
      if (Object.prototype.hasOwnProperty.call(secretMap, k) && secretMap[k]) {
        return secretMap[k];
      }
      missingKey = k;
      return full;
    });

    copy.apiKey = resolved;
    if (missingKey) {
      return { ok: false, provider: copy, missingVaultKey: missingKey };
    }
    return { ok: true, provider: copy, missingVaultKey: null };
  }

  function analyzeAnomalies(state) {
    var mcps = Array.isArray(state && state.mcps) ? state.mcps : [];
    var events = Array.isArray(state && state.auditEvents) ? state.auditEvents : [];
    var secrets = Array.isArray(state && state.vaultSecrets) ? state.vaultSecrets : [];
    var servers = Array.isArray(state && state.servers) ? state.servers : [];

    var anomalousMcps = [];
    var plaintextEnvFindings = [];

    mcps.forEach(function (m) {
      if (!m) return;
      var hasLastErr = Boolean(String(m.lastError || '').trim());
      if (m.status === 'error' || m.status === 'degraded' || ((m.status === 'stopped' || hasLastErr) && hasLastErr)) {
        anomalousMcps.push(m);
      }
      var envObj = m.env && typeof m.env === 'object' ? m.env : {};
      Object.keys(envObj).forEach(function (ek) {
        var val = String(envObj[ek] == null ? '' : envObj[ek]).trim();
        if (val && SENSITIVE_ENV_RE.test(ek) && val.indexOf('${VAULT.') === -1 && !/^\*{3,}$/.test(val)) {
          plaintextEnvFindings.push({ mcpId: m.id, mcpName: m.name, serverId: m.serverId, envKey: ek });
        }
      });
    });

    var recent20 = events.slice(0, 20);
    var failedAudits = recent20.filter(function (ev) {
      return ev && (ev.status === 'error' || ev.type === 'auth_fail');
    });

    var expiredSecrets = [];
    var expiringSecrets = [];
    var now = Date.now();
    secrets.forEach(function (sec) {
      if (!sec || !sec.expiresAt) return;
      var ts = Date.parse(sec.expiresAt);
      if (isNaN(ts)) return;
      var diff = ts - now;
      if (diff <= 0) expiredSecrets.push(sec);
      else if (diff <= 30 * DAY_MS) expiringSecrets.push(sec);
    });

    var offlineServers = servers.filter(function (s) {
      return s && (s.agentState === 'offline' || s.agentState === 'degraded');
    });

    var badgeCount = anomalousMcps.length + failedAudits.length;
    var totalPotential = anomalousMcps.length + failedAudits.length + expiredSecrets.length + expiringSecrets.length;

    return {
      anomalousMcps: anomalousMcps,
      failedAudits: failedAudits,
      expiredSecrets: expiredSecrets,
      expiringSecrets: expiringSecrets,
      plaintextEnvFindings: plaintextEnvFindings,
      offlineServers: offlineServers,
      badgeCount: badgeCount,
      totalPotential: totalPotential
    };
  }

  /* ==========================================================================
     Secret Redaction & Sanitized Client Context Snapshot Builder
     ========================================================================== */

  function buildRedactor(state, enabled) {
    if (!enabled) {
      return function (text) { return String(text == null ? '' : text); };
    }
    var literalPairs = [];
    var secrets = Array.isArray(state && state.vaultSecrets) ? state.vaultSecrets : [];
    secrets.forEach(function (s) {
      var val = String((s && s.value) || '').trim();
      if (val.length >= 6) {
        literalPairs.push({ needle: val, tag: '[REDACTED_VAULT:' + (s.key || 'SECRET') + ']' });
      }
    });
    var servers = Array.isArray(state && state.servers) ? state.servers : [];
    servers.forEach(function (srv) {
      ['token', 'sshPassword'].forEach(function (field) {
        var val = String((srv && srv[field]) || '').trim();
        if (val.length >= 6) {
          literalPairs.push({ needle: val, tag: '[REDACTED_NODE_CREDENTIAL]' });
        }
      });
    });
    var providers = (state && state.aiConfig && Array.isArray(state.aiConfig.providers)) ? state.aiConfig.providers : [];
    providers.forEach(function (p) {
      var val = String((p && p.apiKey) || '').trim();
      if (val.length >= 8 && val.indexOf('${VAULT.') === -1) {
        literalPairs.push({ needle: val, tag: '[REDACTED_AI_KEY]' });
      }
    });

    literalPairs.sort(function (a, b) { return b.needle.length - a.needle.length; });

    return function redactStr(input) {
      var out = String(input == null ? '' : input);
      if (!out) return out;
      for (var i = 0; i < literalPairs.length; i++) {
        var item = literalPairs[i];
        if (out.indexOf(item.needle) >= 0) {
          out = out.split(item.needle).join(item.tag);
        }
      }
      // Redact common API Key / Bearer token patterns
      out = out
        .replace(/\b(sk-[a-zA-Z0-9_-]{12,})\b/g, 'sk-***REDACTED***')
        .replace(/\b(mcpr_live_[a-zA-Z0-9]{10,})\b/g, 'mcpr_live_***REDACTED***')
        .replace(/\b(gh[pousr]_[a-zA-Z0-9]{12,})\b/g, 'gh*_***REDACTED***')
        .replace(/\b(AIza[0-9A-Za-z_-]{20,})\b/g, 'AIza***REDACTED***')
        .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi, '$1[REDACTED_BEARER]');
      return out;
    };
  }

  function buildClientContextSnapshot(state, opts) {
    var options = opts || {};
    var autoRedact = options.autoRedact !== false;
    var redact = buildRedactor(state, autoRedact);
    var server = options.server || null;
    var targetMcpId = options.targetMcpId || '';
    var includeOps = Boolean(options.includeOps);
    var includeLogs = Boolean(options.includeLogs);
    var includeAudit = Boolean(options.includeAudit);

    var allMcps = Array.isArray(state && state.mcps) ? state.mcps : [];
    var scopedMcps = allMcps.filter(function (m) {
      if (!m) return false;
      if (targetMcpId) return m.id === targetMcpId;
      if (server && server.id) return m.serverId === server.id;
      return true;
    });
    if (!scopedMcps.length && targetMcpId) {
      var direct = allMcps.find(function (m) { return m && (m.id === targetMcpId || m.slug === targetMcpId); });
      if (direct) scopedMcps = [direct];
    }

    var mcpSnapshots = scopedMcps.map(function (m) {
      var envSummary = {};
      var envObj = m.env && typeof m.env === 'object' ? m.env : {};
      Object.keys(envObj).forEach(function (k) {
        var rawV = String(envObj[k] == null ? '' : envObj[k]).trim();
        if (!rawV) {
          envSummary[k] = '[EMPTY]';
        } else if (rawV.indexOf('${VAULT.') >= 0) {
          envSummary[k] = rawV;
        } else if (autoRedact) {
          envSummary[k] = SENSITIVE_ENV_RE.test(k) ? '[PLAINTEXT_SECRET_SET]' : redact(rawV);
        } else {
          envSummary[k] = rawV;
        }
      });

      var snap = {
        id: m.id,
        slug: m.slug,
        name: m.name,
        status: m.status,
        transport: m.transport,
        bridgeMode: m.bridgeMode,
        exposedProtocol: m.exposedProtocol,
        endpointUrl: m.endpointUrl,
        command: m.command,
        args: Array.isArray(m.args) ? m.args.map(redact) : [],
        env: envSummary,
        processManager: m.processManager,
        pid: m.pid,
        toolsCount: m.toolsCount !== undefined ? m.toolsCount : (Array.isArray(m.tools) ? m.tools.length : 0),
        cpuPct: m.cpuPct,
        memoryMb: m.memoryMb,
        uptimeSec: m.uptimeSec,
        p95LatencyMs: m.p95LatencyMs,
        lastError: m.lastError ? redact(m.lastError) : null
      };

      if (options.mode === 'schema' || targetMcpId || scopedMcps.length <= 6) {
        snap.tools = (Array.isArray(m.tools) ? m.tools : []).slice(0, 25).map(function (t) {
          return {
            name: t.name,
            description: t.description || '',
            inputSchema: t.inputSchema || null
          };
        });
      }

      if (includeLogs && Array.isArray(m.logs) && m.logs.length) {
        snap.recentLogs = m.logs.slice(-30).map(function (l) {
          return '[' + (l.ts || '') + '] ' + (l.level || 'INFO') + ' (' + (l.source || 'mcp') + '): ' + redact(l.message || '');
        });
      }

      return snap;
    });

    var anomalies = analyzeAnomalies(state);
    var out = {
      generatedAt: new Date().toISOString(),
      mode: options.mode || 'copilot',
      autoRedactSecrets: autoRedact,
      targetScope: targetMcpId ? 'single_mcp' : 'server_global',
      server: server ? {
        id: server.id,
        name: server.name,
        isSelfHost: Boolean(server.isSelfHost || server.id === 'srv-self-host'),
        env: server.env,
        region: server.region,
        host: server.host,
        gatewayProtocol: server.gatewayProtocol,
        gatewayPort: server.gatewayPort,
        agentState: server.agentState,
        agentVersion: server.agentVersion,
        deployRoot: server.deployRoot,
        processManager: server.processManager,
        latencyMs: server.latencyMs,
        diskFreeGb: includeOps ? server.diskFreeGb : undefined,
        runtimes: includeOps ? server.runtimes : undefined
      } : null,
      mcpsCountOnServer: scopedMcps.length,
      mcps: mcpSnapshots,
      vaultSecuritySummary: {
        totalVaultSecrets: Array.isArray(state.vaultSecrets) ? state.vaultSecrets.length : 0,
        expiredKeys: anomalies.expiredSecrets.map(function (s) { return s.key; }),
        expiringSoonKeys: anomalies.expiringSecrets.map(function (s) { return s.key; }),
        plaintextSensitiveEnvFindings: anomalies.plaintextEnvFindings
      }
    };

    if (includeLogs && state && state.console) {
      var conLogs = Array.isArray(state.console.logs) ? state.console.logs : [];
      var errConsole = conLogs.filter(function (c) {
        var lvl = String((c && c.level) || '').toUpperCase();
        return lvl === 'ERROR' || lvl === 'WARN';
      }).slice(-20).map(function (c) {
        return '[' + (c.ts || '') + '] ' + (c.level || '') + ' [' + (c.server || '') + '/' + (c.source || '') + '] ' + redact(c.message || '');
      });
      if (errConsole.length) {
        out.workbenchConsoleWarningsAndErrors = errConsole;
      }
    }

    if (includeAudit && Array.isArray(state && state.auditEvents)) {
      var srvAudits = state.auditEvents.filter(function (ev) {
        if (!ev) return false;
        if (server && server.id && ev.serverId && ev.serverId !== server.id) return false;
        return true;
      }).slice(0, 25);
      out.recentAuditEvents = srvAudits.map(function (ev) {
        return {
          ts: ev.ts,
          type: ev.type,
          target: ev.target,
          status: ev.status,
          latencyMs: ev.latencyMs,
          detail: redact(ev.detail || '')
        };
      });
    }

    return out;
  }

  /* ==========================================================================
     Safe, Clean Markdown-to-HTML Renderer (escapeHtml FIRST + Code Copy Button)
     ========================================================================== */

  function formatInlineMarkdownSafe(escapedLine) {
    var codeTokens = [];
    // 1. Protect inline `code` spans first so ** or * inside code are untouched
    var text = String(escapedLine || '').replace(/`([^`]+)`/g, function (_, inner) {
      var idx = codeTokens.length;
      codeTokens.push('<code class="aid-md-inline-code">' + inner + '</code>');
      return '\u0000 AIDCODE_' + idx + ' \u0000';
    });

    // 2. Bold **...**
    text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

    // 3. Italic *...* (avoiding matching lone bullets)
    text = text.replace(/(^|[\s(（])\*([^*\s][^*]*?)\*(?=[\s).,!?:;，。！？：；）)]|$)/g, '$1<em>$2</em>');

    // 4. Restore inline code tokens
    text = text.replace(/\u0000 AIDCODE_(\d+) \u0000/g, function (_, num) {
      return codeTokens[Number(num)] || '';
    });

    return text;
  }

  /**
   * Renders Markdown safely to HTML:
   * - Extracts fenced ```lang ... ``` blocks, escapes code via esc(), attaches data-aid-copy-code
   *   encoded via encodeURIComponent so 1-click copy reproduces exact raw commands.
   * - Runs esc() FIRST on every non-code line before transforming headings, callouts, tables,
   *   lists, bold, and inline code.
   */
  function renderSafeMarkdown(rawMarkdown) {
    var src = String(rawMarkdown == null ? '' : rawMarkdown).replace(/\r\n/g, '\n');
    if (!src.trim()) {
      return '<p class="aid-md-p wb-text-muted">（无响应内容）</p>';
    }

    // Split out fenced code blocks ```lang ... ```
    var segments = [];
    var fenceRe = /```([^\n`]*)\n([\s\S]*?)(?:```|$)/g;
    var lastIdx = 0;
    var match;
    while ((match = fenceRe.exec(src)) !== null) {
      if (match.index > lastIdx) {
        segments.push({ type: 'text', content: src.slice(lastIdx, match.index) });
      }
      var langToken = String(match[1] || '').trim().split(/\s+/)[0] || 'shell';
      segments.push({
        type: 'code',
        lang: langToken,
        code: String(match[2] || '').replace(/\n$/, '')
      });
      lastIdx = fenceRe.lastIndex;
    }
    if (lastIdx < src.length) {
      segments.push({ type: 'text', content: src.slice(lastIdx) });
    }

    var htmlParts = [];

    segments.forEach(function (seg) {
      if (seg.type === 'code') {
        var encodedRaw = encodeURIComponent(seg.code);
        htmlParts.push(
          '<div class="aid-code-wrap">' +
            '<div class="aid-code-bar">' +
              '<span class="aid-code-lang">' + esc(seg.lang) + '</span>' +
              '<button type="button" class="aid-code-copy-btn" data-aid-copy-code="' + esc(encodedRaw) + '">' +
                '<span class="material-symbols-outlined" style="font-size:14px">content_copy</span>' +
                '<span>复制代码</span>' +
              '</button>' +
            '</div>' +
            '<pre class="aid-code-pre"><code>' + esc(seg.code) + '</code></pre>' +
          '</div>'
        );
        return;
      }

      var lines = seg.content.split('\n');
      var i = 0;
      while (i < lines.length) {
        var rawLine = lines[i];
        var trimmed = rawLine.trim();

        if (!trimmed) {
          i++;
          continue;
        }

        // Escape HTML FIRST before any tag generation
        var safeTrimmed = esc(trimmed);

        // Horizontal rule
        if (/^(-{3,}|\*{3,}|_{3,})$/.test(safeTrimmed)) {
          htmlParts.push('<hr class="aid-md-hr" />');
          i++;
          continue;
        }

        // Headings (# .. ####)
        var hMatch = /^(#{1,4})\s+(.+)$/.exec(safeTrimmed);
        if (hMatch) {
          var level = hMatch[1].length;
          var hTag = level === 1 ? 'h2' : (level === 2 ? 'h3' : 'h4');
          var hCls = 'aid-md-h aid-md-h' + level;
          htmlParts.push('<' + hTag + ' class="' + hCls + '">' + formatInlineMarkdownSafe(hMatch[2]) + '</' + hTag + '>');
          i++;
          continue;
        }

        // Blockquotes (> becomes &gt; after esc())
        if (/^&gt;\s?/.test(safeTrimmed)) {
          var quoteLines = [];
          while (i < lines.length && /^&gt;\s?/.test(esc(lines[i].trim()))) {
            var qClean = esc(lines[i].trim()).replace(/^&gt;\s?/, '');
            if (qClean) quoteLines.push(formatInlineMarkdownSafe(qClean));
            i++;
          }
          htmlParts.push('<blockquote class="aid-md-callout">' + quoteLines.join('<br />') + '</blockquote>');
          continue;
        }

        // Markdown Table (| col | col | followed by | --- | --- |)
        if (
          trimmed.charAt(0) === '|' &&
          i + 1 < lines.length &&
          /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])
        ) {
          var parseCells = function (rowStr) {
            return rowStr
              .trim()
              .replace(/^\|/, '')
              .replace(/\|$/, '')
              .split('|')
              .map(function (c) { return formatInlineMarkdownSafe(esc(c.trim())); });
          };
          var headers = parseCells(lines[i]);
          i += 2; // skip header & separator
          var bodyRows = [];
          while (i < lines.length && lines[i].trim().charAt(0) === '|') {
            bodyRows.push(parseCells(lines[i]));
            i++;
          }
          htmlParts.push(
            '<div class="aid-md-table-wrap"><table class="aid-md-table">' +
              '<thead><tr>' + headers.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead>' +
              '<tbody>' +
                bodyRows.map(function (r) {
                  return '<tr>' + headers.map(function (_, ci) { return '<td>' + (r[ci] || '') + '</td>'; }).join('') + '</tr>';
                }).join('') +
              '</tbody>' +
            '</table></div>'
          );
          continue;
        }

        // Unordered list (- or * or •)
        if (/^([-*•])\s+/.test(safeTrimmed)) {
          var ulItems = [];
          while (i < lines.length && /^([-*•])\s+/.test(esc(lines[i].trim()))) {
            var liText = esc(lines[i].trim()).replace(/^([-*•])\s+/, '');
            ulItems.push('<li>' + formatInlineMarkdownSafe(liText) + '</li>');
            i++;
          }
          htmlParts.push('<ul class="aid-md-list">' + ulItems.join('') + '</ul>');
          continue;
        }

        // Ordered list (1. / 1))
        if (/^\d+[.)]\s+/.test(safeTrimmed)) {
          var olItems = [];
          while (i < lines.length && /^\d+[.)]\s+/.test(esc(lines[i].trim()))) {
            var oliText = esc(lines[i].trim()).replace(/^\d+[.)]\s+/, '');
            olItems.push('<li>' + formatInlineMarkdownSafe(oliText) + '</li>');
            i++;
          }
          htmlParts.push('<ol class="aid-md-list aid-md-ol">' + olItems.join('') + '</ol>');
          continue;
        }

        // Standard paragraph (join consecutive plain lines)
        var pLines = [];
        while (i < lines.length) {
          var curRaw = lines[i].trim();
          if (!curRaw) break;
          var curSafe = esc(curRaw);
          if (
            /^(-{3,}|\*{3,}|_{3,})$/.test(curSafe) ||
            /^(#{1,4})\s+/.test(curSafe) ||
            /^&gt;\s?/.test(curSafe) ||
            /^([-*•])\s+/.test(curSafe) ||
            /^\d+[.)]\s+/.test(curSafe) ||
            (curRaw.charAt(0) === '|' && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1]))
          ) {
            break;
          }
          pLines.push(formatInlineMarkdownSafe(curSafe));
          i++;
        }
        if (pLines.length) {
          htmlParts.push('<p class="aid-md-p">' + pLines.join('<br />') + '</p>');
        } else {
          i++;
        }
      }
    });

    return htmlParts.join('');
  }

  function stripMarkdownPreview(md, maxLen) {
    var limit = maxLen || 210;
    var plain = String(md || '')
      .replace(/```[\s\S]*?```/g, ' [代码块] ')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/[>*_~|]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (plain.length <= limit) return plain;
    return plain.slice(0, limit) + '…';
  }

  function buildFullReportMarkdown(report) {
    var r = report || {};
    var sc = getScenarioMeta(r.mode);
    var lines = [
      '# ' + (r.title || (sc.title + ' — AI 诊断报告')),
      '',
      '- **诊断时间**: ' + formatTimestamp(r.ts || new Date().toISOString()),
      '- **诊断场景**: ' + sc.title + ' (`' + (r.mode || 'copilot') + '`)',
      '- **目标服务器**: ' + (r.serverName || '默认节点'),
      '- **目标 MCP 实例**: ' + (r.targetMcpName || '全部实例（全局节点诊断）'),
      '- **诊断模型**: ' + (r.providerName ? (r.providerName + ' · ') : '') + '`' + (r.model || 'unknown') + '`' + (r.latencyMs ? (' (' + r.latencyMs + 'ms)') : ''),
      '',
      '---',
      ''
    ];

    var msgs = Array.isArray(r.messages) && r.messages.length
      ? r.messages
      : [
          { role: 'user', content: r.prompt || '' },
          { role: 'assistant', content: r.reply || '' }
        ];

    msgs.forEach(function (m, idx) {
      if (!m || !String(m.content || '').trim()) return;
      if (m.role === 'user') {
        lines.push('## ' + (idx === 0 ? '📋 诊断请求' : '💬 运维追问'));
        lines.push('');
        lines.push(String(m.content).trim());
        lines.push('');
      } else if (m.role === 'assistant') {
        lines.push('## ' + (idx <= 1 ? '🩺 AI 深度诊断分析' : '🤖 AI 追问解答'));
        lines.push('');
        lines.push(String(m.content).trim());
        lines.push('');
      }
    });

    return lines.join('\n');
  }

  /* ==========================================================================
     Scoped Stitch v2 Theme-Safe Styles (100% Design Tokens, Zero Hex Literals)
     ========================================================================== */

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.aid-page { max-width: 1260px; width: 100%; margin: 0 auto; display: flex; flex-direction: column; gap: 24px; }',

      /* Borderless 4-Metric Telemetry Strip */
      '.aid-metric-strip { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); padding: 4px 0 20px; border-bottom: 1px solid var(--border-subtle); }',
      '@media (max-width: 920px) { .aid-metric-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 18px; } }',
      '@media (max-width: 540px) { .aid-metric-strip { grid-template-columns: 1fr; } }',
      '.aid-metric-item { padding: 6px 20px; border-left: 1px solid var(--border-subtle); display: flex; flex-direction: column; gap: 6px; min-width: 0; transition: background 140ms ease; border-radius: 8px; }',
      '.aid-metric-item:first-child { padding-left: 8px; border-left: none; }',
      '@media (max-width: 920px) { .aid-metric-item:nth-child(3) { padding-left: 8px; border-left: none; } }',
      '@media (max-width: 540px) { .aid-metric-item { padding-left: 8px; border-left: none; } }',
      '.aid-metric-item.is-clickable { cursor: pointer; }',
      '.aid-metric-item.is-clickable:hover { background: var(--bg-card); }',
      '.aid-metric-label { font-size: 12px; color: var(--text-muted); display: flex; align-items: center; justify-content: space-between; gap: 6px; }',
      '.aid-metric-val-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }',
      '.aid-metric-val { font-family: var(--font-display); font-size: 23px; font-weight: 600; color: var(--text-primary); font-variant-numeric: tabular-nums; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.aid-metric-val.is-lg { font-size: 26px; }',
      '.aid-metric-val.is-accent { color: var(--accent); }',
      '.aid-metric-val.is-emerald { color: var(--emerald); }',
      '.aid-metric-val.is-amber { color: var(--amber); }',
      '.aid-metric-val.is-rose { color: var(--rose); }',
      '.aid-metric-val.is-muted { color: var(--text-secondary); font-size: 18px; padding-top: 3px; }',
      '.aid-metric-sub { font-size: 11.5px; color: var(--text-secondary); display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }',

      /* Horizontal Underline Sub-Tabs */
      '.aid-tab-bar { display: flex; align-items: center; justify-content: space-between; gap: 16px; border-bottom: 1px solid var(--border-default); flex-wrap: wrap; }',
      '.aid-tabs { display: flex; align-items: center; gap: 6px; margin-bottom: -1px; overflow-x: auto; }',
      '.aid-tab { position: relative; padding: 10px 4px 12px; margin-right: 20px; font-size: 13.5px; font-weight: 500; color: var(--text-secondary); display: inline-flex; align-items: center; gap: 8px; border-bottom: 2px solid transparent; transition: color 140ms ease, border-color 140ms ease; white-space: nowrap; }',
      '.aid-tab:hover { color: var(--text-primary); }',
      '.aid-tab.is-active { color: var(--accent); border-bottom-color: var(--accent); }',
      '.aid-tab-count { font-family: var(--font-mono); font-size: 11px; padding: 1px 7px; border-radius: 9999px; background: var(--bg-elevated); border: 1px solid var(--border-subtle); color: var(--text-secondary); }',
      '.aid-tab.is-active .aid-tab-count { background: var(--accent-soft); border-color: var(--accent-border); color: var(--accent); }',
      '.aid-tab-meta { display: inline-flex; align-items: center; gap: 10px; font-size: 12px; color: var(--text-muted); padding-bottom: 8px; flex-wrap: wrap; }',

      /* Quick Setup Onboarding Banner */
      '.aid-setup-banner { background: var(--bg-card); border: 1px solid var(--accent-border); border-left: 3px solid var(--accent); border-radius: 12px; padding: 18px 22px; display: flex; flex-direction: column; gap: 14px; }',
      'html[data-theme="light"] .aid-setup-banner, html[data-theme="light"] .aid-scenario-card, html[data-theme="light"] .aid-workbench-card, html[data-theme="light"] .aid-thread-card, html[data-theme="light"] .aid-prov-card, html[data-theme="light"] .aid-preset-card, html[data-theme="light"] .aid-hist-card { box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }',
      '.aid-setup-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }',
      '.aid-setup-main { display: flex; align-items: flex-start; gap: 12px; flex: 1; min-width: 240px; }',
      '.aid-setup-icon { width: 36px; height: 36px; border-radius: 10px; background: var(--accent-soft); border: 1px solid var(--accent-border); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }',
      '.aid-setup-title { font-family: var(--font-display); font-size: 14.5px; font-weight: 600; color: var(--text-primary); }',
      '.aid-setup-desc { font-size: 12.5px; color: var(--text-secondary); margin-top: 3px; line-height: 1.55; }',
      '.aid-quick-presets { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.aid-quick-preset-btn { height: 32px; padding: 0 12px; border-radius: 8px; font-size: 12px; font-weight: 500; background: var(--bg-inset); border: 1px solid var(--border-default); color: var(--text-primary); display: inline-flex; align-items: center; gap: 6px; transition: all 130ms ease; }',
      '.aid-quick-preset-btn:hover { background: var(--accent-soft); border-color: var(--accent-border); color: var(--accent); }',

      /* 6 One-Click Scenario Cards Grid */
      '.aid-section-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.aid-section-title { font-family: var(--font-display); font-size: 14px; font-weight: 600; color: var(--text-primary); display: inline-flex; align-items: center; gap: 8px; }',
      '.aid-section-sub { font-size: 12px; color: var(--text-muted); }',
      '.aid-scenarios-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }',
      '@media (max-width: 1020px) { .aid-scenarios-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }',
      '@media (max-width: 640px) { .aid-scenarios-grid { grid-template-columns: 1fr; } }',
      '.aid-scenario-card { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 16px 18px; display: flex; flex-direction: column; justify-content: space-between; gap: 12px; cursor: pointer; transition: border-color 140ms ease, background 140ms ease, transform 140ms ease; text-align: left; min-width: 0; }',
      '.aid-scenario-card:hover { border-color: var(--border-strong); }',
      '.aid-scenario-card.is-active { border-color: var(--accent); background: var(--accent-soft); }',
      '.aid-scenario-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }',
      '.aid-scenario-title-wrap { display: flex; align-items: center; gap: 9px; min-width: 0; }',
      '.aid-scenario-icon { width: 32px; height: 32px; border-radius: 8px; background: var(--bg-inset); border: 1px solid var(--border-default); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }',
      '.aid-scenario-icon.is-rose { color: var(--rose); background: var(--rose-soft); border-color: var(--rose-border); }',
      '.aid-scenario-icon.is-amber { color: var(--amber); background: var(--amber-soft); border-color: var(--amber-border); }',
      '.aid-scenario-icon.is-emerald { color: var(--emerald); background: var(--emerald-soft); border-color: var(--emerald-border); }',
      '.aid-scenario-icon.is-violet { color: var(--violet); background: var(--violet-soft); border-color: var(--violet-border); }',
      '.aid-scenario-icon.is-cyan { color: var(--accent); background: var(--accent-soft); border-color: var(--accent-border); }',
      '.aid-scenario-title { font-family: var(--font-display); font-size: 13.5px; font-weight: 600; color: var(--text-primary); line-height: 1.3; }',
      '.aid-scenario-desc { font-size: 12px; color: var(--text-secondary); line-height: 1.55; }',
      '.aid-scenario-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 8px; border-top: 1px solid var(--border-subtle); }',
      '.aid-scenario-mode-code { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); }',
      '.aid-scenario-run-btn { height: 26px; padding: 0 10px; border-radius: 6px; font-size: 11.5px; font-weight: 600; background: var(--bg-elevated); border: 1px solid var(--border-default); color: var(--text-primary); display: inline-flex; align-items: center; gap: 4px; transition: all 130ms ease; }',
      '.aid-scenario-run-btn:hover { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }',

      /* Diagnostic Target & Context Workbench Card */
      '.aid-workbench-card { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 20px 22px; display: flex; flex-direction: column; gap: 16px; }',
      '.aid-ctx-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding-bottom: 14px; border-bottom: 1px solid var(--border-subtle); }',
      '.aid-ctx-selectors { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; flex: 1; min-width: 260px; }',
      '.aid-ctx-field { display: inline-flex; align-items: center; gap: 7px; }',
      '.aid-ctx-field-label { font-size: 12px; color: var(--text-muted); white-space: nowrap; display: inline-flex; align-items: center; gap: 4px; }',
      '.aid-ctx-toolbar .wb-select, .aid-inline-select.wb-select { width: auto; height: 34px; font-size: 12.5px; min-width: 148px; max-width: 250px; flex-shrink: 0; }',
      '.aid-ctx-checks-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.aid-ctx-checks { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }',
      '.aid-check-label { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--text-secondary); cursor: pointer; user-select: none; }',
      '.aid-check-label:hover { color: var(--text-primary); }',
      '.aid-check-label input[type="checkbox"] { width: 14px; height: 14px; accent-color: var(--accent); cursor: pointer; margin: 0; }',
      '.aid-redact-pill { height: 28px; padding: 0 11px; border-radius: 9999px; font-size: 11.5px; font-weight: 500; display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--emerald-border); background: var(--emerald-soft); color: var(--emerald); transition: filter 130ms ease; }',
      '.aid-redact-pill.is-off { border-color: var(--amber-border); background: var(--amber-soft); color: var(--amber); }',
      '.aid-redact-pill:hover { filter: brightness(1.06); }',
      'html[data-theme="light"] .aid-redact-pill:hover, html[data-theme="light"] .aid-scenario-card.is-active:hover, html[data-theme="light"] .aid-quick-preset-btn:hover, html[data-theme="light"] .aid-followup-chip:hover, html[data-theme="light"] .aid-model-chip:hover { filter: brightness(0.96); }',

      '.aid-prompt-box { display: flex; flex-direction: column; gap: 10px; }',
      '.aid-prompt-textarea.wb-textarea { min-height: 104px; font-size: 13px; line-height: 1.6; padding: 11px 13px; }',
      '.aid-prompt-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.aid-prompt-hints { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; color: var(--text-muted); }',
      '.aid-prompt-actions { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }',

      /* Reasoning Loading Card */
      '.aid-loading-card { background: var(--bg-card); border: 1px solid var(--accent-border); border-radius: 12px; padding: 22px 24px; display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }',
      '.aid-loading-left { display: flex; align-items: center; gap: 14px; min-width: 0; }',
      '.aid-spin-badge { width: 40px; height: 40px; border-radius: 10px; background: var(--accent-soft); border: 1px solid var(--accent-border); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }',
      '.aid-spin { animation: aidSpin 1s linear infinite; }',
      '@keyframes aidSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }',
      '.aid-loading-title { font-family: var(--font-display); font-size: 14px; font-weight: 600; color: var(--text-primary); display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.aid-loading-sub { font-size: 12px; color: var(--text-secondary); margin-top: 3px; }',
      '.aid-elapsed-pill { font-family: var(--font-mono); font-size: 13px; font-weight: 600; padding: 5px 12px; border-radius: 9999px; background: var(--accent-soft); border: 1px solid var(--accent-border); color: var(--accent); font-variant-numeric: tabular-nums; }',

      /* Conversation Thread & Safe Markdown Report Viewer */
      '.aid-thread-card { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; }',
      '.aid-thread-header { padding: 16px 22px; background: var(--bg-inset); border-bottom: 1px solid var(--border-subtle); display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.aid-thread-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }',
      '.aid-thread-title { font-family: var(--font-display); font-size: 14.5px; font-weight: 600; color: var(--text-primary); display: inline-flex; align-items: center; gap: 7px; }',
      '.aid-thread-actions { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.aid-thread-body { padding: 20px 24px; display: flex; flex-direction: column; gap: 20px; }',

      '.aid-turn { display: flex; flex-direction: column; gap: 8px; }',
      '.aid-turn-user { align-self: flex-end; max-width: min(860px, 100%); background: var(--bg-inset); border: 1px solid var(--border-default); border-radius: 10px; padding: 12px 16px; }',
      '.aid-turn-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 11.5px; color: var(--text-muted); margin-bottom: 4px; }',
      '.aid-turn-role { font-weight: 600; color: var(--text-secondary); display: inline-flex; align-items: center; gap: 5px; }',
      '.aid-turn-user-text { font-size: 13px; color: var(--text-primary); white-space: pre-wrap; word-break: break-word; line-height: 1.6; }',
      '.aid-turn-ai { background: var(--bg-card); border: 1px solid var(--border-default); border-left: 3px solid var(--accent); border-radius: 10px; padding: 18px 22px; }',

      /* Markdown Typography & Fenced Code Blocks */
      '.aid-md-body { font-size: 13.5px; color: var(--text-primary); line-height: 1.68; display: flex; flex-direction: column; gap: 11px; min-width: 0; }',
      '.aid-md-h { font-family: var(--font-display); font-weight: 600; color: var(--text-primary); line-height: 1.35; margin: 6px 0 2px; }',
      '.aid-md-h1 { font-size: 17px; padding-bottom: 6px; border-bottom: 1px solid var(--border-subtle); }',
      '.aid-md-h2 { font-size: 15.5px; padding-bottom: 4px; border-bottom: 1px solid var(--border-subtle); }',
      '.aid-md-h3 { font-size: 14px; color: var(--accent); }',
      '.aid-md-h4 { font-size: 13.5px; }',
      '.aid-md-p { margin: 0; color: var(--text-primary); word-break: break-word; }',
      '.aid-md-list { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 5px; color: var(--text-primary); }',
      '.aid-md-list li { line-height: 1.62; }',
      '.aid-md-inline-code { font-family: var(--font-mono); font-size: 12px; padding: 1.5px 6px; border-radius: 5px; background: var(--bg-inset); border: 1px solid var(--border-default); color: var(--accent); word-break: break-all; }',
      '.aid-md-callout { margin: 2px 0; padding: 10px 14px; border-radius: 8px; background: var(--bg-inset); border: 1px solid var(--border-default); border-left: 3px solid var(--amber); color: var(--text-secondary); font-size: 12.5px; line-height: 1.6; }',
      '.aid-md-hr { border: none; height: 1px; background: var(--border-subtle); margin: 6px 0; }',
      '.aid-md-table-wrap { width: 100%; overflow-x: auto; border: 1px solid var(--border-default); border-radius: 8px; }',
      '.aid-md-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }',
      '.aid-md-table th { text-align: left; padding: 8px 12px; background: var(--bg-inset); border-bottom: 1px solid var(--border-default); font-family: var(--font-mono); font-size: 11.5px; color: var(--text-secondary); }',
      '.aid-md-table td { padding: 8px 12px; border-bottom: 1px solid var(--border-subtle); color: var(--text-primary); }',
      '.aid-md-table tr:last-child td { border-bottom: none; }',

      '.aid-code-wrap { border: 1px solid var(--border-default); border-radius: 9px; overflow: hidden; background: var(--bg-inset); margin: 4px 0; }',
      '.aid-code-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 6px 12px; background: var(--bg-elevated); border-bottom: 1px solid var(--border-subtle); }',
      '.aid-code-lang { font-family: var(--font-mono); font-size: 11px; font-weight: 600; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; }',
      '.aid-code-copy-btn { height: 24px; padding: 0 9px; border-radius: 5px; font-size: 11.5px; font-weight: 500; color: var(--text-secondary); background: var(--bg-card); border: 1px solid var(--border-default); display: inline-flex; align-items: center; gap: 5px; transition: all 120ms ease; }',
      '.aid-code-copy-btn:hover { border-color: var(--accent-border); color: var(--accent); background: var(--accent-soft); }',
      '.aid-code-pre { margin: 0; padding: 12px 14px; font-family: var(--font-mono); font-size: 12px; line-height: 1.6; color: var(--text-primary); overflow-x: auto; white-space: pre; }',

      /* Multi-Turn Follow-Up Bar */
      '.aid-followup-box { padding: 16px 22px; background: var(--bg-inset); border-top: 1px solid var(--border-subtle); display: flex; flex-direction: column; gap: 10px; }',
      '.aid-followup-chips { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
      '.aid-followup-chip { height: 26px; padding: 0 10px; border-radius: 9999px; font-size: 11.5px; color: var(--text-secondary); background: var(--bg-card); border: 1px solid var(--border-default); transition: all 130ms ease; }',
      '.aid-followup-chip:hover { border-color: var(--accent-border); color: var(--accent); background: var(--accent-soft); }',
      '.aid-followup-row { display: flex; align-items: flex-end; gap: 10px; }',
      '.aid-followup-input.wb-textarea { flex: 1; min-height: 42px; max-height: 140px; padding: 9px 12px; font-size: 13px; resize: vertical; }',

      /* Tab 2: Providers & Presets */
      '.aid-prov-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 14px 18px; border-radius: 10px; background: var(--bg-card); border: 1px solid var(--border-default); }',
      '.aid-prov-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }',
      '@media (max-width: 920px) { .aid-prov-grid { grid-template-columns: 1fr; } }',
      '.aid-prov-card { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 20px 22px; display: flex; flex-direction: column; gap: 14px; min-width: 0; transition: border-color 140ms ease; }',
      '.aid-prov-card:hover { border-color: var(--border-strong); }',
      '.aid-prov-card.is-active { border-color: var(--accent-border); }',
      '.aid-prov-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.aid-prov-id { display: flex; align-items: center; gap: 11px; min-width: 0; }',
      '.aid-prov-avatar { width: 38px; height: 38px; border-radius: 10px; background: var(--accent-soft); border: 1px solid var(--accent-border); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }',
      '.aid-prov-name { font-family: var(--font-display); font-size: 15px; font-weight: 600; color: var(--text-primary); display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.aid-prov-url { font-family: var(--font-mono); font-size: 11.5px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 360px; margin-top: 2px; }',
      '.aid-prov-meta-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; padding: 11px 13px; border-radius: 9px; background: var(--bg-inset); border: 1px solid var(--border-subtle); }',
      '@media (max-width: 540px) { .aid-prov-meta-grid { grid-template-columns: 1fr; } }',
      '.aid-prov-kv { display: flex; flex-direction: column; gap: 5px; min-width: 0; }',
      '.aid-prov-k { font-size: 11px; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; }',
      '.aid-prov-v { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-height: 28px; }',
      '.aid-prov-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding-top: 10px; border-top: 1px solid var(--border-subtle); }',
      '.aid-prov-actions { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }',

      /* 10 Presets Grid */
      '.aid-presets-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px; }',
      '@media (max-width: 1140px) { .aid-presets-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }',
      '@media (max-width: 720px) { .aid-presets-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }',
      '@media (max-width: 480px) { .aid-presets-grid { grid-template-columns: 1fr; } }',
      '.aid-preset-card { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 11px; padding: 14px 15px; display: flex; flex-direction: column; justify-content: space-between; gap: 10px; text-align: left; cursor: pointer; transition: border-color 140ms ease, background 140ms ease; min-width: 0; }',
      '.aid-preset-card:hover { border-color: var(--accent-border); background: var(--bg-elevated); }',
      '.aid-preset-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }',
      '.aid-preset-name { font-family: var(--font-display); font-size: 13px; font-weight: 600; color: var(--text-primary); line-height: 1.3; }',
      '.aid-preset-desc { font-size: 11.5px; color: var(--text-muted); line-height: 1.48; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }',
      '.aid-preset-foot { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding-top: 8px; border-top: 1px solid var(--border-subtle); }',
      '.aid-preset-model { font-family: var(--font-mono); font-size: 10.5px; color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 120px; }',

      /* Tab 3: History Archive */
      '.aid-hist-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.aid-hist-toolbar-left { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 240px; flex-wrap: wrap; }',
      '.aid-search-wrap { position: relative; min-width: 220px; max-width: 340px; flex: 1; }',
      '.aid-search-wrap .material-symbols-outlined { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); font-size: 16px; color: var(--text-muted); pointer-events: none; }',
      '.aid-search-wrap .wb-input { width: 100%; height: 38px; padding-left: 34px; }',
      '.aid-hist-toolbar .wb-select { width: auto; height: 38px; min-width: 150px; flex-shrink: 0; }',
      '.aid-hist-list { display: flex; flex-direction: column; gap: 14px; }',
      '.aid-hist-card { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 18px 22px; display: flex; flex-direction: column; gap: 12px; transition: border-color 140ms ease; }',
      '.aid-hist-card:hover { border-color: var(--border-strong); }',
      '.aid-hist-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.aid-hist-title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.aid-hist-title { font-family: var(--font-display); font-size: 14.5px; font-weight: 600; color: var(--text-primary); }',
      '.aid-hist-ts { font-family: var(--font-mono); font-size: 11.5px; color: var(--text-muted); }',
      '.aid-hist-preview { font-size: 12.5px; color: var(--text-secondary); line-height: 1.6; padding: 10px 13px; border-radius: 8px; background: var(--bg-inset); border: 1px solid var(--border-subtle); }',
      '.aid-hist-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }',
      '.aid-hist-tags { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; color: var(--text-muted); }',

      /* Modal Form Helpers */
      '.aid-modal-form { display: flex; flex-direction: column; gap: 14px; }',
      '.aid-form-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }',
      '@media (max-width: 580px) { .aid-form-grid-2 { grid-template-columns: 1fr; } }',
      '.aid-key-row { display: flex; align-items: center; gap: 8px; }',
      '.aid-key-row .wb-input { flex: 1; }',
      '.aid-vault-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding: 9px 11px; border-radius: 8px; background: var(--bg-inset); border: 1px solid var(--border-subtle); }',
      '.aid-vault-bar .wb-select { width: auto; height: 30px; font-size: 12px; min-width: 190px; flex: 1; }',
      '.aid-model-chips { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 2px; }',
      '.aid-model-chip { height: 26px; padding: 0 9px; border-radius: 6px; font-family: var(--font-mono); font-size: 11.5px; color: var(--text-secondary); background: var(--bg-inset); border: 1px solid var(--border-default); transition: all 120ms ease; }',
      '.aid-model-chip:hover, .aid-model-chip.is-active { border-color: var(--accent-border); color: var(--accent); background: var(--accent-soft); }',
      '.aid-test-banner { padding: 10px 12px; border-radius: 8px; font-size: 12px; line-height: 1.5; display: flex; align-items: flex-start; gap: 8px; }',
      '.aid-test-banner.is-ok { background: var(--emerald-soft); border: 1px solid var(--emerald-border); color: var(--emerald); }',
      '.aid-test-banner.is-err { background: var(--rose-soft); border: 1px solid var(--rose-border); color: var(--rose); }',
      '.aid-modal-footer { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding-top: 12px; border-top: 1px solid var(--border-subtle); margin-top: 4px; flex-wrap: wrap; }',

      /* Empty State */
      '.aid-empty { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 48px 24px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 12px; }',
      '.aid-empty-icon { width: 46px; height: 46px; border-radius: 12px; background: var(--accent-soft); border: 1px solid var(--accent-border); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; }',
      '.aid-empty-title { font-family: var(--font-display); font-size: 15.5px; font-weight: 600; color: var(--text-primary); }',
      '.aid-empty-desc { font-size: 13px; color: var(--text-secondary); max-width: 480px; line-height: 1.6; }'
    ].join('\n');
    document.head.appendChild(style);
  }

  /* ==========================================================================
     Page Controller & Registration
     ========================================================================== */

  var activeApi = null;

  function mountAiDoctor(container, ctx) {
    injectStyles();

    var isUnmounted = false;
    var initParams = (ctx && ctx.routeParams) || {};
    var initialState = ctx.store.getState();
    var initialAiCfg = initialState.aiConfig || {};

    var initServerId = initParams.serverId || initialState.activeServerId || 'srv-self-host';
    var initMcpId = initParams.mcpId || '';
    if (initMcpId) {
      var matchedMcp = (initialState.mcps || []).find(function (m) {
        return m && (m.id === initMcpId || m.slug === initMcpId);
      });
      if (matchedMcp) {
        initMcpId = matchedMcp.id;
        if (matchedMcp.serverId) initServerId = matchedMcp.serverId;
      }
    }

    var initTab = ['diagnose', 'providers', 'history'].indexOf(initParams.tab) >= 0
      ? initParams.tab
      : 'diagnose';
    var initMode = SCENARIO_MAP[initParams.mode]
      ? initParams.mode
      : (initMcpId ? 'mcp' : 'deploy');
    var initPromptRaw = String(initParams.prompt || '');
    var routeErr = String(initParams.errorMessage || '').trim();

    var uiState = {
      activeTab: initTab,
      mode: initMode,
      selectedServerId: initServerId,
      selectedMcpId: initMcpId,
      includeOps: initialAiCfg.defaultIncludeOps !== false,
      includeLogs: initialAiCfg.defaultIncludeLogs !== false,
      includeAudit: initialAiCfg.defaultIncludeAudit !== false,
      promptText: initPromptRaw,
      promptDirty: Boolean(initPromptRaw.trim()) || Boolean(routeErr),
      followUpText: '',
      isDiagnosing: false,
      diagnoseStartedAt: 0,
      elapsedTimer: null,
      testingProviderIds: {},
      currentReportId: '',
      currentTitle: '',
      messages: [],
      lastMeta: null, // { providerName, model, latencyMs, usage, snapshotMeta, savedAt }
      historySearch: '',
      historyModeFilter: 'all'
    };

    function getState() {
      return ctx.store.getState();
    }

    function resolveTargetServer(state) {
      var servers = Array.isArray(state.servers) ? state.servers : [];
      var bySelected = servers.find(function (s) { return s && s.id === uiState.selectedServerId; });
      if (bySelected) return bySelected;
      var byActive = servers.find(function (s) { return s && s.id === state.activeServerId; });
      if (byActive) {
        uiState.selectedServerId = byActive.id;
        return byActive;
      }
      var selfSrv = servers.find(function (s) { return s && (s.isSelfHost || s.id === 'srv-self-host'); }) || servers[0];
      if (selfSrv) {
        uiState.selectedServerId = selfSrv.id;
        return selfSrv;
      }
      return {
        id: 'srv-self-host',
        isSelfHost: true,
        name: 'mcp-relay-server',
        env: 'PROD',
        host: '127.0.0.1',
        gatewayProtocol: 'http',
        gatewayPort: 8443,
        agentState: 'ready'
      };
    }

    function resolveTargetMcp(state, server) {
      if (!uiState.selectedMcpId) return null;
      var mcps = Array.isArray(state.mcps) ? state.mcps : [];
      var found = mcps.find(function (m) { return m && m.id === uiState.selectedMcpId; });
      if (!found || (server && found.serverId && found.serverId !== server.id)) {
        uiState.selectedMcpId = '';
        return null;
      }
      return found;
    }

    function buildDefaultPromptForMode(modeId, state) {
      var srv = resolveTargetServer(state);
      var mcp = resolveTargetMcp(state, srv);
      if (!mcp && modeId === 'mcp') {
        // Pick an anomalous MCP on this server if one exists as helpful context
        var serverMcps = (state.mcps || []).filter(function (m) { return m && m.serverId === srv.id; });
        mcp = serverMcps.find(function (m) { return m.status === 'error' || m.lastError; }) || null;
      }
      var sc = SCENARIO_MAP[modeId] || SCENARIOS[0];
      return sc.buildPrompt({
        server: srv,
        serverName: srv ? srv.name : '主控节点',
        mcp: mcp
      });
    }

    if (!uiState.promptText) {
      uiState.promptText = buildDefaultPromptForMode(uiState.mode, initialState);
    }
    if (routeErr) {
      uiState.promptText = uiState.promptText + '\n\n【捕获到的部署报错详情】：\n' + routeErr;
      uiState.promptDirty = true;
    }

    function stopElapsedTimer() {
      if (uiState.elapsedTimer) {
        global.clearInterval(uiState.elapsedTimer);
        uiState.elapsedTimer = null;
      }
    }

    function startElapsedTimer() {
      stopElapsedTimer();
      uiState.diagnoseStartedAt = Date.now();
      uiState.elapsedTimer = global.setInterval(function () {
        if (isUnmounted) {
          stopElapsedTimer();
          return;
        }
        var el = container.querySelector('[data-aid-elapsed]');
        if (!el) return;
        var sec = ((Date.now() - uiState.diagnoseStartedAt) / 1000).toFixed(1);
        el.textContent = '已推理 ' + sec + 's';
      }, 100);
    }

    /* ---------------- Render: 4-Metric Strip & Sub-Tabs ---------------- */

    function renderMetricStrip(state, anomalies) {
      var aiCfg = state.aiConfig || {};
      var providers = Array.isArray(aiCfg.providers) ? aiCfg.providers : [];
      var activeProv = getActiveProvider(state);
      var activeReady = isProviderReady(activeProv);

      // Metric 1: Active Model
      var m1ValHtml;
      var m1SubHtml;
      if (activeProv && activeReady) {
        var testBadge = '';
        if (activeProv.lastTestOk === true) {
          testBadge = '<span class="wb-badge wb-badge-emerald">' +
            (activeProv.lastLatencyMs ? (activeProv.lastLatencyMs + 'ms · ') : '') + '已验证</span>';
        } else if (activeProv.lastTestOk === false) {
          testBadge = '<span class="wb-badge wb-badge-rose">连通异常</span>';
        } else {
          testBadge = '<span class="wb-badge wb-badge-neutral">就绪</span>';
        }
        m1ValHtml =
          '<div class="aid-metric-val-row">' +
            '<span class="wb-dot wb-dot-emerald"></span>' +
            '<span class="aid-metric-val">' + esc(activeProv.name) + '</span>' +
          '</div>';
        m1SubHtml =
          '<span class="wb-badge wb-badge-cyan">' + esc(activeProv.model || 'default') + '</span>' +
          testBadge;
      } else {
        m1ValHtml = '<div class="aid-metric-val is-muted">未配置 · 点击设置</div>';
        m1SubHtml = '<span style="color:var(--accent);font-weight:500">支持 DeepSeek / Qwen / OpenAI / Gemini →</span>';
      }

      // Metric 2: Configured AI Channels
      var protoCounts = {};
      providers.forEach(function (p) {
        if (!p) return;
        var pm = getProtocolMeta(p.protocol);
        protoCounts[pm.shortLabel] = (protoCounts[pm.shortLabel] || 0) + 1;
      });
      var protoTagsHtml = Object.keys(protoCounts).length
        ? Object.keys(protoCounts).map(function (k) {
            return '<span class="wb-badge wb-badge-neutral">' + esc(k) + ' ×' + protoCounts[k] + '</span>';
          }).join('')
        : '<span>支持 10 种主流云端与本地渠道</span>';

      // Metric 3: Potential Anomalies
      var anomCount = anomalies.totalPotential;
      var anomTone = anomalies.badgeCount > 0 ? ' is-rose' : (anomCount > 0 ? ' is-amber' : ' is-emerald');
      var anomParts = [];
      if (anomalies.anomalousMcps.length > 0) anomParts.push(anomalies.anomalousMcps.length + ' 实例异常');
      if (anomalies.failedAudits.length > 0) anomParts.push(anomalies.failedAudits.length + ' 错误审计');
      var expTotal = anomalies.expiredSecrets.length + anomalies.expiringSecrets.length;
      if (expTotal > 0) anomParts.push(expTotal + ' 密钥临期/过期');
      var anomSub = anomParts.length ? anomParts.join(' · ') : '节点、MCP 实例与密钥均健康';

      // Metric 4: Historical Reports
      var reports = Array.isArray(state.aiReports) ? state.aiReports : [];
      var latestRep = reports[0] || null;
      var repSub = latestRep
        ? ('最近归档：' + formatRelative(latestRep.ts) + ' · ' + (latestRep.model || 'AI'))
        : '服务端实时持久化归档报告';

      return (
        '<div class="aid-metric-strip">' +
          '<div class="aid-metric-item is-clickable" data-aid-switch-tab="providers" title="点击管理模型与 API Key">' +
            '<div class="aid-metric-label">' +
              '<span>当前激活诊断模型</span>' +
              '<span class="material-symbols-outlined" style="font-size:14px">chevron_right</span>' +
            '</div>' +
            m1ValHtml +
            '<div class="aid-metric-sub">' + m1SubHtml + '</div>' +
          '</div>' +

          '<div class="aid-metric-item is-clickable" data-aid-switch-tab="providers" title="点击查看已配置 AI 渠道">' +
            '<div class="aid-metric-label"><span>已配置 AI 渠道</span></div>' +
            '<div class="aid-metric-val is-lg' + (providers.length > 0 ? ' is-accent' : '') + '">' + providers.length + '</div>' +
            '<div class="aid-metric-sub">' + protoTagsHtml + '</div>' +
          '</div>' +

          '<div class="aid-metric-item is-clickable" data-aid-focus-anomalies title="点击进入异常诊断工作台">' +
            '<div class="aid-metric-label"><span>检测到的潜在异常</span></div>' +
            '<div class="aid-metric-val is-lg' + anomTone + '">' + anomCount + '</div>' +
            '<div class="aid-metric-sub"><span>' + esc(anomSub) + '</span></div>' +
          '</div>' +

          '<div class="aid-metric-item is-clickable" data-aid-switch-tab="history" title="点击查看历史诊断归档">' +
            '<div class="aid-metric-label">' +
              '<span>历史诊断归档</span>' +
              '<span class="material-symbols-outlined" style="font-size:14px">chevron_right</span>' +
            '</div>' +
            '<div class="aid-metric-val is-lg">' + reports.length + '</div>' +
            '<div class="aid-metric-sub"><span>' + esc(repSub) + '</span></div>' +
          '</div>' +
        '</div>'
      );
    }

    function renderSubTabs(state) {
      var providersCount = (state.aiConfig && Array.isArray(state.aiConfig.providers)) ? state.aiConfig.providers.length : 0;
      var reportsCount = Array.isArray(state.aiReports) ? state.aiReports.length : 0;
      var srv = resolveTargetServer(state);

      return (
        '<div class="aid-tab-bar">' +
          '<div class="aid-tabs" role="tablist">' +
            '<button type="button" class="aid-tab' + (uiState.activeTab === 'diagnose' ? ' is-active' : '') + '" data-aid-switch-tab="diagnose" role="tab" aria-selected="' + (uiState.activeTab === 'diagnose' ? 'true' : 'false') + '">' +
              '<span class="material-symbols-outlined" style="font-size:17px">psychology</span>' +
              '<span>智能诊断工作台</span>' +
            '</button>' +
            '<button type="button" class="aid-tab' + (uiState.activeTab === 'providers' ? ' is-active' : '') + '" data-aid-switch-tab="providers" role="tab" aria-selected="' + (uiState.activeTab === 'providers' ? 'true' : 'false') + '">' +
              '<span class="material-symbols-outlined" style="font-size:17px">key</span>' +
              '<span>模型与 API Key 配置</span>' +
              '<span class="aid-tab-count">' + providersCount + '</span>' +
            '</button>' +
            '<button type="button" class="aid-tab' + (uiState.activeTab === 'history' ? ' is-active' : '') + '" data-aid-switch-tab="history" role="tab" aria-selected="' + (uiState.activeTab === 'history' ? 'true' : 'false') + '">' +
              '<span class="material-symbols-outlined" style="font-size:17px">history</span>' +
              '<span>历史诊断归档</span>' +
              '<span class="aid-tab-count">' + reportsCount + '</span>' +
            '</button>' +
          '</div>' +
          '<div class="aid-tab-meta">' +
            '<span style="display:inline-flex;align-items:center;gap:6px">' +
              '<span class="material-symbols-outlined" style="font-size:15px;color:var(--accent)">dns</span>' +
              '<span>诊断目标：<strong style="color:var(--text-primary)">' + esc(srv ? srv.name : '未选择') + '</strong></span>' +
            '</span>' +
          '</div>' +
        '</div>'
      );
    }

    /* ---------------- Render: Tab 1 (Intelligent Diagnostics Workspace) ---------------- */

    function renderQuickSetupBanner(state) {
      var providers = (state.aiConfig && Array.isArray(state.aiConfig.providers)) ? state.aiConfig.providers : [];
      var hasReadyProvider = providers.some(isProviderReady);
      if (hasReadyProvider) return '';

      var quickBtnsHtml = QUICK_BANNER_PRESETS.map(function (qp) {
        return (
          '<button type="button" class="aid-quick-preset-btn" data-aid-quick-preset="' + esc(qp.id) + '">' +
            '<span class="material-symbols-outlined" style="font-size:15px;color:var(--accent)">add_circle</span>' +
            '<span>' + esc(qp.label) + '</span>' +
          '</button>'
        );
      }).join('');

      return (
        '<div class="aid-setup-banner">' +
          '<div class="aid-setup-head">' +
            '<div class="aid-setup-main">' +
              '<div class="aid-setup-icon">' +
                '<span class="material-symbols-outlined" style="font-size:20px">auto_awesome</span>' +
              '</div>' +
              '<div>' +
                '<div class="aid-setup-title">欢迎启用 AI 智能运维诊断 — 30 秒快速接入大模型 API Key</div>' +
                '<div class="aid-setup-desc">点击下方任一主流模型预设即可填入或绑定 <code class="aid-md-inline-code">${VAULT.*}</code> 保险库密钥；所有请求均由服务端代理发起（无跨域限制），并在发送前自动脱敏服务器敏感凭据。</div>' +
              '</div>' +
            '</div>' +
            '<button type="button" class="wb-btn wb-btn-sm" data-aid-quick-preset="ollama">' +
              '<span class="material-symbols-outlined">terminal</span>' +
              '<span>Ollama 本地免密</span>' +
            '</button>' +
          '</div>' +
          '<div class="aid-quick-presets">' + quickBtnsHtml + '</div>' +
        '</div>'
      );
    }

    function renderScenarioCards() {
      var cardsHtml = SCENARIOS.map(function (sc) {
        var isActive = uiState.mode === sc.id;
        return (
          '<div class="aid-scenario-card' + (isActive ? ' is-active' : '') + '" data-aid-select-scenario="' + esc(sc.id) + '" role="button" tabindex="0">' +
            '<div style="display:flex;flex-direction:column;gap:8px">' +
              '<div class="aid-scenario-top">' +
                '<div class="aid-scenario-title-wrap">' +
                  '<span class="aid-scenario-icon is-' + esc(sc.tone) + '">' +
                    '<span class="material-symbols-outlined" style="font-size:18px">' + esc(sc.icon) + '</span>' +
                  '</span>' +
                  '<div class="aid-scenario-title">' + esc(sc.emoji + ' ' + sc.title) + '</div>' +
                '</div>' +
                (isActive ? '<span class="wb-badge wb-badge-cyan">当前场景</span>' : '') +
              '</div>' +
              '<div class="aid-scenario-desc">' + esc(sc.desc) + '</div>' +
            '</div>' +
            '<div class="aid-scenario-foot">' +
              '<span class="aid-scenario-mode-code">mode: ' + esc(sc.id) + '</span>' +
              '<button type="button" class="aid-scenario-run-btn" data-aid-run-scenario="' + esc(sc.id) + '" ' + (uiState.isDiagnosing ? 'disabled' : '') + '>' +
                '<span class="material-symbols-outlined" style="font-size:14px">bolt</span>' +
                '<span>立即诊断</span>' +
              '</button>' +
            '</div>' +
          '</div>'
        );
      }).join('');

      return (
        '<div style="display:flex;flex-direction:column;gap:12px">' +
          '<div class="aid-section-head">' +
            '<div class="aid-section-title">' +
              '<span class="material-symbols-outlined" style="font-size:17px;color:var(--accent)">troubleshoot</span>' +
              '<span>一键诊断场景（点击卡片预填排障提示词，或点击「立即诊断」直接执行）</span>' +
            '</div>' +
          '</div>' +
          '<div class="aid-scenarios-grid">' + cardsHtml + '</div>' +
        '</div>'
      );
    }

    function renderDiagnosticWorkbench(state) {
      var servers = Array.isArray(state.servers) ? state.servers : [];
      var targetSrv = resolveTargetServer(state);
      var serverMcps = (Array.isArray(state.mcps) ? state.mcps : []).filter(function (m) {
        return m && (!targetSrv || m.serverId === targetSrv.id);
      });
      resolveTargetMcp(state, targetSrv);

      var aiCfg = state.aiConfig || {};
      var providers = Array.isArray(aiCfg.providers) ? aiCfg.providers : [];
      var activeProv = getActiveProvider(state);
      var autoRedact = aiCfg.autoRedactSecrets !== false;

      var serverOptsHtml = servers.length
        ? servers.map(function (s) {
            var tag = (s.isSelfHost || s.id === 'srv-self-host') ? ' [本机主控]' : (' [' + (s.env || 'NODE') + ']');
            return '<option value="' + esc(s.id) + '"' + (targetSrv && s.id === targetSrv.id ? ' selected' : '') + '>' +
              esc(s.name + tag) + '</option>';
          }).join('')
        : '<option value="srv-self-host">mcp-relay-server [本机主控]</option>';

      var mcpOptsHtml = '<option value="">全部实例（全局节点诊断 · ' + serverMcps.length + ' 个）</option>' +
        serverMcps.map(function (m) {
          var statusFlag = (m.status === 'error' || m.lastError)
            ? ' ⚠ 异常'
            : (m.status === 'running' ? ' ● 运行中' : ' ○ 已停止');
          return '<option value="' + esc(m.id) + '"' + (uiState.selectedMcpId === m.id ? ' selected' : '') + '>' +
            esc(m.name + statusFlag) + '</option>';
        }).join('');

      var providerOptsHtml = providers.length
        ? providers.map(function (p) {
            return '<option value="' + esc(p.id) + '"' + (activeProv && p.id === activeProv.id ? ' selected' : '') + '>' +
              esc(p.name + ' · ' + (p.model || 'default')) + '</option>';
          }).join('')
        : '<option value="">未配置模型渠道（点击右侧新增）</option>';

      var scMeta = getScenarioMeta(uiState.mode);

      return (
        '<div class="aid-workbench-card">' +
          '<div class="aid-ctx-toolbar">' +
            '<div class="aid-ctx-selectors">' +
              '<div class="aid-ctx-field">' +
                '<span class="aid-ctx-field-label"><span class="material-symbols-outlined" style="font-size:15px">dns</span>目标节点</span>' +
                '<select class="wb-select" data-aid-select-server aria-label="目标服务器节点">' + serverOptsHtml + '</select>' +
              '</div>' +
              '<div class="aid-ctx-field">' +
                '<span class="aid-ctx-field-label"><span class="material-symbols-outlined" style="font-size:15px">deployed_code</span>诊断实例</span>' +
                '<select class="wb-select" data-aid-select-mcp aria-label="目标 MCP 实例">' + mcpOptsHtml + '</select>' +
              '</div>' +
              '<div class="aid-ctx-field">' +
                '<span class="aid-ctx-field-label"><span class="material-symbols-outlined" style="font-size:15px">smart_toy</span>诊断模型</span>' +
                '<select class="wb-select" data-aid-select-provider aria-label="当前 AI 模型渠道">' + providerOptsHtml + '</select>' +
                (providers.length === 0
                  ? '<button type="button" class="wb-btn wb-btn-sm" data-aid-open-add-provider><span class="material-symbols-outlined">add</span><span>配置</span></button>'
                  : '') +
              '</div>' +
            '</div>' +
            '<span class="wb-badge wb-badge-' + esc(scMeta.tone || 'cyan') + '">' +
              '<span class="material-symbols-outlined" style="font-size:13px">' + esc(scMeta.icon) + '</span>' +
              '<span>' + esc(scMeta.shortLabel) + '</span>' +
            '</span>' +
          '</div>' +

          '<div class="aid-ctx-checks-bar">' +
            '<div class="aid-ctx-checks">' +
              '<span style="font-size:12px;color:var(--text-muted);font-weight:500">附带诊断上下文：</span>' +
              '<label class="aid-check-label">' +
                '<input type="checkbox" data-aid-ctx-toggle="includeOps"' + (uiState.includeOps ? ' checked' : '') + ' />' +
                '<span>服务端资源与 Swap 快照</span>' +
              '</label>' +
              '<label class="aid-check-label">' +
                '<input type="checkbox" data-aid-ctx-toggle="includeLogs"' + (uiState.includeLogs ? ' checked' : '') + ' />' +
                '<span>实例运行日志</span>' +
              '</label>' +
              '<label class="aid-check-label">' +
                '<input type="checkbox" data-aid-ctx-toggle="includeAudit"' + (uiState.includeAudit ? ' checked' : '') + ' />' +
                '<span>最近错误审计</span>' +
              '</label>' +
            '</div>' +
            '<button type="button" class="aid-redact-pill' + (autoRedact ? '' : ' is-off') + '" data-aid-toggle-redact title="点击切换发送给大模型前的敏感凭据自动脱敏开关">' +
              '<span class="material-symbols-outlined" style="font-size:14px">shield_lock</span>' +
              '<span>🛡️ 密钥与 Token 自动脱敏：' + (autoRedact ? '已开启' : '已关闭') + '</span>' +
            '</button>' +
          '</div>' +

          '<div class="aid-prompt-box">' +
            '<textarea class="wb-textarea aid-prompt-textarea" data-aid-prompt-input placeholder="输入需要 AI 排查的报错信息、部署日志现象或 Linux / MCP 运维问题（支持 Ctrl + Enter 立即开始诊断）...">' +
              esc(uiState.promptText) +
            '</textarea>' +
            '<div class="aid-prompt-footer">' +
              '<div class="aid-prompt-hints">' +
                '<span>快捷键 <span class="wb-kbd">Ctrl</span> + <span class="wb-kbd">Enter</span> 提交</span>' +
                '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-aid-reset-prompt>' +
                  '<span class="material-symbols-outlined">refresh</span>' +
                  '<span>重置场景提示词</span>' +
                '</button>' +
                (uiState.messages.length > 0
                  ? '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-aid-new-session>' +
                      '<span class="material-symbols-outlined">add</span>' +
                      '<span>开启新诊断会话</span>' +
                    '</button>'
                  : '') +
              '</div>' +
              '<div class="aid-prompt-actions">' +
                '<button type="button" class="wb-btn wb-btn-primary" data-aid-start-diagnosis ' + (uiState.isDiagnosing ? 'disabled' : '') + '>' +
                  '<span class="material-symbols-outlined' + (uiState.isDiagnosing ? ' aid-spin' : '') + '">' + (uiState.isDiagnosing ? 'progress_activity' : 'auto_awesome') + '</span>' +
                  '<span>' + (uiState.isDiagnosing ? '正在深度推理诊断中...' : '开始 AI 深度诊断') + '</span>' +
                '</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>'
      );
    }

    function renderLoadingBanner(state) {
      if (!uiState.isDiagnosing) return '';
      var activeProv = getActiveProvider(state);
      var autoRedact = !(state && state.aiConfig && state.aiConfig.autoRedactSecrets === false);
      var elapsedSec = uiState.diagnoseStartedAt
        ? ((Date.now() - uiState.diagnoseStartedAt) / 1000).toFixed(1)
        : '0.0';
      var ctxParts = [];
      if (uiState.includeOps) ctxParts.push('节点内存/Swap/磁盘快照');
      if (uiState.includeLogs) ctxParts.push('MCP 实例与控制台日志');
      if (uiState.includeAudit) ctxParts.push('最近错误审计流');

      return (
        '<div class="aid-loading-card" role="status" aria-live="polite">' +
          '<div class="aid-loading-left">' +
            '<div class="aid-spin-badge">' +
              '<span class="material-symbols-outlined aid-spin" style="font-size:22px">progress_activity</span>' +
            '</div>' +
            '<div>' +
              '<div class="aid-loading-title">' +
                '<span>AI 正在采集实时快照并深度推理排障方案…</span>' +
                (activeProv
                  ? '<span class="wb-badge wb-badge-cyan">' + esc(activeProv.name + ' · ' + (activeProv.model || '')) + '</span>'
                  : '') +
              '</div>' +
              '<div class="aid-loading-sub">' +
                '已附带：' + esc(ctxParts.length ? ctxParts.join(' + ') : '纯对话上下文') +
                (autoRedact ? ' · 敏感密钥脱敏保护已生效' : ' · 自动脱敏已关闭（发送原始上下文）') +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="aid-elapsed-pill" data-aid-elapsed>已推理 ' + esc(elapsedSec) + 's</div>' +
        '</div>'
      );
    }

    function renderConversationThread(state) {
      if (!uiState.messages.length) return '';

      var scMeta = getScenarioMeta(uiState.mode);
      var srv = resolveTargetServer(state);
      var mcp = resolveTargetMcp(state, srv);
      var meta = uiState.lastMeta || {};
      var isSaved = Boolean(
        uiState.currentReportId &&
        (state.aiReports || []).some(function (r) { return r && r.id === uiState.currentReportId; })
      );

      var turnsHtml = uiState.messages.map(function (msg, idx) {
        if (!msg) return '';
        if (msg.role === 'user') {
          return (
            '<div class="aid-turn aid-turn-user">' +
              '<div class="aid-turn-head">' +
                '<span class="aid-turn-role">' +
                  '<span class="material-symbols-outlined" style="font-size:14px">terminal</span>' +
                  '<span>' + (idx === 0 ? '诊断指令' : '运维追问') + '</span>' +
                '</span>' +
                (msg.ts ? '<span>' + esc(formatRelative(msg.ts)) + '</span>' : '') +
              '</div>' +
              '<div class="aid-turn-user-text">' + esc(msg.content || '') + '</div>' +
            '</div>'
          );
        }

        var encodedReply = encodeURIComponent(String(msg.content || ''));
        return (
          '<div class="aid-turn aid-turn-ai">' +
            '<div class="aid-turn-head" style="padding-bottom:8px;margin-bottom:10px;border-bottom:1px solid var(--border-subtle)">' +
              '<span class="aid-turn-role" style="color:var(--accent)">' +
                '<span class="material-symbols-outlined" style="font-size:16px">psychology</span>' +
                '<span>' + esc((msg.model || meta.model || 'AI 诊断引擎') + (idx <= 1 ? ' · 深度诊断报告' : ' · 追问解答')) + '</span>' +
                (msg.latencyMs ? '<span class="wb-badge wb-badge-neutral">' + Number(msg.latencyMs) + 'ms</span>' : '') +
              '</span>' +
              '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-aid-copy-code="' + esc(encodedReply) + '" title="复制本条回答 Markdown">' +
                '<span class="material-symbols-outlined" style="font-size:14px">content_copy</span>' +
                '<span>复制回答</span>' +
              '</button>' +
            '</div>' +
            '<div class="aid-md-body">' + renderSafeMarkdown(msg.content || '') + '</div>' +
          '</div>'
        );
      }).join('');

      var followChipsHtml = FOLLOW_UP_CHIPS.map(function (chip) {
        return (
          '<button type="button" class="aid-followup-chip" data-aid-followup-chip="' + esc(chip) + '" ' + (uiState.isDiagnosing ? 'disabled' : '') + '>' +
            esc(chip) +
          '</button>'
        );
      }).join('');

      return (
        '<div class="aid-thread-card" id="aid-thread-anchor">' +
          '<div class="aid-thread-header">' +
            '<div class="aid-thread-meta">' +
              '<span class="aid-thread-title">' +
                '<span class="material-symbols-outlined" style="font-size:18px;color:var(--accent)">' + esc(scMeta.icon) + '</span>' +
                '<span>' + esc(uiState.currentTitle || (scMeta.title + '报告')) + '</span>' +
              '</span>' +
              '<span class="wb-badge wb-badge-neutral">' + esc(srv ? srv.name : '主控节点') + '</span>' +
              (mcp ? '<span class="wb-badge wb-badge-cyan">' + esc(mcp.name) + '</span>' : '') +
              (meta.model ? '<span class="wb-badge wb-badge-violet">' + esc(meta.model) + '</span>' : '') +
              (meta.latencyMs ? '<span class="wb-badge wb-badge-emerald">' + Number(meta.latencyMs) + 'ms</span>' : '') +
              (isSaved ? '<span class="wb-badge wb-badge-emerald"><span class="material-symbols-outlined" style="font-size:12px">verified</span>已归档</span>' : '') +
            '</div>' +
            '<div class="aid-thread-actions">' +
              '<button type="button" class="wb-btn wb-btn-sm" data-aid-save-report>' +
                '<span class="material-symbols-outlined">save</span>' +
                '<span>' + (isSaved ? '更新诊断归档' : '保存至诊断归档') + '</span>' +
              '</button>' +
              '<button type="button" class="wb-btn wb-btn-sm" data-aid-copy-full-report>' +
                '<span class="material-symbols-outlined">content_copy</span>' +
                '<span>复制完整报告 (Markdown)</span>' +
              '</button>' +
              '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-aid-new-session title="清空当前对话并开启新会话">' +
                '<span class="material-symbols-outlined">close</span>' +
                '<span>清空会话</span>' +
              '</button>' +
            '</div>' +
          '</div>' +

          '<div class="aid-thread-body">' + turnsHtml + '</div>' +

          '<div class="aid-followup-box">' +
            '<div class="aid-followup-chips">' +
              '<span style="font-size:11.5px;color:var(--text-muted)">快捷追问：</span>' +
              followChipsHtml +
            '</div>' +
            '<div class="aid-followup-row">' +
              '<textarea class="wb-textarea aid-followup-input" rows="2" data-aid-followup-input placeholder="继续追问 AI...（例如：请给我具体的排障命令或配置示例，按 Ctrl + Enter 发送）" ' + (uiState.isDiagnosing ? 'disabled' : '') + '>' +
                esc(uiState.followUpText) +
              '</textarea>' +
              '<button type="button" class="wb-btn wb-btn-primary" data-aid-send-followup ' + (uiState.isDiagnosing ? 'disabled' : '') + '>' +
                '<span class="material-symbols-outlined">send</span>' +
                '<span>发送追问</span>' +
              '</button>' +
            '</div>' +
          '</div>' +
        '</div>'
      );
    }

    function renderDiagnosePane(state) {
      return (
        '<div style="display:flex;flex-direction:column;gap:20px">' +
          renderQuickSetupBanner(state) +
          renderScenarioCards() +
          renderDiagnosticWorkbench(state) +
          renderLoadingBanner(state) +
          renderConversationThread(state) +
        '</div>'
      );
    }

    /* ---------------- Render: Tab 2 (Model & API Key Providers) ---------------- */

    function renderProvidersPane(state) {
      var aiCfg = state.aiConfig || {};
      var providers = Array.isArray(aiCfg.providers) ? aiCfg.providers : [];
      var activeId = aiCfg.activeProviderId || (providers[0] && providers[0].id) || '';
      var secrets = Array.isArray(state.vaultSecrets) ? state.vaultSecrets : [];
      var secretKeyMap = {};
      secrets.forEach(function (s) {
        if (s && s.key) secretKeyMap[s.key] = s;
      });

      var configuredPresets = {};
      providers.forEach(function (p) {
        if (p && p.preset) configuredPresets[p.preset] = (configuredPresets[p.preset] || 0) + 1;
      });

      var presetsHtml = PROVIDER_PRESETS.map(function (pr) {
        var pm = getProtocolMeta(pr.protocol);
        var addedCount = configuredPresets[pr.id] || 0;
        return (
          '<button type="button" class="aid-preset-card" data-aid-quick-preset="' + esc(pr.id) + '">' +
            '<div style="display:flex;flex-direction:column;gap:6px">' +
              '<div class="aid-preset-top">' +
                '<span class="wb-badge wb-badge-' + esc(pm.tone) + '" style="font-size:10px;padding:1px 6px">' + esc(pm.shortLabel) + '</span>' +
                (addedCount > 0
                  ? '<span class="wb-badge wb-badge-emerald" style="font-size:10px;padding:1px 6px">已接入 ×' + addedCount + '</span>'
                  : '<span style="font-size:11px;color:var(--accent);font-weight:500">+ 接入</span>') +
              '</div>' +
              '<div class="aid-preset-name">' + esc(pr.name) + '</div>' +
              '<div class="aid-preset-desc">' + esc(pr.desc) + '</div>' +
            '</div>' +
            '<div class="aid-preset-foot">' +
              '<span class="aid-preset-model" title="' + esc(pr.models.join(', ')) + '">' + esc(pr.models[0]) + '</span>' +
              '<span class="material-symbols-outlined" style="font-size:15px;color:var(--accent)">add_circle</span>' +
            '</div>' +
          '</button>'
        );
      }).join('');

      var cardsHtml;
      if (!providers.length) {
        cardsHtml =
          '<div class="aid-empty">' +
            '<div class="aid-empty-icon"><span class="material-symbols-outlined" style="font-size:24px">key</span></div>' +
            '<div class="aid-empty-title">尚未配置任何 AI 模型渠道</div>' +
            '<div class="aid-empty-desc">点击上方 10 款主流模型预设卡片（如 DeepSeek、通义千问、硅基流动、OpenAI、Gemini、Claude 或本地 Ollama）即可一键添加并测试连通性。</div>' +
            '<button type="button" class="wb-btn wb-btn-primary" data-aid-open-add-provider>' +
              '<span class="material-symbols-outlined">add</span>' +
              '<span>新增自定义 AI 模型渠道</span>' +
            '</button>' +
          '</div>';
      } else {
        cardsHtml = '<div class="aid-prov-grid">' + providers.map(function (p) {
          var isDefault = p.id === activeId;
          var pm = getProtocolMeta(p.protocol);
          var keyMeta = maskApiKeyDisplay(p.apiKey);
          var isTesting = Boolean(uiState.testingProviderIds[p.id]);

          // Build model candidate list (provider.models + preset models + current model)
          var presetDef = PRESET_MAP[p.preset] || null;
          var modelSet = [];
          var pushUnique = function (mName) {
            var clean = String(mName || '').trim();
            if (clean && modelSet.indexOf(clean) === -1) modelSet.push(clean);
          };
          pushUnique(p.model);
          if (Array.isArray(p.models)) p.models.forEach(pushUnique);
          if (presetDef && Array.isArray(presetDef.models)) presetDef.models.forEach(pushUnique);

          var keyBadgeHtml;
          if (keyMeta.kind === 'vault') {
            var vaultExists = !keyMeta.vaultKey || Boolean(secretKeyMap[keyMeta.vaultKey]);
            keyBadgeHtml = vaultExists
              ? '<span class="wb-badge wb-badge-emerald" title="已安全绑定密钥保险库引用"><span class="material-symbols-outlined" style="font-size:13px">shield_lock</span>' + esc(keyMeta.text) + '</span>'
              : '<span class="wb-badge wb-badge-amber" title="密钥保险库中尚未创建该引用 Key"><span class="material-symbols-outlined" style="font-size:13px">warning</span>' + esc(keyMeta.text) + ' (待创建)</span>';
          } else if (keyMeta.kind === 'masked') {
            keyBadgeHtml =
              '<span class="wb-badge wb-badge-neutral">' + esc(keyMeta.text) + '</span>' +
              '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" style="height:24px;padding:0 7px;font-size:11px;color:var(--accent)" data-aid-prov-to-vault="' + esc(p.id) + '" title="一键将该明文 API Key 加密存入密钥保险库并替换为 ${VAULT.*}">' +
                '<span class="material-symbols-outlined" style="font-size:13px">shield_lock</span>' +
                '<span>存入保险库</span>' +
              '</button>';
          } else if (isLocalNoAuthProvider(p)) {
            keyBadgeHtml = '<span class="wb-badge wb-badge-cyan">本地免密直连</span>';
          } else {
            keyBadgeHtml = '<span class="wb-badge wb-badge-rose">未填写 API Key</span>';
          }

          var modelControlHtml = modelSet.length > 1
            ? '<select class="wb-select aid-inline-select" style="height:28px;font-size:12px;font-family:var(--font-mono);min-width:150px;max-width:240px" data-aid-prov-quick-model="' + esc(p.id) + '" aria-label="快速切换模型">' +
                modelSet.map(function (mId) {
                  return '<option value="' + esc(mId) + '"' + (mId === p.model ? ' selected' : '') + '>' + esc(mId) + '</option>';
                }).join('') +
              '</select>'
            : '<span class="wb-badge wb-badge-cyan">' + esc(p.model || '未指定') + '</span>';

          var testStatusHtml;
          if (p.lastTestOk === true) {
            testStatusHtml =
              '<span class="wb-badge wb-badge-emerald" title="最近测试：' + esc(formatTimestamp(p.lastTestedAt)) + '">' +
                '<span class="wb-dot wb-dot-emerald"></span>' +
                '<span>' + (p.lastLatencyMs ? (p.lastLatencyMs + 'ms · ') : '') + '连通正常</span>' +
              '</span>';
          } else if (p.lastTestOk === false) {
            testStatusHtml =
              '<span class="wb-badge wb-badge-rose" title="最近测试失败：' + esc(formatTimestamp(p.lastTestedAt)) + '">' +
                '<span class="wb-dot wb-dot-rose"></span>' +
                '<span>连接失败</span>' +
              '</span>';
          } else {
            testStatusHtml = '<span class="wb-badge wb-badge-neutral">未测试</span>';
          }

          return (
            '<div class="aid-prov-card' + (isDefault ? ' is-active' : '') + '">' +
              '<div class="aid-prov-head">' +
                '<div class="aid-prov-id">' +
                  '<div class="aid-prov-avatar">' +
                    '<span class="material-symbols-outlined" style="font-size:20px">smart_toy</span>' +
                  '</div>' +
                  '<div style="min-width:0">' +
                    '<div class="aid-prov-name">' +
                      '<span>' + esc(p.name) + '</span>' +
                      (isDefault ? '<span class="wb-badge wb-badge-cyan">当前默认</span>' : '') +
                      '<span class="wb-badge wb-badge-' + esc(pm.tone) + '">' + esc(pm.shortLabel) + '</span>' +
                    '</div>' +
                    '<div class="aid-prov-url" title="' + esc(p.baseUrl) + '">' + esc(p.baseUrl || '默认端点') + '</div>' +
                  '</div>' +
                '</div>' +
                testStatusHtml +
              '</div>' +

              '<div class="aid-prov-meta-grid">' +
                '<div class="aid-prov-kv">' +
                  '<span class="aid-prov-k">API Key 凭据状态</span>' +
                  '<div class="aid-prov-v">' + keyBadgeHtml + '</div>' +
                '</div>' +
                '<div class="aid-prov-kv">' +
                  '<span class="aid-prov-k">当前推理模型 (Model)</span>' +
                  '<div class="aid-prov-v">' + modelControlHtml + '</div>' +
                '</div>' +
              '</div>' +

              '<div class="aid-prov-foot">' +
                '<span style="font-family:var(--font-mono);font-size:11px;color:var(--text-muted)">temp: ' +
                  esc(p.temperature !== undefined ? p.temperature : 0.2) +
                '</span>' +
                '<div class="aid-prov-actions">' +
                  '<button type="button" class="wb-btn wb-btn-sm" data-aid-prov-act="test" data-prov-id="' + esc(p.id) + '" ' + (isTesting ? 'disabled' : '') + '>' +
                    '<span class="material-symbols-outlined' + (isTesting ? ' aid-spin' : '') + '">' + (isTesting ? 'progress_activity' : 'network_check') + '</span>' +
                    '<span>' + (isTesting ? '测速中...' : '测试连通性') + '</span>' +
                  '</button>' +
                  (!isDefault
                    ? '<button type="button" class="wb-btn wb-btn-sm" data-aid-prov-act="set-default" data-prov-id="' + esc(p.id) + '">' +
                        '<span class="material-symbols-outlined">check_circle</span>' +
                        '<span>设为当前默认</span>' +
                      '</button>'
                    : '') +
                  '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-aid-prov-act="edit" data-prov-id="' + esc(p.id) + '">' +
                    '<span class="material-symbols-outlined">edit</span>' +
                    '<span>编辑</span>' +
                  '</button>' +
                  '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" style="color:var(--rose)" data-aid-prov-act="delete" data-prov-id="' + esc(p.id) + '">' +
                    '<span class="material-symbols-outlined">delete</span>' +
                    '<span>删除</span>' +
                  '</button>' +
                '</div>' +
              '</div>' +
            '</div>'
          );
        }).join('') + '</div>';
      }

      return (
        '<div style="display:flex;flex-direction:column;gap:22px">' +
          '<div style="display:flex;flex-direction:column;gap:12px">' +
            '<div class="aid-section-head">' +
              '<div>' +
                '<div class="aid-section-title">' +
                  '<span class="material-symbols-outlined" style="font-size:17px;color:var(--accent)">auto_awesome</span>' +
                  '<span>10 款主流 AI 模型预设（一键快速接入）</span>' +
                '</div>' +
                '<div class="aid-section-sub">支持 OpenAI 兼容协议、Anthropic Messages 与 Google Gemini Native，可随时与密钥保险库 <code class="aid-md-inline-code">${VAULT.*}</code> 联动</div>' +
              '</div>' +
              '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-aid-open-add-provider>' +
                '<span class="material-symbols-outlined">add</span>' +
                '<span>自定义模型渠道</span>' +
              '</button>' +
            '</div>' +
            '<div class="aid-presets-grid">' + presetsHtml + '</div>' +
          '</div>' +

          '<div class="aid-prov-toolbar">' +
            '<div class="aid-ctx-checks">' +
              '<span style="font-size:12.5px;font-weight:600;color:var(--text-primary);display:inline-flex;align-items:center;gap:6px">' +
                '<span class="material-symbols-outlined" style="font-size:16px;color:var(--accent)">tune</span>' +
                '<span>全局安全与默认采集策略：</span>' +
              '</span>' +
              '<label class="aid-check-label">' +
                '<input type="checkbox" data-aid-global-cfg="autoRedactSecrets"' + (aiCfg.autoRedactSecrets !== false ? ' checked' : '') + ' />' +
                '<span>自动脱敏密钥与 Token</span>' +
              '</label>' +
              '<label class="aid-check-label">' +
                '<input type="checkbox" data-aid-global-cfg="defaultIncludeOps"' + (aiCfg.defaultIncludeOps !== false ? ' checked' : '') + ' />' +
                '<span>默认含资源/Swap 快照</span>' +
              '</label>' +
              '<label class="aid-check-label">' +
                '<input type="checkbox" data-aid-global-cfg="defaultIncludeLogs"' + (aiCfg.defaultIncludeLogs !== false ? ' checked' : '') + ' />' +
                '<span>默认含实例日志</span>' +
              '</label>' +
              '<label class="aid-check-label">' +
                '<input type="checkbox" data-aid-global-cfg="defaultIncludeAudit"' + (aiCfg.defaultIncludeAudit !== false ? ' checked' : '') + ' />' +
                '<span>默认含错误审计</span>' +
              '</label>' +
            '</div>' +
            '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-aid-goto-vault>' +
              '<span class="material-symbols-outlined">shield_lock</span>' +
              '<span>打开密钥保险库</span>' +
              '<span class="material-symbols-outlined" style="font-size:13px">open_in_new</span>' +
            '</button>' +
          '</div>' +

          '<div style="display:flex;flex-direction:column;gap:12px">' +
            '<div class="aid-section-head">' +
              '<div class="aid-section-title">' +
                '<span class="material-symbols-outlined" style="font-size:17px;color:var(--accent)">verified</span>' +
                '<span>已配置的 AI 渠道列表 (' + providers.length + ')</span>' +
              '</div>' +
            '</div>' +
            cardsHtml +
          '</div>' +
        '</div>'
      );
    }

    /* ---------------- Render: Tab 3 (Historical Reports Archive) ---------------- */

    function renderHistoryListHtml(state) {
      var allReports = Array.isArray(state.aiReports) ? state.aiReports : [];
      var q = String(uiState.historySearch || '').trim().toLowerCase();
      var modeFilter = uiState.historyModeFilter || 'all';

      var filtered = allReports.filter(function (r) {
        if (!r) return false;
        if (modeFilter !== 'all' && r.mode !== modeFilter) return false;
        if (!q) return true;
        var hay = [
          r.title,
          r.serverName,
          r.targetMcpName,
          r.providerName,
          r.model,
          r.prompt,
          r.reply
        ].join(' ').toLowerCase();
        return hay.indexOf(q) >= 0;
      });

      if (!allReports.length) {
        return (
          '<div class="aid-empty">' +
            '<div class="aid-empty-icon"><span class="material-symbols-outlined" style="font-size:24px">history</span></div>' +
            '<div class="aid-empty-title">暂无历史诊断归档记录</div>' +
            '<div class="aid-empty-desc">在「智能诊断工作台」执行任意一次 AI 深度诊断或全面体检后，报告与多轮对话会自动持久化归档于此，方便随时回溯与继续追问。</div>' +
            '<button type="button" class="wb-btn wb-btn-primary" data-aid-switch-tab="diagnose">' +
              '<span class="material-symbols-outlined">psychology</span>' +
              '<span>前往智能诊断工作台</span>' +
            '</button>' +
          '</div>'
        );
      }
      if (!filtered.length) {
        return (
          '<div class="aid-empty">' +
            '<div class="aid-empty-icon"><span class="material-symbols-outlined" style="font-size:24px">search</span></div>' +
            '<div class="aid-empty-title">未找到匹配的诊断报告</div>' +
            '<div class="aid-empty-desc">请尝试更换搜索关键词或切换场景筛选条件。</div>' +
            '<button type="button" class="wb-btn wb-btn-sm" data-aid-reset-hist-filter>重置筛选条件</button>' +
          '</div>'
        );
      }

      return '<div class="aid-hist-list">' + filtered.map(function (r) {
        var sc = getScenarioMeta(r.mode);
        var turnCount = Array.isArray(r.messages) && r.messages.length
          ? Math.max(1, Math.ceil(r.messages.filter(function (m) { return m && m.role === 'assistant'; }).length))
          : 1;
        var preview = stripMarkdownPreview(r.reply || r.prompt || '', 240);

        return (
          '<div class="aid-hist-card">' +
            '<div class="aid-hist-head">' +
              '<div class="aid-hist-title-row">' +
                '<span class="wb-badge wb-badge-' + esc(sc.tone || 'cyan') + '">' +
                  '<span class="material-symbols-outlined" style="font-size:13px">' + esc(sc.icon) + '</span>' +
                  '<span>' + esc(sc.shortLabel) + '</span>' +
                '</span>' +
                '<span class="aid-hist-title">' + esc(r.title || (sc.title + '报告')) + '</span>' +
              '</div>' +
              '<span class="aid-hist-ts" title="' + esc(formatTimestamp(r.ts)) + '">' +
                esc(formatTimestamp(r.ts) + ' (' + formatRelative(r.ts) + ')') +
              '</span>' +
            '</div>' +

            '<div class="aid-hist-preview">' + esc(preview || '（无摘要预览）') + '</div>' +

            '<div class="aid-hist-foot">' +
              '<div class="aid-hist-tags">' +
                '<span class="wb-badge wb-badge-neutral"><span class="material-symbols-outlined" style="font-size:12px">dns</span>' + esc(r.serverName || '主控节点') + '</span>' +
                (r.targetMcpName
                  ? '<span class="wb-badge wb-badge-cyan"><span class="material-symbols-outlined" style="font-size:12px">deployed_code</span>' + esc(r.targetMcpName) + '</span>'
                  : '<span class="wb-badge wb-badge-neutral">全局节点</span>') +
                (r.model
                  ? '<span class="wb-badge wb-badge-violet">' + esc((r.providerName ? r.providerName + ' · ' : '') + r.model) + '</span>'
                  : '') +
                (r.latencyMs ? '<span class="wb-badge wb-badge-emerald">' + Number(r.latencyMs) + 'ms</span>' : '') +
                '<span>' + turnCount + ' 轮对话</span>' +
              '</div>' +
              '<div class="aid-prov-actions">' +
                '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-aid-hist-act="open" data-rep-id="' + esc(r.id) + '">' +
                  '<span class="material-symbols-outlined">chat</span>' +
                  '<span>查看完整对话 / 继续追问</span>' +
                '</button>' +
                '<button type="button" class="wb-btn wb-btn-sm" data-aid-hist-act="copy" data-rep-id="' + esc(r.id) + '">' +
                  '<span class="material-symbols-outlined">content_copy</span>' +
                  '<span>复制 Markdown</span>' +
                '</button>' +
                '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" style="color:var(--rose)" data-aid-hist-act="delete" data-rep-id="' + esc(r.id) + '">' +
                  '<span class="material-symbols-outlined">delete</span>' +
                  '<span>删除</span>' +
                '</button>' +
              '</div>' +
            '</div>' +
          '</div>'
        );
      }).join('') + '</div>';
    }

    function refreshHistoryListSlot() {
      if (isUnmounted) return;
      var slot = container.querySelector('[data-aid-history-list-slot]');
      if (!slot) return;
      slot.innerHTML = renderHistoryListHtml(getState());
      hydrateIcons(slot);
    }

    function renderHistoryPane(state) {
      var allReports = Array.isArray(state.aiReports) ? state.aiReports : [];
      var modeFilter = uiState.historyModeFilter || 'all';

      var modeOptsHtml =
        '<option value="all"' + (modeFilter === 'all' ? ' selected' : '') + '>全部诊断场景 (' + allReports.length + ')</option>' +
        '<option value="full_check"' + (modeFilter === 'full_check' ? ' selected' : '') + '>🩺 一键全栈健康体检</option>' +
        SCENARIOS.map(function (sc) {
          return '<option value="' + esc(sc.id) + '"' + (modeFilter === sc.id ? ' selected' : '') + '>' + esc(sc.emoji + ' ' + sc.title) + '</option>';
        }).join('');

      return (
        '<div style="display:flex;flex-direction:column;gap:18px">' +
          '<div class="aid-hist-toolbar">' +
            '<div class="aid-hist-toolbar-left">' +
              '<div class="aid-search-wrap">' +
                '<span class="material-symbols-outlined">search</span>' +
                '<input type="text" class="wb-input" data-aid-history-search placeholder="搜索报告标题、节点、MCP 实例、模型或正文…" value="' + esc(uiState.historySearch) + '" />' +
              '</div>' +
              '<select class="wb-select" data-aid-history-mode aria-label="按诊断场景筛选">' + modeOptsHtml + '</select>' +
            '</div>' +
            (allReports.length > 0
              ? '<button type="button" class="wb-btn wb-btn-danger wb-btn-sm" data-aid-clear-history>' +
                  '<span class="material-symbols-outlined">delete_sweep</span>' +
                  '<span>清空历史 (' + allReports.length + ')</span>' +
                '</button>'
              : '') +
          '</div>' +
          '<div data-aid-history-list-slot>' + renderHistoryListHtml(state) + '</div>' +
        '</div>'
      );
    }

    /* ---------------- Provider Connectivity Test & Vault Migration ---------------- */

    function runProviderConnectivityTest(providerRecord, silentToast) {
      if (!providerRecord) return Promise.resolve({ ok: false, error: '未提供渠道配置' });
      var state = getState();
      var server = resolveTargetServer(state);
      var resolvedInfo = resolveProviderForCall(providerRecord, ctx.store);

      if (!resolvedInfo.ok) {
        var missingMsg = resolvedInfo.missingVaultKey
          ? ('密钥保险库中未找到 ${VAULT.' + resolvedInfo.missingVaultKey + '}，请先存入该密钥')
          : '请先填写有效的 API Key';
        if (!silentToast && !isUnmounted) ctx.ui.toast(missingMsg, 'warning', 3600);
        return Promise.resolve({ ok: false, error: missingMsg });
      }

      if (!ctx.adapter || typeof ctx.adapter.testAiProvider !== 'function') {
        var noAdpMsg = '当前工作台 Adapter 尚未挂载 testAiProvider 接口';
        if (!silentToast && !isUnmounted) ctx.ui.toast(noAdpMsg, 'error', 3400);
        return Promise.resolve({ ok: false, error: noAdpMsg });
      }

      if (providerRecord.id) {
        uiState.testingProviderIds[providerRecord.id] = true;
        renderAll();
      }

      return Promise.resolve()
        .then(function () {
          return ctx.adapter.testAiProvider(server, resolvedInfo.provider);
        })
        .then(function (res) {
          if (!res || res.ok === false) {
            throw new Error((res && (res.error || res.message)) || '模型连通性测试未通过');
          }
          var latency = Number(res.latencyMs) || 0;
          var nowIso = new Date().toISOString();
          if (providerRecord.id) {
            delete uiState.testingProviderIds[providerRecord.id];
            ctx.store.upsertAiProvider({
              id: providerRecord.id,
              lastTestOk: true,
              lastLatencyMs: latency,
              lastTestedAt: nowIso
            });
          }
          if (isUnmounted) {
            return { ok: true, latencyMs: latency, model: res.model || providerRecord.model, replyPreview: res.replyPreview || '' };
          }
          if (!silentToast) {
            var preview = res.replyPreview ? (' · 响应: ' + String(res.replyPreview).slice(0, 40)) : '';
            ctx.ui.toast('连通性验证通过 (' + (res.model || providerRecord.model) + ' · ' + latency + 'ms)' + preview, 'success', 3600);
          }
          renderAll();
          return { ok: true, latencyMs: latency, model: res.model || providerRecord.model, replyPreview: res.replyPreview || '' };
        })
        .catch(function (err) {
          var errMsg = (err && err.message) || '模型接口连接失败';
          if (providerRecord.id) {
            delete uiState.testingProviderIds[providerRecord.id];
            ctx.store.upsertAiProvider({
              id: providerRecord.id,
              lastTestOk: false,
              lastTestedAt: new Date().toISOString()
            });
          }
          if (isUnmounted) {
            return { ok: false, error: errMsg };
          }
          if (!silentToast) {
            ctx.ui.toast('连通测试失败：' + errMsg, 'error', 4200);
          }
          renderAll();
          return { ok: false, error: errMsg };
        });
    }

    function migratePlaintextProviderKeyToVault(providerId) {
      var state = getState();
      var prov = ((state.aiConfig && state.aiConfig.providers) || []).find(function (p) { return p && p.id === providerId; });
      if (!prov) return;
      var rawKey = String(prov.apiKey || '').trim();
      if (!rawKey || rawKey.indexOf('${VAULT.') >= 0) {
        ctx.ui.toast('当前渠道密钥已绑定在密钥保险库中', 'info');
        return;
      }
      var preset = PRESET_MAP[prov.preset] || PROVIDER_PRESETS[0];
      var finalKey = allocateUniqueVaultKey(preset.defaultVaultKey || (prov.name + '_API_KEY'), rawKey, state);

      ctx.store.addVaultSecret({
        key: finalKey,
        label: prov.name + ' API Key',
        category: 'api-key',
        value: rawKey,
        note: '由 AI 智能诊断模块一键转存入库'
      });
      var refStr = '${VAULT.' + finalKey + '}';
      ctx.store.upsertAiProvider({
        id: prov.id,
        apiKey: refStr
      });
      ctx.ui.toast('已存入密钥保险库并自动绑定 ' + refStr, 'success', 3400);
      renderAll();
    }

    /* ---------------- Add / Edit Provider Modal (`ctx.ui.openModal`) ---------------- */

    function openProviderModal(existingProvider, presetIdHint) {
      var isEdit = Boolean(existingProvider && existingProvider.id);
      var initialPresetId = (existingProvider && existingProvider.preset) || presetIdHint || 'deepseek';
      if (!PRESET_MAP[initialPresetId]) initialPresetId = 'deepseek';
      var initPreset = PRESET_MAP[initialPresetId];

      var draft = {
        preset: initialPresetId,
        name: isEdit ? existingProvider.name : initPreset.name,
        protocol: isEdit ? (existingProvider.protocol || initPreset.protocol) : initPreset.protocol,
        baseUrl: isEdit ? (existingProvider.baseUrl || initPreset.baseUrl) : initPreset.baseUrl,
        apiKey: isEdit ? (existingProvider.apiKey || '') : '',
        model: isEdit ? (existingProvider.model || initPreset.models[0]) : initPreset.models[0],
        models: isEdit && Array.isArray(existingProvider.models) && existingProvider.models.length
          ? existingProvider.models.slice()
          : initPreset.models.slice(),
        temperature: isEdit && existingProvider.temperature !== undefined ? Number(existingProvider.temperature) : 0.2,
        maxTokens: isEdit && existingProvider.maxTokens !== undefined ? Number(existingProvider.maxTokens) : 4096,
        setActive: isEdit
          ? (getState().aiConfig && getState().aiConfig.activeProviderId === existingProvider.id)
          : true
      };

      ctx.ui.openModal({
        title: isEdit ? ('编辑 AI 模型渠道 · ' + existingProvider.name) : '配置 AI 诊断模型与 API Key',
        subtitle: '支持明文自动转存密钥保险库 (${VAULT.*}) · 服务端直连免浏览器跨域限制',
        width: 620,
        render: function (bodyEl, close) {
          var keyVisible = false;
          var isBusy = false;
          var testFeedback = null; // { ok: boolean, text: string }

          function buildVaultOptionsHtml() {
            var secrets = Array.isArray(getState().vaultSecrets) ? getState().vaultSecrets : [];
            var opts = '<option value="">引用 Vault 密钥 (${VAULT.*})…</option>';
            secrets.forEach(function (s) {
              if (!s || !s.key) return;
              var ref = '${VAULT.' + s.key + '}';
              opts += '<option value="' + esc(ref) + '"' + (draft.apiKey === ref ? ' selected' : '') + '>' +
                esc('${VAULT.' + s.key + '} — ' + (s.label || s.key)) + '</option>';
            });
            return opts;
          }

          function buildRecommendedChipsHtml() {
            var pr = PRESET_MAP[draft.preset] || initPreset;
            var chips = [];
            var addChip = function (m) {
              if (m && chips.indexOf(m) === -1) chips.push(m);
            };
            (pr.models || []).forEach(addChip);
            (draft.models || []).forEach(addChip);
            return chips.map(function (m) {
              return (
                '<button type="button" class="aid-model-chip' + (draft.model === m ? ' is-active' : '') + '" data-modal-model-chip="' + esc(m) + '">' +
                  esc(m) +
                '</button>'
              );
            }).join('');
          }

          function renderModalBody() {
            var pr = PRESET_MAP[draft.preset] || initPreset;
            bodyEl.innerHTML =
              '<div class="aid-modal-form">' +
                '<div class="aid-form-grid-2">' +
                  '<div class="wb-field">' +
                    '<label class="wb-label"><span>快捷预设模板</span><span class="wb-hint">一键自动填充端点与推荐模型</span></label>' +
                    '<select class="wb-select" data-m-preset>' +
                      PROVIDER_PRESETS.map(function (item) {
                        return '<option value="' + esc(item.id) + '"' + (draft.preset === item.id ? ' selected' : '') + '>' + esc(item.name) + '</option>';
                      }).join('') +
                    '</select>' +
                  '</div>' +
                  '<div class="wb-field">' +
                    '<label class="wb-label"><span>渠道显示名称</span></label>' +
                    '<input type="text" class="wb-input" data-m-name value="' + esc(draft.name) + '" placeholder="例如：DeepSeek 生产诊断" />' +
                  '</div>' +
                '</div>' +

                '<div class="aid-form-grid-2">' +
                  '<div class="wb-field">' +
                    '<label class="wb-label"><span>接口协议规范</span></label>' +
                    '<select class="wb-select" data-m-protocol>' +
                      '<option value="openai"' + (draft.protocol === 'openai' ? ' selected' : '') + '>OpenAI 兼容接口 (/chat/completions)</option>' +
                      '<option value="anthropic"' + (draft.protocol === 'anthropic' ? ' selected' : '') + '>Anthropic Messages (/v1/messages)</option>' +
                      '<option value="gemini"' + (draft.protocol === 'gemini' ? ' selected' : '') + '>Google Gemini Native (generateContent)</option>' +
                    '</select>' +
                  '</div>' +
                  '<div class="wb-field">' +
                    '<label class="wb-label"><span>API Base URL</span></label>' +
                    '<input type="text" class="wb-input wb-mono" data-m-baseurl value="' + esc(draft.baseUrl) + '" placeholder="https://api.deepseek.com/v1" spellcheck="false" />' +
                  '</div>' +
                '</div>' +

                '<div class="wb-field">' +
                  '<label class="wb-label">' +
                    '<span>API Key 凭据</span>' +
                    '<span class="wb-hint">' + (pr.noKeyRequired ? '本地 Ollama 可留空免密' : '支持直接粘贴密钥或引用 ${VAULT.*}') + '</span>' +
                  '</label>' +
                  '<div class="aid-key-row">' +
                    '<input type="' + (keyVisible || draft.apiKey.indexOf('${VAULT.') === 0 ? 'text' : 'password') + '" class="wb-input wb-mono" data-m-apikey value="' + esc(draft.apiKey) + '" placeholder="' + esc(pr.keyPlaceholder || 'sk-...') + '" autocomplete="off" spellcheck="false" />' +
                    '<button type="button" class="wb-btn wb-btn-icon" data-m-toggle-vis title="显示 / 隐藏密钥">' +
                      '<span class="material-symbols-outlined">' + (keyVisible ? 'visibility_off' : 'visibility') + '</span>' +
                    '</button>' +
                  '</div>' +
                  '<div class="aid-vault-bar">' +
                    '<select class="wb-select" data-m-vault-pick aria-label="引用密钥保险库凭据">' +
                      buildVaultOptionsHtml() +
                    '</select>' +
                    '<button type="button" class="wb-btn wb-btn-sm" data-m-save-to-vault title="将上方输入的明文 API Key 一键存入密钥保险库并替换为 ${VAULT.*} 占位符">' +
                      '<span class="material-symbols-outlined" style="color:var(--emerald)">shield_lock</span>' +
                      '<span>一键转存至密钥保险库</span>' +
                    '</button>' +
                  '</div>' +
                '</div>' +

                '<div class="aid-form-grid-2">' +
                  '<div class="wb-field">' +
                    '<label class="wb-label"><span>默认推理模型 (Model ID)</span></label>' +
                    '<input type="text" class="wb-input wb-mono" data-m-model value="' + esc(draft.model) + '" placeholder="deepseek-chat" spellcheck="false" />' +
                    '<div class="aid-model-chips">' + buildRecommendedChipsHtml() + '</div>' +
                  '</div>' +
                  '<div class="wb-field">' +
                    '<label class="wb-label">' +
                      '<span>采样温度 Temperature (0.0 - 1.0)</span>' +
                      '<span class="wb-hint wb-mono" data-m-temp-label>' + Number(draft.temperature).toFixed(1) + '</span>' +
                    '</label>' +
                    '<input type="number" class="wb-input wb-mono" data-m-temp min="0" max="1" step="0.1" value="' + esc(draft.temperature) + '" />' +
                    '<label class="aid-check-label" style="margin-top:6px">' +
                      '<input type="checkbox" data-m-set-active' + (draft.setActive ? ' checked' : '') + ' />' +
                      '<span>保存后设为当前默认诊断模型</span>' +
                    '</label>' +
                  '</div>' +
                '</div>' +

                (testFeedback
                  ? '<div class="aid-test-banner ' + (testFeedback.ok ? 'is-ok' : 'is-err') + '">' +
                      '<span class="material-symbols-outlined" style="font-size:16px;margin-top:1px">' + (testFeedback.ok ? 'check_circle' : 'error') + '</span>' +
                      '<div style="word-break:break-word">' + esc(testFeedback.text) + '</div>' +
                    '</div>'
                  : '') +

                '<div class="aid-modal-footer">' +
                  '<button type="button" class="wb-btn wb-btn-ghost" data-m-cancel ' + (isBusy ? 'disabled' : '') + '>取消</button>' +
                  '<button type="button" class="wb-btn" data-m-save-only ' + (isBusy ? 'disabled' : '') + '>' +
                    '<span class="material-symbols-outlined">save</span>' +
                    '<span>仅保存</span>' +
                  '</button>' +
                  '<button type="button" class="wb-btn wb-btn-primary" data-m-save-test ' + (isBusy ? 'disabled' : '') + '>' +
                    '<span class="material-symbols-outlined' + (isBusy ? ' aid-spin' : '') + '">' + (isBusy ? 'progress_activity' : 'bolt') + '</span>' +
                    '<span>' + (isBusy ? '正在验证连接...' : '保存并测试连接') + '</span>' +
                  '</button>' +
                '</div>' +
              '</div>';

            hydrateIcons(bodyEl);
            bindModalEvents();
          }

          function syncDraftFromDom() {
            var nameEl = bodyEl.querySelector('[data-m-name]');
            var protoEl = bodyEl.querySelector('[data-m-protocol]');
            var urlEl = bodyEl.querySelector('[data-m-baseurl]');
            var keyEl = bodyEl.querySelector('[data-m-apikey]');
            var modelEl = bodyEl.querySelector('[data-m-model]');
            var tempEl = bodyEl.querySelector('[data-m-temp]');
            var activeEl = bodyEl.querySelector('[data-m-set-active]');

            if (nameEl) draft.name = nameEl.value.trim();
            if (protoEl) draft.protocol = protoEl.value;
            if (urlEl) draft.baseUrl = urlEl.value.trim();
            if (keyEl) draft.apiKey = keyEl.value.trim();
            if (modelEl) draft.model = modelEl.value.trim();
            if (tempEl) {
              var tv = parseFloat(tempEl.value);
              draft.temperature = isFinite(tv) ? Math.min(1, Math.max(0, tv)) : 0.2;
            }
            if (activeEl) draft.setActive = Boolean(activeEl.checked);
          }

          function persistProviderFromDraft() {
            syncDraftFromDom();
            if (!draft.name) {
              ctx.ui.toast('请填写渠道显示名称', 'warning');
              return null;
            }
            if (!draft.baseUrl) {
              ctx.ui.toast('请填写 API Base URL', 'warning');
              return null;
            }
            if (!draft.model) {
              ctx.ui.toast('请填写默认推理模型名称', 'warning');
              return null;
            }

            var pr = PRESET_MAP[draft.preset] || initPreset;
            var mergedModels = [];
            var addM = function (x) {
              var s = String(x || '').trim();
              if (s && mergedModels.indexOf(s) === -1) mergedModels.push(s);
            };
            addM(draft.model);
            (draft.models || []).forEach(addM);
            (pr.models || []).forEach(addM);

            var payload = {
              id: isEdit ? existingProvider.id : undefined,
              preset: draft.preset,
              name: draft.name,
              protocol: draft.protocol,
              baseUrl: draft.baseUrl,
              apiKey: draft.apiKey,
              model: draft.model,
              models: mergedModels,
              temperature: draft.temperature,
              maxTokens: draft.maxTokens || 4096,
              enabled: true,
              setActive: draft.setActive
            };
            return ctx.store.upsertAiProvider(payload);
          }

          function bindModalEvents() {
            var presetSel = bodyEl.querySelector('[data-m-preset]');
            if (presetSel) {
              presetSel.addEventListener('change', function () {
                syncDraftFromDom();
                var nextPr = PRESET_MAP[presetSel.value] || PROVIDER_PRESETS[0];
                draft.preset = nextPr.id;
                draft.name = nextPr.name;
                draft.protocol = nextPr.protocol;
                draft.baseUrl = nextPr.baseUrl;
                draft.model = nextPr.models[0] || '';
                draft.models = nextPr.models.slice();
                testFeedback = null;
                renderModalBody();
              });
            }

            var visBtn = bodyEl.querySelector('[data-m-toggle-vis]');
            if (visBtn) {
              visBtn.addEventListener('click', function () {
                syncDraftFromDom();
                keyVisible = !keyVisible;
                renderModalBody();
              });
            }

            var vaultPick = bodyEl.querySelector('[data-m-vault-pick]');
            if (vaultPick) {
              vaultPick.addEventListener('change', function () {
                if (!vaultPick.value) return;
                syncDraftFromDom();
                draft.apiKey = vaultPick.value;
                testFeedback = null;
                renderModalBody();
                ctx.ui.toast('已绑定密钥保险库引用 ' + draft.apiKey, 'success', 2200);
              });
            }

            var toVaultBtn = bodyEl.querySelector('[data-m-save-to-vault]');
            if (toVaultBtn) {
              toVaultBtn.addEventListener('click', function () {
                syncDraftFromDom();
                var raw = draft.apiKey;
                if (!raw) {
                  ctx.ui.toast('请先在 API Key 输入框中粘贴明文密钥，再点击一键转存', 'warning', 3000);
                  return;
                }
                if (raw.indexOf('${VAULT.') >= 0) {
                  ctx.ui.toast('当前已是密钥保险库引用格式 ' + raw, 'info', 2200);
                  return;
                }
                var pr = PRESET_MAP[draft.preset] || initPreset;
                var vKey = allocateUniqueVaultKey(pr.defaultVaultKey || (draft.name + '_API_KEY'), raw, getState());
                ctx.store.addVaultSecret({
                  key: vKey,
                  label: (draft.name || pr.name) + ' API Key',
                  category: 'api-key',
                  value: raw,
                  note: '由 AI 智能诊断模块一键转存入库'
                });
                draft.apiKey = '${VAULT.' + vKey + '}';
                keyVisible = true;
                renderModalBody();
                ctx.ui.toast('已加密存入密钥保险库并自动绑定 ' + draft.apiKey, 'success', 3200);
              });
            }

            bodyEl.querySelectorAll('[data-modal-model-chip]').forEach(function (chip) {
              chip.addEventListener('click', function () {
                syncDraftFromDom();
                draft.model = chip.getAttribute('data-modal-model-chip') || draft.model;
                renderModalBody();
              });
            });

            var tempInp = bodyEl.querySelector('[data-m-temp]');
            var tempLbl = bodyEl.querySelector('[data-m-temp-label]');
            if (tempInp && tempLbl) {
              tempInp.addEventListener('input', function () {
                var v = parseFloat(tempInp.value);
                if (isFinite(v)) tempLbl.textContent = Math.min(1, Math.max(0, v)).toFixed(1);
              });
            }

            var cancelBtn = bodyEl.querySelector('[data-m-cancel]');
            if (cancelBtn) cancelBtn.addEventListener('click', close);

            var saveOnlyBtn = bodyEl.querySelector('[data-m-save-only]');
            if (saveOnlyBtn) {
              saveOnlyBtn.addEventListener('click', function () {
                var saved = persistProviderFromDraft();
                if (!saved) return;
                ctx.ui.toast('已保存 AI 模型渠道：' + saved.name, 'success', 2400);
                close();
                renderAll();
              });
            }

            var saveTestBtn = bodyEl.querySelector('[data-m-save-test]');
            if (saveTestBtn) {
              saveTestBtn.addEventListener('click', function () {
                var saved = persistProviderFromDraft();
                if (!saved) return;
                isEdit = true;
                existingProvider = saved;
                isBusy = true;
                testFeedback = null;
                renderModalBody();

                runProviderConnectivityTest(saved, true).then(function (res) {
                  isBusy = false;
                  if (isUnmounted) return;
                  if (res && res.ok) {
                    var msg = '连接测试通过！模型 ' + (res.model || saved.model) + ' 耗时 ' + res.latencyMs + 'ms' +
                      (res.replyPreview ? (' · 响应预览：' + res.replyPreview) : '');
                    testFeedback = { ok: true, text: msg };
                    if (document.body.contains(bodyEl)) renderModalBody();
                    ctx.ui.toast(msg, 'success', 3400);
                    global.setTimeout(function () {
                      close();
                      if (!isUnmounted) renderAll();
                    }, 520);
                  } else {
                    testFeedback = {
                      ok: false,
                      text: '已保存配置，但连通性测试失败：' + ((res && res.error) || '请检查 Base URL、API Key 或模型名称')
                    };
                    if (document.body.contains(bodyEl)) renderModalBody();
                  }
                });
              });
            }
          }

          renderModalBody();
        }
      });
    }

    /* ---------------- AI Diagnosis Execution & Report Persistence ---------------- */

    function buildReportTitle(mode, server, mcp, userPrompt) {
      var sc = getScenarioMeta(mode);
      var scope = mcp ? mcp.name : (server ? server.name : '全局节点');
      var snippet = String(userPrompt || '').split('\n')[0].trim();
      if (mode === 'copilot' && snippet) {
        var cleanSnip = snippet.length > 26 ? (snippet.slice(0, 26) + '…') : snippet;
        return scope + ' · ' + cleanSnip;
      }
      return sc.shortLabel + ' · ' + scope;
    }

    function upsertCurrentSessionReport(opts) {
      var o = opts || {};
      if (!uiState.messages.length) return null;
      var state = getState();
      var server = resolveTargetServer(state);
      var mcp = resolveTargetMcp(state, server);
      var firstUser = uiState.messages.find(function (m) { return m && m.role === 'user'; });
      var assistantTurns = uiState.messages.filter(function (m) { return m && m.role === 'assistant'; });
      if (!assistantTurns.length) return null;
      var latestAssistant = assistantTurns[assistantTurns.length - 1];
      var meta = uiState.lastMeta || {};

      var reportId = uiState.currentReportId || ('airep-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6));
      var title = uiState.currentTitle || buildReportTitle(uiState.mode, server, mcp, firstUser && firstUser.content);
      uiState.currentTitle = title;

      // Replace existing report entry in-place if updating multi-turn conversation
      if (uiState.currentReportId) {
        var exists = (state.aiReports || []).some(function (r) { return r && r.id === uiState.currentReportId; });
        if (exists) {
          ctx.store.deleteAiReport(uiState.currentReportId);
        }
      }

      var saved = ctx.store.addAiReport({
        id: reportId,
        ts: new Date().toISOString(),
        title: title,
        mode: uiState.mode,
        serverId: server ? server.id : '',
        serverName: server ? server.name : '',
        targetMcpId: mcp ? mcp.id : '',
        targetMcpName: mcp ? mcp.name : '',
        providerName: meta.providerName || '',
        model: meta.model || '',
        latencyMs: Number(meta.latencyMs) || 0,
        prompt: (firstUser && firstUser.content) || uiState.promptText || '',
        reply: latestAssistant.content || '',
        messages: deepClone(uiState.messages)
      });

      uiState.currentReportId = saved.id;
      if (o.toast) {
        ctx.ui.toast('诊断报告已保存至「历史诊断归档」', 'success', 2600);
      }
      return saved;
    }

    function executeAiDiagnosis(options) {
      var opts = options || {};
      if (uiState.isDiagnosing) return;

      var state = getState();
      var activeProv = getActiveProvider(state);
      if (!activeProv || !isProviderReady(activeProv)) {
        ctx.ui.toast('请先配置可用的大模型 API Key（或添加本地 Ollama 渠道）后再启动 AI 诊断', 'warning', 3800);
        openProviderModal(activeProv || null, 'deepseek');
        return;
      }

      var resolvedInfo = resolveProviderForCall(activeProv, ctx.store);
      if (!resolvedInfo.ok) {
        var vaultMsg = resolvedInfo.missingVaultKey
          ? ('保险库中未找到密钥 ${VAULT.' + resolvedInfo.missingVaultKey + '}，请先在渠道配置中存入或绑定')
          : '当前模型渠道缺少有效的 API Key';
        ctx.ui.toast(vaultMsg, 'warning', 3800);
        openProviderModal(activeProv, activeProv.preset);
        return;
      }

      if (!ctx.adapter || typeof ctx.adapter.runAiDiagnosis !== 'function') {
        ctx.ui.toast('当前工作台 Adapter 尚未加载 runAiDiagnosis 诊断接口', 'error', 3600);
        return;
      }

      var isFollowUp = Boolean(opts.isFollowUp);
      var promptToSend = '';

      if (isFollowUp) {
        var fInp = container.querySelector('[data-aid-followup-input]');
        if (fInp) uiState.followUpText = fInp.value;
        promptToSend = String(opts.customPrompt || uiState.followUpText || '').trim();
        if (!promptToSend) {
          ctx.ui.toast('请输入要追问的运维问题', 'warning');
          return;
        }
      } else {
        var pInp = container.querySelector('[data-aid-prompt-input]');
        if (pInp && !opts.customPrompt) uiState.promptText = pInp.value;
        promptToSend = String(opts.customPrompt || uiState.promptText || '').trim();
        if (!promptToSend) {
          ctx.ui.toast('请输入诊断提示词或点选上方一键诊断场景卡片', 'warning');
          return;
        }
        uiState.promptText = promptToSend;
      }

      var server = resolveTargetServer(state);
      var mcp = resolveTargetMcp(state, server);
      var autoRedact = !(state.aiConfig && state.aiConfig.autoRedactSecrets === false);
      var redactFn = buildRedactor(state, autoRedact);
      var sanitizedUserPrompt = redactFn(promptToSend);

      var nextMessages = isFollowUp ? deepClone(uiState.messages) : [];
      var pendingFollowUpDraft = isFollowUp ? promptToSend : '';
      if (!isFollowUp) {
        uiState.currentReportId = '';
        uiState.currentTitle = opts.customTitle || buildReportTitle(uiState.mode, server, mcp, promptToSend);
      } else {
        uiState.followUpText = '';
      }

      nextMessages.push({
        role: 'user',
        content: sanitizedUserPrompt,
        ts: new Date().toISOString()
      });

      var clientContext = buildClientContextSnapshot(state, {
        mode: uiState.mode,
        server: server,
        targetMcpId: mcp ? mcp.id : '',
        includeOps: uiState.includeOps,
        includeLogs: uiState.includeLogs,
        includeAudit: uiState.includeAudit,
        autoRedact: autoRedact
      });

      var apiMessages = nextMessages.map(function (m) {
        return { role: m.role, content: m.content };
      });

      uiState.isDiagnosing = true;
      startElapsedTimer();
      renderAll();

      Promise.resolve()
        .then(function () {
          return ctx.adapter.runAiDiagnosis(server, {
            provider: resolvedInfo.provider,
            mode: uiState.mode,
            targetMcpId: mcp ? (mcp.remoteId || mcp.slug || mcp.id) : '',
            userPrompt: sanitizedUserPrompt,
            messages: apiMessages,
            clientContext: clientContext,
            includeOps: uiState.includeOps,
            includeLogs: uiState.includeLogs,
            includeAudit: uiState.includeAudit
          });
        })
        .then(function (res) {
          stopElapsedTimer();
          uiState.isDiagnosing = false;
          if (!res || res.ok === false) {
            throw new Error((res && (res.error || res.message)) || 'AI 诊断请求未返回有效结果');
          }
          if (isUnmounted) return;

          var replyText = String(res.reply || '').trim() || '（模型返回了空内容，请检查模型配额或调整提示词重试）';
          var modelUsed = res.model || activeProv.model || 'AI';
          var latency = Number(res.latencyMs) || Math.max(1, Date.now() - uiState.diagnoseStartedAt);

          nextMessages.push({
            role: 'assistant',
            content: replyText,
            model: modelUsed,
            latencyMs: latency,
            ts: new Date().toISOString()
          });

          uiState.messages = nextMessages;
          uiState.lastMeta = {
            providerName: activeProv.name,
            model: modelUsed,
            latencyMs: latency,
            usage: res.usage || null,
            snapshotMeta: res.snapshotMeta || null
          };

          // Auto-archive on first reply & auto-update archive on follow-ups
          upsertCurrentSessionReport({ toast: false });

          ctx.store.appendConsoleLog({
            level: 'SUCCESS',
            server: server ? server.name : 'ai-doctor',
            source: 'ai-doctor',
            category: 'logs',
            message: 'AI 诊断完成 [' + modelUsed + ' · ' + latency + 'ms] -> ' + (uiState.currentTitle || uiState.mode)
          });

          renderAll();

          var anchor = container.querySelector('#aid-thread-anchor');
          if (anchor && typeof anchor.scrollIntoView === 'function') {
            anchor.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
        })
        .catch(function (err) {
          stopElapsedTimer();
          uiState.isDiagnosing = false;
          if (isFollowUp && pendingFollowUpDraft && !uiState.followUpText) {
            uiState.followUpText = pendingFollowUpDraft;
          }
          var errMsg = (err && err.message) || '调用大模型诊断接口失败';
          ctx.store.appendConsoleLog({
            level: 'ERROR',
            server: server ? server.name : 'ai-doctor',
            source: 'ai-doctor',
            category: 'logs',
            message: 'AI 诊断失败: ' + errMsg
          });
          if (isUnmounted) return;
          ctx.ui.toast('AI 诊断失败：' + errMsg, 'error', 4500);
          renderAll();
        });
    }

    function triggerFullHealthCheck() {
      var state = getState();
      var anomalies = analyzeAnomalies(state);
      var srv = resolveTargetServer(state);

      uiState.activeTab = 'diagnose';
      uiState.mode = 'full_check';
      uiState.selectedMcpId = '';
      uiState.includeOps = true;
      uiState.includeLogs = true;
      uiState.includeAudit = true;

      var fullPrompt =
        '请对服务器节点「' + (srv ? srv.name : '主控节点') + '」及全部托管实例执行【一键全栈运维健康体检】：\n' +
        '1. **节点资源与守护进程体检**：评估物理内存、Swap 压力、磁盘剩余空间及 Agent / MCP 进程开销；\n' +
        '2. **异常实例与安装报错定位**：重点排查当前检测到的 ' + anomalies.anomalousMcps.length + ' 个异常 MCP 实例与部署/握手日志错误；\n' +
        '3. **安全与密钥合规巡检**：分析最近 ' + anomalies.failedAudits.length + ' 条错误/鉴权审计事件、' +
        anomalies.plaintextEnvFindings.length + ' 处明文敏感环境变量（建议迁移 ${VAULT.*}）与临期密钥；\n' +
        '4. **按优先级输出可执行修复清单**：按 P0（立即阻断故障）/ P1（稳定性与 Swap 加固）/ P2（安全与性能优化）分级给出可直接复制执行的命令。';

      uiState.promptText = fullPrompt;
      uiState.promptDirty = false;
      renderAll();
      executeAiDiagnosis({
        customPrompt: fullPrompt,
        customTitle: '一键全栈健康体检 · ' + (srv ? srv.name : '主控节点')
      });
    }

    /* ---------------- Main Render & Dynamic Input Bindings ---------------- */

    function bindDynamicInputs() {
      var srvSel = container.querySelector('[data-aid-select-server]');
      if (srvSel) {
        srvSel.addEventListener('change', function () {
          uiState.selectedServerId = srvSel.value;
          uiState.selectedMcpId = '';
          if (!uiState.promptDirty && SCENARIO_MAP[uiState.mode]) {
            uiState.promptText = buildDefaultPromptForMode(uiState.mode, getState());
          }
          renderAll();
        });
      }

      var mcpSel = container.querySelector('[data-aid-select-mcp]');
      if (mcpSel) {
        mcpSel.addEventListener('change', function () {
          uiState.selectedMcpId = mcpSel.value;
          if (!uiState.promptDirty && SCENARIO_MAP[uiState.mode]) {
            uiState.promptText = buildDefaultPromptForMode(uiState.mode, getState());
          }
          renderAll();
        });
      }

      var provSel = container.querySelector('[data-aid-select-provider]');
      if (provSel) {
        provSel.addEventListener('change', function () {
          if (provSel.value) {
            ctx.store.setActiveAiProvider(provSel.value);
            var picked = ((getState().aiConfig && getState().aiConfig.providers) || []).find(function (p) {
              return p && p.id === provSel.value;
            });
            if (picked) ctx.ui.toast('已切换当前诊断模型：' + picked.name + ' (' + picked.model + ')', 'info', 2000);
            renderAll();
          }
        });
      }

      container.querySelectorAll('[data-aid-ctx-toggle]').forEach(function (cb) {
        cb.addEventListener('change', function () {
          var field = cb.getAttribute('data-aid-ctx-toggle');
          if (field === 'includeOps' || field === 'includeLogs' || field === 'includeAudit') {
            uiState[field] = Boolean(cb.checked);
          }
        });
      });

      var promptTa = container.querySelector('[data-aid-prompt-input]');
      if (promptTa) {
        promptTa.addEventListener('input', function () {
          uiState.promptText = promptTa.value;
          uiState.promptDirty = true;
        });
        promptTa.addEventListener('keydown', function (ev) {
          if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
            ev.preventDefault();
            executeAiDiagnosis({ isFollowUp: false });
          }
        });
      }

      var followTa = container.querySelector('[data-aid-followup-input]');
      if (followTa) {
        followTa.addEventListener('input', function () {
          uiState.followUpText = followTa.value;
        });
        followTa.addEventListener('keydown', function (ev) {
          if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
            ev.preventDefault();
            executeAiDiagnosis({ isFollowUp: true });
          }
        });
      }

      container.querySelectorAll('[data-aid-prov-quick-model]').forEach(function (sel) {
        sel.addEventListener('change', function () {
          var pid = sel.getAttribute('data-aid-prov-quick-model');
          var nextModel = sel.value;
          if (pid && nextModel) {
            ctx.store.upsertAiProvider({ id: pid, model: nextModel });
            ctx.ui.toast('已切换模型为 ' + nextModel, 'success', 1800);
            renderAll();
          }
        });
      });

      container.querySelectorAll('[data-aid-global-cfg]').forEach(function (cb) {
        cb.addEventListener('change', function () {
          var key = cb.getAttribute('data-aid-global-cfg');
          var val = Boolean(cb.checked);
          var patch = {};
          patch[key] = val;
          ctx.store.updateAiConfig(patch);
          if (key === 'defaultIncludeOps') uiState.includeOps = val;
          if (key === 'defaultIncludeLogs') uiState.includeLogs = val;
          if (key === 'defaultIncludeAudit') uiState.includeAudit = val;
          renderAll();
        });
      });

      var histSearch = container.querySelector('[data-aid-history-search]');
      if (histSearch) {
        histSearch.addEventListener('input', function (ev) {
          uiState.historySearch = histSearch.value;
          if (ev && ev.isComposing) return;
          refreshHistoryListSlot();
        });
        histSearch.addEventListener('compositionend', function () {
          uiState.historySearch = histSearch.value;
          refreshHistoryListSlot();
        });
      }

      var histMode = container.querySelector('[data-aid-history-mode]');
      if (histMode) {
        histMode.addEventListener('change', function () {
          uiState.historyModeFilter = histMode.value || 'all';
          refreshHistoryListSlot();
        });
      }
    }

    function renderAll() {
      if (isUnmounted) return;
      var state = getState();
      var anomalies = analyzeAnomalies(state);

      var paneHtml;
      if (uiState.activeTab === 'providers') {
        paneHtml = renderProvidersPane(state);
      } else if (uiState.activeTab === 'history') {
        paneHtml = renderHistoryPane(state);
      } else {
        paneHtml = renderDiagnosePane(state);
      }

      container.innerHTML =
        '<div class="aid-page">' +
          renderMetricStrip(state, anomalies) +
          renderSubTabs(state) +
          paneHtml +
        '</div>';

      hydrateIcons(container);
      bindDynamicInputs();
    }

    /* ---------------- Delegated Click & Keyboard Handlers ---------------- */

    function onContainerClick(ev) {
      var target = ev.target;
      if (!target || !container.contains(target)) return;

      // 1. Copy Fenced Code Block or Reply Markdown
      var copyCodeBtn = target.closest('[data-aid-copy-code]');
      if (copyCodeBtn) {
        var encoded = copyCodeBtn.getAttribute('data-aid-copy-code') || '';
        var rawCode = '';
        try { rawCode = decodeURIComponent(encoded); } catch (_) { rawCode = encoded; }
        ctx.ui.copyText(rawCode, '已复制到剪贴板');
        return;
      }

      // 2. Switch Sub-Tab
      var tabBtn = target.closest('[data-aid-switch-tab]');
      if (tabBtn) {
        var nextTab = tabBtn.getAttribute('data-aid-switch-tab');
        if (nextTab && nextTab !== uiState.activeTab) {
          uiState.activeTab = nextTab;
          renderAll();
        }
        return;
      }

      // 3. Focus Anomalies Metric
      var anomMetric = target.closest('[data-aid-focus-anomalies]');
      if (anomMetric) {
        var st = getState();
        var anoms = analyzeAnomalies(st);
        uiState.activeTab = 'diagnose';
        if (anoms.anomalousMcps.length > 0) {
          var errMcp = anoms.anomalousMcps[0];
          if (errMcp.serverId) uiState.selectedServerId = errMcp.serverId;
          uiState.selectedMcpId = errMcp.id;
          uiState.mode = 'mcp';
        } else if (anoms.failedAudits.length > 0 || anoms.expiredSecrets.length > 0 || anoms.expiringSecrets.length > 0) {
          uiState.mode = 'security';
        }
        uiState.promptText = buildDefaultPromptForMode(uiState.mode, st);
        uiState.promptDirty = false;
        renderAll();
        return;
      }

      // 4. Quick Preset Setup (Banner or Tab 2 Presets Grid)
      var quickPresetBtn = target.closest('[data-aid-quick-preset]');
      if (quickPresetBtn) {
        var presetId = quickPresetBtn.getAttribute('data-aid-quick-preset') || 'deepseek';
        openProviderModal(null, presetId);
        return;
      }

      // 5. Open Generic Add Provider Modal
      if (target.closest('[data-aid-open-add-provider]')) {
        openProviderModal(null, 'deepseek');
        return;
      }

      // 6. Scenario Immediate Run Button (check BEFORE scenario card click!)
      var runScenBtn = target.closest('[data-aid-run-scenario]');
      if (runScenBtn) {
        ev.stopPropagation();
        var runMode = runScenBtn.getAttribute('data-aid-run-scenario');
        if (runMode && SCENARIO_MAP[runMode]) {
          uiState.mode = runMode;
          uiState.promptText = buildDefaultPromptForMode(runMode, getState());
          uiState.promptDirty = false;
          renderAll();
          executeAiDiagnosis({ isFollowUp: false });
        }
        return;
      }

      // 7. Scenario Card Select
      var scenCard = target.closest('[data-aid-select-scenario]');
      if (scenCard) {
        var nextMode = scenCard.getAttribute('data-aid-select-scenario');
        if (nextMode && SCENARIO_MAP[nextMode]) {
          uiState.mode = nextMode;
          uiState.promptText = buildDefaultPromptForMode(nextMode, getState());
          uiState.promptDirty = false;
          renderAll();
          var pBox = container.querySelector('[data-aid-prompt-input]');
          if (pBox && nextMode === 'copilot') {
            pBox.focus();
            try { pBox.setSelectionRange(pBox.value.length, pBox.value.length); } catch (_) {}
          }
        }
        return;
      }

      // 8. Toggle Auto-Redact Pill
      if (target.closest('[data-aid-toggle-redact]')) {
        var curRedact = !(getState().aiConfig && getState().aiConfig.autoRedactSecrets === false);
        ctx.store.updateAiConfig({ autoRedactSecrets: !curRedact });
        ctx.ui.toast(!curRedact ? '已开启密钥与 Token 自动脱敏保护' : '已临时关闭自动脱敏，请注意隐私安全', !curRedact ? 'success' : 'warning', 2400);
        renderAll();
        return;
      }

      // 9. Reset Prompt / New Session / Start Diagnosis / Follow-up
      if (target.closest('[data-aid-reset-prompt]')) {
        var effMode = SCENARIO_MAP[uiState.mode] ? uiState.mode : 'deploy';
        uiState.mode = effMode;
        uiState.promptText = buildDefaultPromptForMode(effMode, getState());
        uiState.promptDirty = false;
        renderAll();
        ctx.ui.toast('已重置为场景推荐提示词', 'info', 1600);
        return;
      }

      if (target.closest('[data-aid-new-session]')) {
        uiState.messages = [];
        uiState.currentReportId = '';
        uiState.currentTitle = '';
        uiState.lastMeta = null;
        uiState.followUpText = '';
        renderAll();
        return;
      }

      if (target.closest('[data-aid-start-diagnosis]')) {
        executeAiDiagnosis({ isFollowUp: false });
        return;
      }

      var followChip = target.closest('[data-aid-followup-chip]');
      if (followChip) {
        var chipText = followChip.getAttribute('data-aid-followup-chip') || '';
        uiState.followUpText = chipText;
        executeAiDiagnosis({ isFollowUp: true, customPrompt: chipText });
        return;
      }

      if (target.closest('[data-aid-send-followup]')) {
        executeAiDiagnosis({ isFollowUp: true });
        return;
      }

      if (target.closest('[data-aid-save-report]')) {
        upsertCurrentSessionReport({ toast: true });
        renderAll();
        return;
      }

      if (target.closest('[data-aid-copy-full-report]')) {
        var srv = resolveTargetServer(getState());
        var mcp = resolveTargetMcp(getState(), srv);
        var meta = uiState.lastMeta || {};
        var md = buildFullReportMarkdown({
          title: uiState.currentTitle,
          ts: new Date().toISOString(),
          mode: uiState.mode,
          serverName: srv ? srv.name : '',
          targetMcpName: mcp ? mcp.name : '',
          providerName: meta.providerName || '',
          model: meta.model || '',
          latencyMs: meta.latencyMs || 0,
          messages: uiState.messages
        });
        ctx.ui.copyText(md, '已复制完整 Markdown 诊断报告');
        return;
      }

      // 10. Provider Card Actions
      var toVaultCardBtn = target.closest('[data-aid-prov-to-vault]');
      if (toVaultCardBtn) {
        migratePlaintextProviderKeyToVault(toVaultCardBtn.getAttribute('data-aid-prov-to-vault'));
        return;
      }

      var provActBtn = target.closest('[data-aid-prov-act]');
      if (provActBtn) {
        var act = provActBtn.getAttribute('data-aid-prov-act');
        var pid = provActBtn.getAttribute('data-prov-id');
        var provList = (getState().aiConfig && getState().aiConfig.providers) || [];
        var prov = provList.find(function (x) { return x && x.id === pid; });
        if (!prov) return;

        if (act === 'test') {
          runProviderConnectivityTest(prov, false);
        } else if (act === 'set-default') {
          ctx.store.setActiveAiProvider(prov.id);
          ctx.ui.toast('已将「' + prov.name + '」设为当前默认诊断模型', 'success', 2200);
          renderAll();
        } else if (act === 'edit') {
          openProviderModal(prov, prov.preset);
        } else if (act === 'delete') {
          ctx.ui.confirm({
            title: '删除 AI 模型渠道？',
            subtitle: prov.name + ' (' + (prov.model || '') + ')',
            message: '确认从工作台移除渠道「' + prov.name + '」吗？（若已将 API Key 存入密钥保险库，保险库中的密钥不会被删除）',
            confirmText: '确认删除',
            cancelText: '取消',
            danger: true
          }).then(function (ok) {
            if (!ok || isUnmounted) return;
            ctx.store.deleteAiProvider(prov.id);
            ctx.ui.toast('已删除模型渠道：' + prov.name, 'info', 2200);
            renderAll();
          });
        }
        return;
      }

      if (target.closest('[data-aid-goto-vault]')) {
        ctx.navigate('vault');
        return;
      }

      // 11. History Archive Actions
      if (target.closest('[data-aid-reset-hist-filter]')) {
        uiState.historySearch = '';
        uiState.historyModeFilter = 'all';
        renderAll();
        return;
      }

      if (target.closest('[data-aid-clear-history]')) {
        var count = (getState().aiReports || []).length;
        ctx.ui.confirm({
          title: '清空全部历史诊断归档？',
          subtitle: '共 ' + count + ' 份报告',
          message: '此操作将永久删除当前保存的全部 ' + count + ' 份 AI 历史诊断报告与对话记录，确认继续吗？',
          confirmText: '确认清空',
          cancelText: '取消',
          danger: true
        }).then(function (ok) {
          if (!ok || isUnmounted) return;
          ctx.store.clearAiReports();
          if (uiState.currentReportId) uiState.currentReportId = '';
          ctx.ui.toast('已清空全部历史诊断归档', 'info', 2200);
          renderAll();
        });
        return;
      }

      var histActBtn = target.closest('[data-aid-hist-act]');
      if (histActBtn) {
        var hAct = histActBtn.getAttribute('data-aid-hist-act');
        var repId = histActBtn.getAttribute('data-rep-id');
        var rep = (getState().aiReports || []).find(function (r) { return r && r.id === repId; });
        if (!rep) return;

        if (hAct === 'open') {
          uiState.currentReportId = rep.id;
          uiState.currentTitle = rep.title || '';
          uiState.mode = rep.mode || 'copilot';
          if (rep.serverId && ctx.store.getServerById(rep.serverId)) {
            uiState.selectedServerId = rep.serverId;
          }
          uiState.selectedMcpId = (rep.targetMcpId && ctx.store.getMcpById(rep.targetMcpId)) ? rep.targetMcpId : '';
          uiState.promptText = rep.prompt || buildDefaultPromptForMode(uiState.mode, getState());
          uiState.promptDirty = Boolean(rep.prompt);
          uiState.messages = Array.isArray(rep.messages) && rep.messages.length
            ? deepClone(rep.messages)
            : [
                { role: 'user', content: rep.prompt || '' },
                { role: 'assistant', content: rep.reply || '', model: rep.model, latencyMs: rep.latencyMs }
              ];
          uiState.lastMeta = {
            providerName: rep.providerName || '',
            model: rep.model || '',
            latencyMs: rep.latencyMs || 0
          };
          uiState.activeTab = 'diagnose';
          renderAll();
          var threadEl = container.querySelector('#aid-thread-anchor');
          if (threadEl && typeof threadEl.scrollIntoView === 'function') {
            threadEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        } else if (hAct === 'copy') {
          ctx.ui.copyText(buildFullReportMarkdown(rep), '已复制完整 Markdown 报告');
        } else if (hAct === 'delete') {
          ctx.ui.confirm({
            title: '删除该份历史诊断报告？',
            subtitle: rep.title || formatTimestamp(rep.ts),
            message: '确认永久删除报告「' + (rep.title || 'AI 诊断报告') + '」吗？',
            confirmText: '确认删除',
            cancelText: '取消',
            danger: true
          }).then(function (ok) {
            if (!ok || isUnmounted) return;
            ctx.store.deleteAiReport(rep.id);
            if (uiState.currentReportId === rep.id) uiState.currentReportId = '';
            ctx.ui.toast('已删除诊断报告', 'info', 2000);
            renderAll();
          });
        }
      }
    }

    function onContainerKeydown(ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      var target = ev.target;
      if (!target || !container.contains(target)) return;
      if (/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(target.tagName)) return;

      var scenCard = target.closest('[data-aid-select-scenario]');
      if (scenCard) {
        ev.preventDefault();
        scenCard.click();
      }
    }

    container.addEventListener('click', onContainerClick);
    container.addEventListener('keydown', onContainerKeydown);

    var pageApi = {
      render: renderAll,
      isBusy: function () {
        return uiState.isDiagnosing;
      },
      openProviderConfigAction: function () {
        if (uiState.activeTab !== 'providers') {
          uiState.activeTab = 'providers';
          renderAll();
          var providers = (getState().aiConfig && getState().aiConfig.providers) || [];
          if (!providers.length) {
            openProviderModal(null, 'deepseek');
          }
        } else {
          openProviderModal(null, 'deepseek');
        }
      },
      triggerFullHealthCheck: triggerFullHealthCheck,
      openProviderModal: openProviderModal
    };
    activeApi = pageApi;

    renderAll();

    // Honor deep-link actions from other pages
    if (initParams.preset || initParams.action === 'add-provider') {
      openProviderModal(null, initParams.preset || 'deepseek');
    } else if (initParams.autoRun === true) {
      executeAiDiagnosis({ isFollowUp: false });
    }

    return function cleanup() {
      isUnmounted = true;
      stopElapsedTimer();
      container.removeEventListener('click', onContainerClick);
      container.removeEventListener('keydown', onContainerKeydown);
      if (activeApi === pageApi) {
        activeApi = null;
      }
    };
  }

  global.MCPRelay.registerPage({
    id: 'ai-doctor',
    group: 'extensions',
    title: 'AI 智能诊断',
    enTitle: 'AI Ops & Diagnostics',
    description: '多模型 AI 运维诊断工作台：一键排查部署失败、MCP 握手报错、Linux 内存/Swap 瓶颈与密钥安全隐患',
    icon: 'psychology',
    order: 58,
    shortcut: '9',

    badge: function (state) {
      var anomalies = analyzeAnomalies(state);
      if (anomalies.badgeCount > 0) {
        return { text: anomalies.badgeCount + ' 异常', tone: 'rose' };
      }
      var providers = (state && state.aiConfig && Array.isArray(state.aiConfig.providers))
        ? state.aiConfig.providers
        : [];
      if (providers.some(isProviderReady)) {
        return { text: 'Ready', tone: 'emerald' };
      }
      return null;
    },

    headerActions: function () {
      return [
        {
          id: 'aid-header-config-key',
          label: '配置模型 API Key',
          icon: 'key',
          variant: 'ghost',
          onClick: function () {
            if (activeApi) activeApi.openProviderConfigAction();
          }
        },
        {
          id: 'aid-header-full-check',
          label: '一键全面体检',
          icon: 'health_and_safety',
          variant: 'primary',
          onClick: function () {
            if (activeApi) activeApi.triggerFullHealthCheck();
          }
        }
      ];
    },

    mount: mountAiDoctor,
    render: mountAiDoctor,

    onStateChange: function (state, container) {
      if (!container || !activeApi) return;
      if (activeApi.isBusy && activeApi.isBusy()) return;
      var activeEl = document.activeElement;
      if (activeEl && container.contains(activeEl) && /^(INPUT|TEXTAREA|SELECT)$/.test(activeEl.tagName)) {
        return;
      }
      activeApi.render();
    }
  });
})();
