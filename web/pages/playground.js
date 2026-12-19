/**
 * MCP Relay — MCP Playground & Cron Orchestration (`pages/playground.js`)
 * Classic zero-build IIFE subpage self-registering via window.MCPRelay.registerPage().
 *
 * Capabilities:
 *  - Interactive MCP Tool Playground across all configured servers & MCP instances
 *  - Auto-generated dynamic JSON Schema form (enum, boolean, number/integer, string/textarea, object/array)
 *    with bi-directional sync to Raw JSON mode
 *  - Real-time tool invocation (ctx.adapter.callMcpTool), smart JSON/text response inspector,
 *    Streamable HTTP JSON-RPC cURL generator, and persisted Replay call history
 *  - Multi-step Scheduled Cron Job Orchestration with remote Agent sync, manual Run Now,
 *    enable/disable toggle, and expandable execution output preview
 */
(function (global) {
  'use strict';

  if (!global.MCPRelay || typeof global.MCPRelay.registerPage !== 'function') {
    return;
  }

  var STYLE_ID = 'page-playground-styles';
  var activeApi = null;
  var lastTabMemory = 'playground';

  var INTERVAL_PRESETS = [
    { label: '5 分钟', minutes: 5 },
    { label: '15 分钟', minutes: 15 },
    { label: '30 分钟', minutes: 30 },
    { label: '1 小时', minutes: 60 },
    { label: '6 小时', minutes: 360 },
    { label: '每日', minutes: 1440 }
  ];

  var CRON_PRESETS = [
    { label: '每 15 分钟', expr: '*/15 * * * *' },
    { label: '每小时整点', expr: '0 * * * *' },
    { label: '每日 09:00', expr: '0 9 * * *' },
    { label: '工作日 09:30', expr: '30 9 * * 1-5' },
    { label: '每周一 08:00', expr: '0 8 * * 1' }
  ];

  /* ==========================================================================
     Shared Pure Helpers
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

  function deepClone(obj) {
    if (obj === undefined) return undefined;
    try {
      return JSON.parse(JSON.stringify(obj));
    } catch (_) {
      return obj;
    }
  }

  function shellSingleQuote(str) {
    return "'" + String(str == null ? '' : str).replace(/'/g, "'\\''") + "'";
  }

  function tryParseJson(text) {
    try {
      return { ok: true, value: JSON.parse(text), error: null };
    } catch (err) {
      return { ok: false, value: null, error: err && err.message ? err.message : 'JSON 语法错误' };
    }
  }

  function isPlainObject(val) {
    return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
  }

  function resolveSchemaType(propSchema) {
    if (!propSchema || typeof propSchema !== 'object') return 'string';
    if (Array.isArray(propSchema.enum) && propSchema.enum.length > 0) return 'enum';
    var t = propSchema.type;
    if (Array.isArray(t)) {
      var nonNull = t.filter(function (x) { return x !== 'null'; });
      t = nonNull[0] || 'string';
    }
    if (t === 'boolean' || t === 'number' || t === 'integer' || t === 'object' || t === 'array' || t === 'string') {
      return t;
    }
    if (propSchema.properties) return 'object';
    if (propSchema.items) return 'array';
    return 'string';
  }

  function isLongTextField(key, propSchema) {
    if (propSchema && (propSchema.format === 'textarea' || propSchema.format === 'multiline' || (Number(propSchema.maxLength) || 0) > 120)) {
      return true;
    }
    return /(sql|content|body|text|code|script|markdown|prompt|payload|message|template|diff|html|yaml)/i.test(String(key || ''));
  }

  function getSchemaInfo(tool) {
    var schema = (tool && tool.inputSchema && typeof tool.inputSchema === 'object') ? tool.inputSchema : {};
    var props = isPlainObject(schema.properties) ? schema.properties : {};
    var reqList = Array.isArray(schema.required) ? schema.required : [];
    var requiredMap = {};
    reqList.forEach(function (k) { requiredMap[k] = true; });
    var keys = Object.keys(props);
    return { schema: schema, props: props, keys: keys, requiredMap: requiredMap };
  }

  function buildDefaultArgsFromSchema(tool) {
    var info = getSchemaInfo(tool);
    var out = {};
    info.keys.forEach(function (key) {
      var prop = info.props[key] || {};
      var kind = resolveSchemaType(prop);
      if (prop.default !== undefined) {
        out[key] = deepClone(prop.default);
      } else if (kind === 'enum' && info.requiredMap[key] && Array.isArray(prop.enum) && prop.enum.length > 0) {
        out[key] = prop.enum[0];
      } else if (kind === 'boolean' && info.requiredMap[key]) {
        out[key] = false;
      } else if (kind === 'object' && info.requiredMap[key]) {
        out[key] = {};
      } else if (kind === 'array' && info.requiredMap[key]) {
        out[key] = [];
      }
    });
    return out;
  }

  function countAllTools(state) {
    var mcps = (state && Array.isArray(state.mcps)) ? state.mcps : [];
    var total = 0;
    for (var i = 0; i < mcps.length; i++) {
      var m = mcps[i];
      if (!m) continue;
      if (Array.isArray(m.tools) && m.tools.length > 0) {
        total += m.tools.length;
      } else if (typeof m.toolsCount === 'number' && m.toolsCount > 0) {
        total += m.toolsCount;
      }
    }
    return total;
  }

  function mcpStatusMeta(status) {
    if (status === 'running') return { tone: 'emerald', label: '运行中' };
    if (status === 'degraded') return { tone: 'amber', label: '告警' };
    if (status === 'deploying') return { tone: 'cyan', label: '部署中' };
    return { tone: 'rose', label: '已停止' };
  }

  function serverStatusTone(agentState) {
    if (agentState === 'ready') return 'emerald';
    if (agentState === 'bare' || agentState === 'degraded') return 'amber';
    return 'rose';
  }

  function formatCronSchedule(job) {
    if (!job) return '未设置';
    if (job.scheduleType === 'cron') {
      return 'Cron · ' + (job.cronExpr || '0 * * * *');
    }
    var mins = Math.max(1, Number(job.intervalMinutes) || 60);
    if (mins >= 1440 && mins % 1440 === 0) {
      var days = mins / 1440;
      return days === 1 ? '每 24 小时' : ('每 ' + days + ' 天');
    }
    if (mins >= 60 && mins % 60 === 0) {
      return '每 ' + (mins / 60) + ' 小时';
    }
    return '每 ' + mins + ' 分钟';
  }

  function formatTimeHms(isoString) {
    if (!isoString) return '--:--:--';
    var d = new Date(isoString);
    if (isNaN(d.getTime())) return String(isoString);
    return (
      String(d.getHours()).padStart(2, '0') + ':' +
      String(d.getMinutes()).padStart(2, '0') + ':' +
      String(d.getSeconds()).padStart(2, '0')
    );
  }

  function buildStreamableCurl(adapter, server, mcp, toolName, argsObj) {
    var slug = (mcp && (mcp.slug || mcp.name)) || 'mcp-service';
    var rawEndpoint = (mcp && mcp.endpointUrl) ||
      (adapter && typeof adapter.getMcpExposedUrl === 'function' ? adapter.getMcpExposedUrl(server, slug) : '') ||
      ('https://127.0.0.1:8443/mcp/' + slug);
    var endpoint = String(rawEndpoint).replace(/\/sse\/?$/i, '');
    var isSelfHost = Boolean(server && (server.isSelfHost || server.id === 'srv-self-host'));
    var gwToken = (isSelfHost && global.MCPRelay && global.MCPRelay.gatewayInfo && global.MCPRelay.gatewayInfo.gatewayToken)
      ? String(global.MCPRelay.gatewayInfo.gatewayToken)
      : '';
    var token = (server && server.token) ? server.token : (gwToken || 'YOUR_MCP_RELAY_TOKEN');
    var rpcPayload = {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: toolName,
        arguments: isPlainObject(argsObj) ? argsObj : {}
      }
    };
    var bodyStr = JSON.stringify(rpcPayload, null, 2);
    return [
      'curl -sS -X POST ' + shellSingleQuote(endpoint) + ' \\',
      '  -H "Content-Type: application/json" \\',
      '  -H "Accept: application/json, text/event-stream" \\',
      '  -H ' + shellSingleQuote('Authorization: Bearer ' + token) + ' \\',
      '  -d ' + shellSingleQuote(bodyStr)
    ].join('\n');
  }

  function extractFormattedResponse(result, errorMsg) {
    var envelope = '';
    if (result !== null && result !== undefined) {
      try {
        envelope = JSON.stringify(result, null, 2);
      } catch (_) {
        envelope = String(result);
      }
    }

    if (errorMsg) {
      return {
        blocks: [{ kind: 'error', label: 'ERROR', text: String(errorMsg) }],
        envelope: envelope || JSON.stringify({ ok: false, error: errorMsg }, null, 2),
        copyPayload: String(errorMsg)
      };
    }

    if (result && Array.isArray(result.content) && result.content.length > 0) {
      var blocks = [];
      var copyParts = [];
      result.content.forEach(function (item, idx) {
        if (!item || typeof item !== 'object') {
          var raw = String(item == null ? '' : item);
          blocks.push({ kind: 'text', label: 'TEXT', text: raw });
          copyParts.push(raw);
          return;
        }
        if (item.type === 'text' && typeof item.text === 'string') {
          var trimmed = item.text.trim();
          if ((trimmed.charAt(0) === '{' || trimmed.charAt(0) === '[') && trimmed.length <= 512 * 1024) {
            var parsed = tryParseJson(trimmed);
            if (parsed.ok) {
              var pretty = JSON.stringify(parsed.value, null, 2);
              blocks.push({
                kind: 'json',
                label: result.content.length > 1 ? ('JSON #' + (idx + 1)) : 'JSON',
                text: pretty
              });
              copyParts.push(pretty);
              return;
            }
          }
          blocks.push({
            kind: 'text',
            label: result.content.length > 1 ? ('TEXT #' + (idx + 1)) : 'TEXT / MARKDOWN',
            text: item.text
          });
          copyParts.push(item.text);
          return;
        }
        var serialized = JSON.stringify(item, null, 2);
        blocks.push({
          kind: 'json',
          label: String(item.type || 'CONTENT').toUpperCase(),
          text: serialized
        });
        copyParts.push(serialized);
      });
      return {
        blocks: blocks,
        envelope: envelope,
        copyPayload: copyParts.join('\n\n')
      };
    }

    return {
      blocks: [{ kind: 'json', label: 'JSON', text: envelope || '{}' }],
      envelope: envelope || '{}',
      copyPayload: envelope || '{}'
    };
  }

  function formatOutputPreview(rawOutput) {
    var str = String(rawOutput || '').trim();
    if (!str) return '(无输出内容)';
    if (str.charAt(0) === '{' || str.charAt(0) === '[') {
      var parsed = tryParseJson(str);
      if (parsed.ok) {
        return JSON.stringify(parsed.value, null, 2);
      }
    }
    return str;
  }

  function summarizeArgsInline(argsObj) {
    if (!isPlainObject(argsObj)) return '{}';
    var keys = Object.keys(argsObj);
    if (keys.length === 0) return '{}';
    try {
      var txt = JSON.stringify(argsObj);
      return txt.length > 96 ? (txt.slice(0, 93) + '...') : txt;
    } catch (_) {
      return '{...}';
    }
  }

  /* ==========================================================================
     Scoped Stitch v2 Minimalist Styles (Dark + Daylight Light Compatible)
     ========================================================================== */

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.pg-page { width: 100%; max-width: 1260px; margin: 0 auto; display: flex; flex-direction: column; gap: 22px; }',

      /* Borderless 4-Metric Strip (Stitch v2) */
      '.pg-metric-strip { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); padding: 6px 0 18px; border-bottom: 1px solid var(--border-subtle); }',
      '@media (max-width: 860px) { .pg-metric-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 16px; } }',
      '.pg-metric-item { padding: 4px 20px; border-left: 1px solid var(--border-subtle); min-width: 0; }',
      '.pg-metric-item:first-child { padding-left: 0; border-left: none; }',
      '.pg-metric-label { font-size: 12px; color: var(--text-muted); margin-bottom: 8px; }',
      '.pg-metric-val { font-family: var(--font-display); font-size: 26px; font-weight: 600; color: var(--text-primary); font-variant-numeric: tabular-nums; line-height: 1.15; display: flex; align-items: baseline; gap: 6px; }',
      '.pg-metric-val.is-accent { color: var(--accent); }',
      '.pg-metric-val.is-emerald { color: var(--emerald); }',
      '.pg-metric-val.is-amber { color: var(--amber); }',
      '.pg-metric-val.is-rose { color: var(--rose); }',
      '.pg-metric-sub { font-size: 11.5px; color: var(--text-muted); font-family: var(--font-mono); margin-top: 5px; }',

      /* Horizontal Underline Sub-Tabs */
      '.pg-tabs-bar { display: flex; align-items: center; justify-content: space-between; gap: 14px; border-bottom: 1px solid var(--border-default); flex-wrap: wrap; }',
      '.pg-tabs-list { display: flex; align-items: center; gap: 6px; }',
      '.pg-tab-btn { position: relative; padding: 10px 14px; font-size: 13.5px; font-weight: 500; color: var(--text-secondary); display: inline-flex; align-items: center; gap: 8px; border-bottom: 2px solid transparent; margin-bottom: -1px; transition: color 140ms ease, border-color 140ms ease; white-space: nowrap; }',
      '.pg-tab-btn:hover { color: var(--text-primary); }',
      '.pg-tab-btn.is-active { color: var(--accent); border-bottom-color: var(--accent); }',
      '.pg-tab-count { font-family: var(--font-mono); font-size: 11px; padding: 1px 7px; border-radius: 9999px; background: var(--bg-elevated); color: var(--text-secondary); border: 1px solid var(--border-subtle); }',
      '.pg-tab-btn.is-active .pg-tab-count { background: var(--accent-soft); color: var(--accent); border-color: var(--accent-border); }',
      '.pg-tabs-meta { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; color: var(--text-muted); padding-bottom: 8px; }',

      /* Pane Visibility */
      '.pg-pane { display: flex; flex-direction: column; gap: 22px; min-width: 0; }',
      '.pg-pane.is-hidden { display: none !important; }',

      /* Playground 2-Column Split */
      '.pg-workspace { display: grid; grid-template-columns: 300px minmax(0, 1fr); gap: 22px; align-items: start; }',
      '@media (max-width: 980px) { .pg-workspace { grid-template-columns: 1fr; } }',

      /* Left Tool Navigator */
      '.pg-nav-card { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; display: flex; flex-direction: column; overflow: hidden; }',
      'html[data-theme="light"] .pg-nav-card, html[data-theme="light"] .pg-panel, html[data-theme="light"] .pg-cron-card { box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }',
      '.pg-nav-head { padding: 14px; border-bottom: 1px solid var(--border-subtle); display: flex; flex-direction: column; gap: 10px; }',
      '.pg-search-wrap { position: relative; width: 100%; }',
      '.pg-search-wrap .material-symbols-outlined { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); font-size: 16px; color: var(--text-muted); pointer-events: none; }',
      '.pg-search-wrap .wb-input { width: 100%; height: 36px; padding-left: 34px; }',
      '.pg-nav-summary { display: flex; align-items: center; justify-content: space-between; font-size: 11.5px; color: var(--text-muted); font-family: var(--font-mono); padding: 0 2px; }',
      '.pg-nav-body { max-height: 680px; overflow-y: auto; padding: 10px; display: flex; flex-direction: column; gap: 12px; }',
      '.pg-nav-group { display: flex; flex-direction: column; gap: 4px; }',
      '.pg-nav-group-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 6px 8px; border-radius: 7px; background: var(--bg-inset); border: 1px solid var(--border-subtle); }',
      '.pg-nav-group-id { display: flex; align-items: center; gap: 7px; min-width: 0; flex: 1; }',
      '.pg-nav-group-titles { min-width: 0; display: flex; flex-direction: column; gap: 1px; }',
      '.pg-nav-mcp-name { font-family: var(--font-mono); font-size: 12px; font-weight: 600; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.pg-nav-srv-name { font-size: 10.5px; color: var(--text-muted); font-family: var(--font-mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.pg-nav-group-right { display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0; }',
      '.pg-nav-count { font-family: var(--font-mono); font-size: 10.5px; padding: 1px 6px; border-radius: 9999px; background: var(--bg-elevated); color: var(--text-secondary); }',
      '.pg-nav-refresh-btn { width: 24px; height: 24px; border-radius: 5px; display: inline-flex; align-items: center; justify-content: center; color: var(--text-muted); transition: background 120ms ease, color 120ms ease; }',
      '.pg-nav-refresh-btn:hover { background: var(--bg-elevated); color: var(--accent); }',
      '.pg-nav-refresh-btn:disabled { opacity: 0.5; cursor: wait; }',
      '.pg-nav-tools { display: flex; flex-direction: column; gap: 2px; padding-left: 4px; }',
      '.pg-tool-item { width: 100%; text-align: left; padding: 8px 10px; border-radius: 7px; border: 1px solid transparent; display: flex; flex-direction: column; gap: 3px; transition: background 120ms ease, border-color 120ms ease; }',
      '.pg-tool-item:hover { background: var(--bg-elevated); }',
      '.pg-tool-item.is-active { background: var(--accent-soft); border-color: var(--accent-border); }',
      '.pg-tool-item-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }',
      '.pg-tool-item-name { font-family: var(--font-mono); font-size: 12px; font-weight: 500; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.pg-tool-item.is-active .pg-tool-item-name { color: var(--accent); font-weight: 600; }',
      '.pg-tool-item-req { font-family: var(--font-mono); font-size: 10px; color: var(--text-muted); flex-shrink: 0; }',
      '.pg-tool-item-desc { font-size: 11.5px; color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.pg-nav-empty-mcp { padding: 8px 10px; font-size: 11.5px; color: var(--text-muted); display: flex; align-items: center; justify-content: space-between; gap: 8px; }',

      /* Right Column & Panels */
      '.pg-main-col { display: flex; flex-direction: column; gap: 20px; min-width: 0; }',
      '.pg-panel { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 24px 26px; display: flex; flex-direction: column; gap: 18px; min-width: 0; }',
      '.pg-panel-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; flex-wrap: wrap; }',
      '.pg-panel-head-left { display: flex; flex-direction: column; gap: 6px; min-width: 0; flex: 1; }',
      '.pg-tool-title-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }',
      '.pg-tool-title { font-family: var(--font-mono); font-size: 16.5px; font-weight: 600; color: var(--text-primary); word-break: break-word; }',
      '.pg-tool-desc { font-size: 13px; color: var(--text-secondary); line-height: 1.55; }',
      '.pg-stopped-banner { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 10px 14px; border-radius: 8px; background: var(--amber-soft); border: 1px solid var(--amber-border); color: var(--amber); font-size: 12.5px; }',

      /* Dynamic Schema Form */
      '.pg-schema-form { display: flex; flex-direction: column; gap: 16px; }',
      '.pg-schema-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }',
      '@media (max-width: 720px) { .pg-schema-grid { grid-template-columns: 1fr; } }',
      '.pg-param-field { display: flex; flex-direction: column; gap: 7px; min-width: 0; }',
      '.pg-param-field.is-wide { grid-column: 1 / -1; }',
      '.pg-param-label-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }',
      '.pg-param-name { font-family: var(--font-mono); font-size: 12.5px; font-weight: 500; color: var(--text-primary); display: inline-flex; align-items: center; gap: 4px; }',
      '.pg-req-star { color: var(--rose); font-weight: 700; }',
      '.pg-type-pill { font-family: var(--font-mono); font-size: 10.5px; padding: 1px 7px; border-radius: 4px; background: var(--bg-inset); border: 1px solid var(--border-subtle); color: var(--text-muted); }',
      '.pg-param-desc { font-size: 11.5px; color: var(--text-muted); line-height: 1.45; }',
      '.pg-param-field .wb-input, .pg-param-field .wb-select { height: 38px; }',
      '.pg-param-field .wb-textarea { min-height: 88px; font-size: 12.5px; }',
      '.pg-param-field.is-invalid .wb-input, .pg-param-field.is-invalid .wb-select, .pg-param-field.is-invalid .wb-textarea { border-color: var(--rose); box-shadow: 0 0 0 2px var(--rose-soft); }',
      '.pg-bool-row { display: flex; align-items: center; gap: 10px; height: 38px; padding: 0 12px; border-radius: var(--radius-sm); background: var(--bg-inset); border: 1px solid var(--border-default); }',
      '.pg-bool-val { font-family: var(--font-mono); font-size: 12.5px; color: var(--text-secondary); }',
      '.pg-no-params { padding: 14px 16px; border-radius: 8px; background: var(--bg-inset); border: 1px solid var(--border-subtle); display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; font-size: 12.5px; color: var(--text-secondary); }',

      /* Raw JSON Editor */
      '.pg-json-wrap { display: flex; flex-direction: column; gap: 8px; }',
      '.pg-json-editor { width: 100%; min-height: 170px; font-family: var(--font-mono); font-size: 12.5px; line-height: 1.6; tab-size: 2; }',
      '.pg-json-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; font-size: 12px; }',
      '.pg-json-status { display: inline-flex; align-items: center; gap: 6px; font-family: var(--font-mono); font-size: 11.5px; }',
      '.pg-json-status.is-ok { color: var(--emerald); }',
      '.pg-json-status.is-err { color: var(--rose); }',

      /* Runner Action Bar */
      '.pg-action-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding-top: 14px; border-top: 1px solid var(--border-subtle); }',
      '.pg-action-left, .pg-action-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',

      /* Response Panel */
      '.pg-resp-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.pg-resp-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.pg-resp-title { font-family: var(--font-display); font-size: 14.5px; font-weight: 600; color: var(--text-primary); }',
      '.pg-resp-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.pg-output-blocks { display: flex; flex-direction: column; gap: 12px; }',
      '.pg-output-block { border-radius: 9px; background: var(--bg-inset); border: 1px solid var(--border-default); overflow: hidden; }',
      '.pg-output-block.is-error { border-color: var(--rose-border); background: var(--rose-soft); }',
      '.pg-output-block-bar { display: flex; align-items: center; justify-content: space-between; padding: 6px 12px; border-bottom: 1px solid var(--border-subtle); font-family: var(--font-mono); font-size: 10.5px; color: var(--text-muted); }',
      '.pg-output-pre { margin: 0; padding: 14px 16px; font-family: var(--font-mono); font-size: 12px; line-height: 1.65; color: var(--text-primary); overflow-x: auto; max-height: 380px; overflow-y: auto; white-space: pre-wrap; word-break: break-word; }',
      '.pg-output-block.is-error .pg-output-pre { color: var(--rose); }',
      '.pg-resp-idle { padding: 28px 16px; border-radius: 9px; background: var(--bg-inset); border: 1px dashed var(--border-default); text-align: center; font-size: 12.5px; color: var(--text-muted); display: flex; flex-direction: column; align-items: center; gap: 6px; }',

      /* History Strip */
      '.pg-history-list { display: flex; flex-direction: column; gap: 6px; max-height: 300px; overflow-y: auto; }',
      '.pg-history-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 12px; border-radius: 8px; background: var(--bg-inset); border: 1px solid var(--border-subtle); transition: border-color 120ms ease; cursor: pointer; }',
      '.pg-history-row:hover { border-color: var(--border-strong); }',
      '.pg-history-main { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1; }',
      '.pg-history-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.pg-history-tool { font-family: var(--font-mono); font-size: 12px; font-weight: 500; color: var(--text-primary); }',
      '.pg-history-args { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.pg-history-right { display: flex; align-items: center; gap: 10px; flex-shrink: 0; }',
      '.pg-history-meta { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); text-align: right; white-space: nowrap; }',

      /* Cron Toolbar & Cards */
      '.pg-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.pg-toolbar-left { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 240px; flex-wrap: wrap; }',
      '.pg-toolbar-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.pg-toolbar .wb-select { width: auto; min-width: 140px; height: 36px; flex-shrink: 0; }',
      '.pg-cron-search-wrap { flex: 1; min-width: 190px; max-width: 300px; }',

      '.pg-cron-list { display: flex; flex-direction: column; gap: 16px; }',
      '.pg-cron-card { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 24px 26px; display: flex; flex-direction: column; gap: 16px; transition: border-color 140ms ease; }',
      '.pg-cron-card:hover { border-color: var(--border-strong); }',
      '.pg-cron-card.is-paused { opacity: 0.78; }',
      '.pg-cron-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; flex-wrap: wrap; }',
      '.pg-cron-head-left { display: flex; flex-direction: column; gap: 8px; min-width: 0; flex: 1; }',
      '.pg-cron-title-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }',
      '.pg-cron-name { font-family: var(--font-display); font-size: 15.5px; font-weight: 600; color: var(--text-primary); }',
      '.pg-cron-desc { font-size: 12.5px; color: var(--text-secondary); line-height: 1.55; }',
      '.pg-cron-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; flex-shrink: 0; }',

      /* Pipeline Chips */
      '.pg-pipeline { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 12px 14px; border-radius: 9px; background: var(--bg-inset); border: 1px solid var(--border-subtle); }',
      '.pg-step-chip { display: inline-flex; align-items: center; gap: 7px; padding: 5px 10px; border-radius: 7px; background: var(--bg-card); border: 1px solid var(--border-default); font-family: var(--font-mono); font-size: 11.5px; color: var(--text-primary); transition: border-color 120ms ease, color 120ms ease; }',
      '.pg-step-chip:hover { border-color: var(--accent-border); color: var(--accent); }',
      '.pg-step-idx { display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border-radius: 4px; background: var(--accent-soft); color: var(--accent); font-size: 10.5px; font-weight: 600; }',
      '.pg-step-arrow { color: var(--text-muted); font-size: 15px; }',

      /* Cron Telemetry Footer & Output Preview */
      '.pg-cron-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding-top: 12px; border-top: 1px solid var(--border-subtle); font-size: 12px; color: var(--text-secondary); }',
      '.pg-cron-stats { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; font-family: var(--font-mono); font-size: 11.5px; }',
      '.pg-cron-output-box { border-radius: 9px; background: var(--bg-inset); border: 1px solid var(--border-default); overflow: hidden; }',
      '.pg-cron-output-bar { display: flex; align-items: center; justify-content: space-between; padding: 6px 12px; border-bottom: 1px solid var(--border-subtle); font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); }',
      '.pg-cron-output-pre { margin: 0; padding: 12px 14px; font-family: var(--font-mono); font-size: 11.5px; line-height: 1.6; color: var(--text-primary); max-height: 220px; overflow: auto; white-space: pre-wrap; word-break: break-word; }',

      /* Empty State */
      '.pg-empty { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 54px 24px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 14px; }',
      '.pg-empty-icon { width: 48px; height: 48px; border-radius: 12px; background: var(--accent-soft); border: 1px solid var(--accent-border); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; }',
      '.pg-empty-title { font-family: var(--font-display); font-size: 16px; font-weight: 600; color: var(--text-primary); }',
      '.pg-empty-desc { font-size: 13px; color: var(--text-secondary); max-width: 500px; line-height: 1.6; }',
      '.pg-empty-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: center; margin-top: 4px; }',

      /* Cron Modal Builder */
      '.pg-modal-form { display: flex; flex-direction: column; gap: 16px; }',
      '.pg-modal-row-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }',
      '@media (max-width: 640px) { .pg-modal-row-2 { grid-template-columns: 1fr; } }',
      '.pg-modal-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }',
      '.pg-modal-field label { font-size: 12px; font-weight: 500; color: var(--text-secondary); display: flex; align-items: center; justify-content: space-between; gap: 6px; }',
      '.pg-modal-field .wb-input, .pg-modal-field .wb-select { height: 38px; }',
      '.pg-sched-box { padding: 14px 16px; border-radius: 10px; background: var(--bg-inset); border: 1px solid var(--border-subtle); display: flex; flex-direction: column; gap: 12px; }',
      '.pg-preset-chips { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
      '.pg-preset-chip { height: 26px; padding: 0 10px; border-radius: 6px; font-family: var(--font-mono); font-size: 11px; color: var(--text-secondary); background: var(--bg-card); border: 1px solid var(--border-default); transition: all 120ms ease; }',
      '.pg-preset-chip:hover { border-color: var(--accent-border); color: var(--accent); background: var(--accent-soft); }',
      '.pg-steps-header { display: flex; align-items: center; justify-content: space-between; gap: 10px; }',
      '.pg-steps-list { display: flex; flex-direction: column; gap: 12px; }',
      '.pg-step-card { padding: 14px 16px; border-radius: 10px; background: var(--bg-inset); border: 1px solid var(--border-default); display: flex; flex-direction: column; gap: 12px; }',
      '.pg-step-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
      '.pg-step-card-actions { display: inline-flex; align-items: center; gap: 4px; }',
      '.pg-modal-footer { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding-top: 12px; border-top: 1px solid var(--border-subtle); }'
    ].join('\n');
    document.head.appendChild(style);
  }

  /* ==========================================================================
     Page Registration
     ========================================================================== */

  global.MCPRelay.registerPage({
    id: 'playground',
    group: 'extensions',
    title: '调试与编排',
    enTitle: 'MCP Playground & Cron',
    description: '交互式调试远程 MCP 工具、自动生成参数表单并编排多步骤定时任务',
    icon: 'science',
    order: 40,
    shortcut: '7',
    badge: function (state) {
      var jobs = (state && Array.isArray(state.cronJobs)) ? state.cronJobs : [];
      var enabled = jobs.filter(function (j) { return j && j.enabled; }).length;
      if (enabled > 0) {
        return { text: enabled + ' Cron', tone: 'cyan' };
      }
      var tools = countAllTools(state);
      return { text: String(tools), tone: tools > 0 ? 'cyan' : 'neutral' };
    },
    headerActions: function () {
      var actions = [
        {
          id: 'pg-new-cron',
          label: '新建定时任务',
          icon: 'add',
          variant: 'ghost',
          onClick: function () {
            if (activeApi) activeApi.openCronModal(null);
          }
        }
      ];
      if (lastTabMemory === 'playground') {
        actions.push({
          id: 'pg-run-current',
          label: '执行当前工具',
          icon: 'play_arrow',
          variant: 'primary',
          onClick: function () {
            if (activeApi) activeApi.runCurrentTool();
          }
        });
      }
      return actions;
    },

    mount: function (container, ctx) {
      injectStyles();

      var isUnmounted = false;
      var initialTab = (ctx.routeParams && ctx.routeParams.tab === 'cron') ? 'cron' : 'playground';
      lastTabMemory = initialTab;

      var uiState = {
        activeTab: initialTab,         // 'playground' | 'cron'
        navSearch: '',
        selectedMcpId: (ctx.routeParams && ctx.routeParams.mcpId) || null,
        selectedToolName: (ctx.routeParams && ctx.routeParams.toolName) || null,
        inputMode: 'form',             // 'form' | 'json'
        formValues: {},
        complexRawText: {},
        complexErrors: {},
        missingRequiredKeys: {},
        rawJsonText: '{}',
        rawJsonError: null,
        runningTool: false,
        inspectingMcpIds: {},
        responseView: 'formatted',     // 'formatted' | 'envelope'
        lastResponse: null,            // { status: 'ok'|'tool_error'|'error', latencyMs, ts, toolName, mcpName, serverName, result, error }
        // Cron state
        cronServerFilter: 'all',
        cronStatusFilter: 'all',
        cronSearch: '',
        syncingCron: false,
        runningCronIds: {},
        expandedCronOutputs: {},
        // Internal layout tracking
        playgroundWasEmpty: null,
        lastServersSignature: '',
        lastSelectedMcpStatus: null
      };

      function getState() {
        return ctx.store.getState();
      }

      function findServer(state, serverId) {
        return (state.servers || []).find(function (s) { return s.id === serverId; }) || null;
      }

      function findMcp(state, mcpId) {
        return (state.mcps || []).find(function (m) { return m.id === mcpId; }) || null;
      }

      function findByDataAttr(root, attr, value) {
        if (!root) return null;
        var nodes = root.querySelectorAll('[' + attr + ']');
        for (var i = 0; i < nodes.length; i++) {
          if (nodes[i].getAttribute(attr) === value) return nodes[i];
        }
        return null;
      }

      function findSelectedContext(state) {
        var mcp = findMcp(state, uiState.selectedMcpId);
        if (!mcp) return { server: null, mcp: null, tool: null };
        var server = findServer(state, mcp.serverId);
        var tools = Array.isArray(mcp.tools) ? mcp.tools : [];
        var tool = tools.find(function (t) { return t && t.name === uiState.selectedToolName; }) || null;
        return { server: server, mcp: mcp, tool: tool };
      }

      function loadToolIntoRunner(mcp, tool, presetArgs) {
        uiState.selectedMcpId = mcp ? mcp.id : null;
        uiState.selectedToolName = tool ? tool.name : null;
        var baseArgs = presetArgs && isPlainObject(presetArgs)
          ? deepClone(presetArgs)
          : buildDefaultArgsFromSchema(tool);
        uiState.formValues = deepClone(baseArgs);
        uiState.complexRawText = {};
        uiState.complexErrors = {};
        uiState.missingRequiredKeys = {};

        var info = getSchemaInfo(tool);
        info.keys.forEach(function (k) {
          var kind = resolveSchemaType(info.props[k]);
          if (kind === 'object' || kind === 'array') {
            if (baseArgs[k] !== undefined) {
              uiState.complexRawText[k] = JSON.stringify(baseArgs[k], null, 2);
            } else {
              uiState.complexRawText[k] = '';
            }
          }
        });

        uiState.rawJsonText = JSON.stringify(baseArgs, null, 2);
        uiState.rawJsonError = null;
      }

      function ensureValidSelection(state) {
        var mcps = state.mcps || [];
        if (mcps.length === 0) {
          uiState.selectedMcpId = null;
          uiState.selectedToolName = null;
          return false;
        }
        var current = findSelectedContext(state);
        if (current.mcp && current.tool) {
          return false;
        }
        // If MCP exists and has tools, select its first tool
        if (current.mcp && Array.isArray(current.mcp.tools) && current.mcp.tools.length > 0) {
          loadToolIntoRunner(current.mcp, current.mcp.tools[0], null);
          return true;
        }
        // Otherwise prefer active server running MCP with tools -> any running MCP with tools -> any MCP with tools -> first MCP
        var activeSrvId = state.activeServerId;
        var candidates = [
          mcps.find(function (m) { return m.serverId === activeSrvId && m.status === 'running' && Array.isArray(m.tools) && m.tools.length > 0; }),
          mcps.find(function (m) { return m.status === 'running' && Array.isArray(m.tools) && m.tools.length > 0; }),
          mcps.find(function (m) { return Array.isArray(m.tools) && m.tools.length > 0; }),
          mcps[0]
        ];
        var picked = candidates.find(Boolean);
        if (picked) {
          var firstTool = Array.isArray(picked.tools) && picked.tools.length > 0 ? picked.tools[0] : null;
          loadToolIntoRunner(picked, firstTool, null);
          return true;
        }
        return false;
      }

      function buildCleanArgsFromForm(tool, options) {
        var strict = Boolean(options && options.strict);
        var info = getSchemaInfo(tool);
        var args = {};
        var missing = [];
        var parseErr = null;

        // Carry forward any custom extra keys entered in JSON mode
        Object.keys(uiState.formValues || {}).forEach(function (k) {
          if (!Object.prototype.hasOwnProperty.call(info.props, k) && uiState.formValues[k] !== undefined) {
            args[k] = deepClone(uiState.formValues[k]);
          }
        });

        info.keys.forEach(function (key) {
          var prop = info.props[key] || {};
          var kind = resolveSchemaType(prop);
          var isReq = Boolean(info.requiredMap[key]);
          var val = uiState.formValues[key];

          if (kind === 'object' || kind === 'array') {
            var rawStr = Object.prototype.hasOwnProperty.call(uiState.complexRawText, key)
              ? String(uiState.complexRawText[key] || '')
              : (val !== undefined ? JSON.stringify(val, null, 2) : '');
            var trimmed = rawStr.trim();
            if (!trimmed) {
              if (isReq) missing.push(key);
              return;
            }
            var parsed = tryParseJson(trimmed);
            if (!parsed.ok) {
              uiState.complexErrors[key] = parsed.error;
              if (!parseErr) parseErr = '字段 "' + key + '" 不是合法 JSON：' + parsed.error;
              return;
            }
            if (kind === 'array' && !Array.isArray(parsed.value)) {
              uiState.complexErrors[key] = '期望 JSON 数组 [...]';
              if (!parseErr) parseErr = '字段 "' + key + '" 需要 JSON 数组格式';
              return;
            }
            if (kind === 'object' && !isPlainObject(parsed.value)) {
              uiState.complexErrors[key] = '期望 JSON 对象 {...}';
              if (!parseErr) parseErr = '字段 "' + key + '" 需要 JSON 对象格式';
              return;
            }
            uiState.complexErrors[key] = null;
            args[key] = parsed.value;
            return;
          }

          if (kind === 'boolean') {
            if (val !== undefined) {
              args[key] = Boolean(val);
            } else if (isReq) {
              args[key] = false;
            }
            return;
          }

          if (kind === 'number' || kind === 'integer') {
            if (val === '' || val === undefined || val === null) {
              if (isReq) missing.push(key);
              return;
            }
            var num = Number(val);
            if (!isFinite(num)) {
              if (!parseErr) parseErr = '字段 "' + key + '" 必须为有效数字';
              return;
            }
            args[key] = kind === 'integer' ? Math.trunc(num) : num;
            return;
          }

          if (kind === 'enum') {
            if (val === '' || val === undefined || val === null) {
              if (isReq) missing.push(key);
              return;
            }
            args[key] = val;
            return;
          }

          // Default string
          if (val === undefined || val === null || val === '') {
            if (isReq) missing.push(key);
            return;
          }
          args[key] = String(val);
        });

        if (strict && parseErr) {
          return { ok: false, args: args, error: parseErr, missing: missing };
        }
        if (strict && missing.length > 0) {
          return { ok: false, args: args, error: '请填写必填参数：' + missing.join(', '), missing: missing };
        }
        return { ok: !parseErr, args: args, error: parseErr, missing: missing };
      }

      function resolveCurrentArgs(tool, strict) {
        if (uiState.inputMode === 'json') {
          var raw = String(uiState.rawJsonText || '').trim() || '{}';
          var parsed = tryParseJson(raw);
          if (!parsed.ok) {
            return { ok: false, args: {}, error: '原始 JSON 语法错误：' + parsed.error, missing: [] };
          }
          if (!isPlainObject(parsed.value)) {
            return { ok: false, args: {}, error: '工具参数根节点必须为 JSON 对象 {...}', missing: [] };
          }
          return { ok: true, args: parsed.value, error: null, missing: [] };
        }
        return buildCleanArgsFromForm(tool, { strict: Boolean(strict) });
      }

      function syncRawJsonFromForm(tool) {
        var res = buildCleanArgsFromForm(tool, { strict: false });
        if (res.ok) {
          uiState.rawJsonText = JSON.stringify(res.args, null, 2);
          uiState.rawJsonError = null;
        }
      }

      function syncFormFromRawJson(tool, parsedObj) {
        uiState.formValues = deepClone(parsedObj);
        uiState.complexRawText = {};
        uiState.complexErrors = {};
        uiState.missingRequiredKeys = {};
        var info = getSchemaInfo(tool);
        info.keys.forEach(function (k) {
          var kind = resolveSchemaType(info.props[k]);
          if (kind === 'object' || kind === 'array') {
            uiState.complexRawText[k] = parsedObj[k] !== undefined ? JSON.stringify(parsedObj[k], null, 2) : '';
          }
        });
      }

      /* ---------------- Topbar Action Button Sync ---------------- */

      function syncTopbarRunButton() {
        var actionsHost = document.getElementById('wb-header-actions');
        if (!actionsHost) return;
        var runBtn = actionsHost.querySelector('[data-action-id="pg-run-current"]');
        if (uiState.activeTab === 'playground') {
          if (runBtn) {
            runBtn.style.display = '';
          } else {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'wb-btn wb-btn-sm wb-btn-primary';
            btn.setAttribute('data-action-id', 'pg-run-current');
            btn.innerHTML = '<span class="material-symbols-outlined">play_arrow</span><span>执行当前工具</span>';
            btn.addEventListener('click', function () {
              if (activeApi) activeApi.runCurrentTool();
            });
            actionsHost.appendChild(btn);
          }
        } else if (runBtn) {
          runBtn.style.display = 'none';
        }
      }

      /* ---------------- Rendering: Metrics & Tabs ---------------- */

      function renderMetricsSlot(state) {
        var slot = container.querySelector('#pg-metrics-slot');
        if (!slot) return;

        var totalTools = countAllTools(state);
        var mcpsCount = (state.mcps || []).length;
        var historyList = state.playgroundHistory || [];
        var cronJobs = state.cronJobs || [];
        var enabledCron = cronJobs.filter(function (j) { return j && j.enabled; }).length;

        var latestLatency = null;
        var latestOk = true;
        if (uiState.lastResponse && typeof uiState.lastResponse.latencyMs === 'number') {
          latestLatency = uiState.lastResponse.latencyMs;
          latestOk = uiState.lastResponse.status === 'ok';
        } else if (historyList.length > 0 && typeof historyList[0].latencyMs === 'number') {
          latestLatency = historyList[0].latencyMs;
          latestOk = Boolean(historyList[0].ok);
        }

        var latencyTone = '';
        if (latestLatency !== null) {
          latencyTone = !latestOk ? ' is-rose' : (latestLatency <= 120 ? ' is-emerald' : (latestLatency <= 500 ? ' is-amber' : ' is-rose'));
        }

        slot.innerHTML =
          '<div class="pg-metric-strip">' +
            '<div class="pg-metric-item">' +
              '<div class="pg-metric-label">可调试 MCP 工具总数</div>' +
              '<div class="pg-metric-val">' + totalTools + '</div>' +
              '<div class="pg-metric-sub">覆盖 ' + mcpsCount + ' 个实例 · ' + (state.servers || []).length + ' 台节点</div>' +
            '</div>' +
            '<div class="pg-metric-item">' +
              '<div class="pg-metric-label">历史调试次数</div>' +
              '<div class="pg-metric-val">' + historyList.length + '</div>' +
              '<div class="pg-metric-sub">' + (historyList.length > 0 ? ('最近 ' + ctx.ui.formatRelativeTime(historyList[0].ts)) : '暂无调试记录') + '</div>' +
            '</div>' +
            '<div class="pg-metric-item">' +
              '<div class="pg-metric-label">已启用定时任务</div>' +
              '<div class="pg-metric-val' + (enabledCron > 0 ? ' is-accent' : '') + '">' + enabledCron + ' <span style="font-size:15px;font-weight:500;color:var(--text-muted)">/ ' + cronJobs.length + '</span></div>' +
              '<div class="pg-metric-sub">多步骤自动编排流水线</div>' +
            '</div>' +
            '<div class="pg-metric-item">' +
              '<div class="pg-metric-label">最近调用延迟</div>' +
              '<div class="pg-metric-val' + latencyTone + '">' + (latestLatency !== null ? (latestLatency + '<span style="font-size:14px;font-weight:500;color:var(--text-muted)">ms</span>') : '—') + '</div>' +
              '<div class="pg-metric-sub">' + (latestLatency !== null ? (latestOk ? '200 OK · 响应正常' : '最近一次调用返回异常') : '等待发起首次调用') + '</div>' +
            '</div>' +
          '</div>';
      }

      function renderTabsSlot(state) {
        var slot = container.querySelector('#pg-tabs-slot');
        if (!slot) return;
        var totalTools = countAllTools(state);
        var cronCount = (state.cronJobs || []).length;
        var isLive = state.settings && state.settings.connectionMode === 'live';

        slot.innerHTML =
          '<div class="pg-tabs-bar">' +
            '<div class="pg-tabs-list" role="tablist">' +
              '<button type="button" role="tab" class="pg-tab-btn' + (uiState.activeTab === 'playground' ? ' is-active' : '') + '" data-pg-tab="playground" aria-selected="' + (uiState.activeTab === 'playground' ? 'true' : 'false') + '">' +
                '<span class="material-symbols-outlined" style="font-size:16px">science</span>' +
                '<span>工具实验室 Playground</span>' +
                '<span class="pg-tab-count">' + totalTools + '</span>' +
              '</button>' +
              '<button type="button" role="tab" class="pg-tab-btn' + (uiState.activeTab === 'cron' ? ' is-active' : '') + '" data-pg-tab="cron" aria-selected="' + (uiState.activeTab === 'cron' ? 'true' : 'false') + '">' +
                '<span class="material-symbols-outlined" style="font-size:16px">schedule</span>' +
                '<span>定时任务编排 Cron</span>' +
                '<span class="pg-tab-count">' + cronCount + '</span>' +
              '</button>' +
            '</div>' +
            '<div class="pg-tabs-meta">' +
              '<span class="wb-dot ' + (isLive ? 'wb-dot-emerald' : 'wb-dot-violet') + '"></span>' +
              '<span class="wb-mono">' + (isLive ? 'Live Agent RPC' : 'Mock Simulator') + '</span>' +
            '</div>' +
          '</div>';
      }

      /* ---------------- Rendering: Tab 1 Playground ---------------- */

      function ensurePlaygroundScaffold(state) {
        var pane = container.querySelector('#pg-playground-pane');
        if (!pane) return false;
        var isEmpty = (state.mcps || []).length === 0;
        if (uiState.playgroundWasEmpty === isEmpty) return false;

        // Avoid nuking if user somehow has focus inside playground
        var ae = document.activeElement;
        if (ae && pane.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) {
          return false;
        }

        uiState.playgroundWasEmpty = isEmpty;

        if (isEmpty) {
          var noServers = (state.servers || []).length === 0;
          pane.innerHTML =
            '<div class="pg-empty">' +
              '<div class="pg-empty-icon"><span class="material-symbols-outlined" style="font-size:24px">science</span></div>' +
              '<div class="pg-empty-title">' + (noServers ? '尚未配置服务器与 MCP 实例' : '当前暂无可调试的 MCP 实例') + '</div>' +
              '<div class="pg-empty-desc">' +
                (noServers
                  ? '请先在服务器配置页添加目标主机并部署 MCP 服务，或从模板市场一键装机后返回此处实时调试工具与编排定时任务。'
                  : '你已配置服务器节点，但尚未部署任何 MCP 服务。前往 MCP 部署中心上传本地服务，或通过模板市场一键部署。') +
              '</div>' +
              '<div class="pg-empty-actions">' +
                '<button type="button" class="wb-btn wb-btn-primary" data-pg-nav="mcp-hub">' +
                  '<span class="material-symbols-outlined">deployed_code</span>' +
                  '<span>前往 MCP 部署中心</span>' +
                '</button>' +
                '<button type="button" class="wb-btn" data-pg-nav="catalog">' +
                  '<span class="material-symbols-outlined">storefront</span>' +
                  '<span>模板市场与装机</span>' +
                '</button>' +
                (noServers
                  ? '<button type="button" class="wb-btn wb-btn-ghost" data-pg-nav="servers"><span class="material-symbols-outlined">dns</span><span>添加服务器节点</span></button>'
                  : '') +
              '</div>' +
            '</div>' +
            '<div id="pg-history-slot"></div>';
          return true;
        }

        pane.innerHTML =
          '<div class="pg-workspace">' +
            '<aside class="pg-nav-card">' +
              '<div class="pg-nav-head">' +
                '<div class="pg-search-wrap">' +
                  '<span class="material-symbols-outlined">search</span>' +
                  '<input type="text" class="wb-input" id="pg-tool-search" placeholder="搜索节点、MCP 或工具名..." value="' + esc(uiState.navSearch) + '" autocomplete="off" spellcheck="false" />' +
                '</div>' +
                '<div class="pg-nav-summary" id="pg-nav-summary"></div>' +
              '</div>' +
              '<div class="pg-nav-body" id="pg-nav-list-slot"></div>' +
            '</aside>' +
            '<div class="pg-main-col">' +
              '<div id="pg-runner-slot"></div>' +
              '<div id="pg-response-slot"></div>' +
              '<div id="pg-history-slot"></div>' +
            '</div>' +
          '</div>';

        var searchEl = pane.querySelector('#pg-tool-search');
        if (searchEl) {
          searchEl.addEventListener('input', function () {
            uiState.navSearch = searchEl.value;
            renderToolNavigator(getState());
          });
        }
        return true;
      }

      function renderToolNavigator(state) {
        var listSlot = container.querySelector('#pg-nav-list-slot');
        var sumSlot = container.querySelector('#pg-nav-summary');
        if (!listSlot) return;

        var mcps = state.mcps || [];
        var q = uiState.navSearch.trim().toLowerCase();
        var matchedToolsTotal = 0;
        var matchedGroups = 0;
        var htmlParts = [];

        mcps.forEach(function (mcp) {
          var srv = findServer(state, mcp.serverId);
          var srvName = srv ? srv.name : 'unknown-node';
          var tools = Array.isArray(mcp.tools) ? mcp.tools : [];
          var groupHay = (srvName + ' ' + mcp.name + ' ' + (mcp.slug || '')).toLowerCase();
          var groupMatched = !q || groupHay.indexOf(q) >= 0;

          var visibleTools = groupMatched
            ? tools
            : tools.filter(function (t) {
                var tHay = ((t && t.name) + ' ' + ((t && t.description) || '')).toLowerCase();
                return tHay.indexOf(q) >= 0;
              });

          if (q && !groupMatched && visibleTools.length === 0) {
            return;
          }

          matchedGroups++;
          matchedToolsTotal += visibleTools.length;

          var stMeta = mcpStatusMeta(mcp.status);
          var isInspecting = Boolean(uiState.inspectingMcpIds[mcp.id]);

          var toolsHtml;
          if (visibleTools.length === 0) {
            toolsHtml =
              '<div class="pg-nav-empty-mcp">' +
                '<span>' + (tools.length === 0 ? '暂未发现工具' : '无匹配工具') + '</span>' +
                '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-pg-inspect-mcp="' + esc(mcp.id) + '"' + (isInspecting ? ' disabled' : '') + '>' +
                  '<span>' + (isInspecting ? '探测中…' : '刷新能力') + '</span>' +
                '</button>' +
              '</div>';
          } else {
            toolsHtml = '<div class="pg-nav-tools">' + visibleTools.map(function (tool) {
              var isSelected = uiState.selectedMcpId === mcp.id && uiState.selectedToolName === tool.name;
              var reqCount = (tool.inputSchema && Array.isArray(tool.inputSchema.required)) ? tool.inputSchema.required.length : 0;
              return (
                '<button type="button" class="pg-tool-item' + (isSelected ? ' is-active' : '') + '" data-pg-select-mcp="' + esc(mcp.id) + '" data-pg-select-tool="' + esc(tool.name) + '">' +
                  '<div class="pg-tool-item-top">' +
                    '<span class="pg-tool-item-name">' + esc(tool.name) + '</span>' +
                    (reqCount > 0 ? '<span class="pg-tool-item-req">' + reqCount + ' req</span>' : '') +
                  '</div>' +
                  (tool.description ? '<div class="pg-tool-item-desc">' + esc(tool.description) + '</div>' : '') +
                '</button>'
              );
            }).join('') + '</div>';
          }

          htmlParts.push(
            '<div class="pg-nav-group">' +
              '<div class="pg-nav-group-head">' +
                '<div class="pg-nav-group-id">' +
                  '<span class="wb-dot wb-dot-' + stMeta.tone + '" title="' + esc(stMeta.label) + '"></span>' +
                  '<div class="pg-nav-group-titles">' +
                    '<span class="pg-nav-mcp-name" title="' + esc(mcp.name) + '">' + esc(mcp.name) + '</span>' +
                    '<span class="pg-nav-srv-name" title="' + esc(srvName) + '">' + esc(srvName) + '</span>' +
                  '</div>' +
                '</div>' +
                '<div class="pg-nav-group-right">' +
                  '<span class="pg-nav-count">' + tools.length + '</span>' +
                  '<button type="button" class="pg-nav-refresh-btn" data-pg-inspect-mcp="' + esc(mcp.id) + '" title="刷新能力 (tools/list)"' + (isInspecting ? ' disabled' : '') + '>' +
                    '<span class="material-symbols-outlined' + (isInspecting ? ' wb-spin' : '') + '" style="font-size:14px">refresh</span>' +
                  '</button>' +
                '</div>' +
              '</div>' +
              toolsHtml +
            '</div>'
          );
        });

        if (sumSlot) {
          sumSlot.innerHTML = '<span>' + matchedGroups + ' MCP · ' + matchedToolsTotal + ' 工具</span><span>跨节点全部</span>';
        }

        if (htmlParts.length === 0) {
          listSlot.innerHTML =
            '<div style="padding:28px 12px;text-align:center;color:var(--text-muted);font-size:12.5px">' +
              '未找到匹配「' + esc(uiState.navSearch) + '」的工具' +
            '</div>';
        } else {
          listSlot.innerHTML = htmlParts.join('');
        }
      }

      function renderSchemaFormBody(tool) {
        var info = getSchemaInfo(tool);
        if (info.keys.length === 0) {
          return (
            '<div class="pg-no-params">' +
              '<span>该工具未声明输入参数（将发送空对象 <code class="wb-mono">{}</code>）。</span>' +
              '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-pg-mode="json">' +
                '<span class="material-symbols-outlined" style="font-size:14px">code</span>' +
                '<span>切换原始 JSON 自定义</span>' +
              '</button>' +
            '</div>'
          );
        }

        var fieldsHtml = info.keys.map(function (key) {
          var prop = info.props[key] || {};
          var kind = resolveSchemaType(prop);
          var isReq = Boolean(info.requiredMap[key]);
          var isInvalid = Boolean(uiState.missingRequiredKeys[key] || uiState.complexErrors[key]);
          var val = uiState.formValues[key];
          var longField = kind === 'object' || kind === 'array' || (kind === 'string' && isLongTextField(key, prop));
          var wideClass = (longField || info.keys.length === 1) ? ' is-wide' : '';

          var defaultBadge = prop.default !== undefined
            ? '<span class="wb-hint wb-mono">默认: ' + esc(typeof prop.default === 'object' ? JSON.stringify(prop.default) : String(prop.default)) + '</span>'
            : '';

          var controlHtml = '';
          if (kind === 'enum') {
            var enumList = Array.isArray(prop.enum) ? prop.enum : [];
            var hasEnumMatch = val !== undefined && val !== null && val !== '' && enumList.some(function (optVal) {
              return String(val) === String(optVal);
            });
            controlHtml =
              '<select class="wb-select" data-pg-field="' + esc(key) + '" data-pg-kind="enum">' +
                (!isReq
                  ? '<option value=""' + (!hasEnumMatch ? ' selected' : '') + '>— 未设置 —</option>'
                  : (!hasEnumMatch ? '<option value="" selected disabled>— 请选择 —</option>' : '')) +
                enumList.map(function (optVal, idx) {
                  var selected = hasEnumMatch && String(val) === String(optVal);
                  return '<option value="' + esc(String(idx)) + '"' + (selected ? ' selected' : '') + '>' + esc(String(optVal)) + '</option>';
                }).join('') +
              '</select>';
          } else if (kind === 'boolean') {
            var checked = Boolean(val);
            controlHtml =
              '<div class="pg-bool-row">' +
                '<label class="wb-switch">' +
                  '<input type="checkbox" data-pg-field="' + esc(key) + '" data-pg-kind="boolean"' + (checked ? ' checked' : '') + ' />' +
                '</label>' +
                '<span class="pg-bool-val" data-pg-bool-label="' + esc(key) + '">' + (checked ? 'true' : 'false') + '</span>' +
              '</div>';
          } else if (kind === 'number' || kind === 'integer') {
            var numVal = (val !== undefined && val !== null && val !== '' && isFinite(Number(val))) ? String(val) : '';
            var ph = prop.default !== undefined ? ('默认 ' + prop.default) : (kind === 'integer' ? '输入整数' : '输入数值');
            controlHtml =
              '<input type="number" class="wb-input wb-mono" step="' + (kind === 'integer' ? '1' : 'any') + '" data-pg-field="' + esc(key) + '" data-pg-kind="' + kind + '" value="' + esc(numVal) + '" placeholder="' + esc(ph) + '" />';
          } else if (kind === 'object' || kind === 'array') {
            var jsonRaw = Object.prototype.hasOwnProperty.call(uiState.complexRawText, key)
              ? uiState.complexRawText[key]
              : (val !== undefined ? JSON.stringify(val, null, 2) : '');
            var cErr = uiState.complexErrors[key];
            controlHtml =
              '<textarea class="wb-textarea wb-mono" rows="3" spellcheck="false" data-pg-field="' + esc(key) + '" data-pg-kind="' + kind + '" placeholder="' + esc(kind === 'array' ? '["item1", "item2"]' : '{"key": "value"}') + '">' + esc(jsonRaw) + '</textarea>' +
              '<div class="pg-json-status ' + (cErr ? 'is-err' : 'is-ok') + '" data-pg-complex-status="' + esc(key) + '">' +
                (cErr ? ('JSON 语法错误: ' + esc(cErr)) : (kind === 'array' ? 'JSON 数组格式' : 'JSON 对象格式')) +
              '</div>';
          } else if (longField) {
            var textVal = (val !== undefined && val !== null) ? String(val) : '';
            var tPh = prop.description || ('输入 ' + key + ' ...');
            var isCodeLike = /(sql|code|script|payload|yaml|html|diff)/i.test(key);
            controlHtml =
              '<textarea class="wb-textarea' + (isCodeLike ? ' wb-mono' : '') + '" rows="3" spellcheck="false" data-pg-field="' + esc(key) + '" data-pg-kind="string" placeholder="' + esc(tPh) + '">' + esc(textVal) + '</textarea>';
          } else {
            var strVal = (val !== undefined && val !== null) ? String(val) : '';
            var sPh = prop.default !== undefined ? String(prop.default) : (prop.description || ('输入 ' + key));
            controlHtml =
              '<input type="text" class="wb-input" data-pg-field="' + esc(key) + '" data-pg-kind="string" value="' + esc(strVal) + '" placeholder="' + esc(sPh) + '" />';
          }

          return (
            '<div class="pg-param-field' + wideClass + (isInvalid ? ' is-invalid' : '') + '" data-pg-field-wrap="' + esc(key) + '">' +
              '<div class="pg-param-label-row">' +
                '<span class="pg-param-name">' +
                  '<span>' + esc(key) + '</span>' +
                  (isReq ? '<span class="pg-req-star" title="必填参数">*</span>' : '') +
                '</span>' +
                '<span class="pg-type-pill">' + esc(kind) + '</span>' +
              '</div>' +
              controlHtml +
              ((prop.description || defaultBadge)
                ? '<div class="pg-param-label-row">' +
                    '<span class="pg-param-desc">' + esc(prop.description || '') + '</span>' +
                    defaultBadge +
                  '</div>'
                : '') +
            '</div>'
          );
        }).join('');

        return '<div class="pg-schema-form"><div class="pg-schema-grid">' + fieldsHtml + '</div></div>';
      }

      function renderRawJsonBody() {
        var statusCls = uiState.rawJsonError ? 'is-err' : 'is-ok';
        var parsedPreview = uiState.rawJsonError ? null : tryParseJson(uiState.rawJsonText || '{}');
        var keysCount = (parsedPreview && parsedPreview.ok && isPlainObject(parsedPreview.value))
          ? Object.keys(parsedPreview.value).length
          : 0;
        var statusText = uiState.rawJsonError
          ? ('JSON 语法错误: ' + uiState.rawJsonError)
          : ('JSON 有效 · ' + keysCount + ' 个参数字段');

        return (
          '<div class="pg-json-wrap">' +
            '<textarea class="wb-textarea pg-json-editor" id="pg-raw-json-input" spellcheck="false" placeholder="{ }">' + esc(uiState.rawJsonText) + '</textarea>' +
            '<div class="pg-json-bar">' +
              '<span class="pg-json-status ' + statusCls + '" id="pg-raw-json-status">' + esc(statusText) + '</span>' +
              '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-pg-action="format-json">' +
                '<span class="material-symbols-outlined" style="font-size:14px">code</span>' +
                '<span>格式化 JSON</span>' +
              '</button>' +
            '</div>' +
          '</div>'
        );
      }

      function bindRunnerInputs(tool) {
        var slot = container.querySelector('#pg-runner-slot');
        if (!slot || !tool) return;
        var info = getSchemaInfo(tool);

        if (uiState.inputMode === 'form') {
          var fieldEls = slot.querySelectorAll('[data-pg-field]');
          fieldEls.forEach(function (el) {
            var key = el.getAttribute('data-pg-field');
            var kind = el.getAttribute('data-pg-kind');
            var prop = info.props[key] || {};

            var handleFieldUpdate = function () {
              delete uiState.missingRequiredKeys[key];
              var wrap = findByDataAttr(slot, 'data-pg-field-wrap', key);

              if (kind === 'boolean') {
                uiState.formValues[key] = Boolean(el.checked);
                var bLbl = findByDataAttr(slot, 'data-pg-bool-label', key);
                if (bLbl) bLbl.textContent = el.checked ? 'true' : 'false';
              } else if (kind === 'enum') {
                var rawIdx = el.value;
                if (rawIdx === '') {
                  delete uiState.formValues[key];
                } else {
                  var enumList = Array.isArray(prop.enum) ? prop.enum : [];
                  uiState.formValues[key] = enumList[Number(rawIdx)];
                }
              } else if (kind === 'number' || kind === 'integer') {
                if (el.validity && el.validity.badInput) {
                  uiState.formValues[key] = NaN;
                  uiState.complexErrors[key] = '请输入有效数字';
                } else {
                  delete uiState.complexErrors[key];
                  uiState.formValues[key] = el.value === '' ? '' : Number(el.value);
                }
              } else if (kind === 'object' || kind === 'array') {
                uiState.complexRawText[key] = el.value;
                var stEl = findByDataAttr(slot, 'data-pg-complex-status', key);
                var trimmed = el.value.trim();
                if (!trimmed) {
                  delete uiState.formValues[key];
                  uiState.complexErrors[key] = null;
                  if (stEl) {
                    stEl.className = 'pg-json-status is-ok';
                    stEl.textContent = kind === 'array' ? 'JSON 数组格式（留空不传）' : 'JSON 对象格式（留空不传）';
                  }
                } else {
                  var parsed = tryParseJson(trimmed);
                  if (!parsed.ok) {
                    uiState.complexErrors[key] = parsed.error;
                    if (stEl) {
                      stEl.className = 'pg-json-status is-err';
                      stEl.textContent = 'JSON 语法错误: ' + parsed.error;
                    }
                  } else if (kind === 'array' && !Array.isArray(parsed.value)) {
                    uiState.complexErrors[key] = '期望 JSON 数组 [...]';
                    if (stEl) {
                      stEl.className = 'pg-json-status is-err';
                      stEl.textContent = '期望 JSON 数组 [...]';
                    }
                  } else if (kind === 'object' && !isPlainObject(parsed.value)) {
                    uiState.complexErrors[key] = '期望 JSON 对象 {...}';
                    if (stEl) {
                      stEl.className = 'pg-json-status is-err';
                      stEl.textContent = '期望 JSON 对象 {...}';
                    }
                  } else {
                    uiState.complexErrors[key] = null;
                    uiState.formValues[key] = parsed.value;
                    if (stEl) {
                      stEl.className = 'pg-json-status is-ok';
                      stEl.textContent = '✓ 合法 ' + (kind === 'array' ? 'JSON 数组' : 'JSON 对象');
                    }
                  }
                }
              } else {
                uiState.formValues[key] = el.value;
              }

              if (wrap) {
                wrap.classList.toggle('is-invalid', Boolean(uiState.complexErrors[key]));
              }
              syncRawJsonFromForm(tool);
            };

            el.addEventListener(kind === 'boolean' || kind === 'enum' ? 'change' : 'input', handleFieldUpdate);
            el.addEventListener('keydown', function (ev) {
              if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
                ev.preventDefault();
                runCurrentTool();
              }
            });
          });
        } else {
          var rawEl = slot.querySelector('#pg-raw-json-input');
          var stEl = slot.querySelector('#pg-raw-json-status');
          if (rawEl) {
            rawEl.addEventListener('input', function () {
              uiState.rawJsonText = rawEl.value;
              var trimmed = rawEl.value.trim() || '{}';
              var parsed = tryParseJson(trimmed);
              if (!parsed.ok) {
                uiState.rawJsonError = parsed.error;
                if (stEl) {
                  stEl.className = 'pg-json-status is-err';
                  stEl.textContent = 'JSON 语法错误: ' + parsed.error;
                }
              } else if (!isPlainObject(parsed.value)) {
                uiState.rawJsonError = '根节点必须为 JSON 对象 {...}';
                if (stEl) {
                  stEl.className = 'pg-json-status is-err';
                  stEl.textContent = '根节点必须为 JSON 对象 {...}';
                }
              } else {
                uiState.rawJsonError = null;
                syncFormFromRawJson(tool, parsed.value);
                if (stEl) {
                  stEl.className = 'pg-json-status is-ok';
                  stEl.textContent = 'JSON 有效 · ' + Object.keys(parsed.value).length + ' 个参数字段';
                }
              }
            });
            rawEl.addEventListener('keydown', function (ev) {
              if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
                ev.preventDefault();
                runCurrentTool();
              }
            });
          }
        }
      }

      function renderRunnerSlot(state) {
        var slot = container.querySelector('#pg-runner-slot');
        if (!slot) return;

        var sel = findSelectedContext(state);
        if (!sel.mcp || !sel.tool) {
          var fallbackMcp = sel.mcp;
          slot.innerHTML =
            '<div class="pg-panel">' +
              '<div class="pg-resp-idle" style="padding:36px 20px">' +
                '<span class="material-symbols-outlined" style="font-size:26px">science</span>' +
                '<div style="color:var(--text-primary);font-weight:600">' +
                  (fallbackMcp ? ('MCP「' + esc(fallbackMcp.name) + '」暂未发现可调用工具') : '请从左侧导航选择要调试的 MCP 工具') +
                '</div>' +
                '<div>' +
                  (fallbackMcp
                    ? '点击下方刷新能力按钮，通过 MCP tools/list 协议实时探测该实例的工具清单。'
                    : '点击左侧任意服务器 / MCP 下的工具即可自动生成参数表单并执行调用。') +
                '</div>' +
                (fallbackMcp
                  ? '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" style="margin-top:8px" data-pg-inspect-mcp="' + esc(fallbackMcp.id) + '"><span class="material-symbols-outlined">refresh</span><span>刷新能力 (tools/list)</span></button>'
                  : '') +
              '</div>' +
            '</div>';
          return;
        }

        var srv = sel.server;
        var mcp = sel.mcp;
        var tool = sel.tool;
        var stMeta = mcpStatusMeta(mcp.status);
        uiState.lastSelectedMcpStatus = mcp.status;

        var stoppedBanner = mcp.status === 'stopped'
          ? '<div class="pg-stopped-banner">' +
              '<span class="wb-row" style="gap:7px"><span class="material-symbols-outlined" style="font-size:16px">warning</span><span>所属 MCP 实例当前处于停止状态，调用前需先启动服务。</span></span>' +
              '<button type="button" class="wb-btn wb-btn-sm" data-pg-start-mcp="' + esc(mcp.id) + '"><span class="material-symbols-outlined">play_arrow</span><span>立即启动</span></button>' +
            '</div>'
          : '';

        slot.innerHTML =
          '<div class="pg-panel">' +
            '<div class="pg-panel-head">' +
              '<div class="pg-panel-head-left">' +
                '<div class="pg-tool-title-row">' +
                  '<span class="pg-tool-title">' + esc(tool.name) + '</span>' +
                  '<span class="wb-badge wb-badge-' + stMeta.tone + '" data-pg-runner-pill>' +
                    '<span class="wb-dot wb-dot-' + stMeta.tone + '"></span>' +
                    '<span>' + esc((srv ? srv.name : 'unknown') + ' / ' + mcp.name) + '</span>' +
                  '</span>' +
                  (mcp.exposedProtocol ? '<span class="wb-badge wb-badge-neutral">' + esc(mcp.exposedProtocol) + '</span>' : '') +
                '</div>' +
                '<div class="pg-tool-desc">' + esc(tool.description || '无工具描述，可根据参数 Schema 直接构造调用。') + '</div>' +
              '</div>' +
              '<div class="wb-segmented" role="tablist" aria-label="参数输入模式">' +
                '<button type="button" class="wb-segmented-item' + (uiState.inputMode === 'form' ? ' is-active' : '') + '" data-pg-mode="form">' +
                  '<span class="material-symbols-outlined" style="font-size:14px">tune</span>' +
                  '<span>可视化表单 Form</span>' +
                '</button>' +
                '<button type="button" class="wb-segmented-item' + (uiState.inputMode === 'json' ? ' is-active' : '') + '" data-pg-mode="json">' +
                  '<span class="material-symbols-outlined" style="font-size:14px">code</span>' +
                  '<span>原始 JSON</span>' +
                '</button>' +
              '</div>' +
            '</div>' +
            stoppedBanner +
            (uiState.inputMode === 'form' ? renderSchemaFormBody(tool) : renderRawJsonBody()) +
            '<div class="pg-action-bar">' +
              '<div class="pg-action-left">' +
                '<button type="button" class="wb-btn wb-btn-primary" data-pg-action="run-tool"' + (uiState.runningTool ? ' disabled' : '') + '>' +
                  '<span class="material-symbols-outlined' + (uiState.runningTool ? ' wb-spin' : '') + '">' + (uiState.runningTool ? 'progress_activity' : 'play_arrow') + '</span>' +
                  '<span>' + (uiState.runningTool ? '正在调用…' : '执行调用 Run') + '</span>' +
                '</button>' +
                '<button type="button" class="wb-btn" data-pg-action="reset-args">' +
                  '<span class="material-symbols-outlined">restart_alt</span>' +
                  '<span>重置参数</span>' +
                '</button>' +
              '</div>' +
              '<div class="pg-action-right">' +
                '<button type="button" class="wb-btn" data-pg-action="copy-curl">' +
                  '<span class="material-symbols-outlined">terminal</span>' +
                  '<span>复制 cURL</span>' +
                '</button>' +
                '<button type="button" class="wb-btn" data-pg-action="convert-to-cron">' +
                  '<span class="material-symbols-outlined">schedule</span>' +
                  '<span>转为定时任务</span>' +
                '</button>' +
              '</div>' +
            '</div>' +
          '</div>';

        bindRunnerInputs(tool);
      }

      function renderResponseSlot() {
        var slot = container.querySelector('#pg-response-slot');
        if (!slot) return;

        var resp = uiState.lastResponse;
        if (uiState.runningTool) {
          slot.innerHTML =
            '<div class="pg-panel">' +
              '<div class="pg-resp-head">' +
                '<div class="pg-resp-meta">' +
                  '<span class="pg-resp-title">调用响应 Response</span>' +
                  '<span class="wb-badge wb-badge-cyan"><span class="material-symbols-outlined wb-spin" style="font-size:13px">progress_activity</span><span>调用中…</span></span>' +
                '</div>' +
              '</div>' +
              '<div class="pg-resp-idle">' +
                '<span>正在向远端 MCP 发送 JSON-RPC tools/call 请求，请稍候…</span>' +
              '</div>' +
            '</div>';
          return;
        }

        if (!resp) {
          slot.innerHTML =
            '<div class="pg-panel">' +
              '<div class="pg-resp-head">' +
                '<div class="pg-resp-meta">' +
                  '<span class="pg-resp-title">调用响应 Response</span>' +
                  '<span class="wb-badge wb-badge-neutral">等待执行</span>' +
                '</div>' +
              '</div>' +
              '<div class="pg-resp-idle">' +
                '<span class="material-symbols-outlined" style="font-size:22px">bolt</span>' +
                '<span>配置上方参数后点击「执行调用 Run」或按 <span class="wb-kbd">Ctrl+Enter</span> 发起调试</span>' +
              '</div>' +
            '</div>';
          return;
        }

        var statusBadgeHtml;
        if (resp.status === 'ok') {
          statusBadgeHtml = '<span class="wb-badge wb-badge-emerald">200 OK</span>';
        } else if (resp.status === 'tool_error') {
          statusBadgeHtml = '<span class="wb-badge wb-badge-amber">TOOL ERROR</span>';
        } else {
          statusBadgeHtml = '<span class="wb-badge wb-badge-rose">ERROR</span>';
        }

        var formatted = extractFormattedResponse(resp.result, resp.error);
        var bodyHtml;
        if (uiState.responseView === 'envelope') {
          bodyHtml =
            '<div class="pg-output-blocks">' +
              '<div class="pg-output-block">' +
                '<div class="pg-output-block-bar"><span>RAW MCP RESULT ENVELOPE</span><span>JSON</span></div>' +
                '<pre class="pg-output-pre">' + esc(formatted.envelope) + '</pre>' +
              '</div>' +
            '</div>';
        } else {
          bodyHtml =
            '<div class="pg-output-blocks">' +
              formatted.blocks.map(function (blk) {
                return (
                  '<div class="pg-output-block' + (blk.kind === 'error' ? ' is-error' : '') + '">' +
                    '<div class="pg-output-block-bar">' +
                      '<span>' + esc(blk.label) + '</span>' +
                      '<span>' + blk.text.length + ' chars</span>' +
                    '</div>' +
                    '<pre class="pg-output-pre">' + esc(blk.text) + '</pre>' +
                  '</div>'
                );
              }).join('') +
            '</div>';
        }

        slot.innerHTML =
          '<div class="pg-panel">' +
            '<div class="pg-resp-head">' +
              '<div class="pg-resp-meta">' +
                '<span class="pg-resp-title">调用响应 Response</span>' +
                statusBadgeHtml +
                '<span class="wb-badge wb-badge-neutral wb-mono">' + esc(String(resp.latencyMs != null ? resp.latencyMs : 0)) + ' ms</span>' +
                '<span class="wb-hint wb-mono">' + esc(resp.mcpName + ' :: ' + resp.toolName + ' · ' + formatTimeHms(resp.ts)) + '</span>' +
              '</div>' +
              '<div class="pg-resp-actions">' +
                '<div class="wb-segmented">' +
                  '<button type="button" class="wb-segmented-item' + (uiState.responseView === 'formatted' ? ' is-active' : '') + '" data-pg-resp-view="formatted">格式化内容</button>' +
                  '<button type="button" class="wb-segmented-item' + (uiState.responseView === 'envelope' ? ' is-active' : '') + '" data-pg-resp-view="envelope">原始信封</button>' +
                '</div>' +
                '<button type="button" class="wb-btn wb-btn-sm" data-pg-action="copy-result">' +
                  '<span class="material-symbols-outlined">content_copy</span>' +
                  '<span>复制结果</span>' +
                '</button>' +
              '</div>' +
            '</div>' +
            bodyHtml +
          '</div>';
      }

      function renderHistorySlot(state) {
        var slot = container.querySelector('#pg-history-slot');
        if (!slot) return;
        var list = state.playgroundHistory || [];

        if (list.length === 0) {
          slot.innerHTML =
            '<div class="pg-panel" style="padding:18px 24px">' +
              '<div class="pg-resp-head">' +
                '<div class="pg-resp-meta">' +
                  '<span class="material-symbols-outlined" style="font-size:17px;color:var(--text-muted)">history</span>' +
                  '<span class="pg-resp-title">最近调用历史</span>' +
                  '<span class="wb-badge wb-badge-neutral">0</span>' +
                '</div>' +
              '</div>' +
              '<div class="wb-hint">每次工具调用会自动记录参数、延迟与返回结果，支持一键重放。</div>' +
            '</div>';
          return;
        }

        var rowsHtml = list.slice(0, 25).map(function (item) {
          var isToolErrItem = !item.ok && Boolean(item.result && item.result.isError === true);
          var dotTone = item.ok ? 'emerald' : (isToolErrItem ? 'amber' : 'rose');
          return (
            '<div class="pg-history-row" data-pg-inspect-history="' + esc(item.id) + '">' +
              '<div class="pg-history-main">' +
                '<div class="pg-history-top">' +
                  '<span class="wb-dot wb-dot-' + dotTone + '"></span>' +
                  '<span class="pg-history-tool">' + esc((item.mcpName || item.mcpId || 'mcp') + ' :: ' + (item.toolName || 'tool')) + '</span>' +
                  '<span class="wb-badge wb-badge-neutral" style="font-size:10px;padding:1px 6px">' + esc(item.serverName || 'node') + '</span>' +
                '</div>' +
                '<div class="pg-history-args">' + esc(summarizeArgsInline(item.arguments)) + '</div>' +
              '</div>' +
              '<div class="pg-history-right">' +
                '<div class="pg-history-meta">' +
                  '<div>' + esc(String(item.latencyMs != null ? item.latencyMs : 0)) + ' ms</div>' +
                  '<div>' + esc(ctx.ui.formatRelativeTime(item.ts)) + '</div>' +
                '</div>' +
                '<button type="button" class="wb-btn wb-btn-sm" data-pg-replay="' + esc(item.id) + '" title="载入此条调用的工具与参数">' +
                  '<span class="material-symbols-outlined" style="font-size:14px">restart_alt</span>' +
                  '<span>重放 Replay</span>' +
                '</button>' +
              '</div>' +
            '</div>'
          );
        }).join('');

        slot.innerHTML =
          '<div class="pg-panel" style="padding:20px 24px">' +
            '<div class="pg-resp-head">' +
              '<div class="pg-resp-meta">' +
                '<span class="material-symbols-outlined" style="font-size:17px;color:var(--accent)">history</span>' +
                '<span class="pg-resp-title">最近调用历史</span>' +
                '<span class="wb-badge wb-badge-neutral">' + list.length + '</span>' +
              '</div>' +
              '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-pg-action="clear-history">' +
                '<span class="material-symbols-outlined" style="font-size:15px">delete_sweep</span>' +
                '<span>清空历史</span>' +
              '</button>' +
            '</div>' +
            '<div class="pg-history-list">' + rowsHtml + '</div>' +
          '</div>';
      }

      /* ---------------- Rendering: Tab 2 Cron Orchestration ---------------- */

      function ensureCronScaffold(state) {
        var pane = container.querySelector('#pg-cron-pane');
        if (!pane || pane.querySelector('#pg-cron-list-slot')) return;

        pane.innerHTML =
          '<div class="pg-toolbar">' +
            '<div class="pg-toolbar-left">' +
              '<select class="wb-select" id="pg-cron-srv-filter"></select>' +
              '<select class="wb-select" id="pg-cron-status-filter">' +
                '<option value="all">全部状态</option>' +
                '<option value="enabled">仅已启用</option>' +
                '<option value="paused">仅已暂停</option>' +
              '</select>' +
              '<div class="pg-search-wrap pg-cron-search-wrap">' +
                '<span class="material-symbols-outlined">search</span>' +
                '<input type="text" class="wb-input" id="pg-cron-search" placeholder="搜索任务名、描述或工具..." value="' + esc(uiState.cronSearch) + '" autocomplete="off" spellcheck="false" />' +
              '</div>' +
            '</div>' +
            '<div class="pg-toolbar-right">' +
              '<button type="button" class="wb-btn" id="pg-cron-sync-btn" data-pg-action="sync-cron-remote">' +
                '<span class="material-symbols-outlined">sync</span>' +
                '<span>从远端同步</span>' +
              '</button>' +
              '<button type="button" class="wb-btn wb-btn-primary" data-pg-action="new-cron">' +
                '<span class="material-symbols-outlined">add</span>' +
                '<span>新建定时任务</span>' +
              '</button>' +
            '</div>' +
          '</div>' +
          '<div id="pg-cron-list-slot"></div>';

        var srvSel = pane.querySelector('#pg-cron-srv-filter');
        if (srvSel) {
          srvSel.addEventListener('change', function () {
            uiState.cronServerFilter = srvSel.value;
            renderCronListSlot(getState());
          });
        }
        var stSel = pane.querySelector('#pg-cron-status-filter');
        if (stSel) {
          stSel.addEventListener('change', function () {
            uiState.cronStatusFilter = stSel.value;
            renderCronListSlot(getState());
          });
        }
        var searchInp = pane.querySelector('#pg-cron-search');
        if (searchInp) {
          searchInp.addEventListener('input', function () {
            uiState.cronSearch = searchInp.value;
            renderCronListSlot(getState());
          });
        }
        syncCronServerFilterOptions(state);
      }

      function syncCronServerFilterOptions(state) {
        var srvSel = container.querySelector('#pg-cron-srv-filter');
        if (!srvSel) return;
        var servers = state.servers || [];
        var sig = servers.map(function (s) { return s.id + ':' + s.name; }).join('|');
        if (sig === uiState.lastServersSignature && srvSel.options.length > 0) return;
        if (document.activeElement === srvSel) return;

        uiState.lastServersSignature = sig;
        if (uiState.cronServerFilter !== 'all' && !servers.some(function (s) { return s.id === uiState.cronServerFilter; })) {
          uiState.cronServerFilter = 'all';
        }
        srvSel.innerHTML =
          '<option value="all"' + (uiState.cronServerFilter === 'all' ? ' selected' : '') + '>全部服务器节点</option>' +
          servers.map(function (s) {
            return '<option value="' + esc(s.id) + '"' + (uiState.cronServerFilter === s.id ? ' selected' : '') + '>' + esc(s.name + ' (' + s.env + ')') + '</option>';
          }).join('');
      }

      function renderCronListSlot(state) {
        var slot = container.querySelector('#pg-cron-list-slot');
        if (!slot) return;

        var syncBtn = container.querySelector('#pg-cron-sync-btn');
        if (syncBtn) {
          syncBtn.disabled = uiState.syncingCron;
          syncBtn.innerHTML =
            '<span class="material-symbols-outlined' + (uiState.syncingCron ? ' wb-spin' : '') + '">sync</span>' +
            '<span>' + (uiState.syncingCron ? '同步中…' : '从远端同步') + '</span>';
        }

        var jobs = state.cronJobs || [];
        var q = uiState.cronSearch.trim().toLowerCase();

        var filtered = jobs.filter(function (job) {
          if (!job) return false;
          if (uiState.cronServerFilter !== 'all' && job.serverId !== uiState.cronServerFilter) return false;
          if (uiState.cronStatusFilter === 'enabled' && !job.enabled) return false;
          if (uiState.cronStatusFilter === 'paused' && job.enabled) return false;
          if (q) {
            var stepsText = (job.steps || []).map(function (st) { return (st.mcpSlug || '') + ' ' + (st.toolName || ''); }).join(' ');
            var srv = findServer(state, job.serverId);
            var hay = [job.name, job.description, job.cronExpr, stepsText, srv ? srv.name : ''].join(' ').toLowerCase();
            if (hay.indexOf(q) === -1) return false;
          }
          return true;
        });

        if (jobs.length === 0) {
          slot.innerHTML =
            '<div class="pg-empty">' +
              '<div class="pg-empty-icon"><span class="material-symbols-outlined" style="font-size:24px">schedule</span></div>' +
              '<div class="pg-empty-title">尚未创建定时编排任务</div>' +
              '<div class="pg-empty-desc">将任意远程 MCP 工具串联为定时执行管道（如每小时数据库索引巡检、每日 PR 待审汇总），由远端 Agent 守护自动触发并记录执行输出。</div>' +
              '<div class="pg-empty-actions">' +
                '<button type="button" class="wb-btn wb-btn-primary" data-pg-action="new-cron"><span class="material-symbols-outlined">add</span><span>新建定时任务</span></button>' +
                '<button type="button" class="wb-btn" data-pg-tab="playground"><span class="material-symbols-outlined">science</span><span>前往工具实验室调试</span></button>' +
              '</div>' +
            '</div>';
          return;
        }

        if (filtered.length === 0) {
          slot.innerHTML =
            '<div class="pg-empty" style="padding:36px 20px">' +
              '<div class="pg-empty-title">没有匹配的定时任务</div>' +
              '<div class="pg-empty-desc">请调整服务器筛选、启停状态或搜索关键词。</div>' +
            '</div>';
          return;
        }

        slot.innerHTML = '<div class="pg-cron-list">' + filtered.map(function (job) {
          var srv = findServer(state, job.serverId);
          var srvTone = srv ? serverStatusTone(srv.agentState) : 'neutral';
          var steps = Array.isArray(job.steps) ? job.steps : [];
          var isRunning = Boolean(uiState.runningCronIds[job.id]);
          var isExpanded = Boolean(uiState.expandedCronOutputs[job.id]);
          var lastTone = job.lastStatus === 'ok' ? 'emerald' : (job.lastStatus === 'error' ? 'rose' : 'neutral');
          var lastLabel = job.lastStatus === 'ok' ? '正常 OK' : (job.lastStatus === 'error' ? '异常 ERROR' : '待执行');

          var pipelineHtml = steps.length === 0
            ? '<span class="wb-hint">尚未配置执行步骤</span>'
            : steps.map(function (step, idx) {
                var slug = step.mcpSlug || step.mcpId || 'mcp';
                var argsTip = summarizeArgsInline(step.arguments);
                var arrow = idx < steps.length - 1
                  ? '<span class="material-symbols-outlined pg-step-arrow">arrow_forward</span>'
                  : '';
                return (
                  '<button type="button" class="pg-step-chip" data-pg-jump-step-job="' + esc(job.id) + '" data-pg-jump-step-idx="' + idx + '" title="点击在实验室打开此工具 · 参数: ' + esc(argsTip) + '">' +
                    '<span class="pg-step-idx">' + (idx + 1) + '</span>' +
                    '<span>' + esc(slug + ' :: ' + (step.toolName || 'tool')) + '</span>' +
                  '</button>' +
                  arrow
                );
              }).join('');

          var outputBoxHtml = '';
          if (isExpanded && job.lastOutput) {
            outputBoxHtml =
              '<div class="pg-cron-output-box">' +
                '<div class="pg-cron-output-bar">' +
                  '<span>最近一次执行输出</span>' +
                  '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-pg-copy-cron-out="' + esc(job.id) + '">' +
                    '<span class="material-symbols-outlined" style="font-size:14px">content_copy</span>' +
                    '<span>复制输出</span>' +
                  '</button>' +
                '</div>' +
                '<pre class="pg-cron-output-pre">' + esc(formatOutputPreview(job.lastOutput)) + '</pre>' +
              '</div>';
          }

          return (
            '<article class="pg-cron-card' + (job.enabled ? '' : ' is-paused') + '">' +
              '<div class="pg-cron-head">' +
                '<div class="pg-cron-head-left">' +
                  '<div class="pg-cron-title-row">' +
                    '<span class="pg-cron-name">' + esc(job.name) + '</span>' +
                    '<span class="wb-badge wb-badge-neutral">' +
                      '<span class="wb-dot wb-dot-' + srvTone + '"></span>' +
                      '<span>' + esc(srv ? srv.name : (job.serverId || '未指定节点')) + '</span>' +
                    '</span>' +
                    '<span class="wb-badge wb-badge-cyan">' +
                      '<span class="material-symbols-outlined" style="font-size:13px">schedule</span>' +
                      '<span>' + esc(formatCronSchedule(job)) + '</span>' +
                    '</span>' +
                  '</div>' +
                  (job.description ? '<div class="pg-cron-desc">' + esc(job.description) + '</div>' : '') +
                '</div>' +
                '<div class="pg-cron-actions">' +
                  '<label class="wb-switch" title="' + (job.enabled ? '已启用，点击暂停' : '已暂停，点击启用') + '">' +
                    '<input type="checkbox" data-pg-toggle-cron="' + esc(job.id) + '"' + (job.enabled ? ' checked' : '') + ' />' +
                  '</label>' +
                  '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-pg-run-cron="' + esc(job.id) + '"' + (isRunning ? ' disabled' : '') + '>' +
                    '<span class="material-symbols-outlined' + (isRunning ? ' wb-spin' : '') + '">' + (isRunning ? 'progress_activity' : 'play_arrow') + '</span>' +
                    '<span>' + (isRunning ? '执行中…' : '立即执行 Run Now') + '</span>' +
                  '</button>' +
                  '<button type="button" class="wb-btn wb-btn-sm" data-pg-edit-cron="' + esc(job.id) + '">' +
                    '<span class="material-symbols-outlined">edit_note</span>' +
                    '<span>编辑</span>' +
                  '</button>' +
                  '<button type="button" class="wb-btn wb-btn-danger wb-btn-sm" data-pg-delete-cron="' + esc(job.id) + '" title="删除定时任务">' +
                    '<span class="material-symbols-outlined">delete</span>' +
                    '<span>删除</span>' +
                  '</button>' +
                '</div>' +
              '</div>' +
              '<div class="pg-pipeline">' + pipelineHtml + '</div>' +
              '<div class="pg-cron-foot">' +
                '<div class="pg-cron-stats">' +
                  '<span class="wb-badge wb-badge-' + lastTone + '">' + lastLabel + '</span>' +
                  '<span>上次执行: ' + esc(job.lastRunAt ? ctx.ui.formatRelativeTime(job.lastRunAt) : '从未') + '</span>' +
                  '<span>延迟: ' + esc(job.lastLatencyMs != null ? (job.lastLatencyMs + ' ms') : '—') + '</span>' +
                  '<span>累计执行: ' + esc(String(Number(job.runCount) || 0)) + ' 次</span>' +
                '</div>' +
                (job.lastOutput
                  ? '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-pg-expand-cron="' + esc(job.id) + '">' +
                      '<span class="material-symbols-outlined" style="font-size:15px">' + (isExpanded ? 'expand_less' : 'expand_more') + '</span>' +
                      '<span>' + (isExpanded ? '收起最近输出' : '查看最近输出') + '</span>' +
                    '</button>'
                  : '<span class="wb-hint">暂无执行输出</span>') +
              '</div>' +
              outputBoxHtml +
            '</article>'
          );
        }).join('') + '</div>';
      }

      /* ---------------- Async Actions ---------------- */

      async function inspectMcpCapabilities(mcpId) {
        var state = getState();
        var mcp = findMcp(state, mcpId);
        if (!mcp) return;
        var server = findServer(state, mcp.serverId);
        uiState.inspectingMcpIds[mcp.id] = true;
        renderToolNavigator(state);

        try {
          var res = await ctx.adapter.inspectMcp(server, mcp.id);
          if (isUnmounted) return;
          if (res && res.ok) {
            var count = Array.isArray(res.tools) ? res.tools.length : 0;
            ctx.ui.toast('已刷新「' + mcp.name + '」能力清单（' + count + ' 个工具）', 'success');
            var latest = getState();
            var updatedMcp = findMcp(latest, mcp.id);
            if (updatedMcp && uiState.selectedMcpId === updatedMcp.id && !findSelectedContext(latest).tool && updatedMcp.tools && updatedMcp.tools.length > 0) {
              loadToolIntoRunner(updatedMcp, updatedMcp.tools[0], null);
              renderRunnerSlot(latest);
            }
          } else {
            ctx.ui.toast((res && res.error) || ('刷新「' + mcp.name + '」失败'), 'warning');
          }
        } catch (err) {
          if (!isUnmounted) {
            ctx.ui.toast('刷新能力失败：' + (err && err.message ? err.message : String(err)), 'error');
          }
        } finally {
          delete uiState.inspectingMcpIds[mcp.id];
          if (!isUnmounted) {
            renderToolNavigator(getState());
            renderMetricsSlot(getState());
            renderTabsSlot(getState());
          }
        }
      }

      async function startStoppedMcp(mcpId) {
        var state = getState();
        var mcp = findMcp(state, mcpId);
        if (!mcp) return;
        var server = findServer(state, mcp.serverId);
        try {
          var res = await ctx.adapter.controlMcp(server, mcp.id, 'start');
          if (isUnmounted) return;
          if (res && res.ok) {
            ctx.ui.toast('已启动 ' + mcp.name, 'success');
            var next = getState();
            renderToolNavigator(next);
            renderRunnerSlot(next);
          } else {
            ctx.ui.toast((res && res.error) || '启动失败', 'error');
          }
        } catch (err) {
          if (!isUnmounted) {
            ctx.ui.toast('启动失败：' + (err && err.message ? err.message : String(err)), 'error');
          }
        }
      }

      async function runCurrentTool() {
        if (uiState.runningTool) return;
        var state = getState();
        if (uiState.activeTab !== 'playground') {
          switchTab('playground');
        }
        var sel = findSelectedContext(state);
        if (!sel.mcp || !sel.tool) {
          ctx.ui.toast('请先在左侧选择要调用的 MCP 工具', 'warning');
          return;
        }

        var argCheck = resolveCurrentArgs(sel.tool, true);
        if (!argCheck.ok) {
          uiState.missingRequiredKeys = {};
          (argCheck.missing || []).forEach(function (k) { uiState.missingRequiredKeys[k] = true; });
          if (uiState.inputMode === 'form') {
            var slot = container.querySelector('#pg-runner-slot');
            if (slot) {
              slot.querySelectorAll('[data-pg-field-wrap]').forEach(function (w) {
                var key = w.getAttribute('data-pg-field-wrap');
                w.classList.toggle('is-invalid', Boolean(uiState.missingRequiredKeys[key] || uiState.complexErrors[key]));
              });
            }
          }
          ctx.ui.toast(argCheck.error || '请检查输入参数', 'warning');
          return;
        }

        var argsObj = argCheck.args;
        uiState.runningTool = true;
        updateRunButtonLoading(true);
        renderResponseSlot();

        var t0 = Date.now();
        var ok = false;
        var latencyMs = 0;
        var resultData = null;
        var errMsg = null;

        try {
          var res = await ctx.adapter.callMcpTool(sel.server, sel.mcp.id, sel.tool.name, argsObj);
          latencyMs = (res && typeof res.latencyMs === 'number') ? res.latencyMs : Math.max(1, Date.now() - t0);
          if (res && res.ok) {
            resultData = res.result;
            var isToolErr = Boolean(resultData && resultData.isError === true);
            ok = !isToolErr;
            uiState.lastResponse = {
              status: isToolErr ? 'tool_error' : 'ok',
              latencyMs: latencyMs,
              ts: new Date().toISOString(),
              toolName: sel.tool.name,
              mcpName: sel.mcp.name,
              serverName: sel.server ? sel.server.name : 'unknown',
              result: resultData,
              error: null
            };
          } else {
            ok = false;
            errMsg = (res && res.error) || 'MCP 工具调用返回失败';
            uiState.lastResponse = {
              status: 'error',
              latencyMs: latencyMs,
              ts: new Date().toISOString(),
              toolName: sel.tool.name,
              mcpName: sel.mcp.name,
              serverName: sel.server ? sel.server.name : 'unknown',
              result: res && res.result ? res.result : null,
              error: errMsg
            };
          }
        } catch (err) {
          latencyMs = Math.max(1, Date.now() - t0);
          ok = false;
          errMsg = err && err.message ? err.message : String(err);
          uiState.lastResponse = {
            status: 'error',
            latencyMs: latencyMs,
            ts: new Date().toISOString(),
            toolName: sel.tool.name,
            mcpName: sel.mcp.name,
            serverName: sel.server ? sel.server.name : 'unknown',
            result: null,
            error: errMsg
          };
        } finally {
          uiState.runningTool = false;
          if (!isUnmounted) updateRunButtonLoading(false);
        }

        if (typeof ctx.store.appendPlaygroundHistory === 'function') {
          ctx.store.appendPlaygroundHistory({
            serverId: sel.server ? sel.server.id : (sel.mcp.serverId || ''),
            serverName: sel.server ? sel.server.name : 'unknown',
            mcpId: sel.mcp.id,
            mcpName: sel.mcp.name,
            toolName: sel.tool.name,
            arguments: argsObj,
            ok: ok,
            latencyMs: latencyMs,
            result: resultData,
            error: errMsg
          });
        }

        if (isUnmounted) return;
        var after = getState();
        renderResponseSlot();
        renderHistorySlot(after);
        renderMetricsSlot(after);

        if (ok) {
          ctx.ui.toast(sel.mcp.name + ' :: ' + sel.tool.name + ' 调用成功 (' + latencyMs + 'ms)', 'success', 2400);
        } else {
          ctx.ui.toast('调用失败：' + (errMsg || '工具返回错误'), 'error', 3600);
        }
      }

      function updateRunButtonLoading(isLoading) {
        var btn = container.querySelector('[data-pg-action="run-tool"]');
        if (!btn) return;
        btn.disabled = isLoading;
        btn.innerHTML =
          '<span class="material-symbols-outlined' + (isLoading ? ' wb-spin' : '') + '">' + (isLoading ? 'progress_activity' : 'play_arrow') + '</span>' +
          '<span>' + (isLoading ? '正在调用…' : '执行调用 Run') + '</span>';
      }

      async function syncCronJobsFromRemote(options) {
        var opts = options || {};
        var silent = Boolean(opts.silent);
        if (uiState.syncingCron || isUnmounted) return;
        var state = getState();
        var servers = state.servers || [];
        if (servers.length === 0) {
          if (!silent) ctx.ui.toast('请先配置至少一台服务器节点', 'warning');
          return;
        }
        var targets;
        if (uiState.cronServerFilter !== 'all') {
          var one = findServer(state, uiState.cronServerFilter);
          targets = one ? [one] : [];
        } else {
          targets = servers.filter(function (s) { return s.agentState === 'ready'; });
          if (targets.length === 0) targets = servers.slice();
        }
        if (targets.length === 0) {
          if (!silent) ctx.ui.toast('未找到可同步的服务器节点', 'warning');
          return;
        }

        uiState.syncingCron = true;
        renderCronListSlot(state);
        var syncedCount = 0;
        var okNodes = 0;

        try {
          for (var i = 0; i < targets.length; i++) {
            var srv = targets[i];
            try {
              var res = await ctx.adapter.listCronJobs(srv);
              if (isUnmounted) return;
              var jobs = (res && Array.isArray(res.jobs)) ? res.jobs : [];
              var remoteIds = {};
              jobs.forEach(function (j) {
                if (j && j.id) remoteIds[j.id] = true;
                if (typeof ctx.store.addCronJob === 'function') {
                  ctx.store.addCronJob(Object.assign({}, j, { serverId: srv.id }));
                }
                syncedCount++;
              });
              if (typeof ctx.store.deleteCronJob === 'function') {
                var localForSrv = (getState().cronJobs || []).filter(function (lj) {
                  return lj && lj.serverId === srv.id;
                });
                localForSrv.forEach(function (lj) {
                  if (!remoteIds[lj.id]) {
                    ctx.store.deleteCronJob(lj.id);
                    delete uiState.expandedCronOutputs[lj.id];
                  }
                });
              }
              okNodes++;
            } catch (err) {
              if (!silent && !isUnmounted) {
                ctx.ui.toast('从 ' + srv.name + ' 同步定时任务失败：' + (err && err.message ? err.message : ''), 'warning');
              }
            }
          }
          if (okNodes > 0 && !silent && !isUnmounted) {
            ctx.ui.toast('已从 ' + okNodes + ' 台节点同步 ' + syncedCount + ' 个定时任务', 'success');
          }
        } finally {
          uiState.syncingCron = false;
          if (!isUnmounted) {
            var next = getState();
            renderCronListSlot(next);
            renderMetricsSlot(next);
            renderTabsSlot(next);
          }
        }
      }

      async function toggleCronEnabled(jobId, nextEnabled, checkboxEl) {
        var state = getState();
        var job = (state.cronJobs || []).find(function (j) { return j.id === jobId; });
        if (!job) return;
        var srv = findServer(state, job.serverId);
        var updated = Object.assign({}, job, { enabled: Boolean(nextEnabled) });
        try {
          await ctx.adapter.saveCronJob(srv, updated);
          if (isUnmounted) return;
          ctx.ui.toast((nextEnabled ? '已启用定时任务：' : '已暂停定时任务：') + job.name, 'info', 2200);
          var next = getState();
          renderCronListSlot(next);
          renderMetricsSlot(next);
        } catch (err) {
          if (isUnmounted) return;
          if (checkboxEl) checkboxEl.checked = !nextEnabled;
          ctx.ui.toast('切换状态失败：' + (err && err.message ? err.message : String(err)), 'error');
        }
      }

      async function runCronJobNowAction(jobId) {
        if (uiState.runningCronIds[jobId]) return;
        var state = getState();
        var job = (state.cronJobs || []).find(function (j) { return j.id === jobId; });
        if (!job) return;
        var srv = findServer(state, job.serverId);

        uiState.runningCronIds[jobId] = true;
        renderCronListSlot(state);
        try {
          var res = await ctx.adapter.runCronJobNow(srv, job.id);
          uiState.expandedCronOutputs[job.id] = true;
          if (!isUnmounted) {
            if (res && res.ok !== false) {
              ctx.ui.toast('定时任务「' + job.name + '」执行完成 (' + (res.latencyMs || 0) + 'ms)', 'success');
            } else {
              ctx.ui.toast('定时任务执行失败：' + ((res && res.error) || '请查看输出'), 'error');
            }
          }
        } catch (err) {
          if (!isUnmounted) {
            ctx.ui.toast('立即执行失败：' + (err && err.message ? err.message : String(err)), 'error');
          }
        } finally {
          delete uiState.runningCronIds[jobId];
          if (!isUnmounted) {
            var next = getState();
            renderCronListSlot(next);
            renderMetricsSlot(next);
          }
        }
      }

      async function deleteCronJobAction(jobId) {
        var state = getState();
        var job = (state.cronJobs || []).find(function (j) { return j.id === jobId; });
        if (!job) return;
        var confirmed = await ctx.ui.confirm({
          title: '删除定时任务？',
          message: '确认删除定时任务「' + job.name + '」吗？远端 Agent 上的调度计划也将一并移除。',
          confirmText: '确认删除',
          danger: true
        });
        if (!confirmed || isUnmounted) return;

        var srv = findServer(state, job.serverId);
        try {
          await ctx.adapter.deleteCronJob(srv, job.id);
          delete uiState.expandedCronOutputs[job.id];
          if (isUnmounted) return;
          ctx.ui.toast('已删除定时任务「' + job.name + '」', 'info');
          var next = getState();
          renderCronListSlot(next);
          renderMetricsSlot(next);
          renderTabsSlot(next);
        } catch (err) {
          if (!isUnmounted) {
            ctx.ui.toast('删除失败：' + (err && err.message ? err.message : String(err)), 'error');
          }
        }
      }

      /* ---------------- Create / Edit Cron Job Modal ---------------- */

      function openCronModal(existingOrDraft) {
        var state = getState();
        var servers = state.servers || [];
        var mcps = state.mcps || [];
        var isEdit = Boolean(existingOrDraft && existingOrDraft.id);

        var defaultServerId = (existingOrDraft && existingOrDraft.serverId) ||
          (uiState.cronServerFilter !== 'all' ? uiState.cronServerFilter : '') ||
          state.activeServerId ||
          (servers[0] && servers[0].id) ||
          '';

        function createDefaultStepForServer(srvId) {
          var srvMcps = mcps.filter(function (m) { return m.serverId === srvId; });
          var pickedMcp = srvMcps.find(function (m) { return Array.isArray(m.tools) && m.tools.length > 0; }) ||
            srvMcps[0] ||
            null;
          var pickedTool = pickedMcp && Array.isArray(pickedMcp.tools) && pickedMcp.tools.length > 0
            ? pickedMcp.tools[0]
            : null;
          var defArgs = pickedTool ? buildDefaultArgsFromSchema(pickedTool) : {};
          return {
            mcpId: pickedMcp ? pickedMcp.id : '',
            mcpSlug: pickedMcp ? (pickedMcp.slug || pickedMcp.name) : '',
            toolName: pickedTool ? pickedTool.name : '',
            argumentsText: JSON.stringify(defArgs, null, 2)
          };
        }

        var initialSteps;
        if (existingOrDraft && Array.isArray(existingOrDraft.steps) && existingOrDraft.steps.length > 0) {
          initialSteps = existingOrDraft.steps.map(function (st) {
            return {
              mcpId: st.mcpId || '',
              mcpSlug: st.mcpSlug || '',
              toolName: st.toolName || '',
              argumentsText: JSON.stringify(isPlainObject(st.arguments) ? st.arguments : {}, null, 2)
            };
          });
        } else {
          initialSteps = [createDefaultStepForServer(defaultServerId)];
        }

        var draft = {
          id: isEdit ? existingOrDraft.id : null,
          name: (existingOrDraft && existingOrDraft.name) || '',
          description: (existingOrDraft && existingOrDraft.description) || '',
          serverId: defaultServerId,
          enabled: existingOrDraft && existingOrDraft.enabled !== undefined ? Boolean(existingOrDraft.enabled) : true,
          scheduleType: (existingOrDraft && existingOrDraft.scheduleType === 'cron') ? 'cron' : 'interval',
          intervalMinutes: (existingOrDraft && Number(existingOrDraft.intervalMinutes)) || 60,
          cronExpr: (existingOrDraft && existingOrDraft.cronExpr) || '0 9 * * *',
          steps: initialSteps,
          saving: false
        };

        ctx.ui.openModal({
          title: isEdit ? '编辑定时任务' : '新建定时任务编排',
          subtitle: '配置远端 Agent 定时触发周期与多步骤 MCP 工具执行流水线',
          width: 680,
          render: function (bodyEl, close) {
            function findMcpForStep(step) {
              var serverMcps = mcps.filter(function (m) { return m.serverId === draft.serverId; });
              if (step.mcpId) {
                var byId = serverMcps.find(function (m) { return m.id === step.mcpId; });
                if (byId) return byId;
              }
              if (step.mcpSlug) {
                var bySlug = serverMcps.find(function (m) { return m.slug === step.mcpSlug || m.name === step.mcpSlug; });
                if (bySlug) return bySlug;
              }
              return null;
            }

            function renderStepCards() {
              var listHost = bodyEl.querySelector('#pg-modal-steps-list');
              var countBadge = bodyEl.querySelector('#pg-modal-steps-count');
              if (countBadge) countBadge.textContent = String(draft.steps.length);
              if (!listHost) return;

              var serverMcps = mcps.filter(function (m) { return m.serverId === draft.serverId; });

              listHost.innerHTML = draft.steps.map(function (step, idx) {
                var matchedMcp = findMcpForStep(step);
                var tools = (matchedMcp && Array.isArray(matchedMcp.tools)) ? matchedMcp.tools : [];
                var hasToolInList = tools.some(function (t) { return t.name === step.toolName; });
                var jsonCheck = tryParseJson(String(step.argumentsText || '').trim() || '{}');
                var jsonOk = jsonCheck.ok && isPlainObject(jsonCheck.value);

                var mcpOptionsHtml = '';
                if (serverMcps.length > 0) {
                  if (!matchedMcp) {
                    mcpOptionsHtml += '<option value="" selected disabled>' +
                      esc(step.mcpSlug ? (step.mcpSlug + ' (未在当前节点找到，请重选)') : '— 请选择当前节点 MCP —') +
                      '</option>';
                  }
                  mcpOptionsHtml += serverMcps.map(function (m) {
                    var sel = matchedMcp && matchedMcp.id === m.id;
                    return '<option value="' + esc(m.id) + '"' + (sel ? ' selected' : '') + '>' + esc(m.name + ' (' + (m.tools ? m.tools.length : 0) + ' tools)') + '</option>';
                  }).join('');
                }

                var toolControlHtml;
                if (tools.length > 0) {
                  toolControlHtml =
                    '<select class="wb-select" data-step-tool-sel="' + idx + '">' +
                      tools.map(function (t) {
                        return '<option value="' + esc(t.name) + '"' + (step.toolName === t.name ? ' selected' : '') + '>' + esc(t.name) + '</option>';
                      }).join('') +
                      (!hasToolInList && step.toolName
                        ? '<option value="' + esc(step.toolName) + '" selected>' + esc(step.toolName) + ' (自定义)</option>'
                        : '') +
                    '</select>';
                } else {
                  toolControlHtml =
                    '<input type="text" class="wb-input wb-mono" data-step-tool-input="' + idx + '" value="' + esc(step.toolName) + '" placeholder="输入工具名称，如 index_stats" />';
                }

                return (
                  '<div class="pg-step-card" data-step-card="' + idx + '">' +
                    '<div class="pg-step-card-head">' +
                      '<div class="wb-row" style="gap:8px">' +
                        '<span class="pg-step-idx">' + (idx + 1) + '</span>' +
                        '<span style="font-size:12.5px;font-weight:600;color:var(--text-primary)">执行步骤 #' + (idx + 1) + '</span>' +
                      '</div>' +
                      '<div class="pg-step-card-actions">' +
                        '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-step-fill-defaults="' + idx + '" title="按工具 Schema 填充默认参数">' +
                          '<span class="material-symbols-outlined" style="font-size:14px">auto_fix_high</span>' +
                          '<span>默认参数</span>' +
                        '</button>' +
                        '<button type="button" class="wb-btn wb-btn-icon wb-btn-sm" data-step-move-up="' + idx + '" title="上移"' + (idx === 0 ? ' disabled' : '') + '>' +
                          '<span class="material-symbols-outlined" style="font-size:15px">keyboard_arrow_up</span>' +
                        '</button>' +
                        '<button type="button" class="wb-btn wb-btn-icon wb-btn-sm" data-step-move-down="' + idx + '" title="下移"' + (idx === draft.steps.length - 1 ? ' disabled' : '') + '>' +
                          '<span class="material-symbols-outlined" style="font-size:15px">keyboard_arrow_down</span>' +
                        '</button>' +
                        '<button type="button" class="wb-btn wb-btn-icon wb-btn-sm" data-step-remove="' + idx + '" title="删除步骤"' + (draft.steps.length <= 1 ? ' disabled' : '') + '>' +
                          '<span class="material-symbols-outlined" style="font-size:15px;color:var(--rose)">delete</span>' +
                        '</button>' +
                      '</div>' +
                    '</div>' +
                    '<div class="pg-modal-row-2">' +
                      '<div class="pg-modal-field">' +
                        '<label>目标 MCP 服务</label>' +
                        (serverMcps.length > 0
                          ? '<select class="wb-select" data-step-mcp-sel="' + idx + '">' + mcpOptionsHtml + '</select>'
                          : '<input type="text" class="wb-input wb-mono" data-step-mcp-slug="' + idx + '" value="' + esc(step.mcpSlug) + '" placeholder="当前节点暂无已部署 MCP，可手动输入 slug" />') +
                      '</div>' +
                      '<div class="pg-modal-field">' +
                        '<label>调用工具 Tool</label>' +
                        toolControlHtml +
                      '</div>' +
                    '</div>' +
                    '<div class="pg-modal-field">' +
                      '<label>' +
                        '<span>工具参数 JSON (arguments)</span>' +
                        '<span class="pg-json-status ' + (jsonOk ? 'is-ok' : 'is-err') + '" data-step-json-status="' + idx + '">' +
                          (jsonOk ? '✓ 合法 JSON' : ('✕ ' + esc(jsonCheck.ok ? '必须为 JSON 对象' : jsonCheck.error))) +
                        '</span>' +
                      '</label>' +
                      '<textarea class="wb-textarea wb-mono" rows="3" spellcheck="false" data-step-args="' + idx + '" placeholder="{ }">' + esc(step.argumentsText) + '</textarea>' +
                    '</div>' +
                  '</div>'
                );
              }).join('');

              // Bind step controls
              listHost.querySelectorAll('[data-step-mcp-sel]').forEach(function (selEl) {
                selEl.addEventListener('change', function () {
                  var i = Number(selEl.getAttribute('data-step-mcp-sel'));
                  var m = serverMcps.find(function (x) { return x.id === selEl.value; });
                  if (m) {
                    draft.steps[i].mcpId = m.id;
                    draft.steps[i].mcpSlug = m.slug || m.name;
                    var firstTool = Array.isArray(m.tools) && m.tools.length > 0 ? m.tools[0] : null;
                    draft.steps[i].toolName = firstTool ? firstTool.name : '';
                    draft.steps[i].argumentsText = JSON.stringify(firstTool ? buildDefaultArgsFromSchema(firstTool) : {}, null, 2);
                  }
                  renderStepCards();
                });
              });

              listHost.querySelectorAll('[data-step-mcp-slug]').forEach(function (inp) {
                inp.addEventListener('input', function () {
                  var i = Number(inp.getAttribute('data-step-mcp-slug'));
                  draft.steps[i].mcpSlug = inp.value.trim();
                });
              });

              listHost.querySelectorAll('[data-step-tool-sel]').forEach(function (selEl) {
                selEl.addEventListener('change', function () {
                  var i = Number(selEl.getAttribute('data-step-tool-sel'));
                  draft.steps[i].toolName = selEl.value;
                  var m = findMcpForStep(draft.steps[i]);
                  var t = m && Array.isArray(m.tools) ? m.tools.find(function (x) { return x.name === selEl.value; }) : null;
                  if (t) {
                    draft.steps[i].argumentsText = JSON.stringify(buildDefaultArgsFromSchema(t), null, 2);
                  }
                  renderStepCards();
                });
              });

              listHost.querySelectorAll('[data-step-tool-input]').forEach(function (inp) {
                inp.addEventListener('input', function () {
                  var i = Number(inp.getAttribute('data-step-tool-input'));
                  draft.steps[i].toolName = inp.value;
                });
              });

              listHost.querySelectorAll('[data-step-args]').forEach(function (ta) {
                ta.addEventListener('input', function () {
                  var i = Number(ta.getAttribute('data-step-args'));
                  draft.steps[i].argumentsText = ta.value;
                  var stBadge = listHost.querySelector('[data-step-json-status="' + i + '"]');
                  if (stBadge) {
                    var chk = tryParseJson(ta.value.trim() || '{}');
                    var ok = chk.ok && isPlainObject(chk.value);
                    stBadge.className = 'pg-json-status ' + (ok ? 'is-ok' : 'is-err');
                    stBadge.textContent = ok ? '✓ 合法 JSON' : ('✕ ' + (chk.ok ? '必须为 JSON 对象' : chk.error));
                  }
                });
              });
            }

            function renderScheduleInputs() {
              var host = bodyEl.querySelector('#pg-modal-sched-body');
              if (!host) return;
              if (draft.scheduleType === 'interval') {
                host.innerHTML =
                  '<div class="pg-modal-field">' +
                    '<label><span>执行间隔（分钟）</span><span class="wb-hint wb-mono">最小 1 分钟</span></label>' +
                    '<input type="number" min="1" max="43200" class="wb-input wb-mono" id="pg-cron-interval-inp" value="' + esc(String(draft.intervalMinutes)) + '" />' +
                  '</div>' +
                  '<div class="pg-preset-chips">' +
                    INTERVAL_PRESETS.map(function (p) {
                      return '<button type="button" class="pg-preset-chip" data-preset-interval="' + p.minutes + '">' + esc(p.label) + '</button>';
                    }).join('') +
                  '</div>';
                var inv = host.querySelector('#pg-cron-interval-inp');
                if (inv) {
                  inv.addEventListener('input', function () {
                    draft.intervalMinutes = Math.max(1, Number(inv.value) || 1);
                  });
                }
              } else {
                host.innerHTML =
                  '<div class="pg-modal-field">' +
                    '<label><span>标准 5 段 Cron 表达式</span><span class="wb-hint wb-mono">分 时 日 月 周</span></label>' +
                    '<input type="text" class="wb-input wb-mono" id="pg-cron-expr-inp" value="' + esc(draft.cronExpr) + '" placeholder="0 9 * * *" spellcheck="false" />' +
                  '</div>' +
                  '<div class="pg-preset-chips">' +
                    CRON_PRESETS.map(function (p) {
                      return '<button type="button" class="pg-preset-chip" data-preset-cron="' + esc(p.expr) + '">' + esc(p.label + ' · ' + p.expr) + '</button>';
                    }).join('') +
                  '</div>';
                var exprInp = host.querySelector('#pg-cron-expr-inp');
                if (exprInp) {
                  exprInp.addEventListener('input', function () {
                    draft.cronExpr = exprInp.value;
                  });
                }
              }
            }

            bodyEl.innerHTML =
              '<form class="pg-modal-form" id="pg-cron-modal-form">' +
                '<div class="pg-modal-row-2">' +
                  '<div class="pg-modal-field">' +
                    '<label><span>任务名称 <span class="pg-req-star">*</span></span></label>' +
                    '<input type="text" class="wb-input" id="pg-cron-name-inp" value="' + esc(draft.name) + '" placeholder="如：每小时生产库慢查询巡检" required />' +
                  '</div>' +
                  '<div class="pg-modal-field">' +
                    '<label><span>目标服务器节点 <span class="pg-req-star">*</span></span></label>' +
                    '<select class="wb-select" id="pg-cron-srv-inp">' +
                      (servers.length > 0
                        ? servers.map(function (s) {
                            return '<option value="' + esc(s.id) + '"' + (draft.serverId === s.id ? ' selected' : '') + '>' + esc(s.name + ' (' + s.env + ')') + '</option>';
                          }).join('')
                        : '<option value="">暂无已配置服务器</option>') +
                    '</select>' +
                  '</div>' +
                '</div>' +
                '<div class="pg-modal-row-2">' +
                  '<div class="pg-modal-field">' +
                    '<label><span>任务描述</span></label>' +
                    '<input type="text" class="wb-input" id="pg-cron-desc-inp" value="' + esc(draft.description) + '" placeholder="简述该自动化管道的业务用途" />' +
                  '</div>' +
                  '<div class="pg-modal-field">' +
                    '<label><span>保存后启用状态</span></label>' +
                    '<div class="pg-bool-row">' +
                      '<label class="wb-switch">' +
                        '<input type="checkbox" id="pg-cron-enabled-inp"' + (draft.enabled ? ' checked' : '') + ' />' +
                      '</label>' +
                      '<span class="pg-bool-val" id="pg-cron-enabled-lbl">' + (draft.enabled ? '已启用调度' : '暂不启用（暂停）') + '</span>' +
                    '</div>' +
                  '</div>' +
                '</div>' +
                '<div class="pg-sched-box">' +
                  '<div class="wb-row-between">' +
                    '<span style="font-size:12.5px;font-weight:600;color:var(--text-primary)">调度触发规则</span>' +
                    '<div class="wb-segmented">' +
                      '<button type="button" class="wb-segmented-item' + (draft.scheduleType === 'interval' ? ' is-active' : '') + '" data-sched-type="interval">固定间隔分钟</button>' +
                      '<button type="button" class="wb-segmented-item' + (draft.scheduleType === 'cron' ? ' is-active' : '') + '" data-sched-type="cron">Cron 表达式</button>' +
                    '</div>' +
                  '</div>' +
                  '<div id="pg-modal-sched-body" style="display:flex;flex-direction:column;gap:10px"></div>' +
                '</div>' +
                '<div style="display:flex;flex-direction:column;gap:10px">' +
                  '<div class="pg-steps-header">' +
                    '<div class="wb-row" style="gap:8px">' +
                      '<span style="font-size:13px;font-weight:600;color:var(--text-primary)">多步骤工具执行管道</span>' +
                      '<span class="wb-badge wb-badge-cyan" id="pg-modal-steps-count">' + draft.steps.length + '</span>' +
                    '</div>' +
                    '<button type="button" class="wb-btn wb-btn-sm" data-modal-add-step>' +
                      '<span class="material-symbols-outlined">add</span>' +
                      '<span>添加步骤</span>' +
                    '</button>' +
                  '</div>' +
                  '<div class="pg-steps-list" id="pg-modal-steps-list"></div>' +
                '</div>' +
                '<div class="pg-modal-footer">' +
                  '<button type="button" class="wb-btn wb-btn-ghost" data-modal-cancel>取消</button>' +
                  '<button type="submit" class="wb-btn wb-btn-primary" id="pg-cron-save-btn">' +
                    '<span class="material-symbols-outlined">save</span>' +
                    '<span>' + (isEdit ? '保存并同步到远端' : '创建定时任务') + '</span>' +
                  '</button>' +
                '</div>' +
              '</form>';

            renderScheduleInputs();
            renderStepCards();

            var nameInp = bodyEl.querySelector('#pg-cron-name-inp');
            var descInp = bodyEl.querySelector('#pg-cron-desc-inp');
            var srvInp = bodyEl.querySelector('#pg-cron-srv-inp');
            var enInp = bodyEl.querySelector('#pg-cron-enabled-inp');
            var enLbl = bodyEl.querySelector('#pg-cron-enabled-lbl');

            if (nameInp) nameInp.addEventListener('input', function () { draft.name = nameInp.value; });
            if (descInp) descInp.addEventListener('input', function () { draft.description = descInp.value; });
            if (srvInp) {
              srvInp.addEventListener('change', function () {
                draft.serverId = srvInp.value;
                var srvMcps = mcps.filter(function (m) { return m.serverId === draft.serverId; });
                var hadMismatch = false;
                draft.steps = draft.steps.map(function (st) {
                  if (st.mcpId && srvMcps.some(function (m) { return m.id === st.mcpId; })) {
                    return st;
                  }
                  if (!st.mcpId && st.mcpSlug) {
                    var bySlug = srvMcps.find(function (m) { return m.slug === st.mcpSlug || m.name === st.mcpSlug; });
                    if (bySlug) {
                      st.mcpId = bySlug.id;
                      st.mcpSlug = bySlug.slug || bySlug.name;
                      return st;
                    }
                  }
                  hadMismatch = true;
                  return createDefaultStepForServer(draft.serverId);
                });
                if (hadMismatch) {
                  ctx.ui.toast('已切换目标服务器，步骤已重置为当前节点下的 MCP 服务', 'info', 2400);
                }
                renderStepCards();
              });
            }
            if (enInp) {
              enInp.addEventListener('change', function () {
                draft.enabled = Boolean(enInp.checked);
                if (enLbl) enLbl.textContent = draft.enabled ? '已启用调度' : '暂不启用（暂停）';
              });
            }

            bodyEl.addEventListener('click', function (ev) {
              var target = ev.target;
              if (!target) return;

              var cancelBtn = target.closest('[data-modal-cancel]');
              if (cancelBtn) {
                close();
                return;
              }

              var schedBtn = target.closest('[data-sched-type]');
              if (schedBtn) {
                draft.scheduleType = schedBtn.getAttribute('data-sched-type');
                bodyEl.querySelectorAll('[data-sched-type]').forEach(function (b) {
                  b.classList.toggle('is-active', b === schedBtn);
                });
                renderScheduleInputs();
                return;
              }

              var invPreset = target.closest('[data-preset-interval]');
              if (invPreset) {
                draft.intervalMinutes = Number(invPreset.getAttribute('data-preset-interval')) || 60;
                var inp = bodyEl.querySelector('#pg-cron-interval-inp');
                if (inp) inp.value = String(draft.intervalMinutes);
                return;
              }

              var cronPreset = target.closest('[data-preset-cron]');
              if (cronPreset) {
                draft.cronExpr = cronPreset.getAttribute('data-preset-cron') || '0 * * * *';
                var expr = bodyEl.querySelector('#pg-cron-expr-inp');
                if (expr) expr.value = draft.cronExpr;
                return;
              }

              if (target.closest('[data-modal-add-step]')) {
                draft.steps.push(createDefaultStepForServer(draft.serverId));
                renderStepCards();
                return;
              }

              var fillBtn = target.closest('[data-step-fill-defaults]');
              if (fillBtn) {
                var fi = Number(fillBtn.getAttribute('data-step-fill-defaults'));
                var stObj = draft.steps[fi];
                var m = findMcpForStep(stObj);
                var t = m && Array.isArray(m.tools) ? m.tools.find(function (x) { return x.name === stObj.toolName; }) : null;
                stObj.argumentsText = JSON.stringify(t ? buildDefaultArgsFromSchema(t) : {}, null, 2);
                renderStepCards();
                return;
              }

              var upBtn = target.closest('[data-step-move-up]');
              if (upBtn) {
                var uiIdx = Number(upBtn.getAttribute('data-step-move-up'));
                if (uiIdx > 0) {
                  var tmpU = draft.steps[uiIdx - 1];
                  draft.steps[uiIdx - 1] = draft.steps[uiIdx];
                  draft.steps[uiIdx] = tmpU;
                  renderStepCards();
                }
                return;
              }

              var downBtn = target.closest('[data-step-move-down]');
              if (downBtn) {
                var diIdx = Number(downBtn.getAttribute('data-step-move-down'));
                if (diIdx < draft.steps.length - 1) {
                  var tmpD = draft.steps[diIdx + 1];
                  draft.steps[diIdx + 1] = draft.steps[diIdx];
                  draft.steps[diIdx] = tmpD;
                  renderStepCards();
                }
                return;
              }

              var rmBtn = target.closest('[data-step-remove]');
              if (rmBtn) {
                var riIdx = Number(rmBtn.getAttribute('data-step-remove'));
                if (draft.steps.length > 1) {
                  draft.steps.splice(riIdx, 1);
                  renderStepCards();
                }
              }
            });

            var form = bodyEl.querySelector('#pg-cron-modal-form');
            if (form) {
              form.addEventListener('submit', async function (ev) {
                ev.preventDefault();
                if (draft.saving) return;

                var cleanName = String(draft.name || '').trim();
                if (!cleanName) {
                  ctx.ui.toast('请填写定时任务名称', 'warning');
                  return;
                }
                if (draft.scheduleType === 'cron') {
                  var fields = String(draft.cronExpr || '').trim().split(/\s+/).filter(Boolean);
                  if (fields.length !== 5) {
                    ctx.ui.toast('Cron 表达式需为标准 5 段格式（分 时 日 月 周）', 'warning');
                    return;
                  }
                } else {
                  var invEl = bodyEl.querySelector('#pg-cron-interval-inp');
                  if (invEl && invEl.validity && invEl.validity.badInput) {
                    ctx.ui.toast('固定间隔必须为有效数字', 'warning');
                    return;
                  }
                  var mins = Number(draft.intervalMinutes);
                  if (!isFinite(mins) || mins < 1) {
                    ctx.ui.toast('固定间隔必须为大于等于 1 的分钟数', 'warning');
                    return;
                  }
                }

                var compiledSteps = [];
                for (var sIdx = 0; sIdx < draft.steps.length; sIdx++) {
                  var st = draft.steps[sIdx];
                  var m = findMcpForStep(st);
                  var isForeignMcp = Boolean(st.mcpId && !m && mcps.some(function (x) { return x.id === st.mcpId && x.serverId !== draft.serverId; }));
                  if (isForeignMcp) {
                    ctx.ui.toast('步骤 #' + (sIdx + 1) + ' 引用了其他节点的 MCP，请重新选择当前节点下的服务', 'warning');
                    return;
                  }
                  var slug = (m && (m.slug || m.name)) || (!isForeignMcp ? String(st.mcpSlug || '').trim() : '');
                  var tName = String(st.toolName || '').trim();
                  if (!slug || !tName) {
                    ctx.ui.toast('步骤 #' + (sIdx + 1) + ' 需指定当前节点的目标 MCP 和工具名称', 'warning');
                    return;
                  }
                  var chk = tryParseJson(String(st.argumentsText || '').trim() || '{}');
                  if (!chk.ok || !isPlainObject(chk.value)) {
                    ctx.ui.toast('步骤 #' + (sIdx + 1) + ' 参数不是合法 JSON 对象', 'warning');
                    return;
                  }
                  compiledSteps.push({
                    mcpId: (m && m.id) || '',
                    mcpSlug: slug,
                    toolName: tName,
                    arguments: chk.value
                  });
                }

                var payload = Object.assign(
                  isEdit ? deepClone(existingOrDraft) : {},
                  {
                    name: cleanName,
                    description: String(draft.description || '').trim(),
                    serverId: draft.serverId,
                    enabled: Boolean(draft.enabled),
                    scheduleType: draft.scheduleType,
                    intervalMinutes: Math.max(1, Number(draft.intervalMinutes) || 60),
                    cronExpr: String(draft.cronExpr || '0 * * * *').trim(),
                    steps: compiledSteps
                  }
                );
                if (!isEdit) delete payload.id;

                var targetServer = findServer(getState(), draft.serverId);
                var saveBtn = bodyEl.querySelector('#pg-cron-save-btn');
                draft.saving = true;
                if (saveBtn) {
                  saveBtn.disabled = true;
                  saveBtn.innerHTML = '<span class="material-symbols-outlined wb-spin">progress_activity</span><span>正在保存…</span>';
                }

                try {
                  await ctx.adapter.saveCronJob(targetServer, payload);
                  ctx.ui.toast((isEdit ? '已更新定时任务：' : '已创建定时任务：') + cleanName, 'success');
                  close();
                  uiState.activeTab = 'cron';
                  lastTabMemory = 'cron';
                  applyTabVisibility();
                  var latest = getState();
                  renderMetricsSlot(latest);
                  renderTabsSlot(latest);
                  renderCronListSlot(latest);
                } catch (err) {
                  ctx.ui.toast('保存定时任务失败：' + (err && err.message ? err.message : String(err)), 'error');
                  draft.saving = false;
                  if (saveBtn) {
                    saveBtn.disabled = false;
                    saveBtn.innerHTML = '<span class="material-symbols-outlined">save</span><span>' + (isEdit ? '保存并同步到远端' : '创建定时任务') + '</span>';
                  }
                }
              });
            }
          }
        });
      }

      /* ---------------- Tab Switching & Full Render ---------------- */

      function applyTabVisibility() {
        var pgPane = container.querySelector('#pg-playground-pane');
        var crPane = container.querySelector('#pg-cron-pane');
        if (pgPane) pgPane.classList.toggle('is-hidden', uiState.activeTab !== 'playground');
        if (crPane) crPane.classList.toggle('is-hidden', uiState.activeTab !== 'cron');
        syncTopbarRunButton();
      }

      function resolveHistoryResponseStatus(item) {
        if (!item) return 'error';
        if (item.ok) return 'ok';
        if (item.result && item.result.isError === true) return 'tool_error';
        return 'error';
      }

      function switchTab(tab) {
        var next = tab === 'cron' ? 'cron' : 'playground';
        var prev = uiState.activeTab;
        uiState.activeTab = next;
        lastTabMemory = next;
        var state = getState();
        renderTabsSlot(state);
        applyTabVisibility();
        if (next === 'cron') {
          ensureCronScaffold(state);
          syncCronServerFilterOptions(state);
          renderCronListSlot(state);
          if (prev !== 'cron' && state.settings && state.settings.connectionMode === 'live') {
            syncCronJobsFromRemote({ silent: true });
          }
        } else {
          ensurePlaygroundScaffold(state);
          ensureValidSelection(state);
          renderToolNavigator(state);
          renderRunnerSlot(state);
          renderResponseSlot();
          renderHistorySlot(state);
        }
      }

      function replayHistoryItem(historyId, focusRunner) {
        var state = getState();
        var item = (state.playgroundHistory || []).find(function (h) { return h.id === historyId; });
        if (!item) return;

        var mcp = findMcp(state, item.mcpId) ||
          (state.mcps || []).find(function (m) { return m.name === item.mcpName && (!item.serverId || m.serverId === item.serverId); });
        if (!mcp) {
          ctx.ui.toast('该历史记录对应的 MCP 实例已不存在', 'warning');
          return;
        }
        var tool = (Array.isArray(mcp.tools) ? mcp.tools : []).find(function (t) { return t.name === item.toolName; });
        if (!tool) {
          tool = { name: item.toolName, description: '来自历史记录的工具调用', inputSchema: { type: 'object', properties: {} } };
        }

        uiState.activeTab = 'playground';
        lastTabMemory = 'playground';
        applyTabVisibility();
        ensurePlaygroundScaffold(state);
        loadToolIntoRunner(mcp, tool, item.arguments || {});

        uiState.lastResponse = {
          status: resolveHistoryResponseStatus(item),
          latencyMs: item.latencyMs,
          ts: item.ts,
          toolName: item.toolName,
          mcpName: item.mcpName || mcp.name,
          serverName: item.serverName || 'node',
          result: item.result,
          error: item.error
        };

        renderTabsSlot(state);
        renderToolNavigator(state);
        renderRunnerSlot(state);
        renderResponseSlot();

        if (focusRunner) {
          ctx.ui.toast('已载入历史调用参数，可直接点击「执行调用 Run」重放', 'info', 2400);
          var runnerEl = container.querySelector('#pg-runner-slot');
          if (runnerEl && typeof runnerEl.scrollIntoView === 'function') {
            runnerEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
        }
      }

      function jumpFromCronStep(jobId, stepIdx) {
        var state = getState();
        var job = (state.cronJobs || []).find(function (j) { return j.id === jobId; });
        if (!job || !Array.isArray(job.steps) || !job.steps[stepIdx]) return;
        var step = job.steps[stepIdx];
        var mcp = findMcp(state, step.mcpId) ||
          (state.mcps || []).find(function (m) { return m.serverId === job.serverId && m.slug === step.mcpSlug; }) ||
          (state.mcps || []).find(function (m) { return m.slug === step.mcpSlug; });
        if (!mcp) {
          ctx.ui.toast('未找到步骤对应的 MCP 实例：' + (step.mcpSlug || step.mcpId), 'warning');
          return;
        }
        var tool = (mcp.tools || []).find(function (t) { return t.name === step.toolName; });
        if (!tool) {
          ctx.ui.toast('未在「' + mcp.name + '」中找到工具：' + step.toolName, 'warning');
          return;
        }
        uiState.activeTab = 'playground';
        lastTabMemory = 'playground';
        applyTabVisibility();
        ensurePlaygroundScaffold(state);
        loadToolIntoRunner(mcp, tool, step.arguments || {});
        renderTabsSlot(state);
        renderToolNavigator(state);
        renderRunnerSlot(state);
        renderResponseSlot();
        ctx.ui.toast('已在工具实验室载入 ' + mcp.name + ' :: ' + tool.name, 'info', 2200);
      }

      /* ---------------- Event Delegation ---------------- */

      function onContainerClick(ev) {
        var target = ev.target;
        if (!target || !container.contains(target)) return;

        var navBtn = target.closest('[data-pg-nav]');
        if (navBtn) {
          ctx.navigate(navBtn.getAttribute('data-pg-nav'));
          return;
        }

        var tabBtn = target.closest('[data-pg-tab]');
        if (tabBtn) {
          switchTab(tabBtn.getAttribute('data-pg-tab'));
          return;
        }

        var inspectBtn = target.closest('[data-pg-inspect-mcp]');
        if (inspectBtn) {
          ev.stopPropagation();
          inspectMcpCapabilities(inspectBtn.getAttribute('data-pg-inspect-mcp'));
          return;
        }

        var startBtn = target.closest('[data-pg-start-mcp]');
        if (startBtn) {
          startStoppedMcp(startBtn.getAttribute('data-pg-start-mcp'));
          return;
        }

        var toolBtn = target.closest('[data-pg-select-tool]');
        if (toolBtn) {
          var mcpId = toolBtn.getAttribute('data-pg-select-mcp');
          var toolName = toolBtn.getAttribute('data-pg-select-tool');
          var state = getState();
          var mcp = findMcp(state, mcpId);
          var tool = mcp && Array.isArray(mcp.tools) ? mcp.tools.find(function (t) { return t.name === toolName; }) : null;
          if (mcp && tool) {
            loadToolIntoRunner(mcp, tool, null);
            renderToolNavigator(state);
            renderRunnerSlot(state);
          }
          return;
        }

        var modeBtn = target.closest('[data-pg-mode]');
        if (modeBtn) {
          var nextMode = modeBtn.getAttribute('data-pg-mode');
          if (nextMode === uiState.inputMode) return;
          var sel = findSelectedContext(getState());
          if (nextMode === 'form') {
            if (uiState.rawJsonError) {
              ctx.ui.toast('请先修复原始 JSON 语法错误后再切换到可视化表单', 'warning');
              return;
            }
            var parsed = tryParseJson(String(uiState.rawJsonText || '').trim() || '{}');
            if (!parsed.ok || !isPlainObject(parsed.value)) {
              ctx.ui.toast('原始 JSON 必须为合法对象 {...}', 'warning');
              return;
            }
            syncFormFromRawJson(sel.tool, parsed.value);
          } else {
            syncRawJsonFromForm(sel.tool);
          }
          uiState.inputMode = nextMode;
          renderRunnerSlot(getState());
          return;
        }

        var respViewBtn = target.closest('[data-pg-resp-view]');
        if (respViewBtn) {
          uiState.responseView = respViewBtn.getAttribute('data-pg-resp-view');
          renderResponseSlot();
          return;
        }

        var replayBtn = target.closest('[data-pg-replay]');
        if (replayBtn) {
          ev.stopPropagation();
          replayHistoryItem(replayBtn.getAttribute('data-pg-replay'), true);
          return;
        }

        var histRow = target.closest('[data-pg-inspect-history]');
        if (histRow) {
          var hId = histRow.getAttribute('data-pg-inspect-history');
          var hItem = (getState().playgroundHistory || []).find(function (x) { return x.id === hId; });
          if (hItem) {
            uiState.lastResponse = {
              status: resolveHistoryResponseStatus(hItem),
              latencyMs: hItem.latencyMs,
              ts: hItem.ts,
              toolName: hItem.toolName,
              mcpName: hItem.mcpName || 'mcp',
              serverName: hItem.serverName || 'node',
              result: hItem.result,
              error: hItem.error
            };
            renderResponseSlot();
          }
          return;
        }

        var jumpChip = target.closest('[data-pg-jump-step-job]');
        if (jumpChip) {
          jumpFromCronStep(
            jumpChip.getAttribute('data-pg-jump-step-job'),
            Number(jumpChip.getAttribute('data-pg-jump-step-idx'))
          );
          return;
        }

        var runCronBtn = target.closest('[data-pg-run-cron]');
        if (runCronBtn) {
          runCronJobNowAction(runCronBtn.getAttribute('data-pg-run-cron'));
          return;
        }

        var editCronBtn = target.closest('[data-pg-edit-cron]');
        if (editCronBtn) {
          var editId = editCronBtn.getAttribute('data-pg-edit-cron');
          var jobToEdit = (getState().cronJobs || []).find(function (j) { return j.id === editId; });
          if (jobToEdit) openCronModal(jobToEdit);
          return;
        }

        var delCronBtn = target.closest('[data-pg-delete-cron]');
        if (delCronBtn) {
          deleteCronJobAction(delCronBtn.getAttribute('data-pg-delete-cron'));
          return;
        }

        var expandBtn = target.closest('[data-pg-expand-cron]');
        if (expandBtn) {
          var expId = expandBtn.getAttribute('data-pg-expand-cron');
          uiState.expandedCronOutputs[expId] = !uiState.expandedCronOutputs[expId];
          renderCronListSlot(getState());
          return;
        }

        var copyCronOutBtn = target.closest('[data-pg-copy-cron-out]');
        if (copyCronOutBtn) {
          var outId = copyCronOutBtn.getAttribute('data-pg-copy-cron-out');
          var outJob = (getState().cronJobs || []).find(function (j) { return j.id === outId; });
          if (outJob && outJob.lastOutput) {
            ctx.ui.copyText(formatOutputPreview(outJob.lastOutput), '已复制定时任务输出');
          }
          return;
        }

        var actBtn = target.closest('[data-pg-action]');
        if (actBtn) {
          var action = actBtn.getAttribute('data-pg-action');
          var curState = getState();
          var curSel = findSelectedContext(curState);

          if (action === 'run-tool') {
            runCurrentTool();
          } else if (action === 'reset-args') {
            if (curSel.mcp && curSel.tool) {
              loadToolIntoRunner(curSel.mcp, curSel.tool, null);
              renderRunnerSlot(curState);
              ctx.ui.toast('参数已重置为 Schema 默认值', 'info', 2000);
            }
          } else if (action === 'format-json') {
            var chk = tryParseJson(String(uiState.rawJsonText || '').trim() || '{}');
            if (!chk.ok) {
              ctx.ui.toast('无法格式化：' + chk.error, 'warning');
              return;
            }
            uiState.rawJsonText = JSON.stringify(chk.value, null, 2);
            uiState.rawJsonError = null;
            var ta = container.querySelector('#pg-raw-json-input');
            if (ta) ta.value = uiState.rawJsonText;
            var stEl = container.querySelector('#pg-raw-json-status');
            if (stEl) {
              stEl.className = 'pg-json-status is-ok';
              stEl.textContent = '已格式化 · JSON 有效';
            }
          } else if (action === 'copy-curl') {
            if (!curSel.mcp || !curSel.tool) return;
            var resolved = resolveCurrentArgs(curSel.tool, false);
            var curlCmd = buildStreamableCurl(ctx.adapter, curSel.server, curSel.mcp, curSel.tool.name, resolved.args);
            ctx.ui.copyText(curlCmd, 'Streamable HTTP JSON-RPC cURL 命令已复制');
          } else if (action === 'convert-to-cron') {
            if (!curSel.mcp || !curSel.tool) return;
            var curArgs = resolveCurrentArgs(curSel.tool, false);
            openCronModal({
              name: '定时执行 ' + (curSel.mcp.slug || curSel.mcp.name) + ' :: ' + curSel.tool.name,
              description: curSel.tool.description || ('由工具实验室转换的定时任务：' + curSel.tool.name),
              serverId: curSel.server ? curSel.server.id : (curSel.mcp.serverId || ''),
              enabled: true,
              scheduleType: 'interval',
              intervalMinutes: 60,
              cronExpr: '0 * * * *',
              steps: [
                {
                  mcpId: curSel.mcp.id,
                  mcpSlug: curSel.mcp.slug || curSel.mcp.name,
                  toolName: curSel.tool.name,
                  arguments: isPlainObject(curArgs.args) ? curArgs.args : {}
                }
              ]
            });
          } else if (action === 'copy-result') {
            if (!uiState.lastResponse) return;
            var out = extractFormattedResponse(uiState.lastResponse.result, uiState.lastResponse.error);
            var textToCopy = uiState.responseView === 'envelope' ? out.envelope : out.copyPayload;
            ctx.ui.copyText(textToCopy, '已复制响应内容');
          } else if (action === 'clear-history') {
            ctx.ui.confirm({
              title: '清空调用历史？',
              message: '确认清除本地保存的全部 Playground 调试历史记录吗？',
              confirmText: '确认清空',
              danger: true
            }).then(function (confirmed) {
              if (!confirmed) return;
              if (typeof ctx.store.clearPlaygroundHistory === 'function') {
                ctx.store.clearPlaygroundHistory();
              }
              var latest = getState();
              renderHistorySlot(latest);
              renderMetricsSlot(latest);
              ctx.ui.toast('已清空调试历史记录', 'info');
            });
          } else if (action === 'sync-cron-remote') {
            syncCronJobsFromRemote();
          } else if (action === 'new-cron') {
            openCronModal(null);
          }
        }
      }

      function onContainerChange(ev) {
        var el = ev.target;
        if (!el || !container.contains(el)) return;
        if (el.matches('[data-pg-toggle-cron]')) {
          var jobId = el.getAttribute('data-pg-toggle-cron');
          toggleCronEnabled(jobId, Boolean(el.checked), el);
        }
      }

      /* ---------------- Initial Mount & Reactive Updates ---------------- */

      container.innerHTML =
        '<div class="pg-page">' +
          '<div id="pg-metrics-slot"></div>' +
          '<div id="pg-tabs-slot"></div>' +
          '<section class="pg-pane" id="pg-playground-pane"></section>' +
          '<section class="pg-pane is-hidden" id="pg-cron-pane"></section>' +
        '</div>';

      container.addEventListener('click', onContainerClick);
      container.addEventListener('change', onContainerChange);

      function handleExternalStateChange(nextState) {
        if (isUnmounted) return;
        // Always keep metrics, tabs, and non-input slots fresh without stealing focus
        renderMetricsSlot(nextState);
        renderTabsSlot(nextState);
        syncCronServerFilterOptions(nextState);

        var ae = document.activeElement;
        var runnerSlot = container.querySelector('#pg-runner-slot');
        var runnerHasFocus = Boolean(ae && runnerSlot && runnerSlot.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName));

        var scaffoldChanged = ensurePlaygroundScaffold(nextState);
        var selectionChanged = ensureValidSelection(nextState);

        if ((nextState.mcps || []).length > 0) {
          renderToolNavigator(nextState);
          var sel = findSelectedContext(nextState);
          var statusChanged = Boolean(sel.mcp && sel.mcp.status !== uiState.lastSelectedMcpStatus);

          if ((scaffoldChanged || selectionChanged || statusChanged) && !runnerHasFocus) {
            renderRunnerSlot(nextState);
          } else if (runnerSlot && sel.mcp) {
            // Surgically update MCP status pill inside runner without touching form inputs
            var pill = runnerSlot.querySelector('[data-pg-runner-pill]');
            if (pill) {
              var stMeta = mcpStatusMeta(sel.mcp.status);
              pill.className = 'wb-badge wb-badge-' + stMeta.tone;
              pill.innerHTML =
                '<span class="wb-dot wb-dot-' + stMeta.tone + '"></span>' +
                '<span>' + esc((sel.server ? sel.server.name : 'unknown') + ' / ' + sel.mcp.name) + '</span>';
            }
          }
          if (scaffoldChanged) {
            renderResponseSlot();
          }
        }
        renderHistorySlot(nextState);

        var cronListSlot = container.querySelector('#pg-cron-list-slot');
        var cronHasFocus = Boolean(ae && cronListSlot && cronListSlot.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName));
        if (cronListSlot && !cronHasFocus) {
          renderCronListSlot(nextState);
        }
      }

      var pageApi = {
        getActiveTab: function () { return uiState.activeTab; },
        switchTab: switchTab,
        runCurrentTool: runCurrentTool,
        openCronModal: openCronModal,
        onStateChange: handleExternalStateChange
      };
      activeApi = pageApi;

      var initState = getState();
      renderMetricsSlot(initState);
      renderTabsSlot(initState);
      ensurePlaygroundScaffold(initState);
      var initPicked = ensureValidSelection(initState);
      if (!initPicked) {
        var initSel = findSelectedContext(initState);
        if (initSel.mcp && initSel.tool) {
          loadToolIntoRunner(initSel.mcp, initSel.tool, (ctx.routeParams && ctx.routeParams.arguments) || null);
        }
      }
      ensureCronScaffold(initState);
      applyTabVisibility();

      if ((initState.mcps || []).length > 0) {
        renderToolNavigator(initState);
        renderRunnerSlot(initState);
        renderResponseSlot();
      }
      renderHistorySlot(initState);
      renderCronListSlot(initState);

      if (initState.settings && initState.settings.connectionMode === 'live') {
        syncCronJobsFromRemote({ silent: true });
      }

      return function cleanup() {
        isUnmounted = true;
        container.removeEventListener('click', onContainerClick);
        container.removeEventListener('change', onContainerChange);
        if (activeApi === pageApi) {
          activeApi = null;
        }
      };
    },

    onStateChange: function (state) {
      if (activeApi && typeof activeApi.onStateChange === 'function') {
        activeApi.onStateChange(state);
      }
    }
  });
})(window);
