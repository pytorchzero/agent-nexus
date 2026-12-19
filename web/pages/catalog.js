/**
 * MCP Relay — Curated Template Catalog & 1-Click Provisioning (`pages/catalog.js`)
 * Classic zero-build IIFE subpage self-registering via window.MCPRelay.registerPage().
 *
 * Capabilities:
 *  - Curated built-in catalog: 8 high-value MCP Server templates (including zero-dependency
 *    self-contained `echo-probe` runnable on any Live Agent without npm/network) + 6 actionable
 *    AI Skill templates with complete SKILL.md frontmatter & guides
 *  - Custom Private Templates persisted in `state.catalogCustom` (auto-synced to cloud)
 *  - Preset Starter Packs for 1-click multi-template cart selection
 *  - Provisioning Cart + Signature "一键装机向导" Modal:
 *      * Multi-server target selection (ready vs bare/offline highlight)
 *      * Skill target directory selector (~/.claude/skills, ~/.codex/skills, ~/.agents/skills)
 *      * Required env var mapping with 1-click `${VAULT.<KEY>}` quick-fill pills from Secret Vault
 *      * Sequential execution with live progress bar, real-time step log, and completion summary
 *  - Slide-over Template Detail Drawer with full code / SKILL.md inspection & copy
 */
(function (global) {
  'use strict';

  if (!global.MCPRelay || typeof global.MCPRelay.registerPage !== 'function') {
    return;
  }

  var STYLE_ID = 'page-catalog-styles';

  var PRESET_SKILL_DIRS = [
    { path: '~/.claude/skills', label: 'Claude Code' },
    { path: '~/.codex/skills', label: 'Codex' },
    { path: '~/.agents/skills', label: 'Universal (.agents)' },
    { path: '~/.cursor/skills', label: 'Cursor' },
    { path: '~/.gemini/antigravity/skills', label: 'Antigravity' }
  ];

  /* ---------------- Zero-Dependency Live Test MCP Source (`echo-probe`) ---------------- */

  var ECHO_PROBE_INDEX_JS = [
    '#!/usr/bin/env node',
    '/**',
    ' * echo-probe — Zero-dependency self-contained Node.js stdio MCP Server',
    ' * Implements MCP JSON-RPC 2.0 (NDJSON over stdio) for instant Live Agent verification.',
    ' */',
    "'use strict';",
    '',
    "const os = require('node:os');",
    "const readline = require('node:readline');",
    '',
    "const SERVER_INFO = { name: 'echo-probe', version: '1.0.0' };",
    "const PROTOCOL_VERSION = '2025-03-26';",
    '',
    'const TOOLS = [',
    '  {',
    "    name: 'echo',",
    "    description: '回显输入文本并附带远端主机名与 ISO 时间戳，用于验证 MCP 端到端链路',",
    '    inputSchema: {',
    "      type: 'object',",
    '      properties: {',
    "        message: { type: 'string', description: '待回显的测试文本' },",
    "        uppercase: { type: 'boolean', description: '是否转换为大写输出', default: false }",
    '      },',
    "      required: ['message']",
    '    }',
    '  },',
    '  {',
    "    name: 'probe_env',",
    "    description: '探测远端 Node.js 运行时指标，并安全校验指定环境变量是否已注入（仅返回布尔值，不泄露密文）',",
    '    inputSchema: {',
    "      type: 'object',",
    '      properties: {',
    '        checkKeys: {',
    "          type: 'array',",
    "          items: { type: 'string' },",
    "          description: '可选：检查这些环境变量名是否存在（如 [\"NODE_ENV\", \"LOG_LEVEL\"]）'",
    '        }',
    '      }',
    '    }',
    '  },',
    '  {',
    "    name: 'calc_latency',",
    "    description: '执行事件循环与轻量计算基准测试，返回单次调度延迟（毫秒）',",
    '    inputSchema: {',
    "      type: 'object',",
    '      properties: {',
    "        iterations: { type: 'number', description: '计算迭代次数（默认 50000，最大 500000）', default: 50000 }",
    '      }',
    '    }',
    '  }',
    '];',
    '',
    'const RESOURCES = [',
    '  {',
    "    uri: 'probe://runtime/info',",
    "    name: 'Remote Runtime Telemetry',",
    "    description: '远端节点 OS、Node 版本、内存与运行时长快照',",
    "    mimeType: 'application/json'",
    '  }',
    '];',
    '',
    'const PROMPTS = [',
    '  {',
    "    name: 'diagnose_node',",
    "    description: '生成节点连通性与运行时快速体检提示词',",
    '    arguments: [',
    "      { name: 'focus', description: '关注方向（latency / memory / env）', required: false }",
    '    ]',
    '  }',
    '];',
    '',
    'function getRuntimeSnapshot() {',
    '  const mem = process.memoryUsage();',
    '  return {',
    '    service: SERVER_INFO,',
    '    hostname: os.hostname(),',
    '    platform: process.platform,',
    '    arch: process.arch,',
    '    nodeVersion: process.version,',
    '    pid: process.pid,',
    '    cwd: process.cwd(),',
    '    uptimeSec: Math.round(process.uptime()),',
    '    rssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),',
    '    heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),',
    '    loadavg: os.loadavg().map((n) => Number(n.toFixed(2))),',
    '    timestamp: new Date().toISOString()',
    '  };',
    '}',
    '',
    'function send(payload) {',
    "  process.stdout.write(JSON.stringify(payload) + '\\n');",
    '}',
    '',
    'function handleToolCall(name, args) {',
    '  const input = args && typeof args === "object" ? args : {};',
    "  if (name === 'echo') {",
    "    const raw = String(input.message !== undefined ? input.message : 'hello from echo-probe');",
    '    const text = input.uppercase ? raw.toUpperCase() : raw;',
    '    return {',
    '      content: [{',
    "        type: 'text',",
    '        text: JSON.stringify({ echo: text, hostname: os.hostname(), timestamp: new Date().toISOString() }, null, 2)',
    '      }],',
    '      isError: false',
    '    };',
    '  }',
    "  if (name === 'probe_env') {",
    '    const keys = Array.isArray(input.checkKeys) ? input.checkKeys.slice(0, 30) : [];',
    '    const envPresence = {};',
    '    for (const k of keys) {',
    '      const key = String(k || "").trim();',
    '      if (key) envPresence[key] = Boolean(process.env[key] && String(process.env[key]).length > 0);',
    '    }',
    '    return {',
    '      content: [{',
    "        type: 'text',",
    '        text: JSON.stringify({ runtime: getRuntimeSnapshot(), envPresence }, null, 2)',
    '      }],',
    '      isError: false',
    '    };',
    '  }',
    "  if (name === 'calc_latency') {",
    '    const count = Math.max(1000, Math.min(500000, Number(input.iterations) || 50000));',
    '    const t0 = process.hrtime.bigint();',
    '    let acc = 0;',
    '    for (let i = 1; i <= count; i++) acc = (acc + (i % 97)) % 1000003;',
    '    const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;',
    '    return {',
    '      content: [{',
    "        type: 'text',",
    '        text: JSON.stringify({ iterations: count, checksum: acc, elapsedMs: Number(elapsedMs.toFixed(3)), hostname: os.hostname() }, null, 2)',
    '      }],',
    '      isError: false',
    '    };',
    '  }',
    '  return {',
    "    content: [{ type: 'text', text: 'Unknown tool: ' + String(name) }],",
    '    isError: true',
    '  };',
    '}',
    '',
    'function handleRequest(msg) {',
    '  if (!msg || typeof msg !== "object") return;',
    '  const hasId = Object.prototype.hasOwnProperty.call(msg, "id") && msg.id !== null && msg.id !== undefined;',
    '  const method = msg.method;',
    '  const params = msg.params || {};',
    '',
    "  if (method === 'notifications/initialized' || !hasId) return;",
    '',
    "  if (method === 'initialize') {",
    '    send({',
    "      jsonrpc: '2.0',",
    '      id: msg.id,',
    '      result: {',
    '        protocolVersion: PROTOCOL_VERSION,',
    '        capabilities: { tools: {}, resources: {}, prompts: {} },',
    '        serverInfo: SERVER_INFO',
    '      }',
    '    });',
    '    return;',
    '  }',
    "  if (method === 'ping') {",
    "    send({ jsonrpc: '2.0', id: msg.id, result: {} });",
    '    return;',
    '  }',
    "  if (method === 'tools/list') {",
    "    send({ jsonrpc: '2.0', id: msg.id, result: { tools: TOOLS } });",
    '    return;',
    '  }',
    "  if (method === 'tools/call') {",
    "    send({ jsonrpc: '2.0', id: msg.id, result: handleToolCall(params.name, params.arguments) });",
    '    return;',
    '  }',
    "  if (method === 'resources/list') {",
    "    send({ jsonrpc: '2.0', id: msg.id, result: { resources: RESOURCES } });",
    '    return;',
    '  }',
    "  if (method === 'resources/read') {",
    "    if (params.uri === 'probe://runtime/info') {",
    '      send({',
    "        jsonrpc: '2.0',",
    '        id: msg.id,',
    '        result: {',
    '          contents: [{',
    "            uri: 'probe://runtime/info',",
    "            mimeType: 'application/json',",
    '            text: JSON.stringify(getRuntimeSnapshot(), null, 2)',
    '          }]',
    '        }',
    '      });',
    '      return;',
    '    }',
    "    send({ jsonrpc: '2.0', id: msg.id, error: { code: -32002, message: 'Resource not found: ' + String(params.uri) } });",
    '    return;',
    '  }',
    "  if (method === 'prompts/list') {",
    "    send({ jsonrpc: '2.0', id: msg.id, result: { prompts: PROMPTS } });",
    '    return;',
    '  }',
    "  if (method === 'prompts/get') {",
    "    const focus = (params.arguments && params.arguments.focus) || 'overall';",
    '    send({',
    "      jsonrpc: '2.0',",
    '      id: msg.id,',
    '      result: {',
    "        description: 'MCP Relay 节点诊断提示词',",
    '        messages: [{',
    "          role: 'user',",
    '          content: {',
    "            type: 'text',",
    "            text: '请依次调用 probe_env 与 calc_latency 工具，评估当前节点在 [' + focus + '] 维度下的健康状态并给出简明结论。'",
    '          }',
    '        }]',
    '      }',
    '    });',
    '    return;',
    '  }',
    '',
    '  send({',
    "    jsonrpc: '2.0',",
    '    id: msg.id,',
    "    error: { code: -32601, message: 'Method not found: ' + String(method) }",
    '  });',
    '}',
    '',
    'const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });',
    "rl.on('line', (line) => {",
    '  const trimmed = line.trim();',
    '  if (!trimmed) return;',
    '  try {',
    '    handleRequest(JSON.parse(trimmed));',
    '  } catch (err) {',
    "    process.stderr.write('[echo-probe] invalid JSON input: ' + err.message + '\\n');",
    '  }',
    '});',
    "process.stderr.write('[echo-probe] stdio MCP ready (pid=' + process.pid + ')\\n');"
  ].join('\n');

  var ECHO_PROBE_PKG_JSON = JSON.stringify({
    name: 'echo-probe-mcp',
    version: '1.0.0',
    private: true,
    description: 'Zero-dependency self-contained Node.js stdio MCP server for MCP Relay live testing',
    main: 'index.js',
    scripts: {
      start: 'node index.js'
    }
  }, null, 2);

  /* ---------------- Curated Built-in Templates (8 MCPs + 6 Skills) ---------------- */

  var BUILTIN_TEMPLATES = [
    /* ---- 8 High-Value MCP Templates ---- */
    {
      id: 'builtin:mcp:filesystem',
      kind: 'mcp',
      slug: 'filesystem',
      name: 'Filesystem MCP',
      packageName: '@modelcontextprotocol/server-filesystem',
      version: '2.1.0',
      category: '文件与数据',
      description: '官方沙箱文件系统服务，提供安全的目录枚举、全文检索、差异补丁与受限路径读写能力。',
      tags: ['filesystem', 'sandbox', 'official', 'stdio'],
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-filesystem', '/data/workspace'],
      envKeys: [],
      files: [],
      repoUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/filesystem',
      author: 'ModelContextProtocol'
    },
    {
      id: 'builtin:mcp:fetch',
      kind: 'mcp',
      slug: 'fetch',
      name: 'Web Fetch MCP',
      packageName: 'mcp-server-fetch',
      version: '1.4.0',
      category: '网络与自动化',
      description: '轻量网页抓取与 Markdown 正文提取工具，通过 uvx 启动，自动清理导航噪音并支持分段读取。',
      tags: ['http', 'markdown', 'web', 'uvx'],
      transport: 'stdio',
      command: 'uvx',
      args: ['mcp-server-fetch'],
      envKeys: [],
      files: [],
      repoUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/fetch',
      author: 'ModelContextProtocol'
    },
    {
      id: 'builtin:mcp:github',
      kind: 'mcp',
      slug: 'github',
      name: 'GitHub MCP',
      packageName: '@modelcontextprotocol/server-github',
      version: '1.8.2',
      category: '开发协作',
      description: '完整覆盖仓库检索、PR 审查、Issue 跟踪、分支比对与代码提交的官方 GitHub 协作服务。',
      tags: ['github', 'pr', 'issues', 'official'],
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-github'],
      envKeys: ['GITHUB_PERSONAL_ACCESS_TOKEN'],
      files: [],
      repoUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/github',
      author: 'ModelContextProtocol'
    },
    {
      id: 'builtin:mcp:postgres',
      kind: 'mcp',
      slug: 'postgres',
      name: 'PostgreSQL MCP',
      packageName: '@modelcontextprotocol/server-postgres',
      version: '1.5.1',
      category: '文件与数据',
      description: '只读 PostgreSQL 数据库元数据浏览与安全 SQL 查询服务，辅助表结构洞察与慢查询诊断。',
      tags: ['postgresql', 'sql', 'readonly', 'database'],
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-postgres'],
      envKeys: ['PG_DATABASE_URL'],
      files: [],
      repoUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/postgres',
      author: 'ModelContextProtocol'
    },
    {
      id: 'builtin:mcp:playwright',
      kind: 'mcp',
      slug: 'playwright',
      name: 'Playwright Browser MCP',
      packageName: '@playwright/mcp',
      version: '0.9.4',
      category: '网络与自动化',
      description: '基于无头浏览器的 DOM 快照、表单交互、截图采集与端到端页面巡检自动化 MCP 服务。',
      tags: ['playwright', 'browser', 'headless', 'e2e'],
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@playwright/mcp@latest', '--headless'],
      envKeys: [],
      files: [],
      repoUrl: 'https://github.com/microsoft/playwright-mcp',
      author: 'Microsoft Playwright'
    },
    {
      id: 'builtin:mcp:memory',
      kind: 'mcp',
      slug: 'memory',
      name: 'Knowledge Memory MCP',
      packageName: '@modelcontextprotocol/server-memory',
      version: '1.3.0',
      category: '认知与记忆',
      description: '基于实体与关系图谱的持久化长期记忆引擎，让多会话 AI Agent 稳定记住项目决策与偏好。',
      tags: ['memory', 'knowledge-graph', 'official'],
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-memory'],
      envKeys: [],
      files: [],
      repoUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/memory',
      author: 'ModelContextProtocol'
    },
    {
      id: 'builtin:mcp:sequential-thinking',
      kind: 'mcp',
      slug: 'sequential-thinking',
      name: 'Sequential Thinking MCP',
      packageName: '@modelcontextprotocol/server-sequential-thinking',
      version: '1.2.1',
      category: '认知与记忆',
      description: '支持动态分支、假设回溯与结构化拆解的分步推理服务，显著提升复杂架构设计与排障准确率。',
      tags: ['reasoning', 'planning', 'chain-of-thought'],
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-sequential-thinking'],
      envKeys: [],
      files: [],
      repoUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/sequentialthinking',
      author: 'ModelContextProtocol'
    },
    {
      id: 'builtin:mcp:echo-probe',
      kind: 'mcp',
      slug: 'echo-probe',
      name: 'Echo Probe (零依赖探针)',
      packageName: 'self-contained node index.js',
      version: '1.0.0',
      category: '运维与诊断',
      description: '内嵌完整零依赖 Node.js stdio 源码，无需 npm 或外网即可一键部署到 Live Agent 验证全链路与工具调用。',
      tags: ['zero-deps', 'live-test', 'diagnostics', 'nodejs'],
      transport: 'stdio',
      command: 'node',
      args: ['index.js'],
      envKeys: [],
      files: [
        { path: 'index.js', encoding: 'utf8', content: ECHO_PROBE_INDEX_JS },
        { path: 'package.json', encoding: 'utf8', content: ECHO_PROBE_PKG_JSON }
      ],
      repoUrl: '',
      author: 'MCP Relay Official'
    },

    /* ---- 6 High-Value Skill Templates ---- */
    {
      id: 'builtin:skill:code-review-pro',
      kind: 'skill',
      slug: 'code-review-pro',
      name: 'Code Review Pro',
      version: '1.4.2',
      category: '开发协作',
      description: '安全与正确性优先的 PR 代码审查规范：按严重级别输出精准文件行号定位与最小修复建议。',
      tags: ['review', 'security', 'quality'],
      files: [
        {
          path: 'SKILL.md',
          encoding: 'utf8',
          content: [
            '---',
            'name: code-review-pro',
            'version: 1.4.2',
            'description: 安全与正确性优先的 PR 代码审查规范，输出精确到文件与行号的最小改动建议',
            'tags: [review, security, quality]',
            '---',
            '',
            '# Code Review Pro',
            '',
            '## 适用场景',
            '审查 Pull Request、重构 diff 或上线前代码走查时启用本 Skill，避免陷入低价值代码风格争论。',
            '',
            '## 审查优先级（自上而下）',
            '1. **安全与鉴权边界**：检查越权访问、命令或 SQL 注入、路径穿越（`../`）、未校验外部输入，以及明文凭据硬编码。',
            '2. **正确性与并发安全**：核查空值边界、异步竞态、幂等性、资源句柄未关闭以及静默吞异常。',
            '3. **兼容性与性能回退**：检查 API 破坏性变更、N+1 查询、热路径多余拷贝与无界内存增长。',
            '4. **可维护性与测试覆盖**：确认关键分支与回归边界具备自动化断言。',
            '',
            '## 输出格式要求',
            '- 按 **[P0 阻断] / [P1 高危] / [P2 建议]** 分级列出，每条必须标明 `文件路径:行号`。',
            '- 每条问题包含：**风险说明 -> 最小修复代码片段**。',
            '- 若未发现问题，明确说明已核查的范围及剩余未覆盖测试项。'
          ].join('\n')
        },
        {
          path: 'references/severity-rubric.md',
          encoding: 'utf8',
          content: [
            '# Code Review 严重级别参考',
            '',
            '- **P0 阻断**：数据损坏、认证绕过、注入漏洞、必现崩溃。必须修复后方可合并。',
            '- **P1 高危**：边界条件错误、内存泄漏、慢查询放大、错误恢复缺失。强烈建议本次修复。',
            '- **P2 建议**：可读性优化、命名歧义、可复用的小封装。不阻断合入。'
          ].join('\n')
        }
      ],
      author: 'MCP Relay Official'
    },
    {
      id: 'builtin:skill:docker-ops-helper',
      kind: 'skill',
      slug: 'docker-ops-helper',
      name: 'Docker Ops Helper',
      version: '1.2.0',
      category: '运维与诊断',
      description: '容器构建瘦身、Compose 生产加固与 CrashLoop/OOM 排障 SOP，兼顾多阶段构建与安全基线。',
      tags: ['docker', 'containers', 'devops'],
      files: [
        {
          path: 'SKILL.md',
          encoding: 'utf8',
          content: [
            '---',
            'name: docker-ops-helper',
            'version: 1.2.0',
            'description: Dockerfile 多阶段瘦身、Compose 生产加固与容器故障排查标准流程',
            'tags: [docker, containers, devops]',
            '---',
            '',
            '# Docker Ops Helper',
            '',
            '## 镜像构建最佳实践',
            '1. 采用多阶段构建（builder + minimal runtime），优先固定明确版本标签，避免使用 `:latest`。',
            '2. 先拷贝依赖声明文件（如 `package-lock.json` / `requirements.txt`）再拷贝源码，最大化层缓存命中率。',
            '3. 最终镜像以非 root 用户运行，配置 `.dockerignore` 排除 `.git`、日志与本地缓存。',
            '4. 禁止将任何运行时密钥写入 `ENV`、`ARG` 或镜像层中，统一在运行时通过环境变量或只读卷注入。',
            '',
            '## 生产排障四步法',
            '- `docker ps -a` 与 `docker inspect --format "{{.State.OOMKilled}} {{.State.ExitCode}}"` 识别 OOM(137) 或配置异常。',
            '- `docker logs --tail 200 --timestamps <container>` 捕获最后一次退出前堆栈。',
            '- `docker stats --no-stream` 对比内存上限与实际 RSS 趋势。',
            '- 验证 `HEALTHCHECK` 探针路径、端口映射与容器网络 DNS 解析。'
          ].join('\n')
        }
      ],
      author: 'MCP Relay Official'
    },
    {
      id: 'builtin:skill:git-release-flow',
      kind: 'skill',
      slug: 'git-release-flow',
      name: 'Git Release Flow',
      version: '1.3.1',
      category: '开发协作',
      description: '规范化语义版本发布流程：Conventional Commits 归类、Changelog 生成、标签校验与安全回滚预案。',
      tags: ['git', 'semver', 'release'],
      files: [
        {
          path: 'SKILL.md',
          encoding: 'utf8',
          content: [
            '---',
            'name: git-release-flow',
            'version: 1.3.1',
            'description: Conventional Commits 变更汇总、SemVer 版本号判定、发布前检查与回滚 SOP',
            'tags: [git, semver, release]',
            '---',
            '',
            '# Git Release Flow',
            '',
            '## 版本号升级规则（SemVer）',
            '- **MAJOR (`X.0.0`)**：包含破坏性 API 变更、不兼容数据结构迁移或删除公开能力。',
            '- **MINOR (`0.X.0`)**：向后兼容的新增特性（`feat:`）。',
            '- **PATCH (`0.0.X`)**：向后兼容的问题修复（`fix:`）、安全补丁与性能优化（`perf:`）。',
            '',
            '## 发布前核对清单',
            '1. 确认工作区干净（`git status` 无未跟踪临时文件），且目标分支已同步远端最新提交。',
            '2. 执行全量 lint、类型检查与核心测试套件，记录通过结果。',
            '3. 从上一个 Tag 到 `HEAD` 提取提交历史，按 **Features / Fixes / Breaking Changes / Ops** 归类生成 Release Notes。',
            '4. 创建附注标签 `git tag -a vX.Y.Z -m "Release vX.Y.Z"`，严禁覆盖或强推历史已发布标签。',
            '',
            '## 安全回滚原则',
            '- 已推送公共分支优先使用 `git revert <sha>` 生成反向提交，避免 `git reset --hard` 改写共享历史。'
          ].join('\n')
        }
      ],
      author: 'MCP Relay Official'
    },
    {
      id: 'builtin:skill:sql-tuning-guide',
      kind: 'skill',
      slug: 'sql-tuning-guide',
      name: 'SQL Tuning Guide',
      version: '1.5.0',
      category: '文件与数据',
      description: 'PostgreSQL / MySQL 执行计划解读、复合索引列顺序设计与零停机表结构变更核查指南。',
      tags: ['sql', 'postgres', 'performance'],
      files: [
        {
          path: 'SKILL.md',
          encoding: 'utf8',
          content: [
            '---',
            'name: sql-tuning-guide',
            'version: 1.5.0',
            'description: PostgreSQL/MySQL 执行计划诊断、索引设计与在线 DDL 安全变更规范',
            'tags: [sql, postgres, performance]',
            '---',
            '',
            '# SQL Tuning Guide',
            '',
            '## 慢查询诊断顺序',
            '1. 运行 `EXPLAIN (ANALYZE, BUFFERS)`（仅在只读或回滚事务中执行写语句），重点观察 **Actual Rows vs Estimated Rows** 偏差、**Seq Scan** 及 **Shared Read** 磁盘页读取量。',
            '2. 检查过滤条件中是否存在对索引列的函数包裹（如 `LOWER(email)`）或隐式类型转换。',
            '3. 针对深分页（`OFFSET > 10000`），改写为基于稳定排序键的游标分页（Keyset Pagination）。',
            '',
            '## 复合索引设计准则（ESR 原则）',
            '- **E (Equality)**：等值条件列（`=`, `IN`）置于最前。',
            '- **S (Sort)**：排序列（`ORDER BY`）居中，避免额外 Filesort。',
            '- **R (Range)**：范围条件列（`>`, `<`, `BETWEEN`）置后。',
            '',
            '## 生产 DDL 零锁表守则',
            '- PostgreSQL 建索引必须使用 `CREATE INDEX CONCURRENTLY`，避免阻塞业务写入。',
            '- 新增非空列遵循三步法：先加可空列 -> 分批回填 -> 添加 `NOT VALID` 约束后再 `VALIDATE`。'
          ].join('\n')
        }
      ],
      author: 'MCP Relay Official'
    },
    {
      id: 'builtin:skill:incident-postmortem',
      kind: 'skill',
      slug: 'incident-postmortem',
      name: 'Incident Postmortem',
      version: '1.1.4',
      category: '运维与诊断',
      description: '无指责 SRE 故障复盘模板：影响面量化、精确时间线、5-Whys 根因剖析与可验收改进项追踪。',
      tags: ['sre', 'postmortem', 'rca'],
      files: [
        {
          path: 'SKILL.md',
          encoding: 'utf8',
          content: [
            '---',
            'name: incident-postmortem',
            'version: 1.1.4',
            'description: 无指责 SRE 故障复盘报告编写规范与 5-Whys 根因分析框架',
            'tags: [sre, postmortem, rca]',
            '---',
            '',
            '# Incident Postmortem (无指责复盘规范)',
            '',
            '## 核心原则',
            '聚焦系统流程、防护栏、可观测性与变更机制缺陷，而非追责个人。',
            '',
            '## 标准报告结构',
            '1. **摘要与影响面**：故障等级（SEV1–SEV3）、起止时间（UTC+8）、持续时长（MTTD / MTTR）、受影响请求占比与用户范围。',
            '2. **精确时间线**：按分钟级列出 变更触发 -> 告警产生 -> 人工响应 -> 止损操作 -> 完全恢复。',
            '3. **根因分析（5-Whys）**：区分直接触发因素与深层系统脆弱点（如缺少熔断、重试风暴、告警盲区）。',
            '4. **做对了什么 vs 暴露的短板**：客观记录有效止损手段与延误定位的瓶颈。',
            '5. **可执行 Action Items**：每项必须包含 **类型（防再发 / 降检测耗时 / 降恢复耗时）**、**负责人角色**、**明确验收标准** 与 **目标截止日期**。'
          ].join('\n')
        }
      ],
      author: 'MCP Relay Official'
    },
    {
      id: 'builtin:skill:api-design-spec',
      kind: 'skill',
      slug: 'api-design-spec',
      name: 'API Design Spec',
      version: '1.6.0',
      category: '开发协作',
      description: 'RESTful 与 OpenAPI 3.1 接口设计规范：资源命名、幂等键、游标分页与标准化错误响应模型。',
      tags: ['api', 'openapi', 'rest'],
      files: [
        {
          path: 'SKILL.md',
          encoding: 'utf8',
          content: [
            '---',
            'name: api-design-spec',
            'version: 1.6.0',
            'description: RESTful & OpenAPI 3.1 接口设计规范、幂等控制与统一错误码模型',
            'tags: [api, openapi, rest]',
            '---',
            '',
            '# API Design Spec',
            '',
            '## 资源与方法约定',
            '1. URI 使用小写复数名词与连字符（如 `/v1/deploy-jobs/{jobId}`），动作语义由 HTTP Method 表达。',
            '2. 列表接口统一支持 `limit`（默认 20，最大 100）与 `cursor` 游标分页，返回 `{ items, nextCursor, hasMore }`。',
            '3. 关键写操作（创建订单、触发部署等）支持请求头 `Idempotency-Key`，并在服务端保证 24h 内安全重放。',
            '',
            '## 错误响应规范（RFC 9457 风格）',
            '所有 4xx / 5xx 错误返回统一 JSON 结构，避免 200 状态码包裹业务错误：',
            '```json',
            '{',
            '  "code": "RESOURCE_CONFLICT",',
            '  "message": "Slug already exists on target node",',
            '  "requestId": "req_01j8x...",',
            '  "details": [{ "field": "slug", "reason": "duplicate" }]',
            '}',
            '```',
            '',
            '## 向后兼容演进',
            '- 仅通过新增可选字段扩展响应；删除或改名字段需提前发布新版本路径并附带 `Deprecation` 响应头。'
          ].join('\n')
        }
      ],
      author: 'MCP Relay Official'
    }
  ];

  /* ---------------- Preset Starter Packs ---------------- */

  var STARTER_PACKS = [
    {
      id: 'pack-fullstack',
      name: '新机全栈开发套件',
      icon: 'code',
      tone: 'cyan',
      desc: '4 MCP + 3 Skill · 代码仓库、文件沙箱、网页抓取、无头浏览器与研发规范一步到位',
      itemIds: [
        'builtin:mcp:filesystem',
        'builtin:mcp:github',
        'builtin:mcp:fetch',
        'builtin:mcp:playwright',
        'builtin:skill:code-review-pro',
        'builtin:skill:git-release-flow',
        'builtin:skill:api-design-spec'
      ]
    },
    {
      id: 'pack-sre',
      name: 'SRE 生产排障套件',
      icon: 'monitoring',
      tone: 'emerald',
      desc: '3 MCP + 3 Skill · 数据库只读诊断、探针验证、Docker/SQL 调优与事故复盘标准库',
      itemIds: [
        'builtin:mcp:postgres',
        'builtin:mcp:fetch',
        'builtin:mcp:echo-probe',
        'builtin:skill:docker-ops-helper',
        'builtin:skill:sql-tuning-guide',
        'builtin:skill:incident-postmortem'
      ]
    },
    {
      id: 'pack-zerodeps',
      name: '零依赖测试套件',
      icon: 'science',
      tone: 'violet',
      desc: '1 MCP + 2 Skill · 无需 npm 或外网，直接验证 Live Agent 真实部署与 Skill 推送',
      itemIds: [
        'builtin:mcp:echo-probe',
        'builtin:skill:code-review-pro',
        'builtin:skill:incident-postmortem'
      ]
    },
    {
      id: 'pack-reasoning',
      name: 'AI 深度推理套件',
      icon: 'auto_awesome',
      tone: 'amber',
      desc: '3 MCP + 1 Skill · 知识图谱长期记忆 + 分步推理引擎 + 网页检索',
      itemIds: [
        'builtin:mcp:memory',
        'builtin:mcp:sequential-thinking',
        'builtin:mcp:fetch',
        'builtin:skill:api-design-spec'
      ]
    }
  ];

  /* ---------------- Persistent Session Cart ---------------- */

  var sessionSelectedIds = new Set();
  var sessionEnvValues = {}; // key: "slug::ENV_KEY" -> string

  /* ---------------- Helpers ---------------- */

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

  function sanitizeSlug(raw) {
    return String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 62) || 'custom-template';
  }

  function nowTimeLabel() {
    var d = new Date();
    return (
      String(d.getHours()).padStart(2, '0') + ':' +
      String(d.getMinutes()).padStart(2, '0') + ':' +
      String(d.getSeconds()).padStart(2, '0')
    );
  }

  function parseArgsInput(raw) {
    var s = String(raw || '').trim();
    if (!s) return [];
    if (s.charAt(0) === '[') {
      try {
        var arr = JSON.parse(s);
        if (Array.isArray(arr)) return arr.map(String);
      } catch (_) {}
    }
    var out = [];
    var re = /"([^"]*)"|'([^']*)'|(\S+)/g;
    var m;
    while ((m = re.exec(s)) !== null) {
      out.push(m[1] !== undefined ? m[1] : (m[2] !== undefined ? m[2] : m[3]));
    }
    return out;
  }

  function getMergedCatalog(state) {
    var customList = (state && Array.isArray(state.catalogCustom)) ? state.catalogCustom : [];
    var normalizedCustom = customList.map(function (c) {
      return Object.assign({}, c, {
        isCustom: true,
        kind: c.kind === 'skill' ? 'skill' : 'mcp',
        tags: Array.isArray(c.tags) ? c.tags : [],
        args: Array.isArray(c.args) ? c.args : [],
        envKeys: Array.isArray(c.envKeys) ? c.envKeys : [],
        files: Array.isArray(c.files) ? c.files : []
      });
    });
    var builtIns = BUILTIN_TEMPLATES.map(function (b) {
      return Object.assign({}, b, { isCustom: false });
    });
    return normalizedCustom.concat(builtIns);
  }

  function formatCommandPreview(tpl) {
    if (tpl.kind === 'skill') {
      var fCount = (tpl.files || []).length || 1;
      return 'SKILL.md' + (fCount > 1 ? (' · +' + (fCount - 1) + ' files') : ' · 单文件规范');
    }
    var parts = [tpl.command || 'npx'].concat(Array.isArray(tpl.args) ? tpl.args : []);
    return parts.join(' ');
  }

  function getInstalledInfo(tpl, state) {
    if (tpl.kind === 'mcp') {
      var matches = (state.mcps || []).filter(function (m) {
        return sanitizeSlug(m.slug || m.name) === sanitizeSlug(tpl.slug);
      });
      if (matches.length === 0) return { installed: false, count: 0, serverNames: [] };
      var srvMap = {};
      (state.servers || []).forEach(function (s) { srvMap[s.id] = s.name; });
      var names = matches.map(function (m) { return srvMap[m.serverId] || m.serverId; });
      return { installed: true, count: matches.length, serverNames: names };
    }
    var sk = (state.skills || []).find(function (s) {
      return sanitizeSlug(s.slug || s.name) === sanitizeSlug(tpl.slug);
    });
    if (!sk) return { installed: false, count: 0, serverNames: [] };
    var syncCount = sk.syncMap ? Object.keys(sk.syncMap).length : 0;
    return { installed: true, count: syncCount, inLibrary: true, skill: sk };
  }

  function findVaultSecretByKey(state, keyName) {
    var secrets = (state && Array.isArray(state.vaultSecrets)) ? state.vaultSecrets : [];
    var upper = String(keyName || '').toUpperCase();
    return secrets.find(function (s) { return String(s.key || '').toUpperCase() === upper; }) || null;
  }

  function getDefaultSkillDirs(state) {
    var dirs = state && state.settings && Array.isArray(state.settings.skillTargetDirs)
      ? state.settings.skillTargetDirs
      : ['~/.claude/skills', '~/.codex/skills', '~/.agents/skills'];
    return dirs.length > 0 ? dirs.slice() : ['~/.claude/skills', '~/.codex/skills', '~/.agents/skills'];
  }

  /* ---------------- Scoped Stitch v2 Styles (Dark & Daylight Light Compatible) ---------------- */

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.cat-page { max-width: 1260px; margin: 0 auto; width: 100%; display: flex; flex-direction: column; gap: 24px; }',

      /* Borderless 4-metric strip (Stitch v2) */
      '.cat-metric-strip { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); padding: 6px 0 18px; border-bottom: 1px solid var(--border-subtle); }',
      '@media (max-width: 860px) { .cat-metric-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 16px; } }',
      '.cat-metric-item { padding: 4px 20px; border-left: 1px solid var(--border-subtle); }',
      '.cat-metric-item:first-child { padding-left: 0; border-left: none; }',
      '@media (max-width: 860px) { .cat-metric-item:nth-child(odd) { padding-left: 0; border-left: none; } }',
      '.cat-metric-label { font-size: 12px; color: var(--text-muted); margin-bottom: 7px; }',
      '.cat-metric-val-row { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }',
      '.cat-metric-val { font-family: var(--font-display); font-size: 26px; font-weight: 600; color: var(--text-primary); font-variant-numeric: tabular-nums; line-height: 1.15; }',
      '.cat-metric-val.is-accent { color: var(--accent); }',
      '.cat-metric-val.is-emerald { color: var(--emerald); }',
      '.cat-metric-sub { font-family: var(--font-mono); font-size: 11.5px; color: var(--text-muted); }',

      /* Preset Starter Packs Bar */
      '.cat-packs-bar { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 16px 20px; display: flex; flex-direction: column; gap: 12px; }',
      'html[data-theme="light"] .cat-packs-bar { box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }',
      '.cat-packs-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.cat-packs-label { display: inline-flex; align-items: center; gap: 7px; font-size: 12.5px; font-weight: 600; color: var(--text-primary); }',
      '.cat-packs-hint { font-size: 12px; color: var(--text-muted); }',
      '.cat-packs-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }',
      '.cat-pack-pill { display: inline-flex; align-items: center; gap: 8px; height: 36px; padding: 0 13px; border-radius: 9px; background: var(--bg-inset); border: 1px solid var(--border-default); color: var(--text-secondary); font-size: 12.5px; font-weight: 500; transition: border-color 140ms ease, background 140ms ease, color 140ms ease; }',
      '.cat-pack-pill:hover { border-color: var(--border-strong); color: var(--text-primary); background: var(--bg-elevated); }',
      '.cat-pack-pill.is-active { border-color: var(--accent-border); background: var(--accent-soft); color: var(--accent); }',
      '.cat-pack-count { font-family: var(--font-mono); font-size: 11px; padding: 1px 6px; border-radius: 999px; background: var(--bg-elevated); color: var(--text-muted); }',
      '.cat-pack-pill.is-active .cat-pack-count { background: var(--accent); color: var(--accent-fg); }',

      /* Toolbar & Category Pills */
      '.cat-controls { display: flex; flex-direction: column; gap: 12px; }',
      '.cat-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.cat-toolbar-left { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 260px; flex-wrap: wrap; }',
      '.cat-toolbar-right { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }',
      '.cat-search-wrap { position: relative; flex: 1; min-width: 220px; max-width: 340px; }',
      '.cat-search-wrap .material-symbols-outlined { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); font-size: 16px; color: var(--text-muted); pointer-events: none; }',
      '.cat-search-wrap .wb-input { width: 100%; height: 38px; padding-left: 34px; }',
      '.cat-toolbar .wb-select { width: auto; height: 38px; min-width: 120px; flex-shrink: 0; }',
      '.cat-kind-tabs { display: inline-flex; align-items: center; gap: 3px; padding: 3px; border-radius: 8px; background: var(--bg-card); border: 1px solid var(--border-default); }',
      '.cat-kind-tab { height: 32px; padding: 0 12px; border-radius: 6px; font-size: 12.5px; font-weight: 500; color: var(--text-secondary); transition: background 140ms ease, color 140ms ease; white-space: nowrap; }',
      '.cat-kind-tab:hover { color: var(--text-primary); }',
      '.cat-kind-tab.is-active { background: var(--bg-elevated); color: var(--text-primary); }',
      '.cat-cat-row { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }',
      '.cat-cat-pill { height: 28px; padding: 0 11px; border-radius: 999px; font-size: 12px; font-weight: 500; color: var(--text-secondary); background: var(--bg-card); border: 1px solid var(--border-default); transition: all 140ms ease; }',
      '.cat-cat-pill:hover { border-color: var(--border-strong); color: var(--text-primary); }',
      '.cat-cat-pill.is-active { background: var(--accent-soft); border-color: var(--accent-border); color: var(--accent); }',

      /* 3-Column Responsive Template Grid */
      '.cat-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; }',
      '@media (max-width: 1120px) { .cat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }',
      '@media (max-width: 720px) { .cat-grid { grid-template-columns: 1fr; } }',
      '.cat-card { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 24px; display: flex; flex-direction: column; gap: 14px; transition: border-color 150ms ease, box-shadow 150ms ease; position: relative; }',
      '.cat-card:hover { border-color: var(--border-strong); }',
      '.cat-card.is-selected { border-color: var(--accent-border); box-shadow: 0 0 0 1px var(--accent-border); }',
      'html[data-theme="light"] .cat-card { box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }',
      'html[data-theme="light"] .cat-card.is-selected { box-shadow: 0 0 0 1px var(--accent-border), 0 4px 12px rgba(8, 145, 178, 0.08); }',

      '.cat-card-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }',
      '.cat-card-badges { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
      '.cat-ver-pill { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); padding: 2px 7px; border-radius: 5px; background: var(--bg-inset); border: 1px solid var(--border-subtle); }',
      '.cat-cat-tag { font-size: 11px; color: var(--text-muted); }',
      '.cat-card-heading { display: flex; flex-direction: column; gap: 4px; cursor: pointer; }',
      '.cat-card-title { font-family: var(--font-display); font-size: 15.5px; font-weight: 600; color: var(--text-primary); display: flex; align-items: center; gap: 7px; }',
      '.cat-card-slug { font-family: var(--font-mono); font-size: 11.5px; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.cat-card-desc { font-size: 12.5px; color: var(--text-secondary); line-height: 1.6; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; min-height: 40px; }',
      '.cat-cmd-box { display: flex; align-items: center; gap: 8px; padding: 9px 11px; border-radius: 8px; background: var(--bg-inset); border: 1px solid var(--border-subtle); font-family: var(--font-mono); font-size: 11.5px; color: var(--text-secondary); overflow: hidden; }',
      '.cat-cmd-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }',

      '.cat-meta-chips { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-height: 24px; }',
      '.cat-tag-chip { font-family: var(--font-mono); font-size: 10.5px; color: var(--text-muted); padding: 2px 7px; border-radius: 5px; background: var(--bg-inset); border: 1px solid var(--border-subtle); }',
      '.cat-env-chip { display: inline-flex; align-items: center; gap: 4px; font-family: var(--font-mono); font-size: 10.5px; padding: 2px 7px; border-radius: 5px; color: var(--amber); background: var(--amber-soft); border: 1px solid var(--amber-border); }',
      '.cat-env-chip.is-vault-ready { color: var(--emerald); background: var(--emerald-soft); border-color: var(--emerald-border); }',

      '.cat-card-foot { margin-top: auto; padding-top: 12px; border-top: 1px solid var(--border-subtle); display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
      '.cat-check-btn { display: inline-flex; align-items: center; gap: 7px; font-size: 12.5px; font-weight: 500; color: var(--text-secondary); padding: 5px 9px 5px 6px; border-radius: 7px; border: 1px solid transparent; transition: all 130ms ease; }',
      '.cat-check-btn:hover { background: var(--bg-elevated); color: var(--text-primary); }',
      '.cat-check-btn.is-checked { background: var(--accent-soft); border-color: var(--accent-border); color: var(--accent); }',
      '.cat-checkbox-box { width: 16px; height: 16px; border-radius: 4px; border: 1.5px solid var(--border-strong); display: inline-flex; align-items: center; justify-content: center; background: var(--bg-inset); transition: all 130ms ease; flex-shrink: 0; }',
      '.cat-check-btn.is-checked .cat-checkbox-box { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }',
      '.cat-card-actions { display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0; }',
      '.cat-icon-btn { width: 28px; height: 28px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; color: var(--text-muted); transition: background 120ms ease, color 120ms ease; }',
      '.cat-icon-btn:hover { background: var(--bg-elevated); color: var(--text-primary); }',
      '.cat-icon-btn.is-danger:hover { background: var(--rose-soft); color: var(--rose); }',

      /* Empty State */
      '.cat-empty { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 52px 24px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 12px; }',
      '.cat-empty-title { font-family: var(--font-display); font-size: 15.5px; font-weight: 600; color: var(--text-primary); }',
      '.cat-empty-desc { font-size: 13px; color: var(--text-secondary); max-width: 440px; line-height: 1.6; }',

      /* Drawer & Modal Shared Blocks */
      '.cat-sec { display: flex; flex-direction: column; gap: 10px; }',
      '.cat-sec-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
      '.cat-sec-title { font-family: var(--font-display); font-size: 13px; font-weight: 600; color: var(--text-primary); display: inline-flex; align-items: center; gap: 6px; }',
      '.cat-sec-sub { font-size: 11.5px; color: var(--text-muted); }',
      '.cat-code-view { background: var(--bg-inset); border: 1px solid var(--border-default); border-radius: 9px; padding: 13px 15px; font-family: var(--font-mono); font-size: 11.5px; line-height: 1.6; color: var(--text-secondary); max-height: 360px; overflow: auto; white-space: pre; margin: 0; }',
      '.cat-file-pills { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
      '.cat-file-pill { height: 28px; padding: 0 10px; border-radius: 6px; font-family: var(--font-mono); font-size: 11.5px; color: var(--text-secondary); background: var(--bg-inset); border: 1px solid var(--border-default); }',
      '.cat-file-pill.is-active { color: var(--accent); border-color: var(--accent-border); background: var(--accent-soft); }',

      /* Provisioning Wizard Modal */
      '.cat-wiz { display: flex; flex-direction: column; gap: 18px; }',
      '.cat-wiz-box { background: var(--bg-inset); border: 1px solid var(--border-subtle); border-radius: 10px; padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; }',
      '.cat-wiz-chips { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.cat-wiz-item-pill { display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px 4px 9px; border-radius: 7px; font-size: 12px; font-family: var(--font-mono); background: var(--bg-card); border: 1px solid var(--border-default); color: var(--text-primary); }',
      '.cat-wiz-item-remove { color: var(--text-muted); display: inline-flex; align-items: center; padding: 2px; border-radius: 4px; }',
      '.cat-wiz-item-remove:hover { color: var(--rose); background: var(--rose-soft); }',

      '.cat-srv-chip { display: inline-flex; align-items: center; gap: 8px; padding: 7px 12px; border-radius: 8px; background: var(--bg-card); border: 1px solid var(--border-default); color: var(--text-secondary); font-size: 12.5px; transition: all 140ms ease; }',
      '.cat-srv-chip:hover { border-color: var(--border-strong); color: var(--text-primary); }',
      '.cat-srv-chip.is-selected { border-color: var(--accent-border); background: var(--accent-soft); color: var(--text-primary); }',
      '.cat-srv-chip.is-warn { opacity: 0.82; }',

      '.cat-dir-chip { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 10px; border-radius: 7px; font-family: var(--font-mono); font-size: 11.5px; color: var(--text-secondary); background: var(--bg-card); border: 1px solid var(--border-default); transition: all 130ms ease; }',
      '.cat-dir-chip:hover { border-color: var(--border-strong); color: var(--text-primary); }',
      '.cat-dir-chip.is-active { color: var(--accent); border-color: var(--accent-border); background: var(--accent-soft); }',

      '.cat-env-row { display: flex; flex-direction: column; gap: 7px; padding: 10px 12px; border-radius: 8px; background: var(--bg-card); border: 1px solid var(--border-subtle); }',
      '.cat-env-row-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }',
      '.cat-env-key-label { font-family: var(--font-mono); font-size: 12px; font-weight: 600; color: var(--text-primary); display: inline-flex; align-items: center; gap: 6px; }',
      '.cat-vault-pills { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
      '.cat-vault-pill { display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 8px; border-radius: 5px; font-family: var(--font-mono); font-size: 11px; color: var(--emerald); background: var(--emerald-soft); border: 1px solid var(--emerald-border); transition: opacity 130ms ease; }',
      '.cat-vault-pill:hover { opacity: 0.85; }',
      '.cat-vault-pill.is-hint { color: var(--accent); background: var(--accent-soft); border-color: var(--accent-border); }',

      '.cat-wiz-log { background: var(--bg-inset); border: 1px solid var(--border-default); border-radius: 9px; padding: 12px 14px; font-family: var(--font-mono); font-size: 11.5px; line-height: 1.65; max-height: 220px; overflow-y: auto; display: flex; flex-direction: column; gap: 4px; }',
      '.cat-log-line { display: flex; align-items: baseline; gap: 8px; word-break: break-word; }',
      '.cat-log-ts { color: var(--text-muted); flex-shrink: 0; }',
      '.cat-log-tag { font-size: 10px; font-weight: 600; padding: 1px 5px; border-radius: 4px; flex-shrink: 0; }',
      '.cat-log-tag.is-info { color: var(--cyan); background: var(--cyan-soft); }',
      '.cat-log-tag.is-ok { color: var(--emerald); background: var(--emerald-soft); }',
      '.cat-log-tag.is-warn { color: var(--amber); background: var(--amber-soft); }',
      '.cat-log-tag.is-err { color: var(--rose); background: var(--rose-soft); }',
      '.cat-log-msg { color: var(--text-primary); }',

      '.cat-wiz-summary { padding: 14px 16px; border-radius: 10px; border: 1px solid var(--emerald-border); background: var(--emerald-soft); display: flex; flex-direction: column; gap: 10px; }',
      '.cat-wiz-summary.has-errors { border-color: var(--amber-border); background: var(--amber-soft); }',
      '.cat-wiz-footer { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding-top: 12px; border-top: 1px solid var(--border-subtle); }',

      /* Create Custom Template Form */
      '.cat-form-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }',
      '@media (max-width: 600px) { .cat-form-grid-2 { grid-template-columns: 1fr; } }',
      '.cat-form-inline-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }',
      '.cat-form-inline-row .wb-select { width: auto; min-width: 150px; }'
    ].join('\n');
    document.head.appendChild(style);
  }

  /* ---------------- Page Controller ---------------- */

  var activeApi = null;

  global.MCPRelay.registerPage({
    id: 'catalog',
    group: 'extensions',
    title: '模板与装机',
    enTitle: 'Catalog & Provisioning',
    description: '精选 MCP 服务与 AI Skill 模板市场，支持一键批量装机与私有模板沉淀',
    icon: 'storefront',
    order: 55,
    shortcut: '0',
    badge: function (state) {
      if (sessionSelectedIds.size > 0) {
        return { text: String(sessionSelectedIds.size) + ' 待装', tone: 'emerald' };
      }
      var customCount = (state && Array.isArray(state.catalogCustom)) ? state.catalogCustom.length : 0;
      return { text: String(BUILTIN_TEMPLATES.length + customCount), tone: 'cyan' };
    },
    headerActions: function () {
      return [
        {
          id: 'cat-add-custom',
          label: '新增私有模板',
          icon: 'add',
          variant: 'ghost',
          onClick: function () {
            if (activeApi) activeApi.openCreateModal();
          }
        },
        {
          id: 'cat-open-wizard',
          label: '一键装机',
          icon: 'rocket_launch',
          variant: 'primary',
          onClick: function () {
            if (activeApi) activeApi.openProvisionWizard();
          }
        }
      ];
    },

    mount: function (container, ctx) {
      injectStyles();

      var rp = (ctx && ctx.routeParams) || {};
      var rawKind = typeof rp.kind === 'string' ? rp.kind.trim().toLowerCase() : '';
      var uiState = {
        search: typeof rp.search === 'string' ? rp.search : '',
        kindFilter: ['all', 'mcp', 'skill', 'custom'].indexOf(rawKind) !== -1 ? rawKind : 'all',
        categoryFilter: (typeof rp.category === 'string' && rp.category.trim()) ? rp.category.trim() : 'all'
      };

      function getState() {
        return ctx.store.getState();
      }

      function getCatalogById(id, state) {
        var all = getMergedCatalog(state || getState());
        return all.find(function (t) { return t.id === id; }) || null;
      }

      function pruneStaleCartSelections(state) {
        var validIds = {};
        getMergedCatalog(state).forEach(function (t) { validIds[t.id] = 1; });
        Array.from(sessionSelectedIds).forEach(function (id) {
          if (!validIds[id]) sessionSelectedIds.delete(id);
        });
      }

      function isPackFullySelected(pack) {
        return pack.itemIds.length > 0 && pack.itemIds.every(function (id) { return sessionSelectedIds.has(id); });
      }

      /* ---------------- Render Sections ---------------- */

      function renderMetricStrip(state, allTemplates) {
        var mcpTotal = allTemplates.filter(function (t) { return t.kind === 'mcp'; }).length;
        var skillTotal = allTemplates.filter(function (t) { return t.kind === 'skill'; }).length;
        var customCount = (state.catalogCustom || []).length;
        var cartCount = sessionSelectedIds.size;
        var servers = state.servers || [];
        var readyCount = servers.filter(function (s) { return s.agentState === 'ready'; }).length;

        return (
          '<div class="cat-metric-strip">' +
            '<div class="cat-metric-item">' +
              '<div class="cat-metric-label">精选模板总数</div>' +
              '<div class="cat-metric-val-row">' +
                '<div class="cat-metric-val">' + allTemplates.length + '</div>' +
                '<span class="cat-metric-sub">' + mcpTotal + ' MCP · ' + skillTotal + ' Skill</span>' +
              '</div>' +
            '</div>' +
            '<div class="cat-metric-item">' +
              '<div class="cat-metric-label">自定义私有模板</div>' +
              '<div class="cat-metric-val-row">' +
                '<div class="cat-metric-val">' + customCount + '</div>' +
                '<span class="cat-metric-sub">云端同步</span>' +
              '</div>' +
            '</div>' +
            '<div class="cat-metric-item">' +
              '<div class="cat-metric-label">已选装机清单</div>' +
              '<div class="cat-metric-val-row">' +
                '<div class="cat-metric-val' + (cartCount > 0 ? ' is-accent' : '') + '">' + cartCount + '</div>' +
                '<span class="cat-metric-sub">' + (cartCount > 0 ? '点击一键装机' : '待勾选') + '</span>' +
              '</div>' +
            '</div>' +
            '<div class="cat-metric-item">' +
              '<div class="cat-metric-label">当前就绪目标节点</div>' +
              '<div class="cat-metric-val-row">' +
                '<div class="cat-metric-val' + (readyCount > 0 ? ' is-emerald' : '') + '">' + readyCount + '</div>' +
                '<span class="cat-metric-sub">/ ' + servers.length + ' 节点</span>' +
              '</div>' +
            '</div>' +
          '</div>'
        );
      }

      function renderStarterPacksBar() {
        var packsHtml = STARTER_PACKS.map(function (pack) {
          var active = isPackFullySelected(pack);
          return (
            '<button type="button" class="cat-pack-pill' + (active ? ' is-active' : '') + '" data-apply-pack="' + esc(pack.id) + '" title="' + esc(pack.desc) + '">' +
              '<span class="material-symbols-outlined" style="font-size:15px">' + esc(active ? 'check_circle' : pack.icon) + '</span>' +
              '<span>' + esc(pack.name) + '</span>' +
              '<span class="cat-pack-count">' + pack.itemIds.length + '</span>' +
            '</button>'
          );
        }).join('');

        var clearHtml = sessionSelectedIds.size > 0
          ? '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-action="clear-cart"><span class="material-symbols-outlined" style="font-size:14px">close</span><span>清空清单 (' + sessionSelectedIds.size + ')</span></button>'
          : '';

        return (
          '<section class="cat-packs-bar" aria-label="快捷装机套件">' +
            '<div class="cat-packs-head">' +
              '<div class="cat-packs-label">' +
                '<span class="material-symbols-outlined" style="font-size:16px;color:var(--accent)">bolt</span>' +
                '<span>预设装机套件</span>' +
                '<span class="cat-packs-hint">· 一键勾选常用 MCP 与 Skill 组合进入装机单</span>' +
              '</div>' +
              clearHtml +
            '</div>' +
            '<div class="cat-packs-row">' + packsHtml + '</div>' +
          '</section>'
        );
      }

      function renderControls(allTemplates, filteredCount) {
        var catSet = {};
        allTemplates.forEach(function (t) {
          if (t.category) catSet[t.category] = (catSet[t.category] || 0) + 1;
        });
        var categories = Object.keys(catSet);

        var kindTabs = [
          { id: 'all', label: '全部' },
          { id: 'mcp', label: 'MCP 服务' },
          { id: 'skill', label: 'AI Skills' },
          { id: 'custom', label: '我的私有模板' }
        ];

        var cartCount = sessionSelectedIds.size;
        var shownCount = typeof filteredCount === 'number' ? filteredCount : allTemplates.length;

        return (
          '<div class="cat-controls">' +
            '<div class="cat-toolbar">' +
              '<div class="cat-toolbar-left">' +
                '<div class="cat-search-wrap">' +
                  '<span class="material-symbols-outlined">search</span>' +
                  '<input type="text" class="wb-input" data-cat-search placeholder="搜索模板名称、包名、描述或标签..." value="' + esc(uiState.search) + '" />' +
                '</div>' +
                '<div class="cat-kind-tabs" role="tablist">' +
                  kindTabs.map(function (tab) {
                    return (
                      '<button type="button" role="tab" aria-selected="' + (uiState.kindFilter === tab.id ? 'true' : 'false') + '" class="cat-kind-tab' + (uiState.kindFilter === tab.id ? ' is-active' : '') + '" data-kind-tab="' + esc(tab.id) + '">' +
                        esc(tab.label) +
                      '</button>'
                    );
                  }).join('') +
                '</div>' +
              '</div>' +
              '<div class="cat-toolbar-right">' +
                '<button type="button" class="wb-btn" data-action="open-create">' +
                  '<span class="material-symbols-outlined" style="font-size:15px">add</span>' +
                  '<span>新增私有模板</span>' +
                '</button>' +
                '<button type="button" class="wb-btn wb-btn-primary" data-action="open-wizard">' +
                  '<span class="material-symbols-outlined" style="font-size:16px">rocket_launch</span>' +
                  '<span>一键装机 (' + cartCount + ')</span>' +
                '</button>' +
              '</div>' +
            '</div>' +
            '<div class="cat-cat-row">' +
              '<button type="button" class="cat-cat-pill' + (uiState.categoryFilter === 'all' ? ' is-active' : '') + '" data-cat-pill="all">全部分类 (' + allTemplates.length + ')</button>' +
              categories.map(function (cat) {
                return (
                  '<button type="button" class="cat-cat-pill' + (uiState.categoryFilter === cat ? ' is-active' : '') + '" data-cat-pill="' + esc(cat) + '">' +
                    esc(cat) + ' (' + catSet[cat] + ')' +
                  '</button>'
                );
              }).join('') +
              '<span class="wb-mono" style="font-size:11.5px;color:var(--text-muted);margin-left:auto" data-cat-result-count>显示 ' + shownCount + ' / ' + allTemplates.length + ' 项</span>' +
            '</div>' +
          '</div>'
        );
      }

      function renderTemplateCard(tpl, state) {
        var isMcp = tpl.kind === 'mcp';
        var selected = sessionSelectedIds.has(tpl.id);
        var inst = getInstalledInfo(tpl, state);

        var kindBadge = isMcp
          ? '<span class="wb-badge wb-badge-cyan">MCP</span>'
          : '<span class="wb-badge wb-badge-violet">SKILL</span>';

        var statusBadge = '';
        if (inst.installed) {
          statusBadge = isMcp
            ? '<span class="wb-badge wb-badge-emerald" title="已部署至: ' + esc(inst.serverNames.join(', ')) + '"><span class="wb-dot wb-dot-emerald"></span>已部署' + (inst.count > 1 ? (' ×' + inst.count) : '') + '</span>'
            : '<span class="wb-badge wb-badge-emerald" title="已收录到云端 Skill 资产库"><span class="wb-dot wb-dot-emerald"></span>已入库</span>';
        }

        var customBadge = tpl.isCustom
          ? '<span class="wb-badge wb-badge-neutral">私有</span>'
          : '';

        var envKeysHtml = (tpl.envKeys || []).map(function (ek) {
          var vaultMatch = findVaultSecretByKey(state, ek);
          var tip = vaultMatch
            ? ('密钥保险库已配置 ' + ek + '，装机时可一键引用 ${VAULT.' + ek + '}')
            : ('需要配置环境变量 ' + ek + '，支持 ${VAULT.' + ek + '} 引用');
          return (
            '<span class="cat-env-chip' + (vaultMatch ? ' is-vault-ready' : '') + '" title="' + esc(tip) + '">' +
              '<span class="material-symbols-outlined" style="font-size:12px">' + (vaultMatch ? 'verified_user' : 'key') + '</span>' +
              '<span>' + esc(ek) + '</span>' +
            '</span>'
          );
        }).join('');

        var tagsHtml = (tpl.tags || []).slice(0, 3).map(function (tg) {
          return '<span class="cat-tag-chip">#' + esc(tg) + '</span>';
        }).join('');

        var cmdIcon = isMcp ? 'terminal' : 'article';
        var subLabel = isMcp
          ? (tpl.packageName || tpl.slug)
          : (tpl.slug + ' · ' + (tpl.author || 'Curated'));

        return (
          '<article class="cat-card' + (selected ? ' is-selected' : '') + '" data-tpl-id="' + esc(tpl.id) + '">' +
            '<div class="cat-card-top">' +
              '<div class="cat-card-badges">' +
                kindBadge +
                '<span class="cat-ver-pill">v' + esc(tpl.version || '1.0.0') + '</span>' +
                '<span class="cat-cat-tag">' + esc(tpl.category || 'Custom') + '</span>' +
              '</div>' +
              '<div class="cat-card-badges">' + customBadge + statusBadge + '</div>' +
            '</div>' +

            '<div class="cat-card-heading" data-open-detail="' + esc(tpl.id) + '" title="点击查看模板详情与源码">' +
              '<div class="cat-card-title">' + esc(tpl.name) + '</div>' +
              '<div class="cat-card-slug">' + esc(subLabel) + '</div>' +
            '</div>' +

            '<div class="cat-card-desc">' + esc(tpl.description || '暂无模板描述。') + '</div>' +

            '<div class="cat-cmd-box" title="' + esc(formatCommandPreview(tpl)) + '">' +
              '<span class="material-symbols-outlined" style="font-size:14px;color:var(--text-muted)">' + cmdIcon + '</span>' +
              '<span class="cat-cmd-text">' + esc(formatCommandPreview(tpl)) + '</span>' +
            '</div>' +

            '<div class="cat-meta-chips">' +
              envKeysHtml +
              tagsHtml +
            '</div>' +

            '<div class="cat-card-foot">' +
              '<button type="button" class="cat-check-btn' + (selected ? ' is-checked' : '') + '" data-toggle-cart="' + esc(tpl.id) + '" aria-pressed="' + (selected ? 'true' : 'false') + '">' +
                '<span class="cat-checkbox-box">' +
                  (selected ? '<span class="material-symbols-outlined" style="font-size:13px">check</span>' : '') +
                '</span>' +
                '<span>' + (selected ? '已加入装机单' : '加入装机单') + '</span>' +
              '</button>' +
              '<div class="cat-card-actions">' +
                '<button type="button" class="wb-btn wb-btn-sm" data-quick-deploy="' + esc(tpl.id) + '" title="单件快速部署">' +
                  '<span class="material-symbols-outlined" style="font-size:14px">rocket_launch</span>' +
                  '<span>单件部署</span>' +
                '</button>' +
                '<button type="button" class="cat-icon-btn" data-open-detail="' + esc(tpl.id) + '" title="查看模板详情">' +
                  '<span class="material-symbols-outlined" style="font-size:16px">visibility</span>' +
                '</button>' +
                (tpl.isCustom
                  ? '<button type="button" class="cat-icon-btn is-danger" data-delete-custom="' + esc(tpl.id) + '" title="删除私有模板">' +
                      '<span class="material-symbols-outlined" style="font-size:16px">delete</span>' +
                    '</button>'
                  : '') +
              '</div>' +
            '</div>' +
          '</article>'
        );
      }

      function filterTemplates(allTemplates) {
        var q = uiState.search.trim().toLowerCase();
        return allTemplates.filter(function (tpl) {
          if (uiState.kindFilter === 'mcp' && tpl.kind !== 'mcp') return false;
          if (uiState.kindFilter === 'skill' && tpl.kind !== 'skill') return false;
          if (uiState.kindFilter === 'custom' && !tpl.isCustom) return false;
          if (uiState.categoryFilter !== 'all' && tpl.category !== uiState.categoryFilter) return false;
          if (q) {
            var hay = [
              tpl.name,
              tpl.slug,
              tpl.packageName || '',
              tpl.category || '',
              tpl.description || '',
              (tpl.tags || []).join(' '),
              (tpl.envKeys || []).join(' ')
            ].join(' ').toLowerCase();
            if (hay.indexOf(q) === -1) return false;
          }
          return true;
        });
      }

      function renderGrid(state, allTemplates, preFiltered) {
        var filtered = Array.isArray(preFiltered) ? preFiltered : filterTemplates(allTemplates);

        if (filtered.length === 0) {
          var isCustomEmpty = uiState.kindFilter === 'custom' && (state.catalogCustom || []).length === 0;
          return (
            '<div class="cat-empty">' +
              '<span class="material-symbols-outlined" style="font-size:28px;color:var(--text-muted)">' + (isCustomEmpty ? 'inventory_2' : 'filter_list_off') + '</span>' +
              '<div class="cat-empty-title">' + (isCustomEmpty ? '尚无自定义私有模板' : '没有匹配的模板') + '</div>' +
              '<div class="cat-empty-desc">' +
                (isCustomEmpty
                  ? '将你团队内部的 MCP 启动命令或定制 Skill 沉淀为私有模板，自动云端同步并在任意新机器一键装机。'
                  : '尝试更换关键词、切换类型标签或重置分类筛选。') +
              '</div>' +
              '<div class="wb-row" style="justify-content:center;margin-top:4px">' +
                (isCustomEmpty
                  ? '<button type="button" class="wb-btn wb-btn-primary" data-action="open-create"><span class="material-symbols-outlined" style="font-size:15px">add</span><span>新增私有模板</span></button>'
                  : '<button type="button" class="wb-btn" data-action="reset-filters">重置全部筛选</button>') +
              '</div>' +
            '</div>'
          );
        }

        return '<div class="cat-grid">' + filtered.map(function (t) { return renderTemplateCard(t, state); }).join('') + '</div>';
      }

      function patchGridAndCounterSlot() {
        var state = getState();
        var allTemplates = getMergedCatalog(state);
        var filtered = filterTemplates(allTemplates);
        var gridSlot = container.querySelector('[data-cat-grid-slot]');
        if (gridSlot) {
          gridSlot.innerHTML = renderGrid(state, allTemplates, filtered);
        }
        var countSlot = container.querySelector('[data-cat-result-count]');
        if (countSlot) {
          countSlot.textContent = '显示 ' + filtered.length + ' / ' + allTemplates.length + ' 项';
        }
      }

      function renderAll() {
        var state = getState();
        pruneStaleCartSelections(state);
        var allTemplates = getMergedCatalog(state);
        var filtered = filterTemplates(allTemplates);

        container.innerHTML =
          '<div class="cat-page">' +
            renderMetricStrip(state, allTemplates) +
            renderStarterPacksBar() +
            renderControls(allTemplates, filtered.length) +
            '<div data-cat-grid-slot>' +
              renderGrid(state, allTemplates, filtered) +
            '</div>' +
          '</div>';

        var searchInp = container.querySelector('[data-cat-search]');
        if (searchInp) {
          var isComposing = false;
          searchInp.addEventListener('compositionstart', function () {
            isComposing = true;
          });
          searchInp.addEventListener('compositionend', function () {
            isComposing = false;
            uiState.search = searchInp.value;
            patchGridAndCounterSlot();
          });
          searchInp.addEventListener('input', function () {
            uiState.search = searchInp.value;
            if (!isComposing) {
              patchGridAndCounterSlot();
            }
          });
        }
      }

      /* ---------------- Template Detail Slide-Over Drawer ---------------- */

      function openTemplateDrawer(templateId) {
        var state = getState();
        var tpl = getCatalogById(templateId, state);
        if (!tpl) return;

        var isMcp = tpl.kind === 'mcp';
        var files = Array.isArray(tpl.files) ? tpl.files : [];
        var activeFileIdx = 0;

        ctx.ui.openDrawer({
          title: tpl.name,
          subtitle: (isMcp ? (tpl.packageName || tpl.slug) : tpl.slug) + ' · v' + (tpl.version || '1.0.0') + ' · ' + (tpl.category || 'Custom'),
          badge: isMcp ? { text: 'MCP 模板', tone: 'cyan' } : { text: 'SKILL 模板', tone: 'violet' },
          width: 580,
          render: function (bodyEl, close) {
            function draw() {
              if (!bodyEl || !document.body.contains(bodyEl)) return;
              var curState = getState();
              var selected = sessionSelectedIds.has(tpl.id);
              var inst = getInstalledInfo(tpl, curState);

              var metaHtml =
                '<div class="cat-sec" style="margin-bottom:18px">' +
                  '<p style="font-size:13px;color:var(--text-secondary);line-height:1.65">' + esc(tpl.description || '暂无描述') + '</p>' +
                  '<div class="wb-row" style="gap:7px;margin-top:4px">' +
                    (tpl.isCustom ? '<span class="wb-badge wb-badge-neutral">自定义私有模板</span>' : '<span class="wb-badge wb-badge-cyan">精选内置模板</span>') +
                    (inst.installed
                      ? '<span class="wb-badge wb-badge-emerald">' + (isMcp ? ('已部署于 ' + inst.serverNames.join(', ')) : ('已收录于云端 Skill 库' + (inst.count ? (' · 已同步 ' + inst.count + ' 台节点') : ''))) + '</span>'
                      : '<span class="wb-badge wb-badge-neutral">尚未安装</span>') +
                    (tpl.author ? '<span class="wb-badge wb-badge-neutral">作者: ' + esc(tpl.author) + '</span>' : '') +
                  '</div>' +
                  ((tpl.tags || []).length
                    ? '<div class="wb-row" style="gap:6px;margin-top:4px">' + tpl.tags.map(function (tg) { return '<span class="cat-tag-chip">#' + esc(tg) + '</span>'; }).join('') + '</div>'
                    : '') +
                '</div>';

              var mcpSpecHtml = '';
              if (isMcp) {
                var fullCmd = formatCommandPreview(tpl);
                var envSection = '';
                if ((tpl.envKeys || []).length > 0) {
                  envSection =
                    '<div class="cat-sec" style="margin-top:14px">' +
                      '<div class="cat-sec-head">' +
                        '<div class="cat-sec-title"><span class="material-symbols-outlined" style="font-size:15px">shield_lock</span><span>所需环境变量</span></div>' +
                        '<span class="cat-sec-sub">支持 ${VAULT.KEY} 密钥保险库引用</span>' +
                      '</div>' +
                      '<div style="display:flex;flex-direction:column;gap:8px">' +
                        tpl.envKeys.map(function (ek) {
                          var match = findVaultSecretByKey(curState, ek);
                          return (
                            '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 12px;border-radius:8px;background:var(--bg-inset);border:1px solid var(--border-subtle)">' +
                              '<code class="wb-mono" style="font-size:12px;color:var(--text-primary)">' + esc(ek) + '</code>' +
                              (match
                                ? '<span class="wb-badge wb-badge-emerald">Vault 就绪: ${VAULT.' + esc(match.key) + '}</span>'
                                : '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-dact="goto-vault">前往保险库配置</button>') +
                            '</div>'
                          );
                        }).join('') +
                      '</div>' +
                    '</div>';
                }

                mcpSpecHtml =
                  '<div class="cat-sec" style="margin-bottom:18px">' +
                    '<div class="cat-sec-head">' +
                      '<div class="cat-sec-title"><span class="material-symbols-outlined" style="font-size:15px">terminal</span><span>启动配置</span></div>' +
                      '<span class="wb-badge wb-badge-neutral">' + esc(tpl.transport || 'stdio') + '</span>' +
                    '</div>' +
                    '<div style="display:flex;align-items:center;gap:8px">' +
                      '<pre class="cat-code-view" style="flex:1;max-height:80px;padding:10px 12px">' + esc(fullCmd) + '</pre>' +
                      '<button type="button" class="wb-btn wb-btn-sm" data-dact="copy-cmd"><span class="material-symbols-outlined" style="font-size:14px">content_copy</span><span>复制</span></button>' +
                    '</div>' +
                    (tpl.repoUrl
                      ? '<div style="font-size:12px;color:var(--text-muted)">源码参考：<span class="wb-mono" style="color:var(--text-secondary)">' + esc(tpl.repoUrl) + '</span></div>'
                      : '') +
                    envSection +
                  '</div>';
              }

              var filesHtml = '';
              if (files.length > 0) {
                var curFile = files[activeFileIdx] || files[0];
                filesHtml =
                  '<div class="cat-sec" style="margin-bottom:18px">' +
                    '<div class="cat-sec-head">' +
                      '<div class="cat-sec-title"><span class="material-symbols-outlined" style="font-size:15px">code</span><span>内嵌模板文件 (' + files.length + ')</span></div>' +
                      '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-dact="copy-file"><span class="material-symbols-outlined" style="font-size:14px">content_copy</span><span>复制当前文件</span></button>' +
                    '</div>' +
                    '<div class="cat-file-pills">' +
                      files.map(function (f, idx) {
                        return '<button type="button" class="cat-file-pill' + (idx === activeFileIdx ? ' is-active' : '') + '" data-dfile-idx="' + idx + '">' + esc(f.path) + '</button>';
                      }).join('') +
                    '</div>' +
                    '<pre class="cat-code-view">' + esc(curFile.content || '') + '</pre>' +
                  '</div>';
              }

              var footHtml =
                '<div class="cat-wiz-footer">' +
                  '<div class="wb-row" style="gap:8px">' +
                    '<button type="button" class="wb-btn" data-dact="toggle-cart">' +
                      '<span class="material-symbols-outlined" style="font-size:15px">' + (selected ? 'check_circle' : 'add_circle') + '</span>' +
                      '<span>' + (selected ? '移出装机单' : '加入装机单') + '</span>' +
                    '</button>' +
                    (tpl.isCustom
                      ? '<button type="button" class="wb-btn wb-btn-danger" data-dact="delete-tpl"><span class="material-symbols-outlined" style="font-size:15px">delete</span><span>删除</span></button>'
                      : '') +
                  '</div>' +
                  '<button type="button" class="wb-btn wb-btn-primary" data-dact="deploy-single">' +
                    '<span class="material-symbols-outlined" style="font-size:15px">rocket_launch</span>' +
                    '<span>立即单件部署</span>' +
                  '</button>' +
                '</div>';

              bodyEl.innerHTML = metaHtml + mcpSpecHtml + filesHtml + footHtml;

              bodyEl.querySelectorAll('[data-dfile-idx]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                  activeFileIdx = Number(btn.getAttribute('data-dfile-idx')) || 0;
                  draw();
                });
              });

              bodyEl.querySelectorAll('[data-dact]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                  var act = btn.getAttribute('data-dact');
                  if (act === 'copy-cmd') {
                    ctx.ui.copyText(formatCommandPreview(tpl), '启动命令已复制');
                  } else if (act === 'copy-file') {
                    var cf = files[activeFileIdx] || files[0];
                    if (cf) ctx.ui.copyText(cf.content || '', '已复制 ' + cf.path);
                  } else if (act === 'goto-vault') {
                    close();
                    ctx.navigate('vault');
                  } else if (act === 'toggle-cart') {
                    if (sessionSelectedIds.has(tpl.id)) sessionSelectedIds.delete(tpl.id);
                    else sessionSelectedIds.add(tpl.id);
                    renderAll();
                    draw();
                  } else if (act === 'deploy-single') {
                    close();
                    openProvisionWizard([tpl.id]);
                  } else if (act === 'delete-tpl') {
                    ctx.ui.confirm({
                      title: '删除自定义私有模板？',
                      message: '确定要从模板库移除「' + tpl.name + '」吗？（不会影响已部署的实例）',
                      confirmText: '确认删除',
                      danger: true
                    }).then(function (ok) {
                      if (!ok) return;
                      ctx.store.deleteCatalogItem(tpl.id);
                      sessionSelectedIds.delete(tpl.id);
                      ctx.ui.toast('已删除私有模板「' + tpl.name + '」', 'info');
                      close();
                      renderAll();
                    });
                  }
                });
              });
            }

            draw();
          }
        });
      }

      /* ---------------- Signature Feature: 1-Click Provisioning Wizard Modal ---------------- */

      function openProvisionWizard(explicitIds) {
        var state = getState();
        pruneStaleCartSelections(state);
        var isSingleOverride = Array.isArray(explicitIds) && explicitIds.length > 0;
        var workingIds = new Set(isSingleOverride ? explicitIds : Array.from(sessionSelectedIds));

        var allServers = state.servers || [];
        var readyServers = allServers.filter(function (s) { return s.agentState === 'ready'; });
        var selectedServerIds = new Set();
        var activeSrv = ctx.store.getActiveServer ? ctx.store.getActiveServer() : null;
        if (activeSrv && activeSrv.agentState === 'ready') {
          selectedServerIds.add(activeSrv.id);
        } else if (readyServers.length > 0) {
          readyServers.forEach(function (s) { selectedServerIds.add(s.id); });
        }

        var selectedSkillDirs = new Set(getDefaultSkillDirs(state));
        var wizardLogs = [];
        var running = false;
        var finished = false;
        var summary = null;
        var progressPct = 0;
        var progressLabel = '';
        var lastDeployedMcpId = null;
        var firstTargetServerId = null;

        ctx.ui.openModal({
          title: '一键装机向导',
          subtitle: isSingleOverride ? '单件快速装机模式 · 仅部署当前所选模板' : '批量向目标节点部署 MCP 服务与推送 AI Skills',
          width: 740,
          render: function (bodyEl, close) {
            function getSelectedTemplates() {
              var cur = getState();
              var list = [];
              workingIds.forEach(function (id) {
                var t = getCatalogById(id, cur);
                if (t) list.push(t);
              });
              return list;
            }

            function appendLog(level, message) {
              wizardLogs.push({ ts: nowTimeLabel(), level: level, message: message });
              if (!bodyEl || !document.body.contains(bodyEl)) return;
              var logEl = bodyEl.querySelector('#cat-wiz-log-box');
              if (logEl) {
                var row = document.createElement('div');
                row.className = 'cat-log-line';
                row.innerHTML =
                  '<span class="cat-log-ts">' + esc(nowTimeLabel()) + '</span>' +
                  '<span class="cat-log-tag is-' + esc(level) + '">' + esc(level.toUpperCase()) + '</span>' +
                  '<span class="cat-log-msg">' + esc(message) + '</span>';
                logEl.appendChild(row);
                logEl.scrollTop = logEl.scrollHeight;
              }
            }

            function updateProgressDom(pct, label) {
              progressPct = Math.max(0, Math.min(100, Math.round(pct)));
              progressLabel = label || '';
              if (!bodyEl || !document.body.contains(bodyEl)) return;
              var bar = bodyEl.querySelector('#cat-wiz-pbar');
              var txt = bodyEl.querySelector('#cat-wiz-plabel');
              if (bar) bar.style.width = progressPct + '%';
              if (txt) txt.textContent = progressLabel + ' (' + progressPct + '%)';
            }

            function captureEnvInputs() {
              if (!bodyEl || !document.body.contains(bodyEl)) return;
              bodyEl.querySelectorAll('[data-env-input]').forEach(function (inp) {
                var k = inp.getAttribute('data-env-input');
                sessionEnvValues[k] = inp.value;
              });
            }

            function draw() {
              if (!bodyEl || !document.body.contains(bodyEl)) return;
              var curState = getState();
              var templates = getSelectedTemplates();
              var mcpTpls = templates.filter(function (t) { return t.kind === 'mcp'; });
              var skillTpls = templates.filter(function (t) { return t.kind === 'skill'; });
              var servers = curState.servers || [];
              var vaultSecrets = curState.vaultSecrets || [];

              // Auto-prefill Vault reference if user hasn't typed anything and exact key exists in Vault
              mcpTpls.forEach(function (t) {
                (t.envKeys || []).forEach(function (ek) {
                  var storeKey = t.slug + '::' + ek;
                  if (sessionEnvValues[storeKey] === undefined) {
                    var matchedVault = findVaultSecretByKey(curState, ek);
                    sessionEnvValues[storeKey] = matchedVault ? ('${VAULT.' + matchedVault.key + '}') : '';
                  }
                });
              });

              /* Section 1: Selected Templates */
              var itemsSectionHtml;
              if (templates.length === 0) {
                itemsSectionHtml =
                  '<div class="cat-wiz-box">' +
                    '<div class="cat-sec-head">' +
                      '<div class="cat-sec-title"><span class="material-symbols-outlined" style="font-size:15px">inventory_2</span><span>装机清单为空</span></div>' +
                    '</div>' +
                    '<div style="font-size:12.5px;color:var(--text-secondary)">尚未勾选任何模板。你可以直接选择下方预设套件快速填充装机清单：</div>' +
                    '<div class="cat-wiz-chips">' +
                      STARTER_PACKS.map(function (p) {
                        return (
                          '<button type="button" class="cat-pack-pill" data-wiz-pack="' + esc(p.id) + '">' +
                            '<span class="material-symbols-outlined" style="font-size:14px">' + esc(p.icon) + '</span>' +
                            '<span>' + esc(p.name) + ' (' + p.itemIds.length + ')</span>' +
                          '</button>'
                        );
                      }).join('') +
                    '</div>' +
                  '</div>';
              } else {
                itemsSectionHtml =
                  '<div class="cat-wiz-box">' +
                    '<div class="cat-sec-head">' +
                      '<div class="cat-sec-title">' +
                        '<span class="material-symbols-outlined" style="font-size:15px">inventory_2</span>' +
                        '<span>已选装机清单</span>' +
                      '</div>' +
                      '<span class="cat-sec-sub">' + mcpTpls.length + ' 个 MCP 服务 · ' + skillTpls.length + ' 个 AI Skill</span>' +
                    '</div>' +
                    '<div class="cat-wiz-chips">' +
                      templates.map(function (t) {
                        var tone = t.kind === 'mcp' ? 'cyan' : 'violet';
                        return (
                          '<span class="cat-wiz-item-pill">' +
                            '<span class="wb-badge wb-badge-' + tone + '" style="padding:1px 5px;font-size:10px">' + (t.kind === 'mcp' ? 'MCP' : 'SKILL') + '</span>' +
                            '<span>' + esc(t.slug) + '</span>' +
                            (!running && !finished
                              ? '<button type="button" class="cat-wiz-item-remove" data-wiz-remove="' + esc(t.id) + '" title="移出清单"><span class="material-symbols-outlined" style="font-size:13px">close</span></button>'
                              : '') +
                          '</span>'
                        );
                      }).join('') +
                    '</div>' +
                  '</div>';
              }

              /* Section 2: Target Servers */
              var serverSectionHtml;
              if (servers.length === 0) {
                serverSectionHtml =
                  '<div class="cat-wiz-box">' +
                    '<div class="cat-sec-head">' +
                      '<div class="cat-sec-title"><span class="material-symbols-outlined" style="font-size:15px">dns</span><span>目标服务器节点</span></div>' +
                      '<button type="button" class="wb-btn wb-btn-sm" data-wiz-act="goto-servers">前往添加节点</button>' +
                    '</div>' +
                    '<div style="font-size:12.5px;color:var(--text-secondary)">当前工作台暂无已配置的服务器节点。MCP 服务需要至少 1 台就绪节点；AI Skills 仍可直接入库至云端 Skill 资产库。</div>' +
                  '</div>';
              } else {
                var readyCnt = servers.filter(function (s) { return s.agentState === 'ready'; }).length;
                serverSectionHtml =
                  '<div class="cat-wiz-box">' +
                    '<div class="cat-sec-head">' +
                      '<div class="cat-sec-title"><span class="material-symbols-outlined" style="font-size:15px">dns</span><span>目标服务器节点（可多选）</span></div>' +
                      '<span class="cat-sec-sub">已选 ' + selectedServerIds.size + ' 台 · 共 ' + readyCnt + '/' + servers.length + ' 台就绪</span>' +
                    '</div>' +
                    '<div class="cat-wiz-chips">' +
                      servers.map(function (srv) {
                        var isReady = srv.agentState === 'ready';
                        var checked = selectedServerIds.has(srv.id);
                        var dotTone = isReady ? 'emerald' : (srv.agentState === 'bare' ? 'amber' : 'rose');
                        var stateLabel = isReady
                          ? (srv.latencyMs != null ? ('Ready · ' + srv.latencyMs + 'ms') : 'Ready')
                          : (srv.agentState === 'bare' ? '未初始化' : (srv.agentState === 'degraded' ? '告警' : '离线'));
                        return (
                          '<button type="button" class="cat-srv-chip' + (checked ? ' is-selected' : '') + (!isReady ? ' is-warn' : '') + '" data-wiz-srv="' + esc(srv.id) + '"' + (running ? ' disabled' : '') + ' title="' + esc(srv.host + ':' + srv.gatewayPort) + '">' +
                            '<span class="wb-dot wb-dot-' + dotTone + '"></span>' +
                            '<span style="font-weight:600">' + esc(srv.name) + '</span>' +
                            '<span class="wb-badge wb-badge-' + (isReady ? 'emerald' : (srv.agentState === 'bare' ? 'amber' : 'rose')) + '" style="font-size:10px;padding:1px 6px">' + esc(stateLabel) + '</span>' +
                          '</button>'
                        );
                      }).join('') +
                    '</div>' +
                  '</div>';
              }

              /* Section 3: Skill Target Directories (when Skills selected) */
              var skillDirHtml = '';
              if (skillTpls.length > 0) {
                var dirList = PRESET_SKILL_DIRS.map(function (d) { return d.path; });
                selectedSkillDirs.forEach(function (d) {
                  if (dirList.indexOf(d) === -1) dirList.push(d);
                });
                skillDirHtml =
                  '<div class="cat-wiz-box">' +
                    '<div class="cat-sec-head">' +
                      '<div class="cat-sec-title"><span class="material-symbols-outlined" style="font-size:15px">folder_open</span><span>Skill 远端同步目录</span></div>' +
                      '<span class="cat-sec-sub">所有 Skill 将同步写入所选 Agent 目录</span>' +
                    '</div>' +
                    '<div class="cat-wiz-chips">' +
                      dirList.map(function (dirPath) {
                        var preset = PRESET_SKILL_DIRS.find(function (p) { return p.path === dirPath; });
                        var active = selectedSkillDirs.has(dirPath);
                        return (
                          '<button type="button" class="cat-dir-chip' + (active ? ' is-active' : '') + '" data-wiz-dir="' + esc(dirPath) + '"' + (running ? ' disabled' : '') + '>' +
                            '<span class="material-symbols-outlined" style="font-size:13px">' + (active ? 'check_circle' : 'radio_button_unchecked') + '</span>' +
                            '<span>' + esc(dirPath) + '</span>' +
                            (preset ? '<span style="opacity:0.68;font-family:var(--font-body)">' + esc(preset.label) + '</span>' : '') +
                          '</button>'
                        );
                      }).join('') +
                    '</div>' +
                  '</div>';
              }

              /* Section 4: Env Variable Mapping & Vault Quick-Fill */
              var envItems = [];
              mcpTpls.forEach(function (t) {
                (t.envKeys || []).forEach(function (ek) {
                  envItems.push({ tpl: t, key: ek, storeKey: t.slug + '::' + ek });
                });
              });

              var envSectionHtml = '';
              if (envItems.length > 0) {
                envSectionHtml =
                  '<div class="cat-wiz-box">' +
                    '<div class="cat-sec-head">' +
                      '<div class="cat-sec-title"><span class="material-symbols-outlined" style="font-size:15px">shield_lock</span><span>环境变量与密钥保险库映射</span></div>' +
                      '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-wiz-act="goto-vault">管理密钥保险库 (' + vaultSecrets.length + ')</button>' +
                    '</div>' +
                    envItems.map(function (item) {
                      var curVal = sessionEnvValues[item.storeKey] || '';
                      var exactSecret = findVaultSecretByKey(curState, item.key);
                      var vaultPills = [];
                      if (exactSecret) {
                        vaultPills.push(
                          '<button type="button" class="cat-vault-pill" data-vault-fill="' + esc(item.storeKey) + '" data-vault-expr="${VAULT.' + esc(exactSecret.key) + '}"' + (running ? ' disabled' : '') + ' title="从保险库一键引用">' +
                            '<span class="material-symbols-outlined" style="font-size:12px">verified_user</span>' +
                            '<span>${VAULT.' + esc(exactSecret.key) + '}</span>' +
                          '</button>'
                        );
                      } else {
                        vaultPills.push(
                          '<button type="button" class="cat-vault-pill is-hint" data-vault-fill="' + esc(item.storeKey) + '" data-vault-expr="${VAULT.' + esc(item.key) + '}"' + (running ? ' disabled' : '') + ' title="填入保险库引用占位语法">' +
                            '<span class="material-symbols-outlined" style="font-size:12px">key</span>' +
                            '<span>填入 ${VAULT.' + esc(item.key) + '}</span>' +
                          '</button>'
                        );
                      }
                      // Also offer up to 4 other available Vault secrets for quick binding
                      vaultSecrets.filter(function (s) { return !exactSecret || s.key !== exactSecret.key; }).slice(0, 4).forEach(function (s) {
                        vaultPills.push(
                          '<button type="button" class="cat-vault-pill is-hint" data-vault-fill="' + esc(item.storeKey) + '" data-vault-expr="${VAULT.' + esc(s.key) + '}"' + (running ? ' disabled' : '') + ' title="' + esc(s.label || s.key) + '">' +
                            '<span>${VAULT.' + esc(s.key) + '}</span>' +
                          '</button>'
                        );
                      });

                      return (
                        '<div class="cat-env-row">' +
                          '<div class="cat-env-row-head">' +
                            '<span class="cat-env-key-label">' +
                              '<span class="wb-badge wb-badge-cyan" style="font-size:10px;padding:1px 6px">' + esc(item.tpl.slug) + '</span>' +
                              '<span>' + esc(item.key) + '</span>' +
                            '</span>' +
                            '<div class="cat-vault-pills">' + vaultPills.join('') + '</div>' +
                          '</div>' +
                          '<input type="text" class="wb-input wb-mono" data-env-input="' + esc(item.storeKey) + '" placeholder="输入环境变量值，或点击上方 ${VAULT.*} 一键引用" value="' + esc(curVal) + '"' + (running ? ' disabled' : '') + ' />' +
                        '</div>'
                      );
                    }).join('') +
                  '</div>';
              }

              /* Section 5: Live Progress & Logs (shown once execution starts) */
              var progressHtml = '';
              if (running || finished || wizardLogs.length > 0) {
                progressHtml =
                  '<div class="cat-sec">' +
                    '<div class="cat-sec-head">' +
                      '<div class="cat-sec-title"><span class="material-symbols-outlined" style="font-size:15px">terminal</span><span>实时装机进度</span></div>' +
                      '<span id="cat-wiz-plabel" class="cat-sec-sub wb-mono">' + esc(progressLabel) + ' (' + progressPct + '%)</span>' +
                    '</div>' +
                    '<div class="wb-progress"><div id="cat-wiz-pbar" class="wb-progress-bar" style="width:' + progressPct + '%"></div></div>' +
                    '<div id="cat-wiz-log-box" class="cat-wiz-log">' +
                      wizardLogs.map(function (l) {
                        return (
                          '<div class="cat-log-line">' +
                            '<span class="cat-log-ts">' + esc(l.ts) + '</span>' +
                            '<span class="cat-log-tag is-' + esc(l.level) + '">' + esc(l.level.toUpperCase()) + '</span>' +
                            '<span class="cat-log-msg">' + esc(l.message) + '</span>' +
                          '</div>'
                        );
                      }).join('') +
                    '</div>' +
                  '</div>';
              }

              /* Section 6: Completion Summary */
              var summaryHtml = '';
              if (finished && summary) {
                var hasErr = summary.errors > 0;
                summaryHtml =
                  '<div class="cat-wiz-summary' + (hasErr ? ' has-errors' : '') + '">' +
                    '<div style="display:flex;align-items:center;gap:8px;font-weight:600;font-size:13.5px;color:' + (hasErr ? 'var(--amber)' : 'var(--emerald)') + '">' +
                      '<span class="material-symbols-outlined" style="font-size:18px">' + (hasErr ? 'warning' : 'check_circle') + '</span>' +
                      '<span>' + (hasErr ? '一键装机已完成（部分步骤存在告警/失败）' : '一键装机全部完成！') + '</span>' +
                    '</div>' +
                    '<div class="wb-mono" style="font-size:12px;color:var(--text-primary)">' +
                      'MCP 部署：' + summary.mcpOk + '/' + summary.mcpTotal + ' 成功 · ' +
                      'Skill 入库：' + summary.skillAdded + ' 个 · ' +
                      'Skill 推送：' + summary.skillPushOk + '/' + summary.skillPushTotal + ' 成功' +
                      (summary.errors > 0 ? (' · 失败项：' + summary.errors) : '') +
                    '</div>' +
                    '<div class="wb-row" style="gap:8px;margin-top:2px">' +
                      '<button type="button" class="wb-btn wb-btn-sm" data-wiz-act="goto-mcp-hub">' +
                        '<span class="material-symbols-outlined" style="font-size:14px">deployed_code</span>' +
                        '<span>前往 MCP 部署与状态</span>' +
                      '</button>' +
                      '<button type="button" class="wb-btn wb-btn-sm" data-wiz-act="goto-skills">' +
                        '<span class="material-symbols-outlined" style="font-size:14px">auto_awesome</span>' +
                        '<span>前往 Skill 同步中心</span>' +
                      '</button>' +
                    '</div>' +
                  '</div>';
              }

              /* Footer CTA */
              var canRun = !running && templates.length > 0 && (mcpTpls.length === 0 || selectedServerIds.size > 0);
              var totalOps = (mcpTpls.length * selectedServerIds.size) + skillTpls.length + (skillTpls.length * selectedServerIds.size);
              var footNote = '';
              if (mcpTpls.length > 0 && selectedServerIds.size === 0) {
                footNote = '<span style="font-size:12px;color:var(--amber)">请至少选择 1 台目标服务器以部署 MCP 服务</span>';
              } else {
                footNote = '<span style="font-size:12px;color:var(--text-muted)">预计执行 ' + totalOps + ' 步任务（顺序执行，失败不中断后续项）</span>';
              }

              var footerHtml =
                '<div class="cat-wiz-footer">' +
                  footNote +
                  '<div class="wb-row" style="gap:8px">' +
                    '<button type="button" class="wb-btn wb-btn-ghost" data-wiz-act="close"' + (running ? ' disabled' : '') + '>' + (finished ? '完成并关闭' : '取消') + '</button>' +
                    '<button type="button" class="wb-btn wb-btn-primary" data-wiz-act="start-provision"' + (canRun ? '' : ' disabled') + '>' +
                      '<span class="material-symbols-outlined" style="font-size:16px">' + (running ? 'progress_activity' : 'rocket_launch') + '</span>' +
                      '<span>' + (running ? '正在装机执行…' : (finished ? '重新执行装机' : '开始一键装机')) + '</span>' +
                    '</button>' +
                  '</div>' +
                '</div>';

              bodyEl.innerHTML =
                '<div class="cat-wiz">' +
                  itemsSectionHtml +
                  serverSectionHtml +
                  skillDirHtml +
                  envSectionHtml +
                  progressHtml +
                  summaryHtml +
                  footerHtml +
                '</div>';

              /* Bind Wizard Events */
              bodyEl.querySelectorAll('[data-wiz-pack]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                  var pid = btn.getAttribute('data-wiz-pack');
                  var pack = STARTER_PACKS.find(function (p) { return p.id === pid; });
                  if (!pack) return;
                  pack.itemIds.forEach(function (id) {
                    workingIds.add(id);
                    if (!isSingleOverride) sessionSelectedIds.add(id);
                  });
                  renderAll();
                  draw();
                });
              });

              bodyEl.querySelectorAll('[data-wiz-remove]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                  captureEnvInputs();
                  var rid = btn.getAttribute('data-wiz-remove');
                  workingIds.delete(rid);
                  if (!isSingleOverride) sessionSelectedIds.delete(rid);
                  renderAll();
                  draw();
                });
              });

              bodyEl.querySelectorAll('[data-wiz-srv]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                  captureEnvInputs();
                  var sid = btn.getAttribute('data-wiz-srv');
                  if (selectedServerIds.has(sid)) selectedServerIds.delete(sid);
                  else selectedServerIds.add(sid);
                  draw();
                });
              });

              bodyEl.querySelectorAll('[data-wiz-dir]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                  captureEnvInputs();
                  var d = btn.getAttribute('data-wiz-dir');
                  if (selectedSkillDirs.has(d)) {
                    if (selectedSkillDirs.size > 1) selectedSkillDirs.delete(d);
                    else ctx.ui.toast('至少保留 1 个 Skill 目标目录', 'info');
                  } else {
                    selectedSkillDirs.add(d);
                  }
                  draw();
                });
              });

              bodyEl.querySelectorAll('[data-vault-fill]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                  var sk = btn.getAttribute('data-vault-fill');
                  var expr = btn.getAttribute('data-vault-expr');
                  sessionEnvValues[sk] = expr;
                  var inp = bodyEl.querySelector('[data-env-input="' + sk + '"]');
                  if (inp) inp.value = expr;
                  ctx.ui.toast('已填入保险库引用 ' + expr, 'success', 1800);
                });
              });

              bodyEl.querySelectorAll('[data-wiz-act]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                  var act = btn.getAttribute('data-wiz-act');
                  captureEnvInputs();
                  if (act === 'close') {
                    close();
                  } else if (act === 'goto-servers') {
                    close();
                    ctx.navigate('servers');
                  } else if (act === 'goto-vault') {
                    close();
                    ctx.navigate('vault');
                  } else if (act === 'goto-mcp-hub') {
                    close();
                    var hubParams;
                    if (summary && summary.mcpOk === 1 && lastDeployedMcpId) {
                      hubParams = {
                        serverId: firstTargetServerId,
                        inspectMcpId: lastDeployedMcpId,
                        drawerTab: 'overview'
                      };
                    } else if (firstTargetServerId) {
                      hubParams = { serverId: firstTargetServerId };
                    }
                    ctx.navigate('mcp-hub', hubParams);
                  } else if (act === 'goto-skills') {
                    close();
                    ctx.navigate('skills');
                  } else if (act === 'start-provision') {
                    runProvisionPipeline();
                  }
                });
              });
            }

            async function runProvisionPipeline() {
              captureEnvInputs();
              var curState = getState();
              var templates = getSelectedTemplates();
              var mcpTpls = templates.filter(function (t) { return t.kind === 'mcp'; });
              var skillTpls = templates.filter(function (t) { return t.kind === 'skill'; });
              var targetServers = (curState.servers || []).filter(function (s) { return selectedServerIds.has(s.id); });
              var targetDirs = Array.from(selectedSkillDirs);
              if (targetDirs.length === 0) targetDirs = ['~/.claude/skills'];

              running = true;
              finished = false;
              wizardLogs = [];
              lastDeployedMcpId = null;
              firstTargetServerId = (targetServers[0] && targetServers[0].id) || null;
              summary = {
                mcpTotal: mcpTpls.length * targetServers.length,
                mcpOk: 0,
                skillAdded: 0,
                skillPushTotal: skillTpls.length * targetServers.length,
                skillPushOk: 0,
                errors: 0
              };

              var totalSteps = Math.max(1, summary.mcpTotal + skillTpls.length + summary.skillPushTotal);
              var completedSteps = 0;

              progressPct = 4;
              progressLabel = '初始化装机流水线';
              draw();

              appendLog('info', '启动一键装机流水线：' + mcpTpls.length + ' 个 MCP × ' + targetServers.length + ' 节点，' + skillTpls.length + ' 个 Skill（目标目录: ' + targetDirs.join(', ') + '）');

              /* Stage 1: Deploy MCP templates across selected servers */
              for (var mi = 0; mi < mcpTpls.length; mi++) {
                var mt = mcpTpls[mi];
                var envPayload = {};
                (mt.envKeys || []).forEach(function (ek) {
                  var v = String(sessionEnvValues[mt.slug + '::' + ek] || '').trim();
                  if (v) envPayload[ek] = v;
                });

                var deployArgs = Array.isArray(mt.args) ? mt.args.slice() : [];
                if (mt.id === 'builtin:mcp:postgres' && envPayload.PG_DATABASE_URL) {
                  if (deployArgs.indexOf(envPayload.PG_DATABASE_URL) === -1) {
                    deployArgs.push(envPayload.PG_DATABASE_URL);
                  }
                }
                var deployTransport = mt.transport || 'stdio';
                var deployUpstreamPort = deployTransport !== 'stdio'
                  ? (Number(mt.upstreamPort) > 0 ? Number(mt.upstreamPort) : 3001)
                  : 0;

                for (var si = 0; si < targetServers.length; si++) {
                  var srv = targetServers[si];
                  updateProgressDom(((completedSteps + 0.15) / totalSteps) * 100, '部署 MCP ' + mt.slug + ' -> ' + srv.name);
                  appendLog('info', '[MCP] 开始部署 ' + mt.name + ' (' + mt.slug + ') -> ' + srv.name + ' ...');

                  var deployPayload = {
                    name: mt.name,
                    slug: mt.slug,
                    version: mt.version || '1.0.0',
                    description: mt.description || '',
                    sourceType: (mt.files && mt.files.length > 0) ? 'files' : 'package',
                    sourceLabel: mt.packageName || mt.name,
                    files: Array.isArray(mt.files) ? mt.files : [],
                    transport: deployTransport,
                    bridgeMode: deployTransport === 'stdio' ? 'auto-http' : 'passthrough',
                    upstreamPort: deployUpstreamPort,
                    command: mt.command || 'npx',
                    args: deployArgs.slice(),
                    env: envPayload,
                    autoRestart: true
                  };

                  try {
                    var res = await ctx.adapter.deployMcp(srv, deployPayload, function (step) {
                      if (step && step.label && (step.status === 'done' || step.status === 'fail' || step.status === 'error')) {
                        appendLog(
                          step.status === 'done' ? 'info' : 'warn',
                          '  └─ ' + step.label + (step.detail ? (' · ' + step.detail) : '')
                        );
                      }
                    });
                    summary.mcpOk++;
                    var deployedInst = (res && res.instance) || null;
                    if (!deployedInst || !deployedInst.id) {
                      deployedInst = (getState().mcps || []).find(function (m) {
                        return m.serverId === srv.id && sanitizeSlug(m.slug) === sanitizeSlug(mt.slug);
                      }) || null;
                    }
                    if (deployedInst && deployedInst.id) {
                      lastDeployedMcpId = deployedInst.id;
                    }
                    if (summary.mcpOk === 1) {
                      firstTargetServerId = srv.id;
                    }
                    var ep = (res && res.instance && res.instance.endpointUrl) || ctx.adapter.getMcpExposedUrl(srv, mt.slug);
                    appendLog('ok', '[MCP] 部署成功：' + mt.slug + ' @ ' + srv.name + (ep ? (' -> ' + ep) : ''));
                  } catch (err) {
                    summary.errors++;
                    appendLog('err', '[MCP] 部署失败：' + mt.slug + ' @ ' + srv.name + ' — ' + (err && err.message ? err.message : String(err)));
                  }
                  completedSteps++;
                  updateProgressDom((completedSteps / totalSteps) * 100, '已完成 ' + completedSteps + '/' + totalSteps);
                }
              }

              /* Stage 2: Add Skill templates to Cloud Skill Library & Push to Servers */
              for (var ki = 0; ki < skillTpls.length; ki++) {
                var stpl = skillTpls[ki];
                updateProgressDom(((completedSteps + 0.2) / totalSteps) * 100, '入库 Skill ' + stpl.slug);
                var savedSkill = null;
                try {
                  savedSkill = ctx.store.addSkill({
                    slug: stpl.slug,
                    name: stpl.name,
                    version: stpl.version || '1.0.0',
                    description: stpl.description || '',
                    tags: Array.isArray(stpl.tags) ? stpl.tags.slice() : [],
                    files: Array.isArray(stpl.files) ? stpl.files.slice() : []
                  });
                  summary.skillAdded++;
                  appendLog('ok', '[SKILL] 已写入云端 Skill 资产库：' + savedSkill.slug + ' (v' + savedSkill.version + ', hash ' + (savedSkill.hash || '').slice(0, 7) + ')');
                } catch (err) {
                  summary.errors++;
                  appendLog('err', '[SKILL] 入库失败：' + stpl.slug + ' — ' + (err && err.message ? err.message : String(err)));
                }
                completedSteps++;
                updateProgressDom((completedSteps / totalSteps) * 100, '已完成 ' + completedSteps + '/' + totalSteps);

                if (savedSkill && targetServers.length > 0) {
                  for (var s2 = 0; s2 < targetServers.length; s2++) {
                    var targetSrv = targetServers[s2];
                    updateProgressDom(((completedSteps + 0.2) / totalSteps) * 100, '推送 Skill ' + savedSkill.slug + ' -> ' + targetSrv.name);
                    try {
                      await ctx.adapter.pushSkillsToServer(targetSrv, [savedSkill], targetDirs);
                      summary.skillPushOk++;
                      appendLog('ok', '[SKILL] 已推送 ' + savedSkill.slug + ' -> ' + targetSrv.name + ' (' + targetDirs.join(', ') + ')');
                    } catch (err) {
                      summary.errors++;
                      appendLog('err', '[SKILL] 推送失败：' + savedSkill.slug + ' -> ' + targetSrv.name + ' — ' + (err && err.message ? err.message : String(err)));
                    }
                    completedSteps++;
                    updateProgressDom((completedSteps / totalSteps) * 100, '已完成 ' + completedSteps + '/' + totalSteps);
                  }
                }
              }

              if (typeof ctx.store.appendAuditEvent === 'function') {
                ctx.store.appendAuditEvent({
                  serverId: (targetServers[0] && targetServers[0].id) || '',
                  serverName: targetServers.map(function (s) { return s.name; }).join(', ') || 'workbench',
                  type: 'deploy',
                  actor: 'catalog-provisioning',
                  target: '一键装机 (' + mcpTpls.length + ' MCP, ' + skillTpls.length + ' Skill)',
                  status: summary.errors > 0 ? 'warn' : 'ok',
                  latencyMs: 0,
                  detail: 'MCP ' + summary.mcpOk + '/' + summary.mcpTotal + ' · Skill 推送 ' + summary.skillPushOk + '/' + summary.skillPushTotal
                });
              }

              running = false;
              finished = true;
              progressPct = 100;
              progressLabel = summary.errors > 0 ? '装机完成（含异常项）' : '全部装机完成';
              appendLog(summary.errors > 0 ? 'warn' : 'ok', '装机流程结束：MCP ' + summary.mcpOk + '/' + summary.mcpTotal + ' 成功，Skill 入库 ' + summary.skillAdded + ' 个，Skill 推送 ' + summary.skillPushOk + '/' + summary.skillPushTotal + ' 成功。');

              if (!isSingleOverride && summary.errors === 0) {
                sessionSelectedIds.clear();
              }
              ctx.ui.toast(
                summary.errors > 0
                  ? ('一键装机完成，但有 ' + summary.errors + ' 项失败，请查看向导日志')
                  : '一键装机全部完成！',
                summary.errors > 0 ? 'warning' : 'success',
                4000
              );
              renderAll();
              draw();
            }

            draw();
          }
        });
      }

      /* ---------------- Create Custom Private Template Modal ---------------- */

      function openCreateModal() {
        var confirmedCollisionKey = '';
        var formState = {
          kind: 'mcp',
          name: '',
          slug: '',
          version: '1.0.0',
          category: 'Custom',
          tags: '',
          description: '',
          repoUrl: '',
          author: 'Private',
          transport: 'stdio',
          upstreamPort: '3001',
          command: 'npx',
          args: '-y @my-org/custom-mcp',
          envKeys: '',
          entryFileContent: '',
          skillMd: [
            '---',
            'name: my-custom-skill',
            'version: 1.0.0',
            'description: 团队私有工程规范与自动化检查清单',
            'tags: [team, workflow]',
            '---',
            '',
            '# 团队工程规范',
            '',
            '## 核心准则',
            '1. 变更前先阅读相关模块契约并补充最小回归测试。',
            '2. 所有外部凭证通过环境变量或密钥保险库注入，禁止写入代码仓库。'
          ].join('\n')
        };

        ctx.ui.openModal({
          title: '新增私有模板',
          subtitle: '保存可复用的 MCP 服务或 AI Skill 模板至 state.catalogCustom（自动云端同步）',
          width: 660,
          render: function (bodyEl, close) {
            function captureForm() {
              if (!bodyEl || !document.body.contains(bodyEl)) return;
              var map = ['name', 'slug', 'version', 'category', 'tags', 'description', 'repoUrl', 'author', 'transport', 'upstreamPort', 'command', 'args', 'envKeys', 'entryFileContent', 'skillMd'];
              map.forEach(function (field) {
                var el = bodyEl.querySelector('[name="' + field + '"]');
                if (el) formState[field] = el.value;
              });
            }

            function findSlugCollision(kind, rawSlugOrName) {
              var clean = String(rawSlugOrName || '').trim();
              if (!clean) return null;
              var candidateSlug = sanitizeSlug(clean);
              var curCustom = (getState().catalogCustom || []).find(function (c) {
                return (c.kind === 'skill' ? 'skill' : 'mcp') === kind && sanitizeSlug(c.slug) === candidateSlug;
              });
              if (curCustom) {
                return { type: 'custom', slug: candidateSlug, item: curCustom };
              }
              var curBuiltin = BUILTIN_TEMPLATES.find(function (b) {
                return b.kind === kind && sanitizeSlug(b.slug) === candidateSlug;
              });
              if (curBuiltin) {
                return { type: 'builtin', slug: candidateSlug, item: curBuiltin };
              }
              return null;
            }

            function updateCollisionBanner() {
              if (!bodyEl || !document.body.contains(bodyEl)) return;
              var warnEl = bodyEl.querySelector('[data-create-collision-warn]');
              var submitSpan = bodyEl.querySelector('[data-create-submit-label]');
              if (!warnEl) return;
              var nameEl = bodyEl.querySelector('[name="name"]');
              var slugEl = bodyEl.querySelector('[name="slug"]');
              var rawCandidate = (slugEl && slugEl.value.trim()) || (nameEl && nameEl.value.trim()) || '';
              var hit = findSlugCollision(formState.kind, rawCandidate);
              if (!hit) {
                warnEl.style.display = 'none';
                warnEl.textContent = '';
                if (submitSpan) submitSpan.textContent = '保存私有模板';
                return;
              }
              warnEl.style.display = 'block';
              if (hit.type === 'custom') {
                warnEl.textContent = '提示：已存在相同类型与 Slug (' + formState.kind + '/' + hit.slug + ') 的私有模板「' + hit.item.name + '」，保存将覆盖原模板。';
              } else {
                warnEl.textContent = '提示：Slug (' + hit.slug + ') 与内置模板「' + hit.item.name + '」同名，建议修改 Slug 以避免混淆。';
              }
              if (submitSpan) {
                submitSpan.textContent = confirmedCollisionKey === (formState.kind + ':' + hit.slug) ? '确认覆盖保存' : '保存私有模板';
              }
            }

            function draw() {
              if (!bodyEl || !document.body.contains(bodyEl)) return;
              var isMcp = formState.kind === 'mcp';

              var kindSwitcher =
                '<div class="wb-row-between" style="margin-bottom:14px">' +
                  '<div class="wb-segmented">' +
                    '<button type="button" class="wb-segmented-item' + (isMcp ? ' is-active' : '') + '" data-create-kind="mcp">' +
                      '<span class="material-symbols-outlined" style="font-size:14px">deployed_code</span>' +
                      '<span>MCP 服务模板</span>' +
                    '</button>' +
                    '<button type="button" class="wb-segmented-item' + (!isMcp ? ' is-active' : '') + '" data-create-kind="skill">' +
                      '<span class="material-symbols-outlined" style="font-size:14px">auto_awesome</span>' +
                      '<span>AI Skill 模板</span>' +
                    '</button>' +
                  '</div>' +
                  '<span class="wb-badge wb-badge-neutral">自动同步云端</span>' +
                '</div>';

              var commonFields =
                '<div class="cat-form-grid-2">' +
                  '<div class="wb-field">' +
                    '<label class="wb-label">模板名称 *</label>' +
                    '<input type="text" class="wb-input" name="name" required placeholder="' + (isMcp ? '如 Internal Docs MCP' : '如 Internal Deploy Runbook') + '" value="' + esc(formState.name) + '" />' +
                  '</div>' +
                  '<div class="wb-field">' +
                    '<label class="wb-label">Slug 标识 <span class="wb-hint">留空自动生成</span></label>' +
                    '<input type="text" class="wb-input wb-mono" name="slug" placeholder="' + (isMcp ? 'internal-docs' : 'deploy-runbook') + '" value="' + esc(formState.slug) + '" />' +
                  '</div>' +
                '</div>' +
                '<div data-create-collision-warn style="display:none;padding:9px 12px;border-radius:8px;background:var(--amber-soft);border:1px solid var(--amber-border);color:var(--amber);font-size:12px;line-height:1.5;"></div>' +
                '<div class="cat-form-grid-2">' +
                  '<div class="wb-field">' +
                    '<label class="wb-label">分类</label>' +
                    '<input type="text" class="wb-input" name="category" placeholder="如 开发协作 / 运维与诊断 / Custom" value="' + esc(formState.category) + '" />' +
                  '</div>' +
                  '<div class="wb-field">' +
                    '<label class="wb-label">版本号</label>' +
                    '<input type="text" class="wb-input wb-mono" name="version" placeholder="1.0.0" value="' + esc(formState.version) + '" />' +
                  '</div>' +
                '</div>' +
                '<div class="wb-field">' +
                  '<label class="wb-label">简介描述</label>' +
                  '<input type="text" class="wb-input" name="description" placeholder="一句话说明该模板的适用场景与核心能力..." value="' + esc(formState.description) + '" />' +
                '</div>' +
                '<div class="cat-form-grid-2">' +
                  '<div class="wb-field">' +
                    '<label class="wb-label">标签 <span class="wb-hint">逗号分隔</span></label>' +
                    '<input type="text" class="wb-input" name="tags" placeholder="internal, ops, tools" value="' + esc(formState.tags) + '" />' +
                  '</div>' +
                  '<div class="wb-field">' +
                    '<label class="wb-label">作者 / 维护团队</label>' +
                    '<input type="text" class="wb-input" name="author" placeholder="Private" value="' + esc(formState.author) + '" />' +
                  '</div>' +
                '</div>';

              var specificFields = isMcp
                ? (
                  '<div class="cat-form-inline-row">' +
                    '<div class="wb-field" style="flex:0 0 auto">' +
                      '<label class="wb-label">传输协议</label>' +
                      '<select class="wb-select" name="transport">' +
                        '<option value="stdio"' + (formState.transport === 'stdio' ? ' selected' : '') + '>stdio (推荐)</option>' +
                        '<option value="streamable-http"' + (formState.transport === 'streamable-http' ? ' selected' : '') + '>streamable-http</option>' +
                        '<option value="sse"' + (formState.transport === 'sse' ? ' selected' : '') + '>sse</option>' +
                      '</select>' +
                    '</div>' +
                    (formState.transport !== 'stdio'
                      ? '<div class="wb-field" style="flex:0 0 118px">' +
                          '<label class="wb-label">上游端口 *</label>' +
                          '<input type="number" class="wb-input wb-mono" name="upstreamPort" min="1" max="65535" required placeholder="3001" value="' + esc(formState.upstreamPort || '3001') + '" />' +
                        '</div>'
                      : '') +
                    '<div class="wb-field" style="flex:0 0 120px">' +
                      '<label class="wb-label">启动命令 *</label>' +
                      '<input type="text" class="wb-input wb-mono" name="command" required placeholder="npx / uvx / node" value="' + esc(formState.command) + '" />' +
                    '</div>' +
                    '<div class="wb-field" style="flex:1;min-width:170px">' +
                      '<label class="wb-label">启动参数 (args)</label>' +
                      '<input type="text" class="wb-input wb-mono" name="args" placeholder="-y @org/server-name --flag" value="' + esc(formState.args) + '" />' +
                    '</div>' +
                  '</div>' +
                  '<div class="cat-form-grid-2">' +
                    '<div class="wb-field">' +
                      '<label class="wb-label">所需环境变量名 <span class="wb-hint">逗号分隔</span></label>' +
                      '<input type="text" class="wb-input wb-mono" name="envKeys" placeholder="SERVICE_API_URL, SERVICE_TOKEN" value="' + esc(formState.envKeys) + '" />' +
                    '</div>' +
                    '<div class="wb-field">' +
                      '<label class="wb-label">仓库 / 文档链接 <span class="wb-hint">可选</span></label>' +
                      '<input type="text" class="wb-input wb-mono" name="repoUrl" placeholder="https://..." value="' + esc(formState.repoUrl) + '" />' +
                    '</div>' +
                  '</div>' +
                  '<div class="wb-field">' +
                    '<label class="wb-label">内嵌 index.js 脚本 <span class="wb-hint">可选：填写后装机时自动作为零依赖文件上传</span></label>' +
                    '<textarea class="wb-textarea wb-mono" name="entryFileContent" rows="4" placeholder="// 留空则按 command + args 直接启动外部包">' + esc(formState.entryFileContent) + '</textarea>' +
                  '</div>'
                )
                : (
                  '<div class="wb-field">' +
                    '<label class="wb-label">SKILL.md 完整内容 *</label>' +
                    '<textarea class="wb-textarea wb-mono" name="skillMd" rows="10" required>' + esc(formState.skillMd) + '</textarea>' +
                  '</div>'
                );

              bodyEl.innerHTML =
                '<form id="cat-create-form" class="wb-stack-sm">' +
                  kindSwitcher +
                  commonFields +
                  specificFields +
                  '<div class="cat-wiz-footer" style="margin-top:6px">' +
                    '<span style="font-size:12px;color:var(--text-muted)">保存后立即可在「我的私有模板」中勾选装机</span>' +
                    '<div class="wb-row" style="gap:8px">' +
                      '<button type="button" class="wb-btn wb-btn-ghost" data-create-cancel>取消</button>' +
                      '<button type="submit" class="wb-btn wb-btn-primary"><span class="material-symbols-outlined" style="font-size:15px">save</span><span data-create-submit-label>保存私有模板</span></button>' +
                    '</div>' +
                  '</div>' +
                '</form>';

              updateCollisionBanner();

              bodyEl.querySelectorAll('[data-create-kind]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                  captureForm();
                  formState.kind = btn.getAttribute('data-create-kind');
                  confirmedCollisionKey = '';
                  draw();
                });
              });

              var nameInput = bodyEl.querySelector('[name="name"]');
              var slugInput = bodyEl.querySelector('[name="slug"]');
              if (nameInput) {
                nameInput.addEventListener('input', function () {
                  confirmedCollisionKey = '';
                  updateCollisionBanner();
                });
              }
              if (slugInput) {
                slugInput.addEventListener('input', function () {
                  confirmedCollisionKey = '';
                  updateCollisionBanner();
                });
              }

              var transportSel = bodyEl.querySelector('[name="transport"]');
              if (transportSel) {
                transportSel.addEventListener('change', function () {
                  captureForm();
                  draw();
                });
              }

              var entryTextarea = bodyEl.querySelector('[name="entryFileContent"]');
              if (entryTextarea) {
                entryTextarea.addEventListener('input', function () {
                  if (!String(entryTextarea.value || '').trim()) return;
                  var cmdEl = bodyEl.querySelector('[name="command"]');
                  var argsEl = bodyEl.querySelector('[name="args"]');
                  if (
                    cmdEl &&
                    argsEl &&
                    String(cmdEl.value || '').trim() === 'npx' &&
                    String(argsEl.value || '').trim() === '-y @my-org/custom-mcp'
                  ) {
                    cmdEl.value = 'node';
                    argsEl.value = 'index.js';
                    formState.command = 'node';
                    formState.args = 'index.js';
                  }
                });
              }

              var cancelBtn = bodyEl.querySelector('[data-create-cancel]');
              if (cancelBtn) cancelBtn.addEventListener('click', close);

              var form = bodyEl.querySelector('#cat-create-form');
              if (form) {
                form.addEventListener('submit', function (e) {
                  e.preventDefault();
                  captureForm();
                  var cleanName = String(formState.name || '').trim();
                  if (!cleanName) {
                    ctx.ui.toast('请填写模板名称', 'warning');
                    return;
                  }
                  var slug = sanitizeSlug(formState.slug || cleanName);
                  var collision = findSlugCollision(formState.kind, slug);
                  var collisionKey = formState.kind + ':' + slug;
                  if (collision && confirmedCollisionKey !== collisionKey) {
                    confirmedCollisionKey = collisionKey;
                    updateCollisionBanner();
                    ctx.ui.toast(
                      collision.type === 'custom'
                        ? ('已存在相同类型与 Slug (' + formState.kind + '/' + slug + ') 的私有模板「' + collision.item.name + '」，请修改 Slug 或再次点击「确认覆盖保存」')
                        : ('Slug (' + slug + ') 与内置模板「' + collision.item.name + '」冲突，建议修改 Slug，或再次点击确认保存'),
                      'warning',
                      4000
                    );
                    return;
                  }

                  var tags = String(formState.tags || '').split(',').map(function (t) { return t.trim(); }).filter(Boolean);
                  var payload = {
                    kind: formState.kind,
                    slug: slug,
                    name: cleanName,
                    version: String(formState.version || '1.0.0').trim() || '1.0.0',
                    category: String(formState.category || 'Custom').trim() || 'Custom',
                    description: String(formState.description || '').trim(),
                    tags: tags,
                    author: String(formState.author || 'Private').trim() || 'Private',
                    repoUrl: String(formState.repoUrl || '').trim()
                  };

                  if (formState.kind === 'mcp') {
                    payload.transport = formState.transport || 'stdio';
                    if (payload.transport !== 'stdio') {
                      var rawPort = String(formState.upstreamPort || '').trim();
                      var portNum = rawPort === '' ? 3001 : parseInt(rawPort, 10);
                      if (!isFinite(portNum) || portNum < 1 || portNum > 65535) {
                        ctx.ui.toast('请填写有效的上游端口 (1–65535)', 'warning');
                        return;
                      }
                      payload.upstreamPort = portNum;
                    }
                    var entryCode = String(formState.entryFileContent || '').trim();
                    var cleanCmd = String(formState.command || 'npx').trim() || 'npx';
                    var cleanArgsRaw = String(formState.args || '').trim();
                    if (entryCode && cleanCmd === 'npx' && cleanArgsRaw === '-y @my-org/custom-mcp') {
                      cleanCmd = 'node';
                      cleanArgsRaw = 'index.js';
                    }
                    payload.command = cleanCmd;
                    payload.args = parseArgsInput(cleanArgsRaw);
                    payload.envKeys = String(formState.envKeys || '').split(',').map(function (k) {
                      return k.trim().toUpperCase().replace(/[^A-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
                    }).filter(Boolean);
                    payload.files = entryCode ? [{ path: 'index.js', content: entryCode, encoding: 'utf8' }] : [];
                  } else {
                    var md = String(formState.skillMd || '').trim();
                    if (!md) {
                      ctx.ui.toast('请填写 SKILL.md 内容', 'warning');
                      return;
                    }
                    payload.files = [{ path: 'SKILL.md', content: md + '\n', encoding: 'utf8' }];
                  }

                  var saved = ctx.store.addCatalogItem(payload);
                  if (saved && payload.upstreamPort && saved.upstreamPort === undefined) {
                    saved.upstreamPort = payload.upstreamPort;
                  }
                  if (saved && saved.id) {
                    sessionSelectedIds.add(saved.id);
                  }
                  ctx.ui.toast(
                    (collision && collision.type === 'custom' ? '已覆盖更新私有模板「' : '已保存私有模板「') + cleanName + '」并加入装机清单',
                    'success'
                  );
                  close();
                  renderAll();
                });
              }
            }

            draw();
          }
        });
      }

      /* ---------------- Event Delegation ---------------- */

      function onContainerClick(ev) {
        var target = ev.target;
        if (!target || !container.contains(target)) return;

        var packBtn = target.closest('[data-apply-pack]');
        if (packBtn) {
          var packId = packBtn.getAttribute('data-apply-pack');
          var pack = STARTER_PACKS.find(function (p) { return p.id === packId; });
          if (!pack) return;
          if (isPackFullySelected(pack)) {
            pack.itemIds.forEach(function (id) { sessionSelectedIds.delete(id); });
            ctx.ui.toast('已取消勾选套件「' + pack.name + '」', 'info', 2000);
          } else {
            pack.itemIds.forEach(function (id) { sessionSelectedIds.add(id); });
            ctx.ui.toast('已将「' + pack.name + '」(' + pack.itemIds.length + ' 项) 加入装机清单', 'success', 2600);
          }
          renderAll();
          return;
        }

        var kindBtn = target.closest('[data-kind-tab]');
        if (kindBtn) {
          uiState.kindFilter = kindBtn.getAttribute('data-kind-tab');
          renderAll();
          return;
        }

        var catBtn = target.closest('[data-cat-pill]');
        if (catBtn) {
          uiState.categoryFilter = catBtn.getAttribute('data-cat-pill');
          renderAll();
          return;
        }

        var toggleCartBtn = target.closest('[data-toggle-cart]');
        if (toggleCartBtn) {
          var id = toggleCartBtn.getAttribute('data-toggle-cart');
          if (sessionSelectedIds.has(id)) sessionSelectedIds.delete(id);
          else sessionSelectedIds.add(id);
          renderAll();
          return;
        }

        var quickDeployBtn = target.closest('[data-quick-deploy]');
        if (quickDeployBtn) {
          var qid = quickDeployBtn.getAttribute('data-quick-deploy');
          openProvisionWizard([qid]);
          return;
        }

        var detailBtn = target.closest('[data-open-detail]');
        if (detailBtn) {
          openTemplateDrawer(detailBtn.getAttribute('data-open-detail'));
          return;
        }

        var delBtn = target.closest('[data-delete-custom]');
        if (delBtn) {
          var did = delBtn.getAttribute('data-delete-custom');
          var tpl = getCatalogById(did);
          ctx.ui.confirm({
            title: '删除自定义私有模板？',
            message: '确定要删除私有模板「' + (tpl ? tpl.name : did) + '」吗？（不影响已部署的服务或已入库 Skill）',
            confirmText: '确认删除',
            danger: true
          }).then(function (ok) {
            if (!ok) return;
            ctx.store.deleteCatalogItem(did);
            sessionSelectedIds.delete(did);
            ctx.ui.toast('已删除私有模板', 'info');
            renderAll();
          });
          return;
        }

        var actBtn = target.closest('[data-action]');
        if (actBtn) {
          var act = actBtn.getAttribute('data-action');
          if (act === 'open-wizard') {
            openProvisionWizard();
          } else if (act === 'open-create') {
            openCreateModal();
          } else if (act === 'clear-cart') {
            sessionSelectedIds.clear();
            renderAll();
          } else if (act === 'reset-filters') {
            uiState.search = '';
            uiState.kindFilter = 'all';
            uiState.categoryFilter = 'all';
            renderAll();
          }
        }
      }

      container.addEventListener('click', onContainerClick);

      activeApi = {
        renderAll: renderAll,
        openProvisionWizard: openProvisionWizard,
        openCreateModal: openCreateModal
      };

      renderAll();

      return function cleanup() {
        container.removeEventListener('click', onContainerClick);
        activeApi = null;
      };
    },

    onStateChange: function (state, container) {
      if (!container || !activeApi) return;
      var activeEl = document.activeElement;
      if (activeEl && container.contains(activeEl) && /^(INPUT|TEXTAREA|SELECT)$/.test(activeEl.tagName)) {
        return;
      }
      activeApi.renderAll();
    }
  });
})(window);
