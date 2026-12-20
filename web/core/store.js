(function (global) {
  'use strict';

  var STORAGE_KEY = 'mcp_relay_workbench_state_v2';
  var UNDO_BACKUP_KEY = 'mcp_relay_undo_backup_v1';
  var MAX_CONSOLE_ENTRIES = 300;
  var MAX_MCP_LOGS = 250;
  var MAX_TRANSFERS = 50;

  global.MCPRelay = global.MCPRelay || {};

  function deepClone(obj) {
    if (obj === undefined) return undefined;
    return JSON.parse(JSON.stringify(obj));
  }

  function nowTimeLabel() {
    var d = new Date();
    var hh = String(d.getHours()).padStart(2, '0');
    var mm = String(d.getMinutes()).padStart(2, '0');
    var ss = String(d.getSeconds()).padStart(2, '0');
    return hh + ':' + mm + ':' + ss;
  }

  function randomId(prefix) {
    var rand = '';
    if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
      var buf = new Uint8Array(6);
      global.crypto.getRandomValues(buf);
      for (var i = 0; i < buf.length; i++) {
        rand += buf[i].toString(16).padStart(2, '0');
      }
    } else {
      rand = Math.random().toString(16).slice(2, 14);
    }
    return (prefix || 'id') + '-' + rand;
  }

  function generateSecureToken(prefix) {
    var p = prefix || 'mcpr_live_';
    var chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    var out = '';
    if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
      var arr = new Uint8Array(28);
      global.crypto.getRandomValues(arr);
      for (var i = 0; i < arr.length; i++) {
        out += chars[arr[i] % chars.length];
      }
    } else {
      for (var j = 0; j < 28; j++) {
        out += chars[Math.floor(Math.random() * chars.length)];
      }
    }
    return p + out;
  }

  function sanitizeSlug(name) {
    var base = String(name || 'mcp-service')
      .toLowerCase()
      .replace(/-mcp$/, '')
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return base || 'mcp-service';
  }

  function isHttpOrigin() {
    return Boolean(global.location && /^https?:$/i.test(global.location.protocol));
  }

  function isSelfHostServer(srv) {
    return Boolean(srv && (srv.isSelfHost === true || srv.id === 'srv-self-host'));
  }

  function buildEndpointUrl(server, slug) {
    if (!server) return '';
    if (isSelfHostServer(server)) {
      var pubBase =
        (global.MCPRelay && global.MCPRelay.gatewayInfo && global.MCPRelay.gatewayInfo.publicUrl) ||
        (isHttpOrigin() ? global.location.origin : '') ||
        'http://127.0.0.1:8443';
      return String(pubBase).replace(/\/+$/, '') + '/mcp/' + sanitizeSlug(slug);
    }
    var proto = server.gatewayProtocol === 'http' ? 'http' : 'https';
    var host = String(server.host || '127.0.0.1')
      .trim()
      .replace(/^https?:\/\//i, '')
      .replace(/\/+$/, '');
    var port = Number(server.gatewayPort) || 8443;
    return proto + '://' + host + ':' + port + '/mcp/' + sanitizeSlug(slug);
  }

  /* ---- Color & Appearance Helpers ---- */

  function parseHexColor(hex) {
    if (typeof hex !== 'string') return { r: 34, g: 211, b: 238, hex: '#22D3EE' };
    var cleaned = hex.trim().replace(/^#/, '');
    if (cleaned.length === 3) {
      cleaned = cleaned[0] + cleaned[0] + cleaned[1] + cleaned[1] + cleaned[2] + cleaned[2];
    }
    if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) {
      return { r: 34, g: 211, b: 238, hex: '#22D3EE' };
    }
    return {
      r: parseInt(cleaned.slice(0, 2), 16),
      g: parseInt(cleaned.slice(2, 4), 16),
      b: parseInt(cleaned.slice(4, 6), 16),
      hex: '#' + cleaned.toUpperCase()
    };
  }

  function lightenHex(rgb, amount) {
    var mix = function (c) {
      return Math.min(255, Math.round(c + (255 - c) * amount));
    };
    var toHex = function (n) {
      return n.toString(16).padStart(2, '0');
    };
    return '#' + (toHex(mix(rgb.r)) + toHex(mix(rgb.g)) + toHex(mix(rgb.b))).toUpperCase();
  }

  function darkenHex(rgb, amount) {
    var mix = function (c) { return Math.max(0, Math.round(c * (1 - amount))); };
    var toHex = function (n) { return n.toString(16).padStart(2, '0'); };
    return '#' + (toHex(mix(rgb.r)) + toHex(mix(rgb.g)) + toHex(mix(rgb.b))).toUpperCase();
  }

  var LIGHT_ACCENT_MAP = {
    '#22D3EE': '#0891B2',
    '#3B82F6': '#2563EB',
    '#D92672': '#BE185D',
    '#10B981': '#059669',
    '#F59E0B': '#D97706'
  };

  function relativeLuminance(rgb) {
    var channels = [rgb.r, rgb.g, rgb.b].map(function (v) {
      var s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  }

  function applyAppearance(settings) {
    if (!global.document || !global.document.documentElement) return;
    var root = global.document.documentElement;
    var s = settings || {};

    var theme = ['obsidian', 'carbon', 'plum', 'light'].indexOf(s.themeVariant) >= 0 ? s.themeVariant : 'light';
    var isLight = theme === 'light';
    var density = ['compact', 'comfortable', 'spacious'].indexOf(s.density) >= 0 ? s.density : 'comfortable';
    var reducedMotion = Boolean(s.reducedMotion);

    root.setAttribute('data-theme', theme);
    root.setAttribute('data-density', density);
    root.setAttribute('data-reduced-motion', reducedMotion ? 'true' : 'false');
    root.style.colorScheme = isLight ? 'light' : 'dark';

    var baseRgb = parseHexColor(s.accentColor || '#22D3EE');
    var effectiveRgb = baseRgb;
    if (isLight) {
      if (LIGHT_ACCENT_MAP[baseRgb.hex]) {
        effectiveRgb = parseHexColor(LIGHT_ACCENT_MAP[baseRgb.hex]);
      } else if (relativeLuminance(baseRgb) > 0.34) {
        effectiveRgb = parseHexColor(darkenHex(baseRgb, 0.34));
      }
    }

    var hoverHex = isLight ? darkenHex(effectiveRgb, 0.14) : lightenHex(effectiveRgb, 0.14);
    var lum = relativeLuminance(effectiveRgb);
    var fgHex = lum > 0.185 ? '#061318' : '#FFFFFF';
    var soft = 'rgba(' + effectiveRgb.r + ', ' + effectiveRgb.g + ', ' + effectiveRgb.b + ', ' + (isLight ? '0.10' : '0.13') + ')';
    var border = 'rgba(' + effectiveRgb.r + ', ' + effectiveRgb.g + ', ' + effectiveRgb.b + ', ' + (isLight ? '0.32' : '0.36') + ')';
    var ring = 'rgba(' + effectiveRgb.r + ', ' + effectiveRgb.g + ', ' + effectiveRgb.b + ', ' + (isLight ? '0.22' : '0.25') + ')';

    root.style.setProperty('--accent', effectiveRgb.hex);
    root.style.setProperty('--accent-hover', hoverHex);
    root.style.setProperty('--accent-soft', soft);
    root.style.setProperty('--accent-border', border);
    root.style.setProperty('--accent-ring', ring);
    root.style.setProperty('--border-accent', border);
    root.style.setProperty('--accent-fg', fgHex);

    var monoChoice = String(s.monoFont || 'JetBrains Mono').trim();
    var monoStack = monoChoice === 'monospace'
      ? 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'
      : "'" + monoChoice.replace(/'/g, '') + "', 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    root.style.setProperty('--font-mono', monoStack);

    var fontSize = Number(s.fontSize);
    if (!isFinite(fontSize) || fontSize < 11 || fontSize > 18) {
      fontSize = 13.5;
    }
    root.style.setProperty('--font-size-base', fontSize + 'px');
  }

  /* ---- State Sanitization & Hydration ---- */

  function sha256HexSync(message) {
    function rotr(n, x) { return (x >>> n) | (x << (32 - n)); }
    var K = [
      0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
      0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
      0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
      0x983e5152,0xa831c66d,0xb00327c8,0xbef9a3f7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
      0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
      0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
      0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
      0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
    ];
    // Fix K[27] constant (0xbf597fc7)
    K[27] = 0xbf597fc7;
    var bytes = [];
    for (var i = 0; i < message.length; i++) {
      var code = message.charCodeAt(i);
      if (code < 0x80) bytes.push(code);
      else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      else if (code >= 0xd800 && code <= 0xdbff && i + 1 < message.length) {
        var next = message.charCodeAt(++i);
        var cp = 0x10000 + (((code & 0x3ff) << 10) | (next & 0x3ff));
        bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
      } else {
        bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
      }
    }
    var bitLen = bytes.length * 8;
    bytes.push(0x80);
    while ((bytes.length % 64) !== 56) bytes.push(0);
    for (var hi = 3; hi >= 0; hi--) bytes.push((Math.floor(bitLen / 0x100000000) >>> (hi * 8)) & 0xff);
    for (var lo = 3; lo >= 0; lo--) bytes.push((bitLen >>> (lo * 8)) & 0xff);
    var H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    var W = new Array(64);
    for (var off = 0; off < bytes.length; off += 64) {
      for (var t = 0; t < 16; t++) {
        W[t] = (bytes[off + t * 4] << 24) | (bytes[off + t * 4 + 1] << 16) | (bytes[off + t * 4 + 2] << 8) | bytes[off + t * 4 + 3];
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
      H[0]=(H[0]+a)|0; H[1]=(H[1]+b)|0; H[2]=(H[2]+c)|0; H[3]=(H[3]+d)|0;
      H[4]=(H[4]+e)|0; H[5]=(H[5]+f)|0; H[6]=(H[6]+g)|0; H[7]=(H[7]+h)|0;
    }
    return H.map(function (v) { return (v >>> 0).toString(16).padStart(8, '0'); }).join('');
  }

  function computeSkillHash(files) {
    var sorted = (Array.isArray(files) ? files : []).map(function (f) {
      return {
        path: String(f.path || '').replace(/\\/g, '/'),
        content: String(f.content || '').replace(/\r\n/g, '\n')
      };
    }).sort(function (a, b) {
      return a.path < b.path ? -1 : (a.path > b.path ? 1 : 0);
    });
    var buf = '';
    for (var i = 0; i < sorted.length; i++) {
      buf += sorted[i].path + '\0' + sorted[i].content + '\n';
    }
    return sha256HexSync(buf).slice(0, 12);
  }

  var SKILL_IGNORE_SEGMENTS = {
    '.git': 1,
    'node_modules': 1,
    '.venv': 1,
    'venv': 1,
    '__pycache__': 1,
    '.DS_Store': 1,
    'Thumbs.db': 1,
    'dist': 1,
    'build': 1,
    '.next': 1,
    '.cache': 1,
    '.pytest_cache': 1,
    '.mypy_cache': 1,
    'target': 1,
    '.turbo': 1,
    'coverage': 1
  };
  var MAX_SKILL_FILE_CHARS = 512 * 1024;
  var SKILL_BINARY_EXT_RE = /\.(png|jpe?g|gif|webp|ico|bmp|tiff?|mp4|webm|mov|mp3|wav|ogg|pdf|zip|tar|gz|tgz|7z|rar|exe|dll|so|dylib|node|wasm|pyc|pyo|whl|jar|bin|pack|idx|sqlite3?|db|woff2?|ttf|eot)$/i;

  function sanitizeSkillSlug(name) {
    var base = String(name || 'my-skill')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80);
    return base || 'my-skill';
  }

  function sanitizeSkillFiles(rawFiles) {
    if (!Array.isArray(rawFiles)) return [];
    var cleaned = [];
    for (var i = 0; i < rawFiles.length; i++) {
      var f = rawFiles[i];
      if (!f || typeof f !== 'object') continue;
      var cleanPath = String(f.path || 'SKILL.md').trim().replace(/\\/g, '/').replace(/^\/+/, '');
      if (!cleanPath || cleanPath.indexOf('\0') >= 0) continue;
      var segs = cleanPath.split('/');
      var skip = false;
      for (var s = 0; s < segs.length; s++) {
        if (!segs[s] || segs[s] === '.' || segs[s] === '..' || SKILL_IGNORE_SEGMENTS[segs[s]]) {
          skip = true;
          break;
        }
      }
      if (skip) continue;
      var enc = f.encoding === 'base64' ? 'base64' : 'utf8';
      if (f.offloaded === true) {
        cleaned.push({
          path: cleanPath,
          encoding: enc,
          bytes: Number(f.bytes !== undefined ? f.bytes : (f.sizeBytes || f.size)) || 0,
          offloaded: true
        });
        continue;
      }
      if (SKILL_BINARY_EXT_RE.test(segs[segs.length - 1] || '')) continue;
      var content = String(f.content !== undefined && f.content !== null ? f.content : '');
      if (content.length > MAX_SKILL_FILE_CHARS) continue;
      if (content.indexOf('\0') >= 0) continue;
      cleaned.push({
        path: cleanPath,
        content: content,
        encoding: enc
      });
    }
    return cleaned;
  }

  function stripTransientMcpPayloads(mcp) {
    if (!mcp || typeof mcp !== 'object') return mcp;
    var copy = deepClone(mcp);
    delete copy.files;
    delete copy.archiveBase64;
    delete copy.archiveBuffer;
    return copy;
  }

  function sanitizeSkill(raw) {
    var p = (raw && typeof raw === 'object') ? raw : {};
    var slug = sanitizeSkillSlug(p.slug || p.name || 'my-skill');
    var cleanedFiles = sanitizeSkillFiles(p.files);
    var explicitOffloadedEmpty = Boolean(p.filesOffloaded === true && Array.isArray(p.files) && cleanedFiles.length === 0 && p.files.length === 0);
    var files = (cleanedFiles.length > 0 || explicitOffloadedEmpty)
      ? cleanedFiles
      : [{
          path: 'SKILL.md',
          encoding: 'utf8',
          content: '---\nname: ' + slug + '\nversion: ' + (p.version || '1.0.0') + '\ndescription: ' + (p.description || 'Custom AI Skill') + '\n---\n\n# ' + (p.name || slug) + '\n'
        }];
    var hasOffloadedStub = files.some(function (f) { return Boolean(f && f.offloaded); });
    var isFilesOffloaded = Boolean(
      hasOffloadedStub ||
      explicitOffloadedEmpty ||
      (p.filesOffloaded === true && Number(p.fileCount) > files.length)
    );

    var totalBytes = 0;
    for (var i = 0; i < files.length; i++) {
      var item = files[i];
      if (!item) continue;
      if (item.offloaded) {
        totalBytes += Number(item.bytes) || 0;
      } else {
        totalBytes += String(item.content || '').length;
      }
    }
    if (isFilesOffloaded && totalBytes === 0 && Number(p.totalBytes) > 0) {
      totalBytes = Number(p.totalBytes);
    }

    var rawHash = (typeof p.hash === 'string' && p.hash.trim()) ? p.hash.trim() : '';
    var computedHash = (!hasOffloadedStub && !isFilesOffloaded)
      ? computeSkillHash(files)
      : (rawHash || computeSkillHash(files));
    var fileCount = (isFilesOffloaded && Number(p.fileCount) > files.length)
      ? Number(p.fileCount)
      : files.length;

    var sanitized = {
      id: p.id || ('skill-' + slug + '-' + randomId('').slice(1, 5)),
      slug: slug,
      name: String(p.name || slug).trim() || slug,
      version: String(p.version || '1.0.0').trim() || '1.0.0',
      description: String(p.description || '').trim(),
      tags: Array.isArray(p.tags) ? p.tags.map(function (t) { return String(t).trim(); }).filter(Boolean) : [],
      sourceType: p.sourceType !== undefined && p.sourceType !== null ? String(p.sourceType) : '',
      sourceLabel: p.sourceLabel !== undefined && p.sourceLabel !== null ? String(p.sourceLabel) : '',
      agents: Array.isArray(p.agents) ? p.agents.map(function (a) { return String(a).trim(); }).filter(Boolean) : [],
      files: files,
      fileCount: fileCount,
      filesOffloaded: isFilesOffloaded,
      hash: computedHash,
      totalBytes: totalBytes,
      updatedAt: p.updatedAt || new Date().toISOString(),
      syncMap: p.syncMap && typeof p.syncMap === 'object' ? deepClone(p.syncMap) : {}
    };
    return sanitized;
  }

  function createSkillObject(partial) {
    return sanitizeSkill(partial);
  }

  function createCleanState() {
    if (global.MCPRelayMockData && typeof global.MCPRelayMockData.createEmptyState === 'function') {
      return global.MCPRelayMockData.createEmptyState();
    }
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
      console: { activeTab: 'logs', collapsed: true, logs: [], transfers: [], diagnostics: [] },
      settings: {
        themeVariant: 'light',
        accentColor: '#22D3EE',
        density: 'comfortable',
        monoFont: 'JetBrains Mono',
        fontSize: 13.5,
        sidebarCollapsed: false,
        showSparklines: true,
        reducedMotion: false,
        connectionMode: 'live',
        sshBridgeUrl: 'http://127.0.0.1:17320',
        defaultPage: 'mcp-hub',
        language: 'zh-CN',
        localMcpDir: '~/mcp-servers',
        healthPollIntervalSec: 30,
        requestTimeoutMs: 10000,
        notifyOnDeploy: true,
        notifyOnOffline: true,
        defaultTransport: 'stdio',
        defaultBridgeMode: 'auto-http',
        defaultProcessManager: 'systemd',
        autoCompressUpload: true,
        autoRollbackOnFail: true,
        ignorePatterns: '.git, node_modules, .venv, __pycache__, .DS_Store',
        maskSecretsByDefault: true,
        autoLockMinutes: 0
      }
    };
  }

  function createDemoFallbackState() {
    if (global.MCPRelayMockData && typeof global.MCPRelayMockData.createDemoState === 'function') {
      return global.MCPRelayMockData.createDemoState();
    }
    if (global.MCPRelayMockData && typeof global.MCPRelayMockData.createDefaultState === 'function') {
      return global.MCPRelayMockData.createDefaultState();
    }
    return createCleanState();
  }

  function normalizeState(raw) {
    var base = createCleanState();
    if (!raw || typeof raw !== 'object') return base;

    var merged = {
      version: 2,
      activeServerId: raw.activeServerId || null,
      servers: Array.isArray(raw.servers) ? raw.servers : base.servers,
      mcps: Array.isArray(raw.mcps) ? raw.mcps : base.mcps,
      skills: Array.isArray(raw.skills)
        ? raw.skills.filter(function (sk) { return Boolean(sk && typeof sk === 'object'); }).map(sanitizeSkill)
        : (base.skills || []),
      agentRules: Array.isArray(raw.agentRules) ? raw.agentRules : (base.agentRules || []),
      agentProfiles: Array.isArray(raw.agentProfiles) ? raw.agentProfiles : (base.agentProfiles || []),
      vaultSecrets: Array.isArray(raw.vaultSecrets) ? raw.vaultSecrets : (base.vaultSecrets || []),
      cronJobs: Array.isArray(raw.cronJobs) ? raw.cronJobs : (base.cronJobs || []),
      playgroundHistory: Array.isArray(raw.playgroundHistory) ? raw.playgroundHistory : (base.playgroundHistory || []),
      auditEvents: Array.isArray(raw.auditEvents) ? raw.auditEvents : (base.auditEvents || []),
      alertWebhooks: Array.isArray(raw.alertWebhooks) ? raw.alertWebhooks : (base.alertWebhooks || []),
      catalogCustom: Array.isArray(raw.catalogCustom) ? raw.catalogCustom : (base.catalogCustom || []),
      aiConfig: Object.assign(
        {},
        base.aiConfig || {
          activeProviderId: '',
          providers: [],
          autoRedactSecrets: true,
          defaultIncludeOps: true,
          defaultIncludeLogs: true,
          defaultIncludeAudit: true
        },
        raw.aiConfig && typeof raw.aiConfig === 'object' ? raw.aiConfig : {},
        {
          providers: (raw.aiConfig && Array.isArray(raw.aiConfig.providers)) ? raw.aiConfig.providers : []
        }
      ),
      aiReports: Array.isArray(raw.aiReports) ? raw.aiReports : (base.aiReports || []),
      console: {
        activeTab: (raw.console && raw.console.activeTab) || 'logs',
        collapsed: raw.console && typeof raw.console.collapsed === 'boolean' ? raw.console.collapsed : base.console.collapsed,
        logs: (raw.console && Array.isArray(raw.console.logs)) ? raw.console.logs : base.console.logs,
        transfers: (raw.console && Array.isArray(raw.console.transfers)) ? raw.console.transfers : base.console.transfers,
        diagnostics: (raw.console && Array.isArray(raw.console.diagnostics)) ? raw.console.diagnostics : base.console.diagnostics
      },
      settings: Object.assign({}, base.settings, raw.settings && typeof raw.settings === 'object' ? raw.settings : {})
    };

    var hasActive = merged.servers.some(function (s) { return s.id === merged.activeServerId; });
    if (!hasActive) {
      var defSrv = merged.servers.find(function (s) { return s.isDefault; }) || merged.servers[0];
      merged.activeServerId = defSrv ? defSrv.id : null;
    }

    return merged;
  }

  function loadInitialState() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        return normalizeState(JSON.parse(raw));
      }
    } catch (err) {
      // Fall back to clean production state when localStorage is unavailable or corrupt
    }
    return createCleanState();
  }

  var LOCAL_SKILLS_SLIM_THRESHOLD = Math.floor(1.5 * 1024 * 1024);

  function estimateSkillsBytes(skills) {
    if (!Array.isArray(skills) || !skills.length) return 0;
    var total = 0;
    for (var i = 0; i < skills.length; i++) {
      var sk = skills[i];
      if (!sk) continue;
      if (Array.isArray(sk.files)) {
        for (var j = 0; j < sk.files.length; j++) {
          var f = sk.files[j];
          if (f && !f.offloaded && f.content) total += String(f.content).length;
        }
      } else if (typeof sk.totalBytes === 'number' && sk.totalBytes > 0 && !sk.filesOffloaded) {
        total += sk.totalBytes;
      }
      if (total > LOCAL_SKILLS_SLIM_THRESHOLD) return total;
    }
    return total;
  }

  function buildSlimLocalState(targetState) {
    if (!targetState || typeof targetState !== 'object') return targetState;
    return Object.assign({}, targetState, {
      mcps: (targetState.mcps || []).map(stripTransientMcpPayloads),
      skills: (targetState.skills || []).map(function (sk) {
        if (!sk || typeof sk !== 'object') return sk;
        var hasOffloaded = false;
        var slimFiles = (sk.files || []).map(function (f) {
          if (!f || typeof f !== 'object') return f;
          if (f.offloaded) {
            hasOffloaded = true;
            return {
              path: f.path,
              encoding: f.encoding === 'base64' ? 'base64' : 'utf8',
              bytes: Number(f.bytes) || 0,
              offloaded: true
            };
          }
          var isSkillMd = String(f.path || '').toLowerCase() === 'skill.md';
          if (isSkillMd && String(f.content || '').length <= 32 * 1024) {
            return f;
          }
          hasOffloaded = true;
          return {
            path: f.path,
            encoding: f.encoding === 'base64' ? 'base64' : 'utf8',
            bytes: String(f.content || '').length,
            offloaded: true
          };
        });
        return Object.assign({}, sk, {
          files: slimFiles,
          filesOffloaded: Boolean(sk.filesOffloaded || hasOffloaded)
        });
      })
    });
  }

  function saveState(nextState) {
    if (!global.localStorage || !nextState) return;
    if (estimateSkillsBytes(nextState.skills) > LOCAL_SKILLS_SLIM_THRESHOLD) {
      try {
        global.localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSlimLocalState(nextState)));
      } catch (_) {}
      return;
    }
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
    } catch (err) {
      // If state exceeds browser's ~5MB localStorage quota (e.g. large Skill library),
      // cache a lightweight metadata snapshot locally while full state persists on server.
      try {
        global.localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSlimLocalState(nextState)));
      } catch (_) {}
    }
  }

  function saveUndoBackup(reason, snapshotState) {
    if (!global.localStorage || !snapshotState) return;
    var buildEnvelope = function (stObj) {
      return {
        savedAt: new Date().toISOString(),
        reason: reason,
        serversCount: (snapshotState.servers || []).length,
        mcpsCount: (snapshotState.mcps || []).length,
        skillsCount: (snapshotState.skills || []).length,
        state: stObj
      };
    };
    if (estimateSkillsBytes(snapshotState.skills) > LOCAL_SKILLS_SLIM_THRESHOLD) {
      try {
        global.localStorage.setItem(UNDO_BACKUP_KEY, JSON.stringify(buildEnvelope(buildSlimLocalState(snapshotState))));
      } catch (_) {}
      return;
    }
    try {
      global.localStorage.setItem(UNDO_BACKUP_KEY, JSON.stringify(buildEnvelope(snapshotState)));
    } catch (_) {
      try {
        global.localStorage.setItem(UNDO_BACKUP_KEY, JSON.stringify(buildEnvelope(buildSlimLocalState(snapshotState))));
      } catch (_e) {}
    }
  }

  /* ---- Native Server-Side State Persistence (/api/workbench/state) ---- */

  var CLIENT_ID = randomId('client');
  var PATCHABLE_DOMAINS = [
    'settings',
    'activeServerId',
    'servers',
    'mcps',
    'skills',
    'agentRules',
    'agentProfiles',
    'vaultSecrets',
    'cronJobs',
    'playgroundHistory',
    'alertWebhooks',
    'catalogCustom',
    'aiConfig',
    'aiReports'
  ];

  var state = loadInitialState();
  var listeners = [];
  var cloudCompatListeners = [];
  var hasHydratedFromServer = false;
  var isHydrating = false;
  var autoSaveTimer = null;
  var lastSyncedPayloadJson = '';
  var serverRevision = 0;
  var dirtyDomains = {};
  var saveInFlightPromise = null;
  var skillLoadInFlight = {};
  var serverSyncStatus = {
    state: isHttpOrigin() ? 'synced' : 'offline',
    lastSavedAt: null,
    error: null
  };

  applyAppearance(state.settings);

  function markDomainDirty(domainKey) {
    if (!domainKey || isHydrating || global.__mcpRelaySkipNextCloudAutoPush) return;
    if (domainKey === '__full__') {
      dirtyDomains = { __full__: true };
      return;
    }
    dirtyDomains[domainKey] = true;
  }

  function hasAnyDirtyDomain(mapObj) {
    var m = mapObj || dirtyDomains;
    for (var k in m) {
      if (Object.prototype.hasOwnProperty.call(m, k) && m[k]) return true;
    }
    return false;
  }

  function setServerSyncStatus(patch) {
    serverSyncStatus = Object.assign({}, serverSyncStatus, patch || {});
    if (global.dispatchEvent && typeof global.CustomEvent === 'function') {
      try {
        global.dispatchEvent(new global.CustomEvent('mcprelay:syncstatus', {
          detail: Object.assign({}, serverSyncStatus)
        }));
      } catch (_) {}
    }
    var cCopy = cloudCompatListeners.slice();
    for (var i = 0; i < cCopy.length; i++) {
      try { cCopy[i](serverSyncStatus); } catch (_) {}
    }
  }

  function getAuthSessionToken() {
    if (global.MCPRelay && global.MCPRelay.auth && typeof global.MCPRelay.auth.getSessionToken === 'function') {
      var tok = global.MCPRelay.auth.getSessionToken();
      if (tok) return tok;
    }
    if (global.MCPRelay && global.MCPRelay.gatewayInfo && global.MCPRelay.gatewayInfo.gatewayToken) {
      return String(global.MCPRelay.gatewayInfo.gatewayToken);
    }
    return '';
  }

  function getAuthToken() {
    return getAuthSessionToken();
  }

  function findSkillInState(idOrSlug) {
    if (idOrSlug === undefined || idOrSlug === null) return null;
    var key = String(idOrSlug).trim();
    if (!key || !Array.isArray(state.skills)) return null;
    var exact = state.skills.find(function (s) {
      return Boolean(s && (s.id === key || s.slug === key));
    });
    if (exact) return exact;
    var normSlug = sanitizeSkillSlug(key);
    return state.skills.find(function (s) {
      return Boolean(s && s.slug === normSlug);
    }) || null;
  }

  function skillHasOffloadedFiles(skill) {
    if (!skill || typeof skill !== 'object') return false;
    if (Array.isArray(skill.files) && skill.files.some(function (f) { return Boolean(f && f.offloaded); })) {
      return true;
    }
    if (skill.filesOffloaded === true && (!Array.isArray(skill.files) || skill.files.length === 0 || Number(skill.fileCount) > skill.files.length)) {
      return true;
    }
    return false;
  }

  function hydrateSkillFilesInMemory(skill, loadedFiles, loadedHash) {
    if (!skill || !Array.isArray(loadedFiles)) return skill;
    var hydrated = [];
    var totalBytes = 0;
    for (var i = 0; i < loadedFiles.length; i++) {
      var f = loadedFiles[i];
      if (!f || typeof f !== 'object') continue;
      var cleanPath = String(f.path || 'SKILL.md').trim().replace(/\\/g, '/').replace(/^\/+/, '');
      if (!cleanPath) continue;
      var content = String(f.content !== undefined && f.content !== null ? f.content : '');
      hydrated.push({
        path: cleanPath,
        content: content,
        encoding: f.encoding === 'base64' ? 'base64' : 'utf8',
        offloaded: false
      });
      totalBytes += content.length;
    }
    var resolvedHash = (typeof loadedHash === 'string' && loadedHash.trim())
      ? loadedHash.trim()
      : (hydrated.length > 0 ? computeSkillHash(hydrated) : (skill.hash || ''));

    function applyToTarget(target) {
      if (!target || typeof target !== 'object') return;
      target.files = hydrated;
      target.filesOffloaded = false;
      target.fileCount = hydrated.length;
      target.totalBytes = totalBytes;
      if (resolvedHash) target.hash = resolvedHash;
    }

    applyToTarget(skill);
    var currentInState = findSkillInState(skill.id || skill.slug);
    if (currentInState && currentInState !== skill) {
      applyToTarget(currentInState);
      return currentInState;
    }
    return skill;
  }

  function extractPersistableDomain(targetState, domainKey) {
    var s = targetState || state;
    switch (domainKey) {
      case 'activeServerId':
        return s.activeServerId || null;
      case 'servers':
        return deepClone(s.servers || []);
      case 'mcps':
        return (s.mcps || []).map(stripTransientMcpPayloads);
      case 'skills':
        return (s.skills || []).map(function (sk) {
          if (!sk || typeof sk !== 'object') return sk;
          return sanitizeSkill(sk);
        });
      case 'agentRules':
        return deepClone(s.agentRules || []);
      case 'agentProfiles':
        return deepClone(s.agentProfiles || []);
      case 'vaultSecrets':
        return deepClone(s.vaultSecrets || []);
      case 'cronJobs':
        return deepClone(s.cronJobs || []);
      case 'playgroundHistory':
        return deepClone((s.playgroundHistory || []).slice(0, 50));
      case 'auditEvents':
        return deepClone((s.auditEvents || []).slice(0, 250));
      case 'alertWebhooks':
        return deepClone(s.alertWebhooks || []);
      case 'catalogCustom':
        return deepClone(s.catalogCustom || []);
      case 'aiConfig':
        return deepClone(s.aiConfig || {
          activeProviderId: '',
          providers: [],
          autoRedactSecrets: true,
          defaultIncludeOps: true,
          defaultIncludeLogs: true,
          defaultIncludeAudit: true
        });
      case 'aiReports':
        return deepClone((s.aiReports || []).slice(0, 40));
      case 'console':
        return {
          activeTab: (s.console && s.console.activeTab) || 'logs',
          collapsed: s.console ? Boolean(s.console.collapsed) : true,
          logs: deepClone(((s.console && s.console.logs) || []).slice(-100)),
          transfers: [],
          diagnostics: deepClone(((s.console && s.console.diagnostics) || []).slice(-100))
        };
      case 'settings':
        return deepClone(s.settings || {});
      default:
        return s[domainKey] !== undefined ? deepClone(s[domainKey]) : undefined;
    }
  }

  function buildPersistableSnapshot(targetState) {
    var s = targetState || state;
    return {
      version: 2,
      activeServerId: extractPersistableDomain(s, 'activeServerId'),
      servers: extractPersistableDomain(s, 'servers'),
      mcps: extractPersistableDomain(s, 'mcps'),
      skills: extractPersistableDomain(s, 'skills'),
      agentRules: extractPersistableDomain(s, 'agentRules'),
      agentProfiles: extractPersistableDomain(s, 'agentProfiles'),
      vaultSecrets: extractPersistableDomain(s, 'vaultSecrets'),
      cronJobs: extractPersistableDomain(s, 'cronJobs'),
      playgroundHistory: extractPersistableDomain(s, 'playgroundHistory'),
      auditEvents: extractPersistableDomain(s, 'auditEvents'),
      alertWebhooks: extractPersistableDomain(s, 'alertWebhooks'),
      catalogCustom: extractPersistableDomain(s, 'catalogCustom'),
      aiConfig: extractPersistableDomain(s, 'aiConfig'),
      aiReports: extractPersistableDomain(s, 'aiReports'),
      console: extractPersistableDomain(s, 'console'),
      settings: extractPersistableDomain(s, 'settings')
    };
  }

  function extractPersistableState() {
    return buildPersistableSnapshot(state);
  }

  function prepareJsonBodyMaybeGzip(bodyStr, thresholdBytes) {
    var limit = typeof thresholdBytes === 'number' ? thresholdBytes : (128 * 1024);
    if (
      bodyStr.length > limit &&
      typeof global.CompressionStream === 'function' &&
      typeof global.Response === 'function' &&
      typeof global.Blob === 'function'
    ) {
      return Promise.resolve().then(function () {
        var rawBlob = new global.Blob([bodyStr]);
        if (typeof rawBlob.stream !== 'function') {
          return { body: bodyStr, gzipped: false };
        }
        var stream = rawBlob.stream().pipeThrough(new global.CompressionStream('gzip'));
        return new global.Response(stream).blob().then(function (gzBlob) {
          return { body: gzBlob, gzipped: true };
        });
      }).catch(function () {
        return { body: bodyStr, gzipped: false };
      });
    }
    return Promise.resolve({ body: bodyStr, gzipped: false });
  }

  function sendWorkbenchStateHttp(method, bodyStr, baseHeaders) {
    var doRequest = function (reqBody, isGzipped) {
      var reqHeaders = Object.assign({}, baseHeaders);
      if (isGzipped) {
        reqHeaders['Content-Encoding'] = 'gzip';
      }
      return global.fetch('/api/workbench/state', {
        method: method,
        headers: reqHeaders,
        body: reqBody
      });
    };

    return prepareJsonBodyMaybeGzip(bodyStr, 128 * 1024).then(function (prepared) {
      return doRequest(prepared.body, prepared.gzipped).then(function (res) {
        if (!res.ok && prepared.gzipped && (res.status === 400 || res.status === 415)) {
          return doRequest(bodyStr, false);
        }
        return res;
      });
    });
  }

  function executeServerPutInternal(payloadObj, payloadJsonOpt) {
    if (!isHttpOrigin() || typeof global.fetch !== 'function') {
      setServerSyncStatus({ state: 'offline', error: null });
      return Promise.resolve({ ok: false, offline: true });
    }

    var domainsSnapshot = Object.assign({}, dirtyDomains);
    dirtyDomains = {};

    var token = getAuthToken();
    var baseHeaders = {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    };
    if (token) {
      baseHeaders['Authorization'] = 'Bearer ' + token;
      baseHeaders['X-MCP-Relay-Token'] = token;
    }

    setServerSyncStatus({ state: 'saving', error: null });

    var snapshotKeys = Object.keys(domainsSnapshot).filter(function (k) {
      return Boolean(domainsSnapshot[k]);
    });
    var canUsePatch = Boolean(
      !payloadObj &&
      !domainsSnapshot.__full__ &&
      snapshotKeys.length > 0 &&
      serverRevision > 0
    );

    function applyConflictMergeAndForcePut(conflictData) {
      var currentRev = Number(conflictData && (conflictData.currentRevision !== undefined ? conflictData.currentRevision : conflictData.revision)) || serverRevision;
      serverRevision = currentRev;

      var combinedDirty = Object.assign({}, domainsSnapshot, dirtyDomains);
      dirtyDomains = {};

      var localSnap = payloadObj || buildPersistableSnapshot(state);
      var mergedSnap = localSnap;

      if (conflictData && conflictData.state && typeof conflictData.state === 'object') {
        var normalizedRemote = normalizeState(conflictData.state);
        normalizedRemote.servers = (normalizedRemote.servers || []).map(createServerObject);
        ensureSelfHostInState(normalizedRemote, global.MCPRelay.gatewayInfo || {});

        if (!combinedDirty.__full__) {
          var remotePersistable = buildPersistableSnapshot(normalizedRemote);
          Object.keys(combinedDirty).forEach(function (dk) {
            if (dk !== '__full__' && combinedDirty[dk] && Object.prototype.hasOwnProperty.call(localSnap, dk)) {
              remotePersistable[dk] = localSnap[dk];
            }
          });
          mergedSnap = remotePersistable;

          // Sync non-dirty remote domains into local state without losing local dirty domains
          var wasHydrating = isHydrating;
          isHydrating = true;
          try {
            var nextLocal = normalizeState(remotePersistable);
            nextLocal.servers = (nextLocal.servers || []).map(createServerObject);
            ensureSelfHostInState(nextLocal, global.MCPRelay.gatewayInfo || {});
            nextLocal.console = state.console;
            state = nextLocal;
            applyAppearance(state.settings);
            saveState(state);
          } finally {
            isHydrating = wasHydrating;
          }
        }
      }

      var retryEnvelope = {
        baseRevision: serverRevision,
        force: true,
        clientId: CLIENT_ID,
        updatedAt: new Date().toISOString(),
        state: mergedSnap
      };
      var retryStr = JSON.stringify(retryEnvelope);
      return sendWorkbenchStateHttp('PUT', retryStr, baseHeaders).then(function (retryRes) {
        return retryRes.json().catch(function () { return {}; }).then(function (retryData) {
          if (!retryRes.ok || (retryData && retryData.ok === false)) {
            throw new Error((retryData && (retryData.error || retryData.message)) || ('HTTP ' + retryRes.status));
          }
          if (retryData && typeof retryData.revision === 'number' && retryData.revision > 0) {
            serverRevision = retryData.revision;
          } else if (retryData && Number(retryData.revision) > 0) {
            serverRevision = Number(retryData.revision);
          }
          lastSyncedPayloadJson = JSON.stringify(mergedSnap);
          var savedAt = (retryData && retryData.updatedAt) || new Date().toISOString();
          setServerSyncStatus({ state: 'synced', lastSavedAt: savedAt, error: null });
          if (hasAnyDirtyDomain()) {
            scheduleServerAutoSave();
          }
          return { ok: true, revision: serverRevision, updatedAt: savedAt, conflictResolved: true };
        });
      });
    }

    function performFullPut() {
      var snapObj = payloadObj || buildPersistableSnapshot(state);
      var snapJson = payloadJsonOpt || JSON.stringify(snapObj);
      var putBodyStr = (
        '{"baseRevision":' + JSON.stringify(serverRevision) +
        ',"clientId":' + JSON.stringify(CLIENT_ID) +
        ',"updatedAt":' + JSON.stringify(new Date().toISOString()) +
        ',"state":' + snapJson + '}'
      );

      return sendWorkbenchStateHttp('PUT', putBodyStr, baseHeaders).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (res.status === 409 || (data && data.code === 'REVISION_CONFLICT')) {
            return applyConflictMergeAndForcePut(data || {});
          }
          if (!res.ok || (data && data.ok === false)) {
            throw new Error((data && (data.error || data.message)) || ('HTTP ' + res.status));
          }
          if (data && typeof data.revision === 'number' && data.revision > 0) {
            serverRevision = data.revision;
          } else if (data && Number(data.revision) > 0) {
            serverRevision = Number(data.revision);
          }
          lastSyncedPayloadJson = snapJson;
          var savedAt = (data && data.updatedAt) || new Date().toISOString();
          setServerSyncStatus({ state: 'synced', lastSavedAt: savedAt, error: null });
          if (hasAnyDirtyDomain()) {
            scheduleServerAutoSave();
          }
          return { ok: true, revision: serverRevision, updatedAt: savedAt, mode: 'put' };
        });
      });
    }

    var requestChain;
    if (canUsePatch) {
      var domainsPayload = {};
      var patchDomainCount = 0;
      for (var i = 0; i < snapshotKeys.length; i++) {
        var dk = snapshotKeys[i];
        if (dk !== '__full__') {
          var domVal = extractPersistableDomain(state, dk);
          if (domVal !== undefined) {
            domainsPayload[dk] = domVal;
            patchDomainCount++;
          }
        }
      }

      if (patchDomainCount === 0) {
        setServerSyncStatus({ state: 'synced', error: null });
        return Promise.resolve({ ok: true, revision: serverRevision, noop: true });
      }

      var patchEnvelope = {
        baseRevision: serverRevision,
        clientId: CLIENT_ID,
        updatedAt: new Date().toISOString(),
        domains: domainsPayload
      };
      var patchBodyStr = JSON.stringify(patchEnvelope);

      requestChain = sendWorkbenchStateHttp('PATCH', patchBodyStr, baseHeaders).then(function (res) {
        if (res.status === 404 || res.status === 405) {
          return performFullPut();
        }
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (res.status === 409 || (data && data.code === 'REVISION_CONFLICT')) {
            return applyConflictMergeAndForcePut(data || {});
          }
          if (!res.ok || (data && data.ok === false)) {
            throw new Error((data && (data.error || data.message)) || ('HTTP ' + res.status));
          }
          if (data && typeof data.revision === 'number' && data.revision > 0) {
            serverRevision = data.revision;
          } else if (data && Number(data.revision) > 0) {
            serverRevision = Number(data.revision);
          }
          var savedAt = (data && data.updatedAt) || new Date().toISOString();
          setServerSyncStatus({ state: 'synced', lastSavedAt: savedAt, error: null });
          if (hasAnyDirtyDomain()) {
            scheduleServerAutoSave();
          }
          return { ok: true, revision: serverRevision, updatedAt: savedAt, mode: 'patch', domains: Object.keys(domainsPayload) };
        });
      });
    } else {
      requestChain = performFullPut();
    }

    return requestChain.catch(function (err) {
      // Re-queue domains from failed request so subsequent saves don't drop changes
      dirtyDomains = Object.assign({}, domainsSnapshot, dirtyDomains);
      var msg = (err && err.message) || '服务端状态保存失败';
      setServerSyncStatus({ state: 'error', error: msg });
      return { ok: false, error: msg };
    });
  }

  function performServerPut(payloadObj, payloadJsonOpt) {
    if (saveInFlightPromise) {
      return saveInFlightPromise.then(function () {
        if (!payloadObj && !hasAnyDirtyDomain()) {
          return { ok: true, revision: serverRevision, coalesced: true };
        }
        return performServerPut(payloadObj, payloadJsonOpt);
      });
    }
    var p = executeServerPutInternal(payloadObj, payloadJsonOpt);
    saveInFlightPromise = p.then(
      function (res) {
        saveInFlightPromise = null;
        return res;
      },
      function (err) {
        saveInFlightPromise = null;
        throw err;
      }
    );
    return saveInFlightPromise;
  }

  function scheduleServerAutoSave() {
    if (!hasHydratedFromServer || isHydrating) return;
    if (!isHttpOrigin() || typeof global.fetch !== 'function') return;
    if (global.__mcpRelaySkipNextCloudAutoPush) return;
    if (state.settings && state.settings.connectionMode === 'mock') return;
    if (!hasAnyDirtyDomain()) return;

    setServerSyncStatus({ state: 'saving', error: null });
    if (autoSaveTimer) {
      global.clearTimeout(autoSaveTimer);
    }
    var delayMs = dirtyDomains.__full__ ? 600 : 250;
    autoSaveTimer = global.setTimeout(function () {
      autoSaveTimer = null;
      if (state.settings && state.settings.connectionMode === 'mock') return;
      if (!hasAnyDirtyDomain()) {
        setServerSyncStatus({ state: 'synced', error: null });
        return;
      }
      performServerPut();
    }, delayMs);
  }

  function notify(opts) {
    var skipPersist = Boolean((opts && opts.silentPersist) || global.__mcpRelaySkipNextCloudAutoPush);
    if (!skipPersist) {
      saveState(state);
    }
    var snapshot = state;
    var copy = listeners.slice();
    for (var i = 0; i < copy.length; i++) {
      try {
        copy[i](snapshot);
      } catch (err) {
        if (global.console && global.console.error) {
          global.console.error('[MCPRelay.store] subscriber error:', err);
        }
      }
    }
    if (!skipPersist) {
      scheduleServerAutoSave();
    }
  }

  function buildSelfHostServerRecord(gatewayInfo, existing) {
    var gw = gatewayInfo || global.MCPRelay.gatewayInfo || {};
    var pub = global.MCPRelay.publicInfo || {};
    var loc = global.location || {};
    var httpNow = isHttpOrigin();
    var proto = loc.protocol === 'https:' ? 'https' : 'http';
    var host = (httpNow && loc.hostname) ? loc.hostname : ((existing && existing.host) || '127.0.0.1');
    var port = Number(gw.port || (httpNow && loc.port) || (existing && existing.gatewayPort) || (proto === 'https' ? 443 : 8443)) || 8443;

    if (gw.publicUrl && /^https?:\/\//i.test(gw.publicUrl)) {
      try {
        var u = new URL(gw.publicUrl);
        proto = u.protocol === 'https:' ? 'https' : 'http';
        host = u.hostname || host;
        port = Number(u.port || (proto === 'https' ? 443 : 80)) || port;
      } catch (_) {}
    }

    var base = Object.assign({}, existing || {}, {
      id: 'srv-self-host',
      isSelfHost: true,
      name: (existing && existing.name) || gw.nodeId || pub.nodeId || host || 'mcp-relay-server',
      env: (existing && existing.env) || 'PROD',
      region: (existing && existing.region) || '本机主控服务端 (Self-Hosted)',
      description: (existing && existing.description) || '当前网页所在的主控服务端，同源直连零配置就绪',
      isDefault: existing ? Boolean(existing.isDefault) : true,
      host: host,
      gatewayProtocol: proto,
      gatewayPort: port,
      token: gw.gatewayToken || (existing && existing.token) || '',
      deployRoot: gw.deployRoot || (existing && existing.deployRoot) || '/opt/mcp-relay',
      processManager: (existing && existing.processManager) || 'systemd',
      agentState: 'ready',
      agentVersion: gw.version || (existing && existing.agentVersion) || '2.0.0'
    });
    return createServerObject(base);
  }

  function ensureSelfHostInState(targetState, gatewayInfo) {
    if (!targetState || !Array.isArray(targetState.servers)) return;
    var existingIdx = targetState.servers.findIndex(function (s) {
      return isSelfHostServer(s);
    });
    var existing = existingIdx >= 0 ? targetState.servers[existingIdx] : null;
    var selfNode = buildSelfHostServerRecord(gatewayInfo, existing);
    selfNode.id = 'srv-self-host';
    selfNode.isSelfHost = true;

    if (existingIdx >= 0) {
      targetState.servers[existingIdx] = selfNode;
    } else {
      targetState.servers.unshift(selfNode);
    }

    if (!targetState.servers.some(function (s) { return s.isDefault; })) {
      selfNode.isDefault = true;
    }
    var hasValidActive = targetState.activeServerId && targetState.servers.some(function (s) {
      return s.id === targetState.activeServerId;
    });
    if (!hasValidActive) {
      targetState.activeServerId = 'srv-self-host';
    }
  }

  function createServerObject(partial) {
    var p = partial || {};
    var name = String(p.name || 'new-linux-node').trim();
    var selfHostFlag = Boolean(p.isSelfHost === true || p.id === 'srv-self-host');
    return {
      id: selfHostFlag ? 'srv-self-host' : (p.id || randomId('srv')),
      isSelfHost: selfHostFlag,
      name: name,
      env: p.env || 'DEV',
      region: p.region || 'custom-region',
      description: p.description || '',
      isDefault: Boolean(p.isDefault),
      host: p.host !== undefined ? String(p.host) : '',
      sshPort: Number(p.sshPort) || 22,
      sshUser: p.sshUser || 'root',
      authType: p.authType || 'key',
      sshPrivateKey: p.sshPrivateKey || '',
      sshPassword: p.sshPassword || '',
      sshPassphrase: p.sshPassphrase || '',
      bastionEnabled: Boolean(p.bastionEnabled),
      bastionHost: p.bastionHost || '',
      bastionPort: Number(p.bastionPort) || 22,
      bastionUser: p.bastionUser || 'jump',
      connectTimeoutMs: Number(p.connectTimeoutMs) || 8000,
      gatewayProtocol: p.gatewayProtocol === 'http' ? 'http' : 'https',
      gatewayPort: Number(p.gatewayPort) || 8443,
      token: p.token !== undefined ? String(p.token) : generateSecureToken('mcpr_live_'),
      corsEnabled: p.corsEnabled !== undefined ? Boolean(p.corsEnabled) : true,
      customHeaders: p.customHeaders || '',
      deployRoot: p.deployRoot || '/opt/mcp-relay',
      processManager: p.processManager || state.settings.defaultProcessManager || 'systemd',
      nodePath: p.nodePath || '/usr/local/bin/node',
      pythonPath: p.pythonPath || '/usr/bin/python3',
      uvPath: p.uvPath || '/root/.local/bin/uv',
      globalEnv: p.globalEnv || 'NODE_ENV=production\nLOG_LEVEL=info',
      agentState: p.agentState || 'bare',
      agentVersion: p.agentVersion || '',
      bootstrapMethod: p.bootstrapMethod || 'systemd',
      latencyMs: p.latencyMs !== undefined ? p.latencyMs : null,
      runtimes: Object.assign(
        { node: null, python3: null, uv: null, docker: null, bridge: 'not_installed' },
        p.runtimes || {}
      ),
      diskFreeGb: p.diskFreeGb !== undefined ? p.diskFreeGb : null,
      lastCheckedAt: p.lastCheckedAt || null,
      lastDiagnostics: Array.isArray(p.lastDiagnostics) ? p.lastDiagnostics : []
    };
  }

  function createMcpObject(partial) {
    var p = partial || {};
    var serverId = p.serverId || state.activeServerId || (state.servers[0] && state.servers[0].id) || '';
    var srv = state.servers.find(function (s) { return s.id === serverId; });
    var name = String(p.name || 'custom-mcp').trim();
    var slug = sanitizeSlug(p.slug || name);
    var transport = p.transport || state.settings.defaultTransport || 'stdio';
    var bridgeMode = p.bridgeMode || state.settings.defaultBridgeMode || 'auto-http';
    var exposedProtocol = p.exposedProtocol;
    if (!exposedProtocol) {
      if (transport === 'stdio') {
        exposedProtocol = bridgeMode === 'auto-sse' ? 'stdio->SSE' : 'stdio->HTTP';
      } else if (transport === 'sse') {
        exposedProtocol = 'SSE';
      } else {
        exposedProtocol = 'Streamable HTTP';
      }
    }
    var tools = Array.isArray(p.tools) ? p.tools : [];
    var resources = Array.isArray(p.resources) ? p.resources : [];
    var prompts = Array.isArray(p.prompts) ? p.prompts : [];

    return {
      id: p.id || randomId('mcp'),
      remoteId: p.remoteId || '',
      deployDir: p.deployDir || '',
      slug: slug,
      name: name,
      version: p.version || '1.0.0',
      description: p.description || '',
      serverId: serverId,
      status: p.status || 'running',
      sourceType: p.sourceType || 'files',
      sourceLabel: p.sourceLabel || name,
      transport: transport,
      bridgeMode: bridgeMode,
      exposedProtocol: exposedProtocol,
      endpointUrl: p.endpointUrl || buildEndpointUrl(srv, slug),
      command: p.command || 'node',
      args: Array.isArray(p.args) ? p.args : [],
      env: p.env && typeof p.env === 'object' ? Object.assign({}, p.env) : {},
      processManager: p.processManager || (srv && srv.processManager) || 'systemd',
      autoRestart: p.autoRestart !== undefined ? Boolean(p.autoRestart) : true,
      pid: p.pid !== undefined ? p.pid : (p.status === 'stopped' ? null : 10000 + Math.floor(Math.random() * 40000)),
      toolsCount: p.toolsCount !== undefined ? p.toolsCount : tools.length,
      resourcesCount: p.resourcesCount !== undefined ? p.resourcesCount : resources.length,
      promptsCount: p.promptsCount !== undefined ? p.promptsCount : prompts.length,
      tools: tools,
      resources: resources,
      prompts: prompts,
      cpuPct: p.cpuPct !== undefined ? p.cpuPct : 2.4,
      memoryMb: p.memoryMb !== undefined ? p.memoryMb : 38,
      uptimeSec: p.uptimeSec !== undefined ? p.uptimeSec : 12,
      requests24h: p.requests24h !== undefined ? p.requests24h : 1,
      totalToolCalls: Number(p.totalToolCalls) || 0,
      lastCallAt: p.lastCallAt || null,
      lastToolName: String(p.lastToolName || ''),
      lastCallLatencyMs: Number(p.lastCallLatencyMs) || 0,
      lastCallStatus: String(p.lastCallStatus || 'ok'),
      p95LatencyMs: p.p95LatencyMs !== undefined ? p.p95LatencyMs : 24,
      sparkline: Array.isArray(p.sparkline) && p.sparkline.length ? p.sparkline : [22, 24, 21, 25, 23, 26, 24, 22, 25, 24, 23, 24],
      deployedAt: p.deployedAt || new Date().toISOString(),
      lastError: p.lastError !== undefined ? p.lastError : null,
      logs: Array.isArray(p.logs) ? p.logs : []
    };
  }

  var store = {
    STORAGE_KEY: STORAGE_KEY,

    getState: function () {
      return state;
    },

    getServerById: function (serverId) {
      return state.servers.find(function (s) { return s.id === serverId; }) || null;
    },

    getActiveServer: function () {
      return state.servers.find(function (s) { return s.id === state.activeServerId; }) || state.servers[0] || null;
    },

    getMcpById: function (mcpId) {
      return state.mcps.find(function (m) { return m.id === mcpId; }) || null;
    },

    subscribe: function (listener) {
      if (typeof listener !== 'function') return function () {};
      listeners.push(listener);
      return function unsubscribe() {
        var idx = listeners.indexOf(listener);
        if (idx >= 0) listeners.splice(idx, 1);
      };
    },

    setActiveServer: function (serverId) {
      var exists = state.servers.some(function (s) { return s.id === serverId; });
      if (!exists) return null;
      if (state.activeServerId === serverId) return store.getServerById(serverId);
      state.activeServerId = serverId;
      markDomainDirty('activeServerId');
      notify();
      return store.getServerById(serverId);
    },

    addServer: function (serverPartial) {
      var prevActive = state.activeServerId;
      var created = createServerObject(serverPartial);
      if (created.isDefault || state.servers.length === 0) {
        created.isDefault = true;
        state.servers.forEach(function (s) { s.isDefault = false; });
      }
      state.servers.push(created);
      if (!state.activeServerId) {
        state.activeServerId = created.id;
      }
      markDomainDirty('servers');
      if (state.activeServerId !== prevActive) {
        markDomainDirty('activeServerId');
      }
      notify();
      return created;
    },

    updateServer: function (serverId, patch) {
      var idx = state.servers.findIndex(function (s) { return s.id === serverId; });
      if (idx < 0) return null;
      var prev = state.servers[idx];
      var nextPatch = Object.assign({}, patch || {});

      if (nextPatch.isDefault === true) {
        state.servers.forEach(function (s) {
          if (s.id !== serverId) s.isDefault = false;
        });
      }

      var updated = Object.assign({}, prev, nextPatch, {
        id: prev.id,
        isSelfHost: isSelfHostServer(prev)
      });
      if (nextPatch.runtimes && typeof nextPatch.runtimes === 'object') {
        updated.runtimes = Object.assign({}, prev.runtimes || {}, nextPatch.runtimes);
      }
      state.servers[idx] = updated;

      // Sync hosted MCP endpoint URLs if gateway host/port/protocol changed
      var endpointChanged =
        prev.host !== updated.host ||
        prev.gatewayPort !== updated.gatewayPort ||
        prev.gatewayProtocol !== updated.gatewayProtocol;
      var anyMcpUpdated = false;
      if (endpointChanged) {
        state.mcps.forEach(function (m) {
          if (m.serverId === updated.id) {
            m.endpointUrl = buildEndpointUrl(updated, m.slug || m.name);
            anyMcpUpdated = true;
          }
        });
      }

      markDomainDirty('servers');
      if (anyMcpUpdated) {
        markDomainDirty('mcps');
      }
      notify();
      return updated;
    },

    cloneServer: function (serverId) {
      var source = store.getServerById(serverId);
      if (!source) return null;
      var cloned = deepClone(source);
      var baseName = source.name.replace(/-copy(-\d+)?$/, '');
      var candidate = baseName + '-copy';
      var counter = 2;
      while (state.servers.some(function (s) { return s.name === candidate; })) {
        candidate = baseName + '-copy-' + counter;
        counter++;
      }
      cloned.id = randomId('srv');
      cloned.isSelfHost = false;
      cloned.name = candidate;
      cloned.isDefault = false;
      cloned.token = generateSecureToken('mcpr_live_');
      cloned.agentState = 'bare';
      cloned.agentVersion = '';
      cloned.latencyMs = null;
      cloned.lastCheckedAt = null;
      cloned.lastDiagnostics = [];
      state.servers.push(cloned);
      markDomainDirty('servers');
      notify();
      return cloned;
    },

    deleteServer: function (serverId) {
      var idx = state.servers.findIndex(function (s) { return s.id === serverId; });
      if (idx < 0) return false;
      if (isSelfHostServer(state.servers[idx])) {
        return false;
      }
      var prevActive = state.activeServerId;
      var beforeMcpsLen = state.mcps.length;
      var removed = state.servers.splice(idx, 1)[0];
      state.mcps = state.mcps.filter(function (m) { return m.serverId !== serverId; });

      if (state.activeServerId === serverId) {
        var nextSrv = state.servers.find(function (s) { return s.isDefault; }) || state.servers[0];
        state.activeServerId = nextSrv ? nextSrv.id : null;
      }
      if (removed && removed.isDefault && state.servers.length > 0) {
        state.servers[0].isDefault = true;
      }
      markDomainDirty('servers');
      if (state.mcps.length !== beforeMcpsLen) {
        markDomainDirty('mcps');
      }
      if (state.activeServerId !== prevActive) {
        markDomainDirty('activeServerId');
      }
      notify();
      return true;
    },

    removeServer: function (serverId) {
      return store.deleteServer(serverId);
    },

    addMcp: function (mcpPartial) {
      var created = createMcpObject(mcpPartial);
      state.mcps.unshift(created);
      markDomainDirty('mcps');
      notify();
      return created;
    },

    updateMcp: function (mcpId, patch) {
      var idx = state.mcps.findIndex(function (m) { return m.id === mcpId; });
      if (idx < 0) return null;
      var prev = state.mcps[idx];
      var updated = Object.assign({}, prev, patch || {}, { id: prev.id });
      if (patch && Array.isArray(patch.tools) && patch.toolsCount === undefined) {
        updated.toolsCount = patch.tools.length;
      }
      if (patch && Array.isArray(patch.resources) && patch.resourcesCount === undefined) {
        updated.resourcesCount = patch.resources.length;
      }
      if (patch && Array.isArray(patch.prompts) && patch.promptsCount === undefined) {
        updated.promptsCount = patch.prompts.length;
      }
      delete updated.files;
      delete updated.archiveBase64;
      delete updated.archiveBuffer;
      state.mcps[idx] = updated;
      markDomainDirty('mcps');
      notify();
      return updated;
    },

    deleteMcp: function (mcpId) {
      var idx = state.mcps.findIndex(function (m) { return m.id === mcpId; });
      if (idx < 0) return false;
      state.mcps.splice(idx, 1);
      markDomainDirty('mcps');
      notify();
      return true;
    },

    removeMcp: function (mcpId) {
      return store.deleteMcp(mcpId);
    },

    syncServerMcpsBatch: function (serverId, normalizedList, opts) {
      if (!serverId) return { changed: false, structuralChange: false, instances: [] };
      var silent = Boolean(opts && opts.silent);
      var incoming = Array.isArray(normalizedList) ? normalizedList : [];
      var diffFields = [
        'status',
        'pid',
        'toolsCount',
        'resourcesCount',
        'promptsCount',
        'requests24h',
        'totalToolCalls',
        'lastCallAt',
        'lastToolName',
        'lastCallLatencyMs',
        'p95LatencyMs',
        'cpuPct',
        'memoryMb',
        'uptimeSec',
        'endpointUrl',
        'lastError'
      ];

      var serverExisting = state.mcps.filter(function (m) { return m && m.serverId === serverId; });
      var matchedExistingIds = {};
      var updatesById = {};
      var addedList = [];
      var resultInstances = [];
      var anyChanged = false;
      var structuralChange = false;

      for (var i = 0; i < incoming.length; i++) {
        var raw = incoming[i];
        if (!raw || typeof raw !== 'object') continue;
        var normSlug = sanitizeSlug(raw.slug || raw.name || raw.id);
        var remoteKey = raw.remoteId || raw.id || normSlug;
        var expectedLocalId = 'live-' + serverId + '-' + sanitizeSlug(remoteKey);

        var existing = serverExisting.find(function (m) {
          if (matchedExistingIds[m.id]) return false;
          return (
            m.id === expectedLocalId ||
            (raw.id && m.remoteId === raw.id) ||
            (raw.remoteId && m.remoteId === raw.remoteId) ||
            m.slug === normSlug ||
            (raw.slug && m.slug === raw.slug) ||
            (raw.id && m.id === raw.id)
          );
        });

        if (existing) {
          matchedExistingIds[existing.id] = true;
          var updated = Object.assign({}, existing, raw, {
            id: existing.id,
            serverId: serverId
          });
          if (Array.isArray(raw.tools) && raw.toolsCount === undefined) {
            updated.toolsCount = raw.tools.length;
          }
          if (Array.isArray(raw.resources) && raw.resourcesCount === undefined) {
            updated.resourcesCount = raw.resources.length;
          }
          if (Array.isArray(raw.prompts) && raw.promptsCount === undefined) {
            updated.promptsCount = raw.prompts.length;
          }
          delete updated.files;
          delete updated.archiveBase64;
          delete updated.archiveBuffer;

          var itemChanged = false;
          for (var d = 0; d < diffFields.length; d++) {
            var fk = diffFields[d];
            var prevVal = existing[fk] === undefined ? null : existing[fk];
            var nextVal = updated[fk] === undefined ? null : updated[fk];
            if (prevVal !== nextVal) {
              itemChanged = true;
              break;
            }
          }
          if (!itemChanged && (
            (existing.remoteId || '') !== (updated.remoteId || '') ||
            (existing.deployDir || '') !== (updated.deployDir || '') ||
            (existing.lastCallStatus || 'ok') !== (updated.lastCallStatus || 'ok')
          )) {
            itemChanged = true;
          }

          if (itemChanged) {
            anyChanged = true;
            updatesById[existing.id] = updated;
            resultInstances.push(updated);
          } else {
            resultInstances.push(existing);
          }
        } else {
          structuralChange = true;
          anyChanged = true;
          var created = createMcpObject(Object.assign({}, raw, { serverId: serverId }));
          delete created.files;
          delete created.archiveBase64;
          delete created.archiveBuffer;
          addedList.push(created);
          resultInstances.push(created);
        }
      }

      var matchedCount = Object.keys(matchedExistingIds).length;
      if (matchedCount < serverExisting.length) {
        structuralChange = true;
        anyChanged = true;
      }

      if (!anyChanged && !structuralChange) {
        return { changed: false, structuralChange: false, instances: resultInstances };
      }

      var nextMcps = [];
      for (var a = 0; a < addedList.length; a++) {
        nextMcps.push(addedList[a]);
      }
      for (var k = 0; k < state.mcps.length; k++) {
        var cur = state.mcps[k];
        if (!cur) continue;
        if (cur.serverId !== serverId) {
          nextMcps.push(cur);
        } else if (matchedExistingIds[cur.id]) {
          nextMcps.push(updatesById[cur.id] || cur);
        }
      }
      state.mcps = nextMcps;

      var skipPersistBatch = Boolean(silent && !structuralChange);
      if (!skipPersistBatch) {
        markDomainDirty('mcps');
      }
      notify({ silentPersist: skipPersistBatch });
      return { changed: true, structuralChange: structuralChange, instances: resultInstances };
    },

    appendMcpLog: function (mcpId, entry) {
      var mcp = store.getMcpById(mcpId);
      if (!mcp || !entry) return null;
      var logEntry = {
        ts: entry.ts || nowTimeLabel(),
        level: String(entry.level || 'INFO').toUpperCase(),
        source: entry.source || 'runtime',
        message: String(entry.message || '')
      };
      if (!Array.isArray(mcp.logs)) mcp.logs = [];
      mcp.logs.push(logEntry);
      if (mcp.logs.length > MAX_MCP_LOGS) {
        mcp.logs = mcp.logs.slice(mcp.logs.length - MAX_MCP_LOGS);
      }
      markDomainDirty('mcps');
      notify();
      return logEntry;
    },

    appendConsoleLog: function (entry) {
      if (!entry) return null;
      var cat = entry.category === 'diagnostics' ? 'diagnostics' : 'logs';
      var item = {
        id: entry.id || randomId('clog'),
        ts: entry.ts || nowTimeLabel(),
        level: String(entry.level || 'INFO').toUpperCase(),
        server: entry.server || 'workbench',
        source: entry.source || 'system',
        message: String(entry.message || '')
      };
      if (!Array.isArray(state.console[cat])) state.console[cat] = [];
      state.console[cat].push(item);
      if (state.console[cat].length > MAX_CONSOLE_ENTRIES) {
        state.console[cat] = state.console[cat].slice(state.console[cat].length - MAX_CONSOLE_ENTRIES);
      }
      notify();
      return item;
    },

    clearConsoleLogs: function (category) {
      if (!category || category === 'all') {
        state.console.logs = [];
        state.console.transfers = [];
        state.console.diagnostics = [];
      } else if (state.console[category] && Array.isArray(state.console[category])) {
        state.console[category] = [];
      }
      notify();
    },

    upsertTransfer: function (transferObj) {
      if (!transferObj) return null;
      var id = transferObj.id || randomId('tx');
      if (!Array.isArray(state.console.transfers)) state.console.transfers = [];
      var idx = state.console.transfers.findIndex(function (t) { return t.id === id; });
      var record = Object.assign(
        {
          id: id,
          name: 'package.zip',
          serverName: 'unknown',
          progress: 0,
          speed: '0 KB/s',
          status: 'uploading',
          startedAt: new Date().toISOString()
        },
        idx >= 0 ? state.console.transfers[idx] : {},
        transferObj,
        { id: id }
      );
      if (idx >= 0) {
        state.console.transfers[idx] = record;
      } else {
        state.console.transfers.unshift(record);
        if (state.console.transfers.length > MAX_TRANSFERS) {
          state.console.transfers = state.console.transfers.slice(0, MAX_TRANSFERS);
        }
      }
      notify();
      return record;
    },

    setConsoleState: function (patch) {
      if (!patch || typeof patch !== 'object') return;
      state.console = Object.assign({}, state.console, patch);
      notify();
    },

    updateSettings: function (patch) {
      if (!patch || typeof patch !== 'object') return state.settings;
      state.settings = Object.assign({}, state.settings, patch);
      applyAppearance(state.settings);
      markDomainDirty('settings');
      notify();
      return state.settings;
    },

    exportConfig: function (options) {
      var opts = options || {};
      var maskSecrets = opts.maskSecrets !== undefined ? Boolean(opts.maskSecrets) : Boolean(state.settings.maskSecretsByDefault);
      var payload = {
        schema: 'mcp-relay-workbench-config',
        version: 2,
        exportedAt: new Date().toISOString(),
        masked: maskSecrets,
        activeServerId: state.activeServerId,
        servers: deepClone(state.servers),
        mcps: (state.mcps || []).map(stripTransientMcpPayloads),
        skills: deepClone(state.skills || []),
        agentRules: deepClone(state.agentRules || []),
        agentProfiles: deepClone(state.agentProfiles || []),
        vaultSecrets: deepClone(state.vaultSecrets || []),
        cronJobs: deepClone(state.cronJobs || []),
        alertWebhooks: deepClone(state.alertWebhooks || []),
        catalogCustom: deepClone(state.catalogCustom || []),
        aiConfig: deepClone(state.aiConfig || {
          activeProviderId: '',
          providers: [],
          autoRedactSecrets: true,
          defaultIncludeOps: true,
          defaultIncludeLogs: true,
          defaultIncludeAudit: true
        }),
        aiReports: deepClone(state.aiReports || []),
        settings: deepClone(state.settings)
      };

      if (maskSecrets) {
        var secretKeyPattern = /(token|secret|key|password|pass|auth)/i;
        payload.servers.forEach(function (srv) {
          if (srv.token) srv.token = '***MASKED_TOKEN***';
          if (srv.sshPrivateKey) srv.sshPrivateKey = '***MASKED_SSH_PRIVATE_KEY***';
          if (srv.sshPassword) srv.sshPassword = '***MASKED_SSH_PASSWORD***';
          if (srv.sshPassphrase) srv.sshPassphrase = '***MASKED_SSH_PASSPHRASE***';
        });
        payload.mcps.forEach(function (mcp) {
          if (mcp.env && typeof mcp.env === 'object') {
            Object.keys(mcp.env).forEach(function (k) {
              var val = mcp.env[k];
              if (secretKeyPattern.test(k) && val && !/^\$\{VAULT\.[A-Z0-9_]+\}$/.test(String(val).trim())) {
                mcp.env[k] = '***MASKED***';
              }
            });
          }
        });
        payload.vaultSecrets.forEach(function (sec) {
          if (sec.value) sec.value = '***MASKED_VAULT_SECRET***';
        });
        payload.alertWebhooks.forEach(function (wh) {
          if (wh.secret && !/^\$\{VAULT\.[A-Z0-9_]+\}$/.test(String(wh.secret).trim())) {
            wh.secret = '***MASKED_WEBHOOK_SECRET***';
          }
          if (wh.url) {
            wh.url = String(wh.url).replace(/([?&](?:access_token|key|token)=)[^&]+/gi, '$1***MASKED***');
          }
        });
        if (payload.aiConfig && Array.isArray(payload.aiConfig.providers)) {
          payload.aiConfig.providers.forEach(function (prov) {
            if (prov && prov.apiKey && !/^\$\{VAULT\.[A-Z0-9_]+\}$/.test(String(prov.apiKey).trim())) {
              prov.apiKey = '***MASKED_AI_API_KEY***';
            }
          });
        }
      }

      return JSON.stringify(payload, null, 2);
    },

    importConfig: function (jsonInput) {
      var rawParsed;
      if (typeof jsonInput === 'string') {
        try {
          rawParsed = JSON.parse(jsonInput);
        } catch (err) {
          throw new Error('JSON 解析失败：' + err.message);
        }
      } else if (jsonInput && typeof jsonInput === 'object') {
        rawParsed = jsonInput;
      } else {
        throw new Error('无效的配置导入格式');
      }

      var parsed = (rawParsed && rawParsed.state && typeof rawParsed.state === 'object' && !Array.isArray(rawParsed.state))
        ? rawParsed.state
        : ((rawParsed && rawParsed.data && typeof rawParsed.data === 'object' && !Array.isArray(rawParsed.data))
            ? rawParsed.data
            : rawParsed);

      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('配置根对象不能为空');
      }
      var hasRecognizedSlice =
        Array.isArray(parsed.servers) ||
        Array.isArray(parsed.mcps) ||
        Array.isArray(parsed.skills) ||
        Array.isArray(parsed.agentRules) ||
        Array.isArray(parsed.agentProfiles) ||
        Array.isArray(parsed.vaultSecrets) ||
        Array.isArray(parsed.cronJobs) ||
        Array.isArray(parsed.alertWebhooks) ||
        Array.isArray(parsed.catalogCustom) ||
        Array.isArray(parsed.aiReports) ||
        (parsed.aiConfig && typeof parsed.aiConfig === 'object') ||
        (parsed.settings && typeof parsed.settings === 'object');
      if (!hasRecognizedSlice) {
        throw new Error('配置中缺少可识别的配置数据字段');
      }

      function isMaskedVal(v) {
        return typeof v === 'string' && v.indexOf('***MASKED') === 0;
      }

      var importedServers = Array.isArray(parsed.servers)
        ? parsed.servers.map(function (rawSrv) {
            var s = Object.assign({}, rawSrv || {});
            var prevSrv = (state.servers || []).find(function (ex) {
              return (
                (s.id && ex.id === s.id) ||
                (isSelfHostServer(s) && isSelfHostServer(ex)) ||
                (s.name && s.host && ex.name === s.name && ex.host === s.host)
              );
            });
            ['token', 'sshPrivateKey', 'sshPassword', 'sshPassphrase'].forEach(function (field) {
              if (isMaskedVal(s[field])) {
                if (prevSrv && prevSrv[field] && !isMaskedVal(prevSrv[field])) {
                  s[field] = prevSrv[field];
                } else {
                  s[field] = '';
                }
              }
            });
            return createServerObject(s);
          })
        : state.servers;

      var importedMcps = Array.isArray(parsed.mcps)
        ? parsed.mcps.map(function (rawMcp) {
            var m = stripTransientMcpPayloads(rawMcp || {});
            var prevMcp = (state.mcps || []).find(function (ex) {
              return (m.id && ex.id === m.id) || (m.serverId && m.slug && ex.serverId === m.serverId && ex.slug === m.slug);
            });
            if (m.env && typeof m.env === 'object') {
              var nextEnv = Object.assign({}, m.env);
              Object.keys(nextEnv).forEach(function (ek) {
                if (isMaskedVal(nextEnv[ek])) {
                  if (prevMcp && prevMcp.env && prevMcp.env[ek] && !isMaskedVal(prevMcp.env[ek])) {
                    nextEnv[ek] = prevMcp.env[ek];
                  } else {
                    nextEnv[ek] = '';
                  }
                }
              });
              m.env = nextEnv;
            }
            return createMcpObject(m);
          })
        : state.mcps;

      var importedVault = Array.isArray(parsed.vaultSecrets)
        ? parsed.vaultSecrets.map(function (rawSec) {
            var sec = Object.assign({}, rawSec || {});
            if (isMaskedVal(sec.value)) {
              var prevSec = (state.vaultSecrets || []).find(function (ex) {
                return (sec.id && ex.id === sec.id) || (sec.key && ex.key === sec.key);
              });
              sec.value = (prevSec && prevSec.value && !isMaskedVal(prevSec.value)) ? prevSec.value : '';
            }
            return sec;
          })
        : (state.vaultSecrets || []);

      var importedWebhooks = Array.isArray(parsed.alertWebhooks)
        ? parsed.alertWebhooks.map(function (rawWh) {
            var wh = Object.assign({}, rawWh || {});
            var prevWh = (state.alertWebhooks || []).find(function (ex) {
              return (wh.id && ex.id === wh.id) || (wh.name && ex.name === wh.name);
            });
            if (isMaskedVal(wh.secret)) {
              wh.secret = (prevWh && prevWh.secret && !isMaskedVal(prevWh.secret)) ? prevWh.secret : '';
            }
            if (typeof wh.url === 'string' && wh.url.indexOf('***MASKED') >= 0 && prevWh && prevWh.url && prevWh.url.indexOf('***MASKED') < 0) {
              wh.url = prevWh.url;
            }
            return wh;
          })
        : (state.alertWebhooks || []);

      var importedAiConfig = state.aiConfig;
      if (parsed.aiConfig && typeof parsed.aiConfig === 'object' && !Array.isArray(parsed.aiConfig)) {
        var nextAiCfg = deepClone(parsed.aiConfig);
        if (Array.isArray(nextAiCfg.providers)) {
          var prevProviders = (state.aiConfig && Array.isArray(state.aiConfig.providers)) ? state.aiConfig.providers : [];
          nextAiCfg.providers = nextAiCfg.providers.map(function (rawProv) {
            var prov = Object.assign({}, rawProv || {});
            if (isMaskedVal(prov.apiKey)) {
              var prevProv = prevProviders.find(function (ex) {
                return (prov.id && ex.id === prov.id) || (prov.name && prov.protocol && ex.name === prov.name && ex.protocol === prov.protocol);
              });
              prov.apiKey = (prevProv && prevProv.apiKey && !isMaskedVal(prevProv.apiKey)) ? prevProv.apiKey : '';
            }
            return prov;
          });
        }
        importedAiConfig = nextAiCfg;
      }

      var importedAiReports = Array.isArray(parsed.aiReports) ? parsed.aiReports : (state.aiReports || []);

      var next = normalizeState({
        activeServerId: parsed.activeServerId || state.activeServerId,
        servers: importedServers,
        mcps: importedMcps,
        skills: Array.isArray(parsed.skills) ? parsed.skills.map(createSkillObject) : (state.skills || []),
        agentRules: Array.isArray(parsed.agentRules) ? parsed.agentRules : (state.agentRules || []),
        agentProfiles: Array.isArray(parsed.agentProfiles) ? parsed.agentProfiles : (state.agentProfiles || []),
        vaultSecrets: importedVault,
        cronJobs: Array.isArray(parsed.cronJobs) ? parsed.cronJobs : (state.cronJobs || []),
        playgroundHistory: Array.isArray(parsed.playgroundHistory) ? parsed.playgroundHistory : (state.playgroundHistory || []),
        auditEvents: Array.isArray(parsed.auditEvents) ? parsed.auditEvents : (state.auditEvents || []),
        alertWebhooks: importedWebhooks,
        catalogCustom: Array.isArray(parsed.catalogCustom) ? parsed.catalogCustom : (state.catalogCustom || []),
        aiConfig: importedAiConfig,
        aiReports: importedAiReports,
        console: state.console,
        settings: Object.assign({}, state.settings, parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {})
      });

      if (isHttpOrigin()) {
        ensureSelfHostInState(next, global.MCPRelay.gatewayInfo);
      }

      state = next;
      applyAppearance(state.settings);
      markDomainDirty('__full__');
      notify();
      return {
        ok: true,
        serversCount: state.servers.length,
        mcpsCount: state.mcps.length
      };
    },

    getUndoBackup: function () {
      try {
        var raw = global.localStorage && global.localStorage.getItem(UNDO_BACKUP_KEY);
        if (!raw) return null;
        var parsed = JSON.parse(raw);
        if (!parsed || !parsed.state) return null;
        return {
          savedAt: parsed.savedAt || '',
          reason: parsed.reason || 'backup',
          serversCount: Number(parsed.serversCount) || 0,
          mcpsCount: Number(parsed.mcpsCount) || 0,
          skillsCount: Number(parsed.skillsCount) || 0
        };
      } catch (_) {
        return null;
      }
    },

    restoreUndoBackup: function () {
      try {
        var raw = global.localStorage && global.localStorage.getItem(UNDO_BACKUP_KEY);
        if (!raw) return { ok: false, error: '没有可恢复的本地备份快照' };
        var parsed = JSON.parse(raw);
        if (!parsed || !parsed.state) return { ok: false, error: '备份快照数据无效' };
        state = normalizeState(parsed.state);
        if (isHttpOrigin() && (!state.settings || state.settings.connectionMode !== 'mock')) {
          ensureSelfHostInState(state, global.MCPRelay.gatewayInfo);
        }
        applyAppearance(state.settings);
        markDomainDirty('__full__');
        notify();
        return {
          ok: true,
          serversCount: state.servers.length,
          mcpsCount: state.mcps.length,
          skillsCount: (state.skills || []).length
        };
      } catch (err) {
        return { ok: false, error: (err && err.message) || '恢复备份失败' };
      }
    },

    clearDemoDataOnly: function () {
      var demo = createDemoFallbackState();
      var toSet = function (arr) {
        var m = {};
        (Array.isArray(arr) ? arr : []).forEach(function (x) { if (x && x.id) m[x.id] = true; });
        return m;
      };
      var demoSrvIds = toSet(demo.servers);
      var demoMcpIds = toSet(demo.mcps);
      var demoSkillIds = toSet(demo.skills);
      var demoRuleIds = toSet(demo.agentRules);
      var demoProfIds = toSet(demo.agentProfiles);
      var demoVaultIds = toSet(demo.vaultSecrets);
      var demoCronIds = toSet(demo.cronJobs);
      var demoPghIds = toSet(demo.playgroundHistory);
      var demoAudIds = toSet(demo.auditEvents);
      var demoWhIds = toSet(demo.alertWebhooks);
      var demoCatIds = toSet(demo.catalogCustom);

      var removed = 0;
      function countDemoIn(arr, idMap) {
        (Array.isArray(arr) ? arr : []).forEach(function (item) {
          if (item && idMap[item.id]) removed++;
        });
      }
      function filterOut(arr, idMap, trackCount) {
        var src = Array.isArray(arr) ? arr : [];
        return src.filter(function (item) {
          if (item && idMap[item.id]) {
            if (trackCount) removed++;
            return false;
          }
          return true;
        });
      }

      var restoredPreDemo = false;
      var inMockMode = Boolean(state.settings && state.settings.connectionMode === 'mock');
      if (inMockMode && global.localStorage) {
        try {
          var backupRaw = global.localStorage.getItem(UNDO_BACKUP_KEY);
          if (backupRaw) {
            var backupParsed = JSON.parse(backupRaw);
            if (backupParsed && backupParsed.reason === 'loadDemoData' && backupParsed.state) {
              countDemoIn(state.servers, demoSrvIds);
              countDemoIn(state.mcps, demoMcpIds);
              countDemoIn(state.skills, demoSkillIds);
              countDemoIn(state.agentRules, demoRuleIds);
              countDemoIn(state.agentProfiles, demoProfIds);
              countDemoIn(state.vaultSecrets, demoVaultIds);
              countDemoIn(state.cronJobs, demoCronIds);
              countDemoIn(state.playgroundHistory, demoPghIds);
              countDemoIn(state.auditEvents, demoAudIds);
              countDemoIn(state.alertWebhooks, demoWhIds);
              countDemoIn(state.catalogCustom, demoCatIds);

              var curAppearance = state.settings || {};
              var restored = normalizeState(backupParsed.state);
              restored.servers = filterOut(restored.servers, demoSrvIds, false).map(createServerObject);
              restored.mcps = filterOut(restored.mcps, demoMcpIds, false);
              restored.skills = filterOut(restored.skills, demoSkillIds, false);
              restored.agentRules = filterOut(restored.agentRules, demoRuleIds, false);
              restored.agentProfiles = filterOut(restored.agentProfiles, demoProfIds, false);
              restored.vaultSecrets = filterOut(restored.vaultSecrets, demoVaultIds, false);
              restored.cronJobs = filterOut(restored.cronJobs, demoCronIds, false);
              restored.playgroundHistory = filterOut(restored.playgroundHistory, demoPghIds, false);
              restored.auditEvents = filterOut(restored.auditEvents, demoAudIds, false);
              restored.alertWebhooks = filterOut(restored.alertWebhooks, demoWhIds, false);
              restored.catalogCustom = filterOut(restored.catalogCustom, demoCatIds, false);
              restored.settings.themeVariant = curAppearance.themeVariant || restored.settings.themeVariant;
              restored.settings.accentColor = curAppearance.accentColor || restored.settings.accentColor;
              restored.settings.density = curAppearance.density || restored.settings.density;
              state = restored;
              restoredPreDemo = true;
            }
          }
        } catch (_) {}
      }

      if (!restoredPreDemo) {
        state.servers = filterOut(state.servers, demoSrvIds, true);
        state.mcps = filterOut(state.mcps, demoMcpIds, true);
        state.skills = filterOut(state.skills, demoSkillIds, true);
        state.agentRules = filterOut(state.agentRules, demoRuleIds, true);
        state.agentProfiles = filterOut(state.agentProfiles, demoProfIds, true);
        state.vaultSecrets = filterOut(state.vaultSecrets, demoVaultIds, true);
        state.cronJobs = filterOut(state.cronJobs, demoCronIds, true);
        state.playgroundHistory = filterOut(state.playgroundHistory, demoPghIds, true);
        state.auditEvents = filterOut(state.auditEvents, demoAudIds, true);
        state.alertWebhooks = filterOut(state.alertWebhooks, demoWhIds, true);
        state.catalogCustom = filterOut(state.catalogCustom, demoCatIds, true);
      }

      state.settings.connectionMode = 'live';
      if (isHttpOrigin()) {
        ensureSelfHostInState(state, global.MCPRelay.gatewayInfo);
      }
      if (!state.servers.some(function (s) { return s.id === state.activeServerId; })) {
        var defSrv = state.servers.find(function (s) { return s.isDefault; }) || state.servers[0];
        state.activeServerId = defSrv ? defSrv.id : null;
      }
      applyAppearance(state.settings);
      markDomainDirty('__full__');
      notify();
      return { ok: true, removedCount: removed, remainingServers: state.servers.length, restoredPreDemo: restoredPreDemo };
    },

    clearAllData: function () {
      // Save automatic undo snapshot before wiping if any data exists
      try {
        var hasAny =
          (state.servers && state.servers.length) ||
          (state.mcps && state.mcps.length) ||
          (state.skills && state.skills.length) ||
          (state.vaultSecrets && state.vaultSecrets.length) ||
          (state.agentRules && state.agentRules.length);
        if (hasAny && global.localStorage) {
          saveUndoBackup('clearAllData', state);
        }
      } catch (_) {}

      var clean = createCleanState();
      // Preserve user's visual appearance preferences while wiping servers/MCPs/logs
      var prev = state && state.settings ? state.settings : {};
      clean.settings.themeVariant = prev.themeVariant || clean.settings.themeVariant;
      clean.settings.accentColor = prev.accentColor || clean.settings.accentColor;
      clean.settings.density = prev.density || clean.settings.density;
      clean.settings.monoFont = prev.monoFont || clean.settings.monoFont;
      clean.settings.fontSize = prev.fontSize || clean.settings.fontSize;
      clean.settings.sidebarCollapsed = Boolean(prev.sidebarCollapsed);
      clean.settings.showSparklines = prev.showSparklines !== undefined ? Boolean(prev.showSparklines) : true;
      clean.settings.reducedMotion = Boolean(prev.reducedMotion);
      clean.settings.connectionMode = 'live';
      if (isHttpOrigin() || hasHydratedFromServer || (global.MCPRelay && global.MCPRelay.gatewayInfo)) {
        ensureSelfHostInState(clean, global.MCPRelay.gatewayInfo);
      }
      state = clean;
      applyAppearance(state.settings);
      saveState(state);
      global.__mcpRelaySkipNextCloudAutoPush = 'clear';
      notify({ silentPersist: true });
      global.__mcpRelaySkipNextCloudAutoPush = null;
      return state;
    },

    loadDemoData: function () {
      // Save automatic undo snapshot before switching into demo sandbox
      try {
        var hasReal =
          (state.servers && state.servers.length) ||
          (state.mcps && state.mcps.length) ||
          (state.skills && state.skills.length) ||
          (state.vaultSecrets && state.vaultSecrets.length);
        if (hasReal && state.settings && state.settings.connectionMode !== 'mock' && global.localStorage) {
          saveUndoBackup('loadDemoData', state);
        }
      } catch (_) {}

      var demo = createDemoFallbackState();
      var prev = state && state.settings ? state.settings : {};
      demo.settings.themeVariant = prev.themeVariant || demo.settings.themeVariant;
      demo.settings.accentColor = prev.accentColor || demo.settings.accentColor;
      demo.settings.density = prev.density || demo.settings.density;
      demo.settings.monoFont = prev.monoFont || demo.settings.monoFont;
      demo.settings.fontSize = prev.fontSize || demo.settings.fontSize;
      demo.settings.sidebarCollapsed = Boolean(prev.sidebarCollapsed);
      demo.settings.reducedMotion = Boolean(prev.reducedMotion);
      demo.settings.connectionMode = 'mock';
      state = demo;
      applyAppearance(state.settings);
      saveState(state);
      global.__mcpRelaySkipNextCloudAutoPush = 'demo';
      notify({ silentPersist: true });
      global.__mcpRelaySkipNextCloudAutoPush = null;
      return state;
    },

    addSkill: function (skillPartial) {
      var created = createSkillObject(skillPartial);
      if (!Array.isArray(state.skills)) state.skills = [];
      var existingIdx = state.skills.findIndex(function (s) { return s.slug === created.slug; });
      if (existingIdx !== -1) {
        var prev = state.skills[existingIdx];
        created.id = prev.id;
        created.syncMap = Object.assign({}, prev.syncMap || {}, created.syncMap || {});
        state.skills[existingIdx] = created;
      } else {
        state.skills.unshift(created);
      }
      markDomainDirty('skills');
      notify();
      return created;
    },

    upsertSkillsBatch: function (skillPayloads, opts) {
      if (!Array.isArray(state.skills)) state.skills = [];
      var list = Array.isArray(skillPayloads) ? skillPayloads : [];
      if (list.length === 0) {
        return {
          addedCount: 0,
          updatedCount: 0,
          unchangedCount: 0,
          totalSkills: state.skills.length
        };
      }

      var existingIdxBySlug = {};
      for (var e = 0; e < state.skills.length; e++) {
        var ex = state.skills[e];
        if (ex && ex.slug && existingIdxBySlug[ex.slug] === undefined) {
          existingIdxBySlug[ex.slug] = e;
        }
      }

      var addedCount = 0;
      var updatedCount = 0;
      var unchangedCount = 0;
      var prependedNew = [];
      var newIdxBySlug = {};

      for (var i = 0; i < list.length; i++) {
        var raw = list[i];
        if (!raw || typeof raw !== 'object') continue;
        var created = createSkillObject(raw);
        var slug = created.slug;

        if (existingIdxBySlug[slug] !== undefined) {
          var idx = existingIdxBySlug[slug];
          var prev = state.skills[idx];
          created.id = prev.id;
          created.syncMap = Object.assign({}, prev.syncMap || {}, created.syncMap || {});
          var sameMeta =
            prev.hash === created.hash &&
            prev.name === created.name &&
            prev.version === created.version &&
            prev.description === created.description &&
            JSON.stringify(prev.tags || []) === JSON.stringify(created.tags || []) &&
            JSON.stringify(prev.syncMap || {}) === JSON.stringify(created.syncMap || {});
          if (sameMeta) {
            unchangedCount++;
          } else {
            state.skills[idx] = created;
            updatedCount++;
          }
        } else if (newIdxBySlug[slug] !== undefined) {
          var nIdx = newIdxBySlug[slug];
          var prevNew = prependedNew[nIdx];
          created.id = prevNew.id;
          created.syncMap = Object.assign({}, prevNew.syncMap || {}, created.syncMap || {});
          prependedNew[nIdx] = created;
        } else {
          newIdxBySlug[slug] = prependedNew.length;
          prependedNew.push(created);
          addedCount++;
        }
      }

      if (prependedNew.length > 0) {
        state.skills = prependedNew.concat(state.skills);
      }

      if (addedCount > 0 || updatedCount > 0) {
        if (!(opts && opts.silentPersist)) {
          markDomainDirty('skills');
        }
        notify(opts);
      } else if (!(opts && opts.skipNotifyWhenUnchanged)) {
        notify(opts);
      }

      return {
        addedCount: addedCount,
        updatedCount: updatedCount,
        unchangedCount: unchangedCount,
        totalSkills: state.skills.length
      };
    },

    updateSkill: function (skillId, patch) {
      if (!Array.isArray(state.skills)) return null;
      var idx = state.skills.findIndex(function (s) { return s.id === skillId || s.slug === skillId; });
      if (idx === -1) return null;
      var cur = state.skills[idx];
      var merged = Object.assign({}, cur, patch || {});
      if (patch && Array.isArray(patch.files)) {
        merged.hash = computeSkillHash(patch.files);
        var total = 0;
        for (var i = 0; i < patch.files.length; i++) total += String(patch.files[i].content || '').length;
        merged.totalBytes = total;
        merged.fileCount = patch.files.length;
        merged.filesOffloaded = patch.files.some(function (f) { return Boolean(f && f.offloaded); });
      }
      merged.updatedAt = new Date().toISOString();
      state.skills[idx] = merged;
      markDomainDirty('skills');
      notify();
      return merged;
    },

    deleteSkill: function (skillId) {
      if (!Array.isArray(state.skills)) return false;
      var before = state.skills.length;
      state.skills = state.skills.filter(function (s) { return s.id !== skillId && s.slug !== skillId; });
      if (state.skills.length !== before) {
        markDomainDirty('skills');
        notify();
        return true;
      }
      return false;
    },

    removeSkill: function (skillId) {
      return store.deleteSkill(skillId);
    },

    upsertSkillSync: function (skillId, machineId, syncEntry) {
      if (!Array.isArray(state.skills)) return null;
      var idx = state.skills.findIndex(function (s) { return s.id === skillId || s.slug === skillId; });
      if (idx === -1) return null;
      var cur = state.skills[idx];
      var nextMap = Object.assign({}, cur.syncMap || {});
      if (syncEntry === null) {
        delete nextMap[machineId];
      } else {
        nextMap[machineId] = Object.assign({}, nextMap[machineId] || {}, syncEntry);
      }
      state.skills[idx] = Object.assign({}, cur, { syncMap: nextMap });
      markDomainDirty('skills');
      notify();
      return state.skills[idx];
    },

    ensureSkillFilesLoaded: function (idOrSlug) {
      var skill = findSkillInState(idOrSlug);
      if (!skill || !skillHasOffloadedFiles(skill)) {
        return Promise.resolve(skill);
      }
      if (!isHttpOrigin() || typeof global.fetch !== 'function' || (state.settings && state.settings.connectionMode === 'mock')) {
        return Promise.resolve(skill);
      }
      var slugKey = skill.slug;
      if (skillLoadInFlight[slugKey]) {
        return skillLoadInFlight[slugKey];
      }
      var token = getAuthToken();
      var headers = { Accept: 'application/json' };
      if (token) {
        headers['Authorization'] = 'Bearer ' + token;
        headers['X-MCP-Relay-Token'] = token;
      }
      var reqPromise = global.fetch('/api/workbench/skill-files/' + encodeURIComponent(slugKey), {
        method: 'GET',
        headers: headers,
        cache: 'no-store'
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok || (data && data.ok === false)) {
            throw new Error((data && (data.error || data.message)) || ('HTTP ' + res.status));
          }
          var filesArr = Array.isArray(data && data.files) ? data.files : [];
          return hydrateSkillFilesInMemory(skill, filesArr, data && data.hash);
        });
      });

      skillLoadInFlight[slugKey] = reqPromise.then(
        function (hydratedSkill) {
          delete skillLoadInFlight[slugKey];
          return hydratedSkill;
        },
        function (err) {
          delete skillLoadInFlight[slugKey];
          throw err;
        }
      );
      return skillLoadInFlight[slugKey];
    },

    ensureSkillsBatchLoaded: function (slugsOrIds) {
      var matched = [];
      if (slugsOrIds === undefined || slugsOrIds === null) {
        matched = Array.isArray(state.skills) ? state.skills.slice() : [];
      } else if (Array.isArray(slugsOrIds)) {
        var seen = {};
        for (var i = 0; i < slugsOrIds.length; i++) {
          var item = slugsOrIds[i];
          var lookupKey = (item && typeof item === 'object') ? (item.slug || item.id) : item;
          var found = findSkillInState(lookupKey);
          if (found) {
            var uid = found.id || found.slug;
            if (!seen[uid]) {
              seen[uid] = 1;
              matched.push(found);
            }
          }
        }
      }
      if (matched.length === 0) {
        return Promise.resolve([]);
      }
      if (!isHttpOrigin() || typeof global.fetch !== 'function' || (state.settings && state.settings.connectionMode === 'mock')) {
        return Promise.resolve(matched);
      }

      var needHydration = matched.filter(skillHasOffloadedFiles);
      if (needHydration.length === 0) {
        return Promise.resolve(matched);
      }

      var slugsToFetch = [];
      var slugSeen = {};
      for (var j = 0; j < needHydration.length; j++) {
        var skSlug = needHydration[j].slug;
        if (skSlug && !slugSeen[skSlug]) {
          slugSeen[skSlug] = 1;
          slugsToFetch.push(skSlug);
        }
      }

      var token = getAuthToken();
      var headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      };
      if (token) {
        headers['Authorization'] = 'Bearer ' + token;
        headers['X-MCP-Relay-Token'] = token;
      }

      return global.fetch('/api/workbench/skill-files/batch', {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({ slugs: slugsToFetch })
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok || (data && data.ok === false)) {
            throw new Error((data && (data.error || data.message)) || ('HTTP ' + res.status));
          }
          var packages = (data && data.packages && typeof data.packages === 'object') ? data.packages : {};
          var unresolved = [];
          for (var k = 0; k < needHydration.length; k++) {
            var targetSk = needHydration[k];
            var pkg = packages[targetSk.slug] || packages[sanitizeSkillSlug(targetSk.slug)];
            if (pkg && Array.isArray(pkg.files)) {
              hydrateSkillFilesInMemory(targetSk, pkg.files, pkg.hash);
            } else {
              unresolved.push(targetSk);
            }
          }
          if (unresolved.length > 0) {
            return Promise.all(unresolved.map(function (uSk) {
              return store.ensureSkillFilesLoaded(uSk.slug || uSk.id);
            })).then(function () {
              return matched.map(function (mSk) {
                return findSkillInState(mSk.id || mSk.slug) || mSk;
              });
            });
          }
          return matched.map(function (mSk) {
            return findSkillInState(mSk.id || mSk.slug) || mSk;
          });
        });
      }).catch(function () {
        return Promise.all(needHydration.map(function (sk) {
          return store.ensureSkillFilesLoaded(sk.slug || sk.id);
        })).then(function () {
          return matched.map(function (mSk) {
            return findSkillInState(mSk.id || mSk.slug) || mSk;
          });
        });
      });
    },

    computeSkillHash: computeSkillHash,

    /* ---- 2.1 Agent Rules & Profiles ---- */
    addAgentRule: function (rulePartial) {
      var p = rulePartial || {};
      var targetFile = String(p.targetFile || 'CLAUDE.md').trim() || 'CLAUDE.md';
      var item = {
        id: p.id || randomId('rule'),
        name: String(p.name || targetFile).trim() || targetFile,
        targetFile: targetFile,
        targetPaths: Array.isArray(p.targetPaths) && p.targetPaths.length
          ? p.targetPaths.map(function (x) { return String(x).trim(); }).filter(Boolean)
          : ['~/.claude/' + targetFile],
        scope: p.scope === 'project' ? 'project' : 'global',
        description: String(p.description || '').trim(),
        content: String(p.content || ''),
        tags: Array.isArray(p.tags) ? p.tags.map(function (t) { return String(t).trim(); }).filter(Boolean) : [],
        updatedAt: p.updatedAt || new Date().toISOString(),
        syncMap: p.syncMap && typeof p.syncMap === 'object' ? deepClone(p.syncMap) : {}
      };
      if (!Array.isArray(state.agentRules)) state.agentRules = [];
      state.agentRules.unshift(item);
      markDomainDirty('agentRules');
      notify();
      return item;
    },

    updateAgentRule: function (ruleId, patch) {
      if (!Array.isArray(state.agentRules)) return null;
      var idx = state.agentRules.findIndex(function (r) { return r.id === ruleId; });
      if (idx < 0) return null;
      var cur = state.agentRules[idx];
      var merged = Object.assign({}, cur, patch || {}, { id: cur.id, updatedAt: new Date().toISOString() });
      if (patch && patch.syncMap && typeof patch.syncMap === 'object') {
        merged.syncMap = Object.assign({}, cur.syncMap || {}, patch.syncMap);
      }
      state.agentRules[idx] = merged;
      markDomainDirty('agentRules');
      notify();
      return merged;
    },

    deleteAgentRule: function (ruleId) {
      if (!Array.isArray(state.agentRules)) return false;
      var before = state.agentRules.length;
      state.agentRules = state.agentRules.filter(function (r) { return r.id !== ruleId; });
      if (state.agentRules.length !== before) {
        markDomainDirty('agentRules');
        notify();
        return true;
      }
      return false;
    },

    removeAgentRule: function (ruleId) {
      return store.deleteAgentRule(ruleId);
    },

    addAgentProfile: function (profilePartial) {
      var p = profilePartial || {};
      if (!Array.isArray(state.agentProfiles)) state.agentProfiles = [];
      var item = {
        id: p.id || randomId('prof'),
        name: String(p.name || '新场景配置档').trim() || '新场景配置档',
        description: String(p.description || '').trim(),
        isDefault: Boolean(p.isDefault) || state.agentProfiles.length === 0,
        mcpIds: Array.isArray(p.mcpIds) ? p.mcpIds.slice() : [],
        ruleIds: Array.isArray(p.ruleIds) ? p.ruleIds.slice() : [],
        skillSlugs: Array.isArray(p.skillSlugs) ? p.skillSlugs.slice() : [],
        clients: Array.isArray(p.clients) && p.clients.length ? p.clients.slice() : ['claude', 'cursor', 'antigravity', 't3-code'],
        updatedAt: p.updatedAt || new Date().toISOString()
      };
      if (item.isDefault) {
        state.agentProfiles.forEach(function (pr) { pr.isDefault = false; });
      }
      state.agentProfiles.unshift(item);
      markDomainDirty('agentProfiles');
      notify();
      return item;
    },

    updateAgentProfile: function (profileId, patch) {
      if (!Array.isArray(state.agentProfiles)) return null;
      var idx = state.agentProfiles.findIndex(function (pr) { return pr.id === profileId; });
      if (idx < 0) return null;
      if (patch && patch.isDefault === true) {
        state.agentProfiles.forEach(function (pr) { if (pr.id !== profileId) pr.isDefault = false; });
      }
      var cur = state.agentProfiles[idx];
      var merged = Object.assign({}, cur, patch || {}, { id: cur.id, updatedAt: new Date().toISOString() });
      state.agentProfiles[idx] = merged;
      markDomainDirty('agentProfiles');
      notify();
      return merged;
    },

    deleteAgentProfile: function (profileId) {
      if (!Array.isArray(state.agentProfiles)) return false;
      var before = state.agentProfiles.length;
      state.agentProfiles = state.agentProfiles.filter(function (pr) { return pr.id !== profileId; });
      if (state.agentProfiles.length !== before) {
        markDomainDirty('agentProfiles');
        notify();
        return true;
      }
      return false;
    },

    removeAgentProfile: function (profileId) {
      return store.deleteAgentProfile(profileId);
    },

    /* ---- 2.2 Secret Vault ---- */
    addVaultSecret: function (secretPartial) {
      var p = secretPartial || {};
      var rawKey = String(p.key || 'NEW_SECRET').trim().toUpperCase().replace(/[^A-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'NEW_SECRET';
      var nowIso = new Date().toISOString();
      if (!Array.isArray(state.vaultSecrets)) state.vaultSecrets = [];
      var existingIdx = state.vaultSecrets.findIndex(function (s) { return s.key === rawKey; });
      var item = {
        id: (existingIdx >= 0 ? state.vaultSecrets[existingIdx].id : null) || p.id || randomId('vsec'),
        key: rawKey,
        label: String(p.label || rawKey).trim() || rawKey,
        category: ['api-key', 'database', 'ssh', 'webhook', 'other'].indexOf(p.category) >= 0 ? p.category : 'api-key',
        value: String(p.value !== undefined ? p.value : ''),
        note: String(p.note || '').trim(),
        expiresAt: p.expiresAt || null,
        rotatedAt: p.rotatedAt || nowIso,
        createdAt: (existingIdx >= 0 ? state.vaultSecrets[existingIdx].createdAt : null) || p.createdAt || nowIso
      };
      if (existingIdx >= 0) {
        state.vaultSecrets[existingIdx] = item;
      } else {
        state.vaultSecrets.unshift(item);
      }
      markDomainDirty('vaultSecrets');
      notify();
      return item;
    },

    updateVaultSecret: function (secretIdOrKey, patch) {
      if (!Array.isArray(state.vaultSecrets)) return null;
      var idx = state.vaultSecrets.findIndex(function (s) { return s.id === secretIdOrKey || s.key === secretIdOrKey; });
      if (idx < 0) return null;
      var cur = state.vaultSecrets[idx];
      var nextPatch = Object.assign({}, patch || {});
      if (nextPatch.key) {
        nextPatch.key = String(nextPatch.key).trim().toUpperCase().replace(/[^A-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || cur.key;
      }
      if (nextPatch.value !== undefined && nextPatch.value !== cur.value) {
        nextPatch.rotatedAt = new Date().toISOString();
      }
      var merged = Object.assign({}, cur, nextPatch, { id: cur.id });
      state.vaultSecrets[idx] = merged;
      markDomainDirty('vaultSecrets');
      notify();
      return merged;
    },

    deleteVaultSecret: function (secretIdOrKey) {
      if (!Array.isArray(state.vaultSecrets)) return false;
      var before = state.vaultSecrets.length;
      state.vaultSecrets = state.vaultSecrets.filter(function (s) { return s.id !== secretIdOrKey && s.key !== secretIdOrKey; });
      if (state.vaultSecrets.length !== before) {
        markDomainDirty('vaultSecrets');
        notify();
        return true;
      }
      return false;
    },

    removeVaultSecret: function (secretIdOrKey) {
      return store.deleteVaultSecret(secretIdOrKey);
    },

    resolveVaultReferences: function (envInput) {
      var secrets = Array.isArray(state.vaultSecrets) ? state.vaultSecrets : [];
      var map = {};
      for (var i = 0; i < secrets.length; i++) {
        if (secrets[i] && secrets[i].key) map[secrets[i].key] = String(secrets[i].value || '');
      }
      function replaceStr(str) {
        return String(str).replace(/\$\{VAULT\.([A-Z0-9_]+)\}/g, function (match, k) {
          return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : match;
        });
      }
      if (typeof envInput === 'string') return replaceStr(envInput);
      if (!envInput || typeof envInput !== 'object') return {};
      var out = {};
      Object.keys(envInput).forEach(function (k) {
        var v = envInput[k];
        out[k] = typeof v === 'string' ? replaceStr(v) : v;
      });
      return out;
    },

    /* ---- 2.3 Cron Jobs & Playground History ---- */
    addCronJob: function (jobPartial) {
      var p = jobPartial || {};
      if (!Array.isArray(state.cronJobs)) state.cronJobs = [];
      var item = {
        id: p.id || randomId('cron'),
        name: String(p.name || '未命名定时任务').trim() || '未命名定时任务',
        description: String(p.description || '').trim(),
        enabled: p.enabled !== undefined ? Boolean(p.enabled) : true,
        serverId: p.serverId || state.activeServerId || '',
        scheduleType: p.scheduleType === 'cron' ? 'cron' : 'interval',
        intervalMinutes: Math.max(1, Number(p.intervalMinutes) || 60),
        cronExpr: String(p.cronExpr || '0 * * * *').trim() || '0 * * * *',
        steps: Array.isArray(p.steps) ? deepClone(p.steps) : [],
        lastRunAt: p.lastRunAt || null,
        lastStatus: p.lastStatus || 'idle',
        lastLatencyMs: p.lastLatencyMs !== undefined ? p.lastLatencyMs : null,
        lastOutput: p.lastOutput || '',
        runCount: Number(p.runCount) || 0
      };
      var idx = state.cronJobs.findIndex(function (j) { return j.id === item.id; });
      if (idx >= 0) {
        state.cronJobs[idx] = item;
      } else {
        state.cronJobs.unshift(item);
      }
      markDomainDirty('cronJobs');
      notify();
      return item;
    },

    updateCronJob: function (jobId, patch) {
      if (!Array.isArray(state.cronJobs)) return null;
      var idx = state.cronJobs.findIndex(function (j) { return j.id === jobId; });
      if (idx < 0) return null;
      var cur = state.cronJobs[idx];
      var merged = Object.assign({}, cur, patch || {}, { id: cur.id });
      state.cronJobs[idx] = merged;
      markDomainDirty('cronJobs');
      notify();
      return merged;
    },

    deleteCronJob: function (jobId) {
      if (!Array.isArray(state.cronJobs)) return false;
      var before = state.cronJobs.length;
      state.cronJobs = state.cronJobs.filter(function (j) { return j.id !== jobId; });
      if (state.cronJobs.length !== before) {
        markDomainDirty('cronJobs');
        notify();
        return true;
      }
      return false;
    },

    removeCronJob: function (jobId) {
      return store.deleteCronJob(jobId);
    },

    appendPlaygroundHistory: function (item) {
      if (!item) return null;
      if (!Array.isArray(state.playgroundHistory)) state.playgroundHistory = [];
      var entry = {
        id: item.id || randomId('pgh'),
        ts: item.ts || new Date().toISOString(),
        serverId: item.serverId || '',
        serverName: item.serverName || '',
        mcpId: item.mcpId || '',
        mcpName: item.mcpName || '',
        toolName: item.toolName || '',
        arguments: item.arguments && typeof item.arguments === 'object' ? deepClone(item.arguments) : {},
        ok: Boolean(item.ok),
        latencyMs: Number(item.latencyMs) || 0,
        result: item.result !== undefined ? item.result : null,
        error: item.error || null
      };
      state.playgroundHistory.unshift(entry);
      if (state.playgroundHistory.length > 100) {
        state.playgroundHistory = state.playgroundHistory.slice(0, 100);
      }
      markDomainDirty('playgroundHistory');
      notify();
      return entry;
    },

    clearPlaygroundHistory: function () {
      state.playgroundHistory = [];
      markDomainDirty('playgroundHistory');
      notify();
    },

    /* ---- 2.4 Audit Events & Alert Webhooks ---- */
    appendAuditEvent: function (ev) {
      if (!ev) return null;
      if (!Array.isArray(state.auditEvents)) state.auditEvents = [];
      var item = {
        id: ev.id || randomId('aud'),
        ts: ev.ts || new Date().toISOString(),
        serverId: ev.serverId || '',
        serverName: ev.serverName || 'workbench',
        type: ev.type || 'tool_call',
        actor: ev.actor || 'workbench',
        target: ev.target || '',
        status: ['ok', 'warn', 'error'].indexOf(ev.status) >= 0 ? ev.status : 'ok',
        latencyMs: Number(ev.latencyMs) || 0,
        detail: String(ev.detail || '')
      };
      state.auditEvents.unshift(item);
      if (state.auditEvents.length > 500) {
        state.auditEvents = state.auditEvents.slice(0, 500);
      }
      markDomainDirty('auditEvents');
      notify();
      return item;
    },

    setAuditEvents: function (list) {
      if (!Array.isArray(list)) return;
      var sorted = list.slice().sort(function (a, b) {
        return String(b.ts || '') < String(a.ts || '') ? -1 : (String(b.ts || '') > String(a.ts || '') ? 1 : 0);
      });
      state.auditEvents = sorted.slice(0, 500);
      notify();
    },

    addAlertWebhook: function (hookPartial) {
      var p = hookPartial || {};
      if (!Array.isArray(state.alertWebhooks)) state.alertWebhooks = [];
      var item = {
        id: p.id || randomId('wh'),
        name: String(p.name || '新告警通道').trim() || '新告警通道',
        channel: ['feishu', 'dingtalk', 'wecom', 'telegram', 'discord', 'bark', 'generic'].indexOf(p.channel) >= 0 ? p.channel : 'generic',
        url: String(p.url || '').trim(),
        secret: String(p.secret || '').trim(),
        enabled: p.enabled !== undefined ? Boolean(p.enabled) : true,
        events: Array.isArray(p.events) && p.events.length ? p.events.slice() : ['node_offline', 'mcp_crash', 'auth_fail'],
        lastSentAt: p.lastSentAt || null,
        lastStatus: p.lastStatus || null
      };
      state.alertWebhooks.unshift(item);
      markDomainDirty('alertWebhooks');
      notify();
      return item;
    },

    updateAlertWebhook: function (hookId, patch) {
      if (!Array.isArray(state.alertWebhooks)) return null;
      var idx = state.alertWebhooks.findIndex(function (w) { return w.id === hookId; });
      if (idx < 0) return null;
      var cur = state.alertWebhooks[idx];
      var merged = Object.assign({}, cur, patch || {}, { id: cur.id });
      state.alertWebhooks[idx] = merged;
      markDomainDirty('alertWebhooks');
      notify();
      return merged;
    },

    deleteAlertWebhook: function (hookId) {
      if (!Array.isArray(state.alertWebhooks)) return false;
      var before = state.alertWebhooks.length;
      state.alertWebhooks = state.alertWebhooks.filter(function (w) { return w.id !== hookId; });
      if (state.alertWebhooks.length !== before) {
        markDomainDirty('alertWebhooks');
        notify();
        return true;
      }
      return false;
    },

    removeAlertWebhook: function (hookId) {
      return store.deleteAlertWebhook(hookId);
    },

    /* ---- 2.5 Custom Catalog Templates ---- */
    addCatalogItem: function (itemPartial) {
      var p = itemPartial || {};
      if (!Array.isArray(state.catalogCustom)) state.catalogCustom = [];
      var slug = sanitizeSlug(p.slug || p.name || 'custom-template');
      var item = {
        id: p.id || randomId('cat'),
        kind: p.kind === 'skill' ? 'skill' : 'mcp',
        slug: slug,
        name: String(p.name || slug).trim() || slug,
        version: String(p.version || '1.0.0').trim() || '1.0.0',
        category: String(p.category || 'Custom').trim() || 'Custom',
        description: String(p.description || '').trim(),
        tags: Array.isArray(p.tags) ? p.tags.map(function (t) { return String(t).trim(); }).filter(Boolean) : [],
        transport: p.transport || 'stdio',
        command: p.command || 'npx',
        args: Array.isArray(p.args) ? p.args.slice() : [],
        envKeys: Array.isArray(p.envKeys) ? p.envKeys.slice() : [],
        files: Array.isArray(p.files) ? deepClone(p.files) : [],
        repoUrl: String(p.repoUrl || '').trim(),
        author: String(p.author || 'Custom').trim()
      };
      var idx = state.catalogCustom.findIndex(function (c) { return c.id === item.id || (c.kind === item.kind && c.slug === item.slug); });
      if (idx >= 0) {
        item.id = state.catalogCustom[idx].id;
        state.catalogCustom[idx] = item;
      } else {
        state.catalogCustom.unshift(item);
      }
      markDomainDirty('catalogCustom');
      notify();
      return item;
    },

    deleteCatalogItem: function (itemId) {
      if (!Array.isArray(state.catalogCustom)) return false;
      var before = state.catalogCustom.length;
      state.catalogCustom = state.catalogCustom.filter(function (c) { return c.id !== itemId; });
      if (state.catalogCustom.length !== before) {
        markDomainDirty('catalogCustom');
        notify();
        return true;
      }
      return false;
    },

    removeCatalogItem: function (itemId) {
      return store.deleteCatalogItem(itemId);
    },

    /* ---- 2.6 AI Diagnostics Providers & Reports ---- */
    updateAiConfig: function (patch) {
      if (!state.aiConfig || typeof state.aiConfig !== 'object') {
        state.aiConfig = { activeProviderId: '', providers: [], autoRedactSecrets: true, defaultIncludeOps: true, defaultIncludeLogs: true, defaultIncludeAudit: true };
      }
      var p = patch || {};
      var nextProviders = Array.isArray(p.providers) ? deepClone(p.providers) : state.aiConfig.providers;
      state.aiConfig = Object.assign({}, state.aiConfig, p, { providers: nextProviders });
      markDomainDirty('aiConfig');
      notify();
      return state.aiConfig;
    },

    upsertAiProvider: function (providerPartial) {
      if (!state.aiConfig || typeof state.aiConfig !== 'object') {
        state.aiConfig = { activeProviderId: '', providers: [], autoRedactSecrets: true, defaultIncludeOps: true, defaultIncludeLogs: true, defaultIncludeAudit: true };
      }
      if (!Array.isArray(state.aiConfig.providers)) state.aiConfig.providers = [];
      var p = providerPartial || {};
      var id = p.id || randomId('aiprov');
      var idx = state.aiConfig.providers.findIndex(function (x) { return x.id === id; });
      var prev = idx >= 0 ? state.aiConfig.providers[idx] : {};
      var item = {
        id: id,
        preset: String(p.preset !== undefined ? p.preset : (prev.preset || 'openai')),
        name: String(p.name !== undefined ? p.name : (prev.name || 'OpenAI Compatible')).trim() || 'AI Provider',
        protocol: ['openai', 'anthropic', 'gemini'].indexOf(p.protocol || prev.protocol) >= 0 ? (p.protocol || prev.protocol) : 'openai',
        baseUrl: String(p.baseUrl !== undefined ? p.baseUrl : (prev.baseUrl || 'https://api.openai.com/v1')).trim(),
        apiKey: String(p.apiKey !== undefined ? p.apiKey : (prev.apiKey || '')).trim(),
        model: String(p.model !== undefined ? p.model : (prev.model || 'gpt-4o')).trim(),
        models: Array.isArray(p.models) ? p.models.slice() : (Array.isArray(prev.models) ? prev.models.slice() : []),
        temperature: p.temperature !== undefined ? Number(p.temperature) : (prev.temperature !== undefined ? Number(prev.temperature) : 0.2),
        maxTokens: p.maxTokens !== undefined ? Number(p.maxTokens) : (prev.maxTokens !== undefined ? Number(prev.maxTokens) : 4096),
        enabled: p.enabled !== undefined ? Boolean(p.enabled) : (prev.enabled !== undefined ? Boolean(prev.enabled) : true),
        lastTestOk: p.lastTestOk !== undefined ? p.lastTestOk : (prev.lastTestOk !== undefined ? prev.lastTestOk : null),
        lastLatencyMs: p.lastLatencyMs !== undefined ? p.lastLatencyMs : (prev.lastLatencyMs !== undefined ? prev.lastLatencyMs : null),
        lastTestedAt: p.lastTestedAt !== undefined ? p.lastTestedAt : (prev.lastTestedAt || null),
        updatedAt: new Date().toISOString()
      };
      if (idx >= 0) {
        state.aiConfig.providers[idx] = item;
      } else {
        state.aiConfig.providers.push(item);
      }
      if (!state.aiConfig.activeProviderId || p.setActive === true) {
        state.aiConfig.activeProviderId = item.id;
      }
      markDomainDirty('aiConfig');
      notify();
      return item;
    },

    deleteAiProvider: function (providerId) {
      if (!state.aiConfig || !Array.isArray(state.aiConfig.providers)) return false;
      var before = state.aiConfig.providers.length;
      state.aiConfig.providers = state.aiConfig.providers.filter(function (x) { return x.id !== providerId; });
      if (state.aiConfig.activeProviderId === providerId) {
        state.aiConfig.activeProviderId = (state.aiConfig.providers[0] && state.aiConfig.providers[0].id) || '';
      }
      if (state.aiConfig.providers.length !== before) {
        markDomainDirty('aiConfig');
        notify();
        return true;
      }
      return false;
    },

    setActiveAiProvider: function (providerId) {
      if (!state.aiConfig) return false;
      state.aiConfig.activeProviderId = String(providerId || '');
      markDomainDirty('aiConfig');
      notify();
      return true;
    },

    addAiReport: function (reportPartial) {
      if (!Array.isArray(state.aiReports)) state.aiReports = [];
      var r = reportPartial || {};
      var item = {
        id: r.id || randomId('airep'),
        ts: r.ts || new Date().toISOString(),
        title: String(r.title || 'AI 诊断报告').trim(),
        mode: String(r.mode || 'general'),
        serverId: String(r.serverId || ''),
        serverName: String(r.serverName || ''),
        targetMcpId: String(r.targetMcpId || ''),
        targetMcpName: String(r.targetMcpName || ''),
        providerName: String(r.providerName || ''),
        model: String(r.model || ''),
        latencyMs: Number(r.latencyMs) || 0,
        prompt: String(r.prompt || ''),
        reply: String(r.reply || ''),
        messages: Array.isArray(r.messages) ? deepClone(r.messages) : []
      };
      state.aiReports.unshift(item);
      if (state.aiReports.length > 40) {
        state.aiReports = state.aiReports.slice(0, 40);
      }
      markDomainDirty('aiReports');
      notify();
      return item;
    },

    deleteAiReport: function (reportId) {
      if (!Array.isArray(state.aiReports)) return false;
      var before = state.aiReports.length;
      state.aiReports = state.aiReports.filter(function (x) { return x.id !== reportId; });
      if (state.aiReports.length !== before) {
        markDomainDirty('aiReports');
        notify();
        return true;
      }
      return false;
    },

    clearAiReports: function () {
      state.aiReports = [];
      markDomainDirty('aiReports');
      notify();
    },

    resetDemoData: function () {
      return store.loadDemoData();
    },

    getServerSyncStatus: function () {
      return Object.assign({}, serverSyncStatus);
    },

    saveToServerNow: function () {
      if (autoSaveTimer) {
        global.clearTimeout(autoSaveTimer);
        autoSaveTimer = null;
      }
      if (state.settings && state.settings.connectionMode === 'mock') {
        return Promise.reject(new Error('当前处于 Mock 演示沙箱模式，请先切换回 Live 实连模式再同步至服务端'));
      }
      if (!isHttpOrigin() || typeof global.fetch !== 'function') {
        return Promise.reject(new Error('当前处于本地离线预览模式 (file://)，无法同步至服务端'));
      }
      var snapObj = extractPersistableState();
      return performServerPut(snapObj, JSON.stringify(snapObj)).then(function (res) {
        if (!res.ok) throw new Error(res.error || '服务端同步失败');
        return res;
      });
    },

    hydrateFromServer: function () {
      if (!isHttpOrigin() || typeof global.fetch !== 'function') {
        setServerSyncStatus({ state: 'offline', error: null });
        return Promise.resolve({ ok: false, offline: true, state: state });
      }

      var token = getAuthSessionToken();
      var headers = { Accept: 'application/json' };
      if (token) {
        headers['Authorization'] = 'Bearer ' + token;
        headers['X-MCP-Relay-Token'] = token;
      }

      var gwPromise = global.fetch('/api/gateway-info', {
        method: 'GET',
        headers: headers,
        cache: 'no-store'
      }).then(function (r) {
        return r.ok ? r.json().catch(function () { return null; }) : null;
      }).catch(function () {
        return null;
      });

      var statePromise = global.fetch('/api/workbench/state', {
        method: 'GET',
        headers: headers,
        cache: 'no-store'
      }).then(function (r) {
        return r.json().catch(function () { return null; }).then(function (d) {
          if (!r.ok) throw new Error((d && (d.error || d.message)) || ('HTTP ' + r.status));
          return d;
        });
      });

      return Promise.all([gwPromise, statePromise]).then(function (pair) {
        var gwInfo = pair[0];
        var wbPayload = pair[1] || {};
        if (gwInfo && gwInfo.ok !== false) {
          global.MCPRelay.gatewayInfo = gwInfo;
        }
        var effectiveGw = global.MCPRelay.gatewayInfo || {};
        var rawRemoteState = (wbPayload && wbPayload.state && typeof wbPayload.state === 'object')
          ? wbPayload.state
          : null;

        var nextState = rawRemoteState ? normalizeState(rawRemoteState) : normalizeState(state);
        if (!rawRemoteState || !rawRemoteState.settings || rawRemoteState.settings.connectionMode !== 'mock') {
          nextState.settings.connectionMode = 'live';
        }
        nextState.servers = (nextState.servers || []).map(createServerObject);
        ensureSelfHostInState(nextState, effectiveGw);

        // Refresh self-host MCP endpoint URLs against live publicUrl / location.origin
        var selfSrv = nextState.servers.find(isSelfHostServer);
        if (selfSrv && Array.isArray(nextState.mcps)) {
          nextState.mcps.forEach(function (m) {
            if (m && m.serverId === 'srv-self-host') {
              m.endpointUrl = buildEndpointUrl(selfSrv, m.slug || m.name);
            }
          });
        }

        isHydrating = true;
        state = nextState;
        hasHydratedFromServer = true;
        if (wbPayload && Number(wbPayload.revision) > 0) {
          serverRevision = Number(wbPayload.revision);
        }
        dirtyDomains = {};
        lastSyncedPayloadJson = JSON.stringify(extractPersistableState());
        applyAppearance(state.settings);
        var syncedTime = wbPayload.updatedAt || new Date().toISOString();
        setServerSyncStatus({ state: 'synced', lastSavedAt: syncedTime, error: null });
        notify();
        isHydrating = false;

        // Silently sync live deployed MCP instances on srv-self-host
        if (
          state.settings.connectionMode !== 'mock' &&
          global.MCPRelay.adapter &&
          typeof global.MCPRelay.adapter.syncServerMcps === 'function'
        ) {
          global.MCPRelay.adapter.syncServerMcps('srv-self-host').catch(function () {});
        }

        return {
          ok: true,
          exists: wbPayload.exists !== false,
          updatedAt: syncedTime,
          serversCount: state.servers.length,
          mcpsCount: state.mcps.length
        };
      }).catch(function (err) {
        var msg = (err && err.message) || '拉取服务端状态失败';
        ensureSelfHostInState(state, global.MCPRelay.gatewayInfo || {});
        hasHydratedFromServer = true;
        setServerSyncStatus({ state: 'error', error: msg });
        return { ok: false, error: msg };
      });
    },

    isSelfHostServer: isSelfHostServer,

    applyAppearance: applyAppearance
  };

  // Compatibility bridge for untouched pages (skills.js / vault.js) checking cloudSync status
  global.MCPRelay.cloudSync = {
    getConfig: function () {
      var online = isHttpOrigin();
      return {
        enabled: online && state.settings.connectionMode !== 'mock',
        provider: 'agent',
        agentUrl: online ? global.location.origin : '',
        passphrase: 'server-native-storage',
        autoPush: true,
        autoPullOnBoot: true
      };
    },
    getStatus: function () {
      return {
        state: serverSyncStatus.state === 'saving' ? 'syncing' : serverSyncStatus.state,
        lastSyncedAt: serverSyncStatus.lastSavedAt,
        error: serverSyncStatus.error,
        dirty: serverSyncStatus.state === 'saving',
        message: serverSyncStatus.state === 'saving'
          ? '正在保存至服务端…'
          : (serverSyncStatus.state === 'error' ? ('同步异常: ' + (serverSyncStatus.error || '')) : '服务端实时持久化已就绪')
      };
    },
    isConfigured: function () {
      return isHttpOrigin();
    },
    subscribe: function (fn) {
      if (typeof fn !== 'function') return function () {};
      cloudCompatListeners.push(fn);
      return function () {
        var idx = cloudCompatListeners.indexOf(fn);
        if (idx >= 0) cloudCompatListeners.splice(idx, 1);
      };
    },
    pushNow: function () {
      return store.saveToServerNow();
    },
    pullNow: function () {
      return store.hydrateFromServer();
    },
    attach: function () {}
  };

  global.MCPRelay.store = store;
})(window);
