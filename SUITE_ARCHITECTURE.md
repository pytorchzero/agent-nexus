# MCP Relay Server Suite — Architecture Contract (`SUITE_ARCHITECTURE.md`)

## 1. Core Architecture (Server-First + Standalone Windows `.exe` Deployer)

This project (`E:\workspace\mcp-relay-suite`) replaces the old static GitHub Pages split architecture with a **2-part Server-First Suite**:

1. **Part A — Standalone Bootstrapper Executable (`deployer/` -> `release/mcp-relay-deployer.exe`)**:
   - Compiled via Node.js 24 Single Executable Applications (`node:sea` + `postject`) into a standalone 64-bit Windows `.exe` with **100% of `server/` and `web/` embedded inside the `.exe` binary**.
   - Purpose: **Server management, native SSH connectivity & environment pre-flight test, and 1-click deployment** onto any Linux server (even bare metal without Node.js or GitHub access).
   - Output of executing deployment: **A live, self-hosted Web Workbench URL** (`http://<ip>:<port>/` or `https://<domain>/`) running 24/7 on the target server. Once deployed, all daily MCP / Skill / Vault / Cron / Ops / Audit management happens directly on that Server-Hosted Web URL!

2. **Part B — Server-Hosted All-in-One Daemon & Web Workbench (`server/` + `web/`)**:
   - Deployed to `/opt/mcp-relay/{server,web,data}` and managed by `systemd` (`mcp-relay.service`).
   - Serves **both** the Web Workbench UI (`/`) **and** the Management API (`/api/*`) + Unified MCP Gateway (`/mcp/:slug`) on the **exact same origin** — completely eliminating browser Mixed-Content blocks, CORS issues, `localStorage` data loss across computers, and manual token copy-pasting!

---

## 2. Exact API Contract Between `server/server.mjs`, `web/`, and `deployer/`

### 2.1 Public & Authentication Endpoints (`server/server.mjs` v2.0.0)
- `GET /api/public-info` *(Unauthenticated)*:
  - Returns `{ ok: true, product: 'MCP Relay Server', version: '2.0.0', nodeId, hostname, authRequired: true, initialized: boolean, publicUrl: string }`.
  - `initialized` is `true` when an admin account exists (either seeded by the `.exe` deployer in `<deployRoot>/admin-auth.json` or env `MCP_RELAY_AUTH_PASS`, or created via `/api/auth/setup`).
- `POST /api/auth/setup` *(Unauthenticated ONLY when `initialized === false`)*:
  - Body: `{ username, password }` -> hashes password with PBKDF2-SHA256 (120,000 iterations + 16B random salt), writes `<deployRoot>/admin-auth.json`, returns `{ ok: true, username, token: signedSessionToken, expiresAt }`.
- `POST /api/auth/login` *(Unauthenticated, IP rate-limited)*:
  - Body: `{ username, password }` -> verifies against `<deployRoot>/admin-auth.json` (or env `MCP_RELAY_AUTH_USER` / `MCP_RELAY_AUTH_PASS`), returns `{ ok: true, username, token: signedSessionToken, expiresAt }`.
- `POST /api/auth/password` *(Requires valid Admin Session / Bearer Token)*:
  - Body: `{ currentPassword, newUsername?, newPassword }` -> updates `<deployRoot>/admin-auth.json`.
- `GET /api/gateway-info` *(Requires valid Admin Session / Bearer Token)*:
  - Returns `{ ok: true, nodeId, version: '2.0.0', gatewayToken: config.token, publicUrl: config.publicUrl || '', deployRoot: config.deployRoot, port: config.port }` so the Web UI always knows the server's real MCP Gateway Bearer Token (`mcpr_live_...`) for generating client `mcp.json` configs!

### 2.2 Server-Side Workbench State & Self-Host Node
- `GET /api/workbench/state` & `PUT /api/workbench/state` *(Authenticated)*:
  - Persists full workbench JSON state on the server at `<deployRoot>/workbench-state.json`.
  - When `<deployRoot>/workbench-state.json` does not exist yet, `GET /api/workbench/state` returns `{ ok: true, exists: true, updatedAt, state: defaultServerSeededState }` containing the **built-in Self-Host Server Node**:
    ```json
    {
      "id": "srv-self-host",
      "isSelfHost": true,
      "name": "<config.nodeId>",
      "env": "PROD",
      "region": "本机主控服务端 (Self-Hosted)",
      "description": "当前网页所在的主控服务端，同源直连零配置就绪",
      "isDefault": true,
      "host": "<publicHostOr127.0.0.1>",
      "gatewayProtocol": "<http|https>",
      "gatewayPort": 8443,
      "token": "<config.token>",
      "deployRoot": "<config.deployRoot>",
      "processManager": "systemd",
      "agentState": "ready",
      "agentVersion": "2.0.0"
    }
    ```
- **Same-Origin Routing Rule in `web/core/adapter.js`**:
  - Whenever `server.isSelfHost === true` (or `server.id === 'srv-self-host'`), `liveFetch` MUST use `window.location.origin + path` and send `Authorization: Bearer <activeSessionToken>` (from `window.MCPRelay.auth.getSessionToken()`, falling back to `server.token`)!
  - And external MCP client URLs (`getMcpExposedUrl(server, slug)`) for `isSelfHost` MUST use `(publicUrl || window.location.origin) + '/mcp/' + slug` and `gatewayToken` for client `mcp.json` headers!
  - Secondary remote servers (`!server.isSelfHost`) added later in `服务器配置` continue to work via `server.host:server.gatewayPort` + server-side `/api/ssh/test` & `/api/bootstrap`!

---

## 3. Exclusive File Ownership Across Parallel Workers

- **Worker 1 (`server/`)**: `server/server.mjs`, `server/package.json` (do NOT touch `web/`, `deployer/`, or `scripts/`).
- **Worker 2 (`web/`)**: `web/index.html`, `web/core/auth.js`, `web/core/store.js`, `web/core/adapter.js`, `web/core/workbench.js`, `web/core/mock-data.js`, `web/pages/servers.js`, `web/pages/settings.js` (do NOT touch `server/`, `deployer/`, or `scripts/`).
- **Worker 3 (`deployer/`)**: `deployer/deployer.cjs`, `deployer/ui.html` (do NOT touch `server/`, `web/`, or `scripts/`).
- **Worker 4 (`scripts/` + root)**: `package.json`, `scripts/build-exe.mjs`, `.github/workflows/release.yml`, `README.md` (do NOT touch `server/`, `web/`, or `deployer/`).
