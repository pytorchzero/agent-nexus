<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-banner.svg" />
  <img alt="AgentNexus（智枢台） v2.0" src="docs/assets/hero-banner-light.svg" width="100%" />
</picture>

<br />

[![Release](https://img.shields.io/badge/Release-v2.0.0-0891B2?style=flat-square&logo=github)](https://github.com/pytorchzero/agent-nexus/releases)
[![Architecture](https://img.shields.io/badge/Architecture-Server--First-059669?style=flat-square)](#架构设计)
[![Runtime](https://img.shields.io/badge/Runtime_Deps-Zero_(0_npm)-0284C7?style=flat-square)](#从源码编译单文件-exe)
[![Bootstrapper](https://img.shields.io/badge/Bootstrapper-Windows_x64_.EXE_(Node_24_SEA)-7C3AED?style=flat-square)](#30-秒快速上手)
[![MCP Protocol](https://img.shields.io/badge/MCP_Protocol-2025--03--26_stdio%2FHTTP%2FSSE-0D9488?style=flat-square)](#三大无限制传包通道)
[![Default Theme](https://img.shields.io/badge/UI_Theme-Daylight_White_%2B_3_Dark_Themes-475569?style=flat-square)](#界面预览)

<p align="center">
  <b>一次本地 SSH 引导部署，将任意 Linux 服务器转化为 24×7 常驻的同源 Web 工作台、统一 MCP 网关与多机 Skill 同步中枢。</b>
</p>

<p align="center">
  <a href="#为什么选择-server-first-架构">核心痛点对比</a> ·
  <a href="#架构设计">架构设计</a> ·
  <a href="#界面预览">界面预览</a> ·
  <a href="#30-秒快速上手">30 秒快速上手</a> ·
  <a href="#三大无限制传包通道">SSH 大包直传</a> ·
  <a href="#十大工作台模块">10 大功能模块</a> ·
  <a href="#服务端目录拓扑">服务端目录规范</a> ·
  <a href="#从源码编译单文件-exe">源码构建</a>
</p>

</div>

---

## 为什么选择 Server-First 架构？

传统的「纯静态网页（如 GitHub Pages）+ 远端节点」分离方案在真实工程落地时会频繁撞上浏览器沙箱与网络限制。**AgentNexus（智枢台） v2.0** 采用 **「本地单文件 `.exe` 引导器 + 远端同源托管 Web 工作台」** 双体架构，从根源上消除所有摩擦：

| 核心痛点 | 传统静态前端 + 远端 API 模式 | AgentNexus（智枢台） v2.0（Server-First 双体架构） |
| :--- | :--- | :--- |
| **浏览器混合内容与跨域** | `https://` 静态页直连自建 `http://IP:端口` 会被浏览器直接拦截（Mixed-Content / CORS） | **100% 同源托管（Same-Origin）**：Web 控制台（`/`）、管理 API（`/api/*`）与 MCP 网关（`/mcp/:slug`）共享同一端口与协议，零跨域报错 |
| **多电脑数据同步** | 配置散落在单机浏览器 `localStorage`，换电脑或清缓存即丢失 | **服务端原生实时持久化**：全量资产自动落盘至服务器 `workbench-state.json`（上限 `100MB`），任意电脑登录同一网址即刻同步 |
| **国内/内网服务器装机** | 远端脚本依赖 `git clone` 或拉取 GitHub Release，国内机房极易超时失败 | **100% 离线单包直传**：`server/` 与 `web/` 完整内嵌于单个 `.exe` 中，通过原生 SSH/SCP 一步推送到服务器，目标机无需访问 GitHub |
| **超大离线 MCP 包上传** | 浏览器 Base64 JSON 编码在 `>50MB` 时内存暴涨甚至崩溃 | **本机 SSH/SCP 原生直传通道 + 10GB 二进制流式直传**：零 Base64 膨胀，自动解包双层 `.tar.gz` 并自动识别 `deploy.sh` 安装脚本 |
| **界面视觉体验** | 单一黑底或简陋表单 | **默认清爽白色（Daylight Light）外观**，内置 `Obsidian` / `Carbon` / `Plum` 3 套专业暗黑主题一键热切换 |

---

## 架构设计

<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/architecture-flow.svg" />
  <img alt="AgentNexus（智枢台） Architecture Flow" src="docs/assets/architecture-flow-light.svg" width="100%" />
</picture>
</div>

1. **本地引导器 `agent-nexus-deployer.exe`（仅首次装机 / 升级 / SSH 传大包时使用）**
   - 基于 **Node.js 24 Single Executable Applications (`node:sea`)** 打包，零外部运行时依赖。
   - 支持一键导入本机 **`~/.ssh/config`** 免密主机、PEM 私钥与 SSH 密码；自动检测远端系统资源、端口占用（`ss -tlnp`）并在缺失时自动安装官方 Node.js 22 LTS。
2. **远端主控服务端 `AgentNexus（智枢台） Server`（`systemd` 24×7 守护常驻）**
   - 部署完成后直接输出专属 **线上 Web 工作台网址**（如 `http://<IP或域名>:8443/` 或 `https://<域名>/`）。
   - 自动预置并锁定本机主控节点（`srv-self-host`），管理员密码经 **PBKDF2-SHA256（120,000 次迭代 + 随机盐）** 哈希存储于 `admin-auth.json`（`0600` 权限）。
   - 将任意本地 `stdio` 型 MCP 进程自动桥接为远程可调用的 **Streamable HTTP** 与 **SSE** 双协议网关端点（`/mcp/:slug`）。

---

## 界面预览

> 默认采用清爽护眼的 **Daylight 白色浅色主题**，右上角或「设置 → 外观」可随时切换至深邃暗黑主题。

### 1. 本地单文件引导部署器（`agent-nexus-deployer.exe`）

<div align="center">
  <img alt="AgentNexus（智枢台） Deployer EXE (Daylight White Default)" src="previews/deployer-exe-light.png" width="100%" />
</div>

### 2. 服务端自托管同源 Web 工作台（10 大模块一体集成）

<table>
  <tr>
    <td width="50%" valign="top">
      <h4 align="center">MCP 运行态监控与统一网关遥测</h4>
      <img alt="Web Workbench MCP Hub Light" src="previews/workbench-hub-light.png" width="100%" />
    </td>
    <td width="50%" valign="top">
      <h4 align="center">本机 SSH 通道 &amp; 10GB 流式部署流水线</h4>
      <img alt="Web Workbench SSH & Stream Upload Light" src="previews/workbench-deploy-light.png" width="100%" />
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4 align="center">多机 Skill 技能资产库与矩阵同步</h4>
      <img alt="Web Workbench Skills Sync Light" src="previews/workbench-skills-light.png" width="100%" />
    </td>
    <td width="50%" valign="top">
      <h4 align="center">一键切换 Obsidian 深邃暗黑主题</h4>
      <img alt="Web Workbench Dark Theme" src="previews/workbench-hub-dark.png" width="100%" />
    </td>
  </tr>
</table>

---

## 30 秒快速上手

### 第一步：下载并运行 `agent-nexus-deployer.exe`
前往 [**GitHub Releases**](https://github.com/pytorchzero/agent-nexus/releases) 下载最新的 `agent-nexus-deployer-win-x64.exe`，双击启动后会自动在浏览器打开本地安全引导向导（`127.0.0.1:17880`）。

### 第二步：连接 Linux 服务器并预检
1. 点击左侧 **「从本机 `~/.ssh/config` 导入」** 选择已有服务器，或手动填写服务器 IP、SSH 端口与密码/私钥；
2. 设置 **网页与 MCP 网关端口**（默认 `8443`）以及 **网页端管理员账号密码**；
3. 点击 **「1. 测试 SSH 与端口环境」**，确认 SSH 鉴权、磁盘内存与目标端口状态全部通过。

> [!TIP]
> **域名与反向代理模式怎么选？**
> - **国内云服务器 + 未备案域名 / 纯 IP**：展开「可选域名与 HTTPS 反向代理」，模式选第 1 个 **「IP/域名 + 端口直连」**（若用 Cloudflare 解析，请将小云朵设为灰色的 `DNS only`），通过 `http://域名:8443/` 直连即可避开国内机房对 `80/443` 未备案域名的阻断。
> - **海外 VPS 或国内已备案域名（已有宝塔 / Nginx）**：选 **「Nginx 反向代理」**，自动写入虚拟主机并与现有网站和平共存。
> - **全新海外纯净裸机（未装 Nginx）**：选 **「Caddy 自动 HTTPS」**，全自动签发并续期 Let's Encrypt `:443` 证书。

### 第三步：一键部署并打开线上网页工作台
点击 **「2. 一键部署到服务端并生成网页」**，约 5~10 秒即可完成 6 阶段自动化装机。点击结果卡片上的 **「立即打开线上网页工作台 ↗」** 登录即可开始日常管理（后续无需再打开 `.exe`，且随时重跑部署均为**无损增量升级**，绝不覆盖已有数据）。

---

## 三大无限制传包通道

针对从几十 KB 的轻量脚本到 **数百 MB ~ 数 GB 的重型离线工具包**（如自带 JDK / Python 虚拟环境 / EDA 语言服务器的 `.tar.gz` 或 `.zip` 归档包），工作台「MCP 部署与状态」内置了三条无瓶颈传输链路：

| 通道模式 | 使用方式 | 体积上限与底层机制 |
| :--- | :--- | :--- |
| **⚡ 1. 走本机 SSH 通道直传**<br>*(推荐超大离线包)* | 本机保持 `agent-nexus-deployer.exe` 开启，在网页部署页点击 **「走 SSH 通道直传」** | **无体积上限** · 直接唤起 Windows 原生文件对话框读取磁盘路径（**0 浏览器内存占用**），通过本机原生 OpenSSH `scp` 加密直传至服务端 `/opt/mcp-relay/uploads/` 并实时回传 `MB/s` 进度 |
| **🌊 2. 网页二进制流式直传** | 直接拖拽或点击 **「选择文件/大包」** 选中 `.tar.gz` / `.tgz` / `.zip` / `.tar` | **最高 `10 GB`** · 采用原始二进制流（`Content-Type: application/octet-stream` -> `fs.createWriteStream`）直写服务端磁盘，彻底告别传统 Base64 JSON 的 `48MB` 限制与内存膨胀 |
| **📂 3. 服务端路径原地挂载** | 点击 **「服务端路径」**，点选 `/opt/mcp-relay/uploads/` 中已传文件或输入任意服务端路径 | **零网络重传** · 直接原地解包；自动剥离单层嵌套顶层目录，并自动识别执行 `deploy.sh`、`package.json` 或 Python 入口 |

---

## 十二大工作台模块

<table>
  <tr>
    <td width="50%" valign="top">
      <b>1. 🚀 MCP 部署与状态 &amp; 超级聚合网关 (MCP Hub)</b><br/>
      <sub>支持源码目录、超大归档包、标准 <code>mcp.json</code> 与 <code>npx / uvx / git</code> 一键托管；内置 <code>/mcp/all</code> 统一聚合超级网关（1 个 URL 聚合全部运行中工具）、5s 自动刷新调用指标以及<b>全量压缩包流式导出与跨服务器一键重部署</b>。</sub>
    </td>
    <td width="50%" valign="top">
      <b>2. 🧩 Skill 技能多机同步 (Skill Sync)</b><br/>
      <sub>自动过滤 <code>node_modules/.git</code> 导入本地 Skills，一键分发至多台机器的 <code>~/.claude/skills</code>、<code>~/.codex/skills</code>、<code>~/.agents/skills</code> 等目录。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <b>3. 🖥️ 多服务器节点配置 (Server Nodes)</b><br/>
      <sub>内置本机自托管主控节点（<code>srv-self-host</code>），并支持由主控服务端代发原生 SSH 探针与一键扩展多台从属 Linux 节点。</sub>
    </td>
    <td width="50%" valign="top">
      <b>4. ⚙️ AI Agent 配置中心 (Agent Configs)</b><br/>
      <sub>集中编排 <code>CLAUDE.md</code> / <code>AGENTS.md</code> / <code>.cursorrules</code> 全局规则，一键导出注入真实网关 Token 的客户端 <code>mcp.json</code>。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <b>5. 🔐 密钥保险库与热轮换 (Secret Vault)</b><br/>
      <sub>支持在 MCP 环境变量中使用 <code>${VAULT.API_KEY}</code> 占位引用（不落盘明文），更换密钥后一键对所有关联 MCP 执行热重启。</sub>
    </td>
    <td width="50%" valign="top">
      <b>6. 🧪 在线调试台与定时编排 (Playground &amp; Cron)</b><br/>
      <sub>根据 Tool JSON Schema 自动渲染可视化调用表单并查看原始 JSON-RPC 报文；内置服务端 Cron 周期定时调用调度器。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <b>7. 📊 节点运维中心 (Node Ops)</b><br/>
      <sub>实时采集远端 CPU / 内存 / 磁盘负载、<code>systemd</code> 服务状态、安全白名单配置文件在线编辑与预设运维指令执行。</sub>
    </td>
    <td width="50%" valign="top">
      <b>8. 🛡️ 安全审计与告警 (Observability &amp; Alerts)</b><br/>
      <sub>全链路记录登录鉴权、部署变更与 MCP 工具调用耗时轨迹；支持飞书、钉钉、企业微信、Slack 与自定义 HMAC Webhook 告警。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <b>9. 📦 预置模板市场 (Template Catalog)</b><br/>
      <sub>精选常用官方与社区高质量 MCP Server 及 Skill 模板，点选参数即可秒级实例化部署上线。</sub>
    </td>
    <td width="50%" valign="top">
      <b>10. 🧠 AI 智能诊断 (AI Doctor)</b><br/>
      <sub>内置 DeepSeek、通义千问、SiliconFlow、OpenAI、Gemini、Claude 等 10 大主流模型预设与 <code>${VAULT.*}</code> 密钥绑定；服务端免跨域代理自动采集脱敏运行态快照，一键完成部署排障、内存体检与多轮运维追问。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <b>11. 🔀 Magpie 远程同步与冲突合并 (Magpie Sync)</b><br/>
      <sub>内置标准 RFC 4918 WebDAV 服务（<code>/webdav/</code>，支持各端 <code>magpie webdav</code> 免网盘直连与防覆盖历史回滚）、多机配置与任意自定义文件备份仓库、GitHub 私有库双向镜像及语义级多端冲突可视化决策合并台。</sub>
    </td>
    <td width="50%" valign="top">
      <b>12. 🎨 系统与外观设置 (Settings)</b><br/>
      <sub>清爽白色与 3 套暗黑主题实时切换、自定义强调色与紧凑度、在线修改管理员密码、全量状态 JSON / 整机 <code>.tar.gz</code> 迁移备份与防误删快照恢复。</sub>
    </td>
  </tr>
</table>

---

## 服务端目录拓扑

部署至远端 Linux 服务器（默认 `/opt/mcp-relay`）后，所有配置、运行实例与下发的 AI 技能目录层次清晰隔离：

```text
/opt/mcp-relay/                      # 主控服务与网关根目录（重跑部署器升级代码不会覆盖数据文件）
├── server/                          # 零依赖 Node.js ESM 服务端、WebDAV 与 stdio<->HTTP/SSE 桥接内核
├── web/                             # 同源托管的 Web 工作台前端（12 大模块）
├── server.env                       # 监听端口、Bearer Token、公开 URL 环境变量（0600 权限）
├── admin-auth.json                  # 管理员 PBKDF2-SHA256 (120,000 次迭代) 密码哈希（0600 权限）
├── workbench-state.json             # 网页端中央持久化状态库（节点、Skill 资产库、Vault 密钥等，上限 100MB）
├── registry.json                    # 已托管 MCP 进程注册表、调用指标与工具元数据快照
├── cron-jobs.json                   # 服务端 MCP 定时任务持久化配置
├── magpie-sync/                     # Magpie 内置 WebDAV 目录、防覆盖历史版本与多机合并主库/快照
├── uploads/                         # SSH/SCP 通道或 10GB 二进制流上传的大体积离线归档包暂存区
└── instances/                       # 【所有部署运行的 MCP 独立工作目录】
    ├── <mcp-slug-1>/                # 每个 MCP 独占子目录（源码、依赖、运行日志互不干扰）
    └── <mcp-slug-2>/

~/.claude/skills/<skill-slug>/       # 在「Skill 技能同步」点击推送后，自动展开落盘的标准 AI 技能目录
~/.codex/skills/<skill-slug>/        # 支持同时勾选下发至 Claude Code / Codex / Cursor / Antigravity / .agents
```

---

## 从源码编译单文件 `.exe`

仓库内置纯 JavaScript 实现的 USTAR `.tar.gz` 离线打包器与 Windows PE Authenticode 签名剥离器，**无需安装庞大的 Windows SDK 或 `signtool.exe`**，仅需 Node.js 即可一键编译独立 `.exe`：

```powershell
# 1. 安装构建期依赖（仅开发期使用 postject 注入 Node SEA 资源段，运行时零依赖）
npm install

# 2. 一键打包内嵌 server/ + web/ 并编译生成 release/agent-nexus-deployer.exe
npm run build:exe

# 3. 校验独立二进制内嵌资产完整性
.\release\agent-nexus-deployer.exe --self-test
```

<details>
<summary><b>展开查看：命令行无头部署模式（Headless CLI）与本地开发调试命令</b></summary>

<br />

```powershell
# 无头 CLI 模式：在 CI/CD 或终端一行命令直接完成远端服务器部署
.\release\agent-nexus-deployer.exe --deploy `
  --host 203.0.113.10 `
  --ssh-port 22 `
  --user root `
  --agent `
  --web-port 8443 `
  --admin-user admin `
  --admin-pass "YourStrongPassword#2026" `
  --domain mcp.example.com `
  --proxy-mode direct

# 本地开发态直接启动引导器 GUI (http://127.0.0.1:17880)
npm run deployer

# 本地开发态直接启动服务端 + 同源 Web 工作台 (http://127.0.0.1:8443)
npm run server
```

</details>

<details>
<summary><b>展开查看：源码仓库目录结构</b></summary>

<br />

```text
agent-nexus/
├── deployer/                  # 本地单文件引导器 + SSH 大文件直传桥接服务
│   ├── deployer.cjs           # 零依赖 CJS 核心（兼容 Node 24 SEA、OpenSSH 预检/SCP 通道、6 步装机）
│   └── ui.html                # 本地引导器可视化界面（默认清爽浅色 + 暗黑切换）
├── server/                    # 远端 24×7 常驻主控服务端
│   ├── server.mjs             # 同源 Web 托管 + PBKDF2 鉴权 + 10GB 流式收包 + /mcp/:slug 网关
│   ├── stdio-bridge.mjs       # 多路复用 JSON-RPC 2.0 stdio <-> HTTP/SSE 进程守护桥
│   └── package.json
├── web/                       # 同源服务端持久化 Web 工作台前端
│   ├── index.html
│   ├── styles/tokens.css      # 设计系统变量（Daylight Light 默认 + Obsidian/Carbon/Plum）
│   ├── core/                  # 登录网关、同源状态持久化、API 适配器、工作台框架
│   └── pages/                 # 10 大业务模块独立子页面
├── docs/assets/               # 矢量架构拓扑图与深浅自适应横幅 (SVG)
├── previews/                  # 脱敏 2x Retina 界面实拍预览图
├── scripts/build-exe.mjs      # Node 24 SEA 单文件自动化构建管线
└── .github/workflows/         # GitHub Release 自动构建并发布 Windows .exe 流水线
```

</details>

---

<div align="center">
  <sub>Built with zero runtime dependencies · Server-First MCP Infrastructure</sub>
</div>
