# MCP Relay Suite v2.0 — 服务端优先架构套件 (Server-First MCP Workbench & Bootstrapper)

**MCP Relay Suite** 采用全新的 **Server-First（服务端优先）双体架构**：将本地单文件 **Windows `.exe` 一键引导部署器**与远端 **24×7 常驻同源 Web 工作台 + 统一 MCP 网关守护进程**合二为一，彻底终结静态网页跨域（CORS）、HTTPS/HTTP 混合内容拦截（Mixed-Content）、换电脑丢失 `localStorage` 配置以及国内服务器无法直连 GitHub 的痛点。

---

## 一、为什么采用 Server-First 架构？

在传统的“静态前端（如 GitHub Pages）+ 远端 API”分离模式中，浏览器安全策略会阻止 HTTPS 页面连接自建 HTTP/自签名 IP 节点，且配置仅保存在单个浏览器的 `localStorage` 中。**MCP Relay Suite v2.0** 将职责彻底重构为两部分：

```text
┌─────────────────────────────────────────┐         SSH 原生直连推送内嵌资产         ┌──────────────────────────────────────────────────────────┐
│  本地 Windows 单文件引导器               │  ───────────────────────────────────▶  │  远端 Linux 服务器 (/opt/mcp-relay + systemd 24/7 常驻)  │
│  mcp-relay-deployer.exe (Node 24 SEA)   │    1. 连通性与系统环境预检               │  • 同源 Web 控制台 :  http://<ip>:8443/ 或 https://域名/ │
│  • 100% 内嵌 server/ 与 web/ 完整源码   │    2. 离线免 GitHub 推送服务端与前端     │  • 管理与持久化 API:  /api/* (PBKDF2 鉴权 + 状态落盘)    │
│  • 支持密码 / 私钥 / ~/.ssh/config 导入 │    3. 自动注册 systemd + 可选 HTTPS 反代 │  • 统一 MCP 网关   :  /mcp/:slug (Bearer Token 鉴权)     │
└─────────────────────────────────────────┘                                          └──────────────────────────────────────────────────────────┘
```

### 1. 本地 `.exe` 的唯一定位：一键 SSH 引导部署与节点纳管器
- **零外部依赖 & 离线内嵌交付**：基于 Node.js 24 Single Executable Applications (`node:sea`) 编译，`server/` 与 `web/` 的全部源码 100% 内嵌于单个 `.exe` 二进制中。**目标 Linux VPS 无需访问 GitHub** 即可完成全量部署，天然适配中国大陆云服务器与内网隔离环境。
- **全能 SSH 认证与预检**：支持 **SSH 密码**、**PEM/OpenSSH 私钥** 以及一键解析导入本机 **`~/.ssh/config`** 主机配置；部署前自动执行连通性探测、操作系统/架构识别、Node 运行时检查与端口可用性预检。
- **可选域名与自动 HTTPS**：支持直接通过 `http://<IP>:<Port>/` 暴露，也可一键配置域名及 **Nginx / Caddy** 反向代理与自动 TLS/HTTPS 证书。

### 2. 部署产出物：您的专属 24×7 自托管同源 Web 工作台 URL
当 `mcp-relay-deployer.exe` 执行完一键部署后，会直接输出一个运行在您服务器上的 **Web Workbench URL**（例如 `http://203.0.113.10:8443/` 或 `https://mcp.example.com/`）：
- **同源零配置直连（Same-Origin）**：Web UI（`/`）、管理接口（`/api/*`）与统一 MCP 转发网关（`/mcp/:slug`）运行在**完全相同的协议、域名与端口**下，彻底告别浏览器跨域与 Mixed-Content 报错。
- **真实服务端持久化**：所有工作台状态实时持久化在服务器 `<deployRoot>/workbench-state.json`，管理员账号通过 PBKDF2-SHA256（120,000 次迭代 + 随机盐）加密保存在 `<deployRoot>/admin-auth.json`。无论在办公室、家里还是多台设备登录同一网址，数据与运行态 100% 实时同步。
- **内置本机主控节点（`srv-self-host`）**：首次打开即自动就绪，无需手动复制粘贴 Gateway Token，即可直接部署 MCP 服务并导出主流 AI 客户端所需的 `mcp.json`。

---

## 二、自托管 Web 工作台 10 大核心功能模块

部署完成后，访问服务器输出的 Web URL 即可使用完整同源持久化的 10 大模块：

| 序号 | 模块名称 | 核心能力说明 |
| :---: | :--- | :--- |
| 1 | **MCP 部署与统一网关** *(MCP Deploy & Gateway)* | 一键安装/启停 NPX、UVX、Docker 或自定义进程型 MCP 服务，统一收敛为标准 `/mcp/:slug` 远程网关端点。 |
| 2 | **Skill 技能同步** *(Skill Sync)* | 集中编排、版本化托管并跨节点/跨客户端同步 Agent Skills 指令集与提示词资产。 |
| 3 | **服务器节点配置** *(Server Nodes)* | 默认预置本机自托管主控节点（`srv-self-host`），同时支持通过服务端 `/api/ssh/test` 与 `/api/bootstrap` 扩展纳管多台从属节点。 |
| 4 | **Agent 客户端配置中心** *(Agent Configs)* | 自动读取服务端真实 `gatewayToken` 与公网地址，一键生成 Claude Desktop、Cursor、Windsurf、VS Code、Cline 等标准 `mcp.json` 配置。 |
| 5 | **密钥保险箱与自动轮换** *(Secret Vault & Rotation)* | 集中加密托管第三方 API Key 与环境变量，支持密钥热更新、定期轮换及零明文泄露注入。 |
| 6 | **在线调试台与定时任务** *(Playground & Cron)* | 在线实时调用 MCP Tools / Resources / Prompts 验证响应报文，并支持配置服务端 Cron 周期巡检与自动化触发。 |
| 7 | **节点运维监控** *(Node Ops)* | 实时查看 `systemd` (`mcp-relay.service`) 守护状态、CPU/内存占用、子进程健康度、在线重启与标准输出日志流。 |
| 8 | **安全审计与告警** *(Audit & Alerts)* | 完整记录登录鉴权、配置变更、网关调用轨迹与异常事件，支持 Webhook 告警通知推送。 |
| 9 | **预置服务目录** *(Provisioning Catalog)* | 内置常用高质量官方与社区 MCP Server 模板库，点选参数即可秒级实例化上线。 |
| 10 | **系统与安全设置** *(Settings)* | 在线修改管理员密码、轮换网关 Bearer Token、管理公网访问 URL 以及一键备份/恢复服务端全量状态快照。 |

---

## 三、快速开始（Quick Start）

### 方式 A：直接下载单文件 `.exe` 部署（推荐）

1. **下载发布包**  
   前往 GitHub Releases 页面下载最新的 **`mcp-relay-deployer-win-x64.exe`**（可通过同目录下的 `SHA256SUMS.txt` 校验文件完整性）。
2. **启动引导器并测试 SSH**  
   双击运行 `mcp-relay-deployer-win-x64.exe`，程序会自动在本地唤起可视化部署向导界面：
   - 输入目标 Linux 服务器 IP、SSH 端口与用户名（或点击从本机 `~/.ssh/config` 导入）；
   - 选择 **密码认证** 或 **SSH 私钥认证**；
   - 点击 **「测试 SSH 连通性与环境预检」**，确认目标机器权限与网络状态正常。
3. **一键部署上线**  
   设置监听端口（默认 `8443`）、初始管理员账号密码（以及可选的域名 + Caddy/Nginx HTTPS 选项），点击 **「一键部署 MCP Relay 服务端」**。引导器将把内嵌的 `server/` 与 `web/` 推送至 `/opt/mcp-relay` 并启动 `mcp-relay.service`。
4. **打开专属 Web 工作台 URL**  
   部署完成后，直接点击界面输出的 **`http://<服务器IP>:8443/`**（或 **`https://<您的域名>/`**），使用管理员账号登录即可开始 24×7 云端管理！

> **命令行辅助参数**：
> ```powershell
> .\mcp-relay-deployer-win-x64.exe --version     # 查看引导器版本信息
> .\mcp-relay-deployer-win-x64.exe --self-test   # 校验内嵌服务端/前端资产清单与自检状态
> ```

---

### 方式 B：从源码编译单文件 `.exe`

本项目使用纯 Node.js 24 原生 SEA 打包管线，内置纯 JS 实现的 Windows PE Authenticode 签名剥离器（**无需安装庞大的 Windows SDK 或 `signtool.exe`**）。

#### 环境要求
- **Node.js `>= 22.0.0`**（推荐使用 **Node.js 24 LTS/Current**，64 位 Windows）

#### 编译步骤

```powershell
# 1. 安装构建期依赖（仅包含 postject 用于注入 SEA 资源段）
npm install

# 2. （可选）仅打包并校验 server/ 与 web/ 内嵌资产包 -> dist/payload.json
npm run build:payload

# 3. 编译并生成独立单文件可执行程序 -> release/mcp-relay-deployer.exe
npm run build:exe
```

编译脚本 `scripts/build-exe.mjs` 会依次自动完成：
1. 递归扫描 `server/` 与 `web/` 全部文件，计算每项 SHA-256 与总摘要并生成 `dist/payload.json`；
2. 生成 `dist/sea-config.json` 并调用 `node --experimental-sea-config` 产出 `dist/sea-prep.blob`；
3. 复制当前 `node.exe` 至 `release/mcp-relay-deployer.exe`，通过纯 Buffer 操作清除原 PE Optional Header 中的 `IMAGE_DIRECTORY_ENTRY_SECURITY` 签名目录与尾部证书块；
4. 调用 `postject` 注入 `NODE_SEA_BLOB` 并翻转 SEA 哨兵熔丝（Sentinel Fuse）；
5. 自动执行 `release/mcp-relay-deployer.exe --version` 验证产物可干净启动并输出体积与 SHA-256 校验值。

#### 本地开发调试

```powershell
# 本地直接运行引导器（开发态）
npm run deployer

# 本地直接运行 MCP Relay 服务端 + 同源 Web 工作台（开发态）
npm run server
```

---

## 四、仓库目录结构

```text
mcp-relay-suite/
├── deployer/                  # 本地单文件引导器源码（CJS 入口 + 本地向导 UI）
│   ├── deployer.cjs
│   └── ui.html
├── server/                    # 远端常驻守护进程（同源静态托管 + /api/* + /mcp/:slug 网关）
│   ├── package.json
│   └── server.mjs
├── web/                       # 同源服务端持久化 Web 工作台前端（10 大功能模块）
│   ├── index.html
│   ├── styles/
│   ├── core/
│   └── pages/
├── scripts/
│   └── build-exe.mjs          # 纯 ESM Node 24 SEA 单文件打包器（含纯 JS PE 签名剥离）
├── .github/workflows/
│   └── release.yml            # GitHub Actions 自动化编译、自检与 Release 发布流水线
├── SUITE_ARCHITECTURE.md      # 架构契约与接口规范说明
└── package.json
```
