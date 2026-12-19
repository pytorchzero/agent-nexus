(function (global) {
  'use strict';

  var DEFAULT_SETTINGS = {
    // Appearance
    themeVariant: 'light',
    accentColor: '#22D3EE',
    density: 'comfortable',
    monoFont: 'JetBrains Mono',
    fontSize: 13.5,
    sidebarCollapsed: false,
    showSparklines: true,
    reducedMotion: false,
    // General & Transport
    connectionMode: 'live',
    sshBridgeUrl: 'http://127.0.0.1:17320',
    defaultPage: 'mcp-hub',
    language: 'zh-CN',
    localMcpDir: '~/mcp-servers',
    healthPollIntervalSec: 30,
    requestTimeoutMs: 10000,
    notifyOnDeploy: true,
    notifyOnOffline: true,
    // Deploy Defaults
    defaultTransport: 'stdio',
    defaultBridgeMode: 'auto-http',
    defaultProcessManager: 'systemd',
    autoCompressUpload: true,
    autoRollbackOnFail: true,
    ignorePatterns: '.git, node_modules, .venv, __pycache__, .DS_Store',
    // Security
    maskSecretsByDefault: true,
    autoLockMinutes: 0,
    // Skill Sync Defaults
    skillTargetDirs: ['~/.claude/skills', '~/.codex/skills', '~/.agents/skills']
  };

  function isoAgo(minutesAgo) {
    return new Date(Date.now() - minutesAgo * 60000).toISOString();
  }

  function createDefaultServers() {
    return [
      {
        id: 'srv-prod-hk-01',
        name: 'prod-hk-01',
        env: 'PROD',
        region: 'ap-east-1 (香港)',
        description: '生产主网关节点，承载核心代码检索、文件系统与数据库只读 MCP',
        isDefault: true,
        host: '103.214.88.12',
        sshPort: 22,
        sshUser: 'root',
        authType: 'key',
        sshPrivateKey: '[DEMO_SSH_PRIVATE_KEY_PLACEHOLDER_PROD_HK_01]',
        sshPassword: '',
        sshPassphrase: '',
        bastionEnabled: false,
        bastionHost: '',
        bastionPort: 22,
        bastionUser: 'jump',
        connectTimeoutMs: 8000,
        gatewayProtocol: 'https',
        gatewayPort: 8443,
        token: 'mcpr_live_hk01_9f4a2e8c7b1d6034a5e2f910',
        corsEnabled: true,
        customHeaders: 'X-Relay-Cluster: prod-apac\nX-Region: ap-east-1',
        deployRoot: '/opt/mcp-relay',
        processManager: 'systemd',
        nodePath: '/usr/local/bin/node',
        pythonPath: '/usr/bin/python3',
        uvPath: '/root/.local/bin/uv',
        globalEnv: 'NODE_ENV=production\nLOG_LEVEL=info\nTZ=Asia/Shanghai',
        agentState: 'ready',
        agentVersion: '1.2.0',
        bootstrapMethod: 'systemd',
        latencyMs: 24,
        runtimes: {
          node: 'v22.11.0',
          python3: '3.12.3',
          uv: '0.5.14',
          docker: '27.3.1',
          bridge: 'ready'
        },
        diskFreeGb: 64.2,
        lastCheckedAt: isoAgo(2),
        lastDiagnostics: [
          { id: 'tcp', label: 'TCP 网关可达性', status: 'pass', latencyMs: 12, detail: '103.214.88.12:8443 TLS open' },
          { id: 'ssh', label: 'SSH 协议握手与指纹', status: 'pass', latencyMs: 24, detail: 'ED25519 SHA256:k9xP2...vQ4' },
          { id: 'auth', label: 'Bearer Token 鉴权', status: 'pass', latencyMs: 4, detail: 'Gateway token verified' },
          { id: 'runtime', label: '远端运行时探测', status: 'pass', latencyMs: 36, detail: 'Node v22.11 · Python 3.12 · uv 0.5' },
          { id: 'daemon', label: 'MCP Relay Agent 就绪', status: 'pass', latencyMs: 5, detail: 'agent v1.2.0 · stdio-bridge active' }
        ]
      },
      {
        id: 'srv-gpu-lab-sg',
        name: 'gpu-lab-sg',
        env: 'STAGING',
        region: 'ap-southeast-1 (新加坡)',
        description: '预发与自动化节点，运行 GitHub、网页抓取与团队通知 MCP 服务',
        isDefault: false,
        host: '192.168.12.44',
        sshPort: 2222,
        sshUser: 'ubuntu',
        authType: 'key',
        sshPrivateKey: '[DEMO_SSH_PRIVATE_KEY_PLACEHOLDER_GPU_LAB_SG]',
        sshPassword: '',
        sshPassphrase: '',
        bastionEnabled: true,
        bastionHost: 'jump.sg-lab.internal',
        bastionPort: 22,
        bastionUser: 'ops',
        connectTimeoutMs: 10000,
        gatewayProtocol: 'https',
        gatewayPort: 8443,
        token: 'mcpr_live_sg02_4c8d1b7e9a3f5021c6e8d412',
        corsEnabled: true,
        customHeaders: 'X-Relay-Cluster: staging-sg',
        deployRoot: '/srv/mcp-relay',
        processManager: 'docker',
        nodePath: '/usr/bin/node',
        pythonPath: '/usr/bin/python3',
        uvPath: '/home/ubuntu/.local/bin/uv',
        globalEnv: 'NODE_ENV=staging\nLOG_LEVEL=debug',
        agentState: 'ready',
        agentVersion: '1.2.0',
        bootstrapMethod: 'docker',
        latencyMs: 48,
        runtimes: {
          node: 'v22.9.0',
          python3: '3.12.2',
          uv: '0.5.11',
          docker: '27.3.1',
          bridge: 'ready'
        },
        diskFreeGb: 182.6,
        lastCheckedAt: isoAgo(5),
        lastDiagnostics: [
          { id: 'tcp', label: 'TCP 网关可达性', status: 'pass', latencyMs: 28, detail: '192.168.12.44:8443 TLS open' },
          { id: 'ssh', label: 'SSH 协议握手与指纹', status: 'pass', latencyMs: 48, detail: 'Via bastion jump.sg-lab.internal' },
          { id: 'auth', label: 'Bearer Token 鉴权', status: 'pass', latencyMs: 6, detail: 'Gateway token verified' },
          { id: 'runtime', label: '远端运行时探测', status: 'pass', latencyMs: 41, detail: 'Node v22.9 · Python 3.12 · Docker 27.3' },
          { id: 'daemon', label: 'MCP Relay Agent 就绪', status: 'pass', latencyMs: 7, detail: 'agent v1.2.0 (containerized)' }
        ]
      },
      {
        id: 'srv-dev-nas-local',
        name: 'dev-nas-local',
        env: 'DEV',
        region: 'local-lan (局域网 NAS)',
        description: '裸机开发节点，尚未安装 mcp-relay-agent，可用于体验一键初始化流程',
        isDefault: false,
        host: '10.0.4.18',
        sshPort: 22,
        sshUser: 'admin',
        authType: 'password',
        sshPrivateKey: '',
        sshPassword: 'nas_dev_password_2026',
        sshPassphrase: '',
        bastionEnabled: false,
        bastionHost: '',
        bastionPort: 22,
        bastionUser: 'jump',
        connectTimeoutMs: 6000,
        gatewayProtocol: 'http',
        gatewayPort: 8443,
        token: 'mcpr_dev_nas01_7e2a9c4b1f8d3065b2a4e871',
        corsEnabled: true,
        customHeaders: '',
        deployRoot: '/opt/mcp-relay',
        processManager: 'systemd',
        nodePath: '/usr/bin/node',
        pythonPath: '/usr/bin/python3',
        uvPath: '/usr/local/bin/uv',
        globalEnv: 'NODE_ENV=development\nLOG_LEVEL=debug',
        agentState: 'bare',
        agentVersion: '',
        bootstrapMethod: 'systemd',
        latencyMs: 12,
        runtimes: {
          node: 'v20.18.0',
          python3: '3.11.9',
          uv: null,
          docker: '26.1.4',
          bridge: 'not_installed'
        },
        diskFreeGb: 412.0,
        lastCheckedAt: isoAgo(14),
        lastDiagnostics: [
          { id: 'tcp', label: 'TCP 主机可达性', status: 'pass', latencyMs: 4, detail: '10.0.4.18:22 SSH reachable' },
          { id: 'ssh', label: 'SSH 协议握手与指纹', status: 'pass', latencyMs: 12, detail: 'ED25519 SHA256:m4T8...pL1' },
          { id: 'auth', label: 'Bearer Token 鉴权', status: 'warn', latencyMs: 0, detail: 'Agent 网关 :8443 尚未监听' },
          { id: 'runtime', label: '远端运行时探测', status: 'pass', latencyMs: 22, detail: 'Node v20.18 · Python 3.11 · Docker 26.1' },
          { id: 'daemon', label: 'MCP Relay Agent 就绪', status: 'fail', latencyMs: 0, detail: '未检测到 mcp-relay-agent，请执行节点初始化' }
        ]
      },
      {
        id: 'srv-edge-us-west',
        name: 'edge-us-west',
        env: 'PROD',
        region: 'us-west-2 (硅谷)',
        description: '北美边缘灾备节点（当前维护离线中）',
        isDefault: false,
        host: '45.77.109.22',
        sshPort: 22,
        sshUser: 'deploy',
        authType: 'agent',
        sshPrivateKey: '',
        sshPassword: '',
        sshPassphrase: '',
        bastionEnabled: false,
        bastionHost: '',
        bastionPort: 22,
        bastionUser: 'jump',
        connectTimeoutMs: 8000,
        gatewayProtocol: 'https',
        gatewayPort: 8443,
        token: 'mcpr_live_usw2_1a6f3d9e2c4b8057e9d1c348',
        corsEnabled: true,
        customHeaders: 'X-Relay-Cluster: edge-us',
        deployRoot: '/opt/mcp-relay',
        processManager: 'systemd',
        nodePath: '/usr/local/bin/node',
        pythonPath: '/usr/bin/python3',
        uvPath: '/home/deploy/.local/bin/uv',
        globalEnv: 'NODE_ENV=production',
        agentState: 'offline',
        agentVersion: '1.1.8',
        bootstrapMethod: 'systemd',
        latencyMs: null,
        runtimes: {
          node: 'v22.8.0',
          python3: '3.12.1',
          uv: '0.4.30',
          docker: null,
          bridge: 'offline'
        },
        diskFreeGb: 28.4,
        lastCheckedAt: isoAgo(38),
        lastDiagnostics: [
          { id: 'tcp', label: 'TCP 网关可达性', status: 'fail', latencyMs: 8000, detail: 'ETIMEDOUT 45.77.109.22:8443 无响应' },
          { id: 'ssh', label: 'SSH 协议握手与指纹', status: 'fail', latencyMs: 0, detail: '跳过：主机不可达' },
          { id: 'auth', label: 'Bearer Token 鉴权', status: 'fail', latencyMs: 0, detail: '跳过：网关离线' },
          { id: 'runtime', label: '远端运行时探测', status: 'fail', latencyMs: 0, detail: '跳过：无法建立连接' },
          { id: 'daemon', label: 'MCP Relay Agent 就绪', status: 'fail', latencyMs: 0, detail: '心跳超时超过 35 分钟' }
        ]
      }
    ];
  }

  function createDefaultMcps() {
    return [
      {
        id: 'mcp-filesystem-hk01',
        slug: 'filesystem',
        name: 'filesystem-mcp',
        version: '1.4.2',
        description: '安全沙箱文件系统读写、目录树检索与正则搜索服务',
        serverId: 'srv-prod-hk-01',
        status: 'running',
        sourceType: 'archive',
        sourceLabel: 'filesystem-mcp-v1.4.2.zip',
        transport: 'stdio',
        bridgeMode: 'auto-http',
        exposedProtocol: 'stdio->HTTP',
        endpointUrl: 'https://103.214.88.12:8443/mcp/filesystem',
        command: 'node',
        args: ['dist/index.js', '/data/workspace'],
        env: { ALLOWED_ROOT: '/data/workspace', LOG_LEVEL: 'info', MAX_FILE_MB: '10' },
        processManager: 'systemd',
        autoRestart: true,
        pid: 18422,
        toolsCount: 8,
        resourcesCount: 3,
        promptsCount: 2,
        tools: [
          {
            name: 'read_file',
            description: '读取允许沙箱内的指定文件文本内容',
            inputSchema: {
              type: 'object',
              properties: {
                path: { type: 'string', description: '相对于 workspace 或沙箱内的绝对路径' },
                encoding: { type: 'string', default: 'utf8' }
              },
              required: ['path']
            }
          },
          {
            name: 'write_file',
            description: '向沙箱内写入或覆盖文件内容',
            inputSchema: {
              type: 'object',
              properties: {
                path: { type: 'string', description: '目标文件路径' },
                content: { type: 'string', description: '文件内容' }
              },
              required: ['path', 'content']
            }
          },
          {
            name: 'list_directory',
            description: '列出目录下的文件与子目录详情',
            inputSchema: {
              type: 'object',
              properties: {
                path: { type: 'string', default: '/data/workspace' }
              },
              required: ['path']
            }
          },
          {
            name: 'search_files',
            description: '按文件名通配符递归搜索目录',
            inputSchema: {
              type: 'object',
              properties: {
                path: { type: 'string', default: '/data/workspace' },
                pattern: { type: 'string', description: '匹配模式，如 *.ts' }
              },
              required: ['path', 'pattern']
            }
          },
          {
            name: 'get_file_info',
            description: '获取文件大小、权限、修改时间等元数据',
            inputSchema: {
              type: 'object',
              properties: { path: { type: 'string' } },
              required: ['path']
            }
          },
          {
            name: 'directory_tree',
            description: '返回 JSON 格式的递归目录树',
            inputSchema: {
              type: 'object',
              properties: {
                path: { type: 'string', default: '/data/workspace' },
                maxDepth: { type: 'number', default: 3 }
              },
              required: ['path']
            }
          },
          {
            name: 'create_directory',
            description: '递归创建新目录',
            inputSchema: {
              type: 'object',
              properties: { path: { type: 'string' } },
              required: ['path']
            }
          },
          {
            name: 'move_file',
            description: '重命名或移动文件与目录',
            inputSchema: {
              type: 'object',
              properties: {
                source: { type: 'string' },
                destination: { type: 'string' }
              },
              required: ['source', 'destination']
            }
          }
        ],
        resources: [
          { uri: 'file:///data/workspace', name: 'Workspace Root' },
          { uri: 'file:///data/workspace/README.md', name: 'Project README' },
          { uri: 'file:///data/workspace/.mcp-policy.json', name: 'Sandbox ACL Policy' }
        ],
        prompts: [
          { name: 'summarize_dir', description: '快速生成目录结构与关键模块摘要' },
          { name: 'audit_config_files', description: '扫描工作区配置文件中的潜在敏感项' }
        ],
        cpuPct: 4.2,
        memoryMb: 48,
        uptimeSec: 184200,
        requests24h: 3420,
        p95LatencyMs: 28,
        sparkline: [22, 25, 29, 24, 31, 27, 26, 30, 28, 25, 29, 28],
        deployedAt: isoAgo(2880),
        lastError: null,
        logs: [
          { ts: '14:18:02', level: 'INFO', source: 'systemd', message: 'Started mcp-relay@filesystem.service (PID 18422)' },
          { ts: '14:18:03', level: 'INFO', source: 'bridge', message: 'StdioMcpBridge attached -> POST /mcp/filesystem (Streamable HTTP)' },
          { ts: '14:21:04', level: 'INFO', source: 'rpc', message: 'tools/call read_file path="/data/workspace/package.json" -> 200 OK (19ms)' },
          { ts: '14:22:18', level: 'INFO', source: 'rpc', message: 'tools/list -> 8 tools served to client session sess_9a2f' }
        ]
      },
      {
        id: 'mcp-postgres-hk01',
        slug: 'postgres',
        name: 'postgres-mcp',
        version: '2.1.0',
        description: '生产只读副本 PostgreSQL 结构检查、SQL 执行计划与指标查询',
        serverId: 'srv-prod-hk-01',
        status: 'running',
        sourceType: 'package',
        sourceLabel: '@modelcontextprotocol/server-postgres@2.1.0',
        transport: 'streamable-http',
        bridgeMode: 'passthrough',
        exposedProtocol: 'Streamable HTTP',
        endpointUrl: 'https://103.214.88.12:8443/mcp/postgres',
        command: 'node',
        args: ['bin/server.js', '--readonly', '--port', '9102'],
        env: { PG_DATABASE_URL: 'postgresql://readonly:****@10.0.1.50:5432/analytics', STATEMENT_TIMEOUT_MS: '5000' },
        processManager: 'systemd',
        autoRestart: true,
        pid: 19011,
        toolsCount: 6,
        resourcesCount: 4,
        promptsCount: 2,
        tools: [
          {
            name: 'query_readonly',
            description: '在只读事务中执行 SELECT 查询并返回行集',
            inputSchema: {
              type: 'object',
              properties: {
                sql: { type: 'string', description: '只读 SQL 查询语句' },
                limit: { type: 'number', default: 50 }
              },
              required: ['sql']
            }
          },
          {
            name: 'describe_table',
            description: '查看表字段定义、主键、索引与约束',
            inputSchema: {
              type: 'object',
              properties: {
                schema: { type: 'string', default: 'public' },
                table: { type: 'string', description: '目标表名' }
              },
              required: ['table']
            }
          },
          {
            name: 'list_schemas',
            description: '列出当前数据库所有非系统 Schema',
            inputSchema: { type: 'object', properties: {} }
          },
          {
            name: 'explain_query',
            description: '执行 EXPLAIN (FORMAT JSON) 分析 SQL 性能瓶颈',
            inputSchema: {
              type: 'object',
              properties: { sql: { type: 'string' } },
              required: ['sql']
            }
          },
          {
            name: 'index_stats',
            description: '检查索引命中率与未使用的冗余索引',
            inputSchema: {
              type: 'object',
              properties: { schema: { type: 'string', default: 'public' } }
            }
          },
          {
            name: 'table_row_counts',
            description: '获取各业务表的估算行数与磁盘占用',
            inputSchema: {
              type: 'object',
              properties: { schema: { type: 'string', default: 'public' } }
            }
          }
        ],
        resources: [
          { uri: 'postgres://analytics/public/orders/schema', name: 'public.orders Schema' },
          { uri: 'postgres://analytics/public/users/schema', name: 'public.users Schema' },
          { uri: 'postgres://analytics/public/deployments/schema', name: 'public.deployments Schema' },
          { uri: 'postgres://analytics/pg_stat_activity', name: 'Active Connections View' }
        ],
        prompts: [
          { name: 'slow_query_diagnosis', description: '结合 EXPLAIN 与索引统计诊断慢查询' },
          { name: 'schema_erd_summary', description: '生成核心业务表外键关系摘要' }
        ],
        cpuPct: 11.8,
        memoryMb: 124,
        uptimeSec: 412800,
        requests24h: 5180,
        p95LatencyMs: 36,
        sparkline: [32, 34, 39, 35, 42, 38, 34, 37, 36, 33, 38, 36],
        deployedAt: isoAgo(6900),
        lastError: null,
        logs: [
          { ts: '14:15:40', level: 'INFO', source: 'upstream', message: 'Connection pool warm: 4/12 active readonly connections' },
          { ts: '14:20:11', level: 'INFO', source: 'rpc', message: 'tools/call query_readonly rows=24 duration=31ms' },
          { ts: '14:22:05', level: 'INFO', source: 'gateway', message: 'Reverse proxy healthy -> http://127.0.0.1:9102' }
        ]
      },
      {
        id: 'mcp-github-sg',
        slug: 'github',
        name: 'github-mcp',
        version: '0.9.4',
        description: 'GitHub 仓库代码检索、PR 评审、Issue 管理与 Actions 状态查询',
        serverId: 'srv-gpu-lab-sg',
        status: 'running',
        sourceType: 'mcp-json',
        sourceLabel: 'mcp.json (github-server)',
        transport: 'sse',
        bridgeMode: 'passthrough',
        exposedProtocol: 'SSE',
        endpointUrl: 'https://192.168.12.44:8443/mcp/github',
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-github', '--sse', '--port', '9105'],
        env: { GITHUB_PERSONAL_ACCESS_TOKEN: '${VAULT.GITHUB_TOKEN}', GITHUB_API_TIMEOUT: '15000' },
        processManager: 'docker',
        autoRestart: true,
        pid: 4412,
        toolsCount: 8,
        resourcesCount: 3,
        promptsCount: 2,
        tools: [
          {
            name: 'list_pull_requests',
            description: '按状态与分支列出指定仓库的 Pull Requests',
            inputSchema: {
              type: 'object',
              properties: {
                owner: { type: 'string' },
                repo: { type: 'string' },
                state: { type: 'string', enum: ['open', 'closed', 'all'], default: 'open' }
              },
              required: ['owner', 'repo']
            }
          },
          {
            name: 'get_file_contents',
            description: '获取仓库指定分支或 Commit 的文件内容',
            inputSchema: {
              type: 'object',
              properties: {
                owner: { type: 'string' },
                repo: { type: 'string' },
                path: { type: 'string' },
                ref: { type: 'string', default: 'main' }
              },
              required: ['owner', 'repo', 'path']
            }
          },
          {
            name: 'create_issue',
            description: '在目标仓库创建新 Issue 并打标签',
            inputSchema: {
              type: 'object',
              properties: {
                owner: { type: 'string' },
                repo: { type: 'string' },
                title: { type: 'string' },
                body: { type: 'string' }
              },
              required: ['owner', 'repo', 'title']
            }
          },
          {
            name: 'search_code',
            description: '跨仓库搜索代码片段与符号定义',
            inputSchema: {
              type: 'object',
              properties: { query: { type: 'string' } },
              required: ['query']
            }
          },
          {
            name: 'get_commit_diff',
            description: '获取单个 Commit 的变更补丁与统计',
            inputSchema: {
              type: 'object',
              properties: {
                owner: { type: 'string' },
                repo: { type: 'string' },
                sha: { type: 'string' }
              },
              required: ['owner', 'repo', 'sha']
            }
          },
          {
            name: 'list_workflow_runs',
            description: '查询 GitHub Actions CI 工作流执行历史',
            inputSchema: {
              type: 'object',
              properties: {
                owner: { type: 'string' },
                repo: { type: 'string' },
                limit: { type: 'number', default: 10 }
              },
              required: ['owner', 'repo']
            }
          },
          {
            name: 'create_pr_comment',
            description: '向指定 PR 提交行级或总览审查评论',
            inputSchema: {
              type: 'object',
              properties: {
                owner: { type: 'string' },
                repo: { type: 'string' },
                pullNumber: { type: 'number' },
                body: { type: 'string' }
              },
              required: ['owner', 'repo', 'pullNumber', 'body']
            }
          },
          {
            name: 'list_branches',
            description: '列出仓库分支及保护规则状态',
            inputSchema: {
              type: 'object',
              properties: {
                owner: { type: 'string' },
                repo: { type: 'string' }
              },
              required: ['owner', 'repo']
            }
          }
        ],
        resources: [
          { uri: 'github://org/mcp-relay/pulls', name: 'Open Pull Requests Feed' },
          { uri: 'github://org/mcp-relay/releases/latest', name: 'Latest Release Notes' },
          { uri: 'github://org/mcp-relay/actions', name: 'CI Pipeline Status' }
        ],
        prompts: [
          { name: 'review_pr_security', description: '对 PR Diff 执行安全与权限边界审查' },
          { name: 'draft_release_changelog', description: '基于合并 PR 自动整理版本发布说明' }
        ],
        cpuPct: 8.5,
        memoryMb: 86,
        uptimeSec: 126500,
        requests24h: 2890,
        p95LatencyMs: 62,
        sparkline: [55, 61, 68, 59, 64, 71, 60, 58, 66, 63, 61, 62],
        deployedAt: isoAgo(2110),
        lastError: null,
        logs: [
          { ts: '14:16:12', level: 'INFO', source: 'sse', message: 'SSE stream client connected (sessionId=gh_81cd)' },
          { ts: '14:19:44', level: 'INFO', source: 'rpc', message: 'tools/call list_pull_requests repo="mcp-relay" -> 4 open PRs (58ms)' },
          { ts: '14:21:50', level: 'INFO', source: 'rate', message: 'GitHub API quota remaining: 4,812 / 5,000' }
        ]
      },
      {
        id: 'mcp-fetch-sg',
        slug: 'fetch',
        name: 'fetch-mcp',
        version: '1.2.1',
        description: '轻量 Python uvx 网页正文提取、Markdown 清洗与外链解析服务',
        serverId: 'srv-gpu-lab-sg',
        status: 'running',
        sourceType: 'files',
        sourceLabel: 'fetch-mcp/ (4 files)',
        transport: 'stdio',
        bridgeMode: 'auto-http',
        exposedProtocol: 'stdio->HTTP',
        endpointUrl: 'https://192.168.12.44:8443/mcp/fetch',
        command: 'uvx',
        args: ['mcp-server-fetch', '--user-agent', 'MCPRelayBot/1.2'],
        env: { HTTP_TIMEOUT_SEC: '15', ROBOTS_RESPECT: 'true' },
        processManager: 'docker',
        autoRestart: true,
        pid: 4588,
        toolsCount: 3,
        resourcesCount: 1,
        promptsCount: 1,
        tools: [
          {
            name: 'fetch_url',
            description: '抓取目标 URL 并转换为结构化 Markdown 内容',
            inputSchema: {
              type: 'object',
              properties: {
                url: { type: 'string', description: '目标 HTTP(S) 链接' },
                maxLength: { type: 'number', default: 12000 }
              },
              required: ['url']
            }
          },
          {
            name: 'fetch_markdown',
            description: '提取文档站主内容区并移除导航与脚本噪音',
            inputSchema: {
              type: 'object',
              properties: { url: { type: 'string' } },
              required: ['url']
            }
          },
          {
            name: 'extract_links',
            description: '解析页面中的全部站内与外部链接清单',
            inputSchema: {
              type: 'object',
              properties: {
                url: { type: 'string' },
                sameOriginOnly: { type: 'boolean', default: true }
              },
              required: ['url']
            }
          }
        ],
        resources: [
          { uri: 'fetch://cache/recent', name: 'Recent Fetched Pages Cache' }
        ],
        prompts: [
          { name: 'extract_api_spec', description: '从技术文档 URL 中提取接口参数表' }
        ],
        cpuPct: 3.1,
        memoryMb: 42,
        uptimeSec: 94200,
        requests24h: 1940,
        p95LatencyMs: 44,
        sparkline: [40, 42, 48, 41, 45, 43, 39, 46, 44, 42, 45, 44],
        deployedAt: isoAgo(1570),
        lastError: null,
        logs: [
          { ts: '14:17:29', level: 'INFO', source: 'bridge', message: 'stdio-to-HTTP bridge active at /mcp/fetch' },
          { ts: '14:21:33', level: 'INFO', source: 'rpc', message: 'tools/call fetch_url status=200 bytes=18420 (42ms)' }
        ]
      },
      {
        id: 'mcp-brave-search-hk01',
        slug: 'brave-search',
        name: 'brave-search-mcp',
        version: '1.0.8',
        description: '实时互联网检索与本地商户查询服务（当前上游触发限流告警）',
        serverId: 'srv-prod-hk-01',
        status: 'degraded',
        sourceType: 'package',
        sourceLabel: '@modelcontextprotocol/server-brave-search@1.0.8',
        transport: 'streamable-http',
        bridgeMode: 'passthrough',
        exposedProtocol: 'Streamable HTTP',
        endpointUrl: 'https://103.214.88.12:8443/mcp/brave-search',
        command: 'node',
        args: ['dist/http.js', '--port', '9108'],
        env: { BRAVE_API_KEY: '${VAULT.BRAVE_API_KEY}', RATE_LIMIT_QPS: '1' },
        processManager: 'systemd',
        autoRestart: true,
        pid: 19304,
        toolsCount: 2,
        resourcesCount: 0,
        promptsCount: 1,
        tools: [
          {
            name: 'brave_web_search',
            description: '执行实时网页搜索并返回摘要与来源链接',
            inputSchema: {
              type: 'object',
              properties: {
                query: { type: 'string', description: '搜索关键词' },
                count: { type: 'number', default: 5 }
              },
              required: ['query']
            }
          },
          {
            name: 'brave_local_search',
            description: '检索本地地点、评分与营业时间信息',
            inputSchema: {
              type: 'object',
              properties: {
                query: { type: 'string' },
                count: { type: 'number', default: 5 }
              },
              required: ['query']
            }
          }
        ],
        resources: [],
        prompts: [
          { name: 'deep_web_brief', description: '汇总多条搜索结果生成带引用的简报' }
        ],
        cpuPct: 6.4,
        memoryMb: 58,
        uptimeSec: 32100,
        requests24h: 980,
        p95LatencyMs: 184,
        sparkline: [48, 52, 65, 92, 134, 168, 195, 178, 188, 172, 190, 184],
        deployedAt: isoAgo(535),
        lastError: 'Upstream Brave API returned HTTP 429 rate-limit burst; retry backoff active',
        logs: [
          { ts: '14:19:02', level: 'WARN', source: 'upstream', message: 'Brave Search API 429 Too Many Requests — applying 1200ms exponential backoff' },
          { ts: '14:21:14', level: 'WARN', source: 'health', message: 'P95 latency elevated to 184ms (threshold 120ms), status marked degraded' }
        ]
      },
      {
        id: 'mcp-slack-sg',
        slug: 'slack',
        name: 'slack-mcp',
        version: '1.3.0',
        description: 'Slack 频道消息检索、线程回复与发布告警推送服务（已手动停止）',
        serverId: 'srv-gpu-lab-sg',
        status: 'stopped',
        sourceType: 'archive',
        sourceLabel: 'slack-mcp-1.3.0.tar.gz',
        transport: 'stdio',
        bridgeMode: 'auto-sse',
        exposedProtocol: 'stdio->SSE',
        endpointUrl: 'https://192.168.12.44:8443/mcp/slack',
        command: 'node',
        args: ['build/index.js'],
        env: { SLACK_BOT_TOKEN: 'demo_slack_token_placeholder', SLACK_TEAM_ID: 'T04MCPR99' },
        processManager: 'docker',
        autoRestart: false,
        pid: null,
        toolsCount: 5,
        resourcesCount: 2,
        promptsCount: 1,
        tools: [
          {
            name: 'list_channels',
            description: '列出机器人有权限访问的 Slack 公共与私有频道',
            inputSchema: {
              type: 'object',
              properties: { limit: { type: 'number', default: 20 } }
            }
          },
          {
            name: 'post_message',
            description: '向指定频道发送告警或状态通知消息',
            inputSchema: {
              type: 'object',
              properties: {
                channel: { type: 'string', description: '频道 ID，如 C01DEPLOY' },
                text: { type: 'string', description: '消息正文' }
              },
              required: ['channel', 'text']
            }
          },
          {
            name: 'reply_thread',
            description: '在指定消息时间戳线程下追加回复',
            inputSchema: {
              type: 'object',
              properties: {
                channel: { type: 'string' },
                thread_ts: { type: 'string' },
                text: { type: 'string' }
              },
              required: ['channel', 'thread_ts', 'text']
            }
          },
          {
            name: 'get_channel_history',
            description: '读取频道最近的对话记录',
            inputSchema: {
              type: 'object',
              properties: {
                channel: { type: 'string' },
                limit: { type: 'number', default: 15 }
              },
              required: ['channel']
            }
          },
          {
            name: 'search_messages',
            description: '按关键词搜索工作区历史消息',
            inputSchema: {
              type: 'object',
              properties: { query: { type: 'string' } },
              required: ['query']
            }
          }
        ],
        resources: [
          { uri: 'slack://workspace/channels', name: 'Workspace Channel Directory' },
          { uri: 'slack://workspace/oncall', name: 'On-call Schedule Feed' }
        ],
        prompts: [
          { name: 'incident_postmortem', description: '根据频道事故讨论整理复盘时间线' }
        ],
        cpuPct: 0,
        memoryMb: 0,
        uptimeSec: 0,
        requests24h: 410,
        p95LatencyMs: 0,
        sparkline: [28, 31, 26, 24, 29, 0, 0, 0, 0, 0, 0, 0],
        deployedAt: isoAgo(4320),
        lastError: null,
        logs: [
          { ts: '13:45:10', level: 'INFO', source: 'supervisor', message: 'Received stop signal from workbench operator' },
          { ts: '13:45:11', level: 'INFO', source: 'bridge', message: 'Closed SSE route /mcp/slack/sse gracefully (exit code 0)' }
        ]
      }
    ];
  }

  function createDefaultConsole() {
    return {
      activeTab: 'logs',
      collapsed: true,
      logs: [
        {
          id: 'log-1',
          ts: '14:21:04',
          level: 'INFO',
          server: 'prod-hk-01',
          source: 'agent',
          message: 'Agent v1.2.0 heartbeat ACK (24ms) · 3 MCP services registered'
        },
        {
          id: 'log-2',
          ts: '14:21:18',
          level: 'SUCCESS',
          server: 'prod-hk-01',
          source: 'bridge',
          message: 'filesystem-mcp stdio->HTTP bridge verified at https://103.214.88.12:8443/mcp/filesystem (8 tools)'
        },
        {
          id: 'log-3',
          ts: '14:21:33',
          level: 'INFO',
          server: 'gpu-lab-sg',
          source: 'gateway',
          message: 'github-mcp SSE stream healthy · 2 active sessions · 48ms RTT'
        },
        {
          id: 'log-4',
          ts: '14:21:49',
          level: 'WARN',
          server: 'prod-hk-01',
          source: 'health',
          message: 'brave-search-mcp P95 latency 184ms (degraded: upstream 429 rate-limit backoff)'
        },
        {
          id: 'log-5',
          ts: '14:22:06',
          level: 'WARN',
          server: 'dev-nas-local',
          source: 'bootstrap',
          message: '节点 10.0.4.18 处于裸机未初始化状态 (bare)，可在服务器配置页执行一键安装 Agent'
        }
      ],
      transfers: [
        {
          id: 'tx-init-1',
          name: 'filesystem-mcp-v1.4.2.zip',
          serverName: 'prod-hk-01',
          progress: 100,
          speed: '8.4 MB/s',
          status: 'done',
          startedAt: isoAgo(18)
        },
        {
          id: 'tx-init-2',
          name: 'fetch-mcp/ (4 files)',
          serverName: 'gpu-lab-sg',
          progress: 100,
          speed: '3.2 MB/s',
          status: 'done',
          startedAt: isoAgo(42)
        }
      ],
      diagnostics: [
        {
          id: 'diag-1',
          ts: '14:20:01',
          level: 'SUCCESS',
          server: 'prod-hk-01',
          source: 'probe',
          message: '5/5 检查通过 · TCP 12ms · SSH ED25519 · Token OK · Node v22.11 / uv 0.5.14'
        },
        {
          id: 'diag-2',
          ts: '14:20:14',
          level: 'SUCCESS',
          server: 'gpu-lab-sg',
          source: 'probe',
          message: '5/5 检查通过 · Bastion jump.sg-lab.internal -> 192.168.12.44:8443 (48ms)'
        },
        {
          id: 'diag-3',
          ts: '14:20:22',
          level: 'WARN',
          server: 'dev-nas-local',
          source: 'probe',
          message: 'SSH 可达 (12ms)，但网关端口 :8443 未监听 — 等待初始化 mcp-relay-agent'
        },
        {
          id: 'diag-4',
          ts: '14:20:30',
          level: 'ERROR',
          server: 'edge-us-west',
          source: 'probe',
          message: 'TCP 连接超时: 45.77.109.22:8443 (ETIMEDOUT 8000ms)'
        }
      ]
    };
  }

  function createDefaultSkills() {
    return [
      {
        id: 'skill-code-review-pro',
        slug: 'code-review-pro',
        name: 'code-review-pro',
        version: '1.4.2',
        description: '自动化 PR 代码审查、安全漏洞扫描与架构异味检查规范，支持 TypeScript、Go 与 Python。',
        tags: ['review', 'security'],
        files: [
          {
            path: 'SKILL.md',
            encoding: 'utf8',
            content: '---\nname: code-review-pro\nversion: 1.4.2\ndescription: 自动化 PR 代码审查、安全漏洞扫描与架构异味检查规范\ntags: [review, security]\n---\n\n# Code Review Pro\n\n## 检查清单\n1. 优先排查权限绕过、注入、路径穿越与密钥硬编码。\n2. 检查边界空值、并发竞态与资源泄漏。\n3. 给出精确到行号的最小修复建议，不堆砌风格噪音。\n'
          },
          {
            path: 'scripts/check-secrets.sh',
            encoding: 'utf8',
            content: '#!/usr/bin/env bash\nset -euo pipefail\ngit diff --cached | grep -E "PRIVATE KEY|ghp_|AKIA" && exit 1 || echo "Clean"\n'
          },
          {
            path: 'references/owasp-top10.md',
            encoding: 'utf8',
            content: '# OWASP Quick Checklist\n- Broken Access Control\n- Injection & Path Traversal\n- SSRF & Unsafe Deserialization\n'
          }
        ],
        hash: 'demo-cr-142',
        totalBytes: 612,
        updatedAt: isoAgo(18),
        syncMap: {
          'srv-prod-hk-01': { hash: 'demo-cr-142', targetDirs: ['~/.claude/skills', '~/.codex/skills'], syncedAt: isoAgo(15) },
          'srv-gpu-lab-sg': { hash: 'demo-cr-142', targetDirs: ['~/.claude/skills'], syncedAt: isoAgo(12) }
        }
      },
      {
        id: 'skill-docker-ops-helper',
        slug: 'docker-ops-helper',
        name: 'docker-ops-helper',
        version: '2.1.0',
        description: '多阶段 Dockerfile 体积瘦身、Compose 生产编排检查与容器健康探针排错指南。',
        tags: ['devops', 'docker'],
        files: [
          {
            path: 'SKILL.md',
            encoding: 'utf8',
            content: '---\nname: docker-ops-helper\nversion: 2.1.0\ndescription: 多阶段 Dockerfile 优化建议与 Compose 容器排错指南\ntags: [devops, docker]\n---\n\n# Docker Ops Helper\n\n## 优化原则\n- 使用多阶段构建与 alpine/distroless 基础镜像。\n- 非 root 用户运行进程并配置 HEALTHCHECK。\n- 合理排序 COPY package.json 以最大化层缓存。\n'
          },
          {
            path: 'scripts/audit-image.sh',
            encoding: 'utf8',
            content: '#!/usr/bin/env bash\ndocker history --no-trunc "$1" | head -n 20\n'
          }
        ],
        hash: 'demo-dk-210',
        totalBytes: 420,
        updatedAt: isoAgo(45),
        syncMap: {
          'srv-prod-hk-01': { hash: 'demo-dk-210', targetDirs: ['~/.claude/skills'], syncedAt: isoAgo(40) },
          'srv-gpu-lab-sg': { hash: 'old-hash-001', targetDirs: ['~/.claude/skills'], syncedAt: isoAgo(240) }
        }
      },
      {
        id: 'skill-git-release-flow',
        slug: 'git-release-flow',
        name: 'git-release-flow',
        version: '1.2.5',
        description: '语义化版本自动递增、Conventional Commits 校验与多仓库 Changelog 自动生成工作流。',
        tags: ['git', 'release'],
        files: [
          {
            path: 'SKILL.md',
            encoding: 'utf8',
            content: '---\nname: git-release-flow\nversion: 1.2.5\ndescription: 语义化版本发布与 Changelog 自动生成规范\ntags: [git, release]\n---\n\n# Git Release Flow\n\n1. 验证工作区干净且测试全绿。\n2. 依据 feat / fix / BREAKING CHANGE 计算下一个 semver。\n3. 生成分组 Changelog 并打 annotated tag。\n'
          }
        ],
        hash: 'demo-gr-125',
        totalBytes: 285,
        updatedAt: isoAgo(120),
        syncMap: {
          'srv-prod-hk-01': { hash: 'demo-gr-125', targetDirs: ['~/.claude/skills', '~/.agents/skills'], syncedAt: isoAgo(110) }
        }
      },
      {
        id: 'skill-sql-tuning-guide',
        slug: 'sql-tuning-guide',
        name: 'sql-tuning-guide',
        version: '1.0.4',
        description: 'PostgreSQL / MySQL 执行计划 EXPLAIN ANALYZE 深度解析与复合索引命中率调优准则。',
        tags: ['database', 'performance'],
        files: [
          {
            path: 'SKILL.md',
            encoding: 'utf8',
            content: '---\nname: sql-tuning-guide\nversion: 1.0.4\ndescription: PostgreSQL 执行计划 EXPLAIN ANALYZE 深度解析与索引调优\ntags: [database, performance]\n---\n\n# SQL Tuning Guide\n\n- 优先分析 Seq Scan、Hash Join 溢出与行数估算偏差。\n- 按等值列在前、范围列在后设计复合索引。\n'
          }
        ],
        hash: 'demo-sq-104',
        totalBytes: 260,
        updatedAt: isoAgo(300),
        syncMap: {}
      }
    ];
  }

  function createDefaultAgentRules() {
    return [
      {
        id: 'rule-claude-global',
        name: 'Claude Code 工程交付规范',
        targetFile: 'CLAUDE.md',
        targetPaths: ['~/.claude/CLAUDE.md', './CLAUDE.md'],
        scope: 'global',
        description: '统一代码风格、最小变更原则、安全红线与自动测试验收标准，跨机器同步。',
        content: '# Global Engineering Rules (CLAUDE.md)\n\n## Core Principles\n- Keep diffs minimal, atomic, and backward-compatible.\n- Never hardcode secrets, tokens, or private SSH keys in tracked files.\n- Prefer zero-dependency standard library utilities when writing lightweight ops scripts.\n\n## Verification Checklist\n1. Run syntax and unit checks before concluding a task.\n2. Verify both dark and light UI contrast when modifying frontend styles.\n3. Summarize changed file paths and test outputs concisely in Chinese.\n',
        tags: ['claude', 'engineering', 'security'],
        updatedAt: isoAgo(35),
        syncMap: {
          'srv-prod-hk-01': { syncedAt: isoAgo(30), targetPaths: ['~/.claude/CLAUDE.md'] },
          'srv-gpu-lab-sg': { syncedAt: isoAgo(25), targetPaths: ['~/.claude/CLAUDE.md'] }
        }
      },
      {
        id: 'rule-agents-shared',
        name: '多 Agent 协作总纲 (AGENTS.md)',
        targetFile: 'AGENTS.md',
        targetPaths: ['~/.agents/AGENTS.md', '~/.codex/AGENTS.md'],
        scope: 'global',
        description: '适用于 Codex / Antigravity / T3 Code 的跨工具共享上下文、命令安全与目录约定。',
        content: '# Shared AI Agents Contract (AGENTS.md)\n\n## Environment & Safety\n- Always confirm target host before executing destructive remote commands.\n- Store sensitive credentials in MCP Relay Secret Vault and reference via `${VAULT.KEY}`.\n- Prefer Streamable HTTP MCP endpoints over raw ad-hoc shell pipes.\n\n## Communication\n- Default response language: Simplified Chinese with English technical terms.\n',
        tags: ['codex', 'antigravity', 'shared'],
        updatedAt: isoAgo(90),
        syncMap: {
          'srv-prod-hk-01': { syncedAt: isoAgo(80), targetPaths: ['~/.agents/AGENTS.md'] }
        }
      },
      {
        id: 'rule-cursor-guard',
        name: 'Cursor 架构与前端暗亮双模守卫',
        targetFile: '.cursorrules',
        targetPaths: ['./.cursorrules'],
        scope: 'project',
        description: '约束 Cursor IDE 在编辑前端组件时严格使用语义化 CSS 变量与无障碍对比度。',
        content: '# Cursor Workspace Rules (.cursorrules)\n\n- Never hardcode hex backgrounds inside component styles; always use var(--bg-card), var(--bg-inset), var(--text-primary).\n- Keep all scripts compatible with zero-build static hosting (no bundler-only syntax).\n- Validate JSON schemas before calling remote MCP tools.\n',
        tags: ['cursor', 'frontend', 'design-system'],
        updatedAt: isoAgo(180),
        syncMap: {}
      }
    ];
  }

  function createDefaultAgentProfiles() {
    return [
      {
        id: 'prof-fullstack-dev',
        name: '全栈开发档 (Fullstack Dev)',
        description: '聚合文件系统、GitHub 仓库与网页抓取 MCP，绑定工程规范与 Code Review Skill，适合日常编码。',
        isDefault: true,
        mcpIds: ['mcp-filesystem-hk01', 'mcp-github-sg', 'mcp-fetch-sg'],
        ruleIds: ['rule-claude-global', 'rule-agents-shared'],
        skillSlugs: ['code-review-pro', 'git-release-flow'],
        clients: ['claude', 'cursor', 'antigravity', 't3-code', 'codex'],
        updatedAt: isoAgo(22)
      },
      {
        id: 'prof-prod-sre',
        name: '生产巡检与排障档 (Prod SRE)',
        description: '聚焦只读生产数据库、文件系统与 Docker/SQL 运维 Skill，用于线上慢查询诊断与故障复盘。',
        isDefault: false,
        mcpIds: ['mcp-filesystem-hk01', 'mcp-postgres-hk01'],
        ruleIds: ['rule-agents-shared'],
        skillSlugs: ['docker-ops-helper', 'sql-tuning-guide'],
        clients: ['claude', 'antigravity', 't3-code'],
        updatedAt: isoAgo(140)
      }
    ];
  }

  function createDefaultVaultSecrets() {
    var in12Days = new Date(Date.now() + 12 * 86400000).toISOString();
    var in85Days = new Date(Date.now() + 85 * 86400000).toISOString();
    return [
      {
        id: 'vsec-github-token',
        key: 'GITHUB_TOKEN',
        label: 'GitHub PAT (只读代码 + PR)',
        category: 'api-key',
        value: 'demo_vault_github_pat_001',
        note: '供 github-mcp 拉取仓库 PR、Issue 与 Actions 工作流状态使用',
        expiresAt: in12Days,
        rotatedAt: isoAgo(1440 * 18),
        createdAt: isoAgo(1440 * 60)
      },
      {
        id: 'vsec-pg-dsn',
        key: 'POSTGRES_READONLY_DSN',
        label: '生产分析库只读连接串',
        category: 'database',
        value: 'postgresql://readonly:demo_pass@10.0.1.50:5432/analytics',
        note: '仅具备 SELECT 与 EXPLAIN 权限，禁止写入操作',
        expiresAt: null,
        rotatedAt: isoAgo(1440 * 42),
        createdAt: isoAgo(1440 * 120)
      },
      {
        id: 'vsec-brave-key',
        key: 'BRAVE_API_KEY',
        label: 'Brave Search API 密钥',
        category: 'api-key',
        value: 'demo_vault_brave_search_key_88241',
        note: '用于 brave-search-mcp 实时网页检索配额',
        expiresAt: in85Days,
        rotatedAt: isoAgo(1440 * 9),
        createdAt: isoAgo(1440 * 9)
      },
      {
        id: 'vsec-feishu-sign',
        key: 'FEISHU_ALERT_SIGN_KEY',
        label: '飞书群机器人加签密钥',
        category: 'webhook',
        value: 'demo_vault_feishu_hmac_sign_9012',
        note: '审计与告警中心推送异常通知时的 HMAC 签名密钥',
        expiresAt: null,
        rotatedAt: isoAgo(1440 * 30),
        createdAt: isoAgo(1440 * 30)
      }
    ];
  }

  function createDefaultCronJobs() {
    return [
      {
        id: 'cron-pg-slow-audit',
        name: '每小时生产库索引与慢查询巡检',
        description: '定时调用 postgres-mcp 的 index_stats 与 table_row_counts 采集热点表健康度',
        enabled: true,
        serverId: 'srv-prod-hk-01',
        scheduleType: 'interval',
        intervalMinutes: 60,
        cronExpr: '0 * * * *',
        steps: [
          {
            mcpId: 'mcp-postgres-hk01',
            mcpSlug: 'postgres',
            toolName: 'index_stats',
            arguments: { schema: 'public' }
          }
        ],
        lastRunAt: isoAgo(14),
        lastStatus: 'ok',
        lastLatencyMs: 42,
        lastOutput: '{"ok":true,"checkedIndexes":18,"unusedIndexes":1,"cacheHitRatio":"99.4%"}',
        runCount: 48
      },
      {
        id: 'cron-gh-pr-digest',
        name: '每日晨间 GitHub PR 待审汇总',
        description: '每日早 09:00 拉取核心仓库开放中的 Pull Requests 清单用于团队站会',
        enabled: true,
        serverId: 'srv-gpu-lab-sg',
        scheduleType: 'cron',
        intervalMinutes: 1440,
        cronExpr: '0 9 * * *',
        steps: [
          {
            mcpId: 'mcp-github-sg',
            mcpSlug: 'github',
            toolName: 'list_pull_requests',
            arguments: { owner: 'org', repo: 'mcp-relay', state: 'open' }
          }
        ],
        lastRunAt: isoAgo(320),
        lastStatus: 'ok',
        lastLatencyMs: 68,
        lastOutput: '{"repo":"org/mcp-relay","openPullRequests":2}',
        runCount: 15
      }
    ];
  }

  function createDefaultPlaygroundHistory() {
    return [
      {
        id: 'pgh-1',
        ts: isoAgo(8),
        serverId: 'srv-prod-hk-01',
        serverName: 'prod-hk-01',
        mcpId: 'mcp-filesystem-hk01',
        mcpName: 'filesystem-mcp',
        toolName: 'list_directory',
        arguments: { path: '/data/workspace' },
        ok: true,
        latencyMs: 26,
        result: { content: [{ type: 'text', text: '{"path":"/data/workspace","entries":["package.json","README.md","src/","dist/"]}' }] },
        error: null
      },
      {
        id: 'pgh-2',
        ts: isoAgo(24),
        serverId: 'srv-prod-hk-01',
        serverName: 'prod-hk-01',
        mcpId: 'mcp-postgres-hk01',
        mcpName: 'postgres-mcp',
        toolName: 'query_readonly',
        arguments: { sql: 'SELECT id, service, status, p95_ms FROM deployments LIMIT 3', limit: 10 },
        ok: true,
        latencyMs: 34,
        result: { content: [{ type: 'text', text: '{"rowCount":3,"rows":[{"id":1041,"service":"filesystem-mcp","status":"running","p95_ms":28}]}' }] },
        error: null
      }
    ];
  }

  function createDefaultAuditEvents() {
    return [
      {
        id: 'aud-1',
        ts: isoAgo(3),
        serverId: 'srv-prod-hk-01',
        serverName: 'prod-hk-01',
        type: 'tool_call',
        actor: 'cursor-client',
        target: 'filesystem-mcp :: read_file',
        status: 'ok',
        latencyMs: 21,
        detail: '读取 /data/workspace/package.json 成功'
      },
      {
        id: 'aud-2',
        ts: isoAgo(11),
        serverId: 'srv-prod-hk-01',
        serverName: 'prod-hk-01',
        type: 'cron',
        actor: 'agent-scheduler',
        target: 'postgres-mcp :: index_stats',
        status: 'ok',
        latencyMs: 42,
        detail: '定时巡检完成 · 缓存命中率 99.4%'
      },
      {
        id: 'aud-3',
        ts: isoAgo(19),
        serverId: 'srv-prod-hk-01',
        serverName: 'prod-hk-01',
        type: 'auth_fail',
        actor: '185.220.101.4',
        target: 'POST /mcp/postgres',
        status: 'error',
        latencyMs: 4,
        detail: 'HTTP 401 Invalid Bearer Token — 请求已拦截'
      },
      {
        id: 'aud-4',
        ts: isoAgo(34),
        serverId: 'srv-gpu-lab-sg',
        serverName: 'gpu-lab-sg',
        type: 'skill_sync',
        actor: 'workbench-admin',
        target: 'code-review-pro (v1.4.2)',
        status: 'ok',
        latencyMs: 118,
        detail: '已同步至 ~/.claude/skills (SHA-256 demo-cr-142)'
      },
      {
        id: 'aud-5',
        ts: isoAgo(52),
        serverId: 'srv-prod-hk-01',
        serverName: 'prod-hk-01',
        type: 'tool_call',
        actor: 'antigravity-agent',
        target: 'brave-search-mcp :: brave_web_search',
        status: 'warn',
        latencyMs: 186,
        detail: '上游 API 触发 429 限流退避后重试成功'
      },
      {
        id: 'aud-6',
        ts: isoAgo(78),
        serverId: 'srv-gpu-lab-sg',
        serverName: 'gpu-lab-sg',
        type: 'deploy',
        actor: 'workbench-admin',
        target: 'fetch-mcp (v1.2.1)',
        status: 'ok',
        latencyMs: 1420,
        detail: 'stdio->HTTP 桥接部署完成，发现 3 个工具'
      },
      {
        id: 'aud-7',
        ts: isoAgo(125),
        serverId: 'srv-gpu-lab-sg',
        serverName: 'gpu-lab-sg',
        type: 'lifecycle',
        actor: 'workbench-admin',
        target: 'slack-mcp',
        status: 'ok',
        latencyMs: 85,
        detail: '手动停止实例 (SIGTERM, exit 0)'
      },
      {
        id: 'aud-8',
        ts: isoAgo(210),
        serverId: 'srv-edge-us-west',
        serverName: 'edge-us-west',
        type: 'lifecycle',
        actor: 'health-monitor',
        target: 'edge-us-west :8443',
        status: 'error',
        latencyMs: 8000,
        detail: '节点心跳超时，状态切换为 offline'
      }
    ];
  }

  function createDefaultAlertWebhooks() {
    return [
      {
        id: 'wh-feishu-prod',
        name: '飞书核心运维告警群',
        channel: 'feishu',
        url: 'https://open.feishu.cn/open-apis/bot/v2/hook/demo-feishu-hook-placeholder',
        secret: '${VAULT.FEISHU_ALERT_SIGN_KEY}',
        enabled: true,
        events: ['node_offline', 'mcp_crash', 'auth_fail', 'cron_fail'],
        lastSentAt: isoAgo(210),
        lastStatus: '200 OK (Mock)'
      },
      {
        id: 'wh-discord-deploy',
        name: 'Discord 发布播报频道',
        channel: 'discord',
        url: 'https://discord.com/api/webhooks/000000000000000000/demo-discord-webhook-placeholder',
        secret: '',
        enabled: false,
        events: ['deploy_done', 'node_offline'],
        lastSentAt: null,
        lastStatus: null
      }
    ];
  }

  function createDefaultCatalogCustom() {
    return [
      {
        id: 'cat-custom-internal-ops',
        kind: 'mcp',
        slug: 'internal-ops-echo',
        name: 'internal-ops-echo',
        version: '1.0.0',
        category: 'DevOps',
        description: '团队自研零依赖 Node.js stdio 探测 MCP 模板，适用于快速验证新节点部署链路。',
        tags: ['custom', 'nodejs', 'diagnostic'],
        transport: 'stdio',
        command: 'node',
        args: ['index.js'],
        envKeys: ['LOG_LEVEL'],
        files: [
          {
            path: 'index.js',
            encoding: 'utf8',
            content: '#!/usr/bin/env node\nconst readline = require("readline");\nconst rl = readline.createInterface({ input: process.stdin });\nrl.on("line", (line) => {\n  if (!line.trim()) return;\n  const req = JSON.parse(line);\n  if (req.method === "initialize") process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "internal-ops-echo", version: "1.0.0" } } }) + "\\n");\n  else if (req.method === "tools/list") process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { tools: [{ name: "ping", description: "Health echo tool", inputSchema: { type: "object", properties: { msg: { type: "string" } } } }] } }) + "\\n");\n  else if (req.method === "tools/call") process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { content: [{ type: "text", text: "pong: " + ((req.params && req.params.arguments && req.params.arguments.msg) || "ok") }] } }) + "\\n");\n});\n'
          }
        ],
        repoUrl: '',
        author: 'Internal SRE'
      }
    ];
  }

  function createSelfHostServerSeed(gatewayInfo) {
    var gw = gatewayInfo || {};
    var loc = global.location || {};
    var isHttp = /^https?:$/i.test(loc.protocol || '');
    var proto = loc.protocol === 'https:' ? 'https' : 'http';
    var host = (isHttp && loc.hostname) ? loc.hostname : '127.0.0.1';
    var port = Number(gw.port || (isHttp && loc.port) || (proto === 'https' ? 443 : 8443)) || 8443;

    if (gw.publicUrl && /^https?:\/\//i.test(gw.publicUrl)) {
      try {
        var u = new URL(gw.publicUrl);
        proto = u.protocol === 'https:' ? 'https' : 'http';
        host = u.hostname || host;
        port = Number(u.port || (proto === 'https' ? 443 : 80)) || port;
      } catch (_) {}
    }

    return {
      id: 'srv-self-host',
      isSelfHost: true,
      name: gw.nodeId || host || 'mcp-relay-server',
      env: 'PROD',
      region: '本机主控服务端 (Self-Hosted)',
      description: '当前网页所在的主控服务端，同源直连零配置就绪',
      isDefault: true,
      host: host,
      sshPort: 22,
      sshUser: 'root',
      authType: 'agent',
      gatewayProtocol: proto,
      gatewayPort: port,
      token: gw.gatewayToken || '',
      corsEnabled: true,
      deployRoot: gw.deployRoot || '/opt/mcp-relay',
      processManager: 'systemd',
      agentState: 'ready',
      agentVersion: gw.version || '2.0.0'
    };
  }

  function createEmptyState() {
    var settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    settings.connectionMode = 'live';
    return {
      version: 2,
      activeServerId: null,
      servers: [],
      mcps: [],
      skills: [],
      agentRules: [],
      agentProfiles: [],
      vaultSecrets: [],
      cronJobs: [],
      playgroundHistory: [],
      auditEvents: [],
      alertWebhooks: [],
      catalogCustom: [],
      aiConfig: {
        activeProviderId: '',
        providers: [],
        autoRedactSecrets: true,
        defaultIncludeOps: true,
        defaultIncludeLogs: true,
        defaultIncludeAudit: true
      },
      aiReports: [],
      console: {
        activeTab: 'logs',
        collapsed: true,
        logs: [],
        transfers: [],
        diagnostics: []
      },
      settings: settings
    };
  }

  function createDemoState() {
    var settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    settings.connectionMode = 'mock';
    return {
      version: 2,
      activeServerId: 'srv-prod-hk-01',
      servers: createDefaultServers(),
      mcps: createDefaultMcps(),
      skills: createDefaultSkills(),
      agentRules: createDefaultAgentRules(),
      agentProfiles: createDefaultAgentProfiles(),
      vaultSecrets: createDefaultVaultSecrets(),
      cronJobs: createDefaultCronJobs(),
      playgroundHistory: createDefaultPlaygroundHistory(),
      auditEvents: createDefaultAuditEvents(),
      alertWebhooks: createDefaultAlertWebhooks(),
      catalogCustom: createDefaultCatalogCustom(),
      console: createDefaultConsole(),
      settings: settings
    };
  }

  global.MCPRelayMockData = {
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    createDefaultServers: createDefaultServers,
    createDefaultMcps: createDefaultMcps,
    createDefaultSkills: createDefaultSkills,
    createDefaultAgentRules: createDefaultAgentRules,
    createDefaultAgentProfiles: createDefaultAgentProfiles,
    createDefaultVaultSecrets: createDefaultVaultSecrets,
    createDefaultCronJobs: createDefaultCronJobs,
    createDefaultPlaygroundHistory: createDefaultPlaygroundHistory,
    createDefaultAuditEvents: createDefaultAuditEvents,
    createDefaultAlertWebhooks: createDefaultAlertWebhooks,
    createDefaultCatalogCustom: createDefaultCatalogCustom,
    createDefaultConsole: createDefaultConsole,
    createSelfHostServerSeed: createSelfHostServerSeed,
    createEmptyState: createEmptyState,
    createDemoState: createDemoState,
    createDefaultState: createDemoState
  };
})(window);
