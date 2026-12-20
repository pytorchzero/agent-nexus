/**
 * MCP Relay — Unified Secret Vault & 1-Click Key Rotation (`pages/vault.js`)
 * Classic zero-build IIFE subpage self-registering via window.MCPRelay.registerPage().
 *
 * Capabilities:
 *  - Centralized secret management (API Key, Database, SSH, Webhook, Other)
 *  - `${VAULT.KEY}` placeholder reference syntax with 1-click copy & live dependency scanning
 *    across all MCP instances (`mcp.env`) and Alert Webhooks (`url`, `secret`)
 *  - Per-row masked value reveal toggle & secure token generator
 *  - 1-Click Key Rotation Modal: updates Vault store & hot-restarts selected referencing MCPs
 *    via `adapter.updateMcpEnvAndRestart()` with real-time per-MCP status progress
 *  - Dependency Map View grouped by Server / MCP & Alert Webhooks, flagging unresolved
 *    `${VAULT.MISSING}` references in rose with 1-click quick-create remediation
 */
(function (global) {
  'use strict';

  if (!global.MCPRelay || typeof global.MCPRelay.registerPage !== 'function') {
    return;
  }

  var STYLE_ID = 'page-vault-styles';
  var VAULT_REF_PATTERN = /\$\{VAULT\.([A-Z0-9_]+)\}/g;
  var SENSITIVE_ENV_PATTERN = /(token|secret|api_?key|access_?key|private_?key|password|passwd|pwd|dsn|auth)/i;
  var DAY_MS = 86400000;

  var CATEGORIES = [
    { id: 'all', label: '全部', icon: 'shield_lock', tone: 'neutral', prefix: 'vt_sec_' },
    { id: 'api-key', label: 'API Key', icon: 'key', tone: 'cyan', prefix: 'sk_live_' },
    { id: 'database', label: '数据库', icon: 'database', tone: 'violet', prefix: 'db_pwd_' },
    { id: 'ssh', label: 'SSH', icon: 'terminal', tone: 'emerald', prefix: 'ssh_tok_' },
    { id: 'webhook', label: 'Webhook', icon: 'webhook', tone: 'amber', prefix: 'whsec_' },
    { id: 'other', label: '其他', icon: 'lock', tone: 'neutral', prefix: 'sec_' }
  ];

  var CATEGORY_MAP = {};
  CATEGORIES.forEach(function (c) {
    CATEGORY_MAP[c.id] = c;
  });

  var SAMPLE_SECRETS = [
    {
      key: 'GITHUB_TOKEN',
      label: 'GitHub PAT (只读代码 + PR)',
      category: 'api-key',
      value: 'ghp_sample_vault_token_9f2a8c1d4b',
      note: '供 github-mcp 拉取仓库 PR、Issue 与 Actions 工作流状态使用',
      expiresAt: new Date(Date.now() + 18 * DAY_MS).toISOString()
    },
    {
      key: 'POSTGRES_READONLY_DSN',
      label: '生产分析库只读连接串',
      category: 'database',
      value: 'postgresql://readonly:sample_pass@10.0.1.50:5432/analytics',
      note: '仅具备 SELECT 与 EXPLAIN 权限，禁止写入操作',
      expiresAt: null
    },
    {
      key: 'FEISHU_ALERT_SIGN_KEY',
      label: '飞书群机器人加签密钥',
      category: 'webhook',
      value: 'whsec_sample_feishu_hmac_88241',
      note: '审计与告警中心推送异常通知时的 HMAC 签名密钥',
      expiresAt: null
    }
  ];

  /* ---------------- Shared Helpers ---------------- */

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

  function normalizeVaultKey(raw) {
    return String(raw || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '');
  }

  function getCategoryMeta(catId) {
    return CATEGORY_MAP[catId] || CATEGORY_MAP.other;
  }

  function maskSecretValue(val) {
    var s = String(val || '');
    if (!s) return '（空值）';
    return '••••••••••••';
  }

  function maskOldPreview(val) {
    var s = String(val || '');
    if (!s) return '（未设置）';
    if (s.length <= 8) return '••••••••';
    return '••••••••' + s.slice(-4);
  }

  function formatDateYmd(ts) {
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function isoToDateInput(iso) {
    if (!iso) return '';
    var ts = Date.parse(iso);
    if (isNaN(ts)) return '';
    return formatDateYmd(ts);
  }

  function dateInputToIso(dateStr) {
    var raw = String(dateStr || '').trim();
    if (!raw) return null;
    var parts = raw.split('-');
    if (parts.length !== 3) return null;
    var y = Number(parts[0]);
    var m = Number(parts[1]);
    var d = Number(parts[2]);
    if (!isFinite(y) || !isFinite(m) || !isFinite(d)) return null;
    var dt = new Date(y, m - 1, d, 23, 59, 59, 0);
    if (isNaN(dt.getTime())) return null;
    return dt.toISOString();
  }

  function daysFromNowYmd(days) {
    return formatDateYmd(Date.now() + Number(days) * DAY_MS);
  }

  function getExpiryMeta(expiresAt) {
    if (!expiresAt) {
      return {
        status: 'permanent',
        label: '长期有效',
        tone: 'neutral',
        daysLeft: Infinity,
        dateStr: ''
      };
    }
    var ts = Date.parse(expiresAt);
    if (isNaN(ts)) {
      return {
        status: 'permanent',
        label: '长期有效',
        tone: 'neutral',
        daysLeft: Infinity,
        dateStr: ''
      };
    }
    var diffMs = ts - Date.now();
    var dateStr = formatDateYmd(ts);
    if (diffMs <= 0) {
      var overdueDays = Math.floor(Math.abs(diffMs) / DAY_MS);
      return {
        status: 'expired',
        label: overdueDays > 0 ? ('已过期 ' + overdueDays + ' 天') : '已过期',
        tone: 'rose',
        daysLeft: -overdueDays,
        dateStr: dateStr
      };
    }
    var daysLeft = Math.ceil(diffMs / DAY_MS);
    if (daysLeft <= 30) {
      return {
        status: 'expiring',
        label: daysLeft + ' 天后过期',
        tone: 'amber',
        daysLeft: daysLeft,
        dateStr: dateStr
      };
    }
    return {
      status: 'valid',
      label: daysLeft + ' 天后到期',
      tone: 'emerald',
      daysLeft: daysLeft,
      dateStr: dateStr
    };
  }

  function extractVaultKeys(text) {
    var keys = [];
    var seen = {};
    var str = String(text == null ? '' : text);
    VAULT_REF_PATTERN.lastIndex = 0;
    var m;
    while ((m = VAULT_REF_PATTERN.exec(str)) !== null) {
      var k = m[1];
      if (k && !seen[k]) {
        seen[k] = true;
        keys.push(k);
      }
    }
    return keys;
  }

  function getServerPersistSummary(store, state) {
    var isMock = Boolean(state && state.settings && state.settings.connectionMode === 'mock');
    var syncSt = (store && typeof store.getServerSyncStatus === 'function')
      ? (store.getServerSyncStatus() || {})
      : ((global.MCPRelay && global.MCPRelay.cloudSync && typeof global.MCPRelay.cloudSync.getStatus === 'function')
          ? (global.MCPRelay.cloudSync.getStatus() || {})
          : {});
    var stName = syncSt.state || 'offline';

    if (isMock) {
      return {
        value: '本地沙箱模式',
        sub: 'Mock 演示数据 · 切换 Live 启用同源主控实时落盘',
        tone: 'muted',
        icon: 'science'
      };
    }
    if (stName === 'error') {
      return {
        value: '落盘同步异常',
        sub: syncSt.error ? ('异常: ' + syncSt.error) : '同源主控落盘失败 · 点击排查',
        tone: 'rose',
        icon: 'warning'
      };
    }
    if (stName === 'saving' || stName === 'syncing') {
      return {
        value: '服务端 0600 持久化',
        sub: '正在实时写入同源主控…',
        tone: 'amber',
        icon: 'sync'
      };
    }
    if (stName === 'synced') {
      return {
        value: '服务端 0600 持久化',
        sub: '同源主控实时落盘 · 权限 0600 受控保护',
        tone: 'emerald',
        icon: 'verified_user'
      };
    }
    return {
      value: '仅本地缓存',
      sub: '离线预览模式 · 连接同源主控启用服务端 0600 持久化',
      tone: 'muted',
      icon: 'hard_drive'
    };
  }

  function analyzeDependencies(state) {
    var secrets = Array.isArray(state && state.vaultSecrets) ? state.vaultSecrets : [];
    var servers = Array.isArray(state && state.servers) ? state.servers : [];
    var mcps = Array.isArray(state && state.mcps) ? state.mcps : [];
    var webhooks = Array.isArray(state && state.alertWebhooks) ? state.alertWebhooks : [];
    var aiProviders = (state && state.aiConfig && Array.isArray(state.aiConfig.providers)) ? state.aiConfig.providers : [];

    var serverById = {};
    servers.forEach(function (srv) {
      serverById[srv.id] = srv;
    });

    var secretByKey = {};
    secrets.forEach(function (sec) {
      if (sec && sec.key) secretByKey[sec.key] = sec;
    });

    var byKey = {};
    function ensureKeyBucket(k) {
      if (!byKey[k]) {
        byKey[k] = {
          mcpRefs: [],
          webhookRefs: [],
          aiProviderRefs: [],
          totalCount: 0
        };
      }
      return byKey[k];
    }

    var totalRefCount = 0;
    var totalMcpRefCount = 0;
    var totalWebhookRefCount = 0;
    var totalAiProviderRefCount = 0;
    var unresolvedList = [];
    var unresolvedByKey = {};
    var mcpNodes = [];
    var webhookNodes = [];
    var aiProviderNodes = [];

    mcps.forEach(function (mcp) {
      var srv = serverById[mcp.serverId] || null;
      var envObj = mcp.env && typeof mcp.env === 'object' ? mcp.env : {};
      var envKeys = Object.keys(envObj);
      var refs = [];
      var plaintextHints = [];
      var perKeyEnvMap = {};

      envKeys.forEach(function (envKey) {
        var rawVal = String(envObj[envKey] == null ? '' : envObj[envKey]);
        var matchedKeys = extractVaultKeys(rawVal);
        if (matchedKeys.length > 0) {
          matchedKeys.forEach(function (vk) {
            var sec = secretByKey[vk] || null;
            var resolved = Boolean(sec);
            refs.push({
              envKey: envKey,
              vaultKey: vk,
              rawValue: rawVal,
              resolved: resolved,
              secret: sec,
              expiryMeta: sec ? getExpiryMeta(sec.expiresAt) : null
            });
            totalRefCount++;
            totalMcpRefCount++;

            if (!perKeyEnvMap[vk]) perKeyEnvMap[vk] = [];
            if (perKeyEnvMap[vk].indexOf(envKey) === -1) perKeyEnvMap[vk].push(envKey);

            if (!resolved) {
              var uItem = {
                vaultKey: vk,
                sourceType: 'mcp',
                mcp: mcp,
                server: srv,
                envKey: envKey
              };
              unresolvedList.push(uItem);
              if (!unresolvedByKey[vk]) unresolvedByKey[vk] = [];
              unresolvedByKey[vk].push(uItem);
            }
          });
        } else if (rawVal.trim() && SENSITIVE_ENV_PATTERN.test(envKey) && !/^\*{3,}/.test(rawVal.trim())) {
          plaintextHints.push({ envKey: envKey, rawValue: rawVal });
        }
      });

      Object.keys(perKeyEnvMap).forEach(function (vk) {
        var bucket = ensureKeyBucket(vk);
        bucket.mcpRefs.push({
          mcp: mcp,
          server: srv,
          envKeys: perKeyEnvMap[vk]
        });
        bucket.totalCount += perKeyEnvMap[vk].length;
      });

      mcpNodes.push({
        mcp: mcp,
        server: srv,
        refs: refs,
        plaintextHints: plaintextHints
      });
    });

    webhooks.forEach(function (wh) {
      var refs = [];
      var perKeyFields = {};
      ['url', 'secret'].forEach(function (field) {
        var rawVal = String(wh[field] == null ? '' : wh[field]);
        var matchedKeys = extractVaultKeys(rawVal);
        matchedKeys.forEach(function (vk) {
          var sec = secretByKey[vk] || null;
          var resolved = Boolean(sec);
          refs.push({
            field: field,
            vaultKey: vk,
            rawValue: rawVal,
            resolved: resolved,
            secret: sec,
            expiryMeta: sec ? getExpiryMeta(sec.expiresAt) : null
          });
          totalRefCount++;
          totalWebhookRefCount++;

          if (!perKeyFields[vk]) perKeyFields[vk] = [];
          if (perKeyFields[vk].indexOf(field) === -1) perKeyFields[vk].push(field);

          if (!resolved) {
            var uItem = {
              vaultKey: vk,
              sourceType: 'webhook',
              webhook: wh,
              field: field
            };
            unresolvedList.push(uItem);
            if (!unresolvedByKey[vk]) unresolvedByKey[vk] = [];
            unresolvedByKey[vk].push(uItem);
          }
        });
      });

      Object.keys(perKeyFields).forEach(function (vk) {
        var bucket = ensureKeyBucket(vk);
        bucket.webhookRefs.push({
          webhook: wh,
          fields: perKeyFields[vk]
        });
        bucket.totalCount += perKeyFields[vk].length;
      });

      webhookNodes.push({
        webhook: wh,
        refs: refs
      });
    });

    aiProviders.forEach(function (prov) {
      if (!prov) return;
      var rawVal = String(prov.apiKey == null ? '' : prov.apiKey);
      var matchedKeys = extractVaultKeys(rawVal);
      var refs = [];
      matchedKeys.forEach(function (vk) {
        var sec = secretByKey[vk] || null;
        var resolved = Boolean(sec);
        refs.push({
          field: 'apiKey',
          vaultKey: vk,
          rawValue: rawVal,
          resolved: resolved,
          secret: sec,
          expiryMeta: sec ? getExpiryMeta(sec.expiresAt) : null
        });
        totalRefCount++;
        totalAiProviderRefCount++;

        var bucket = ensureKeyBucket(vk);
        bucket.aiProviderRefs.push({
          provider: prov,
          field: 'apiKey'
        });
        bucket.totalCount += 1;

        if (!resolved) {
          var uItem = {
            vaultKey: vk,
            sourceType: 'ai-provider',
            provider: prov,
            field: 'apiKey'
          };
          unresolvedList.push(uItem);
          if (!unresolvedByKey[vk]) unresolvedByKey[vk] = [];
          unresolvedByKey[vk].push(uItem);
        }
      });

      aiProviderNodes.push({
        provider: prov,
        refs: refs
      });
    });

    return {
      secretByKey: secretByKey,
      serverById: serverById,
      byKey: byKey,
      totalRefCount: totalRefCount,
      totalMcpRefCount: totalMcpRefCount,
      totalWebhookRefCount: totalWebhookRefCount,
      totalAiProviderRefCount: totalAiProviderRefCount,
      unresolvedList: unresolvedList,
      unresolvedByKey: unresolvedByKey,
      mcpNodes: mcpNodes,
      webhookNodes: webhookNodes,
      aiProviderNodes: aiProviderNodes
    };
  }

  function mcpStatusTone(status) {
    if (status === 'running') return 'emerald';
    if (status === 'degraded' || status === 'deploying') return 'amber';
    return 'neutral';
  }

  function mcpStatusLabel(status) {
    if (status === 'running') return '运行中';
    if (status === 'degraded') return '告警';
    if (status === 'deploying') return '部署中';
    return '已停止';
  }

  function serverTone(agentState) {
    if (agentState === 'ready') return 'emerald';
    if (agentState === 'bare' || agentState === 'degraded') return 'amber';
    return 'rose';
  }

  /* ---------------- Scoped Stitch v2 Styles ---------------- */

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.vt-page { max-width: 1260px; margin: 0 auto; width: 100%; display: flex; flex-direction: column; gap: 24px; }',

      /* Top Workspace Switcher Bar */
      '.vt-workspace-bar { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }',
      '.vt-seg-tabs { display: inline-flex; align-items: center; gap: 4px; padding: 4px; border-radius: 9px; background: var(--bg-card); border: 1px solid var(--border-default); }',
      '.vt-seg-tab { height: 32px; padding: 0 14px; border-radius: 6px; font-size: 13px; font-weight: 500; color: var(--text-secondary); display: inline-flex; align-items: center; gap: 7px; transition: background 140ms ease, color 140ms ease; }',
      '.vt-seg-tab:hover { color: var(--text-primary); }',
      '.vt-seg-tab.is-active { background: var(--bg-elevated); color: var(--text-primary); }',
      '.vt-seg-count { font-family: var(--font-mono); font-size: 10.5px; padding: 1px 6px; border-radius: 9999px; background: var(--bg-inset); color: var(--text-muted); border: 1px solid var(--border-subtle); }',
      '.vt-seg-count.is-rose { background: var(--rose-soft); color: var(--rose); border-color: var(--rose-border); }',
      '.vt-bar-meta { display: inline-flex; align-items: center; gap: 10px; font-size: 12.5px; color: var(--text-secondary); }',
      '.vt-alert-chip { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 11px; border-radius: 9999px; background: var(--rose-soft); border: 1px solid var(--rose-border); color: var(--rose); font-size: 12px; font-weight: 500; transition: filter 130ms ease; }',
      '.vt-alert-chip:hover { filter: brightness(1.06); }',

      /* Borderless 4-Metric Strip (Stitch v2) */
      '.vt-metric-strip { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); padding: 6px 0 18px; border-bottom: 1px solid var(--border-subtle); }',
      '@media (max-width: 900px) { .vt-metric-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 18px; } }',
      '.vt-metric-item { padding: 4px 20px; border-left: 1px solid var(--border-subtle); min-width: 0; display: flex; flex-direction: column; gap: 4px; }',
      '.vt-metric-item:first-child { padding-left: 0; border-left: none; }',
      '@media (max-width: 900px) { .vt-metric-item:nth-child(3) { padding-left: 0; border-left: none; } }',
      '.vt-metric-item.is-clickable { cursor: pointer; border-radius: 8px; transition: background 140ms ease; }',
      '.vt-metric-item.is-clickable:hover { background: var(--bg-card); }',
      '.vt-metric-label { font-size: 12px; color: var(--text-muted); display: flex; align-items: center; justify-content: space-between; gap: 6px; }',
      '.vt-metric-val { font-family: var(--font-display); font-size: 25px; font-weight: 600; color: var(--text-primary); font-variant-numeric: tabular-nums; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.vt-metric-val.is-accent { color: var(--accent); }',
      '.vt-metric-val.is-emerald { color: var(--emerald); }',
      '.vt-metric-val.is-amber { color: var(--amber); }',
      '.vt-metric-val.is-rose { color: var(--rose); }',
      '.vt-metric-val.is-muted { color: var(--text-secondary); font-size: 20px; padding-top: 3px; }',
      '.vt-metric-sub { font-size: 11.5px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',

      /* Info Callout Banner */
      '.vt-callout { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; padding: 14px 18px; border-radius: 10px; background: var(--bg-card); border: 1px solid var(--border-default); border-left: 3px solid var(--accent); }',
      'html[data-theme="light"] .vt-callout { box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }',
      '.vt-callout-main { display: flex; align-items: flex-start; gap: 12px; min-width: 0; }',
      '.vt-callout-icon { width: 30px; height: 30px; border-radius: 8px; background: var(--accent-soft); border: 1px solid var(--accent-border); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; margin-top: 1px; }',
      '.vt-callout-title { font-size: 13px; font-weight: 600; color: var(--text-primary); margin-bottom: 3px; }',
      '.vt-callout-desc { font-size: 12.5px; color: var(--text-secondary); line-height: 1.6; }',
      '.vt-code-inline { font-family: var(--font-mono); font-size: 11.5px; padding: 1px 6px; border-radius: 5px; background: var(--bg-inset); border: 1px solid var(--accent-border); color: var(--accent); }',

      /* Toolbar */
      '.vt-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.vt-toolbar-left { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 260px; flex-wrap: wrap; }',
      '.vt-toolbar-right { display: inline-flex; align-items: center; gap: 10px; flex-shrink: 0; }',
      '.vt-search-wrap { position: relative; min-width: 220px; max-width: 300px; flex: 1; }',
      '.vt-search-wrap .material-symbols-outlined { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); font-size: 16px; color: var(--text-muted); pointer-events: none; }',
      '.vt-search-wrap .wb-input { width: 100%; height: 38px; padding-left: 34px; }',
      '.vt-toolbar .wb-select { width: auto; height: 38px; min-width: 124px; flex-shrink: 0; }',
      '.vt-cat-pills { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
      '.vt-cat-pill { height: 32px; padding: 0 12px; border-radius: 9999px; font-size: 12px; font-weight: 500; color: var(--text-secondary); background: var(--bg-card); border: 1px solid var(--border-default); display: inline-flex; align-items: center; gap: 5px; transition: all 140ms ease; }',
      '.vt-cat-pill:hover { border-color: var(--border-strong); color: var(--text-primary); }',
      '.vt-cat-pill.is-active { background: var(--accent-soft); border-color: var(--accent-border); color: var(--accent); }',
      '.vt-cat-pill-num { font-family: var(--font-mono); font-size: 10.5px; opacity: 0.78; }',

      /* Secret Cards List */
      '.vt-secret-list { display: flex; flex-direction: column; gap: 14px; }',
      '.vt-secret-card { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 20px 24px; display: flex; flex-direction: column; gap: 16px; transition: border-color 150ms ease; }',
      '.vt-secret-card:hover { border-color: var(--border-strong); }',
      '.vt-secret-card.is-expired { border-color: var(--rose-border); }',
      '.vt-secret-card.is-expiring { border-color: var(--amber-border); }',
      'html[data-theme="light"] .vt-secret-card, html[data-theme="light"] .vt-dep-group { box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }',

      '.vt-secret-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }',
      '.vt-secret-id { display: flex; align-items: flex-start; gap: 12px; min-width: 0; flex: 1; }',
      '.vt-cat-avatar { width: 34px; height: 34px; border-radius: 9px; background: var(--bg-inset); border: 1px solid var(--border-default); color: var(--text-secondary); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; margin-top: 1px; }',
      '.vt-cat-avatar.is-cyan { background: var(--accent-soft); border-color: var(--accent-border); color: var(--accent); }',
      '.vt-cat-avatar.is-violet { background: var(--violet-soft); border-color: var(--violet-border); color: var(--violet); }',
      '.vt-cat-avatar.is-emerald { background: var(--emerald-soft); border-color: var(--emerald-border); color: var(--emerald); }',
      '.vt-cat-avatar.is-amber { background: var(--amber-soft); border-color: var(--amber-border); color: var(--amber); }',
      '.vt-secret-title-block { display: flex; flex-direction: column; gap: 5px; min-width: 0; flex: 1; }',
      '.vt-secret-title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.vt-secret-key { font-family: var(--font-mono); font-size: 14px; font-weight: 600; color: var(--text-primary); letter-spacing: 0.01em; word-break: break-all; }',
      '.vt-secret-label { font-size: 13px; color: var(--text-secondary); font-weight: 500; }',
      '.vt-secret-note { font-size: 12px; color: var(--text-muted); line-height: 1.5; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.vt-secret-actions { display: inline-flex; align-items: center; gap: 8px; flex-shrink: 0; flex-wrap: wrap; }',
      '.vt-btn-rotate { background: var(--accent-soft); border-color: var(--accent-border); color: var(--accent); font-weight: 600; }',
      '.vt-btn-rotate:hover:not(:disabled) { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }',
      '.vt-btn-rotate.is-urgent { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }',
      '.vt-btn-rotate.is-urgent:hover:not(:disabled) { background: var(--accent-hover); border-color: var(--accent-hover); color: var(--accent-fg); }',

      /* Secret Inset Metadata Grid */
      '.vt-secret-meta-grid { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1.05fr) minmax(0, 1.55fr); gap: 16px; padding: 12px 16px; border-radius: 9px; background: var(--bg-inset); border: 1px solid var(--border-subtle); align-items: start; }',
      '@media (max-width: 980px) { .vt-secret-meta-grid { grid-template-columns: 1fr; gap: 12px; } }',
      '.vt-meta-col { display: flex; flex-direction: column; gap: 6px; min-width: 0; }',
      '.vt-meta-k { font-size: 11px; font-weight: 500; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; }',

      '.vt-val-box { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 30px; padding: 4px 9px; border-radius: 6px; background: var(--bg-card); border: 1px solid var(--border-default); }',
      '.vt-val-text { font-family: var(--font-mono); font-size: 12px; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; flex: 1; }',
      '.vt-val-text.is-masked { color: var(--text-muted); letter-spacing: 0.08em; }',
      '.vt-val-text.is-revealed { white-space: pre-wrap; word-break: break-all; }',
      '.vt-val-btns { display: inline-flex; align-items: center; gap: 2px; flex-shrink: 0; }',
      '.vt-mini-icon-btn { width: 24px; height: 24px; border-radius: 5px; display: inline-flex; align-items: center; justify-content: center; color: var(--text-muted); transition: background 120ms ease, color 120ms ease; }',
      '.vt-mini-icon-btn:hover { background: var(--bg-elevated); color: var(--text-primary); }',

      '.vt-ref-chip { display: inline-flex; align-items: center; justify-content: space-between; gap: 8px; max-width: 100%; min-height: 30px; padding: 4px 10px; border-radius: 6px; background: var(--bg-card); border: 1px solid var(--border-default); font-family: var(--font-mono); font-size: 11.5px; color: var(--accent); text-align: left; transition: border-color 130ms ease, background 130ms ease; }',
      '.vt-ref-chip:hover { border-color: var(--accent-border); background: var(--accent-soft); }',
      '.vt-ref-chip-code { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }',

      '.vt-dep-pills { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-height: 30px; }',
      '.vt-dep-pill { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; padding: 4px 9px; border-radius: 6px; background: var(--bg-card); border: 1px solid var(--border-default); font-family: var(--font-mono); font-size: 11.5px; color: var(--text-primary); transition: border-color 130ms ease, background 130ms ease; }',
      '.vt-dep-pill:hover { border-color: var(--accent-border); background: var(--bg-elevated); }',
      '.vt-dep-pill-sub { color: var(--text-muted); font-size: 11px; }',
      '.vt-dep-pill.is-webhook { border-color: var(--amber-border); background: var(--amber-soft); color: var(--amber); }',
      '.vt-dep-pill.is-webhook:hover { filter: brightness(1.06); }',
      '.vt-dep-pill.is-ai { border-color: var(--violet-border); background: var(--violet-soft); color: var(--violet); }',
      '.vt-dep-pill.is-ai:hover { filter: brightness(1.06); }',
      'html[data-theme="light"] .vt-alert-chip:hover, html[data-theme="light"] .vt-dep-pill.is-webhook:hover, html[data-theme="light"] .vt-dep-pill.is-ai:hover { filter: brightness(0.96); }',
      '.vt-dep-none { font-size: 12px; color: var(--text-muted); line-height: 30px; }',

      /* Dependency View */
      '.vt-dep-summary { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 14px 18px; border-radius: 10px; background: var(--bg-card); border: 1px solid var(--border-default); }',
      '.vt-dep-summary-left { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; font-size: 12.5px; color: var(--text-secondary); }',
      '.vt-dep-summary-right { display: inline-flex; align-items: center; gap: 10px; flex-wrap: wrap; }',
      '.vt-unresolved-panel { padding: 18px 22px; border-radius: 12px; background: var(--rose-soft); border: 1px solid var(--rose-border); display: flex; flex-direction: column; gap: 12px; }',
      '.vt-unresolved-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.vt-unresolved-title { font-family: var(--font-display); font-size: 14px; font-weight: 600; color: var(--rose); display: inline-flex; align-items: center; gap: 8px; }',
      '.vt-unresolved-items { display: flex; flex-direction: column; gap: 8px; }',
      '.vt-unresolved-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 10px 14px; border-radius: 8px; background: var(--bg-card); border: 1px solid var(--rose-border); }',

      '.vt-dep-groups { display: flex; flex-direction: column; gap: 16px; }',
      '.vt-dep-group { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 20px 24px; display: flex; flex-direction: column; gap: 14px; }',
      '.vt-dep-group-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding-bottom: 12px; border-bottom: 1px solid var(--border-subtle); }',
      '.vt-dep-group-title { display: flex; align-items: center; gap: 9px; font-family: var(--font-display); font-size: 14.5px; font-weight: 600; color: var(--text-primary); }',
      '.vt-dep-group-meta { font-family: var(--font-mono); font-size: 11.5px; color: var(--text-muted); }',

      '.vt-dep-svc-list { display: flex; flex-direction: column; gap: 10px; }',
      '.vt-dep-svc-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; padding: 13px 16px; border-radius: 9px; background: var(--bg-inset); border: 1px solid var(--border-subtle); }',
      '.vt-dep-svc-row.has-missing { border-color: var(--rose-border); }',
      '.vt-dep-svc-info { display: flex; flex-direction: column; gap: 4px; min-width: 210px; }',
      '.vt-dep-svc-name { display: flex; align-items: center; gap: 8px; font-family: var(--font-mono); font-size: 13px; font-weight: 600; color: var(--text-primary); }',
      '.vt-dep-svc-sub { font-size: 11.5px; color: var(--text-muted); }',
      '.vt-dep-refs-wrap { display: flex; flex-direction: column; gap: 8px; flex: 1; min-width: 280px; }',
      '.vt-dep-ref-line { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 7px 11px; border-radius: 7px; background: var(--bg-card); border: 1px solid var(--border-default); font-family: var(--font-mono); font-size: 12px; }',
      '.vt-dep-ref-line.is-missing { background: var(--rose-soft); border-color: var(--rose-border); }',
      '.vt-dep-ref-line.is-plaintext { border-style: dashed; border-color: var(--amber-border); }',
      '.vt-dep-ref-pair { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; min-width: 0; }',
      '.vt-dep-env-key { color: var(--text-secondary); }',
      '.vt-dep-arrow { color: var(--text-muted); font-size: 11px; }',
      '.vt-dep-vault-token { color: var(--accent); font-weight: 600; }',
      '.vt-dep-ref-line.is-missing .vt-dep-vault-token { color: var(--rose); }',

      /* Empty State */
      '.vt-empty { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 52px 24px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 12px; }',
      '.vt-empty-icon { width: 48px; height: 48px; border-radius: 12px; background: var(--accent-soft); border: 1px solid var(--accent-border); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; }',
      '.vt-empty-title { font-family: var(--font-display); font-size: 16px; font-weight: 600; color: var(--text-primary); }',
      '.vt-empty-desc { font-size: 13px; color: var(--text-secondary); max-width: 500px; line-height: 1.6; }',
      '.vt-empty-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: center; margin-top: 6px; }',

      /* Modals: Add/Edit & 1-Click Key Rotation */
      '.vt-modal-form { display: flex; flex-direction: column; gap: 16px; }',
      '.vt-form-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }',
      '@media (max-width: 600px) { .vt-form-grid-2 { grid-template-columns: 1fr; } }',
      '.vt-input-row { display: flex; align-items: center; gap: 8px; }',
      '.vt-input-row .wb-input { flex: 1; }',
      '.vt-preset-chips { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 2px; }',
      '.vt-preset-chip { height: 26px; padding: 0 9px; border-radius: 6px; font-size: 11.5px; color: var(--text-secondary); background: var(--bg-inset); border: 1px solid var(--border-default); transition: all 130ms ease; }',
      '.vt-preset-chip:hover { border-color: var(--accent-border); color: var(--accent); background: var(--accent-soft); }',
      '.vt-modal-footer { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding-top: 12px; border-top: 1px solid var(--border-subtle); margin-top: 4px; }',

      '.vt-rot-banner { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 12px 14px; border-radius: 9px; background: var(--bg-inset); border: 1px solid var(--border-default); }',
      '.vt-rot-old { font-family: var(--font-mono); font-size: 12px; color: var(--text-secondary); display: inline-flex; align-items: center; gap: 8px; }',
      '.vt-rot-checklist-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 8px; }',
      '.vt-rot-list { display: flex; flex-direction: column; gap: 8px; max-height: 230px; overflow-y: auto; }',
      '.vt-rot-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 12px; border-radius: 8px; background: var(--bg-inset); border: 1px solid var(--border-default); transition: border-color 140ms ease; }',
      '.vt-rot-row.is-running { border-color: var(--accent-border); background: var(--accent-soft); }',
      '.vt-rot-row.is-done { border-color: var(--emerald-border); }',
      '.vt-rot-row.is-error { border-color: var(--rose-border); }',
      '.vt-rot-row-left { display: flex; align-items: flex-start; gap: 10px; min-width: 0; flex: 1; }',
      '.vt-rot-row-left input[type="checkbox"] { margin-top: 3px; width: 15px; height: 15px; accent-color: var(--accent); cursor: pointer; flex-shrink: 0; }',
      '.vt-rot-mcp-title { font-family: var(--font-mono); font-size: 12.5px; font-weight: 600; color: var(--text-primary); display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
      '.vt-rot-mcp-sub { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); margin-top: 2px; word-break: break-all; }',
      '.vt-rot-status { flex-shrink: 0; font-family: var(--font-mono); font-size: 11.5px; display: inline-flex; align-items: center; gap: 5px; }',
      '.vt-rot-status.is-idle { color: var(--text-muted); }',
      '.vt-rot-status.is-running { color: var(--accent); }',
      '.vt-rot-status.is-done { color: var(--emerald); }',
      '.vt-rot-status.is-error { color: var(--rose); max-width: 210px; white-space: normal; text-align: right; }',
      '.vt-rot-summary { padding: 11px 14px; border-radius: 8px; font-size: 12.5px; display: flex; align-items: center; gap: 9px; }',
      '.vt-rot-summary.is-ok { background: var(--emerald-soft); border: 1px solid var(--emerald-border); color: var(--emerald); }',
      '.vt-rot-summary.is-warn { background: var(--amber-soft); border: 1px solid var(--amber-border); color: var(--amber); }',
      '.vt-spin { animation: vtSpin 1s linear infinite; }',
      '@keyframes vtSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }',

      /* Scoped Client API Tokens View & Modals */
      '.vt-tok-callout { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; padding: 16px 20px; border-radius: 10px; background: var(--bg-card); border: 1px solid var(--emerald-border); border-left: 3px solid var(--emerald); }',
      'html[data-theme="light"] .vt-tok-callout, html[data-theme="light"] .vt-tok-table-card { box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }',
      '.vt-tok-callout-icon { width: 32px; height: 32px; border-radius: 8px; background: var(--emerald-soft); border: 1px solid var(--emerald-border); color: var(--emerald); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; margin-top: 1px; }',
      '.vt-tok-table-card { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; overflow: hidden; }',
      '.vt-tok-table-head { padding: 14px 20px; border-bottom: 1px solid var(--border-subtle); display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.vt-tok-prefix { font-family: var(--font-mono); font-size: 12px; padding: 3px 8px; border-radius: 6px; background: var(--bg-inset); border: 1px solid var(--border-default); color: var(--accent); display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }',
      '.vt-tok-badges { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }',
      '.vt-tok-row-disabled td { opacity: 0.62; }',
      '.vt-tok-row-disabled td:last-child, .vt-tok-row-disabled td:nth-last-child(2) { opacity: 1; }',
      '.vt-scope-checks { display: flex; flex-direction: column; gap: 8px; }',
      '.vt-scope-check-item { display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px; border-radius: 8px; background: var(--bg-inset); border: 1px solid var(--border-default); cursor: pointer; transition: border-color 130ms ease, background 130ms ease; }',
      '.vt-scope-check-item:hover { border-color: var(--border-strong); }',
      '.vt-scope-check-item.is-checked { border-color: var(--accent-border); background: var(--accent-soft); }',
      '.vt-scope-check-item input[type="checkbox"] { margin-top: 2px; width: 15px; height: 15px; accent-color: var(--accent); cursor: pointer; flex-shrink: 0; }',
      '.vt-mcp-scope-mode { display: inline-flex; align-items: center; gap: 4px; padding: 3px; border-radius: 8px; background: var(--bg-inset); border: 1px solid var(--border-default); }',
      '.vt-mcp-scope-btn { height: 28px; padding: 0 12px; border-radius: 6px; font-size: 12px; font-weight: 500; color: var(--text-secondary); transition: background 130ms ease, color 130ms ease; }',
      '.vt-mcp-scope-btn.is-active { background: var(--bg-card); color: var(--accent); border: 1px solid var(--accent-border); }',
      '.vt-mcp-slug-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; max-height: 176px; overflow-y: auto; padding: 10px; border-radius: 8px; background: var(--bg-inset); border: 1px solid var(--border-default); margin-top: 8px; }',
      '@media (max-width: 560px) { .vt-mcp-slug-grid { grid-template-columns: 1fr; } }',
      '.vt-mcp-slug-opt { display: flex; align-items: center; gap: 8px; padding: 7px 9px; border-radius: 6px; background: var(--bg-card); border: 1px solid var(--border-subtle); font-size: 12px; cursor: pointer; min-width: 0; }',
      '.vt-mcp-slug-opt:hover { border-color: var(--accent-border); }',
      '.vt-mcp-slug-opt input[type="checkbox"] { accent-color: var(--accent); flex-shrink: 0; }',
      '.vt-exp-pills { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.vt-exp-pill { height: 32px; padding: 0 13px; border-radius: 7px; font-size: 12.5px; font-weight: 500; color: var(--text-secondary); background: var(--bg-inset); border: 1px solid var(--border-default); transition: all 130ms ease; }',
      '.vt-exp-pill:hover { border-color: var(--border-strong); color: var(--text-primary); }',
      '.vt-exp-pill.is-active { background: var(--accent-soft); border-color: var(--accent-border); color: var(--accent); }',
      '.vt-reveal-warn { display: flex; align-items: flex-start; gap: 10px; padding: 12px 14px; border-radius: 9px; background: var(--amber-soft); border: 1px solid var(--amber-border); color: var(--amber); font-size: 12.5px; line-height: 1.55; }',
      '.vt-raw-token-box { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 14px; border-radius: 9px; background: var(--bg-inset); border: 1px solid var(--emerald-border); }',
      '.vt-raw-token-val { font-family: var(--font-mono); font-size: 13px; font-weight: 600; color: var(--emerald); word-break: break-all; flex: 1; min-width: 0; user-select: all; }',
      '.vt-snippet-card { border-radius: 9px; border: 1px solid var(--border-default); background: var(--bg-inset); overflow: hidden; }',
      '.vt-snippet-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 14px; background: var(--bg-chrome); border-bottom: 1px solid var(--border-subtle); font-size: 12px; color: var(--text-secondary); }',
      '.vt-snippet-pre { margin: 0; padding: 12px 14px; font-family: var(--font-mono); font-size: 12px; line-height: 1.6; color: var(--text-primary); overflow-x: auto; white-space: pre; }'
    ].join('\n');
    document.head.appendChild(style);
  }

  /* ---------------- Page Controller & Registration ---------------- */

  var activeApi = null;

  global.MCPRelay.registerPage({
    id: 'vault',
    group: 'extensions',
    title: '密钥保险库',
    enTitle: 'Secret Vault & Rotation',
    description: '集中纳管 API 密钥、数据库凭证与 Webhook 密钥，追踪跨节点引用并一键热轮换',
    icon: 'shield_lock',
    order: 35,
    shortcut: '6',

    badge: function (state) {
      var list = state && Array.isArray(state.vaultSecrets) ? state.vaultSecrets : [];
      var expired = 0;
      var expiring = 0;
      for (var i = 0; i < list.length; i++) {
        var meta = getExpiryMeta(list[i].expiresAt);
        if (meta.status === 'expired') expired++;
        else if (meta.status === 'expiring') expiring++;
      }
      if (expired > 0) {
        return { text: expired + ' 过期', tone: 'rose' };
      }
      if (expiring > 0) {
        return { text: expiring + ' 临期', tone: 'amber' };
      }
      return { text: String(list.length), tone: list.length > 0 ? 'cyan' : 'neutral' };
    },

    headerActions: function () {
      return [
        {
          id: 'vault-toggle-deps',
          label: '依赖检查',
          icon: 'account_tree',
          variant: 'ghost',
          onClick: function () {
            if (activeApi) activeApi.toggleDepsView();
          }
        },
        {
          id: 'vault-issue-scoped-token',
          label: '签发客户端令牌',
          icon: 'vpn_key',
          variant: 'ghost',
          onClick: function () {
            if (activeApi) activeApi.openCreateScopedTokenModal();
          }
        },
        {
          id: 'vault-add-secret',
          label: '新增密钥',
          icon: 'add',
          variant: 'primary',
          onClick: function () {
            if (activeApi) activeApi.openSecretModal(null);
          }
        }
      ];
    },

    mount: function (container, ctx) {
      injectStyles();

      var isUnmounted = false;
      var routeParams = (ctx && ctx.routeParams) || {};
      var initialTab = routeParams.tab === 'deps'
        ? 'deps'
        : ((routeParams.tab === 'tokens' || routeParams.tab === 'scoped-tokens') ? 'tokens' : 'secrets');
      var fallbackScopedTokens = [];
      var uiState = {
        activeView: initialTab, // 'secrets' | 'deps' | 'tokens'
        search: '',
        category: 'all',
        filterMode: 'all', // 'all' | 'expiring' | 'referenced' | 'unused'
        depsOnlyVaultOrIssue: false,
        revealedIds: {},
        calloutDismissed: false,
        scopedTokens: [],
        tokensLoading: false,
        tokensLoadedOnce: false,
        tokensError: null,
        tokenSearch: '',
        tokenServerId: '',
        busyTokenIds: {}
      };

      function getState() {
        return ctx.store.getState();
      }

      function resolveTargetServer(stateOpt) {
        var st = stateOpt || getState();
        var servers = Array.isArray(st.servers) ? st.servers : [];
        if (uiState.tokenServerId) {
          var picked = servers.find(function (s) { return s.id === uiState.tokenServerId; });
          if (picked) return picked;
        }
        var active = (ctx.store && typeof ctx.store.getActiveServer === 'function')
          ? ctx.store.getActiveServer()
          : null;
        if (active) return active;
        var byId = servers.find(function (s) { return s.id === st.activeServerId; });
        if (byId) return byId;
        var selfSrv = servers.find(function (s) { return s.isSelfHost || s.id === 'srv-self-host'; });
        return selfSrv || servers[0] || null;
      }

      function normalizeScopedTokenItem(raw) {
        var t = raw && typeof raw === 'object' ? raw : {};
        var scopes = [];
        if (Array.isArray(t.scopes)) {
          scopes = t.scopes.map(function (s) { return String(s || '').trim(); }).filter(Boolean);
        } else if (typeof t.scopes === 'string' && t.scopes.trim()) {
          scopes = t.scopes.split(/[\s,]+/).map(function (s) { return s.trim(); }).filter(Boolean);
        }
        if (!scopes.length) scopes = ['mcp:call'];

        var allowed = t.allowedMcps !== undefined
          ? t.allowedMcps
          : (t.mcpScopes !== undefined ? t.mcpScopes : (t.mcps !== undefined ? t.mcps : ['*']));
        var allowedArr = [];
        if (allowed === '*' || !allowed) {
          allowedArr = ['*'];
        } else if (Array.isArray(allowed)) {
          allowedArr = allowed.map(function (x) { return String(x || '').trim(); }).filter(Boolean);
          if (!allowedArr.length || allowedArr.indexOf('*') >= 0) allowedArr = ['*'];
        } else if (typeof allowed === 'string') {
          allowedArr = allowed.split(/[\s,]+/).map(function (x) { return x.trim(); }).filter(Boolean);
          if (!allowedArr.length || allowedArr.indexOf('*') >= 0) allowedArr = ['*'];
        } else {
          allowedArr = ['*'];
        }

        var rawTokStr = typeof t.rawToken === 'string' ? t.rawToken : (typeof t.token === 'string' ? t.token : '');
        var prefix = t.prefix || t.tokenPrefix || t.maskedToken || '';
        if (!prefix) {
          prefix = rawTokStr
            ? (rawTokStr.slice(0, 16) + '...')
            : 'anx_client_••••';
        } else if (prefix.length > 22 && prefix.indexOf('...') === -1) {
          prefix = prefix.slice(0, 18) + '...';
        }

        var enabled = true;
        if (t.enabled !== undefined) enabled = Boolean(t.enabled);
        else if (t.disabled !== undefined) enabled = !t.disabled;
        else if (typeof t.status === 'string') enabled = (t.status !== 'disabled' && t.status !== 'revoked');

        return {
          id: String(t.id || t.tokenId || ('sct-' + Math.random().toString(36).slice(2, 9))),
          name: String(t.name || t.clientName || t.deviceName || t.label || '未命名客户端'),
          prefix: String(prefix),
          scopes: scopes,
          allowedMcps: allowedArr,
          callCount: Number(t.callCount !== undefined ? t.callCount : (t.usageCount !== undefined ? t.usageCount : (t.calls || 0))) || 0,
          lastUsedAt: t.lastUsedAt || t.lastCallAt || null,
          lastIp: String(t.lastIp || t.lastClientIp || ''),
          createdAt: t.createdAt || null,
          expiresAt: t.expiresAt || null,
          enabled: enabled
        };
      }

      function extractTokensArrayFromResponse(res) {
        if (Array.isArray(res)) return res;
        if (!res || typeof res !== 'object') return [];
        if (Array.isArray(res.tokens)) return res.tokens;
        if (Array.isArray(res.scopedTokens)) return res.scopedTokens;
        if (Array.isArray(res.items)) return res.items;
        if (res.data && Array.isArray(res.data.tokens)) return res.data.tokens;
        return [];
      }

      function loadScopedTokens(silent) {
        var srv = resolveTargetServer();
        if (srv) uiState.tokenServerId = srv.id;
        uiState.tokensLoading = true;
        if (!silent) uiState.tokensError = null;
        if (!silent && uiState.activeView === 'tokens') renderAll();

        var fetchPromise;
        if (ctx.adapter && typeof ctx.adapter.listScopedTokens === 'function') {
          fetchPromise = Promise.resolve().then(function () {
            return ctx.adapter.listScopedTokens(srv);
          });
        } else {
          fetchPromise = Promise.resolve({ ok: true, tokens: fallbackScopedTokens.slice() });
        }

        return fetchPromise.then(function (res) {
          if (isUnmounted) return;
          uiState.tokensLoading = false;
          uiState.tokensLoadedOnce = true;
          uiState.tokensError = null;
          var list = extractTokensArrayFromResponse(res).map(normalizeScopedTokenItem);
          uiState.scopedTokens = list;
          renderAll();
        }).catch(function (err) {
          if (isUnmounted) return;
          uiState.tokensLoading = false;
          uiState.tokensLoadedOnce = true;
          uiState.tokensError = (err && err.message) ? err.message : '读取客户端受限令牌列表失败';
          if (!silent) {
            ctx.ui.toast(uiState.tokensError, 'error', 3400);
          }
          renderAll();
        });
      }

      /* ---------------- Render: Top Bar & 4-Metric Strip ---------------- */

      function renderWorkspaceBar(state, depGraph) {
        var secretsCount = (state.vaultSecrets || []).length;
        var unresolvedCount = depGraph.unresolvedList.length;
        var tokensCount = uiState.scopedTokens.length;

        return (
          '<div class="vt-workspace-bar">' +
            '<div class="vt-seg-tabs" role="tablist">' +
              '<button type="button" class="vt-seg-tab' + (uiState.activeView === 'secrets' ? ' is-active' : '') + '" data-vt-view="secrets" role="tab" aria-selected="' + (uiState.activeView === 'secrets' ? 'true' : 'false') + '">' +
                '<span class="material-symbols-outlined" style="font-size:16px">shield_lock</span>' +
                '<span>密钥清单</span>' +
                '<span class="vt-seg-count">' + secretsCount + '</span>' +
              '</button>' +
              '<button type="button" class="vt-seg-tab' + (uiState.activeView === 'deps' ? ' is-active' : '') + '" data-vt-view="deps" role="tab" aria-selected="' + (uiState.activeView === 'deps' ? 'true' : 'false') + '">' +
                '<span class="material-symbols-outlined" style="font-size:16px">account_tree</span>' +
                '<span>引用依赖拓扑</span>' +
                (unresolvedCount > 0
                  ? '<span class="vt-seg-count is-rose">' + unresolvedCount + ' 缺失</span>'
                  : '<span class="vt-seg-count">' + depGraph.totalRefCount + '</span>') +
              '</button>' +
              '<button type="button" class="vt-seg-tab' + (uiState.activeView === 'tokens' ? ' is-active' : '') + '" data-vt-view="tokens" role="tab" aria-selected="' + (uiState.activeView === 'tokens' ? 'true' : 'false') + '">' +
                '<span class="material-symbols-outlined" style="font-size:16px">vpn_key</span>' +
                '<span>客户端受限令牌</span>' +
                '<span class="vt-seg-count">' + tokensCount + '</span>' +
              '</button>' +
            '</div>' +
            '<div class="vt-bar-meta">' +
              (unresolvedCount > 0
                ? '<button type="button" class="vt-alert-chip" data-vt-view="deps">' +
                    '<span class="material-symbols-outlined" style="font-size:15px">error</span>' +
                    '<span>检测到 ' + unresolvedCount + ' 处未解析引用</span>' +
                  '</button>'
                : '<span style="display:inline-flex;align-items:center;gap:6px;color:var(--text-muted);font-size:12px">' +
                    '<span class="wb-dot wb-dot-emerald"></span>' +
                    '<span>全量引用解析健康 · 已扫描 ' + depGraph.mcpNodes.length + ' 个 MCP、' + depGraph.webhookNodes.length + ' 个 Webhook 与 ' + depGraph.aiProviderNodes.length + ' 个 AI 渠道</span>' +
                  '</span>') +
            '</div>' +
          '</div>'
        );
      }

      function renderMetricStrip(state, depGraph) {
        var secrets = state.vaultSecrets || [];
        var catSet = {};
        var expiredCount = 0;
        var expiringCount = 0;
        secrets.forEach(function (sec) {
          catSet[sec.category || 'other'] = 1;
          var em = getExpiryMeta(sec.expiresAt);
          if (em.status === 'expired') expiredCount++;
          else if (em.status === 'expiring') expiringCount++;
        });
        var needRotateCount = expiredCount + expiringCount;
        var needRotateTone = expiredCount > 0 ? ' is-rose' : (expiringCount > 0 ? ' is-amber' : '');
        var needRotateSub = needRotateCount === 0
          ? '全部密钥均处于安全有效期内'
          : ((expiredCount > 0 ? (expiredCount + ' 项已过期') : '') +
             (expiredCount > 0 && expiringCount > 0 ? ' · ' : '') +
             (expiringCount > 0 ? (expiringCount + ' 项 30 天内到期') : ''));

        var persistMeta = getServerPersistSummary(ctx.store, state);
        var persistValCls = persistMeta.tone === 'emerald'
          ? ' is-emerald'
          : (persistMeta.tone === 'amber' ? ' is-amber' : (persistMeta.tone === 'rose' ? ' is-rose' : ' is-muted'));

        var refSub = depGraph.totalMcpRefCount + ' 处 MCP · ' + depGraph.totalWebhookRefCount + ' 处告警 · ' + depGraph.totalAiProviderRefCount + ' 处 AI 渠道';
        if (depGraph.unresolvedList.length > 0) {
          refSub += ' · 含 ' + depGraph.unresolvedList.length + ' 项未解析';
        }

        return (
          '<div class="vt-metric-strip">' +
            '<div class="vt-metric-item">' +
              '<div class="vt-metric-label"><span>纳管密钥总数</span></div>' +
              '<div class="vt-metric-val">' + secrets.length + '</div>' +
              '<div class="vt-metric-sub">覆盖 ' + Object.keys(catSet).length + ' 个凭证分类</div>' +
            '</div>' +
            '<div class="vt-metric-item">' +
              '<div class="vt-metric-label"><span>活跃引用次数</span></div>' +
              '<div class="vt-metric-val' + (depGraph.totalRefCount > 0 ? ' is-accent' : '') + '">' + depGraph.totalRefCount + '</div>' +
              '<div class="vt-metric-sub">' + esc(refSub) + '</div>' +
            '</div>' +
            '<div class="vt-metric-item">' +
              '<div class="vt-metric-label"><span>即将过期 / 需轮换</span></div>' +
              '<div class="vt-metric-val' + needRotateTone + '">' + needRotateCount + '</div>' +
              '<div class="vt-metric-sub">' + esc(needRotateSub) + '</div>' +
            '</div>' +
            '<div class="vt-metric-item is-clickable" data-action="goto-cloud-settings" role="button" tabindex="0" title="点击前往服务端持久化与访问安全设置">' +
              '<div class="vt-metric-label">' +
                '<span>持久化存储状态</span>' +
                '<span class="material-symbols-outlined" style="font-size:14px;color:var(--text-muted)">chevron_right</span>' +
              '</div>' +
              '<div class="vt-metric-val' + persistValCls + '">' + esc(persistMeta.value) + '</div>' +
              '<div class="vt-metric-sub">' + esc(persistMeta.sub) + '</div>' +
            '</div>' +
          '</div>'
        );
      }

      function renderInfoBanner() {
        if (uiState.calloutDismissed) return '';
        return (
          '<div class="vt-callout">' +
            '<div class="vt-callout-main">' +
              '<div class="vt-callout-icon"><span class="material-symbols-outlined" style="font-size:17px">verified_user</span></div>' +
              '<div>' +
                '<div class="vt-callout-title">占位引用语法 <code class="vt-code-inline">${VAULT.KEY}</code> 自动解析与零明文落盘</div>' +
                '<div class="vt-callout-desc">' +
                  '在 MCP 环境变量或告警 Webhook 配置中填入 <code class="vt-code-inline">${VAULT.GITHUB_TOKEN}</code> 等占位引用。部署 MCP 或执行「一键轮换」时，工作台会在派发至远端 Agent 前自动解析并注入最新真实密钥，而 MCP 本地配置清单与导出 JSON 始终仅保留安全占位符。' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<button type="button" class="vt-mini-icon-btn" data-action="dismiss-callout" title="隐藏说明">' +
              '<span class="material-symbols-outlined" style="font-size:15px">close</span>' +
            '</button>' +
          '</div>'
        );
      }

      /* ---------------- Render: View 1 — Secrets List ---------------- */

      function renderSecretsListBody(state, depGraph) {
        var secrets = state.vaultSecrets || [];
        var q = uiState.search.trim().toLowerCase();
        var filtered = secrets.filter(function (sec) {
          if (uiState.category !== 'all' && (sec.category || 'other') !== uiState.category) {
            return false;
          }
          if (q) {
            var catLabel = getCategoryMeta(sec.category).label;
            var hay = [sec.key, sec.label, sec.note, sec.category, catLabel].join(' ').toLowerCase();
            if (hay.indexOf(q) === -1) return false;
          }
          if (uiState.filterMode !== 'all') {
            var em = getExpiryMeta(sec.expiresAt);
            var bucket = depGraph.byKey[sec.key];
            var refCount = bucket ? bucket.totalCount : 0;
            if (uiState.filterMode === 'expiring' && em.status !== 'expired' && em.status !== 'expiring') return false;
            if (uiState.filterMode === 'referenced' && refCount === 0) return false;
            if (uiState.filterMode === 'unused' && refCount > 0) return false;
          }
          return true;
        });

        if (secrets.length === 0) {
          return (
            '<div class="vt-empty">' +
              '<div class="vt-empty-icon"><span class="material-symbols-outlined" style="font-size:24px">shield_lock</span></div>' +
              '<div class="vt-empty-title">密钥保险库尚无纳管凭证</div>' +
              '<div class="vt-empty-desc">将 GitHub Token、数据库只读串、SSH 令牌与 Webhook 签名密钥统一录入保险库，在 MCP 环境变量中使用 <code class="vt-code-inline">${VAULT.KEY}</code> 即可实现跨节点依赖追踪与一键热轮换。</div>' +
              '<div class="vt-empty-actions">' +
                '<button type="button" class="wb-btn wb-btn-primary" data-action="add-secret">' +
                  '<span class="material-symbols-outlined" style="font-size:16px">add</span>' +
                  '<span>新增首个密钥</span>' +
                '</button>' +
                '<button type="button" class="wb-btn wb-btn-ghost" data-action="load-sample-secrets">' +
                  '<span class="material-symbols-outlined" style="font-size:16px">science</span>' +
                  '<span>载入 3 项示例密钥</span>' +
                '</button>' +
              '</div>' +
            '</div>'
          );
        }
        if (filtered.length === 0) {
          return (
            '<div class="vt-empty" style="padding:38px 20px">' +
              '<div class="vt-empty-title">没有匹配的密钥记录</div>' +
              '<div class="vt-empty-desc">尝试更改搜索关键词或重置分类与状态筛选。</div>' +
              '<div class="vt-empty-actions">' +
                '<button type="button" class="wb-btn" data-action="reset-filters">重置筛选条件</button>' +
              '</div>' +
            '</div>'
          );
        }
        return '<div class="vt-secret-list">' + filtered.map(function (sec) {
          return renderSecretCard(sec, depGraph);
        }).join('') + '</div>';
      }

      function refreshSecretsListSlot() {
        if (isUnmounted) return;
        var slot = container.querySelector('[data-vt-secrets-list-slot]');
        if (!slot) return;
        var st = getState();
        var dg = analyzeDependencies(st);
        slot.innerHTML = renderSecretsListBody(st, dg);
      }

      function renderSecretsView(state, depGraph) {
        var secrets = state.vaultSecrets || [];

        // Count per category
        var catCounts = { all: secrets.length };
        secrets.forEach(function (sec) {
          var c = sec.category || 'other';
          catCounts[c] = (catCounts[c] || 0) + 1;
        });

        var toolbarHtml =
          '<div class="vt-toolbar">' +
            '<div class="vt-toolbar-left">' +
              '<div class="vt-search-wrap">' +
                '<span class="material-symbols-outlined">search</span>' +
                '<input type="text" class="wb-input" data-vt-search placeholder="搜索 Key、名称或用途备注..." value="' + esc(uiState.search) + '" />' +
              '</div>' +
              '<div class="vt-cat-pills" role="group" aria-label="密钥分类筛选">' +
                CATEGORIES.map(function (c) {
                  var cnt = catCounts[c.id] || 0;
                  var isActive = uiState.category === c.id;
                  return (
                    '<button type="button" class="vt-cat-pill' + (isActive ? ' is-active' : '') + '" data-vt-cat="' + esc(c.id) + '">' +
                      '<span>' + esc(c.label) + '</span>' +
                      (cnt > 0 || c.id === 'all' ? '<span class="vt-cat-pill-num">' + cnt + '</span>' : '') +
                    '</button>'
                  );
                }).join('') +
              '</div>' +
            '</div>' +
            '<div class="vt-toolbar-right">' +
              '<select class="wb-select" data-vt-filter-mode aria-label="状态筛选">' +
                '<option value="all"' + (uiState.filterMode === 'all' ? ' selected' : '') + '>全部状态</option>' +
                '<option value="expiring"' + (uiState.filterMode === 'expiring' ? ' selected' : '') + '>即将过期 / 已过期</option>' +
                '<option value="referenced"' + (uiState.filterMode === 'referenced' ? ' selected' : '') + '>已被引用</option>' +
                '<option value="unused"' + (uiState.filterMode === 'unused' ? ' selected' : '') + '>暂未引用</option>' +
              '</select>' +
              '<button type="button" class="wb-btn wb-btn-primary" data-action="add-secret">' +
                '<span class="material-symbols-outlined" style="font-size:16px">add</span>' +
                '<span>新增密钥</span>' +
              '</button>' +
            '</div>' +
          '</div>';

        return toolbarHtml + '<div data-vt-secrets-list-slot>' + renderSecretsListBody(state, depGraph) + '</div>';
      }

      function renderSecretCard(sec, depGraph) {
        var catMeta = getCategoryMeta(sec.category);
        var expMeta = getExpiryMeta(sec.expiresAt);
        var revealed = Boolean(uiState.revealedIds[sec.id]);
        var refToken = '${VAULT.' + sec.key + '}';
        var bucket = depGraph.byKey[sec.key] || { mcpRefs: [], webhookRefs: [], aiProviderRefs: [], totalCount: 0 };
        var isUrgentRotate = expMeta.status === 'expired' || expMeta.status === 'expiring';

        var cardCls = 'vt-secret-card';
        if (expMeta.status === 'expired') cardCls += ' is-expired';
        else if (expMeta.status === 'expiring') cardCls += ' is-expiring';

        var rotatedLabel = ctx.ui.formatRelativeTime(sec.rotatedAt || sec.createdAt);

        var depPillsHtml = '';
        bucket.mcpRefs.forEach(function (mr) {
          var srvName = mr.server ? mr.server.name : '未关联节点';
          var tone = mcpStatusTone(mr.mcp.status);
          var envTip = '环境变量: ' + mr.envKeys.join(', ') + ' (点击跳转 MCP 节点)';
          depPillsHtml +=
            '<button type="button" class="vt-dep-pill" data-goto-mcp="' + esc(mr.mcp.id) + '" data-srv-id="' + esc(mr.mcp.serverId || '') + '" title="' + esc(envTip) + '">' +
              '<span class="wb-dot wb-dot-' + tone + '"></span>' +
              '<span>' + esc(mr.mcp.name) + '</span>' +
              '<span class="vt-dep-pill-sub">@ ' + esc(srvName) + '</span>' +
            '</button>';
        });
        bucket.webhookRefs.forEach(function (wr) {
          var fieldTip = '告警 Webhook 字段: ' + wr.fields.join(', ') + ' (点击跳转审计与告警)';
          depPillsHtml +=
            '<button type="button" class="vt-dep-pill is-webhook" data-goto-webhook="' + esc(wr.webhook.id) + '" title="' + esc(fieldTip) + '">' +
              '<span class="material-symbols-outlined" style="font-size:13px">webhook</span>' +
              '<span>' + esc(wr.webhook.name) + '</span>' +
              '<span style="opacity:0.75;font-size:10.5px">· ' + esc(wr.fields.join('/')) + '</span>' +
            '</button>';
        });
        (bucket.aiProviderRefs || []).forEach(function (ar) {
          var aiTip = 'AI 诊断模型渠道: ' + (ar.provider.name || ar.provider.id) + ' (点击跳转 AI 模型与 API Key 配置)';
          depPillsHtml +=
            '<button type="button" class="vt-dep-pill is-ai" data-goto-ai-provider="' + esc(ar.provider.id || '') + '" title="' + esc(aiTip) + '">' +
              '<span class="material-symbols-outlined" style="font-size:13px">psychology</span>' +
              '<span>' + esc(ar.provider.name || 'AI 渠道') + '</span>' +
              (ar.provider.model ? '<span style="opacity:0.78;font-size:10.5px">· ' + esc(ar.provider.model) + '</span>' : '') +
            '</button>';
        });
        if (!depPillsHtml) {
          depPillsHtml = '<span class="vt-dep-none">暂无活跃引用</span>';
        }

        var expBadgeTitle = expMeta.dateStr ? ('到期日期：' + expMeta.dateStr) : '未设置过期时间';

        return (
          '<article class="' + cardCls + '" data-secret-id="' + esc(sec.id) + '">' +
            '<div class="vt-secret-head">' +
              '<div class="vt-secret-id">' +
                '<div class="vt-cat-avatar is-' + esc(catMeta.tone) + '">' +
                  '<span class="material-symbols-outlined" style="font-size:17px">' + esc(catMeta.icon) + '</span>' +
                '</div>' +
                '<div class="vt-secret-title-block">' +
                  '<div class="vt-secret-title-row">' +
                    '<span class="vt-secret-key">' + esc(sec.key) + '</span>' +
                    (sec.label && sec.label !== sec.key ? '<span class="vt-secret-label">' + esc(sec.label) + '</span>' : '') +
                    '<span class="wb-badge wb-badge-' + esc(catMeta.tone) + '">' + esc(catMeta.label) + '</span>' +
                    '<span class="wb-badge wb-badge-' + esc(expMeta.tone) + '" title="' + esc(expBadgeTitle) + '">' +
                      '<span class="material-symbols-outlined" style="font-size:12px">' + (expMeta.status === 'expired' ? 'error' : (expMeta.status === 'expiring' ? 'warning' : 'schedule')) + '</span>' +
                      '<span>' + esc(expMeta.label) + '</span>' +
                    '</span>' +
                  '</div>' +
                  '<div class="vt-secret-note">' +
                    (sec.note ? '<span>' + esc(sec.note) + '</span><span>·</span>' : '') +
                    '<span>上次轮换：' + esc(rotatedLabel) + '</span>' +
                    (expMeta.dateStr ? '<span>·</span><span class="wb-mono">到期 ' + esc(expMeta.dateStr) + '</span>' : '') +
                  '</div>' +
                '</div>' +
              '</div>' +
              '<div class="vt-secret-actions">' +
                '<button type="button" class="wb-btn wb-btn-sm vt-btn-rotate' + (isUrgentRotate ? ' is-urgent' : '') + '" data-sec-act="rotate" data-sec-id="' + esc(sec.id) + '">' +
                  '<span class="material-symbols-outlined" style="font-size:15px">sync</span>' +
                  '<span>一键轮换</span>' +
                '</button>' +
                '<button type="button" class="wb-btn wb-btn-sm" data-sec-act="edit" data-sec-id="' + esc(sec.id) + '">' +
                  '<span class="material-symbols-outlined" style="font-size:15px">edit_note</span>' +
                  '<span>编辑</span>' +
                '</button>' +
                '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost" data-sec-act="delete" data-sec-id="' + esc(sec.id) + '" title="删除密钥">' +
                  '<span class="material-symbols-outlined" style="font-size:15px;color:var(--rose)">delete</span>' +
                '</button>' +
              '</div>' +
            '</div>' +

            '<div class="vt-secret-meta-grid">' +
              '<div class="vt-meta-col">' +
                '<div class="vt-meta-k">密钥值 ' + (revealed ? '(已临时明文显示)' : '(已掩码)') + '</div>' +
                '<div class="vt-val-box">' +
                  '<span class="vt-val-text ' + (revealed ? 'is-revealed' : 'is-masked') + '">' + esc(revealed ? (sec.value || '（空值）') : maskSecretValue(sec.value)) + '</span>' +
                  '<div class="vt-val-btns">' +
                    '<button type="button" class="vt-mini-icon-btn" data-sec-act="toggle-reveal" data-sec-id="' + esc(sec.id) + '" title="' + (revealed ? '隐藏密钥值' : '临时显示明文值') + '">' +
                      '<span class="material-symbols-outlined" style="font-size:15px">' + (revealed ? 'visibility_off' : 'visibility') + '</span>' +
                    '</button>' +
                    '<button type="button" class="vt-mini-icon-btn" data-sec-act="copy-val" data-sec-id="' + esc(sec.id) + '" title="复制密钥明文值">' +
                      '<span class="material-symbols-outlined" style="font-size:14px">content_copy</span>' +
                    '</button>' +
                  '</div>' +
                '</div>' +
              '</div>' +

              '<div class="vt-meta-col">' +
                '<div class="vt-meta-k">占位引用语法 (点击复制)</div>' +
                '<button type="button" class="vt-ref-chip" data-sec-act="copy-ref" data-sec-id="' + esc(sec.id) + '" title="点击复制 ' + esc(refToken) + '">' +
                  '<span class="vt-ref-chip-code">' + esc(refToken) + '</span>' +
                  '<span class="material-symbols-outlined" style="font-size:14px;flex-shrink:0">content_copy</span>' +
                '</button>' +
              '</div>' +

              '<div class="vt-meta-col">' +
                '<div class="vt-meta-k">实时引用依赖 (' + bucket.totalCount + ')</div>' +
                '<div class="vt-dep-pills">' + depPillsHtml + '</div>' +
              '</div>' +
            '</div>' +
          '</article>'
        );
      }

      /* ---------------- Render: View 2 — Dependency Map ---------------- */

      function renderDepsView(state, depGraph) {
        var unresolvedKeys = Object.keys(depGraph.unresolvedByKey);
        var mcpWithVaultCount = depGraph.mcpNodes.filter(function (n) { return n.refs.length > 0; }).length;
        var webhookWithVaultCount = depGraph.webhookNodes.filter(function (n) { return n.refs.length > 0; }).length;
        var aiWithVaultCount = depGraph.aiProviderNodes.filter(function (n) { return n.refs.length > 0; }).length;
        var plaintextCount = depGraph.mcpNodes.reduce(function (acc, n) { return acc + n.plaintextHints.length; }, 0);

        var summaryHtml =
          '<div class="vt-dep-summary">' +
            '<div class="vt-dep-summary-left">' +
              '<span><strong>' + mcpWithVaultCount + '</strong> / ' + depGraph.mcpNodes.length + ' 个 MCP 使用 Vault 占位引用</span>' +
              '<span>·</span>' +
              '<span><strong>' + webhookWithVaultCount + '</strong> / ' + depGraph.webhookNodes.length + ' 个告警通道使用 Vault</span>' +
              '<span>·</span>' +
              '<span><strong>' + aiWithVaultCount + '</strong> / ' + depGraph.aiProviderNodes.length + ' 个 AI 渠道使用 Vault</span>' +
              '<span>·</span>' +
              (unresolvedKeys.length > 0
                ? '<span style="color:var(--rose);font-weight:600">' + depGraph.unresolvedList.length + ' 处未解析引用</span>'
                : '<span style="color:var(--emerald);font-weight:500">0 处未解析引用</span>') +
              (plaintextCount > 0
                ? '<span>·</span><span style="color:var(--amber)">' + plaintextCount + ' 项待迁入明文环境变量</span>'
                : '') +
            '</div>' +
            '<div class="vt-dep-summary-right">' +
              '<label style="display:inline-flex;align-items:center;gap:7px;font-size:12px;color:var(--text-secondary);cursor:pointer">' +
                '<input type="checkbox" data-deps-only-toggle' + (uiState.depsOnlyVaultOrIssue ? ' checked' : '') + ' style="accent-color:var(--accent)" />' +
                '<span>仅看含引用或异常服务</span>' +
              '</label>' +
              '<button type="button" class="wb-btn wb-btn-sm" data-vt-view="secrets">' +
                '<span class="material-symbols-outlined" style="font-size:15px">shield_lock</span>' +
                '<span>返回密钥清单</span>' +
              '</button>' +
            '</div>' +
          '</div>';

        // Unresolved rose alert panel
        var unresolvedHtml = '';
        if (unresolvedKeys.length > 0) {
          unresolvedHtml =
            '<div class="vt-unresolved-panel">' +
              '<div class="vt-unresolved-head">' +
                '<div class="vt-unresolved-title">' +
                  '<span class="material-symbols-outlined" style="font-size:18px">error</span>' +
                  '<span>检测到 ' + unresolvedKeys.length + ' 个未定义密钥（共 ' + depGraph.unresolvedList.length + ' 处引用失效）</span>' +
                '</div>' +
                '<span style="font-size:12px;color:var(--rose)">以下引用在保险库中不存在，请补建对应密钥</span>' +
              '</div>' +
              '<div class="vt-unresolved-items">' +
                unresolvedKeys.map(function (missingKey) {
                  var occurrences = depGraph.unresolvedByKey[missingKey];
                  var places = occurrences.map(function (o) {
                    if (o.sourceType === 'mcp') {
                      return (o.mcp.name + (o.server ? '@' + o.server.name : '') + ' (' + o.envKey + ')');
                    }
                    if (o.sourceType === 'ai-provider') {
                      return ('AI 渠道:' + (o.provider.name || o.provider.id) + ' (' + o.field + ')');
                    }
                    return ('Webhook:' + o.webhook.name + ' (' + o.field + ')');
                  }).join('、');
                  return (
                    '<div class="vt-unresolved-row">' +
                      '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;min-width:0">' +
                        '<span class="wb-badge wb-badge-rose">${VAULT.' + esc(missingKey) + '}</span>' +
                        '<span style="font-size:12px;color:var(--text-secondary)">引用方：' + esc(places) + '</span>' +
                      '</div>' +
                      '<button type="button" class="wb-btn wb-btn-sm wb-btn-danger" data-create-missing-key="' + esc(missingKey) + '">' +
                        '<span class="material-symbols-outlined" style="font-size:14px">add</span>' +
                        '<span>补建密钥 ' + esc(missingKey) + '</span>' +
                      '</button>' +
                    '</div>'
                  );
                }).join('') +
              '</div>' +
            '</div>';
        }

        // Group MCP nodes by server
        var serverBuckets = [];
        var bucketBySrvId = {};
        (state.servers || []).forEach(function (srv) {
          var b = { server: srv, nodes: [] };
          bucketBySrvId[srv.id] = b;
          serverBuckets.push(b);
        });
        var orphanBucket = { server: null, nodes: [] };

        depGraph.mcpNodes.forEach(function (node) {
          var hasVaultOrIssue = node.refs.length > 0 || node.plaintextHints.length > 0;
          if (uiState.depsOnlyVaultOrIssue && !hasVaultOrIssue) return;
          if (node.server && bucketBySrvId[node.server.id]) {
            bucketBySrvId[node.server.id].nodes.push(node);
          } else {
            orphanBucket.nodes.push(node);
          }
        });
        if (orphanBucket.nodes.length > 0) serverBuckets.push(orphanBucket);

        var groupsHtml = '';
        serverBuckets.forEach(function (bucket) {
          if (bucket.nodes.length === 0) return;
          var srv = bucket.server;
          var srvRefTotal = bucket.nodes.reduce(function (a, n) { return a + n.refs.length; }, 0);
          var srvMissingTotal = bucket.nodes.reduce(function (a, n) {
            return a + n.refs.filter(function (r) { return !r.resolved; }).length;
          }, 0);

          groupsHtml +=
            '<section class="vt-dep-group">' +
              '<div class="vt-dep-group-head">' +
                '<div class="vt-dep-group-title">' +
                  '<span class="wb-dot wb-dot-' + (srv ? serverTone(srv.agentState) : 'neutral') + '"></span>' +
                  '<span class="material-symbols-outlined" style="font-size:17px;color:var(--text-secondary)">dns</span>' +
                  '<span>' + esc(srv ? srv.name : '未分配节点') + '</span>' +
                  (srv ? '<span class="wb-badge wb-badge-neutral">' + esc(srv.env) + '</span>' : '') +
                  (srvMissingTotal > 0 ? '<span class="wb-badge wb-badge-rose">' + srvMissingTotal + ' 项缺失</span>' : '') +
                '</div>' +
                '<div class="vt-dep-group-meta">' +
                  (srv ? (esc(srv.host + ':' + srv.gatewayPort) + ' · ') : '') +
                  bucket.nodes.length + ' MCP · ' + srvRefTotal + ' 处 Vault 引用' +
                '</div>' +
              '</div>' +
              '<div class="vt-dep-svc-list">' +
                bucket.nodes.map(function (node) {
                  var mcp = node.mcp;
                  var hasMissing = node.refs.some(function (r) { return !r.resolved; });
                  var refLinesHtml = '';

                  node.refs.forEach(function (r) {
                    if (r.resolved) {
                      var expTone = r.expiryMeta && (r.expiryMeta.status === 'expired' || r.expiryMeta.status === 'expiring')
                        ? r.expiryMeta.tone
                        : 'emerald';
                      var expText = r.expiryMeta && (r.expiryMeta.status === 'expired' || r.expiryMeta.status === 'expiring')
                        ? r.expiryMeta.label
                        : '已解析';
                      refLinesHtml +=
                        '<div class="vt-dep-ref-line">' +
                          '<div class="vt-dep-ref-pair">' +
                            '<span class="vt-dep-env-key">' + esc(r.envKey) + '</span>' +
                            '<span class="vt-dep-arrow">→</span>' +
                            '<span class="vt-dep-vault-token">${VAULT.' + esc(r.vaultKey) + '}</span>' +
                            '<span class="wb-badge wb-badge-' + expTone + '">' + esc(expText) + '</span>' +
                          '</div>' +
                          '<button type="button" class="wb-btn wb-btn-sm vt-btn-rotate" data-sec-act="rotate" data-sec-id="' + esc(r.secret.id) + '">' +
                            '<span class="material-symbols-outlined" style="font-size:14px">sync</span>' +
                            '<span>轮换</span>' +
                          '</button>' +
                        '</div>';
                    } else {
                      refLinesHtml +=
                        '<div class="vt-dep-ref-line is-missing">' +
                          '<div class="vt-dep-ref-pair">' +
                            '<span class="material-symbols-outlined" style="font-size:15px;color:var(--rose)">error</span>' +
                            '<span class="vt-dep-env-key">' + esc(r.envKey) + '</span>' +
                            '<span class="vt-dep-arrow">→</span>' +
                            '<span class="vt-dep-vault-token">${VAULT.' + esc(r.vaultKey) + '}</span>' +
                            '<span class="wb-badge wb-badge-rose">未解析 · 密钥缺失</span>' +
                          '</div>' +
                          '<button type="button" class="wb-btn wb-btn-sm wb-btn-danger" data-create-missing-key="' + esc(r.vaultKey) + '">' +
                            '<span class="material-symbols-outlined" style="font-size:14px">add</span>' +
                            '<span>快速补建</span>' +
                          '</button>' +
                        '</div>';
                    }
                  });

                  node.plaintextHints.forEach(function (ph) {
                    refLinesHtml +=
                      '<div class="vt-dep-ref-line is-plaintext">' +
                        '<div class="vt-dep-ref-pair">' +
                          '<span class="material-symbols-outlined" style="font-size:14px;color:var(--amber)">warning</span>' +
                          '<span class="vt-dep-env-key">' + esc(ph.envKey) + '</span>' +
                          '<span class="wb-badge wb-badge-amber">明文敏感变量 · 建议迁入保险库</span>' +
                        '</div>' +
                        '<button type="button" class="wb-btn wb-btn-sm" data-migrate-mcp="' + esc(mcp.id) + '" data-migrate-env="' + esc(ph.envKey) + '">' +
                          '<span class="material-symbols-outlined" style="font-size:14px">shield_lock</span>' +
                          '<span>迁入保险库</span>' +
                        '</button>' +
                      '</div>';
                  });

                  if (!refLinesHtml) {
                    refLinesHtml = '<div style="font-size:12px;color:var(--text-muted);padding:4px 0">此 MCP 实例未引用任何 Vault 密钥</div>';
                  }

                  return (
                    '<div class="vt-dep-svc-row' + (hasMissing ? ' has-missing' : '') + '">' +
                      '<div class="vt-dep-svc-info">' +
                        '<div class="vt-dep-svc-name">' +
                          '<span class="wb-dot wb-dot-' + mcpStatusTone(mcp.status) + '"></span>' +
                          '<span>' + esc(mcp.name) + '</span>' +
                          '<span class="wb-badge wb-badge-' + mcpStatusTone(mcp.status) + '">' + mcpStatusLabel(mcp.status) + '</span>' +
                        '</div>' +
                        '<div class="vt-dep-svc-sub">' + esc(mcp.exposedProtocol || mcp.transport || 'stdio') + ' · 共 ' + Object.keys(mcp.env || {}).length + ' 项环境变量</div>' +
                      '</div>' +
                      '<div class="vt-dep-refs-wrap">' + refLinesHtml + '</div>' +
                    '</div>'
                  );
                }).join('') +
              '</div>' +
            '</section>';
        });

        // Alert Webhooks dependency group
        var visibleWebhooks = depGraph.webhookNodes.filter(function (wn) {
          return !uiState.depsOnlyVaultOrIssue || wn.refs.length > 0;
        });
        if (visibleWebhooks.length > 0) {
          var whMissing = visibleWebhooks.reduce(function (a, w) {
            return a + w.refs.filter(function (r) { return !r.resolved; }).length;
          }, 0);
          groupsHtml +=
            '<section class="vt-dep-group">' +
              '<div class="vt-dep-group-head">' +
                '<div class="vt-dep-group-title">' +
                  '<span class="material-symbols-outlined" style="font-size:17px;color:var(--amber)">webhook</span>' +
                  '<span>告警通知通道</span>' +
                  (whMissing > 0 ? '<span class="wb-badge wb-badge-rose">' + whMissing + ' 项缺失</span>' : '') +
                '</div>' +
                '<div class="vt-dep-group-meta">' + visibleWebhooks.length + ' 个通道 · ' + depGraph.totalWebhookRefCount + ' 处 Vault 引用</div>' +
              '</div>' +
              '<div class="vt-dep-svc-list">' +
                visibleWebhooks.map(function (wn) {
                  var wh = wn.webhook;
                  var hasMissing = wn.refs.some(function (r) { return !r.resolved; });
                  var whLinesHtml = '';
                  wn.refs.forEach(function (r) {
                    if (r.resolved) {
                      whLinesHtml +=
                        '<div class="vt-dep-ref-line">' +
                          '<div class="vt-dep-ref-pair">' +
                            '<span class="vt-dep-env-key">' + esc(r.field) + '</span>' +
                            '<span class="vt-dep-arrow">→</span>' +
                            '<span class="vt-dep-vault-token">${VAULT.' + esc(r.vaultKey) + '}</span>' +
                            '<span class="wb-badge wb-badge-emerald">已解析</span>' +
                          '</div>' +
                          '<button type="button" class="wb-btn wb-btn-sm vt-btn-rotate" data-sec-act="rotate" data-sec-id="' + esc(r.secret.id) + '">' +
                            '<span class="material-symbols-outlined" style="font-size:14px">sync</span>' +
                            '<span>轮换</span>' +
                          '</button>' +
                        '</div>';
                    } else {
                      whLinesHtml +=
                        '<div class="vt-dep-ref-line is-missing">' +
                          '<div class="vt-dep-ref-pair">' +
                            '<span class="material-symbols-outlined" style="font-size:15px;color:var(--rose)">error</span>' +
                            '<span class="vt-dep-env-key">' + esc(r.field) + '</span>' +
                            '<span class="vt-dep-arrow">→</span>' +
                            '<span class="vt-dep-vault-token">${VAULT.' + esc(r.vaultKey) + '}</span>' +
                            '<span class="wb-badge wb-badge-rose">未解析 · 密钥缺失</span>' +
                          '</div>' +
                          '<button type="button" class="wb-btn wb-btn-sm wb-btn-danger" data-create-missing-key="' + esc(r.vaultKey) + '">' +
                            '<span class="material-symbols-outlined" style="font-size:14px">add</span>' +
                            '<span>快速补建</span>' +
                          '</button>' +
                        '</div>';
                    }
                  });
                  if (!whLinesHtml) {
                    whLinesHtml = '<div style="font-size:12px;color:var(--text-muted);padding:4px 0">此告警通道未使用 Vault 引用</div>';
                  }
                  return (
                    '<div class="vt-dep-svc-row' + (hasMissing ? ' has-missing' : '') + '">' +
                      '<div class="vt-dep-svc-info">' +
                        '<div class="vt-dep-svc-name">' +
                          '<span class="wb-dot wb-dot-' + (wh.enabled ? 'emerald' : 'neutral') + '"></span>' +
                          '<span>' + esc(wh.name) + '</span>' +
                          '<span class="wb-badge wb-badge-neutral">' + esc(wh.channel) + '</span>' +
                        '</div>' +
                        '<div class="vt-dep-svc-sub">' + (wh.enabled ? '已启用通知' : '已暂停') + '</div>' +
                      '</div>' +
                      '<div class="vt-dep-refs-wrap">' + whLinesHtml + '</div>' +
                    '</div>'
                  );
                }).join('') +
              '</div>' +
            '</section>';
        }

        // AI Diagnostics Providers dependency group
        var visibleAiProviders = depGraph.aiProviderNodes.filter(function (an) {
          return !uiState.depsOnlyVaultOrIssue || an.refs.length > 0;
        });
        if (visibleAiProviders.length > 0) {
          var aiMissing = visibleAiProviders.reduce(function (a, an) {
            return a + an.refs.filter(function (r) { return !r.resolved; }).length;
          }, 0);
          groupsHtml +=
            '<section class="vt-dep-group">' +
              '<div class="vt-dep-group-head">' +
                '<div class="vt-dep-group-title">' +
                  '<span class="material-symbols-outlined" style="font-size:17px;color:var(--violet)">psychology</span>' +
                  '<span>智能诊断模型渠道</span>' +
                  (aiMissing > 0 ? '<span class="wb-badge wb-badge-rose">' + aiMissing + ' 项缺失</span>' : '') +
                '</div>' +
                '<div class="vt-dep-group-meta">' + visibleAiProviders.length + ' 个渠道 · ' + depGraph.totalAiProviderRefCount + ' 处 Vault 引用</div>' +
              '</div>' +
              '<div class="vt-dep-svc-list">' +
                visibleAiProviders.map(function (an) {
                  var prov = an.provider;
                  var hasMissing = an.refs.some(function (r) { return !r.resolved; });
                  var aiLinesHtml = '';
                  an.refs.forEach(function (r) {
                    if (r.resolved) {
                      var expTone = r.expiryMeta && (r.expiryMeta.status === 'expired' || r.expiryMeta.status === 'expiring')
                        ? r.expiryMeta.tone
                        : 'emerald';
                      var expText = r.expiryMeta && (r.expiryMeta.status === 'expired' || r.expiryMeta.status === 'expiring')
                        ? r.expiryMeta.label
                        : '已解析';
                      aiLinesHtml +=
                        '<div class="vt-dep-ref-line">' +
                          '<div class="vt-dep-ref-pair">' +
                            '<span class="vt-dep-env-key">' + esc(r.field) + '</span>' +
                            '<span class="vt-dep-arrow">→</span>' +
                            '<span class="vt-dep-vault-token">${VAULT.' + esc(r.vaultKey) + '}</span>' +
                            '<span class="wb-badge wb-badge-' + expTone + '">' + esc(expText) + '</span>' +
                          '</div>' +
                          '<button type="button" class="wb-btn wb-btn-sm vt-btn-rotate" data-sec-act="rotate" data-sec-id="' + esc(r.secret.id) + '">' +
                            '<span class="material-symbols-outlined" style="font-size:14px">sync</span>' +
                            '<span>轮换</span>' +
                          '</button>' +
                        '</div>';
                    } else {
                      aiLinesHtml +=
                        '<div class="vt-dep-ref-line is-missing">' +
                          '<div class="vt-dep-ref-pair">' +
                            '<span class="material-symbols-outlined" style="font-size:15px;color:var(--rose)">error</span>' +
                            '<span class="vt-dep-env-key">' + esc(r.field) + '</span>' +
                            '<span class="vt-dep-arrow">→</span>' +
                            '<span class="vt-dep-vault-token">${VAULT.' + esc(r.vaultKey) + '}</span>' +
                            '<span class="wb-badge wb-badge-rose">未解析 · 密钥缺失</span>' +
                          '</div>' +
                          '<button type="button" class="wb-btn wb-btn-sm wb-btn-danger" data-create-missing-key="' + esc(r.vaultKey) + '">' +
                            '<span class="material-symbols-outlined" style="font-size:14px">add</span>' +
                            '<span>快速补建</span>' +
                          '</button>' +
                        '</div>';
                    }
                  });
                  if (!aiLinesHtml) {
                    aiLinesHtml = '<div style="font-size:12px;color:var(--text-muted);padding:4px 0">此 AI 渠道未使用 Vault 引用</div>';
                  }
                  return (
                    '<div class="vt-dep-svc-row' + (hasMissing ? ' has-missing' : '') + '">' +
                      '<div class="vt-dep-svc-info">' +
                        '<div class="vt-dep-svc-name">' +
                          '<button type="button" class="vt-dep-pill is-ai" data-goto-ai-provider="' + esc(prov.id || '') + '" title="点击前往 AI 模型与 API Key 配置">' +
                            '<span class="material-symbols-outlined" style="font-size:13px">psychology</span>' +
                            '<span>' + esc(prov.name || 'AI 渠道') + '</span>' +
                          '</button>' +
                          (prov.model ? '<span class="wb-badge wb-badge-neutral">' + esc(prov.model) + '</span>' : '') +
                        '</div>' +
                        '<div class="vt-dep-svc-sub">' + esc(prov.protocol || 'openai') + ' · ' + (prov.enabled === false ? '已停用' : '已启用') + '</div>' +
                      '</div>' +
                      '<div class="vt-dep-refs-wrap">' + aiLinesHtml + '</div>' +
                    '</div>'
                  );
                }).join('') +
              '</div>' +
            '</section>';
        }

        if (!groupsHtml) {
          groupsHtml =
            '<div class="vt-empty" style="padding:40px 20px">' +
              '<div class="vt-empty-icon"><span class="material-symbols-outlined" style="font-size:24px">account_tree</span></div>' +
              '<div class="vt-empty-title">暂无可展示的服务引用依赖</div>' +
              '<div class="vt-empty-desc">' + (uiState.depsOnlyVaultOrIssue ? '当前筛选下没有包含 Vault 引用或异常的远程服务，取消勾选「仅看含引用或异常服务」可浏览全部节点。' : '在 MCP 部署页添加远程服务并在环境变量中使用 ${VAULT.KEY} 后，这里将实时呈现全拓扑引用关系。') + '</div>' +
            '</div>';
        }

        return summaryHtml + unresolvedHtml + '<div class="vt-dep-groups">' + groupsHtml + '</div>';
      }

      /* ---------------- Render: View 3 — Scoped Client API Tokens ---------------- */

      function getScopeBadgeMeta(scope) {
        if (scope === 'mcp:call') {
          return { label: 'mcp:call · MCP 网关', tone: 'cyan' };
        }
        if (scope === 'webdav:rw') {
          return { label: 'webdav:rw · WebDAV 读写', tone: 'emerald' };
        }
        if (scope === 'webdav:ro') {
          return { label: 'webdav:ro · WebDAV 只读', tone: 'amber' };
        }
        return { label: String(scope || ''), tone: 'neutral' };
      }

      function getTokenExpiryBadge(expiresAt) {
        if (!expiresAt) {
          return { label: '永不过期', tone: 'neutral', dateStr: '' };
        }
        var em = getExpiryMeta(expiresAt);
        if (em.status === 'permanent') {
          return { label: '永不过期', tone: 'neutral', dateStr: '' };
        }
        return { label: em.label, tone: em.tone, dateStr: em.dateStr };
      }

      function computeGatewayBaseForSnippet(srv) {
        if (ctx.adapter && typeof ctx.adapter.getServerGatewayBaseUrl === 'function') {
          var base = ctx.adapter.getServerGatewayBaseUrl(srv);
          if (base) return String(base).replace(/\/+$/, '');
        }
        if (global.MCPRelay && global.MCPRelay.gatewayInfo && global.MCPRelay.gatewayInfo.publicUrl) {
          return String(global.MCPRelay.gatewayInfo.publicUrl).replace(/\/+$/, '');
        }
        if (global.location && /^https?:$/i.test(global.location.protocol)) {
          return global.location.origin;
        }
        if (srv && srv.host) {
          var proto = srv.gatewayProtocol === 'http' ? 'http' : 'https';
          return proto + '://' + String(srv.host).trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '') + ':' + (Number(srv.gatewayPort) || 8443);
        }
        return 'http://127.0.0.1:8443';
      }

      function renderScopedTokensTableHtml() {
        var q = uiState.tokenSearch.trim().toLowerCase();
        var allTokens = uiState.scopedTokens || [];
        var filtered = allTokens.filter(function (tok) {
          if (!q) return true;
          var hay = [
            tok.name,
            tok.prefix,
            (tok.scopes || []).join(' '),
            (tok.allowedMcps || []).join(' '),
            tok.lastIp
          ].join(' ').toLowerCase();
          return hay.indexOf(q) !== -1;
        });

        if (uiState.tokensLoading && !uiState.tokensLoadedOnce) {
          return (
            '<div class="vt-empty" style="padding:46px 24px">' +
              '<span class="material-symbols-outlined vt-spin" style="font-size:24px;color:var(--accent)">progress_activity</span>' +
              '<div class="vt-empty-desc">正在读取服务端客户端受限令牌列表…</div>' +
            '</div>'
          );
        }
        if (allTokens.length === 0) {
          return (
            '<div class="vt-empty">' +
              '<div class="vt-empty-icon"><span class="material-symbols-outlined" style="font-size:24px">vpn_key</span></div>' +
              '<div class="vt-empty-title">尚未签发任何客户端受限令牌</div>' +
              '<div class="vt-empty-desc">为每台工作站单独签发 <code class="vt-code-inline">anx_client_...</code> 受限令牌，按需限制可调用的 MCP 服务范围与过期时间，支持随时单点停用或吊销。</div>' +
              '<div class="vt-empty-actions">' +
                '<button type="button" class="wb-btn wb-btn-primary" data-action="open-create-scoped-token">' +
                  '<span class="material-symbols-outlined" style="font-size:16px">add</span>' +
                  '<span>+ 签发客户端令牌</span>' +
                '</button>' +
              '</div>' +
            '</div>'
          );
        }
        if (filtered.length === 0) {
          return (
            '<div class="vt-empty" style="padding:36px 20px">' +
              '<div class="vt-empty-title">没有匹配搜索条件的客户端令牌</div>' +
              '<div class="vt-empty-actions">' +
                '<button type="button" class="wb-btn wb-btn-sm" data-action="reset-token-search">清除搜索关键词</button>' +
              '</div>' +
            '</div>'
          );
        }

        var rowsHtml = filtered.map(function (tok) {
          var isBusy = Boolean(uiState.busyTokenIds[tok.id]);
          var expBadge = getTokenExpiryBadge(tok.expiresAt);
          var isWildcardMcp = !tok.allowedMcps.length || tok.allowedMcps.indexOf('*') >= 0;

          var scopesHtml = (tok.scopes || []).map(function (sc) {
            var sm = getScopeBadgeMeta(sc);
            return '<span class="wb-badge wb-badge-' + esc(sm.tone) + '">' + esc(sm.label) + '</span>';
          }).join('');

          var mcpsHtml = isWildcardMcp
            ? '<span class="wb-badge wb-badge-emerald">全部已托管服务 (*)</span>'
            : tok.allowedMcps.map(function (slug) {
                return '<span class="wb-badge wb-badge-neutral">' + esc(slug) + '</span>';
              }).join('');

          var lastUsedHtml = tok.lastUsedAt
            ? '<div style="font-size:12px;color:var(--text-primary)">' + esc(ctx.ui.formatRelativeTime(tok.lastUsedAt)) + '</div>' +
              (tok.lastIp ? '<div class="wb-mono" style="font-size:11px;color:var(--text-muted)">IP: ' + esc(tok.lastIp) + '</div>' : '')
            : '<span style="font-size:12px;color:var(--text-muted)">尚未使用</span>';

          return (
            '<tr class="' + (tok.enabled ? '' : 'vt-tok-row-disabled') + '" data-token-row="' + esc(tok.id) + '">' +
              '<td>' +
                '<div style="font-weight:600;color:var(--text-primary);display:flex;align-items:center;gap:6px">' +
                  '<span class="material-symbols-outlined" style="font-size:15px;color:var(--text-muted)">devices</span>' +
                  '<span>' + esc(tok.name) + '</span>' +
                '</div>' +
                (tok.createdAt ? '<div style="font-size:11px;color:var(--text-muted);margin-top:2px">签发于 ' + esc(ctx.ui.formatRelativeTime(tok.createdAt)) + '</div>' : '') +
              '</td>' +
              '<td>' +
                '<span class="vt-tok-prefix">' +
                  '<span class="material-symbols-outlined" style="font-size:13px">key</span>' +
                  '<span>' + esc(tok.prefix) + '</span>' +
                '</span>' +
              '</td>' +
              '<td><div class="vt-tok-badges">' + scopesHtml + '</div></td>' +
              '<td><div class="vt-tok-badges">' + mcpsHtml + '</div></td>' +
              '<td>' +
                '<div class="wb-mono" style="font-size:12px;font-weight:600;color:var(--text-primary)">' + tok.callCount + ' 次调用</div>' +
                lastUsedHtml +
              '</td>' +
              '<td>' +
                '<span class="wb-badge wb-badge-' + esc(expBadge.tone) + '" title="' + esc(expBadge.dateStr ? ('到期日期：' + expBadge.dateStr) : '永久有效') + '">' +
                  esc(expBadge.label) +
                '</span>' +
                (expBadge.dateStr ? '<div class="wb-mono" style="font-size:10.5px;color:var(--text-muted);margin-top:2px">' + esc(expBadge.dateStr) + '</div>' : '') +
              '</td>' +
              '<td>' +
                '<button type="button" class="wb-switch' + (tok.enabled ? ' is-checked' : '') + '" role="switch" aria-checked="' + (tok.enabled ? 'true' : 'false') + '" data-tok-act="toggle" data-tok-id="' + esc(tok.id) + '"' + (isBusy ? ' disabled' : '') + ' title="' + (tok.enabled ? '点击停用此令牌' : '点击启用此令牌') + '"></button>' +
              '</td>' +
              '<td style="text-align:right">' +
                '<button type="button" class="wb-btn wb-btn-sm wb-btn-danger" data-tok-act="delete" data-tok-id="' + esc(tok.id) + '"' + (isBusy ? ' disabled' : '') + ' title="吊销并删除此客户端令牌">' +
                  '<span class="material-symbols-outlined" style="font-size:14px">delete</span>' +
                  '<span>吊销</span>' +
                '</button>' +
              '</td>' +
            '</tr>'
          );
        }).join('');

        return (
          '<div class="vt-tok-table-card">' +
            '<div class="vt-tok-table-head">' +
              '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">' +
                '<span style="font-family:var(--font-display);font-size:14px;font-weight:600;color:var(--text-primary)">已签发客户端受限令牌</span>' +
                '<span class="wb-badge wb-badge-neutral">共 ' + filtered.length + ' 项</span>' +
              '</div>' +
              '<span style="font-size:12px;color:var(--text-muted)">停用或吊销令牌后，对应工作站的网关调用将立即失效</span>' +
            '</div>' +
            '<div class="wb-table-wrap" style="border:none;border-radius:0">' +
              '<table class="wb-table">' +
                '<thead>' +
                  '<tr>' +
                    '<th>客户端名称</th>' +
                    '<th>令牌前缀</th>' +
                    '<th>权限范围</th>' +
                    '<th>允许访问服务</th>' +
                    '<th>调用次数与最近活跃</th>' +
                    '<th>有效期</th>' +
                    '<th>状态</th>' +
                    '<th style="text-align:right">操作</th>' +
                  '</tr>' +
                '</thead>' +
                '<tbody>' + rowsHtml + '</tbody>' +
              '</table>' +
            '</div>' +
          '</div>'
        );
      }

      function refreshScopedTokensSlot() {
        if (isUnmounted) return;
        var slot = container.querySelector('[data-vt-tokens-slot]');
        if (slot) slot.innerHTML = renderScopedTokensTableHtml();
      }

      function renderScopedTokensView(state) {
        var servers = Array.isArray(state.servers) ? state.servers : [];
        var activeServer = resolveTargetServer(state);
        if (activeServer && !uiState.tokenServerId) {
          uiState.tokenServerId = activeServer.id;
        }

        var whyBannerHtml =
          '<div class="vt-tok-callout">' +
            '<div class="vt-callout-main">' +
              '<div class="vt-tok-callout-icon"><span class="material-symbols-outlined" style="font-size:18px">security</span></div>' +
              '<div>' +
                '<div class="vt-callout-title">最小权限安全隔离：客户端受限令牌 <code class="vt-code-inline">anx_client_...</code></div>' +
                '<div class="vt-callout-desc">' +
                  '客户端受限令牌仅允许调用 <code class="vt-code-inline">/mcp/*</code> 工具网关与（或）<code class="vt-code-inline">/webdav/*</code> 配置同步接口，对全部 <code class="vt-code-inline">/api/*</code> 管理后台端点严格强制拦截并返回 <code class="vt-code-inline">403</code> 拒绝访问。可放心写入开发机与工作站的 <code class="vt-code-inline">mcp.json</code> 配置文件，绝不暴露服务端主控管理权限。' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</div>';

        var serverSelectHtml = servers.length > 1
          ? '<select class="wb-select" data-vt-token-server aria-label="选择目标节点">' +
              servers.map(function (srv) {
                var sel = activeServer && srv.id === activeServer.id ? ' selected' : '';
                return '<option value="' + esc(srv.id) + '"' + sel + '>' + esc(srv.name) + '</option>';
              }).join('') +
            '</select>'
          : (activeServer
              ? '<span class="wb-badge wb-badge-neutral" style="height:36px;padding:0 12px;font-size:12px"><span class="material-symbols-outlined" style="font-size:14px">dns</span><span>' + esc(activeServer.name) + '</span></span>'
              : '');

        var toolbarHtml =
          '<div class="vt-toolbar">' +
            '<div class="vt-toolbar-left">' +
              serverSelectHtml +
              '<div class="vt-search-wrap">' +
                '<span class="material-symbols-outlined">search</span>' +
                '<input type="text" class="wb-input" data-vt-token-search placeholder="搜索设备名称、令牌前缀或授权服务..." value="' + esc(uiState.tokenSearch) + '" />' +
              '</div>' +
            '</div>' +
            '<div class="vt-toolbar-right">' +
              '<button type="button" class="wb-btn" data-action="refresh-scoped-tokens"' + (uiState.tokensLoading ? ' disabled' : '') + '>' +
                '<span class="material-symbols-outlined' + (uiState.tokensLoading ? ' vt-spin' : '') + '" style="font-size:16px">refresh</span>' +
                '<span>' + (uiState.tokensLoading ? '刷新中…' : '刷新列表') + '</span>' +
              '</button>' +
              '<button type="button" class="wb-btn wb-btn-primary" data-action="open-create-scoped-token">' +
                '<span class="material-symbols-outlined" style="font-size:16px">add</span>' +
                '<span>+ 签发客户端令牌</span>' +
              '</button>' +
            '</div>' +
          '</div>';

        var errBannerHtml = uiState.tokensError
          ? '<div style="padding:12px 16px;border-radius:10px;background:var(--rose-soft);border:1px solid var(--rose-border);color:var(--rose);font-size:12.5px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">' +
              '<span style="display:inline-flex;align-items:center;gap:8px"><span class="material-symbols-outlined" style="font-size:16px">error</span><span>' + esc(uiState.tokensError) + '</span></span>' +
              '<button type="button" class="wb-btn wb-btn-sm" data-action="refresh-scoped-tokens">重试</button>' +
            '</div>'
          : '';

        return whyBannerHtml + toolbarHtml + errBannerHtml + '<div data-vt-tokens-slot>' + renderScopedTokensTableHtml() + '</div>';
      }

      /* ---------------- Modal 3: Create Scoped Client Token & One-Time Reveal ---------------- */

      function openRawTokenRevealModal(rawToken, tokenName, activeServer) {
        var gwBase = computeGatewayBaseForSnippet(activeServer);
        var mcpJsonSnippet = JSON.stringify({
          mcpServers: {
            'agent-nexus-all': {
              type: 'streamable-http',
              url: gwBase + '/mcp/all',
              headers: {
                Authorization: 'Bearer ' + rawToken
              }
            }
          }
        }, null, 2);

        ctx.ui.openModal({
          title: '客户端受限令牌已签发 · ' + (tokenName || '新客户端'),
          subtitle: '一次性完整明文展示，关闭窗口后将无法再次查看完整令牌',
          width: 620,
          render: function (bodyEl, close) {
            bodyEl.innerHTML =
              '<div class="vt-modal-form">' +
                '<div class="vt-reveal-warn">' +
                  '<span class="material-symbols-outlined" style="font-size:18px;flex-shrink:0;margin-top:1px">warning</span>' +
                  '<span>请立即复制并妥善保存下方完整令牌！服务端仅持久化存储单向安全哈希摘要，关闭此弹窗后无法再次恢复明文。</span>' +
                '</div>' +

                '<div class="wb-field">' +
                  '<label class="wb-label"><span>一次性完整客户端令牌</span></label>' +
                  '<div class="vt-raw-token-box">' +
                    '<span class="vt-raw-token-val">' + esc(rawToken) + '</span>' +
                    '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" id="vt-copy-raw-tok-btn">' +
                      '<span class="material-symbols-outlined" style="font-size:15px">content_copy</span>' +
                      '<span>复制令牌</span>' +
                    '</button>' +
                  '</div>' +
                '</div>' +

                '<div class="wb-field">' +
                  '<label class="wb-label"><span>工作站即用型 <code class="wb-mono">mcp.json</code> 聚合网关配置 (<code class="wb-mono">/mcp/all</code>)</span></label>' +
                  '<div class="vt-snippet-card">' +
                    '<div class="vt-snippet-head">' +
                      '<span class="wb-mono">mcp.json · /mcp/all</span>' +
                      '<button type="button" class="wb-btn wb-btn-sm" id="vt-copy-mcp-json-btn">' +
                        '<span class="material-symbols-outlined" style="font-size:14px">content_copy</span>' +
                        '<span>一键复制 mcp.json</span>' +
                      '</button>' +
                    '</div>' +
                    '<pre class="vt-snippet-pre">' + esc(mcpJsonSnippet) + '</pre>' +
                  '</div>' +
                '</div>' +

                '<div class="vt-modal-footer">' +
                  '<button type="button" class="wb-btn wb-btn-primary" id="vt-reveal-done-btn">' +
                    '<span class="material-symbols-outlined" style="font-size:15px">check</span>' +
                    '<span>我已妥善保存，关闭窗口</span>' +
                  '</button>' +
                '</div>' +
              '</div>';

            var copyTokBtn = bodyEl.querySelector('#vt-copy-raw-tok-btn');
            if (copyTokBtn) {
              copyTokBtn.addEventListener('click', function () {
                ctx.ui.copyText(rawToken, '已复制完整客户端受限令牌');
              });
            }
            var copySnippetBtn = bodyEl.querySelector('#vt-copy-mcp-json-btn');
            if (copySnippetBtn) {
              copySnippetBtn.addEventListener('click', function () {
                ctx.ui.copyText(mcpJsonSnippet, '已复制 mcp.json 聚合网关配置');
              });
            }
            var doneBtn = bodyEl.querySelector('#vt-reveal-done-btn');
            if (doneBtn) {
              doneBtn.addEventListener('click', close);
            }
          }
        });
      }

      function openCreateScopedTokenModal() {
        var state = getState();
        var activeServer = resolveTargetServer(state);
        var mcps = Array.isArray(state.mcps) ? state.mcps : [];

        // Build unique MCP slug list (preferring active server's MCPs first, then others)
        var seenSlugs = {};
        var mcpOptions = [];
        mcps.forEach(function (m) {
          if (!m) return;
          var slug = String(m.slug || m.name || m.id || '').trim();
          if (!slug || seenSlugs[slug]) return;
          if (activeServer && m.serverId && m.serverId !== activeServer.id) return;
          seenSlugs[slug] = true;
          mcpOptions.push({ slug: slug, name: m.name || slug });
        });
        mcps.forEach(function (m) {
          if (!m) return;
          var slug = String(m.slug || m.name || m.id || '').trim();
          if (!slug || seenSlugs[slug]) return;
          seenSlugs[slug] = true;
          mcpOptions.push({ slug: slug, name: m.name || slug });
        });

        var draft = {
          name: '',
          scopes: { 'mcp:call': true, 'webdav:rw': false, 'webdav:ro': false },
          mcpMode: 'all', // 'all' | 'custom'
          selectedSlugs: {},
          expireDays: 0,
          submitting: false
        };

        var scopeDefs = [
          { id: 'mcp:call', title: '允许调用 MCP 网关 (/mcp/*)', desc: '授权调用聚合网关 /mcp/all 或指定 MCP 服务的工具、资源与提示词' },
          { id: 'webdav:rw', title: '允许读写 WebDAV 配置同步 (/webdav/*)', desc: '授权多设备通过 WebDAV 拉取与推送配置文件快照' },
          { id: 'webdav:ro', title: '仅允许只读拉取 WebDAV', desc: '仅放行 GET / PROPFIND 只读拉取请求，拦截任何写入与删除修改' }
        ];

        var expDefs = [
          { days: 0, label: '永不过期' },
          { days: 30, label: '30 天' },
          { days: 90, label: '90 天' },
          { days: 365, label: '365 天' }
        ];

        var devicePresets = ['台式机-Win11', 'Rocky-EDA-WSL', 'MacBook-Pro'];

        ctx.ui.openModal({
          title: '签发客户端受限令牌',
          subtitle: '生成仅限网关调用与配置同步的工作站专属令牌，严格阻断 /api/* 管理接口',
          width: 600,
          render: function (bodyEl, close) {
            function renderModalBody() {
              bodyEl.innerHTML =
                '<form class="vt-modal-form" id="vt-create-scoped-token-form" autocomplete="off">' +
                  '<div class="wb-field">' +
                    '<label class="wb-label" for="vt-sct-name"><span>客户端 / 设备名称 *</span></label>' +
                    '<input type="text" id="vt-sct-name" class="wb-input" placeholder="例如 台式机-Win11、Rocky-EDA-WSL、MacBook-Pro" value="' + esc(draft.name) + '" required />' +
                    '<div class="vt-preset-chips">' +
                      '<span style="font-size:11.5px;color:var(--text-muted)">常用设备名：</span>' +
                      devicePresets.map(function (preset) {
                        return '<button type="button" class="vt-preset-chip" data-sct-preset="' + esc(preset) + '">' + esc(preset) + '</button>';
                      }).join('') +
                    '</div>' +
                  '</div>' +

                  '<div class="wb-field">' +
                    '<label class="wb-label"><span>权限范围 *</span></label>' +
                    '<div class="vt-scope-checks">' +
                      scopeDefs.map(function (sd) {
                        var checked = Boolean(draft.scopes[sd.id]);
                        return (
                          '<label class="vt-scope-check-item' + (checked ? ' is-checked' : '') + '">' +
                            '<input type="checkbox" data-sct-scope="' + esc(sd.id) + '"' + (checked ? ' checked' : '') + ' />' +
                            '<div style="min-width:0">' +
                              '<div style="font-size:13px;font-weight:500;color:var(--text-primary);display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
                                '<span>' + esc(sd.title) + '</span>' +
                                '<code class="vt-code-inline">' + esc(sd.id) + '</code>' +
                              '</div>' +
                              '<div style="font-size:11.5px;color:var(--text-muted);margin-top:2px">' + esc(sd.desc) + '</div>' +
                            '</div>' +
                          '</label>'
                        );
                      }).join('') +
                    '</div>' +
                  '</div>' +

                  '<div class="wb-field">' +
                    '<label class="wb-label">' +
                      '<span>允许访问的 MCP 服务范围</span>' +
                      '<div class="vt-mcp-scope-mode">' +
                        '<button type="button" class="vt-mcp-scope-btn' + (draft.mcpMode === 'all' ? ' is-active' : '') + '" data-sct-mcp-mode="all">全部已托管服务 (*)</button>' +
                        '<button type="button" class="vt-mcp-scope-btn' + (draft.mcpMode === 'custom' ? ' is-active' : '') + '" data-sct-mcp-mode="custom">指定 MCP 服务</button>' +
                      '</div>' +
                    '</label>' +
                    (draft.mcpMode === 'all'
                      ? '<div style="padding:10px 12px;border-radius:8px;background:var(--bg-inset);border:1px solid var(--border-subtle);font-size:12px;color:var(--text-secondary)">当前授权访问节点上全部已托管的 MCP 服务实例（包括未来新部署的服务）。</div>'
                      : (mcpOptions.length === 0
                          ? '<div style="padding:12px;border-radius:8px;background:var(--bg-inset);border:1px dashed var(--border-default);font-size:12px;color:var(--text-muted)">当前暂无已托管的 MCP 实例，可先切换为「全部已托管服务 (*)」或部署服务后再指定。</div>'
                          : '<div class="vt-mcp-slug-grid">' +
                              mcpOptions.map(function (opt) {
                                var isSel = Boolean(draft.selectedSlugs[opt.slug]);
                                return (
                                  '<label class="vt-mcp-slug-opt">' +
                                    '<input type="checkbox" data-sct-slug="' + esc(opt.slug) + '"' + (isSel ? ' checked' : '') + ' />' +
                                    '<span class="wb-mono" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + esc(opt.name + ' (' + opt.slug + ')') + '">' + esc(opt.slug) + '</span>' +
                                  '</label>'
                                );
                              }).join('') +
                            '</div>')) +
                  '</div>' +

                  '<div class="wb-field">' +
                    '<label class="wb-label"><span>令牌有效期</span></label>' +
                    '<div class="vt-exp-pills">' +
                      expDefs.map(function (ed) {
                        var isAct = draft.expireDays === ed.days;
                        return (
                          '<button type="button" class="vt-exp-pill' + (isAct ? ' is-active' : '') + '" data-sct-exp="' + ed.days + '">' +
                            esc(ed.label) +
                          '</button>'
                        );
                      }).join('') +
                    '</div>' +
                  '</div>' +

                  '<div id="vt-sct-error" style="display:none;font-size:12px;color:var(--rose)"></div>' +

                  '<div class="vt-modal-footer">' +
                    '<button type="button" class="wb-btn wb-btn-ghost" data-sct-cancel' + (draft.submitting ? ' disabled' : '') + '>取消</button>' +
                    '<button type="submit" class="wb-btn wb-btn-primary"' + (draft.submitting ? ' disabled' : '') + '>' +
                      '<span class="material-symbols-outlined' + (draft.submitting ? ' vt-spin' : '') + '" style="font-size:15px">' + (draft.submitting ? 'progress_activity' : 'vpn_key') + '</span>' +
                      '<span>' + (draft.submitting ? '正在签发…' : '立即签发令牌') + '</span>' +
                    '</button>' +
                  '</div>' +
                '</form>';

              var nameInp = bodyEl.querySelector('#vt-sct-name');
              if (nameInp) {
                nameInp.addEventListener('input', function () {
                  draft.name = nameInp.value;
                });
              }

              bodyEl.querySelectorAll('[data-sct-preset]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                  draft.name = btn.getAttribute('data-sct-preset') || '';
                  if (nameInp) {
                    nameInp.value = draft.name;
                    nameInp.focus();
                  }
                });
              });

              bodyEl.querySelectorAll('[data-sct-scope]').forEach(function (cb) {
                cb.addEventListener('change', function () {
                  var sc = cb.getAttribute('data-sct-scope');
                  draft.scopes[sc] = Boolean(cb.checked);
                  if (sc === 'webdav:rw' && cb.checked) {
                    draft.scopes['webdav:ro'] = false;
                  } else if (sc === 'webdav:ro' && cb.checked) {
                    draft.scopes['webdav:rw'] = false;
                  }
                  renderModalBody();
                });
              });

              bodyEl.querySelectorAll('[data-sct-mcp-mode]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                  draft.mcpMode = btn.getAttribute('data-sct-mcp-mode') || 'all';
                  renderModalBody();
                });
              });

              bodyEl.querySelectorAll('[data-sct-slug]').forEach(function (cb) {
                cb.addEventListener('change', function () {
                  var slug = cb.getAttribute('data-sct-slug');
                  if (cb.checked) draft.selectedSlugs[slug] = true;
                  else delete draft.selectedSlugs[slug];
                });
              });

              bodyEl.querySelectorAll('[data-sct-exp]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                  draft.expireDays = Number(btn.getAttribute('data-sct-exp')) || 0;
                  renderModalBody();
                });
              });

              var cancelBtn = bodyEl.querySelector('[data-sct-cancel]');
              if (cancelBtn) cancelBtn.addEventListener('click', close);

              var form = bodyEl.querySelector('#vt-create-scoped-token-form');
              if (form) {
                form.addEventListener('submit', function (e) {
                  e.preventDefault();
                  var errEl = bodyEl.querySelector('#vt-sct-error');
                  function showErr(msg) {
                    if (errEl) {
                      errEl.textContent = msg;
                      errEl.style.display = 'block';
                    }
                  }
                  var cleanName = String(draft.name || '').trim();
                  if (!cleanName) {
                    showErr('请填写客户端或设备名称（例如 台式机-Win11）。');
                    if (nameInp) nameInp.focus();
                    return;
                  }
                  var chosenScopes = Object.keys(draft.scopes).filter(function (k) { return draft.scopes[k]; });
                  if (!chosenScopes.length) {
                    showErr('请至少勾选一项权限范围。');
                    return;
                  }
                  var allowedMcps = ['*'];
                  if (draft.mcpMode === 'custom') {
                    var pickedSlugs = Object.keys(draft.selectedSlugs).filter(function (k) { return draft.selectedSlugs[k]; });
                    if (!pickedSlugs.length) {
                      showErr('请至少勾选一个允许访问的 MCP 服务，或切换为「全部已托管服务 (*)」。');
                      return;
                    }
                    allowedMcps = pickedSlugs;
                  }

                  var expiresAtIso = draft.expireDays > 0
                    ? new Date(Date.now() + draft.expireDays * DAY_MS).toISOString()
                    : null;

                  var payload = {
                    name: cleanName,
                    label: cleanName,
                    deviceName: cleanName,
                    scopes: chosenScopes,
                    allowedMcps: allowedMcps,
                    expiresInDays: draft.expireDays,
                    expireDays: draft.expireDays,
                    ttlDays: draft.expireDays,
                    expiresAt: expiresAtIso
                  };

                  draft.submitting = true;
                  renderModalBody();

                  var targetSrv = resolveTargetServer();
                  var createPromise;
                  if (ctx.adapter && typeof ctx.adapter.createScopedToken === 'function') {
                    createPromise = Promise.resolve().then(function () {
                      return ctx.adapter.createScopedToken(targetSrv, payload);
                    });
                  } else {
                    var genRaw = ctx.ui.generateToken('anx_client_');
                    var fallbackRec = normalizeScopedTokenItem({
                      id: 'sct-' + Date.now().toString(36),
                      name: cleanName,
                      prefix: genRaw.slice(0, 16) + '...',
                      scopes: chosenScopes,
                      allowedMcps: allowedMcps,
                      callCount: 0,
                      createdAt: new Date().toISOString(),
                      expiresAt: expiresAtIso,
                      enabled: true
                    });
                    fallbackScopedTokens.unshift(fallbackRec);
                    createPromise = Promise.resolve({ ok: true, rawToken: genRaw, token: fallbackRec });
                  }

                  createPromise.then(function (res) {
                    draft.submitting = false;
                    var rawTok =
                      (res && typeof res.rawToken === 'string' && res.rawToken) ||
                      (res && typeof res.plainToken === 'string' && res.plainToken) ||
                      (res && typeof res.token === 'string' && res.token) ||
                      (res && res.token && (res.token.rawToken || res.token.token || res.token.value)) ||
                      (res && res.item && (res.item.rawToken || res.item.token)) ||
                      '';
                    uiState.activeView = 'tokens';
                    close();
                    loadScopedTokens(true);
                    if (rawTok) {
                      openRawTokenRevealModal(rawTok, cleanName, targetSrv);
                    } else {
                      ctx.ui.toast('已签发客户端受限令牌：' + cleanName, 'success');
                    }
                  }).catch(function (err) {
                    draft.submitting = false;
                    renderModalBody();
                    var errNode = bodyEl.querySelector('#vt-sct-error');
                    var msg = (err && err.message) ? err.message : '签发客户端受限令牌失败';
                    if (errNode) {
                      errNode.textContent = msg;
                      errNode.style.display = 'block';
                    }
                  });
                });
              }
            }

            renderModalBody();
          }
        });
      }

      function handleToggleScopedToken(tokenId) {
        var tok = (uiState.scopedTokens || []).find(function (t) { return t.id === tokenId; });
        if (!tok || uiState.busyTokenIds[tokenId]) return;
        var nextEnabled = !tok.enabled;
        var srv = resolveTargetServer();

        uiState.busyTokenIds[tokenId] = true;
        renderAll();

        var updatePromise;
        if (ctx.adapter && typeof ctx.adapter.updateScopedToken === 'function') {
          updatePromise = Promise.resolve().then(function () {
            return ctx.adapter.updateScopedToken(srv, tok.id, { id: tok.id, enabled: nextEnabled });
          });
        } else {
          fallbackScopedTokens = fallbackScopedTokens.map(function (item) {
            return item.id === tok.id ? Object.assign({}, item, { enabled: nextEnabled }) : item;
          });
          updatePromise = Promise.resolve({ ok: true });
        }

        updatePromise.then(function () {
          delete uiState.busyTokenIds[tokenId];
          if (isUnmounted) return;
          tok.enabled = nextEnabled;
          ctx.ui.toast((nextEnabled ? '已启用客户端令牌：' : '已停用客户端令牌：') + tok.name, 'success', 2200);
          loadScopedTokens(true);
        }).catch(function (err) {
          delete uiState.busyTokenIds[tokenId];
          if (isUnmounted) return;
          ctx.ui.toast('更新令牌状态失败：' + ((err && err.message) || '请求异常'), 'error', 3400);
          renderAll();
        });
      }

      function handleDeleteScopedToken(tokenId) {
        var tok = (uiState.scopedTokens || []).find(function (t) { return t.id === tokenId; });
        if (!tok || uiState.busyTokenIds[tokenId]) return;
        var srv = resolveTargetServer();

        ctx.ui.confirm({
          title: '确认吊销客户端受限令牌？',
          subtitle: tok.name + ' · ' + tok.prefix,
          message: '吊销后，使用该令牌的工作站（' + tok.name + '）将立即失去 /mcp/* 网关调用与 /webdav/* 同步权限，且此操作不可恢复。确定立即吊销并删除吗？',
          confirmText: '确认吊销',
          cancelText: '取消',
          danger: true
        }).then(function (confirmed) {
          if (!confirmed || isUnmounted) return;
          uiState.busyTokenIds[tokenId] = true;
          renderAll();

          var delPromise;
          if (ctx.adapter && typeof ctx.adapter.deleteScopedToken === 'function') {
            delPromise = Promise.resolve().then(function () {
              return ctx.adapter.deleteScopedToken(srv, tok.id);
            });
          } else {
            fallbackScopedTokens = fallbackScopedTokens.filter(function (item) { return item.id !== tok.id; });
            delPromise = Promise.resolve({ ok: true });
          }

          delPromise.then(function () {
            delete uiState.busyTokenIds[tokenId];
            if (isUnmounted) return;
            uiState.scopedTokens = (uiState.scopedTokens || []).filter(function (item) { return item.id !== tok.id; });
            ctx.ui.toast('已吊销并删除客户端令牌：' + tok.name, 'warning', 2600);
            loadScopedTokens(true);
          }).catch(function (err) {
            delete uiState.busyTokenIds[tokenId];
            if (isUnmounted) return;
            ctx.ui.toast('吊销令牌失败：' + ((err && err.message) || '请求异常'), 'error', 3400);
            renderAll();
          });
        });
      }

      /* ---------------- Modal 1: Add / Edit Secret ---------------- */

      function openSecretModal(existingSecret, prefill) {
        var isEdit = Boolean(existingSecret);
        var init = isEdit ? existingSecret : (prefill || {});
        var initKey = init.key || '';
        var initLabel = init.label || '';
        var initCat = init.category || 'api-key';
        var initVal = init.value !== undefined ? String(init.value) : '';
        var initNote = init.note || '';
        var initExpYmd = isoToDateInput(init.expiresAt);
        var bindMcpId = !isEdit && prefill && prefill.bindMcpId ? prefill.bindMcpId : '';
        var bindEnvKey = !isEdit && prefill && prefill.bindEnvKey ? prefill.bindEnvKey : '';

        var state = getState();
        var depGraph = analyzeDependencies(state);
        var editRefCount = isEdit && depGraph.byKey[existingSecret.key] ? depGraph.byKey[existingSecret.key].totalCount : 0;

        ctx.ui.openModal({
          title: isEdit ? ('编辑密钥 · ' + existingSecret.key) : '新增保险库密钥',
          subtitle: isEdit
            ? '修改密钥元信息或值（若需热更新已引用的远端 MCP，请使用「一键轮换」）'
            : '创建集中纳管的凭证条目，通过 ${VAULT.KEY} 在 MCP 与告警通道中安全引用',
          width: 580,
          render: function (bodyEl, close) {
            var valVisible = false;

            bodyEl.innerHTML =
              '<form class="vt-modal-form" id="vt-secret-form">' +
                '<div class="vt-form-grid-2">' +
                  '<div class="wb-field">' +
                    '<label class="wb-label" for="vt-f-key"><span>密钥标识 *</span><span class="wb-mono" id="vt-key-preview" style="font-size:11px;color:var(--accent)"></span></label>' +
                    '<input type="text" id="vt-f-key" class="wb-input wb-mono" placeholder="例如 GITHUB_TOKEN" value="' + esc(initKey) + '" autocomplete="off" spellcheck="false" required />' +
                    '<span class="wb-hint">自动格式化为 UPPER_SNAKE_CASE</span>' +
                  '</div>' +
                  '<div class="wb-field">' +
                    '<label class="wb-label" for="vt-f-cat"><span>分类</span></label>' +
                    '<select id="vt-f-cat" class="wb-select">' +
                      CATEGORIES.filter(function (c) { return c.id !== 'all'; }).map(function (c) {
                        return '<option value="' + esc(c.id) + '"' + (initCat === c.id ? ' selected' : '') + '>' + esc(c.label) + '</option>';
                      }).join('') +
                    '</select>' +
                  '</div>' +
                '</div>' +

                '<div class="wb-field">' +
                  '<label class="wb-label" for="vt-f-label"><span>名称 / 用途标题</span></label>' +
                  '<input type="text" id="vt-f-label" class="wb-input" placeholder="例如 GitHub PAT (只读代码 + PR)" value="' + esc(initLabel) + '" />' +
                '</div>' +

                '<div class="wb-field">' +
                  '<label class="wb-label" for="vt-f-val"><span>密钥值 *</span>' +
                    '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" id="vt-gen-secret-btn" style="height:24px;padding:0 7px;font-size:11.5px">' +
                      '<span class="material-symbols-outlined" style="font-size:14px">casino</span>' +
                      '<span>随机生成高强度密钥</span>' +
                    '</button>' +
                  '</label>' +
                  '<div class="vt-input-row">' +
                    '<input type="password" id="vt-f-val" class="wb-input wb-mono" placeholder="输入或粘贴真实密钥、DSN 或令牌..." value="' + esc(initVal) + '" autocomplete="new-password" required />' +
                    '<button type="button" class="wb-btn wb-btn-icon" id="vt-toggle-val-vis" title="显示 / 隐藏密钥值">' +
                      '<span class="material-symbols-outlined" style="font-size:17px">visibility</span>' +
                    '</button>' +
                  '</div>' +
                  (isEdit && editRefCount > 0
                    ? '<span class="wb-hint" style="color:var(--amber)">提示：当前密钥存在 ' + editRefCount + ' 处引用。仅编辑保存不会重启远端 MCP；如需热重启请改用「一键轮换」。</span>'
                    : '') +
                '</div>' +

                '<div class="vt-form-grid-2">' +
                  '<div class="wb-field">' +
                    '<label class="wb-label" for="vt-f-exp"><span>有效期（可选）</span></label>' +
                    '<input type="date" id="vt-f-exp" class="wb-input wb-mono" value="' + esc(initExpYmd) + '" />' +
                    '<div class="vt-preset-chips">' +
                      '<button type="button" class="vt-preset-chip" data-exp-days="0">长期有效</button>' +
                      '<button type="button" class="vt-preset-chip" data-exp-days="30">+30天</button>' +
                      '<button type="button" class="vt-preset-chip" data-exp-days="90">+90天</button>' +
                      '<button type="button" class="vt-preset-chip" data-exp-days="180">+180天</button>' +
                    '</div>' +
                  '</div>' +
                  '<div class="wb-field">' +
                    '<label class="wb-label" for="vt-f-note"><span>备注说明（可选）</span></label>' +
                    '<textarea id="vt-f-note" class="wb-textarea" style="min-height:70px" placeholder="记录权限范围、归属账号或轮换周期...">' + esc(initNote) + '</textarea>' +
                  '</div>' +
                '</div>' +

                (bindMcpId && bindEnvKey
                  ? '<label style="display:flex;align-items:center;gap:8px;padding:10px 12px;border-radius:8px;background:var(--accent-soft);border:1px solid var(--accent-border);font-size:12.5px;color:var(--text-primary);cursor:pointer">' +
                      '<input type="checkbox" id="vt-f-bind-mcp" checked style="accent-color:var(--accent)" />' +
                      '<span>保存后自动将环境变量 <code class="wb-mono">' + esc(bindEnvKey) + '</code> 替换为占位引用 <code class="wb-mono" id="vt-bind-ref-preview"></code></span>' +
                    '</label>'
                  : '') +

                '<div id="vt-form-error" style="display:none;font-size:12px;color:var(--rose)"></div>' +

                '<div class="vt-modal-footer">' +
                  '<button type="button" class="wb-btn wb-btn-ghost" data-vt-cancel>取消</button>' +
                  '<button type="submit" class="wb-btn wb-btn-primary">' +
                    '<span class="material-symbols-outlined" style="font-size:15px">save</span>' +
                    '<span>' + (isEdit ? '保存更改' : '保存至保险库') + '</span>' +
                  '</button>' +
                '</div>' +
              '</form>';

            var form = bodyEl.querySelector('#vt-secret-form');
            var keyInp = bodyEl.querySelector('#vt-f-key');
            var catSel = bodyEl.querySelector('#vt-f-cat');
            var labelInp = bodyEl.querySelector('#vt-f-label');
            var valInp = bodyEl.querySelector('#vt-f-val');
            var expInp = bodyEl.querySelector('#vt-f-exp');
            var noteInp = bodyEl.querySelector('#vt-f-note');
            var previewEl = bodyEl.querySelector('#vt-key-preview');
            var bindPreviewEl = bodyEl.querySelector('#vt-bind-ref-preview');
            var errEl = bodyEl.querySelector('#vt-form-error');
            var visBtn = bodyEl.querySelector('#vt-toggle-val-vis');
            var genBtn = bodyEl.querySelector('#vt-gen-secret-btn');

            function refreshKeyPreview() {
              var norm = normalizeVaultKey(keyInp.value);
              var tokenStr = norm ? ('${VAULT.' + norm + '}') : '${VAULT.KEY}';
              if (previewEl) previewEl.textContent = tokenStr;
              if (bindPreviewEl) bindPreviewEl.textContent = tokenStr;
            }
            refreshKeyPreview();

            keyInp.addEventListener('input', refreshKeyPreview);

            visBtn.addEventListener('click', function () {
              valVisible = !valVisible;
              valInp.type = valVisible ? 'text' : 'password';
              visBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:17px">' + (valVisible ? 'visibility_off' : 'visibility') + '</span>';
            });

            genBtn.addEventListener('click', function () {
              var catMeta = getCategoryMeta(catSel.value);
              var token = ctx.ui.generateToken(catMeta.prefix || 'vt_sec_');
              valInp.value = token;
              valVisible = true;
              valInp.type = 'text';
              visBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:17px">visibility_off</span>';
              ctx.ui.toast('已生成高强度随机密钥', 'info', 1800);
            });

            bodyEl.querySelectorAll('[data-exp-days]').forEach(function (btn) {
              btn.addEventListener('click', function () {
                var days = Number(btn.getAttribute('data-exp-days'));
                expInp.value = days > 0 ? daysFromNowYmd(days) : '';
              });
            });

            bodyEl.querySelector('[data-vt-cancel]').addEventListener('click', close);

            form.addEventListener('submit', function (e) {
              e.preventDefault();
              errEl.style.display = 'none';
              var normKey = normalizeVaultKey(keyInp.value);
              var val = valInp.value;
              if (!normKey) {
                errEl.textContent = '密钥标识不能为空，且需包含字母或数字（如 GITHUB_TOKEN）。';
                errEl.style.display = 'block';
                keyInp.focus();
                return;
              }
              if (!String(val || '').trim()) {
                errEl.textContent = '密钥值不能为空。';
                errEl.style.display = 'block';
                valInp.focus();
                return;
              }

              var existingDup = (getState().vaultSecrets || []).find(function (s) {
                return s.key === normKey && (!isEdit || s.id !== existingSecret.id);
              });
              if (existingDup) {
                errEl.textContent = '密钥标识 "' + normKey + '" 已存在，请更换标识或直接编辑原有密钥。';
                errEl.style.display = 'block';
                keyInp.focus();
                return;
              }

              var nextExpiresAt = dateInputToIso(expInp.value);
              var payload = {
                key: normKey,
                label: labelInp.value.trim() || normKey,
                category: catSel.value || 'api-key',
                value: val,
                note: noteInp.value.trim(),
                expiresAt: nextExpiresAt
              };

              if (isEdit) {
                ctx.store.updateVaultSecret(existingSecret.id, payload);
                ctx.store.appendConsoleLog({
                  level: 'INFO',
                  server: 'vault',
                  source: 'vault',
                  category: 'logs',
                  message: '已更新密钥条目 ' + normKey + (existingSecret.key !== normKey ? ('（原标识 ' + existingSecret.key + '）') : '')
                });
                ctx.ui.toast('已保存密钥 ' + normKey, 'success');
              } else {
                ctx.store.addVaultSecret(payload);
                ctx.store.appendConsoleLog({
                  level: 'SUCCESS',
                  server: 'vault',
                  source: 'vault',
                  category: 'logs',
                  message: '新增保险库密钥 ' + normKey + '（分类：' + getCategoryMeta(payload.category).label + '）'
                });
                var bindCb = bodyEl.querySelector('#vt-f-bind-mcp');
                if (bindMcpId && bindEnvKey && bindCb && bindCb.checked) {
                  var targetMcp = ctx.store.getMcpById(bindMcpId);
                  if (targetMcp) {
                    var nextEnv = Object.assign({}, targetMcp.env || {});
                    nextEnv[bindEnvKey] = '${VAULT.' + normKey + '}';
                    ctx.store.updateMcp(targetMcp.id, { env: nextEnv });
                    ctx.ui.toast('已入库 ' + normKey + ' 并将 ' + targetMcp.name + '.' + bindEnvKey + ' 切换为占位引用', 'success', 3600);
                  }
                } else {
                  ctx.ui.toast('已新增密钥 ' + normKey, 'success');
                }
              }

              close();
              renderAll();
            });
          }
        });
      }

      /* ---------------- Modal 2: Signature 1-Click Key Rotation ---------------- */

      function openRotateModal(secretId) {
        var state = getState();
        var sec = (state.vaultSecrets || []).find(function (s) { return s.id === secretId || s.key === secretId; });
        if (!sec) {
          ctx.ui.toast('未找到目标密钥', 'warning');
          return;
        }

        var depGraph = analyzeDependencies(state);
        var bucket = depGraph.byKey[sec.key] || { mcpRefs: [], webhookRefs: [], aiProviderRefs: [], totalCount: 0 };
        var mcpRefs = bucket.mcpRefs.slice();
        var webhookRefs = bucket.webhookRefs.slice();
        var aiProviderRefs = (bucket.aiProviderRefs || []).slice();
        var catMeta = getCategoryMeta(sec.category);

        var rowStates = mcpRefs.map(function (mr) {
          return {
            mcp: mr.mcp,
            server: mr.server,
            envKeys: mr.envKeys.slice(),
            checked: true,
            status: 'idle', // 'idle' | 'running' | 'done' | 'error'
            detail: '待轮换'
          };
        });

        var isRotating = false;
        var hasFinished = false;
        var summaryState = null; // { okCount, failCount, skippedCount }
        var newValVisible = false;

        ctx.ui.openModal({
          title: '一键轮换密钥 · ' + sec.key,
          subtitle: '更新保险库凭证并自动向已勾选的远端 MCP 节点推送新环境变量与热重启',
          width: 640,
          render: function (bodyEl, close) {
            bodyEl.innerHTML =
              '<div class="vt-modal-form">' +
                '<div class="vt-rot-banner">' +
                  '<div style="display:flex;align-items:center;gap:9px;flex-wrap:wrap">' +
                    '<span class="wb-badge wb-badge-' + esc(catMeta.tone) + '">' + esc(catMeta.label) + '</span>' +
                    '<span class="wb-mono" style="font-size:13.5px;font-weight:600;color:var(--text-primary)">' + esc(sec.key) + '</span>' +
                    '<span class="wb-mono" style="font-size:11.5px;color:var(--accent)">${VAULT.' + esc(sec.key) + '}</span>' +
                  '</div>' +
                  '<div class="vt-rot-old">' +
                    '<span>原值：' + esc(maskOldPreview(sec.value)) + '</span>' +
                    '<span>·</span>' +
                    '<span>上次轮换 ' + esc(ctx.ui.formatRelativeTime(sec.rotatedAt || sec.createdAt)) + '</span>' +
                  '</div>' +
                '</div>' +

                '<div class="wb-field">' +
                  '<label class="wb-label" for="vt-rot-new-val">' +
                    '<span>新密钥值 *</span>' +
                    '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" id="vt-rot-gen-btn" style="height:24px;padding:0 8px;font-size:11.5px">' +
                      '<span class="material-symbols-outlined" style="font-size:14px">casino</span>' +
                      '<span>随机生成高强度密钥</span>' +
                    '</button>' +
                  '</label>' +
                  '<div class="vt-input-row">' +
                    '<input type="password" id="vt-rot-new-val" class="wb-input wb-mono" placeholder="输入新的密钥值，或点击右上角随机生成..." autocomplete="new-password" />' +
                    '<button type="button" class="wb-btn wb-btn-icon" id="vt-rot-vis-btn" title="显示 / 隐藏新密钥">' +
                      '<span class="material-symbols-outlined" style="font-size:17px">visibility</span>' +
                    '</button>' +
                  '</div>' +
                '</div>' +

                '<div class="wb-field">' +
                  '<label class="wb-label" for="vt-rot-exp"><span>新有效期（可选，留空保持长期有效）</span></label>' +
                  '<div class="vt-input-row">' +
                    '<input type="date" id="vt-rot-exp" class="wb-input wb-mono" style="max-width:210px" value="' + esc(isoToDateInput(sec.expiresAt)) + '" />' +
                    '<div class="vt-preset-chips" style="margin-top:0">' +
                      '<button type="button" class="vt-preset-chip" data-rot-exp="0">长期有效</button>' +
                      '<button type="button" class="vt-preset-chip" data-rot-exp="30">+30天</button>' +
                      '<button type="button" class="vt-preset-chip" data-rot-exp="90">+90天</button>' +
                      '<button type="button" class="vt-preset-chip" data-rot-exp="180">+180天</button>' +
                      '<button type="button" class="vt-preset-chip" data-rot-exp="365">+1年</button>' +
                    '</div>' +
                  '</div>' +
                '</div>' +

                '<div>' +
                  '<div class="vt-rot-checklist-head">' +
                    '<span style="font-size:12.5px;font-weight:600;color:var(--text-primary)">引用此密钥的 MCP 实例热重启清单 (' + rowStates.length + ')</span>' +
                    (rowStates.length > 0
                      ? '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" id="vt-rot-toggle-all" style="height:24px;font-size:11.5px">全选 / 取消</button>'
                      : '') +
                  '</div>' +
                  '<div id="vt-rot-list-wrap"></div>' +
                  (webhookRefs.length > 0
                    ? '<div style="margin-top:8px;font-size:12px;color:var(--text-secondary);display:flex;align-items:center;gap:6px">' +
                        '<span class="material-symbols-outlined" style="font-size:15px;color:var(--amber)">webhook</span>' +
                        '<span>同时关联 ' + webhookRefs.length + ' 个告警 Webhook（' + esc(webhookRefs.map(function (w) { return w.webhook.name; }).join('、')) + '），将在下次告警派发时自动解析新密钥，无需重启。</span>' +
                      '</div>'
                    : '') +
                  (aiProviderRefs.length > 0
                    ? '<div style="margin-top:6px;font-size:12px;color:var(--text-secondary);display:flex;align-items:center;gap:6px">' +
                        '<span class="material-symbols-outlined" style="font-size:15px;color:var(--violet)">psychology</span>' +
                        '<span>同时关联 ' + aiProviderRefs.length + ' 个 AI 诊断渠道（' + esc(aiProviderRefs.map(function (a) { return a.provider.name || a.provider.id; }).join('、')) + '），将在下次诊断调用时自动解析新密钥，无需重启。</span>' +
                      '</div>'
                    : '') +
                '</div>' +

                '<div id="vt-rot-progress-wrap" style="display:none">' +
                  '<div class="wb-progress"><div class="wb-progress-bar" id="vt-rot-progress-bar" style="width:0%"></div></div>' +
                '</div>' +

                '<div id="vt-rot-summary-wrap"></div>' +
                '<div id="vt-rot-error" style="display:none;font-size:12px;color:var(--rose)"></div>' +

                '<div class="vt-modal-footer" id="vt-rot-footer"></div>' +
              '</div>';

            var newValInp = bodyEl.querySelector('#vt-rot-new-val');
            var expInp = bodyEl.querySelector('#vt-rot-exp');
            var visBtn = bodyEl.querySelector('#vt-rot-vis-btn');
            var genBtn = bodyEl.querySelector('#vt-rot-gen-btn');
            var toggleAllBtn = bodyEl.querySelector('#vt-rot-toggle-all');
            var listWrap = bodyEl.querySelector('#vt-rot-list-wrap');
            var progressWrap = bodyEl.querySelector('#vt-rot-progress-wrap');
            var progressBar = bodyEl.querySelector('#vt-rot-progress-bar');
            var summaryWrap = bodyEl.querySelector('#vt-rot-summary-wrap');
            var errEl = bodyEl.querySelector('#vt-rot-error');
            var footerEl = bodyEl.querySelector('#vt-rot-footer');

            function renderChecklist() {
              if (rowStates.length === 0) {
                listWrap.innerHTML =
                  '<div style="padding:14px 16px;border-radius:8px;background:var(--bg-inset);border:1px dashed var(--border-default);font-size:12.5px;color:var(--text-muted);text-align:center">' +
                    '当前暂无 MCP 实例引用 <span class="wb-mono">${VAULT.' + esc(sec.key) + '}</span>，确认后将仅更新保险库密钥值与轮换记录。' +
                  '</div>';
                return;
              }
              listWrap.innerHTML = '<div class="vt-rot-list">' + rowStates.map(function (rs, idx) {
                var srvName = rs.server ? rs.server.name : '未知节点';
                var statusIcon = '';
                if (rs.status === 'running') {
                  statusIcon = '<span class="material-symbols-outlined vt-spin" style="font-size:14px">progress_activity</span>';
                } else if (rs.status === 'done') {
                  statusIcon = '<span class="material-symbols-outlined" style="font-size:14px">check_circle</span>';
                } else if (rs.status === 'error') {
                  statusIcon = '<span class="material-symbols-outlined" style="font-size:14px">error</span>';
                }
                return (
                  '<div class="vt-rot-row is-' + rs.status + '">' +
                    '<label class="vt-rot-row-left" style="cursor:' + (isRotating || hasFinished ? 'default' : 'pointer') + '">' +
                      '<input type="checkbox" data-rot-idx="' + idx + '"' + (rs.checked ? ' checked' : '') + (isRotating || hasFinished ? ' disabled' : '') + ' />' +
                      '<div style="min-width:0">' +
                        '<div class="vt-rot-mcp-title">' +
                          '<span class="wb-dot wb-dot-' + mcpStatusTone(rs.mcp.status) + '"></span>' +
                          '<span>' + esc(rs.mcp.name) + '</span>' +
                          '<span style="color:var(--text-muted);font-weight:400">@ ' + esc(srvName) + '</span>' +
                          '<span class="wb-badge wb-badge-' + mcpStatusTone(rs.mcp.status) + '">' + mcpStatusLabel(rs.mcp.status) + '</span>' +
                        '</div>' +
                        '<div class="vt-rot-mcp-sub">注入变量：' + esc(rs.envKeys.join(', ')) + '</div>' +
                      '</div>' +
                    '</label>' +
                    '<div class="vt-rot-status is-' + rs.status + '">' +
                      statusIcon +
                      '<span>' + esc(rs.detail) + '</span>' +
                    '</div>' +
                  '</div>'
                );
              }).join('') + '</div>';

              listWrap.querySelectorAll('[data-rot-idx]').forEach(function (cb) {
                cb.addEventListener('change', function () {
                  var i = Number(cb.getAttribute('data-rot-idx'));
                  if (rowStates[i]) {
                    rowStates[i].checked = Boolean(cb.checked);
                    rowStates[i].detail = rowStates[i].checked ? '待轮换' : '已跳过';
                    renderChecklist();
                    renderFooter();
                  }
                });
              });
            }

            function renderSummary() {
              if (!summaryState) {
                summaryWrap.innerHTML = '';
                return;
              }
              var allOk = summaryState.failCount === 0;
              var txt = summaryState.totalChecked === 0
                ? '密钥「' + sec.key + '」已在保险库中更新完成。'
                : ('保险库密钥已更新：' + summaryState.okCount + ' / ' + summaryState.totalChecked + ' 个 MCP 完成环境变量注入与热重启' +
                   (summaryState.failCount > 0 ? ('，' + summaryState.failCount + ' 个失败') : ''));
              summaryWrap.innerHTML =
                '<div class="vt-rot-summary ' + (allOk ? 'is-ok' : 'is-warn') + '">' +
                  '<span class="material-symbols-outlined" style="font-size:17px">' + (allOk ? 'check_circle' : 'warning') + '</span>' +
                  '<span>' + esc(txt) + '</span>' +
                '</div>';
            }

            function renderFooter() {
              var checkedCount = rowStates.filter(function (r) { return r.checked; }).length;
              var failedRows = rowStates.filter(function (r) { return r.status === 'error'; });

              if (hasFinished) {
                footerEl.innerHTML =
                  (failedRows.length > 0
                    ? '<button type="button" class="wb-btn" id="vt-rot-retry-btn"><span class="material-symbols-outlined" style="font-size:15px">refresh</span><span>重试失败项 (' + failedRows.length + ')</span></button>'
                    : '') +
                  '<button type="button" class="wb-btn wb-btn-primary" id="vt-rot-done-btn">完成并关闭</button>';
                var doneBtn = footerEl.querySelector('#vt-rot-done-btn');
                if (doneBtn) doneBtn.addEventListener('click', close);
                var retryBtn = footerEl.querySelector('#vt-rot-retry-btn');
                if (retryBtn) {
                  retryBtn.addEventListener('click', function () {
                    executeRotation(true);
                  });
                }
                return;
              }

              var btnLabel = isRotating
                ? '正在执行轮换…'
                : (checkedCount > 0 ? ('确认轮换并热重启 (' + checkedCount + ' 个 MCP)') : '确认更新密钥');

              footerEl.innerHTML =
                '<button type="button" class="wb-btn wb-btn-ghost" id="vt-rot-cancel-btn"' + (isRotating ? ' disabled' : '') + '>取消</button>' +
                '<button type="button" class="wb-btn wb-btn-primary" id="vt-rot-confirm-btn"' + (isRotating ? ' disabled' : '') + '>' +
                  '<span class="material-symbols-outlined' + (isRotating ? ' vt-spin' : '') + '" style="font-size:15px">' + (isRotating ? 'progress_activity' : 'sync') + '</span>' +
                  '<span>' + esc(btnLabel) + '</span>' +
                '</button>';

              var cancelBtn = footerEl.querySelector('#vt-rot-cancel-btn');
              if (cancelBtn) cancelBtn.addEventListener('click', close);
              var confirmBtn = footerEl.querySelector('#vt-rot-confirm-btn');
              if (confirmBtn) {
                confirmBtn.addEventListener('click', function () {
                  executeRotation(false);
                });
              }
            }

            async function executeRotation(retryFailedOnly) {
              errEl.style.display = 'none';
              var newValue = newValInp.value;
              if (!retryFailedOnly && !String(newValue || '').trim()) {
                errEl.textContent = '请输入新的密钥值后再执行轮换。';
                errEl.style.display = 'block';
                newValInp.focus();
                return;
              }

              isRotating = true;
              hasFinished = false;
              newValInp.disabled = true;
              expInp.disabled = true;
              genBtn.disabled = true;
              if (toggleAllBtn) toggleAllBtn.disabled = true;
              bodyEl.querySelectorAll('[data-rot-exp]').forEach(function (b) { b.disabled = true; });

              var nextExpiresAt = dateInputToIso(expInp.value);

              if (!retryFailedOnly) {
                // Step 1: Update Vault secret first so adapter.updateMcpEnvAndRestart resolves the NEW value
                ctx.store.updateVaultSecret(sec.id, {
                  value: newValue,
                  expiresAt: nextExpiresAt,
                  rotatedAt: new Date().toISOString()
                });
              }

              var targets = rowStates.filter(function (rs) {
                return retryFailedOnly ? rs.status === 'error' : rs.checked;
              });

              progressWrap.style.display = targets.length > 0 ? 'block' : 'none';
              if (progressBar) {
                progressBar.style.width = targets.length > 0 ? '8%' : '100%';
                progressBar.className = 'wb-progress-bar';
              }

              renderChecklist();
              renderFooter();

              var okCount = retryFailedOnly ? rowStates.filter(function (r) { return r.status === 'done'; }).length : 0;
              var failCount = 0;

              for (var i = 0; i < targets.length; i++) {
                var rs = targets[i];
                rs.status = 'running';
                rs.detail = '轮换中...';
                renderChecklist();

                // Compute envPatch containing only the env keys referencing ${VAULT.<KEY>}
                var freshMcp = ctx.store.getMcpById(rs.mcp.id) || rs.mcp;
                var freshSrv = (freshMcp.serverId && ctx.store.getServerById(freshMcp.serverId)) || rs.server;
                var envPatch = {};
                var freshEnv = freshMcp.env && typeof freshMcp.env === 'object' ? freshMcp.env : {};
                rs.envKeys.forEach(function (ek) {
                  envPatch[ek] = Object.prototype.hasOwnProperty.call(freshEnv, ek)
                    ? freshEnv[ek]
                    : ('${VAULT.' + sec.key + '}');
                });

                try {
                  var res = await ctx.adapter.updateMcpEnvAndRestart(freshSrv, freshMcp.id, envPatch);
                  if (res && res.ok) {
                    var inst = res.instance || ctx.store.getMcpById(freshMcp.id);
                    var pid = inst && inst.pid;
                    rs.status = 'done';
                    rs.detail = pid ? ('已热重启 PID ' + pid) : '已更新配置（实例未运行）';
                    okCount++;
                  } else {
                    rs.status = 'error';
                    rs.detail = '失败：' + ((res && res.error) || '远端返回错误');
                    failCount++;
                  }
                } catch (err) {
                  rs.status = 'error';
                  rs.detail = '失败：' + (err && err.message ? err.message : '请求异常');
                  failCount++;
                }

                if (progressBar && targets.length > 0) {
                  var pct = Math.round(((i + 1) / targets.length) * 100);
                  progressBar.style.width = pct + '%';
                  if (failCount > 0) progressBar.className = 'wb-progress-bar is-amber';
                  else if (pct === 100) progressBar.className = 'wb-progress-bar is-emerald';
                }
                renderChecklist();
              }

              var totalChecked = rowStates.filter(function (r) { return r.checked; }).length;
              isRotating = false;
              hasFinished = true;
              summaryState = { okCount: okCount, failCount: failCount, totalChecked: totalChecked };

              var logMsg = totalChecked === 0
                ? ('已完成密钥 ' + sec.key + ' 轮换（无关联 MCP 需要重启）')
                : ('密钥 ' + sec.key + ' 轮换完成：' + okCount + '/' + totalChecked + ' 个 MCP 已热重启' + (failCount > 0 ? ('，' + failCount + ' 个失败') : ''));

              ctx.store.appendConsoleLog({
                level: failCount > 0 ? 'WARN' : 'SUCCESS',
                server: 'vault',
                source: 'rotation',
                category: 'logs',
                message: logMsg
              });

              ctx.ui.toast(logMsg, failCount > 0 ? 'warning' : 'success', 4000);
              renderSummary();
              renderFooter();
              renderAll();
            }

            visBtn.addEventListener('click', function () {
              newValVisible = !newValVisible;
              newValInp.type = newValVisible ? 'text' : 'password';
              visBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:17px">' + (newValVisible ? 'visibility_off' : 'visibility') + '</span>';
            });

            genBtn.addEventListener('click', function () {
              var generated = ctx.ui.generateToken(catMeta.prefix || 'vt_sec_');
              newValInp.value = generated;
              newValVisible = true;
              newValInp.type = 'text';
              visBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:17px">visibility_off</span>';
              ctx.ui.toast('已生成高强度随机密钥', 'info', 1800);
            });

            bodyEl.querySelectorAll('[data-rot-exp]').forEach(function (btn) {
              btn.addEventListener('click', function () {
                var days = Number(btn.getAttribute('data-rot-exp'));
                expInp.value = days > 0 ? daysFromNowYmd(days) : '';
              });
            });

            if (toggleAllBtn) {
              toggleAllBtn.addEventListener('click', function () {
                if (isRotating || hasFinished) return;
                var allChecked = rowStates.every(function (r) { return r.checked; });
                rowStates.forEach(function (r) {
                  r.checked = !allChecked;
                  r.detail = r.checked ? '待轮换' : '已跳过';
                });
                renderChecklist();
                renderFooter();
              });
            }

            renderChecklist();
            renderSummary();
            renderFooter();
          }
        });
      }

      /* ---------------- Delete Handler ---------------- */

      function handleDeleteSecret(secretId) {
        var state = getState();
        var sec = (state.vaultSecrets || []).find(function (s) { return s.id === secretId; });
        if (!sec) return;

        var depGraph = analyzeDependencies(state);
        var bucket = depGraph.byKey[sec.key] || { mcpRefs: [], webhookRefs: [], aiProviderRefs: [], totalCount: 0 };
        var refParts = [];
        bucket.mcpRefs.forEach(function (mr) {
          refParts.push(mr.mcp.name + (mr.server ? ' @ ' + mr.server.name : ''));
        });
        bucket.webhookRefs.forEach(function (wr) {
          refParts.push('Webhook: ' + wr.webhook.name);
        });
        (bucket.aiProviderRefs || []).forEach(function (ar) {
          refParts.push('AI 渠道: ' + (ar.provider.name || ar.provider.id));
        });

        var hasRefs = bucket.totalCount > 0;
        ctx.ui.confirm({
          title: hasRefs ? '警告：密钥仍存在活跃引用，确认删除？' : ('删除密钥 ' + sec.key + '？'),
          subtitle: '${VAULT.' + sec.key + '}',
          message: hasRefs
            ? ('检测到当前仍有 ' + bucket.totalCount + ' 处引用依赖此密钥（' + refParts.join('、') + '）。强制删除后，上述引用将变为未解析状态，并可能导致下次 MCP 部署、轮换、AI 诊断或告警推送失败。确定仍要删除吗？')
            : ('确认从密钥保险库永久删除「' + sec.key + '」（' + (sec.label || sec.key) + '）吗？此操作无法撤销。'),
          confirmText: hasRefs ? '仍要强制删除' : '确认删除',
          cancelText: '取消',
          danger: true
        }).then(function (confirmed) {
          if (!confirmed || isUnmounted) return;
          ctx.store.deleteVaultSecret(sec.id);
          delete uiState.revealedIds[sec.id];
          ctx.store.appendConsoleLog({
            level: 'WARN',
            server: 'vault',
            source: 'vault',
            category: 'logs',
            message: '已删除保险库密钥 ' + sec.key + (hasRefs ? ('（警告：残留 ' + bucket.totalCount + ' 处未解析引用）') : '')
          });
          ctx.ui.toast(
            hasRefs ? ('已删除 ' + sec.key + '，请在「引用依赖视图」处理残留引用') : ('已删除密钥 ' + sec.key),
            'warning',
            3200
          );
          renderAll();
        });
      }

      /* ---------------- Main Render Loop ---------------- */

      function bindDynamicControls() {
        var searchInp = container.querySelector('[data-vt-search]');
        if (searchInp) {
          searchInp.addEventListener('input', function (ev) {
            uiState.search = searchInp.value;
            if (ev && ev.isComposing) return;
            refreshSecretsListSlot();
          });
          searchInp.addEventListener('compositionend', function () {
            uiState.search = searchInp.value;
            refreshSecretsListSlot();
          });
        }

        var filterSel = container.querySelector('[data-vt-filter-mode]');
        if (filterSel) {
          filterSel.addEventListener('change', function () {
            uiState.filterMode = filterSel.value;
            renderAll();
          });
        }

        var depsOnlyCb = container.querySelector('[data-deps-only-toggle]');
        if (depsOnlyCb) {
          depsOnlyCb.addEventListener('change', function () {
            uiState.depsOnlyVaultOrIssue = Boolean(depsOnlyCb.checked);
            renderAll();
          });
        }

        var tokenSearchInp = container.querySelector('[data-vt-token-search]');
        if (tokenSearchInp) {
          tokenSearchInp.addEventListener('input', function (ev) {
            uiState.tokenSearch = tokenSearchInp.value;
            if (ev && ev.isComposing) return;
            refreshScopedTokensSlot();
          });
          tokenSearchInp.addEventListener('compositionend', function () {
            uiState.tokenSearch = tokenSearchInp.value;
            refreshScopedTokensSlot();
          });
        }

        var tokenServerSel = container.querySelector('[data-vt-token-server]');
        if (tokenServerSel) {
          tokenServerSel.addEventListener('change', function () {
            uiState.tokenServerId = tokenServerSel.value;
            loadScopedTokens(false);
          });
        }
      }

      function renderAll() {
        if (isUnmounted) return;
        var state = getState();
        var depGraph = analyzeDependencies(state);

        container.innerHTML =
          '<div class="vt-page">' +
            renderWorkspaceBar(state, depGraph) +
            renderMetricStrip(state, depGraph) +
            (uiState.activeView === 'tokens'
              ? renderScopedTokensView(state)
              : (renderInfoBanner() + (uiState.activeView === 'deps'
                  ? renderDepsView(state, depGraph)
                  : renderSecretsView(state, depGraph)))) +
          '</div>';

        bindDynamicControls();
      }

      /* ---------------- Delegated Click & Key Events ---------------- */

      function onContainerClick(ev) {
        var target = ev.target;
        if (!target || !container.contains(target)) return;

        var viewBtn = target.closest('[data-vt-view]');
        if (viewBtn) {
          var nextView = viewBtn.getAttribute('data-vt-view');
          if (nextView && nextView !== uiState.activeView) {
            uiState.activeView = nextView;
            renderAll();
            if (nextView === 'tokens') {
              loadScopedTokens(true);
            }
          }
          return;
        }

        var tokActBtn = target.closest('[data-tok-act]');
        if (tokActBtn) {
          var tokAct = tokActBtn.getAttribute('data-tok-act');
          var tokId = tokActBtn.getAttribute('data-tok-id');
          if (tokAct === 'toggle') {
            handleToggleScopedToken(tokId);
          } else if (tokAct === 'delete') {
            handleDeleteScopedToken(tokId);
          }
          return;
        }

        var catBtn = target.closest('[data-vt-cat]');
        if (catBtn) {
          uiState.category = catBtn.getAttribute('data-vt-cat') || 'all';
          renderAll();
          return;
        }

        var secActBtn = target.closest('[data-sec-act]');
        if (secActBtn) {
          var act = secActBtn.getAttribute('data-sec-act');
          var secId = secActBtn.getAttribute('data-sec-id');
          var sec = (getState().vaultSecrets || []).find(function (s) { return s.id === secId; });
          if (!sec) return;

          if (act === 'toggle-reveal') {
            uiState.revealedIds[sec.id] = !uiState.revealedIds[sec.id];
            renderAll();
          } else if (act === 'copy-val') {
            ctx.ui.copyText(sec.value || '', '已复制密钥 ' + sec.key + ' 的明文值');
          } else if (act === 'copy-ref') {
            ctx.ui.copyText('${VAULT.' + sec.key + '}', '已复制占位引用 ${VAULT.' + sec.key + '}');
          } else if (act === 'rotate') {
            openRotateModal(sec.id);
          } else if (act === 'edit') {
            openSecretModal(sec);
          } else if (act === 'delete') {
            handleDeleteSecret(sec.id);
          }
          return;
        }

        var missingBtn = target.closest('[data-create-missing-key]');
        if (missingBtn) {
          var missingKey = missingBtn.getAttribute('data-create-missing-key') || '';
          openSecretModal(null, {
            key: missingKey,
            label: missingKey,
            category: /WEBHOOK|FEISHU|DING|SLACK|SIGN/i.test(missingKey)
              ? 'webhook'
              : (/PG|POSTGRES|MYSQL|REDIS|MONGO|DB|DSN/i.test(missingKey) ? 'database' : (/SSH/i.test(missingKey) ? 'ssh' : 'api-key'))
          });
          return;
        }

        var migrateBtn = target.closest('[data-migrate-mcp]');
        if (migrateBtn) {
          var mId = migrateBtn.getAttribute('data-migrate-mcp');
          var envKey = migrateBtn.getAttribute('data-migrate-env');
          var targetMcp = ctx.store.getMcpById(mId);
          var rawEnvVal = targetMcp && targetMcp.env ? targetMcp.env[envKey] : '';
          var guessedCat = /DSN|PG|POSTGRES|MYSQL|REDIS|DB/i.test(envKey)
            ? 'database'
            : (/WEBHOOK|SIGN/i.test(envKey) ? 'webhook' : (/SSH/i.test(envKey) ? 'ssh' : 'api-key'));
          openSecretModal(null, {
            key: normalizeVaultKey(envKey),
            label: (targetMcp ? targetMcp.name + ' · ' : '') + envKey,
            category: guessedCat,
            value: String(rawEnvVal || ''),
            note: targetMcp ? ('从 ' + targetMcp.name + ' 环境变量迁移入库') : '',
            bindMcpId: mId,
            bindEnvKey: envKey
          });
          return;
        }

        var gotoMcpBtn = target.closest('[data-goto-mcp]');
        if (gotoMcpBtn) {
          var mcpId = gotoMcpBtn.getAttribute('data-goto-mcp');
          var srvId = gotoMcpBtn.getAttribute('data-srv-id');
          if (srvId) ctx.store.setActiveServer(srvId);
          ctx.navigate('mcp-hub', { serverId: srvId || undefined, inspectMcpId: mcpId, mcpId: mcpId });
          return;
        }

        var gotoAiBtn = target.closest('[data-goto-ai-provider]');
        if (gotoAiBtn) {
          ctx.navigate('ai-doctor', { tab: 'providers' });
          return;
        }

        var gotoWhBtn = target.closest('[data-goto-webhook]');
        if (gotoWhBtn) {
          var whId = gotoWhBtn.getAttribute('data-goto-webhook');
          ctx.navigate('observability', { tab: 'alerts', webhookId: whId });
          return;
        }

        var actionBtn = target.closest('[data-action]');
        if (actionBtn) {
          var action = actionBtn.getAttribute('data-action');
          if (action === 'goto-cloud-settings') {
            ctx.navigate('settings', { section: 'cloud' });
          } else if (action === 'dismiss-callout') {
            uiState.calloutDismissed = true;
            renderAll();
          } else if (action === 'add-secret') {
            openSecretModal(null);
          } else if (action === 'reset-filters') {
            uiState.search = '';
            uiState.category = 'all';
            uiState.filterMode = 'all';
            renderAll();
          } else if (action === 'load-sample-secrets') {
            SAMPLE_SECRETS.forEach(function (sample) {
              ctx.store.addVaultSecret(sample);
            });
            ctx.ui.toast('已载入 ' + SAMPLE_SECRETS.length + ' 项示例密钥', 'success');
            renderAll();
          } else if (action === 'open-create-scoped-token') {
            openCreateScopedTokenModal();
          } else if (action === 'refresh-scoped-tokens') {
            loadScopedTokens(false);
          } else if (action === 'reset-token-search') {
            uiState.tokenSearch = '';
            renderAll();
          }
        }
      }

      function onContainerKeydown(ev) {
        if (ev.key !== 'Enter' && ev.key !== ' ') return;
        var clickable = ev.target && ev.target.closest && ev.target.closest('[data-action="goto-cloud-settings"]');
        if (clickable && container.contains(clickable)) {
          ev.preventDefault();
          ctx.navigate('settings', { section: 'cloud' });
        }
      }

      container.addEventListener('click', onContainerClick);
      container.addEventListener('keydown', onContainerKeydown);

      var unsubscribeCloud = null;
      if (global.MCPRelay.cloudSync && typeof global.MCPRelay.cloudSync.subscribe === 'function') {
        unsubscribeCloud = global.MCPRelay.cloudSync.subscribe(function () {
          if (isUnmounted) return;
          var activeEl = document.activeElement;
          if (activeEl && container.contains(activeEl) && /^(INPUT|TEXTAREA|SELECT)$/.test(activeEl.tagName)) {
            return;
          }
          renderAll();
        });
      }

      var pageApi = {
        render: renderAll,
        toggleDepsView: function () {
          uiState.activeView = uiState.activeView === 'deps' ? 'secrets' : 'deps';
          renderAll();
        },
        openSecretModal: openSecretModal,
        openRotateModal: openRotateModal,
        openCreateScopedTokenModal: openCreateScopedTokenModal,
        loadScopedTokens: loadScopedTokens
      };
      activeApi = pageApi;

      renderAll();
      loadScopedTokens(true);

      // Handle routeParams deep-link actions if provided
      if (routeParams.action === 'add') {
        openSecretModal(null, { key: routeParams.key || '' });
      } else if (routeParams.action === 'issue-token') {
        uiState.activeView = 'tokens';
        renderAll();
        openCreateScopedTokenModal();
      } else if (routeParams.rotateKey) {
        openRotateModal(routeParams.rotateKey);
      }

      return function cleanup() {
        isUnmounted = true;
        container.removeEventListener('click', onContainerClick);
        container.removeEventListener('keydown', onContainerKeydown);
        if (typeof unsubscribeCloud === 'function') {
          try { unsubscribeCloud(); } catch (_) {}
        }
        uiState.revealedIds = {};
        if (activeApi === pageApi) {
          activeApi = null;
        }
      };
    },

    onStateChange: function (state, container) {
      if (!container || !activeApi) return;
      var activeEl = document.activeElement;
      if (activeEl && container.contains(activeEl) && /^(INPUT|TEXTAREA|SELECT)$/.test(activeEl.tagName)) {
        return;
      }
      activeApi.render();
    }
  });
})(window);
