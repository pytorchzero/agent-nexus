/**
 * MCP Relay — Magpie Multi-Machine Config Sync, Semantic Diff & Arbitrary File Backup (`pages/magpie-sync.js`)
 * Classic zero-build IIFE subpage self-registering via window.MCPRelay.registerPage().
 *
 * Capabilities:
 *  - Semantic Diff & Smart Union Merge Workbench for Magpie (`providers.json`, `library.json`,
 *    `plugins.json`, `applied.json` LWW by `at`, `settings.json` with machine-ID protection,
 *    and arbitrary custom files / `.magpie` sealed backups with side-by-side copy or inline merge)
 *  - Multi-Machine Config & Arbitrary File Backup Repository:
 *      1) 1-Click local `~/.config/magpie` scan & write-back via Local Deployer (`127.0.0.1:17880`)
 *      2) HTML5 drag-and-drop file/folder backup uploader with custom path prefix
 *      3) 1-Click injection of hosted MCP Relay endpoints & `/mcp/all` Super-Gateway into Cloud Master `library.json`
 *      4) Searchable Cloud Master File Browser with inline preview/edit modal & `.tar.gz` archive export
 *      5) Two-way GitHub Private Repository backup (`github://owner/repo/folder`) with `${VAULT.*}` token binding
 *  - Native `magpie webdav` Direct Strategy Panel: live `/webdav/` endpoint, 14-slice visual CLI generator,
 *    hosted sealed files table, and `webdav-history/` automatic anti-overwrite 1-click rollback
 *  - Multi-Machine Snapshot & Merge Commit History with summary pills, 1-click diff vs Master, promote, export & delete
 */
(function (global) {
  'use strict';

  if (!global || !global.MCPRelay || typeof global.MCPRelay.registerPage !== 'function') {
    return;
  }

  var STYLE_ID = 'page-magpie-sync-styles';
  var DEPLOYER_URL_STORAGE_KEY = 'mcp_relay_magpie_deployer_url_v1';
  var GITHUB_CFG_STORAGE_KEY = 'mcp_relay_magpie_github_cfg_v1';
  var DEFAULT_DEPLOYER_URL = 'http://127.0.0.1:17880';
  var MAX_UPLOAD_FILE_BYTES = 8 * 1024 * 1024; // 8 MB per file for custom backups / sealed .magpie
  var MAX_DIFF_PREVIEW_LINES = 110;
  var LOCAL_TEMP_ID = '__local_temp__';

  var WEBDAV_SLICES = [
    { id: 'providers', label: 'providers', desc: '服务商端点与模型路由组', recommended: true },
    { id: 'keys', label: 'keys', desc: 'API 密钥凭据池', recommended: true },
    { id: 'settings', label: 'settings', desc: '全局偏好设置', recommended: true },
    { id: 'profiles', label: 'profiles', desc: '多场景切换配置档', recommended: true },
    { id: 'agents', label: 'agents', desc: '客户端 Agent 挂载映射', recommended: true },
    { id: 'library', label: 'library', desc: '全局指令与共享资源库', recommended: true },
    { id: 'skills', label: 'skills', desc: 'Skills 技能目录包', recommended: true },
    { id: 'mcp', label: 'mcp', desc: 'MCP Server 工具定义', recommended: true },
    { id: 'memory', label: 'memory', desc: '跨会话长期记忆条目', recommended: true },
    { id: 'usage', label: 'usage', desc: 'Token 消耗统计账本', recommended: false },
    { id: 'sign-ins', label: 'sign-ins', desc: '本机活跃 OAuth 登录态', recommended: false },
    { id: 'sign-ins-park', label: 'sign-ins-park', desc: '多账号暂存登录态池', recommended: false },
    { id: 'agent-settings', label: 'agent-settings', desc: 'Agent 客户端本机参数', recommended: false },
    { id: 'provider-settings-here', label: 'provider-settings-here', desc: '当前机器专属服务商覆写', recommended: false }
  ];

  var MACHINE_SPECIFIC_KEYS = {
    'lanKey': 1,
    'lanKeyId': 1,
    'install-id': 1,
    'installId': 1,
    'install_id': 1,
    'machineId': 1,
    'machine-id': 1,
    'deviceId': 1,
    'device-id': 1,
    'wsl.json': 1
  };

  var IGNORE_DROP_SEGMENTS = {
    '.git': 1,
    'node_modules': 1,
    '.DS_Store': 1,
    'Thumbs.db': 1,
    '__pycache__': 1
  };

  var SECRET_FIELD_RE = /(^|[_.-])(key|apikey|api_key|apikeyref|api_key_ref|token|access_token|auth_token|refresh_token|secret|password|passwd|credential|authorization|lankey|private_key)($|[_.-])/i;
  var SECRET_VALUE_PREFIX_RE = /^(sk-[a-zA-Z0-9_-]{8,}|ghp_[a-zA-Z0-9]{10,}|github_pat_[a-zA-Z0-9_]{12,}|Bearer\s+\S{8,}|AIza[0-9A-Za-z_-]{12,}|xox[baprs]-\S{8,})/;

  // Module-level badge cache so sidebar badge stays live across route switches & async overview updates
  var badgeCache = {
    hasMaster: false,
    masterRevision: 1,
    unresolvedConflicts: 0
  };
  var activeApi = null;

  /* ==========================================================================
     Pure Helpers: Escaping, Formatting, SHA-256, Base64, USTAR .tar.gz Builder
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

  function deepClone(val) {
    if (val === undefined) return undefined;
    return JSON.parse(JSON.stringify(val));
  }

  function formatBytes(bytes) {
    var n = Number(bytes) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function formatRelTime(iso) {
    if (!iso) return '暂无记录';
    if (global.MCPRelay && global.MCPRelay.ui && typeof global.MCPRelay.ui.formatRelativeTime === 'function') {
      return global.MCPRelay.ui.formatRelativeTime(iso);
    }
    var ts = Date.parse(iso);
    if (isNaN(ts)) return String(iso);
    var sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (sec < 30) return '刚刚';
    if (sec < 3600) return Math.floor(sec / 60) + ' 分钟前';
    if (sec < 86400) return Math.floor(sec / 3600) + ' 小时前';
    return Math.floor(sec / 86400) + ' 天前';
  }

  function formatFullTime(iso) {
    if (!iso) return '—';
    var ts = Date.parse(iso);
    if (isNaN(ts)) return String(iso);
    try {
      return new Date(ts).toLocaleString('zh-CN', { hour12: false });
    } catch (_) {
      return new Date(ts).toISOString();
    }
  }

  function normPath(rawPath) {
    return String(rawPath || '')
      .trim()
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
      .replace(/\/+/g, '/');
  }

  function isSafeRelPath(relPath) {
    var p = normPath(relPath);
    if (!p) return false;
    var segs = p.split('/');
    for (var i = 0; i < segs.length; i++) {
      if (!segs[i] || segs[i] === '.' || segs[i] === '..') return false;
    }
    return true;
  }

  function utf8ToBytes(str) {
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

  function bytesToBase64(uint8) {
    var bytes = uint8 instanceof Uint8Array ? uint8 : new Uint8Array(uint8 || []);
    var chunk = 0x8000;
    var parts = [];
    for (var i = 0; i < bytes.length; i += chunk) {
      parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunk)));
    }
    return global.btoa(parts.join(''));
  }

  function base64ToBytes(b64) {
    try {
      var clean = String(b64 || '').replace(/\s+/g, '');
      var bin = global.atob(clean);
      var out = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) {
        out[i] = bin.charCodeAt(i) & 0xff;
      }
      return out;
    } catch (_) {
      return new Uint8Array(0);
    }
  }

  function sha256Bytes(inputBytes) {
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

  var HEX64_HASH_RE = /^[0-9a-f]{64}$/i;

  function markRecordNormalized(rec) {
    if (!rec || typeof rec !== 'object') return rec;
    try {
      Object.defineProperty(rec, '_norm', {
        value: true,
        enumerable: false,
        configurable: true,
        writable: true
      });
    } catch (_) {
      rec._norm = true;
    }
    return rec;
  }

  function estimateBase64ByteLength(b64) {
    var s = String(b64 || '');
    var len = s.length;
    if (!len) return 0;
    var validChars = 0;
    var pad = 0;
    for (var i = 0; i < len; i++) {
      var ch = s.charCodeAt(i);
      if (ch <= 32) continue;
      validChars++;
      if (ch === 61) pad++;
    }
    if (!validChars) return 0;
    return Math.max(0, Math.floor((validChars * 3) / 4) - Math.min(2, pad));
  }

  function computeFastUtf8ByteLength(text) {
    var s = String(text == null ? '' : text);
    if (!s.length) return 0;
    if (typeof global.Blob === 'function') {
      return new global.Blob([s]).size;
    }
    return utf8ToBytes(s).length;
  }

  function sha256BytesAsync(inputBytes) {
    var bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes || []);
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
          return sha256Bytes(bytes);
        });
      } catch (_) {}
    }
    return Promise.resolve(sha256Bytes(bytes));
  }

  function yieldToBrowserLoop() {
    return new Promise(function (resolve) {
      global.setTimeout(resolve, 0);
    });
  }

  function normalizeFileRecord(raw) {
    if (!raw) return null;
    if (raw._norm === true) return raw;
    var p = normPath(raw.path || raw.name || '');
    if (!isSafeRelPath(p)) return null;
    var enc = raw.encoding === 'base64' ? 'base64' : 'utf8';
    var content = String(raw.content == null ? '' : raw.content);

    // Fast O(1) trust path when Deployer or Server already computed sizeBytes & 64-hex sha256
    if (
      typeof raw.sizeBytes === 'number' &&
      raw.sizeBytes >= 0 &&
      typeof raw.sha256 === 'string' &&
      raw.sha256.length === 64
    ) {
      return markRecordNormalized({
        path: p,
        content: content,
        encoding: enc,
        sizeBytes: raw.sizeBytes,
        sha256: raw.sha256
      });
    }

    var sizeBytes;
    if (typeof raw.sizeBytes === 'number' && raw.sizeBytes >= 0) {
      sizeBytes = raw.sizeBytes;
    } else if (typeof raw.size === 'number' && raw.size >= 0) {
      sizeBytes = raw.size;
    } else if (enc === 'base64') {
      sizeBytes = estimateBase64ByteLength(content);
    } else {
      sizeBytes = computeFastUtf8ByteLength(content);
    }

    var sha = (typeof raw.sha256 === 'string' && raw.sha256.length === 64)
      ? raw.sha256
      : String(raw.sha256 || raw.hash || '');

    return markRecordNormalized({
      path: p,
      content: content,
      encoding: enc,
      sizeBytes: sizeBytes,
      sha256: sha
    });
  }

  function ensureFilesHashedAsync(files, onProgress) {
    var list = (Array.isArray(files) ? files : []).map(normalizeFileRecord).filter(Boolean);
    var missingIdx = [];
    for (var i = 0; i < list.length; i++) {
      var f = list[i];
      if (!(typeof f.sha256 === 'string' && f.sha256.length === 64 && HEX64_HASH_RE.test(f.sha256))) {
        missingIdx.push(i);
      }
    }
    if (missingIdx.length === 0) {
      return Promise.resolve(list);
    }

    var totalToHash = missingIdx.length;
    var BATCH_SIZE = 50;

    function processBatch(offset) {
      if (offset >= totalToHash) return Promise.resolve(list);
      var slice = missingIdx.slice(offset, offset + BATCH_SIZE);
      return Promise.all(slice.map(function (idx) {
        var rec = list[idx];
        var rawBytes = rec.encoding === 'base64' ? base64ToBytes(rec.content) : utf8ToBytes(rec.content);
        rec.sizeBytes = rawBytes.length;
        return sha256BytesAsync(rawBytes).then(function (hex) {
          rec.sha256 = hex;
          markRecordNormalized(rec);
        });
      })).then(function () {
        var doneCount = Math.min(totalToHash, offset + slice.length);
        if (typeof onProgress === 'function') {
          try {
            onProgress({
              phase: 'hashing',
              done: doneCount,
              total: totalToHash,
              percent: Math.min(8, Math.max(1, Math.round((doneCount / totalToHash) * 8))),
              detail: '正在解析文件 ' + doneCount + ' / ' + totalToHash + '...'
            });
          } catch (_) {}
        }
        if (offset + BATCH_SIZE < totalToHash) {
          return yieldToBrowserLoop().then(function () {
            return processBatch(offset + BATCH_SIZE);
          });
        }
        return list;
      });
    }

    return processBatch(0);
  }

  function createUtf8FileRecord(path, textContent) {
    var p = normPath(path);
    var text = String(textContent == null ? '' : textContent);
    var bytes = utf8ToBytes(text);
    return markRecordNormalized({
      path: p,
      content: text,
      encoding: 'utf8',
      sizeBytes: bytes.length,
      sha256: sha256Bytes(bytes)
    });
  }

  function parseMagpieSkillFrontmatter(mdText) {
    var text = String(mdText || '');
    var meta = { name: '', description: '', version: '1.0.0', tags: [] };
    var m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (m) {
      m[1].split(/\r?\n/).forEach(function (line) {
        var kv = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
        if (!kv) return;
        var k = kv[1].toLowerCase();
        var v = kv[2].trim().replace(/^["']|["']$/g, '');
        if (k === 'name' && v) meta.name = v;
        else if (k === 'description' && v) meta.description = v;
        else if (k === 'version' && v) meta.version = v;
        else if (k === 'tags' && v) {
          meta.tags = v.replace(/^\[|\]$/g, '').split(',').map(function (t) {
            return t.trim().replace(/^["']|["']$/g, '');
          }).filter(Boolean);
        }
      });
    }
    if (!meta.description) {
      var body = text.replace(/^---[\s\S]*?---\r?\n?/, '').trim();
      var firstPara = body.split(/\r?\n/).find(function (l) {
        var t = l.trim();
        return t && t.charAt(0) !== '#' && t.indexOf('```') !== 0;
      });
      if (firstPara) meta.description = firstPara.trim().slice(0, 140);
    }
    return meta;
  }

  function extractSkillPayloadsFromMagpieFiles(rawFiles, sourceLabel) {
    var groups = {};
    var order = [];
    (Array.isArray(rawFiles) ? rawFiles : []).forEach(function (rawF) {
      var f = normalizeFileRecord(rawF);
      if (!f || f.encoding !== 'utf8') return;
      var match = f.path.match(/^(?:library\/)?skills\/([^/]+)\/(.+)$/i);
      if (!match) return;
      var folderSlug = match[1];
      var innerPath = normPath(match[2]);
      if (!folderSlug || !isSafeRelPath(innerPath)) return;
      if (!groups[folderSlug]) {
        groups[folderSlug] = [];
        order.push(folderSlug);
      }
      groups[folderSlug].push({
        path: innerPath,
        content: f.content,
        encoding: 'utf8'
      });
    });

    return order.map(function (folderSlug) {
      var sFiles = groups[folderSlug];
      var mdFile = sFiles.find(function (sf) { return sf.path.toLowerCase() === 'skill.md'; });
      var meta = mdFile ? parseMagpieSkillFrontmatter(mdFile.content) : { name: '', description: '', version: '1.0.0', tags: [] };
      var tags = Array.isArray(meta.tags) ? meta.tags.slice() : [];
      if (tags.indexOf('magpie') < 0) tags.unshift('magpie');
      return {
        slug: folderSlug,
        name: meta.name || folderSlug,
        version: meta.version || '1.0.0',
        description: meta.description || ('从 Magpie (' + (sourceLabel || 'library/skills') + ') 提取的 Skill 技能包'),
        tags: tags,
        files: sFiles
      };
    });
  }

  function tryParseJson(text) {
    if (typeof text !== 'string') return { ok: false, value: null, error: '非文本内容' };
    try {
      return { ok: true, value: JSON.parse(text), error: null };
    } catch (err) {
      return { ok: false, value: null, error: err && err.message ? err.message : 'JSON 解析失败' };
    }
  }

  function canonicalStringify(val) {
    if (val === null || val === undefined) return JSON.stringify(val);
    if (typeof val !== 'object') return JSON.stringify(val);
    if (Array.isArray(val)) {
      return '[' + val.map(canonicalStringify).join(',') + ']';
    }
    var keys = Object.keys(val).sort();
    return '{' + keys.map(function (k) {
      return JSON.stringify(k) + ':' + canonicalStringify(val[k]);
    }).join(',') + '}';
  }

  function isSecretField(key, val) {
    var k = String(key || '');
    if (SECRET_FIELD_RE.test(k)) return true;
    if (typeof val === 'string' && SECRET_VALUE_PREFIX_RE.test(val.trim())) return true;
    return false;
  }

  function maskSecretString(raw) {
    var s = String(raw == null ? '' : raw);
    if (!s) return '（未设置）';
    if (/^\$\{VAULT\.[A-Z0-9_]+\}$/.test(s.trim())) return s.trim();
    if (s.length <= 8) return '••••••••';
    var prefix = s.slice(0, Math.min(5, Math.floor(s.length / 4)));
    var suffix = s.slice(-4);
    return prefix + '••••••••' + suffix;
  }

  function redactJsonForDisplay(val, reveal) {
    if (reveal) return val;
    if (val === null || val === undefined || typeof val !== 'object') {
      if (typeof val === 'string' && SECRET_VALUE_PREFIX_RE.test(val.trim())) {
        return maskSecretString(val);
      }
      return val;
    }
    if (Array.isArray(val)) {
      return val.map(function (item) { return redactJsonForDisplay(item, false); });
    }
    var out = {};
    Object.keys(val).forEach(function (k) {
      var v = val[k];
      if (isSecretField(k, v) && typeof v === 'string') {
        out[k] = maskSecretString(v);
      } else if (v && typeof v === 'object') {
        out[k] = redactJsonForDisplay(v, false);
      } else {
        out[k] = v;
      }
    });
    return out;
  }

  function formatCompactValue(val, keyName, reveal) {
    if (val === undefined) return '（不存在）';
    if (val === null) return 'null';
    if (typeof val === 'string') {
      if (!reveal && isSecretField(keyName, val)) {
        return JSON.stringify(maskSecretString(val));
      }
      return JSON.stringify(val);
    }
    if (typeof val !== 'object') return String(val);
    return JSON.stringify(redactJsonForDisplay(val, reveal), null, 2);
  }

  function categorizeMagpieFile(relPath) {
    var p = normPath(relPath);
    var lower = p.toLowerCase();
    if (
      lower === 'providers.json' ||
      lower === 'library.json' ||
      lower === 'plugins.json' ||
      lower === 'applied.json' ||
      lower === 'settings.json' ||
      lower === 'wsl.json'
    ) {
      return { id: 'core', label: '核心配置', tone: 'cyan', icon: 'code' };
    }
    if (lower.indexOf('library/skills/') === 0 || lower.indexOf('skills/') === 0 || lower.endsWith('skill.md') || lower.endsWith('claude.md') || lower.endsWith('agents.md')) {
      return { id: 'skills', label: 'Skills / 规则', tone: 'violet', icon: 'layers' };
    }
    if (lower.endsWith('.magpie') || lower.endsWith('.enc') || lower.endsWith('.sealed')) {
      return { id: 'sealed', label: '加密归档', tone: 'emerald', icon: 'shield_lock' };
    }
    return { id: 'custom', label: '自定义备份', tone: 'amber', icon: 'description' };
  }

  function summarizeMagpieFiles(files, fallbackMeta) {
    var fb = fallbackMeta && typeof fallbackMeta === 'object' ? fallbackMeta : {};
    var sub = (fb.summary && typeof fb.summary === 'object') ? fb.summary : ((fb.counts && typeof fb.counts === 'object') ? fb.counts : fb);
    if (!Array.isArray(files) || files.length === 0) {
      return {
        fileCount: Number(fb.fileCount != null ? fb.fileCount : (fb.filesCount != null ? fb.filesCount : 0)) || 0,
        totalBytes: Number(fb.totalBytes != null ? fb.totalBytes : (fb.sizeBytes != null ? fb.sizeBytes : 0)) || 0,
        providersCount: Number(sub.providersCount != null ? sub.providersCount : (sub.providers || 0)) || 0,
        groupsCount: Number(sub.groupsCount != null ? sub.groupsCount : (sub.groups || 0)) || 0,
        mcpCount: Number(sub.mcpCount != null ? sub.mcpCount : (sub.mcpsCount != null ? sub.mcpsCount : (sub.mcps || 0))) || 0,
        skillsCount: Number(sub.skillsCount != null ? sub.skillsCount : (sub.skills || 0)) || 0,
        pluginsCount: Number(sub.pluginsCount != null ? sub.pluginsCount : (sub.plugins || 0)) || 0,
        customFilesCount: Number(sub.customFilesCount != null ? sub.customFilesCount : (sub.customFiles || 0)) || 0
      };
    }

    var providersCount = 0;
    var groupsCount = 0;
    var mcpCount = 0;
    var skillNames = {};
    var pluginsCount = 0;
    var customFilesCount = 0;
    var totalBytes = 0;

    files.forEach(function (rawF) {
      var f = normalizeFileRecord(rawF);
      if (!f) return;
      totalBytes += f.sizeBytes;
      var lower = f.path.toLowerCase();
      if (lower === 'providers.json' && f.encoding === 'utf8') {
        var pj = tryParseJson(f.content);
        if (pj.ok && pj.value) {
          if (Array.isArray(pj.value)) {
            providersCount = pj.value.length;
          } else if (typeof pj.value === 'object') {
            if (Array.isArray(pj.value.providers)) providersCount = pj.value.providers.length;
            if (Array.isArray(pj.value.groups)) groupsCount = pj.value.groups.length;
          }
        }
      } else if (lower === 'library.json' && f.encoding === 'utf8') {
        var lj = tryParseJson(f.content);
        if (lj.ok && lj.value && typeof lj.value === 'object') {
          var mcpSrc = lj.value.mcp !== undefined ? lj.value.mcp : (lj.value.mcps !== undefined ? lj.value.mcps : lj.value.mcpServers);
          if (Array.isArray(mcpSrc)) mcpCount = mcpSrc.length;
          else if (mcpSrc && typeof mcpSrc === 'object') mcpCount = Object.keys(mcpSrc).length;

          var skSrc = lj.value.skills !== undefined ? lj.value.skills : lj.value.prompts;
          if (Array.isArray(skSrc)) {
            skSrc.forEach(function (sk, idx) {
              var skKey = (sk && (sk.name || sk.slug || sk.id || sk.title)) || ('sk_' + idx);
              skillNames[String(skKey)] = 1;
            });
          } else if (skSrc && typeof skSrc === 'object') {
            Object.keys(skSrc).forEach(function (k) { skillNames[k] = 1; });
          }
        }
      } else if (lower === 'plugins.json' && f.encoding === 'utf8') {
        var plj = tryParseJson(f.content);
        if (plj.ok && plj.value) {
          if (Array.isArray(plj.value)) pluginsCount = plj.value.length;
          else if (Array.isArray(plj.value.plugins)) pluginsCount = plj.value.plugins.length;
          else if (Array.isArray(plj.value.installed)) pluginsCount = plj.value.installed.length;
        }
      } else if (lower === 'applied.json' || lower === 'settings.json' || lower === 'wsl.json') {
        // Core Magpie files
      } else {
        var skillDirMatch = f.path.match(/^(?:library\/)?skills\/([^/]+)\//i);
        if (skillDirMatch) {
          skillNames[skillDirMatch[1]] = 1;
        } else {
          customFilesCount++;
        }
      }
    });

    return {
      fileCount: files.length,
      totalBytes: totalBytes,
      providersCount: providersCount,
      groupsCount: groupsCount,
      mcpCount: mcpCount,
      skillsCount: Object.keys(skillNames).length,
      pluginsCount: pluginsCount,
      customFilesCount: customFilesCount
    };
  }

  function sanitizeDeviceTag(deviceName) {
    var clean = String(deviceName || 'device-B')
      .trim()
      .replace(/[^a-zA-Z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32);
    return clean || 'device-B';
  }

  function buildSideBySideCopyPath(relPath, deviceB, existingPathsMap) {
    var p = normPath(relPath);
    var tag = sanitizeDeviceTag(deviceB);
    var slashIdx = p.lastIndexOf('/');
    var dir = slashIdx >= 0 ? p.slice(0, slashIdx + 1) : '';
    var base = slashIdx >= 0 ? p.slice(slashIdx + 1) : p;

    var stem = base;
    var ext = '';
    if (/\.tar\.gz$/i.test(base)) {
      stem = base.slice(0, -7);
      ext = base.slice(-7);
    } else if (base.indexOf('.') > 0) {
      var dotIdx = base.lastIndexOf('.');
      stem = base.slice(0, dotIdx);
      ext = base.slice(dotIdx);
    }

    var candidate = dir + stem + '.from-' + tag + ext;
    if (existingPathsMap && existingPathsMap[candidate]) {
      var seq = 2;
      while (existingPathsMap[dir + stem + '.from-' + tag + '-' + seq + ext]) {
        seq++;
      }
      candidate = dir + stem + '.from-' + tag + '-' + seq + ext;
    }
    return candidate;
  }

  function buildUstarTarBytes(files) {
    var blocks = [];
    var totalLen = 0;

    function writeAscii(buf, offset, maxLen, str) {
      var bytes = utf8ToBytes(str);
      var lim = Math.min(maxLen, bytes.length);
      for (var i = 0; i < lim; i++) buf[offset + i] = bytes[i];
    }

    function writeOctal(buf, offset, width, num) {
      var oct = Math.max(0, Math.floor(Number(num) || 0)).toString(8);
      var padded = oct.padStart(width - 1, '0').slice(-(width - 1));
      for (var i = 0; i < padded.length; i++) {
        buf[offset + i] = padded.charCodeAt(i);
      }
      buf[offset + width - 1] = 0;
    }

    var mtimeSec = Math.floor(Date.now() / 1000);

    (Array.isArray(files) ? files : []).forEach(function (rawF) {
      var f = normalizeFileRecord(rawF);
      if (!f) return;
      var data = f.encoding === 'base64' ? base64ToBytes(f.content) : utf8ToBytes(f.content);
      var header = new Uint8Array(512);

      var namePart = f.path;
      var prefixPart = '';
      if (utf8ToBytes(namePart).length > 100) {
        var slash = namePart.lastIndexOf('/');
        if (slash > 0) {
          prefixPart = namePart.slice(0, slash);
          namePart = namePart.slice(slash + 1);
        }
      }

      writeAscii(header, 0, 100, namePart);
      writeOctal(header, 100, 8, 0x1a4); // 0644
      writeOctal(header, 108, 8, 0);
      writeOctal(header, 116, 8, 0);
      writeOctal(header, 124, 12, data.length);
      writeOctal(header, 136, 12, mtimeSec);
      for (var c = 148; c < 156; c++) header[c] = 0x20; // spaces for checksum calculation
      header[156] = 0x30; // '0' regular file
      writeAscii(header, 257, 6, 'ustar\0');
      writeAscii(header, 263, 2, '00');
      writeAscii(header, 265, 32, 'magpie');
      writeAscii(header, 297, 32, 'magpie');
      if (prefixPart) {
        writeAscii(header, 345, 155, prefixPart);
      }

      var sum = 0;
      for (var b = 0; b < 512; b++) sum += header[b];
      var chkOct = sum.toString(8).padStart(6, '0');
      for (var k = 0; k < 6; k++) header[148 + k] = chkOct.charCodeAt(k);
      header[154] = 0;
      header[155] = 0x20;

      blocks.push(header);
      totalLen += 512;

      if (data.length > 0) {
        var paddedDataLen = (data.length + 511) & ~511;
        var dataBlock = new Uint8Array(paddedDataLen);
        dataBlock.set(data, 0);
        blocks.push(dataBlock);
        totalLen += paddedDataLen;
      }
    });

    var eof = new Uint8Array(1024);
    blocks.push(eof);
    totalLen += 1024;

    var out = new Uint8Array(totalLen);
    var pos = 0;
    for (var i = 0; i < blocks.length; i++) {
      out.set(blocks[i], pos);
      pos += blocks[i].length;
    }
    return out;
  }

  function buildTarGzBlob(files) {
    var tarBytes = buildUstarTarBytes(files);
    if (typeof CompressionStream === 'function' && typeof Response === 'function') {
      try {
        var cs = new CompressionStream('gzip');
        var writer = cs.writable.getWriter();
        writer.write(tarBytes);
        writer.close();
        return new Response(cs.readable).blob().then(function (gzBlob) {
          return { blob: gzBlob, ext: '.tar.gz' };
        }).catch(function () {
          return { blob: new Blob([tarBytes], { type: 'application/x-tar' }), ext: '.tar' };
        });
      } catch (_) {}
    }
    return Promise.resolve({
      blob: new Blob([tarBytes], { type: 'application/x-tar' }),
      ext: '.tar'
    });
  }

  function triggerBlobDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    global.setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 2000);
  }

  function computeLineDiff(textA, textB) {
    var linesA = String(textA == null ? '' : textA).replace(/\r\n/g, '\n').split('\n');
    var linesB = String(textB == null ? '' : textB).replace(/\r\n/g, '\n').split('\n');
    var maxScan = 180;
    var truncated = linesA.length > maxScan || linesB.length > maxScan;
    var a = linesA.slice(0, maxScan);
    var b = linesB.slice(0, maxScan);

    var n = a.length;
    var m = b.length;
    var dp = [];
    for (var i = 0; i <= n; i++) {
      dp[i] = new Int32Array(m + 1);
    }
    for (var r = n - 1; r >= 0; r--) {
      for (var col = m - 1; col >= 0; col--) {
        if (a[r] === b[col]) dp[r][col] = dp[r + 1][col + 1] + 1;
        else dp[r][col] = Math.max(dp[r + 1][col], dp[r][col + 1]);
      }
    }

    var ops = [];
    var ia = 0;
    var ib = 0;
    while (ia < n && ib < m) {
      if (a[ia] === b[ib]) {
        ops.push({ type: 'same', line: a[ia] });
        ia++;
        ib++;
      } else if (dp[ia + 1][ib] >= dp[ia][ib + 1]) {
        ops.push({ type: 'del', line: a[ia] });
        ia++;
      } else {
        ops.push({ type: 'add', line: b[ib] });
        ib++;
      }
    }
    while (ia < n) {
      ops.push({ type: 'del', line: a[ia++] });
    }
    while (ib < m) {
      ops.push({ type: 'add', line: b[ib++] });
    }

    // Condense long unchanged runs to 2 lines of context
    var compact = [];
    for (var k = 0; k < ops.length; k++) {
      if (ops[k].type !== 'same') {
        compact.push(ops[k]);
      } else {
        var nearChange =
          (k > 0 && ops[k - 1].type !== 'same') ||
          (k > 1 && ops[k - 2].type !== 'same') ||
          (k + 1 < ops.length && ops[k + 1].type !== 'same') ||
          (k + 2 < ops.length && ops[k + 2].type !== 'same');
        if (nearChange) {
          compact.push(ops[k]);
        } else if (compact.length === 0 || compact[compact.length - 1].type !== 'skip') {
          compact.push({ type: 'skip', line: '··· 省略未变更行 ···' });
        }
      }
    }

    if (compact.length > MAX_DIFF_PREVIEW_LINES) {
      compact = compact.slice(0, MAX_DIFF_PREVIEW_LINES);
      truncated = true;
    }
    return { rows: compact, truncated: truncated };
  }

  /* ==========================================================================
     Built-in Offline / Standalone Fallback Sandbox (when adapter methods absent)
     ========================================================================== */

  var fallbackSandbox = null;

  function ensureFallbackSandbox() {
    if (fallbackSandbox) return fallbackSandbox;
    var now = Date.now();
    var isoMaster = new Date(now - 38 * 60 * 1000).toISOString();
    var isoSnapB = new Date(now - 9 * 60 * 1000).toISOString();
    var isoSnapA = new Date(now - 3 * 3600 * 1000).toISOString();

    var masterFiles = [
      createUtf8FileRecord('providers.json', JSON.stringify({
        providers: [
          {
            id: 'deepseek-cn',
            name: 'DeepSeek Official',
            preset: 'deepseek',
            baseUrl: 'https://api.deepseek.com/v1',
            key: 'sk-ds-workstation-key-8921a4f',
            models: ['deepseek-chat', 'deepseek-reasoner'],
            timeoutSec: 60
          },
          {
            id: 'anthropic-main',
            name: 'Claude Direct',
            preset: 'anthropic',
            baseUrl: 'https://api.anthropic.com',
            key: 'sk-ant-master-prod-7710c2b',
            models: ['claude-sonnet-4-5']
          }
        ],
        groups: [
          {
            id: 'coding-default',
            name: '日常编码主力路由',
            routing: 'failover',
            members: ['anthropic-main', 'deepseek-cn']
          }
        ]
      }, null, 2) + '\n'),
      createUtf8FileRecord('library.json', JSON.stringify({
        instructions: '# Magpie Global Instructions\n- Prefer structured MCP tools over ad-hoc shell scraping.\n- Keep commits atomic.',
        mcp: [
          { name: 'filesystem-workspace', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '/workspace'] },
          { name: 'github-ops', transport: 'http', url: 'http://127.0.0.1:8443/mcp/github', headers: { Authorization: 'Bearer mcpr_live_demo991a' } }
        ],
        skills: [
          { name: 'code-review-pro', version: '1.4.2', enabled: true },
          { name: 'systematic-debugging', version: '1.1.0', enabled: true }
        ],
        applied: {
          'claude': { profile: 'coding-default', syncedAt: isoMaster },
          't3code': { profile: 'coding-default', syncedAt: isoMaster }
        }
      }, null, 2) + '\n'),
      createUtf8FileRecord('plugins.json', JSON.stringify({
        plugins: [
          { spec: '@magpie/plugin-cost-guard', enabled: true, budgetUsdDaily: 15 },
          { spec: '@magpie/plugin-mcp-health', enabled: true }
        ]
      }, null, 2) + '\n'),
      createUtf8FileRecord('applied.json', JSON.stringify({
        claude: { at: isoSnapA, fields: ['providers', 'mcp', 'skills'] },
        codex: { at: isoMaster, fields: ['providers', 'instructions'] }
      }, null, 2) + '\n'),
      createUtf8FileRecord('settings.json', JSON.stringify({
        theme: 'system',
        autoBackupBeforeApply: true,
        proxyUrl: 'http://127.0.0.1:7890',
        lanKey: 'lan_win11_host_secret_aa01',
        lanKeyId: 'win11-01',
        'install-id': 'inst-win11-90817263'
      }, null, 2) + '\n'),
      createUtf8FileRecord('custom-backups/workstation-notes.md', '# Workstation Magpie Notes\n- Main desktop environment synced via MCP Relay.\n')
    ];

    var rockyFiles = [
      createUtf8FileRecord('providers.json', JSON.stringify({
        providers: [
          {
            id: 'deepseek-cn',
            name: 'DeepSeek Official',
            preset: 'deepseek',
            baseUrl: 'https://api.deepseek.com/v1',
            key: 'sk-ds-rocky-temp-key-1102e9d',
            models: ['deepseek-chat', 'deepseek-reasoner', 'deepseek-v3-0324'],
            timeoutSec: 120
          },
          {
            id: 'ollama-eda-lan',
            name: 'EDA Intranet QwenCoder',
            preset: 'openai-compatible',
            baseUrl: 'http://10.10.8.20:11434/v1',
            key: '',
            models: ['qwen2.5-coder:32b']
          }
        ],
        groups: [
          {
            id: 'coding-default',
            name: '日常编码主力路由',
            routing: 'latency-weighted',
            members: ['deepseek-cn', 'ollama-eda-lan']
          },
          {
            id: 'eda-asic-local',
            name: '内网芯片验证免外网路由',
            routing: 'strict',
            members: ['ollama-eda-lan']
          }
        ]
      }, null, 2) + '\n'),
      createUtf8FileRecord('library.json', JSON.stringify({
        instructions: '# Magpie Global Instructions\n- Prefer structured MCP tools over ad-hoc shell scraping.\n- Keep commits atomic.',
        mcp: [
          { name: 'github-ops', transport: 'http', url: 'http://127.0.0.1:8443/mcp/github', headers: { Authorization: 'Bearer mcpr_live_demo991a' } },
          { name: 'eda-verilator-rag', transport: 'http', url: 'http://10.10.8.20:8443/mcp/eda-rag', headers: { Authorization: 'Bearer mcpr_eda_3381' } }
        ],
        skills: [
          { name: 'code-review-pro', version: '1.4.2', enabled: true },
          { name: 'rtl-timing-audit', version: '2.0.1', enabled: true }
        ],
        applied: {
          'claude@wsl:Rocky-EDA': { profile: 'eda-asic-local', syncedAt: isoSnapB },
          'codex@wsl:Rocky-EDA': { profile: 'coding-default', syncedAt: isoSnapB }
        }
      }, null, 2) + '\n'),
      createUtf8FileRecord('plugins.json', JSON.stringify({
        plugins: [
          { spec: '@magpie/plugin-cost-guard', enabled: true, budgetUsdDaily: 30 },
          { spec: '@magpie/plugin-wsl-bridge', enabled: true }
        ]
      }, null, 2) + '\n'),
      createUtf8FileRecord('applied.json', JSON.stringify({
        claude: { at: isoSnapB, fields: ['providers', 'mcp', 'skills', 'plugins'] },
        'claude@wsl:Rocky-EDA': { at: isoSnapB, fields: ['providers', 'mcp', 'skills'] }
      }, null, 2) + '\n'),
      createUtf8FileRecord('settings.json', JSON.stringify({
        theme: 'dark',
        autoBackupBeforeApply: true,
        proxyUrl: 'http://10.10.8.1:7890',
        telemetryOptOut: true,
        lanKey: 'lan_rocky_eda_secret_ff99',
        lanKeyId: 'rocky-eda-02',
        'install-id': 'inst-rocky-44556677'
      }, null, 2) + '\n'),
      createUtf8FileRecord('custom-backups/eda-env.sh', '#!/usr/bin/env bash\nexport VERILATOR_ROOT=/opt/eda/verilator\nexport LM_LICENSE_FILE=27000@lic-srv.internal\n'),
      createUtf8FileRecord('custom-backups/workstation-notes.md', '# Rocky-EDA Magpie Notes\n- Added internal Ollama Qwen2.5-Coder & RTL timing skill.\n')
    ];

    fallbackSandbox = {
      master: {
        id: 'master',
        revision: 2,
        label: 'Win11 主力工作站基线主库',
        deviceName: 'Win11-Workstation',
        updatedAt: isoMaster,
        files: masterFiles,
        summary: summarizeMagpieFiles(masterFiles)
      },
      snapshots: [
        {
          id: 'snap-rocky-eda-02',
          deviceName: 'Rocky-EDA-Node',
          label: 'WSL Rocky Linux 芯片验证环境快照',
          kind: 'device',
          createdAt: isoSnapB,
          files: rockyFiles,
          summary: summarizeMagpieFiles(rockyFiles)
        },
        {
          id: 'snap-win11-01',
          deviceName: 'Win11-Workstation',
          label: 'Win11 台式机日常开发快照',
          kind: 'device',
          createdAt: isoSnapA,
          files: deepClone(masterFiles),
          summary: summarizeMagpieFiles(masterFiles)
        }
      ],
      webdavFiles: [
        { path: 'magpie-vault.sealed', sizeBytes: 18432, sha256: '9f3c2a1b8e7d6c5b4a3f2e1d', updatedAt: isoSnapB },
        { path: 'providers.magpie', sizeBytes: 6240, sha256: '4b7e1c9d0a2f8e3b5c6d7a8f', updatedAt: isoSnapB },
        { path: 'library.magpie', sizeBytes: 12980, sha256: '7c2d9e4f1a8b3c6d5e0f9a2b', updatedAt: isoMaster }
      ],
      webdavHistory: [
        {
          id: 'wdh-20261219-02',
          path: 'providers.magpie',
          sizeBytes: 5890,
          sha256: '2a1b3c4d5e6f7a8b9c0d1e2f',
          createdAt: isoMaster,
          reason: 'PUT 自动防覆盖备份'
        },
        {
          id: 'wdh-20261219-01',
          path: 'magpie-vault.sealed',
          sizeBytes: 17910,
          sha256: '8e7d6c5b4a3f2e1d9f0a1b2c',
          createdAt: isoSnapA,
          reason: 'PUT 自动防覆盖备份'
        }
      ]
    };
    return fallbackSandbox;
  }

  /* ==========================================================================
     Adapter Normalization & Authenticated Download Helpers
     ========================================================================== */

  function resolveTargetServer(ctx, preferredId) {
    var st = ctx && ctx.store;
    if (!st) return null;
    if (preferredId && typeof st.getServerById === 'function') {
      var picked = st.getServerById(preferredId);
      if (picked) return picked;
    }
    if (typeof st.getActiveServer === 'function') {
      var act = st.getActiveServer();
      if (act) return act;
    }
    var state = st.getState();
    return (state && Array.isArray(state.servers) && state.servers[0]) || null;
  }

  function computeWebdavBaseUrl(ctx, server) {
    if (ctx && ctx.adapter && typeof ctx.adapter.getServerGatewayBaseUrl === 'function') {
      var gw = ctx.adapter.getServerGatewayBaseUrl(server);
      if (gw) return gw.replace(/\/+$/, '') + '/webdav/';
    }
    if (global.location && /^https?:$/i.test(global.location.protocol)) {
      return global.location.origin.replace(/\/+$/, '') + '/webdav/';
    }
    return 'http://127.0.0.1:8443/webdav/';
  }

  function getServerAuthToken(ctx, server) {
    var isSelf = Boolean(server && (server.isSelfHost || server.id === 'srv-self-host'));
    if (isSelf) {
      if (global.MCPRelay && global.MCPRelay.auth && typeof global.MCPRelay.auth.getSessionToken === 'function') {
        var sess = global.MCPRelay.auth.getSessionToken();
        if (sess) return sess;
      }
      if (server && server.token) return server.token;
      if (global.MCPRelay && global.MCPRelay.gatewayInfo && global.MCPRelay.gatewayInfo.gatewayToken) {
        return String(global.MCPRelay.gatewayInfo.gatewayToken);
      }
      return '';
    }
    return (server && server.token) ? String(server.token) : '';
  }

  function normalizeSnapshotObj(raw, fallbackId) {
    if (!raw || typeof raw !== 'object') return null;
    var files = Array.isArray(raw.files)
      ? raw.files.map(normalizeFileRecord).filter(Boolean)
      : null;
    var summary = summarizeMagpieFiles(files, raw);
    if (!summary.fileCount && Array.isArray(raw.filesMeta)) {
      summary.fileCount = raw.filesMeta.length;
    }
    var devName = String(raw.deviceName || raw.sourceDevice || raw.device || (raw.id === 'master' ? 'Cloud-Master' : 'Unknown-Device'));
    var distinctLabel = (raw.label && String(raw.label) !== devName) ? String(raw.label) : '';
    var finalLabel = distinctLabel || String(raw.note || raw.message || raw.label || (raw.id === 'master' ? '云端合并主库' : '设备配置快照'));
    return {
      id: String(raw.id || raw.snapshotId || fallbackId || 'snap'),
      revision: Number(raw.revision || raw.version || 1) || 1,
      deviceName: devName,
      label: finalLabel,
      kind: raw.kind || (raw.isMerge || (Array.isArray(raw.baseSnapshotIds) && raw.baseSnapshotIds.length > 0) ? 'merge' : 'device'),
      baseSnapshotIds: Array.isArray(raw.baseSnapshotIds) ? raw.baseSnapshotIds.slice() : [],
      createdAt: raw.createdAt || raw.pushedAt || raw.updatedAt || raw.ts || null,
      updatedAt: raw.updatedAt || raw.createdAt || raw.ts || null,
      files: files,
      summary: summary
    };
  }

  function apiFetchOverview(ctx, server) {
    if (ctx && ctx.adapter && typeof ctx.adapter.fetchMagpieOverview === 'function') {
      return Promise.resolve(ctx.adapter.fetchMagpieOverview(server)).then(function (res) {
        var d = res || {};
        var master = d.master ? normalizeSnapshotObj(d.master, 'master') : null;
        var snapshots = (Array.isArray(d.snapshots) ? d.snapshots : []).map(function (s, idx) {
          return normalizeSnapshotObj(s, 'snap-' + idx);
        }).filter(Boolean);
        var webdavFiles = (Array.isArray(d.webdavFiles) ? d.webdavFiles : []).map(function (f) {
          return {
            path: normPath(f.path || f.name || 'file'),
            sizeBytes: Number(f.sizeBytes != null ? f.sizeBytes : (f.size || 0)) || 0,
            sha256: String(f.sha256 || f.hash || ''),
            updatedAt: f.updatedAt || f.mtime || f.createdAt || null
          };
        });
        var rawHist = Array.isArray(d.webdavHistory)
          ? d.webdavHistory
          : (d.webdav && Array.isArray(d.webdav.history) ? d.webdav.history : []);
        var webdavHistory = rawHist.map(function (h, idx) {
          return {
            id: String(h.historyId || h.id || ('wdh-' + idx)),
            path: normPath(h.originalPath || h.path || h.targetPath || h.filename || h.fileName || h.name || 'sealed-backup'),
            sizeBytes: Number(h.sizeBytes != null ? h.sizeBytes : (h.size || 0)) || 0,
            sha256: String(h.sha256 || h.hash || ''),
            createdAt: h.backedUpAt || h.createdAt || h.ts || h.mtime || null,
            reason: String(h.reason || (h.deviceName ? ('设备: ' + h.deviceName) : 'PUT 自动防覆盖快照'))
          };
        });
        return {
          ok: d.ok !== false,
          webdavUrl: d.webdavUrl || (d.webdav && d.webdav.endpointUrl) || computeWebdavBaseUrl(ctx, server),
          master: master,
          snapshots: snapshots,
          webdavFiles: webdavFiles,
          webdavHistory: webdavHistory
        };
      });
    }

    var sb = ensureFallbackSandbox();
    return Promise.resolve({
      ok: true,
      webdavUrl: computeWebdavBaseUrl(ctx, server),
      master: sb.master ? normalizeSnapshotObj(deepClone(sb.master), 'master') : null,
      snapshots: sb.snapshots.map(function (s) { return normalizeSnapshotObj(deepClone(s)); }),
      webdavFiles: deepClone(sb.webdavFiles),
      webdavHistory: deepClone(sb.webdavHistory)
    });
  }

  function apiFetchSnapshot(ctx, server, snapshotId) {
    if (ctx && ctx.adapter && typeof ctx.adapter.fetchMagpieSnapshot === 'function') {
      return Promise.resolve(ctx.adapter.fetchMagpieSnapshot(server, snapshotId)).then(function (res) {
        var rawSnap = (res && res.snapshot) ? res.snapshot : res;
        var norm = normalizeSnapshotObj(rawSnap, snapshotId);
        if (!norm) throw new Error('未找到快照: ' + snapshotId);
        if (!Array.isArray(norm.files)) norm.files = [];
        return { ok: true, snapshot: norm };
      });
    }

    var sb = ensureFallbackSandbox();
    if (snapshotId === 'master') {
      if (!sb.master) return Promise.reject(new Error('云端主库尚未初始化'));
      return Promise.resolve({ ok: true, snapshot: normalizeSnapshotObj(deepClone(sb.master), 'master') });
    }
    var hit = sb.snapshots.find(function (s) { return s.id === snapshotId; });
    if (!hit) return Promise.reject(new Error('未找到指定快照: ' + snapshotId));
    return Promise.resolve({ ok: true, snapshot: normalizeSnapshotObj(deepClone(hit), snapshotId) });
  }

  function apiPushSnapshot(ctx, server, payload, onProgress) {
    var rawFiles = Array.isArray(payload && payload.files) ? payload.files : [];
    return ensureFilesHashedAsync(rawFiles, onProgress).then(function (cleanFiles) {
      var lbl = String((payload && payload.label) || '手动上传备份快照').trim();
      var req = {
        deviceName: String((payload && payload.deviceName) || 'Workstation').trim() || 'Workstation',
        label: lbl,
        note: lbl,
        message: lbl,
        promoteToMaster: Boolean(payload && payload.promoteToMaster),
        files: cleanFiles
      };

      if (ctx && ctx.adapter && typeof ctx.adapter.pushMagpieSnapshot === 'function') {
        return Promise.resolve(ctx.adapter.pushMagpieSnapshot(server, req, onProgress)).then(function (res) {
          if (req.promoteToMaster && !(res && res.promotedToMaster) && !(res && res.master) && ctx.adapter && typeof ctx.adapter.commitMagpieMerge === 'function') {
            return Promise.resolve(ctx.adapter.commitMagpieMerge(server, {
              label: lbl,
              message: lbl,
              sourceDevice: req.deviceName,
              sourceDevices: [req.deviceName],
              baseSnapshotIds: (res && res.snapshot && res.snapshot.id) ? [res.snapshot.id] : [],
              files: cleanFiles
            }, onProgress)).then(function (mRes) {
              return Object.assign({}, res, mRes);
            });
          }
          return res;
        });
      }

      var sb = ensureFallbackSandbox();
      var nowIso = new Date().toISOString();
      var newSnap = {
        id: 'snap-' + Date.now().toString(36),
        deviceName: req.deviceName,
        label: req.label,
        kind: 'device',
        createdAt: nowIso,
        files: deepClone(cleanFiles),
        summary: summarizeMagpieFiles(cleanFiles)
      };
      sb.snapshots.unshift(newSnap);
      if (req.promoteToMaster || !sb.master) {
        var nextRev = sb.master ? ((sb.master.revision || 1) + 1) : 1;
        sb.master = {
          id: 'master',
          revision: nextRev,
          deviceName: req.deviceName,
          label: req.label,
          updatedAt: nowIso,
          files: deepClone(cleanFiles),
          summary: summarizeMagpieFiles(cleanFiles)
        };
      }
      if (typeof onProgress === 'function') {
        try { onProgress({ phase: 'done', percent: 100 }); } catch (_) {}
      }
      return { ok: true, snapshot: deepClone(newSnap), master: deepClone(sb.master) };
    });
  }

  function apiCommitMerge(ctx, server, payload, onProgress) {
    var rawFiles = Array.isArray(payload && payload.files) ? payload.files : [];
    return ensureFilesHashedAsync(rawFiles, onProgress).then(function (cleanFiles) {
      var lbl = String((payload && payload.label) || '智能并集合并提交').trim();
      var srcDev = String((payload && payload.sourceDevice) || 'Workbench-Merge').trim();
      var req = {
        label: lbl,
        message: lbl,
        sourceDevice: srcDev,
        sourceDevices: [srcDev],
        baseSnapshotIds: Array.isArray(payload && payload.baseSnapshotIds) ? payload.baseSnapshotIds : [],
        files: cleanFiles
      };

      if (ctx && ctx.adapter && typeof ctx.adapter.commitMagpieMerge === 'function') {
        return Promise.resolve(ctx.adapter.commitMagpieMerge(server, req, onProgress));
      }

      var sb = ensureFallbackSandbox();
      var nowIso = new Date().toISOString();
      var nextRev = sb.master ? ((sb.master.revision || 1) + 1) : 1;
      sb.master = {
        id: 'master',
        revision: nextRev,
        deviceName: req.sourceDevice,
        label: req.label,
        updatedAt: nowIso,
        files: deepClone(cleanFiles),
        summary: summarizeMagpieFiles(cleanFiles)
      };
      var mergeCommit = {
        id: 'merge-v' + nextRev + '-' + Date.now().toString(36).slice(-4),
        revision: nextRev,
        deviceName: req.sourceDevice,
        label: 'v' + nextRev + ' · ' + req.label,
        kind: 'merge',
        baseSnapshotIds: req.baseSnapshotIds,
        createdAt: nowIso,
        files: deepClone(cleanFiles),
        summary: summarizeMagpieFiles(cleanFiles)
      };
      sb.snapshots.unshift(mergeCommit);
      if (typeof onProgress === 'function') {
        try { onProgress({ phase: 'done', percent: 100 }); } catch (_) {}
      }
      return { ok: true, master: deepClone(sb.master), snapshot: deepClone(mergeCommit) };
    });
  }

  function apiDeleteSnapshot(ctx, server, snapshotId) {
    if (ctx && ctx.adapter && typeof ctx.adapter.deleteMagpieSnapshot === 'function') {
      return Promise.resolve(ctx.adapter.deleteMagpieSnapshot(server, snapshotId));
    }
    var sb = ensureFallbackSandbox();
    sb.snapshots = sb.snapshots.filter(function (s) { return s.id !== snapshotId; });
    return Promise.resolve({ ok: true });
  }

  function apiRestoreWebdavHistory(ctx, server, historyId) {
    if (ctx && ctx.adapter && typeof ctx.adapter.restoreMagpieWebdavHistory === 'function') {
      return Promise.resolve(ctx.adapter.restoreMagpieWebdavHistory(server, historyId));
    }
    var sb = ensureFallbackSandbox();
    var hit = sb.webdavHistory.find(function (h) { return h.id === historyId; });
    if (!hit) return Promise.reject(new Error('未找到历史备份记录: ' + historyId));
    var nowIso = new Date().toISOString();
    var existingIdx = sb.webdavFiles.findIndex(function (f) { return f.path === hit.path; });
    var restored = {
      path: hit.path,
      sizeBytes: hit.sizeBytes,
      sha256: hit.sha256,
      updatedAt: nowIso
    };
    if (existingIdx >= 0) sb.webdavFiles[existingIdx] = restored;
    else sb.webdavFiles.unshift(restored);
    return Promise.resolve({ ok: true, restored: restored });
  }

  function apiSyncGithub(ctx, server, params) {
    var rawToken = String((params && params.token) || '').trim();
    var resolvedToken = rawToken;
    if (ctx && ctx.store && typeof ctx.store.resolveVaultReferences === 'function') {
      resolvedToken = ctx.store.resolveVaultReferences(rawToken);
    }
    if (/^\$\{VAULT\.[A-Z0-9_]+\}$/.test(resolvedToken)) {
      return Promise.reject(new Error('密钥保险箱中未找到引用 ' + resolvedToken + '，请先在「密钥保险箱」中创建该密钥'));
    }

    var req = {
      owner: String((params && params.owner) || '').trim(),
      repo: String((params && params.repo) || '').trim(),
      branch: String((params && params.branch) || 'main').trim() || 'main',
      folder: normPath((params && params.folder) || 'magpie-sync'),
      subDir: normPath((params && params.folder) || 'magpie-sync'),
      token: resolvedToken,
      direction: (params && params.direction) === 'pull' ? 'pull' : 'push'
    };

    if (!req.owner || !req.repo) {
      return Promise.reject(new Error('请填写合法的 GitHub 仓库 owner/repo（例如 pytorchzero/magpie-private-backup）'));
    }
    if (!req.token) {
      return Promise.reject(new Error('请提供 GitHub Personal Access Token 或选择 ${VAULT.*} 密钥引用'));
    }

    if (ctx && ctx.adapter && typeof ctx.adapter.syncMagpieGithub === 'function') {
      return Promise.resolve(ctx.adapter.syncMagpieGithub(server, req));
    }

    var sb = ensureFallbackSandbox();
    var nowIso = new Date().toISOString();
    if (req.direction === 'push') {
      var count = sb.master && Array.isArray(sb.master.files) ? sb.master.files.length : 0;
      return Promise.resolve({
        ok: true,
        direction: 'push',
        filesCount: count,
        commitSha: sha256Bytes(utf8ToBytes(nowIso)).slice(0, 7),
        repoUrl: 'https://github.com/' + req.owner + '/' + req.repo
      });
    }

    var pulledFiles = sb.master ? deepClone(sb.master.files) : [];
    var pulledSnap = {
      id: 'snap-gh-' + Date.now().toString(36),
      deviceName: 'GitHub:' + req.owner + '/' + req.repo,
      label: '从 GitHub ' + req.branch + ':' + (req.folder || '/') + ' 拉取快照',
      kind: 'github',
      createdAt: nowIso,
      files: pulledFiles,
      summary: summarizeMagpieFiles(pulledFiles)
    };
    sb.snapshots.unshift(pulledSnap);
    return Promise.resolve({ ok: true, direction: 'pull', snapshot: deepClone(pulledSnap), filesCount: pulledFiles.length });
  }

  function apiScanLocalDeployer(ctx, deployerUrl, opts) {
    var cleanUrl = String(deployerUrl || DEFAULT_DEPLOYER_URL).trim().replace(/\/+$/, '') || DEFAULT_DEPLOYER_URL;
    var incSignins = Boolean(opts && opts.includeSignins);
    var incSkills = Boolean(opts && opts.includeSkills);
    if (ctx && ctx.adapter && typeof ctx.adapter.scanLocalMagpieViaDeployer === 'function') {
      return Promise.resolve(ctx.adapter.scanLocalMagpieViaDeployer(cleanUrl, {
        includeSignins: incSignins,
        includeSkills: incSkills
      })).then(function (res) {
        var d = res || {};
        var rawFiles = Array.isArray(d.files)
          ? d.files
          : (d.snapshot && Array.isArray(d.snapshot.files) ? d.snapshot.files : []);
        var files = rawFiles.map(normalizeFileRecord).filter(Boolean);
        return {
          ok: d.ok !== false,
          exists: d.exists !== false,
          configDir: d.magpieDir || d.configDir || d.dir || d.path || '~/.config/magpie',
          deviceName: d.deviceName || d.hostname || 'Local-Workstation',
          skillsSummary: d.skillsSummary || null,
          files: files
        };
      });
    }

    var isMock = ctx && ctx.store && ctx.store.getState().settings && ctx.store.getState().settings.connectionMode === 'mock';
    if (!isMock && typeof global.fetch === 'function') {
      var qs = '?includeSignins=' + (incSignins ? '1' : '0') + '&includeSkills=' + (incSkills ? '1' : '0');
      return global.fetch(cleanUrl + '/api/magpie/local-scan' + qs, {
        method: 'GET',
        headers: { Accept: 'application/json' }
      }).then(function (r) {
        return r.json().then(function (d) {
          if (!r.ok || (d && d.ok === false)) {
            throw new Error((d && (d.error || d.message)) || ('Deployer HTTP ' + r.status));
          }
          var files = (Array.isArray(d.files) ? d.files : []).map(normalizeFileRecord).filter(Boolean);
          return {
            ok: true,
            configDir: d.magpieDir || d.configDir || d.dir || '~/.config/magpie',
            deviceName: d.deviceName || d.hostname || 'Local-Workstation',
            skillsSummary: d.skillsSummary || null,
            files: files
          };
        });
      });
    }

    var sb = ensureFallbackSandbox();
    var sampleLocal = deepClone(sb.snapshots[0] ? sb.snapshots[0].files : sb.master.files);
    return Promise.resolve({
      ok: true,
      configDir: '~/.config/magpie',
      deviceName: 'Local-Dev-PC',
      skillsSummary: { skillFoldersCount: 2, totalFiles: 3 },
      files: sampleLocal
    });
  }

  var DEPLOYER_PROTECTED_NAMES = {
    'usage.jsonl': 1,
    'quota-history.json': 1,
    'node_modules': 1,
    'redact.key': 1,
    '.git': 1,
    '.ds_store': 1,
    'thumbs.db': 1,
    'logins.json': 1
  };

  function filterSafeFilesForLocalDeployer(files) {
    return (Array.isArray(files) ? files : []).map(normalizeFileRecord).filter(function (f) {
      if (!f) return false;
      var segs = f.path.split('/');
      for (var i = 0; i < segs.length; i++) {
        var low = segs[i].toLowerCase();
        if (DEPLOYER_PROTECTED_NAMES[low]) return false;
        if (low.endsWith('.lock') || low.endsWith('.bak') || low.indexOf('.mcpr-bak-') >= 0) return false;
      }
      return true;
    });
  }

  function apiApplyLocalDeployer(ctx, deployerUrl, files) {
    var cleanUrl = String(deployerUrl || DEFAULT_DEPLOYER_URL).trim().replace(/\/+$/, '') || DEFAULT_DEPLOYER_URL;
    var cleanFiles = filterSafeFilesForLocalDeployer(files);
    if (ctx && ctx.adapter && typeof ctx.adapter.applyLocalMagpieViaDeployer === 'function') {
      return Promise.resolve(ctx.adapter.applyLocalMagpieViaDeployer(cleanUrl, cleanFiles));
    }

    var isMock = ctx && ctx.store && ctx.store.getState().settings && ctx.store.getState().settings.connectionMode === 'mock';
    if (!isMock && typeof global.fetch === 'function') {
      return global.fetch(cleanUrl + '/api/magpie/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ files: cleanFiles })
      }).then(function (r) {
        return r.json().then(function (d) {
          if (!r.ok || (d && d.ok === false)) {
            throw new Error((d && (d.error || d.message)) || ('Deployer HTTP ' + r.status));
          }
          return d;
        });
      });
    }

    return Promise.resolve({
      ok: true,
      writtenCount: cleanFiles.length,
      configDir: '~/.config/magpie',
      backupDir: '~/.config/magpie.bak-' + new Date().toISOString().replace(/[:.]/g, '-')
    });
  }

  function apiDownloadArchive(ctx, server, target, baseFilename, fallbackFiles) {
    var remoteUrl = '';
    if (ctx && ctx.adapter && typeof ctx.adapter.getMagpieExportTarUrl === 'function') {
      try {
        remoteUrl = String(ctx.adapter.getMagpieExportTarUrl(server, target) || '').trim();
      } catch (_) {
        remoteUrl = '';
      }
    }

    var isMock = ctx && ctx.store && ctx.store.getState().settings && ctx.store.getState().settings.connectionMode === 'mock';
    if (remoteUrl && !isMock && /^https?:\/\/|^\//i.test(remoteUrl) && typeof global.fetch === 'function') {
      var headers = {};
      var tok = getServerAuthToken(ctx, server);
      if (tok) {
        headers['Authorization'] = 'Bearer ' + tok;
        headers['X-MCP-Relay-Token'] = tok;
      }
      return global.fetch(remoteUrl, { method: 'GET', headers: headers }).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.blob().then(function (blob) {
          var fname = baseFilename.endsWith('.tar.gz') ? baseFilename : (baseFilename + '.tar.gz');
          triggerBlobDownload(blob, fname);
          return { ok: true, filename: fname };
        });
      }).catch(function (err) {
        if (Array.isArray(fallbackFiles) && fallbackFiles.length > 0) {
          return buildTarGzBlob(fallbackFiles).then(function (built) {
            var cleanStem = baseFilename.replace(/\.(tar\.gz|tar)$/i, '');
            var fn = cleanStem + built.ext;
            triggerBlobDownload(built.blob, fn);
            return { ok: true, filename: fn };
          });
        }
        throw err;
      });
    }

    var ensureFilesPromise = (Array.isArray(fallbackFiles) && fallbackFiles.length > 0)
      ? Promise.resolve(fallbackFiles)
      : (target !== 'webdav'
          ? apiFetchSnapshot(ctx, server, target).then(function (r) { return (r.snapshot && r.snapshot.files) || []; })
          : Promise.resolve([
              createUtf8FileRecord('WEBDAV_EXPORT_README.txt', 'Exported WebDAV sealed directory metadata snapshot.\n')
            ]));

    return ensureFilesPromise.then(function (list) {
      return buildTarGzBlob(list).then(function (built) {
        var cleanStem = baseFilename.replace(/\.(tar\.gz|tar)$/i, '');
        var fn = cleanStem + built.ext;
        triggerBlobDownload(built.blob, fn);
        return { ok: true, filename: fn };
      });
    });
  }

  /* ==========================================================================
     True Magpie Semantic Diff & Merge Engine (Pure JS)
     ========================================================================== */

  function extractFieldDiffRows(objA, objB) {
    var a = (objA && typeof objA === 'object') ? objA : {};
    var b = (objB && typeof objB === 'object') ? objB : {};
    var keyMap = {};
    Object.keys(a).forEach(function (k) { keyMap[k] = 1; });
    Object.keys(b).forEach(function (k) { keyMap[k] = 1; });
    var rows = [];
    Object.keys(keyMap).forEach(function (k) {
      var va = a[k];
      var vb = b[k];
      var same = canonicalStringify(va) === canonicalStringify(vb);
      rows.push({
        key: k,
        same: same,
        valA: va,
        valB: vb,
        isSecret: isSecretField(k, va) || isSecretField(k, vb)
      });
    });
    return rows;
  }

  function unionArrayByIdOrString(arrA, arrB) {
    var out = [];
    var seen = {};
    function pushItem(x) {
      var sig = (x && typeof x === 'object')
        ? String(x.id || x.name || x.model || canonicalStringify(x))
        : String(x);
      if (seen[sig]) return;
      seen[sig] = 1;
      out.push(deepClone(x));
    }
    (Array.isArray(arrA) ? arrA : []).forEach(pushItem);
    (Array.isArray(arrB) ? arrB : []).forEach(pushItem);
    return out;
  }

  function buildProviderHybrid(itemA, itemB) {
    var a = (itemA && typeof itemA === 'object') ? deepClone(itemA) : {};
    var b = (itemB && typeof itemB === 'object') ? deepClone(itemB) : {};
    var merged = Object.assign({}, a, b);

    // Keep A's authentication keys / credentials
    Object.keys(a).forEach(function (k) {
      if (isSecretField(k, a[k]) && a[k] !== undefined && a[k] !== '') {
        merged[k] = deepClone(a[k]);
      }
    });
    if (a.headers && typeof a.headers === 'object') {
      merged.headers = Object.assign({}, b.headers || {}, a.headers);
    }

    // Union model arrays & routing member arrays from A and B
    ['models', 'availableModels', 'enabledModels', 'members', 'routes', 'fallbacks'].forEach(function (arrField) {
      if (Array.isArray(a[arrField]) || Array.isArray(b[arrField])) {
        merged[arrField] = unionArrayByIdOrString(a[arrField], b[arrField]);
      }
    });

    return merged;
  }

  function matchCollectionByKey(listA, listB, keyGetter, sectionPrefix, entityLabel, allowHybrid) {
    var arrA = Array.isArray(listA) ? listA : [];
    var arrB = Array.isArray(listB) ? listB : [];
    var mapA = {};
    var mapB = {};
    var orderedKeys = [];
    var seenKey = {};

    arrA.forEach(function (item, idx) {
      var k = keyGetter(item, idx);
      mapA[k] = item;
      if (!seenKey[k]) { seenKey[k] = 1; orderedKeys.push(k); }
    });
    arrB.forEach(function (item, idx) {
      var k = keyGetter(item, idx);
      mapB[k] = item;
      if (!seenKey[k]) { seenKey[k] = 1; orderedKeys.push(k); }
    });

    var items = [];
    orderedKeys.forEach(function (k) {
      var hasA = Object.prototype.hasOwnProperty.call(mapA, k);
      var hasB = Object.prototype.hasOwnProperty.call(mapB, k);
      var id = sectionPrefix + '::' + k;
      if (hasA && !hasB) {
        items.push({
          uid: id,
          key: k,
          entityLabel: entityLabel,
          status: 'only-a',
          side: 'a',
          valA: mapA[k],
          valB: undefined
        });
      } else if (!hasA && hasB) {
        items.push({
          uid: id,
          key: k,
          entityLabel: entityLabel,
          status: 'only-b',
          side: 'b',
          valA: undefined,
          valB: mapB[k]
        });
      } else {
        var same = canonicalStringify(mapA[k]) === canonicalStringify(mapB[k]);
        if (same) {
          items.push({
            uid: id,
            key: k,
            entityLabel: entityLabel,
            status: 'unchanged',
            valA: mapA[k],
            valB: mapB[k]
          });
        } else {
          items.push({
            uid: id,
            key: k,
            entityLabel: entityLabel,
            status: 'conflict',
            allowHybrid: Boolean(allowHybrid),
            valA: mapA[k],
            valB: mapB[k],
            hybridVal: allowHybrid ? buildProviderHybrid(mapA[k], mapB[k]) : null,
            fieldDiffs: extractFieldDiffRows(mapA[k], mapB[k])
          });
        }
      }
    });
    return items;
  }

  function normalizeCollectionOrMap(raw) {
    if (Array.isArray(raw)) {
      return { shape: 'array', list: raw };
    }
    if (raw && typeof raw === 'object') {
      var list = Object.keys(raw).map(function (k) {
        var v = raw[k];
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          return Object.assign({ name: k }, v);
        }
        return { name: k, value: v };
      });
      return { shape: 'map', list: list };
    }
    return { shape: 'array', list: [] };
  }

  function serializeCollectionOrMap(resolvedList, shape) {
    if (shape === 'map') {
      var out = {};
      resolvedList.forEach(function (item) {
        if (!item || typeof item !== 'object') return;
        var k = String(item.name || item.id || 'item');
        var copy = deepClone(item);
        delete copy.name;
        out[k] = Object.keys(copy).length === 1 && Object.prototype.hasOwnProperty.call(copy, 'value')
          ? copy.value
          : copy;
      });
      return out;
    }
    return resolvedList;
  }

  function analyzeProvidersFile(fileA, fileB) {
    var pA = fileA ? tryParseJson(fileA.content) : { ok: true, value: { providers: [], groups: [] } };
    var pB = fileB ? tryParseJson(fileB.content) : { ok: true, value: { providers: [], groups: [] } };
    if (!pA.ok || !pB.ok) return null;

    var rootA = Array.isArray(pA.value) ? { providers: pA.value, groups: [] } : (pA.value && typeof pA.value === 'object' ? pA.value : {});
    var rootB = Array.isArray(pB.value) ? { providers: pB.value, groups: [] } : (pB.value && typeof pB.value === 'object' ? pB.value : {});
    var topIsArray = Array.isArray(pA.value) && Array.isArray(pB.value);
    var hadGroupsKey = Boolean(rootA.groups !== undefined || rootB.groups !== undefined);

    var providerItems = matchCollectionByKey(
      rootA.providers,
      rootB.providers,
      function (it, idx) { return String((it && (it.id || it.name)) || ('provider_' + idx)).trim(); },
      'providers.json::provider',
      'Provider 服务商',
      true
    );

    var groupItems = matchCollectionByKey(
      rootA.groups,
      rootB.groups,
      function (it, idx) { return String((it && (it.id || it.name)) || ('group_' + idx)).trim(); },
      'providers.json::group',
      'Group 路由组',
      true
    );

    var topKeyUnion = {};
    Object.keys(rootA).forEach(function (k) { if (k !== 'providers' && k !== 'groups') topKeyUnion[k] = 1; });
    Object.keys(rootB).forEach(function (k) { if (k !== 'providers' && k !== 'groups') topKeyUnion[k] = 1; });
    var topMetaItems = Object.keys(topKeyUnion).map(function (k) {
      var hasA = Object.prototype.hasOwnProperty.call(rootA, k);
      var hasB = Object.prototype.hasOwnProperty.call(rootB, k);
      var uid = 'providers.json::meta::' + k;
      if (hasA && !hasB) return { uid: uid, key: k, entityLabel: '全局路由参数', status: 'only-a', side: 'a', valA: rootA[k], valB: undefined };
      if (!hasA && hasB) return { uid: uid, key: k, entityLabel: '全局路由参数', status: 'only-b', side: 'b', valA: undefined, valB: rootB[k] };
      if (canonicalStringify(rootA[k]) === canonicalStringify(rootB[k])) {
        return { uid: uid, key: k, entityLabel: '全局路由参数', status: 'unchanged', valA: rootA[k], valB: rootB[k] };
      }
      return { uid: uid, key: k, entityLabel: '全局路由参数', status: 'conflict', valA: rootA[k], valB: rootB[k] };
    });

    return {
      kind: 'providers',
      path: (fileA && fileA.path) || (fileB && fileB.path) || 'providers.json',
      title: 'providers.json — 模型服务商与路由策略',
      topIsArray: topIsArray,
      hadGroupsKey: hadGroupsKey,
      topMetaItems: topMetaItems,
      providerItems: providerItems,
      groupItems: groupItems
    };
  }

  function analyzeLibraryFile(fileA, fileB) {
    var pA = fileA ? tryParseJson(fileA.content) : { ok: true, value: {} };
    var pB = fileB ? tryParseJson(fileB.content) : { ok: true, value: {} };
    if (!pA.ok || !pB.ok) return null;
    var rootA = (pA.value && typeof pA.value === 'object' && !Array.isArray(pA.value)) ? pA.value : null;
    var rootB = (pB.value && typeof pB.value === 'object' && !Array.isArray(pB.value)) ? pB.value : null;
    if (!rootA || !rootB) return null;

    var mcpKey = (rootA.mcp !== undefined || rootB.mcp !== undefined)
      ? 'mcp'
      : ((rootA.mcpServers !== undefined || rootB.mcpServers !== undefined)
          ? 'mcpServers'
          : ((rootA.mcps !== undefined || rootB.mcps !== undefined) ? 'mcps' : 'mcp'));

    var mcpNormA = normalizeCollectionOrMap(rootA[mcpKey]);
    var mcpNormB = normalizeCollectionOrMap(rootB[mcpKey]);
    var mcpShape = (fileA && rootA[mcpKey] !== undefined) ? mcpNormA.shape : mcpNormB.shape;

    var mcpItems = matchCollectionByKey(
      mcpNormA.list,
      mcpNormB.list,
      function (it, idx) { return String((it && (it.name || it.id || it.slug)) || ('mcp_' + idx)).trim(); },
      'library.json::mcp',
      'MCP 服务',
      false
    );

    var hasSkillsKey = Boolean(rootA.skills !== undefined || rootB.skills !== undefined);
    var skNormA = normalizeCollectionOrMap(rootA.skills);
    var skNormB = normalizeCollectionOrMap(rootB.skills);
    var skillsShape = (fileA && rootA.skills !== undefined) ? skNormA.shape : skNormB.shape;

    var skillItems = matchCollectionByKey(
      skNormA.list,
      skNormB.list,
      function (it, idx) { return String((it && (it.name || it.slug || it.id)) || ('skill_' + idx)).trim(); },
      'library.json::skill',
      'Skill 技能',
      false
    );

    var hasPromptsKey = Boolean(rootA.prompts !== undefined || rootB.prompts !== undefined);
    var prNormA = normalizeCollectionOrMap(rootA.prompts);
    var prNormB = normalizeCollectionOrMap(rootB.prompts);
    var promptsShape = (fileA && rootA.prompts !== undefined) ? prNormA.shape : prNormB.shape;
    var promptItems = hasPromptsKey
      ? matchCollectionByKey(
          prNormA.list,
          prNormB.list,
          function (it, idx) { return String((it && (it.id || it.name || it.title)) || ('prompt_' + idx)).trim(); },
          'library.json::prompt',
          'Prompt 模板',
          false
        )
      : [];

    var appA = (rootA.applied && typeof rootA.applied === 'object' && !Array.isArray(rootA.applied)) ? rootA.applied : {};
    var appB = (rootB.applied && typeof rootB.applied === 'object' && !Array.isArray(rootB.applied)) ? rootB.applied : {};
    var appliedKeys = {};
    Object.keys(appA).forEach(function (k) { appliedKeys[k] = 1; });
    Object.keys(appB).forEach(function (k) { appliedKeys[k] = 1; });
    var appliedItems = Object.keys(appliedKeys).map(function (agentKey) {
      var hasA = Object.prototype.hasOwnProperty.call(appA, agentKey);
      var hasB = Object.prototype.hasOwnProperty.call(appB, agentKey);
      var isWslScoped = agentKey.indexOf('@') >= 0;
      var uid = 'library.json::applied::' + agentKey;
      if (hasA && !hasB) {
        return { uid: uid, key: agentKey, entityLabel: isWslScoped ? '跨机专属 Agent 挂载' : 'Agent 挂载', isWslScoped: isWslScoped, status: 'only-a', side: 'a', valA: appA[agentKey], valB: undefined };
      }
      if (!hasA && hasB) {
        return { uid: uid, key: agentKey, entityLabel: isWslScoped ? '跨机专属 Agent 挂载' : 'Agent 挂载', isWslScoped: isWslScoped, status: 'only-b', side: 'b', valA: undefined, valB: appB[agentKey] };
      }
      if (canonicalStringify(appA[agentKey]) === canonicalStringify(appB[agentKey])) {
        return { uid: uid, key: agentKey, entityLabel: 'Agent 挂载', isWslScoped: isWslScoped, status: 'unchanged', valA: appA[agentKey], valB: appB[agentKey] };
      }
      return {
        uid: uid,
        key: agentKey,
        entityLabel: 'Agent 挂载',
        isWslScoped: isWslScoped,
        status: 'conflict',
        valA: appA[agentKey],
        valB: appB[agentKey],
        fieldDiffs: (typeof appA[agentKey] === 'object' && typeof appB[agentKey] === 'object')
          ? extractFieldDiffRows(appA[agentKey], appB[agentKey])
          : []
      };
    });

    var instA = rootA.instructions;
    var instB = rootB.instructions;
    var instructionsItem = null;
    if (instA !== undefined || instB !== undefined) {
      if (instA && !instB) {
        instructionsItem = { uid: 'library.json::instructions', key: 'instructions', entityLabel: '全局指令 Instructions', status: 'only-a', side: 'a', valA: instA, valB: undefined };
      } else if (!instA && instB) {
        instructionsItem = { uid: 'library.json::instructions', key: 'instructions', entityLabel: '全局指令 Instructions', status: 'only-b', side: 'b', valA: undefined, valB: instB };
      } else if (canonicalStringify(instA) === canonicalStringify(instB)) {
        instructionsItem = { uid: 'library.json::instructions', key: 'instructions', entityLabel: '全局指令 Instructions', status: 'unchanged', valA: instA, valB: instB };
      } else {
        instructionsItem = { uid: 'library.json::instructions', key: 'instructions', entityLabel: '全局指令 Instructions', status: 'conflict', isTextValue: typeof instA === 'string' && typeof instB === 'string', valA: instA, valB: instB };
      }
    }

    var reserved = { instructions: 1, mcp: 1, mcps: 1, mcpServers: 1, skills: 1, prompts: 1, applied: 1 };
    var extraKeys = {};
    Object.keys(rootA).forEach(function (k) { if (!reserved[k]) extraKeys[k] = deepClone(rootA[k]); });
    Object.keys(rootB).forEach(function (k) { if (!reserved[k] && !Object.prototype.hasOwnProperty.call(extraKeys, k)) extraKeys[k] = deepClone(rootB[k]); });

    return {
      kind: 'library',
      path: (fileA && fileA.path) || (fileB && fileB.path) || 'library.json',
      title: 'library.json — MCP 工具库、Skills 技能与 Agent 挂载状态',
      mcpKey: mcpKey,
      mcpShape: mcpShape,
      hasSkillsKey: hasSkillsKey,
      skillsShape: skillsShape,
      hasPromptsKey: hasPromptsKey,
      promptsShape: promptsShape,
      hasAppliedField: Boolean(rootA.applied || rootB.applied),
      instructionsItem: instructionsItem,
      mcpItems: mcpItems,
      skillItems: skillItems,
      promptItems: promptItems,
      appliedItems: appliedItems,
      extraTopKeys: extraKeys
    };
  }

  function analyzePluginsFile(fileA, fileB) {
    var pA = fileA ? tryParseJson(fileA.content) : { ok: true, value: { plugins: [] } };
    var pB = fileB ? tryParseJson(fileB.content) : { ok: true, value: { plugins: [] } };
    if (!pA.ok || !pB.ok) return null;

    var topIsArray = Array.isArray(pA.value) && Array.isArray(pB.value);
    var pluginsKey = ((pA.value && Array.isArray(pA.value.plugins)) || (pB.value && Array.isArray(pB.value.plugins)))
      ? 'plugins'
      : (((pA.value && Array.isArray(pA.value.installed)) || (pB.value && Array.isArray(pB.value.installed))) ? 'installed' : 'plugins');

    var listA = Array.isArray(pA.value) ? pA.value : ((pA.value && Array.isArray(pA.value[pluginsKey])) ? pA.value[pluginsKey] : (fileA ? null : []));
    var listB = Array.isArray(pB.value) ? pB.value : ((pB.value && Array.isArray(pB.value[pluginsKey])) ? pB.value[pluginsKey] : (fileB ? null : []));
    if (!listA || !listB) return null;

    var pluginItems = matchCollectionByKey(
      listA,
      listB,
      function (it, idx) {
        if (typeof it === 'string') return it;
        return String((it && (it.spec || it.id || it.name)) || ('plugin_' + idx)).trim();
      },
      'plugins.json::plugin',
      'Plugin 插件',
      false
    );

    var extraTopKeys = {};
    if (!topIsArray) {
      if (pA.value && typeof pA.value === 'object') {
        Object.keys(pA.value).forEach(function (k) { if (k !== pluginsKey) extraTopKeys[k] = deepClone(pA.value[k]); });
      }
      if (pB.value && typeof pB.value === 'object') {
        Object.keys(pB.value).forEach(function (k) { if (k !== pluginsKey && !Object.prototype.hasOwnProperty.call(extraTopKeys, k)) extraTopKeys[k] = deepClone(pB.value[k]); });
      }
    }

    return {
      kind: 'plugins',
      path: (fileA && fileA.path) || (fileB && fileB.path) || 'plugins.json',
      title: 'plugins.json — Magpie 扩展插件集',
      topIsArray: topIsArray,
      pluginsKey: pluginsKey,
      extraTopKeys: extraTopKeys,
      pluginItems: pluginItems
    };
  }

  function analyzeAppliedFile(fileA, fileB) {
    var pA = fileA ? tryParseJson(fileA.content) : { ok: true, value: {} };
    var pB = fileB ? tryParseJson(fileB.content) : { ok: true, value: {} };
    if (!pA.ok || !pB.ok) return null;
    var rawA = (pA.value && typeof pA.value === 'object' && !Array.isArray(pA.value)) ? pA.value : null;
    var rawB = (pB.value && typeof pB.value === 'object' && !Array.isArray(pB.value)) ? pB.value : null;
    if (!rawA || !rawB) return null;

    var wrappedInTargets = Boolean(
      (rawA.targets && typeof rawA.targets === 'object' && !Array.isArray(rawA.targets) && Object.keys(rawA).length === 1) ||
      (rawB.targets && typeof rawB.targets === 'object' && !Array.isArray(rawB.targets) && Object.keys(rawB).length === 1)
    );
    var rootA = wrappedInTargets ? (rawA.targets || {}) : rawA;
    var rootB = wrappedInTargets ? (rawB.targets || {}) : rawB;

    var allAgents = {};
    Object.keys(rootA).forEach(function (k) { allAgents[k] = 1; });
    Object.keys(rootB).forEach(function (k) { allAgents[k] = 1; });

    var agentItems = Object.keys(allAgents).map(function (agentName) {
      var hasA = Object.prototype.hasOwnProperty.call(rootA, agentName);
      var hasB = Object.prototype.hasOwnProperty.call(rootB, agentName);
      var uid = 'applied.json::agent::' + agentName;
      var isWslScoped = agentName.indexOf('@') >= 0;
      if (hasA && !hasB) {
        return { uid: uid, key: agentName, entityLabel: '已应用状态', isWslScoped: isWslScoped, status: 'only-a', side: 'a', valA: rootA[agentName], valB: undefined };
      }
      if (!hasA && hasB) {
        return { uid: uid, key: agentName, entityLabel: '已应用状态', isWslScoped: isWslScoped, status: 'only-b', side: 'b', valA: undefined, valB: rootB[agentName] };
      }
      var va = rootA[agentName];
      var vb = rootB[agentName];
      if (canonicalStringify(va) === canonicalStringify(vb)) {
        return { uid: uid, key: agentName, entityLabel: '已应用状态', isWslScoped: isWslScoped, status: 'unchanged', valA: va, valB: vb };
      }
      var tsRawA = (va && typeof va === 'object') ? (va.at || va.lastAppliedAt || '') : '';
      var tsRawB = (vb && typeof vb === 'object') ? (vb.at || vb.lastAppliedAt || '') : '';
      var atA = tsRawA ? Date.parse(tsRawA) : NaN;
      var atB = tsRawB ? Date.parse(tsRawB) : NaN;
      var lwwSide = null;
      if (!isNaN(atA) && !isNaN(atB)) {
        if (atB > atA) lwwSide = 'b';
        else if (atA > atB) lwwSide = 'a';
      } else if (!isNaN(atB) && isNaN(atA)) {
        lwwSide = 'b';
      } else if (!isNaN(atA) && isNaN(atB)) {
        lwwSide = 'a';
      }
      return {
        uid: uid,
        key: agentName,
        entityLabel: 'Agent 同步时间戳状态',
        isWslScoped: isWslScoped,
        status: 'conflict',
        isAppliedLww: true,
        atStrA: tsRawA,
        atStrB: tsRawB,
        lwwSide: lwwSide,
        valA: va,
        valB: vb,
        fieldDiffs: (va && typeof va === 'object' && vb && typeof vb === 'object') ? extractFieldDiffRows(va, vb) : []
      };
    });

    return {
      kind: 'applied',
      path: (fileA && fileA.path) || (fileB && fileB.path) || 'applied.json',
      title: 'applied.json — 各客户端最近下发状态 (LWW 时间戳智能比对)',
      wrappedInTargets: wrappedInTargets,
      agentItems: agentItems
    };
  }

  function analyzeJsonKeyByKeyFile(relPath, fileA, fileB) {
    var pA = fileA ? tryParseJson(fileA.content) : { ok: true, value: {} };
    var pB = fileB ? tryParseJson(fileB.content) : { ok: true, value: {} };
    if (!pA.ok || !pB.ok) return null;
    var rootA = (pA.value && typeof pA.value === 'object' && !Array.isArray(pA.value)) ? pA.value : null;
    var rootB = (pB.value && typeof pB.value === 'object' && !Array.isArray(pB.value)) ? pB.value : null;
    if (!rootA || !rootB) return null;

    var baseFileName = relPath.split('/').pop().toLowerCase();
    var fileIsMachineScoped = baseFileName === 'wsl.json';
    var allKeys = {};
    Object.keys(rootA).forEach(function (k) { allKeys[k] = 1; });
    Object.keys(rootB).forEach(function (k) { allKeys[k] = 1; });

    var keyItems = Object.keys(allKeys).map(function (k) {
      var hasA = Object.prototype.hasOwnProperty.call(rootA, k);
      var hasB = Object.prototype.hasOwnProperty.call(rootB, k);
      var isMachineKey = Boolean(fileIsMachineScoped || MACHINE_SPECIFIC_KEYS[k]);
      var uid = relPath + '::key::' + k;
      if (hasA && !hasB) {
        return { uid: uid, key: k, entityLabel: '配置键', isMachineKey: isMachineKey, status: 'only-a', side: 'a', valA: rootA[k], valB: undefined };
      }
      if (!hasA && hasB) {
        return { uid: uid, key: k, entityLabel: '配置键', isMachineKey: isMachineKey, status: 'only-b', side: 'b', valA: undefined, valB: rootB[k] };
      }
      if (canonicalStringify(rootA[k]) === canonicalStringify(rootB[k])) {
        return { uid: uid, key: k, entityLabel: '配置键', isMachineKey: isMachineKey, status: 'unchanged', valA: rootA[k], valB: rootB[k] };
      }
      return {
        uid: uid,
        key: k,
        entityLabel: isMachineKey ? '本机专属标识键' : '配置键',
        isMachineKey: isMachineKey,
        status: 'conflict',
        valA: rootA[k],
        valB: rootB[k]
      };
    });

    return {
      kind: 'json-keys',
      path: relPath,
      isSettings: baseFileName === 'settings.json' || fileIsMachineScoped,
      fileIsMachineScoped: fileIsMachineScoped,
      title: baseFileName === 'settings.json'
        ? 'settings.json — 全局设置与本机标识保护'
        : (relPath + ' — JSON 键值逐项对比'),
      keyItems: keyItems
    };
  }

  function buildFullMergePlan(sourceA, sourceB) {
    var filesA = (sourceA && Array.isArray(sourceA.files)) ? sourceA.files.map(normalizeFileRecord).filter(Boolean) : [];
    var filesB = (sourceB && Array.isArray(sourceB.files)) ? sourceB.files.map(normalizeFileRecord).filter(Boolean) : [];

    var mapA = {};
    var mapB = {};
    var allPathsMap = {};
    filesA.forEach(function (f) { mapA[f.path] = f; allPathsMap[f.path] = 1; });
    filesB.forEach(function (f) { mapB[f.path] = f; allPathsMap[f.path] = 1; });

    var coreOrder = {
      'providers.json': 1,
      'library.json': 2,
      'plugins.json': 3,
      'applied.json': 4,
      'settings.json': 5,
      'wsl.json': 6
    };

    var allPaths = Object.keys(allPathsMap).sort(function (pa, pb) {
      var oa = coreOrder[pa.toLowerCase()] || 100;
      var ob = coreOrder[pb.toLowerCase()] || 100;
      if (oa !== ob) return oa - ob;
      return pa < pb ? -1 : (pa > pb ? 1 : 0);
    });

    var sections = [];
    var disjointCustomFiles = [];
    var conflictCustomFiles = [];
    var unchangedFiles = [];

    allPaths.forEach(function (p) {
      var fa = mapA[p] || null;
      var fb = mapB[p] || null;
      var lower = p.toLowerCase();

      // Identical raw 64-hex hash or identical UTF-8/Base64 content -> fast unchanged path, EXCEPT when only on one side
      if (
        fa &&
        fb &&
        ((fa.sha256 && fb.sha256 && fa.sha256.length === 64 && fa.sha256 === fb.sha256) ||
          (fa.encoding === fb.encoding && fa.content === fb.content))
      ) {
        unchangedFiles.push({ path: p, file: fa });
        return;
      }

      // Structured core Magpie JSON files (even if present on only one side, structured union lets user inspect/toggle items, or if only on one side for arbitrary files handle as disjoint file)
      if (lower === 'providers.json' && (fa || fb)) {
        var provSec = analyzeProvidersFile(fa, fb);
        if (provSec) { sections.push(provSec); return; }
      }
      if (lower === 'library.json' && (fa || fb)) {
        var libSec = analyzeLibraryFile(fa, fb);
        if (libSec) { sections.push(libSec); return; }
      }
      if (lower === 'plugins.json' && (fa || fb)) {
        var plugSec = analyzePluginsFile(fa, fb);
        if (plugSec) { sections.push(plugSec); return; }
      }
      if (lower === 'applied.json' && (fa || fb)) {
        var appSec = analyzeAppliedFile(fa, fb);
        if (appSec) { sections.push(appSec); return; }
      }
      if ((lower === 'settings.json' || lower === 'wsl.json' || (lower.endsWith('.json') && fa && fb))) {
        if (fa && fb && fa.encoding === 'utf8' && fb.encoding === 'utf8') {
          var jkSec = analyzeJsonKeyByKeyFile(p, fa, fb);
          if (jkSec) { sections.push(jkSec); return; }
        } else if ((lower === 'settings.json' || lower === 'wsl.json') && (fa || fb)) {
          var jkSingle = analyzeJsonKeyByKeyFile(p, fa, fb);
          if (jkSingle) { sections.push(jkSingle); return; }
        }
      }

      // Arbitrary custom file or directory asset
      var uid = 'file::' + p;
      if (fa && !fb) {
        disjointCustomFiles.push({
          uid: uid,
          path: p,
          status: 'only-a',
          side: 'a',
          fileA: fa,
          fileB: null
        });
      } else if (!fa && fb) {
        disjointCustomFiles.push({
          uid: uid,
          path: p,
          status: 'only-b',
          side: 'b',
          fileA: null,
          fileB: fb
        });
      } else if (fa && fb) {
        var isText = fa.encoding === 'utf8' && fb.encoding === 'utf8';
        var copyPath = buildSideBySideCopyPath(p, (sourceB && sourceB.deviceName) || 'Incoming', allPathsMap);
        conflictCustomFiles.push({
          uid: uid,
          path: p,
          status: 'conflict',
          isText: isText,
          fileA: fa,
          fileB: fb,
          duplicatePathB: copyPath,
          lineDiff: isText ? computeLineDiff(fa.content, fb.content) : null
        });
      }
    });

    return {
      sourceA: sourceA,
      sourceB: sourceB,
      allPathsMap: allPathsMap,
      sections: sections,
      disjointCustomFiles: disjointCustomFiles,
      conflictCustomFiles: conflictCustomFiles,
      unchangedFiles: unchangedFiles
    };
  }

  function listSectionItems(sec) {
    if (!sec) return [];
    if (sec.kind === 'providers') return (sec.topMetaItems || []).concat(sec.providerItems, sec.groupItems);
    if (sec.kind === 'library') {
      var arr = [];
      if (sec.instructionsItem) arr.push(sec.instructionsItem);
      return arr.concat(sec.mcpItems, sec.skillItems, sec.promptItems || [], sec.appliedItems);
    }
    if (sec.kind === 'plugins') return sec.pluginItems;
    if (sec.kind === 'applied') return sec.agentItems;
    if (sec.kind === 'json-keys') return sec.keyItems;
    return [];
  }

  function initializeMergeDecisions(plan, protectMachineKeys) {
    var toggles = {};
    var choices = {}; // uid -> { choice: 'a'|'b'|'hybrid'|'keep-both'|'custom', customJson, customText, autoTag }

    if (!plan) return { toggles: toggles, choices: choices };

    plan.sections.forEach(function (sec) {
      listSectionItems(sec).forEach(function (it) {
        if (it.status === 'only-a' || it.status === 'only-b') {
          if (it.isMachineKey && protectMachineKeys && it.status === 'only-b') {
            toggles[it.uid] = false;
          } else {
            toggles[it.uid] = true;
          }
        } else if (it.status === 'conflict') {
          if (it.isAppliedLww && it.lwwSide) {
            choices[it.uid] = { choice: it.lwwSide, autoTag: 'lww' };
          } else if (it.isMachineKey && protectMachineKeys) {
            choices[it.uid] = { choice: 'a', autoTag: 'machine-shield' };
          }
        }
      });
    });

    plan.disjointCustomFiles.forEach(function (df) {
      toggles[df.uid] = true;
    });

    return { toggles: toggles, choices: choices };
  }

  function applyBatchDecisionStrategy(plan, mergeUi, strategy) {
    if (!plan || !mergeUi) return;
    var protect = Boolean(mergeUi.protectMachineKeys);

    if (strategy === 'smart') {
      var fresh = initializeMergeDecisions(plan, protect);
      mergeUi.toggles = fresh.toggles;
      mergeUi.choices = fresh.choices;
      return;
    }

    var side = strategy === 'all-b' ? 'b' : 'a';
    plan.sections.forEach(function (sec) {
      listSectionItems(sec).forEach(function (it) {
        if (it.status === 'conflict') {
          if (it.isMachineKey && protect) {
            mergeUi.choices[it.uid] = { choice: 'a', autoTag: 'machine-shield' };
          } else {
            mergeUi.choices[it.uid] = { choice: side };
          }
        }
      });
    });
    plan.conflictCustomFiles.forEach(function (cf) {
      mergeUi.choices[cf.uid] = { choice: side };
    });
  }

  function resolveItemValueForCompilation(it, mergeUi) {
    var toggles = (mergeUi && mergeUi.toggles) || {};
    var choices = (mergeUi && mergeUi.choices) || {};

    if (it.status === 'unchanged') {
      return { include: true, value: deepClone(it.valA) };
    }
    if (it.status === 'only-a') {
      return toggles[it.uid] !== false
        ? { include: true, value: deepClone(it.valA) }
        : { include: false, value: undefined };
    }
    if (it.status === 'only-b') {
      return toggles[it.uid] !== false
        ? { include: true, value: deepClone(it.valB) }
        : { include: false, value: undefined };
    }
    if (it.status === 'conflict') {
      var dec = choices[it.uid];
      if (!dec || !dec.choice) {
        // Fallback preview defaults to A while flagging unresolved in stats
        return { include: it.valA !== undefined, value: deepClone(it.valA), unresolved: true };
      }
      if (dec.choice === 'a') return { include: true, value: deepClone(it.valA) };
      if (dec.choice === 'b') return { include: true, value: deepClone(it.valB) };
      if (dec.choice === 'hybrid' && it.hybridVal !== null && it.hybridVal !== undefined) {
        return { include: true, value: deepClone(it.hybridVal) };
      }
      if (dec.choice === 'custom') {
        if (dec.customValue !== undefined) return { include: true, value: deepClone(dec.customValue) };
        if (typeof dec.customText === 'string') return { include: true, value: dec.customText };
      }
      return { include: true, value: deepClone(it.valA) };
    }
    return { include: false, value: undefined };
  }

  function compileMergedPlan(plan, mergeUi) {
    if (!plan) {
      return {
        files: [],
        stats: {
          autoUnionTotal: 0,
          autoUnionEnabled: 0,
          totalConflicts: 0,
          resolvedConflicts: 0,
          unresolvedConflicts: 0,
          mergedFileCount: 0
        }
      };
    }

    var toggles = (mergeUi && mergeUi.toggles) || {};
    var choices = (mergeUi && mergeUi.choices) || {};
    var autoUnionTotal = 0;
    var autoUnionEnabled = 0;
    var totalConflicts = 0;
    var resolvedConflicts = 0;
    var outFiles = [];

    function tallyItem(it) {
      if (it.status === 'only-a' || it.status === 'only-b') {
        autoUnionTotal++;
        if (toggles[it.uid] !== false) autoUnionEnabled++;
      } else if (it.status === 'conflict') {
        totalConflicts++;
        if (choices[it.uid] && choices[it.uid].choice) resolvedConflicts++;
      }
    }

    // 1. Unchanged whole files
    plan.unchangedFiles.forEach(function (uf) {
      outFiles.push(deepClone(uf.file));
    });

    // 2. Structured semantic sections
    plan.sections.forEach(function (sec) {
      listSectionItems(sec).forEach(tallyItem);

      if (sec.kind === 'providers') {
        var metaObj = {};
        (sec.topMetaItems || []).forEach(function (it) {
          var r = resolveItemValueForCompilation(it, mergeUi);
          if (r.include && r.value !== undefined) metaObj[it.key] = r.value;
        });
        var provs = [];
        sec.providerItems.forEach(function (it) {
          var r = resolveItemValueForCompilation(it, mergeUi);
          if (r.include && r.value !== undefined) provs.push(r.value);
        });
        var grps = [];
        sec.groupItems.forEach(function (it) {
          var r = resolveItemValueForCompilation(it, mergeUi);
          if (r.include && r.value !== undefined) grps.push(r.value);
        });
        var provDoc;
        if (sec.topIsArray) {
          provDoc = provs;
        } else {
          provDoc = Object.assign({}, metaObj, { providers: provs });
          if (sec.hadGroupsKey || grps.length > 0) provDoc.groups = grps;
        }
        outFiles.push(createUtf8FileRecord(sec.path, JSON.stringify(provDoc, null, 2) + '\n'));
      } else if (sec.kind === 'library') {
        var libDoc = Object.assign({}, deepClone(sec.extraTopKeys));
        if (sec.instructionsItem) {
          var instRes = resolveItemValueForCompilation(sec.instructionsItem, mergeUi);
          if (instRes.include && instRes.value !== undefined) libDoc.instructions = instRes.value;
        }
        var mcps = [];
        sec.mcpItems.forEach(function (it) {
          var r = resolveItemValueForCompilation(it, mergeUi);
          if (r.include && r.value !== undefined) mcps.push(r.value);
        });
        libDoc[sec.mcpKey || 'mcp'] = serializeCollectionOrMap(mcps, sec.mcpShape);

        var skills = [];
        sec.skillItems.forEach(function (it) {
          var r = resolveItemValueForCompilation(it, mergeUi);
          if (r.include && r.value !== undefined) skills.push(r.value);
        });
        if (sec.hasSkillsKey || skills.length > 0 || !sec.hasPromptsKey) {
          libDoc.skills = serializeCollectionOrMap(skills, sec.skillsShape);
        }

        if (sec.hasPromptsKey) {
          var prompts = [];
          (sec.promptItems || []).forEach(function (it) {
            var r = resolveItemValueForCompilation(it, mergeUi);
            if (r.include && r.value !== undefined) prompts.push(r.value);
          });
          libDoc.prompts = serializeCollectionOrMap(prompts, sec.promptsShape);
        }

        if (sec.hasAppliedField || sec.appliedItems.length > 0) {
          var appObj = {};
          sec.appliedItems.forEach(function (it) {
            var r = resolveItemValueForCompilation(it, mergeUi);
            if (r.include && r.value !== undefined) appObj[it.key] = r.value;
          });
          libDoc.applied = appObj;
        }
        outFiles.push(createUtf8FileRecord(sec.path, JSON.stringify(libDoc, null, 2) + '\n'));
      } else if (sec.kind === 'plugins') {
        var plugs = [];
        sec.pluginItems.forEach(function (it) {
          var r = resolveItemValueForCompilation(it, mergeUi);
          if (r.include && r.value !== undefined) plugs.push(r.value);
        });
        var plugOut = {};
        plugOut[sec.pluginsKey || 'plugins'] = plugs;
        var plugDoc = sec.topIsArray
          ? plugs
          : Object.assign({}, deepClone(sec.extraTopKeys), plugOut);
        outFiles.push(createUtf8FileRecord(sec.path, JSON.stringify(plugDoc, null, 2) + '\n'));
      } else if (sec.kind === 'applied') {
        var appliedMap = {};
        sec.agentItems.forEach(function (it) {
          var r = resolveItemValueForCompilation(it, mergeUi);
          if (r.include && r.value !== undefined) appliedMap[it.key] = r.value;
        });
        var appliedDoc = sec.wrappedInTargets ? { targets: appliedMap } : appliedMap;
        outFiles.push(createUtf8FileRecord(sec.path, JSON.stringify(appliedDoc, null, 2) + '\n'));
      } else if (sec.kind === 'json-keys') {
        var kvDoc = {};
        sec.keyItems.forEach(function (it) {
          var r = resolveItemValueForCompilation(it, mergeUi);
          if (r.include && r.value !== undefined) kvDoc[it.key] = r.value;
        });
        if (Object.keys(kvDoc).length > 0 || !sec.fileIsMachineScoped) {
          outFiles.push(createUtf8FileRecord(sec.path, JSON.stringify(kvDoc, null, 2) + '\n'));
        }
      }
    });

    // 3. Disjoint arbitrary custom files
    plan.disjointCustomFiles.forEach(function (df) {
      autoUnionTotal++;
      if (toggles[df.uid] !== false) {
        autoUnionEnabled++;
        var picked = df.side === 'a' ? df.fileA : df.fileB;
        if (picked) outFiles.push(deepClone(picked));
      }
    });

    // 4. Conflicting arbitrary custom files
    plan.conflictCustomFiles.forEach(function (cf) {
      totalConflicts++;
      var dec = choices[cf.uid];
      if (dec && dec.choice) {
        resolvedConflicts++;
        if (dec.choice === 'a') {
          outFiles.push(deepClone(cf.fileA));
        } else if (dec.choice === 'b') {
          outFiles.push(deepClone(cf.fileB));
        } else if (dec.choice === 'keep-both') {
          outFiles.push(deepClone(cf.fileA));
          var dup = deepClone(cf.fileB);
          dup.path = cf.duplicatePathB;
          outFiles.push(dup);
        } else if (dec.choice === 'custom' && typeof dec.customText === 'string') {
          outFiles.push(createUtf8FileRecord(cf.path, dec.customText));
        } else {
          outFiles.push(deepClone(cf.fileA));
        }
      } else {
        outFiles.push(deepClone(cf.fileA));
      }
    });

    outFiles.sort(function (a, b) {
      return a.path < b.path ? -1 : (a.path > b.path ? 1 : 0);
    });

    return {
      files: outFiles,
      stats: {
        autoUnionTotal: autoUnionTotal,
        autoUnionEnabled: autoUnionEnabled,
        totalConflicts: totalConflicts,
        resolvedConflicts: resolvedConflicts,
        unresolvedConflicts: Math.max(0, totalConflicts - resolvedConflicts),
        mergedFileCount: outFiles.length
      }
    };
  }

  /* ==========================================================================
     HTML5 File & Directory Drag-and-Drop / Picker Reader (UTF-8 + Binary Base64)
     ========================================================================== */

  function readBlobBufferAsync(fileObj) {
    if (fileObj && typeof fileObj.arrayBuffer === 'function') {
      return fileObj.arrayBuffer().catch(function () { return null; });
    }
    return new Promise(function (resolve) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { resolve(null); };
      reader.readAsArrayBuffer(fileObj);
    });
  }

  function readBlobAsFileRecord(fileObj, relPath, folderPrefix) {
    var cleanRel = normPath(relPath || fileObj.webkitRelativePath || fileObj.name);
    var prefix = normPath(folderPrefix || '');
    var fullPath = prefix ? (prefix + '/' + cleanRel) : cleanRel;
    if (!isSafeRelPath(fullPath)) return Promise.resolve(null);

    var segs = fullPath.split('/');
    for (var i = 0; i < segs.length; i++) {
      if (IGNORE_DROP_SEGMENTS[segs[i]]) return Promise.resolve(null);
    }
    if (fileObj.size > MAX_UPLOAD_FILE_BYTES) {
      return Promise.resolve({ skippedTooLarge: true, path: fullPath, sizeBytes: fileObj.size });
    }

    return readBlobBufferAsync(fileObj).then(function (buf) {
      if (!buf) return null;
      var bytes = new Uint8Array(buf);
      var hasNullByte = false;
      var checkLen = Math.min(bytes.length, 8192);
      for (var j = 0; j < checkLen; j++) {
        if (bytes[j] === 0) { hasNullByte = true; break; }
      }
      var isForcedBinary = /\.(magpie|sealed|enc|gz|tgz|tar|zip|7z|png|jpe?g|webp|ico|pdf|wasm|bin|sqlite3?|db)$/i.test(fullPath);

      return sha256BytesAsync(bytes).then(function (sha) {
        if (!hasNullByte && !isForcedBinary && typeof TextDecoder === 'function') {
          try {
            var dec = new TextDecoder('utf-8', { fatal: true });
            var text = dec.decode(bytes);
            return markRecordNormalized({
              path: fullPath,
              content: text,
              encoding: 'utf8',
              sizeBytes: bytes.length,
              sha256: sha
            });
          } catch (_) {}
        }

        return markRecordNormalized({
          path: fullPath,
          content: bytesToBase64(bytes),
          encoding: 'base64',
          sizeBytes: bytes.length,
          sha256: sha
        });
      });
    });
  }

  function findByDataAttr(root, attrName, attrVal) {
    if (!root || typeof root.querySelectorAll !== 'function') return null;
    var list = root.querySelectorAll('[' + attrName + ']');
    for (var i = 0; i < list.length; i++) {
      if (list[i].getAttribute(attrName) === attrVal) return list[i];
    }
    return null;
  }

  function stripMagpieRootWrapperIfNeeded(records, folderPrefix) {
    if (normPath(folderPrefix || '')) return records;
    var valid = (Array.isArray(records) ? records : []).filter(function (r) {
      return r && !r.skippedTooLarge && r.path;
    });
    if (valid.length === 0) return records;

    var firstSeg = '';
    for (var i = 0; i < valid.length; i++) {
      var segs = valid[i].path.split('/');
      if (segs.length < 2) return records;
      if (!firstSeg) firstSeg = segs[0];
      else if (segs[0] !== firstSeg) return records;
    }

    var coreSet = { 'providers.json': 1, 'library.json': 1, 'plugins.json': 1, 'applied.json': 1, 'settings.json': 1, 'wsl.json': 1 };
    var looksLikeMagpieDir = firstSeg.toLowerCase() === 'magpie' || valid.some(function (r) {
      var sub = r.path.slice(firstSeg.length + 1).toLowerCase();
      return Boolean(coreSet[sub]);
    });
    if (!looksLikeMagpieDir) return records;

    return records.map(function (r) {
      if (!r || r.skippedTooLarge || !r.path) return r;
      var stripped = normPath(r.path.slice(firstSeg.length + 1));
      if (!stripped) return r;
      var copy = Object.assign({}, r, { path: stripped });
      return markRecordNormalized(copy);
    });
  }

  function readDroppedEntries(descriptors, folderPrefix, onProgress) {
    var total = descriptors.length;
    if (total === 0) return Promise.resolve([]);
    var collected = [];
    var BATCH_SIZE = 50;

    if (typeof onProgress === 'function') {
      try {
        onProgress({
          done: 0,
          total: total,
          percent: 1,
          detail: '正在解析文件 0 / ' + total + '...'
        });
      } catch (_) {}
    }

    function runBatch(offset) {
      if (offset >= total) {
        return Promise.resolve(stripMagpieRootWrapperIfNeeded(collected, folderPrefix));
      }
      var batch = descriptors.slice(offset, offset + BATCH_SIZE);
      return Promise.all(batch.map(function (desc) {
        return desc.getFile().then(function (fObj) {
          if (!fObj) return null;
          return readBlobAsFileRecord(fObj, desc.relPath, folderPrefix);
        });
      })).then(function (results) {
        for (var i = 0; i < results.length; i++) {
          if (results[i]) collected.push(results[i]);
        }
        var doneCount = Math.min(total, offset + batch.length);
        if (typeof onProgress === 'function') {
          try {
            onProgress({
              done: doneCount,
              total: total,
              percent: Math.min(100, Math.max(2, Math.round((doneCount / total) * 100))),
              detail: '正在解析文件 ' + doneCount + ' / ' + total + '...'
            });
          } catch (_) {}
        }
        if (offset + BATCH_SIZE < total) {
          return yieldToBrowserLoop().then(function () {
            return runBatch(offset + BATCH_SIZE);
          });
        }
        return stripMagpieRootWrapperIfNeeded(collected, folderPrefix);
      });
    }

    return runBatch(0);
  }

  function extractFilesFromDataTransfer(dataTransfer, folderPrefix, onProgress) {
    var items = dataTransfer && dataTransfer.items;
    var descriptors = [];

    function readAllDirEntries(dirReader) {
      return new Promise(function (resolve) {
        var acc = [];
        function step() {
          dirReader.readEntries(function (batch) {
            if (!batch || !batch.length) return resolve(acc);
            for (var i = 0; i < batch.length; i++) acc.push(batch[i]);
            step();
          }, function () { resolve(acc); });
        }
        step();
      });
    }

    function collectEntryDescriptors(entry, prefixRel) {
      return new Promise(function (resolve) {
        if (!entry || IGNORE_DROP_SEGMENTS[entry.name]) return resolve();
        var rel = prefixRel ? (prefixRel + '/' + entry.name) : entry.name;
        if (entry.isFile) {
          descriptors.push({
            relPath: rel,
            getFile: function () {
              return new Promise(function (resFile) {
                entry.file(function (f) { resFile(f); }, function () { resFile(null); });
              });
            }
          });
          resolve();
        } else if (entry.isDirectory) {
          readAllDirEntries(entry.createReader()).then(function (children) {
            var idx = 0;
            function nextChild() {
              if (idx >= children.length) return resolve();
              var slice = children.slice(idx, idx + 40);
              idx += 40;
              Promise.all(slice.map(function (ch) { return collectEntryDescriptors(ch, rel); })).then(nextChild);
            }
            nextChild();
          });
        } else {
          resolve();
        }
      });
    }

    if (items && items.length > 0 && typeof items[0].webkitGetAsEntry === 'function') {
      var tasks = [];
      for (var i = 0; i < items.length; i++) {
        var ent = items[i].webkitGetAsEntry();
        if (ent) tasks.push(collectEntryDescriptors(ent, ''));
      }
      return Promise.all(tasks).then(function () {
        return readDroppedEntries(descriptors, folderPrefix, onProgress);
      });
    }

    var list = dataTransfer && dataTransfer.files ? Array.prototype.slice.call(dataTransfer.files) : [];
    var flatDescs = list.map(function (f) {
      return {
        relPath: f.webkitRelativePath || f.name,
        getFile: function () { return Promise.resolve(f); }
      };
    });
    return readDroppedEntries(flatDescs, folderPrefix, onProgress);
  }

  function extractFilesFromInputList(fileList, folderPrefix, onProgress) {
    var arr = fileList ? Array.prototype.slice.call(fileList) : [];
    var filtered = arr.filter(function (f) {
      var rel = normPath(f.webkitRelativePath || f.name);
      var segs = rel.split('/');
      for (var i = 0; i < segs.length; i++) {
        if (IGNORE_DROP_SEGMENTS[segs[i]]) return false;
      }
      return true;
    });
    var descriptors = filtered.map(function (f) {
      return {
        relPath: f.webkitRelativePath || f.name,
        getFile: function () { return Promise.resolve(f); }
      };
    });
    return readDroppedEntries(descriptors, folderPrefix, onProgress);
  }

  /* ==========================================================================
     Scoped Semantic CSS Styles (100% CSS Custom Properties — ZERO #hex colors)
     ========================================================================== */

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.mp-page { display: flex; flex-direction: column; gap: 22px; }',
      '.mp-top-bar { display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; }',
      '.mp-top-left { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }',
      '.mp-top-right { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }',
      '.mp-page .wb-select.mp-inline-select { width: auto; min-width: 170px; flex-shrink: 0; }',

      /* Borderless 4-Metric Strip */
      '.mp-metric-strip { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); padding: 6px 0 18px; border-bottom: 1px solid var(--border-default); }',
      '@media (max-width: 960px) { .mp-metric-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 16px; } }',
      '@media (max-width: 560px) { .mp-metric-strip { grid-template-columns: 1fr; } }',
      '.mp-metric-item { padding: 4px 20px; border-left: 1px solid var(--border-default); min-width: 0; }',
      '.mp-metric-item:first-child { padding-left: 0; border-left: none; }',
      '@media (max-width: 960px) { .mp-metric-item:nth-child(3) { padding-left: 0; border-left: none; } }',
      '.mp-metric-label { font-size: 12px; color: var(--text-muted); margin-bottom: 6px; display: flex; align-items: center; gap: 6px; }',
      '.mp-metric-val { font-family: var(--font-display); font-size: 22px; font-weight: 600; color: var(--text-primary); line-height: 1.2; font-variant-numeric: tabular-nums; display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }',
      '.mp-metric-val.is-accent { color: var(--accent); }',
      '.mp-metric-val.is-emerald { color: var(--emerald); }',
      '.mp-metric-val.is-amber { color: var(--amber); }',
      '.mp-metric-sub { font-size: 11.5px; color: var(--text-secondary); margin-top: 6px; font-family: var(--font-mono); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',

      /* Sub-Tabs */
      '.mp-subtabs { display: flex; align-items: center; gap: 6px; border-bottom: 1px solid var(--border-default); overflow-x: auto; }',
      '.mp-subtab { position: relative; padding: 10px 14px; font-size: 13px; font-weight: 500; color: var(--text-secondary); display: inline-flex; align-items: center; gap: 7px; white-space: nowrap; border-bottom: 2px solid transparent; margin-bottom: -1px; transition: color 140ms ease, border-color 140ms ease; }',
      '.mp-subtab:hover { color: var(--text-primary); }',
      '.mp-subtab.is-active { color: var(--accent); border-bottom-color: var(--accent); font-weight: 600; }',
      '.mp-subtab-count { font-family: var(--font-mono); font-size: 10.5px; padding: 1px 6px; border-radius: 999px; background: var(--bg-elevated); color: var(--text-secondary); border: 1px solid var(--border-default); }',
      '.mp-subtab.is-active .mp-subtab-count { background: var(--accent-soft); color: var(--accent); border-color: var(--accent); }',

      /* Cards & Panels + Crisp Daylight Light Shadows */
      '.mp-panel { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 22px 24px; display: flex; flex-direction: column; gap: 16px; min-width: 0; }',
      '.mp-card { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 20px; display: flex; flex-direction: column; gap: 14px; min-width: 0; transition: border-color 140ms ease; }',
      '.mp-card:hover { border-color: var(--border-strong); }',
      'html[data-theme="light"] .mp-panel, html[data-theme="light"] .mp-card, html[data-theme="light"] .mp-conflict-card, html[data-theme="light"] .mp-footer-bar { box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }',
      '.mp-panel-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; flex-wrap: wrap; }',
      '.mp-panel-title { font-family: var(--font-display); font-size: 15px; font-weight: 600; color: var(--text-primary); display: flex; align-items: center; gap: 8px; }',
      '.mp-panel-desc { font-size: 12.5px; color: var(--text-secondary); margin-top: 3px; line-height: 1.55; }',

      /* Merge Source Picker & Batch Bar */
      '.mp-picker-grid { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); gap: 14px; align-items: end; }',
      '@media (max-width: 880px) { .mp-picker-grid { grid-template-columns: 1fr; } }',
      '.mp-picker-box { background: var(--bg-inset); border: 1px solid var(--border-default); border-radius: 10px; padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; min-width: 0; }',
      '.mp-picker-box .wb-select { width: 100%; }',
      '.mp-picker-tag { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
      '.mp-strategy-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding-top: 10px; border-top: 1px solid var(--border-default); }',
      '.mp-pill-group { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.mp-strat-pill { height: 32px; padding: 0 12px; border-radius: 999px; font-size: 12px; font-weight: 500; background: var(--bg-elevated); border: 1px solid var(--border-default); color: var(--text-primary); display: inline-flex; align-items: center; gap: 6px; transition: border-color 140ms ease, background 140ms ease, color 140ms ease; }',
      '.mp-strat-pill:hover { border-color: var(--border-strong); }',
      '.mp-strat-pill.is-recommended { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); }',
      '.mp-check-label { display: inline-flex; align-items: center; gap: 7px; font-size: 12.5px; color: var(--text-secondary); cursor: pointer; user-select: none; }',
      '.mp-check-label input[type="checkbox"] { accent-color: var(--accent); width: 15px; height: 15px; cursor: pointer; }',

      /* Merge Sections, Auto-Union Chips, Conflict Cards */
      '.mp-union-grid { display: flex; flex-wrap: wrap; gap: 8px; }',
      '.mp-union-chip { display: inline-flex; align-items: center; gap: 8px; padding: 6px 11px; border-radius: 8px; background: var(--bg-inset); border: 1px solid var(--border-default); font-size: 12px; color: var(--text-primary); cursor: pointer; user-select: none; }',
      '.mp-union-chip.is-included { border-color: var(--emerald-border); background: var(--emerald-soft); }',
      '.mp-union-chip.is-excluded { opacity: 0.58; }',
      '.mp-conflict-list { display: flex; flex-direction: column; gap: 14px; }',
      '.mp-conflict-card { background: var(--bg-inset); border: 1px solid var(--border-strong); border-radius: 10px; padding: 16px 18px; display: flex; flex-direction: column; gap: 12px; }',
      '.mp-conflict-card.is-unresolved { border-left: 3px solid var(--amber); }',
      '.mp-conflict-card.is-resolved { border-left: 3px solid var(--emerald); }',
      '.mp-conflict-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }',
      '.mp-conflict-title { font-family: var(--font-mono); font-size: 13px; font-weight: 600; color: var(--text-primary); display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',

      /* Side-by-Side Field Diff Table */
      '.mp-diff-grid { display: grid; grid-template-columns: minmax(110px, 160px) minmax(0, 1fr) minmax(0, 1fr); gap: 1px; background: var(--border-default); border: 1px solid var(--border-default); border-radius: 8px; overflow: hidden; font-family: var(--font-mono); font-size: 11.5px; }',
      '@media (max-width: 780px) { .mp-diff-grid { grid-template-columns: 1fr; } }',
      '.mp-diff-cell { background: var(--bg-card); padding: 8px 10px; overflow-x: auto; white-space: pre-wrap; word-break: break-all; color: var(--text-primary); }',
      '.mp-diff-cell.is-head { background: var(--bg-elevated); color: var(--text-muted); font-weight: 600; font-size: 11px; }',
      '.mp-diff-cell.is-key { color: var(--text-secondary); font-weight: 500; background: var(--bg-inset); }',
      '.mp-diff-cell.is-changed-a { color: var(--amber); }',
      '.mp-diff-cell.is-changed-b { color: var(--accent); }',

      /* Line Diff Preview */
      '.mp-linediff { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 8px; padding: 10px 12px; font-family: var(--font-mono); font-size: 11.5px; line-height: 1.55; max-height: 230px; overflow: auto; }',
      '.mp-diff-line { white-space: pre-wrap; word-break: break-all; padding: 1px 6px; border-radius: 4px; }',
      '.mp-diff-line.is-add { color: var(--emerald); background: var(--emerald-soft); }',
      '.mp-diff-line.is-del { color: var(--rose); background: var(--rose-soft); }',
      '.mp-diff-line.is-skip { color: var(--text-muted); font-style: italic; padding: 3px 6px; }',

      /* Decision Buttons & Inline Editor */
      '.mp-decision-bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.mp-dec-btn { height: 30px; padding: 0 11px; border-radius: 6px; font-size: 12px; font-weight: 500; border: 1px solid var(--border-default); background: var(--bg-card); color: var(--text-primary); display: inline-flex; align-items: center; gap: 5px; transition: all 130ms ease; }',
      '.mp-dec-btn:hover { border-color: var(--border-strong); background: var(--bg-elevated); }',
      '.mp-dec-btn.is-selected { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); font-weight: 600; }',
      '.mp-inline-editor { display: flex; flex-direction: column; gap: 8px; padding-top: 8px; border-top: 1px dashed var(--border-default); }',
      '.mp-inline-editor textarea { width: 100%; min-height: 150px; font-family: var(--font-mono); font-size: 12px; background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 8px; padding: 10px 12px; color: var(--text-primary); resize: vertical; }',

      /* Sticky Commit & Apply Footer */
      '.mp-footer-bar { position: sticky; bottom: 0; z-index: 8; background: var(--bg-card); border: 1px solid var(--border-strong); border-radius: 12px; padding: 14px 20px; display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; }',
      '.mp-footer-stats { font-family: var(--font-mono); font-size: 12.5px; color: var(--text-primary); display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }',
      '.mp-footer-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',

      /* Tab 2: 3 Ingest Cards + Dropzone + MCP Injection + File Browser + GitHub */
      '.mp-ingest-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; align-items: stretch; }',
      '@media (max-width: 1120px) { .mp-ingest-grid { grid-template-columns: 1fr; } }',
      '.mp-dropzone { border: 1.5px dashed var(--border-strong); border-radius: 10px; padding: 20px 14px; text-align: center; background: var(--bg-inset); display: flex; flex-direction: column; align-items: center; gap: 8px; transition: border-color 140ms ease, background 140ms ease; }',
      '.mp-dropzone.is-dragover { border-color: var(--accent); background: var(--accent-soft); }',
      '.mp-mcp-checklist { max-height: 210px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; padding: 8px; border-radius: 8px; background: var(--bg-inset); border: 1px solid var(--border-default); }',
      '.mp-mcp-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 8px; border-radius: 6px; background: var(--bg-card); border: 1px solid var(--border-default); font-size: 12px; }',
      '.mp-search-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }',
      '.mp-search-box { position: relative; flex: 1; min-width: 220px; max-width: 380px; }',
      '.mp-search-box .material-symbols-outlined { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); font-size: 16px; color: var(--text-muted); pointer-events: none; }',
      '.mp-search-box .wb-input { padding-left: 34px; width: 100%; }',
      '.mp-gh-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }',
      '@media (max-width: 960px) { .mp-gh-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }',
      '@media (max-width: 560px) { .mp-gh-grid { grid-template-columns: 1fr; } }',

      /* Tab 3: Native WebDAV Slice Chips & CLI Commands */
      '.mp-slice-grid { display: flex; flex-wrap: wrap; gap: 8px; }',
      '.mp-slice-chip { height: 32px; padding: 0 11px; border-radius: 7px; font-family: var(--font-mono); font-size: 12px; background: var(--bg-inset); border: 1px solid var(--border-default); color: var(--text-secondary); display: inline-flex; align-items: center; gap: 6px; transition: all 130ms ease; }',
      '.mp-slice-chip:hover { border-color: var(--border-strong); color: var(--text-primary); }',
      '.mp-slice-chip.is-on { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); font-weight: 600; }',
      '.mp-cli-list { display: flex; flex-direction: column; gap: 10px; }',
      '.mp-cli-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 14px; border-radius: 8px; background: var(--bg-inset); border: 1px solid var(--border-default); }',
      '.mp-cli-code { font-family: var(--font-mono); font-size: 12px; color: var(--text-primary); overflow-x: auto; white-space: pre; flex: 1; min-width: 0; }',
      '.mp-cli-label { font-size: 11px; color: var(--text-muted); margin-bottom: 3px; }',

      /* Tab 4: Snapshot Cards */
      '.mp-snap-list { display: flex; flex-direction: column; gap: 12px; }',
      '.mp-snap-row { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 10px; padding: 16px 18px; display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; transition: border-color 140ms ease; }',
      '.mp-snap-row:hover { border-color: var(--border-strong); }',
      '.mp-snap-meta { display: flex; flex-direction: column; gap: 6px; min-width: 240px; flex: 1; }',
      '.mp-snap-pills { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
      '.mp-snap-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',

      /* Live Transfer / Parse Progress Banner & Skill Library Bridge */
      '.mp-progress-slot:empty { display: none; }',
      '.mp-progress-banner { background: var(--bg-card); border: 1px solid var(--accent-border); border-radius: 10px; padding: 12px 16px; display: flex; flex-direction: column; gap: 8px; }',
      'html[data-theme="light"] .mp-progress-banner { box-shadow: 0 1px 3px rgba(15, 23, 42, 0.05); }',
      '.mp-progress-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }',
      '.mp-progress-title { font-size: 13px; font-weight: 600; color: var(--text-primary); display: flex; align-items: center; gap: 7px; }',
      '.mp-progress-pct { font-family: var(--font-mono); font-size: 12.5px; font-weight: 600; color: var(--accent); font-variant-numeric: tabular-nums; }',
      '.mp-progress-track { width: 100%; height: 7px; border-radius: 999px; background: var(--bg-inset); border: 1px solid var(--border-default); overflow: hidden; }',
      '.mp-progress-fill { height: 100%; border-radius: 999px; background: var(--accent); transition: width 180ms ease; }',
      '.mp-progress-detail { font-family: var(--font-mono); font-size: 11.5px; color: var(--text-secondary); }',
      '.mp-skill-bridge { padding: 10px 12px; border-radius: 8px; background: var(--violet-soft); border: 1px solid var(--violet-border); display: flex; flex-direction: column; gap: 8px; }'
    ].join('\n');
    document.head.appendChild(style);
  }

  /* ==========================================================================
     Sidebar Badge Live Sync Helper
     ========================================================================== */

  function computeBadgeSpec() {
    if (badgeCache.unresolvedConflicts > 0) {
      return { text: badgeCache.unresolvedConflicts + ' 冲突', tone: 'amber' };
    }
    return {
      text: badgeCache.hasMaster ? ('v' + (badgeCache.masterRevision || 1)) : 'WebDAV',
      tone: 'emerald'
    };
  }

  function syncSidebarBadgeDom() {
    if (!global.document) return;
    var navBtn = document.querySelector('[data-nav-page="magpie-sync"]');
    if (!navBtn) return;
    var spec = computeBadgeSpec();
    var existing = navBtn.querySelector('.wb-nav-badge');
    if (!existing) {
      existing = document.createElement('span');
      navBtn.appendChild(existing);
    }
    existing.className = 'wb-nav-badge wb-badge-' + spec.tone;
    existing.textContent = spec.text;
  }

  function loadPersistedDeployerUrl() {
    try {
      var v = global.localStorage && global.localStorage.getItem(DEPLOYER_URL_STORAGE_KEY);
      if (v && /^https?:\/\//i.test(v.trim())) return v.trim();
    } catch (_) {}
    return DEFAULT_DEPLOYER_URL;
  }

  function savePersistedDeployerUrl(url) {
    try {
      if (global.localStorage) global.localStorage.setItem(DEPLOYER_URL_STORAGE_KEY, String(url || '').trim());
    } catch (_) {}
  }

  function loadPersistedGithubCfg() {
    var def = { ownerRepo: 'pytorchzero/magpie-private-backup', branch: 'main', folder: 'magpie-sync', token: '' };
    try {
      var raw = global.localStorage && global.localStorage.getItem(GITHUB_CFG_STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return {
            ownerRepo: String(parsed.ownerRepo || def.ownerRepo),
            branch: String(parsed.branch || def.branch),
            folder: String(parsed.folder || def.folder),
            token: String(parsed.token || '')
          };
        }
      }
    } catch (_) {}
    return def;
  }

  function savePersistedGithubCfg(cfg) {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(GITHUB_CFG_STORAGE_KEY, JSON.stringify({
          ownerRepo: cfg.ownerRepo || '',
          branch: cfg.branch || 'main',
          folder: cfg.folder || 'magpie-sync',
          // Only persist ${VAULT.*} placeholder tokens in localStorage, never raw PATs
          token: /^\$\{VAULT\.[A-Z0-9_]+\}$/.test(String(cfg.token || '').trim()) ? String(cfg.token).trim() : ''
        }));
      }
    } catch (_) {}
  }

  function parseOwnerRepoInput(rawOwnerRepo, fallbackFolder) {
    var s = String(rawOwnerRepo || '').trim()
      .replace(/^github:\/\//i, '')
      .replace(/^https?:\/\/github\.com\//i, '')
      .replace(/\.git$/i, '')
      .replace(/^\/+|\/+$/g, '');
    var parts = s.split('/').filter(Boolean);
    var owner = parts[0] || '';
    var repo = parts[1] || '';
    var extraFolder = parts.length > 2 ? parts.slice(2).join('/') : '';
    return {
      owner: owner,
      repo: repo,
      folder: normPath(fallbackFolder || extraFolder || 'magpie-sync')
    };
  }

  /* ==========================================================================
     Page Mount & Interactive Controller
     ========================================================================== */

  function mountMagpieSync(container, ctx) {
    injectStyles();
    var isUnmounted = false;

    var initialSlices = {};
    WEBDAV_SLICES.forEach(function (sl) {
      initialSlices[sl.id] = Boolean(sl.recommended);
    });

    var ghInit = loadPersistedGithubCfg();
    var initRoute = (ctx && ctx.routeParams) || {};
    var activeSrvInit = resolveTargetServer(ctx, initRoute.serverId);

    var uiState = {
      targetServerId: activeSrvInit ? activeSrvInit.id : '',
      activeTab: ['merge', 'repo', 'webdav', 'history'].indexOf(initRoute.tab) >= 0 ? initRoute.tab : 'merge',
      userPickedTab: Boolean(initRoute.tab),
      loadingOverview: false,
      busyAction: false,

      // Overview & Snapshot Cache
      overview: {
        webdavUrl: computeWebdavBaseUrl(ctx, activeSrvInit),
        master: null,
        snapshots: [],
        webdavFiles: [],
        webdavHistory: []
      },
      snapshotFilesCache: {}, // id ('master' | snapId) -> normalized snapshot with files
      localTempSnapshot: null, // { id: LOCAL_TEMP_ID, deviceName, label, configDir, createdAt, files, summary }

      // Tab 1: Semantic Merge Workbench
      baseId: 'master',
      incomingId: '',
      loadingCompare: false,
      mergePlan: null,
      mergeUi: {
        protectMachineKeys: true,
        toggles: {},
        choices: {},
        revealedSecrets: {},
        openEditors: {},
        editorDrafts: {},
        editorErrors: {}
      },

      // Tab 2: Multi-Machine Repo, Local Deployer, Dropzone, MCP Inject, File Browser, GitHub
      deployerUrl: loadPersistedDeployerUrl(),
      localScanDevice: 'Local-Workstation',
      localScanLabel: '本机 ~/.config/magpie 采集快照',
      localIncludeSignins: false,
      localIncludeSkills: false,
      localSkillsSummary: null,
      lastSkillsImportResult: null,
      transferProgress: null,
      uploadDeviceName: 'Win11-Workstation',
      uploadLabel: '拖拽上传配置/自定义备份',
      uploadFolderPrefix: '',
      uploadJumpToMerge: true,
      stagedUploadFiles: [],
      mcpInjectSelected: { '__super_gateway__': true },
      mcpInjectInitialized: false,
      masterSearch: '',
      masterCatFilter: 'all',
      githubOwnerRepo: ghInit.ownerRepo,
      githubBranch: ghInit.branch,
      githubFolder: ghInit.folder,
      githubToken: ghInit.token,
      githubTokenRevealed: false,

      // Tab 3: Native WebDAV CLI Generator
      webdavSlices: initialSlices,
      webdavAuto: '15',
      webdavFollow: 'off',
      webdavUser: 'magpie',

      // Tab 4: History Filters
      historySearch: '',
      historyDeviceFilter: 'all'
    };

    function getTargetServer() {
      return resolveTargetServer(ctx, uiState.targetServerId);
    }

    function formatCountNumber(n) {
      var v = Math.max(0, Math.floor(Number(n) || 0));
      try {
        return v.toLocaleString('en-US');
      } catch (_) {
        return String(v);
      }
    }

    function buildTransferProgressHtml(prog) {
      if (!prog || !prog.active) return '';
      var pct = Math.max(0, Math.min(100, Math.round(Number(prog.percent) || 0)));
      return (
        '<div class="mp-progress-banner">' +
          '<div class="mp-progress-head">' +
            '<div class="mp-progress-title">' +
              '<span class="material-symbols-outlined wb-spin" style="font-size:16px;color:var(--accent)">sync</span>' +
              '<span data-mp-prog-title>' + esc(prog.title || '正在增量同步配置…') + '</span>' +
            '</div>' +
            '<span class="mp-progress-pct" data-mp-prog-pct>' + pct + '%</span>' +
          '</div>' +
          '<div class="mp-progress-track">' +
            '<div class="mp-progress-fill" data-mp-prog-fill style="width:' + pct + '%"></div>' +
          '</div>' +
          '<div class="mp-progress-detail" data-mp-prog-detail>' + esc(prog.detail || '准备传输中…') + '</div>' +
        '</div>'
      );
    }

    function setTransferProgressInPlace(nextProg) {
      uiState.transferProgress = nextProg && nextProg.active ? nextProg : null;
      if (isUnmounted || !container) return;
      var slot = container.querySelector('[data-mp-progress-slot]');
      if (!slot) return;
      if (!uiState.transferProgress) {
        slot.innerHTML = '';
        return;
      }
      var pct = Math.max(0, Math.min(100, Math.round(Number(uiState.transferProgress.percent) || 0)));
      var titleEl = slot.querySelector('[data-mp-prog-title]');
      var pctEl = slot.querySelector('[data-mp-prog-pct]');
      var fillEl = slot.querySelector('[data-mp-prog-fill]');
      var detailEl = slot.querySelector('[data-mp-prog-detail]');
      if (titleEl && pctEl && fillEl && detailEl) {
        titleEl.textContent = uiState.transferProgress.title || '正在增量同步配置…';
        pctEl.textContent = pct + '%';
        fillEl.style.width = pct + '%';
        detailEl.textContent = uiState.transferProgress.detail || '';
      } else {
        slot.innerHTML = buildTransferProgressHtml(uiState.transferProgress);
        if (global.MCPRelayIcons && typeof global.MCPRelayIcons.hydrate === 'function') {
          global.MCPRelayIcons.hydrate(slot);
        }
      }
    }

    function makeTransferProgressCallback(titleText) {
      return function (info) {
        if (!info || isUnmounted) return;
        var pct = Math.max(1, Math.min(100, Math.round(Number(info.percent) || 0)));
        var detail = String(info.detail || '');
        if (!detail) {
          if (info.phase === 'hashing') {
            detail = '正在解析文件 ' + formatCountNumber(info.done || 0) + ' / ' + formatCountNumber(info.total || 0) + '...';
          } else if (info.phase === 'checking') {
            detail = '正在与远端仓库比对 ' + formatCountNumber(info.totalFiles || 0) + ' 个文件的 SHA-256 指纹…';
          } else if (info.phase === 'uploading') {
            if (info.totalChunks > 0) {
              var segs = ['增量同步批次 ' + (info.chunkIndex || 1) + '/' + info.totalChunks];
              if (info.reusedCount > 0) {
                segs.push('已秒级复用 ' + formatCountNumber(info.reusedCount) + ' 个未变更文件');
              }
              segs.push('Gzip 压缩稳传 ' + pct + '%' + (info.wireBytesSent ? (' (' + formatBytes(info.wireBytesSent) + ')') : ''));
              detail = segs.join(' · ');
            } else if (info.reusedCount > 0) {
              detail = '已秒级复用全部 ' + formatCountNumber(info.reusedCount) + ' 个未变更文件 · 0 字节重复上传';
            } else {
              detail = 'Gzip 压缩稳传 ' + pct + '%' + (info.wireBytesSent ? (' (' + formatBytes(info.wireBytesSent) + ')') : '');
            }
          } else if (info.phase === 'committing') {
            var cParts = [];
            if (info.reusedCount > 0) {
              cParts.push('已秒级复用 ' + formatCountNumber(info.reusedCount) + ' 个未变更文件');
            }
            cParts.push('正在原子写入快照清单 ' + pct + '%');
            detail = cParts.join(' · ');
          } else if (info.phase === 'done') {
            detail = '增量同步完成 100%' + (info.wireBytesSent ? (' · 实传 ' + formatBytes(info.wireBytesSent)) : '');
          }
        }
        setTransferProgressInPlace({
          active: true,
          title: titleText,
          percent: pct,
          detail: detail
        });
      };
    }

    function updateBadgeFromCurrentState() {
      var master = uiState.overview.master;
      var compiled = compileMergedPlan(uiState.mergePlan, uiState.mergeUi);
      badgeCache.hasMaster = Boolean(master);
      badgeCache.masterRevision = master ? (master.revision || 1) : 1;
      badgeCache.unresolvedConflicts = uiState.mergePlan ? compiled.stats.unresolvedConflicts : 0;
      syncSidebarBadgeDom();
      return compiled;
    }

    function ensureMcpSelectionDefaults() {
      var st = ctx.store.getState();
      var srv = getTargetServer();
      var mcps = (st.mcps || []).filter(function (m) {
        return !srv || m.serverId === srv.id;
      });
      if (!uiState.mcpInjectInitialized) {
        uiState.mcpInjectSelected = { '__super_gateway__': true };
        mcps.forEach(function (m) {
          if (m.status === 'running') uiState.mcpInjectSelected[m.id] = true;
        });
        uiState.mcpInjectInitialized = true;
      }
    }

    function getSnapshotMetaById(id) {
      if (!id) return null;
      if (id === LOCAL_TEMP_ID) return uiState.localTempSnapshot;
      if (id === 'master') return uiState.overview.master;
      return uiState.overview.snapshots.find(function (s) { return s.id === id; }) || null;
    }

    function fetchSnapshotWithFilesCached(id, forceRefresh) {
      if (!id) return Promise.reject(new Error('未选择配置源'));
      if (id === LOCAL_TEMP_ID) {
        if (uiState.localTempSnapshot) return Promise.resolve(uiState.localTempSnapshot);
        return Promise.reject(new Error('当前暂无本机临时扫描/拖入快照'));
      }
      if (!forceRefresh && uiState.snapshotFilesCache[id] && Array.isArray(uiState.snapshotFilesCache[id].files)) {
        return Promise.resolve(uiState.snapshotFilesCache[id]);
      }
      var meta = getSnapshotMetaById(id);
      if (!forceRefresh && meta && Array.isArray(meta.files) && meta.files.length > 0) {
        uiState.snapshotFilesCache[id] = meta;
        return Promise.resolve(meta);
      }
      var srv = getTargetServer();
      return apiFetchSnapshot(ctx, srv, id).then(function (res) {
        var snap = res.snapshot;
        uiState.snapshotFilesCache[id] = snap;
        if (id === 'master' && snap) {
          uiState.overview.master = snap;
        }
        return snap;
      });
    }

    function runSemanticComparison(opts) {
      var options = opts || {};
      if (!uiState.baseId || !uiState.incomingId) {
        uiState.mergePlan = null;
        renderAll();
        return Promise.resolve();
      }
      if (uiState.baseId === uiState.incomingId) {
        if (!options.silent) ctx.ui.toast('基准配置 A 与待合并配置 B 相同，请选择两个不同来源进行对比', 'info', 2600);
      }

      uiState.loadingCompare = true;
      renderAll();

      return Promise.all([
        fetchSnapshotWithFilesCached(uiState.baseId, Boolean(options.force)),
        fetchSnapshotWithFilesCached(uiState.incomingId, Boolean(options.force))
      ]).then(function (pair) {
        if (isUnmounted) return;
        uiState.loadingCompare = false;
        var srcA = pair[0];
        var srcB = pair[1];
        var plan = buildFullMergePlan(srcA, srcB);
        var initDec = initializeMergeDecisions(plan, uiState.mergeUi.protectMachineKeys);
        uiState.mergePlan = plan;
        uiState.mergeUi.toggles = initDec.toggles;
        uiState.mergeUi.choices = initDec.choices;
        uiState.mergeUi.openEditors = {};
        uiState.mergeUi.editorDrafts = {};
        uiState.mergeUi.editorErrors = {};
        updateBadgeFromCurrentState();
        renderAll();
      }).catch(function (err) {
        if (isUnmounted) return;
        uiState.loadingCompare = false;
        uiState.mergePlan = null;
        updateBadgeFromCurrentState();
        renderAll();
        if (!options.silent) {
          ctx.ui.toast('加载快照对比数据失败: ' + (err && err.message ? err.message : String(err)), 'error', 3600);
        }
      });
    }

    function loadOverviewAndHydrate(opts) {
      var options = opts || {};
      var srv = getTargetServer();
      uiState.loadingOverview = true;
      if (!options.skipInitialRender) renderAll();

      return apiFetchOverview(ctx, srv).then(function (ov) {
        if (isUnmounted) return;
        uiState.loadingOverview = false;
        uiState.overview = ov;
        if (options.clearCache) {
          uiState.snapshotFilesCache = {};
        }
        if (ov.master && Array.isArray(ov.master.files) && ov.master.files.length > 0) {
          uiState.snapshotFilesCache['master'] = ov.master;
        } else if (ov.master && !uiState.snapshotFilesCache['master']) {
          // Warm Cloud Master file cache in background so Tab 2 browser & Metric 2 summary are instant
          fetchSnapshotWithFilesCached('master', false).then(function () {
            if (!isUnmounted) renderAll();
          }).catch(function () {});
        }

        var snaps = ov.snapshots || [];
        // Default tab selection per spec: Tab 1 (merge) when >=2 snapshots exist (or master + snapshot)
        if (!uiState.userPickedTab) {
          if (snaps.length >= 2 || (ov.master && snaps.length >= 1)) {
            uiState.activeTab = 'merge';
          } else {
            uiState.activeTab = 'repo';
          }
        }

        // Ensure valid source pickers
        var validIds = {};
        if (ov.master) validIds['master'] = 1;
        if (uiState.localTempSnapshot) validIds[LOCAL_TEMP_ID] = 1;
        snaps.forEach(function (s) { validIds[s.id] = 1; });

        if (!validIds[uiState.baseId]) {
          uiState.baseId = ov.master ? 'master' : (snaps[1] ? snaps[1].id : (snaps[0] ? snaps[0].id : ''));
        }
        if (!validIds[uiState.incomingId] || uiState.incomingId === uiState.baseId) {
          if (uiState.localTempSnapshot && uiState.baseId !== LOCAL_TEMP_ID) {
            uiState.incomingId = LOCAL_TEMP_ID;
          } else {
            var candidate = snaps.find(function (s) { return s.id !== uiState.baseId; });
            uiState.incomingId = candidate ? candidate.id : (snaps[0] ? snaps[0].id : '');
          }
        }

        updateBadgeFromCurrentState();
        if (uiState.baseId && uiState.incomingId && uiState.baseId !== uiState.incomingId && (!uiState.mergePlan || options.autoRecompare)) {
          return runSemanticComparison({ silent: true, force: Boolean(options.clearCache) });
        }
        renderAll();
      }).catch(function (err) {
        if (isUnmounted) return;
        uiState.loadingOverview = false;
        renderAll();
        if (!options.silent) {
          ctx.ui.toast('获取 Magpie 同步概览失败: ' + (err && err.message ? err.message : String(err)), 'error', 3600);
        }
      });
    }

    /* ========================================================================
       Renderers: Top Bar, 4-Metric Strip, 4 Sub-Tabs
       ======================================================================== */

    function renderTopServerBar(state) {
      var servers = (state && Array.isArray(state.servers)) ? state.servers : [];
      var curSrv = getTargetServer();
      var optionsHtml = servers.map(function (s) {
        var sel = curSrv && s.id === curSrv.id ? ' selected' : '';
        return '<option value="' + esc(s.id) + '"' + sel + '>' + esc(s.name + ' (' + (s.host || 'local') + ':' + (s.gatewayPort || 8443) + ')') + '</option>';
      }).join('');

      return (
        '<div class="mp-top-bar">' +
          '<div class="mp-top-left">' +
            '<span class="wb-badge wb-badge-cyan"><span class="material-symbols-outlined" style="font-size:14px">merge</span>Magpie 多机配置同步与冲突合并中心</span>' +
            '<span class="wb-text-secondary" style="font-size:12.5px">支持 providers / library / plugins / applied 语义级无损并集、内置 WebDAV 防覆盖网关与任意文件远程备份</span>' +
          '</div>' +
          '<div class="mp-top-right">' +
            (servers.length > 0
              ? '<label class="wb-text-muted" style="font-size:12px">目标同步节点</label>' +
                '<select class="wb-select wb-select-sm mp-inline-select" data-mp-server-select>' + optionsHtml + '</select>'
              : '') +
            '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-mp-action="refresh-overview">' +
              '<span class="material-symbols-outlined' + (uiState.loadingOverview ? ' wb-spin' : '') + '">sync</span>' +
              '<span>刷新同步库</span>' +
            '</button>' +
          '</div>' +
        '</div>'
      );
    }

    function renderMetricStrip(compiled) {
      var ov = uiState.overview;
      var master = (uiState.snapshotFilesCache['master']) || ov.master;
      var mSum = master ? summarizeMagpieFiles(master.files, master) : null;
      var snaps = ov.snapshots || [];

      var deviceSet = {};
      snaps.forEach(function (s) {
        if (s.deviceName) deviceSet[s.deviceName] = 1;
      });
      var distinctDevices = Object.keys(deviceSet).length;
      var latestSnap = snaps[0] || null;

      var unresolved = uiState.mergePlan ? compiled.stats.unresolvedConflicts : 0;
      var autoMerged = uiState.mergePlan ? compiled.stats.autoUnionEnabled : 0;
      var resolved = uiState.mergePlan ? compiled.stats.resolvedConflicts : 0;
      var totalConf = uiState.mergePlan ? compiled.stats.totalConflicts : 0;

      return (
        '<div class="mp-metric-strip">' +
          '<div class="mp-metric-item">' +
            '<div class="mp-metric-label"><span class="material-symbols-outlined" style="font-size:15px">cloud_done</span>内置 WebDAV 同步网关</div>' +
            '<div class="mp-metric-val is-emerald">' +
              '<span>/webdav/ 就绪</span>' +
              '<span class="wb-badge wb-badge-emerald">' + ov.webdavFiles.length + ' 加密文件</span>' +
            '</div>' +
            '<div class="mp-metric-sub" title="' + esc(ov.webdavUrl) + '">防覆盖历史备份: ' + ov.webdavHistory.length + ' 份 · ' + esc(ov.webdavUrl) + '</div>' +
          '</div>' +

          '<div class="mp-metric-item">' +
            '<div class="mp-metric-label"><span class="material-symbols-outlined" style="font-size:15px">hub</span>云端合并主库</div>' +
            '<div class="mp-metric-val is-accent">' +
              '<span>' + (master ? ('v' + (master.revision || 1)) : '未初始化') + '</span>' +
              (mSum ? '<span class="wb-badge wb-badge-neutral">' + mSum.fileCount + ' 文件 · ' + esc(formatBytes(mSum.totalBytes)) + '</span>' : '') +
            '</div>' +
            '<div class="mp-metric-sub">' +
              (mSum
                ? (mSum.providersCount + ' Providers · ' + mSum.mcpCount + ' MCP · ' + mSum.skillsCount + ' Skills' + (mSum.customFilesCount ? (' · ' + mSum.customFilesCount + ' 自定义') : ''))
                : '上传首个设备快照或提交合并即可创建主库') +
            '</div>' +
          '</div>' +

          '<div class="mp-metric-item">' +
            '<div class="mp-metric-label"><span class="material-symbols-outlined" style="font-size:15px">devices</span>多机备份快照</div>' +
            '<div class="mp-metric-val">' +
              '<span>' + snaps.length + ' 个快照</span>' +
              '<span class="wb-badge wb-badge-cyan">' + distinctDevices + ' 台设备</span>' +
            '</div>' +
            '<div class="mp-metric-sub">' +
              (latestSnap
                ? ('最近: ' + esc(latestSnap.deviceName) + ' · ' + esc(formatRelTime(latestSnap.createdAt)))
                : '暂无历史设备快照') +
            '</div>' +
          '</div>' +

          '<div class="mp-metric-item">' +
            '<div class="mp-metric-label"><span class="material-symbols-outlined" style="font-size:15px">difference</span>合并工作台状态</div>' +
            '<div class="mp-metric-val ' + (unresolved > 0 ? 'is-amber' : 'is-emerald') + '">' +
              '<span>' + (uiState.mergePlan ? (unresolved > 0 ? (unresolved + ' 项待决策') : '0 冲突 · 可提交') : '等待选择比对源') + '</span>' +
            '</div>' +
            '<div class="mp-metric-sub">' +
              (uiState.mergePlan
                ? ('已自动并集 ' + autoMerged + ' 项 · 已决策 ' + resolved + ' / ' + totalConf + ' 冲突')
                : '在「冲突对比与智能合并」选择 A / B 快照') +
            '</div>' +
          '</div>' +
        '</div>'
      );
    }

    function renderSubTabs(compiled) {
      var ov = uiState.overview;
      var master = uiState.snapshotFilesCache['master'] || ov.master;
      var masterCount = master && master.summary ? master.summary.fileCount : 0;
      var unresolved = uiState.mergePlan ? compiled.stats.unresolvedConflicts : 0;

      var tabs = [
        {
          id: 'merge',
          icon: 'merge',
          label: '冲突对比与智能合并',
          count: uiState.mergePlan ? (unresolved > 0 ? (unresolved + ' 冲突') : '就绪') : null
        },
        {
          id: 'repo',
          icon: 'backup',
          label: '多机配置与任意文件备份库',
          count: masterCount > 0 ? (masterCount + ' 文件') : null
        },
        {
          id: 'webdav',
          icon: 'cloud_sync',
          label: '原生 WebDAV 策略直连',
          count: String(ov.webdavFiles.length)
        },
        {
          id: 'history',
          icon: 'history',
          label: '多机快照与合并历史',
          count: String((ov.snapshots || []).length)
        }
      ];

      return (
        '<div class="mp-subtabs" role="tablist">' +
          tabs.map(function (t) {
            var active = uiState.activeTab === t.id;
            return (
              '<button type="button" role="tab" aria-selected="' + (active ? 'true' : 'false') + '" class="mp-subtab' + (active ? ' is-active' : '') + '" data-mp-tab="' + t.id + '">' +
                '<span class="material-symbols-outlined" style="font-size:17px">' + t.icon + '</span>' +
                '<span>' + esc(t.label) + '</span>' +
                (t.count !== null ? '<span class="mp-subtab-count">' + esc(t.count) + '</span>' : '') +
              '</button>'
            );
          }).join('') +
        '</div>'
      );
    }

    /* ========================================================================
       Tab 1 Renderer: Conflict Comparison & Smart Semantic Merge Workbench
       ======================================================================== */

    function buildSourceOptionsHtml(selectedId, allowMasterFirst) {
      var ov = uiState.overview;
      var opts = [];
      if (allowMasterFirst && ov.master) {
        opts.push({
          id: 'master',
          text: '云端主库 (Master v' + (ov.master.revision || 1) + ') · ' + (ov.master.deviceName || 'Cloud')
        });
      }
      if (uiState.localTempSnapshot) {
        var lt = uiState.localTempSnapshot;
        opts.push({
          id: LOCAL_TEMP_ID,
          text: '[本机临时快照] ' + lt.deviceName + ' · ' + lt.files.length + ' 文件 (' + lt.label + ')'
        });
      }
      (ov.snapshots || []).forEach(function (s) {
        opts.push({
          id: s.id,
          text: '[' + s.deviceName + '] ' + s.label + ' (' + formatRelTime(s.createdAt) + ')'
        });
      });
      if (!allowMasterFirst && ov.master) {
        opts.push({
          id: 'master',
          text: '云端主库 (Master v' + (ov.master.revision || 1) + ')'
        });
      }
      if (opts.length === 0) {
        return '<option value="">（暂无可用快照，请先扫描本机或上传备份）</option>';
      }
      return opts.map(function (o) {
        return '<option value="' + esc(o.id) + '"' + (o.id === selectedId ? ' selected' : '') + '>' + esc(o.text) + '</option>';
      }).join('');
    }

    function renderSemanticItemConflictCard(it) {
      var mUi = uiState.mergeUi;
      var dec = mUi.choices[it.uid] || null;
      var curChoice = dec ? dec.choice : '';
      var isResolved = Boolean(curChoice);
      var revealed = Boolean(mUi.revealedSecrets[it.uid]);
      var editorOpen = Boolean(mUi.openEditors[it.uid]);
      var hasSecrets = false;

      var diffRowsHtml = '';
      if (Array.isArray(it.fieldDiffs) && it.fieldDiffs.length > 0) {
        var changedRows = it.fieldDiffs.filter(function (r) { return !r.same; });
        it.fieldDiffs.forEach(function (r) { if (r.isSecret) hasSecrets = true; });
        diffRowsHtml =
          '<div class="mp-diff-grid">' +
            '<div class="mp-diff-cell is-head">字段</div>' +
            '<div class="mp-diff-cell is-head">基准 A (' + esc((uiState.mergePlan.sourceA && uiState.mergePlan.sourceA.deviceName) || 'A') + ')</div>' +
            '<div class="mp-diff-cell is-head">待合并 B (' + esc((uiState.mergePlan.sourceB && uiState.mergePlan.sourceB.deviceName) || 'B') + ')</div>' +
            changedRows.map(function (r) {
              return (
                '<div class="mp-diff-cell is-key">' +
                  esc(r.key) +
                  (r.isSecret ? ' <span class="wb-badge wb-badge-amber" style="font-size:9.5px;padding:0 5px">密钥脱敏</span>' : '') +
                '</div>' +
                '<div class="mp-diff-cell is-changed-a">' + esc(formatCompactValue(r.valA, r.key, revealed)) + '</div>' +
                '<div class="mp-diff-cell is-changed-b">' + esc(formatCompactValue(r.valB, r.key, revealed)) + '</div>'
              );
            }).join('') +
          '</div>';
      } else {
        hasSecrets = isSecretField(it.key, it.valA) || isSecretField(it.key, it.valB);
        diffRowsHtml =
          '<div class="mp-diff-grid">' +
            '<div class="mp-diff-cell is-head">配置项</div>' +
            '<div class="mp-diff-cell is-head">基准 A</div>' +
            '<div class="mp-diff-cell is-head">待合并 B</div>' +
            '<div class="mp-diff-cell is-key">' + esc(it.key) + '</div>' +
            '<div class="mp-diff-cell is-changed-a">' + esc(formatCompactValue(it.valA, it.key, revealed)) + '</div>' +
            '<div class="mp-diff-cell is-changed-b">' + esc(formatCompactValue(it.valB, it.key, revealed)) + '</div>' +
          '</div>';
      }

      var statusBadge = '';
      if (dec && dec.autoTag === 'lww') {
        statusBadge = '<span class="wb-badge wb-badge-emerald"><span class="material-symbols-outlined" style="font-size:13px">history</span>LWW 最新时间: 已自动选 ' + (curChoice === 'b' ? 'B' : 'A') + '</span>';
      } else if (dec && dec.autoTag === 'machine-shield') {
        statusBadge = '<span class="wb-badge wb-badge-violet"><span class="material-symbols-outlined" style="font-size:13px">shield_lock</span>本机标识保护: 保留 A</span>';
      } else if (isResolved) {
        var labelMap = { a: '已选 A', b: '已选 B', hybrid: '保留 A 密钥 + B 模型路由', custom: '自定义 JSON' };
        statusBadge = '<span class="wb-badge wb-badge-emerald"><span class="material-symbols-outlined" style="font-size:13px">check_circle</span>' + esc(labelMap[curChoice] || '已决策') + '</span>';
      } else {
        statusBadge = '<span class="wb-badge wb-badge-amber"><span class="material-symbols-outlined" style="font-size:13px">warning</span>待手动决策</span>';
      }

      var lwwMetaHtml = '';
      if (it.isAppliedLww && (it.atStrA || it.atStrB)) {
        lwwMetaHtml =
          '<div class="wb-text-secondary" style="font-size:11.5px;font-family:var(--font-mono)">' +
            'A 时间戳: ' + esc(it.atStrA || '无') + '  ←→  B 时间戳: ' + esc(it.atStrB || '无') +
            (it.lwwSide ? (' · 较新一侧: ' + (it.lwwSide === 'b' ? 'B' : 'A')) : '') +
          '</div>';
      }

      var defaultDraft = mUi.editorDrafts[it.uid] !== undefined
        ? mUi.editorDrafts[it.uid]
        : (it.isTextValue
            ? String((curChoice === 'b' ? it.valB : it.valA) || '')
            : JSON.stringify(it.hybridVal || it.valB || it.valA, null, 2));
      var errMsg = mUi.editorErrors[it.uid] || '';

      return (
        '<div class="mp-conflict-card ' + (isResolved ? 'is-resolved' : 'is-unresolved') + '" data-mp-conflict-uid="' + esc(it.uid) + '">' +
          '<div class="mp-conflict-head">' +
            '<div class="mp-conflict-title">' +
              '<span class="wb-badge wb-badge-cyan">' + esc(it.entityLabel) + '</span>' +
              '<span>' + esc(it.key) + '</span>' +
              (it.isMachineKey ? '<span class="wb-badge wb-badge-violet"><span class="material-symbols-outlined" style="font-size:12px">shield_lock</span>本机专属字段</span>' : '') +
              (it.isWslScoped ? '<span class="wb-badge wb-badge-neutral">@wsl 机器域</span>' : '') +
            '</div>' +
            '<div class="wb-row" style="gap:8px">' +
              (hasSecrets
                ? '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-mp-action="toggle-secret" data-uid="' + esc(it.uid) + '" title="显示或隐藏脱敏密钥">' +
                    '<span class="material-symbols-outlined">' + (revealed ? 'visibility_off' : 'visibility') + '</span>' +
                    '<span>' + (revealed ? '隐藏密钥' : '查看明文') + '</span>' +
                  '</button>'
                : '') +
              statusBadge +
            '</div>' +
          '</div>' +
          lwwMetaHtml +
          diffRowsHtml +
          '<div class="mp-decision-bar">' +
            '<button type="button" class="mp-dec-btn' + (curChoice === 'a' ? ' is-selected' : '') + '" data-mp-action="decide-item" data-uid="' + esc(it.uid) + '" data-choice="a">' +
              '<span class="material-symbols-outlined" style="font-size:15px">check</span>采用 A' +
            '</button>' +
            '<button type="button" class="mp-dec-btn' + (curChoice === 'b' ? ' is-selected' : '') + '" data-mp-action="decide-item" data-uid="' + esc(it.uid) + '" data-choice="b">' +
              '<span class="material-symbols-outlined" style="font-size:15px">check</span>采用 B' +
            '</button>' +
            (it.allowHybrid
              ? '<button type="button" class="mp-dec-btn' + (curChoice === 'hybrid' ? ' is-selected' : '') + '" data-mp-action="decide-item" data-uid="' + esc(it.uid) + '" data-choice="hybrid">' +
                  '<span class="material-symbols-outlined" style="font-size:15px">merge</span>保留 A 密钥 + 合并 B 模型与路由' +
                '</button>'
              : '') +
            '<button type="button" class="mp-dec-btn' + (curChoice === 'custom' || editorOpen ? ' is-selected' : '') + '" data-mp-action="open-item-editor" data-uid="' + esc(it.uid) + '">' +
              '<span class="material-symbols-outlined" style="font-size:15px">edit</span>' + (it.isTextValue ? '手动编辑文本' : '手动编辑 JSON') +
            '</button>' +
          '</div>' +
          (editorOpen
            ? '<div class="mp-inline-editor">' +
                '<textarea data-mp-editor-input="' + esc(it.uid) + '" data-is-text="' + (it.isTextValue ? '1' : '0') + '" spellcheck="false">' + esc(defaultDraft) + '</textarea>' +
                '<div class="wb-row-between">' +
                  '<span data-mp-editor-status="' + esc(it.uid) + '" class="wb-mono" style="font-size:11.5px;color:' + (errMsg ? 'var(--rose)' : 'var(--emerald)') + '">' +
                    esc(errMsg || (it.isTextValue ? 'UTF-8 文本就绪' : 'JSON 语法校验通过')) +
                  '</span>' +
                  '<div class="wb-row" style="gap:8px">' +
                    '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-mp-action="cancel-item-editor" data-uid="' + esc(it.uid) + '">取消</button>' +
                    '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-mp-action="save-item-editor" data-uid="' + esc(it.uid) + '" data-is-text="' + (it.isTextValue ? '1' : '0') + '">' +
                      '<span class="material-symbols-outlined">save</span>应用自定义结果' +
                    '</button>' +
                  '</div>' +
                '</div>' +
              '</div>'
            : '') +
        '</div>'
      );
    }

    function renderSemanticSectionPanel(sec) {
      var items = listSectionItems(sec);
      var unions = items.filter(function (it) { return it.status === 'only-a' || it.status === 'only-b'; });
      var conflicts = items.filter(function (it) { return it.status === 'conflict'; });
      var unchangedCount = items.filter(function (it) { return it.status === 'unchanged'; }).length;

      if (unions.length === 0 && conflicts.length === 0) {
        return (
          '<div class="mp-card">' +
            '<div class="wb-row-between">' +
              '<div class="mp-panel-title"><span class="material-symbols-outlined" style="color:var(--emerald)">check_circle</span>' + esc(sec.title) + '</div>' +
              '<span class="wb-badge wb-badge-emerald">完全一致 (' + unchangedCount + ' 项无差异)</span>' +
            '</div>' +
          '</div>'
        );
      }

      var machineToggleHtml = '';
      if (sec.isSettings) {
        machineToggleHtml =
          '<label class="mp-check-label">' +
            '<input type="checkbox" data-mp-protect-machine' + (uiState.mergeUi.protectMachineKeys ? ' checked' : '') + ' />' +
            '<span>保护本机专属标识字段 (不跨机覆盖 lanKey / install-id)</span>' +
          '</label>';
      }

      return (
        '<div class="mp-panel">' +
          '<div class="mp-panel-head">' +
            '<div>' +
              '<div class="mp-panel-title"><span class="material-symbols-outlined" style="color:var(--accent)">code</span>' + esc(sec.title) + '</div>' +
              '<div class="mp-panel-desc">' +
                '自动并入 ' + unions.length + ' 项 · 待决策/已决策冲突 ' + conflicts.length + ' 项 · 完全相同 ' + unchangedCount + ' 项' +
              '</div>' +
            '</div>' +
            machineToggleHtml +
          '</div>' +

          (unions.length > 0
            ? '<div class="wb-stack-sm">' +
                '<div class="wb-text-secondary" style="font-size:12px;font-weight:500">无冲突差集项 — 自动并集合并（点击可取消勾选排除）：</div>' +
                '<div class="mp-union-grid">' +
                  unions.map(function (u) {
                    var inc = uiState.mergeUi.toggles[u.uid] !== false;
                    return (
                      '<label class="mp-union-chip ' + (inc ? 'is-included' : 'is-excluded') + '">' +
                        '<input type="checkbox" data-mp-union-toggle="' + esc(u.uid) + '"' + (inc ? ' checked' : '') + ' style="accent-color:var(--emerald)" />' +
                        '<span class="wb-badge ' + (u.side === 'a' ? 'wb-badge-cyan' : 'wb-badge-emerald') + '" style="font-size:10px;padding:1px 6px">' + (u.side === 'a' ? '仅在 A' : '新增自 B') + '</span>' +
                        '<span class="wb-mono" style="font-weight:500">' + esc(u.key) + '</span>' +
                        '<span class="wb-text-muted" style="font-size:11px">(' + esc(u.entityLabel) + ')</span>' +
                      '</label>'
                    );
                  }).join('') +
                '</div>' +
              '</div>'
            : '') +

          (conflicts.length > 0
            ? '<div class="mp-conflict-list">' +
                conflicts.map(renderSemanticItemConflictCard).join('') +
              '</div>'
            : '') +
        '</div>'
      );
    }

    function renderArbitraryFilesMergePanel(plan) {
      var disjoint = plan.disjointCustomFiles;
      var conflicts = plan.conflictCustomFiles;
      if (disjoint.length === 0 && conflicts.length === 0) return '';

      var mUi = uiState.mergeUi;

      return (
        '<div class="mp-panel">' +
          '<div class="mp-panel-head">' +
            '<div>' +
              '<div class="mp-panel-title"><span class="material-symbols-outlined" style="color:var(--amber)">folder_open</span>自定义文件、Skills 目录与加密归档对比</div>' +
              '<div class="mp-panel-desc">按归一化相对路径与 SHA-256 校验对比任意目录文件；支持一键并集、保留双份副本另存或在线合并文本。</div>' +
            '</div>' +
            '<span class="wb-badge wb-badge-neutral">' + disjoint.length + ' 自动并入 · ' + conflicts.length + ' 文件冲突</span>' +
          '</div>' +

          (disjoint.length > 0
            ? '<div class="mp-union-grid">' +
                disjoint.map(function (df) {
                  var inc = mUi.toggles[df.uid] !== false;
                  var f = df.side === 'a' ? df.fileA : df.fileB;
                  return (
                    '<label class="mp-union-chip ' + (inc ? 'is-included' : 'is-excluded') + '">' +
                      '<input type="checkbox" data-mp-union-toggle="' + esc(df.uid) + '"' + (inc ? ' checked' : '') + ' style="accent-color:var(--emerald)" />' +
                      '<span class="wb-badge ' + (df.side === 'a' ? 'wb-badge-cyan' : 'wb-badge-emerald') + '" style="font-size:10px;padding:1px 6px">' + (df.side === 'a' ? '保留自 A' : '并入自 B') + '</span>' +
                      '<span class="wb-mono">' + esc(df.path) + '</span>' +
                      '<span class="wb-text-muted" style="font-size:11px">' + esc(formatBytes(f ? f.sizeBytes : 0)) + '</span>' +
                    '</label>'
                  );
                }).join('') +
              '</div>'
            : '') +

          (conflicts.length > 0
            ? '<div class="mp-conflict-list">' +
                conflicts.map(function (cf) {
                  var dec = mUi.choices[cf.uid] || null;
                  var curChoice = dec ? dec.choice : '';
                  var isResolved = Boolean(curChoice);
                  var editorOpen = Boolean(mUi.openEditors[cf.uid]);
                  var defaultText = mUi.editorDrafts[cf.uid] !== undefined
                    ? mUi.editorDrafts[cf.uid]
                    : [
                        '<<<<<<< A (' + ((plan.sourceA && plan.sourceA.deviceName) || 'Base') + ')',
                        cf.fileA.content,
                        '=======',
                        cf.fileB.content,
                        '>>>>>>> B (' + ((plan.sourceB && plan.sourceB.deviceName) || 'Incoming') + ')'
                      ].join('\n');

                  var diffHtml = '';
                  if (cf.isText && cf.lineDiff) {
                    diffHtml =
                      '<div class="mp-linediff">' +
                        cf.lineDiff.rows.map(function (row) {
                          if (row.type === 'skip') {
                            return '<div class="mp-diff-line is-skip">' + esc(row.line) + '</div>';
                          }
                          var prefix = row.type === 'add' ? '+ ' : (row.type === 'del' ? '- ' : '  ');
                          var cls = row.type === 'add' ? ' is-add' : (row.type === 'del' ? ' is-del' : '');
                          return '<div class="mp-diff-line' + cls + '">' + esc(prefix + row.line) + '</div>';
                        }).join('') +
                        (cf.lineDiff.truncated ? '<div class="mp-diff-line is-skip">··· 预览已截断，可点击「在线编辑合并内容」查看全文 ···</div>' : '') +
                      '</div>';
                  } else {
                    diffHtml =
                      '<div class="wb-text-secondary wb-mono" style="font-size:12px;padding:8px 10px;background:var(--bg-card);border-radius:8px;border:1px solid var(--border-default)">' +
                        '二进制 / 加密归档文件对比 · A: ' + esc(formatBytes(cf.fileA.sizeBytes)) + ' (sha256:' + esc(cf.fileA.sha256.slice(0, 10)) + ') ←→ B: ' + esc(formatBytes(cf.fileB.sizeBytes)) + ' (sha256:' + esc(cf.fileB.sha256.slice(0, 10)) + ')' +
                      '</div>';
                  }

                  return (
                    '<div class="mp-conflict-card ' + (isResolved ? 'is-resolved' : 'is-unresolved') + '" data-mp-conflict-uid="' + esc(cf.uid) + '">' +
                      '<div class="mp-conflict-head">' +
                        '<div class="mp-conflict-title">' +
                          '<span class="material-symbols-outlined" style="font-size:17px;color:var(--amber)">description</span>' +
                          '<span>' + esc(cf.path) + '</span>' +
                          '<span class="wb-text-muted" style="font-size:11.5px;font-weight:400">' +
                            'A: ' + esc(formatBytes(cf.fileA.sizeBytes)) + ' (' + esc(cf.fileA.sha256.slice(0, 8)) + ') · B: ' + esc(formatBytes(cf.fileB.sizeBytes)) + ' (' + esc(cf.fileB.sha256.slice(0, 8)) + ')' +
                          '</span>' +
                        '</div>' +
                        (isResolved
                          ? '<span class="wb-badge wb-badge-emerald"><span class="material-symbols-outlined" style="font-size:13px">check_circle</span>已决策</span>'
                          : '<span class="wb-badge wb-badge-amber"><span class="material-symbols-outlined" style="font-size:13px">warning</span>待决策</span>') +
                      '</div>' +
                      diffHtml +
                      '<div class="mp-decision-bar">' +
                        '<button type="button" class="mp-dec-btn' + (curChoice === 'a' ? ' is-selected' : '') + '" data-mp-action="decide-item" data-uid="' + esc(cf.uid) + '" data-choice="a">采用 A</button>' +
                        '<button type="button" class="mp-dec-btn' + (curChoice === 'b' ? ' is-selected' : '') + '" data-mp-action="decide-item" data-uid="' + esc(cf.uid) + '" data-choice="b">采用 B</button>' +
                        '<button type="button" class="mp-dec-btn' + (curChoice === 'keep-both' ? ' is-selected' : '') + '" data-mp-action="decide-item" data-uid="' + esc(cf.uid) + '" data-choice="keep-both" title="保留 A 原路径并将 B 另存为 ' + esc(cf.duplicatePathB) + '">' +
                          '<span class="material-symbols-outlined" style="font-size:15px">call_split</span>保留双份副本 (另存 B 为 ' + esc(cf.duplicatePathB.split('/').pop()) + ')' +
                        '</button>' +
                        (cf.isText
                          ? '<button type="button" class="mp-dec-btn' + (curChoice === 'custom' || editorOpen ? ' is-selected' : '') + '" data-mp-action="open-file-editor" data-uid="' + esc(cf.uid) + '">' +
                              '<span class="material-symbols-outlined" style="font-size:15px">edit</span>在线编辑合并内容' +
                            '</button>'
                          : '') +
                      '</div>' +
                      (editorOpen && cf.isText
                        ? '<div class="mp-inline-editor">' +
                            '<textarea data-mp-editor-input="' + esc(cf.uid) + '" data-is-text="1" spellcheck="false">' + esc(defaultText) + '</textarea>' +
                            '<div class="wb-row-between">' +
                              '<span class="wb-text-muted" style="font-size:11.5px">请清理冲突标记或按需编辑最终合并文本</span>' +
                              '<div class="wb-row" style="gap:8px">' +
                                '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-mp-action="cancel-item-editor" data-uid="' + esc(cf.uid) + '">取消</button>' +
                                '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-mp-action="save-item-editor" data-uid="' + esc(cf.uid) + '" data-is-text="1">' +
                                  '<span class="material-symbols-outlined">save</span>保存合并文本' +
                                '</button>' +
                              '</div>' +
                            '</div>' +
                          '</div>'
                        : '') +
                    '</div>'
                  );
                }).join('') +
              '</div>'
            : '') +
        '</div>'
      );
    }

    function renderMergePane(compiled) {
      var plan = uiState.mergePlan;
      var masterRev = uiState.overview.master ? (uiState.overview.master.revision || 1) : 0;
      var nextRev = masterRev + 1;

      var pickerPanel =
        '<div class="mp-panel">' +
          '<div class="mp-picker-grid">' +
            '<div class="mp-picker-box">' +
              '<div class="mp-picker-tag"><span>基准配置 A（左侧）</span><span class="wb-badge wb-badge-cyan">基准 A</span></div>' +
              '<select class="wb-select" data-mp-base-select>' + buildSourceOptionsHtml(uiState.baseId, true) + '</select>' +
            '</div>' +
            '<div style="display:flex;justify-content:center;padding-bottom:4px">' +
              '<button type="button" class="wb-btn" data-mp-action="recompare" title="重新加载两侧快照并执行语义比对">' +
                '<span class="material-symbols-outlined' + (uiState.loadingCompare ? ' wb-spin' : '') + '">compare_arrows</span>' +
                '<span>重新比对</span>' +
              '</button>' +
            '</div>' +
            '<div class="mp-picker-box">' +
              '<div class="mp-picker-tag"><span>待合并配置 B（右侧）</span><span class="wb-badge wb-badge-emerald">待合并 B</span></div>' +
              '<select class="wb-select" data-mp-incoming-select>' + buildSourceOptionsHtml(uiState.incomingId, false) + '</select>' +
            '</div>' +
          '</div>' +

          '<div class="mp-strategy-bar">' +
            '<div class="mp-pill-group">' +
              '<span class="wb-text-muted" style="font-size:12px">批量策略：</span>' +
              '<button type="button" class="mp-strat-pill is-recommended" data-mp-action="batch-strategy" data-strategy="smart">' +
                '<span class="material-symbols-outlined" style="font-size:15px">merge</span>' +
                '<span>智能并集 + 最新时间戳优先 (推荐)</span>' +
              '</button>' +
              '<button type="button" class="mp-strat-pill" data-mp-action="batch-strategy" data-strategy="all-a">' +
                '<span>冲突项全部采用 A</span>' +
              '</button>' +
              '<button type="button" class="mp-strat-pill" data-mp-action="batch-strategy" data-strategy="all-b">' +
                '<span>冲突项全部采用 B</span>' +
              '</button>' +
            '</div>' +
            '<label class="mp-check-label">' +
              '<input type="checkbox" data-mp-protect-machine' + (uiState.mergeUi.protectMachineKeys ? ' checked' : '') + ' />' +
              '<span>保护本机专属标识字段 (不跨机覆盖 lanKey / install-id)</span>' +
            '</label>' +
          '</div>' +
        '</div>';

      if (uiState.loadingCompare) {
        return pickerPanel +
          '<div class="wb-empty">' +
            '<span class="material-symbols-outlined wb-spin">sync</span>' +
            '<div class="wb-empty-title">正在解析 Magpie 配置结构并执行语义比对…</div>' +
            '<div class="wb-empty-desc">正在对比 providers.json、library.json、plugins.json、applied.json 及全部自定义文件</div>' +
          '</div>';
      }

      if (!plan) {
        return pickerPanel +
          '<div class="wb-empty">' +
            '<span class="material-symbols-outlined">difference</span>' +
            '<div class="wb-empty-title">请选择两份不同的配置源开始语义对比</div>' +
            '<div class="wb-empty-desc">可点击右上角「扫描本机 Magpie」直接读取本机 ~/.config/magpie，或前往「多机配置与任意文件备份库」拖拽上传快照。</div>' +
            '<div class="wb-row" style="margin-top:8px">' +
              '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-mp-action="scan-local-quick"><span class="material-symbols-outlined">devices</span>扫描本机并载入对比</button>' +
              '<button type="button" class="wb-btn wb-btn-sm" data-mp-tab="repo"><span class="material-symbols-outlined">cloud_upload</span>前往上传备份</button>' +
            '</div>' +
          '</div>';
      }

      var st = compiled.stats;
      var sectionsHtml = plan.sections.map(renderSemanticSectionPanel).join('');
      var arbHtml = renderArbitraryFilesMergePanel(plan);
      var unchangedSummaryHtml = plan.unchangedFiles.length > 0
        ? '<div class="mp-card">' +
            '<div class="wb-row-between">' +
              '<div class="wb-row" style="gap:8px">' +
                '<span class="material-symbols-outlined" style="color:var(--emerald)">check_circle</span>' +
                '<span style="font-weight:500">其余 ' + plan.unchangedFiles.length + ' 个文件 SHA-256 完全一致，将原样保留至合并结果</span>' +
              '</div>' +
              '<span class="wb-text-muted wb-mono" style="font-size:11.5px">' +
                esc(plan.unchangedFiles.slice(0, 5).map(function (u) { return u.path; }).join(', ') + (plan.unchangedFiles.length > 5 ? ' …' : '')) +
              '</span>' +
            '</div>' +
          '</div>'
        : '';

      var footerHtml =
        '<div class="mp-footer-bar">' +
          '<div class="mp-footer-stats">' +
            '<span class="wb-badge wb-badge-emerald">已自动并入 ' + st.autoUnionEnabled + ' 项</span>' +
            '<span class="wb-badge ' + (st.unresolvedConflicts > 0 ? 'wb-badge-amber' : 'wb-badge-cyan') + '">' +
              '已决策 ' + st.resolvedConflicts + ' / ' + st.totalConflicts + ' 项冲突' +
            '</span>' +
            '<span class="wb-text-secondary">合并后共 <strong>' + st.mergedFileCount + '</strong> 个文件</span>' +
          '</div>' +
          '<div class="mp-footer-actions">' +
            '<button type="button" class="wb-btn wb-btn-sm" data-mp-action="download-merged">' +
              '<span class="material-symbols-outlined">download</span>' +
              '<span>下载合并结果 (.tar.gz / JSON)</span>' +
            '</button>' +
            '<button type="button" class="wb-btn wb-btn-sm" data-mp-action="apply-merged-local" ' + (uiState.busyAction ? 'disabled' : '') + '>' +
              '<span class="material-symbols-outlined">rocket_launch</span>' +
              '<span>直接写回本机 ~/.config/magpie (自动生成 .bak 备份)</span>' +
            '</button>' +
            '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-mp-action="commit-merge-master" ' + (uiState.busyAction ? 'disabled' : '') + '>' +
              '<span class="material-symbols-outlined">check_circle</span>' +
              '<span>提交合并结果设为云端主库 (v' + nextRev + ')</span>' +
            '</button>' +
          '</div>' +
        '</div>';

      return pickerPanel + sectionsHtml + arbHtml + unchangedSummaryHtml + footerHtml;
    }

    /* ========================================================================
       Tab 2 Renderer: Multi-Machine Config & Arbitrary File Backup Repository
       ======================================================================== */

    function buildMasterFileTableRowsHtml() {
      var master = uiState.snapshotFilesCache['master'] || uiState.overview.master;
      var files = (master && Array.isArray(master.files)) ? master.files : [];
      var q = String(uiState.masterSearch || '').trim().toLowerCase();
      var cat = uiState.masterCatFilter || 'all';

      var filtered = files.filter(function (f) {
        var c = categorizeMagpieFile(f.path);
        if (cat !== 'all' && c.id !== cat) return false;
        if (q && f.path.toLowerCase().indexOf(q) < 0 && c.label.toLowerCase().indexOf(q) < 0) return false;
        return true;
      });

      if (files.length === 0) {
        return '<tr><td colspan="5" style="text-align:center;padding:28px;color:var(--text-muted)">云端主库暂无托管文件，请通过上方任意卡片采集本机或拖拽上传备份</td></tr>';
      }
      if (filtered.length === 0) {
        return '<tr><td colspan="5" style="text-align:center;padding:24px;color:var(--text-muted)">没有匹配当前筛选条件的文件</td></tr>';
      }

      return filtered.map(function (f) {
        var c = categorizeMagpieFile(f.path);
        return (
          '<tr>' +
            '<td>' +
              '<div class="wb-row-nowrap" style="gap:8px">' +
                '<span class="material-symbols-outlined" style="font-size:17px;color:var(--accent)">' + c.icon + '</span>' +
                '<span class="wb-mono" style="font-weight:500">' + esc(f.path) + '</span>' +
              '</div>' +
            '</td>' +
            '<td><span class="wb-badge wb-badge-' + c.tone + '">' + esc(c.label) + '</span></td>' +
            '<td class="wb-mono wb-text-secondary">' + esc(formatBytes(f.sizeBytes)) + '</td>' +
            '<td class="wb-mono wb-text-muted">' + esc((f.sha256 || '').slice(0, 12) || '—') + '</td>' +
            '<td style="text-align:right">' +
              '<div class="wb-row" style="justify-content:flex-end;gap:6px">' +
                '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-mp-action="preview-master-file" data-path="' + esc(f.path) + '">' +
                  '<span class="material-symbols-outlined">' + (f.encoding === 'utf8' ? 'edit' : 'visibility') + '</span>' +
                  '<span>' + (f.encoding === 'utf8' ? '预览 / 编辑' : '查看信息') + '</span>' +
                '</button>' +
                '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-mp-action="download-single-master-file" data-path="' + esc(f.path) + '" title="下载单文件">' +
                  '<span class="material-symbols-outlined">download</span>' +
                '</button>' +
                '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-mp-action="delete-master-file" data-path="' + esc(f.path) + '" title="从云端主库移除此文件" style="color:var(--rose)">' +
                  '<span class="material-symbols-outlined">delete_outline</span>' +
                '</button>' +
              '</div>' +
            '</td>' +
          '</tr>'
        );
      }).join('');
    }

    function renderRepoPane(state) {
      ensureMcpSelectionDefaults();
      var srv = getTargetServer();
      var mcps = ((state && state.mcps) || []).filter(function (m) {
        return !srv || m.serverId === srv.id;
      });
      var gwBase = (ctx.adapter && typeof ctx.adapter.getServerGatewayBaseUrl === 'function' && ctx.adapter.getServerGatewayBaseUrl(srv)) ||
        (global.location && /^https?:$/i.test(global.location.protocol) ? global.location.origin : 'http://127.0.0.1:8443');
      var superGwUrl = gwBase.replace(/\/+$/, '') + '/mcp/all';

      var lt = uiState.localTempSnapshot;
      var staged = uiState.stagedUploadFiles || [];
      var vaultSecrets = (state && Array.isArray(state.vaultSecrets)) ? state.vaultSecrets : [];
      var master = uiState.snapshotFilesCache['master'] || uiState.overview.master;

      var detectedSkillFoldersCount = 0;
      if (uiState.localSkillsSummary && Number(uiState.localSkillsSummary.skillFoldersCount) > 0) {
        detectedSkillFoldersCount = Number(uiState.localSkillsSummary.skillFoldersCount);
      } else if (lt && lt.skillsSummary && Number(lt.skillsSummary.skillFoldersCount) > 0) {
        detectedSkillFoldersCount = Number(lt.skillsSummary.skillFoldersCount);
      }

      var card1 =
        '<div class="mp-card">' +
          '<div>' +
            '<div class="mp-panel-title"><span class="material-symbols-outlined" style="color:var(--accent)">devices</span>1. 本机 ~/.config/magpie 一键采集与写回</div>' +
            '<div class="mp-panel-desc">通过本地轻量 Deployer 守护进程直读本机 Magpie 核心配置，或将云端合并主库写回本机（写回前自动生成 <code class="wb-mono">.mcpr-bak-*</code> 备份）。</div>' +
          '</div>' +
          '<div style="padding:10px 12px;border-radius:8px;background:var(--bg-inset);border:1px solid var(--border-default);font-size:11.5px;line-height:1.65;color:var(--text-secondary)">' +
            '<div style="font-weight:600;color:var(--text-primary);margin-bottom:4px">📦 自动采集与写回的配置范围（核心配置默认毫秒级秒扫）：</div>' +
            '<div>• <code class="wb-mono">providers.json</code>：模型供应商渠道、API Key 与路由组 (<code class="wb-mono">groups</code>)</div>' +
            '<div>• <code class="wb-mono">library.json</code>：MCP 服务清单、全局指令集与 Agent 启用绑定（庞大 <code class="wb-mono">library/skills</code> 推荐一键同步至专属 Skill 库）</div>' +
            '<div>• <code class="wb-mono">applied.json</code> + <code class="wb-mono">profiles.json</code>：Claude Code / Codex / T3 Code / VS Code 等当前选定模型、思考强度与配置档快照</div>' +
            '<div>• <code class="wb-mono">settings.json</code> + <code class="wb-mono">plugins.json/.yml</code>：主题/托盘/脱敏等全局设置与已装 OpenCode/Pi 社区插件</div>' +
            '<div style="margin-top:4px;color:var(--text-muted)">🛡️ 默认自动剔除：<code class="wb-mono">usage.jsonl</code> (巨型调用流水)、<code class="wb-mono">quota-history.json</code>、<code class="wb-mono">*.lock/*.bak</code>、<code class="wb-mono">node_modules</code> 与本机 <code class="wb-mono">redact.key</code></div>' +
          '</div>' +
          '<div class="wb-field">' +
            '<label class="wb-label"><span>本机 Deployer 地址</span><span class="wb-hint" style="display:inline-flex;align-items:center;gap:10px;flex-wrap:wrap"><span>默认 127.0.0.1:17880</span><button type="button" onclick="window.MCPRelay&&window.MCPRelay.pairLocalBridge&&window.MCPRelay.pairLocalBridge(this.closest(\'.wb-field\').querySelector(\'input\').value)" style="display:inline-flex;align-items:center;gap:2px;background:none;border:none;padding:0;cursor:pointer;color:var(--accent);font-size:12px;font-weight:600"><span class="material-symbols-outlined" style="font-size:13px">verified_user</span><span>一键授权当前网页</span></button><a href="/downloads/agent-nexus-deployer.exe" download="agent-nexus-deployer.exe" style="display:inline-flex;align-items:center;gap:2px;color:var(--accent);text-decoration:none;font-weight:600"><span class="material-symbols-outlined" style="font-size:13px">download</span><span>下载本机助手 EXE</span></a></span></label>' +
            '<input type="text" class="wb-input wb-input-sm wb-mono" data-mp-deployer-url value="' + esc(uiState.deployerUrl) + '" placeholder="http://127.0.0.1:17880" />' +
          '</div>' +
          '<div class="wb-field">' +
            '<label class="wb-label"><span>本机设备标识名</span></label>' +
            '<input type="text" class="wb-input wb-input-sm" data-mp-local-device value="' + esc(uiState.localScanDevice) + '" placeholder="例如 Win11-Workstation" />' +
          '</div>' +
          '<label class="mp-check-label">' +
            '<input type="checkbox" data-mp-include-skills' + (uiState.localIncludeSkills ? ' checked' : '') + ' />' +
            '<span>快照内同时打包 <code class="wb-mono">library/skills</code> 源码目录（较大，推荐使用下方按钮同步至专属 Skill 技能库）</span>' +
          '</label>' +
          '<label class="mp-check-label">' +
            '<input type="checkbox" data-mp-include-signins' + (uiState.localIncludeSignins ? ' checked' : '') + ' />' +
            '<span>同时采集订阅账号与插件 OAuth 登录态 (<code class="wb-mono">logins.json</code> / <code class="wb-mono">plugin-auth.json</code>，多机同时在线续期可能互踢，默认关闭)</span>' +
          '</label>' +
          '<div class="wb-row" style="gap:8px;flex-wrap:wrap">' +
            '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-mp-action="scan-local-magpie" ' + (uiState.busyAction ? 'disabled' : '') + '>' +
              '<span class="material-symbols-outlined">search</span><span>扫描本机 Magpie 配置</span>' +
            '</button>' +
            '<button type="button" class="wb-btn wb-btn-sm" data-mp-action="write-master-to-local" ' + (uiState.busyAction || !master ? 'disabled' : '') + '>' +
              '<span class="material-symbols-outlined">download</span><span>从云端主库写回本机</span>' +
            '</button>' +
          '</div>' +
          '<div class="mp-skill-bridge">' +
            '<div class="wb-row-between" style="gap:8px;flex-wrap:wrap">' +
              '<span style="font-size:12px;font-weight:600;color:var(--text-primary)">专属 Skill 技能库联动通道</span>' +
              (detectedSkillFoldersCount > 0
                ? '<span class="wb-badge wb-badge-violet">检测到本机 Magpie 含 ' + detectedSkillFoldersCount + ' 个 Skills</span>'
                : '<span class="wb-badge wb-badge-neutral">支持本机 Deployer / 云端主库提取</span>') +
            '</div>' +
            '<div class="wb-row" style="gap:8px;flex-wrap:wrap">' +
              '<button type="button" class="wb-btn wb-btn-sm" data-mp-action="import-magpie-skills-to-library" ' + (uiState.busyAction ? 'disabled' : '') + ' style="border-color:var(--violet-border);background:var(--bg-card)">' +
                '<span>🧩 一键提取 Magpie Skills 至本方 Skill 库</span>' +
              '</button>' +
              '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-mp-action="goto-skills-library">' +
                '<span class="material-symbols-outlined" style="font-size:15px">open_in_new</span><span>前往 Skill 库</span>' +
              '</button>' +
            '</div>' +
            (uiState.lastSkillsImportResult
              ? '<div class="wb-row-between" style="font-size:11.5px;color:var(--text-secondary);gap:8px;flex-wrap:wrap">' +
                  '<span>已同步 <strong>' + uiState.lastSkillsImportResult.total + '</strong> 个 Skills（新增 ' + uiState.lastSkillsImportResult.added + ' / 更新 ' + uiState.lastSkillsImportResult.updated + '）</span>' +
                  '<button type="button" class="wb-text-accent" style="font-size:11.5px;font-weight:600" data-mp-action="goto-skills-library">立即查看 Skill 技能库 →</button>' +
                '</div>'
              : '') +
          '</div>' +
          (lt
            ? '<div style="padding:10px 12px;border-radius:8px;background:var(--bg-inset);border:1px solid var(--border-default);display:flex;flex-direction:column;gap:8px">' +
                '<div class="wb-row-between">' +
                  '<span class="wb-badge wb-badge-emerald">已采集 ' + lt.files.length + ' 个文件 (' + esc(formatBytes(lt.summary.totalBytes)) + ')</span>' +
                  '<span class="wb-mono wb-text-muted" style="font-size:11px">' + esc(lt.configDir || '~/.config/magpie') + '</span>' +
                '</div>' +
                '<div class="wb-text-secondary wb-mono" style="font-size:11.5px">' +
                  lt.summary.providersCount + ' Providers · ' + lt.summary.mcpCount + ' MCP · ' + lt.summary.skillsCount + ' Skills · ' + lt.summary.customFilesCount + ' 其他配置' +
                '</div>' +
                '<div style="display:flex;flex-wrap:wrap;gap:5px;max-height:84px;overflow-y:auto">' +
                  lt.files.slice(0, 18).map(function (f) {
                    return '<span class="wb-mono" style="font-size:10.5px;padding:2px 6px;border-radius:5px;background:var(--bg-card);border:1px solid var(--border-default);color:var(--text-secondary)">' + esc(f.path) + ' · ' + esc(formatBytes(f.sizeBytes || 0)) + '</span>';
                  }).join('') +
                  (lt.files.length > 18 ? '<span class="wb-mono" style="font-size:10.5px;padding:2px 6px;color:var(--text-muted)">+' + (lt.files.length - 18) + ' 个文件…</span>' : '') +
                '</div>' +
                '<div class="wb-row" style="gap:8px">' +
                  '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-mp-action="push-local-scan" ' + (uiState.busyAction ? 'disabled' : '') + '>' +
                    '<span class="material-symbols-outlined">cloud_upload</span><span>上传为设备快照</span>' +
                  '</button>' +
                  '<button type="button" class="wb-btn wb-btn-sm" data-mp-action="compare-local-vs-master">' +
                    '<span class="material-symbols-outlined">merge</span><span>与主库对比合并</span>' +
                  '</button>' +
                '</div>' +
              '</div>'
            : '') +
        '</div>';

      var card2 =
        '<div class="mp-card">' +
          '<div>' +
            '<div class="mp-panel-title"><span class="material-symbols-outlined" style="color:var(--emerald)">folder_zip</span>2. 拖拽上传配置或任意自定义备份文件/目录</div>' +
            '<div class="mp-panel-desc">支持拖入 Magpie JSON、Skills 目录、.magpie 加密包或任意自定义文件备份到此远端仓库。</div>' +
          '</div>' +
          '<div class="mp-dropzone" data-mp-dropzone>' +
            '<span class="material-symbols-outlined" style="font-size:26px;color:var(--accent)">cloud_upload</span>' +
            '<div style="font-size:12.5px;font-weight:500;color:var(--text-primary)">将文件或整个文件夹拖拽至此区域</div>' +
            '<div class="wb-row" style="justify-content:center;gap:8px">' +
              '<button type="button" class="wb-btn wb-btn-sm" data-mp-action="pick-upload-files"><span class="material-symbols-outlined">description</span>选择文件</button>' +
              '<button type="button" class="wb-btn wb-btn-sm" data-mp-action="pick-upload-folder"><span class="material-symbols-outlined">folder_open</span>选择文件夹</button>' +
            '</div>' +
            '<input type="file" multiple style="display:none" data-mp-file-input />' +
            '<input type="file" webkitdirectory directory multiple style="display:none" data-mp-folder-input />' +
          '</div>' +
          '<div class="wb-grid-2" style="gap:10px">' +
            '<div class="wb-field">' +
              '<label class="wb-label"><span>来源设备名</span></label>' +
              '<input type="text" class="wb-input wb-input-sm" data-mp-upload-device value="' + esc(uiState.uploadDeviceName) + '" placeholder="Win11-Workstation" />' +
            '</div>' +
            '<div class="wb-field">' +
              '<label class="wb-label"><span>自定义目录前缀 (可选)</span></label>' +
              '<input type="text" class="wb-input wb-input-sm wb-mono" data-mp-upload-prefix value="' + esc(uiState.uploadFolderPrefix) + '" placeholder="如 custom-backups/asic-env" />' +
            '</div>' +
          '</div>' +
          '<label class="mp-check-label">' +
            '<input type="checkbox" data-mp-upload-jump' + (uiState.uploadJumpToMerge ? ' checked' : '') + ' />' +
            '<span>上传后直接去冲突合并台与主库比对</span>' +
          '</label>' +
          (staged.length > 0
            ? '<div style="padding:10px 12px;border-radius:8px;background:var(--bg-inset);border:1px solid var(--border-default);display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
                '<span class="wb-mono" style="font-size:12px">已暂存 <strong>' + staged.length + '</strong> 个文件 (' + esc(formatBytes(staged.reduce(function (a, b) { return a + (b.sizeBytes || 0); }, 0))) + ')</span>' +
                '<div class="wb-row" style="gap:6px">' +
                  '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-mp-action="clear-staged-upload">清空</button>' +
                  '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-mp-action="commit-staged-upload" ' + (uiState.busyAction ? 'disabled' : '') + '>' +
                    '<span class="material-symbols-outlined">upload</span><span>立即上传快照</span>' +
                  '</button>' +
                '</div>' +
              '</div>'
            : '') +
        '</div>';

      var card3 =
        '<div class="mp-card">' +
          '<div>' +
            '<div class="mp-panel-title"><span class="material-symbols-outlined" style="color:var(--violet)">all_inclusive</span>3. 一键将托管 MCP 注入云端 Magpie library.json</div>' +
            '<div class="mp-panel-desc">将当前节点运行中的 MCP 服务及 /mcp/all 超级聚合网关无损并入云端主库 library.json，所有电脑同步即享。</div>' +
          '</div>' +
          '<div class="mp-mcp-checklist">' +
            '<label class="mp-mcp-item" style="cursor:pointer">' +
              '<span class="wb-row-nowrap" style="gap:8px;min-width:0">' +
                '<input type="checkbox" data-mp-inject-mcp="__super_gateway__"' + (uiState.mcpInjectSelected['__super_gateway__'] ? ' checked' : '') + ' style="accent-color:var(--accent)" />' +
                '<span class="wb-mono wb-truncate" style="font-weight:600">mcp-relay-all (超级网关)</span>' +
              '</span>' +
              '<span class="wb-badge wb-badge-cyan">/mcp/all</span>' +
            '</label>' +
            (mcps.length > 0
              ? mcps.map(function (m) {
                  var checked = Boolean(uiState.mcpInjectSelected[m.id]);
                  var tone = m.status === 'running' ? 'emerald' : 'neutral';
                  return (
                    '<label class="mp-mcp-item" style="cursor:pointer">' +
                      '<span class="wb-row-nowrap" style="gap:8px;min-width:0">' +
                        '<input type="checkbox" data-mp-inject-mcp="' + esc(m.id) + '"' + (checked ? ' checked' : '') + ' style="accent-color:var(--accent)" />' +
                        '<span class="wb-mono wb-truncate">' + esc(m.slug || m.name) + '</span>' +
                      '</span>' +
                      '<span class="wb-badge wb-badge-' + tone + '">' + esc(m.status) + ' · ' + (m.toolsCount || 0) + ' tools</span>' +
                    '</label>'
                  );
                }).join('')
              : '<div class="wb-text-muted" style="font-size:12px;padding:6px">当前节点暂无单独 MCP 实例，可直接注入上方 /mcp/all 超级网关 (' + esc(superGwUrl) + ')</div>') +
          '</div>' +
          '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-mp-action="inject-mcps-to-master" ' + (uiState.busyAction ? 'disabled' : '') + ' style="margin-top:auto">' +
            '<span class="material-symbols-outlined">hub</span>' +
            '<span>一键并入云端主库 library.json</span>' +
          '</button>' +
        '</div>';

      var masterBrowserPanel =
        '<div class="mp-panel">' +
          '<div class="mp-panel-head">' +
            '<div>' +
              '<div class="mp-panel-title"><span class="material-symbols-outlined" style="color:var(--accent)">folder</span>云端主库文件浏览器</div>' +
              '<div class="mp-panel-desc">浏览、搜索、在线编辑或打包下载当前存储在云端主库中的全部 Magpie 配置文件与任意自定义备份。</div>' +
            '</div>' +
            '<div class="wb-row" style="gap:8px">' +
              '<button type="button" class="wb-btn wb-btn-sm" data-mp-action="create-master-file">' +
                '<span class="material-symbols-outlined">add</span><span>新建云端文件</span>' +
              '</button>' +
              '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-mp-action="download-master-tar" ' + (!master ? 'disabled' : '') + '>' +
                '<span class="material-symbols-outlined">archive</span><span>打包下载全部主库文件 (.tar.gz)</span>' +
              '</button>' +
            '</div>' +
          '</div>' +

          '<div class="mp-search-bar">' +
            '<div class="mp-search-box">' +
              '<span class="material-symbols-outlined">search</span>' +
              '<input type="text" class="wb-input wb-input-sm" data-mp-master-search value="' + esc(uiState.masterSearch) + '" placeholder="搜索主库文件路径 (如 providers.json, skills, custom-backups)…" />' +
            '</div>' +
            '<select class="wb-select wb-select-sm mp-inline-select" data-mp-master-cat>' +
              '<option value="all"' + (uiState.masterCatFilter === 'all' ? ' selected' : '') + '>全部分类</option>' +
              '<option value="core"' + (uiState.masterCatFilter === 'core' ? ' selected' : '') + '>核心配置 (JSON)</option>' +
              '<option value="skills"' + (uiState.masterCatFilter === 'skills' ? ' selected' : '') + '>Skills / 规则</option>' +
              '<option value="custom"' + (uiState.masterCatFilter === 'custom' ? ' selected' : '') + '>自定义备份</option>' +
              '<option value="sealed"' + (uiState.masterCatFilter === 'sealed' ? ' selected' : '') + '>加密归档 (.magpie)</option>' +
            '</select>' +
          '</div>' +

          '<div class="wb-table-wrap">' +
            '<table class="wb-table">' +
              '<thead>' +
                '<tr>' +
                  '<th>相对路径</th>' +
                  '<th>类别</th>' +
                  '<th>大小</th>' +
                  '<th>SHA-256 摘要</th>' +
                  '<th style="text-align:right">操作</th>' +
                '</tr>' +
              '</thead>' +
              '<tbody data-mp-master-tbody>' +
                buildMasterFileTableRowsHtml() +
              '</tbody>' +
            '</table>' +
          '</div>' +
        '</div>';

      var vaultPickerOptions =
        '<option value="">从密钥保险箱选择 ${VAULT.*}…</option>' +
        vaultSecrets.map(function (sec) {
          var ref = '${VAULT.' + sec.key + '}';
          return '<option value="' + esc(ref) + '"' + (uiState.githubToken === ref ? ' selected' : '') + '>' + esc(ref + ' (' + (sec.label || sec.key) + ')') + '</option>';
        }).join('');

      var githubPanel =
        '<div class="mp-panel">' +
          '<div class="mp-panel-head">' +
            '<div>' +
              '<div class="mp-panel-title"><span class="material-symbols-outlined" style="color:var(--emerald)">cloud_sync</span>GitHub 私有仓库双向异地灾备 (github://owner/repo/folder)</div>' +
              '<div class="mp-panel-desc">将云端合并主库一键推送至 GitHub 私有仓库目录异地备份，或从 GitHub 拉取为快照进入冲突合并台比对（原生支持 ${VAULT.*} 密钥引用）。</div>' +
            '</div>' +
            '<span class="wb-badge wb-badge-neutral">Git Contents / Trees API</span>' +
          '</div>' +

          '<div class="mp-gh-grid">' +
            '<div class="wb-field">' +
              '<label class="wb-label"><span>仓库 (owner/repo)</span></label>' +
              '<input type="text" class="wb-input wb-input-sm wb-mono" data-mp-gh-repo value="' + esc(uiState.githubOwnerRepo) + '" placeholder="pytorchzero/magpie-private-backup" />' +
            '</div>' +
            '<div class="wb-field">' +
              '<label class="wb-label"><span>分支</span></label>' +
              '<input type="text" class="wb-input wb-input-sm wb-mono" data-mp-gh-branch value="' + esc(uiState.githubBranch) + '" placeholder="main" />' +
            '</div>' +
            '<div class="wb-field">' +
              '<label class="wb-label"><span>子目录</span></label>' +
              '<input type="text" class="wb-input wb-input-sm wb-mono" data-mp-gh-folder value="' + esc(uiState.githubFolder) + '" placeholder="magpie-sync" />' +
            '</div>' +
            '<div class="wb-field">' +
              '<label class="wb-label">' +
                '<span>GitHub Token</span>' +
                '<button type="button" class="wb-text-accent" style="font-size:11px" data-mp-action="toggle-gh-token">' + (uiState.githubTokenRevealed ? '隐藏' : '显示') + '</button>' +
              '</label>' +
              '<input type="' + (uiState.githubTokenRevealed ? 'text' : 'password') + '" class="wb-input wb-input-sm wb-mono" data-mp-gh-token value="' + esc(uiState.githubToken) + '" placeholder="ghp_... 或 ${VAULT.GITHUB_TOKEN}" />' +
            '</div>' +
          '</div>' +

          '<div class="wb-row-between">' +
            '<div class="wb-row" style="gap:8px">' +
              '<span class="wb-text-muted" style="font-size:12px"><span class="material-symbols-outlined" style="font-size:15px">shield_lock</span> 快捷绑定保险箱密钥：</span>' +
              '<select class="wb-select wb-select-sm mp-inline-select" data-mp-gh-vault-pick>' + vaultPickerOptions + '</select>' +
            '</div>' +
            '<div class="wb-row" style="gap:8px">' +
              '<button type="button" class="wb-btn wb-btn-sm" data-mp-action="github-pull" ' + (uiState.busyAction ? 'disabled' : '') + '>' +
                '<span class="material-symbols-outlined">cloud_download</span><span>从 GitHub 拉取为快照并比对合并</span>' +
              '</button>' +
              '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-mp-action="github-push" ' + (uiState.busyAction ? 'disabled' : '') + '>' +
                '<span class="material-symbols-outlined">cloud_upload</span><span>推送云端主库至 GitHub 私有库</span>' +
              '</button>' +
            '</div>' +
          '</div>' +
        '</div>';

      return (
        '<div class="mp-ingest-grid">' + card1 + card2 + card3 + '</div>' +
        masterBrowserPanel +
        githubPanel
      );
    }

    /* ========================================================================
       Tab 3 Renderer: Native WebDAV Direct Strategy & Anti-Overwrite History
       ======================================================================== */

    function buildWebdavCliCommands() {
      var url = uiState.overview.webdavUrl || computeWebdavBaseUrl(ctx, getTargetServer());
      var enabledSlices = WEBDAV_SLICES
        .filter(function (s) { return Boolean(uiState.webdavSlices[s.id]); })
        .map(function (s) { return s.id; });
      var slicesArg = enabledSlices.length > 0 ? enabledSlices.join(',') : 'providers,library,skills,mcp';
      var autoVal = uiState.webdavAuto || 'off';
      var followVal = uiState.webdavFollow || 'off';
      var user = String(uiState.webdavUser || 'magpie').trim() || 'magpie';

      return [
        {
          id: 'on',
          label: '1. 首次绑定此内置 WebDAV 同步网关 (终端输入网关 Token 作为密码 + 本地加密口令)',
          cmd: 'magpie webdav on "' + url + '" --user "' + user + '" --slices ' + slicesArg + ' --auto ' + autoVal + ' --follow ' + followVal
        },
        {
          id: 'set',
          label: '2. 动态调整同步分片、自动轮询间隔与双向/跟随策略',
          cmd: 'magpie webdav set --slices ' + slicesArg + ' --auto ' + autoVal + ' --follow ' + followVal
        },
        {
          id: 'preview',
          label: '3. 同步前干跑预览差异 (不修改任何本地或远端文件)',
          cmd: 'magpie webdav preview'
        },
        {
          id: 'now',
          label: '4. 立即触发一次端到端加密同步',
          cmd: 'magpie webdav now'
        },
        {
          id: 'undo',
          label: '5. 紧急回退本机最近一次同步变更',
          cmd: 'magpie webdav undo-sync'
        }
      ];
    }

    function renderWebdavPane() {
      var ov = uiState.overview;
      var webdavUrl = ov.webdavUrl || computeWebdavBaseUrl(ctx, getTargetServer());
      var cmds = buildWebdavCliCommands();

      var archCard =
        '<div class="mp-panel">' +
          '<div class="mp-panel-head">' +
            '<div>' +
              '<div class="mp-panel-title"><span class="material-symbols-outlined" style="color:var(--emerald)">shield_lock</span>Magpie 原生 WebDAV / GitHub 同步架构与内置防覆盖网关</div>' +
              '<div class="mp-panel-desc">' +
                'Magpie 官方内置 <code class="wb-mono">magpie webdav</code> 与 <code class="wb-mono">magpie github</code> 命令：客户端在本地将各同步分片（slices）加密封装后直传服务端。' +
                '智枢台现已内置标准 WebDAV 协议端点，并在每次收到 <code class="wb-mono">PUT</code> 覆写前自动在 <code class="wb-mono">webdav-history/</code> 生成时间戳历史快照，彻底杜绝单机误操作覆盖丢失！' +
              '</div>' +
            '</div>' +
            '<span class="wb-badge wb-badge-emerald">PROPFIND / MKCOL / GET / PUT / DELETE</span>' +
          '</div>' +

          '<div class="mp-cli-row">' +
            '<div style="min-width:0;flex:1">' +
              '<div class="mp-cli-label">自托管 WebDAV 实时同步端点 URL（支持 Basic Auth 密码填 Gateway Token 或 Bearer 鉴权）</div>' +
              '<div class="mp-cli-code">' + esc(webdavUrl) + '</div>' +
            '</div>' +
            '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-mp-action="copy-text" data-copy="' + esc(webdavUrl) + '" data-label="已复制 WebDAV 地址">' +
              '<span class="material-symbols-outlined">content_copy</span><span>复制 WebDAV URL</span>' +
            '</button>' +
          '</div>' +
        '</div>';

      var generatorCard =
        '<div class="mp-panel">' +
          '<div class="mp-panel-head">' +
            '<div>' +
              '<div class="mp-panel-title"><span class="material-symbols-outlined" style="color:var(--accent)">terminal</span>可视化 magpie webdav 命令行生成器</div>' +
              '<div class="mp-panel-desc">点选需要跨机同步的 Magpie 官方分片（建议排除登录态与本机专属覆写分片），一键复制终端执行命令。</div>' +
            '</div>' +
            '<div class="wb-row" style="gap:6px">' +
              '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-mp-action="slice-preset" data-preset="recommended">推荐跨机核心集</button>' +
              '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-mp-action="slice-preset" data-preset="all">全选 14 项</button>' +
              '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-mp-action="slice-preset" data-preset="minimal">仅 Providers + MCP + Skills</button>' +
            '</div>' +
          '</div>' +

          '<div class="mp-slice-grid">' +
            WEBDAV_SLICES.map(function (sl) {
              var on = Boolean(uiState.webdavSlices[sl.id]);
              return (
                '<button type="button" class="mp-slice-chip' + (on ? ' is-on' : '') + '" data-mp-action="toggle-slice" data-slice="' + esc(sl.id) + '" title="' + esc(sl.desc) + '">' +
                  '<span class="material-symbols-outlined" style="font-size:14px">' + (on ? 'check_circle' : 'add') + '</span>' +
                  '<span>' + esc(sl.label) + '</span>' +
                '</button>'
              );
            }).join('') +
          '</div>' +

          '<div class="wb-row" style="gap:16px;padding-top:4px">' +
            '<div class="wb-row" style="gap:8px">' +
              '<span class="wb-text-secondary" style="font-size:12.5px">自动同步间隔 (auto):</span>' +
              '<select class="wb-select wb-select-sm mp-inline-select" data-mp-webdav-auto>' +
                ['off', '3', '15', '30', '60'].map(function (v) {
                  var txt = v === 'off' ? 'off (仅手动同步)' : ('每 ' + v + ' 分钟');
                  return '<option value="' + v + '"' + (uiState.webdavAuto === v ? ' selected' : '') + '>' + esc(txt) + '</option>';
                }).join('') +
              '</select>' +
            '</div>' +
            '<div class="wb-row" style="gap:8px">' +
              '<span class="wb-text-secondary" style="font-size:12.5px">同步方向策略 (follow):</span>' +
              '<select class="wb-select wb-select-sm mp-inline-select" data-mp-webdav-follow>' +
                '<option value="off"' + (uiState.webdavFollow === 'off' ? ' selected' : '') + '>off — 双向对等同步</option>' +
                '<option value="on"' + (uiState.webdavFollow === 'on' ? ' selected' : '') + '>on — 仅单向跟随服务端 (从节点保护)</option>' +
              '</select>' +
            '</div>' +
            '<div class="wb-row" style="gap:8px">' +
              '<span class="wb-text-secondary" style="font-size:12.5px">Basic 用户名:</span>' +
              '<input type="text" class="wb-input wb-input-sm wb-mono" style="width:120px" data-mp-webdav-user value="' + esc(uiState.webdavUser) + '" />' +
            '</div>' +
          '</div>' +

          '<div class="mp-cli-list">' +
            cmds.map(function (c) {
              return (
                '<div class="mp-cli-row">' +
                  '<div style="min-width:0;flex:1">' +
                    '<div class="mp-cli-label">' + esc(c.label) + '</div>' +
                    '<div class="mp-cli-code">' + esc(c.cmd) + '</div>' +
                  '</div>' +
                  '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-mp-action="copy-text" data-copy="' + esc(c.cmd) + '" data-label="已复制终端命令">' +
                    '<span class="material-symbols-outlined">content_copy</span><span>复制</span>' +
                  '</button>' +
                '</div>'
              );
            }).join('') +
          '</div>' +
        '</div>';

      var hostedAndHistoryGrid =
        '<div class="wb-grid-2">' +
          '<div class="mp-panel">' +
            '<div class="mp-panel-head">' +
              '<div>' +
                '<div class="mp-panel-title"><span class="material-symbols-outlined" style="color:var(--accent)">folder_zip</span>当前 /webdav/ 托管文件 (' + ov.webdavFiles.length + ')</div>' +
                '<div class="mp-panel-desc">由本机或多机 magpie.exe 通过 WebDAV 协议上传的实时加密分片文件。</div>' +
              '</div>' +
              '<button type="button" class="wb-btn wb-btn-sm" data-mp-action="export-webdav-tar">' +
                '<span class="material-symbols-outlined">download</span><span>导出 WebDAV 目录 (.tar.gz)</span>' +
              '</button>' +
            '</div>' +
            (ov.webdavFiles.length > 0
              ? '<div class="wb-table-wrap">' +
                  '<table class="wb-table">' +
                    '<thead><tr><th>文件路径</th><th>大小</th><th>更新时间</th></tr></thead>' +
                    '<tbody>' +
                      ov.webdavFiles.map(function (f) {
                        return (
                          '<tr>' +
                            '<td class="wb-mono"><span class="material-symbols-outlined" style="font-size:15px;color:var(--emerald);margin-right:6px">shield_lock</span>' + esc(f.path) + '</td>' +
                            '<td class="wb-mono wb-text-secondary">' + esc(formatBytes(f.sizeBytes)) + '</td>' +
                            '<td class="wb-text-muted" title="' + esc(formatFullTime(f.updatedAt)) + '">' + esc(formatRelTime(f.updatedAt)) + '</td>' +
                          '</tr>'
                        );
                      }).join('') +
                    '</tbody>' +
                  '</table>' +
                '</div>'
              : '<div class="wb-empty" style="padding:26px"><span class="material-symbols-outlined">cloud_upload</span><div class="wb-empty-title">暂无 WebDAV 上传文件</div><div class="wb-empty-desc">在任意终端执行上方 magpie webdav on 与 magpie webdav now 后即可在此看到托管分片</div></div>') +
          '</div>' +

          '<div class="mp-panel">' +
            '<div class="mp-panel-head">' +
              '<div>' +
                '<div class="mp-panel-title"><span class="material-symbols-outlined" style="color:var(--amber)">restore</span>防覆盖自动历史备份 (webdav-history/)</div>' +
                '<div class="mp-panel-desc">每次 WebDAV PUT 写入覆写旧文件前自动留存历史副本，支持一键无损回滚。</div>' +
              '</div>' +
              '<span class="wb-badge wb-badge-amber">' + ov.webdavHistory.length + ' 份历史版本</span>' +
            '</div>' +
            (ov.webdavHistory.length > 0
              ? '<div class="wb-stack-sm">' +
                  ov.webdavHistory.map(function (h) {
                    return (
                      '<div class="mp-cli-row">' +
                        '<div style="min-width:0;flex:1">' +
                          '<div class="wb-row" style="gap:8px">' +
                            '<span class="wb-mono" style="font-weight:600">' + esc(h.path) + '</span>' +
                            '<span class="wb-badge wb-badge-neutral">' + esc(formatBytes(h.sizeBytes)) + '</span>' +
                            (h.sha256 ? '<span class="wb-mono wb-text-muted" style="font-size:11px">' + esc(h.sha256.slice(0, 10)) + '</span>' : '') +
                          '</div>' +
                          '<div class="wb-text-muted" style="font-size:11.5px;margin-top:3px">' +
                            esc(formatRelTime(h.createdAt)) + ' (' + esc(formatFullTime(h.createdAt)) + ') · ID: ' + esc(h.id) +
                          '</div>' +
                        '</div>' +
                        '<button type="button" class="wb-btn wb-btn-sm" data-mp-action="restore-webdav-history" data-history-id="' + esc(h.id) + '" ' + (uiState.busyAction ? 'disabled' : '') + '>' +
                          '<span class="material-symbols-outlined">restore</span><span>一键回滚此历史版本</span>' +
                        '</button>' +
                      '</div>'
                    );
                  }).join('') +
                '</div>'
              : '<div class="wb-empty" style="padding:26px"><span class="material-symbols-outlined">history</span><div class="wb-empty-title">暂无覆盖历史快照</div><div class="wb-empty-desc">当 /webdav/ 中的同名文件发生更新覆写时，旧版本将自动归档于此</div></div>') +
          '</div>' +
        '</div>';

      return archCard + generatorCard + hostedAndHistoryGrid;
    }

    /* ========================================================================
       Tab 4 Renderer: Multi-Machine Snapshots & Merge Commit History
       ======================================================================== */

    function buildHistoryListRowsHtml() {
      var snaps = uiState.overview.snapshots || [];
      var q = String(uiState.historySearch || '').trim().toLowerCase();
      var dev = uiState.historyDeviceFilter || 'all';

      var filtered = snaps.filter(function (s) {
        if (dev !== 'all' && s.deviceName !== dev) return false;
        if (q) {
          var hay = (s.deviceName + ' ' + s.label + ' ' + s.id).toLowerCase();
          if (hay.indexOf(q) < 0) return false;
        }
        return true;
      });

      if (snaps.length === 0) {
        return (
          '<div class="wb-empty">' +
            '<span class="material-symbols-outlined">history</span>' +
            '<div class="wb-empty-title">暂无设备备份快照或合并历史</div>' +
            '<div class="wb-empty-desc">点击右上角「扫描本机 Magpie」或「上传备份 / 快照」保存多台电脑的配置版本。</div>' +
          '</div>'
        );
      }
      if (filtered.length === 0) {
        return '<div class="wb-empty"><span class="material-symbols-outlined">search</span><div class="wb-empty-title">未找到匹配的快照记录</div></div>';
      }

      return filtered.map(function (s) {
        var sum = s.summary || summarizeMagpieFiles(s.files, s);
        var isMerge = s.kind === 'merge';
        return (
          '<div class="mp-snap-row">' +
            '<div class="mp-snap-meta">' +
              '<div class="wb-row" style="gap:8px">' +
                '<span class="wb-badge ' + (isMerge ? 'wb-badge-violet' : 'wb-badge-cyan') + '">' +
                  '<span class="material-symbols-outlined" style="font-size:13px">' + (isMerge ? 'merge' : 'devices') + '</span>' +
                  esc(s.deviceName) +
                '</span>' +
                '<span style="font-weight:600;font-size:14px;color:var(--text-primary)">' + esc(s.label) + '</span>' +
                '<span class="wb-mono wb-text-muted" style="font-size:11.5px" title="' + esc(formatFullTime(s.createdAt)) + '">' +
                  esc(formatRelTime(s.createdAt)) + ' · ' + esc(s.id) +
                '</span>' +
              '</div>' +
              '<div class="mp-snap-pills">' +
                '<span class="wb-badge wb-badge-neutral">' + sum.providersCount + ' Providers</span>' +
                '<span class="wb-badge wb-badge-neutral">' + sum.mcpCount + ' MCPs</span>' +
                '<span class="wb-badge wb-badge-neutral">' + sum.skillsCount + ' Skills</span>' +
                '<span class="wb-badge wb-badge-neutral">' + sum.customFilesCount + ' Custom Files</span>' +
                '<span class="wb-text-muted wb-mono" style="font-size:11.5px">' + sum.fileCount + ' 文件 · ' + esc(formatBytes(sum.totalBytes)) + '</span>' +
              '</div>' +
            '</div>' +
            '<div class="mp-snap-actions">' +
              '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-mp-action="diff-snap-with-master" data-snap-id="' + esc(s.id) + '">' +
                '<span class="material-symbols-outlined">difference</span><span>与主库对比合并</span>' +
              '</button>' +
              '<button type="button" class="wb-btn wb-btn-sm" data-mp-action="promote-snap-master" data-snap-id="' + esc(s.id) + '" ' + (uiState.busyAction ? 'disabled' : '') + '>' +
                '<span class="material-symbols-outlined">restore</span><span>设为主库</span>' +
              '</button>' +
              '<button type="button" class="wb-btn wb-btn-sm" data-mp-action="download-snap-tar" data-snap-id="' + esc(s.id) + '">' +
                '<span class="material-symbols-outlined">download</span><span>下载 .tar.gz</span>' +
              '</button>' +
              '<button type="button" class="wb-btn wb-btn-danger wb-btn-sm" data-mp-action="delete-snap" data-snap-id="' + esc(s.id) + '" ' + (uiState.busyAction ? 'disabled' : '') + '>' +
                '<span class="material-symbols-outlined">delete</span><span>删除</span>' +
              '</button>' +
            '</div>' +
          '</div>'
        );
      }).join('');
    }

    function renderHistoryPane() {
      var snaps = uiState.overview.snapshots || [];
      var devices = {};
      snaps.forEach(function (s) { if (s.deviceName) devices[s.deviceName] = 1; });
      var deviceKeys = Object.keys(devices);

      return (
        '<div class="mp-panel">' +
          '<div class="mp-panel-head">' +
            '<div>' +
              '<div class="mp-panel-title"><span class="material-symbols-outlined" style="color:var(--accent)">history</span>多机配置快照与智能合并提交历史</div>' +
              '<div class="mp-panel-desc">任选一台电脑的历史快照即可一键载入「冲突对比与智能合并」工作台与主库逐项合并，或直接回滚设为主库、导出 .tar.gz。</div>' +
            '</div>' +
          '</div>' +

          '<div class="mp-search-bar">' +
            '<div class="mp-search-box">' +
              '<span class="material-symbols-outlined">search</span>' +
              '<input type="text" class="wb-input wb-input-sm" data-mp-history-search value="' + esc(uiState.historySearch) + '" placeholder="搜索设备名、快照备注或版本号…" />' +
            '</div>' +
            '<select class="wb-select wb-select-sm mp-inline-select" data-mp-history-device>' +
              '<option value="all"' + (uiState.historyDeviceFilter === 'all' ? ' selected' : '') + '>全部设备 (' + deviceKeys.length + ')</option>' +
              deviceKeys.map(function (d) {
                return '<option value="' + esc(d) + '"' + (uiState.historyDeviceFilter === d ? ' selected' : '') + '>' + esc(d) + '</option>';
              }).join('') +
            '</select>' +
          '</div>' +

          '<div class="mp-snap-list" data-mp-history-list-slot>' +
            buildHistoryListRowsHtml() +
          '</div>' +
        '</div>'
      );
    }

    /* ========================================================================
       Modals: Cloud Master File Preview/Editor & Merged Download Picker
       ======================================================================== */

    function openMasterFileEditorModal(existingPath, isCreateNew) {
      fetchSnapshotWithFilesCached('master', false).catch(function () {
        return { id: 'master', revision: 0, files: [] };
      }).then(function (masterSnap) {
        if (isUnmounted) return;
        var allFiles = Array.isArray(masterSnap.files) ? deepClone(masterSnap.files) : [];
        var targetFile = isCreateNew
          ? { path: 'custom-backups/notes.md', content: '# Custom Backup Note\n', encoding: 'utf8', sizeBytes: 21, sha256: '' }
          : allFiles.find(function (f) { return f.path === existingPath; });

        if (!targetFile) {
          ctx.ui.toast('未在云端主库中找到文件: ' + existingPath, 'warning');
          return;
        }

        var isUtf8 = targetFile.encoding === 'utf8';
        ctx.ui.openModal({
          title: isCreateNew ? '新建云端主库备份文件' : ('预览 / 编辑云端文件 — ' + targetFile.path),
          subtitle: isUtf8
            ? ('大小 ' + formatBytes(targetFile.sizeBytes) + ' · 保存后将自动生成云端主库新修订版本')
            : ('二进制 / 加密归档文件 (' + formatBytes(targetFile.sizeBytes) + ') · SHA-256: ' + (targetFile.sha256 || '')),
          width: 720,
          render: function (bodyEl, close) {
            if (!isUtf8) {
              bodyEl.innerHTML =
                '<div class="wb-stack-sm">' +
                  '<div class="wb-code-block">路径: ' + esc(targetFile.path) + '\n编码: Base64 Binary\n大小: ' + esc(formatBytes(targetFile.sizeBytes)) + '\nSHA-256: ' + esc(targetFile.sha256) + '</div>' +
                  '<div class="wb-confirm-actions">' +
                    '<button type="button" class="wb-btn wb-btn-ghost" data-m-close>关闭</button>' +
                    '<button type="button" class="wb-btn wb-btn-primary" data-m-dl><span class="material-symbols-outlined">download</span>下载此二进制文件</button>' +
                  '</div>' +
                '</div>';
              bodyEl.querySelector('[data-m-close]').addEventListener('click', close);
              bodyEl.querySelector('[data-m-dl]').addEventListener('click', function () {
                var raw = base64ToBytes(targetFile.content);
                triggerBlobDownload(new Blob([raw], { type: 'application/octet-stream' }), targetFile.path.split('/').pop());
              });
              return;
            }

            bodyEl.innerHTML =
              '<div class="wb-stack-sm">' +
                (isCreateNew
                  ? '<div class="wb-field">' +
                      '<label class="wb-label"><span>相对保存路径 (支持任意多级目录)</span></label>' +
                      '<input type="text" class="wb-input wb-mono" data-m-path value="' + esc(targetFile.path) + '" placeholder="custom-backups/my-config.json" />' +
                    '</div>'
                  : '') +
                '<div class="wb-field">' +
                  '<label class="wb-label">' +
                    '<span>文件内容 (UTF-8)</span>' +
                    (targetFile.path.toLowerCase().endsWith('.json')
                      ? '<button type="button" class="wb-text-accent" style="font-size:12px" data-m-format-json>格式化并校验 JSON</button>'
                      : '') +
                  '</label>' +
                  '<textarea class="wb-textarea wb-mono" data-m-content spellcheck="false" style="min-height:300px;font-size:12px">' + esc(targetFile.content) + '</textarea>' +
                '</div>' +
                '<div class="wb-mono" data-m-msg style="font-size:11.5px;color:var(--text-muted)"></div>' +
                '<div class="wb-confirm-actions">' +
                  '<button type="button" class="wb-btn wb-btn-ghost" data-m-cancel>取消</button>' +
                  '<button type="button" class="wb-btn wb-btn-ghost" data-m-copy><span class="material-symbols-outlined">content_copy</span>复制全文</button>' +
                  '<button type="button" class="wb-btn wb-btn-primary" data-m-save><span class="material-symbols-outlined">save</span>保存至云端主库</button>' +
                '</div>' +
              '</div>';

            var ta = bodyEl.querySelector('[data-m-content]');
            var msgEl = bodyEl.querySelector('[data-m-msg]');
            var fmtBtn = bodyEl.querySelector('[data-m-format-json]');

            if (fmtBtn) {
              fmtBtn.addEventListener('click', function () {
                var parsed = tryParseJson(ta.value);
                if (!parsed.ok) {
                  msgEl.style.color = 'var(--rose)';
                  msgEl.textContent = 'JSON 语法错误: ' + parsed.error;
                } else {
                  ta.value = JSON.stringify(parsed.value, null, 2) + '\n';
                  msgEl.style.color = 'var(--emerald)';
                  msgEl.textContent = 'JSON 校验通过并已格式化';
                }
              });
            }

            bodyEl.querySelector('[data-m-cancel]').addEventListener('click', close);
            bodyEl.querySelector('[data-m-copy]').addEventListener('click', function () {
              ctx.ui.copyText(ta.value, '已复制文件内容');
            });
            bodyEl.querySelector('[data-m-save]').addEventListener('click', function () {
              var pathEl = bodyEl.querySelector('[data-m-path]');
              var finalPath = isCreateNew ? normPath(pathEl ? pathEl.value : '') : targetFile.path;
              if (!isSafeRelPath(finalPath)) {
                msgEl.style.color = 'var(--rose)';
                msgEl.textContent = '请输入合法的相对文件路径（禁止包含 ..）';
                return;
              }
              if (finalPath.toLowerCase().endsWith('.json')) {
                var chk = tryParseJson(ta.value);
                if (!chk.ok) {
                  msgEl.style.color = 'var(--rose)';
                  msgEl.textContent = 'JSON 语法错误，请修正后再保存: ' + chk.error;
                  return;
                }
              }

              var nextRec = createUtf8FileRecord(finalPath, ta.value);
              var idx = allFiles.findIndex(function (f) { return f.path === finalPath; });
              if (idx >= 0) allFiles[idx] = nextRec;
              else allFiles.push(nextRec);

              var saveBtn = bodyEl.querySelector('[data-m-save]');
              saveBtn.disabled = true;
              apiCommitMerge(ctx, getTargetServer(), {
                label: (isCreateNew ? '新建云端文件 ' : '在线编辑主库文件 ') + finalPath,
                sourceDevice: 'Workbench-Editor',
                baseSnapshotIds: ['master'],
                files: allFiles
              }).then(function () {
                if (isUnmounted) return;
                close();
                ctx.ui.toast('已保存 ' + finalPath + ' 至云端主库', 'success');
                loadOverviewAndHydrate({ clearCache: true, autoRecompare: true });
              }).catch(function (err) {
                if (isUnmounted) return;
                saveBtn.disabled = false;
                msgEl.style.color = 'var(--rose)';
                msgEl.textContent = '保存失败: ' + (err && err.message ? err.message : String(err));
              });
            });
          }
        });
      });
    }

    function openDownloadMergedModal(compiled) {
      if (!compiled || !compiled.files.length) {
        ctx.ui.toast('当前没有可导出的合并结果文件', 'warning');
        return;
      }
      ctx.ui.openModal({
        title: '下载合并结果 (' + compiled.files.length + ' 个文件)',
        subtitle: '可导出为标准 .tar.gz 压缩归档（直接解压至 ~/.config/magpie）或完整结构化 JSON 快照包',
        width: 500,
        render: function (bodyEl, close) {
          bodyEl.innerHTML =
            '<div class="wb-stack-sm">' +
              '<button type="button" class="wb-btn wb-btn-primary" style="width:100%;justify-content:center;height:42px" data-dl-targz>' +
                '<span class="material-symbols-outlined">archive</span>' +
                '<span>下载 .tar.gz 标准归档包 (推荐 · 可直接 tar -xzf 解压)</span>' +
              '</button>' +
              '<button type="button" class="wb-btn" style="width:100%;justify-content:center;height:42px" data-dl-json>' +
                '<span class="material-symbols-outlined">code</span>' +
                '<span>下载 .json 结构化快照包 (含全部文件内容与 SHA-256)</span>' +
              '</button>' +
            '</div>';

          bodyEl.querySelector('[data-dl-targz]').addEventListener('click', function () {
            buildTarGzBlob(compiled.files).then(function (built) {
              var stamp = new Date().toISOString().slice(0, 10);
              var fn = 'magpie-merged-' + stamp + built.ext;
              triggerBlobDownload(built.blob, fn);
              ctx.ui.toast('已导出合并归档: ' + fn, 'success');
              close();
            });
          });

          bodyEl.querySelector('[data-dl-json]').addEventListener('click', function () {
            var stamp = new Date().toISOString().slice(0, 10);
            var payload = {
              schema: 'mcp-relay-magpie-merged-v1',
              exportedAt: new Date().toISOString(),
              stats: compiled.stats,
              files: compiled.files
            };
            var blob = new Blob([JSON.stringify(payload, null, 2) + '\n'], { type: 'application/json;charset=utf-8' });
            triggerBlobDownload(blob, 'magpie-merged-' + stamp + '.json');
            ctx.ui.toast('已导出 JSON 快照包', 'success');
            close();
          });
        }
      });
    }

    /* ========================================================================
       Action Handlers
       ======================================================================== */

    function findConflictItemInPlan(uid) {
      var plan = uiState.mergePlan;
      if (!plan) return null;
      for (var i = 0; i < plan.sections.length; i++) {
        var list = listSectionItems(plan.sections[i]);
        for (var j = 0; j < list.length; j++) {
          if (list[j].uid === uid) return list[j];
        }
      }
      for (var k = 0; k < plan.conflictCustomFiles.length; k++) {
        if (plan.conflictCustomFiles[k].uid === uid) return plan.conflictCustomFiles[k];
      }
      return null;
    }

    function performLocalMagpieScan(jumpToCompare) {
      savePersistedDeployerUrl(uiState.deployerUrl);
      uiState.busyAction = true;
      renderAll();

      return apiScanLocalDeployer(ctx, uiState.deployerUrl, {
        includeSignins: Boolean(uiState.localIncludeSignins),
        includeSkills: Boolean(uiState.localIncludeSkills)
      }).then(function (res) {
        if (isUnmounted) return;
        uiState.busyAction = false;
        if (res.skillsSummary) {
          uiState.localSkillsSummary = res.skillsSummary;
        }
        var files = res.files || [];
        if (files.length === 0) {
          renderAll();
          ctx.ui.toast('已连接 Deployer，但本机 ' + (res.configDir || '~/.config/magpie') + ' 目录为空', 'warning', 3600);
          return;
        }
        if (res.deviceName) uiState.localScanDevice = res.deviceName;
        uiState.localTempSnapshot = {
          id: LOCAL_TEMP_ID,
          deviceName: uiState.localScanDevice || res.deviceName || 'Local-PC',
          label: '本机采集 (' + (res.configDir || '~/.config/magpie') + ')',
          configDir: res.configDir || '~/.config/magpie',
          createdAt: new Date().toISOString(),
          skillsSummary: res.skillsSummary || null,
          files: files,
          summary: summarizeMagpieFiles(files)
        };

        var skHint = (res.skillsSummary && res.skillsSummary.skillFoldersCount > 0 && !uiState.localIncludeSkills)
          ? (' · 检测到 ' + res.skillsSummary.skillFoldersCount + ' 个 Skills 可一键同步至技能库')
          : '';
        ctx.ui.toast('已采集本机 Magpie 配置：共 ' + files.length + ' 个文件 (' + uiState.localTempSnapshot.deviceName + ')' + skHint, 'success', 3400);

        if (jumpToCompare) {
          uiState.userPickedTab = true;
          uiState.activeTab = 'merge';
          uiState.baseId = uiState.overview.master
            ? 'master'
            : (uiState.overview.snapshots[0] ? uiState.overview.snapshots[0].id : LOCAL_TEMP_ID);
          uiState.incomingId = LOCAL_TEMP_ID;
          return runSemanticComparison({ force: false });
        }
        renderAll();
      }).catch(function (err) {
        if (isUnmounted) return;
        uiState.busyAction = false;
        renderAll();
        ctx.ui.toast('连接本机 Deployer (' + uiState.deployerUrl + ') 失败: ' + (err && err.message ? err.message : '请确认本地 Deployer 已启动或直接使用右侧拖拽上传文件夹'), 'warning', 4500);
      });
    }

    function handleImportMagpieSkillsToLibrary() {
      savePersistedDeployerUrl(uiState.deployerUrl);
      uiState.busyAction = true;
      uiState.transferProgress = {
        active: true,
        title: '正在扫描并提取 Magpie Skills 至本方技能库…',
        percent: 15,
        detail: '正在读取 library/skills 目录结构…'
      };
      renderAll();

      function resolveFallbackSkillsFromSnapshots(primaryErr) {
        var stagedExtracted = extractSkillPayloadsFromMagpieFiles(uiState.stagedUploadFiles, '拖入暂存目录');
        if (stagedExtracted.length > 0) {
          return Promise.resolve({ skills: stagedExtracted, source: '拖入暂存目录' });
        }
        var localTempExtracted = uiState.localTempSnapshot
          ? extractSkillPayloadsFromMagpieFiles(uiState.localTempSnapshot.files, '本机临时快照')
          : [];
        if (localTempExtracted.length > 0) {
          return Promise.resolve({ skills: localTempExtracted, source: '本机采集快照' });
        }
        if (uiState.overview && uiState.overview.master) {
          return fetchSnapshotWithFilesCached('master', false).then(function (masterSnap) {
            var masterExtracted = extractSkillPayloadsFromMagpieFiles(masterSnap && masterSnap.files, '云端主库');
            if (masterExtracted.length > 0) {
              return { skills: masterExtracted, source: '云端主库' };
            }
            if (primaryErr) throw primaryErr;
            return { skills: [], source: '' };
          });
        }
        if (primaryErr) return Promise.reject(primaryErr);
        return Promise.resolve({ skills: [], source: '' });
      }

      var scanPromise;
      if (ctx && ctx.adapter && typeof ctx.adapter.scanLocalMagpieSkills === 'function') {
        scanPromise = Promise.resolve(ctx.adapter.scanLocalMagpieSkills(uiState.deployerUrl)).then(
          function (res) {
            var list = (res && Array.isArray(res.skills)) ? res.skills : [];
            if (list.length > 0) {
              uiState.localSkillsSummary = {
                skillFoldersCount: list.length,
                totalFiles: res.totalFiles || 0
              };
              return { skills: list, source: '本机 Deployer' };
            }
            return resolveFallbackSkillsFromSnapshots(null);
          },
          function (err) {
            return resolveFallbackSkillsFromSnapshots(err);
          }
        );
      } else {
        scanPromise = resolveFallbackSkillsFromSnapshots(null);
      }

      return scanPromise.then(function (found) {
        if (isUnmounted) return;
        var skillsList = (found && Array.isArray(found.skills)) ? found.skills : [];
        if (skillsList.length === 0) {
          uiState.busyAction = false;
          setTransferProgressInPlace(null);
          renderAll();
          ctx.ui.toast('未在 Magpie library/skills 目录或云端主库中发现可提取的 Skill 技能包', 'warning', 3600);
          return;
        }

        setTransferProgressInPlace({
          active: true,
          title: '正在批量写入本方技能库…',
          percent: 78,
          detail: '正在合并 ' + skillsList.length + ' 个 Magpie Skills 并通过 Gzip 持久化同步…'
        });

        var batchRes;
        if (ctx.store && typeof ctx.store.upsertSkillsBatch === 'function') {
          batchRes = ctx.store.upsertSkillsBatch(skillsList);
        } else {
          var addedFallback = 0;
          skillsList.forEach(function (sk) {
            if (ctx.store && typeof ctx.store.addSkill === 'function') {
              ctx.store.addSkill(sk);
              addedFallback++;
            }
          });
          batchRes = { addedCount: addedFallback, updatedCount: 0, unchangedCount: 0 };
        }

        uiState.busyAction = false;
        uiState.lastSkillsImportResult = {
          total: skillsList.length,
          added: batchRes.addedCount || 0,
          updated: batchRes.updatedCount || 0,
          unchanged: batchRes.unchangedCount || 0,
          source: found.source || 'Magpie'
        };
        setTransferProgressInPlace(null);
        renderAll();

        ctx.ui.toast(
          '已将 ' + skillsList.length + ' 个 Magpie Skills 同步至本方 Skill 技能库（新增 ' + (batchRes.addedCount || 0) + ' / 更新 ' + (batchRes.updatedCount || 0) + '）',
          'success',
          4200
        );
      }).catch(function (err) {
        if (isUnmounted) return;
        uiState.busyAction = false;
        setTransferProgressInPlace(null);
        renderAll();
        ctx.ui.toast(
          '提取 Magpie Skills 失败: ' + (err && err.message ? err.message : String(err)) + '（也可将 library/skills 文件夹拖入右侧卡片后再点提取）',
          'warning',
          4500
        );
      });
    }

    function handleStageIncomingFiles(recordsPromise) {
      recordsPromise.then(function (list) {
        if (isUnmounted) return;
        setTransferProgressInPlace(null);
        var skipped = list.filter(function (x) { return x && x.skippedTooLarge; });
        var valid = list.filter(function (x) { return x && !x.skippedTooLarge && x.path; });
        if (skipped.length > 0) {
          ctx.ui.toast('已跳过 ' + skipped.length + ' 个超过 8MB 限制的超大文件', 'warning', 3200);
        }
        if (valid.length === 0) {
          if (skipped.length === 0) ctx.ui.toast('未读取到有效文件', 'warning');
          return;
        }

        // Merge with existing staged files by path
        var map = {};
        (uiState.stagedUploadFiles || []).forEach(function (f) { map[f.path] = f; });
        valid.forEach(function (f) { map[f.path] = f; });
        uiState.stagedUploadFiles = Object.keys(map).sort().map(function (k) { return map[k]; });

        // Also register as localTempSnapshot so Tab 1 can compare immediately even before uploading!
        uiState.localTempSnapshot = {
          id: LOCAL_TEMP_ID,
          deviceName: uiState.uploadDeviceName || 'Local-Drop',
          label: '拖入暂存文件 (' + uiState.stagedUploadFiles.length + ' 个)',
          configDir: '本地拖入暂存',
          createdAt: new Date().toISOString(),
          files: deepClone(uiState.stagedUploadFiles),
          summary: summarizeMagpieFiles(uiState.stagedUploadFiles)
        };

        renderAll();
        ctx.ui.toast('已载入 ' + valid.length + ' 个文件，点击「立即上传快照」即可保存至远端库', 'info', 2800);
      }).catch(function () {
        if (!isUnmounted) setTransferProgressInPlace(null);
      });
    }

    function commitStagedUploadSnapshot() {
      var files = uiState.stagedUploadFiles || [];
      if (!files.length) {
        ctx.ui.toast('请先拖入或选择要备份的文件/文件夹', 'warning');
        return;
      }
      var srv = getTargetServer();
      var hadMasterBefore = Boolean(uiState.overview.master);
      uiState.busyAction = true;
      uiState.transferProgress = {
        active: true,
        title: '正在上传设备快照 (' + files.length + ' 个文件)…',
        percent: 3,
        detail: '准备 Gzip 增量分块传输…'
      };
      renderAll();

      var onProg = makeTransferProgressCallback('正在上传设备快照 (' + files.length + ' 个文件)…');
      apiPushSnapshot(ctx, srv, {
        deviceName: uiState.uploadDeviceName || 'Workstation',
        label: uiState.uploadLabel || ('上传备份 (' + files.length + ' 文件)'),
        promoteToMaster: !hadMasterBefore,
        files: files
      }, onProg).then(function (res) {
        if (isUnmounted) return;
        uiState.busyAction = false;
        setTransferProgressInPlace(null);
        uiState.stagedUploadFiles = [];
        var createdId = (res && res.snapshot && res.snapshot.id) || '';
        ctx.ui.toast(
          !hadMasterBefore
            ? ('已上传 ' + files.length + ' 个文件并初始化为云端主库 (v1)')
            : ('已上传设备快照 (' + files.length + ' 个文件)'),
          'success'
        );

        return loadOverviewAndHydrate({ clearCache: true, skipInitialRender: true }).then(function () {
          if (isUnmounted) return;
          if (uiState.uploadJumpToMerge && hadMasterBefore && createdId) {
            uiState.userPickedTab = true;
            uiState.activeTab = 'merge';
            uiState.baseId = 'master';
            uiState.incomingId = createdId;
            return runSemanticComparison({ force: true });
          }
          renderAll();
        });
      }).catch(function (err) {
        if (isUnmounted) return;
        uiState.busyAction = false;
        setTransferProgressInPlace(null);
        renderAll();
        ctx.ui.toast('上传快照失败: ' + (err && err.message ? err.message : String(err)), 'error', 3800);
      });
    }

    function handleInjectHostedMcpsToMaster() {
      var srv = getTargetServer();
      var st = ctx.store.getState();
      var mcps = (st.mcps || []).filter(function (m) {
        return !srv || m.serverId === srv.id;
      });
      var gwBase = (ctx.adapter && typeof ctx.adapter.getServerGatewayBaseUrl === 'function' && ctx.adapter.getServerGatewayBaseUrl(srv)) ||
        (global.location && /^https?:$/i.test(global.location.protocol) ? global.location.origin : 'http://127.0.0.1:8443');
      var cleanBase = gwBase.replace(/\/+$/, '');
      var token = getServerAuthToken(ctx, srv);
      var authHeaders = token ? { Authorization: 'Bearer ' + token } : {};

      var toInject = [];
      if (uiState.mcpInjectSelected['__super_gateway__']) {
        toInject.push({
          name: 'mcp-relay-all',
          transport: 'http',
          url: cleanBase + '/mcp/all',
          headers: deepClone(authHeaders)
        });
      }
      mcps.forEach(function (m) {
        if (!uiState.mcpInjectSelected[m.id]) return;
        var ep = m.endpointUrl ||
          ((ctx.adapter && typeof ctx.adapter.getMcpExposedUrl === 'function')
            ? ctx.adapter.getMcpExposedUrl(srv, m.slug || m.name)
            : (cleanBase + '/mcp/' + (m.slug || m.name)));
        toInject.push({
          name: m.slug || m.name,
          transport: 'http',
          url: ep,
          headers: deepClone(authHeaders)
        });
      });

      if (toInject.length === 0) {
        ctx.ui.toast('请至少勾选一个要注入的 MCP 服务或 /mcp/all 超级网关', 'warning');
        return;
      }

      uiState.busyAction = true;
      renderAll();

      fetchSnapshotWithFilesCached('master', false).catch(function () {
        return { id: 'master', revision: 0, files: [] };
      }).then(function (masterSnap) {
        if (isUnmounted) return;
        var files = Array.isArray(masterSnap.files) ? deepClone(masterSnap.files) : [];
        var libIdx = files.findIndex(function (f) { return f.path.toLowerCase() === 'library.json'; });
        var libObj = { instructions: '', mcp: [], skills: [], applied: {} };
        if (libIdx >= 0 && files[libIdx].encoding === 'utf8') {
          var parsed = tryParseJson(files[libIdx].content);
          if (parsed.ok && parsed.value && typeof parsed.value === 'object' && !Array.isArray(parsed.value)) {
            libObj = parsed.value;
          }
        }

        var targetMcpField = libObj.mcp !== undefined
          ? 'mcp'
          : (libObj.mcpServers !== undefined ? 'mcpServers' : (libObj.mcps !== undefined ? 'mcps' : 'mcp'));

        if (libObj[targetMcpField] && !Array.isArray(libObj[targetMcpField]) && typeof libObj[targetMcpField] === 'object') {
          toInject.forEach(function (entry) {
            var copy = deepClone(entry);
            delete copy.name;
            libObj[targetMcpField][entry.name] = copy;
          });
        } else {
          var arr = Array.isArray(libObj[targetMcpField]) ? libObj[targetMcpField].slice() : [];
          toInject.forEach(function (entry) {
            var idx = arr.findIndex(function (x) { return x && (x.name === entry.name || x.id === entry.name); });
            if (idx >= 0) arr[idx] = Object.assign({}, arr[idx], entry);
            else arr.push(entry);
          });
          libObj[targetMcpField] = arr;
        }

        var updatedLib = createUtf8FileRecord('library.json', JSON.stringify(libObj, null, 2) + '\n');
        if (libIdx >= 0) files[libIdx] = updatedLib;
        else files.unshift(updatedLib);

        return apiCommitMerge(ctx, srv, {
          label: '注入 ' + toInject.length + ' 个智枢台托管端点至 library.json',
          sourceDevice: (srv && srv.name) || 'MCP-Relay-Gateway',
          baseSnapshotIds: ['master'],
          files: files
        }, makeTransferProgressCallback('正在更新云端主库 library.json…'));
      }).then(function () {
        if (isUnmounted) return;
        uiState.busyAction = false;
        setTransferProgressInPlace(null);
        ctx.ui.toast('已将 ' + toInject.length + ' 个托管 MCP 服务端点无损并入云端主库 library.json', 'success');
        loadOverviewAndHydrate({ clearCache: true, autoRecompare: true });
      }).catch(function (err) {
        if (isUnmounted) return;
        uiState.busyAction = false;
        setTransferProgressInPlace(null);
        renderAll();
        ctx.ui.toast('注入 library.json 失败: ' + (err && err.message ? err.message : String(err)), 'error', 3800);
      });
    }

    function handleGithubSyncAction(direction) {
      var parsed = parseOwnerRepoInput(uiState.githubOwnerRepo, uiState.githubFolder);
      savePersistedGithubCfg({
        ownerRepo: uiState.githubOwnerRepo,
        branch: uiState.githubBranch,
        folder: parsed.folder,
        token: uiState.githubToken
      });

      uiState.busyAction = true;
      renderAll();

      apiSyncGithub(ctx, getTargetServer(), {
        owner: parsed.owner,
        repo: parsed.repo,
        branch: uiState.githubBranch,
        folder: parsed.folder,
        token: uiState.githubToken,
        direction: direction
      }).then(function (res) {
        if (isUnmounted) return;
        uiState.busyAction = false;
        if (direction === 'push') {
          renderAll();
          ctx.ui.toast('已将云端主库推送至 GitHub 私有仓库 ' + parsed.owner + '/' + parsed.repo + ' (' + parsed.folder + ')', 'success', 3600);
          return;
        }
        var pulledSnapId = (res && res.snapshot && res.snapshot.id) || (res && res.snapshotId) || '';
        ctx.ui.toast('已从 GitHub 拉取备份快照，正在载入冲突合并台与主库比对…', 'success', 3200);
        return loadOverviewAndHydrate({ clearCache: true, skipInitialRender: true }).then(function () {
          if (isUnmounted) return;
          var targetSnapId = pulledSnapId || (uiState.overview.snapshots[0] && uiState.overview.snapshots[0].id) || '';
          if (targetSnapId) {
            uiState.userPickedTab = true;
            uiState.activeTab = 'merge';
            uiState.baseId = uiState.overview.master ? 'master' : targetSnapId;
            uiState.incomingId = targetSnapId;
            return runSemanticComparison({ force: true });
          }
          renderAll();
        });
      }).catch(function (err) {
        if (isUnmounted) return;
        uiState.busyAction = false;
        renderAll();
        ctx.ui.toast('GitHub 同步失败: ' + (err && err.message ? err.message : String(err)), 'error', 4200);
      });
    }

    /* ========================================================================
       Main Render & Delegated Event Wiring (IME-safe + Focus-safe)
       ======================================================================== */

    function bindLiveInputsAndDropzone() {
      // Tab 2: Dropzone drag-and-drop
      var dz = container.querySelector('[data-mp-dropzone]');
      var fileInp = container.querySelector('[data-mp-file-input]');
      var folderInp = container.querySelector('[data-mp-folder-input]');
      var onLocalParseProg = function (pInfo) {
        if (!pInfo || isUnmounted) return;
        setTransferProgressInPlace({
          active: true,
          title: '正在解析本地拖入/选择文件…',
          percent: pInfo.percent || 1,
          detail: pInfo.detail || ('正在解析文件 ' + (pInfo.done || 0) + ' / ' + (pInfo.total || 0) + '...')
        });
      };
      if (dz) {
        dz.addEventListener('dragover', function (ev) {
          ev.preventDefault();
          dz.classList.add('is-dragover');
        });
        dz.addEventListener('dragleave', function () {
          dz.classList.remove('is-dragover');
        });
        dz.addEventListener('drop', function (ev) {
          ev.preventDefault();
          dz.classList.remove('is-dragover');
          if (ev.dataTransfer) {
            handleStageIncomingFiles(extractFilesFromDataTransfer(ev.dataTransfer, uiState.uploadFolderPrefix, onLocalParseProg));
          }
        });
      }
      if (fileInp) {
        fileInp.addEventListener('change', function () {
          if (fileInp.files && fileInp.files.length) {
            handleStageIncomingFiles(extractFilesFromInputList(fileInp.files, uiState.uploadFolderPrefix, onLocalParseProg));
            fileInp.value = '';
          }
        });
      }
      if (folderInp) {
        folderInp.addEventListener('change', function () {
          if (folderInp.files && folderInp.files.length) {
            handleStageIncomingFiles(extractFilesFromInputList(folderInp.files, uiState.uploadFolderPrefix, onLocalParseProg));
            folderInp.value = '';
          }
        });
      }

      // IME-safe live search: Cloud Master File Browser
      var masterSearchInp = container.querySelector('[data-mp-master-search]');
      if (masterSearchInp) {
        var refreshMasterTbody = function () {
          var tbody = container.querySelector('[data-mp-master-tbody]');
          if (tbody) tbody.innerHTML = buildMasterFileTableRowsHtml();
          if (global.MCPRelayIcons && typeof global.MCPRelayIcons.hydrate === 'function' && tbody) {
            global.MCPRelayIcons.hydrate(tbody);
          }
        };
        masterSearchInp.addEventListener('input', function (ev) {
          uiState.masterSearch = masterSearchInp.value;
          if (ev && ev.isComposing) return;
          refreshMasterTbody();
        });
        masterSearchInp.addEventListener('compositionend', function () {
          uiState.masterSearch = masterSearchInp.value;
          refreshMasterTbody();
        });
      }

      // IME-safe live search: Snapshot History
      var histSearchInp = container.querySelector('[data-mp-history-search]');
      if (histSearchInp) {
        var refreshHistSlot = function () {
          var slot = container.querySelector('[data-mp-history-list-slot]');
          if (slot) slot.innerHTML = buildHistoryListRowsHtml();
          if (global.MCPRelayIcons && typeof global.MCPRelayIcons.hydrate === 'function' && slot) {
            global.MCPRelayIcons.hydrate(slot);
          }
        };
        histSearchInp.addEventListener('input', function (ev) {
          uiState.historySearch = histSearchInp.value;
          if (ev && ev.isComposing) return;
          refreshHistSlot();
        });
        histSearchInp.addEventListener('compositionend', function () {
          uiState.historySearch = histSearchInp.value;
          refreshHistSlot();
        });
      }

      // IME-safe text inputs syncing to uiState without disruptive re-renders
      var textBindings = [
        { sel: '[data-mp-deployer-url]', prop: 'deployerUrl', onCommit: savePersistedDeployerUrl },
        { sel: '[data-mp-local-device]', prop: 'localScanDevice' },
        { sel: '[data-mp-upload-device]', prop: 'uploadDeviceName' },
        { sel: '[data-mp-upload-prefix]', prop: 'uploadFolderPrefix' },
        { sel: '[data-mp-gh-repo]', prop: 'githubOwnerRepo' },
        { sel: '[data-mp-gh-branch]', prop: 'githubBranch' },
        { sel: '[data-mp-gh-folder]', prop: 'githubFolder' },
        { sel: '[data-mp-gh-token]', prop: 'githubToken' }
      ];
      textBindings.forEach(function (b) {
        var el = container.querySelector(b.sel);
        if (!el) return;
        var syncVal = function () {
          uiState[b.prop] = el.value;
          if (b.onCommit) b.onCommit(el.value);
        };
        el.addEventListener('input', function (ev) {
          if (ev && ev.isComposing) return;
          syncVal();
        });
        el.addEventListener('compositionend', syncVal);
      });

      // WebDAV Basic username live CLI preview update (IME-safe)
      var wdUserEl = container.querySelector('[data-mp-webdav-user]');
      if (wdUserEl) {
        var applyWdUser = function () {
          uiState.webdavUser = wdUserEl.value;
        };
        wdUserEl.addEventListener('input', function (ev) {
          if (ev && ev.isComposing) return;
          applyWdUser();
        });
        wdUserEl.addEventListener('compositionend', applyWdUser);
        wdUserEl.addEventListener('change', function () {
          uiState.webdavUser = wdUserEl.value;
          renderAll();
        });
      }

      // Inline conflict JSON / Text editor live validation (IME-safe, no page re-render while typing)
      container.querySelectorAll('[data-mp-editor-input]').forEach(function (ta) {
        var uid = ta.getAttribute('data-mp-editor-input');
        var isText = ta.getAttribute('data-is-text') === '1';
        var validateDraft = function () {
          uiState.mergeUi.editorDrafts[uid] = ta.value;
          var stEl = findByDataAttr(container, 'data-mp-editor-status', uid);
          if (isText) {
            uiState.mergeUi.editorErrors[uid] = '';
            if (stEl) {
              stEl.style.color = 'var(--emerald)';
              stEl.textContent = 'UTF-8 文本已更新 (' + formatBytes(utf8ToBytes(ta.value).length) + ')';
            }
            return;
          }
          var res = tryParseJson(ta.value);
          uiState.mergeUi.editorErrors[uid] = res.ok ? '' : ('JSON 语法错误: ' + res.error);
          if (stEl) {
            stEl.style.color = res.ok ? 'var(--emerald)' : 'var(--rose)';
            stEl.textContent = res.ok ? 'JSON 语法校验通过' : ('JSON 语法错误: ' + res.error);
          }
        };
        ta.addEventListener('input', function (ev) {
          if (ev && ev.isComposing) return;
          validateDraft();
        });
        ta.addEventListener('compositionend', validateDraft);
      });
    }

    function renderAll() {
      if (isUnmounted) return;
      var state = ctx.store.getState();
      var compiled = updateBadgeFromCurrentState();

      var activePaneHtml = '';
      if (uiState.activeTab === 'repo') {
        activePaneHtml = renderRepoPane(state);
      } else if (uiState.activeTab === 'webdav') {
        activePaneHtml = renderWebdavPane();
      } else if (uiState.activeTab === 'history') {
        activePaneHtml = renderHistoryPane();
      } else {
        activePaneHtml = renderMergePane(compiled);
      }

      container.innerHTML =
        '<div class="mp-page">' +
          renderTopServerBar(state) +
          renderMetricStrip(compiled) +
          renderSubTabs(compiled) +
          '<div class="mp-progress-slot" data-mp-progress-slot>' + buildTransferProgressHtml(uiState.transferProgress) + '</div>' +
          activePaneHtml +
        '</div>';

      if (global.MCPRelayIcons && typeof global.MCPRelayIcons.hydrate === 'function') {
        global.MCPRelayIcons.hydrate(container);
      }
      bindLiveInputsAndDropzone();
    }

    function onContainerChange(ev) {
      var t = ev.target;
      if (!t || isUnmounted) return;

      if (t.hasAttribute('data-mp-server-select')) {
        var nextSrvId = t.value;
        uiState.targetServerId = nextSrvId;
        uiState.mcpInjectInitialized = false;
        uiState.mergePlan = null;
        if (ctx.store && typeof ctx.store.setActiveServer === 'function') {
          ctx.store.setActiveServer(nextSrvId);
        }
        loadOverviewAndHydrate({ clearCache: true, autoRecompare: true });
        return;
      }

      if (t.hasAttribute('data-mp-base-select')) {
        uiState.baseId = t.value;
        runSemanticComparison({ force: false });
        return;
      }

      if (t.hasAttribute('data-mp-incoming-select')) {
        uiState.incomingId = t.value;
        runSemanticComparison({ force: false });
        return;
      }

      if (t.hasAttribute('data-mp-protect-machine')) {
        var protect = Boolean(t.checked);
        uiState.mergeUi.protectMachineKeys = protect;
        if (uiState.mergePlan) {
          uiState.mergePlan.sections.forEach(function (sec) {
            listSectionItems(sec).forEach(function (it) {
              if (!it.isMachineKey) return;
              if (it.status === 'only-b') {
                uiState.mergeUi.toggles[it.uid] = !protect;
              } else if (it.status === 'conflict') {
                if (protect) {
                  uiState.mergeUi.choices[it.uid] = { choice: 'a', autoTag: 'machine-shield' };
                } else if (uiState.mergeUi.choices[it.uid] && uiState.mergeUi.choices[it.uid].autoTag === 'machine-shield') {
                  delete uiState.mergeUi.choices[it.uid];
                }
              }
            });
          });
        }
        renderAll();
        return;
      }

      if (t.hasAttribute('data-mp-union-toggle')) {
        var unionUid = t.getAttribute('data-mp-union-toggle');
        uiState.mergeUi.toggles[unionUid] = Boolean(t.checked);
        renderAll();
        return;
      }

      if (t.hasAttribute('data-mp-include-skills')) {
        uiState.localIncludeSkills = Boolean(t.checked);
        return;
      }

      if (t.hasAttribute('data-mp-include-signins')) {
        uiState.localIncludeSignins = Boolean(t.checked);
        return;
      }

      if (t.hasAttribute('data-mp-upload-jump')) {
        uiState.uploadJumpToMerge = Boolean(t.checked);
        return;
      }

      if (t.hasAttribute('data-mp-inject-mcp')) {
        var mcpKey = t.getAttribute('data-mp-inject-mcp');
        uiState.mcpInjectSelected[mcpKey] = Boolean(t.checked);
        return;
      }

      if (t.hasAttribute('data-mp-master-cat')) {
        uiState.masterCatFilter = t.value || 'all';
        renderAll();
        return;
      }

      if (t.hasAttribute('data-mp-gh-vault-pick')) {
        if (t.value) {
          uiState.githubToken = t.value;
          renderAll();
        }
        return;
      }

      if (t.hasAttribute('data-mp-webdav-auto')) {
        uiState.webdavAuto = t.value;
        renderAll();
        return;
      }

      if (t.hasAttribute('data-mp-webdav-follow')) {
        uiState.webdavFollow = t.value;
        renderAll();
        return;
      }

      if (t.hasAttribute('data-mp-history-device')) {
        uiState.historyDeviceFilter = t.value || 'all';
        renderAll();
      }
    }

    function onContainerClick(ev) {
      if (isUnmounted) return;
      var tabBtn = ev.target.closest('[data-mp-tab]');
      if (tabBtn) {
        var nextTab = tabBtn.getAttribute('data-mp-tab');
        if (nextTab) {
          uiState.userPickedTab = true;
          uiState.activeTab = nextTab;
          renderAll();
        }
        return;
      }

      var actBtn = ev.target.closest('[data-mp-action]');
      if (!actBtn) return;
      var action = actBtn.getAttribute('data-mp-action');

      if (action === 'refresh-overview') {
        loadOverviewAndHydrate({ clearCache: true, autoRecompare: true });
        return;
      }

      if (action === 'recompare') {
        runSemanticComparison({ force: true });
        return;
      }

      if (action === 'batch-strategy') {
        var strat = actBtn.getAttribute('data-strategy');
        if (!uiState.mergePlan) return;
        applyBatchDecisionStrategy(uiState.mergePlan, uiState.mergeUi, strat);
        renderAll();
        var msgMap = {
          smart: '已应用「智能并集 + LWW 最新时间戳优先」，剩余真实值冲突请按需选择',
          'all-a': '已将全部冲突项设为采用基准配置 A',
          'all-b': '已将全部冲突项设为采用待合并配置 B' + (uiState.mergeUi.protectMachineKeys ? '（本机专属标识字段仍受保护保留 A）' : '')
        };
        ctx.ui.toast(msgMap[strat] || '已更新批量合并策略', 'info', 2600);
        return;
      }

      if (action === 'toggle-secret') {
        var secUid = actBtn.getAttribute('data-uid');
        uiState.mergeUi.revealedSecrets[secUid] = !uiState.mergeUi.revealedSecrets[secUid];
        renderAll();
        return;
      }

      if (action === 'decide-item') {
        var itemUid = actBtn.getAttribute('data-uid');
        var choice = actBtn.getAttribute('data-choice');
        uiState.mergeUi.choices[itemUid] = { choice: choice };
        delete uiState.mergeUi.openEditors[itemUid];
        renderAll();
        return;
      }

      if (action === 'open-item-editor' || action === 'open-file-editor') {
        var edUid = actBtn.getAttribute('data-uid');
        var nextOpen = !uiState.mergeUi.openEditors[edUid];
        uiState.mergeUi.openEditors[edUid] = nextOpen;
        if (nextOpen && uiState.mergeUi.editorDrafts[edUid] === undefined) {
          var prevChoice = uiState.mergeUi.choices[edUid];
          if (prevChoice && prevChoice.choice === 'custom') {
            if (typeof prevChoice.customText === 'string') {
              uiState.mergeUi.editorDrafts[edUid] = prevChoice.customText;
            } else if (prevChoice.customValue !== undefined) {
              uiState.mergeUi.editorDrafts[edUid] = JSON.stringify(prevChoice.customValue, null, 2);
            }
          } else {
            var hitItem = findConflictItemInPlan(edUid);
            if (hitItem && hitItem.fileA && hitItem.fileB) {
              uiState.mergeUi.editorDrafts[edUid] = [
                '<<<<<<< A',
                hitItem.fileA.content,
                '=======',
                hitItem.fileB.content,
                '>>>>>>> B'
              ].join('\n');
            }
          }
        }
        renderAll();
        return;
      }

      if (action === 'cancel-item-editor') {
        var cancelUid = actBtn.getAttribute('data-uid');
        delete uiState.mergeUi.openEditors[cancelUid];
        delete uiState.mergeUi.editorErrors[cancelUid];
        renderAll();
        return;
      }

      if (action === 'save-item-editor') {
        var saveUid = actBtn.getAttribute('data-uid');
        var isTextMode = actBtn.getAttribute('data-is-text') === '1';
        var taEl = findByDataAttr(container, 'data-mp-editor-input', saveUid);
        var rawText = taEl ? taEl.value : (uiState.mergeUi.editorDrafts[saveUid] || '');
        if (isTextMode) {
          uiState.mergeUi.choices[saveUid] = { choice: 'custom', customText: rawText };
          delete uiState.mergeUi.openEditors[saveUid];
          renderAll();
          ctx.ui.toast('已应用自定义合并文本', 'success', 2000);
        } else {
          var pj = tryParseJson(rawText);
          if (!pj.ok) {
            uiState.mergeUi.editorErrors[saveUid] = 'JSON 语法错误: ' + pj.error;
            ctx.ui.toast('JSON 语法校验未通过: ' + pj.error, 'error', 3000);
            renderAll();
            return;
          }
          uiState.mergeUi.choices[saveUid] = { choice: 'custom', customValue: pj.value };
          delete uiState.mergeUi.openEditors[saveUid];
          delete uiState.mergeUi.editorErrors[saveUid];
          renderAll();
          ctx.ui.toast('已应用自定义 JSON 配置项', 'success', 2000);
        }
        return;
      }

      if (action === 'download-merged') {
        var compiledForDl = compileMergedPlan(uiState.mergePlan, uiState.mergeUi);
        openDownloadMergedModal(compiledForDl);
        return;
      }

      if (action === 'commit-merge-master') {
        if (!uiState.mergePlan) return;
        var compiledCommit = compileMergedPlan(uiState.mergePlan, uiState.mergeUi);
        if (compiledCommit.stats.unresolvedConflicts > 0) {
          var firstCard = container.querySelector('.mp-conflict-card.is-unresolved');
          if (firstCard && typeof firstCard.scrollIntoView === 'function') {
            firstCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
          ctx.ui.toast('还有 ' + compiledCommit.stats.unresolvedConflicts + ' 项冲突待手动决策，已为您定位至第一处未决冲突（也可使用上方批量策略一键解决）', 'warning', 3800);
          return;
        }

        var srcALabel = (uiState.mergePlan.sourceA && uiState.mergePlan.sourceA.deviceName) || uiState.baseId;
        var srcBLabel = (uiState.mergePlan.sourceB && uiState.mergePlan.sourceB.deviceName) || uiState.incomingId;
        uiState.busyAction = true;
        uiState.transferProgress = {
          active: true,
          title: '正在提交合并结果至云端主库 (' + compiledCommit.files.length + ' 个文件)…',
          percent: 3,
          detail: '准备 Gzip 增量分块同步…'
        };
        renderAll();

        apiCommitMerge(ctx, getTargetServer(), {
          label: '合并 ' + srcALabel + ' + ' + srcBLabel + ' (自动并入 ' + compiledCommit.stats.autoUnionEnabled + ' 项, 决策 ' + compiledCommit.stats.resolvedConflicts + ' 项)',
          sourceDevice: srcBLabel,
          baseSnapshotIds: [uiState.baseId, uiState.incomingId],
          files: compiledCommit.files
        }, makeTransferProgressCallback('正在提交合并结果至云端主库 (' + compiledCommit.files.length + ' 个文件)…')).then(function (res) {
          if (isUnmounted) return;
          uiState.busyAction = false;
          setTransferProgressInPlace(null);
          var rev = (res && res.master && res.master.revision) || ((uiState.overview.master ? uiState.overview.master.revision : 0) + 1);
          ctx.ui.toast('已提交合并结果并设为云端主库 v' + rev + '（共 ' + compiledCommit.files.length + ' 个文件）', 'success', 3400);
          loadOverviewAndHydrate({ clearCache: true, autoRecompare: true });
        }).catch(function (err) {
          if (isUnmounted) return;
          uiState.busyAction = false;
          setTransferProgressInPlace(null);
          renderAll();
          ctx.ui.toast('提交合并主库失败: ' + (err && err.message ? err.message : String(err)), 'error', 3800);
        });
        return;
      }

      if (action === 'apply-merged-local') {
        if (!uiState.mergePlan) return;
        var compiledApply = compileMergedPlan(uiState.mergePlan, uiState.mergeUi);
        if (compiledApply.stats.unresolvedConflicts > 0) {
          var unresEl = container.querySelector('.mp-conflict-card.is-unresolved');
          if (unresEl && typeof unresEl.scrollIntoView === 'function') {
            unresEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
          ctx.ui.toast('请先完成剩余 ' + compiledApply.stats.unresolvedConflicts + ' 项冲突决策后再写回本机', 'warning', 3400);
          return;
        }

        ctx.ui.confirm({
          title: '写回合并结果至本机 ~/.config/magpie',
          subtitle: 'Local Deployer: ' + uiState.deployerUrl,
          message: '即将把合并后的 ' + compiledApply.files.length + ' 个文件写回本机 ~/.config/magpie。Deployer 将在写入前自动为您创建时间戳 .bak 完整备份目录，确认执行吗？',
          confirmText: '备份并写回本机'
        }).then(function (ok) {
          if (!ok || isUnmounted) return;
          uiState.busyAction = true;
          renderAll();
          return apiApplyLocalDeployer(ctx, uiState.deployerUrl, compiledApply.files).then(function (res) {
            if (isUnmounted) return;
            uiState.busyAction = false;
            renderAll();
            var targetDir = (res && (res.magpieDir || res.configDir)) || '~/.config/magpie';
            var bakDesc = (res && res.backupCount !== undefined)
              ? ('自动生成 ' + res.backupCount + ' 个 .mcpr-bak 备份')
              : ((res && (res.backupDir || res.backupPath)) || '.bak 自动备份');
            ctx.ui.toast('已成功写回本机 ' + targetDir + ' (' + ((res && res.writtenCount) || compiledApply.files.length) + ' 文件 · ' + bakDesc + ')', 'success', 4200);
          }).catch(function (err) {
            if (isUnmounted) return;
            uiState.busyAction = false;
            renderAll();
            ctx.ui.toast('写回本机失败: ' + (err && err.message ? err.message : String(err)), 'error', 4200);
          });
        });
        return;
      }

      if (action === 'scan-local-quick') {
        performLocalMagpieScan(true);
        return;
      }

      if (action === 'scan-local-magpie') {
        performLocalMagpieScan(false);
        return;
      }

      if (action === 'import-magpie-skills-to-library') {
        handleImportMagpieSkillsToLibrary();
        return;
      }

      if (action === 'goto-skills-library') {
        if (ctx && typeof ctx.navigate === 'function') {
          ctx.navigate('skills');
        } else if (global.MCPRelay && typeof global.MCPRelay.navigate === 'function') {
          global.MCPRelay.navigate('skills');
        }
        return;
      }

      if (action === 'push-local-scan') {
        if (!uiState.localTempSnapshot) return;
        var hadMaster = Boolean(uiState.overview.master);
        var localFilesCount = (uiState.localTempSnapshot.files || []).length;
        uiState.busyAction = true;
        uiState.transferProgress = {
          active: true,
          title: '正在上传本机采集快照 (' + localFilesCount + ' 个文件)…',
          percent: 3,
          detail: '准备 Gzip 增量分块传输…'
        };
        renderAll();
        apiPushSnapshot(ctx, getTargetServer(), {
          deviceName: uiState.localScanDevice || uiState.localTempSnapshot.deviceName,
          label: uiState.localScanLabel || '本机 ~/.config/magpie 采集快照',
          promoteToMaster: !hadMaster,
          files: uiState.localTempSnapshot.files
        }, makeTransferProgressCallback('正在上传本机采集快照 (' + localFilesCount + ' 个文件)…')).then(function () {
          if (isUnmounted) return;
          uiState.busyAction = false;
          setTransferProgressInPlace(null);
          ctx.ui.toast('已将本机采集配置上传为远端设备快照', 'success');
          loadOverviewAndHydrate({ clearCache: true });
        }).catch(function (err) {
          if (isUnmounted) return;
          uiState.busyAction = false;
          setTransferProgressInPlace(null);
          renderAll();
          ctx.ui.toast('上传快照失败: ' + (err && err.message ? err.message : String(err)), 'error');
        });
        return;
      }

      if (action === 'compare-local-vs-master') {
        if (!uiState.localTempSnapshot) return;
        uiState.userPickedTab = true;
        uiState.activeTab = 'merge';
        uiState.baseId = uiState.overview.master
          ? 'master'
          : (uiState.overview.snapshots[0] ? uiState.overview.snapshots[0].id : LOCAL_TEMP_ID);
        uiState.incomingId = LOCAL_TEMP_ID;
        runSemanticComparison({ force: false });
        return;
      }

      if (action === 'write-master-to-local') {
        fetchSnapshotWithFilesCached('master', false).then(function (masterSnap) {
          if (isUnmounted) return;
          var files = (masterSnap && masterSnap.files) || [];
          if (!files.length) {
            ctx.ui.toast('云端主库暂无文件可写回', 'warning');
            return;
          }
          return ctx.ui.confirm({
            title: '从云端主库 (v' + (masterSnap.revision || 1) + ') 写回本机',
            subtitle: 'Local Deployer: ' + uiState.deployerUrl,
            message: '即将把云端主库的 ' + files.length + ' 个文件同步写回本机 ~/.config/magpie（写入前自动生成 .bak 备份），确认继续吗？',
            confirmText: '确认写回本机'
          }).then(function (ok) {
            if (!ok || isUnmounted) return;
            uiState.busyAction = true;
            renderAll();
            return apiApplyLocalDeployer(ctx, uiState.deployerUrl, files).then(function (res) {
              if (isUnmounted) return;
              uiState.busyAction = false;
              renderAll();
              var targetDir = (res && (res.magpieDir || res.configDir)) || '~/.config/magpie';
              var bakDesc = (res && res.backupCount !== undefined)
                ? (res.backupCount + ' 个 .mcpr-bak 备份')
                : ((res && res.backupDir) || '.bak 备份');
              ctx.ui.toast('已从云端主库写回 ' + ((res && res.writtenCount) || files.length) + ' 个文件至 ' + targetDir + '（' + bakDesc + '）', 'success', 3800);
            });
          });
        }).catch(function (err) {
          if (isUnmounted) return;
          uiState.busyAction = false;
          renderAll();
          ctx.ui.toast('写回本机失败: ' + (err && err.message ? err.message : String(err)), 'error', 4000);
        });
        return;
      }

      if (action === 'pick-upload-files') {
        var fInput = container.querySelector('[data-mp-file-input]');
        if (fInput) fInput.click();
        return;
      }

      if (action === 'pick-upload-folder') {
        var dInput = container.querySelector('[data-mp-folder-input]');
        if (dInput) dInput.click();
        return;
      }

      if (action === 'clear-staged-upload') {
        uiState.stagedUploadFiles = [];
        renderAll();
        return;
      }

      if (action === 'commit-staged-upload') {
        commitStagedUploadSnapshot();
        return;
      }

      if (action === 'inject-mcps-to-master') {
        handleInjectHostedMcpsToMaster();
        return;
      }

      if (action === 'create-master-file') {
        openMasterFileEditorModal('', true);
        return;
      }

      if (action === 'preview-master-file') {
        openMasterFileEditorModal(actBtn.getAttribute('data-path'), false);
        return;
      }

      if (action === 'download-single-master-file') {
        var dlPath = actBtn.getAttribute('data-path');
        fetchSnapshotWithFilesCached('master', false).then(function (mSnap) {
          if (isUnmounted) return;
          var hit = (mSnap.files || []).find(function (f) { return f.path === dlPath; });
          if (!hit) return;
          var rawBytes = hit.encoding === 'base64' ? base64ToBytes(hit.content) : utf8ToBytes(hit.content);
          triggerBlobDownload(new Blob([rawBytes], { type: 'application/octet-stream' }), hit.path.split('/').pop());
        });
        return;
      }

      if (action === 'delete-master-file') {
        var delPath = actBtn.getAttribute('data-path');
        ctx.ui.confirm({
          title: '从云端主库移除文件',
          message: '确认从云端主库中移除「' + delPath + '」吗？（历史快照中的旧副本仍会保留）',
          confirmText: '确认移除',
          danger: true
        }).then(function (ok) {
          if (!ok || isUnmounted) return;
          return fetchSnapshotWithFilesCached('master', false).then(function (mSnap) {
            var remaining = (mSnap.files || []).filter(function (f) { return f.path !== delPath; });
            return apiCommitMerge(ctx, getTargetServer(), {
              label: '从云端主库移除文件 ' + delPath,
              sourceDevice: 'Workbench',
              baseSnapshotIds: ['master'],
              files: remaining
            });
          }).then(function () {
            if (isUnmounted) return;
            ctx.ui.toast('已从云端主库移除 ' + delPath, 'info');
            loadOverviewAndHydrate({ clearCache: true, autoRecompare: true });
          });
        }).catch(function (err) {
          if (!isUnmounted) ctx.ui.toast('移除失败: ' + (err && err.message ? err.message : String(err)), 'error');
        });
        return;
      }

      if (action === 'download-master-tar') {
        var cachedMaster = uiState.snapshotFilesCache['master'];
        apiDownloadArchive(
          ctx,
          getTargetServer(),
          'master',
          'magpie-cloud-master-v' + ((uiState.overview.master && uiState.overview.master.revision) || 1) + '.tar.gz',
          cachedMaster && cachedMaster.files
        ).then(function (r) {
          if (!isUnmounted) ctx.ui.toast('已打包下载主库文件: ' + r.filename, 'success');
        }).catch(function (err) {
          if (!isUnmounted) ctx.ui.toast('导出失败: ' + (err && err.message ? err.message : String(err)), 'error');
        });
        return;
      }

      if (action === 'toggle-gh-token') {
        uiState.githubTokenRevealed = !uiState.githubTokenRevealed;
        renderAll();
        return;
      }

      if (action === 'github-push') {
        handleGithubSyncAction('push');
        return;
      }

      if (action === 'github-pull') {
        handleGithubSyncAction('pull');
        return;
      }

      if (action === 'copy-text') {
        ctx.ui.copyText(actBtn.getAttribute('data-copy') || '', actBtn.getAttribute('data-label') || '已复制');
        return;
      }

      if (action === 'toggle-slice') {
        var slId = actBtn.getAttribute('data-slice');
        uiState.webdavSlices[slId] = !uiState.webdavSlices[slId];
        renderAll();
        return;
      }

      if (action === 'slice-preset') {
        var preset = actBtn.getAttribute('data-preset');
        WEBDAV_SLICES.forEach(function (sl) {
          if (preset === 'all') uiState.webdavSlices[sl.id] = true;
          else if (preset === 'minimal') uiState.webdavSlices[sl.id] = ['providers', 'keys', 'library', 'skills', 'mcp'].indexOf(sl.id) >= 0;
          else uiState.webdavSlices[sl.id] = Boolean(sl.recommended);
        });
        renderAll();
        return;
      }

      if (action === 'export-webdav-tar') {
        apiDownloadArchive(ctx, getTargetServer(), 'webdav', 'magpie-webdav-directory.tar.gz', null).then(function (r) {
          if (!isUnmounted) ctx.ui.toast('已导出 WebDAV 目录归档: ' + r.filename, 'success');
        }).catch(function (err) {
          if (!isUnmounted) ctx.ui.toast('导出 WebDAV 目录失败: ' + (err && err.message ? err.message : String(err)), 'error');
        });
        return;
      }

      if (action === 'restore-webdav-history') {
        var histId = actBtn.getAttribute('data-history-id');
        ctx.ui.confirm({
          title: '回滚 WebDAV 历史版本',
          message: '确认将 /webdav/ 中的对应文件回滚至历史备份版本 [' + histId + '] 吗？当前文件也会在回滚前自动保存一份防丢快照。',
          confirmText: '确认一键回滚'
        }).then(function (ok) {
          if (!ok || isUnmounted) return;
          uiState.busyAction = true;
          renderAll();
          return apiRestoreWebdavHistory(ctx, getTargetServer(), histId).then(function () {
            if (isUnmounted) return;
            uiState.busyAction = false;
            ctx.ui.toast('已成功回滚 WebDAV 历史版本 ' + histId, 'success');
            loadOverviewAndHydrate({ clearCache: false });
          });
        }).catch(function (err) {
          if (isUnmounted) return;
          uiState.busyAction = false;
          renderAll();
          ctx.ui.toast('回滚失败: ' + (err && err.message ? err.message : String(err)), 'error');
        });
        return;
      }

      if (action === 'diff-snap-with-master') {
        var diffSnapId = actBtn.getAttribute('data-snap-id');
        uiState.userPickedTab = true;
        uiState.activeTab = 'merge';
        uiState.baseId = uiState.overview.master ? 'master' : diffSnapId;
        uiState.incomingId = diffSnapId;
        runSemanticComparison({ force: false });
        return;
      }

      if (action === 'promote-snap-master') {
        var promId = actBtn.getAttribute('data-snap-id');
        var promMeta = getSnapshotMetaById(promId);
        ctx.ui.confirm({
          title: '将此设备快照设为云端主库',
          message: '确认将快照「' + ((promMeta && promMeta.label) || promId) + ' (' + ((promMeta && promMeta.deviceName) || '') + ')」直接设为最新云端主库吗？',
          confirmText: '确认设为主库'
        }).then(function (ok) {
          if (!ok || isUnmounted) return;
          uiState.busyAction = true;
          uiState.transferProgress = {
            active: true,
            title: '正在将快照提升为最新云端主库…',
            percent: 5,
            detail: '准备同步快照清单…'
          };
          renderAll();
          return fetchSnapshotWithFilesCached(promId, false).then(function (fullSnap) {
            return apiCommitMerge(ctx, getTargetServer(), {
              label: '回滚/提升快照为主库: ' + (fullSnap.label || promId),
              sourceDevice: fullSnap.deviceName || 'Snapshot-Promote',
              baseSnapshotIds: [promId],
              files: fullSnap.files || []
            }, makeTransferProgressCallback('正在将快照提升为最新云端主库…'));
          }).then(function () {
            if (isUnmounted) return;
            uiState.busyAction = false;
            setTransferProgressInPlace(null);
            ctx.ui.toast('已将该快照设为最新云端主库', 'success');
            loadOverviewAndHydrate({ clearCache: true, autoRecompare: true });
          });
        }).catch(function (err) {
          if (isUnmounted) return;
          uiState.busyAction = false;
          setTransferProgressInPlace(null);
          renderAll();
          ctx.ui.toast('设为主库失败: ' + (err && err.message ? err.message : String(err)), 'error');
        });
        return;
      }

      if (action === 'download-snap-tar') {
        var dlSnapId = actBtn.getAttribute('data-snap-id');
        var cachedSnap = uiState.snapshotFilesCache[dlSnapId];
        apiDownloadArchive(ctx, getTargetServer(), dlSnapId, 'magpie-' + dlSnapId + '.tar.gz', cachedSnap && cachedSnap.files).then(function (r) {
          if (!isUnmounted) ctx.ui.toast('已下载快照归档: ' + r.filename, 'success');
        }).catch(function (err) {
          if (!isUnmounted) ctx.ui.toast('下载失败: ' + (err && err.message ? err.message : String(err)), 'error');
        });
        return;
      }

      if (action === 'delete-snap') {
        var delSnapId = actBtn.getAttribute('data-snap-id');
        var delMeta = getSnapshotMetaById(delSnapId);
        ctx.ui.confirm({
          title: '删除历史快照',
          message: '确认永久删除快照「' + ((delMeta && delMeta.label) || delSnapId) + '」吗？此操作不可撤销。',
          confirmText: '确认删除',
          danger: true
        }).then(function (ok) {
          if (!ok || isUnmounted) return;
          uiState.busyAction = true;
          renderAll();
          return apiDeleteSnapshot(ctx, getTargetServer(), delSnapId).then(function () {
            if (isUnmounted) return;
            uiState.busyAction = false;
            delete uiState.snapshotFilesCache[delSnapId];
            ctx.ui.toast('已删除快照 ' + delSnapId, 'info');
            loadOverviewAndHydrate({ clearCache: false });
          });
        }).catch(function (err) {
          if (isUnmounted) return;
          uiState.busyAction = false;
          renderAll();
          ctx.ui.toast('删除失败: ' + (err && err.message ? err.message : String(err)), 'error');
        });
      }
    }

    container.addEventListener('click', onContainerClick);
    container.addEventListener('change', onContainerChange);

    var pageApi = {
      isBusy: function () {
        return Boolean(uiState.busyAction || uiState.loadingOverview || uiState.loadingCompare);
      },
      render: renderAll,
      triggerHeaderScanLocal: function () {
        performLocalMagpieScan(true);
      },
      triggerHeaderUpload: function () {
        uiState.userPickedTab = true;
        uiState.activeTab = 'repo';
        renderAll();
        var dz = container.querySelector('[data-mp-dropzone]');
        if (dz && typeof dz.scrollIntoView === 'function') {
          dz.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      },
      syncActiveServerFromStore: function (storeActiveId) {
        if (storeActiveId && storeActiveId !== uiState.targetServerId) {
          uiState.targetServerId = storeActiveId;
          uiState.mcpInjectInitialized = false;
          uiState.mergePlan = null;
          loadOverviewAndHydrate({ clearCache: true, autoRecompare: true });
        }
      }
    };
    activeApi = pageApi;

    loadOverviewAndHydrate({ clearCache: false });

    return function cleanup() {
      isUnmounted = true;
      container.removeEventListener('click', onContainerClick);
      container.removeEventListener('change', onContainerChange);
      if (activeApi === pageApi) {
        activeApi = null;
      }
    };
  }

  /* ==========================================================================
     Self-Registration into MCP Relay Workbench
     ========================================================================== */

  global.MCPRelay.registerPage({
    id: 'magpie-sync',
    group: 'extensions',
    title: 'Magpie 同步',
    enTitle: 'Magpie Sync & Merge',
    description: '多机 Magpie 配置语义级智能并集合并、内置防覆盖 WebDAV 网关、本机一键写回与任意文件远程备份中心',
    icon: 'merge',
    order: 33,
    shortcut: '0',

    badge: function () {
      return computeBadgeSpec();
    },

    headerActions: function () {
      return [
        {
          id: 'magpie-scan-local-btn',
          label: '扫描本机 Magpie',
          icon: 'devices',
          variant: 'ghost',
          onClick: function () {
            if (activeApi) activeApi.triggerHeaderScanLocal();
          }
        },
        {
          id: 'magpie-upload-snap-btn',
          label: '上传备份 / 快照',
          icon: 'cloud_upload',
          variant: 'primary',
          onClick: function () {
            if (activeApi) activeApi.triggerHeaderUpload();
          }
        }
      ];
    },

    mount: mountMagpieSync,
    render: mountMagpieSync,

    onStateChange: function (nextState, container) {
      if (!container || !activeApi) return;
      if (nextState && nextState.activeServerId) {
        activeApi.syncActiveServerFromStore(nextState.activeServerId);
      }
      if (activeApi.isBusy && activeApi.isBusy()) return;
      var activeEl = document.activeElement;
      if (activeEl && container.contains(activeEl) && /^(INPUT|TEXTAREA|SELECT)$/.test(activeEl.tagName)) {
        return;
      }
      activeApi.render();
    }
  });
})(window);
