#!/usr/bin/env node
'use strict';

/**
 * AgentNexus Deployer (智枢台部署器) — Standalone Windows .exe Bootstrapper & Server Deployer (v2.1.0)
 *
 * Self-contained CommonJS entry point using ONLY built-in Node.js modules + optional `node:sea`.
 * Compiles cleanly via Node 24 Single Executable Applications (`--experimental-sea-config`).
 */

const fs = require('node:fs');

// Internal SSH_ASKPASS helper — must execute immediately before any heavy initialization
// Works identically when invoked as `node deployer.cjs --internal-askpass <file>`
// OR as compiled SEA `agent-nexus-deployer.exe --internal-askpass <file>`.
const askPassFlagIdx = process.argv.indexOf('--internal-askpass');
if (askPassFlagIdx !== -1 && process.argv[askPassFlagIdx + 1]) {
  try {
    const secretContent = fs.readFileSync(process.argv[askPassFlagIdx + 1], 'utf8');
    process.stdout.write(secretContent);
    process.exit(0);
  } catch {
    process.exit(1);
  }
}

const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFile, spawn } = require('node:child_process');
const { URL } = require('node:url');
const zlib = require('node:zlib');

let sea = null;
try {
  sea = require('node:sea');
} catch {
  sea = null;
}

const DEPLOYER_VERSION = '2.0.0';
const DEFAULT_START_PORT = 17880;
const AUTO_NODE_LTS_VER = 'v22.14.0';
const PBKDF2_ITERATIONS = 120_000;
const MASKED_SECRET = '__MCPR_SAVED__';
const IS_WINDOWS = process.platform === 'win32';

const CONFIG_DIR = path.join(os.homedir(), '.agent-nexus-deployer');
const SERVERS_FILE = path.join(CONFIG_DIR, 'servers.json');
const LEGACY_SERVERS_FILE = path.join(os.homedir(), '.mcp-relay-deployer', 'servers.json');
const TRUSTED_ORIGINS_FILE = path.join(CONFIG_DIR, 'trusted-origins.json');
const LEGACY_TRUSTED_ORIGINS_FILE = path.join(os.homedir(), '.mcp-relay-deployer', 'trusted-origins.json');
const MAX_JSON_BYTES = 2 * 1024 * 1024;
const DEPLOYER_SESSION_TOKEN = crypto.randomBytes(24).toString('hex');
const STRICT_DOMAIN_REGEX = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const ARCHIVE_EXT_REGEX = /\.(?:tar\.gz|tgz|zip|tar)$/i;
const approvedPickedPaths = new Set();
const pendingOriginTrustPrompts = new Map();
const recentDeniedOrigins = new Map();

function normalizeApprovedPathKey(filePath) {
  const resolved = path.resolve(String(filePath || ''));
  return IS_WINDOWS ? resolved.toLowerCase() : resolved;
}

function timingSafeTokenMatch(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  if (!provided || !expected) return false;
  const a = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function isSeaMode() {
  return Boolean(sea && typeof sea.isSea === 'function' && sea.isSea());
}

/* ============================================================================
 * 1. Embedded Payload & UI Asset Loader (SEA + Local Disk Fallback)
 * ========================================================================== */

const TEXT_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.json', '.html', '.css', '.svg',
  '.txt', '.md', '.sh', '.service', '.conf', '.env', '.yml', '.yaml',
]);

const IGNORED_NAMES = new Set([
  'node_modules', '.git', '.DS_Store', 'Thumbs.db', 'data', 'instances',
  'admin-auth.json', 'agent-config.json', 'workbench-state.json',
  'registry.json', 'cron-jobs.json',
]);

function readSeaAssetUtf8(assetName) {
  if (!isSeaMode()) {
    throw new Error(`Not running in SEA mode (requested asset: ${assetName})`);
  }
  const raw = sea.getAsset(assetName, 'utf8');
  if (typeof raw === 'string') return raw;
  return Buffer.from(raw).toString('utf8');
}

function loadUiHtml(injectSessionToken = true) {
  let rawHtml;
  if (isSeaMode()) {
    rawHtml = readSeaAssetUtf8('ui.html');
  } else {
    const uiPath = path.join(__dirname, 'ui.html');
    rawHtml = fs.readFileSync(uiPath, 'utf8');
  }
  if (!injectSessionToken) return rawHtml;
  const tokenScript = `<script>window.__MCPR_TOKEN__=${JSON.stringify(DEPLOYER_SESSION_TOKEN)};</script>`;
  if (rawHtml.includes('</head>')) {
    return rawHtml.replace('</head>', `  ${tokenScript}\n</head>`);
  }
  return `${tokenScript}\n${rawHtml}`;
}

function walkDirectorySync(rootDir, prefix, outFiles) {
  if (!fs.existsSync(rootDir)) return;
  const entries = fs.readdirSync(rootDir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (IGNORED_NAMES.has(entry.name)) continue;
    if (entry.name.endsWith('.log') || entry.name.endsWith('.tmp')) continue;
    const absPath = path.join(rootDir, entry.name);
    const relPath = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      walkDirectorySync(absPath, relPath, outFiles);
    } else if (entry.isFile()) {
      const buf = fs.readFileSync(absPath);
      const ext = path.extname(entry.name).toLowerCase();
      const isText = TEXT_EXTENSIONS.has(ext) && !buf.includes(0);
      if (isText) {
        outFiles.push({
          relPath,
          content: buf.toString('utf8'),
          encoding: 'utf8',
        });
      } else {
        outFiles.push({
          relPath,
          content: buf.toString('base64'),
          encoding: 'base64',
        });
      }
    }
  }
}

let cachedPayload = null;

function loadPayloadFiles(forceReload = false) {
  if (cachedPayload && !forceReload && isSeaMode()) {
    return cachedPayload;
  }
  if (isSeaMode()) {
    const rawJson = readSeaAssetUtf8('payload.json');
    const parsed = JSON.parse(rawJson);
    const files = Array.isArray(parsed.files)
      ? parsed.files.map((f) => ({
          relPath: String(f.relPath || f.path || '').replace(/\\/g, '/').replace(/^\/+/, ''),
          content: f.content ?? '',
          encoding: f.encoding === 'base64' ? 'base64' : 'utf8',
        })).filter((f) => f.relPath)
      : [];
    cachedPayload = {
      version: parsed.version || DEPLOYER_VERSION,
      files,
    };
    return cachedPayload;
  }

  const suiteRoot = path.resolve(__dirname, '..');
  const files = [];
  walkDirectorySync(path.join(suiteRoot, 'server'), 'server', files);
  walkDirectorySync(path.join(suiteRoot, 'web'), 'web', files);
  cachedPayload = {
    version: DEPLOYER_VERSION,
    files,
  };
  return cachedPayload;
}

/* ============================================================================
 * 2. Pure-Node POSIX USTAR .tar.gz Builder (Zero External Dependencies)
 * ========================================================================== */

function createTarHeader(relPath, byteLength, modeOctal, mtimeSec) {
  const header = Buffer.alloc(512, 0);
  const cleanPath = String(relPath).replace(/\\/g, '/').replace(/^\/+/, '');
  let namePart = cleanPath;
  let prefixPart = '';

  if (Buffer.byteLength(cleanPath, 'utf8') > 100) {
    const idx = cleanPath.lastIndexOf('/');
    if (idx > 0) {
      prefixPart = cleanPath.slice(0, idx);
      namePart = cleanPath.slice(idx + 1);
    }
  }

  header.write(namePart.slice(0, 100), 0, 100, 'utf8');
  header.write(`${String(modeOctal).padStart(7, '0')}\0`, 100, 8, 'ascii');
  header.write('0000000\0', 108, 8, 'ascii'); // uid
  header.write('0000000\0', 116, 8, 'ascii'); // gid
  header.write(`${byteLength.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
  header.write(`${mtimeSec.toString(8).padStart(11, '0')}\0`, 136, 12, 'ascii');
  header.fill(0x20, 148, 156); // checksum placeholder spaces
  header.write('0', 156, 1, 'ascii'); // regular file
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  if (prefixPart) {
    header.write(prefixPart.slice(0, 155), 345, 155, 'utf8');
  }

  let chksum = 0;
  for (let i = 0; i < 512; i++) {
    chksum += header[i];
  }
  header.write(`${chksum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
  return header;
}

function buildPayloadTarGzBuffer(files) {
  const chunks = [];
  const mtimeSec = Math.floor(Date.now() / 1000);

  for (const item of files) {
    const relPath = String(item.relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!relPath || relPath.includes('..')) continue;

    let contentBuf;
    if (item.encoding === 'base64') {
      contentBuf = Buffer.from(String(item.content || ''), 'base64');
    } else {
      // Normalize text files to POSIX LF (\n) so Linux shebangs and scripts run cleanly
      const normalizedLf = String(item.content ?? '').replace(/\r\n/g, '\n');
      contentBuf = Buffer.from(normalizedLf, 'utf8');
    }

    const isExecutable = relPath.endsWith('.sh') || relPath === 'server/server.mjs';
    const mode = isExecutable ? '0755' : '0644';
    chunks.push(createTarHeader(relPath, contentBuf.length, mode, mtimeSec));
    chunks.push(contentBuf);

    const remainder = contentBuf.length % 512;
    if (remainder !== 0) {
      chunks.push(Buffer.alloc(512 - remainder, 0));
    }
  }

  // Two 512-byte zero blocks mark end-of-archive
  chunks.push(Buffer.alloc(1024, 0));
  const tarBuffer = Buffer.concat(chunks);
  return zlib.gzipSync(tarBuffer, { level: 6 });
}

/* ============================================================================
 * 3. Local Server Profiles Persistence (~/.mcp-relay-deployer/servers.json)
 * ========================================================================== */

async function ensureConfigDir() {
  await fsp.mkdir(CONFIG_DIR, { recursive: true, mode: 0o700 });
}

async function readSavedTargetsRaw() {
  try {
    const raw = await fsp.readFile(SERVERS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.targets) ? parsed.targets : [];
  } catch {
    try {
      const legacyRaw = await fsp.readFile(LEGACY_SERVERS_FILE, 'utf8');
      const legacyParsed = JSON.parse(legacyRaw);
      const list = Array.isArray(legacyParsed.targets) ? legacyParsed.targets : [];
      if (list.length > 0) {
        await writeSavedTargetsRaw(list).catch(() => {});
      }
      return list;
    } catch {
      return [];
    }
  }
}

async function writeSavedTargetsRaw(targets) {
  await ensureConfigDir();
  const payload = JSON.stringify(
    {
      version: DEPLOYER_VERSION,
      updatedAt: new Date().toISOString(),
      targets,
    },
    null,
    2
  );
  const tmpPath = `${SERVERS_FILE}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
  try {
    await fsp.rename(tmpPath, SERVERS_FILE);
  } catch {
    await fsp.writeFile(SERVERS_FILE, payload, { encoding: 'utf8', mode: 0o600 });
    await fsp.unlink(tmpPath).catch(() => {});
  }
}

function maskTargetForClient(t) {
  return {
    id: t.id,
    name: t.name || t.host || '',
    host: t.host || '',
    sshPort: Number(t.sshPort) || 22,
    sshUser: t.sshUser || 'root',
    authType: ['agent', 'password', 'key'].includes(t.authType) ? t.authType : 'agent',
    identityFilePath: t.identityFilePath || '',
    sshHostAlias: t.sshHostAlias || '',
    proxyJump: t.proxyJump || '',
    hasPassword: Boolean(t.sshPassword),
    hasPrivateKey: Boolean(t.sshPrivateKey),
    hasPassphrase: Boolean(t.sshPassphrase),
    sshPassword: t.sshPassword ? MASKED_SECRET : '',
    sshPrivateKey: t.sshPrivateKey ? MASKED_SECRET : '',
    sshPassphrase: t.sshPassphrase ? MASKED_SECRET : '',
    webPort: Number(t.webPort) || 8443,
    deployRoot: t.deployRoot || '/opt/mcp-relay',
    killPortConflict: Boolean(t.killPortConflict),
    adminUser: t.adminUser || 'admin',
    hasAdminPass: Boolean(t.adminPass),
    adminPass: t.adminPass ? MASKED_SECRET : '',
    domain: t.domain || '',
    proxyMode: ['direct', 'nginx', 'caddy'].includes(t.proxyMode) ? t.proxyMode : 'direct',
    lastTestStatus: t.lastTestStatus || '',
    lastDeployedUrl: t.lastDeployedUrl || '',
    lastDeployedAt: t.lastDeployedAt || '',
    updatedAt: t.updatedAt || '',
  };
}

function resolveSecretValue(incomingVal, existingVal) {
  if (incomingVal === MASKED_SECRET) return existingVal || '';
  return String(incomingVal ?? '');
}

async function resolveTargetSecrets(body) {
  const out = { ...(body || {}) };
  const targetId = String(out.id || out.targetId || '').trim();
  if (!targetId) {
    if (out.sshPassword === MASKED_SECRET) out.sshPassword = '';
    if (out.sshPrivateKey === MASKED_SECRET) out.sshPrivateKey = '';
    if (out.sshPassphrase === MASKED_SECRET) out.sshPassphrase = '';
    if (out.adminPass === MASKED_SECRET) out.adminPass = '';
    return out;
  }

  const saved = await readSavedTargetsRaw();
  const match = saved.find((x) => x.id === targetId);
  if (!match) {
    if (out.sshPassword === MASKED_SECRET) out.sshPassword = '';
    if (out.sshPrivateKey === MASKED_SECRET) out.sshPrivateKey = '';
    if (out.sshPassphrase === MASKED_SECRET) out.sshPassphrase = '';
    if (out.adminPass === MASKED_SECRET) out.adminPass = '';
    return out;
  }

  out.sshPassword = resolveSecretValue(out.sshPassword, match.sshPassword);
  out.sshPrivateKey = resolveSecretValue(out.sshPrivateKey, match.sshPrivateKey);
  out.sshPassphrase = resolveSecretValue(out.sshPassphrase, match.sshPassphrase);
  out.adminPass = resolveSecretValue(out.adminPass, match.adminPass);
  if (!out.sshPort && match.sshPort) {
    out.sshPort = match.sshPort;
  }
  if (!out.sshUser && match.sshUser) {
    out.sshUser = match.sshUser;
  }
  if (!out.identityFilePath && match.identityFilePath) {
    out.identityFilePath = match.identityFilePath;
  }
  if (!out.sshHostAlias && match.sshHostAlias) {
    out.sshHostAlias = match.sshHostAlias;
  }
  if (!out.proxyJump && match.proxyJump) {
    out.proxyJump = match.proxyJump;
  }
  if (!out.gatewayToken && match.gatewayToken) {
    out.gatewayToken = match.gatewayToken;
  }
  return out;
}

async function upsertSavedTarget(body) {
  const targets = await readSavedTargetsRaw();
  const id = String(body.id || '').trim() || `srv_${crypto.randomBytes(6).toString('hex')}`;
  const idx = targets.findIndex((t) => t.id === id);
  const prev = idx >= 0 ? targets[idx] : {};

  const cleanHost = String(body.host || prev.host || '').trim();
  const record = {
    id,
    name: sanitizeNodeName(body.name || cleanHost || prev.name || '', cleanHost || 'mcp-relay-node'),
    host: cleanHost,
    sshPort: Number(body.sshPort) || Number(prev.sshPort) || 22,
    sshUser: String(body.sshUser || prev.sshUser || 'root').trim() || 'root',
    authType: ['agent', 'password', 'key'].includes(body.authType) ? body.authType : (prev.authType || 'agent'),
    identityFilePath: String(body.identityFilePath ?? prev.identityFilePath ?? '').trim(),
    sshHostAlias: String(body.sshHostAlias ?? prev.sshHostAlias ?? '').trim(),
    proxyJump: String(body.proxyJump ?? prev.proxyJump ?? '').trim(),
    sshPassword: resolveSecretValue(body.sshPassword, prev.sshPassword),
    sshPrivateKey: resolveSecretValue(body.sshPrivateKey, prev.sshPrivateKey),
    sshPassphrase: resolveSecretValue(body.sshPassphrase, prev.sshPassphrase),
    webPort: Number(body.webPort) || Number(prev.webPort) || 8443,
    deployRoot: String(body.deployRoot || prev.deployRoot || '/opt/mcp-relay').trim() || '/opt/mcp-relay',
    killPortConflict: body.killPortConflict !== undefined ? Boolean(body.killPortConflict) : Boolean(prev.killPortConflict),
    adminUser: sanitizeNodeName(body.adminUser || prev.adminUser || 'admin', 'admin'),
    adminPass: resolveSecretValue(body.adminPass, prev.adminPass),
    gatewayToken: String(body.gatewayToken ?? prev.gatewayToken ?? '').replace(/[\r\n\0#]+/g, '').trim(),
    domain: cleanDomainInput(body.domain ?? prev.domain ?? ''),
    proxyMode: ['direct', 'nginx', 'caddy'].includes(body.proxyMode) ? body.proxyMode : (prev.proxyMode || 'direct'),
    lastTestStatus: String(body.lastTestStatus ?? prev.lastTestStatus ?? ''),
    lastDeployedUrl: String(body.lastDeployedUrl ?? prev.lastDeployedUrl ?? ''),
    lastDeployedAt: String(body.lastDeployedAt ?? prev.lastDeployedAt ?? ''),
    updatedAt: new Date().toISOString(),
  };

  if (idx >= 0) {
    targets[idx] = record;
  } else {
    targets.unshift(record);
  }
  await writeSavedTargetsRaw(targets);
  return { record, targets };
}

async function patchSavedTargetStatus(targetId, patch) {
  if (!targetId) return;
  const targets = await readSavedTargetsRaw();
  const idx = targets.findIndex((t) => t.id === targetId);
  if (idx < 0) return;
  targets[idx] = {
    ...targets[idx],
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  await writeSavedTargetsRaw(targets);
}

/* ============================================================================
 * 4. ~/.ssh/config Parser & Local SSH Keys Discovery
 * ========================================================================== */

const IGNORED_SSH_HOSTS = new Set([
  'github.com',
  'ssh.github.com',
  'gist.github.com',
  'gitlab.com',
  'bitbucket.org',
  'codeberg.org',
  'vs-ssh.visualstudio.com',
]);

function expandHome(rawPath) {
  const s = String(rawPath || '').trim().replace(/^["']|["']$/g, '');
  if (!s) return '';
  const home = os.homedir();
  if (s === '~') return home;
  if (s.startsWith('~/') || s.startsWith('~\\')) {
    return path.normalize(path.join(home, s.slice(2)));
  }
  if (s.startsWith('%d/')) {
    return path.normalize(path.join(home, s.slice(3)));
  }
  return path.normalize(s);
}

function discoverLocalSshKeys() {
  const sshDir = path.join(os.homedir(), '.ssh');
  if (!fs.existsSync(sshDir)) return [];
  const results = [];
  const skipNames = new Set(['config', 'known_hosts', 'known_hosts.old', 'authorized_keys', 'environment']);
  try {
    const entries = fs.readdirSync(sshDir, { withFileTypes: true });
    for (const e of entries) {
      if (!e.isFile()) continue;
      if (skipNames.has(e.name) || e.name.endsWith('.pub') || e.name.endsWith('.bak')) continue;
      const full = path.join(sshDir, e.name);
      try {
        const fd = fs.openSync(full, 'r');
        const headBuf = Buffer.alloc(128);
        const bytesRead = fs.readSync(fd, headBuf, 0, 128, 0);
        fs.closeSync(fd);
        const headStr = headBuf.subarray(0, bytesRead).toString('utf8');
        if (headStr.includes('PRIVATE KEY')) {
          results.push({ name: e.name, path: full });
        }
      } catch {
        // Ignore unreadable files
      }
    }
  } catch {
    // Ignore directory read errors
  }
  return results;
}

function parseSshConfigText(text) {
  const blocks = [];
  const globalDefaults = {};
  let currentPatterns = null;
  let currentOpts = {};

  const flushBlock = () => {
    if (!currentPatterns || currentPatterns.length === 0) return;
    if (currentPatterns.length === 1 && currentPatterns[0] === '*') {
      Object.assign(globalDefaults, currentOpts);
    } else {
      blocks.push({ patterns: currentPatterns, opts: { ...currentOpts } });
    }
  };

  const lines = String(text || '').split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    // Match `Key Value` or `Key=Value`
    const m = trimmed.match(/^([A-Za-z][A-Za-z0-9]*)\s*(?:=|\s+)\s*(.+)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    let val = m[2].trim();
    // Strip inline unquoted comments
    if (!val.startsWith('"') && val.includes(' #')) {
      val = val.slice(0, val.indexOf(' #')).trim();
    }
    val = val.replace(/^["']|["']$/g, '');

    if (key === 'host') {
      flushBlock();
      currentPatterns = val.split(/\s+/).map((p) => p.trim()).filter(Boolean);
      currentOpts = {};
    } else if (key === 'match') {
      flushBlock();
      currentPatterns = null;
      currentOpts = {};
    } else if (currentPatterns) {
      if (currentOpts[key] === undefined) {
        currentOpts[key] = val;
      }
    } else if (globalDefaults[key] === undefined) {
      globalDefaults[key] = val;
    }
  }
  flushBlock();

  const hosts = [];
  const seenAliases = new Set();

  for (const block of blocks) {
    for (const alias of block.patterns) {
      if (!alias || alias.includes('*') || alias.includes('?') || alias.startsWith('!')) continue;
      const lowerAlias = alias.toLowerCase();
      if (IGNORED_SSH_HOSTS.has(lowerAlias)) continue;
      const hostName = block.opts.hostname || globalDefaults.hostname || alias;
      if (IGNORED_SSH_HOSTS.has(String(hostName).toLowerCase())) continue;
      if (seenAliases.has(alias)) continue;
      seenAliases.add(alias);

      const rawIdFile = block.opts.identityfile || globalDefaults.identityfile || '';
      const resolvedIdFile = rawIdFile ? expandHome(rawIdFile) : '';
      const idFileExists = resolvedIdFile ? fs.existsSync(resolvedIdFile) : false;

      hosts.push({
        alias,
        host: hostName,
        user: block.opts.user || globalDefaults.user || 'root',
        port: Number(block.opts.port || globalDefaults.port) || 22,
        identityFile: resolvedIdFile,
        identityFileExists: idFileExists,
        proxyJump: block.opts.proxyjump || globalDefaults.proxyjump || '',
      });
    }
  }

  return hosts;
}

function importLocalSshConfig() {
  const configPath = path.join(os.homedir(), '.ssh', 'config');
  const localKeys = discoverLocalSshKeys();
  if (!fs.existsSync(configPath)) {
    return { ok: true, exists: false, configPath, hosts: [], localKeys };
  }
  try {
    const content = fs.readFileSync(configPath, 'utf8');
    const hosts = parseSshConfigText(content);
    return { ok: true, exists: true, configPath, hosts, localKeys };
  } catch (err) {
    return { ok: false, exists: true, configPath, hosts: [], localKeys, error: err.message };
  }
}

/* ============================================================================
 * 5. Native OpenSSH / SCP Execution Engine (Windows & POSIX)
 * ========================================================================== */

class HttpError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

function sshShellQuote(val) {
  return `'${String(val == null ? '' : val).replace(/'/g, "'\\''")}'`;
}

function sanitizeNodeName(raw, fallback = 'mcp-relay-node') {
  const cleaned = String(raw || '')
    .replace(/[\r\n\0#`$"'\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);
  if (cleaned) return cleaned;
  const fb = String(fallback || 'mcp-relay-node')
    .replace(/[\r\n\0#`$"'\\]+/g, '')
    .trim()
    .slice(0, 64);
  return fb || 'mcp-relay-node';
}

function cleanDomainInput(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const cleaned = s
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '')
    .trim()
    .toLowerCase();
  if (!cleaned) return '';
  if (cleaned.length > 253 || !STRICT_DOMAIN_REGEX.test(cleaned)) {
    throw new HttpError(400, `无效的绑定域名格式: "${raw}"（需为合法域名，如 mcp.yourdomain.com）`);
  }
  return cleaned;
}

function validateSshTarget(body) {
  const host = String(body?.host || '').trim();
  const sshUser = String(body?.sshUser || 'root').trim() || 'root';
  const sshPort = Number(body?.sshPort) || 22;
  if (!host || /\s/.test(host) || host.startsWith('-')) {
    throw new HttpError(400, '请填写有效的目标服务器 IP 或域名');
  }
  if (!sshUser || /[\s'"`;$&|<>]/.test(sshUser) || sshUser.startsWith('-')) {
    throw new HttpError(400, '无效的 SSH 用户名');
  }
  if (!Number.isInteger(sshPort) || sshPort < 1 || sshPort > 65535) {
    throw new HttpError(400, 'SSH 端口必须在 1–65535 之间');
  }
  return { host, sshUser, sshPort };
}

function probeTcpSocket(host, port, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const start = Date.now();
    const sock = net.createConnection({ host, port });
    let settled = false;
    const done = (ok, errMsg, errCode) => {
      if (settled) return;
      settled = true;
      sock.destroy();
      resolve({
        ok,
        latencyMs: Math.max(1, Date.now() - start),
        error: errMsg || null,
        code: errCode || null,
      });
    };
    sock.setTimeout(timeoutMs);
    sock.on('connect', () => done(true, null, null));
    sock.on('timeout', () => done(false, `TCP 连接超时 (${timeoutMs}ms): ${host}:${port}`, 'ETIMEDOUT'));
    sock.on('error', (err) => done(false, `${err.code || 'ERR'}: ${err.message}`, err.code || 'ERR'));
  });
}

function runExecFile(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const start = Date.now();
    execFile(
      cmd,
      args,
      { windowsHide: true, maxBuffer: 8 * 1024 * 1024, ...opts },
      (err, stdout, stderr) => {
        resolve({
          ok: !err,
          exitCode: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
          error: err ? err.message : null,
          durationMs: Math.max(1, Date.now() - start),
        });
      }
    );
  });
}

async function checkSshAvailable() {
  const res = await runExecFile('ssh', ['-V'], { timeout: 4000 });
  const combined = `${res.stdout} ${res.stderr}`.trim();
  const available = combined.toLowerCase().includes('openssh') || combined.toLowerCase().includes('ssh');
  return {
    available,
    version: combined.split(/\r?\n/)[0] || '',
  };
}

async function lockPrivateKeyPermissions(keyFile) {
  if (IS_WINDOWS) {
    const winUser = process.env.USERNAME || os.userInfo().username;
    if (winUser) {
      await runExecFile(
        'icacls',
        [keyFile, '/inheritance:r', '/grant:r', `${winUser}:(R)`],
        { timeout: 5000 }
      );
    }
  } else {
    await fsp.chmod(keyFile, 0o600).catch(() => {});
  }
}

async function prepareSshInvocation(body, forScp = false) {
  const enrichedBody = { ...(body || {}) };
  // Preserve ~/.ssh/config port / user / proxyJump / identityFile when matching alias or agent host
  if (enrichedBody.sshHostAlias || enrichedBody.authType === 'agent' || !enrichedBody.authType) {
    try {
      const imported = importLocalSshConfig();
      const aliasKey = String(enrichedBody.sshHostAlias || '').trim().toLowerCase();
      const hostKey = String(enrichedBody.host || '').trim().toLowerCase();
      const sshEntry = (imported.hosts || []).find((h) => {
        const hAlias = String(h.alias || '').trim().toLowerCase();
        const hHost = String(h.host || '').trim().toLowerCase();
        if (aliasKey && hAlias === aliasKey) return true;
        return !aliasKey && hostKey && hAlias === hostKey;
      });
      if (sshEntry) {
        if (!enrichedBody.sshPort && sshEntry.port) enrichedBody.sshPort = sshEntry.port;
        if (!enrichedBody.sshUser && sshEntry.user) enrichedBody.sshUser = sshEntry.user;
        if (!enrichedBody.proxyJump && sshEntry.proxyJump) enrichedBody.proxyJump = sshEntry.proxyJump;
        if (!enrichedBody.identityFilePath && sshEntry.identityFileExists && sshEntry.identityFile) {
          enrichedBody.identityFilePath = sshEntry.identityFile;
        }
      }
    } catch {
      // Ignore ~/.ssh/config fallback errors
    }
  }

  const { host, sshUser, sshPort } = validateSshTarget(enrichedBody);
  const authType = ['agent', 'password', 'key'].includes(enrichedBody.authType) ? enrichedBody.authType : 'agent';
  const timeoutSec = Math.max(4, Math.min(30, Math.round((Number(enrichedBody.connectTimeoutMs) || 10_000) / 1000)));
  const tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'mcpr-deployer-ssh-'));

  const cleanup = () => fsp.rm(tempDir, { recursive: true, force: true }).catch(() => {});

  try {
    const env = { ...process.env };
    const args = [
      '-o', 'StrictHostKeyChecking=accept-new',
      '-o', `ConnectTimeout=${timeoutSec}`,
      '-o', 'ServerAliveInterval=15',
      '-o', 'ServerAliveCountMax=3',
      '-o', 'NumberOfPasswordPrompts=1',
      forScp ? '-P' : '-p',
      String(sshPort),
    ];

    const cleanProxyJump = String(enrichedBody.proxyJump || '').trim();
    if (
      cleanProxyJump &&
      !cleanProxyJump.startsWith('-') &&
      !/[\s'"`;$&|<>]/.test(cleanProxyJump)
    ) {
      args.push('-J', cleanProxyJump);
    }

    const setupAskPass = async (secretText) => {
      const secretFile = path.join(tempDir, 'secret.txt');
      await fsp.writeFile(secretFile, String(secretText), { encoding: 'utf8', mode: 0o600 });
      let scriptPath;
      if (IS_WINDOWS) {
        scriptPath = path.join(tempDir, 'askpass.cmd');
        const selfInvoke = isSeaMode()
          ? `"${process.execPath}" --internal-askpass "${secretFile}"`
          : `"${process.execPath}" "${__filename}" --internal-askpass "${secretFile}"`;
        await fsp.writeFile(scriptPath, `@echo off\r\n${selfInvoke}\r\n`, 'utf8');
      } else {
        scriptPath = path.join(tempDir, 'askpass.sh');
        await fsp.writeFile(
          scriptPath,
          `#!/bin/sh\ncat ${sshShellQuote(secretFile)}\n`,
          { encoding: 'utf8', mode: 0o700 }
        );
      }
      env.SSH_ASKPASS = scriptPath;
      env.SSH_ASKPASS_REQUIRE = 'force';
      env.DISPLAY = 'mcpr:0';
    };

    if (authType === 'password') {
      const pwd = String(enrichedBody.sshPassword || '');
      if (!pwd) {
        throw new HttpError(400, '已选择 SSH 密码认证，但未填写 SSH 密码');
      }
      args.push(
        '-o', 'PubkeyAuthentication=no',
        '-o', 'PreferredAuthentications=password,keyboard-interactive'
      );
      await setupAskPass(pwd);
    } else if (authType === 'key') {
      let rawKey = String(enrichedBody.sshPrivateKey || '').trim();
      const keyPathInput = expandHome(enrichedBody.identityFilePath || '');
      if (!rawKey && keyPathInput) {
        if (!fs.existsSync(keyPathInput)) {
          throw new HttpError(400, `指定的私钥文件不存在: ${keyPathInput}`);
        }
        rawKey = await fsp.readFile(keyPathInput, 'utf8');
      }
      if (!rawKey) {
        throw new HttpError(400, '已选择 SSH 私钥认证，请粘贴私钥内容或选择私钥文件');
      }
      const keyFile = path.join(tempDir, 'id_key');
      await fsp.writeFile(keyFile, rawKey.replace(/\r\n/g, '\n').trim() + '\n', {
        encoding: 'utf8',
        mode: 0o600,
      });
      await lockPrivateKeyPermissions(keyFile);
      args.push('-i', keyFile, '-o', 'IdentitiesOnly=yes');
      if (String(enrichedBody.sshPassphrase || '')) {
        await setupAskPass(enrichedBody.sshPassphrase);
      } else {
        args.push('-o', 'BatchMode=yes');
      }
    } else {
      // authType === 'agent': uses local ~/.ssh/config + ssh-agent + optional identityFilePath
      const idFile = expandHome(enrichedBody.identityFilePath || '');
      if (idFile && fs.existsSync(idFile)) {
        // Copy to locked temp file on Windows in case original file has broad NTFS ACLs
        const tempKey = path.join(tempDir, 'id_agent_key');
        try {
          await fsp.copyFile(idFile, tempKey);
          await lockPrivateKeyPermissions(tempKey);
          args.push('-i', tempKey);
        } catch {
          args.push('-i', idFile);
        }
      }
      if (String(enrichedBody.sshPassphrase || '')) {
        await setupAskPass(enrichedBody.sshPassphrase);
      } else {
        args.push('-o', 'BatchMode=yes');
      }
    }

    const sshTargetHost = host;

    return {
      host,
      sshUser,
      sshPort,
      authType,
      tempDir,
      target: `${sshUser}@${sshTargetHost}`,
      args,
      env,
      cleanup,
    };
  } catch (err) {
    await cleanup();
    throw err;
  }
}

async function execRemoteSsh(body, remoteScript, timeoutMs = 30_000) {
  const ctx = await prepareSshInvocation(body, false);
  try {
    return await runExecFile('ssh', [...ctx.args, ctx.target, remoteScript], {
      env: ctx.env,
      timeout: timeoutMs,
    });
  } finally {
    await ctx.cleanup();
  }
}

async function execRemoteScpUpload(body, localFilePath, remoteDestPath, timeoutMs = 90_000) {
  const ctx = await prepareSshInvocation(body, true);
  try {
    return await runExecFile('scp', [...ctx.args, localFilePath, `${ctx.target}:${remoteDestPath}`], {
      env: ctx.env,
      timeout: timeoutMs,
    });
  } finally {
    await ctx.cleanup();
  }
}

function parseSshKv(stdout) {
  const out = {};
  for (const line of String(stdout || '').split(/\r?\n/)) {
    const idx = line.indexOf('=');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    if (/^[A-Z0-9_]+$/.test(key)) {
      out[key] = val;
    }
  }
  return out;
}

function formatFriendlySshError(stderrOrErr, authType) {
  const s = String(stderrOrErr || '').trim();
  if (/Permission denied/i.test(s)) {
    if (authType === 'password') {
      return 'SSH 密码认证被拒绝：请核对用户名与密码，或确认服务端 /etc/ssh/sshd_config 允许 PasswordAuthentication yes';
    }
    if (authType === 'key') {
      return 'SSH 私钥认证被拒绝：请确认私钥与目标服务器 ~/.ssh/authorized_keys 匹配（如有私钥口令请填写）';
    }
    return '本机免密 SSH 登录被拒绝：目标服务器未授权本机公钥，请改用「SSH 密码」或「SSH 私钥」认证';
  }
  if (/UNPROTECTED PRIVATE KEY FILE/i.test(s)) {
    return 'SSH 私钥权限过宽被 OpenSSH 拒绝，请改用粘贴私钥或检查文件权限';
  }
  if (/Connection refused/i.test(s)) {
    return 'SSH 端口连接被拒绝 (Connection refused)，请核对服务器 IP 与 SSH 端口号';
  }
  if (/Operation timed out|Connection timed out|timed out/i.test(s)) {
    return 'SSH 连接超时，请检查服务器公网 IP 以及云厂商安全组是否已放行 SSH 端口';
  }
  if (/Could not resolve hostname/i.test(s)) {
    return '无法解析目标主机域名/别名，请检查 IP 或域名拼写';
  }
  const lines = s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines.slice(-2).join(' | ') || 'SSH 连接失败';
}

/* ============================================================================
 * 6. Real Native SSH & Environment Pre-Flight Check (`POST /api/ssh/test`)
 * ========================================================================== */

async function runSshPreflightTest(rawBody) {
  const body = await resolveTargetSecrets(rawBody);
  const { host, sshUser, sshPort } = validateSshTarget(body);
  const webPort = Number(body.webPort) || 8443;
  const deployRoot = String(body.deployRoot || '/opt/mcp-relay').trim() || '/opt/mcp-relay';
  const timeoutMs = Math.max(4000, Math.min(25_000, Number(body.connectTimeoutMs) || 10_000));

  const checks = [];

  // Step 1: Direct TCP socket RTT check
  const tcpRes = await probeTcpSocket(host, sshPort, timeoutMs);
  const allowAliasFallback = !tcpRes.ok && (tcpRes.code === 'ENOTFOUND' || Boolean(body.proxyJump));

  if (tcpRes.ok) {
    checks.push({
      id: 'tcp',
      label: `TCP SSH 端口连通性 (:${sshPort})`,
      status: 'pass',
      latencyMs: tcpRes.latencyMs,
      detail: `${host}:${sshPort} TCP 握手成功 (${tcpRes.latencyMs} ms)`,
    });
  } else if (allowAliasFallback) {
    checks.push({
      id: 'tcp',
      label: `TCP SSH 路由检查 (:${sshPort})`,
      status: 'warn',
      latencyMs: tcpRes.latencyMs,
      detail: `使用本机 ~/.ssh/config 别名或跳板机路由连接 ${host}`,
    });
  } else {
    checks.push(
      {
        id: 'tcp',
        label: `TCP SSH 端口连通性 (:${sshPort})`,
        status: 'fail',
        latencyMs: tcpRes.latencyMs,
        detail: tcpRes.error,
      },
      {
        id: 'ssh',
        label: 'SSH 登录鉴权验证',
        status: 'fail',
        latencyMs: 0,
        detail: '跳过：TCP 端口不可达',
      },
      {
        id: 'runtime',
        label: '系统资源与 Node.js 运行时',
        status: 'fail',
        latencyMs: 0,
        detail: '跳过：SSH 未连通',
      },
      {
        id: 'port',
        label: `目标网页与网关端口检测 (:${webPort})`,
        status: 'fail',
        latencyMs: 0,
        detail: '跳过：SSH 未连通',
      }
    );
    if (body.id || body.targetId) {
      await patchSavedTargetStatus(body.id || body.targetId, { lastTestStatus: 'fail' });
    }
    return {
      ok: false,
      rttMs: null,
      checks,
      hostFacts: null,
      error: tcpRes.error,
    };
  }

  // Step 2: Single remote probe script
  const probeScript = [
    'export PATH=$PATH:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$HOME/.local/node22/bin',
    'echo "__MCPR_PROBE_START__"',
    'echo "WHOAMI=$(whoami 2>/dev/null || id -un 2>/dev/null || echo unknown)"',
    'echo "UID_NUM=$(id -u 2>/dev/null || echo 1000)"',
    'echo "OS_NAME=$( ( . /etc/os-release 2>/dev/null && echo "$PRETTY_NAME" ) || uname -sr 2>/dev/null || echo Linux )"',
    'echo "KERNEL=$(uname -sr 2>/dev/null || echo Linux)"',
    'echo "ARCH=$(uname -m 2>/dev/null || echo unknown)"',
    'echo "CPU_CORES=$(nproc 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null || echo 1)"',
    'MEM_LINE=$(free -m 2>/dev/null | awk \'/^Mem:/{print $2"|"$7}\')',
    'echo "MEM_INFO=${MEM_LINE:-0|0}"',
    `DISK_FREE=$(df -BG ${sshShellQuote(deployRoot)} 2>/dev/null | awk 'NR==2{gsub(/G/,"",$4); print $4}')`,
    'if [ -z "$DISK_FREE" ]; then DISK_FREE=$(df -BG / 2>/dev/null | awk \'NR==2{gsub(/G/,"",$4); print $4}\'); fi',
    'echo "DISK_GB=${DISK_FREE:-0}"',
    'echo "NODE_VER=$(node -v 2>/dev/null || echo none)"',
    'NGX_VER="none"',
    'if command -v nginx >/dev/null 2>&1; then NGX_VER=$(nginx -v 2>&1 | head -n 1); elif [ -x /www/server/nginx/sbin/nginx ]; then NGX_VER=$(/www/server/nginx/sbin/nginx -v 2>&1 | head -n 1); fi',
    'echo "NGINX_INFO=$NGX_VER"',
    'echo "BAOTA_NGINX=$( [ -d /www/server/panel/vhost/nginx ] && echo yes || echo no )"',
    'echo "CADDY_INFO=$(caddy version 2>/dev/null | head -n 1 || echo none)"',
    'echo "SYSTEMD_INFO=$(command -v systemctl >/dev/null 2>&1 && systemctl --version 2>/dev/null | head -n 1 || echo none)"',
    'FW_INFO="none"',
    'if command -v ufw >/dev/null 2>&1; then FW_INFO="ufw:$(ufw status 2>/dev/null | head -n 1)"; elif command -v firewall-cmd >/dev/null 2>&1; then FW_INFO="firewalld:$(firewall-cmd --state 2>/dev/null || echo inactive)"; fi',
    'echo "FIREWALL_INFO=$FW_INFO"',
    'SUDO_PREFIX=""',
    'if [ "$(id -u)" != "0" ] && command -v sudo >/dev/null 2>&1; then sudo -n true 2>/dev/null && SUDO_PREFIX="sudo -n"; fi',
    `PORT_LINE=$($SUDO_PREFIX ss -H -tlnp "sport = :${webPort}" 2>/dev/null | head -n 1)`,
    `if [ -z "$PORT_LINE" ]; then PORT_LINE=$($SUDO_PREFIX ss -tlnp 2>/dev/null | grep -E ":${webPort}[[:space:]]" | head -n 1); fi`,
    `if [ -z "$PORT_LINE" ] && command -v netstat >/dev/null 2>&1; then PORT_LINE=$($SUDO_PREFIX netstat -tlnp 2>/dev/null | grep -E ":${webPort}[[:space:]]" | head -n 1); fi`,
    'if [ -z "$PORT_LINE" ]; then',
    '  echo "PORT_RAW=FREE"',
    'else',
    '  PORT_PID=$(printf "%s" "$PORT_LINE" | sed -nE \'s/.*pid=([0-9]+).*/\\1/p\')',
    '  if [ -z "$PORT_PID" ]; then PORT_PID=$(printf "%s" "$PORT_LINE" | sed -nE \'s|.*[[:space:]]([0-9]+)/[^[:space:]]+.*|\\1|p\'); fi',
    '  PORT_PROC=$(printf "%s" "$PORT_LINE" | sed -nE \'s/.*users:\\(\\("([^"]+)".*/\\1/p\')',
    '  if [ -z "$PORT_PROC" ] && [ -n "$PORT_PID" ]; then PORT_PROC=$($SUDO_PREFIX ps -p "$PORT_PID" -o comm= 2>/dev/null | head -n 1); fi',
    '  PORT_ARGS=""',
    '  PORT_UNIT=""',
    '  if [ -n "$PORT_PID" ]; then',
    '    PORT_ARGS=$($SUDO_PREFIX ps -p "$PORT_PID" -o args= 2>/dev/null | head -n 1)',
    '    PORT_UNIT=$($SUDO_PREFIX systemctl status "$PORT_PID" 2>/dev/null | head -n 1 | sed -nE \'s/^[^A-Za-z0-9]*([A-Za-z0-9_.@-]+\\.service).*/\\1/p\')',
    '  fi',
    `  PUBLIC_PROBE=$(curl -fsS --max-time 2 http://127.0.0.1:${webPort}/api/public-info 2>/dev/null || echo "")`,
    '  echo "PORT_RAW=BUSY"',
    '  echo "PORT_PID=$PORT_PID"',
    '  echo "PORT_PROC=$PORT_PROC"',
    '  echo "PORT_UNIT=$PORT_UNIT"',
    '  echo "PORT_ARGS=$PORT_ARGS"',
    '  echo "PORT_HTTP=$PUBLIC_PROBE"',
    'fi',
    'echo "__MCPR_PROBE_END__"',
  ].join('\n');

  let sshRes;
  try {
    sshRes = await execRemoteSsh(body, probeScript, timeoutMs + 12_000);
  } catch (err) {
    checks.push({
      id: 'ssh',
      label: 'SSH 登录鉴权验证',
      status: 'fail',
      latencyMs: 0,
      detail: err.message,
    });
    return {
      ok: false,
      rttMs: tcpRes.ok ? tcpRes.latencyMs : null,
      checks,
      hostFacts: null,
      error: err.message,
    };
  }

  if (!sshRes.ok || !sshRes.stdout.includes('__MCPR_PROBE_START__')) {
    const friendly = formatFriendlySshError(sshRes.stderr || sshRes.error, body.authType || 'agent');
    checks.push(
      {
        id: 'ssh',
        label: 'SSH 登录鉴权验证',
        status: 'fail',
        latencyMs: sshRes.durationMs,
        detail: friendly,
      },
      {
        id: 'runtime',
        label: '系统资源与 Node.js 运行时',
        status: 'fail',
        latencyMs: 0,
        detail: '跳过：SSH 鉴权未通过',
      },
      {
        id: 'port',
        label: `目标网页与网关端口检测 (:${webPort})`,
        status: 'fail',
        latencyMs: 0,
        detail: '跳过：SSH 鉴权未通过',
      }
    );
    if (body.id || body.targetId) {
      await patchSavedTargetStatus(body.id || body.targetId, { lastTestStatus: 'fail' });
    }
    return {
      ok: false,
      rttMs: tcpRes.ok ? tcpRes.latencyMs : null,
      checks,
      hostFacts: null,
      error: friendly,
    };
  }

  const kv = parseSshKv(sshRes.stdout);
  const authDesc =
    body.authType === 'password'
      ? 'SSH 密码认证'
      : body.authType === 'key'
      ? 'SSH 私钥认证'
      : '本机密钥 / SSH Config';

  const rttMs = tcpRes.ok ? tcpRes.latencyMs : Math.min(sshRes.durationMs, 250);
  const osDisplay = kv.OS_NAME || kv.KERNEL || 'Linux';
  const arch = kv.ARCH || 'x86_64';
  const cpuCores = Math.max(1, parseInt(kv.CPU_CORES || '1', 10) || 1);
  const [memTotalStr, memFreeStr] = String(kv.MEM_INFO || '0|0').split('|');
  const memMb = parseInt(memTotalStr || '0', 10) || 0;
  const memFreeMb = parseInt(memFreeStr || '0', 10) || 0;
  const diskFreeGb = parseInt(kv.DISK_GB || '0', 10) || 0;
  const nodeVersion = kv.NODE_VER && kv.NODE_VER !== 'none' ? kv.NODE_VER : null;
  const nodeMajor = nodeVersion ? parseInt(nodeVersion.replace(/^v/i, ''), 10) || 0 : 0;
  const hasNginx = Boolean(kv.NGINX_INFO && kv.NGINX_INFO !== 'none');
  const isBaotaNginx = kv.BAOTA_NGINX === 'yes';
  const hasCaddy = Boolean(kv.CADDY_INFO && kv.CADDY_INFO !== 'none');
  const hasSystemd = Boolean(kv.SYSTEMD_INFO && kv.SYSTEMD_INFO !== 'none');
  const firewall = kv.FIREWALL_INFO && kv.FIREWALL_INFO !== 'none' ? kv.FIREWALL_INFO : '未启用系统防火墙';

  checks.push({
    id: 'ssh',
    label: 'SSH 登录鉴权验证',
    status: 'pass',
    latencyMs: sshRes.durationMs,
    detail: `${kv.WHOAMI || sshUser}@${host}:${sshPort} (${authDesc}) · ${osDisplay} (${arch})`,
  });

  const nodeSummary =
    nodeMajor >= 18
      ? `Node.js ${nodeVersion} 已就绪`
      : nodeVersion
      ? `当前 Node ${nodeVersion} (< v18)，一键部署将自动升级至 Node ${AUTO_NODE_LTS_VER}`
      : `未安装 Node.js（一键部署将自动安装官方 Node ${AUTO_NODE_LTS_VER} LTS）`;

  checks.push({
    id: 'runtime',
    label: '系统资源与 Node.js 运行时',
    status: nodeMajor >= 18 ? 'pass' : 'warn',
    latencyMs: 1,
    detail: `${cpuCores} 核 CPU · 内存可用 ${memFreeMb}/${memMb} MB · 磁盘剩余 ${diskFreeGb} GB · ${nodeSummary}`,
  });

  // Port Conflict Analysis
  let portStatus = 'free';
  let portOccupier = '';
  const portPid = kv.PORT_PID || '';
  const portProc = kv.PORT_PROC || '';
  const portUnit = kv.PORT_UNIT || '';
  const portArgs = kv.PORT_ARGS || '';
  const portHttp = kv.PORT_HTTP || '';

  if (kv.PORT_RAW === 'BUSY') {
    const isMcpRelay =
      portHttp.includes('AgentNexus') ||
      portHttp.includes('智枢台') ||
      portHttp.includes('MCP Relay') ||
      /mcp-relay|agent-nexus/i.test(portUnit) ||
      /mcp-relay|agent-nexus|server\.mjs/i.test(portArgs);

    if (isMcpRelay) {
      portStatus = 'mcp-relay';
      portOccupier = `智枢台服务运行中${portPid ? ` (PID ${portPid}` : ''}${portUnit ? `, ${portUnit})` : portPid ? ')' : ''}`;
      checks.push({
        id: 'port',
        label: `目标网页与网关端口检测 (:${webPort})`,
        status: 'pass',
        latencyMs: 1,
        detail: `端口 :${webPort} 当前已运行智枢台服务（一键部署将平滑热更新并保留已有数据与网关 Token）`,
      });
    } else {
      portStatus = 'occupied';
      const parts = [
        portProc || '未知进程',
        portPid ? `PID ${portPid}` : '',
        portUnit ? `systemd: ${portUnit}` : '',
      ].filter(Boolean);
      portOccupier = parts.join(' · ');
      checks.push({
        id: 'port',
        label: `目标网页与网关端口检测 (:${webPort})`,
        status: 'warn',
        latencyMs: 1,
        detail: `端口 :${webPort} 已被其它进程占用 (${portOccupier})！请更换端口，或勾选「自动停止冲突服务」`,
      });
    }
  } else {
    portStatus = 'free';
    portOccupier = '';
    checks.push({
      id: 'port',
      label: `目标网页与网关端口检测 (:${webPort})`,
      status: 'pass',
      latencyMs: 1,
      detail: `端口 :${webPort} 空闲可用 (FREE)`,
    });
  }

  const proxyStackParts = [
    hasSystemd ? 'systemd 就绪' : '无 systemd (将使用后台守护)',
    hasNginx ? (isBaotaNginx ? 'Nginx 已安装 (宝塔面板环境)' : 'Nginx 已安装') : 'Nginx 未安装',
    hasCaddy ? 'Caddy 已安装' : 'Caddy 未安装',
    firewall,
  ];
  checks.push({
    id: 'env_stack',
    label: '守护进程与反向代理环境',
    status: 'pass',
    latencyMs: 1,
    detail: proxyStackParts.join(' · '),
  });

  const hostFacts = {
    user: kv.WHOAMI || sshUser,
    isRoot: kv.UID_NUM === '0',
    os: osDisplay,
    arch,
    cpuCores,
    memMb,
    memFreeMb,
    diskFreeGb,
    nodeVersion,
    hasNginx,
    isBaotaNginx,
    hasCaddy,
    hasSystemd,
    firewall,
    portStatus,
    portOccupier,
    portPid: portPid ? Number(portPid) : null,
    portUnit,
  };

  if (body.id || body.targetId) {
    await patchSavedTargetStatus(body.id || body.targetId, { lastTestStatus: 'ok' });
  }

  return {
    ok: true,
    rttMs,
    checks,
    hostFacts,
  };
}

/* ============================================================================
 * 7. 6-Stage Server Suite Deployment Engine (`POST /api/deploy`)
 * ========================================================================== */

const deployJobs = new Map();
const JOB_RETENTION_MS = 30 * 60 * 1000; // 30 minutes
const MAX_RETAINED_FINISHED_JOBS = 40;

function pruneFinishedJobs(jobMap) {
  const now = Date.now();
  const finishedEntries = [];
  for (const [id, j] of jobMap.entries()) {
    if (!j || j.status === 'running') continue;
    const finMs = j.finishedAtMs || j.createdAtMs || 0;
    if (finMs > 0 && now - finMs > JOB_RETENTION_MS) {
      jobMap.delete(id);
    } else {
      finishedEntries.push([id, finMs]);
    }
  }
  if (finishedEntries.length > MAX_RETAINED_FINISHED_JOBS) {
    finishedEntries.sort((a, b) => a[1] - b[1]);
    const toRemove = finishedEntries.length - MAX_RETAINED_FINISHED_JOBS;
    for (let i = 0; i < toRemove; i++) {
      jobMap.delete(finishedEntries[i][0]);
    }
  }
}

function createInitialStages() {
  return [
    { id: 'prepare', index: 1, title: '环境准备与 Node.js 运行时', status: 'pending', detail: '等待执行', durationMs: 0 },
    { id: 'upload', index: 2, title: '单包极速上传服务端与网页端', status: 'pending', detail: '等待执行', durationMs: 0 },
    { id: 'auth_config', index: 3, title: '写入管理员凭证与网关配置', status: 'pending', detail: '等待执行', durationMs: 0 },
    { id: 'service', index: 4, title: '启动 systemd 服务与防火墙放行', status: 'pending', detail: '等待执行', durationMs: 0 },
    { id: 'domain_proxy', index: 5, title: '域名与 HTTPS 反向代理配置', status: 'pending', detail: '等待执行', durationMs: 0 },
    { id: 'verify', index: 6, title: '本机到公网端到端可达性验收', status: 'pending', detail: '等待执行', durationMs: 0 },
  ];
}

function createDeployJob() {
  pruneFinishedJobs(deployJobs);
  const nowMs = Date.now();
  const jobId = `dep_${nowMs.toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const job = {
    jobId,
    status: 'running',
    createdAtMs: nowMs,
    finishedAtMs: null,
    startedAt: new Date(nowMs).toISOString(),
    finishedAt: null,
    currentStage: 'prepare',
    stages: createInitialStages(),
    logs: [],
    result: null,
    error: null,
    listeners: new Set(),
  };
  deployJobs.set(jobId, job);
  return job;
}

function serializeJob(job) {
  return {
    jobId: job.jobId,
    status: job.status,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    currentStage: job.currentStage,
    stages: job.stages,
    logs: job.logs,
    result: job.result,
    error: job.error,
  };
}

function notifyJobListeners(job) {
  if (!job.listeners || job.listeners.size === 0) return;
  const payload = `data: ${JSON.stringify(serializeJob(job))}\n\n`;
  for (const res of job.listeners) {
    try {
      res.write(payload);
    } catch {
      job.listeners.delete(res);
    }
  }
}

function jobLog(job, stageId, level, text, onCliLog) {
  const entry = {
    ts: new Date().toISOString(),
    stage: stageId,
    level,
    text: String(text || ''),
  };
  job.logs.push(entry);
  if (typeof onCliLog === 'function') {
    onCliLog(entry);
  }
  notifyJobListeners(job);
}

function updateJobStage(job, stageId, patch) {
  job.currentStage = stageId;
  const st = job.stages.find((s) => s.id === stageId);
  if (st) {
    Object.assign(st, patch);
  }
  notifyJobListeners(job);
}

function probePublicHttpUrl(targetUrl, timeoutMs = 6500) {
  return new Promise((resolve) => {
    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch (err) {
      resolve({ ok: false, statusCode: 0, body: '', error: err.message });
      return;
    }
    const client = parsed.protocol === 'https:' ? https : http;
    const start = Date.now();
    const req = client.request(
      targetUrl,
      {
        method: 'GET',
        timeout: timeoutMs,
        rejectUnauthorized: false,
        headers: {
          Accept: 'application/json',
          'User-Agent': `agent-nexus-deployer/${DEPLOYER_VERSION}`,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const bodyStr = Buffer.concat(chunks).toString('utf8');
          const statusCode = res.statusCode || 0;
          resolve({
            ok: statusCode >= 200 && statusCode < 400,
            statusCode,
            latencyMs: Math.max(1, Date.now() - start),
            body: bodyStr,
            error: null,
          });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, statusCode: 0, body: '', error: `Timeout after ${timeoutMs}ms` });
    });
    req.on('error', (err) => {
      resolve({ ok: false, statusCode: 0, body: '', error: `${err.code || 'ERR'}: ${err.message}` });
    });
    req.end();
  });
}

function generateStrongPassword(len = 14) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function buildPbkdf2AdminAuthRecord(username, password) {
  const saltBytes = crypto.randomBytes(16);
  const saltHex = saltBytes.toString('hex');
  // Hash using raw 16-byte salt buffer (exact match with server/server.mjs verifyAdminPassword)
  const hashHex = crypto.pbkdf2Sync(String(password), saltBytes, PBKDF2_ITERATIONS, 32, 'sha256').toString('hex');
  const now = new Date().toISOString();
  return {
    version: 1,
    username,
    kdf: 'PBKDF2-SHA256',
    algorithm: 'pbkdf2-sha256',
    digest: 'sha256',
    iterations: PBKDF2_ITERATIONS,
    saltHex,
    hashHex,
    salt: saltHex,
    hash: hashHex,
    passwordHash: hashHex,
    createdAt: now,
    updatedAt: now,
  };
}

function buildNginxVhostConfig({ domain, webPort, sslCertPath, sslKeyPath }) {
  const safeDomain = domain.replace(/[^a-z0-9.-]/gi, '');
  const mapVar = `$mcpr_upgrade_${safeDomain.replace(/[.-]/g, '_')}`;

  const proxyLocationBlock = [
    '    client_max_body_size 120m;',
    '',
    '    location / {',
    `        proxy_pass http://127.0.0.1:${webPort};`,
    '        proxy_http_version 1.1;',
    '        proxy_set_header Upgrade $http_upgrade;',
    `        proxy_set_header Connection ${mapVar};`,
    '        proxy_set_header Host $host;',
    '        proxy_set_header X-Real-IP $remote_addr;',
    '        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;',
    '        proxy_set_header X-Forwarded-Proto $scheme;',
    '        proxy_buffering off;',
    '        proxy_cache off;',
    '        proxy_read_timeout 3600s;',
    '        proxy_send_timeout 3600s;',
    '    }',
  ].join('\n');

  if (sslCertPath && sslKeyPath) {
    return [
      `# Managed by AgentNexus Deployer v${DEPLOYER_VERSION}`,
      `map $http_upgrade ${mapVar} {`,
      '    default upgrade;',
      "    ''      close;",
      '}',
      '',
      'server {',
      '    listen 80;',
      `    server_name ${safeDomain};`,
      '    return 301 https://$host$request_uri;',
      '}',
      '',
      'server {',
      '    listen 443 ssl;',
      `    server_name ${safeDomain};`,
      '',
      `    ssl_certificate ${sslCertPath};`,
      `    ssl_certificate_key ${sslKeyPath};`,
      '    ssl_protocols TLSv1.2 TLSv1.3;',
      '    ssl_session_cache shared:MCPRSSL:10m;',
      '    ssl_session_timeout 10m;',
      '',
      proxyLocationBlock,
      '}',
      '',
    ].join('\n');
  }

  return [
    `# Managed by AgentNexus Deployer v${DEPLOYER_VERSION}`,
    `map $http_upgrade ${mapVar} {`,
    '    default upgrade;',
    "    ''      close;",
    '}',
    '',
    'server {',
    '    listen 80;',
    `    server_name ${safeDomain};`,
    '',
    proxyLocationBlock,
    '}',
    '',
  ].join('\n');
}

async function executeDeploymentPipeline(job, rawBody, onCliLog = null) {
  let activeStage = 'prepare';
  let localTempDir = null;

  try {
    const body = await resolveTargetSecrets(rawBody);
    const { host, sshUser, sshPort } = validateSshTarget(body);
    const webPort = Number(body.webPort) || 8443;
    if (!Number.isInteger(webPort) || webPort < 1 || webPort > 65535 || webPort === sshPort) {
      throw new HttpError(400, `无效的网页与网关端口: ${webPort}（不可与 SSH 端口 ${sshPort} 相同）`);
    }

    const deployRoot = String(body.deployRoot || '/opt/mcp-relay')
      .replace(/[\r\n\0'"`;$&|<>#]+/g, '')
      .trim()
      .replace(/\/+$/, '') || '/opt/mcp-relay';
    if (!deployRoot.startsWith('/')) {
      throw new HttpError(400, '服务端安装目录必须为以 / 开头的 Linux 绝对路径');
    }
    const nodeName = sanitizeNodeName(body.name || host, host);
    const adminUser = sanitizeNodeName(body.adminUser || 'admin', 'admin');
    const resetAdminAuth = body.resetAdminAuth === true;
    let adminPass = String(body.adminPass || '').trim();
    let adminPassGenerated = false;
    if (!adminPass) {
      adminPass = generateStrongPassword(14);
      adminPassGenerated = true;
    }
    if (adminPass.length < 6) {
      throw new HttpError(400, '网页端管理员密码长度至少需要 6 位');
    }

    const domain = cleanDomainInput(body.domain || '');
    const proxyMode = domain
      ? (['direct', 'nginx', 'caddy'].includes(body.proxyMode) ? body.proxyMode : 'direct')
      : 'direct';
    const killPortConflict = Boolean(body.killPortConflict);
    const customToken = String(body.customToken || '').replace(/[\r\n\0#'" ]+/g, '').trim();

    // Resolve real IP/hostname if `host` is an alias in ~/.ssh/config
    let publicHost = host;
    try {
      const imported = importLocalSshConfig();
      const aliasHit = imported.hosts.find((h) => h.alias === host && h.host);
      if (aliasHit && aliasHit.host) {
        publicHost = aliasHit.host;
      }
    } catch {
      // keep host
    }

    /* ----------------------------------------------------------------------
     * STAGE 1: prepare — SSH connect, mkdirs, ensure Node.js >= 18 (v22.14.0)
     * -------------------------------------------------------------------- */
    activeStage = 'prepare';
    let stageStart = Date.now();
    updateJobStage(job, 'prepare', { status: 'running', detail: `正在连接 ${sshUser}@${host}:${sshPort}...` });
    jobLog(job, 'prepare', 'info', `正在建立 SSH 连接: ${sshUser}@${host}:${sshPort}，部署目录: ${deployRoot}`, onCliLog);

    const stage1Script = [
      'set -e',
      'export PATH=$PATH:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$HOME/.local/node22/bin',
      'SUDO=""',
      'if [ "$(id -u)" != "0" ]; then',
      '  if command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null; then',
      '    SUDO="sudo -n"',
      '  fi',
      'fi',
      `$SUDO mkdir -p ${sshShellQuote(`${deployRoot}/server`)} ${sshShellQuote(`${deployRoot}/web`)} ${sshShellQuote(`${deployRoot}/instances`)}`,
      'NODE_BIN="$(command -v node || true)"',
      'NODE_MAJOR=0',
      'if [ -n "$NODE_BIN" ]; then',
      '  NODE_MAJOR="$($NODE_BIN -v 2>/dev/null | sed -E \'s/^v([0-9]+).*/\\1/\' || echo 0)"',
      'fi',
      'AUTO_INSTALLED="false"',
      'if [ -z "$NODE_BIN" ] || [ "${NODE_MAJOR:-0}" -lt 18 ] 2>/dev/null; then',
      '  ARCH="$(uname -m)"',
      '  case "$ARCH" in',
      '    x86_64|amd64) NARCH="x64" ;;',
      '    aarch64|arm64) NARCH="arm64" ;;',
      '    *) echo "ERR_UNSUPPORTED_ARCH=$ARCH"; exit 11 ;;',
      '  esac',
      `  NVER="${AUTO_NODE_LTS_VER}"`,
      '  TARBALL_GZ="node-${NVER}-linux-${NARCH}.tar.gz"',
      '  TMP_TAR="/tmp/mcpr-${TARBALL_GZ}"',
      '  rm -f "$TMP_TAR"',
      '  if ! curl -fsSL --connect-timeout 10 --max-time 120 "https://npmmirror.com/mirrors/node/${NVER}/${TARBALL_GZ}" -o "$TMP_TAR" 2>/dev/null; then',
      '    curl -fsSL --connect-timeout 12 --max-time 180 "https://nodejs.org/dist/${NVER}/${TARBALL_GZ}" -o "$TMP_TAR"',
      '  fi',
      '  if [ "$(id -u)" = "0" ] || [ -n "$SUDO" ]; then',
      '    $SUDO mkdir -p /usr/local',
      '    $SUDO tar -xzf "$TMP_TAR" -C /usr/local --strip-components=1',
      '    NODE_BIN="/usr/local/bin/node"',
      '  else',
      '    mkdir -p "$HOME/.local/node22"',
      '    tar -xzf "$TMP_TAR" -C "$HOME/.local/node22" --strip-components=1',
      '    NODE_BIN="$HOME/.local/node22/bin/node"',
      '  fi',
      '  rm -f "$TMP_TAR"',
      '  AUTO_INSTALLED="true"',
      'fi',
      'read_env_token() {',
      '  _f="$1"',
      '  _v=""',
      '  if [ -r "$_f" ]; then',
      '    _v=$(grep -E "^MCP_RELAY_TOKEN=" "$_f" 2>/dev/null | head -n 1 | cut -d= -f2- || true)',
      '  elif [ -n "$SUDO" ] && $SUDO test -f "$_f" 2>/dev/null; then',
      '    _v=$($SUDO grep -E "^MCP_RELAY_TOKEN=" "$_f" 2>/dev/null | head -n 1 | cut -d= -f2- || true)',
      '  fi',
      '  printf "%s" "$_v" | tr -d \'\\r\\n"\\047 \'',
      '}',
      `EXISTING_TOKEN="$(read_env_token ${sshShellQuote(`${deployRoot}/server.env`)})"`,
      'if [ -z "$EXISTING_TOKEN" ]; then',
      '  EXISTING_TOKEN="$(read_env_token /etc/mcp-relay/server.env)"',
      'fi',
      'if [ -z "$EXISTING_TOKEN" ]; then',
      '  EXISTING_TOKEN="$(read_env_token /etc/mcp-relay/agent.env)"',
      'fi',
      'if [ -z "$EXISTING_TOKEN" ]; then',
      `  EXISTING_TOKEN="$(read_env_token ${sshShellQuote(`${deployRoot}/agent.env`)})"`,
      'fi',
      'if [ -z "$EXISTING_TOKEN" ]; then',
      `  _ACFG=${sshShellQuote(`${deployRoot}/agent-config.json`)}`,
      '  if [ -r "$_ACFG" ]; then',
      '    EXISTING_TOKEN=$("$NODE_BIN" -e \'try{const c=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));if(c&&c.token)process.stdout.write(String(c.token).trim())}catch{}\' "$_ACFG" 2>/dev/null || true)',
      '  elif [ -n "$SUDO" ] && $SUDO test -f "$_ACFG" 2>/dev/null; then',
      '    EXISTING_TOKEN=$($SUDO cat "$_ACFG" 2>/dev/null | "$NODE_BIN" -e \'try{const c=JSON.parse(require("fs").readFileSync(0,"utf8"));if(c&&c.token)process.stdout.write(String(c.token).trim())}catch{}\' 2>/dev/null || true)',
      '  fi',
      'fi',
      'EXISTING_ADMIN_AUTH="false"',
      'EXISTING_ADMIN_USER=""',
      `_AAUTH=${sshShellQuote(`${deployRoot}/admin-auth.json`)}`,
      'if [ -s "$_AAUTH" ]; then',
      '  EXISTING_ADMIN_AUTH="true"',
      'elif [ -n "$SUDO" ] && $SUDO test -s "$_AAUTH" 2>/dev/null; then',
      '  EXISTING_ADMIN_AUTH="true"',
      'fi',
      'if [ "$EXISTING_ADMIN_AUTH" = "true" ]; then',
      '  if [ -r "$_AAUTH" ]; then',
      '    EXISTING_ADMIN_USER=$("$NODE_BIN" -e \'try{const c=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));if(c&&c.username)process.stdout.write(String(c.username).trim())}catch{}\' "$_AAUTH" 2>/dev/null || true)',
      '  elif [ -n "$SUDO" ]; then',
      '    EXISTING_ADMIN_USER=$($SUDO cat "$_AAUTH" 2>/dev/null | "$NODE_BIN" -e \'try{const c=JSON.parse(require("fs").readFileSync(0,"utf8"));if(c&&c.username)process.stdout.write(String(c.username).trim())}catch{}\' 2>/dev/null || true)',
      '  fi',
      'fi',
      'SSL_FOUND="none"',
      ...(domain
        ? [
            `if [ -f ${sshShellQuote(`/www/server/panel/vhost/cert/${domain}/fullchain.pem`)} ] && [ -f ${sshShellQuote(`/www/server/panel/vhost/cert/${domain}/privkey.pem`)} ]; then`,
            '  SSL_FOUND="baota"',
            `elif [ -f ${sshShellQuote(`/etc/letsencrypt/live/${domain}/fullchain.pem`)} ] && [ -f ${sshShellQuote(`/etc/letsencrypt/live/${domain}/privkey.pem`)} ]; then`,
            '  SSL_FOUND="letsencrypt"',
            'fi',
          ]
        : []),
      'echo "NODE_BIN=$NODE_BIN"',
      'echo "NODE_VER=$($NODE_BIN -v)"',
      'echo "AUTO_INSTALLED=$AUTO_INSTALLED"',
      'echo "EXISTING_TOKEN=$EXISTING_TOKEN"',
      'echo "EXISTING_ADMIN_AUTH=$EXISTING_ADMIN_AUTH"',
      'echo "EXISTING_ADMIN_USER=$EXISTING_ADMIN_USER"',
      'echo "SSL_FOUND=$SSL_FOUND"',
    ].join('\n');

    const prepRes = await execRemoteSsh(body, stage1Script, 210_000);
    if (!prepRes.ok) {
      throw new Error(`阶段 1 环境准备失败: ${formatFriendlySshError(prepRes.stderr || prepRes.stdout || prepRes.error, body.authType)}`);
    }
    const prepKv = parseSshKv(prepRes.stdout);
    const nodeBin = prepKv.NODE_BIN || '/usr/local/bin/node';
    const nodeVer = prepKv.NODE_VER || AUTO_NODE_LTS_VER;
    if (prepKv.AUTO_INSTALLED === 'true') {
      jobLog(job, 'prepare', 'ok', `已自动下载并安装官方 Node.js ${nodeVer} (${nodeBin})`, onCliLog);
    } else {
      jobLog(job, 'prepare', 'ok', `远端 Node.js 运行时已就绪: ${nodeVer} (${nodeBin})`, onCliLog);
    }
    updateJobStage(job, 'prepare', {
      status: 'done',
      detail: `${prepKv.AUTO_INSTALLED === 'true' ? '已自动安装 ' : ''}Node ${nodeVer} · 目录已就绪`,
      durationMs: Date.now() - stageStart,
    });

    /* ----------------------------------------------------------------------
     * STAGE 2: upload — Pack embedded payload into single .tar.gz + 1 SCP!
     * -------------------------------------------------------------------- */
    activeStage = 'upload';
    stageStart = Date.now();
    const payload = loadPayloadFiles();
    const hasServerEntry = payload.files.some((f) => f.relPath === 'server/server.mjs');
    const hasWebEntry = payload.files.some((f) => f.relPath === 'web/index.html');
    if (!hasServerEntry || !hasWebEntry) {
      throw new Error('内置部署包不完整：缺少 server/server.mjs 或 web/index.html');
    }

    updateJobStage(job, 'upload', {
      status: 'running',
      detail: `正在打包 ${payload.files.length} 个服务端与网页文件...`,
    });

    localTempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'mcpr-payload-'));
    const tarGzBuf = buildPayloadTarGzBuffer(payload.files);
    const localTarPath = path.join(localTempDir, 'mcpr-suite-payload.tar.gz');
    await fsp.writeFile(localTarPath, tarGzBuf);
    const sizeKb = (tarGzBuf.length / 1024).toFixed(1);

    const remoteTmpTar = `/tmp/mcpr-suite-${job.jobId}.tar.gz`;
    jobLog(
      job,
      'upload',
      'info',
      `已离线打包 ${payload.files.length} 个文件 (${sizeKb} KB .tar.gz)，正在通过单次 SCP 直传至服务器...`,
      onCliLog
    );

    const scpRes = await execRemoteScpUpload(body, localTarPath, remoteTmpTar, 120_000);
    if (!scpRes.ok) {
      throw new Error(`阶段 2 SCP 上传失败: ${formatFriendlySshError(scpRes.stderr || scpRes.error, body.authType)}`);
    }

    const extractScript = [
      'set -e',
      'SUDO=""',
      'if [ "$(id -u)" != "0" ] && command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null; then SUDO="sudo -n"; fi',
      `$SUDO tar --no-same-owner --no-same-permissions -xzf ${sshShellQuote(remoteTmpTar)} -C ${sshShellQuote(deployRoot)}`,
      `rm -f ${sshShellQuote(remoteTmpTar)}`,
      `$SUDO test -f ${sshShellQuote(`${deployRoot}/server/server.mjs`)}`,
      `$SUDO test -f ${sshShellQuote(`${deployRoot}/web/index.html`)}`,
      'echo "EXTRACT_OK=true"',
    ].join('\n');

    const extRes = await execRemoteSsh(body, extractScript, 30_000);
    if (!extRes.ok || !extRes.stdout.includes('EXTRACT_OK=true')) {
      throw new Error(`阶段 2 解压套件失败: ${(extRes.stderr || extRes.stdout || 'tar extract failed').trim()}`);
    }

    jobLog(
      job,
      'upload',
      'ok',
      `单包 SCP 上传并解压完成：${payload.files.length} 个文件 (${sizeKb} KB) -> ${deployRoot}/{server,web}`,
      onCliLog
    );
    updateJobStage(job, 'upload', {
      status: 'done',
      detail: `单包直传 ${payload.files.length} 个文件 (${sizeKb} KB, ${scpRes.durationMs} ms)`,
      durationMs: Date.now() - stageStart,
    });

    /* ----------------------------------------------------------------------
     * STAGE 3: auth_config — PBKDF2-SHA256 admin-auth.json + /etc/mcp-relay/server.env
     * -------------------------------------------------------------------- */
    activeStage = 'auth_config';
    stageStart = Date.now();
    updateJobStage(job, 'auth_config', {
      status: 'running',
      detail: `正在生成 PBKDF2-SHA256 管理员密钥与网关配置...`,
    });

    const preservedToken = String(prepKv.EXISTING_TOKEN || '').trim().replace(/^["']|["']$/g, '');
    const gatewayToken =
      customToken ||
      preservedToken ||
      `mcpr_live_${crypto.randomBytes(16).toString('hex')}`;

    let publicUrl;
    if (domain) {
      if (proxyMode === 'caddy') {
        publicUrl = `https://${domain}`;
      } else if (proxyMode === 'nginx') {
        publicUrl = prepKv.SSL_FOUND && prepKv.SSL_FOUND !== 'none' ? `https://${domain}` : `http://${domain}`;
      } else {
        publicUrl = `http://${domain}:${webPort}`;
      }
    } else {
      const formattedHost = publicHost.includes(':') && !publicHost.startsWith('[') ? `[${publicHost}]` : publicHost;
      publicUrl = `http://${formattedHost}:${webPort}`;
    }

    const hasExistingAdminAuth = prepKv.EXISTING_ADMIN_AUTH === 'true';
    const preserveAdminAuth = hasExistingAdminAuth && !resetAdminAuth;
    const effectiveAdminUser =
      preserveAdminAuth && prepKv.EXISTING_ADMIN_USER
        ? sanitizeNodeName(prepKv.EXISTING_ADMIN_USER, adminUser)
        : adminUser;

    const adminAuthRecord = buildPbkdf2AdminAuthRecord(effectiveAdminUser, adminPass);
    const adminAuthB64 = Buffer.from(JSON.stringify(adminAuthRecord, null, 2) + '\n', 'utf8').toString('base64');

    const formatEnvVal = (val) => (/\s/.test(val) ? `"${val}"` : val);
    const serverEnvContent = [
      `MCP_RELAY_NODE_ID=${formatEnvVal(nodeName)}`,
      'MCP_RELAY_HOST=0.0.0.0',
      `MCP_RELAY_PORT=${webPort}`,
      `MCP_RELAY_TOKEN=${gatewayToken}`,
      `MCP_RELAY_ROOT=${deployRoot}`,
      `MCP_RELAY_WEB_DIR=${deployRoot}/web`,
      `MCP_RELAY_PUBLIC_URL=${publicUrl}`,
      `MCP_RELAY_AUTH_USER=${formatEnvVal(effectiveAdminUser)}`,
      'MCP_RELAY_CORS_ORIGIN=*',
    ].join('\n') + '\n';
    const serverEnvB64 = Buffer.from(serverEnvContent, 'utf8').toString('base64');

    const adminAuthPathQuoted = sshShellQuote(`${deployRoot}/admin-auth.json`);
    const stage3Script = [
      'set -e',
      'SUDO=""',
      'if [ "$(id -u)" != "0" ] && command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null; then SUDO="sudo -n"; fi',
      ...(resetAdminAuth
        ? [
            `echo ${sshShellQuote(adminAuthB64)} | base64 -d | $SUDO tee ${adminAuthPathQuoted} >/dev/null`,
            `$SUDO chmod 600 ${adminAuthPathQuoted}`,
            'echo "ADMIN_AUTH_ACTION=reset"',
          ]
        : [
            `if [ -s ${adminAuthPathQuoted} ] || { [ -n "$SUDO" ] && $SUDO test -s ${adminAuthPathQuoted} 2>/dev/null; }; then`,
            '  echo "ADMIN_AUTH_ACTION=preserved"',
            'else',
            `  echo ${sshShellQuote(adminAuthB64)} | base64 -d | $SUDO tee ${adminAuthPathQuoted} >/dev/null`,
            `  $SUDO chmod 600 ${adminAuthPathQuoted}`,
            '  echo "ADMIN_AUTH_ACTION=created"',
            'fi',
          ]),
      `echo ${sshShellQuote(serverEnvB64)} | base64 -d | $SUDO tee ${sshShellQuote(`${deployRoot}/server.env`)} >/dev/null`,
      `$SUDO chmod 600 ${sshShellQuote(`${deployRoot}/server.env`)}`,
      '$SUDO mkdir -p /etc/mcp-relay 2>/dev/null || true',
      `if [ -d /etc/mcp-relay ]; then`,
      `  echo ${sshShellQuote(serverEnvB64)} | base64 -d | $SUDO tee /etc/mcp-relay/server.env >/dev/null`,
      '  $SUDO chmod 600 /etc/mcp-relay/server.env',
      'fi',
      'echo "AUTH_CONFIG_OK=true"',
    ].join('\n');

    const authCfgRes = await execRemoteSsh(body, stage3Script, 25_000);
    if (!authCfgRes.ok || !authCfgRes.stdout.includes('AUTH_CONFIG_OK=true')) {
      throw new Error(`阶段 3 写入配置失败: ${(authCfgRes.stderr || authCfgRes.stdout || 'write failed').trim()}`);
    }
    const authCfgKv = parseSshKv(authCfgRes.stdout);
    const actualAdminPreserved = authCfgKv.ADMIN_AUTH_ACTION === 'preserved' || preserveAdminAuth;

    jobLog(
      job,
      'auth_config',
      'ok',
      actualAdminPreserved
        ? `已安全保留目标服务器现有管理员凭证 (${effectiveAdminUser} / admin-auth.json) 与网关配置 (${preservedToken && !customToken ? '已保留原有网关 Token' : '已更新网关 Token'})`
        : `已写入 PBKDF2-SHA256 (120,000 次迭代) 管理员凭证 (${effectiveAdminUser}) 与 /etc/mcp-relay/server.env (${preservedToken && !customToken ? '已保留原有网关 Token' : '已生成全新网关 Token'})`,
      onCliLog
    );
    updateJobStage(job, 'auth_config', {
      status: 'done',
      detail: `${actualAdminPreserved ? `保留管理员 ${effectiveAdminUser}` : `管理员 ${effectiveAdminUser}`} · PUBLIC_URL=${publicUrl}`,
      durationMs: Date.now() - stageStart,
    });

    /* ----------------------------------------------------------------------
     * STAGE 4: service — Resolve port conflict, systemd mcp-relay.service, firewall, local check
     * -------------------------------------------------------------------- */
    activeStage = 'service';
    stageStart = Date.now();
    updateJobStage(job, 'service', {
      status: 'running',
      detail: `正在注册并启动 mcp-relay.service (:${webPort})...`,
    });

    const systemdUnitContent = [
      '[Unit]',
      `Description=AgentNexus Server & Web Workbench (${nodeName})`,
      'After=network-online.target',
      'Wants=network-online.target',
      '',
      '[Service]',
      'Type=simple',
      'Environment=PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
      'EnvironmentFile=/etc/mcp-relay/server.env',
      `WorkingDirectory=${deployRoot}`,
      `ExecStart=${nodeBin} ${deployRoot}/server/server.mjs`,
      'Restart=always',
      'RestartSec=3',
      'LimitNOFILE=65535',
      '',
      '[Install]',
      'WantedBy=multi-user.target',
      '',
    ].join('\n');
    const unitB64 = Buffer.from(systemdUnitContent, 'utf8').toString('base64');
    const loginPayloadB64 = Buffer.from(
      JSON.stringify({ username: effectiveAdminUser, password: adminPass }),
      'utf8'
    ).toString('base64');

    const stage4Script = [
      'set -e',
      'export PATH=$PATH:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
      'SUDO=""',
      'if [ "$(id -u)" != "0" ] && command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null; then SUDO="sudo -n"; fi',
      // Stop legacy mcp-relay-agent.service if present
      'if command -v systemctl >/dev/null 2>&1; then',
      '  if systemctl list-unit-files 2>/dev/null | grep -q "^mcp-relay-agent.service"; then',
      '    $SUDO systemctl stop mcp-relay-agent.service 2>/dev/null || true',
      '    $SUDO systemctl disable mcp-relay-agent.service 2>/dev/null || true',
      '    echo "STOPPED_LEGACY=true"',
      '  fi',
      'fi',
      // Optional port conflict cleanup (never touch sshd!)
      ...(killPortConflict
        ? [
            `CONFLICT_LINE=$($SUDO ss -H -tlnp "sport = :${webPort}" 2>/dev/null | head -n 1 || true)`,
            `if [ -z "$CONFLICT_LINE" ]; then CONFLICT_LINE=$($SUDO ss -tlnp 2>/dev/null | grep -E ":${webPort}[[:space:]]" | head -n 1 || true); fi`,
            'if [ -n "$CONFLICT_LINE" ]; then',
            '  CPID=$(printf "%s" "$CONFLICT_LINE" | sed -nE \'s/.*pid=([0-9]+).*/\\1/p\')',
            '  if [ -n "$CPID" ]; then',
            '    CARGS=$($SUDO ps -p "$CPID" -o args= 2>/dev/null || true)',
            '    CUNIT=$($SUDO systemctl status "$CPID" 2>/dev/null | head -n 1 | sed -nE \'s/^[^A-Za-z0-9]*([A-Za-z0-9_.@-]+\\.service).*/\\1/p\' || true)',
            '    case "$CUNIT" in',
            '      mcp-relay.service|ssh.service|sshd.service) ;;',
            '      *.service)',
            '        $SUDO systemctl stop "$CUNIT" 2>/dev/null || true',
            '        $SUDO systemctl disable "$CUNIT" 2>/dev/null || true',
            '        echo "KILLED_CONFLICT_UNIT=$CUNIT"',
            '        ;;',
            '    esac',
            '    if ! printf "%s" "$CARGS" | grep -q "sshd"; then',
            '      $SUDO kill -TERM "$CPID" 2>/dev/null || true',
            '      sleep 0.5',
            '    fi',
            '  fi',
            'fi',
          ]
        : []),
      'SERVICE_MODE="nohup"',
      'if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then',
      `  echo ${sshShellQuote(unitB64)} | base64 -d | $SUDO tee /etc/systemd/system/mcp-relay.service >/dev/null`,
      '  $SUDO systemctl daemon-reload',
      '  $SUDO systemctl enable mcp-relay.service >/dev/null 2>&1 || true',
      '  $SUDO systemctl restart mcp-relay.service',
      '  SERVICE_MODE="systemd"',
      'else',
      `  $SUDO pkill -f "${deployRoot}/server/server.mjs" 2>/dev/null || true`,
      '  sleep 0.5',
      `  ( set -a; . ${sshShellQuote(`${deployRoot}/server.env`)}; set +a; nohup ${sshShellQuote(nodeBin)} ${sshShellQuote(`${deployRoot}/server/server.mjs`)} > ${sshShellQuote(`${deployRoot}/mcp-relay.log`)} 2>&1 < /dev/null & )`,
      '  SERVICE_MODE="nohup"',
      'fi',
      // Open firewall ports if ufw or firewalld is active
      'if command -v ufw >/dev/null 2>&1 && $SUDO ufw status 2>/dev/null | grep -q "Status: active"; then',
      `  $SUDO ufw allow ${webPort}/tcp >/dev/null 2>&1 || true`,
      ...(domain && proxyMode !== 'direct'
        ? [
            '  $SUDO ufw allow 80/tcp >/dev/null 2>&1 || true',
            '  $SUDO ufw allow 443/tcp >/dev/null 2>&1 || true',
          ]
        : []),
      '  echo "FW_OPENED=ufw"',
      'elif command -v firewall-cmd >/dev/null 2>&1 && [ "$($SUDO firewall-cmd --state 2>/dev/null || true)" = "running" ]; then',
      `  $SUDO firewall-cmd --permanent --add-port=${webPort}/tcp >/dev/null 2>&1 || true`,
      ...(domain && proxyMode !== 'direct'
        ? [
            '  $SUDO firewall-cmd --permanent --add-port=80/tcp >/dev/null 2>&1 || true',
            '  $SUDO firewall-cmd --permanent --add-port=443/tcp >/dev/null 2>&1 || true',
          ]
        : []),
      '  $SUDO firewall-cmd --reload >/dev/null 2>&1 || true',
      '  echo "FW_OPENED=firewalld"',
      'fi',
      // Verify local HTTP endpoint (up to 8 attempts)
      'LOCAL_OK="false"',
      'PUB_INFO=""',
      'for i in 1 2 3 4 5 6 7 8; do',
      `  PUB_INFO=$(curl -fsS --max-time 3 http://127.0.0.1:${webPort}/api/public-info 2>/dev/null || true)`,
      '  if [ -n "$PUB_INFO" ]; then LOCAL_OK="true"; break; fi',
      `  HEALTH_FALLBACK=$(curl -fsS --max-time 3 -H ${sshShellQuote(`Authorization: Bearer ${gatewayToken}`)} http://127.0.0.1:${webPort}/api/health 2>/dev/null || true)`,
      '  if [ -n "$HEALTH_FALLBACK" ]; then LOCAL_OK="true"; PUB_INFO="$HEALTH_FALLBACK"; break; fi',
      '  sleep 1',
      'done',
      // Verify admin login works end-to-end when newly created or explicitly reset (never wipe preserved admin-auth.json!)
      ...(!actualAdminPreserved
        ? [
            'if [ "$LOCAL_OK" = "true" ]; then',
            `  LOGIN_PAYLOAD=$(echo ${sshShellQuote(loginPayloadB64)} | base64 -d)`,
            `  LOGIN_CODE=$(curl -s -o /dev/null -w "%{http_code}" --max-time 3 -X POST -H "Content-Type: application/json" -d "$LOGIN_PAYLOAD" http://127.0.0.1:${webPort}/api/auth/login 2>/dev/null || echo 000)`,
            '  if [ "$LOGIN_CODE" = "401" ] || [ "$LOGIN_CODE" = "403" ]; then',
            `    $SUDO rm -f ${sshShellQuote(`${deployRoot}/admin-auth.json`)}`,
            '    if [ "$SERVICE_MODE" = "systemd" ]; then $SUDO systemctl restart mcp-relay.service; sleep 1; fi',
            `    curl -fsS --max-time 4 -X POST -H "Content-Type: application/json" -d "$LOGIN_PAYLOAD" http://127.0.0.1:${webPort}/api/auth/setup >/dev/null 2>&1 || true`,
            `    $SUDO chmod 600 ${sshShellQuote(`${deployRoot}/admin-auth.json`)} 2>/dev/null || true`,
            '  fi',
            'fi',
          ]
        : []),
      'echo "SERVICE_MODE=$SERVICE_MODE"',
      'echo "LOCAL_OK=$LOCAL_OK"',
      'echo "PUB_INFO=$PUB_INFO"',
      'if [ "$LOCAL_OK" != "true" ] && [ "$SERVICE_MODE" = "systemd" ]; then',
      '  $SUDO journalctl -u mcp-relay.service -n 25 --no-pager 2>&1 || true',
      'fi',
    ].join('\n');

    const svcRes = await execRemoteSsh(body, stage4Script, 45_000);
    const svcKv = parseSshKv(svcRes.stdout);
    if (svcKv.KILLED_CONFLICT_UNIT) {
      jobLog(job, 'service', 'warn', `已自动停止并禁用占用端口的旧服务: ${svcKv.KILLED_CONFLICT_UNIT}`, onCliLog);
    }
    if (svcKv.STOPPED_LEGACY === 'true') {
      jobLog(job, 'service', 'info', '已平滑停用旧版 mcp-relay-agent.service 并切换至全新 mcp-relay.service', onCliLog);
    }
    if (!svcRes.ok || svcKv.LOCAL_OK !== 'true') {
      const tail = String(svcRes.stderr || svcRes.stdout || '').trim().split(/\r?\n/).slice(-8).join(' | ');
      throw new Error(`阶段 4 服务启动或本机健康检查失败 (127.0.0.1:${webPort}): ${tail || '无响应'}`);
    }

    jobLog(
      job,
      'service',
      'ok',
      `守护服务 (${svcKv.SERVICE_MODE || 'systemd'}) 已启动并通过 http://127.0.0.1:${webPort}/api/public-info 健康校验`,
      onCliLog
    );
    updateJobStage(job, 'service', {
      status: 'done',
      detail: `${svcKv.SERVICE_MODE || 'systemd'} 运行中 · 127.0.0.1:${webPort} 200 OK`,
      durationMs: Date.now() - stageStart,
    });

    /* ----------------------------------------------------------------------
     * STAGE 5: domain_proxy — Optional Nginx (Standard / Baota) or Caddy HTTPS
     * -------------------------------------------------------------------- */
    activeStage = 'domain_proxy';
    stageStart = Date.now();

    if (!domain || proxyMode === 'direct') {
      jobLog(job, 'domain_proxy', 'info', `当前使用直连模式 (${publicUrl})，跳过 Nginx / Caddy 反向代理配置`, onCliLog);
      updateJobStage(job, 'domain_proxy', {
        status: 'skipped',
        detail: '直连模式 (未启用 Nginx/Caddy 反代)',
        durationMs: 0,
      });
    } else if (proxyMode === 'nginx') {
      updateJobStage(job, 'domain_proxy', {
        status: 'running',
        detail: `正在为域名 ${domain} 配置 Nginx 反向代理...`,
      });

      let sslCertPath = '';
      let sslKeyPath = '';
      if (prepKv.SSL_FOUND === 'baota') {
        sslCertPath = `/www/server/panel/vhost/cert/${domain}/fullchain.pem`;
        sslKeyPath = `/www/server/panel/vhost/cert/${domain}/privkey.pem`;
      } else if (prepKv.SSL_FOUND === 'letsencrypt') {
        sslCertPath = `/etc/letsencrypt/live/${domain}/fullchain.pem`;
        sslKeyPath = `/etc/letsencrypt/live/${domain}/privkey.pem`;
      }

      const nginxConfText = buildNginxVhostConfig({
        domain,
        webPort,
        sslCertPath,
        sslKeyPath,
      });
      const nginxConfB64 = Buffer.from(nginxConfText, 'utf8').toString('base64');

      const nginxScript = [
        'set -e',
        'export PATH=$PATH:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
        'SUDO=""',
        'if [ "$(id -u)" != "0" ] && command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null; then SUDO="sudo -n"; fi',
        'NGX_BIN=""',
        'if [ -x /www/server/nginx/sbin/nginx ]; then NGX_BIN="/www/server/nginx/sbin/nginx"; elif command -v nginx >/dev/null 2>&1; then NGX_BIN="$(command -v nginx)"; fi',
        'if [ -z "$NGX_BIN" ]; then',
        '  if command -v apt-get >/dev/null 2>&1; then',
        '    $SUDO env DEBIAN_FRONTEND=noninteractive apt-get update -y >/dev/null 2>&1 || true',
        '    $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y nginx >/dev/null',
        '  elif command -v dnf >/dev/null 2>&1; then',
        '    $SUDO dnf install -y nginx >/dev/null',
        '  elif command -v yum >/dev/null 2>&1; then',
        '    $SUDO yum install -y nginx >/dev/null',
        '  fi',
        '  NGX_BIN="$(command -v nginx || echo "")"',
        'fi',
        'if [ -z "$NGX_BIN" ]; then echo "ERR_NO_NGINX=true"; exit 21; fi',
        'if [ -d /www/server/panel/vhost/nginx ]; then',
        `  CONF_PATH="/www/server/panel/vhost/nginx/mcp-relay-${domain}.conf"`,
        'else',
        '  $SUDO mkdir -p /etc/nginx/conf.d',
        `  CONF_PATH="/etc/nginx/conf.d/mcp-relay-${domain}.conf"`,
        'fi',
        `echo ${sshShellQuote(nginxConfB64)} | base64 -d | $SUDO tee "$CONF_PATH" >/dev/null`,
        '$SUDO "$NGX_BIN" -t',
        'if ! $SUDO "$NGX_BIN" -s reload 2>/dev/null; then',
        '  if command -v systemctl >/dev/null 2>&1; then',
        '    $SUDO systemctl enable nginx >/dev/null 2>&1 || true',
        '    $SUDO systemctl restart nginx',
        '  else',
        '    $SUDO "$NGX_BIN"',
        '  fi',
        'fi',
        'echo "NGX_CONF_PATH=$CONF_PATH"',
        'echo "NGX_OK=true"',
      ].join('\n');

      const ngxRes = await execRemoteSsh(body, nginxScript, 90_000);
      if (!ngxRes.ok || !ngxRes.stdout.includes('NGX_OK=true')) {
        throw new Error(`阶段 5 Nginx 配置或重载失败: ${(ngxRes.stderr || ngxRes.stdout || 'nginx -t failed').trim()}`);
      }
      const ngxKv = parseSshKv(ngxRes.stdout);
      const sslNote = sslCertPath ? `已自动挂载 SSL 证书 (${sslCertPath})` : '未检测到现成证书，已启用 HTTP :80 反代';
      jobLog(job, 'domain_proxy', 'ok', `Nginx 反向代理已生效 (${ngxKv.NGX_CONF_PATH || ''}) · ${sslNote}`, onCliLog);
      updateJobStage(job, 'domain_proxy', {
        status: 'done',
        detail: `Nginx 已重载 · ${publicUrl}`,
        durationMs: Date.now() - stageStart,
      });
    } else if (proxyMode === 'caddy') {
      updateJobStage(job, 'domain_proxy', {
        status: 'running',
        detail: `正在为域名 ${domain} 配置 Caddy 自动 HTTPS...`,
      });

      const caddyBlock = [
        `# BEGIN MCP-RELAY ${domain}`,
        `${domain} {`,
        '    request_body {',
        '        max_size 120MB',
        '    }',
        `    reverse_proxy 127.0.0.1:${webPort} {`,
        '        flush_interval -1',
        '    }',
        '}',
        `# END MCP-RELAY ${domain}`,
      ].join('\n');
      const caddyBlockB64 = Buffer.from(caddyBlock + '\n', 'utf8').toString('base64');

      const caddyScript = [
        'set -e',
        'export PATH=$PATH:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
        'SUDO=""',
        'if [ "$(id -u)" != "0" ] && command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null; then SUDO="sudo -n"; fi',
        'if ! command -v caddy >/dev/null 2>&1; then',
        '  if command -v apt-get >/dev/null 2>&1; then',
        '    $SUDO env DEBIAN_FRONTEND=noninteractive apt-get update -y >/dev/null 2>&1 || true',
        '    $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y caddy >/dev/null 2>&1 || true',
        '  elif command -v dnf >/dev/null 2>&1; then',
        '    $SUDO dnf install -y caddy >/dev/null 2>&1 || true',
        '  fi',
        'fi',
        'if ! command -v caddy >/dev/null 2>&1; then echo "ERR_NO_CADDY=true"; exit 22; fi',
        '$SUDO mkdir -p /etc/caddy',
        '$SUDO touch /etc/caddy/Caddyfile',
        `$SUDO sed -i '/# BEGIN MCP-RELAY ${domain.replace(/\./g, '\\.')}/,/# END MCP-RELAY ${domain.replace(/\./g, '\\.')}/d' /etc/caddy/Caddyfile`,
        `echo ${sshShellQuote(caddyBlockB64)} | base64 -d | $SUDO tee -a /etc/caddy/Caddyfile >/dev/null`,
        'if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then',
        '  $SUDO systemctl enable caddy >/dev/null 2>&1 || true',
        '  $SUDO systemctl reload caddy 2>/dev/null || $SUDO systemctl restart caddy',
        'else',
        '  $SUDO caddy reload --config /etc/caddy/Caddyfile',
        'fi',
        'echo "CADDY_OK=true"',
      ].join('\n');

      const caddyRes = await execRemoteSsh(body, caddyScript, 90_000);
      if (!caddyRes.ok || !caddyRes.stdout.includes('CADDY_OK=true')) {
        throw new Error(`阶段 5 Caddy 自动 HTTPS 配置失败（请确认服务端已安装或可安装 Caddy）: ${(caddyRes.stderr || caddyRes.stdout || '').trim()}`);
      }
      jobLog(job, 'domain_proxy', 'ok', `Caddy 自动 HTTPS 反向代理已生效: ${publicUrl} -> 127.0.0.1:${webPort}`, onCliLog);
      updateJobStage(job, 'domain_proxy', {
        status: 'done',
        detail: `Caddy 自动 HTTPS 已重载 · ${publicUrl}`,
        durationMs: Date.now() - stageStart,
      });
    }

    /* ----------------------------------------------------------------------
     * STAGE 6: verify — Probe publicUrl + '/api/public-info' from local PC!
     * -------------------------------------------------------------------- */
    activeStage = 'verify';
    stageStart = Date.now();
    const baseUrlNoSlash = publicUrl.replace(/\/+$/, '');
    const webUrl = `${baseUrlNoSlash}/`;
    const publicInfoUrl = `${baseUrlNoSlash}/api/public-info`;
    const mcpGatewayPrefix = `${baseUrlNoSlash}/mcp/<slug>`;

    updateJobStage(job, 'verify', {
      status: 'running',
      detail: `正在从本机直接探测公网地址 ${publicInfoUrl}...`,
    });
    jobLog(job, 'verify', 'info', `正在从本机验证公网可达性: ${publicInfoUrl}`, onCliLog);

    let probeRes = await probePublicHttpUrl(publicInfoUrl, 6000);
    if (!probeRes.ok) {
      // One brief retry (e.g., Caddy TLS cert issuance or Nginx reload warmup)
      await new Promise((r) => setTimeout(r, 1500));
      probeRes = await probePublicHttpUrl(publicInfoUrl, 6500);
    }

    const publicReachable = Boolean(probeRes.ok);
    let securityGroupTip = '';

    if (publicReachable) {
      securityGroupTip = '公网直连验证通过！服务端网页工作台与 MCP 网关均已对外就绪。';
      jobLog(
        job,
        'verify',
        'ok',
        `公网可达性验证成功 (${probeRes.statusCode} OK, ${probeRes.latencyMs} ms) -> ${webUrl}`,
        onCliLog
      );
      updateJobStage(job, 'verify', {
        status: 'done',
        detail: `本机公网直连 200 OK (${probeRes.latencyMs} ms)`,
        durationMs: Date.now() - stageStart,
      });
    } else {
      if (proxyMode === 'direct') {
        securityGroupTip = `服务端已在远端 127.0.0.1:${webPort} 启动成功，但本机暂无法从公网连入 ${webUrl}（${probeRes.error || '连接超时'}）。请前往云厂商控制台（阿里云/腾讯云/AWS 安全组）放行入站 TCP ${webPort} 端口！`;
      } else {
        securityGroupTip = `服务端与 ${proxyMode.toUpperCase()} 反代已启动，但本机暂无法访问 ${webUrl}（${probeRes.error || '连接未通'}）。请确认域名 ${domain} 已设置 A 记录指向 ${publicHost}，且云安全组已放行 TCP 80 / 443 端口。`;
      }
      jobLog(job, 'verify', 'warn', securityGroupTip, onCliLog);
      updateJobStage(job, 'verify', {
        status: 'done',
        detail: '服务端已就绪（需在云安全组放行端口）',
        durationMs: Date.now() - stageStart,
      });
    }

    // Save/update target profile locally
    if (body.saveProfile !== false) {
      await upsertSavedTarget({
        ...body,
        id: body.id || body.targetId || '',
        adminUser: effectiveAdminUser,
        adminPass: actualAdminPreserved && adminPassGenerated ? MASKED_SECRET : adminPass,
        gatewayToken,
        lastTestStatus: 'ok',
        lastDeployedUrl: webUrl,
        lastDeployedAt: new Date().toISOString(),
      }).catch(() => {});
    }

    const finalResult = {
      ok: true,
      webUrl,
      mcpGatewayPrefix,
      adminUser: effectiveAdminUser,
      adminPass: !actualAdminPreserved && adminPassGenerated ? adminPass : undefined,
      adminPassGenerated: !actualAdminPreserved && adminPassGenerated,
      adminAuthPreserved: actualAdminPreserved,
      gatewayToken,
      publicReachable,
      securityGroupTip,
      nodeVersion: nodeVer,
      proxyMode,
      domain: domain || null,
      webPort,
      deployRoot,
    };

    job.result = finalResult;
    job.status = 'done';
    job.finishedAtMs = Date.now();
    job.finishedAt = new Date(job.finishedAtMs).toISOString();
    pruneFinishedJobs(deployJobs);
    notifyJobListeners(job);
    return finalResult;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    updateJobStage(job, activeStage, {
      status: 'failed',
      detail: errMsg,
    });
    jobLog(job, activeStage, 'error', errMsg, onCliLog);
    job.error = errMsg;
    job.status = 'failed';
    job.finishedAtMs = Date.now();
    job.finishedAt = new Date(job.finishedAtMs).toISOString();
    pruneFinishedJobs(deployJobs);
    notifyJobListeners(job);
    throw err;
  } finally {
    if (localTempDir) {
      await fsp.rm(localTempDir, { recursive: true, force: true }).catch(() => {});
    }
    if (job.listeners && job.listeners.size > 0) {
      for (const res of job.listeners) {
        try {
          res.end();
        } catch {}
      }
      job.listeners.clear();
    }
  }
}

/* ============================================================================
 * 8. Local HTTP Server (`127.0.0.1` Only)
 * ========================================================================== */

const LOCAL_BRIDGE_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Content-Encoding, Authorization, X-MCP-Relay-Token, X-Deployer-Token',
  'Access-Control-Allow-Private-Network': 'true',
};

function isLoopbackOrigin(originStr) {
  if (!originStr || typeof originStr !== 'string') return false;
  return /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(originStr.trim());
}

function isWebWorkbenchBridgePath(pathname) {
  return (
    pathname === '/api/bridge/ping' ||
    pathname === '/api/bridge/request-trust' ||
    pathname === '/api/local/pick-file' ||
    pathname === '/api/ssh/upload-package' ||
    pathname.startsWith('/api/ssh/upload-package/') ||
    pathname === '/api/magpie/local-scan' ||
    pathname === '/api/magpie/local-skills' ||
    pathname === '/api/magpie/local-apply' ||
    pathname === '/api/local-clients/discover' ||
    pathname === '/api/local-clients/sync'
  );
}

async function readTrustedOriginsRaw() {
  for (const fp of [TRUSTED_ORIGINS_FILE, LEGACY_TRUSTED_ORIGINS_FILE]) {
    try {
      const raw = await fsp.readFile(fp, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.origins)) return parsed.origins;
    } catch {}
  }
  return [];
}

async function writeTrustedOriginsRaw(origins) {
  await ensureConfigDir();
  const payload = JSON.stringify(
    {
      version: DEPLOYER_VERSION,
      updatedAt: new Date().toISOString(),
      origins,
    },
    null,
    2
  );
  const tmpPath = `${TRUSTED_ORIGINS_FILE}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
  try {
    await fsp.rename(tmpPath, TRUSTED_ORIGINS_FILE);
  } catch {
    await fsp.writeFile(TRUSTED_ORIGINS_FILE, payload, { encoding: 'utf8', mode: 0o600 });
    await fsp.unlink(tmpPath).catch(() => {});
  }
}

async function addTrustedOriginRecord(originStr, meta = {}) {
  const u = new URL(String(originStr).trim());
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new HttpError(400, '仅支持 http:// 或 https:// 工作台来源地址');
  }
  const norm = u.origin.toLowerCase();
  const existing = await readTrustedOriginsRaw();
  const filtered = existing.filter((item) => String(item?.origin || '').toLowerCase() !== norm);
  filtered.unshift({
    origin: u.origin,
    host: u.hostname.toLowerCase(),
    nodeId: String(meta.nodeId || ''),
    method: String(meta.method || 'manual'),
    approvedAt: new Date().toISOString(),
  });
  await writeTrustedOriginsRaw(filtered);
  recentDeniedOrigins.delete(norm);
  return filtered;
}

async function removeTrustedOriginRecord(originStr) {
  let norm = String(originStr || '').trim().toLowerCase();
  try {
    norm = new URL(norm).origin.toLowerCase();
  } catch {}
  const existing = await readTrustedOriginsRaw();
  const next = existing.filter((item) => String(item?.origin || '').toLowerCase() !== norm);
  await writeTrustedOriginsRaw(next);
  return next;
}

async function probeAuthenticAgentNexusOrigin(originUrl) {
  if (typeof fetch !== 'function') return { valid: true, nodeId: '' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  try {
    const res = await fetch(`${originUrl.replace(/\/+$/, '')}/api/public-info`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: ctrl.signal,
    });
    if (!res.ok) return { valid: false, nodeId: '' };
    const data = await res.json().catch(() => null);
    if (data && data.ok === true && (typeof data.initialized === 'boolean' || data.version)) {
      return { valid: true, nodeId: String(data.nodeId || ''), version: String(data.version || '') };
    }
    return { valid: false, nodeId: '' };
  } catch {
    return { valid: false, nodeId: '' };
  } finally {
    clearTimeout(timer);
  }
}

function showWindowsNativeTrustDialog(originUrl, nodeId, version) {
  return new Promise((resolve) => {
    if (!IS_WINDOWS) {
      resolve(false);
      return;
    }
    const nodeLine = nodeId ? `服务端节点：${nodeId}${version ? ` (v${version})` : ''}\n` : '';
    const msg =
      `检测到你打开的智枢台网页请求连接本机桥接助手：\n\n` +
      `网页地址：${originUrl}\n` +
      nodeLine +
      `\n授权后将允许该工作台在当前电脑执行 Magpie 配置采集写回、Windows + WSL 技能下发与大包直传。\n\n` +
      `是否信任并永久记住该智枢台服务端地址？`;
    const title = '智枢台本机助手 — 首次连接授权';
    const msgB64 = Buffer.from(msg, 'utf8').toString('base64');
    const titleB64 = Buffer.from(title, 'utf8').toString('base64');
    const psScript = [
      'Add-Type -AssemblyName System.Windows.Forms',
      `$m = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${msgB64}'))`,
      `$t = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${titleB64}'))`,
      '$f = New-Object System.Windows.Forms.Form',
      '$f.TopMost = $true',
      '$f.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen',
      '$res = [System.Windows.Forms.MessageBox]::Show($f, $m, $t, [System.Windows.Forms.MessageBoxButtons]::YesNo, [System.Windows.Forms.MessageBoxIcon]::Question)',
      '$f.Dispose()',
      'if ($res -eq [System.Windows.Forms.DialogResult]::Yes) { Write-Output "APPROVED" } else { Write-Output "DENIED" }',
    ].join('; ');
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    const child = spawn('powershell.exe', ['-NoProfile', '-STA', '-NonInteractive', '-EncodedCommand', encoded], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    let out = '';
    const killTimer = setTimeout(() => {
      try { child.kill(); } catch {}
      resolve(false);
    }, 60000);
    child.stdout.on('data', (d) => { out += String(d); });
    child.on('error', () => {
      clearTimeout(killTimer);
      resolve(false);
    });
    child.on('close', () => {
      clearTimeout(killTimer);
      resolve(out.includes('APPROVED'));
    });
  });
}

async function ensureInteractiveOriginTrust(originStr, forcePrompt = false) {
  let parsed;
  try {
    parsed = new URL(originStr.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  const norm = parsed.origin.toLowerCase();

  if (!forcePrompt) {
    const deniedAt = recentDeniedOrigins.get(norm);
    if (deniedAt && Date.now() - deniedAt < 12000) {
      return false;
    }
  }

  if (pendingOriginTrustPrompts.has(norm)) {
    return pendingOriginTrustPrompts.get(norm);
  }

  const task = (async () => {
    const probe = await probeAuthenticAgentNexusOrigin(parsed.origin);
    if (!probe.valid) {
      return false;
    }
    const approved = await showWindowsNativeTrustDialog(parsed.origin, probe.nodeId, probe.version);
    if (approved) {
      await addTrustedOriginRecord(parsed.origin, { nodeId: probe.nodeId, method: 'native-dialog' });
      return true;
    }
    recentDeniedOrigins.set(norm, Date.now());
    return false;
  })().finally(() => {
    pendingOriginTrustPrompts.delete(norm);
  });

  pendingOriginTrustPrompts.set(norm, task);
  return task;
}

async function isTrustedSavedServerOrigin(originStr) {
  if (!originStr || typeof originStr !== 'string') return false;
  if (isLoopbackOrigin(originStr)) return true;
  let parsed;
  try {
    parsed = new URL(originStr.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }
  const reqHost = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const reqOriginNorm = parsed.origin.toLowerCase();

  const trustedList = await readTrustedOriginsRaw();
  for (const item of trustedList) {
    if (!item || typeof item !== 'object') continue;
    if (String(item.origin || '').trim().toLowerCase() === reqOriginNorm) return true;
  }

  const saved = await readSavedTargetsRaw();
  for (const t of saved) {
    if (!t || typeof t !== 'object') continue;
    const tHost = String(t.host || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
    const tDomain = String(t.domain || '').trim().toLowerCase();
    if (tHost && tHost === reqHost) return true;
    if (tDomain && tDomain === reqHost) return true;
    if (t.lastDeployedUrl) {
      try {
        const u = new URL(String(t.lastDeployedUrl));
        if (u.origin.toLowerCase() === reqOriginNorm) return true;
        if (u.hostname.toLowerCase().replace(/^\[|\]$/g, '') === reqHost) return true;
      } catch {}
    }
  }
  return false;
}

async function assertTrustedWorkbenchBridgeOrigin(req, opts = {}) {
  const localPort = (req.socket && req.socket.localPort) || DEFAULT_START_PORT;
  const origin = String(req.headers.origin || '').trim();
  if (origin) {
    let trusted = await isTrustedSavedServerOrigin(origin);
    if (!trusted) {
      trusted = await ensureInteractiveOriginTrust(origin, Boolean(opts.forcePrompt));
    }
    if (!trusted) {
      const pairUrl = `http://127.0.0.1:${localPort}/?trustOrigin=${encodeURIComponent(origin)}`;
      throw new HttpError(
        403,
        `当前电脑的本机助手尚未授权此工作台地址 (${origin})。请在弹出的授权窗口点击「是」，或打开 ${pairUrl} 一键添加信任`
      );
    }
    return;
  }
  if (req.headers.referer) {
    let refOrigin = '';
    try {
      refOrigin = new URL(String(req.headers.referer)).origin;
    } catch {
      refOrigin = '';
    }
    let trusted = refOrigin ? await isTrustedSavedServerOrigin(refOrigin) : false;
    if (!trusted && refOrigin) {
      trusted = await ensureInteractiveOriginTrust(refOrigin, Boolean(opts.forcePrompt));
    }
    if (!trusted) {
      const pairUrl = refOrigin ? `http://127.0.0.1:${localPort}/?trustOrigin=${encodeURIComponent(refOrigin)}` : `http://127.0.0.1:${localPort}/`;
      throw new HttpError(403, `当前电脑的本机助手尚未授权该网页来源，请打开 ${pairUrl} 一键添加信任`);
    }
    return;
  }
  if (String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site') {
    throw new HttpError(403, '安全拦截：拒绝缺少受信任 Origin 的跨站桥接请求');
  }
}

function assertLocalDeployerManagementAuth(req) {
  const origin = req.headers.origin;
  if (origin !== undefined && !isLoopbackOrigin(origin)) {
    throw new HttpError(403, 'Forbidden: cross-origin access to local deployer management API is denied');
  }
  if (origin === undefined && req.headers.referer) {
    let refOrigin = '';
    try {
      refOrigin = new URL(String(req.headers.referer)).origin;
    } catch {
      refOrigin = '';
    }
    if (!isLoopbackOrigin(refOrigin)) {
      throw new HttpError(403, 'Forbidden: non-loopback Referer rejected');
    }
  }
  if (String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site') {
    throw new HttpError(403, 'Forbidden: cross-site management request rejected');
  }
  const provided = String(req.headers['x-deployer-token'] || '').trim();
  if (!timingSafeTokenMatch(provided, DEPLOYER_SESSION_TOKEN)) {
    throw new HttpError(401, 'Unauthorized: missing or invalid X-Deployer-Token');
  }
}

function sendJson(res, statusCode, payload, { bridgeCors = false, reqOrigin = '' } = {}) {
  const body = JSON.stringify(payload);
  const corsHeaders = bridgeCors
    ? {
        ...LOCAL_BRIDGE_CORS_HEADERS,
        ...(reqOrigin ? { 'Access-Control-Allow-Origin': reqOrigin, Vary: 'Origin' } : {}),
      }
    : (isLoopbackOrigin(reqOrigin)
        ? {
            'Access-Control-Allow-Origin': reqOrigin,
            'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Content-Encoding, X-Deployer-Token',
            Vary: 'Origin',
          }
        : {});
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...corsHeaders,
  });
  res.end(body);
}

const scpUploadJobs = new Map();

async function pickLocalArchiveViaDialog() {
  if (!IS_WINDOWS) {
    throw new HttpError(400, '仅 Windows 本机引导器支持原生文件对话框，请直接填写本地文件完整路径');
  }
  const psScript = [
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;',
    'Add-Type -AssemblyName System.Windows.Forms;',
    '$f = New-Object System.Windows.Forms.Form;',
    '$f.TopMost = $true;',
    '$f.ShowInTaskbar = $false;',
    '$f.WindowState = "Minimized";',
    '$dlg = New-Object System.Windows.Forms.OpenFileDialog;',
    '$dlg.Title = "选择要通过本机 SSH 通道直传至服务器的 MCP 离线包 (.tar.gz / .tgz / .zip / .tar)";',
    '$dlg.Filter = "MCP Packages (*.tar.gz;*.tgz;*.zip;*.tar)|*.tar.gz;*.tgz;*.zip;*.tar";',
    '$res = $dlg.ShowDialog($f);',
    '$f.Dispose();',
    'if ($res -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dlg.FileName }',
  ].join(' ');

  const picked = await runExecFile('powershell.exe', ['-NoProfile', '-STA', '-Command', psScript], {
    timeout: 300_000,
  });
  const rawPickedPath = String(picked.stdout || '').trim();
  if (!rawPickedPath) {
    return { ok: true, canceled: true };
  }
  const filePath = path.resolve(rawPickedPath);
  if (!ARCHIVE_EXT_REGEX.test(filePath)) {
    throw new HttpError(400, '仅允许选择 .tar.gz / .tgz / .zip / .tar 归档文件');
  }
  const st = await fsp.stat(filePath);
  if (!st.isFile()) {
    throw new HttpError(400, `所选路径不是普通文件: ${filePath}`);
  }
  approvedPickedPaths.add(normalizeApprovedPathKey(filePath));
  return {
    ok: true,
    canceled: false,
    filePath,
    fileName: path.basename(filePath),
    sizeBytes: st.size,
  };
}

async function resolveSshTargetForUpload(body) {
  const saved = await readSavedTargetsRaw();
  if (!saved || saved.length === 0) {
    throw new HttpError(403, '本机 Deployer 尚未保存任何受信任的服务器档案 (servers.json)，请先在 Deployer 中保存目标服务器');
  }

  const reqId = String(body?.targetId || body?.id || '').trim();
  const reqHost = String(body?.host || '').trim().toLowerCase();
  if (!reqId && !reqHost) {
    throw new HttpError(400, '缺少目标服务器标识 (targetId 或 host)');
  }

  let matched = null;
  if (reqId) {
    matched = saved.find((t) => t.id === reqId) || null;
  }
  if (!matched && reqHost) {
    matched =
      saved.find(
        (t) =>
          String(t.host || '').trim().toLowerCase() === reqHost ||
          String(t.domain || '').trim().toLowerCase() === reqHost ||
          String(t.sshHostAlias || '').trim().toLowerCase() === reqHost
      ) || null;
  }

  if (!matched) {
    throw new HttpError(
      403,
      `目标服务器 "${body?.host || reqId}" 未在 Deployer 已保存的受信任服务器档案 (servers.json) 中找到，拒绝通过本机 SSH 通道外发`
    );
  }

  return {
    ...matched,
    deployRoot: String(matched.deployRoot || '/opt/mcp-relay').trim() || '/opt/mcp-relay',
  };
}

async function runScpPackageUploadJob(job, sshTarget, localFilePath) {
  const startMs = Date.now();
  let pollTimer = null;
  let scpCtx = null;
  try {
    const st = await fsp.stat(localFilePath);
    const rawBase = path.basename(localFilePath);
    const safeFileName = rawBase.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+/, '') || 'package.tar.gz';
    const deployRoot = String(sshTarget.deployRoot || '/opt/mcp-relay').replace(/\/+$/, '') || '/opt/mcp-relay';
    const remoteUploadsDir = `${deployRoot}/uploads`;
    const remotePartPath = `${remoteUploadsDir}/.scp-${job.jobId}-${safeFileName}`;
    const remoteFinalPath = `${remoteUploadsDir}/${safeFileName}`;

    job.fileName = safeFileName;
    job.totalBytes = st.size;
    job.remoteArchivePath = remoteFinalPath;
    job.targetHost = sshTarget.host;
    job.stage = '正在建立 SSH 通道并初始化远端上传目录...';

    const prepRes = await execRemoteSsh(
      sshTarget,
      `mkdir -p ${sshShellQuote(remoteUploadsDir)} && chmod 700 ${sshShellQuote(remoteUploadsDir)} 2>/dev/null || true && echo "READY=1"`,
      25_000
    );
    if (!prepRes.ok || !prepRes.stdout.includes('READY=1')) {
      throw new Error(`远端目录创建失败: ${formatFriendlySshError(prepRes.stderr || prepRes.stdout, sshTarget.authType)}`);
    }

    job.stage = `正在通过原生 OpenSSH SCP 加密通道直传 ${safeFileName}...`;
    scpCtx = await prepareSshInvocation(sshTarget, true);

    let polling = false;
    pollTimer = setInterval(async () => {
      if (polling || job.status !== 'running') return;
      polling = true;
      try {
        const statRes = await execRemoteSsh(
          sshTarget,
          `stat -c %s ${sshShellQuote(remotePartPath)} 2>/dev/null || wc -c < ${sshShellQuote(remotePartPath)} 2>/dev/null || echo 0`,
          8_000
        );
        const bytes = Number(String(statRes.stdout || '').trim().split(/\s+/).pop()) || 0;
        if (bytes > job.sentBytes) {
          job.sentBytes = Math.min(job.totalBytes, bytes);
          job.percent = job.totalBytes > 0 ? Math.min(99, Math.round((job.sentBytes / job.totalBytes) * 100)) : 50;
          const elapsedSec = Math.max(0.5, (Date.now() - startMs) / 1000);
          job.speedMbps = Number((job.sentBytes / (1024 * 1024) / elapsedSec).toFixed(2));
        }
      } catch {}
      polling = false;
    }, 1500);

    const scpRes = await runExecFile('scp', [...scpCtx.args, localFilePath, `${scpCtx.target}:${remotePartPath}`], {
      env: scpCtx.env,
      timeout: 30 * 60_000, // 30 min for multi-GB bundles
    });

    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }

    if (!scpRes.ok) {
      await execRemoteSsh(sshTarget, `rm -f ${sshShellQuote(remotePartPath)}`, 10_000).catch(() => {});
      throw new Error(`SCP 传输中断: ${formatFriendlySshError(scpRes.stderr || scpRes.error, sshTarget.authType)}`);
    }

    const mvRes = await execRemoteSsh(
      sshTarget,
      `mv -f ${sshShellQuote(remotePartPath)} ${sshShellQuote(remoteFinalPath)} && echo "MOVED=1"`,
      20_000
    );
    if (!mvRes.ok || !mvRes.stdout.includes('MOVED=1')) {
      throw new Error(`远端文件落盘失败: ${(mvRes.stderr || mvRes.stdout || 'mv failed').trim()}`);
    }

    const durationMs = Math.max(1, Date.now() - startMs);
    const elapsedSec = Math.max(0.2, durationMs / 1000);
    job.sentBytes = job.totalBytes;
    job.percent = 100;
    job.speedMbps = Number((job.totalBytes / (1024 * 1024) / elapsedSec).toFixed(2));
    job.durationMs = durationMs;
    job.finishedAtMs = Date.now();
    job.status = 'done';
    job.stage = `SSH 通道直传完成 (${(job.totalBytes / (1024 * 1024)).toFixed(1)} MB -> ${remoteFinalPath})`;
    pruneFinishedJobs(scpUploadJobs);
  } catch (err) {
    job.finishedAtMs = Date.now();
    job.status = 'failed';
    job.error = err instanceof Error ? err.message : String(err);
    job.stage = job.error;
    pruneFinishedJobs(scpUploadJobs);
  } finally {
    if (pollTimer) clearInterval(pollTimer);
    if (scpCtx) await scpCtx.cleanup().catch(() => {});
  }
}

const MAGPIE_MAX_LOCAL_SCAN_BYTES = 40 * 1024 * 1024; // 40 MB
const MAGPIE_MAX_LOCAL_APPLY_BYTES = 30 * 1024 * 1024; // 30 MB
const MAGPIE_SKILL_SINGLE_FILE_CAP_BYTES = 512 * 1024; // 512 KB
const MAGPIE_SKILL_PER_SKILL_CAP_BYTES = 2 * 1024 * 1024; // 2 MB
const MAGPIE_SKILL_TOTAL_CAP_BYTES = 40 * 1024 * 1024; // 40 MB
const MAGPIE_SCAN_CONCURRENCY = 16;
const MAGPIE_BINARY_OR_ARCHIVE_EXT_REGEX =
  /\.(png|jpe?g|gif|webp|ico|pdf|zip|tar|gz|tgz|7z|rar|woff2?|ttf|exe|dll|so|dylib|bin|db|sqlite3?)$/i;
const MAGPIE_SCAN_SKIP_DIRS = new Set([
  '.venv',
  '__pycache__',
  'node_modules',
  '.git',
  '.downloads',
]);
const MAGPIE_LOCAL_SKILLS_SKIP_NAMES = new Set([
  '.git',
  'node_modules',
  '.venv',
  '__pycache__',
  'dist',
  '.downloads',
  '.DS_Store',
  'Thumbs.db',
]);
const MAGPIE_ROOT_SYNC_FILES = new Set([
  'settings.json',
  'providers.json',
  'profiles.json',
  'plugins.json',
  'plugins.yml',
  'library.json',
  'applied.json',
  'auto-picks.json',
  'autobackup.json',
  'client-apps.json',
  'reasoning-included.json',
  'distill.json',
]);
const MAGPIE_FORBIDDEN_NAMES = new Set([
  'usage.jsonl',
  'quota-history.json',
  'node_modules',
  'redact.key',
  '.git',
  '.DS_Store',
  'Thumbs.db',
]);

function isPathInsideDir(candidate, rootDir) {
  const resolvedCand = path.resolve(candidate);
  const resolvedRoot = path.resolve(rootDir);
  const normCand = IS_WINDOWS ? resolvedCand.toLowerCase() : resolvedCand;
  const normRoot = IS_WINDOWS ? resolvedRoot.toLowerCase() : resolvedRoot;
  if (normCand === normRoot) return true;
  const rootWithSep = normRoot.endsWith(path.sep) ? normRoot : normRoot + path.sep;
  return normCand.startsWith(rootWithSep);
}

function resolveLocalMagpieDir() {
  const envDir = String(process.env.MAGPIE_CONFIG_DIR || '').trim();
  if (envDir) {
    return path.resolve(expandHome(envDir));
  }
  const dotConfigDir = path.join(os.homedir(), '.config', 'magpie');
  if (fs.existsSync(dotConfigDir)) {
    return dotConfigDir;
  }
  if (IS_WINDOWS && process.env.APPDATA) {
    const appDataDir = path.join(process.env.APPDATA, 'magpie');
    if (fs.existsSync(appDataDir)) {
      return appDataDir;
    }
  }
  return dotConfigDir;
}

function shouldSkipMagpieName(name, includeSignins = false) {
  const clean = String(name || '');
  if (!clean) return true;
  const lower = clean.toLowerCase();
  if (MAGPIE_FORBIDDEN_NAMES.has(clean) || MAGPIE_FORBIDDEN_NAMES.has(lower)) return true;
  if ((lower === 'logins.json' || lower === 'plugin-auth.json') && !includeSignins) return true;
  if (lower.endsWith('.lock') || lower.endsWith('.bak') || lower.includes('.mcpr-bak-')) return true;
  return false;
}

async function mapWithConcurrency(items, concurrency, mapper) {
  const arr = Array.isArray(items) ? items : [...items];
  const results = new Array(arr.length);
  if (arr.length === 0) return results;
  let nextIdx = 0;
  const workerCount = Math.max(1, Math.min(concurrency, arr.length));
  const workers = Array.from({ length: workerCount }, async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= arr.length) break;
      results[idx] = await mapper(arr[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

function computeSkillFilesHash(files) {
  const sorted = [...(files || [])]
    .map((f) => ({
      path: String(f.path || '').replace(/\\/g, '/'),
      content: String(f.content || '').replace(/\r\n/g, '\n'),
    }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const h = crypto.createHash('sha256');
  for (const item of sorted) {
    h.update(item.path);
    h.update('\0');
    h.update(item.content);
    h.update('\n');
  }
  return h.digest('hex').slice(0, 12);
}

function parseSkillFrontmatter(mdText) {
  const text = String(mdText || '');
  const meta = { name: '', description: '', version: '1.0.0', tags: [] };
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (m) {
    const lines = m[1].split(/\r?\n/);
    let inTagsList = false;
    for (const line of lines) {
      if (inTagsList) {
        const listItem = line.match(/^\s*-\s+(.+)$/);
        if (listItem) {
          const cleanTag = listItem[1].trim().replace(/^["']|["']$/g, '');
          if (cleanTag) meta.tags.push(cleanTag);
          continue;
        }
        if (/^\S/.test(line)) {
          inTagsList = false;
        }
      }
      const kv = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
      if (!kv) continue;
      const k = kv[1].toLowerCase();
      const v = kv[2].trim().replace(/^["']|["']$/g, '');
      if (k === 'name' && v) {
        meta.name = v;
      } else if (k === 'description' && v && v !== '|' && v !== '>') {
        meta.description = v;
      } else if (k === 'version' && v) {
        meta.version = v;
      } else if (k === 'tags') {
        if (v) {
          meta.tags = v
            .replace(/^\[|\]$/g, '')
            .split(',')
            .map((t) => t.trim().replace(/^["']|["']$/g, ''))
            .filter(Boolean);
        } else {
          inTagsList = true;
        }
      }
    }
  }
  return meta;
}

async function scanLocalMagpieConfig({ includeSignins = false, includeSkills = false } = {}) {
  const magpieDir = resolveLocalMagpieDir();
  let dirStat = null;
  try {
    dirStat = await fsp.lstat(magpieDir);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return {
        ok: true,
        exists: false,
        magpieDir,
        deviceName: os.hostname(),
        skillsSummary: { skillsDirExists: false, skillFoldersCount: 0 },
        totalBytes: 0,
        files: [],
      };
    }
    throw err;
  }

  if (!dirStat.isDirectory() || dirStat.isSymbolicLink()) {
    return {
      ok: true,
      exists: false,
      magpieDir,
      deviceName: os.hostname(),
      skillsSummary: { skillsDirExists: false, skillFoldersCount: 0 },
      totalBytes: 0,
      files: [],
    };
  }

  const realRoot = await fsp.realpath(magpieDir);
  const skillsDir = path.join(realRoot, 'library', 'skills');

  // Fast top-level skillsSummary check (< 2ms single readdir)
  let skillsDirExists = false;
  let skillFoldersCount = 0;
  let topSkillEntries = [];
  try {
    const [libLst, skLst] = await Promise.all([
      fsp.lstat(path.join(realRoot, 'library')),
      fsp.lstat(skillsDir),
    ]);
    if (
      !libLst.isSymbolicLink() &&
      libLst.isDirectory() &&
      !skLst.isSymbolicLink() &&
      skLst.isDirectory()
    ) {
      skillsDirExists = true;
      topSkillEntries = await fsp.readdir(skillsDir, { withFileTypes: true });
      for (const ent of topSkillEntries) {
        if (ent.name.startsWith('.')) continue;
        if (
          MAGPIE_SCAN_SKIP_DIRS.has(ent.name) ||
          MAGPIE_SCAN_SKIP_DIRS.has(ent.name.toLowerCase())
        ) {
          continue;
        }
        if (ent.isDirectory() || ent.isSymbolicLink()) {
          skillFoldersCount += 1;
        }
      }
    }
  } catch {
    skillsDirExists = false;
    skillFoldersCount = 0;
  }

  // 1. Collect allowed top-level Magpie config files
  const candidates = [];
  const rootAllowed = new Set(MAGPIE_ROOT_SYNC_FILES);
  if (includeSignins) {
    rootAllowed.add('logins.json');
    rootAllowed.add('plugin-auth.json');
  }
  const rootEntries = await fsp.readdir(realRoot, { withFileTypes: true });
  rootEntries.sort((a, b) => a.name.localeCompare(b.name));
  for (const ent of rootEntries) {
    if (ent.isSymbolicLink() || !ent.isFile()) continue;
    if (shouldSkipMagpieName(ent.name, includeSignins)) continue;
    if (!rootAllowed.has(ent.name)) continue;
    candidates.push({
      absPath: path.join(realRoot, ent.name),
      relPosix: ent.name,
      isSkillFile: false,
    });
  }

  // 2. Optionally collect library/skills/** text files when includeSkills === true
  if (includeSkills && skillsDirExists) {
    const collectSkillsTree = async (curDir, relPrefix, preloadedEntries = null) => {
      let entries = preloadedEntries;
      if (!entries) {
        try {
          entries = await fsp.readdir(curDir, { withFileTypes: true });
        } catch {
          return;
        }
      }
      const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
      const subDirs = [];
      for (const ent of sorted) {
        if (ent.isSymbolicLink()) continue;
        if (
          MAGPIE_SCAN_SKIP_DIRS.has(ent.name) ||
          MAGPIE_SCAN_SKIP_DIRS.has(ent.name.toLowerCase())
        ) {
          continue;
        }
        if (shouldSkipMagpieName(ent.name, includeSignins)) continue;
        const full = path.join(curDir, ent.name);
        const rel = `${relPrefix}/${ent.name}`;
        if (ent.isDirectory()) {
          subDirs.push({ full, rel });
        } else if (ent.isFile()) {
          if (MAGPIE_BINARY_OR_ARCHIVE_EXT_REGEX.test(ent.name)) continue;
          candidates.push({
            absPath: full,
            relPosix: rel,
            isSkillFile: true,
          });
        }
      }
      for (const sub of subDirs) {
        await collectSkillsTree(sub.full, sub.rel);
      }
    };

    await collectSkillsTree(skillsDir, 'library/skills', topSkillEntries);
  }

  // 3. Read candidate text files with bounded concurrency (16 parallel reads, skipping realpath on non-symlinks)
  let totalBytes = 0;
  const readResults = await mapWithConcurrency(
    candidates,
    MAGPIE_SCAN_CONCURRENCY,
    async (cand) => {
      let lst;
      try {
        lst = await fsp.lstat(cand.absPath);
      } catch {
        return null;
      }
      if (!lst.isFile() || lst.isSymbolicLink()) return null;
      if (cand.isSkillFile && lst.size > MAGPIE_SKILL_SINGLE_FILE_CAP_BYTES) {
        return null;
      }
      if (totalBytes + lst.size > MAGPIE_MAX_LOCAL_SCAN_BYTES) return null;

      let buf;
      try {
        buf = await fsp.readFile(cand.absPath);
      } catch {
        return null;
      }
      if (buf.includes(0)) return null;
      if (totalBytes + buf.length > MAGPIE_MAX_LOCAL_SCAN_BYTES) return null;

      totalBytes += buf.length;
      const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
      return {
        path: cand.relPosix,
        content: buf.toString('utf8'),
        encoding: 'utf8',
        sizeBytes: buf.length,
        sha256,
      };
    }
  );

  const files = readResults.filter(Boolean);

  return {
    ok: true,
    exists: true,
    magpieDir: realRoot,
    deviceName: os.hostname(),
    skillsSummary: {
      skillsDirExists,
      skillFoldersCount,
    },
    totalBytes,
    files,
  };
}

function isSafeResolvedSkillTarget(resolvedPath, realRoot, realHome) {
  if (isPathInsideDir(resolvedPath, realRoot)) return true;
  if (!realHome || !isPathInsideDir(resolvedPath, realHome)) return false;
  const segments = path
    .resolve(resolvedPath)
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean)
    .map((s) => s.toLowerCase());
  const forbiddenSegments = new Set(['.ssh', '.gnupg', '.aws', '.kube', '.docker']);
  for (const seg of segments) {
    if (forbiddenSegments.has(seg)) return false;
  }
  return true;
}

async function scanLocalMagpieSkills() {
  const magpieDir = resolveLocalMagpieDir();
  const defaultSkillsDir = path.join(magpieDir, 'library', 'skills');
  let dirStat = null;
  try {
    dirStat = await fsp.lstat(magpieDir);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return {
        ok: true,
        exists: false,
        magpieDir,
        skillsDir: defaultSkillsDir,
        deviceName: os.hostname(),
        totalSkills: 0,
        totalFiles: 0,
        totalBytes: 0,
        skippedBinaryOrLargeCount: 0,
        skills: [],
      };
    }
    throw err;
  }

  if (!dirStat.isDirectory() || dirStat.isSymbolicLink()) {
    return {
      ok: true,
      exists: false,
      magpieDir,
      skillsDir: defaultSkillsDir,
      deviceName: os.hostname(),
      totalSkills: 0,
      totalFiles: 0,
      totalBytes: 0,
      skippedBinaryOrLargeCount: 0,
      skills: [],
    };
  }

  const realRoot = await fsp.realpath(magpieDir);
  const skillsDir = path.join(realRoot, 'library', 'skills');
  const realHome = await fsp.realpath(os.homedir()).catch(() => path.resolve(os.homedir()));

  // 1. Read library.json (if present) for skills[] metadata lookup (name -> { agents, home })
  const libSkillsMap = new Map();
  try {
    const libJsonPath = path.join(realRoot, 'library.json');
    const libJsonLst = await fsp.lstat(libJsonPath);
    if (libJsonLst.isFile() && !libJsonLst.isSymbolicLink()) {
      const parsedLib = JSON.parse(await fsp.readFile(libJsonPath, 'utf8'));
      const rawList = Array.isArray(parsedLib?.skills) ? parsedLib.skills : [];
      for (const entry of rawList) {
        if (!entry || typeof entry !== 'object') continue;
        const key = String(entry.name || entry.slug || '').trim();
        if (!key) continue;
        const metaVal = {
          agents: Array.isArray(entry.agents) ? entry.agents.map((a) => String(a)) : [],
          home: entry.home ?? null,
        };
        libSkillsMap.set(key, metaVal);
        libSkillsMap.set(key.toLowerCase(), metaVal);
      }
    }
  } catch {
    // Ignore missing or unreadable library.json
  }

  // 2. Verify <magpieDir>/library/skills directory exists
  let topEntries = [];
  try {
    const [libLst, skLst] = await Promise.all([
      fsp.lstat(path.join(realRoot, 'library')),
      fsp.lstat(skillsDir),
    ]);
    if (
      libLst.isSymbolicLink() ||
      !libLst.isDirectory() ||
      skLst.isSymbolicLink() ||
      !skLst.isDirectory()
    ) {
      return {
        ok: true,
        exists: false,
        magpieDir: realRoot,
        skillsDir,
        deviceName: os.hostname(),
        totalSkills: 0,
        totalFiles: 0,
        totalBytes: 0,
        skippedBinaryOrLargeCount: 0,
        skills: [],
      };
    }
    topEntries = await fsp.readdir(skillsDir, { withFileTypes: true });
  } catch {
    return {
      ok: true,
      exists: false,
      magpieDir: realRoot,
      skillsDir,
      deviceName: os.hostname(),
      totalSkills: 0,
      totalFiles: 0,
      totalBytes: 0,
      skippedBinaryOrLargeCount: 0,
      skills: [],
    };
  }

  const slugEntries = topEntries
    .filter((ent) => {
      if (!ent.name || ent.name.startsWith('.')) return false;
      if (
        MAGPIE_LOCAL_SKILLS_SKIP_NAMES.has(ent.name) ||
        MAGPIE_LOCAL_SKILLS_SKIP_NAMES.has(ent.name.toLowerCase())
      ) {
        return false;
      }
      return ent.isDirectory() || ent.isSymbolicLink();
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  let globalTotalBytes = 0;
  let skippedBinaryOrLargeCount = 0;

  const shouldSkipSkillEntryName = (name) => {
    if (!name) return true;
    const lower = name.toLowerCase();
    if (
      MAGPIE_LOCAL_SKILLS_SKIP_NAMES.has(name) ||
      MAGPIE_LOCAL_SKILLS_SKIP_NAMES.has(lower)
    ) {
      return true;
    }
    if (lower.endsWith('.lock') || lower.endsWith('.bak') || lower.includes('.mcpr-bak-')) {
      return true;
    }
    return false;
  };

  // 3. Scan each <slug> subdirectory concurrently (concurrency 16)
  const scannedSkills = await mapWithConcurrency(
    slugEntries,
    MAGPIE_SCAN_CONCURRENCY,
    async (slugEnt) => {
      const slug = slugEnt.name;
      let skillRoot = path.join(skillsDir, slug);

      if (slugEnt.isSymbolicLink()) {
        try {
          const resolvedTarget = await fsp.realpath(skillRoot);
          const targetStat = await fsp.stat(resolvedTarget);
          if (!targetStat.isDirectory() || !isSafeResolvedSkillTarget(resolvedTarget, realRoot, realHome)) {
            return null;
          }
          skillRoot = resolvedTarget;
        } catch {
          return null;
        }
      }

      let rootEntries;
      try {
        rootEntries = await fsp.readdir(skillRoot, { withFileTypes: true });
      } catch {
        return null;
      }

      const hasSkillMd = rootEntries.some(
        (e) => !e.isSymbolicLink() && e.isFile() && e.name.toLowerCase() === 'skill.md'
      );
      if (!hasSkillMd) {
        return null;
      }

      const candidateFiles = [];
      const walkSkillDir = async (curDir, relPrefix, preloaded = null) => {
        let entries = preloaded;
        if (!entries) {
          try {
            entries = await fsp.readdir(curDir, { withFileTypes: true });
          } catch {
            return;
          }
        }
        const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
        for (const ent of sorted) {
          if (ent.isSymbolicLink()) continue;
          if (shouldSkipSkillEntryName(ent.name)) continue;
          const full = path.join(curDir, ent.name);
          const rel = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;
          if (ent.isDirectory()) {
            await walkSkillDir(full, rel);
          } else if (ent.isFile()) {
            if (MAGPIE_BINARY_OR_ARCHIVE_EXT_REGEX.test(ent.name)) {
              skippedBinaryOrLargeCount += 1;
              continue;
            }
            candidateFiles.push({
              absPath: full,
              relPosix: rel,
              isSkillMd: rel.toLowerCase() === 'skill.md',
            });
          }
        }
      };

      await walkSkillDir(skillRoot, '', rootEntries);

      // Prioritize SKILL.md first so per-skill/total cap never omits SKILL.md
      candidateFiles.sort((a, b) => {
        if (a.isSkillMd !== b.isSkillMd) return a.isSkillMd ? -1 : 1;
        return a.relPosix < b.relPosix ? -1 : a.relPosix > b.relPosix ? 1 : 0;
      });

      const skillFiles = [];
      let skillBytes = 0;

      for (const cand of candidateFiles) {
        let lst;
        try {
          lst = await fsp.lstat(cand.absPath);
        } catch {
          continue;
        }
        if (!lst.isFile() || lst.isSymbolicLink()) continue;
        if (lst.size > MAGPIE_SKILL_SINGLE_FILE_CAP_BYTES) {
          skippedBinaryOrLargeCount += 1;
          continue;
        }
        if (
          skillBytes + lst.size > MAGPIE_SKILL_PER_SKILL_CAP_BYTES ||
          globalTotalBytes + lst.size > MAGPIE_SKILL_TOTAL_CAP_BYTES
        ) {
          skippedBinaryOrLargeCount += 1;
          continue;
        }

        let buf;
        try {
          buf = await fsp.readFile(cand.absPath);
        } catch {
          continue;
        }
        if (buf.includes(0)) {
          skippedBinaryOrLargeCount += 1;
          continue;
        }
        if (
          skillBytes + buf.length > MAGPIE_SKILL_PER_SKILL_CAP_BYTES ||
          globalTotalBytes + buf.length > MAGPIE_SKILL_TOTAL_CAP_BYTES
        ) {
          skippedBinaryOrLargeCount += 1;
          continue;
        }

        skillBytes += buf.length;
        globalTotalBytes += buf.length;
        skillFiles.push({
          path: cand.relPosix,
          content: buf.toString('utf8'),
          encoding: 'utf8',
          bytes: buf.length,
        });
      }

      const mdFile = skillFiles.find((f) => f.path.toLowerCase() === 'skill.md');
      if (!mdFile) {
        return null;
      }

      skillFiles.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
      const meta = parseSkillFrontmatter(mdFile.content);
      const hash = computeSkillFilesHash(skillFiles);
      const libMeta =
        libSkillsMap.get(slug) ||
        libSkillsMap.get(slug.toLowerCase()) ||
        (meta.name
          ? libSkillsMap.get(meta.name) || libSkillsMap.get(meta.name.toLowerCase())
          : null);

      return {
        slug,
        name: meta.name || slug,
        version: meta.version || '1.0.0',
        description: meta.description || '',
        tags: meta.tags || [],
        agents: libMeta ? libMeta.agents : [],
        ...(libMeta && libMeta.home ? { home: libMeta.home } : {}),
        fileCount: skillFiles.length,
        totalBytes: skillBytes,
        hash,
        files: skillFiles,
      };
    }
  );

  const skills = scannedSkills.filter(Boolean);
  let totalFiles = 0;
  let totalBytes = 0;
  for (const sk of skills) {
    totalFiles += sk.fileCount;
    totalBytes += sk.totalBytes;
  }

  return {
    ok: true,
    exists: true,
    magpieDir: realRoot,
    skillsDir,
    deviceName: os.hostname(),
    totalSkills: skills.length,
    totalFiles,
    totalBytes,
    skippedBinaryOrLargeCount,
    skills,
  };
}

function formatBackupTimestamp(date = new Date()) {
  return (
    `${date.getFullYear()}` +
    `${String(date.getMonth() + 1).padStart(2, '0')}` +
    `${String(date.getDate()).padStart(2, '0')}-` +
    `${String(date.getHours()).padStart(2, '0')}` +
    `${String(date.getMinutes()).padStart(2, '0')}` +
    `${String(date.getSeconds()).padStart(2, '0')}`
  );
}

async function assertNoSymlinkChainInside(rootReal, relSegments) {
  let cur = rootReal;
  for (const seg of relSegments) {
    cur = path.join(cur, seg);
    let lst = null;
    try {
      lst = await fsp.lstat(cur);
    } catch (err) {
      if (err && err.code === 'ENOENT') break;
      throw err;
    }
    if (lst.isSymbolicLink()) {
      throw new HttpError(403, `安全拦截：目标路径包含符号链接 (${cur})`);
    }
  }
}

async function applyLocalMagpieConfig(rawFiles) {
  if (!Array.isArray(rawFiles) || rawFiles.length === 0) {
    throw new HttpError(400, 'files 数组不能为空');
  }

  const magpieDir = resolveLocalMagpieDir();
  if (fs.existsSync(magpieDir)) {
    const rootLst = await fsp.lstat(magpieDir);
    if (rootLst.isSymbolicLink() || !rootLst.isDirectory()) {
      throw new HttpError(403, `安全拦截：Magpie 配置根目录异常或为符号链接 (${magpieDir})`);
    }
  } else {
    await fsp.mkdir(magpieDir, { recursive: true, mode: 0o700 });
  }
  const realRoot = await fsp.realpath(magpieDir);

  const planned = [];
  for (const item of rawFiles) {
    if (!item || typeof item !== 'object') {
      throw new HttpError(400, 'files 中的每一项必须是包含 path 与 content 的对象');
    }
    const rawRel = String(item.path || '').trim();
    if (!rawRel || rawRel.includes('\0')) {
      throw new HttpError(400, '存在非法或空白文件路径');
    }
    if (/^[a-zA-Z]:/.test(rawRel) || rawRel.startsWith('/') || rawRel.startsWith('\\')) {
      throw new HttpError(400, `禁止绝对路径: ${rawRel}`);
    }
    const segments = rawRel.replace(/\\/g, '/').split('/');
    if (segments.some((s) => !s || s === '.' || s === '..')) {
      throw new HttpError(400, `禁止路径穿越 (".."): ${rawRel}`);
    }
    if (segments.some((s) => shouldSkipMagpieName(s, true))) {
      throw new HttpError(403, `安全拦截：禁止覆盖受保护文件 (${rawRel})`);
    }

    const destPath = path.resolve(realRoot, ...segments);
    if (!isPathInsideDir(destPath, realRoot) || destPath === realRoot) {
      throw new HttpError(403, `路径越界被拒绝: ${rawRel}`);
    }
    await assertNoSymlinkChainInside(realRoot, segments);

    const buf =
      item.encoding === 'base64'
        ? Buffer.from(String(item.content || ''), 'base64')
        : Buffer.from(String(item.content ?? ''), 'utf8');
    planned.push({ segments, destPath, buf });
  }

  const stamp = formatBackupTimestamp(new Date());
  let writtenCount = 0;
  let backupCount = 0;

  for (const entry of planned) {
    await assertNoSymlinkChainInside(realRoot, entry.segments);
    const parentDir = path.dirname(entry.destPath);
    await fsp.mkdir(parentDir, { recursive: true });
    const realParent = await fsp.realpath(parentDir);
    if (!isPathInsideDir(realParent, realRoot)) {
      throw new HttpError(403, `父目录符号链接越界: ${parentDir}`);
    }

    if (fs.existsSync(entry.destPath)) {
      const existingLst = await fsp.lstat(entry.destPath);
      if (existingLst.isSymbolicLink() || existingLst.isDirectory()) {
        throw new HttpError(403, `目标路径不是普通文件: ${entry.destPath}`);
      }
      const backupPath = `${entry.destPath}.mcpr-bak-${stamp}`;
      await fsp.copyFile(entry.destPath, backupPath);
      backupCount += 1;
    }

    const tmpPath = `${entry.destPath}.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    try {
      await fsp.writeFile(tmpPath, entry.buf, { mode: 0o600 });
      try {
        await fsp.rename(tmpPath, entry.destPath);
      } catch {
        await fsp.writeFile(entry.destPath, entry.buf, { mode: 0o600 });
        await fsp.unlink(tmpPath).catch(() => {});
      }
    } catch (err) {
      await fsp.unlink(tmpPath).catch(() => {});
      throw err;
    }
    writtenCount += 1;
  }

  return {
    ok: true,
    magpieDir: realRoot,
    writtenCount,
    backupCount,
  };
}

/* ============================================================================
 * 7B. Local Windows + WSL Multi-Client Discovery & Atomic 1-Click Sync Engine
 * ========================================================================== */

const LOCAL_CLIENTS_MAX_SYNC_BYTES = 40 * 1024 * 1024; // 40 MB
const LOCAL_CLIENT_SLUG_REGEX = /^[a-zA-Z0-9._-]{1,80}$/;
const LOCAL_CLIENT_BACKUP_ROOT = path.join(CONFIG_DIR, 'client-backups');

const LOCAL_CLIENT_DEFINITIONS = [
  {
    client: 'claude',
    clientName: 'Claude Code',
    alwaysIncludeOnHost: true,
    alwaysIncludeOnWsl: true,
    buildPaths(homeDir) {
      return {
        baseDir: path.join(homeDir, '.claude'),
        skillsDir: path.join(homeDir, '.claude', 'skills'),
        rulesFile: path.join(homeDir, '.claude', 'CLAUDE.md'),
        mcpCandidates: [path.join(homeDir, '.claude.json')],
        defaultMcpConfigFile: path.join(homeDir, '.claude.json'),
      };
    },
  },
  {
    client: 'codex',
    clientName: 'OpenAI Codex',
    alwaysIncludeOnHost: true,
    alwaysIncludeOnWsl: true,
    buildPaths(homeDir) {
      return {
        baseDir: path.join(homeDir, '.codex'),
        skillsDir: path.join(homeDir, '.codex', 'skills'),
        rulesFile: path.join(homeDir, '.codex', 'AGENTS.md'),
        mcpCandidates: [
          path.join(homeDir, '.codex', 'config.toml'),
          path.join(homeDir, '.codex', 'mcp.json'),
        ],
        defaultMcpConfigFile: path.join(homeDir, '.codex', 'config.toml'),
      };
    },
  },
  {
    client: 'antigravity',
    clientName: 'Antigravity / Gemini',
    alwaysIncludeOnHost: true,
    alwaysIncludeOnWsl: false,
    buildPaths(homeDir) {
      return {
        baseDir: path.join(homeDir, '.gemini'),
        skillsDir: path.join(homeDir, '.gemini', 'config', 'skills'),
        rulesFile: path.join(homeDir, '.gemini', 'GEMINI.md'),
        mcpCandidates: [
          path.join(homeDir, '.gemini', 'antigravity', 'mcp_config.json'),
          path.join(homeDir, '.gemini', 'settings.json'),
        ],
        defaultMcpConfigFile: path.join(homeDir, '.gemini', 'antigravity', 'mcp_config.json'),
      };
    },
  },
  {
    client: 'cursor',
    clientName: 'Cursor',
    alwaysIncludeOnHost: false,
    alwaysIncludeOnWsl: false,
    buildPaths(homeDir) {
      return {
        baseDir: path.join(homeDir, '.cursor'),
        skillsDir: path.join(homeDir, '.cursor', 'skills'),
        rulesFile: path.join(homeDir, '.cursor', 'rules', 'agent-nexus.mdc'),
        mcpCandidates: [path.join(homeDir, '.cursor', 'mcp.json')],
        defaultMcpConfigFile: path.join(homeDir, '.cursor', 'mcp.json'),
      };
    },
  },
  {
    client: 'agents',
    clientName: 'Universal .agents',
    alwaysIncludeOnHost: true,
    alwaysIncludeOnWsl: false,
    buildPaths(homeDir) {
      return {
        baseDir: path.join(homeDir, '.agents'),
        skillsDir: path.join(homeDir, '.agents', 'skills'),
        rulesFile: path.join(homeDir, '.agents', 'AGENTS.md'),
        mcpCandidates: [],
        defaultMcpConfigFile: null,
      };
    },
  },
];

function decodeWslProcessBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) return '';
  let decoded;
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    decoded = buf.subarray(2).toString('utf16le');
  } else if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.allocUnsafe(buf.length - 2);
    for (let i = 2; i + 1 < buf.length; i += 2) {
      swapped[i - 2] = buf[i + 1];
      swapped[i - 1] = buf[i];
    }
    decoded = swapped.toString('utf16le');
  } else if (buf.includes(0)) {
    const evenLen = buf.length - (buf.length % 2);
    decoded = buf.subarray(0, evenLen).toString('utf16le');
  } else {
    decoded = buf.toString('utf8');
  }
  return decoded.replace(/\uFEFF/g, '').replace(/\0/g, '');
}

function listWslDistros() {
  if (!IS_WINDOWS) return Promise.resolve([]);
  return new Promise((resolve) => {
    execFile(
      'wsl.exe',
      ['-l', '-q'],
      { encoding: 'buffer', timeout: 2500, windowsHide: true, maxBuffer: 1024 * 1024 },
      (err, stdout) => {
        if (err && (!stdout || stdout.length === 0)) {
          resolve([]);
          return;
        }
        const text = decodeWslProcessBuffer(stdout);
        const seen = new Set();
        const distros = [];
        for (const rawLine of text.split(/\r?\n/)) {
          const name = rawLine.trim();
          if (!name) continue;
          if (/^docker-desktop(?:-data)?$/i.test(name)) continue;
          if (/[\\/:\0]/.test(name) || name === '.' || name === '..') continue;
          const lower = name.toLowerCase();
          if (seen.has(lower)) continue;
          seen.add(lower);
          distros.push(name);
        }
        resolve(distros);
      }
    );
  });
}

async function fastPathExists(targetPath) {
  if (!targetPath) return false;
  try {
    await fsp.lstat(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function countTopLevelSkills(skillsDir) {
  if (!skillsDir) return 0;
  try {
    const entries = await fsp.readdir(skillsDir, { withFileTypes: true });
    let count = 0;
    for (const ent of entries) {
      if (!ent.name || ent.name.startsWith('.')) continue;
      if (
        MAGPIE_LOCAL_SKILLS_SKIP_NAMES.has(ent.name) ||
        MAGPIE_LOCAL_SKILLS_SKIP_NAMES.has(ent.name.toLowerCase())
      ) {
        continue;
      }
      if (ent.isDirectory() || ent.isSymbolicLink()) {
        count += 1;
      }
    }
    return count;
  } catch {
    return 0;
  }
}

async function resolveWslDistroUserHomes(distro) {
  const uncRoots = [`\\\\wsl.localhost\\${distro}`, `\\\\wsl$\\${distro}`];
  for (const uncRoot of uncRoots) {
    const homeParent = path.join(uncRoot, 'home');
    let homeEntries = null;
    try {
      homeEntries = await fsp.readdir(homeParent, { withFileTypes: true });
    } catch {
      homeEntries = null;
    }

    if (homeEntries !== null) {
      const users = homeEntries
        .filter(
          (ent) =>
            ent.isDirectory() &&
            !ent.name.startsWith('.') &&
            ent.name.toLowerCase() !== 'lost+found' &&
            !/[\\/:\0]/.test(ent.name)
        )
        .sort((a, b) => a.name.localeCompare(b.name));

      if (users.length > 0) {
        return users.map((u) => ({
          env: 'wsl',
          distro,
          userName: u.name,
          homeDir: path.join(homeParent, u.name),
        }));
      }

      const rootHome = path.join(uncRoot, 'root');
      try {
        const rootSt = await fsp.stat(rootHome);
        if (rootSt.isDirectory()) {
          return [{ env: 'wsl', distro, userName: 'root', homeDir: rootHome }];
        }
      } catch {}
      return [];
    }

    const rootHome = path.join(uncRoot, 'root');
    try {
      const rootSt = await fsp.stat(rootHome);
      if (rootSt.isDirectory()) {
        return [{ env: 'wsl', distro, userName: 'root', homeDir: rootHome }];
      }
    } catch {}
  }
  return [];
}

async function probeEnvironmentClients(envInfo) {
  const { env, distro, userName, homeDir } = envInfo;
  const probed = await Promise.all(
    LOCAL_CLIENT_DEFINITIONS.map(async (def) => {
      const p = def.buildPaths(homeDir);
      const [baseExists, skillsExists, rulesExists, mcpExistsArr, existingSkillsCount] =
        await Promise.all([
          fastPathExists(p.baseDir),
          fastPathExists(p.skillsDir),
          fastPathExists(p.rulesFile),
          Promise.all(p.mcpCandidates.map((cand) => fastPathExists(cand))),
          countTopLevelSkills(p.skillsDir),
        ]);

      let existingMcpFile = null;
      for (let i = 0; i < p.mcpCandidates.length; i++) {
        if (mcpExistsArr[i]) {
          existingMcpFile = p.mcpCandidates[i];
          break;
        }
      }

      const detected = Boolean(baseExists || skillsExists || rulesExists || existingMcpFile);
      const shouldInclude =
        env === 'wsl'
          ? detected || def.alwaysIncludeOnWsl
          : detected || def.alwaysIncludeOnHost;

      if (!shouldInclude) return null;

      let id;
      let label;
      if (env === 'windows') {
        id = `win:${def.client}`;
        label = `${def.clientName} (Windows)`;
      } else if (env === 'wsl') {
        id = `wsl:${distro}:${userName}:${def.client}`;
        label = `${def.clientName} (WSL: ${distro}/${userName})`;
      } else {
        const osTag = process.platform === 'darwin' ? 'macOS' : 'Linux';
        id = `unix:${def.client}`;
        label = `${def.clientName} (${osTag})`;
      }

      return {
        id,
        env,
        distro: distro || null,
        user: userName,
        client: def.client,
        clientName: def.clientName,
        label,
        homeDir,
        baseDir: p.baseDir,
        skillsDir: p.skillsDir,
        rulesFile: p.rulesFile,
        mcpConfigFile: existingMcpFile || p.defaultMcpConfigFile,
        detected,
        existingSkillsCount,
      };
    })
  );

  return probed.filter(Boolean);
}

async function discoverLocalClients() {
  const hostHome = os.homedir();
  let hostUser = '';
  try {
    hostUser = os.userInfo().username || '';
  } catch {
    hostUser = '';
  }
  if (!hostUser) {
    hostUser = process.env.USERNAME || process.env.USER || path.basename(hostHome) || 'user';
  }

  const hostEnvInfo = {
    env: IS_WINDOWS ? 'windows' : 'unix',
    distro: null,
    userName: hostUser,
    homeDir: hostHome,
  };

  const [hostTargets, wslDistros] = await Promise.all([
    probeEnvironmentClients(hostEnvInfo),
    listWslDistros(),
  ]);

  const wslTargetGroups = await Promise.all(
    wslDistros.map(async (distro) => {
      const homes = await resolveWslDistroUserHomes(distro);
      if (homes.length === 0) return [];
      const perUser = await Promise.all(homes.map((h) => probeEnvironmentClients(h)));
      return perUser.flat();
    })
  );

  return {
    ok: true,
    hostName: os.hostname(),
    platform: process.platform,
    wslDistros,
    targets: [...hostTargets, ...wslTargetGroups.flat()],
  };
}

function escapeTomlBasicString(val) {
  return String(val ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\t/g, '\\t')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n');
}

function formatTomlKeySegment(key) {
  const s = String(key || '');
  if (/^[A-Za-z0-9_-]+$/.test(s)) return s;
  return `"${escapeTomlBasicString(s)}"`;
}

function stripTomlLineComment(line) {
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === '#') {
      return line.slice(0, i);
    }
    if (ch === '"') {
      i += 1;
      while (i < line.length) {
        if (line[i] === '\\') {
          i += 2;
          continue;
        }
        if (line[i] === '"') {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === "'") {
      i += 1;
      while (i < line.length && line[i] !== "'") {
        i += 1;
      }
      i += 1;
      continue;
    }
    i += 1;
  }
  return line;
}

function parseTomlDottedPath(inner) {
  const segments = [];
  let i = 0;
  const n = inner.length;
  while (i < n) {
    while (i < n && /\s/.test(inner[i])) i += 1;
    if (i >= n) break;
    if (inner[i] === '"') {
      i += 1;
      let val = '';
      while (i < n) {
        if (inner[i] === '\\' && i + 1 < n) {
          const next = inner[i + 1];
          if (next === 'n') val += '\n';
          else if (next === 'r') val += '\r';
          else if (next === 't') val += '\t';
          else val += next;
          i += 2;
          continue;
        }
        if (inner[i] === '"') {
          i += 1;
          break;
        }
        val += inner[i];
        i += 1;
      }
      segments.push(val);
    } else if (inner[i] === "'") {
      i += 1;
      let val = '';
      while (i < n && inner[i] !== "'") {
        val += inner[i];
        i += 1;
      }
      if (i < n && inner[i] === "'") i += 1;
      segments.push(val);
    } else {
      let start = i;
      while (i < n && inner[i] !== '.' && !/\s/.test(inner[i])) {
        i += 1;
      }
      segments.push(inner.slice(start, i));
    }
    while (i < n && /\s/.test(inner[i])) i += 1;
    if (i < n && inner[i] === '.') {
      i += 1;
    } else if (i < n) {
      return null;
    }
  }
  return segments.length > 0 ? segments : null;
}

function parseTomlTableHeaderLine(rawLine, parserState) {
  if (parserState.inMultiBasic || parserState.inMultiLiteral || parserState.bracketDepth > 0) {
    return null;
  }
  const clean = stripTomlLineComment(rawLine).trim();
  if (!clean.startsWith('[')) return null;
  if (clean.startsWith('[[') && clean.endsWith(']]') && clean.length > 4) {
    const segs = parseTomlDottedPath(clean.slice(2, -2).trim());
    return segs ? { isArrayTable: true, segments: segs } : null;
  }
  if (!clean.startsWith('[[') && clean.endsWith(']') && clean.length > 2) {
    const segs = parseTomlDottedPath(clean.slice(1, -1).trim());
    return segs ? { isArrayTable: false, segments: segs } : null;
  }
  return null;
}

function advanceTomlLineState(rawLine, state, isHeaderLine) {
  if (isHeaderLine) return;
  let i = 0;
  const n = rawLine.length;
  while (i < n) {
    if (state.inMultiBasic) {
      if (rawLine[i] === '\\') {
        i += 2;
        continue;
      }
      if (rawLine.startsWith('"""', i)) {
        i += 3;
        while (i < n && rawLine[i] === '"') i += 1;
        state.inMultiBasic = false;
        continue;
      }
      i += 1;
      continue;
    }
    if (state.inMultiLiteral) {
      if (rawLine.startsWith("'''", i)) {
        i += 3;
        while (i < n && rawLine[i] === "'") i += 1;
        state.inMultiLiteral = false;
        continue;
      }
      i += 1;
      continue;
    }
    const ch = rawLine[i];
    if (ch === '#') break;
    if (rawLine.startsWith('"""', i)) {
      state.inMultiBasic = true;
      i += 3;
      continue;
    }
    if (rawLine.startsWith("'''", i)) {
      state.inMultiLiteral = true;
      i += 3;
      continue;
    }
    if (ch === '"') {
      i += 1;
      while (i < n) {
        if (rawLine[i] === '\\') {
          i += 2;
          continue;
        }
        if (rawLine[i] === '"') {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === "'") {
      i += 1;
      while (i < n && rawLine[i] !== "'") i += 1;
      i += 1;
      continue;
    }
    if (ch === '[') {
      state.bracketDepth += 1;
    } else if (ch === ']') {
      state.bracketDepth = Math.max(0, state.bracketDepth - 1);
    }
    i += 1;
  }
}

function upsertSingleCodexTomlGateway(rawToml, gw, eol) {
  const safeKey = formatTomlKeySegment(gw.key);
  const blockLines = [
    `[mcp_servers.${safeKey}]`,
    `url = "${escapeTomlBasicString(gw.url)}"`,
  ];
  if (gw.authHeader) {
    blockLines.push(
      `http_headers = { Authorization = "${escapeTomlBasicString(gw.authHeader)}" }`
    );
  }

  const trimmedCheck = String(rawToml || '').replace(/^\uFEFF/, '');
  if (!trimmedCheck.trim()) {
    return blockLines.join(eol) + eol;
  }

  const lines = trimmedCheck.split(/\r?\n/);
  const state = { inMultiBasic: false, inMultiLiteral: false, bracketDepth: 0 };
  const outLines = [];
  let skippingMode = null; // 'primary' | 'sub_headers' | null
  let inserted = false;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const header = parseTomlTableHeaderLine(line, state);
    if (header) {
      const segs = header.segments;
      const isPrimaryTarget =
        !header.isArrayTable &&
        segs.length === 2 &&
        segs[0] === 'mcp_servers' &&
        segs[1] === gw.key;
      const isLegacyHeadersSubtable =
        !header.isArrayTable &&
        segs.length === 3 &&
        segs[0] === 'mcp_servers' &&
        segs[1] === gw.key &&
        segs[2] === 'http_headers';

      if (isPrimaryTarget) {
        if (!inserted) {
          if (outLines.length > 0 && outLines[outLines.length - 1].trim() !== '') {
            outLines.push('');
          }
          outLines.push(...blockLines);
          outLines.push('');
          inserted = true;
        }
        skippingMode = 'primary';
        continue;
      }
      if (isLegacyHeadersSubtable) {
        skippingMode = 'sub_headers';
        continue;
      }
      skippingMode = null;
    }

    advanceTomlLineState(line, state, Boolean(header));
    if (skippingMode) continue;
    outLines.push(line);
  }

  if (!inserted) {
    while (outLines.length > 0 && outLines[outLines.length - 1].trim() === '') {
      outLines.pop();
    }
    if (outLines.length > 0) {
      outLines.push('');
    }
    outLines.push(...blockLines);
  } else {
    while (outLines.length > 1 && outLines[outLines.length - 1].trim() === '' && outLines[outLines.length - 2].trim() === '') {
      outLines.pop();
    }
  }

  const joined = outLines.join(eol).replace(/(?:\r?\n)+$/, '');
  return joined + eol;
}

function upsertCodexTomlGateways(existingToml, gateways, forceLf = false) {
  const src = String(existingToml || '');
  const eol = forceLf ? '\n' : (src.includes('\r\n') ? '\r\n' : '\n');
  let cur = src;
  for (const gw of gateways) {
    cur = upsertSingleCodexTomlGateway(cur, gw, eol);
  }
  return cur;
}

function upsertJsonMcpGateways(existingJsonText, gateways, filePathLabel = 'mcp.json') {
  const cleaned = String(existingJsonText || '').replace(/^\uFEFF/, '').trim();
  let rootObj = {};
  if (cleaned) {
    let parsed;
    try {
      parsed = JSON.parse(cleaned);
    } catch (err) {
      throw new Error(`无法解析现有 JSON 配置 (${filePathLabel}): ${err.message}`);
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`现有配置文件根节点不是 JSON 对象 (${filePathLabel})`);
    }
    rootObj = parsed;
  }

  if (rootObj.mcpServers === undefined || rootObj.mcpServers === null) {
    rootObj.mcpServers = {};
  } else if (typeof rootObj.mcpServers !== 'object' || Array.isArray(rootObj.mcpServers)) {
    throw new Error(`现有配置文件中的 mcpServers 字段不是 JSON 对象 (${filePathLabel})`);
  }

  for (const gw of gateways) {
    const entry = {
      type: 'http',
      url: gw.url,
    };
    if (gw.authHeader) {
      entry.headers = {
        Authorization: gw.authHeader,
      };
    }
    rootObj.mcpServers[gw.key] = entry;
  }

  return `${JSON.stringify(rootObj, null, 2)}\n`;
}

async function unlinkSymlinkOrJunction(linkPath) {
  try {
    await fsp.unlink(linkPath);
  } catch (err) {
    if (err && (err.code === 'EPERM' || err.code === 'EISDIR' || err.code === 'EACCES')) {
      await fsp.rmdir(linkPath);
      return;
    }
    if (err && err.code === 'ENOENT') return;
    throw err;
  }
}

async function writeBufferAtomically(destPath, contentBuf, { mode = 0o644, executable = false } = {}) {
  const parentDir = path.dirname(destPath);
  await fsp.mkdir(parentDir, { recursive: true });
  const tmpName = `.${path.basename(destPath)}.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}.tmp`;
  const tmpPath = path.join(parentDir, tmpName);
  const fileMode = executable ? 0o755 : mode;
  try {
    await fsp.writeFile(tmpPath, contentBuf, { mode: fileMode });
    try {
      await fsp.rename(tmpPath, destPath);
    } catch {
      await fsp.writeFile(destPath, contentBuf, { mode: fileMode });
      await fsp.unlink(tmpPath).catch(() => {});
    }
    if (executable) {
      await fsp.chmod(destPath, 0o755).catch(() => {});
    }
  } catch (err) {
    await fsp.unlink(tmpPath).catch(() => {});
    throw err;
  }
}

function normalizeAndValidateSyncPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, '请求体必须是有效的 JSON 对象');
  }

  const rawTargetIds = Array.isArray(body.targetIds)
    ? body.targetIds
    : (Array.isArray(body.targets) ? body.targets : []);
  const targetIds = [];
  const seenTargets = new Set();
  for (const rawId of rawTargetIds) {
    const id = String(rawId || '').trim();
    if (!id || seenTargets.has(id)) continue;
    seenTargets.add(id);
    targetIds.push(id);
  }
  if (targetIds.length === 0) {
    throw new HttpError(400, '请至少选择一个要同步的本地或 WSL 客户端 (targetIds)');
  }

  // 1. Validate skills[]
  const rawSkills = Array.isArray(body.skills) ? body.skills : [];
  const skills = [];
  for (const rawSkill of rawSkills) {
    if (!rawSkill || typeof rawSkill !== 'object') {
      throw new HttpError(400, 'skills 数组中的每一项必须是对象');
    }
    const slug = String(rawSkill.slug || '').trim();
    if (!slug || !LOCAL_CLIENT_SLUG_REGEX.test(slug) || slug === '.' || slug === '..' || slug.includes('..')) {
      throw new HttpError(400, `非法的 Skill slug: "${slug}"`);
    }
    const rawFiles = Array.isArray(rawSkill.files)
      ? rawSkill.files
      : (typeof rawSkill.content === 'string'
          ? [{ path: 'SKILL.md', content: rawSkill.content, encoding: 'utf8' }]
          : []);
    if (rawFiles.length === 0) {
      throw new HttpError(400, `Skill "${slug}" 的 files 列表不能为空`);
    }

    const files = [];
    for (const f of rawFiles) {
      if (!f || typeof f !== 'object') {
        throw new HttpError(400, `Skill "${slug}" 包含非法的文件项`);
      }
      const rawRel = String(f.path || f.relPath || '').trim();
      if (!rawRel || rawRel.includes('\0')) {
        throw new HttpError(400, `Skill "${slug}" 存在空路径或非法空字节`);
      }
      if (/^[a-zA-Z]:/.test(rawRel) || rawRel.startsWith('/') || rawRel.startsWith('\\')) {
        throw new HttpError(400, `Skill "${slug}" 禁止包含绝对路径: ${rawRel}`);
      }
      const relPosix = rawRel.replace(/\\/g, '/');
      const segments = relPosix.split('/');
      if (
        segments.some(
          (seg) =>
            !seg ||
            seg === '.' ||
            seg === '..' ||
            seg === '.git' ||
            seg.toLowerCase() === 'node_modules'
        )
      ) {
        throw new HttpError(400, `Skill "${slug}" 包含非法相对路径或路径穿越: ${rawRel}`);
      }
      const encoding = f.encoding === 'base64' ? 'base64' : 'utf8';
      files.push({
        relPosix,
        segments,
        encoding,
        content: String(f.content ?? ''),
      });
    }
    skills.push({ slug, files });
  }

  // 2. Validate rules[]
  const rawRules = Array.isArray(body.rules)
    ? body.rules
    : (typeof body.rules === 'string' && body.rules.trim()
        ? [{ name: 'Global Rules', content: body.rules }]
        : []);
  const rules = [];
  for (const r of rawRules) {
    if (!r || typeof r !== 'object') {
      throw new HttpError(400, 'rules 数组中的每一项必须是对象');
    }
    const content = String(r.content ?? '');
    const clients = Array.isArray(r.clients)
      ? r.clients.map((c) => String(c || '').trim().toLowerCase()).filter(Boolean)
      : null;
    rules.push({
      name: String(r.name || 'Rules').trim() || 'Rules',
      content,
      targetFile: String(r.targetFile || '').trim(),
      clients,
    });
  }

  // 3. Validate mcpGateways[]
  const rawGateways = Array.isArray(body.mcpGateways) ? body.mcpGateways : [];
  const mcpGateways = [];
  for (const gw of rawGateways) {
    if (!gw || typeof gw !== 'object') {
      throw new HttpError(400, 'mcpGateways 数组中的每一项必须是对象');
    }
    const key = String(gw.key || gw.name || gw.slug || '').trim();
    if (!key || !LOCAL_CLIENT_SLUG_REGEX.test(key) || key === '.' || key === '..' || key.includes('..')) {
      throw new HttpError(400, `非法的 MCP Gateway key: "${key}"`);
    }
    const rawUrl = String(gw.url || '').trim();
    if (!rawUrl || /[\r\n\0"]/.test(rawUrl)) {
      throw new HttpError(400, `MCP Gateway "${key}" 缺少有效 URL`);
    }
    let parsedUrl;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      throw new HttpError(400, `MCP Gateway "${key}" URL 格式无效: ${rawUrl}`);
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new HttpError(400, `MCP Gateway "${key}" 仅支持 http/https 协议`);
    }

    const rawToken = String(gw.token ?? gw.bearerToken ?? '').trim();
    if (/[\r\n\0]/.test(rawToken)) {
      throw new HttpError(400, `MCP Gateway "${key}" token 包含非法换行或控制字符`);
    }
    let authHeader = '';
    if (rawToken) {
      const bareToken = rawToken.replace(/^Bearer\s+/i, '').trim();
      if (bareToken) {
        authHeader = `Bearer ${bareToken}`;
      }
    } else if (
      gw.headers &&
      typeof gw.headers === 'object' &&
      typeof gw.headers.Authorization === 'string' &&
      gw.headers.Authorization.trim()
    ) {
      const hVal = gw.headers.Authorization.trim();
      if (/[\r\n\0]/.test(hVal)) {
        throw new HttpError(400, `MCP Gateway "${key}" Authorization 头包含非法字符`);
      }
      authHeader = hVal;
    }

    mcpGateways.push({
      key,
      url: rawUrl,
      authHeader,
    });
  }

  return { targetIds, skills, rules, mcpGateways };
}

function getRelativeSegmentsInsideHome(homeDir, targetSubPath) {
  const rel = path.relative(homeDir, targetSubPath);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new HttpError(403, `安全拦截：目标路径不在客户端主目录内 (${targetSubPath})`);
  }
  const segs = rel.split(/[\\/]+/).filter(Boolean);
  if (segs.length === 0 || segs.some((s) => s === '.' || s === '..')) {
    throw new HttpError(403, `安全拦截：目标相对路径异常 (${targetSubPath})`);
  }
  return segs;
}

async function syncLocalClients(body) {
  const { targetIds, skills, rules, mcpGateways } = normalizeAndValidateSyncPayload(body);
  const discovery = await discoverLocalClients();
  const discoveredMap = new Map((discovery.targets || []).map((t) => [t.id, t]));

  const hasAnyValidTarget = targetIds.some((id) => discoveredMap.has(id));
  if (!hasAnyValidTarget) {
    throw new HttpError(
      403,
      '所选客户端目标均未在本机/WSL 发现列表中找到，请先重新扫描本地客户端'
    );
  }

  const stamp = formatBackupTimestamp(new Date());
  const sessionBackupDir = path.join(LOCAL_CLIENT_BACKUP_ROOT, stamp);
  let backupCreated = false;

  const backupExistingClientFile = async (targetId, sourcePath) => {
    let lst = null;
    try {
      lst = await fsp.lstat(sourcePath);
    } catch (err) {
      if (err && err.code === 'ENOENT') return;
      throw err;
    }
    if (lst.isSymbolicLink() || lst.isDirectory()) {
      throw new HttpError(403, `安全拦截：目标配置文件为符号链接或目录 (${sourcePath})`);
    }
    const safeTargetDirName = String(targetId).replace(/[^a-zA-Z0-9._-]+/g, '__');
    const targetBakDir = path.join(sessionBackupDir, safeTargetDirName);
    await fsp.mkdir(targetBakDir, { recursive: true, mode: 0o700 });
    const destBakPath = path.join(targetBakDir, `${path.basename(sourcePath)}.bak`);
    await fsp.copyFile(sourcePath, destBakPath);
    await fsp.chmod(destBakPath, 0o600).catch(() => {});
    backupCreated = true;
  };

  const results = [];

  for (const reqTargetId of targetIds) {
    const target = discoveredMap.get(reqTargetId);
    if (!target) {
      results.push({
        targetId: reqTargetId,
        label: reqTargetId,
        env: 'unknown',
        distro: null,
        skillsWritten: 0,
        filesWritten: 0,
        rulesWritten: 0,
        gatewaysInjected: 0,
        status: 'error',
        error: `未在当前发现列表中找到受信任客户端: ${reqTargetId}`,
      });
      continue;
    }

    let skillsWritten = 0;
    let filesWritten = 0;
    let rulesWritten = 0;
    let gatewaysInjected = 0;

    try {
      let homeLst;
      try {
        homeLst = await fsp.lstat(target.homeDir);
      } catch {
        throw new Error(`主目录不存在或不可访问: ${target.homeDir}`);
      }
      if (!homeLst.isDirectory() || homeLst.isSymbolicLink()) {
        throw new HttpError(403, `安全拦截：客户端主目录异常或为符号链接 (${target.homeDir})`);
      }
      const realHomeDir = await fsp.realpath(target.homeDir);
      const useLf = target.env === 'wsl' || target.env === 'unix' || !IS_WINDOWS;

      // 1. Atomic Skills Sync (<target.skillsDir>/<slug>/<relPath>)
      if (skills.length > 0 && target.skillsDir) {
        const skillsDirRelSegs = getRelativeSegmentsInsideHome(target.homeDir, target.skillsDir);
        await assertNoSymlinkChainInside(realHomeDir, skillsDirRelSegs);
        await fsp.mkdir(target.skillsDir, { recursive: true });
        const realSkillsDir = await fsp.realpath(target.skillsDir);
        if (!isPathInsideDir(realSkillsDir, realHomeDir)) {
          throw new HttpError(403, `安全拦截：skills 目录越界 (${target.skillsDir})`);
        }

        for (const sk of skills) {
          const skillDir = path.join(realSkillsDir, sk.slug);
          let skLst = null;
          try {
            skLst = await fsp.lstat(skillDir);
          } catch (err) {
            if (!err || err.code !== 'ENOENT') throw err;
          }

          if (skLst) {
            if (skLst.isSymbolicLink()) {
              // Break top-level junction/symlink safely without touching target directory
              await unlinkSymlinkOrJunction(skillDir);
              await fsp.mkdir(skillDir, { recursive: true });
            } else if (!skLst.isDirectory()) {
              throw new Error(`目标技能路径已存在且不是目录: ${skillDir}`);
            }
          } else {
            await fsp.mkdir(skillDir, { recursive: true });
          }

          const realSkillDir = await fsp.realpath(skillDir);
          if (!isPathInsideDir(realSkillDir, realSkillsDir) || realSkillDir === realSkillsDir) {
            throw new HttpError(403, `安全拦截：Skill 目录越界 (${skillDir})`);
          }

          for (const f of sk.files) {
            await assertNoSymlinkChainInside(realSkillDir, f.segments);
            const destFile = path.resolve(realSkillDir, ...f.segments);
            if (!isPathInsideDir(destFile, realSkillDir) || destFile === realSkillDir) {
              throw new HttpError(403, `安全拦截：Skill 文件路径越界 (${f.relPosix})`);
            }
            const parentDir = path.dirname(destFile);
            await fsp.mkdir(parentDir, { recursive: true });
            const realParent = await fsp.realpath(parentDir);
            if (!isPathInsideDir(realParent, realSkillDir)) {
              throw new HttpError(403, `安全拦截：Skill 子目录符号链接越界 (${parentDir})`);
            }

            if (fs.existsSync(destFile)) {
              const existFileLst = await fsp.lstat(destFile);
              if (existFileLst.isSymbolicLink() || existFileLst.isDirectory()) {
                throw new HttpError(403, `安全拦截：目标技能文件路径不是普通文件 (${destFile})`);
              }
            }

            let buf;
            if (f.encoding === 'base64') {
              buf = Buffer.from(f.content, 'base64');
            } else {
              // Normalize text files to LF so WSL/Linux Bash & Python scripts never suffer ^M CRLF bugs
              const normalizedText = f.content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
              buf = Buffer.from(normalizedText, 'utf8');
            }

            const isExecScript = useLf && /\.(?:sh|bash|py|pl)$/i.test(f.relPosix);
            await writeBufferAtomically(destFile, buf, {
              mode: 0o644,
              executable: isExecScript,
            });
            filesWritten += 1;
          }
          skillsWritten += 1;
        }
      }

      // 2. Atomic Rules Sync (<target.rulesFile>)
      if (rules.length > 0 && target.rulesFile) {
        const applicableRules = rules.filter((r) => {
          if (!r.clients || r.clients.length === 0) return true;
          if (r.clients.includes('all') || r.clients.includes('*')) return true;
          return r.clients.includes(target.client);
        });

        if (applicableRules.length > 0) {
          const rulesRelSegs = getRelativeSegmentsInsideHome(target.homeDir, target.rulesFile);
          await assertNoSymlinkChainInside(realHomeDir, rulesRelSegs);
          const rulesParent = path.dirname(target.rulesFile);
          await fsp.mkdir(rulesParent, { recursive: true });
          const realRulesParent = await fsp.realpath(rulesParent);
          if (!isPathInsideDir(realRulesParent, realHomeDir)) {
            throw new HttpError(403, `安全拦截：规则文件父目录越界 (${rulesParent})`);
          }

          await backupExistingClientFile(target.id, target.rulesFile);

          const joinedRules = applicableRules
            .map((r) => r.content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n+$/, ''))
            .join('\n\n');
          const finalRulesText = joinedRules ? `${joinedRules}\n` : '';
          await writeBufferAtomically(
            target.rulesFile,
            Buffer.from(finalRulesText, 'utf8'),
            { mode: 0o644 }
          );
          rulesWritten = applicableRules.length;
        }
      }

      // 3. Atomic MCP Gateways Injection (<target.mcpConfigFile>)
      if (mcpGateways.length > 0 && target.mcpConfigFile) {
        const mcpRelSegs = getRelativeSegmentsInsideHome(target.homeDir, target.mcpConfigFile);
        await assertNoSymlinkChainInside(realHomeDir, mcpRelSegs);
        const mcpParent = path.dirname(target.mcpConfigFile);
        await fsp.mkdir(mcpParent, { recursive: true });
        const realMcpParent = await fsp.realpath(mcpParent);
        if (!isPathInsideDir(realMcpParent, realHomeDir)) {
          throw new HttpError(403, `安全拦截：MCP 配置父目录越界 (${mcpParent})`);
        }

        let existingText = '';
        if (fs.existsSync(target.mcpConfigFile)) {
          await backupExistingClientFile(target.id, target.mcpConfigFile);
          existingText = await fsp.readFile(target.mcpConfigFile, 'utf8');
        }

        const isToml = target.mcpConfigFile.toLowerCase().endsWith('.toml');
        const nextText = isToml
          ? upsertCodexTomlGateways(existingText, mcpGateways, useLf)
          : upsertJsonMcpGateways(existingText, mcpGateways, target.mcpConfigFile);

        await writeBufferAtomically(
          target.mcpConfigFile,
          Buffer.from(nextText, 'utf8'),
          { mode: 0o600 }
        );
        gatewaysInjected = mcpGateways.length;
      }

      results.push({
        targetId: target.id,
        label: target.label,
        env: target.env,
        distro: target.distro,
        skillsWritten,
        filesWritten,
        rulesWritten,
        gatewaysInjected,
        status: 'ok',
      });
    } catch (err) {
      results.push({
        targetId: target.id,
        label: target.label,
        env: target.env,
        distro: target.distro,
        skillsWritten,
        filesWritten,
        rulesWritten,
        gatewaysInjected,
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return {
    ok: true,
    backupDir: backupCreated ? sessionBackupDir : null,
    syncedAt: new Date().toISOString(),
    results,
  };
}

function readJsonBody(req, maxBytes = MAX_JSON_BYTES) {
  const contentEncoding = String(req.headers['content-encoding'] || '').trim().toLowerCase();
  const isGzip = contentEncoding === 'gzip' || contentEncoding === 'x-gzip';

  const parseBuffer = (buf, resolve, reject) => {
    if (!buf || buf.length === 0) {
      resolve({});
      return;
    }
    const text = buf.toString('utf8').trim();
    if (!text) {
      resolve({});
      return;
    }
    try {
      resolve(JSON.parse(text));
    } catch {
      reject(new HttpError(400, 'Invalid JSON request body'));
    }
  };

  if (isGzip) {
    return new Promise((resolve, reject) => {
      const outChunks = [];
      let wireTotal = 0;
      let outTotal = 0;
      let settled = false;
      const gunzip = zlib.createGunzip({ chunkSize: 16 * 1024 });

      const fail = (err) => {
        if (settled) return;
        settled = true;
        gunzip.destroy();
        req.resume();
        reject(err);
      };

      gunzip.on('data', (outChunk) => {
        if (settled) return;
        outTotal += outChunk.length;
        if (outTotal > maxBytes) {
          fail(new HttpError(413, 'Request body too large'));
          return;
        }
        outChunks.push(outChunk);
      });

      gunzip.on('end', () => {
        if (settled) return;
        settled = true;
        parseBuffer(Buffer.concat(outChunks), resolve, reject);
      });

      gunzip.on('error', () => {
        fail(new HttpError(400, 'Invalid gzip request body'));
      });

      req.on('data', (chunk) => {
        if (settled) return;
        wireTotal += chunk.length;
        if (wireTotal > maxBytes) {
          fail(new HttpError(413, 'Request body too large'));
          return;
        }
        if (!settled && !gunzip.write(chunk)) {
          req.pause();
          gunzip.once('drain', () => {
            if (!settled) req.resume();
          });
        }
      });

      req.on('end', () => {
        if (settled) return;
        if (wireTotal === 0) {
          settled = true;
          gunzip.destroy();
          resolve({});
          return;
        }
        gunzip.end();
      });

      req.on('aborted', () => {
        fail(new HttpError(400, 'Request stream aborted'));
      });

      req.on('error', (err) => {
        fail(err);
      });
    });
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        req.resume();
        reject(new HttpError(413, 'Request body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      parseBuffer(chunks.length ? Buffer.concat(chunks) : null, resolve, reject);
    });
    req.on('aborted', () => {
      if (settled) return;
      settled = true;
      reject(new HttpError(400, 'Request stream aborted'));
    });
    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function createLocalHttpServer() {
  return http.createServer(async (req, res) => {
    let isBridgeRoute = false;
    const reqOrigin = String(req.headers.origin || '').trim();
    try {
      let urlObj;
      try {
        urlObj = new URL(req.url || '/', 'http://127.0.0.1');
      } catch {
        throw new HttpError(400, 'Malformed request URL');
      }
      const pathname = urlObj.pathname;
      const method = (req.method || 'GET').toUpperCase();
      isBridgeRoute = isWebWorkbenchBridgePath(pathname);

      if (method === 'OPTIONS') {
        if (isBridgeRoute) {
          res.writeHead(204, {
            ...LOCAL_BRIDGE_CORS_HEADERS,
            ...(reqOrigin ? { 'Access-Control-Allow-Origin': reqOrigin, Vary: 'Origin' } : {}),
          });
          res.end();
          return;
        }
        if (reqOrigin && !isLoopbackOrigin(reqOrigin)) {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Forbidden');
          return;
        }
        res.writeHead(
          204,
          isLoopbackOrigin(reqOrigin)
            ? {
                'Access-Control-Allow-Origin': reqOrigin,
                'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
                'Access-Control-Allow-Headers': 'Content-Type, Content-Encoding, X-Deployer-Token',
                Vary: 'Origin',
              }
            : {}
        );
        res.end();
        return;
      }

      // 1. GET / -> serves embedded ui.html with injected window.__MCPR_TOKEN__
      if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
        const html = loadUiHtml(true);
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(html);
        return;
      }

      if (method === 'GET' && pathname === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }

      // Non-sensitive Web Workbench bridge discovery ping & 1-click pairing trigger
      if (method === 'GET' && pathname === '/api/bridge/ping') {
        const originTrusted = reqOrigin ? await isTrustedSavedServerOrigin(reqOrigin) : true;
        sendJson(
          res,
          200,
          { ok: true, bridge: true, version: DEPLOYER_VERSION, originTrusted },
          { bridgeCors: true, reqOrigin }
        );
        return;
      }

      if (method === 'POST' && pathname === '/api/bridge/request-trust') {
        await assertTrustedWorkbenchBridgeOrigin(req, { forcePrompt: true });
        sendJson(res, 200, { ok: true, trusted: true }, { bridgeCors: true, reqOrigin });
        return;
      }

      if (pathname === '/api/trusted-origins') {
        assertLocalDeployerManagementAuth(req);
        if (method === 'GET') {
          const origins = await readTrustedOriginsRaw();
          sendJson(res, 200, { ok: true, origins }, { reqOrigin });
          return;
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          const origins = await addTrustedOriginRecord(body?.origin, { method: 'deployer-ui' });
          sendJson(res, 200, { ok: true, origins }, { reqOrigin });
          return;
        }
        if (method === 'DELETE') {
          const targetOrigin = urlObj.searchParams.get('origin') || (await readJsonBody(req).catch(() => ({})))?.origin;
          const origins = await removeTrustedOriginRecord(targetOrigin);
          sendJson(res, 200, { ok: true, origins }, { reqOrigin });
          return;
        }
      }

      // 2. GET /api/info (protected by X-Deployer-Token + loopback Origin)
      if (method === 'GET' && pathname === '/api/info') {
        assertLocalDeployerManagementAuth(req);
        const payload = loadPayloadFiles();
        const sshCheck = await checkSshAvailable();
        const localKeys = discoverLocalSshKeys();
        sendJson(
          res,
          200,
          {
            ok: true,
            version: DEPLOYER_VERSION,
            isSea: isSeaMode(),
            platform: process.platform,
            arch: process.arch,
            nodeVersion: process.version,
            payloadFilesCount: payload.files.length,
            sshAvailable: sshCheck.available,
            sshVersion: sshCheck.version,
            serversConfigPath: SERVERS_FILE,
            localKeys,
          },
          { reqOrigin }
        );
        return;
      }

      // 3. CRUD /api/targets (protected by X-Deployer-Token + loopback Origin)
      if (method === 'GET' && pathname === '/api/targets') {
        assertLocalDeployerManagementAuth(req);
        const raw = await readSavedTargetsRaw();
        sendJson(
          res,
          200,
          {
            ok: true,
            targets: raw.map(maskTargetForClient),
          },
          { reqOrigin }
        );
        return;
      }

      if (method === 'POST' && pathname === '/api/targets') {
        assertLocalDeployerManagementAuth(req);
        const body = await readJsonBody(req);
        if (!String(body.host || '').trim()) {
          throw new HttpError(400, '请填写目标服务器 Host / IP');
        }
        const { record, targets } = await upsertSavedTarget(body);
        sendJson(
          res,
          200,
          {
            ok: true,
            target: maskTargetForClient(record),
            targets: targets.map(maskTargetForClient),
          },
          { reqOrigin }
        );
        return;
      }

      const deleteMatch = pathname.match(/^\/api\/targets\/([^/]+)$/);
      if (method === 'DELETE' && deleteMatch) {
        assertLocalDeployerManagementAuth(req);
        const targetId = decodeURIComponent(deleteMatch[1]);
        const targets = await readSavedTargetsRaw();
        const filtered = targets.filter((t) => t.id !== targetId);
        await writeSavedTargetsRaw(filtered);
        sendJson(
          res,
          200,
          {
            ok: true,
            deletedId: targetId,
            targets: filtered.map(maskTargetForClient),
          },
          { reqOrigin }
        );
        return;
      }

      // 4. GET /api/ssh-config/import (protected by X-Deployer-Token + loopback Origin)
      if (method === 'GET' && pathname === '/api/ssh-config/import') {
        assertLocalDeployerManagementAuth(req);
        const result = importLocalSshConfig();
        sendJson(res, 200, result, { reqOrigin });
        return;
      }

      // 5. POST /api/ssh/test (protected by X-Deployer-Token + loopback Origin)
      if (method === 'POST' && pathname === '/api/ssh/test') {
        assertLocalDeployerManagementAuth(req);
        const body = await readJsonBody(req);
        const result = await runSshPreflightTest(body);
        sendJson(res, 200, result, { reqOrigin });
        return;
      }

      // 6. POST /api/deploy & GET /api/deploy/:jobId/status (protected by X-Deployer-Token + loopback Origin)
      if (method === 'POST' && pathname === '/api/deploy') {
        assertLocalDeployerManagementAuth(req);
        const body = await readJsonBody(req);
        validateSshTarget(body);
        const job = createDeployJob();
        // Launch deployment asynchronously
        executeDeploymentPipeline(job, body).catch(() => {});
        sendJson(
          res,
          200,
          {
            ok: true,
            jobId: job.jobId,
            status: job.status,
            stages: job.stages,
          },
          { reqOrigin }
        );
        return;
      }

      const statusMatch = pathname.match(/^\/api\/deploy\/([^/]+)\/(status|stream)$/);
      if (method === 'GET' && statusMatch) {
        assertLocalDeployerManagementAuth(req);
        const jobId = decodeURIComponent(statusMatch[1]);
        const mode = statusMatch[2];
        const job = deployJobs.get(jobId);
        if (!job) {
          throw new HttpError(404, `找不到部署任务: ${jobId}`);
        }

        const wantsSse =
          mode === 'stream' ||
          urlObj.searchParams.get('stream') === '1' ||
          String(req.headers.accept || '').includes('text/event-stream');

        if (wantsSse) {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
          });
          res.write(`data: ${JSON.stringify(serializeJob(job))}\n\n`);
          if (job.status === 'done' || job.status === 'failed') {
            res.end();
            return;
          }
          job.listeners.add(res);
          res.on('close', () => {
            job.listeners.delete(res);
          });
          return;
        }

        sendJson(
          res,
          200,
          {
            ok: true,
            ...serializeJob(job),
          },
          { reqOrigin }
        );
        return;
      }

      // 7. Native Windows File Picker + SSH / SCP Large-File Direct Tunnel + Magpie Local Bridge
      if (method === 'POST' && pathname === '/api/local/pick-file') {
        await assertTrustedWorkbenchBridgeOrigin(req);
        const picked = await pickLocalArchiveViaDialog();
        sendJson(res, 200, picked, { bridgeCors: true, reqOrigin });
        return;
      }

      if (method === 'GET' && pathname === '/api/magpie/local-scan') {
        await assertTrustedWorkbenchBridgeOrigin(req);
        const includeSignins = urlObj.searchParams.get('includeSignins') === '1';
        const includeSkills = urlObj.searchParams.get('includeSkills') === '1';
        const scanned = await scanLocalMagpieConfig({ includeSignins, includeSkills });
        sendJson(res, 200, scanned, { bridgeCors: true, reqOrigin });
        return;
      }

      if (method === 'GET' && pathname === '/api/magpie/local-skills') {
        await assertTrustedWorkbenchBridgeOrigin(req);
        const scannedSkills = await scanLocalMagpieSkills();
        sendJson(res, 200, scannedSkills, { bridgeCors: true, reqOrigin });
        return;
      }

      if (method === 'POST' && pathname === '/api/magpie/local-apply') {
        await assertTrustedWorkbenchBridgeOrigin(req);
        const body = await readJsonBody(req, MAGPIE_MAX_LOCAL_APPLY_BYTES);
        const applied = await applyLocalMagpieConfig(body?.files);
        sendJson(res, 200, applied, { bridgeCors: true, reqOrigin });
        return;
      }

      if (method === 'GET' && pathname === '/api/local-clients/discover') {
        await assertTrustedWorkbenchBridgeOrigin(req);
        const discovered = await discoverLocalClients();
        sendJson(res, 200, discovered, { bridgeCors: true, reqOrigin });
        return;
      }

      if (method === 'POST' && pathname === '/api/local-clients/sync') {
        await assertTrustedWorkbenchBridgeOrigin(req);
        const body = await readJsonBody(req, LOCAL_CLIENTS_MAX_SYNC_BYTES);
        const synced = await syncLocalClients(body);
        sendJson(res, 200, synced, { bridgeCors: true, reqOrigin });
        return;
      }

      if (method === 'POST' && pathname === '/api/ssh/upload-package') {
        const body = await readJsonBody(req);
        const rawLocalPath = String(body.localFilePath || '').trim();
        if (!rawLocalPath) {
          throw new HttpError(400, '缺少本地归档文件路径 (localFilePath)');
        }
        const localFilePath = path.resolve(rawLocalPath);
        if (!ARCHIVE_EXT_REGEX.test(localFilePath)) {
          throw new HttpError(400, '仅允许上传 .tar.gz / .tgz / .zip / .tar 格式的归档包');
        }
        if (!approvedPickedPaths.has(normalizeApprovedPathKey(localFilePath))) {
          throw new HttpError(
            403,
            '安全拦截：该文件路径未经本机文件对话框人工选择授权，请重新点击选择离线归档包'
          );
        }
        if (!fs.existsSync(localFilePath)) {
          throw new HttpError(400, `找不到本地文件: ${localFilePath}`);
        }
        const st = await fsp.stat(localFilePath);
        if (!st.isFile()) {
          throw new HttpError(400, `所选路径不是文件: ${localFilePath}`);
        }
        const sshTarget = await resolveSshTargetForUpload(body);
        pruneFinishedJobs(scpUploadJobs);
        const nowMs = Date.now();
        const jobId = `scp_${nowMs.toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
        const job = {
          jobId,
          status: 'running',
          createdAtMs: nowMs,
          finishedAtMs: null,
          fileName: path.basename(localFilePath),
          localFilePath,
          remoteArchivePath: '',
          targetHost: sshTarget.host,
          sentBytes: 0,
          totalBytes: st.size,
          percent: 1,
          speedMbps: 0,
          durationMs: 0,
          stage: '正在准备 SSH 直传任务...',
          error: null,
        };
        scpUploadJobs.set(jobId, job);
        runScpPackageUploadJob(job, sshTarget, localFilePath).catch(() => {});
        sendJson(res, 200, { ok: true, ...job }, { bridgeCors: true });
        return;
      }

      const scpMatch = pathname.match(/^\/api\/ssh\/upload-package\/([^/]+)$/);
      if (method === 'GET' && scpMatch) {
        const jobId = decodeURIComponent(scpMatch[1]);
        const job = scpUploadJobs.get(jobId);
        if (!job) {
          throw new HttpError(404, `找不到 SSH 上传任务: ${jobId}`);
        }
        sendJson(res, 200, { ok: true, ...job }, { bridgeCors: true });
        return;
      }

      sendJson(res, 404, { ok: false, error: `Not Found: ${method} ${pathname}` }, { bridgeCors: isBridgeRoute, reqOrigin });
    } catch (err) {
      const code = err instanceof HttpError && err.statusCode ? err.statusCode : 500;
      sendJson(
        res,
        code,
        {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        },
        { bridgeCors: isBridgeRoute, reqOrigin }
      );
    }
  });
}

function listenOnAvailablePort(server, requestedPort) {
  if (requestedPort > 0) {
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(requestedPort, '127.0.0.1', () => {
        server.removeListener('error', reject);
        resolve(server.address().port);
      });
    });
  }

  return new Promise((resolve, reject) => {
    let candidate = DEFAULT_START_PORT;
    const maxCandidate = DEFAULT_START_PORT + 40;

    const tryNext = () => {
      const portToTry = candidate <= maxCandidate ? candidate : 0;
      const onError = (err) => {
        if ((err.code === 'EADDRINUSE' || err.code === 'EACCES') && portToTry !== 0) {
          candidate += 1;
          tryNext();
        } else {
          reject(err);
        }
      };
      server.once('error', onError);
      server.listen(portToTry, '127.0.0.1', () => {
        server.removeListener('error', onError);
        resolve(server.address().port);
      });
    };

    tryNext();
  });
}

function openBrowserUrl(url) {
  try {
    if (IS_WINDOWS) {
      const child = spawn('cmd.exe', ['/c', 'start', '', url], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      child.unref();
    } else if (process.platform === 'darwin') {
      const child = spawn('open', [url], { detached: true, stdio: 'ignore' });
      child.unref();
    } else {
      const child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
      child.unref();
    }
  } catch {
    // Non-fatal if headless environment has no browser
  }
}

/* ============================================================================
 * 9. CLI Argument Parser & Entrypoint Modes
 * ========================================================================== */

function parseCliArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === '-v' || tok === '--version') {
      args.version = true;
      continue;
    }
    if (tok === '-h' || tok === '--help') {
      args.help = true;
      continue;
    }
    if (!tok.startsWith('--')) continue;
    const eq = tok.indexOf('=');
    if (eq !== -1) {
      args[tok.slice(2, eq)] = tok.slice(eq + 1);
    } else {
      const key = tok.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        args[key] = next;
        i += 1;
      } else {
        args[key] = true;
      }
    }
  }
  return args;
}

function printCliHelp() {
  console.log(`agent-nexus-deployer v${DEPLOYER_VERSION}

Usage:
  agent-nexus-deployer [options]

GUI Mode Options:
  --port <n>               Local HTTP port on 127.0.0.1 (default: 0 -> auto from 17880)
  --no-open                Do not automatically launch browser on startup
  --version, -v            Print version and exit
  --self-test              Verify embedded UI & payload assets and print JSON status

Headless CLI Deploy Mode:
  --deploy                 Run non-interactive SSH deployment from CLI
  --host <ip>              Remote Linux server IP or hostname (required with --deploy)
  --ssh-port <p>           SSH port (default: 22)
  --user <u>               SSH username (default: root)
  --agent                  Authenticate using local ~/.ssh/config or ssh-agent (default)
  --key-file <path>        Authenticate using local SSH private key file
  --passphrase <secret>    Optional passphrase for encrypted SSH private key
  --password <pwd>         Authenticate using SSH password
  --web-port <port>        Remote Web Workbench & MCP Gateway port (default: 8443)
  --deploy-root <dir>      Remote install directory (default: /opt/mcp-relay)
  --admin-user <user>      Web Workbench admin username (default: admin)
  --admin-pass <pass>      Web Workbench admin password (auto-generated if omitted)
  --reset-admin-auth       Overwrite existing remote admin-auth.json on upgrade
  --domain <domain>        Optional domain name (e.g. mcp.yourdomain.com)
  --proxy-mode <mode>      direct | nginx | caddy (default: direct)
  --kill-port-conflict     Automatically stop conflicting non-MCP service on --web-port
`);
}

async function runSelfTest() {
  try {
    const uiHtml = loadUiHtml();
    if (!uiHtml || !uiHtml.toLowerCase().includes('<html')) {
      throw new Error('ui.html failed validation or is empty');
    }
    const payload = loadPayloadFiles(true);
    const hasServer = payload.files.some((f) => f.relPath === 'server/server.mjs');
    const hasWeb = payload.files.some((f) => f.relPath === 'web/index.html');
    if (!hasServer || !hasWeb) {
      throw new Error('Payload missing required server/server.mjs or web/index.html');
    }
    // Verify USTAR .tar.gz packer works cleanly
    const tarGz = buildPayloadTarGzBuffer(payload.files);

    // Verify Codex TOML & JSON MCP gateway upsert helpers work cleanly without side effects
    const sampleToml = [
      'model = "gpt-5"',
      '[projects.\'d:\\\\\']',
      'trust_level = "trusted"',
      'notes = """',
      '[mcp_servers.agent-nexus-all]',
      'url = "should-not-touch"',
      '"""',
      '[mcp_servers.drawio]',
      'command = "npx"',
      '',
      '[mcp_servers.agent-nexus-all]',
      'url = "http://old:8443/mcp/all"',
      '',
      '[model_providers.custom]',
      'name = "custom"',
    ].join('\n');
    const updatedToml = upsertCodexTomlGateways(
      sampleToml,
      [{ key: 'agent-nexus-all', url: 'http://127.0.0.1:8443/mcp/all', authHeader: 'Bearer anx_test' }],
      true
    );
    if (
      !updatedToml.includes('url = "http://127.0.0.1:8443/mcp/all"') ||
      !updatedToml.includes('http_headers = { Authorization = "Bearer anx_test" }') ||
      !updatedToml.includes('[mcp_servers.drawio]') ||
      !updatedToml.includes('[model_providers.custom]') ||
      !updatedToml.includes('url = "should-not-touch"') ||
      updatedToml.includes('url = "http://old:8443/mcp/all"')
    ) {
      throw new Error('Codex TOML gateway upsert self-test failed');
    }

    console.log(
      JSON.stringify({
        ok: true,
        version: DEPLOYER_VERSION,
        isSea: isSeaMode(),
        filesCount: payload.files.length,
        uiBytes: Buffer.byteLength(uiHtml, 'utf8'),
        archiveBytes: tarGz.length,
      })
    );
    process.exit(0);
  } catch (err) {
    console.error(
      JSON.stringify({
        ok: false,
        isSea: isSeaMode(),
        error: err instanceof Error ? err.message : String(err),
      })
    );
    process.exit(1);
  }
}

async function runHeadlessDeploy(cli) {
  const host = String(cli.host || '').trim();
  if (!host) {
    console.error('[agent-nexus-deployer] Error: --host <ip> is required with --deploy');
    process.exit(1);
  }

  let authType = 'agent';
  if (cli.password) {
    authType = 'password';
  } else if (cli['key-file']) {
    authType = 'key';
  } else if (cli.agent) {
    authType = 'agent';
  }

  const deployParams = {
    name: String(cli.name || host),
    host,
    sshPort: Number(cli['ssh-port']) || 22,
    sshUser: String(cli.user || 'root'),
    authType,
    identityFilePath: cli['key-file'] ? String(cli['key-file']) : '',
    sshPassword: cli.password ? String(cli.password) : '',
    sshPassphrase: cli.passphrase ? String(cli.passphrase) : '',
    webPort: Number(cli['web-port']) || 8443,
    deployRoot: String(cli['deploy-root'] || '/opt/mcp-relay'),
    adminUser: String(cli['admin-user'] || 'admin'),
    adminPass: cli['admin-pass'] ? String(cli['admin-pass']) : '',
    resetAdminAuth: Boolean(cli['reset-admin-auth']),
    customToken: cli.token ? String(cli.token) : '',
    domain: cli.domain ? String(cli.domain) : '',
    proxyMode: cli['proxy-mode'] ? String(cli['proxy-mode']) : (cli.domain ? 'nginx' : 'direct'),
    killPortConflict: Boolean(cli['kill-port-conflict']),
  };

  console.log(`=== AgentNexus Deployer v${DEPLOYER_VERSION} (Headless CLI Mode) ===`);
  const job = createDeployJob();
  try {
    const result = await executeDeploymentPipeline(job, deployParams, (entry) => {
      const tag = entry.level.toUpperCase().padEnd(5, ' ');
      console.log(`[${entry.stage}] ${tag} ${entry.text}`);
    });
    console.log('\n=== Deployment Complete ===');
    console.log(`Web Workbench URL : ${result.webUrl}`);
    console.log(`MCP Gateway URL   : ${result.mcpGatewayPrefix}`);
    console.log(`Admin Username    : ${result.adminUser}`);
    if (result.adminPass) {
      console.log(`Admin Password    : ${result.adminPass} (auto-generated)`);
    }
    console.log(`Gateway Token     : ${result.gatewayToken}`);
    console.log(`Public Reachable  : ${result.publicReachable ? 'YES' : 'NO'}`);
    console.log(`Note              : ${result.securityGroupTip}`);
    process.exit(0);
  } catch (err) {
    console.error(`\n[DEPLOY FAILED] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

async function main() {
  const rawArgv =
    isSeaMode() && process.argv[1] && process.argv[1].startsWith('-')
      ? process.argv.slice(1)
      : process.argv.slice(2);
  const cli = parseCliArgs(rawArgv);

  if (cli.version) {
    console.log(`agent-nexus-deployer v${DEPLOYER_VERSION}`);
    process.exit(0);
  }

  if (cli.help) {
    printCliHelp();
    process.exit(0);
  }

  if (cli['self-test']) {
    await runSelfTest();
    return;
  }

  if (cli.deploy) {
    await runHeadlessDeploy(cli);
    return;
  }

  const requestedPort = cli.port !== undefined ? Number(cli.port) : 0;
  if (!Number.isInteger(requestedPort) || requestedPort < 0 || requestedPort > 65535) {
    console.error(`[agent-nexus-deployer] Invalid --port: ${cli.port}`);
    process.exit(1);
  }

  const server = createLocalHttpServer();
  const port = await listenOnAvailablePort(server, requestedPort);
  const localUrl = `http://127.0.0.1:${port}/`;
  const payload = loadPayloadFiles();

  console.log('');
  console.log('================================================================');
  console.log(`  AgentNexus Deployer v${DEPLOYER_VERSION} ${isSeaMode() ? '(Standalone EXE)' : '(Node Mode)'}`);
  console.log('----------------------------------------------------------------');
  console.log(`  Deployer GUI  : ${localUrl}`);
  console.log(`  Embedded Files: ${payload.files.length} suite files ready for offline SCP`);
  console.log(`  Local Profiles: ${SERVERS_FILE}`);
  console.log('  Press Ctrl+C to close this deployer window after setup.');
  console.log('================================================================');
  console.log('');

  if (!cli['no-open']) {
    openBrowserUrl(localUrl);
  }

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[agent-nexus-deployer] Fatal error:', err);
  process.exit(1);
});
