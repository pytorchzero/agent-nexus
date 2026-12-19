/**
 * MCP Relay — AI Agent Global Config Center (`pages/agent-configs.js`)
 * Classic zero-build IIFE subpage self-registering via window.MCPRelay.registerPage().
 *
 * Capabilities:
 *  - Rules Library: Manage CLAUDE.md / AGENTS.md / .cursorrules / ANTIGRAVITY.md & custom rules
 *    with rich Markdown editor drawer, live targetPaths editor, remote push via pushAgentConfigToServer,
 *    local directory direct write (File System Access API + .md download fallback), and Bash/PowerShell heredoc commands.
 *  - Scenario Profiles: Named agent workspaces binding MCPs, Agent Rules, and Skills,
 *    with a unified aggregated mcp.json generator for Claude Code, Cursor, Antigravity, T3 Code & Codex,
 *    plus remote push and a companion one-liner Rules + Skills sync script.
 */
(function (global) {
  'use strict';

  if (!global.MCPRelay || typeof global.MCPRelay.registerPage !== 'function') {
    return;
  }

  var STYLE_ID = 'page-agent-configs-styles';

  var REMOTE_DIR_PRESETS = [
    { path: '~/.claude', label: 'Claude Code' },
    { path: '~/.codex', label: 'Codex' },
    { path: '~/.agents', label: 'Universal (.agents)' },
    { path: '~/.cursor', label: 'Cursor' },
    { path: '~/.gemini/antigravity', label: 'Antigravity' },
    { path: '~', label: 'Home (~)' }
  ];

  var RULE_FILE_SUGGESTIONS = [
    'CLAUDE.md',
    'AGENTS.md',
    '.cursorrules',
    'ANTIGRAVITY.md'
  ];

  var RULE_PRESETS = {
    'CLAUDE.md': {
      name: 'Claude Code 工程交付规范',
      targetFile: 'CLAUDE.md',
      targetPaths: ['~/.claude/CLAUDE.md', './CLAUDE.md'],
      scope: 'global',
      description: '统一代码风格、最小变更原则、安全红线与自动测试验收标准，支持多节点同步。',
      tags: ['claude', 'engineering', 'security'],
      content: [
        '# Global Engineering Rules (CLAUDE.md)',
        '',
        '## Core Principles',
        '- Keep diffs minimal, atomic, and backward-compatible.',
        '- Never hardcode secrets, Bearer tokens, or private SSH keys in tracked files.',
        '- Prefer zero-dependency standard library utilities for lightweight scripts.',
        '',
        '## Verification Checklist',
        '1. Run syntax and unit checks before concluding a task.',
        '2. Verify both dark and Daylight light mode contrast when editing frontend CSS.',
        '3. Summarize modified files and verification outputs concisely.'
      ].join('\n') + '\n'
    },
    'AGENTS.md': {
      name: '多 Agent 协作总纲 (AGENTS.md)',
      targetFile: 'AGENTS.md',
      targetPaths: ['~/.agents/AGENTS.md', '~/.codex/AGENTS.md'],
      scope: 'global',
      description: '适用于 Codex / Antigravity / T3 Code 的跨工具共享上下文、安全边界与命令约定。',
      tags: ['codex', 'antigravity', 'shared'],
      content: [
        '# Shared AI Agents Contract (AGENTS.md)',
        '',
        '## Environment & Safety',
        '- Confirm target host before executing destructive remote commands.',
        '- Store sensitive credentials in MCP Relay Secret Vault and reference via `${VAULT.KEY}`.',
        '- Prefer Streamable HTTP MCP endpoints over raw ad-hoc shell pipes.',
        '',
        '## Communication',
        '- Default language: Simplified Chinese with accurate English technical identifiers.'
      ].join('\n') + '\n'
    },
    '.cursorrules': {
      name: 'Cursor 项目前端架构守卫',
      targetFile: '.cursorrules',
      targetPaths: ['./.cursorrules'],
      scope: 'project',
      description: '约束 Cursor IDE 在编辑前端组件时严格使用语义化 CSS 变量与无障碍对比度。',
      tags: ['cursor', 'frontend', 'design-system'],
      content: [
        '# Cursor Workspace Rules (.cursorrules)',
        '',
        '- Never hardcode dark-only hex colors inside component styles; always use CSS variables.',
        '- Keep scripts compatible with zero-build static hosting when editing workbench modules.',
        '- Validate JSON schemas and error boundaries before invoking remote MCP tools.'
      ].join('\n') + '\n'
    },
    'ANTIGRAVITY.md': {
      name: 'Antigravity 自主工作流规范',
      targetFile: 'ANTIGRAVITY.md',
      targetPaths: ['~/.gemini/antigravity/ANTIGRAVITY.md', './ANTIGRAVITY.md'],
      scope: 'global',
      description: '规范 Antigravity Agent 的计划拆解、工具调用审计与多节点 MCP 协同策略。',
      tags: ['antigravity', 'workflow', 'mcp'],
      content: [
        '# Antigravity Agent Instructions (ANTIGRAVITY.md)',
        '',
        '## Execution Discipline',
        '- Read architecture contracts before modifying shared modules.',
        '- Prefer MCP Relay managed endpoints for database, repository, and filesystem access.',
        '- Always verify changes with automated syntax or test checks before reporting completion.'
      ].join('\n') + '\n'
    }
  };

  var CLIENT_DEFS = [
    {
      id: 'claude',
      label: 'Claude Code',
      defaultDir: '~',
      defaultFile: '.claude.json',
      pathHint: '全局 ~/.claude.json（或项目根目录 ./.mcp.json）',
      formatEntry: function (endpointUrl, isSse, headers) {
        return {
          type: isSse ? 'sse' : 'http',
          url: endpointUrl,
          headers: headers
        };
      }
    },
    {
      id: 'cursor',
      label: 'Cursor',
      defaultDir: '~/.cursor',
      defaultFile: 'mcp.json',
      pathHint: '~/.cursor/mcp.json 或 .cursor/mcp.json',
      formatEntry: function (endpointUrl, isSse, headers) {
        return {
          url: endpointUrl,
          transport: isSse ? 'sse' : 'streamable-http',
          headers: headers
        };
      }
    },
    {
      id: 'antigravity',
      label: 'Antigravity',
      defaultDir: '~/.gemini/antigravity',
      defaultFile: 'mcp_config.json',
      pathHint: '~/.gemini/antigravity/mcp_config.json',
      formatEntry: function (endpointUrl, isSse, headers) {
        return {
          serverUrl: endpointUrl,
          transport: isSse ? 'sse' : 'streamable-http',
          headers: headers
        };
      }
    },
    {
      id: 't3-code',
      label: 'T3 Code',
      defaultDir: '~/.t3',
      defaultFile: 'mcp.json',
      pathHint: '~/.t3/mcp.json',
      formatEntry: function (endpointUrl, isSse, headers) {
        return {
          transport: isSse ? 'sse' : 'http',
          url: endpointUrl,
          headers: headers,
          enabled: true
        };
      }
    },
    {
      id: 'codex',
      label: 'Codex',
      defaultDir: '~/.codex',
      defaultFile: 'mcp.json',
      pathHint: '~/.codex/mcp.json (或同步至 config.toml)',
      formatEntry: function (endpointUrl, isSse, headers) {
        return {
          type: isSse ? 'sse' : 'streamable-http',
          url: endpointUrl,
          http_headers: headers
        };
      }
    }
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

  function sanitizeSlug(raw) {
    return String(raw || 'item')
      .trim()
      .toLowerCase()
      .replace(/-mcp$/, '')
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 62) || 'item';
  }

  function sanitizeRelFileName(raw, fallback) {
    var cleaned = String(raw || '')
      .trim()
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
      .split('/')
      .filter(function (seg) { return seg && seg !== '.' && seg !== '..'; })
      .join('/');
    return cleaned || (fallback || 'CLAUDE.md');
  }

  function utf8ToBase64(str) {
    try {
      var bytes = new TextEncoder().encode(String(str || ''));
      var bin = '';
      for (var i = 0; i < bytes.length; i++) {
        bin += String.fromCharCode(bytes[i]);
      }
      return global.btoa(bin);
    } catch (_) {
      return global.btoa(unescape(encodeURIComponent(String(str || ''))));
    }
  }

  function formatBytes(str) {
    var len = String(str || '').length;
    if (len < 1024) return len + ' B';
    return (len / 1024).toFixed(1) + ' KB';
  }

  function countLines(str) {
    if (!str) return 0;
    return String(str).split(/\r?\n/).length;
  }

  function getClientDef(clientId) {
    for (var i = 0; i < CLIENT_DEFS.length; i++) {
      if (CLIENT_DEFS[i].id === clientId) return CLIENT_DEFS[i];
    }
    return CLIENT_DEFS[0];
  }

  function extractTargetDirsFromPaths(targetPaths) {
    var list = Array.isArray(targetPaths) ? targetPaths : [];
    var dirs = [];
    list.forEach(function (rawPath) {
      var p = String(rawPath || '').trim().replace(/\\/g, '/');
      if (!p) return;
      var slashIdx = p.lastIndexOf('/');
      var dir = slashIdx > 0 ? p.slice(0, slashIdx) : '~';
      if (dir === '.' || dir === './' || dir === '') dir = '~';
      if (dirs.indexOf(dir) === -1) dirs.push(dir);
    });
    return dirs.length > 0 ? dirs : ['~/.claude'];
  }

  function computeRemotePreviewPaths(targetDirs, fileName) {
    var cleanFile = sanitizeRelFileName(fileName, 'CLAUDE.md');
    var dirs = Array.isArray(targetDirs) && targetDirs.length ? targetDirs : ['~'];
    return dirs.map(function (d) {
      var dir = String(d || '~').trim().replace(/\/+$/, '') || '~';
      return dir === '~' ? ('~/' + cleanFile) : (dir + '/' + cleanFile);
    });
  }

  function downloadTextFile(filename, content, mimeType) {
    var blob = new Blob([String(content || '')], { type: mimeType || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    global.setTimeout(function () {
      try { URL.revokeObjectURL(url); } catch (_) {}
    }, 1000);
  }

  function supportsFsAccess() {
    return typeof global.showDirectoryPicker === 'function';
  }

  function extractMarkdownExcerpt(content) {
    var lines = String(content || '').split(/\r?\n/);
    var picks = [];
    for (var i = 0; i < lines.length; i++) {
      var t = lines[i].trim();
      if (!t || t === '---') continue;
      picks.push(t);
      if (picks.length >= 2) break;
    }
    return picks.join(' · ') || '空内容，点击「编辑内容」开始编写规则指令';
  }

  /* ---- Safe Lightweight Markdown Renderer (Zero External Deps) ---- */

  function renderInlineMd(escapedLine) {
    return escapedLine
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>');
  }

  function renderMarkdownPreview(rawMd) {
    var text = String(rawMd || '').replace(/\r\n/g, '\n');
    if (!text.trim()) {
      return '<div style="color:var(--text-muted);font-size:12.5px">暂无内容可预览</div>';
    }
    var lines = text.split('\n');
    var html = [];
    var inCode = false;
    var codeBuf = [];
    var inList = false;

    function closeList() {
      if (inList) {
        html.push('</ul>');
        inList = false;
      }
    }

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (/^```/.test(line.trim())) {
        closeList();
        if (inCode) {
          html.push('<pre><code>' + esc(codeBuf.join('\n')) + '</code></pre>');
          codeBuf = [];
          inCode = false;
        } else {
          inCode = true;
        }
        continue;
      }
      if (inCode) {
        codeBuf.push(line);
        continue;
      }

      var trimmed = line.trim();
      if (!trimmed) {
        closeList();
        continue;
      }

      var hMatch = trimmed.match(/^(#{1,4})\s+(.*)$/);
      if (hMatch) {
        closeList();
        var level = Math.min(4, hMatch[1].length);
        html.push('<h' + level + '>' + renderInlineMd(esc(hMatch[2])) + '</h' + level + '>');
        continue;
      }

      if (/^---+$/.test(trimmed)) {
        closeList();
        html.push('<hr />');
        continue;
      }

      if (trimmed.indexOf('> ') === 0) {
        closeList();
        html.push('<blockquote>' + renderInlineMd(esc(trimmed.slice(2))) + '</blockquote>');
        continue;
      }

      var liMatch = trimmed.match(/^(?:[-*]|\d+\.)\s+(.*)$/);
      if (liMatch) {
        if (!inList) {
          html.push('<ul>');
          inList = true;
        }
        html.push('<li>' + renderInlineMd(esc(liMatch[1])) + '</li>');
        continue;
      }

      closeList();
      html.push('<p>' + renderInlineMd(esc(trimmed)) + '</p>');
    }

    if (inCode) {
      html.push('<pre><code>' + esc(codeBuf.join('\n')) + '</code></pre>');
    }
    closeList();
    return html.join('');
  }

  /* ---- Heredoc One-Liner Install Command Generator (Single Rule) ---- */

  function pickSafeHeredocTag(content, baseTag) {
    var tag = baseTag || 'EOF_MCPR_RULE';
    var counter = 1;
    var text = String(content || '');
    while (new RegExp('^' + tag + '$', 'm').test(text)) {
      tag = (baseTag || 'EOF_MCPR_RULE') + '_' + counter;
      counter++;
    }
    return tag;
  }

  function escapeBashDoubleQuoted(str) {
    return String(str == null ? '' : str).replace(/(["\\$`])/g, '\\$1');
  }

  function psSingleQuote(str) {
    return "'" + String(str == null ? '' : str).replace(/'/g, "''") + "'";
  }

  function normalizeBashPath(rawPath) {
    var p = String(rawPath || '').trim().replace(/\\/g, '/');
    if (p === '~') return '"$HOME"';
    if (p.indexOf('~/') === 0) return '"$HOME/' + escapeBashDoubleQuoted(p.slice(2)) + '"';
    return '"' + escapeBashDoubleQuoted(p) + '"';
  }

  function normalizePsPath(rawPath) {
    var p = String(rawPath || '').trim().replace(/\//g, '\\');
    if (p === '~') return '$HOME';
    if (p.indexOf('~\\') === 0) return '(Join-Path $HOME ' + psSingleQuote(p.slice(2)) + ')';
    return psSingleQuote(p);
  }

  function generateRuleInstallCommand(rule, shellType) {
    var paths = Array.isArray(rule.targetPaths) && rule.targetPaths.length > 0
      ? rule.targetPaths.slice()
      : ['~/.claude/' + sanitizeRelFileName(rule.targetFile, 'CLAUDE.md')];
    var content = String(rule.content || '');
    var contentWithNl = content.endsWith('\n') ? content : (content + '\n');

    if (shellType === 'powershell') {
      var hasPsHereClose = /^'@\s*$/m.test(content);
      var psLines = [
        '# MCP Relay — 安装 Agent 规则: ' + (rule.name || rule.targetFile) + ' (PowerShell)',
        '$ErrorActionPreference = "Stop"',
        '$Utf8NoBom = [System.Text.UTF8Encoding]::new($false)'
      ];
      if (hasPsHereClose) {
        psLines.push('$Content = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String("' + utf8ToBase64(content) + '"))');
      } else {
        psLines.push('$Content = @\'');
        psLines.push(content.replace(/\r\n/g, '\n'));
        psLines.push('\'@');
      }
      psLines.push('$Targets = @(' + paths.map(normalizePsPath).join(', ') + ')');
      psLines.push('foreach ($Dest in $Targets) {');
      psLines.push('  $Parent = Split-Path -Parent $Dest');
      psLines.push('  if ($Parent -and !(Test-Path $Parent)) { New-Item -ItemType Directory -Force -Path $Parent | Out-Null }');
      psLines.push('  [System.IO.File]::WriteAllText($Dest, $Content, $Utf8NoBom)');
      psLines.push('  Write-Host "Written: $Dest" -ForegroundColor Green');
      psLines.push('}');
      return psLines.join('\n');
    }

    // Default: Bash (Linux / macOS) with quoted heredoc
    var tag = pickSafeHeredocTag(content, 'EOF_MCPR_RULE');
    var firstBashPath = normalizeBashPath(paths[0]);
    var shLines = [
      '# MCP Relay — 安装 Agent 规则: ' + (rule.name || rule.targetFile) + ' (Bash / Zsh)',
      'set -euo pipefail',
      'mkdir -p "$(dirname ' + firstBashPath + ')" && cat <<\'' + tag + '\' > ' + firstBashPath,
      contentWithNl + tag
    ];
    for (var i = 1; i < paths.length; i++) {
      var extraPath = normalizeBashPath(paths[i]);
      shLines.push('mkdir -p "$(dirname ' + extraPath + ')" && cp ' + firstBashPath + ' ' + extraPath);
    }
    shLines.push('echo "Done! Installed ' + escapeBashDoubleQuoted(rule.targetFile || 'rule') + ' to ' + paths.length + ' path(s)."');
    return shLines.join('\n');
  }

  /* ---- Unified Aggregated mcp.json Generator (Profile) ---- */

  function buildAggregatedMcpJson(profile, state, clientId, options) {
    var opts = options || {};
    var maskTokens = Boolean(opts.maskTokens);
    var clientDef = getClientDef(clientId);
    var servers = Array.isArray(state.servers) ? state.servers : [];
    var allMcps = Array.isArray(state.mcps) ? state.mcps : [];
    var boundIds = Array.isArray(profile && profile.mcpIds) ? profile.mcpIds : [];

    var adapter = global.MCPRelay && global.MCPRelay.adapter;
    var mcpServers = {};
    var usedKeys = {};
    var runningCount = 0;
    var entries = [];

    boundIds.forEach(function (id) {
      var mcp = allMcps.find(function (m) { return m.id === id; });
      if (!mcp) return;
      if (mcp.status === 'running') runningCount++;

      var server = servers.find(function (s) { return s.id === mcp.serverId; }) || null;
      var baseSlug = sanitizeSlug(mcp.slug || mcp.name || 'mcp-service');
      var key = baseSlug;
      if (usedKeys[key]) {
        var srvSuffix = server ? sanitizeSlug(server.name) : 'node';
        key = baseSlug + '-' + srvSuffix;
        var counter = 2;
        while (usedKeys[key]) {
          key = baseSlug + '-' + srvSuffix + '-' + counter;
          counter++;
        }
      }
      usedKeys[key] = true;

      var baseUrl = mcp.endpointUrl ||
        (adapter && typeof adapter.getMcpExposedUrl === 'function' ? adapter.getMcpExposedUrl(server, baseSlug) : '') ||
        ('https://127.0.0.1:8443/mcp/' + baseSlug);
      var isSse = Boolean(
        mcp.exposedProtocol === 'SSE' ||
        mcp.exposedProtocol === 'stdio->SSE' ||
        mcp.transport === 'sse'
      );
      var endpointUrl = isSse && !/\/sse$/i.test(baseUrl) ? (baseUrl + '/sse') : baseUrl;

      var isSelfHost = Boolean(
        (server && (server.isSelfHost || server.id === 'srv-self-host')) ||
        mcp.serverId === 'srv-self-host'
      );
      var gwToken = (isSelfHost && global.MCPRelay && global.MCPRelay.gatewayInfo && global.MCPRelay.gatewayInfo.gatewayToken)
        ? String(global.MCPRelay.gatewayInfo.gatewayToken)
        : '';
      var rawToken = (server && server.token)
        ? String(server.token)
        : (gwToken || 'YOUR_MCP_RELAY_TOKEN');
      var displayToken = maskTokens && rawToken !== 'YOUR_MCP_RELAY_TOKEN'
        ? (rawToken.slice(0, 10) + '••••••••' + rawToken.slice(-4))
        : rawToken;

      var headers = { Authorization: 'Bearer ' + displayToken };
      mcpServers[key] = clientDef.formatEntry(endpointUrl, isSse, headers);
      entries.push({ key: key, mcp: mcp, server: server, endpointUrl: endpointUrl, isSse: isSse });
    });

    var configObj = { mcpServers: mcpServers };
    return {
      json: JSON.stringify(configObj, null, 2),
      count: entries.length,
      runningCount: runningCount,
      clientDef: clientDef,
      entries: entries
    };
  }

  /* ---- Profile Companion Sync Script (Rules + Skills + optional mcp.json) ---- */

  function generateProfileSyncScript(profile, state, clientId, shellType, includeMcpJson) {
    var allRules = Array.isArray(state.agentRules) ? state.agentRules : [];
    var allSkills = Array.isArray(state.skills) ? state.skills : [];
    var skillDirs = (state.settings && Array.isArray(state.settings.skillTargetDirs) && state.settings.skillTargetDirs.length)
      ? state.settings.skillTargetDirs
      : ['~/.claude/skills', '~/.codex/skills', '~/.agents/skills'];

    var boundRules = (profile.ruleIds || [])
      .map(function (rid) { return allRules.find(function (r) { return r.id === rid; }); })
      .filter(Boolean);
    var boundSkills = (profile.skillSlugs || [])
      .map(function (slug) { return allSkills.find(function (s) { return s.slug === slug || s.id === slug; }); })
      .filter(Boolean);

    var agg = includeMcpJson ? buildAggregatedMcpJson(profile, state, clientId, { maskTokens: false }) : null;
    var hasMcpFile = Boolean(includeMcpJson && agg && agg.count > 0);

    if (boundRules.length === 0 && boundSkills.length === 0 && !hasMcpFile) {
      return '# 当前配置档尚未绑定任何 Rules、Skills 或 MCP 服务，请先在上方勾选资源';
    }

    if (shellType === 'powershell') {
      var ps = [
        '# MCP Relay — 场景配置档一键同步脚本 (Windows PowerShell)',
        '# Profile: ' + profile.name + ' | Rules: ' + boundRules.length + ' | Skills: ' + boundSkills.length + (hasMcpFile ? (' | MCP: ' + agg.count) : ''),
        '$ErrorActionPreference = "Stop"',
        'function Write-RelayB64([string]$DestPath, [string]$B64) {',
        '  $Parent = Split-Path -Parent $DestPath',
        '  if ($Parent -and !(Test-Path $Parent)) { New-Item -ItemType Directory -Force -Path $Parent | Out-Null }',
        '  [System.IO.File]::WriteAllBytes($DestPath, [System.Convert]::FromBase64String($B64))',
        '}'
      ];

      if (boundRules.length > 0) {
        ps.push('');
        ps.push('# --- 1. 同步 Agent Rules ---');
        boundRules.forEach(function (rule) {
          var b64 = utf8ToBase64(rule.content || '');
          var tPaths = Array.isArray(rule.targetPaths) && rule.targetPaths.length
            ? rule.targetPaths
            : ['~/.claude/' + sanitizeRelFileName(rule.targetFile, 'CLAUDE.md')];
          tPaths.forEach(function (tp) {
            ps.push('Write-RelayB64 ' + normalizePsPath(tp) + ' "' + b64 + '"');
          });
        });
      }

      if (boundSkills.length > 0) {
        ps.push('');
        ps.push('# --- 2. 同步 Skills ---');
        ps.push('$SkillDirs = @(' + skillDirs.map(normalizePsPath).join(', ') + ')');
        ps.push('foreach ($SDir in $SkillDirs) {');
        boundSkills.forEach(function (sk) {
          (sk.files || []).forEach(function (f) {
            var b64 = f.encoding === 'base64' ? f.content : utf8ToBase64(f.content || '');
            var relWin = sanitizeRelFileName(f.path, 'SKILL.md').replace(/\//g, '\\');
            ps.push('  Write-RelayB64 (Join-Path (Join-Path $SDir ' + psSingleQuote(sk.slug) + ') ' + psSingleQuote(relWin) + ') "' + b64 + '"');
          });
        });
        ps.push('}');
      }

      if (hasMcpFile) {
        var mcpDest = agg.clientDef.defaultDir + '/' + agg.clientDef.defaultFile;
        ps.push('');
        ps.push('# --- 3. 写入聚合 ' + agg.clientDef.label + ' 配置 (' + mcpDest + ') ---');
        ps.push('Write-RelayB64 ' + normalizePsPath(mcpDest) + ' "' + utf8ToBase64(agg.json + '\n') + '"');
      }

      ps.push('');
      ps.push('Write-Host ' + psSingleQuote("Done! Profile '" + profile.name + "' synced successfully.") + ' -ForegroundColor Green');
      return ps.join('\n');
    }

    // Default: Bash (Linux / macOS)
    var sh = [
      '#!/usr/bin/env bash',
      '# MCP Relay — 场景配置档一键同步脚本 (Linux / macOS)',
      '# Profile: ' + profile.name + ' | Rules: ' + boundRules.length + ' | Skills: ' + boundSkills.length + (hasMcpFile ? (' | MCP: ' + agg.count) : ''),
      'set -euo pipefail',
      'write_relay_b64() {',
      '  local dest="$1" b64="$2"',
      '  mkdir -p "$(dirname "$dest")"',
      '  printf "%s" "$b64" | base64 -d > "$dest" 2>/dev/null || printf "%s" "$b64" | base64 -D > "$dest"',
      '}'
    ];

    if (boundRules.length > 0) {
      sh.push('');
      sh.push('# --- 1. 同步 Agent Rules ---');
      boundRules.forEach(function (rule) {
        var b64 = utf8ToBase64(rule.content || '');
        var tPaths = Array.isArray(rule.targetPaths) && rule.targetPaths.length
          ? rule.targetPaths
          : ['~/.claude/' + sanitizeRelFileName(rule.targetFile, 'CLAUDE.md')];
        tPaths.forEach(function (tp) {
          sh.push('write_relay_b64 ' + normalizeBashPath(tp) + ' "' + b64 + '"');
        });
      });
    }

    if (boundSkills.length > 0) {
      sh.push('');
      sh.push('# --- 2. 同步 Skills ---');
      sh.push('SKILL_DIRS=(' + skillDirs.map(normalizeBashPath).join(' ') + ')');
      sh.push('for SDIR in "${SKILL_DIRS[@]}"; do');
      boundSkills.forEach(function (sk) {
        (sk.files || []).forEach(function (f) {
          var b64 = f.encoding === 'base64' ? f.content : utf8ToBase64(f.content || '');
          var rel = sanitizeRelFileName(f.path, 'SKILL.md');
          sh.push('  write_relay_b64 "$SDIR/' + escapeBashDoubleQuoted(sk.slug + '/' + rel) + '" "' + b64 + '"');
        });
      });
      sh.push('done');
    }

    if (hasMcpFile) {
      var bashMcpDest = agg.clientDef.defaultDir + '/' + agg.clientDef.defaultFile;
      sh.push('');
      sh.push('# --- 3. 写入聚合 ' + agg.clientDef.label + ' 配置 (' + bashMcpDest + ') ---');
      sh.push('write_relay_b64 ' + normalizeBashPath(bashMcpDest) + ' "' + utf8ToBase64(agg.json + '\n') + '"');
    }

    sh.push('');
    sh.push('echo "Done! Synced profile: ' + escapeBashDoubleQuoted(profile.name) + '"');
    return sh.join('\n');
  }

  /* ==========================================================================
     Scoped Stitch v2 Minimalist Styles (100% Design-System Variables)
     ========================================================================== */

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.ac-page { width: 100%; max-width: 1260px; margin: 0 auto; display: flex; flex-direction: column; gap: 24px; }',

      /* Borderless 4-Metric Strip */
      '.ac-metric-strip { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); padding: 6px 0 18px; border-bottom: 1px solid var(--border-subtle); }',
      '@media (max-width: 860px) { .ac-metric-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 16px; } }',
      '.ac-metric-item { padding: 4px 20px; border-left: 1px solid var(--border-subtle); min-width: 0; }',
      '.ac-metric-item:first-child { padding-left: 0; border-left: none; }',
      '.ac-metric-label { font-size: 12px; color: var(--text-muted); margin-bottom: 8px; }',
      '.ac-metric-val-row { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }',
      '.ac-metric-val { font-family: var(--font-display); font-size: 26px; font-weight: 600; color: var(--text-primary); font-variant-numeric: tabular-nums; line-height: 1.15; }',
      '.ac-metric-val.is-accent { color: var(--accent); }',
      '.ac-metric-val.is-emerald { color: var(--emerald); }',
      '.ac-metric-sub { font-size: 11.5px; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',

      /* Horizontal Underline Sub-Tabs */
      '.ac-tabs-header { display: flex; align-items: center; justify-content: space-between; gap: 16px; border-bottom: 1px solid var(--border-default); flex-wrap: wrap; }',
      '.ac-underline-tabs { display: flex; align-items: center; gap: 24px; }',
      '.ac-underline-tab { position: relative; display: inline-flex; align-items: center; gap: 8px; padding: 10px 2px 12px; font-size: 13.5px; font-weight: 500; color: var(--text-secondary); border-bottom: 2px solid transparent; margin-bottom: -1px; transition: color 140ms ease, border-color 140ms ease; }',
      '.ac-underline-tab:hover { color: var(--text-primary); }',
      '.ac-underline-tab.is-active { color: var(--accent); border-bottom-color: var(--accent); }',
      '.ac-tab-count { font-family: var(--font-mono); font-size: 11px; padding: 1px 6px; border-radius: 9999px; background: var(--bg-elevated); color: var(--text-secondary); }',
      '.ac-underline-tab.is-active .ac-tab-count { background: var(--accent-soft); color: var(--accent); }',
      '.ac-tabs-meta { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; color: var(--text-muted); padding-bottom: 8px; }',

      /* Toolbar */
      '.ac-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.ac-toolbar-left { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 240px; flex-wrap: wrap; }',
      '.ac-search-wrap { position: relative; flex: 1; min-width: 220px; max-width: 380px; }',
      '.ac-search-wrap .material-symbols-outlined { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); font-size: 16px; color: var(--text-muted); pointer-events: none; }',
      '.ac-search-wrap .wb-input { width: 100%; height: 38px; padding-left: 34px; }',
      '.ac-toolbar .wb-select { width: auto; height: 38px; min-width: 148px; flex-shrink: 0; }',

      /* 2-Column Rules Grid & Cards */
      '.ac-rules-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }',
      '@media (max-width: 900px) { .ac-rules-grid { grid-template-columns: 1fr; } }',
      '.ac-rule-card { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 24px; display: flex; flex-direction: column; gap: 14px; transition: border-color 150ms ease; min-width: 0; }',
      '.ac-rule-card:hover { border-color: var(--border-strong); }',
      'html[data-theme="light"] .ac-rule-card, html[data-theme="light"] .ac-panel, html[data-theme="light"] .ac-profile-nav-item, html[data-theme="light"] .ac-empty { box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }',
      '.ac-rule-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }',
      '.ac-rule-title-group { display: flex; flex-direction: column; gap: 7px; min-width: 0; flex: 1; }',
      '.ac-rule-name { font-family: var(--font-display); font-size: 15.5px; font-weight: 600; color: var(--text-primary); line-height: 1.3; word-break: break-word; }',
      '.ac-rule-pills { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.ac-file-pill { display: inline-flex; align-items: center; gap: 5px; font-family: var(--font-mono); font-size: 11.5px; font-weight: 500; padding: 3px 9px; border-radius: 6px; background: var(--bg-inset); border: 1px solid var(--border-default); color: var(--accent); }',
      '.ac-scope-pill { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 500; padding: 3px 8px; border-radius: 6px; border: 1px solid transparent; }',
      '.ac-scope-pill.is-global { background: var(--accent-soft); color: var(--accent); border-color: var(--accent-border); }',
      '.ac-scope-pill.is-project { background: var(--violet-soft); color: var(--purple, var(--violet)); border-color: var(--violet-border); }',
      '.ac-rule-desc { font-size: 12.5px; color: var(--text-secondary); line-height: 1.6; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; min-height: 40px; }',
      '.ac-rule-preview { background: var(--bg-inset); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }',
      '.ac-paths-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
      '.ac-path-chip { font-family: var(--font-mono); font-size: 11px; color: var(--text-secondary); padding: 2px 7px; border-radius: 5px; background: var(--bg-elevated); border: 1px solid var(--border-subtle); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.ac-excerpt { font-family: var(--font-mono); font-size: 11.5px; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.ac-rule-meta-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }',
      '.ac-tags-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
      '.ac-tag { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); padding: 2px 7px; border-radius: 5px; background: var(--bg-inset); border: 1px solid var(--border-subtle); }',
      '.ac-sync-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; font-size: 11.5px; color: var(--text-muted); padding-top: 2px; }',
      '.ac-sync-badges { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.ac-sync-badge { display: inline-flex; align-items: center; gap: 5px; font-family: var(--font-mono); font-size: 11px; padding: 2px 8px; border-radius: 6px; background: var(--emerald-soft); color: var(--emerald); border: 1px solid var(--emerald-border); }',
      '.ac-sync-badge.is-local { background: var(--bg-inset); color: var(--text-muted); border-color: var(--border-subtle); }',
      '.ac-rule-actions { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding-top: 12px; border-top: 1px solid var(--border-subtle); margin-top: auto; }',
      '.ac-rule-actions-main { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }',

      /* Profiles Workspace Layout */
      '.ac-profiles-layout { display: grid; grid-template-columns: 296px minmax(0, 1fr); gap: 24px; align-items: start; }',
      '@media (max-width: 980px) { .ac-profiles-layout { grid-template-columns: 1fr; } }',
      '.ac-profile-sidebar { display: flex; flex-direction: column; gap: 12px; min-width: 0; }',
      '.ac-profile-sidebar-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }',
      '.ac-profile-sidebar-title { font-family: var(--font-display); font-size: 13.5px; font-weight: 600; color: var(--text-primary); }',
      '.ac-profile-list { display: flex; flex-direction: column; gap: 10px; }',
      '.ac-profile-nav-item { width: 100%; text-align: left; background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 16px 18px; display: flex; flex-direction: column; gap: 8px; transition: border-color 140ms ease, background 140ms ease; cursor: pointer; }',
      '.ac-profile-nav-item:hover { border-color: var(--border-strong); }',
      '.ac-profile-nav-item.is-active { border-color: var(--accent-border); background: var(--bg-elevated); }',
      '.ac-profile-nav-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
      '.ac-profile-nav-name { font-family: var(--font-display); font-size: 14px; font-weight: 600; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.ac-profile-nav-desc { font-size: 12px; color: var(--text-secondary); line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }',
      '.ac-profile-nav-counts { display: flex; align-items: center; gap: 10px; font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); }',
      '.ac-profile-nav-actions { display: flex; align-items: center; gap: 6px; padding-top: 6px; border-top: 1px solid var(--border-subtle); }',

      /* Panels & Workspace */
      '.ac-workspace { display: flex; flex-direction: column; gap: 20px; min-width: 0; }',
      '.ac-panel { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 24px 26px; display: flex; flex-direction: column; gap: 18px; min-width: 0; }',
      '.ac-panel-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; flex-wrap: wrap; }',
      '.ac-panel-title { font-family: var(--font-display); font-size: 15.5px; font-weight: 600; color: var(--text-primary); display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.ac-panel-sub { font-size: 12.5px; color: var(--text-secondary); margin-top: 4px; line-height: 1.5; }',

      /* Binding Checklists */
      '.ac-bind-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; align-items: start; }',
      '@media (max-width: 1160px) { .ac-bind-grid { grid-template-columns: 1fr; } }',
      '.ac-bind-col { background: var(--bg-inset); border: 1px solid var(--border-subtle); border-radius: 10px; padding: 14px; display: flex; flex-direction: column; gap: 10px; min-width: 0; }',
      '.ac-bind-col-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-bottom: 8px; border-bottom: 1px solid var(--border-subtle); }',
      '.ac-bind-col-title { font-size: 12.5px; font-weight: 600; color: var(--text-primary); display: inline-flex; align-items: center; gap: 6px; }',
      '.ac-bind-list { display: flex; flex-direction: column; gap: 7px; max-height: 290px; overflow-y: auto; }',
      '.ac-check-row { display: flex; align-items: flex-start; gap: 10px; padding: 9px 10px; border-radius: 8px; background: var(--bg-card); border: 1px solid var(--border-subtle); cursor: pointer; transition: border-color 120ms ease, background 120ms ease; }',
      '.ac-check-row:hover { border-color: var(--border-strong); }',
      '.ac-check-row.is-checked { border-color: var(--accent-border); background: var(--accent-soft); }',
      '.ac-check-row input[type="checkbox"] { margin-top: 2px; accent-color: var(--accent); flex-shrink: 0; width: 15px; height: 15px; cursor: pointer; }',
      '.ac-check-body { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1; }',
      '.ac-check-title { font-size: 12.5px; font-weight: 500; color: var(--text-primary); display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
      '.ac-check-sub { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',

      /* Client Switcher & Code Output */
      '.ac-client-pills { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.ac-client-pill { height: 34px; padding: 0 13px; border-radius: 8px; font-size: 12.5px; font-weight: 500; color: var(--text-secondary); background: var(--bg-inset); border: 1px solid var(--border-default); display: inline-flex; align-items: center; gap: 6px; transition: all 140ms ease; }',
      '.ac-client-pill:hover { border-color: var(--border-strong); color: var(--text-primary); }',
      '.ac-client-pill.is-active { color: var(--accent-fg); background: var(--accent); border-color: var(--accent); }',
      '.ac-code-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 10px 14px; border-radius: 8px 8px 0 0; background: var(--bg-elevated); border: 1px solid var(--border-default); border-bottom: none; font-size: 12px; color: var(--text-secondary); }',
      '.ac-code-box { margin: 0; background: var(--bg-inset); border: 1px solid var(--border-default); border-radius: 0 0 8px 8px; padding: 16px; font-family: var(--font-mono); font-size: 12px; line-height: 1.65; color: var(--text-primary); max-height: 340px; overflow: auto; white-space: pre; tab-size: 2; }',
      '.ac-code-box.is-standalone { border-radius: 8px; }',

      /* Empty State */
      '.ac-empty { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 52px 24px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 14px; }',
      '.ac-empty-icon { width: 48px; height: 48px; border-radius: 12px; background: var(--accent-soft); border: 1px solid var(--accent-border); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; }',
      '.ac-empty-title { font-family: var(--font-display); font-size: 16px; font-weight: 600; color: var(--text-primary); }',
      '.ac-empty-desc { font-size: 13px; color: var(--text-secondary); max-width: 520px; line-height: 1.65; }',
      '.ac-empty-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: center; margin-top: 6px; }',

      /* Drawer / Modal Form Elements */
      '.ac-form { display: flex; flex-direction: column; gap: 16px; }',
      '.ac-form-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }',
      '@media (max-width: 640px) { .ac-form-grid-2 { grid-template-columns: 1fr; } }',
      '.ac-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }',
      '.ac-field label { font-size: 12.5px; font-weight: 500; color: var(--text-secondary); }',
      '.ac-field .wb-input, .ac-field .wb-select { height: 39px; width: 100%; }',
      '.ac-chip-list { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.ac-edit-chip { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 10px; border-radius: 7px; font-family: var(--font-mono); font-size: 12px; color: var(--text-primary); background: var(--bg-inset); border: 1px solid var(--border-default); }',
      '.ac-edit-chip button { display: inline-flex; align-items: center; color: var(--text-muted); padding: 0; }',
      '.ac-edit-chip button:hover { color: var(--rose); }',
      '.ac-preset-chip { height: 28px; padding: 0 10px; border-radius: 6px; font-family: var(--font-mono); font-size: 11.5px; color: var(--text-secondary); background: var(--bg-inset); border: 1px solid var(--border-default); transition: all 130ms ease; }',
      '.ac-preset-chip:hover { border-color: var(--border-strong); color: var(--text-primary); }',
      '.ac-preset-chip.is-active { color: var(--accent); background: var(--accent-soft); border-color: var(--accent-border); }',
      '.ac-md-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }',
      '.ac-md-preview { min-height: 280px; max-height: 400px; overflow-y: auto; padding: 16px 18px; border-radius: 8px; background: var(--bg-inset); border: 1px solid var(--border-default); color: var(--text-primary); font-size: 13px; line-height: 1.7; }',
      '.ac-md-preview h1 { font-family: var(--font-display); font-size: 18px; margin: 0 0 12px; padding-bottom: 6px; border-bottom: 1px solid var(--border-subtle); }',
      '.ac-md-preview h2 { font-family: var(--font-display); font-size: 15px; margin: 16px 0 8px; }',
      '.ac-md-preview h3, .ac-md-preview h4 { font-family: var(--font-display); font-size: 13.5px; margin: 12px 0 6px; }',
      '.ac-md-preview p { margin: 0 0 10px; color: var(--text-secondary); }',
      '.ac-md-preview ul { margin: 0 0 12px; padding-left: 20px; color: var(--text-secondary); }',
      '.ac-md-preview li { margin-bottom: 4px; }',
      '.ac-md-preview code { font-family: var(--font-mono); font-size: 11.5px; padding: 1px 5px; border-radius: 4px; background: var(--bg-elevated); color: var(--accent); }',
      '.ac-md-preview pre { margin: 8px 0 12px; padding: 12px; border-radius: 7px; background: var(--bg-card); border: 1px solid var(--border-subtle); overflow-x: auto; }',
      '.ac-md-preview pre code { padding: 0; background: transparent; color: var(--text-primary); }',
      '.ac-md-preview blockquote { margin: 8px 0 12px; padding: 6px 12px; border-left: 3px solid var(--accent); background: var(--accent-soft); color: var(--text-secondary); border-radius: 0 6px 6px 0; }',
      '.ac-md-preview hr { border: none; border-top: 1px solid var(--border-subtle); margin: 14px 0; }',

      /* Push Modal Server Checklist */
      '.ac-srv-pick-list { display: flex; flex-direction: column; gap: 8px; max-height: 220px; overflow-y: auto; }',
      '.ac-srv-pick { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 12px; border-radius: 8px; background: var(--bg-inset); border: 1px solid var(--border-subtle); cursor: pointer; }',
      '.ac-srv-pick.is-selected { border-color: var(--accent-border); background: var(--accent-soft); }',
      '.ac-srv-pick-left { display: flex; align-items: center; gap: 10px; min-width: 0; }',
      '.ac-srv-pick input[type="checkbox"] { accent-color: var(--accent); width: 15px; height: 15px; }',
      '.ac-inline-toggle { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-secondary); cursor: pointer; user-select: none; }',
      '.ac-inline-toggle input[type="checkbox"] { accent-color: var(--accent); width: 14px; height: 14px; cursor: pointer; }'
    ].join('\n');
    document.head.appendChild(style);
  }

  /* ==========================================================================
     Page Controller & Registration
     ========================================================================== */

  var activeApi = null;

  global.MCPRelay.registerPage({
    id: 'agent-configs',
    group: 'extensions',
    title: 'Agent 配置',
    enTitle: 'AI Agent Config Center',
    description: '集中管理 CLAUDE.md / AGENTS.md / .cursorrules 全局规则库与多客户端聚合 mcp.json 场景配置档',
    icon: 'auto_fix_high',
    order: 30,
    shortcut: '5',
    badge: function (state) {
      var rulesCount = (state && Array.isArray(state.agentRules)) ? state.agentRules.length : 0;
      return { text: String(rulesCount), tone: rulesCount > 0 ? 'cyan' : 'neutral' };
    },
    headerActions: function () {
      return [
        {
          id: 'ac-header-new-profile',
          label: '新建配置档',
          icon: 'layers',
          variant: 'ghost',
          onClick: function () {
            if (activeApi) activeApi.openProfileModal(null);
          }
        },
        {
          id: 'ac-header-new-rule',
          label: '+ 新建规则',
          icon: 'note_add',
          variant: 'primary',
          onClick: function () {
            if (activeApi) activeApi.openRuleDrawer(null);
          }
        }
      ];
    },

    mount: function (container, ctx) {
      injectStyles();

      var isUnmounted = false;
      var route = ctx.routeParams || {};
      var uiState = {
        activeTab: route.tab === 'profiles' ? 'profiles' : 'rules',
        search: '',
        scopeFilter: 'all',
        activeProfileId: route.profileId || null,
        activeClient: 'claude',
        maskTokens: false,
        companionShell: 'bash',
        companionIncludeMcpJson: true
      };

      var internalMutation = false;

      function getState() {
        return ctx.store.getState();
      }

      function withInternalMutation(fn) {
        internalMutation = true;
        try {
          return fn();
        } finally {
          internalMutation = false;
        }
      }

      function resolveActiveProfile(state) {
        var profiles = Array.isArray(state.agentProfiles) ? state.agentProfiles : [];
        if (profiles.length === 0) {
          uiState.activeProfileId = null;
          return null;
        }
        var found = profiles.find(function (p) { return p.id === uiState.activeProfileId; });
        if (!found) {
          found = profiles.find(function (p) { return p.isDefault; }) || profiles[0];
          uiState.activeProfileId = found.id;
        }
        return found;
      }

      /* ---------------- Metric Calculations ---------------- */

      function computeMetrics(state) {
        var rules = Array.isArray(state.agentRules) ? state.agentRules : [];
        var profiles = Array.isArray(state.agentProfiles) ? state.agentProfiles : [];
        var mcps = Array.isArray(state.mcps) ? state.mcps : [];
        var servers = Array.isArray(state.servers) ? state.servers : [];

        var globalRules = rules.filter(function (r) { return r.scope !== 'project'; }).length;
        var projectRules = rules.length - globalRules;

        var defaultProfile = profiles.find(function (p) { return p.isDefault; }) || profiles[0] || null;

        // Unique bound MCPs across all profiles that are currently running
        var boundMcpSet = {};
        profiles.forEach(function (pr) {
          (pr.mcpIds || []).forEach(function (mid) { boundMcpSet[mid] = true; });
        });
        var boundRunningCount = 0;
        var boundTotalValid = 0;
        var totalRunningMcps = 0;
        mcps.forEach(function (m) {
          if (m.status === 'running') totalRunningMcps++;
          if (boundMcpSet[m.id]) {
            boundTotalValid++;
            if (m.status === 'running') boundRunningCount++;
          }
        });

        // Unique remote nodes covered across all rules' syncMap (intersected with existing state.servers)
        var existingServerIds = {};
        servers.forEach(function (s) {
          if (s && s.id) existingServerIds[s.id] = true;
        });
        var coveredServerSet = {};
        rules.forEach(function (r) {
          var sm = r && r.syncMap && typeof r.syncMap === 'object' ? r.syncMap : {};
          Object.keys(sm).forEach(function (sid) {
            if (sm[sid] && existingServerIds[sid]) coveredServerSet[sid] = true;
          });
        });
        var coveredNodesCount = Object.keys(coveredServerSet).length;
        var readyServersCount = servers.filter(function (s) { return s.agentState === 'ready'; }).length;

        return {
          rulesCount: rules.length,
          globalRules: globalRules,
          projectRules: projectRules,
          profilesCount: profiles.length,
          defaultProfileName: defaultProfile ? defaultProfile.name : '未创建',
          boundRunningCount: boundRunningCount,
          boundTotalValid: boundTotalValid,
          totalRunningMcps: totalRunningMcps,
          coveredNodesCount: coveredNodesCount,
          readyServersCount: readyServersCount,
          totalServersCount: servers.length
        };
      }

      function renderMetricStripHtml(state) {
        var m = computeMetrics(state);
        return (
          '<div class="ac-metric-strip">' +
            '<div class="ac-metric-item">' +
              '<div class="ac-metric-label">规则文件数</div>' +
              '<div class="ac-metric-val-row">' +
                '<div class="ac-metric-val">' + m.rulesCount + '</div>' +
                '<div class="ac-metric-sub">' + m.globalRules + ' 全局 · ' + m.projectRules + ' 项目</div>' +
              '</div>' +
            '</div>' +
            '<div class="ac-metric-item">' +
              '<div class="ac-metric-label">场景配置档数</div>' +
              '<div class="ac-metric-val-row">' +
                '<div class="ac-metric-val">' + m.profilesCount + '</div>' +
                '<div class="ac-metric-sub" title="' + esc(m.defaultProfileName) + '">默认: ' + esc(m.defaultProfileName) + '</div>' +
              '</div>' +
            '</div>' +
            '<div class="ac-metric-item">' +
              '<div class="ac-metric-label">已关联运行中 MCP 数</div>' +
              '<div class="ac-metric-val-row">' +
                '<div class="ac-metric-val' + (m.boundRunningCount > 0 ? ' is-emerald' : '') + '">' + m.boundRunningCount + '</div>' +
                '<div class="ac-metric-sub">已绑定 ' + m.boundTotalValid + ' / 共 ' + m.totalRunningMcps + ' 运行中</div>' +
              '</div>' +
            '</div>' +
            '<div class="ac-metric-item">' +
              '<div class="ac-metric-label">已覆盖远端节点数</div>' +
              '<div class="ac-metric-val-row">' +
                '<div class="ac-metric-val' + (m.coveredNodesCount > 0 ? ' is-accent' : '') + '">' + m.coveredNodesCount + '</div>' +
                '<div class="ac-metric-sub">' + (m.totalServersCount > 0 ? ('共 ' + m.readyServersCount + '/' + m.totalServersCount + ' 就绪节点') : '暂无远端节点') + '</div>' +
              '</div>' +
            '</div>' +
          '</div>'
        );
      }

      /* ---------------- Tab 1: Rules Library ---------------- */

      function getFilteredRules(state) {
        var rules = Array.isArray(state.agentRules) ? state.agentRules : [];
        var q = uiState.search.trim().toLowerCase();
        return rules.filter(function (r) {
          if (uiState.scopeFilter !== 'all') {
            var sc = r.scope === 'project' ? 'project' : 'global';
            if (sc !== uiState.scopeFilter) return false;
          }
          if (q) {
            var hay = [
              r.name,
              r.targetFile,
              r.description,
              (r.tags || []).join(' '),
              (r.targetPaths || []).join(' '),
              (r.content || '').slice(0, 400)
            ].join(' ').toLowerCase();
            if (hay.indexOf(q) === -1) return false;
          }
          return true;
        });
      }

      function renderRulesGridHtml(state) {
        var allRules = Array.isArray(state.agentRules) ? state.agentRules : [];
        var servers = Array.isArray(state.servers) ? state.servers : [];

        if (allRules.length === 0) {
          return (
            '<div class="ac-empty">' +
              '<div class="ac-empty-icon"><span class="material-symbols-outlined" style="font-size:24px">auto_fix_high</span></div>' +
              '<div class="ac-empty-title">尚未创建任何 Agent 规则文件</div>' +
              '<div class="ac-empty-desc">集中维护 <code class="wb-mono">CLAUDE.md</code>、<code class="wb-mono">AGENTS.md</code>、<code class="wb-mono">.cursorrules</code> 与 <code class="wb-mono">ANTIGRAVITY.md</code>，一键同步至多台开发机与远端 Linux 节点。</div>' +
              '<div class="ac-empty-actions">' +
                '<button type="button" class="wb-btn wb-btn-primary" data-action="new-rule"><span class="material-symbols-outlined">note_add</span><span>+ 新建规则</span></button>' +
                '<button type="button" class="wb-btn" data-quick-preset="CLAUDE.md">快速生成 CLAUDE.md</button>' +
                '<button type="button" class="wb-btn" data-quick-preset="AGENTS.md">快速生成 AGENTS.md</button>' +
                '<button type="button" class="wb-btn" data-quick-preset=".cursorrules">快速生成 .cursorrules</button>' +
                '<button type="button" class="wb-btn" data-quick-preset="ANTIGRAVITY.md">快速生成 ANTIGRAVITY.md</button>' +
              '</div>' +
            '</div>'
          );
        }

        var filtered = getFilteredRules(state);
        if (filtered.length === 0) {
          return (
            '<div class="ac-empty" style="padding:36px 20px">' +
              '<div class="ac-empty-title">没有匹配的规则文件</div>' +
              '<div class="ac-empty-desc">请尝试修改搜索关键词或重置作用域筛选条件。</div>' +
              '<div class="ac-empty-actions">' +
                '<button type="button" class="wb-btn" data-action="clear-rule-filters">清除筛选条件</button>' +
              '</div>' +
            '</div>'
          );
        }

        return (
          '<div class="ac-rules-grid">' +
            filtered.map(function (rule) {
              var isProject = rule.scope === 'project';
              var paths = Array.isArray(rule.targetPaths) && rule.targetPaths.length
                ? rule.targetPaths
                : ['~/.claude/' + sanitizeRelFileName(rule.targetFile, 'CLAUDE.md')];
              var tags = Array.isArray(rule.tags) ? rule.tags : [];
              var syncMap = rule.syncMap && typeof rule.syncMap === 'object' ? rule.syncMap : {};
              var syncedIds = Object.keys(syncMap).filter(function (sid) {
                return Boolean(syncMap[sid]) && servers.some(function (s) { return s && s.id === sid; });
              });

              var syncBadgesHtml = syncedIds.length > 0
                ? syncedIds.map(function (sid) {
                    var srv = servers.find(function (s) { return s.id === sid; });
                    var rec = syncMap[sid] || {};
                    var label = srv ? srv.name : sid;
                    var tip = '已同步至 ' + label +
                      (rec.syncedAt ? (' · ' + ctx.ui.formatRelativeTime(rec.syncedAt)) : '') +
                      (Array.isArray(rec.targetPaths) && rec.targetPaths.length ? (' · ' + rec.targetPaths.join(', ')) : '');
                    return '<span class="ac-sync-badge" title="' + esc(tip) + '"><span class="wb-dot wb-dot-emerald"></span><span>' + esc(label) + '</span></span>';
                  }).join('')
                : '<span class="ac-sync-badge is-local"><span class="wb-dot wb-dot-neutral"></span><span>未推送远端</span></span>';

              return (
                '<article class="ac-rule-card" data-rule-id="' + esc(rule.id) + '">' +
                  '<div class="ac-rule-head">' +
                    '<div class="ac-rule-title-group">' +
                      '<div class="ac-rule-name">' + esc(rule.name || rule.targetFile) + '</div>' +
                      '<div class="ac-rule-pills">' +
                        '<span class="ac-file-pill"><span class="material-symbols-outlined" style="font-size:13px">article</span><span>' + esc(rule.targetFile || 'CLAUDE.md') + '</span></span>' +
                        '<span class="ac-scope-pill ' + (isProject ? 'is-project' : 'is-global') + '">' + (isProject ? 'Project 项目' : 'Global 全局') + '</span>' +
                      '</div>' +
                    '</div>' +
                    '<span class="wb-mono" style="font-size:11px;color:var(--text-muted);flex-shrink:0">' + countLines(rule.content) + ' 行 · ' + formatBytes(rule.content) + '</span>' +
                  '</div>' +

                  '<div class="ac-rule-desc">' + esc(rule.description || '未填写规则描述，点击「编辑内容」完善说明与指令正文。') + '</div>' +

                  '<div class="ac-rule-preview">' +
                    '<div class="ac-paths-row">' +
                      paths.map(function (p) {
                        return '<span class="ac-path-chip" title="' + esc(p) + '">' + esc(p) + '</span>';
                      }).join('') +
                    '</div>' +
                    '<div class="ac-excerpt">' + esc(extractMarkdownExcerpt(rule.content)) + '</div>' +
                  '</div>' +

                  (tags.length > 0
                    ? '<div class="ac-tags-row">' + tags.map(function (t) { return '<span class="ac-tag">#' + esc(t) + '</span>'; }).join('') + '</div>'
                    : '') +

                  '<div class="ac-sync-row">' +
                    '<div class="ac-sync-badges">' + syncBadgesHtml + '</div>' +
                    '<span title="' + esc(rule.updatedAt || '') + '">更新于 ' + esc(ctx.ui.formatRelativeTime(rule.updatedAt)) + '</span>' +
                  '</div>' +

                  '<div class="ac-rule-actions">' +
                    '<div class="ac-rule-actions-main">' +
                      '<button type="button" class="wb-btn wb-btn-sm wb-btn-primary" data-rule-act="edit" data-rule-id="' + esc(rule.id) + '">' +
                        '<span class="material-symbols-outlined" style="font-size:14px">edit_note</span><span>编辑内容</span>' +
                      '</button>' +
                      '<button type="button" class="wb-btn wb-btn-sm" data-rule-act="push" data-rule-id="' + esc(rule.id) + '">' +
                        '<span class="material-symbols-outlined" style="font-size:14px">cloud_upload</span><span>推送至服务器</span>' +
                      '</button>' +
                      '<button type="button" class="wb-btn wb-btn-sm" data-rule-act="local" data-rule-id="' + esc(rule.id) + '">' +
                        '<span class="material-symbols-outlined" style="font-size:14px">folder_open</span><span>写入本机目录</span>' +
                      '</button>' +
                      '<button type="button" class="wb-btn wb-btn-sm" data-rule-act="cmd" data-rule-id="' + esc(rule.id) + '">' +
                        '<span class="material-symbols-outlined" style="font-size:14px">terminal</span><span>生成安装命令</span>' +
                      '</button>' +
                    '</div>' +
                    '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost" data-rule-act="delete" data-rule-id="' + esc(rule.id) + '" title="删除规则" style="color:var(--rose)">' +
                      '<span class="material-symbols-outlined" style="font-size:15px">delete_outline</span><span>删除</span>' +
                    '</button>' +
                  '</div>' +
                '</article>'
              );
            }).join('') +
          '</div>'
        );
      }

      function renderRulesPaneHtml(state) {
        return (
          '<div class="ac-toolbar">' +
            '<div class="ac-toolbar-left">' +
              '<div class="ac-search-wrap">' +
                '<span class="material-symbols-outlined">search</span>' +
                '<input type="text" class="wb-input" id="ac-rule-search" placeholder="搜索规则名、文件名 (CLAUDE.md)、路径或标签..." value="' + esc(uiState.search) + '" />' +
              '</div>' +
              '<select class="wb-select" id="ac-rule-scope">' +
                '<option value="all"' + (uiState.scopeFilter === 'all' ? ' selected' : '') + '>全部作用域</option>' +
                '<option value="global"' + (uiState.scopeFilter === 'global' ? ' selected' : '') + '>Global 全局</option>' +
                '<option value="project"' + (uiState.scopeFilter === 'project' ? ' selected' : '') + '>Project 项目</option>' +
              '</select>' +
            '</div>' +
            '<button type="button" class="wb-btn wb-btn-primary" data-action="new-rule">' +
              '<span class="material-symbols-outlined">note_add</span><span>+ 新建规则</span>' +
            '</button>' +
          '</div>' +
          '<div id="ac-rules-list-slot">' + renderRulesGridHtml(state) + '</div>'
        );
      }

      /* ---------------- Tab 2: Scenario Profiles ---------------- */

      function renderProfileListHtml(state, activeProfile) {
        var profiles = Array.isArray(state.agentProfiles) ? state.agentProfiles : [];
        var mcps = Array.isArray(state.mcps) ? state.mcps : [];
        var rules = Array.isArray(state.agentRules) ? state.agentRules : [];
        var skills = Array.isArray(state.skills) ? state.skills : [];

        return (
          '<div class="ac-profile-list">' +
            profiles.map(function (pr) {
              var isSelected = activeProfile && activeProfile.id === pr.id;
              var validMcps = (pr.mcpIds || []).filter(function (id) { return mcps.some(function (m) { return m.id === id; }); }).length;
              var validRules = (pr.ruleIds || []).filter(function (id) { return rules.some(function (r) { return r.id === id; }); }).length;
              var validSkills = (pr.skillSlugs || []).filter(function (slug) { return skills.some(function (s) { return s.slug === slug || s.id === slug; }); }).length;

              return (
                '<div class="ac-profile-nav-item' + (isSelected ? ' is-active' : '') + '" data-select-profile="' + esc(pr.id) + '" role="button" tabindex="0">' +
                  '<div class="ac-profile-nav-top">' +
                    '<div class="ac-profile-nav-name" title="' + esc(pr.name) + '">' + esc(pr.name) + '</div>' +
                    (pr.isDefault ? '<span class="wb-badge wb-badge-cyan">默认</span>' : '') +
                  '</div>' +
                  '<div class="ac-profile-nav-desc">' + esc(pr.description || '未设置配置档说明') + '</div>' +
                  '<div class="ac-profile-nav-counts">' +
                    '<span>' + validMcps + ' MCP</span>' +
                    '<span>·</span>' +
                    '<span>' + validRules + ' Rules</span>' +
                    '<span>·</span>' +
                    '<span>' + validSkills + ' Skills</span>' +
                  '</div>' +
                  '<div class="ac-profile-nav-actions">' +
                    (!pr.isDefault
                      ? '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-prof-act="set-default" data-prof-id="' + esc(pr.id) + '" style="height:26px;padding:0 8px;font-size:11.5px"><span class="material-symbols-outlined" style="font-size:13px">star_outline</span><span>设为默认</span></button>'
                      : '<span style="font-size:11px;color:var(--accent);display:inline-flex;align-items:center;gap:4px"><span class="material-symbols-outlined" style="font-size:13px">star</span>默认档</span>') +
                    '<div style="margin-left:auto;display:inline-flex;gap:4px">' +
                      '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-prof-act="edit" data-prof-id="' + esc(pr.id) + '" style="height:26px;padding:0 8px;font-size:11.5px">编辑</button>' +
                      '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-prof-act="delete" data-prof-id="' + esc(pr.id) + '" style="height:26px;padding:0 8px;font-size:11.5px;color:var(--rose)">删除</button>' +
                    '</div>' +
                  '</div>' +
                '</div>'
              );
            }).join('') +
          '</div>'
        );
      }

      function renderAggregatedJsonPanelHtml(profile, state) {
        var agg = buildAggregatedMcpJson(profile, state, uiState.activeClient, { maskTokens: uiState.maskTokens });
        var clientDef = agg.clientDef;
        var hasServers = Array.isArray(state.servers) && state.servers.length > 0;

        return (
          '<div class="ac-panel-head">' +
            '<div>' +
              '<div class="ac-panel-title">' +
                '<span class="material-symbols-outlined" style="font-size:18px;color:var(--accent)">integration_instructions</span>' +
                '<span>统一聚合 mcp.json 生成器</span>' +
                '<span class="wb-badge ' + (agg.count > 0 ? 'wb-badge-emerald' : 'wb-badge-neutral') + '">' + agg.count + ' 个 MCP 已聚合</span>' +
              '</div>' +
              '<div class="ac-panel-sub">自动合并当前配置档勾选的全部 MCP 端点与所属节点 Bearer Token（兼容 Streamable HTTP 与 SSE）</div>' +
            '</div>' +
            '<label class="ac-inline-toggle">' +
              '<input type="checkbox" id="ac-mask-tokens-cb"' + (uiState.maskTokens ? ' checked' : '') + ' />' +
              '<span>脱敏预览 Token</span>' +
            '</label>' +
          '</div>' +

          '<div class="ac-client-pills" role="tablist" aria-label="目标 AI 客户端">' +
            CLIENT_DEFS.map(function (c) {
              var active = c.id === uiState.activeClient;
              return '<button type="button" class="ac-client-pill' + (active ? ' is-active' : '') + '" data-select-client="' + esc(c.id) + '">' + esc(c.label) + '</button>';
            }).join('') +
          '</div>' +

          '<div>' +
            '<div class="ac-code-bar">' +
              '<span class="wb-mono" style="font-size:11.5px;color:var(--text-secondary)">推荐路径：' + esc(clientDef.pathHint) + '</span>' +
              '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
                '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-action="copy-mcp-json">' +
                  '<span class="material-symbols-outlined" style="font-size:14px">content_copy</span><span>一键复制 JSON</span>' +
                '</button>' +
                '<button type="button" class="wb-btn wb-btn-sm" data-action="download-mcp-json">' +
                  '<span class="material-symbols-outlined" style="font-size:14px">download</span><span>下载 mcp.json</span>' +
                '</button>' +
                '<button type="button" class="wb-btn wb-btn-sm" data-action="push-mcp-json"' + (agg.count === 0 ? ' disabled' : '') + ' title="' + (hasServers ? '将聚合后的 mcp.json 推送至远端节点' : '需先配置服务器节点') + '">' +
                  '<span class="material-symbols-outlined" style="font-size:14px">cloud_upload</span><span>推送 mcp.json 至远端服务器</span>' +
                '</button>' +
              '</div>' +
            '</div>' +
            '<pre class="ac-code-box">' + esc(agg.json) + '</pre>' +
          '</div>' +
          (agg.count === 0
            ? '<div style="font-size:12px;color:var(--amber);display:flex;align-items:center;gap:6px"><span class="material-symbols-outlined" style="font-size:15px">info</span><span>请在上方「绑定 MCP 服务」列表中勾选至少 1 个 MCP 实例，即可自动生成完整配置。</span></div>'
            : '')
        );
      }

      function renderCompanionScriptPanelHtml(profile, state) {
        var scriptText = generateProfileSyncScript(
          profile,
          state,
          uiState.activeClient,
          uiState.companionShell,
          uiState.companionIncludeMcpJson
        );
        var boundRulesCount = (profile.ruleIds || []).filter(function (id) {
          return (state.agentRules || []).some(function (r) { return r.id === id; });
        }).length;
        var boundSkillsCount = (profile.skillSlugs || []).filter(function (slug) {
          return (state.skills || []).some(function (s) { return s.slug === slug || s.id === slug; });
        }).length;

        return (
          '<div class="ac-panel-head">' +
            '<div>' +
              '<div class="ac-panel-title">' +
                '<span class="material-symbols-outlined" style="font-size:18px;color:var(--accent)">terminal</span>' +
                '<span>配套一键同步脚本（Rules + Skills）</span>' +
              '</div>' +
              '<div class="ac-panel-sub">将此配置档绑定的 ' + boundRulesCount + ' 份 Rules 与 ' + boundSkillsCount + ' 个 Skills 打包为跨平台自包含脚本，在新机器终端一键落盘</div>' +
            '</div>' +
            '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">' +
              '<label class="ac-inline-toggle">' +
                '<input type="checkbox" id="ac-companion-include-mcp"' + (uiState.companionIncludeMcpJson ? ' checked' : '') + ' />' +
                '<span>同时写入当前客户端 mcp.json</span>' +
              '</label>' +
              '<div class="wb-segmented">' +
                '<button type="button" class="wb-segmented-item' + (uiState.companionShell === 'bash' ? ' is-active' : '') + '" data-comp-shell="bash">Bash (Linux/macOS)</button>' +
                '<button type="button" class="wb-segmented-item' + (uiState.companionShell === 'powershell' ? ' is-active' : '') + '" data-comp-shell="powershell">PowerShell (Windows)</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div>' +
            '<div class="ac-code-bar">' +
              '<span class="wb-mono" style="font-size:11.5px;color:var(--text-secondary)">自包含 Base64 安全写入 · 自动创建缺失目录</span>' +
              '<div style="display:flex;align-items:center;gap:8px">' +
                '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-action="copy-companion-script">' +
                  '<span class="material-symbols-outlined" style="font-size:14px">content_copy</span><span>复制同步脚本</span>' +
                '</button>' +
                '<button type="button" class="wb-btn wb-btn-sm" data-action="download-companion-script">' +
                  '<span class="material-symbols-outlined" style="font-size:14px">download</span><span>下载脚本</span>' +
                '</button>' +
              '</div>' +
            '</div>' +
            '<pre class="ac-code-box" style="max-height:260px">' + esc(scriptText) + '</pre>' +
          '</div>'
        );
      }

      function renderProfilesPaneHtml(state) {
        var profiles = Array.isArray(state.agentProfiles) ? state.agentProfiles : [];
        if (profiles.length === 0) {
          return (
            '<div class="ac-empty">' +
              '<div class="ac-empty-icon"><span class="material-symbols-outlined" style="font-size:24px">layers</span></div>' +
              '<div class="ac-empty-title">暂无场景配置档 (Profiles)</div>' +
              '<div class="ac-empty-desc">按工作场景（如「全栈开发档」、「生产巡检档」）组合绑定的 MCP 服务、Agent Rules 与 Skills，一键导出聚合后的多客户端 <code class="wb-mono">mcp.json</code> 与配套同步脚本。</div>' +
              '<div class="ac-empty-actions">' +
                '<button type="button" class="wb-btn wb-btn-primary" data-action="new-profile"><span class="material-symbols-outlined">add</span><span>新建配置档</span></button>' +
                '<button type="button" class="wb-btn" data-action="quick-create-profile"><span class="material-symbols-outlined">auto_awesome</span><span>一键生成「全栈开发档」</span></button>' +
              '</div>' +
            '</div>'
          );
        }

        var activeProfile = resolveActiveProfile(state);
        var mcps = Array.isArray(state.mcps) ? state.mcps : [];
        var rules = Array.isArray(state.agentRules) ? state.agentRules : [];
        var skills = Array.isArray(state.skills) ? state.skills : [];
        var servers = Array.isArray(state.servers) ? state.servers : [];

        var boundMcpIds = activeProfile.mcpIds || [];
        var boundRuleIds = activeProfile.ruleIds || [];
        var boundSkillSlugs = activeProfile.skillSlugs || [];

        var mcpChecklistHtml = mcps.length === 0
          ? '<div style="font-size:12px;color:var(--text-muted);padding:12px 4px;line-height:1.6">暂无已部署的 MCP 服务。<br /><button type="button" class="wb-btn wb-btn-sm" data-action="goto-mcp-hub" style="margin-top:8px">前往部署 MCP</button></div>'
          : mcps.map(function (m) {
              var checked = boundMcpIds.indexOf(m.id) !== -1;
              var srv = servers.find(function (s) { return s.id === m.serverId; });
              var dotTone = m.status === 'running' ? 'emerald' : (m.status === 'degraded' ? 'amber' : 'neutral');
              return (
                '<label class="ac-check-row' + (checked ? ' is-checked' : '') + '">' +
                  '<input type="checkbox" data-bind-kind="mcp" data-bind-val="' + esc(m.id) + '"' + (checked ? ' checked' : '') + ' />' +
                  '<div class="ac-check-body">' +
                    '<div class="ac-check-title">' +
                      '<span class="wb-dot wb-dot-' + dotTone + '"></span>' +
                      '<span>' + esc(m.name || m.slug) + '</span>' +
                      '<span class="wb-badge wb-badge-neutral" style="font-size:10px;padding:1px 6px">' + esc(m.exposedProtocol || m.transport || 'HTTP') + '</span>' +
                    '</div>' +
                    '<div class="ac-check-sub" title="' + esc(m.endpointUrl || '') + '">' + esc((srv ? srv.name + ' · ' : '') + (m.endpointUrl || m.slug)) + '</div>' +
                  '</div>' +
                '</label>'
              );
            }).join('');

        var ruleChecklistHtml = rules.length === 0
          ? '<div style="font-size:12px;color:var(--text-muted);padding:12px 4px;line-height:1.6">规则库为空。<br /><button type="button" class="wb-btn wb-btn-sm" data-action="new-rule" style="margin-top:8px">+ 新建规则</button></div>'
          : rules.map(function (r) {
              var checked = boundRuleIds.indexOf(r.id) !== -1;
              return (
                '<label class="ac-check-row' + (checked ? ' is-checked' : '') + '">' +
                  '<input type="checkbox" data-bind-kind="rule" data-bind-val="' + esc(r.id) + '"' + (checked ? ' checked' : '') + ' />' +
                  '<div class="ac-check-body">' +
                    '<div class="ac-check-title">' +
                      '<span>' + esc(r.name) + '</span>' +
                    '</div>' +
                    '<div class="ac-check-sub">' + esc(r.targetFile) + ' · ' + (r.scope === 'project' ? 'Project' : 'Global') + '</div>' +
                  '</div>' +
                '</label>'
              );
            }).join('');

        var skillChecklistHtml = skills.length === 0
          ? '<div style="font-size:12px;color:var(--text-muted);padding:12px 4px;line-height:1.6">云端 Skill 库为空。<br /><button type="button" class="wb-btn wb-btn-sm" data-action="goto-skills" style="margin-top:8px">前往 Skill 同步</button></div>'
          : skills.map(function (sk) {
              var checked = boundSkillSlugs.indexOf(sk.slug) !== -1;
              return (
                '<label class="ac-check-row' + (checked ? ' is-checked' : '') + '">' +
                  '<input type="checkbox" data-bind-kind="skill" data-bind-val="' + esc(sk.slug) + '"' + (checked ? ' checked' : '') + ' />' +
                  '<div class="ac-check-body">' +
                    '<div class="ac-check-title">' +
                      '<span class="wb-mono">' + esc(sk.slug) + '</span>' +
                      '<span class="wb-badge wb-badge-neutral" style="font-size:10px;padding:1px 6px">v' + esc(sk.version || '1.0.0') + '</span>' +
                    '</div>' +
                    '<div class="ac-check-sub">' + esc(sk.description || ((sk.files || []).length + ' files')) + '</div>' +
                  '</div>' +
                '</label>'
              );
            }).join('');

        return (
          '<div class="ac-profiles-layout">' +
            '<aside class="ac-profile-sidebar">' +
              '<div class="ac-profile-sidebar-head">' +
                '<div class="ac-profile-sidebar-title">场景配置档 (' + profiles.length + ')</div>' +
                '<button type="button" class="wb-btn wb-btn-sm" data-action="new-profile"><span class="material-symbols-outlined" style="font-size:14px">add</span><span>新建配置档</span></button>' +
              '</div>' +
              '<div id="ac-profile-list-slot">' + renderProfileListHtml(state, activeProfile) + '</div>' +
            '</aside>' +

            '<div class="ac-workspace">' +
              '<section class="ac-panel">' +
                '<div class="ac-panel-head">' +
                  '<div>' +
                    '<div class="ac-panel-title">' +
                      '<span>' + esc(activeProfile.name) + '</span>' +
                      (activeProfile.isDefault ? '<span class="wb-badge wb-badge-cyan">默认场景档</span>' : '') +
                    '</div>' +
                    '<div class="ac-panel-sub">' + esc(activeProfile.description || '点击下方复选框即可实时绑定 MCP 服务、Rules 与 Skills，修改即时保存。') + '</div>' +
                  '</div>' +
                  '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
                    (!activeProfile.isDefault
                      ? '<button type="button" class="wb-btn wb-btn-sm" data-prof-act="set-default" data-prof-id="' + esc(activeProfile.id) + '"><span class="material-symbols-outlined" style="font-size:14px">star_outline</span><span>设为默认</span></button>'
                      : '') +
                    '<button type="button" class="wb-btn wb-btn-sm" data-prof-act="edit" data-prof-id="' + esc(activeProfile.id) + '"><span class="material-symbols-outlined" style="font-size:14px">edit_note</span><span>编辑信息</span></button>' +
                    '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost" data-prof-act="delete" data-prof-id="' + esc(activeProfile.id) + '" style="color:var(--rose)"><span class="material-symbols-outlined" style="font-size:14px">delete_outline</span><span>删除</span></button>' +
                  '</div>' +
                '</div>' +

                '<div class="ac-bind-grid">' +
                  '<div class="ac-bind-col">' +
                    '<div class="ac-bind-col-head">' +
                      '<span class="ac-bind-col-title"><span class="material-symbols-outlined" style="font-size:15px;color:var(--accent)">deployed_code</span><span>绑定 MCP 服务</span></span>' +
                      (mcps.length > 0 ? '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-action="select-running-mcps" style="height:24px;padding:0 6px;font-size:11px">全选运行中</button>' : '') +
                    '</div>' +
                    '<div class="ac-bind-list">' + mcpChecklistHtml + '</div>' +
                  '</div>' +

                  '<div class="ac-bind-col">' +
                    '<div class="ac-bind-col-head">' +
                      '<span class="ac-bind-col-title"><span class="material-symbols-outlined" style="font-size:15px;color:var(--accent)">article</span><span>绑定 Agent Rules</span></span>' +
                      '<span class="wb-mono" style="font-size:11px;color:var(--text-muted)">' + rules.length + ' 可选</span>' +
                    '</div>' +
                    '<div class="ac-bind-list">' + ruleChecklistHtml + '</div>' +
                  '</div>' +

                  '<div class="ac-bind-col">' +
                    '<div class="ac-bind-col-head">' +
                      '<span class="ac-bind-col-title"><span class="material-symbols-outlined" style="font-size:15px;color:var(--accent)">auto_awesome</span><span>绑定 Skills</span></span>' +
                      '<span class="wb-mono" style="font-size:11px;color:var(--text-muted)">' + skills.length + ' 可选</span>' +
                    '</div>' +
                    '<div class="ac-bind-list">' + skillChecklistHtml + '</div>' +
                  '</div>' +
                '</div>' +
              '</section>' +

              '<section class="ac-panel" id="ac-mcp-json-slot">' +
                renderAggregatedJsonPanelHtml(activeProfile, state) +
              '</section>' +

              '<section class="ac-panel" id="ac-companion-script-slot">' +
                renderCompanionScriptPanelHtml(activeProfile, state) +
              '</section>' +
            '</div>' +
          '</div>'
        );
      }

      /* ---------------- Full & Targeted Rendering ---------------- */

      function renderAll() {
        if (isUnmounted) return;
        var state = getState();
        var rulesCount = (state.agentRules || []).length;
        var profilesCount = (state.agentProfiles || []).length;
        var isLive = state.settings && state.settings.connectionMode === 'live';

        container.innerHTML =
          '<div class="ac-page">' +
            '<div id="ac-metrics-slot">' + renderMetricStripHtml(state) + '</div>' +

            '<div class="ac-tabs-header">' +
              '<div class="ac-underline-tabs" role="tablist">' +
                '<button type="button" class="ac-underline-tab' + (uiState.activeTab === 'rules' ? ' is-active' : '') + '" data-ac-tab="rules" role="tab" aria-selected="' + (uiState.activeTab === 'rules' ? 'true' : 'false') + '">' +
                  '<span class="material-symbols-outlined" style="font-size:16px">article</span>' +
                  '<span>Rules 规则库</span>' +
                  '<span class="ac-tab-count" id="ac-tab-count-rules">' + rulesCount + '</span>' +
                '</button>' +
                '<button type="button" class="ac-underline-tab' + (uiState.activeTab === 'profiles' ? ' is-active' : '') + '" data-ac-tab="profiles" role="tab" aria-selected="' + (uiState.activeTab === 'profiles' ? 'true' : 'false') + '">' +
                  '<span class="material-symbols-outlined" style="font-size:16px">layers</span>' +
                  '<span>场景配置档 Profiles</span>' +
                  '<span class="ac-tab-count" id="ac-tab-count-profiles">' + profilesCount + '</span>' +
                '</button>' +
              '</div>' +
              '<div class="ac-tabs-meta">' +
                '<span class="wb-dot ' + (isLive ? 'wb-dot-emerald' : 'wb-dot-violet') + '"></span>' +
                '<span>' + (isLive ? '远端实连推送可用' : 'Mock 模拟演示模式') + '</span>' +
              '</div>' +
            '</div>' +

            '<div id="ac-tab-body">' +
              (uiState.activeTab === 'rules' ? renderRulesPaneHtml(state) : renderProfilesPaneHtml(state)) +
            '</div>' +
          '</div>';
      }

      function refreshRulesListOnly() {
        if (isUnmounted) return;
        var slot = container.querySelector('#ac-rules-list-slot');
        if (slot) {
          slot.innerHTML = renderRulesGridHtml(getState());
        }
      }

      function refreshProfileDerivedSlots() {
        if (isUnmounted) return;
        var state = getState();
        var activeProfile = resolveActiveProfile(state);
        var metricsSlot = container.querySelector('#ac-metrics-slot');
        if (metricsSlot) metricsSlot.innerHTML = renderMetricStripHtml(state);
        if (!activeProfile) return;

        var listSlot = container.querySelector('#ac-profile-list-slot');
        if (listSlot) listSlot.innerHTML = renderProfileListHtml(state, activeProfile);

        var jsonSlot = container.querySelector('#ac-mcp-json-slot');
        if (jsonSlot) jsonSlot.innerHTML = renderAggregatedJsonPanelHtml(activeProfile, state);

        var scriptSlot = container.querySelector('#ac-companion-script-slot');
        if (scriptSlot) scriptSlot.innerHTML = renderCompanionScriptPanelHtml(activeProfile, state);
      }

      /* ---------------- Rich Markdown Rule Editor Drawer ---------------- */

      function openRuleDrawer(ruleId) {
        var state = getState();
        var existing = ruleId ? (state.agentRules || []).find(function (r) { return r.id === ruleId; }) : null;
        var isEdit = Boolean(existing);

        var draft = existing
          ? {
              name: existing.name || '',
              targetFile: existing.targetFile || 'CLAUDE.md',
              scope: existing.scope === 'project' ? 'project' : 'global',
              description: existing.description || '',
              tagsStr: (existing.tags || []).join(', '),
              targetPaths: Array.isArray(existing.targetPaths) && existing.targetPaths.length
                ? existing.targetPaths.slice()
                : ['~/.claude/' + sanitizeRelFileName(existing.targetFile, 'CLAUDE.md')],
              content: existing.content || ''
            }
          : {
              name: '',
              targetFile: 'CLAUDE.md',
              scope: 'global',
              description: '',
              tagsStr: 'claude, engineering',
              targetPaths: ['~/.claude/CLAUDE.md', './CLAUDE.md'],
              content: RULE_PRESETS['CLAUDE.md'].content
            };

        var editorMode = 'edit'; // 'edit' | 'preview'

        ctx.ui.openDrawer({
          title: isEdit ? ('编辑规则 · ' + existing.targetFile) : '新建 Agent 规则文件',
          subtitle: isEdit
            ? ('上次更新: ' + ctx.ui.formatRelativeTime(existing.updatedAt))
            : '支持 CLAUDE.md / AGENTS.md / .cursorrules / ANTIGRAVITY.md 及任意自定义规则文件',
          badge: isEdit ? { text: existing.scope === 'project' ? 'Project' : 'Global', tone: existing.scope === 'project' ? 'violet' : 'cyan' } : { text: 'NEW', tone: 'emerald' },
          width: 700,
          render: function (bodyEl, close) {
            function syncDraftFromDom() {
              var nameEl = bodyEl.querySelector('#ac-ed-name');
              var fileEl = bodyEl.querySelector('#ac-ed-file');
              var scopeEl = bodyEl.querySelector('#ac-ed-scope');
              var descEl = bodyEl.querySelector('#ac-ed-desc');
              var tagsEl = bodyEl.querySelector('#ac-ed-tags');
              var mdEl = bodyEl.querySelector('#ac-ed-content');
              if (nameEl) draft.name = nameEl.value;
              if (fileEl) draft.targetFile = fileEl.value;
              if (scopeEl) draft.scope = scopeEl.value === 'project' ? 'project' : 'global';
              if (descEl) draft.description = descEl.value;
              if (tagsEl) draft.tagsStr = tagsEl.value;
              if (mdEl) draft.content = mdEl.value;
            }

            function renderPathsSlot() {
              var slot = bodyEl.querySelector('#ac-ed-paths-list');
              if (!slot) return;
              if (draft.targetPaths.length === 0) {
                slot.innerHTML = '<span style="font-size:12px;color:var(--text-muted)">尚未添加目标路径</span>';
                return;
              }
              slot.innerHTML = draft.targetPaths.map(function (p, idx) {
                return (
                  '<span class="ac-edit-chip">' +
                    '<span>' + esc(p) + '</span>' +
                    '<button type="button" data-rm-path-idx="' + idx + '" title="移除路径">' +
                      '<span class="material-symbols-outlined" style="font-size:14px">close</span>' +
                    '</button>' +
                  '</span>'
                );
              }).join('');
            }

            function renderEditorPane() {
              var slot = bodyEl.querySelector('#ac-ed-md-slot');
              var counter = bodyEl.querySelector('#ac-ed-counter');
              if (counter) {
                counter.textContent = countLines(draft.content) + ' 行 · ' + formatBytes(draft.content);
              }
              if (!slot) return;
              if (editorMode === 'preview') {
                slot.innerHTML = '<div class="ac-md-preview">' + renderMarkdownPreview(draft.content) + '</div>';
              } else {
                slot.innerHTML =
                  '<textarea id="ac-ed-content" class="wb-textarea wb-mono" rows="15" spellcheck="false" style="width:100%;font-size:12.5px;line-height:1.65" placeholder="输入 Markdown 格式的 AI Agent 规则与工程规范...">' +
                    esc(draft.content) +
                  '</textarea>';
                var ta = slot.querySelector('#ac-ed-content');
                if (ta) {
                  ta.addEventListener('input', function () {
                    draft.content = ta.value;
                    var cnt = bodyEl.querySelector('#ac-ed-counter');
                    if (cnt) cnt.textContent = countLines(draft.content) + ' 行 · ' + formatBytes(draft.content);
                  });
                  ta.addEventListener('keydown', function (ev) {
                    if (ev.key === 'Tab') {
                      ev.preventDefault();
                      var start = ta.selectionStart;
                      var end = ta.selectionEnd;
                      ta.value = ta.value.slice(0, start) + '  ' + ta.value.slice(end);
                      ta.selectionStart = ta.selectionEnd = start + 2;
                      draft.content = ta.value;
                    }
                  });
                }
              }
            }

            function drawDrawer() {
              var quickPathPresets = [
                '~/.claude/' + sanitizeRelFileName(draft.targetFile, 'CLAUDE.md'),
                '~/.agents/' + sanitizeRelFileName(draft.targetFile, 'AGENTS.md'),
                '~/.codex/' + sanitizeRelFileName(draft.targetFile, 'AGENTS.md'),
                '~/.gemini/antigravity/' + sanitizeRelFileName(draft.targetFile, 'ANTIGRAVITY.md'),
                './' + sanitizeRelFileName(draft.targetFile, 'CLAUDE.md')
              ].filter(function (v, idx, arr) { return arr.indexOf(v) === idx; });

              bodyEl.innerHTML =
                '<div class="ac-form">' +
                  (!isEdit
                    ? '<div class="ac-field">' +
                        '<label>快速套用内置模板</label>' +
                        '<div class="ac-chip-list">' +
                          RULE_FILE_SUGGESTIONS.map(function (fname) {
                            return '<button type="button" class="ac-preset-chip' + (draft.targetFile === fname ? ' is-active' : '') + '" data-apply-preset="' + esc(fname) + '">' + esc(fname) + '</button>';
                          }).join('') +
                        '</div>' +
                      '</div>'
                    : '') +

                  '<div class="ac-form-grid-2">' +
                    '<div class="ac-field">' +
                      '<label for="ac-ed-name">规则名称 *</label>' +
                      '<input id="ac-ed-name" class="wb-input" placeholder="例如：Claude Code 工程交付规范" value="' + esc(draft.name) + '" />' +
                    '</div>' +
                    '<div class="ac-field">' +
                      '<label for="ac-ed-file">目标文件名 *</label>' +
                      '<input id="ac-ed-file" class="wb-input wb-mono" list="ac-file-datalist" placeholder="CLAUDE.md" value="' + esc(draft.targetFile) + '" />' +
                      '<datalist id="ac-file-datalist">' +
                        RULE_FILE_SUGGESTIONS.map(function (f) { return '<option value="' + esc(f) + '"></option>'; }).join('') +
                      '</datalist>' +
                    '</div>' +
                  '</div>' +

                  '<div class="ac-form-grid-2">' +
                    '<div class="ac-field">' +
                      '<label for="ac-ed-scope">作用域 (Scope)</label>' +
                      '<select id="ac-ed-scope" class="wb-select">' +
                        '<option value="global"' + (draft.scope === 'global' ? ' selected' : '') + '>Global 全局 (~/.claude / ~/.agents)</option>' +
                        '<option value="project"' + (draft.scope === 'project' ? ' selected' : '') + '>Project 项目根目录 (./)</option>' +
                      '</select>' +
                    '</div>' +
                    '<div class="ac-field">' +
                      '<label for="ac-ed-tags">标签（逗号分隔）</label>' +
                      '<input id="ac-ed-tags" class="wb-input wb-mono" placeholder="claude, security, frontend" value="' + esc(draft.tagsStr) + '" />' +
                    '</div>' +
                  '</div>' +

                  '<div class="ac-field">' +
                    '<label for="ac-ed-desc">简介说明</label>' +
                    '<input id="ac-ed-desc" class="wb-input" placeholder="简述该规则适用工具、约束目标与团队约定..." value="' + esc(draft.description) + '" />' +
                  '</div>' +

                  '<div class="ac-field">' +
                    '<label>目标同步路径 (targetPaths)</label>' +
                    '<div class="ac-chip-list" id="ac-ed-paths-list"></div>' +
                    '<div style="display:flex;gap:8px;margin-top:4px">' +
                      '<input id="ac-ed-new-path" class="wb-input wb-mono" placeholder="输入新路径，如 ~/.claude/CLAUDE.md 或 ./AGENTS.md" style="flex:1;height:36px" />' +
                      '<button type="button" class="wb-btn wb-btn-sm" data-ed-act="add-path" style="height:36px">添加路径</button>' +
                    '</div>' +
                    '<div class="ac-chip-list" style="margin-top:4px">' +
                      quickPathPresets.map(function (qp) {
                        var added = draft.targetPaths.indexOf(qp) !== -1;
                        return '<button type="button" class="ac-preset-chip' + (added ? ' is-active' : '') + '" data-quick-path="' + esc(qp) + '">+ ' + esc(qp) + '</button>';
                      }).join('') +
                    '</div>' +
                  '</div>' +

                  '<div class="ac-field">' +
                    '<div class="ac-md-toolbar">' +
                      '<label style="margin:0">Markdown 规则正文</label>' +
                      '<div style="display:flex;align-items:center;gap:10px">' +
                        '<span id="ac-ed-counter" class="wb-mono" style="font-size:11px;color:var(--text-muted)"></span>' +
                        '<div class="wb-segmented">' +
                          '<button type="button" class="wb-segmented-item' + (editorMode === 'edit' ? ' is-active' : '') + '" data-md-mode="edit">编辑源码</button>' +
                          '<button type="button" class="wb-segmented-item' + (editorMode === 'preview' ? ' is-active' : '') + '" data-md-mode="preview">实时预览</button>' +
                        '</div>' +
                      '</div>' +
                    '</div>' +
                    '<div id="ac-ed-md-slot"></div>' +
                  '</div>' +

                  '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding-top:8px;border-top:1px solid var(--border-subtle);flex-wrap:wrap">' +
                    '<button type="button" class="wb-btn wb-btn-ghost" data-ed-act="cancel">取消</button>' +
                    '<div style="display:flex;align-items:center;gap:8px">' +
                      '<button type="button" class="wb-btn" data-ed-act="save-and-push"><span class="material-symbols-outlined" style="font-size:15px">cloud_upload</span><span>保存并推送</span></button>' +
                      '<button type="button" class="wb-btn wb-btn-primary" data-ed-act="save"><span class="material-symbols-outlined" style="font-size:15px">save</span><span>' + (isEdit ? '保存修改' : '创建规则') + '</span></button>' +
                    '</div>' +
                  '</div>' +
                '</div>';

              renderPathsSlot();
              renderEditorPane();
            }

            function saveRule(openPushAfter) {
              syncDraftFromDom();
              var cleanFile = sanitizeRelFileName(draft.targetFile, 'CLAUDE.md');
              var cleanName = String(draft.name || '').trim() || cleanFile;
              var tags = String(draft.tagsStr || '')
                .split(',')
                .map(function (t) { return t.trim(); })
                .filter(Boolean);
              var paths = draft.targetPaths.length > 0
                ? draft.targetPaths.slice()
                : [(draft.scope === 'project' ? './' : '~/.claude/') + cleanFile];

              var payload = {
                name: cleanName,
                targetFile: cleanFile,
                scope: draft.scope,
                description: String(draft.description || '').trim(),
                tags: tags,
                targetPaths: paths,
                content: draft.content
              };

              var saved;
              withInternalMutation(function () {
                if (isEdit) {
                  saved = ctx.store.updateAgentRule(existing.id, payload);
                } else {
                  saved = ctx.store.addAgentRule(payload);
                }
              });

              ctx.ui.toast(isEdit ? ('已保存规则「' + cleanName + '」') : ('已创建规则「' + cleanName + '」'), 'success');
              close();
              uiState.activeTab = 'rules';
              renderAll();
              if (openPushAfter && saved) {
                openPushRuleModal(saved);
              }
            }

            bodyEl.addEventListener('click', function (ev) {
              var t = ev.target;
              var presetBtn = t.closest('[data-apply-preset]');
              if (presetBtn) {
                var key = presetBtn.getAttribute('data-apply-preset');
                var pre = RULE_PRESETS[key];
                if (pre) {
                  draft.name = pre.name;
                  draft.targetFile = pre.targetFile;
                  draft.scope = pre.scope;
                  draft.description = pre.description;
                  draft.tagsStr = pre.tags.join(', ');
                  draft.targetPaths = pre.targetPaths.slice();
                  draft.content = pre.content;
                  drawDrawer();
                }
                return;
              }

              var rmBtn = t.closest('[data-rm-path-idx]');
              if (rmBtn) {
                var idx = Number(rmBtn.getAttribute('data-rm-path-idx'));
                if (!isNaN(idx) && idx >= 0 && idx < draft.targetPaths.length) {
                  draft.targetPaths.splice(idx, 1);
                  renderPathsSlot();
                }
                return;
              }

              var qpBtn = t.closest('[data-quick-path]');
              if (qpBtn) {
                var qp = qpBtn.getAttribute('data-quick-path');
                if (qp && draft.targetPaths.indexOf(qp) === -1) {
                  draft.targetPaths.push(qp);
                  renderPathsSlot();
                  qpBtn.classList.add('is-active');
                }
                return;
              }

              var modeBtn = t.closest('[data-md-mode]');
              if (modeBtn) {
                syncDraftFromDom();
                editorMode = modeBtn.getAttribute('data-md-mode');
                bodyEl.querySelectorAll('[data-md-mode]').forEach(function (b) {
                  b.classList.toggle('is-active', b.getAttribute('data-md-mode') === editorMode);
                });
                renderEditorPane();
                return;
              }

              var edActBtn = t.closest('[data-ed-act]');
              if (edActBtn) {
                var act = edActBtn.getAttribute('data-ed-act');
                if (act === 'cancel') {
                  close();
                } else if (act === 'add-path') {
                  var inp = bodyEl.querySelector('#ac-ed-new-path');
                  var val = inp ? inp.value.trim() : '';
                  if (val && draft.targetPaths.indexOf(val) === -1) {
                    draft.targetPaths.push(val);
                    inp.value = '';
                    renderPathsSlot();
                  }
                } else if (act === 'save') {
                  saveRule(false);
                } else if (act === 'save-and-push') {
                  saveRule(true);
                }
              }
            });

            bodyEl.addEventListener('keydown', function (ev) {
              if (ev.target && ev.target.id === 'ac-ed-new-path' && ev.key === 'Enter') {
                ev.preventDefault();
                var val = ev.target.value.trim();
                if (val && draft.targetPaths.indexOf(val) === -1) {
                  draft.targetPaths.push(val);
                  ev.target.value = '';
                  renderPathsSlot();
                }
              }
            });

            drawDrawer();
          }
        });
      }

      /* ---------------- Push Rule / mcp.json to Remote Servers Modal ---------------- */

      function openPushConfigModal(options) {
        var opts = options || {};
        var state = getState();
        var servers = Array.isArray(state.servers) ? state.servers : [];

        if (servers.length === 0) {
          ctx.ui.openModal({
            title: opts.modalTitle || '推送至远端服务器',
            subtitle: opts.modalSubtitle || '',
            width: 500,
            render: function (bodyEl, close) {
              bodyEl.innerHTML =
                '<div style="display:flex;flex-direction:column;gap:16px">' +
                  '<div style="font-size:13px;color:var(--text-secondary);line-height:1.65">当前工作台尚未配置任何远端服务器节点。您可以先前往「服务器配置」添加 Linux 节点，或直接生成终端命令在本机/远端运行。</div>' +
                  '<div style="display:flex;justify-content:flex-end;gap:10px">' +
                    '<button type="button" class="wb-btn wb-btn-ghost" data-m-act="close">关闭</button>' +
                    '<button type="button" class="wb-btn wb-btn-primary" data-m-act="goto-servers"><span class="material-symbols-outlined">dns</span><span>前往配置服务器</span></button>' +
                  '</div>' +
                '</div>';
              bodyEl.querySelector('[data-m-act="close"]').addEventListener('click', close);
              bodyEl.querySelector('[data-m-act="goto-servers"]').addEventListener('click', function () {
                close();
                ctx.navigate('servers');
              });
            }
          });
          return;
        }

        var selectedServerIds = {};
        var syncedMap = opts.existingSyncMap || {};
        servers.forEach(function (srv) {
          if (syncedMap[srv.id] || srv.agentState === 'ready') {
            selectedServerIds[srv.id] = true;
          }
        });
        if (Object.keys(selectedServerIds).length === 0 && servers[0]) {
          selectedServerIds[servers[0].id] = true;
        }

        var selectedDirs = Array.isArray(opts.defaultDirs) && opts.defaultDirs.length
          ? opts.defaultDirs.slice()
          : ['~/.claude'];
        var fileName = sanitizeRelFileName(opts.defaultFileName, 'CLAUDE.md');
        var pushing = false;
        var pushResults = null;

        ctx.ui.openModal({
          title: opts.modalTitle || '推送配置文件至远端服务器',
          subtitle: opts.modalSubtitle || '',
          width: 620,
          render: function (bodyEl, close) {
            function draw() {
              var allPresetPaths = REMOTE_DIR_PRESETS.map(function (d) { return d.path; });
              var extraDirs = selectedDirs.filter(function (d) { return allPresetPaths.indexOf(d) === -1; });
              var previewPaths = computeRemotePreviewPaths(selectedDirs, fileName);
              var pickedCount = Object.keys(selectedServerIds).filter(function (id) { return selectedServerIds[id]; }).length;

              bodyEl.innerHTML =
                '<div class="ac-form">' +
                  '<div class="ac-field">' +
                    '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px">' +
                      '<label style="margin:0">选择目标服务器节点（已选 ' + pickedCount + '/' + servers.length + '）</label>' +
                      '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-p-act="select-ready" style="height:26px;font-size:11.5px">仅选 Agent Ready</button>' +
                    '</div>' +
                    '<div class="ac-srv-pick-list">' +
                      servers.map(function (srv) {
                        var isSel = Boolean(selectedServerIds[srv.id]);
                        var tone = srv.agentState === 'ready' ? 'emerald' : (srv.agentState === 'offline' ? 'rose' : 'amber');
                        var syncRec = syncedMap[srv.id];
                        return (
                          '<label class="ac-srv-pick' + (isSel ? ' is-selected' : '') + '">' +
                            '<div class="ac-srv-pick-left">' +
                              '<input type="checkbox" data-pick-srv="' + esc(srv.id) + '"' + (isSel ? ' checked' : '') + ' />' +
                              '<span class="wb-dot wb-dot-' + tone + '"></span>' +
                              '<div>' +
                                '<div style="font-size:13px;font-weight:500;color:var(--text-primary)">' + esc(srv.name) + ' <span class="wb-badge wb-badge-neutral" style="font-size:10px;padding:1px 5px">' + esc(srv.env || 'NODE') + '</span></div>' +
                                '<div class="wb-mono" style="font-size:11px;color:var(--text-muted)">' + esc(srv.host + ':' + srv.gatewayPort) + (syncRec && syncRec.syncedAt ? (' · 上次同步 ' + ctx.ui.formatRelativeTime(syncRec.syncedAt)) : '') + '</div>' +
                              '</div>' +
                            '</div>' +
                            '<span class="wb-badge wb-badge-' + tone + '">' + esc(srv.agentState || 'unknown') + '</span>' +
                          '</label>'
                        );
                      }).join('') +
                    '</div>' +
                  '</div>' +

                  '<div class="ac-form-grid-2">' +
                    '<div class="ac-field">' +
                      '<label for="ac-push-filename">写入文件名</label>' +
                      '<input id="ac-push-filename" class="wb-input wb-mono" value="' + esc(fileName) + '" />' +
                    '</div>' +
                    '<div class="ac-field">' +
                      '<label for="ac-push-custom-dir">添加自定义远端目录</label>' +
                      '<div style="display:flex;gap:6px">' +
                        '<input id="ac-push-custom-dir" class="wb-input wb-mono" placeholder="如 ~/workspace 或 /opt/mcp-relay/configs" style="flex:1" />' +
                        '<button type="button" class="wb-btn wb-btn-sm" data-p-act="add-dir" style="height:39px">添加</button>' +
                      '</div>' +
                    '</div>' +
                  '</div>' +

                  '<div class="ac-field">' +
                    '<label>目标目录 (targetDirs)</label>' +
                    '<div class="ac-chip-list">' +
                      REMOTE_DIR_PRESETS.map(function (p) {
                        var active = selectedDirs.indexOf(p.path) !== -1;
                        return '<button type="button" class="ac-preset-chip' + (active ? ' is-active' : '') + '" data-toggle-pdir="' + esc(p.path) + '">' + esc(p.path) + ' <span style="opacity:0.7">(' + esc(p.label) + ')</span></button>';
                      }).join('') +
                      extraDirs.map(function (d) {
                        return '<button type="button" class="ac-preset-chip is-active" data-toggle-pdir="' + esc(d) + '">' + esc(d) + ' ×</button>';
                      }).join('') +
                    '</div>' +
                  '</div>' +

                  '<div style="padding:10px 12px;border-radius:8px;background:var(--bg-inset);border:1px solid var(--border-subtle)">' +
                    '<div style="font-size:11.5px;color:var(--text-muted);margin-bottom:6px">将在所选节点写入以下路径：</div>' +
                    '<div class="ac-paths-row">' +
                      previewPaths.map(function (pp) { return '<span class="ac-path-chip">' + esc(pp) + '</span>'; }).join('') +
                    '</div>' +
                  '</div>' +

                  (pushResults
                    ? '<div style="display:flex;flex-direction:column;gap:6px">' +
                        pushResults.map(function (r) {
                          return (
                            '<div style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;border-radius:7px;background:' + (r.ok ? 'var(--emerald-soft)' : 'var(--rose-soft)') + ';border:1px solid ' + (r.ok ? 'var(--emerald-border)' : 'var(--rose-border)') + ';font-size:12px">' +
                              '<span style="color:var(--text-primary);font-weight:500">' + esc(r.serverName) + '</span>' +
                              '<span class="wb-mono" style="color:' + (r.ok ? 'var(--emerald)' : 'var(--rose)') + '">' + esc(r.message) + '</span>' +
                            '</div>'
                          );
                        }).join('') +
                      '</div>'
                    : '') +

                  '<div style="display:flex;justify-content:flex-end;gap:10px;padding-top:6px">' +
                    '<button type="button" class="wb-btn wb-btn-ghost" data-p-act="close">' + (pushResults ? '完成' : '取消') + '</button>' +
                    '<button type="button" class="wb-btn wb-btn-primary" data-p-act="execute"' + (pushing || pickedCount === 0 ? ' disabled' : '') + '>' +
                      '<span class="material-symbols-outlined" style="font-size:15px">cloud_upload</span>' +
                      '<span>' + (pushing ? '正在推送…' : ('立即推送至 ' + pickedCount + ' 台节点')) + '</span>' +
                    '</button>' +
                  '</div>' +
                '</div>';
            }

            bodyEl.addEventListener('change', function (ev) {
              var cb = ev.target;
              if (cb && cb.matches('[data-pick-srv]')) {
                var sid = cb.getAttribute('data-pick-srv');
                selectedServerIds[sid] = Boolean(cb.checked);
                draw();
              } else if (cb && cb.id === 'ac-push-filename') {
                fileName = sanitizeRelFileName(cb.value, opts.defaultFileName || 'CLAUDE.md');
                draw();
              }
            });

            bodyEl.addEventListener('click', function (ev) {
              var t = ev.target;
              var dirBtn = t.closest('[data-toggle-pdir]');
              if (dirBtn) {
                var d = dirBtn.getAttribute('data-toggle-pdir');
                var idx = selectedDirs.indexOf(d);
                if (idx >= 0) {
                  if (selectedDirs.length > 1) selectedDirs.splice(idx, 1);
                  else ctx.ui.toast('请至少保留 1 个目标目录', 'info');
                } else {
                  selectedDirs.push(d);
                }
                draw();
                return;
              }

              var actBtn = t.closest('[data-p-act]');
              if (!actBtn) return;
              var act = actBtn.getAttribute('data-p-act');
              if (act === 'close') {
                close();
              } else if (act === 'select-ready') {
                selectedServerIds = {};
                servers.forEach(function (srv) {
                  if (srv.agentState === 'ready') selectedServerIds[srv.id] = true;
                });
                draw();
              } else if (act === 'add-dir') {
                var inp = bodyEl.querySelector('#ac-push-custom-dir');
                var val = inp ? inp.value.trim() : '';
                if (val && selectedDirs.indexOf(val) === -1) {
                  selectedDirs.push(val);
                  draw();
                }
              } else if (act === 'execute') {
                var fnInp = bodyEl.querySelector('#ac-push-filename');
                if (fnInp) fileName = sanitizeRelFileName(fnInp.value, opts.defaultFileName || 'CLAUDE.md');
                var targetServers = servers.filter(function (s) { return selectedServerIds[s.id]; });
                if (targetServers.length === 0) return;

                pushing = true;
                pushResults = null;
                draw();

                var results = [];
                var syncPatch = {};
                var chain = Promise.resolve();

                targetServers.forEach(function (srv) {
                  chain = chain.then(function () {
                    return ctx.adapter.pushAgentConfigToServer(srv, {
                      files: [{ path: fileName, content: String(opts.content || '') }],
                      targetDirs: selectedDirs.slice()
                    }).then(function (res) {
                      var writtenPaths = Array.isArray(res && res.written) && res.written.length > 0
                        ? res.written.map(function (w) { return w.path; })
                        : computeRemotePreviewPaths(selectedDirs, fileName);
                      var syncedAt = (res && res.syncedAt) || new Date().toISOString();
                      syncPatch[srv.id] = { syncedAt: syncedAt, targetPaths: writtenPaths };
                      results.push({ serverName: srv.name, ok: true, message: '已写入 ' + writtenPaths.length + ' 处' });
                    }).catch(function (err) {
                      results.push({ serverName: srv.name, ok: false, message: (err && err.message) || '推送失败' });
                    });
                  });
                });

                chain.then(function () {
                  pushing = false;
                  pushResults = results;
                  var okCount = results.filter(function (r) { return r.ok; }).length;
                  if (okCount > 0 && typeof opts.onSynced === 'function') {
                    opts.onSynced(syncPatch, okCount);
                  }
                  if (isUnmounted) return;
                  if (okCount === results.length) {
                    ctx.ui.toast('推送成功：已写入 ' + okCount + ' 台远端服务器', 'success');
                  } else if (okCount > 0) {
                    ctx.ui.toast('部分成功：' + okCount + '/' + results.length + ' 台服务器推送完成', 'warning');
                  } else {
                    ctx.ui.toast('推送失败，请检查服务器连通性与 Token', 'error');
                  }
                  if (document.body.contains(bodyEl)) draw();
                });
              }
            });

            draw();
          }
        });
      }

      function openPushRuleModal(rule) {
        openPushConfigModal({
          modalTitle: '推送规则至远端服务器',
          modalSubtitle: (rule.name || rule.targetFile) + ' · ' + rule.targetFile,
          defaultDirs: extractTargetDirsFromPaths(rule.targetPaths),
          defaultFileName: rule.targetFile || 'CLAUDE.md',
          content: rule.content || '',
          existingSyncMap: rule.syncMap || {},
          onSynced: function (syncPatch) {
            withInternalMutation(function () {
              ctx.store.updateAgentRule(rule.id, { syncMap: syncPatch });
            });
            renderAll();
          }
        });
      }

      /* ---------------- Write Rule to Local Directory (FS Access API + Fallback) ---------------- */

      async function writeRuleToLocalDirectory(rule) {
        var cleanName = sanitizeRelFileName(rule.targetFile, 'CLAUDE.md');
        var content = String(rule.content || '');

        if (!supportsFsAccess()) {
          downloadTextFile(cleanName.split('/').pop(), content, 'text/markdown;charset=utf-8');
          ctx.ui.toast('当前浏览器不支持原生目录直写，已自动下载「' + cleanName.split('/').pop() + '」', 'info', 3600);
          return;
        }

        try {
          var dirHandle = await global.showDirectoryPicker({ mode: 'readwrite' });
          var parts = cleanName.split('/').filter(Boolean);
          var curDir = dirHandle;
          for (var i = 0; i < parts.length - 1; i++) {
            curDir = await curDir.getDirectoryHandle(parts[i], { create: true });
          }
          var fileHandle = await curDir.getFileHandle(parts[parts.length - 1], { create: true });
          var writable = await fileHandle.createWritable();
          await writable.write(content);
          await writable.close();
          ctx.ui.toast('已写入本机目录：' + dirHandle.name + '/' + cleanName, 'success', 3400);
        } catch (err) {
          if (err && err.name === 'AbortError') return;
          downloadTextFile(cleanName.split('/').pop(), content, 'text/markdown;charset=utf-8');
          ctx.ui.toast('目录写入受限，已为您降级下载「' + cleanName.split('/').pop() + '」', 'warning', 3600);
        }
      }

      /* ---------------- Rule Install Command Modal (Bash / PowerShell Heredoc) ---------------- */

      function openRuleInstallCmdModal(rule) {
        var shellType = 'bash';
        ctx.ui.openModal({
          title: '生成一键安装命令',
          subtitle: (rule.name || rule.targetFile) + ' · 目标路径 ' + ((rule.targetPaths || []).length || 1) + ' 处',
          width: 660,
          render: function (bodyEl, close) {
            function draw() {
              var cmd = generateRuleInstallCommand(rule, shellType);
              bodyEl.innerHTML =
                '<div class="ac-form">' +
                  '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">' +
                    '<div class="wb-segmented">' +
                      '<button type="button" class="wb-segmented-item' + (shellType === 'bash' ? ' is-active' : '') + '" data-cmd-shell="bash">Bash (Linux / macOS)</button>' +
                      '<button type="button" class="wb-segmented-item' + (shellType === 'powershell' ? ' is-active' : '') + '" data-cmd-shell="powershell">PowerShell (Windows)</button>' +
                    '</div>' +
                    '<div style="display:flex;gap:8px">' +
                      '<button type="button" class="wb-btn wb-btn-sm" data-cmd-act="download"><span class="material-symbols-outlined" style="font-size:14px">download</span><span>下载脚本</span></button>' +
                      '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-cmd-act="copy"><span class="material-symbols-outlined" style="font-size:14px">content_copy</span><span>一键复制命令</span></button>' +
                    '</div>' +
                  '</div>' +
                  '<pre class="ac-code-box is-standalone" style="max-height:380px">' + esc(cmd) + '</pre>' +
                  '<div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--text-muted)">' +
                    '<span>使用单引号 Heredoc 防变量转义，可直接粘贴到目标终端执行</span>' +
                    '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-cmd-act="close">关闭</button>' +
                  '</div>' +
                '</div>';
            }

            bodyEl.addEventListener('click', function (ev) {
              var shBtn = ev.target.closest('[data-cmd-shell]');
              if (shBtn) {
                shellType = shBtn.getAttribute('data-cmd-shell');
                draw();
                return;
              }
              var actBtn = ev.target.closest('[data-cmd-act]');
              if (!actBtn) return;
              var act = actBtn.getAttribute('data-cmd-act');
              var cmd = generateRuleInstallCommand(rule, shellType);
              if (act === 'copy') {
                ctx.ui.copyText(cmd, '规则安装命令已复制');
              } else if (act === 'download') {
                var ext = shellType === 'powershell' ? '.ps1' : '.sh';
                downloadTextFile('install-' + sanitizeSlug(rule.targetFile) + ext, cmd + '\n');
                ctx.ui.toast('已下载安装脚本', 'success');
              } else if (act === 'close') {
                close();
              }
            });

            draw();
          }
        });
      }

      /* ---------------- Profile Create / Edit Modal ---------------- */

      function openProfileModal(profileId) {
        var state = getState();
        var existing = profileId ? (state.agentProfiles || []).find(function (p) { return p.id === profileId; }) : null;
        var isEdit = Boolean(existing);

        var draft = existing
          ? {
              name: existing.name || '',
              description: existing.description || '',
              isDefault: Boolean(existing.isDefault),
              clients: Array.isArray(existing.clients) && existing.clients.length ? existing.clients.slice() : ['claude', 'cursor', 'antigravity', 't3-code', 'codex']
            }
          : {
              name: '',
              description: '',
              isDefault: (state.agentProfiles || []).length === 0,
              clients: ['claude', 'cursor', 'antigravity', 't3-code', 'codex']
            };

        ctx.ui.openModal({
          title: isEdit ? '编辑场景配置档' : '新建场景配置档',
          subtitle: isEdit ? '修改配置档名称、描述与默认状态' : '创建新的 Agent 工作场景组合（如全栈开发档、生产运维档）',
          width: 540,
          render: function (bodyEl, close) {
            bodyEl.innerHTML =
              '<form id="ac-prof-form" class="ac-form" autocomplete="off">' +
                '<div class="ac-field">' +
                  '<label for="ac-pf-name">配置档名称 *</label>' +
                  '<input id="ac-pf-name" name="name" class="wb-input" required placeholder="例如：全栈开发档 (Fullstack Dev)" value="' + esc(draft.name) + '" />' +
                '</div>' +
                '<div class="ac-field">' +
                  '<label for="ac-pf-desc">场景说明</label>' +
                  '<textarea id="ac-pf-desc" name="description" class="wb-textarea" rows="3" placeholder="描述该配置档绑定的工具用途与适用场景...">' + esc(draft.description) + '</textarea>' +
                '</div>' +
                '<div class="ac-field">' +
                  '<label>目标客户端</label>' +
                  '<div class="ac-chip-list">' +
                    CLIENT_DEFS.map(function (c) {
                      var checked = draft.clients.indexOf(c.id) !== -1;
                      return (
                        '<label class="ac-preset-chip' + (checked ? ' is-active' : '') + '" style="display:inline-flex;align-items:center;gap:6px;cursor:pointer">' +
                          '<input type="checkbox" name="clients" value="' + esc(c.id) + '"' + (checked ? ' checked' : '') + ' style="accent-color:var(--accent)" />' +
                          '<span>' + esc(c.label) + '</span>' +
                        '</label>'
                      );
                    }).join('') +
                  '</div>' +
                '</div>' +
                '<label class="ac-inline-toggle">' +
                  '<input type="checkbox" name="isDefault"' + (draft.isDefault ? ' checked' : '') + ' />' +
                  '<span>设为默认场景配置档</span>' +
                '</label>' +
                '<div style="display:flex;justify-content:flex-end;gap:10px;padding-top:6px">' +
                  '<button type="button" class="wb-btn wb-btn-ghost" data-pf-cancel>取消</button>' +
                  '<button type="submit" class="wb-btn wb-btn-primary">' + (isEdit ? '保存修改' : '创建并配置绑定') + '</button>' +
                '</div>' +
              '</form>';

            var form = bodyEl.querySelector('#ac-prof-form');
            bodyEl.querySelector('[data-pf-cancel]').addEventListener('click', close);

            form.addEventListener('change', function (ev) {
              if (ev.target && ev.target.name === 'clients') {
                var lbl = ev.target.closest('label');
                if (lbl) lbl.classList.toggle('is-active', ev.target.checked);
              }
            });

            form.addEventListener('submit', function (ev) {
              ev.preventDefault();
              var nameVal = form.querySelector('#ac-pf-name').value.trim();
              if (!nameVal) {
                ctx.ui.toast('请输入配置档名称', 'warning');
                return;
              }
              var descVal = form.querySelector('#ac-pf-desc').value.trim();
              var isDef = Boolean(form.querySelector('input[name="isDefault"]').checked);
              var clients = [];
              form.querySelectorAll('input[name="clients"]:checked').forEach(function (el) {
                clients.push(el.value);
              });
              if (clients.length === 0) clients = ['claude', 'cursor', 'antigravity', 't3-code', 'codex'];

              var saved;
              withInternalMutation(function () {
                if (isEdit) {
                  saved = ctx.store.updateAgentProfile(existing.id, {
                    name: nameVal,
                    description: descVal,
                    isDefault: isDef,
                    clients: clients
                  });
                } else {
                  saved = ctx.store.addAgentProfile({
                    name: nameVal,
                    description: descVal,
                    isDefault: isDef,
                    clients: clients,
                    mcpIds: [],
                    ruleIds: [],
                    skillSlugs: []
                  });
                }
              });

              if (saved) {
                uiState.activeProfileId = saved.id;
              }
              uiState.activeTab = 'profiles';
              ctx.ui.toast(isEdit ? ('已更新配置档「' + nameVal + '」') : ('已创建配置档「' + nameVal + '」'), 'success');
              close();
              renderAll();
            });
          }
        });
      }

      /* ---------------- Container Event Delegation ---------------- */

      function onContainerInput(ev) {
        var el = ev.target;
        if (!el) return;
        if (el.id === 'ac-rule-search') {
          uiState.search = el.value;
          refreshRulesListOnly();
        }
      }

      function onContainerChange(ev) {
        var el = ev.target;
        if (!el) return;

        if (el.id === 'ac-rule-scope') {
          uiState.scopeFilter = el.value;
          refreshRulesListOnly();
          return;
        }

        if (el.id === 'ac-mask-tokens-cb') {
          uiState.maskTokens = Boolean(el.checked);
          refreshProfileDerivedSlots();
          return;
        }

        if (el.id === 'ac-companion-include-mcp') {
          uiState.companionIncludeMcpJson = Boolean(el.checked);
          refreshProfileDerivedSlots();
          return;
        }

        if (el.matches('[data-bind-kind]')) {
          var kind = el.getAttribute('data-bind-kind');
          var val = el.getAttribute('data-bind-val');
          var state = getState();
          var activeProfile = resolveActiveProfile(state);
          if (!activeProfile) return;

          var row = el.closest('.ac-check-row');
          if (row) row.classList.toggle('is-checked', el.checked);

          var field = kind === 'mcp' ? 'mcpIds' : (kind === 'rule' ? 'ruleIds' : 'skillSlugs');
          var nextArr = (activeProfile[field] || []).slice();
          var idx = nextArr.indexOf(val);
          if (el.checked && idx === -1) nextArr.push(val);
          else if (!el.checked && idx !== -1) nextArr.splice(idx, 1);

          var patch = {};
          patch[field] = nextArr;
          withInternalMutation(function () {
            ctx.store.updateAgentProfile(activeProfile.id, patch);
          });
          refreshProfileDerivedSlots();
        }
      }

      function onContainerClick(ev) {
        var t = ev.target;
        if (!t || !container.contains(t)) return;

        // Sub-tab switching
        var tabBtn = t.closest('[data-ac-tab]');
        if (tabBtn) {
          uiState.activeTab = tabBtn.getAttribute('data-ac-tab');
          renderAll();
          return;
        }

        // Quick preset rule creator from empty state
        var presetBtn = t.closest('[data-quick-preset]');
        if (presetBtn) {
          var presetKey = presetBtn.getAttribute('data-quick-preset');
          var preset = RULE_PRESETS[presetKey];
          if (preset) {
            withInternalMutation(function () {
              ctx.store.addAgentRule(preset);
            });
            ctx.ui.toast('已生成规则文件「' + preset.targetFile + '」', 'success');
            renderAll();
          }
          return;
        }

        // Rule card actions
        var ruleActBtn = t.closest('[data-rule-act]');
        if (ruleActBtn) {
          var rAct = ruleActBtn.getAttribute('data-rule-act');
          var rId = ruleActBtn.getAttribute('data-rule-id');
          var rule = (getState().agentRules || []).find(function (r) { return r.id === rId; });
          if (!rule) return;

          if (rAct === 'edit') {
            openRuleDrawer(rule.id);
          } else if (rAct === 'push') {
            openPushRuleModal(rule);
          } else if (rAct === 'local') {
            writeRuleToLocalDirectory(rule);
          } else if (rAct === 'cmd') {
            openRuleInstallCmdModal(rule);
          } else if (rAct === 'delete') {
            ctx.ui.confirm({
              title: '删除 Agent 规则？',
              message: '确认删除规则「' + (rule.name || rule.targetFile) + '」吗？（不会删除已同步到远端或本机磁盘的物理文件）',
              confirmText: '确认删除',
              danger: true
            }).then(function (ok) {
              if (!ok || isUnmounted) return;
              withInternalMutation(function () {
                ctx.store.deleteAgentRule(rule.id);
                // Clean dangling references from profiles
                (getState().agentProfiles || []).forEach(function (pr) {
                  if (Array.isArray(pr.ruleIds) && pr.ruleIds.indexOf(rule.id) !== -1) {
                    ctx.store.updateAgentProfile(pr.id, {
                      ruleIds: pr.ruleIds.filter(function (id) { return id !== rule.id; })
                    });
                  }
                });
              });
              ctx.ui.toast('已删除规则「' + (rule.name || rule.targetFile) + '」', 'info');
              renderAll();
            });
          }
          return;
        }

        // Profile actions (set-default, edit, delete) — check BEFORE profile selection!
        var profActBtn = t.closest('[data-prof-act]');
        if (profActBtn) {
          ev.stopPropagation();
          var pAct = profActBtn.getAttribute('data-prof-act');
          var pId = profActBtn.getAttribute('data-prof-id');
          var prof = (getState().agentProfiles || []).find(function (p) { return p.id === pId; });
          if (!prof) return;

          if (pAct === 'set-default') {
            withInternalMutation(function () {
              ctx.store.updateAgentProfile(prof.id, { isDefault: true });
            });
            ctx.ui.toast('已将「' + prof.name + '」设为默认场景配置档', 'success');
            renderAll();
          } else if (pAct === 'edit') {
            openProfileModal(prof.id);
          } else if (pAct === 'delete') {
            ctx.ui.confirm({
              title: '删除场景配置档？',
              message: '确认删除配置档「' + prof.name + '」吗？（不会删除其绑定的 MCP、Rules 或 Skills 资源本体）',
              confirmText: '确认删除',
              danger: true
            }).then(function (ok) {
              if (!ok || isUnmounted) return;
              withInternalMutation(function () {
                ctx.store.deleteAgentProfile(prof.id);
              });
              if (uiState.activeProfileId === prof.id) {
                uiState.activeProfileId = null;
              }
              ctx.ui.toast('已删除场景配置档「' + prof.name + '」', 'info');
              renderAll();
            });
          }
          return;
        }

        // Profile sidebar selection
        var selProf = t.closest('[data-select-profile]');
        if (selProf) {
          var nextPid = selProf.getAttribute('data-select-profile');
          if (nextPid && nextPid !== uiState.activeProfileId) {
            uiState.activeProfileId = nextPid;
            renderAll();
          }
          return;
        }

        // Client switcher pills
        var clientBtn = t.closest('[data-select-client]');
        if (clientBtn) {
          uiState.activeClient = clientBtn.getAttribute('data-select-client');
          refreshProfileDerivedSlots();
          return;
        }

        // Companion script shell switcher
        var compShellBtn = t.closest('[data-comp-shell]');
        if (compShellBtn) {
          uiState.companionShell = compShellBtn.getAttribute('data-comp-shell');
          refreshProfileDerivedSlots();
          return;
        }

        // Generic actions
        var actBtn = t.closest('[data-action]');
        if (!actBtn) return;
        var action = actBtn.getAttribute('data-action');
        var curState = getState();
        var activeProfile = resolveActiveProfile(curState);

        if (action === 'new-rule') {
          openRuleDrawer(null);
        } else if (action === 'new-profile') {
          openProfileModal(null);
        } else if (action === 'clear-rule-filters') {
          uiState.search = '';
          uiState.scopeFilter = 'all';
          renderAll();
        } else if (action === 'goto-mcp-hub') {
          ctx.navigate('mcp-hub');
        } else if (action === 'goto-skills') {
          ctx.navigate('skills');
        } else if (action === 'quick-create-profile') {
          var runningMcpIds = (curState.mcps || [])
            .filter(function (m) { return m.status === 'running'; })
            .map(function (m) { return m.id; });
          var allRuleIds = (curState.agentRules || []).map(function (r) { return r.id; });
          var allSkillSlugs = (curState.skills || []).map(function (s) { return s.slug; });
          var created;
          withInternalMutation(function () {
            created = ctx.store.addAgentProfile({
              name: '全栈开发档 (Fullstack Dev)',
              description: '自动聚合当前所有运行中的 MCP 服务、Agent 规则与云端 Skills，适合日常编码协作。',
              isDefault: true,
              mcpIds: runningMcpIds,
              ruleIds: allRuleIds,
              skillSlugs: allSkillSlugs,
              clients: ['claude', 'cursor', 'antigravity', 't3-code', 'codex']
            });
          });
          if (created) uiState.activeProfileId = created.id;
          ctx.ui.toast('已生成「全栈开发档」并自动绑定现有资源', 'success');
          renderAll();
        } else if (action === 'select-running-mcps' && activeProfile) {
          var runIds = (curState.mcps || [])
            .filter(function (m) { return m.status === 'running'; })
            .map(function (m) { return m.id; });
          withInternalMutation(function () {
            ctx.store.updateAgentProfile(activeProfile.id, { mcpIds: runIds });
          });
          ctx.ui.toast('已选中全部 ' + runIds.length + ' 个运行中 MCP', 'info', 2000);
          renderAll();
        } else if (action === 'copy-mcp-json' && activeProfile) {
          var aggCopy = buildAggregatedMcpJson(activeProfile, curState, uiState.activeClient, { maskTokens: false });
          ctx.ui.copyText(aggCopy.json, aggCopy.clientDef.label + ' 聚合 mcp.json 已复制');
        } else if (action === 'download-mcp-json' && activeProfile) {
          var aggDl = buildAggregatedMcpJson(activeProfile, curState, uiState.activeClient, { maskTokens: false });
          downloadTextFile(aggDl.clientDef.defaultFile || 'mcp.json', aggDl.json + '\n', 'application/json;charset=utf-8');
          ctx.ui.toast('已下载 ' + (aggDl.clientDef.defaultFile || 'mcp.json'), 'success');
        } else if (action === 'push-mcp-json' && activeProfile) {
          var aggPush = buildAggregatedMcpJson(activeProfile, curState, uiState.activeClient, { maskTokens: false });
          openPushConfigModal({
            modalTitle: '推送聚合 mcp.json 至远端服务器',
            modalSubtitle: activeProfile.name + ' · ' + aggPush.clientDef.label + ' (' + aggPush.count + ' 个 MCP)',
            defaultDirs: [aggPush.clientDef.defaultDir],
            defaultFileName: aggPush.clientDef.defaultFile,
            content: aggPush.json + '\n'
          });
        } else if (action === 'copy-companion-script' && activeProfile) {
          var scriptCopy = generateProfileSyncScript(
            activeProfile,
            curState,
            uiState.activeClient,
            uiState.companionShell,
            uiState.companionIncludeMcpJson
          );
          ctx.ui.copyText(scriptCopy, '配置档一键同步脚本已复制');
        } else if (action === 'download-companion-script' && activeProfile) {
          var scriptDl = generateProfileSyncScript(
            activeProfile,
            curState,
            uiState.activeClient,
            uiState.companionShell,
            uiState.companionIncludeMcpJson
          );
          var ext = uiState.companionShell === 'powershell' ? '.ps1' : '.sh';
          downloadTextFile('sync-profile-' + sanitizeSlug(activeProfile.name) + ext, scriptDl + '\n');
          ctx.ui.toast('已下载配置档同步脚本', 'success');
        }
      }

      function onContainerKeydown(ev) {
        if ((ev.key === 'Enter' || ev.key === ' ') && ev.target && ev.target.matches('[data-select-profile]')) {
          ev.preventDefault();
          var pid = ev.target.getAttribute('data-select-profile');
          if (pid && pid !== uiState.activeProfileId) {
            uiState.activeProfileId = pid;
            renderAll();
          }
        }
      }

      container.addEventListener('input', onContainerInput);
      container.addEventListener('change', onContainerChange);
      container.addEventListener('click', onContainerClick);
      container.addEventListener('keydown', onContainerKeydown);

      var pageApi = {
        openRuleDrawer: openRuleDrawer,
        openProfileModal: openProfileModal,
        refreshFromExternal: function () {
          if (isUnmounted || internalMutation) return;
          var activeEl = document.activeElement;
          if (activeEl && container.contains(activeEl) && /^(INPUT|TEXTAREA|SELECT)$/.test(activeEl.tagName)) {
            // Preserve focus on active form control; only update non-focused metrics & tab counts
            var st = getState();
            var mSlot = container.querySelector('#ac-metrics-slot');
            if (mSlot) mSlot.innerHTML = renderMetricStripHtml(st);
            var rCnt = container.querySelector('#ac-tab-count-rules');
            if (rCnt) rCnt.textContent = String((st.agentRules || []).length);
            var pCnt = container.querySelector('#ac-tab-count-profiles');
            if (pCnt) pCnt.textContent = String((st.agentProfiles || []).length);
            return;
          }
          renderAll();
        }
      };
      activeApi = pageApi;

      renderAll();

      return function cleanup() {
        isUnmounted = true;
        container.removeEventListener('input', onContainerInput);
        container.removeEventListener('change', onContainerChange);
        container.removeEventListener('click', onContainerClick);
        container.removeEventListener('keydown', onContainerKeydown);
        if (activeApi === pageApi) {
          activeApi = null;
        }
      };
    },

    onStateChange: function () {
      if (activeApi && typeof activeApi.refreshFromExternal === 'function') {
        activeApi.refreshFromExternal();
      }
    }
  });
})(window);
