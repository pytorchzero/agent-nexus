/**
 * MCP Relay Server Suite — Server-Hosted Login & First-Time Setup Gate (v2.0)
 *
 * Contract (SUITE_ARCHITECTURE.md Section 2.1):
 *  - Same-origin GET /api/public-info -> { ok, version, nodeId, hostname, authRequired, initialized, publicUrl }
 *  - Existing session in sessionStorage/localStorage ('mcp_relay_server_session_v2') verified via GET /api/gateway-info
 *  - First-time setup (initialized === false) -> POST /api/auth/setup
 *  - Standard login (initialized === true)    -> POST /api/auth/login
 *  - Password update                          -> POST /api/auth/password
 *  - Offline file:// preview fallback         -> clean bypass when protocol === 'file:' or __MCP_PREVIEW_BYPASS_AUTH__ === true
 */
(function (global) {
  'use strict';

  var SESSION_STORAGE_KEY = 'mcp_relay_server_session_v2';
  var LAST_USER_KEY = 'mcp_relay_server_last_user_v2';
  var REMEMBER_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
  var SESSION_TTL_MS = 12 * 60 * 60 * 1000;      // 12 hours

  global.MCPRelay = global.MCPRelay || {};

  var unlockCallback = null;
  var lockListeners = [];
  var previewSession = null;
  var idleTimer = null;
  var lastActivityAt = Date.now();
  var idleEventsBound = false;
  var gateEl = null;

  function onLock(cb) {
    if (typeof cb !== 'function') return function () {};
    if (lockListeners.indexOf(cb) === -1) {
      lockListeners.push(cb);
    }
    return function () {
      var idx = lockListeners.indexOf(cb);
      if (idx >= 0) lockListeners.splice(idx, 1);
    };
  }

  /* ---- Storage & Environment Helpers ---- */

  function isPreviewBypass() {
    if (global.__MCP_PREVIEW_BYPASS_AUTH__ === true) return true;
    if (!global.location || global.location.protocol === 'file:') return true;
    return false;
  }

  function isHttpOrigin() {
    return Boolean(global.location && /^https?:$/i.test(global.location.protocol));
  }

  function readJson(storage, key) {
    try {
      var raw = storage && storage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function writeJson(storage, key, value) {
    try {
      if (storage) storage.setItem(key, JSON.stringify(value));
    } catch (_) {}
  }

  function removeKey(storage, key) {
    try {
      if (storage) storage.removeItem(key);
    } catch (_) {}
  }

  function parseExpiresAt(raw, remember) {
    var fallback = Date.now() + (remember ? REMEMBER_TTL_MS : SESSION_TTL_MS);
    if (!raw) return fallback;
    if (typeof raw === 'number' && isFinite(raw)) {
      return raw < 1e12 ? raw * 1000 : raw;
    }
    var parsed = Date.parse(String(raw));
    return isNaN(parsed) ? fallback : parsed;
  }

  function getLastUsername() {
    try {
      return (global.localStorage && global.localStorage.getItem(LAST_USER_KEY)) || 'admin';
    } catch (_) {
      return 'admin';
    }
  }

  function setLastUsername(username) {
    try {
      if (global.localStorage && username) {
        global.localStorage.setItem(LAST_USER_KEY, String(username));
      }
    } catch (_) {}
  }

  /* ---- Session Management ---- */

  function isSessionValid(sess, now) {
    if (!sess || !sess.token) return false;
    if (!sess.expiresAt) return true;
    var expMs = typeof sess.expiresAt === 'number' ? sess.expiresAt : parseExpiresAt(sess.expiresAt, false);
    return expMs > now;
  }

  function getSession() {
    if (previewSession) return previewSession;
    var now = Date.now();
    var sess = readJson(global.sessionStorage, SESSION_STORAGE_KEY);
    if (isSessionValid(sess, now)) {
      return sess;
    }
    var rem = readJson(global.localStorage, SESSION_STORAGE_KEY);
    if (isSessionValid(rem, now)) {
      writeJson(global.sessionStorage, SESSION_STORAGE_KEY, rem);
      return rem;
    }
    return null;
  }

  function getSessionToken() {
    var sess = getSession();
    return (sess && sess.token) ? String(sess.token) : '';
  }

  function saveSession(data, remember) {
    var keep = Boolean(remember);
    var now = Date.now();
    var username = String((data && data.username) || 'admin').trim() || 'admin';
    var sess = {
      username: username,
      token: String((data && data.token) || ''),
      nodeId: (global.MCPRelay.publicInfo && global.MCPRelay.publicInfo.nodeId) || '',
      authMode: 'server',
      remember: keep,
      createdAt: new Date(now).toISOString(),
      expiresAt: parseExpiresAt(data && data.expiresAt, keep)
    };
    setLastUsername(username);
    writeJson(global.sessionStorage, SESSION_STORAGE_KEY, sess);
    if (keep) {
      writeJson(global.localStorage, SESSION_STORAGE_KEY, sess);
    } else {
      removeKey(global.localStorage, SESSION_STORAGE_KEY);
    }
    lastActivityAt = now;
    startIdleMonitor();
    return sess;
  }

  function clearSession() {
    previewSession = null;
    removeKey(global.sessionStorage, SESSION_STORAGE_KEY);
    removeKey(global.localStorage, SESSION_STORAGE_KEY);
  }

  /* ---- Same-Origin Server Auth APIs ---- */

  function fetchPublicInfo() {
    if (!isHttpOrigin() || typeof global.fetch !== 'function') {
      return Promise.resolve(null);
    }
    return global.fetch('/api/public-info', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store'
    }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (data) {
        if (!res.ok || !data) {
          throw new Error((data && data.error) || ('HTTP ' + res.status));
        }
        global.MCPRelay.publicInfo = data;
        return data;
      });
    });
  }

  function fetchGatewayInfo(token) {
    if (!isHttpOrigin() || typeof global.fetch !== 'function') {
      return Promise.resolve({ ok: false, status: 0, data: null });
    }
    var headers = { Accept: 'application/json' };
    if (token) {
      headers['Authorization'] = 'Bearer ' + token;
      headers['X-MCP-Relay-Token'] = token;
    }
    return global.fetch('/api/gateway-info', {
      method: 'GET',
      headers: headers,
      cache: 'no-store'
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (res.ok && data && data.ok !== false) {
          global.MCPRelay.gatewayInfo = data;
          return { ok: true, status: res.status, data: data };
        }
        return { ok: false, status: res.status, data: data || {} };
      });
    }).catch(function (err) {
      return { ok: false, status: 0, error: err };
    });
  }

  function submitServerSetup(username, password, remember) {
    var cleanUser = String(username || '').trim() || 'admin';
    var cleanPass = String(password || '');
    if (cleanUser.length < 2) {
      return Promise.reject(new Error('用户名至少需要 2 个字符'));
    }
    if (cleanPass.length < 6) {
      return Promise.reject(new Error('登录密码长度至少需要 6 位'));
    }

    return global.fetch('/api/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ username: cleanUser, password: cleanPass })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok || !data || !data.ok || !data.token) {
          throw new Error((data && (data.error || data.message)) || ('初始化管理员失败 (HTTP ' + res.status + ')'));
        }
        if (global.MCPRelay.publicInfo) {
          global.MCPRelay.publicInfo.initialized = true;
        }
        var sess = saveSession(data, remember);
        return fetchGatewayInfo(sess.token).then(function () {
          return sess;
        });
      });
    });
  }

  function submitServerLogin(username, password, remember) {
    var cleanUser = String(username || '').trim();
    var cleanPass = String(password || '');
    if (!cleanUser || !cleanPass) {
      return Promise.reject(new Error('请输入管理员用户名与登录密码'));
    }

    return global.fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ username: cleanUser, password: cleanPass })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok || !data || !data.ok || !data.token) {
          throw new Error((data && (data.error || data.message)) || ('登录验证失败 (HTTP ' + res.status + ')'));
        }
        var sess = saveSession(data, remember);
        return fetchGatewayInfo(sess.token).then(function () {
          return sess;
        });
      });
    });
  }

  function changeServerPassword(currentPassword, newPassword, newUsername) {
    var curPass = currentPassword;
    var nextPass = newPassword;
    var nextUser = newUsername;

    if (currentPassword && typeof currentPassword === 'object') {
      curPass = currentPassword.currentPassword;
      nextPass = currentPassword.newPassword;
      nextUser = currentPassword.newUsername;
    }

    var cleanCur = String(curPass || '');
    var cleanNextPass = String(nextPass || '');
    var cleanNextUser = nextUser !== undefined && nextUser !== null ? String(nextUser).trim() : '';

    if (!cleanCur) {
      return Promise.reject(new Error('请输入当前服务端登录密码'));
    }
    if (!cleanNextPass || cleanNextPass.length < 6) {
      return Promise.reject(new Error('新登录密码长度至少需要 6 位'));
    }
    if (cleanNextUser && cleanNextUser.length < 2) {
      return Promise.reject(new Error('新用户名至少需要 2 个字符'));
    }
    if (isPreviewBypass()) {
      return Promise.reject(new Error('当前为本地离线预览模式 (file://)，请通过部署后的服务端地址修改密码'));
    }

    var token = getSessionToken();
    var payload = {
      currentPassword: cleanCur,
      newPassword: cleanNextPass
    };
    if (cleanNextUser) {
      payload.newUsername = cleanNextUser;
    }

    return global.fetch('/api/auth/password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: token ? ('Bearer ' + token) : '',
        'X-MCP-Relay-Token': token || ''
      },
      body: JSON.stringify(payload)
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok || !data || data.ok === false) {
          throw new Error((data && (data.error || data.message)) || ('修改密码失败 (HTTP ' + res.status + ')'));
        }
        var existing = getSession();
        var updatedUser = data.username || cleanNextUser || (existing && existing.username) || 'admin';
        var updatedToken = data.token || (existing && existing.token) || '';
        if (updatedToken) {
          saveSession(
            {
              username: updatedUser,
              token: updatedToken,
              expiresAt: data.expiresAt || (existing && existing.expiresAt)
            },
            existing ? existing.remember : true
          );
        }
        return { ok: true, username: updatedUser };
      });
    });
  }

  /* ---- Idle Auto-Lock Monitor ---- */

  function markActivity() {
    lastActivityAt = Date.now();
  }

  function startIdleMonitor() {
    if (!idleEventsBound && global.document) {
      idleEventsBound = true;
      ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(function (evName) {
        global.document.addEventListener(evName, markActivity, { passive: true });
      });
    }
    if (idleTimer) clearInterval(idleTimer);
    idleTimer = setInterval(function () {
      if (isPreviewBypass() || !getSession()) return;
      var st = global.MCPRelay && global.MCPRelay.store;
      if (!st) return;
      var mins = Number(st.getState().settings.autoLockMinutes) || 0;
      if (mins <= 0) return;
      if (Date.now() - lastActivityAt >= mins * 60 * 1000) {
        lock('由于长时间无操作，工作台已自动锁定，请重新验证服务端身份');
      }
    }, 15000);
  }

  /* ---- Minimalist Server Login Gate UI ---- */

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function injectAuthStyles() {
    if (!global.document || global.document.getElementById('wb-auth-gate-styles')) return;
    var style = global.document.createElement('style');
    style.id = 'wb-auth-gate-styles';
    style.textContent = [
      '.wb-auth-screen {',
      '  position: fixed;',
      '  inset: 0;',
      '  z-index: 9999;',
      '  background: var(--bg-canvas);',
      '  color: var(--text-primary);',
      '  display: flex;',
      '  flex-direction: column;',
      '  align-items: center;',
      '  justify-content: center;',
      '  padding: 28px 20px;',
      '  overflow-y: auto;',
      '}',
      '.wb-auth-screen::before {',
      '  content: "";',
      '  position: fixed;',
      '  inset: 0;',
      '  pointer-events: none;',
      '  background: radial-gradient(640px 360px at 50% 0%, var(--accent-soft), transparent 72%);',
      '  opacity: 0.75;',
      '}',
      '.wb-auth-topbar {',
      '  position: fixed;',
      '  top: 20px;',
      '  right: 24px;',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 8px;',
      '  z-index: 2;',
      '}',
      '.wb-auth-card {',
      '  position: relative;',
      '  z-index: 1;',
      '  width: 100%;',
      '  max-width: 420px;',
      '  background: var(--bg-card);',
      '  border: 1px solid var(--border-default);',
      '  border-radius: 14px;',
      '  padding: 32px;',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 20px;',
      '}',
      'html[data-theme="light"] .wb-auth-card {',
      '  box-shadow: 0 12px 36px rgba(15, 23, 42, 0.08), 0 1px 3px rgba(15, 23, 42, 0.04);',
      '}',
      '.wb-auth-card.is-shake {',
      '  animation: wbAuthShake 320ms cubic-bezier(0.36, 0.07, 0.19, 0.97);',
      '}',
      '@keyframes wbAuthShake {',
      '  15%, 85% { transform: translateX(-4px); }',
      '  30%, 70% { transform: translateX(5px); }',
      '  45%, 55% { transform: translateX(-5px); }',
      '}',
      '.wb-auth-brand {',
      '  display: flex;',
      '  flex-direction: column;',
      '  align-items: center;',
      '  text-align: center;',
      '  gap: 10px;',
      '}',
      '.wb-auth-logo {',
      '  width: 44px;',
      '  height: 44px;',
      '  border-radius: 11px;',
      '  background: var(--accent-soft);',
      '  border: 1px solid var(--accent-border);',
      '  color: var(--accent);',
      '  display: inline-flex;',
      '  align-items: center;',
      '  justify-content: center;',
      '}',
      '.wb-auth-node-badges {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: center;',
      '  flex-wrap: wrap;',
      '  gap: 6px;',
      '}',
      '.wb-auth-title {',
      '  font-family: var(--font-display);',
      '  font-size: 19.5px;',
      '  font-weight: 600;',
      '  letter-spacing: -0.02em;',
      '  color: var(--text-primary);',
      '  margin: 0;',
      '}',
      '.wb-auth-sub {',
      '  font-size: 12.5px;',
      '  color: var(--text-secondary);',
      '  line-height: 1.55;',
      '  margin: 0;',
      '}',
      '.wb-auth-form {',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 15px;',
      '}',
      '.wb-auth-field {',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 7px;',
      '}',
      '.wb-auth-label {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  font-size: 12.5px;',
      '  font-weight: 500;',
      '  color: var(--text-secondary);',
      '}',
      '.wb-auth-input-wrap {',
      '  position: relative;',
      '  display: flex;',
      '  align-items: center;',
      '}',
      '.wb-auth-input-wrap .wb-input {',
      '  width: 100%;',
      '  height: 40px;',
      '  padding-right: 40px;',
      '}',
      '.wb-auth-field > .wb-input {',
      '  width: 100%;',
      '  height: 40px;',
      '}',
      '.wb-auth-eye {',
      '  position: absolute;',
      '  right: 6px;',
      '  width: 30px;',
      '  height: 30px;',
      '  border-radius: 6px;',
      '  display: inline-flex;',
      '  align-items: center;',
      '  justify-content: center;',
      '  color: var(--text-muted);',
      '}',
      '.wb-auth-eye:hover { color: var(--text-primary); background: var(--bg-elevated); }',
      '.wb-auth-alert {',
      '  padding: 10px 12px;',
      '  border-radius: 8px;',
      '  font-size: 12px;',
      '  line-height: 1.5;',
      '  display: flex;',
      '  align-items: flex-start;',
      '  justify-content: space-between;',
      '  gap: 8px;',
      '}',
      '.wb-auth-alert-main {',
      '  display: flex;',
      '  align-items: flex-start;',
      '  gap: 8px;',
      '}',
      '.wb-auth-alert.is-error {',
      '  background: var(--rose-soft);',
      '  border: 1px solid var(--rose-border);',
      '  color: var(--rose);',
      '}',
      '.wb-auth-alert.is-info {',
      '  background: var(--accent-soft);',
      '  border: 1px solid var(--accent-border);',
      '  color: var(--text-primary);',
      '}',
      '.wb-auth-row-between {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 10px;',
      '  font-size: 12px;',
      '  color: var(--text-secondary);',
      '}',
      '.wb-auth-check {',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 7px;',
      '  cursor: pointer;',
      '  user-select: none;',
      '}',
      '.wb-auth-check input { accent-color: var(--accent); width: 14px; height: 14px; }',
      '.wb-auth-submit {',
      '  height: 42px;',
      '  width: 100%;',
      '  font-size: 13.5px;',
      '  font-weight: 600;',
      '  justify-content: center;',
      '}',
      '.wb-auth-footer {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  gap: 10px;',
      '  padding-top: 14px;',
      '  border-top: 1px solid var(--border-subtle);',
      '  font-size: 11.5px;',
      '  color: var(--text-muted);',
      '}',
      '.wb-auth-strength {',
      '  height: 3px;',
      '  border-radius: 99px;',
      '  background: var(--border-default);',
      '  overflow: hidden;',
      '  margin-top: 2px;',
      '}',
      '.wb-auth-strength-bar {',
      '  height: 100%;',
      '  width: 0%;',
      '  transition: width 180ms ease, background 180ms ease;',
      '}'
    ].join('\n');
    global.document.head.appendChild(style);
  }

  function passwordStrengthScore(pw) {
    var s = String(pw || '');
    if (!s) return 0;
    var score = 0;
    if (s.length >= 6) score += 25;
    if (s.length >= 10) score += 25;
    if (/[a-z]/.test(s) && /[A-Z]/.test(s)) score += 20;
    if (/\d/.test(s)) score += 15;
    if (/[^a-zA-Z0-9]/.test(s)) score += 15;
    return Math.min(100, score);
  }

  function unmountGateAndRestoreApp() {
    if (gateEl && gateEl.parentNode) {
      gateEl.parentNode.removeChild(gateEl);
    }
    gateEl = null;
    if (global.document) {
      var appRestore = global.document.getElementById('app');
      if (appRestore) appRestore.style.display = '';
    }
  }

  function renderServerLoginGate(publicInfo, reasonMsg, bootErrorMsg) {
    if (!global.document || !global.document.body) return;
    injectAuthStyles();

    var st = global.MCPRelay && global.MCPRelay.store;
    if (st && typeof st.applyAppearance === 'function') {
      st.applyAppearance(st.getState().settings);
    }

    var appRoot = global.document.getElementById('app');
    if (appRoot) {
      appRoot.innerHTML = '';
      appRoot.style.display = 'none';
    }

    if (gateEl && gateEl.parentNode) {
      gateEl.parentNode.removeChild(gateEl);
    }

    var info = publicInfo || global.MCPRelay.publicInfo || null;
    var busy = false;
    var alertState = bootErrorMsg
      ? { type: 'error', text: bootErrorMsg, canRetry: true }
      : (reasonMsg ? { type: 'info', text: reasonMsg } : null);

    var screen = global.document.createElement('div');
    screen.className = 'wb-auth-screen';
    screen.id = 'wb-auth-screen';
    gateEl = screen;

    function getTheme() {
      return global.document.documentElement.getAttribute('data-theme') || 'light';
    }

    function render() {
      var isLight = getTheme() === 'light';
      var isSetup = Boolean(info && info.initialized === false);
      var nodeId = (info && info.nodeId) || (global.location && global.location.hostname) || 'mcp-relay-server';
      var serverVer = (info && info.version) || '2.0.0';
      var savedUser = getLastUsername();

      var title = isSetup ? '初始化服务端管理员账号' : '登录 MCP Relay 服务端';
      var subtitle = isSetup
        ? '首次访问请创建主控服务端管理员凭据，密码经 PBKDF2-SHA256 加密存储于服务端'
        : '同源直连主控服务端 · 验证身份后自动同步全部服务器与 MCP 状态';

      var badgesHtml =
        '<div class="wb-auth-node-badges">' +
          '<span class="wb-badge wb-badge-cyan wb-mono">' +
            '<span class="material-symbols-outlined" style="font-size:13px;margin-right:3px">dns</span>' +
            escapeHtml(nodeId) +
          '</span>' +
          '<span class="wb-badge ' + (isSetup ? 'wb-badge-amber' : 'wb-badge-emerald') + ' wb-mono">' +
            (isSetup ? '待初始化' : '同源已就绪') +
          '</span>' +
        '</div>';

      var alertHtml = alertState
        ? '<div class="wb-auth-alert is-' + alertState.type + '">' +
            '<div class="wb-auth-alert-main">' +
              '<span class="material-symbols-outlined" style="font-size:16px;margin-top:1px">' + (alertState.type === 'error' ? 'error' : 'shield_lock') + '</span>' +
              '<span>' + escapeHtml(alertState.text) + '</span>' +
            '</div>' +
            (alertState.canRetry
              ? '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost" id="auth-retry-info-btn" style="flex-shrink:0;height:26px;padding:0 8px">重试</button>'
              : '') +
          '</div>'
        : '';

      var formHtml = '';
      if (isSetup) {
        formHtml =
          '<form class="wb-auth-form" id="wb-auth-form" autocomplete="off">' +
            '<div class="wb-auth-field">' +
              '<label class="wb-auth-label" for="auth-user"><span>用户名</span><span class="wb-mono" style="font-size:11px;color:var(--text-muted)">服务端管理员</span></label>' +
              '<input id="auth-user" name="username" class="wb-input" type="text" required minlength="2" placeholder="默认 admin" value="admin" />' +
            '</div>' +
            '<div class="wb-auth-field">' +
              '<label class="wb-auth-label" for="auth-pass"><span>设置登录密码</span><span id="auth-pw-hint" style="font-size:11px;color:var(--text-muted)">至少 6 位</span></label>' +
              '<div class="wb-auth-input-wrap">' +
                '<input id="auth-pass" name="password" class="wb-input" type="password" required minlength="6" autocomplete="new-password" placeholder="输入至少 6 位登录密码" />' +
                '<button type="button" class="wb-auth-eye" data-eye="auth-pass" tabindex="-1" aria-label="显示或隐藏密码"><span class="material-symbols-outlined" style="font-size:16px">visibility</span></button>' +
              '</div>' +
              '<div class="wb-auth-strength"><div class="wb-auth-strength-bar" id="auth-pw-bar"></div></div>' +
            '</div>' +
            '<div class="wb-auth-field">' +
              '<label class="wb-auth-label" for="auth-pass2"><span>确认密码</span></label>' +
              '<div class="wb-auth-input-wrap">' +
                '<input id="auth-pass2" name="passwordConfirm" class="wb-input" type="password" required minlength="6" autocomplete="new-password" placeholder="再次输入登录密码" />' +
                '<button type="button" class="wb-auth-eye" data-eye="auth-pass2" tabindex="-1" aria-label="显示或隐藏确认密码"><span class="material-symbols-outlined" style="font-size:16px">visibility</span></button>' +
              '</div>' +
            '</div>' +
            '<div class="wb-auth-row-between">' +
              '<label class="wb-auth-check"><input type="checkbox" name="remember" checked /><span>7 天内保持登录</span></label>' +
            '</div>' +
            '<button type="submit" class="wb-btn wb-btn-primary wb-auth-submit"' + (busy ? ' disabled' : '') + '>' +
              '<span class="material-symbols-outlined" style="font-size:17px">shield_lock</span>' +
              '<span>' + (busy ? '正在初始化服务端凭据…' : '初始化管理员并进入工作台') + '</span>' +
            '</button>' +
          '</form>';
      } else {
        formHtml =
          '<form class="wb-auth-form" id="wb-auth-form" autocomplete="on">' +
            '<div class="wb-auth-field">' +
              '<label class="wb-auth-label" for="auth-user"><span>用户名</span></label>' +
              '<input id="auth-user" name="username" class="wb-input" type="text" required autocomplete="username" placeholder="输入服务端管理员用户名" value="' + escapeHtml(savedUser) + '" />' +
            '</div>' +
            '<div class="wb-auth-field">' +
              '<label class="wb-auth-label" for="auth-pass"><span>登录密码</span></label>' +
              '<div class="wb-auth-input-wrap">' +
                '<input id="auth-pass" name="password" class="wb-input" type="password" required autocomplete="current-password" placeholder="输入服务端登录密码" />' +
                '<button type="button" class="wb-auth-eye" data-eye="auth-pass" tabindex="-1" aria-label="显示或隐藏密码"><span class="material-symbols-outlined" style="font-size:16px">visibility</span></button>' +
              '</div>' +
            '</div>' +
            '<div class="wb-auth-row-between">' +
              '<label class="wb-auth-check"><input type="checkbox" name="remember" checked /><span>7 天内保持登录</span></label>' +
              '<span class="wb-mono" style="font-size:11px;color:var(--text-muted)">Same-Origin Auth</span>' +
            '</div>' +
            '<button type="submit" class="wb-btn wb-btn-primary wb-auth-submit"' + (busy ? ' disabled' : '') + '>' +
              '<span class="material-symbols-outlined" style="font-size:17px">key</span>' +
              '<span>' + (busy ? '正在向服务端验证…' : '登录 MCP Relay 服务端') + '</span>' +
            '</button>' +
          '</form>';
      }

      screen.innerHTML =
        '<div class="wb-auth-topbar">' +
          '<button type="button" class="wb-btn wb-btn-icon wb-btn-sm" id="auth-theme-btn" title="切换深色 / 浅色外观" style="width:34px;height:34px">' +
            '<span class="material-symbols-outlined" style="font-size:16px">' + (isLight ? 'dark_mode' : 'light_mode') + '</span>' +
          '</button>' +
        '</div>' +
        '<div class="wb-auth-card" id="wb-auth-card">' +
          '<div class="wb-auth-brand">' +
            '<div class="wb-auth-logo"><span class="material-symbols-outlined" style="font-size:22px">hub</span></div>' +
            badgesHtml +
            '<h1 class="wb-auth-title">' + escapeHtml(title) + '</h1>' +
            '<p class="wb-auth-sub">' + escapeHtml(subtitle) + '</p>' +
          '</div>' +
          alertHtml +
          formHtml +
          '<div class="wb-auth-footer">' +
            '<span>PBKDF2-SHA256 · 服务端持久化认证</span>' +
            '<span class="wb-mono">v' + escapeHtml(serverVer) + '</span>' +
          '</div>' +
        '</div>';

      if (global.MCPRelayIcons && typeof global.MCPRelayIcons.hydrate === 'function') {
        global.MCPRelayIcons.hydrate(screen);
      }

      var themeBtn = screen.querySelector('#auth-theme-btn');
      if (themeBtn) {
        themeBtn.addEventListener('click', function () {
          var nextTheme = getTheme() === 'light' ? 'obsidian' : 'light';
          if (st && typeof st.updateSettings === 'function') {
            st.updateSettings({ themeVariant: nextTheme });
          } else {
            global.document.documentElement.setAttribute('data-theme', nextTheme);
          }
          render();
        });
      }

      var retryBtn = screen.querySelector('#auth-retry-info-btn');
      if (retryBtn) {
        retryBtn.addEventListener('click', function () {
          if (busy) return;
          busy = true;
          render();
          fetchPublicInfo().then(function (freshInfo) {
            busy = false;
            info = freshInfo;
            alertState = null;
            render();
          }).catch(function (err) {
            busy = false;
            alertState = { type: 'error', text: '无法连接同源服务端 /api/public-info：' + ((err && err.message) || '请检查服务是否运行'), canRetry: true };
            render();
          });
        });
      }

      screen.querySelectorAll('[data-eye]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var inp = screen.querySelector('#' + btn.getAttribute('data-eye'));
          if (!inp) return;
          var showing = inp.type === 'text';
          inp.type = showing ? 'password' : 'text';
          var ico = btn.querySelector('.material-symbols-outlined');
          if (ico) ico.textContent = showing ? 'visibility' : 'visibility_off';
        });
      });

      var pwInput = screen.querySelector('#auth-pass');
      var pwBar = screen.querySelector('#auth-pw-bar');
      var pwHint = screen.querySelector('#auth-pw-hint');
      if (pwInput && pwBar && pwHint) {
        pwInput.addEventListener('input', function () {
          var sc = passwordStrengthScore(pwInput.value);
          pwBar.style.width = sc + '%';
          if (sc < 40) {
            pwBar.style.background = 'var(--rose)';
            pwHint.textContent = pwInput.value.length < 6 ? '至少 6 位' : '强度：偏弱';
          } else if (sc < 75) {
            pwBar.style.background = 'var(--amber)';
            pwHint.textContent = '强度：中等';
          } else {
            pwBar.style.background = 'var(--emerald)';
            pwHint.textContent = '强度：强';
          }
        });
      }

      var form = screen.querySelector('#wb-auth-form');
      if (form) {
        form.addEventListener('submit', function (ev) {
          ev.preventDefault();
          if (busy) return;
          var fd = new FormData(form);
          var username = String(fd.get('username') || '').trim();
          var password = String(fd.get('password') || '');
          var remember = Boolean(fd.get('remember'));

          busy = true;
          alertState = null;
          render();

          var actionPromise;
          if (isSetup) {
            var confirmPw = String(fd.get('passwordConfirm') || '');
            if (password !== confirmPw) {
              actionPromise = Promise.reject(new Error('两次输入的登录密码不一致'));
            } else {
              actionPromise = submitServerSetup(username, password, remember);
            }
          } else {
            actionPromise = submitServerLogin(username, password, remember);
          }

          actionPromise.then(function (sess) {
            busy = false;
            unmountGateAndRestoreApp();
            if (typeof unlockCallback === 'function') {
              unlockCallback(sess);
            }
          }).catch(function (err) {
            busy = false;
            alertState = { type: 'error', text: (err && err.message) || '服务端认证失败，请重试' };
            render();
            var card = screen.querySelector('#wb-auth-card');
            if (card) {
              card.classList.remove('is-shake');
              void card.offsetWidth;
              card.classList.add('is-shake');
            }
            var focusPw = screen.querySelector('#auth-pass');
            if (focusPw) focusPw.focus();
          });
        });
      }

      setTimeout(function () {
        if (!screen.parentNode) return;
        var targetInput = isSetup
          ? screen.querySelector('#auth-pass')
          : screen.querySelector(savedUser ? '#auth-pass' : '#auth-user');
        if (targetInput && typeof targetInput.focus === 'function') {
          targetInput.focus();
        }
      }, 30);
    }

    global.document.body.appendChild(screen);
    render();
  }

  /* ---- Public Auth Lifecycle ---- */

  function requireUnlock(onUnlocked) {
    if (typeof onUnlocked === 'function') {
      unlockCallback = onUnlocked;
    }

    if (isPreviewBypass()) {
      previewSession = {
        username: 'local-preview',
        token: '',
        nodeId: 'local-file-preview',
        authMode: 'preview',
        remember: false,
        expiresAt: Date.now() + SESSION_TTL_MS
      };
      unmountGateAndRestoreApp();
      if (typeof unlockCallback === 'function') {
        unlockCallback(previewSession);
      }
      return Promise.resolve(previewSession);
    }

    return fetchPublicInfo()
      .then(function (publicInfo) {
        var existing = getSession();
        if (existing && existing.token) {
          return fetchGatewayInfo(existing.token).then(function (gw) {
            if (gw.ok) {
              startIdleMonitor();
              unmountGateAndRestoreApp();
              if (typeof unlockCallback === 'function') {
                unlockCallback(existing);
              }
              return existing;
            }
            clearSession();
            renderServerLoginGate(publicInfo, null, null);
            return null;
          });
        }

        if (publicInfo && publicInfo.authRequired === false) {
          return fetchGatewayInfo('').then(function (gw) {
            var openSess = saveSession(
              {
                username: 'admin',
                token: (gw.data && gw.data.gatewayToken) || 'open-session',
                expiresAt: Date.now() + SESSION_TTL_MS
              },
              false
            );
            unmountGateAndRestoreApp();
            if (typeof unlockCallback === 'function') {
              unlockCallback(openSess);
            }
            return openSess;
          });
        }

        renderServerLoginGate(publicInfo, null, null);
        return null;
      })
      .catch(function (err) {
        renderServerLoginGate(
          null,
          null,
          '连接服务端 /api/public-info 失败：' + ((err && err.message) || '请确认 MCP Relay 服务端正在运行')
        );
        return null;
      });
  }

  function lock(reason) {
    clearSession();
    if (idleTimer) {
      clearInterval(idleTimer);
      idleTimer = null;
    }
    var cbs = lockListeners.slice();
    for (var i = 0; i < cbs.length; i++) {
      try { cbs[i](reason); } catch (_) {}
    }
    var msg = reason || '工作台已锁定，请重新输入服务端管理员密码';
    if (isPreviewBypass()) {
      renderServerLoginGate({ initialized: true, nodeId: 'local-preview', version: '2.0.0' }, msg, null);
      return;
    }
    fetchPublicInfo()
      .then(function (info) {
        renderServerLoginGate(info, msg, null);
      })
      .catch(function () {
        renderServerLoginGate(global.MCPRelay.publicInfo || null, msg, null);
      });
  }

  function logout(reason) {
    lock(reason || '已安全退出登录');
  }

  function getAccountInfo() {
    var sess = getSession();
    var pub = global.MCPRelay.publicInfo || {};
    return {
      exists: pub.initialized !== false,
      username: (sess && sess.username) || getLastUsername() || 'admin',
      nodeId: pub.nodeId || (sess && sess.nodeId) || '',
      mode: isPreviewBypass() ? 'preview' : 'server',
      kdf: 'PBKDF2-SHA256',
      iterations: 120000,
      expiresAt: (sess && sess.expiresAt) || null,
      remember: Boolean(sess && sess.remember),
      lockedByConfig: false
    };
  }

  global.MCPRelay.auth = {
    requireUnlock: requireUnlock,
    ensureAuthenticated: requireUnlock,
    onLock: onLock,
    lock: lock,
    logout: logout,
    getSessionToken: getSessionToken,
    getSession: getSession,
    changeServerPassword: changeServerPassword,
    changeCredentials: function (params) {
      var p = params || {};
      return changeServerPassword(p.currentPassword, p.newPassword, p.newUsername);
    },
    isAuthenticated: function () {
      return Boolean(getSession());
    },
    getAccountInfo: getAccountInfo
  };
})(window);
