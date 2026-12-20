/**
 * MCP Relay — Cross-Machine Skill Sync Hub (`pages/skills.js`)
 * Classic zero-build IIFE subpage self-registering via window.MCPRelay.registerPage().
 *
 * Capabilities:
 *  - Cloud-synced Skill Library (SKILL.md + scripts/references/templates full file tree + SHA-256 hash)
 *  - Multi-machine Sync Matrix comparing Cloud Library vs Local Disk (File System Access API) & Remote Agents
 *  - Direct push/pull with remote mcp-relay-agent nodes across multiple Agent target dirs
 *    (~/.claude/skills, ~/.codex/skills, ~/.agents/skills, ~/.cursor/skills, ~/.gemini/antigravity/skills)
 *  - Cross-platform self-contained Bash (Linux/macOS) & PowerShell (Windows) sync script generator
 *  - Drag & drop folder/file importer + multi-file inline editor slide-over drawer
 */
(function () {
  'use strict';

  if (!window.MCPRelay || typeof window.MCPRelay.registerPage !== 'function') {
    return;
  }

  var STYLE_ID = 'page-skills-styles';
  var IGNORE_SEGMENTS = {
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
  var MAX_SKILL_FILE_BYTES = 512 * 1024; // 512 KB per text/script file
  var LAZY_SCRIPT_PREVIEW_BYTES = 256 * 1024; // 256 KB threshold for lazy Base64 sync script preview
  var BINARY_SKILL_EXT_RE = /\.(png|jpe?g|gif|webp|ico|bmp|tiff?|mp4|webm|mov|mp3|wav|ogg|pdf|zip|tar|gz|tgz|7z|rar|exe|dll|so|dylib|node|wasm|pyc|pyo|whl|jar|bin|pack|idx|sqlite3?|db|woff2?|ttf|eot)$/i;

  function isSafeRelativeSkillPath(relPath) {
    var norm = String(relPath || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!norm) return false;
    var segs = norm.split('/');
    for (var i = 0; i < segs.length; i++) {
      var seg = segs[i];
      if (!seg || seg === '.' || seg === '..') return false;
    }
    return true;
  }

  function shouldSkipSkillPath(relPath) {
    var norm = String(relPath || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!norm) return true;
    var segs = norm.split('/');
    for (var i = 0; i < segs.length; i++) {
      var seg = segs[i];
      if (!seg || seg === '.' || seg === '..') return true;
      if (IGNORE_SEGMENTS[seg]) return true;
    }
    var fileName = segs[segs.length - 1] || '';
    if (BINARY_SKILL_EXT_RE.test(fileName)) return true;
    return false;
  }

  var PRESET_AGENT_DIRS = [
    { path: '~/.claude/skills', label: 'Claude Code' },
    { path: '~/.codex/skills', label: 'Codex' },
    { path: '~/.agents/skills', label: '通用 .agents' },
    { path: '~/.cursor/skills', label: 'Cursor' },
    { path: '~/.gemini/antigravity/skills', label: 'Antigravity' }
  ];

  var SAMPLE_SKILL_TEMPLATE = {
    slug: 'code-review-pro',
    name: 'code-review-pro',
    version: '1.4.2',
    description: '自动化 PR 代码审查、安全漏洞扫描与架构异味检查规范，支持 TypeScript、Go 与 Python。',
    tags: ['review', 'security'],
    files: [
      {
        path: 'SKILL.md',
        encoding: 'utf8',
        content: [
          '---',
          'name: code-review-pro',
          'version: 1.4.2',
          'description: 自动化 PR 代码审查、安全漏洞扫描与架构异味检查规范',
          'tags: [review, security]',
          '---',
          '',
          '# Code Review Pro',
          '',
          '## 审查优先级',
          '1. 优先排查权限绕过、命令/SQL 注入、路径穿越与密钥硬编码。',
          '2. 核查空值边界、并发竞态、未关闭句柄与错误处理吞异常。',
          '3. 输出精确到文件与行号的最小改动建议，避免风格噪音。'
        ].join('\n')
      },
      {
        path: 'scripts/check-secrets.sh',
        encoding: 'utf8',
        content: '#!/usr/bin/env bash\nset -euo pipefail\ngit diff --cached | grep -E "PRIVATE KEY|ghp_|AKIA" && exit 1 || echo "No secrets detected"\n'
      },
      {
        path: 'references/checklist.md',
        encoding: 'utf8',
        content: '# Security Review Checklist\n- Input validation & path normalization\n- Constant-time secret comparison\n- Least privilege token scope\n'
      }
    ]
  };

  /* ---------------- Shared Helpers ---------------- */

  function esc(str) {
    if (window.MCPRelay && window.MCPRelay.ui && typeof window.MCPRelay.ui.escapeHtml === 'function') {
      return window.MCPRelay.ui.escapeHtml(str);
    }
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeSlug(raw) {
    return String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 62) || 'my-skill';
  }

  function formatBytes(n) {
    var v = Number(n) || 0;
    if (v < 1024) return v + ' B';
    if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' KB';
    return (v / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function parseFrontmatter(mdText) {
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
        return t && !t.startsWith('#') && !t.startsWith('```');
      });
      if (firstPara) meta.description = firstPara.trim().slice(0, 140);
    }
    return meta;
  }

  function getSkillFileBytes(f) {
    if (!f || typeof f !== 'object') return 0;
    return Number(f.bytes) || (f.content ? String(f.content).length : 0);
  }

  function getSkillFileCount(sk) {
    if (!sk || typeof sk !== 'object') return 0;
    var arrLen = Array.isArray(sk.files) ? sk.files.length : 0;
    return Number(sk.fileCount) || arrLen;
  }

  function hasOffloadedSkillFiles(sk) {
    if (!sk || typeof sk !== 'object') return false;
    if (sk.filesOffloaded === true) return true;
    var files = Array.isArray(sk.files) ? sk.files : [];
    if (Number(sk.fileCount) > files.length) return true;
    return files.some(function (f) { return Boolean(f && f.offloaded); });
  }

  function summarizeSkillFiles(files, fallbackCount) {
    var list = Array.isArray(files) ? files : [];
    var totalCount = Number(fallbackCount) || list.length;
    if (list.length === 0) {
      return totalCount + ' 个文件';
    }
    var hasMd = false;
    var scripts = 0;
    var refs = 0;
    var others = 0;
    list.forEach(function (f) {
      var p = String((f && f.path) || '').toLowerCase();
      if (p === 'skill.md') hasMd = true;
      else if (p.indexOf('script') !== -1 || /\.(sh|py|js|mjs|ps1|ts)$/.test(p)) scripts++;
      else if (p.indexOf('ref') !== -1 || p.endsWith('.md')) refs++;
      else others++;
    });
    if (totalCount > list.length) {
      others += (totalCount - list.length);
    }
    var parts = [];
    if (hasMd) parts.push('SKILL.md');
    if (scripts > 0) parts.push(scripts + ' 个脚本');
    if (refs > 0) parts.push(refs + ' 份参考');
    if (others > 0) parts.push(others + ' 个附件');
    return parts.length > 0 ? parts.join(' · ') : (totalCount + ' 个文件');
  }

  function utf8ToBase64(str) {
    try {
      var bytes = new TextEncoder().encode(String(str || ''));
      var bin = '';
      for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return window.btoa(bin);
    } catch (_) {
      return window.btoa(unescape(encodeURIComponent(String(str || ''))));
    }
  }

  function psSingleQuote(val) {
    return "'" + String(val == null ? '' : val).replace(/'/g, "''") + "'";
  }

  function bashSingleQuote(val) {
    return "'" + String(val == null ? '' : val).replace(/'/g, "'\\''") + "'";
  }

  function formatPsTargetDir(dirPath) {
    var norm = String(dirPath || '').trim().replace(/\//g, '\\');
    if (norm === '~') return '$HOME';
    if (norm.indexOf('~\\') === 0) {
      return '(Join-Path $HOME ' + psSingleQuote(norm.slice(2)) + ')';
    }
    return psSingleQuote(norm);
  }

  function formatBashTargetDir(dirPath) {
    var norm = String(dirPath || '').trim();
    if (norm === '~') return '"$HOME"';
    if (norm.indexOf('~/') === 0) {
      return '"$HOME"/' + bashSingleQuote(norm.slice(2));
    }
    return bashSingleQuote(norm);
  }

  function computeSkillsPayloadBytes(skills) {
    var total = 0;
    (Array.isArray(skills) ? listOrEmpty(skills) : []).forEach(function (sk) {
      if (!sk) return;
      if (typeof sk.totalBytes === 'number' && sk.totalBytes > 0) {
        total += sk.totalBytes;
      } else if (Array.isArray(sk.files)) {
        sk.files.forEach(function (f) {
          total += getSkillFileBytes(f);
        });
      }
    });
    return total;
  }

  function listOrEmpty(arr) {
    return Array.isArray(arr) ? arr : [];
  }

  function generateSyncScriptSummaryPreview(skills, targetDirs, shellType, totalBytes) {
    var list = listOrEmpty(skills);
    var dirs = Array.isArray(targetDirs) && targetDirs.length > 0 ? targetDirs : ['~/.claude/skills'];
    var fileCount = list.reduce(function (acc, sk) {
      return acc + getSkillFileCount(sk);
    }, 0);
    var lines = [
      shellType === 'powershell'
        ? '# 智枢台 — 跨机器技能同步脚本预览 (Windows PowerShell)'
        : '#!/usr/bin/env bash\n# 智枢台 — 跨机器技能同步脚本预览 (Linux / macOS)',
      '# [轻量摘要预览] 待同步总大小 ' + formatBytes(totalBytes) + '，共 ' + list.length + ' 个技能 / ' + fileCount + ' 个文件。',
      '# 为避免大体积或按需卸载文件阻塞页面渲染，此处仅展示脚本摘要；点击右上角「复制脚本」即可按需加载完整文件并生成可执行脚本。',
      '#',
      '# 目标目录 (' + dirs.length + '):'
    ];
    dirs.forEach(function (d) {
      lines.push('#   - ' + String(d || ''));
    });
    lines.push('#');
    lines.push('# 技能清单 (' + list.length + '):');
    list.slice(0, 30).forEach(function (sk) {
      var skBytes = typeof sk.totalBytes === 'number' && sk.totalBytes > 0
        ? sk.totalBytes
        : computeSkillsPayloadBytes([sk]);
      lines.push('#   - ' + sanitizeSlug(sk.slug) + ' (v' + String(sk.version || '1.0.0') + ', ' + getSkillFileCount(sk) + ' 个文件, ' + formatBytes(skBytes) + ')');
    });
    if (list.length > 30) {
      lines.push('#   ... 以及其余 ' + (list.length - 30) + ' 个技能');
    }
    return lines.join('\n');
  }

  function triggerJsonFileDownload(filename, jsonStr) {
    var blob = new Blob([String(jsonStr || '')], { type: 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(function () {
      try { URL.revokeObjectURL(url); } catch (_) {}
    }, 1000);
  }

  function formatLocalClientName(target) {
    var t = target || {};
    var c = String(t.client || '').toLowerCase();
    if (c === 'claude' || c === 'claude-code') return 'Claude Code';
    if (c === 'codex') return 'Codex';
    if (c === 'antigravity' || c === 'gemini') return 'Antigravity';
    if (c === 'cursor') return 'Cursor';
    if (c === 'agents' || c === '.agents') return '通用 .agents';
    var raw = String(t.clientName || t.label || t.client || '客户端');
    if (/universal\s*\.agents/i.test(raw)) return '通用 .agents';
    if (/openai\s+codex/i.test(raw)) return 'Codex';
    if (/antigravity/i.test(raw)) return 'Antigravity';
    return raw;
  }

  function formatLocalClientGroupTitle(target) {
    var t = target || {};
    if (t.env === 'wsl') {
      return 'WSL · ' + String(t.distro || 'Linux');
    }
    if (t.env === 'windows' || t.env === 'win32') {
      return 'Windows 本机';
    }
    return '本机宿主环境';
  }

  function generateSyncScript(skills, targetDirs, shellType) {
    var list = Array.isArray(skills) ? skills : [];
    var dirs = Array.isArray(targetDirs) && targetDirs.length > 0 ? targetDirs : ['~/.claude/skills'];
    if (list.length === 0) {
      return '# 当前未选择任何 Skill';
    }

    if (shellType === 'powershell') {
      var psLines = [
        '# AgentNexus (智枢台) — Cross-Machine Skill Sync Script (Windows PowerShell)',
        '# Skills: ' + list.map(function (s) { return sanitizeSlug(s.slug); }).join(', '),
        "$ErrorActionPreference = 'Stop'",
        '$TargetDirs = @(' + dirs.map(formatPsTargetDir).join(', ') + ')',
        'function Write-SkillFile([string]$BaseDir, [string]$RelPath, [string]$B64) {',
        '  $CleanRel = ($RelPath -replace "/", "\\").TrimStart("\\")',
        '  if ($CleanRel -match "(^|\\\\)\\.\\.(\\\\|$)") { throw "Unsafe relative path: $RelPath" }',
        '  $Dest = Join-Path $BaseDir $CleanRel',
        '  $Parent = Split-Path -Parent $Dest',
        '  if (!(Test-Path $Parent)) { New-Item -ItemType Directory -Force -Path $Parent | Out-Null }',
        '  [System.IO.File]::WriteAllBytes($Dest, [System.Convert]::FromBase64String($B64))',
        '}',
        'foreach ($Dir in $TargetDirs) {',
        '  if (!(Test-Path $Dir)) { New-Item -ItemType Directory -Force -Path $Dir | Out-Null }'
      ];
      list.forEach(function (sk) {
        var safeSlug = sanitizeSlug(sk.slug);
        psLines.push('  Write-Host ("Syncing skill: " + ' + psSingleQuote(safeSlug) + ' + " -> " + $Dir)');
        (sk.files || []).forEach(function (f) {
          var cleanRel = String((f && f.path) || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
          if (!isSafeRelativeSkillPath(cleanRel)) return;
          var b64 = f.encoding === 'base64' ? String(f.content || '') : utf8ToBase64(f.content);
          psLines.push('  Write-SkillFile (Join-Path $Dir ' + psSingleQuote(safeSlug) + ') ' + psSingleQuote(cleanRel) + ' ' + psSingleQuote(b64));
        });
      });
      psLines.push('}');
      psLines.push('Write-Host "Done! Synced ' + list.length + ' skill(s) to $($TargetDirs.Count) directory(ies)." -ForegroundColor Green');
      return psLines.join('\n');
    }

    // Default: Linux / macOS Bash
    var shLines = [
      '#!/usr/bin/env bash',
      '# AgentNexus (智枢台) — Cross-Machine Skill Sync Script (Linux / macOS)',
      '# Skills: ' + list.map(function (s) { return sanitizeSlug(s.slug); }).join(', '),
      'set -euo pipefail',
      'TARGET_DIRS=(' + dirs.map(formatBashTargetDir).join(' ') + ')',
      'write_skill_file() {',
      '  local dest="$1" b64="$2"',
      '  mkdir -p "$(dirname "$dest")"',
      '  printf "%s" "$b64" | base64 -d > "$dest" 2>/dev/null || printf "%s" "$b64" | base64 -D > "$dest"',
      '}',
      'for DIR in "${TARGET_DIRS[@]}"; do',
      '  mkdir -p "$DIR"'
    ];
    list.forEach(function (sk) {
      var safeSlug = sanitizeSlug(sk.slug);
      shLines.push('  printf "Syncing skill: %s -> %s\\n" ' + bashSingleQuote(safeSlug) + ' "$DIR"');
      (sk.files || []).forEach(function (f) {
        var cleanRel = String((f && f.path) || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
        if (!isSafeRelativeSkillPath(cleanRel)) return;
        var b64 = f.encoding === 'base64' ? String(f.content || '') : utf8ToBase64(f.content);
        shLines.push('  write_skill_file "$DIR"/' + bashSingleQuote(safeSlug + '/' + cleanRel) + ' ' + bashSingleQuote(b64));
      });
    });
    shLines.push('done');
    shLines.push('echo "Done! Synced ' + list.length + ' skill(s) to ${#TARGET_DIRS[@]} directory(ies)."');
    return shLines.join('\n');
  }

  /* ---------------- Scoped Stitch v2 Airy Styles ---------------- */

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.sk-page { display: flex; flex-direction: column; gap: 24px; }',
      '.sk-workspace-bar { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }',
      '.sk-seg-tabs { display: inline-flex; align-items: center; gap: 4px; padding: 4px; border-radius: 9px; background: var(--bg-card); border: 1px solid var(--border-default); }',
      '.sk-seg-tab { height: 32px; padding: 0 14px; border-radius: 6px; font-size: 13px; font-weight: 500; color: var(--text-secondary); transition: background 140ms ease, color 140ms ease; }',
      '.sk-seg-tab:hover { color: var(--text-primary); }',
      '.sk-seg-tab.is-active { background: var(--bg-elevated); color: var(--text-primary); }',
      '.sk-cloud-summary { display: inline-flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--text-secondary); cursor: pointer; }',
      '.sk-cloud-summary:hover { color: var(--text-primary); }',

      /* Borderless 4-metric strip (Stitch v2) */
      '.sk-metric-strip { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); padding: 6px 0 18px; border-bottom: 1px solid var(--border-subtle); }',
      '@media (max-width: 860px) { .sk-metric-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 16px; } }',
      '.sk-metric-item { padding: 4px 20px; border-left: 1px solid var(--border-subtle); }',
      '.sk-metric-item:first-child { padding-left: 0; border-left: none; }',
      '.sk-metric-label { font-size: 12px; color: var(--text-muted); margin-bottom: 8px; }',
      '.sk-metric-val { font-family: var(--font-display); font-size: 26px; font-weight: 600; color: var(--text-primary); font-variant-numeric: tabular-nums; line-height: 1.15; }',
      '.sk-metric-val.is-accent { color: var(--accent); }',

      /* Filter Toolbar */
      '.sk-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.sk-toolbar-left { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 240px; flex-wrap: wrap; }',
      '.sk-toolbar-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.sk-search-wrap { position: relative; flex: 1; min-width: 200px; max-width: 340px; }',
      '.sk-search-wrap .material-symbols-outlined { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); font-size: 16px; color: var(--text-muted); pointer-events: none; }',
      '.sk-search-wrap .wb-input { width: 100%; height: 36px; padding-left: 34px; }',
      '.sk-toolbar .wb-select { width: auto; height: 36px; min-width: 128px; flex-shrink: 0; }',

      /* Airy 3-Column Skill Cards (Stitch v2) */
      '.sk-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; }',
      '@media (max-width: 1120px) { .sk-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }',
      '@media (max-width: 720px) { .sk-grid { grid-template-columns: 1fr; } }',
      '.sk-card { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 24px; display: flex; flex-direction: column; gap: 16px; transition: border-color 150ms ease, transform 150ms ease; cursor: pointer; }',
      '.sk-card:hover { border-color: var(--border-strong); }',
      'html[data-theme="light"] .sk-card { box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }',
      '.sk-card-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }',
      '.sk-card-title-wrap { display: flex; align-items: center; gap: 9px; min-width: 0; }',
      '.sk-card-title { font-family: var(--font-display); font-size: 15px; font-weight: 600; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.sk-ver-pill { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); padding: 2px 7px; border-radius: 5px; background: var(--bg-inset); border: 1px solid var(--border-subtle); flex-shrink: 0; }',
      '.sk-card-desc { font-size: 12.5px; color: var(--text-secondary); line-height: 1.6; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; min-height: 40px; }',
      '.sk-file-box { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; border-radius: 8px; background: var(--bg-inset); border: 1px solid var(--border-subtle); font-family: var(--font-mono); font-size: 11.5px; color: var(--text-secondary); }',
      '.sk-hash { color: var(--text-muted); flex-shrink: 0; }',
      '.sk-card-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding-top: 4px; }',
      '.sk-machines { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }',
      '.sk-machine-tag { display: inline-flex; align-items: center; gap: 5px; font-family: var(--font-mono); font-size: 11px; color: var(--text-secondary); }',
      '.sk-card-actions { display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0; }',
      '.sk-icon-btn { width: 28px; height: 28px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; color: var(--text-muted); transition: background 120ms ease, color 120ms ease; }',
      '.sk-icon-btn:hover { background: var(--bg-elevated); color: var(--text-primary); }',
      '.sk-icon-btn.is-danger:hover { background: var(--rose-soft); color: var(--rose); }',

      /* Pane Visibility */
      '.sk-pane { display: flex; flex-direction: column; gap: 22px; }',
      '.sk-pane.is-hidden { display: none !important; }',

      /* Matrix & Targets */
      '.sk-panel { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 24px 28px; display: flex; flex-direction: column; gap: 20px; }',
      'html[data-theme="light"] .sk-panel { box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }',
      '.sk-panel-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; flex-wrap: wrap; }',
      '.sk-panel-title { font-family: var(--font-display); font-size: 15px; font-weight: 600; color: var(--text-primary); }',
      '.sk-panel-sub { font-size: 12.5px; color: var(--text-secondary); margin-top: 4px; }',
      '.sk-dir-chips { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.sk-dir-chip { display: inline-flex; align-items: center; gap: 7px; height: 32px; padding: 0 12px; border-radius: 7px; font-family: var(--font-mono); font-size: 12px; color: var(--text-secondary); background: var(--bg-inset); border: 1px solid var(--border-default); transition: all 140ms ease; }',
      '.sk-dir-chip:hover { border-color: var(--border-strong); color: var(--text-primary); }',
      '.sk-dir-chip.is-active { color: var(--accent); border-color: var(--accent-border); background: var(--accent-soft); }',
      '.sk-dir-custom-row { display: flex; align-items: center; gap: 8px; max-width: 440px; }',
      '.sk-dir-custom-row .wb-input { flex: 1; height: 36px; }',
      '.sk-local-bar { display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; padding: 14px 16px; border-radius: 10px; background: var(--bg-inset); border: 1px solid var(--border-subtle); }',
      '.sk-table-wrap { overflow-x: auto; border: 1px solid var(--border-subtle); border-radius: 10px; }',
      '.sk-matrix-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }',
      '.sk-matrix-table th, .sk-matrix-table td { padding: 12px 14px; text-align: left; border-bottom: 1px solid var(--border-subtle); vertical-align: middle; }',
      '.sk-matrix-table th { font-weight: 500; font-size: 11.5px; color: var(--text-muted); background: var(--bg-inset); white-space: nowrap; }',
      '.sk-matrix-table tbody tr:last-child td { border-bottom: none; }',
      '.sk-cell-status { display: inline-flex; align-items: center; gap: 6px; padding: 4px 9px; border-radius: 6px; font-size: 11.5px; font-family: var(--font-mono); border: 1px solid transparent; transition: all 130ms ease; }',
      '.sk-cell-status.is-synced { color: var(--emerald); background: var(--emerald-soft); border-color: var(--emerald-border); }',
      '.sk-cell-status.is-outdated { color: var(--amber); background: var(--amber-soft); border-color: var(--amber-border); }',
      '.sk-cell-status.is-missing { color: var(--text-muted); background: var(--bg-inset); border-color: var(--border-default); }',
      '.sk-cell-status.is-missing:hover, .sk-cell-status.is-outdated:hover { color: var(--accent); border-color: var(--accent-border); background: var(--accent-soft); }',

      /* Import & Create Split */
      '.sk-import-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: 24px; align-items: start; }',
      '@media (max-width: 980px) { .sk-import-grid { grid-template-columns: 1fr; } }',
      '.sk-dropzone { border: 1.5px dashed var(--border-strong); border-radius: 12px; padding: 34px 22px; text-align: center; background: var(--bg-inset); display: flex; flex-direction: column; align-items: center; gap: 12px; transition: border-color 150ms ease, background 150ms ease; }',
      '.sk-dropzone.is-dragover { border-color: var(--accent); background: var(--accent-soft); }',
      '.sk-form-row { display: grid; grid-template-columns: 1fr 120px; gap: 14px; }',
      '.sk-field { display: flex; flex-direction: column; gap: 7px; }',
      '.sk-field label { font-size: 12.5px; font-weight: 500; color: var(--text-secondary); }',
      '.sk-field .wb-input { height: 40px; width: 100%; }',

      /* Empty State */
      '.sk-empty { background: var(--bg-card); border: 1px solid var(--border-default); border-radius: 12px; padding: 56px 24px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 14px; }',
      '.sk-empty-icon { width: 48px; height: 48px; border-radius: 12px; background: var(--accent-soft); border: 1px solid var(--accent-border); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; }',
      '.sk-empty-title { font-family: var(--font-display); font-size: 16px; font-weight: 600; color: var(--text-primary); }',
      '.sk-empty-desc { font-size: 13px; color: var(--text-secondary); max-width: 480px; line-height: 1.6; }',
      '.sk-empty-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: center; margin-top: 6px; }',

      /* Script Output Box */
      '.sk-script-box { background: var(--bg-inset); border: 1px solid var(--border-default); border-radius: 10px; padding: 14px 16px; font-family: var(--font-mono); font-size: 11.5px; line-height: 1.6; color: var(--text-secondary); max-height: 240px; overflow: auto; white-space: pre; }',

      /* Drawer Editor */
      '.sk-drawer-tabs { display: flex; gap: 20px; border-bottom: 1px solid var(--border-default); margin-bottom: 18px; }',
      '.sk-drawer-tab { padding: 0 2px 10px; font-size: 13px; font-weight: 500; color: var(--text-secondary); border-bottom: 2px solid transparent; margin-bottom: -1px; }',
      '.sk-drawer-tab.is-active { color: var(--accent); border-bottom-color: var(--accent); }',
      '.sk-file-pills { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 12px; }',
      '.sk-file-pill { height: 28px; padding: 0 10px; border-radius: 6px; font-family: var(--font-mono); font-size: 11.5px; color: var(--text-secondary); background: var(--bg-inset); border: 1px solid var(--border-default); }',
      '.sk-file-pill.is-active { color: var(--accent); border-color: var(--accent-border); background: var(--accent-soft); }',

      /* Magpie Skill Import Wizard Modal */
      '.sk-mg-modal { display: flex; flex-direction: column; gap: 14px; }',
      '.sk-lc-modal { display: flex; flex-direction: column; gap: 14px; }',
      '.sk-lc-bridge-bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 10px 12px; border-radius: 10px; background: var(--bg-inset); border: 1px solid var(--border-subtle); }',
      '.sk-lc-bridge-bar .wb-input { flex: 1; min-width: 210px; height: 34px; font-size: 12.5px; }',
      '.sk-lc-split { display: grid; grid-template-columns: minmax(0, 1.08fr) minmax(0, 1fr); gap: 14px; align-items: start; }',
      '@media (max-width: 760px) { .sk-lc-split { grid-template-columns: 1fr; } }',
      '.sk-lc-col { background: var(--bg-inset); border: 1px solid var(--border-subtle); border-radius: 10px; padding: 12px; display: flex; flex-direction: column; gap: 10px; min-width: 0; }',
      '.sk-lc-col-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding-bottom: 8px; border-bottom: 1px solid var(--border-subtle); }',
      '.sk-lc-col-title { font-size: 12.5px; font-weight: 600; color: var(--text-primary); display: inline-flex; align-items: center; gap: 6px; }',
      '.sk-lc-scroll { display: flex; flex-direction: column; gap: 10px; max-height: 310px; overflow-y: auto; padding-right: 2px; }',
      '.sk-lc-group { display: flex; flex-direction: column; gap: 6px; }',
      '.sk-lc-group-label { font-size: 11.5px; font-weight: 600; color: var(--text-secondary); display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 2px 2px 0; }',
      '.sk-lc-item { display: flex; align-items: flex-start; gap: 9px; padding: 9px 11px; border-radius: 8px; background: var(--bg-card); border: 1px solid var(--border-default); cursor: pointer; transition: border-color 130ms ease, background 130ms ease; user-select: none; }',
      '.sk-lc-item:hover { border-color: var(--border-strong); }',
      '.sk-lc-item.is-checked { border-color: var(--accent-border); background: var(--accent-soft); }',
      '.sk-lc-item input[type="checkbox"] { margin-top: 2px; width: 15px; height: 15px; accent-color: var(--accent); flex-shrink: 0; cursor: pointer; }',
      '.sk-lc-item-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }',
      '.sk-lc-item-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }',
      '.sk-lc-item-name { font-size: 12.5px; font-weight: 600; color: var(--text-primary); display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
      '.sk-lc-item-path { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.sk-lc-res-box { padding: 11px 13px; border-radius: 10px; background: var(--emerald-soft); border: 1px solid var(--emerald-border); display: flex; flex-direction: column; gap: 8px; }',
      '.sk-lc-res-box.is-warn { background: var(--amber-soft); border-color: var(--amber-border); }',
      '.sk-lc-res-list { display: flex; flex-direction: column; gap: 5px; max-height: 140px; overflow-y: auto; }',
      '.sk-lc-res-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 6px 9px; border-radius: 7px; background: var(--bg-card); border: 1px solid var(--border-subtle); font-size: 12px; }',
      '.sk-mg-sources { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }',
      '@media (max-width: 680px) { .sk-mg-sources { grid-template-columns: 1fr; } }',
      '.sk-mg-src-btn { background: var(--bg-inset); border: 1px solid var(--border-default); border-radius: 10px; padding: 11px 13px; text-align: left; display: flex; flex-direction: column; gap: 4px; transition: border-color 140ms ease, background 140ms ease; }',
      '.sk-mg-src-btn:hover { border-color: var(--border-strong); background: var(--bg-elevated); }',
      '.sk-mg-src-btn.is-active { background: var(--accent-soft); border-color: var(--accent-border); }',
      '.sk-mg-src-title { font-size: 12.5px; font-weight: 600; color: var(--text-primary); display: flex; align-items: center; gap: 6px; }',
      '.sk-mg-src-btn.is-active .sk-mg-src-title { color: var(--accent); }',
      '.sk-mg-src-sub { font-size: 11.5px; color: var(--text-muted); line-height: 1.4; }',
      '.sk-mg-action-box { padding: 12px 14px; border-radius: 10px; background: var(--bg-inset); border: 1px solid var(--border-subtle); display: flex; flex-direction: column; gap: 8px; }',
      '.sk-mg-action-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.sk-mg-action-row .wb-input, .sk-mg-action-row .wb-select { flex: 1; min-width: 210px; height: 36px; }',
      '.sk-mg-dropzone { border: 1.5px dashed var(--border-strong); border-radius: 10px; padding: 14px 16px; background: var(--bg-inset); display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; transition: border-color 140ms ease, background 140ms ease; }',
      '.sk-mg-dropzone.is-dragover { border-color: var(--accent); background: var(--accent-soft); }',
      '.sk-mg-banner { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 10px 13px; border-radius: 9px; font-size: 12px; border: 1px solid var(--border-default); background: var(--bg-inset); color: var(--text-secondary); }',
      '.sk-mg-banner.is-warn { background: var(--amber-soft); border-color: var(--amber-border); color: var(--amber); }',
      '.sk-mg-banner.is-info { background: var(--accent-soft); border-color: var(--accent-border); color: var(--accent); }',
      '.sk-mg-filter-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }',
      '.sk-mg-search-wrap { position: relative; flex: 1; min-width: 200px; }',
      '.sk-mg-search-wrap .material-symbols-outlined { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); font-size: 15px; color: var(--text-muted); pointer-events: none; }',
      '.sk-mg-search-wrap .wb-input { width: 100%; height: 34px; padding-left: 32px; font-size: 12.5px; }',
      '.sk-mg-quick-btns { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
      '.sk-mg-list { display: flex; flex-direction: column; gap: 8px; max-height: 300px; overflow-y: auto; padding-right: 2px; }',
      '.sk-mg-row { display: flex; align-items: flex-start; gap: 11px; padding: 11px 13px; border-radius: 10px; background: var(--bg-card); border: 1px solid var(--border-default); cursor: pointer; transition: border-color 130ms ease, box-shadow 130ms ease; user-select: none; }',
      '.sk-mg-row:hover { border-color: var(--border-strong); }',
      '.sk-mg-row.is-checked { border-color: var(--accent-border); box-shadow: inset 3px 0 0 var(--accent); }',
      '.sk-mg-row input[type="checkbox"] { margin-top: 3px; width: 15px; height: 15px; accent-color: var(--accent); flex-shrink: 0; cursor: pointer; }',
      '.sk-mg-row-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }',
      '.sk-mg-row-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }',
      '.sk-mg-row-title-group { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; min-width: 0; }',
      '.sk-mg-row-name { font-family: var(--font-display); font-size: 13.5px; font-weight: 600; color: var(--text-primary); }',
      '.sk-mg-row-slug { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); padding: 1px 6px; border-radius: 4px; background: var(--bg-inset); border: 1px solid var(--border-subtle); }',
      '.sk-mg-row-meta { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); white-space: nowrap; }',
      '.sk-mg-row-desc { font-size: 12px; color: var(--text-secondary); line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }',
      '.sk-mg-row-tags { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; margin-top: 1px; }',
      '.sk-mg-tag { display: inline-flex; align-items: center; gap: 4px; padding: 1px 7px; border-radius: 999px; font-family: var(--font-mono); font-size: 10.5px; background: var(--bg-inset); border: 1px solid var(--border-subtle); color: var(--text-secondary); }',
      '.sk-mg-tag.is-agent { background: var(--violet-soft); border-color: var(--violet-border); color: var(--violet); }',
      '.sk-mg-tag.is-source { background: var(--cyan-soft); border-color: var(--cyan-border); color: var(--cyan); }',
      '.sk-mg-empty { padding: 28px 18px; border-radius: 10px; border: 1px dashed var(--border-default); background: var(--bg-inset); text-align: center; display: flex; flex-direction: column; align-items: center; gap: 8px; color: var(--text-secondary); font-size: 12.5px; }',
      '.sk-mg-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding-top: 12px; border-top: 1px solid var(--border-subtle); }',
      '@keyframes skMgSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }',
      '.sk-mg-spin { animation: skMgSpin 1s linear infinite; }'
    ].join('\n');
    document.head.appendChild(style);
  }

  /* ---------------- Local File System Access API Helpers ---------------- */

  var localDirHandle = null;
  var localDirName = '';
  var localScannedSkills = {}; // slug -> { hash, fileCount, files }

  function supportsFsAccess() {
    return typeof window.showDirectoryPicker === 'function';
  }

  async function readFsDirRecursive(dirHandle, prefix, outFiles) {
    for await (var entry of dirHandle.values()) {
      if (IGNORE_SEGMENTS[entry.name]) continue;
      var rel = prefix ? (prefix + '/' + entry.name) : entry.name;
      if (entry.kind === 'directory') {
        await readFsDirRecursive(entry, rel, outFiles);
      } else if (entry.kind === 'file') {
        if (shouldSkipSkillPath(rel)) continue;
        var file = await entry.getFile();
        if (file.size > MAX_SKILL_FILE_BYTES) continue;
        var text = await file.text();
        if (text.indexOf('\0') >= 0) continue;
        outFiles.push({ path: rel, content: text, encoding: 'utf8' });
      }
    }
  }

  async function scanLocalDirectoryHandle(handle, store) {
    var discovered = {};
    // Check if the chosen directory ITSELF is a single skill (contains SKILL.md)
    var hasDirectMd = false;
    try {
      await handle.getFileHandle('SKILL.md');
      hasDirectMd = true;
    } catch (_) {}

    if (hasDirectMd) {
      var singleFiles = [];
      await readFsDirRecursive(handle, '', singleFiles);
      var slug = sanitizeSlug(handle.name);
      var md = singleFiles.find(function (f) { return f.path.toLowerCase() === 'skill.md'; });
      var meta = parseFrontmatter(md ? md.content : '');
      var hash = store && typeof store.computeSkillHash === 'function' ? store.computeSkillHash(singleFiles) : '';
      discovered[slug] = {
        slug: slug,
        name: meta.name || slug,
        version: meta.version || '1.0.0',
        description: meta.description || '',
        tags: meta.tags || [],
        files: singleFiles,
        hash: hash
      };
      return discovered;
    }

    // Otherwise scan child subdirectories containing SKILL.md
    for await (var ent of handle.values()) {
      if (ent.kind !== 'directory' || IGNORE_SEGMENTS[ent.name] || ent.name.startsWith('.')) continue;
      var childHasMd = false;
      try {
        await ent.getFileHandle('SKILL.md');
        childHasMd = true;
      } catch (_) {}
      if (!childHasMd) continue;

      var files = [];
      await readFsDirRecursive(ent, '', files);
      var skSlug = sanitizeSlug(ent.name);
      var skMd = files.find(function (f) { return f.path.toLowerCase() === 'skill.md'; });
      var skMeta = parseFrontmatter(skMd ? skMd.content : '');
      var skHash = store && typeof store.computeSkillHash === 'function' ? store.computeSkillHash(files) : '';
      discovered[skSlug] = {
        slug: skSlug,
        name: skMeta.name || skSlug,
        version: skMeta.version || '1.0.0',
        description: skMeta.description || '',
        tags: skMeta.tags || [],
        files: files,
        hash: skHash
      };
    }
    return discovered;
  }

  async function writeSkillToLocalHandle(rootHandle, skill) {
    var safeSlug = sanitizeSlug(skill.slug);
    var skillDir = await rootHandle.getDirectoryHandle(safeSlug, { create: true });
    var files = skill.files || [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      if (!isSafeRelativeSkillPath(f && f.path)) continue;
      var parts = String(f.path || '').replace(/\\/g, '/').split('/').filter(Boolean);
      if (parts.length === 0) continue;
      var curDir = skillDir;
      for (var d = 0; d < parts.length - 1; d++) {
        curDir = await curDir.getDirectoryHandle(parts[d], { create: true });
      }
      var fh = await curDir.getFileHandle(parts[parts.length - 1], { create: true });
      var writable = await fh.createWritable();
      await writable.write(String(f.content || ''));
      await writable.close();
    }
  }

  /* ---------------- FileList / Drag&Drop Skill Extractor ---------------- */

  function readFileAsText(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(new Error('读取文件失败: ' + file.name)); };
      reader.readAsText(file);
    });
  }

  async function collectDroppedFiles(dataTransfer) {
    var items = dataTransfer && dataTransfer.items;
    var results = [];

    function readAllDirectoryEntries(dirReader) {
      return new Promise(function (resolve) {
        var all = [];
        function readNextBatch() {
          dirReader.readEntries(function (batch) {
            if (!batch || batch.length === 0) {
              resolve(all);
              return;
            }
            for (var i = 0; i < batch.length; i++) all.push(batch[i]);
            readNextBatch();
          }, function () {
            resolve(all);
          });
        }
        readNextBatch();
      });
    }

    function traverseEntry(entry, prefix) {
      return new Promise(function (resolve) {
        if (!entry) return resolve();
        if (IGNORE_SEGMENTS[entry.name]) return resolve();
        var rel = prefix ? (prefix + '/' + entry.name) : entry.name;
        if (entry.isFile) {
          if (shouldSkipSkillPath(rel)) return resolve();
          entry.file(function (file) {
            if (file.size <= MAX_SKILL_FILE_BYTES) {
              readFileAsText(file).then(function (txt) {
                if (txt.indexOf('\0') < 0) {
                  results.push({ relPath: rel, content: txt });
                }
                resolve();
              }).catch(function () { resolve(); });
            } else {
              resolve();
            }
          }, function () { resolve(); });
        } else if (entry.isDirectory) {
          var reader = entry.createReader();
          readAllDirectoryEntries(reader).then(function (entries) {
            return Promise.all(entries.map(function (ch) { return traverseEntry(ch, rel); }));
          }).then(function () { resolve(); });
        } else {
          resolve();
        }
      });
    }

    if (items && items.length > 0 && typeof items[0].webkitGetAsEntry === 'function') {
      var jobs = [];
      for (var i = 0; i < items.length; i++) {
        var ent = items[i].webkitGetAsEntry();
        if (ent) jobs.push(traverseEntry(ent, ''));
      }
      await Promise.all(jobs);
      return results;
    }

    var fileList = dataTransfer && dataTransfer.files ? Array.from(dataTransfer.files) : [];
    for (var j = 0; j < fileList.length; j++) {
      var f = fileList[j];
      var rel = f.webkitRelativePath || f.name;
      if (shouldSkipSkillPath(rel)) continue;
      if (f.size > MAX_SKILL_FILE_BYTES) continue;
      try {
        var txt = await readFileAsText(f);
        if (txt.indexOf('\0') >= 0) continue;
        results.push({ relPath: rel, content: txt });
      } catch (_) {}
    }
    return results;
  }

  function groupFilesIntoSkills(rawEntries) {
    // Handles:
    //  - Single SKILL.md dropped directly
    //  - One skill folder (e.g., my-skill/SKILL.md, my-skill/scripts/a.sh)
    //  - Parent skills/ folder containing multiple skill folders (e.g., skills/a/SKILL.md, skills/b/SKILL.md)
    var mdEntries = rawEntries.filter(function (e) {
      var segs = e.relPath.replace(/\\/g, '/').split('/');
      return segs[segs.length - 1].toLowerCase() === 'skill.md';
    });

    if (mdEntries.length === 0) {
      // Fallback: treat all dropped files as one skill
      if (rawEntries.length === 0) return [];
      var firstSeg = rawEntries[0].relPath.replace(/\\/g, '/').split('/')[0];
      var fallbackSlug = sanitizeSlug(firstSeg.replace(/\.[^.]+$/, ''));
      return [{
        slug: fallbackSlug,
        name: fallbackSlug,
        version: '1.0.0',
        description: '本地导入的自定义 Skill',
        tags: ['imported'],
        files: rawEntries.map(function (e) {
          var p = e.relPath.replace(/\\/g, '/');
          var parts = p.split('/');
          return { path: parts.length > 1 ? parts.slice(1).join('/') : p, content: e.content, encoding: 'utf8' };
        })
      }];
    }

    return mdEntries.map(function (md) {
      var norm = md.relPath.replace(/\\/g, '/');
      var parts = norm.split('/');
      var prefix = parts.length > 1 ? parts.slice(0, -1).join('/') + '/' : '';
      var folderName = parts.length > 1 ? parts[parts.length - 2] : '';
      var meta = parseFrontmatter(md.content);
      var slug = sanitizeSlug(meta.name || folderName || 'imported-skill');
      var owned = rawEntries
        .filter(function (e) {
          var np = e.relPath.replace(/\\/g, '/');
          return prefix ? np.indexOf(prefix) === 0 : true;
        })
        .map(function (e) {
          var np = e.relPath.replace(/\\/g, '/');
          var rel = prefix ? np.slice(prefix.length) : np;
          return { path: rel, content: e.content, encoding: 'utf8' };
        });

      return {
        slug: slug,
        name: meta.name || slug,
        version: meta.version || '1.0.0',
        description: meta.description || '',
        tags: meta.tags || [],
        files: owned
      };
    });
  }

  /* ---------------- Magpie Skill Library Importer Helpers ---------------- */

  var MAGPIE_DEPLOYER_URL_KEY = 'mcp_relay_magpie_deployer_url_v1';
  var DEFAULT_MAGPIE_DEPLOYER_URL = 'http://127.0.0.1:17880';
  var MAGPIE_EXTRA_SKIP_SEGMENTS = {
    'sign-ins': 1,
    'sign-ins-park': 1,
    'webdav-history': 1,
    'logs': 1,
    'backups': 1,
    'tmp': 1
  };
  var MAGPIE_FORBIDDEN_FILES = {
    'usage.jsonl': 1,
    'quota-history.json': 1,
    'redact.key': 1,
    'keys.json': 1
  };
  var NON_AGENT_META_KEYS = {
    'at': 1,
    'updatedat': 1,
    'createdat': 1,
    'hash': 1,
    'sha256': 1,
    'enabled': 1,
    'path': 1,
    'configpath': 1,
    'version': 1,
    'id': 1,
    'slug': 1,
    'name': 1,
    'description': 1,
    'tags': 1
  };

  function loadSavedMagpieDeployerUrl() {
    try {
      var saved = window.localStorage && window.localStorage.getItem(MAGPIE_DEPLOYER_URL_KEY);
      if (saved && String(saved).trim()) {
        return String(saved).trim().replace(/\/+$/, '');
      }
    } catch (_) {}
    return DEFAULT_MAGPIE_DEPLOYER_URL;
  }

  function saveMagpieDeployerUrl(url) {
    var clean = String(url || '').trim().replace(/\/+$/, '') || DEFAULT_MAGPIE_DEPLOYER_URL;
    try {
      if (window.localStorage) {
        window.localStorage.setItem(MAGPIE_DEPLOYER_URL_KEY, clean);
      }
    } catch (_) {}
    return clean;
  }

  function yieldToBrowser() {
    return new Promise(function (resolve) {
      window.setTimeout(resolve, 0);
    });
  }

  function utf8ByteLength(str) {
    var s = String(str == null ? '' : str);
    if (typeof TextEncoder === 'function') {
      try {
        return new TextEncoder().encode(s).length;
      } catch (_) {}
    }
    return s.length;
  }

  function formatSkillKB(bytes) {
    var n = Number(bytes) || 0;
    if (n <= 0) return '0.0 KB';
    if (n < 1024 * 1024) {
      return Math.max(0.1, n / 1024).toFixed(1) + ' KB';
    }
    return (n / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function decodeBase64ToUtf8(b64) {
    try {
      var clean = String(b64 || '').replace(/\s+/g, '');
      var bin = window.atob(clean);
      if (typeof TextDecoder === 'function') {
        var arr = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) {
          arr[i] = bin.charCodeAt(i) & 0xff;
        }
        return new TextDecoder('utf-8', { fatal: false }).decode(arr);
      }
      return decodeURIComponent(escape(bin));
    } catch (_) {
      return '';
    }
  }

  function normalizeAgentTag(raw) {
    var s = String(raw || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '');
    if (!s || NON_AGENT_META_KEYS[s]) return '';
    if (s === 'claude-code' || s === 'claudecode') return 'claude';
    return s;
  }

  function dedupeStringList(items) {
    var seen = {};
    var out = [];
    (Array.isArray(items) ? items : []).forEach(function (it) {
      var s = String(it == null ? '' : it).trim();
      if (!s) return;
      var k = s.toLowerCase();
      if (seen[k]) return;
      seen[k] = 1;
      out.push(s);
    });
    return out;
  }

  function shouldSkipMagpieScanPath(relPath) {
    var norm = String(relPath || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!norm) return true;
    var segs = norm.split('/');
    for (var i = 0; i < segs.length; i++) {
      var seg = segs[i];
      if (!seg || seg === '.' || seg === '..') return true;
      if (IGNORE_SEGMENTS[seg] || MAGPIE_EXTRA_SKIP_SEGMENTS[seg]) return true;
    }
    var fileName = (segs[segs.length - 1] || '').toLowerCase();
    if (MAGPIE_FORBIDDEN_FILES[fileName]) return true;
    if (/\.(magpie|enc|sealed)$/i.test(fileName)) return true;
    if (BINARY_SKILL_EXT_RE.test(fileName)) return true;
    return false;
  }

  function parseMagpieLibrarySkillMeta(libraryJsonText, appliedJsonText) {
    var metaBySlug = {};

    function ensureSlot(rawKey) {
      var slug = sanitizeSlug(rawKey);
      if (!slug) return null;
      if (!metaBySlug[slug]) {
        metaBySlug[slug] = {
          slug: slug,
          name: '',
          description: '',
          version: '',
          agents: [],
          tags: [],
          inlineContent: ''
        };
      }
      return metaBySlug[slug];
    }

    function absorbAgentsField(slot, agentsVal) {
      if (!slot || !agentsVal) return;
      if (Array.isArray(agentsVal)) {
        agentsVal.forEach(function (a) {
          var ag = typeof a === 'string' ? normalizeAgentTag(a) : normalizeAgentTag(a && (a.id || a.agent || a.name || a.target));
          if (ag && slot.agents.indexOf(ag) === -1) slot.agents.push(ag);
        });
      } else if (typeof agentsVal === 'object') {
        Object.keys(agentsVal).forEach(function (k) {
          if (!agentsVal[k]) return;
          var ag = normalizeAgentTag(k);
          if (ag && slot.agents.indexOf(ag) === -1) slot.agents.push(ag);
        });
      } else if (typeof agentsVal === 'string') {
        agentsVal.split(',').forEach(function (part) {
          var ag = normalizeAgentTag(part);
          if (ag && slot.agents.indexOf(ag) === -1) slot.agents.push(ag);
        });
      }
    }

    function absorbEntry(rawKey, entry) {
      if (!entry || typeof entry !== 'object') return;
      var key = entry.slug || entry.id || entry.dir || rawKey || entry.name;
      if (!key) return;
      var slot = ensureSlot(key);
      if (!slot) return;
      if (entry.name && !slot.name) slot.name = String(entry.name).trim();
      if ((entry.description || entry.desc || entry.summary) && !slot.description) {
        slot.description = String(entry.description || entry.desc || entry.summary).trim();
      }
      if (entry.version && !slot.version) slot.version = String(entry.version).trim();
      absorbAgentsField(slot, entry.agents || entry.targets || entry.clients || entry.apps || entry.appliedTo);
      if (Array.isArray(entry.tags)) {
        entry.tags.forEach(function (t) {
          var clean = String(t || '').trim();
          if (clean && slot.tags.indexOf(clean) === -1) slot.tags.push(clean);
        });
      }
      var inlineBody = entry.content || entry.markdown || entry.prompt || '';
      if (typeof inlineBody === 'string' && inlineBody.trim() && !slot.inlineContent) {
        slot.inlineContent = inlineBody;
      }
    }

    if (libraryJsonText && typeof libraryJsonText === 'string') {
      try {
        var libObj = JSON.parse(libraryJsonText);
        if (libObj && typeof libObj === 'object') {
          if (Array.isArray(libObj.skills)) {
            libObj.skills.forEach(function (sk, idx) {
              absorbEntry('skill-' + idx, sk);
            });
          } else if (libObj.skills && typeof libObj.skills === 'object') {
            Object.keys(libObj.skills).forEach(function (k) {
              var val = libObj.skills[k];
              if (val && typeof val === 'object') absorbEntry(k, val);
            });
          }
          var itemsArr = Array.isArray(libObj.items) ? libObj.items : (Array.isArray(libObj.entries) ? libObj.entries : null);
          if (itemsArr) {
            itemsArr.forEach(function (it, idx) {
              if (it && (it.type === 'skill' || it.kind === 'skill' || it.category === 'skill')) {
                absorbEntry('item-' + idx, it);
              }
            });
          }
          var agentMap = (libObj.agents && typeof libObj.agents === 'object' && !Array.isArray(libObj.agents))
            ? libObj.agents
            : ((libObj.targets && typeof libObj.targets === 'object' && !Array.isArray(libObj.targets)) ? libObj.targets : null);
          if (agentMap) {
            Object.keys(agentMap).forEach(function (agentKey) {
              var ag = normalizeAgentTag(agentKey);
              var cfg = agentMap[agentKey];
              if (!ag || !cfg || typeof cfg !== 'object') return;
              if (Array.isArray(cfg.skills)) {
                cfg.skills.forEach(function (skSlug) {
                  var s = ensureSlot(typeof skSlug === 'string' ? skSlug : (skSlug && (skSlug.slug || skSlug.id || skSlug.name)));
                  if (s && s.agents.indexOf(ag) === -1) s.agents.push(ag);
                });
              } else if (cfg.skills && typeof cfg.skills === 'object') {
                Object.keys(cfg.skills).forEach(function (skSlug) {
                  if (!cfg.skills[skSlug]) return;
                  var s = ensureSlot(skSlug);
                  if (s && s.agents.indexOf(ag) === -1) s.agents.push(ag);
                });
              }
            });
          }
        }
      } catch (_) {}
    }

    if (appliedJsonText && typeof appliedJsonText === 'string') {
      try {
        var appObj = JSON.parse(appliedJsonText);
        if (appObj && typeof appObj === 'object') {
          if (appObj.skills && typeof appObj.skills === 'object' && !Array.isArray(appObj.skills)) {
            Object.keys(appObj.skills).forEach(function (skSlug) {
              var slot = ensureSlot(skSlug);
              if (slot) absorbAgentsField(slot, appObj.skills[skSlug]);
            });
          }
          var appTargets = appObj.targets || appObj.agents;
          if (appTargets && typeof appTargets === 'object' && !Array.isArray(appTargets)) {
            Object.keys(appTargets).forEach(function (agentKey) {
              var ag = normalizeAgentTag(agentKey);
              var tCfg = appTargets[agentKey];
              if (!ag || !tCfg || typeof tCfg !== 'object') return;
              if (Array.isArray(tCfg.skills)) {
                tCfg.skills.forEach(function (skSlug) {
                  var slot = ensureSlot(typeof skSlug === 'string' ? skSlug : (skSlug && (skSlug.slug || skSlug.id)));
                  if (slot && slot.agents.indexOf(ag) === -1) slot.agents.push(ag);
                });
              } else if (tCfg.skills && typeof tCfg.skills === 'object') {
                Object.keys(tCfg.skills).forEach(function (skSlug) {
                  if (!tCfg.skills[skSlug]) return;
                  var slot = ensureSlot(skSlug);
                  if (slot && slot.agents.indexOf(ag) === -1) slot.agents.push(ag);
                });
              }
            });
          }
        }
      } catch (_) {}
    }

    return metaBySlug;
  }

  function normalizeDiscoveredMagpieSkill(rawSkill, store, libMeta) {
    var r = rawSkill || {};
    var extra = libMeta || {};
    var rawFiles = Array.isArray(r.files) ? r.files : [];
    var cleanedFiles = [];
    var totalBytes = 0;

    for (var i = 0; i < rawFiles.length; i++) {
      var f = rawFiles[i];
      if (!f) continue;
      var rel = String(f.path || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
      if (!isSafeRelativeSkillPath(rel) || shouldSkipSkillPath(rel)) continue;
      var text = f.encoding === 'base64' ? decodeBase64ToUtf8(f.content) : String(f.content == null ? '' : f.content);
      if (text.length > MAX_SKILL_FILE_BYTES) continue;
      if (text.indexOf('\0') >= 0) continue;
      var byteLen = utf8ByteLength(text);
      totalBytes += byteLen;
      cleanedFiles.push({
        path: rel,
        content: text,
        encoding: 'utf8',
        bytes: byteLen
      });
    }

    if (cleanedFiles.length === 0) return null;

    cleanedFiles.sort(function (a, b) {
      var aIsMd = a.path.toLowerCase() === 'skill.md' ? 0 : 1;
      var bIsMd = b.path.toLowerCase() === 'skill.md' ? 0 : 1;
      if (aIsMd !== bIsMd) return aIsMd - bIsMd;
      return a.path.localeCompare(b.path);
    });

    var mdFile = cleanedFiles.find(function (f) { return f.path.toLowerCase() === 'skill.md'; });
    var fm = parseFrontmatter(mdFile ? mdFile.content : '');

    var slug = sanitizeSlug(r.slug || extra.slug || fm.name || r.name || 'magpie-skill');
    var name = String(r.name || fm.name || extra.name || slug).trim() || slug;
    var version = String(r.version || fm.version || extra.version || '1.0.0').trim() || '1.0.0';
    var description = String(r.description || fm.description || extra.description || '').trim();

    var rawAgents = [];
    if (Array.isArray(r.agents)) {
      rawAgents = rawAgents.concat(r.agents);
    } else if (r.agents && typeof r.agents === 'object') {
      Object.keys(r.agents).forEach(function (k) {
        if (r.agents[k]) rawAgents.push(k);
      });
    }
    if (Array.isArray(extra.agents)) {
      rawAgents = rawAgents.concat(extra.agents);
    }
    var agents = dedupeStringList(rawAgents.map(normalizeAgentTag).filter(Boolean));

    var combinedTags = ['magpie']
      .concat(agents)
      .concat(Array.isArray(r.tags) ? r.tags : [])
      .concat(Array.isArray(extra.tags) ? extra.tags : [])
      .concat(Array.isArray(fm.tags) ? fm.tags : []);
    var tags = dedupeStringList(combinedTags);

    var canonicalHash = (store && typeof store.computeSkillHash === 'function')
      ? store.computeSkillHash(cleanedFiles)
      : String(r.hash || '').slice(0, 12);

    return {
      slug: slug,
      name: name,
      version: version,
      description: description,
      agents: agents,
      tags: tags,
      fileCount: cleanedFiles.length,
      totalBytes: totalBytes || Number(r.totalBytes) || 0,
      hash: canonicalHash,
      files: cleanedFiles.map(function (cf) {
        return { path: cf.path, content: cf.content, encoding: 'utf8' };
      })
    };
  }

  function extractMagpieSkillsFromFileEntries(rawEntries, store, opts) {
    var options = opts || {};
    var entries = Array.isArray(rawEntries) ? rawEntries : [];
    var libraryJsonText = '';
    var appliedJsonText = '';

    entries.forEach(function (e) {
      if (!e || !e.path) return;
      var norm = String(e.path).trim().replace(/\\/g, '/').replace(/^\/+/, '');
      var lower = norm.toLowerCase();
      var depth = norm.split('/').length;
      if (depth <= 2 && (lower === 'library.json' || lower.slice(-13) === '/library.json')) {
        if (!libraryJsonText || depth === 1) {
          libraryJsonText = e.encoding === 'base64' ? decodeBase64ToUtf8(e.content) : String(e.content || '');
        }
      } else if (depth <= 2 && (lower === 'applied.json' || lower.slice(-13) === '/applied.json')) {
        if (!appliedJsonText || depth === 1) {
          appliedJsonText = e.encoding === 'base64' ? decodeBase64ToUtf8(e.content) : String(e.content || '');
        }
      }
    });

    var libMetaMap = parseMagpieLibrarySkillMeta(libraryJsonText, appliedJsonText);
    var buckets = {}; // folderKey -> { rawSlug, files: [] }

    function pushBucketFile(rawFolderSlug, innerRelPath, entry) {
      var cleanInner = String(innerRelPath || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
      if (!isSafeRelativeSkillPath(cleanInner) || shouldSkipSkillPath(cleanInner)) return;
      var key = sanitizeSlug(rawFolderSlug);
      if (!buckets[key]) {
        buckets[key] = { slug: key, rawName: rawFolderSlug, files: [] };
      }
      buckets[key].files.push({
        path: cleanInner,
        content: entry.content,
        encoding: entry.encoding === 'base64' ? 'base64' : 'utf8'
      });
    }

    // Priority 1: standard Magpie `library/skills/<slug>/<relPath>`
    entries.forEach(function (e) {
      if (!e || !e.path) return;
      var norm = String(e.path).trim().replace(/\\/g, '/').replace(/^\/+/, '');
      var m = norm.match(/(?:^|\/)library\/skills\/([^/]+)\/(.+)$/i);
      if (m) {
        pushBucketFile(m[1], m[2], e);
      }
    });

    // Priority 2: `skills/<slug>/<relPath>` (when user selected `library` or `skills` folder or uploaded `skills/` directly)
    if (Object.keys(buckets).length === 0) {
      entries.forEach(function (e) {
        if (!e || !e.path) return;
        var norm = String(e.path).trim().replace(/\\/g, '/').replace(/^\/+/, '');
        var m = norm.match(/^(?:[^/]+\/)?skills\/([^/]+)\/(.+)$/i);
        if (m) {
          pushBucketFile(m[1], m[2], e);
        }
      });
    }

    // Priority 3: direct folder fallback (when user picked `<slug>/SKILL.md` or parent of skill folders directly)
    if (Object.keys(buckets).length === 0 && options.allowDirectSkillFolders) {
      var normalizedForGroup = [];
      entries.forEach(function (e) {
        if (!e || !e.path) return;
        var norm = String(e.path).trim().replace(/\\/g, '/').replace(/^\/+/, '');
        var lower = norm.toLowerCase();
        if (lower === 'library.json' || lower.slice(-13) === '/library.json') return;
        if (lower === 'applied.json' || lower.slice(-13) === '/applied.json') return;
        if (shouldSkipMagpieScanPath(norm)) return;
        var txt = e.encoding === 'base64' ? decodeBase64ToUtf8(e.content) : String(e.content || '');
        if (txt.length > MAX_SKILL_FILE_BYTES || txt.indexOf('\0') >= 0) return;
        normalizedForGroup.push({ relPath: norm, content: txt });
      });
      var hasMd = normalizedForGroup.some(function (x) {
        var segs = x.relPath.split('/');
        return (segs[segs.length - 1] || '').toLowerCase() === 'skill.md';
      });
      if (hasMd) {
        var directGrouped = groupFilesIntoSkills(normalizedForGroup);
        directGrouped.forEach(function (g) {
          var key = sanitizeSlug(g.slug);
          buckets[key] = {
            slug: key,
            rawName: g.name || key,
            files: g.files || []
          };
        });
      }
    }

    // Also include inline skill definitions from library.json if no directory existed for that slug
    if (options.includeInlineLibrarySkills !== false) {
      Object.keys(libMetaMap).forEach(function (metaSlug) {
        var m = libMetaMap[metaSlug];
        if (!buckets[metaSlug] && m && m.inlineContent) {
          buckets[metaSlug] = {
            slug: metaSlug,
            rawName: m.name || metaSlug,
            files: [{ path: 'SKILL.md', content: m.inlineContent, encoding: 'utf8' }]
          };
        }
      });
    }

    var skills = [];
    var totalFiles = 0;
    var totalBytes = 0;
    Object.keys(buckets).sort().forEach(function (slugKey) {
      var b = buckets[slugKey];
      var normSk = normalizeDiscoveredMagpieSkill(
        { slug: b.slug, name: b.rawName, files: b.files },
        store,
        libMetaMap[slugKey]
      );
      if (normSk) {
        skills.push(normSk);
        totalFiles += normSk.fileCount;
        totalBytes += normSk.totalBytes;
      }
    });

    return {
      skills: skills,
      totalSkills: skills.length,
      totalFiles: totalFiles,
      totalBytes: totalBytes
    };
  }

  async function scanBrowserMagpieFileList(fileList, store, onProgress, isCancelled) {
    var allFiles = Array.prototype.slice.call(fileList || []);
    var skippedBinaryOrLargeCount = 0;
    var hasLibrarySkillsTree = false;
    var hasSkillsSubtree = false;
    var rootDirLabel = '';

    for (var pIdx = 0; pIdx < allFiles.length; pIdx++) {
      var pf = allFiles[pIdx];
      var pRel = String((pf && (pf.webkitRelativePath || pf.name)) || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
      if (!pRel) continue;
      if (!rootDirLabel && pRel.indexOf('/') > 0) {
        rootDirLabel = pRel.split('/')[0];
      }
      if (/(?:^|\/)library\/skills\/[^/]+\/.+/i.test(pRel)) {
        hasLibrarySkillsTree = true;
      } else if (/^(?:[^/]+\/)?skills\/[^/]+\/.+/i.test(pRel)) {
        hasSkillsSubtree = true;
      }
    }

    var candidates = [];
    for (var i = 0; i < allFiles.length; i++) {
      var f = allFiles[i];
      if (!f) continue;
      var rel = String(f.webkitRelativePath || f.name || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
      if (!rel) continue;
      var lower = rel.toLowerCase();
      var depth = rel.split('/').length;
      var isMetaJson = depth <= 2 && (
        lower === 'library.json' ||
        lower.slice(-13) === '/library.json' ||
        lower === 'applied.json' ||
        lower.slice(-13) === '/applied.json'
      );

      if (isMetaJson) {
        if (f.size <= 2 * 1024 * 1024) {
          candidates.push({ file: f, relPath: rel, isMeta: true });
        }
        continue;
      }

      if (hasLibrarySkillsTree && !/(?:^|\/)library\/skills\/[^/]+\/.+/i.test(rel)) {
        continue;
      }
      if (!hasLibrarySkillsTree && hasSkillsSubtree && !/^(?:[^/]+\/)?skills\/[^/]+\/.+/i.test(rel)) {
        continue;
      }

      // Check ignored segments (node_modules/.git/.venv/__pycache__, etc.) first without counting as binary bloat
      var segs = rel.split('/');
      var inIgnoredDir = false;
      for (var s = 0; s < segs.length; s++) {
        if (!segs[s] || segs[s] === '.' || segs[s] === '..' || IGNORE_SEGMENTS[segs[s]] || MAGPIE_EXTRA_SKIP_SEGMENTS[segs[s]]) {
          inIgnoredDir = true;
          break;
        }
      }
      if (inIgnoredDir) continue;

      var baseName = (segs[segs.length - 1] || '').toLowerCase();
      if (MAGPIE_FORBIDDEN_FILES[baseName]) continue;

      if (BINARY_SKILL_EXT_RE.test(baseName) || /\.(magpie|enc|sealed)$/i.test(baseName) || f.size > MAX_SKILL_FILE_BYTES) {
        skippedBinaryOrLargeCount++;
        continue;
      }

      candidates.push({ file: f, relPath: rel, isMeta: false });
    }

    var readEntries = [];
    for (var rIdx = 0; rIdx < candidates.length; rIdx++) {
      if (rIdx > 0 && rIdx % 40 === 0) {
        if (typeof onProgress === 'function') {
          onProgress(rIdx, candidates.length);
        }
        await yieldToBrowser();
        if (typeof isCancelled === 'function' && isCancelled()) {
          return null;
        }
      }
      var item = candidates[rIdx];
      try {
        var text = await readFileAsText(item.file);
        if (text.indexOf('\0') >= 0) {
          if (!item.isMeta) skippedBinaryOrLargeCount++;
          continue;
        }
        readEntries.push({
          path: item.relPath,
          content: text,
          encoding: 'utf8'
        });
      } catch (_) {}
    }

    if (typeof isCancelled === 'function' && isCancelled()) {
      return null;
    }

    var extracted = extractMagpieSkillsFromFileEntries(readEntries, store, {
      allowDirectSkillFolders: true,
      includeInlineLibrarySkills: true
    });

    return {
      ok: true,
      dirLabel: rootDirLabel || '本地目录',
      skills: extracted.skills,
      totalSkills: extracted.totalSkills,
      totalFiles: extracted.totalFiles,
      totalBytes: extracted.totalBytes,
      skippedBinaryOrLargeCount: skippedBinaryOrLargeCount
    };
  }

  function upsertSkillsToStore(store, skillPayloads) {
    var list = Array.isArray(skillPayloads) ? skillPayloads : [];
    if (!list.length || !store) return [];
    if (typeof store.upsertSkillsBatch === 'function') {
      return store.upsertSkillsBatch(list);
    }
    return list.map(function (sk) {
      return store.addSkill(sk);
    });
  }

  /* ---------------- Page Controller & Registration ---------------- */

  var activeApi = null;

  window.MCPRelay.registerPage({
    id: 'skills',
    group: 'workspace',
    title: '技能库同步',
    enTitle: 'Skill Sync Hub',
    description: '跨机器管理与同步智能体技能包（SKILL.md、脚本与参考文档）',
    icon: 'auto_awesome',
    order: 15,
    shortcut: '4',
    badge: function (state) {
      var count = (state && Array.isArray(state.skills)) ? state.skills.length : 0;
      return { text: String(count), tone: count > 0 ? 'cyan' : 'neutral' };
    },
    headerActions: function () {
      return [
        {
          id: 'skill-sync-local-clients',
          label: '下发至本机 + WSL',
          icon: 'devices',
          variant: 'ghost',
          onClick: function () {
            if (activeApi && typeof activeApi.openLocalClientSkillSyncModal === 'function') {
              activeApi.openLocalClientSkillSyncModal();
            }
          }
        },
        {
          id: 'import-from-magpie',
          label: '从 Magpie 导入',
          icon: 'merge',
          variant: 'ghost',
          onClick: function () {
            if (activeApi && typeof activeApi.openMagpieSkillImportModal === 'function') {
              activeApi.openMagpieSkillImportModal();
            }
          }
        },
        {
          id: 'skill-scan-local',
          label: '从本机扫描',
          icon: 'folder_open',
          variant: 'ghost',
          onClick: function () {
            if (activeApi) activeApi.triggerLocalScan();
          }
        },
        {
          id: 'skill-new-import',
          label: '导入 / 新建 Skill',
          icon: 'add',
          variant: 'primary',
          onClick: function () {
            if (activeApi) activeApi.switchTab('import');
          }
        }
      ];
    },

    mount: function (container, ctx) {
      injectStyles();

      var uiState = {
        activeTab: 'library', // 'library' | 'matrix' | 'import'
        search: '',
        tagFilter: 'all',
        syncFilter: 'all',
        selectedSlugs: {},
        scriptShell: 'bash',
        remoteInventory: {},  // serverId -> { loading, skills: [], targetDir }
        syncingAll: false
      };

      function getState() {
        return ctx.store.getState();
      }

      function getTargetDirs(state) {
        var dirs = state && state.settings && Array.isArray(state.settings.skillTargetDirs)
          ? state.settings.skillTargetDirs
          : ['~/.claude/skills', '~/.codex/skills', '~/.agents/skills'];
        return dirs.length > 0 ? dirs : ['~/.claude/skills'];
      }

      function computePendingDiffCount(state) {
        var skills = state.skills || [];
        var readyServers = (state.servers || []).filter(function (s) { return s.agentState === 'ready'; });
        var pending = 0;
        skills.forEach(function (sk) {
          readyServers.forEach(function (srv) {
            var entry = sk.syncMap && sk.syncMap[srv.id];
            if (!entry || entry.hash !== sk.hash) pending++;
          });
          if (localDirHandle) {
            var loc = localScannedSkills[sk.slug];
            if (!loc || loc.hash !== sk.hash) pending++;
          }
        });
        return pending;
      }

      function getSkillOverallStatus(sk, readyServers) {
        if (readyServers.length === 0 && !localDirHandle) return 'cloud';
        var allSynced = true;
        var anySynced = false;
        readyServers.forEach(function (srv) {
          var e = sk.syncMap && sk.syncMap[srv.id];
          if (e && e.hash === sk.hash) anySynced = true;
          else allSynced = false;
        });
        if (localDirHandle) {
          var loc = localScannedSkills[sk.slug];
          if (loc && loc.hash === sk.hash) anySynced = true;
          else allSynced = false;
        }
        if (allSynced && anySynced) return 'synced';
        return 'pending';
      }

      function renderMetricStrip(state) {
        var skills = state.skills || [];
        var readyServers = (state.servers || []).filter(function (s) { return s.agentState === 'ready'; });
        var machineCount = readyServers.length + (localDirHandle ? 1 : 0);
        var dirs = getTargetDirs(state);
        var pending = computePendingDiffCount(state);

        return (
          '<div class="sk-metric-strip">' +
            '<div class="sk-metric-item">' +
              '<div class="sk-metric-label">云端 Skill 资产</div>' +
              '<div class="sk-metric-val">' + skills.length + '</div>' +
            '</div>' +
            '<div class="sk-metric-item">' +
              '<div class="sk-metric-label">已关联同步机器</div>' +
              '<div class="sk-metric-val">' + machineCount + '</div>' +
            '</div>' +
            '<div class="sk-metric-item">' +
              '<div class="sk-metric-label">目标 Agent 目录</div>' +
              '<div class="sk-metric-val">' + dirs.length + '</div>' +
            '</div>' +
            '<div class="sk-metric-item">' +
              '<div class="sk-metric-label">待同步差异</div>' +
              '<div class="sk-metric-val' + (pending > 0 ? ' is-accent' : '') + '">' + pending + '</div>' +
            '</div>' +
          '</div>'
        );
      }

      function renderLibraryGridHtml(state) {
        var skills = state.skills || [];
        var readyServers = (state.servers || []).filter(function (s) { return s.agentState === 'ready'; });
        var q = uiState.search.trim().toLowerCase();
        var filtered = skills.filter(function (sk) {
          if (q) {
            var hay = [sk.name, sk.slug, sk.description, (sk.tags || []).join(' ')].join(' ').toLowerCase();
            if (hay.indexOf(q) === -1) return false;
          }
          if (uiState.tagFilter !== 'all' && (sk.tags || []).indexOf(uiState.tagFilter) === -1) {
            return false;
          }
          if (uiState.syncFilter !== 'all') {
            var st = getSkillOverallStatus(sk, readyServers);
            if (uiState.syncFilter === 'synced' && st !== 'synced') return false;
            if (uiState.syncFilter === 'pending' && st === 'synced') return false;
          }
          return true;
        });

        if (skills.length === 0) {
          return (
            '<div class="sk-empty">' +
              '<div class="sk-empty-icon"><span class="material-symbols-outlined" style="font-size:24px">auto_awesome</span></div>' +
              '<div class="sk-empty-title">云端 Skill 资产库为空</div>' +
              '<div class="sk-empty-desc">导入你本机的 <code class="wb-mono">SKILL.md</code> 文件夹（如 <code class="wb-mono">~/.claude/skills</code>、<code class="wb-mono">~/.codex/skills</code>），即可借助云端加密同步与远端 Agent，在多台电脑与 Linux 服务器之间一键双向同步 Skill。</div>' +
              '<div class="sk-empty-actions">' +
                '<button type="button" class="wb-btn wb-btn-primary" data-action="goto-import"><span class="material-symbols-outlined" style="font-size:16px">upload</span><span>导入 / 新建 Skill</span></button>' +
                '<button type="button" class="wb-btn" data-sk-action="open-magpie-import"><span class="material-symbols-outlined" style="font-size:16px">merge</span><span>从 Magpie 导入</span></button>' +
                '<button type="button" class="wb-btn" data-action="scan-local-dir"><span class="material-symbols-outlined" style="font-size:16px">folder_open</span><span>扫描本机 Skills 目录</span></button>' +
                '<button type="button" class="wb-btn wb-btn-ghost" data-action="load-sample-skill"><span class="material-symbols-outlined" style="font-size:16px">science</span><span>载入示例 Skill</span></button>' +
              '</div>' +
            '</div>'
          );
        }
        if (filtered.length === 0) {
          return (
            '<div class="sk-empty" style="padding:38px 20px">' +
              '<div class="sk-empty-title">没有匹配的 Skill</div>' +
              '<div class="sk-empty-desc">尝试调整搜索关键词或清空筛选条件。</div>' +
            '</div>'
          );
        }
        return '<div class="sk-grid">' + filtered.map(function (sk) {
          var overall = getSkillOverallStatus(sk, readyServers);
          var dotTone = overall === 'synced' ? 'emerald' : (overall === 'pending' ? 'amber' : 'cyan');
          var machinePills = [];
          if (localDirHandle) {
            var loc = localScannedSkills[sk.slug];
            var locSynced = loc && loc.hash === sk.hash;
            machinePills.push(
              '<span class="sk-machine-tag"><span class="wb-dot wb-dot-' + (locSynced ? 'emerald' : 'amber') + '"></span><span>本机</span></span>'
            );
          }
          readyServers.slice(0, 3).forEach(function (srv) {
            var e = sk.syncMap && sk.syncMap[srv.id];
            var synced = e && e.hash === sk.hash;
            machinePills.push(
              '<span class="sk-machine-tag"><span class="wb-dot wb-dot-' + (synced ? 'emerald' : 'amber') + '"></span><span>' + esc(srv.name) + '</span></span>'
            );
          });
          if (machinePills.length === 0) {
            machinePills.push('<span class="sk-machine-tag" style="color:var(--text-muted)">仅云端库</span>');
          }

          return (
            '<article class="sk-card" data-open-skill="' + esc(sk.id) + '">' +
              '<div class="sk-card-head">' +
                '<div class="sk-card-title-wrap">' +
                  '<span class="wb-dot wb-dot-' + dotTone + '"></span>' +
                  '<div class="sk-card-title">' + esc(sk.slug) + '</div>' +
                '</div>' +
                '<span class="sk-ver-pill">v' + esc(sk.version || '1.0.0') + '</span>' +
              '</div>' +
              '<div class="sk-card-desc">' + esc(sk.description || '未填写描述，点击打开编辑器完善 SKILL.md 规范说明。') + '</div>' +
              '<div class="sk-file-box">' +
                '<span>' + esc(summarizeSkillFiles(sk.files, sk.fileCount)) + '</span>' +
                '<span class="sk-hash">' + esc((sk.hash || '').slice(0, 7)) + '</span>' +
              '</div>' +
              '<div class="sk-card-foot">' +
                '<div class="sk-machines">' + machinePills.join('') + '</div>' +
                '<div class="sk-card-actions">' +
                  '<button type="button" class="sk-icon-btn" data-card-act="local-wsl" data-skill-id="' + esc(sk.id) + '" title="下发至本机 + WSL"><span class="material-symbols-outlined" style="font-size:15px">devices</span></button>' +
                  '<button type="button" class="sk-icon-btn" data-card-act="edit" data-skill-id="' + esc(sk.id) + '" title="编辑文件"><span class="material-symbols-outlined" style="font-size:15px">edit_note</span></button>' +
                  '<button type="button" class="sk-icon-btn" data-card-act="distribute" data-skill-id="' + esc(sk.id) + '" title="推送同步"><span class="material-symbols-outlined" style="font-size:15px">cloud_upload</span></button>' +
                  '<button type="button" class="sk-icon-btn" data-card-act="export-json" data-skill-id="' + esc(sk.id) + '" title="导出技能 JSON"><span class="material-symbols-outlined" style="font-size:15px">download</span></button>' +
                  '<button type="button" class="sk-icon-btn" data-card-act="script" data-skill-id="' + esc(sk.id) + '" title="终端同步脚本"><span class="material-symbols-outlined" style="font-size:15px">terminal</span></button>' +
                  '<button type="button" class="sk-icon-btn is-danger" data-card-act="delete" data-skill-id="' + esc(sk.id) + '" title="删除"><span class="material-symbols-outlined" style="font-size:15px">delete_outline</span></button>' +
                '</div>' +
              '</div>' +
            '</article>'
          );
        }).join('') + '</div>';
      }

      function renderLibraryPane(state) {
        var skills = state.skills || [];

        // Collect all tags
        var tagSet = {};
        skills.forEach(function (sk) {
          (sk.tags || []).forEach(function (t) { tagSet[t] = 1; });
        });
        var allTags = Object.keys(tagSet).sort();

        var toolbarHtml =
          '<div class="sk-toolbar">' +
            '<div class="sk-toolbar-left">' +
              '<div class="sk-search-wrap">' +
                '<span class="material-symbols-outlined">search</span>' +
                '<input type="text" class="wb-input" data-sk-search placeholder="搜索 Skill 名称、描述或标签..." value="' + esc(uiState.search) + '" />' +
              '</div>' +
              '<select class="wb-select" data-sk-tag-filter>' +
                '<option value="all"' + (uiState.tagFilter === 'all' ? ' selected' : '') + '>全部标签</option>' +
                allTags.map(function (t) {
                  return '<option value="' + esc(t) + '"' + (uiState.tagFilter === t ? ' selected' : '') + '>' + esc(t) + '</option>';
                }).join('') +
              '</select>' +
              '<select class="wb-select" data-sk-sync-filter>' +
                '<option value="all"' + (uiState.syncFilter === 'all' ? ' selected' : '') + '>全部状态</option>' +
                '<option value="synced"' + (uiState.syncFilter === 'synced' ? ' selected' : '') + '>已同步</option>' +
                '<option value="pending"' + (uiState.syncFilter === 'pending' ? ' selected' : '') + '>待同步</option>' +
              '</select>' +
            '</div>' +
            '<div class="sk-toolbar-right">' +
              '<button type="button" class="wb-btn" data-sk-action="open-local-client-sync">' +
                '<span class="material-symbols-outlined" style="font-size:15px">devices</span>' +
                '<span>下发至本机 + WSL</span>' +
              '</button>' +
              '<button type="button" class="wb-btn" data-action="goto-import">' +
                '<span class="material-symbols-outlined" style="font-size:15px">folder_open</span>' +
                '<span>导入目录</span>' +
              '</button>' +
              '<button type="button" class="wb-btn" data-sk-action="open-magpie-import">' +
                '<span class="material-symbols-outlined" style="font-size:15px">merge</span>' +
                '<span>从 Magpie 导入</span>' +
              '</button>' +
              '<button type="button" class="wb-btn" data-action="sync-all-ready"' + (uiState.syncingAll ? ' disabled' : '') + '>' +
                '<span class="material-symbols-outlined" style="font-size:15px">sync</span>' +
                '<span>' + (uiState.syncingAll ? '正在同步…' : '一键全部同步') + '</span>' +
              '</button>' +
            '</div>' +
          '</div>';

        return renderMetricStrip(state) + toolbarHtml + '<div data-sk-grid-slot>' + renderLibraryGridHtml(state) + '</div>';
      }

      function renderMatrixPane(state) {
        var skills = state.skills || [];
        var servers = state.servers || [];
        var readyServers = servers.filter(function (s) { return s.agentState === 'ready'; });
        var targetDirs = getTargetDirs(state);

        // Selected skills for batch operations / script generation
        var selectedSkills = skills.filter(function (sk) { return uiState.selectedSlugs[sk.slug]; });
        var effectiveScriptSkills = selectedSkills.length > 0 ? selectedSkills : skills;

        // Discover remote-only skills from scanned servers
        var remoteOnlyItems = [];
        var cloudSlugSet = {};
        skills.forEach(function (sk) { cloudSlugSet[sk.slug] = 1; });
        readyServers.forEach(function (srv) {
          var inv = uiState.remoteInventory[srv.id];
          if (inv && Array.isArray(inv.skills)) {
            inv.skills.forEach(function (rsk) {
              if (!cloudSlugSet[rsk.slug]) {
                remoteOnlyItems.push({ server: srv, skill: rsk, targetDir: inv.targetDir });
              }
            });
          }
        });
        Object.keys(localScannedSkills).forEach(function (slug) {
          if (!cloudSlugSet[slug]) {
            remoteOnlyItems.push({ server: null, isLocal: true, skill: localScannedSkills[slug] });
          }
        });

        var dirChipsHtml = PRESET_AGENT_DIRS.map(function (d) {
          var active = targetDirs.indexOf(d.path) !== -1;
          return (
            '<button type="button" class="sk-dir-chip' + (active ? ' is-active' : '') + '" data-toggle-dir="' + esc(d.path) + '">' +
              '<span>' + esc(d.path) + '</span>' +
              '<span style="font-family:var(--font-body);font-size:11px;opacity:0.75">' + esc(d.label) + '</span>' +
            '</button>'
          );
        }).join('');

        // Add any custom user target dirs not in presets
        var presetSet = {};
        PRESET_AGENT_DIRS.forEach(function (p) { presetSet[p.path] = 1; });
        targetDirs.forEach(function (d) {
          if (!presetSet[d]) {
            dirChipsHtml +=
              '<button type="button" class="sk-dir-chip is-active" data-toggle-dir="' + esc(d) + '">' +
                '<span>' + esc(d) + '</span>' +
                '<span class="material-symbols-outlined" style="font-size:13px">close</span>' +
              '</button>';
          }
        });

        // Matrix rows
        var matrixRowsHtml = skills.length === 0
          ? '<tr><td colspan="' + (readyServers.length + 3) + '" style="text-align:center;color:var(--text-muted);padding:32px">云端库暂无 Skill，请先导入或扫描本机 / 远端机器</td></tr>'
          : skills.map(function (sk) {
              var checked = Boolean(uiState.selectedSlugs[sk.slug]);
              var localCell;
              if (!localDirHandle) {
                localCell = '<button type="button" class="sk-cell-status is-missing" data-action="scan-local-dir">未绑定目录</button>';
              } else {
                var loc = localScannedSkills[sk.slug];
                if (loc && loc.hash === sk.hash) {
                  localCell = '<span class="sk-cell-status is-synced"><span class="wb-dot wb-dot-emerald"></span>已同步</span>';
                } else if (loc) {
                  localCell = '<button type="button" class="sk-cell-status is-outdated" data-push-local="' + esc(sk.id) + '">↑ 写入更新</button>';
                } else {
                  localCell = '<button type="button" class="sk-cell-status is-missing" data-push-local="' + esc(sk.id) + '">+ 写入本机</button>';
                }
              }

              var serverCells = readyServers.map(function (srv) {
                var inv = uiState.remoteInventory[srv.id];
                var remoteMatch = inv && Array.isArray(inv.skills)
                  ? inv.skills.find(function (r) { return r.slug === sk.slug; })
                  : null;
                var syncRec = sk.syncMap && sk.syncMap[srv.id];
                var remoteHash = (remoteMatch && remoteMatch.hash) || (syncRec && syncRec.hash) || '';

                if (remoteHash && remoteHash === sk.hash) {
                  return '<td><span class="sk-cell-status is-synced"><span class="wb-dot wb-dot-emerald"></span>已同步</span></td>';
                }
                if (remoteHash && remoteHash !== sk.hash) {
                  return (
                    '<td>' +
                      '<div style="display:inline-flex;gap:6px;align-items:center">' +
                        '<button type="button" class="sk-cell-status is-outdated" data-push-cell="' + esc(sk.id) + '" data-srv-id="' + esc(srv.id) + '" title="用云端版本覆盖远端">↑ 推送</button>' +
                        '<button type="button" class="sk-cell-status is-missing" data-pull-cell="' + esc(sk.slug) + '" data-srv-id="' + esc(srv.id) + '" title="拉取远端版本覆盖云端">↓ 拉取</button>' +
                      '</div>' +
                    '</td>'
                  );
                }
                return '<td><button type="button" class="sk-cell-status is-missing" data-push-cell="' + esc(sk.id) + '" data-srv-id="' + esc(srv.id) + '">+ 分发</button></td>';
              }).join('');

              return (
                '<tr>' +
                  '<td style="width:36px"><input type="checkbox" data-select-skill="' + esc(sk.slug) + '"' + (checked ? ' checked' : '') + ' style="accent-color:var(--accent)" /></td>' +
                  '<td><div style="font-weight:500;color:var(--text-primary)">' + esc(sk.slug) + '</div><div class="wb-mono" style="font-size:11px;color:var(--text-muted)">v' + esc(sk.version) + ' · ' + esc((sk.hash || '').slice(0, 7)) + '</div></td>' +
                  '<td>' + localCell + '</td>' +
                  serverCells +
                '</tr>'
              );
            }).join('');

        var remoteOnlyBanner = remoteOnlyItems.length > 0
          ? '<div class="sk-panel" style="border-color:var(--accent-border)">' +
              '<div class="sk-panel-head">' +
                '<div><div class="sk-panel-title">发现 ' + remoteOnlyItems.length + ' 个未入库的机器 Skill</div><div class="sk-panel-sub">这些 Skill 存在于你的本机或远端节点上，尚未加入云端资产库，可一键拉入云端并分发至其他电脑</div></div>' +
              '</div>' +
              '<div style="display:flex;flex-wrap:wrap;gap:10px">' +
                remoteOnlyItems.map(function (it) {
                  if (it.isLocal) {
                    return '<button type="button" class="wb-btn wb-btn-sm" data-import-local-slug="' + esc(it.skill.slug) + '"><span class="material-symbols-outlined" style="font-size:14px">cloud_upload</span><span>拉入云端：' + esc(it.skill.slug) + ' (本机)</span></button>';
                  }
                  return '<button type="button" class="wb-btn wb-btn-sm" data-pull-cell="' + esc(it.skill.slug) + '" data-srv-id="' + esc(it.server.id) + '"><span class="material-symbols-outlined" style="font-size:14px">cloud_download</span><span>拉入云端：' + esc(it.skill.slug) + ' (' + esc(it.server.name) + ')</span></button>';
                }).join('') +
              '</div>' +
            '</div>'
          : '';

        var totalScriptBytes = computeSkillsPayloadBytes(effectiveScriptSkills);
        var scriptNeedsLazyHydration = effectiveScriptSkills.some(hasOffloadedSkillFiles);
        var scriptText = (totalScriptBytes > LAZY_SCRIPT_PREVIEW_BYTES || scriptNeedsLazyHydration)
          ? generateSyncScriptSummaryPreview(effectiveScriptSkills, targetDirs, uiState.scriptShell, totalScriptBytes)
          : generateSyncScript(effectiveScriptSkills, targetDirs, uiState.scriptShell);

        return (
          '<div class="sk-panel">' +
            '<div class="sk-panel-head">' +
              '<div>' +
                '<div class="sk-panel-title">目标 Agent Skill 目录（支持多目录同时写入）</div>' +
                '<div class="sk-panel-sub">推送到远端服务器或生成终端同步脚本时，会同步写入下方勾选的全部目录</div>' +
              '</div>' +
            '</div>' +
            '<div class="sk-dir-chips">' + dirChipsHtml + '</div>' +
            '<div class="sk-dir-custom-row">' +
              '<input type="text" class="wb-input wb-mono" id="sk-custom-dir-input" placeholder="添加自定义路径，如 ~/.opencode/skills" />' +
              '<button type="button" class="wb-btn" data-action="add-custom-dir">添加目录</button>' +
            '</div>' +
          '</div>' +

          '<div class="sk-panel">' +
            '<div class="sk-panel-head">' +
              '<div>' +
                '<div class="sk-panel-title">本机目录直连与跨机器同步矩阵</div>' +
                '<div class="sk-panel-sub">基于文件树 SHA-256 精确对比云端库、本机目录与每台远端服务器节点的同步状态</div>' +
              '</div>' +
              '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
                '<button type="button" class="wb-btn wb-btn-sm" data-sk-action="open-local-client-sync"><span class="material-symbols-outlined" style="font-size:15px">devices</span><span>下发至本机 + WSL</span></button>' +
                '<button type="button" class="wb-btn wb-btn-sm" data-action="scan-remote-all"><span class="material-symbols-outlined" style="font-size:15px">refresh</span><span>扫描全部远端节点</span></button>' +
                '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-action="push-selected-all"><span class="material-symbols-outlined" style="font-size:15px">cloud_upload</span><span>推送' + (selectedSkills.length > 0 ? '选中 (' + selectedSkills.length + ')' : '全部') + '至就绪机器</span></button>' +
              '</div>' +
            '</div>' +

            '<div class="sk-local-bar">' +
              '<div style="display:flex;align-items:center;gap:10px;min-width:0">' +
                '<span class="material-symbols-outlined" style="font-size:18px;color:var(--accent)">laptop_mac</span>' +
                '<div>' +
                  '<div style="font-size:13px;font-weight:500;color:var(--text-primary)">' + (localDirHandle ? ('已绑定本机目录：' + esc(localDirName)) : '本机 Skills 目录直写（Chrome / Edge 原生文件访问）') + '</div>' +
                  '<div style="font-size:11.5px;color:var(--text-muted)">' + (localDirHandle ? ('已扫描到 ' + Object.keys(localScannedSkills).length + ' 个本地 Skill，可直接读写对比') : '选择本机 ~/.claude/skills 或 ~/.codex/skills 文件夹，免后端直接导入和落盘同步') + '</div>' +
                '</div>' +
              '</div>' +
              '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
                '<button type="button" class="wb-btn wb-btn-sm" data-action="scan-local-dir"><span class="material-symbols-outlined" style="font-size:15px">folder_open</span><span>' + (localDirHandle ? '重新扫描本机' : '绑定本机目录') + '</span></button>' +
                (localDirHandle ? '<button type="button" class="wb-btn wb-btn-sm" data-action="push-all-local"><span class="material-symbols-outlined" style="font-size:15px">download</span><span>全部写入本机</span></button>' : '') +
              '</div>' +
            '</div>' +

            '<div class="sk-table-wrap">' +
              '<table class="sk-matrix-table">' +
                '<thead><tr>' +
                  '<th></th>' +
                  '<th>云端 Skill</th>' +
                  '<th>当前电脑本机</th>' +
                  readyServers.map(function (srv) {
                    return '<th><div style="display:flex;align-items:center;gap:6px"><span class="wb-dot wb-dot-emerald"></span><span>' + esc(srv.name) + '</span></div></th>';
                  }).join('') +
                '</tr></thead>' +
                '<tbody>' + matrixRowsHtml + '</tbody>' +
              '</table>' +
            '</div>' +
            (readyServers.length === 0 ? '<div style="font-size:12px;color:var(--text-muted)">提示：当前尚未有 Agent Ready 状态的远端服务器，你仍可使用「本机目录直写」或下方「跨平台终端同步脚本」在不同电脑之间同步全部 Skill。</div>' : '') +
          '</div>' +

          remoteOnlyBanner +

          '<div class="sk-panel">' +
            '<div class="sk-panel-head">' +
              '<div>' +
                '<div class="sk-panel-title">跨平台一键终端同步脚本（适用任意 Windows / macOS / Linux）</div>' +
                '<div class="sk-panel-sub">将' + (selectedSkills.length > 0 ? ('已选中的 ' + selectedSkills.length + ' 个') : ('全部 ' + skills.length + ' 个')) + ' Skill 打包为自包含命令，贴入另一台电脑终端即可直接落盘到目标目录</div>' +
              '</div>' +
              '<div style="display:flex;align-items:center;gap:8px">' +
                '<div class="wb-segmented">' +
                  '<button type="button" class="wb-segmented-item' + (uiState.scriptShell === 'bash' ? ' is-active' : '') + '" data-script-shell="bash">Bash (Linux / macOS)</button>' +
                  '<button type="button" class="wb-segmented-item' + (uiState.scriptShell === 'powershell' ? ' is-active' : '') + '" data-script-shell="powershell">PowerShell (Windows)</button>' +
                '</div>' +
                '<button type="button" class="wb-btn wb-btn-sm" data-action="copy-sync-script"><span class="material-symbols-outlined" style="font-size:15px">content_copy</span><span>复制脚本</span></button>' +
              '</div>' +
            '</div>' +
            '<pre class="sk-script-box">' + esc(scriptText) + '</pre>' +
          '</div>'
        );
      }

      function renderImportPane() {
        return (
          '<div class="sk-import-grid">' +
            '<div class="sk-panel">' +
              '<div class="sk-panel-head">' +
                '<div>' +
                  '<div class="sk-panel-title">从本地目录 / 文件批量导入</div>' +
                  '<div class="sk-panel-sub">自动识别 SKILL.md 的 YAML Frontmatter 与配套 scripts/、references/ 子目录</div>' +
                '</div>' +
              '</div>' +
              '<div class="sk-dropzone" id="sk-dropzone">' +
                '<span class="material-symbols-outlined" style="font-size:28px;color:var(--accent)">folder_copy</span>' +
                '<div style="font-size:14px;font-weight:500;color:var(--text-primary)">拖拽 Skill 文件夹或 SKILL.md 到此处</div>' +
                '<div style="font-size:12px;color:var(--text-muted);max-width:340px">支持单个 Skill 文件夹，也支持直接拖入整个 <code class="wb-mono">skills/</code> 根目录批量导入</div>' +
                '<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:6px">' +
                  '<button type="button" class="wb-btn wb-btn-sm" data-action="pick-folder"><span class="material-symbols-outlined" style="font-size:15px">folder_open</span><span>选择文件夹</span></button>' +
                  '<button type="button" class="wb-btn wb-btn-sm" data-action="pick-files"><span class="material-symbols-outlined" style="font-size:15px">description</span><span>选择文件</span></button>' +
                  '<button type="button" class="wb-btn wb-btn-sm" data-action="scan-local-dir"><span class="material-symbols-outlined" style="font-size:15px">laptop_mac</span><span>直连扫描本机目录</span></button>' +
                  '<button type="button" class="wb-btn wb-btn-sm" data-sk-action="open-magpie-import"><span class="material-symbols-outlined" style="font-size:15px">merge</span><span>从 Magpie 导入</span></button>' +
                '</div>' +
                '<input type="file" id="sk-folder-input" webkitdirectory multiple style="display:none" />' +
                '<input type="file" id="sk-file-input" multiple style="display:none" />' +
              '</div>' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding-top:4px">' +
                '<span style="font-size:12px;color:var(--text-muted)">想快速体验跨机器同步流程？</span>' +
                '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-action="load-sample-skill"><span class="material-symbols-outlined" style="font-size:15px">science</span><span>载入示例 Skill (code-review-pro)</span></button>' +
              '</div>' +
            '</div>' +

            '<div class="sk-panel">' +
              '<div class="sk-panel-head">' +
                '<div>' +
                  '<div class="sk-panel-title">在线创建标准 Skill</div>' +
                  '<div class="sk-panel-sub">创建后自动保存至云端 Skill 资产库（开启云同步将自动同步到其他电脑）</div>' +
                '</div>' +
              '</div>' +
              '<form id="sk-create-form" style="display:flex;flex-direction:column;gap:16px" autocomplete="off">' +
                '<div class="sk-form-row">' +
                  '<div class="sk-field">' +
                    '<label for="sk-new-slug">Skill 标识 (目录名) *</label>' +
                    '<input id="sk-new-slug" name="slug" class="wb-input wb-mono" required placeholder="例如：rust-perf-audit" />' +
                  '</div>' +
                  '<div class="sk-field">' +
                    '<label for="sk-new-ver">版本号</label>' +
                    '<input id="sk-new-ver" name="version" class="wb-input wb-mono" value="1.0.0" />' +
                  '</div>' +
                '</div>' +
                '<div class="sk-field">' +
                  '<label for="sk-new-desc">简介描述 *</label>' +
                  '<input id="sk-new-desc" name="description" class="wb-input" required placeholder="说明这个 Skill 的触发场景与核心用途" />' +
                '</div>' +
                '<div class="sk-field">' +
                  '<label for="sk-new-tags">标签（逗号分隔）</label>' +
                  '<input id="sk-new-tags" name="tags" class="wb-input wb-mono" placeholder="review, devops, python" />' +
                '</div>' +
                '<div class="sk-field">' +
                  '<label for="sk-new-md">SKILL.md 正文指令</label>' +
                  '<textarea id="sk-new-md" name="body" class="wb-textarea wb-mono" rows="7" placeholder="编写给 AI Agent 遵循的步骤、约束与示例..."></textarea>' +
                '</div>' +
                '<div style="display:flex;justify-content:flex-end;gap:10px">' +
                  '<button type="reset" class="wb-btn">重置</button>' +
                  '<button type="submit" class="wb-btn wb-btn-primary"><span class="material-symbols-outlined" style="font-size:16px">save</span><span>保存至云端 Skill 库</span></button>' +
                '</div>' +
              '</form>' +
            '</div>' +
          '</div>'
        );
      }

      function renderAll() {
        var state = getState();
        var cs = window.MCPRelay && window.MCPRelay.cloudSync;
        var csCfg = cs ? cs.getConfig() : {};
        var csStatus = cs ? cs.getStatus() : {};
        var readyCount = (state.servers || []).filter(function (s) { return s.agentState === 'ready'; }).length + (localDirHandle ? 1 : 0);

        var cloudBadgeText = csCfg.enabled
          ? (csStatus.state === 'synced' ? '已云端加密同步' : '已开启云端同步') + ' · ' + readyCount + ' 台关联机器'
          : '仅本机保存 · 点击开启跨电脑云同步';
        var cloudDot = csCfg.enabled ? 'emerald' : 'neutral';

        container.innerHTML =
          '<div class="sk-page">' +
            '<div class="sk-workspace-bar">' +
              '<div class="sk-seg-tabs" role="tablist">' +
                '<button type="button" class="sk-seg-tab' + (uiState.activeTab === 'library' ? ' is-active' : '') + '" data-sk-tab="library">Skill 资产库</button>' +
                '<button type="button" class="sk-seg-tab' + (uiState.activeTab === 'matrix' ? ' is-active' : '') + '" data-sk-tab="matrix">跨机器同步矩阵</button>' +
                '<button type="button" class="sk-seg-tab' + (uiState.activeTab === 'import' ? ' is-active' : '') + '" data-sk-tab="import">导入 / 新建</button>' +
              '</div>' +
              '<button type="button" class="sk-cloud-summary" data-action="goto-cloud-settings">' +
                '<span class="wb-dot wb-dot-' + cloudDot + '"></span>' +
                '<span>' + esc(cloudBadgeText) + '</span>' +
              '</button>' +
            '</div>' +

            '<div class="sk-pane' + (uiState.activeTab === 'library' ? '' : ' is-hidden') + '" data-pane="library">' +
              (uiState.activeTab === 'library' ? renderLibraryPane(state) : '') +
            '</div>' +
            '<div class="sk-pane' + (uiState.activeTab === 'matrix' ? '' : ' is-hidden') + '" data-pane="matrix">' +
              (uiState.activeTab === 'matrix' ? renderMatrixPane(state) : '') +
            '</div>' +
            '<div class="sk-pane' + (uiState.activeTab === 'import' ? '' : ' is-hidden') + '" data-pane="import">' +
              (uiState.activeTab === 'import' ? renderImportPane() : '') +
            '</div>' +
          '</div>';

        bindDynamicControls();
      }

      /* ---------------- Lazy Skill File Hydration & Export Helpers ---------------- */

      function ensureOneSkillHydrated(sk) {
        if (!sk) return Promise.resolve(null);
        var loader = (ctx.store && typeof ctx.store.ensureSkillFilesLoaded === 'function')
          ? ctx.store.ensureSkillFilesLoaded(sk.id || sk.slug)
          : Promise.resolve(sk);
        return Promise.resolve(loader).then(function (loaded) {
          if (loaded && typeof loaded === 'object' && Array.isArray(loaded.files) && !hasOffloadedSkillFiles(loaded)) {
            return loaded;
          }
          var fresh = (getState().skills || []).find(function (s) {
            return s && (s.id === sk.id || s.slug === sk.slug);
          });
          return fresh || (loaded && typeof loaded === 'object' && Array.isArray(loaded.files) ? loaded : sk);
        });
      }

      function ensureSkillsBatchHydrated(skillList) {
        var list = Array.isArray(skillList) ? skillList.filter(Boolean) : [];
        if (list.length === 0) return Promise.resolve([]);
        var slugs = list.map(function (s) { return s.slug || s.id; }).filter(Boolean);
        var batchPromise;
        if (ctx.store && typeof ctx.store.ensureSkillsBatchLoaded === 'function') {
          batchPromise = Promise.resolve(ctx.store.ensureSkillsBatchLoaded(slugs));
        } else if (ctx.store && typeof ctx.store.ensureSkillFilesLoaded === 'function') {
          batchPromise = Promise.all(list.map(function (s) {
            return Promise.resolve(ctx.store.ensureSkillFilesLoaded(s.id || s.slug));
          }));
        } else {
          batchPromise = Promise.resolve(list);
        }
        return batchPromise.then(function (res) {
          var resList = Array.isArray(res) ? res : (res && Array.isArray(res.skills) ? res.skills : null);
          var latest = getState().skills || [];
          return list.map(function (orig) {
            var fromRes = resList && resList.find(function (item) {
              return item && (item.id === orig.id || item.slug === orig.slug);
            });
            if (fromRes && Array.isArray(fromRes.files) && !hasOffloadedSkillFiles(fromRes)) {
              return fromRes;
            }
            var fromStore = latest.find(function (item) {
              return item && (item.id === orig.id || item.slug === orig.slug);
            });
            return fromStore || fromRes || orig;
          });
        });
      }

      function exportSingleSkillJson(skillIdOrObj) {
        var sk = (skillIdOrObj && typeof skillIdOrObj === 'object')
          ? skillIdOrObj
          : (getState().skills || []).find(function (s) { return s.id === skillIdOrObj || s.slug === skillIdOrObj; });
        if (!sk) return Promise.resolve();
        return ensureOneSkillHydrated(sk).then(function (fullSk) {
          var target = fullSk || sk;
          var payload = {
            schema: 'agent-nexus-skill-package',
            exportedAt: new Date().toISOString(),
            slug: sanitizeSlug(target.slug),
            name: target.name || target.slug,
            version: target.version || '1.0.0',
            description: target.description || '',
            tags: Array.isArray(target.tags) ? target.tags : [],
            hash: target.hash || '',
            fileCount: getSkillFileCount(target),
            files: (target.files || []).map(function (f) {
              return {
                path: f.path,
                encoding: f.encoding === 'base64' ? 'base64' : 'utf8',
                content: String(f.content == null ? '' : f.content)
              };
            })
          };
          var fname = sanitizeSlug(target.slug) + '.skill.json';
          triggerJsonFileDownload(fname, JSON.stringify(payload, null, 2) + '\n');
          ctx.ui.toast('已导出技能归档 ' + fname, 'success');
        }).catch(function (err) {
          ctx.ui.toast('导出技能失败：' + ((err && err.message) || String(err)), 'error');
        });
      }

      /* ---------------- Skill Detail / Editor Slide-Over Drawer ---------------- */

      function openSkillDetailDrawer(skillId, initialTab) {
        var state = getState();
        var sk = (state.skills || []).find(function (s) { return s.id === skillId || s.slug === skillId; });
        if (!sk || !ctx.ui || typeof ctx.ui.openDrawer !== 'function') return;

        var drawerTab = initialTab || 'files'; // 'files' | 'distribute' | 'script'
        var activeFilePath = (sk.files && sk.files[0] && sk.files[0].path) || 'SKILL.md';
        var draftFiles = [];
        var draftDesc = sk.description || '';
        var draftVer = sk.version || '1.0.0';
        var drawerShell = 'bash';
        var loadingFiles = hasOffloadedSkillFiles(sk);
        var loadError = '';
        var drawerClosed = false;

        ctx.ui.openDrawer({
          title: sk.slug,
          subtitle: 'v' + sk.version + ' · SHA256 ' + (sk.hash || '').slice(0, 12),
          width: 600,
          render: function (bodyEl, close) {
            function syncHydratedDraft(loadedSk) {
              sk = loadedSk || sk;
              draftFiles = JSON.parse(JSON.stringify(sk.files || []));
              draftDesc = sk.description || '';
              draftVer = sk.version || '1.0.0';
              if (!draftFiles.some(function (f) { return f.path === activeFilePath; })) {
                activeFilePath = (draftFiles[0] && draftFiles[0].path) || 'SKILL.md';
              }
            }

            function draw() {
              if (drawerClosed) return;
              if (loadingFiles) {
                bodyEl.innerHTML =
                  '<div style="padding:48px 20px;display:flex;flex-direction:column;align-items:center;gap:12px;color:var(--text-secondary);text-align:center">' +
                    '<span class="material-symbols-outlined sk-mg-spin" style="font-size:24px;color:var(--accent)">sync</span>' +
                    '<div style="font-size:13.5px;font-weight:500;color:var(--text-primary)">正在从服务端按需加载完整技能文件…</div>' +
                    '<div class="wb-mono" style="font-size:11.5px;color:var(--text-muted)">' + esc(sk.slug) + ' · ' + getSkillFileCount(sk) + ' 个文件</div>' +
                  '</div>';
                return;
              }
              if (loadError) {
                bodyEl.innerHTML =
                  '<div style="padding:36px 20px;display:flex;flex-direction:column;align-items:center;gap:12px;text-align:center">' +
                    '<span class="material-symbols-outlined" style="font-size:24px;color:var(--rose)">warning</span>' +
                    '<div style="font-size:13.5px;font-weight:500;color:var(--text-primary)">加载技能文件失败</div>' +
                    '<div style="font-size:12px;color:var(--text-secondary)">' + esc(loadError) + '</div>' +
                    '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-dact="retry-hydrate">重试加载</button>' +
                  '</div>';
                var retryBtn = bodyEl.querySelector('[data-dact="retry-hydrate"]');
                if (retryBtn) {
                  retryBtn.addEventListener('click', function () {
                    runHydration();
                  });
                }
                return;
              }

              var curState = getState();
              var readyServers = (curState.servers || []).filter(function (s) { return s.agentState === 'ready'; });
              var dirs = getTargetDirs(curState);
              var activeFile = draftFiles.find(function (f) { return f.path === activeFilePath; }) || draftFiles[0];

              var tabsHtml =
                '<div class="sk-drawer-tabs">' +
                  '<button type="button" class="sk-drawer-tab' + (drawerTab === 'files' ? ' is-active' : '') + '" data-dtab="files">文件与在线编辑</button>' +
                  '<button type="button" class="sk-drawer-tab' + (drawerTab === 'distribute' ? ' is-active' : '') + '" data-dtab="distribute">分发到机器</button>' +
                  '<button type="button" class="sk-drawer-tab' + (drawerTab === 'script' ? ' is-active' : '') + '" data-dtab="script">终端安装脚本</button>' +
                '</div>';

              var contentHtml = '';
              if (drawerTab === 'files') {
                contentHtml =
                  '<div style="display:grid;grid-template-columns:1fr 110px;gap:12px;margin-bottom:14px">' +
                    '<div class="sk-field"><label>简介描述</label><input class="wb-input" id="sk-d-desc" value="' + esc(draftDesc) + '" /></div>' +
                    '<div class="sk-field"><label>版本号</label><input class="wb-input wb-mono" id="sk-d-ver" value="' + esc(draftVer) + '" /></div>' +
                  '</div>' +
                  '<div class="sk-file-pills">' +
                    draftFiles.map(function (f) {
                      return '<button type="button" class="sk-file-pill' + (activeFile && f.path === activeFile.path ? ' is-active' : '') + '" data-dfile="' + esc(f.path) + '">' + esc(f.path) + '</button>';
                    }).join('') +
                    '<button type="button" class="sk-file-pill" data-dact="add-file">+ 新增文件</button>' +
                  '</div>' +
                  (activeFile
                    ? '<textarea class="wb-textarea wb-mono" id="sk-d-editor" rows="16" style="width:100%;font-size:12px;line-height:1.6" spellcheck="false">' + esc(activeFile.content || '') + '</textarea>'
                    : '') +
                  '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:16px;flex-wrap:wrap">' +
                    '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
                      '<button type="button" class="wb-btn wb-btn-sm" data-dact="export-json"><span class="material-symbols-outlined" style="font-size:14px">download</span><span>导出 JSON</span></button>' +
                      (activeFile && activeFile.path.toLowerCase() !== 'skill.md'
                        ? '<button type="button" class="wb-btn wb-btn-danger wb-btn-sm" data-dact="del-file">删除当前文件</button>'
                        : '<span style="font-size:11.5px;color:var(--text-muted)">保存后自动更新 SHA-256 并同步服务端</span>') +
                    '</div>' +
                    '<button type="button" class="wb-btn wb-btn-primary" data-dact="save-files">保存修改</button>' +
                  '</div>';
              } else if (drawerTab === 'distribute') {
                contentHtml =
                  '<div style="display:flex;flex-direction:column;gap:16px">' +
                    '<div>' +
                      '<div style="font-size:12.5px;font-weight:500;color:var(--text-secondary);margin-bottom:8px">一键直写 Windows 本机 + WSL 客户端</div>' +
                      '<button type="button" class="wb-btn wb-btn-primary" data-dact="sync-local-wsl" style="width:100%;justify-content:center">' +
                        '<span class="material-symbols-outlined" style="font-size:16px">devices</span>' +
                        '<span>下发至本机 + WSL</span>' +
                      '</button>' +
                    '</div>' +
                    '<div>' +
                      '<div style="font-size:12.5px;font-weight:500;color:var(--text-secondary);margin-bottom:8px">目标同步目录</div>' +
                      '<div style="display:flex;flex-wrap:wrap;gap:6px">' +
                        dirs.map(function (d) { return '<span class="wb-badge wb-badge-cyan wb-mono">' + esc(d) + '</span>'; }).join('') +
                      '</div>' +
                    '</div>' +
                    '<div>' +
                      '<div style="font-size:12.5px;font-weight:500;color:var(--text-secondary);margin-bottom:8px">推送到本机绑定目录</div>' +
                      '<button type="button" class="wb-btn" data-dact="push-local-now" style="width:100%;justify-content:center">' +
                        '<span class="material-symbols-outlined" style="font-size:16px">laptop_mac</span>' +
                        '<span>' + (localDirHandle ? ('立即写入本机目录：' + esc(localDirName)) : '选择本机 Skills 目录并写入') + '</span>' +
                      '</button>' +
                    '</div>' +
                    '<div>' +
                      '<div style="font-size:12.5px;font-weight:500;color:var(--text-secondary);margin-bottom:8px">推送到远端服务器节点</div>' +
                      (readyServers.length === 0
                        ? '<div style="font-size:12.5px;color:var(--text-muted);padding:14px;border-radius:8px;background:var(--bg-inset)">暂无已就绪远端节点，请先前往「服务器配置」初始化节点或使用上方「下发至本机 + WSL」。</div>'
                        : '<div style="display:flex;flex-direction:column;gap:8px">' +
                            readyServers.map(function (srv) {
                              var rec = sk.syncMap && sk.syncMap[srv.id];
                              var synced = rec && rec.hash === sk.hash;
                              return (
                                '<div style="display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-radius:9px;background:var(--bg-inset);border:1px solid var(--border-subtle)">' +
                                  '<div>' +
                                    '<div style="font-size:13px;font-weight:500;color:var(--text-primary)">' + esc(srv.name) + '</div>' +
                                    '<div class="wb-mono" style="font-size:11px;color:var(--text-muted)">' + esc(srv.host) + ' · ' + (synced ? '已同步' : '待推送') + '</div>' +
                                  '</div>' +
                                  '<button type="button" class="wb-btn wb-btn-sm ' + (synced ? '' : 'wb-btn-primary') + '" data-dact="push-srv" data-srv-id="' + esc(srv.id) + '">' + (synced ? '重新推送' : '立即推送') + '</button>' +
                                '</div>'
                              );
                            }).join('') +
                          '</div>') +
                    '</div>' +
                  '</div>';
              } else {
                var singleBytes = computeSkillsPayloadBytes([sk]);
                var oneScript = (singleBytes > LAZY_SCRIPT_PREVIEW_BYTES || hasOffloadedSkillFiles(sk))
                  ? generateSyncScriptSummaryPreview([sk], dirs, drawerShell, singleBytes)
                  : generateSyncScript([sk], dirs, drawerShell);
                contentHtml =
                  '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px">' +
                    '<div class="wb-segmented">' +
                      '<button type="button" class="wb-segmented-item' + (drawerShell === 'bash' ? ' is-active' : '') + '" data-dshell="bash">Bash (Linux/macOS)</button>' +
                      '<button type="button" class="wb-segmented-item' + (drawerShell === 'powershell' ? ' is-active' : '') + '" data-dshell="powershell">PowerShell (Windows)</button>' +
                    '</div>' +
                    '<button type="button" class="wb-btn wb-btn-primary wb-btn-sm" data-dact="copy-one-script">复制脚本</button>' +
                  '</div>' +
                  '<pre class="sk-script-box" style="max-height:420px">' + esc(oneScript) + '</pre>';
              }

              bodyEl.innerHTML = tabsHtml + contentHtml;

              bodyEl.querySelectorAll('[data-dtab]').forEach(function (b) {
                b.addEventListener('click', function () {
                  captureDraftInputs();
                  drawerTab = b.getAttribute('data-dtab');
                  draw();
                });
              });

              bodyEl.querySelectorAll('[data-dfile]').forEach(function (b) {
                b.addEventListener('click', function () {
                  captureDraftInputs();
                  activeFilePath = b.getAttribute('data-dfile');
                  draw();
                });
              });

              bodyEl.querySelectorAll('[data-dshell]').forEach(function (b) {
                b.addEventListener('click', function () {
                  drawerShell = b.getAttribute('data-dshell');
                  draw();
                });
              });

              bodyEl.querySelectorAll('[data-dact]').forEach(function (b) {
                b.addEventListener('click', function () {
                  var a = b.getAttribute('data-dact');
                  captureDraftInputs();
                  if (a === 'add-file') {
                    var rel = window.prompt('输入新文件相对路径（如 scripts/helper.py 或 references/guide.md）：');
                    if (!rel) return;
                    var cleanRel = rel.trim().replace(/\\/g, '/').replace(/^\/+/, '');
                    if (!isSafeRelativeSkillPath(cleanRel) || shouldSkipSkillPath(cleanRel)) {
                      ctx.ui.toast('路径不合法', 'warning');
                      return;
                    }
                    if (!draftFiles.some(function (f) { return f.path === cleanRel; })) {
                      draftFiles.push({ path: cleanRel, content: '', encoding: 'utf8' });
                    }
                    activeFilePath = cleanRel;
                    draw();
                  } else if (a === 'del-file') {
                    draftFiles = draftFiles.filter(function (f) { return f.path !== activeFilePath; });
                    activeFilePath = (draftFiles[0] && draftFiles[0].path) || 'SKILL.md';
                    draw();
                  } else if (a === 'save-files') {
                    var updated = ctx.store.updateSkill(sk.id, {
                      description: draftDesc,
                      version: draftVer,
                      files: draftFiles
                    });
                    if (updated) {
                      sk = updated;
                      ctx.ui.toast('已保存 Skill「' + sk.slug + '」并更新 SHA-256 (' + sk.hash.slice(0, 7) + ')', 'success');
                      renderAll();
                      draw();
                    }
                  } else if (a === 'export-json') {
                    exportSingleSkillJson(Object.assign({}, sk, {
                      description: draftDesc,
                      version: draftVer,
                      files: draftFiles
                    }));
                  } else if (a === 'sync-local-wsl') {
                    close();
                    openLocalClientSkillSyncModal(ctx, [sk.id]);
                  } else if (a === 'push-local-now') {
                    pushSkillsToLocalDir([sk]).then(function () { renderAll(); draw(); });
                  } else if (a === 'push-srv') {
                    var sid = b.getAttribute('data-srv-id');
                    var srv = getState().servers.find(function (s) { return s.id === sid; });
                    if (srv) {
                      b.disabled = true;
                      ensureOneSkillHydrated(sk).then(function (hydratedSk) {
                        return ctx.adapter.pushSkillsToServer(srv, [hydratedSk || sk], getTargetDirs(getState()));
                      }).then(function () {
                        sk = getState().skills.find(function (s) { return s.id === sk.id; }) || sk;
                        ctx.ui.toast('已推送「' + sk.slug + '」至 ' + srv.name, 'success');
                        renderAll();
                        draw();
                      }).catch(function (err) {
                        ctx.ui.toast('推送失败：' + (err && err.message ? err.message : ''), 'error');
                        draw();
                      });
                    }
                  } else if (a === 'copy-one-script') {
                    ensureOneSkillHydrated(sk).then(function (hydratedSk) {
                      var txt = generateSyncScript([hydratedSk || sk], getTargetDirs(getState()), drawerShell);
                      ctx.ui.copyText(txt, '单 Skill 终端同步脚本已复制');
                    });
                  }
                });
              });
            }

            function captureDraftInputs() {
              var ed = bodyEl.querySelector('#sk-d-editor');
              if (ed) {
                var f = draftFiles.find(function (x) { return x.path === activeFilePath; });
                if (f) f.content = ed.value;
              }
              var dInp = bodyEl.querySelector('#sk-d-desc');
              if (dInp) draftDesc = dInp.value.trim();
              var vInp = bodyEl.querySelector('#sk-d-ver');
              if (vInp) draftVer = vInp.value.trim() || '1.0.0';
            }

            function runHydration() {
              loadingFiles = true;
              loadError = '';
              draw();
              ensureOneSkillHydrated(sk).then(function (loaded) {
                if (drawerClosed) return;
                loadingFiles = false;
                syncHydratedDraft(loaded || sk);
                draw();
              }).catch(function (err) {
                if (drawerClosed) return;
                loadingFiles = false;
                loadError = (err && err.message) || '无法加载完整技能文件内容';
                draw();
              });
            }

            if (loadingFiles) {
              runHydration();
            } else {
              syncHydratedDraft(sk);
              draw();
              // Still ensure store hydration runs cleanly in case any stub exists
              ensureOneSkillHydrated(sk).then(function (loaded) {
                if (drawerClosed || !loaded) return;
                if (loaded !== sk && Array.isArray(loaded.files) && loaded.files.length !== draftFiles.length) {
                  syncHydratedDraft(loaded);
                  draw();
                }
              }).catch(function () {});
            }

            return function onDrawerCleanup() {
              drawerClosed = true;
            };
          }
        });
      }

      var openSkillDrawer = openSkillDetailDrawer;

      /* ---------------- Sync Operations ---------------- */

      async function triggerLocalScan() {
        if (!supportsFsAccess()) {
          ctx.ui.toast('当前浏览器不支持原生目录直读，请在「导入 / 新建」中使用拖拽或选择文件夹导入', 'info', 4000);
          uiState.activeTab = 'import';
          renderAll();
          return;
        }
        try {
          var handle = await window.showDirectoryPicker({ mode: 'readwrite' });
          localDirHandle = handle;
          localDirName = handle.name;
          localScannedSkills = await scanLocalDirectoryHandle(handle, ctx.store);
          var slugs = Object.keys(localScannedSkills);
          var existingSlugs = {};
          (getState().skills || []).forEach(function (s) { existingSlugs[s.slug] = 1; });
          var newCount = 0;
          slugs.forEach(function (slug) {
            if (!existingSlugs[slug]) {
              ctx.store.addSkill(localScannedSkills[slug]);
              newCount++;
            }
          });
          ctx.ui.toast('已扫描本机目录「' + localDirName + '」：发现 ' + slugs.length + ' 个 Skill（新导入 ' + newCount + ' 个）', 'success', 3800);
          renderAll();
        } catch (err) {
          if (err && err.name === 'AbortError') return;
          ctx.ui.toast('扫描本机目录失败：' + (err && err.message ? err.message : ''), 'error');
        }
      }

      async function pushSkillsToLocalDir(skillList) {
        if (!localDirHandle) {
          if (!supportsFsAccess()) {
            ctx.ui.toast('请使用「下发至本机 + WSL」或下方终端脚本同步到本机', 'info');
            return;
          }
          try {
            localDirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
            localDirName = localDirHandle.name;
          } catch (err) {
            if (err && err.name === 'AbortError') return;
            ctx.ui.toast('无法打开本机目录：' + err.message, 'error');
            return;
          }
        }
        try {
          var hydratedList = await ensureSkillsBatchHydrated(skillList);
          for (var i = 0; i < hydratedList.length; i++) {
            await writeSkillToLocalHandle(localDirHandle, hydratedList[i]);
            localScannedSkills[hydratedList[i].slug] = {
              slug: hydratedList[i].slug,
              hash: hydratedList[i].hash,
              files: hydratedList[i].files
            };
          }
          ctx.ui.toast('已将 ' + hydratedList.length + ' 个 Skill 写入本机目录「' + localDirName + '」', 'success');
          renderAll();
        } catch (err) {
          ctx.ui.toast('写入本机目录失败：' + (err && err.message ? err.message : ''), 'error');
        }
      }

      async function scanAllRemoteServers() {
        var state = getState();
        var readyServers = (state.servers || []).filter(function (s) { return s.agentState === 'ready'; });
        if (readyServers.length === 0) {
          ctx.ui.toast('暂无 Agent Ready 状态的远端服务器节点', 'warning');
          return;
        }
        var primaryDir = getTargetDirs(state)[0] || '~/.claude/skills';
        ctx.ui.toast('正在扫描 ' + readyServers.length + ' 台远端节点的 ' + primaryDir + ' ...', 'info', 2200);
        for (var i = 0; i < readyServers.length; i++) {
          var srv = readyServers[i];
          try {
            var res = await ctx.adapter.listRemoteSkills(srv, primaryDir);
            uiState.remoteInventory[srv.id] = { targetDir: primaryDir, skills: res.skills || [] };
            // Update known syncMap hashes
            (res.skills || []).forEach(function (rsk) {
              var localSk = (getState().skills || []).find(function (s) { return s.slug === rsk.slug; });
              if (localSk) {
                ctx.store.upsertSkillSync(localSk.id, srv.id, { hash: rsk.hash, targetDirs: [primaryDir], syncedAt: rsk.updatedAt });
              }
            });
          } catch (err) {
            ctx.ui.toast('扫描 ' + srv.name + ' 失败：' + (err && err.message ? err.message : ''), 'warning');
          }
        }
        renderAll();
        ctx.ui.toast('远端 Skill 目录扫描完成', 'success');
      }

      async function pushBatchToAllMachines(skillList) {
        var state = getState();
        var list = skillList && skillList.length > 0 ? skillList : (state.skills || []);
        if (list.length === 0) {
          ctx.ui.toast('当前没有可同步的 Skill', 'warning');
          return;
        }
        var readyServers = (state.servers || []).filter(function (s) { return s.agentState === 'ready'; });
        var dirs = getTargetDirs(state);
        if (readyServers.length === 0 && !localDirHandle) {
          uiState.activeTab = 'matrix';
          renderAll();
          ctx.ui.toast('请先绑定本机目录、配置远端节点，或直接复制下方终端同步脚本', 'info', 3800);
          return;
        }

        uiState.syncingAll = true;
        renderAll();
        var okNodes = 0;
        try {
          var hydratedList = await ensureSkillsBatchHydrated(list);
          if (localDirHandle) {
            await pushSkillsToLocalDir(hydratedList);
            okNodes++;
          }
          for (var i = 0; i < readyServers.length; i++) {
            try {
              await ctx.adapter.pushSkillsToServer(readyServers[i], hydratedList, dirs);
              okNodes++;
            } catch (err) {
              ctx.ui.toast('推送至 ' + readyServers[i].name + ' 失败：' + (err && err.message ? err.message : ''), 'error');
            }
          }
          if (okNodes > 0) {
            ctx.ui.toast('同步完成：已推送 ' + hydratedList.length + ' 个 Skill 至 ' + okNodes + ' 台机器', 'success');
          }
        } finally {
          uiState.syncingAll = false;
          renderAll();
        }
      }

      function handleImportRawEntries(rawEntries) {
        var grouped = groupFilesIntoSkills(rawEntries);
        if (grouped.length === 0) {
          ctx.ui.toast('未在所选内容中检测到可导入的文件', 'warning');
          return;
        }
        upsertSkillsToStore(ctx.store, grouped);
        ctx.ui.toast('成功导入 ' + grouped.length + ' 个 Skill 至云端资产库', 'success');
        uiState.activeTab = 'library';
        renderAll();
      }

      /* ---------------- Magpie -> Skill Library Import Wizard Modal ---------------- */

      function resolveDefaultMagpieServer() {
        var st = getState();
        var servers = Array.isArray(st.servers) ? st.servers : [];
        return (
          servers.find(function (s) { return s.id === st.activeServerId; }) ||
          servers.find(function (s) { return s.isDefault; }) ||
          servers[0] ||
          null
        );
      }

      function callScanLocalMagpieSkills(deployerUrl) {
        var base = saveMagpieDeployerUrl(deployerUrl);
        if (ctx.adapter && typeof ctx.adapter.scanLocalMagpieSkills === 'function') {
          return ctx.adapter.scanLocalMagpieSkills(base);
        }
        return window.fetch(base + '/api/magpie/local-skills', {
          method: 'GET',
          headers: { Accept: 'application/json' }
        }).then(function (res) {
          if (res.status === 404 && ctx.adapter && typeof ctx.adapter.scanLocalMagpieViaDeployer === 'function') {
            return ctx.adapter.scanLocalMagpieViaDeployer(base);
          }
          return res.json().catch(function () { return {}; }).then(function (data) {
            if (!res.ok || (data && data.ok === false)) {
              throw new Error((data && (data.error || data.message)) || ('本地 Deployer 扫描失败 (HTTP ' + res.status + ')'));
            }
            return data || { ok: true, skills: [] };
          });
        }).catch(function (err) {
          var st = getState();
          if (st && st.settings && st.settings.connectionMode === 'mock') {
            return {
              ok: true,
              magpieDir: '~/.config/magpie',
              skillsDir: '~/.config/magpie/library/skills',
              deviceName: 'Mock-Workstation',
              skippedBinaryOrLargeCount: 0,
              skills: [
                {
                  slug: 'magpie-arch-review',
                  name: 'Magpie Architecture Review',
                  version: '1.2.0',
                  description: '跨模块架构一致性走查、接口契约核验与回归风险评估技能包。',
                  agents: ['claude', 'codex'],
                  tags: ['architecture', 'review'],
                  files: [
                    {
                      path: 'SKILL.md',
                      encoding: 'utf8',
                      content: '---\nname: magpie-arch-review\nversion: 1.2.0\ndescription: 跨模块架构一致性走查、接口契约核验与回归风险评估技能包。\ntags: [architecture, review]\n---\n\n# Magpie Architecture Review\n\n1. 核查数据流向、状态所有权与错误边界。\n2. 输出最小可验证改动清单。\n'
                    },
                    {
                      path: 'references/checklist.md',
                      encoding: 'utf8',
                      content: '# Review Checklist\n- Zero breaking API changes\n- Idempotent state transitions\n'
                    }
                  ]
                },
                {
                  slug: 'tdd-bugfix-playbook',
                  name: 'TDD Bugfix Playbook',
                  version: '1.0.4',
                  description: '先复现最小失败用例再执行根因修复的标准化调试工作流。',
                  agents: ['claude', 'cursor'],
                  tags: ['testing', 'debugging'],
                  files: [
                    {
                      path: 'SKILL.md',
                      encoding: 'utf8',
                      content: '---\nname: tdd-bugfix-playbook\nversion: 1.0.4\ndescription: 先复现最小失败用例再执行根因修复的标准化调试工作流。\ntags: [testing, debugging]\n---\n\n# TDD Bugfix Playbook\n\n1. 构造稳定复现断言。\n2. 定位根因并验证回归。\n'
                    }
                  ]
                }
              ]
            };
          }
          throw new Error(
            (err && err.message && err.message.indexOf('Deployer') !== -1)
              ? err.message
              : ('无法连接本机 Deployer (' + base + ')，请启动 agent-nexus-deployer 或切换至「📂 选择本机 Magpie 目录」免服务导入')
          );
        });
      }

      function callFetchMagpieMasterSnapshot(serverInput) {
        if (ctx.adapter && typeof ctx.adapter.fetchMagpieSnapshot === 'function') {
          return ctx.adapter.fetchMagpieSnapshot(serverInput, 'master');
        }
        return window.fetch('/api/magpie/snapshots/master', {
          method: 'GET',
          headers: { Accept: 'application/json' }
        }).then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (data) {
            if (!res.ok || (data && data.ok === false)) {
              throw new Error((data && (data.error || data.message)) || ('拉取云端 Magpie 主库失败 (HTTP ' + res.status + ')'));
            }
            return data || {};
          });
        });
      }

      function openMagpieSkillImportModal(initialSource) {
        if (!ctx.ui || typeof ctx.ui.openModal !== 'function') return;

        var defaultSrv = resolveDefaultMagpieServer();
        var startSource = (initialSource === 'folder' || initialSource === 'cloud') ? initialSource : 'deployer';

        var mState = {
          source: startSource, // 'deployer' | 'folder' | 'cloud'
          deployerUrl: loadSavedMagpieDeployerUrl(),
          cloudServerId: defaultSrv ? defaultSrv.id : '',
          loading: false,
          loadingText: '',
          errorMsg: '',
          isAutoProbeError: false,
          scanMeta: null, // { label, subLabel, skippedCount }
          discovered: [], // enriched with diffStatus, existingHash
          selectedMap: {},
          searchQuery: '',
          importing: false,
          disposed: false,
          scanSeq: 0
        };

        function buildDiffEnrichedList(rawSkillsList) {
          var existingBySlug = {};
          (getState().skills || []).forEach(function (s) {
            if (s && s.slug) {
              existingBySlug[sanitizeSlug(s.slug)] = s;
            }
          });

          var dedupMap = {};
          (Array.isArray(rawSkillsList) ? rawSkillsList : []).forEach(function (item) {
            var norm = normalizeDiscoveredMagpieSkill(item, ctx.store, null);
            if (!norm) return;
            dedupMap[norm.slug] = norm;
          });

          var enriched = [];
          var nextSelected = {};
          var orderRank = { 'new': 0, 'updated': 1, 'synced': 2 };

          Object.keys(dedupMap).forEach(function (slug) {
            var dsk = dedupMap[slug];
            var existing = existingBySlug[slug];
            var diffStatus = 'new';
            var existingHash = '';

            if (existing) {
              existingHash = existing.hash || '';
              var existingCount = getSkillFileCount(existing);
              if (existingHash && dsk.hash && existingHash === dsk.hash && existingCount === dsk.fileCount) {
                diffStatus = 'synced';
              } else {
                diffStatus = 'updated';
              }
            }

            dsk.diffStatus = diffStatus;
            dsk.existingHash = existingHash;
            nextSelected[slug] = (diffStatus === 'new' || diffStatus === 'updated');
            enriched.push(dsk);
          });

          enriched.sort(function (a, b) {
            var ra = orderRank[a.diffStatus] !== undefined ? orderRank[a.diffStatus] : 9;
            var rb = orderRank[b.diffStatus] !== undefined ? orderRank[b.diffStatus] : 9;
            if (ra !== rb) return ra - rb;
            return a.slug.localeCompare(b.slug);
          });

          mState.discovered = enriched;
          mState.selectedMap = nextSelected;
        }

        function getFilteredDiscovered() {
          var q = mState.searchQuery.trim().toLowerCase();
          if (!q) return mState.discovered;
          return mState.discovered.filter(function (sk) {
            var hay = [
              sk.name,
              sk.slug,
              sk.description,
              (sk.agents || []).join(' '),
              (sk.tags || []).join(' '),
              sk.diffStatus
            ].join(' ').toLowerCase();
            return hay.indexOf(q) !== -1;
          });
        }

        function computeDiffStats() {
          var counts = { total: mState.discovered.length, newCount: 0, updatedCount: 0, syncedCount: 0, selectedCount: 0, selectedBytes: 0 };
          mState.discovered.forEach(function (sk) {
            if (sk.diffStatus === 'new') counts.newCount++;
            else if (sk.diffStatus === 'updated') counts.updatedCount++;
            else counts.syncedCount++;
            if (mState.selectedMap[sk.slug]) {
              counts.selectedCount++;
              counts.selectedBytes += (sk.totalBytes || 0);
            }
          });
          return counts;
        }

        ctx.ui.openModal({
          title: '从 Magpie 导入 Skills 至本方技能库',
          subtitle: '支持本机 Deployer 直连、浏览器目录直读与云端 Magpie 主库提取，自动对比 SHA-256 差异并转换 Agent 标签',
          width: 780,
          render: function (bodyEl, closeModal) {
            bodyEl.innerHTML =
              '<div class="sk-mg-modal">' +
                '<div class="sk-mg-sources" data-mg-sources-slot></div>' +
                '<div data-mg-action-slot></div>' +
                '<div data-mg-status-slot></div>' +
                '<div class="sk-mg-filter-bar" data-mg-filter-bar style="display:none">' +
                  '<div class="sk-mg-search-wrap">' +
                    '<span class="material-symbols-outlined">search</span>' +
                    '<input type="text" class="wb-input" data-mg-search placeholder="搜索 Skill 名称、slug、描述或绑定 Agent (claude / codex)..." autocomplete="off" />' +
                  '</div>' +
                  '<div class="sk-mg-quick-btns">' +
                    '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost" data-mg-sel="all">全选</button>' +
                    '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost" data-mg-sel="changed">仅选新增与更新</button>' +
                    '<button type="button" class="wb-btn wb-btn-sm wb-btn-ghost" data-mg-sel="none">清空</button>' +
                  '</div>' +
                '</div>' +
                '<div data-mg-list-slot></div>' +
                '<div class="sk-mg-footer" data-mg-footer-slot></div>' +
                '<input type="file" data-mg-dir-input webkitdirectory directory multiple style="display:none" />' +
              '</div>';

            var sourcesSlot = bodyEl.querySelector('[data-mg-sources-slot]');
            var actionSlot = bodyEl.querySelector('[data-mg-action-slot]');
            var statusSlot = bodyEl.querySelector('[data-mg-status-slot]');
            var filterBar = bodyEl.querySelector('[data-mg-filter-bar]');
            var searchInput = bodyEl.querySelector('[data-mg-search]');
            var listSlot = bodyEl.querySelector('[data-mg-list-slot]');
            var footerSlot = bodyEl.querySelector('[data-mg-footer-slot]');
            var dirInput = bodyEl.querySelector('[data-mg-dir-input]');

            function renderSourcesSlot() {
              var tabs = [
                {
                  id: 'deployer',
                  icon: 'devices',
                  title: '⚡ 本机 Magpie 直连扫描',
                  sub: 'Deployer 1 键读取 ~/.config/magpie'
                },
                {
                  id: 'folder',
                  icon: 'folder_open',
                  title: '📂 选择本机 Magpie 目录',
                  sub: '零服务依赖，浏览器直接解析目录树'
                },
                {
                  id: 'cloud',
                  icon: 'cloud_download',
                  title: '☁️ 从云端 Magpie 备份主库提取',
                  sub: '从服务端 master 主库提取 library/skills'
                }
              ];
              sourcesSlot.innerHTML = tabs.map(function (t) {
                var active = mState.source === t.id;
                return (
                  '<button type="button" class="sk-mg-src-btn' + (active ? ' is-active' : '') + '" data-mg-source="' + esc(t.id) + '">' +
                    '<div class="sk-mg-src-title">' +
                      '<span class="material-symbols-outlined" style="font-size:16px">' + esc(t.icon) + '</span>' +
                      '<span>' + esc(t.title) + '</span>' +
                    '</div>' +
                    '<div class="sk-mg-src-sub">' + esc(t.sub) + '</div>' +
                  '</button>'
                );
              }).join('');
            }

            function renderActionSlot() {
              if (mState.source === 'deployer') {
                actionSlot.innerHTML =
                  '<div class="sk-mg-action-box">' +
                    '<div class="sk-mg-action-row">' +
                      '<input type="text" class="wb-input wb-mono" data-mg-deployer-url value="' + esc(mState.deployerUrl) + '" placeholder="http://127.0.0.1:17880" />' +
                      '<button type="button" class="wb-btn wb-btn-primary" data-mg-act="scan-deployer"' + (mState.loading ? ' disabled' : '') + '>' +
                        '<span class="material-symbols-outlined' + (mState.loading ? ' sk-mg-spin' : '') + '" style="font-size:15px">sync</span>' +
                        '<span>扫描本机 ~/.config/magpie/library/skills</span>' +
                      '</button>' +
                    '</div>' +
                    '<div style="font-size:11.5px;color:var(--text-muted)">通过本机 Deployer 接口 <code class="wb-mono">/api/magpie/local-skills</code> 读取完整技能目录树与 <code class="wb-mono">library.json</code> 绑定的 Agent 标签。</div>' +
                  '</div>';
                var urlInp = actionSlot.querySelector('[data-mg-deployer-url]');
                if (urlInp) {
                  urlInp.addEventListener('input', function () {
                    mState.deployerUrl = urlInp.value;
                  });
                  urlInp.addEventListener('keydown', function (e) {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      runDeployerScan(false);
                    }
                  });
                }
              } else if (mState.source === 'folder') {
                actionSlot.innerHTML =
                  '<div class="sk-mg-dropzone" data-mg-dropzone>' +
                    '<div style="display:flex;align-items:center;gap:11px;min-width:0;flex:1">' +
                      '<span class="material-symbols-outlined" style="font-size:24px;color:var(--accent)">folder_open</span>' +
                      '<div style="min-width:0">' +
                        '<div style="font-size:13px;font-weight:600;color:var(--text-primary)">选择或拖入本机 ~/.config/magpie（或 library/skills）文件夹</div>' +
                        '<div style="font-size:11.5px;color:var(--text-muted);margin-top:2px">无需启动 Deployer；自动提取 <code class="wb-mono">library/skills/&lt;slug&gt;/**</code> 与 <code class="wb-mono">library.json</code> Agent 绑定，分片异步扫描不卡顿。</div>' +
                      '</div>' +
                    '</div>' +
                    '<button type="button" class="wb-btn wb-btn-primary" data-mg-act="pick-folder"' + (mState.loading ? ' disabled' : '') + '>' +
                      '<span class="material-symbols-outlined" style="font-size:15px">upload</span>' +
                      '<span>选择 Magpie 目录</span>' +
                    '</button>' +
                  '</div>';
                var dz = actionSlot.querySelector('[data-mg-dropzone]');
                if (dz) {
                  dz.addEventListener('dragover', function (e) {
                    e.preventDefault();
                    dz.classList.add('is-dragover');
                  });
                  dz.addEventListener('dragleave', function (e) {
                    if (!dz.contains(e.relatedTarget)) dz.classList.remove('is-dragover');
                  });
                  dz.addEventListener('drop', function (e) {
                    e.preventDefault();
                    dz.classList.remove('is-dragover');
                    runDroppedFolderScan(e.dataTransfer);
                  });
                }
              } else {
                var servers = getState().servers || [];
                var srvOptionsHtml = servers.length > 0
                  ? servers.map(function (srv) {
                      return '<option value="' + esc(srv.id) + '"' + (srv.id === mState.cloudServerId ? ' selected' : '') + '>' + esc(srv.name) + ' (' + esc(srv.host || 'local') + ')</option>';
                    }).join('')
                  : '<option value="">默认主控服务端</option>';

                actionSlot.innerHTML =
                  '<div class="sk-mg-action-box">' +
                    '<div class="sk-mg-action-row">' +
                      '<select class="wb-select" data-mg-cloud-srv' + (servers.length <= 1 ? ' style="max-width:280px"' : '') + '>' + srvOptionsHtml + '</select>' +
                      '<button type="button" class="wb-btn wb-btn-primary" data-mg-act="scan-cloud"' + (mState.loading ? ' disabled' : '') + '>' +
                        '<span class="material-symbols-outlined' + (mState.loading ? ' sk-mg-spin' : '') + '" style="font-size:15px">cloud_download</span>' +
                        '<span>从云端主库 (master) 提取 Skills</span>' +
                      '</button>' +
                    '</div>' +
                    '<div style="font-size:11.5px;color:var(--text-muted)">拉取远端 Magpie 备份仓库 <code class="wb-mono">master</code> 快照，自动识别其中所有 <code class="wb-mono">library/skills/&lt;slug&gt;/**</code> 技能包。</div>' +
                  '</div>';
                var srvSel = actionSlot.querySelector('[data-mg-cloud-srv]');
                if (srvSel) {
                  srvSel.addEventListener('change', function () {
                    mState.cloudServerId = srvSel.value;
                  });
                }
              }
            }

            function renderStatusSlot() {
              if (mState.loading) {
                statusSlot.innerHTML =
                  '<div class="sk-mg-banner is-info">' +
                    '<div style="display:flex;align-items:center;gap:8px">' +
                      '<span class="material-symbols-outlined sk-mg-spin" style="font-size:16px">sync</span>' +
                      '<span>' + esc(mState.loadingText || '正在扫描 Magpie Skills…') + '</span>' +
                    '</div>' +
                  '</div>';
                return;
              }

              if (mState.errorMsg) {
                statusSlot.innerHTML =
                  '<div class="sk-mg-banner is-warn">' +
                    '<div style="display:flex;align-items:center;gap:8px;flex:1;min-width:200px">' +
                      '<span class="material-symbols-outlined" style="font-size:16px">warning</span>' +
                      '<span>' + esc(mState.errorMsg) + '</span>' +
                    '</div>' +
                    (mState.source === 'deployer'
                      ? '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
                          '<button type="button" class="wb-btn wb-btn-sm" data-mg-switch-src="folder"><span class="material-symbols-outlined" style="font-size:14px">folder_open</span><span>改用选择目录</span></button>' +
                          '<button type="button" class="wb-btn wb-btn-sm" data-mg-switch-src="cloud"><span class="material-symbols-outlined" style="font-size:14px">cloud_download</span><span>提取云端主库</span></button>' +
                        '</div>'
                      : '') +
                  '</div>';
                return;
              }

              if (mState.scanMeta && mState.discovered.length > 0) {
                var stats = computeDiffStats();
                statusSlot.innerHTML =
                  '<div class="sk-mg-banner">' +
                    '<div style="display:flex;align-items:center;gap:8px;min-width:0">' +
                      '<span class="material-symbols-outlined" style="font-size:16px;color:var(--emerald)">check_circle</span>' +
                      '<span style="font-weight:500;color:var(--text-primary)">' + esc(mState.scanMeta.label) + '</span>' +
                      (mState.scanMeta.subLabel ? '<span class="wb-mono" style="font-size:11px;color:var(--text-muted)">' + esc(mState.scanMeta.subLabel) + '</span>' : '') +
                    '</div>' +
                    '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
                      '<span class="wb-badge wb-badge-emerald">新增 ' + stats.newCount + '</span>' +
                      '<span class="wb-badge wb-badge-amber">有更新 ' + stats.updatedCount + '</span>' +
                      '<span class="wb-badge wb-badge-neutral">已一致 ' + stats.syncedCount + '</span>' +
                      (mState.scanMeta.skippedCount > 0
                        ? '<span style="font-size:11px;color:var(--text-muted)">已过滤 ' + mState.scanMeta.skippedCount + ' 个二进制/大文件</span>'
                        : '') +
                    '</div>' +
                  '</div>';
                return;
              }

              statusSlot.innerHTML = '';
            }

            function renderListAndFooter() {
              filterBar.style.display = mState.discovered.length > 0 ? '' : 'none';
              var stats = computeDiffStats();

              if (mState.loading && mState.discovered.length === 0) {
                listSlot.innerHTML = '';
              } else if (mState.discovered.length === 0) {
                var emptyHint = mState.source === 'folder'
                  ? '点击上方「选择 Magpie 目录」，选取本机 ~/.config/magpie 或 ~/.config/magpie/library/skills 即可开始解析。'
                  : (mState.source === 'cloud'
                      ? '当前云端 Magpie 主库 (master) 快照中暂未发现 library/skills/<slug>/ 技能文件；请先将含 Skills 的设备快照合入主库，或切换至本机扫描 / 本地目录导入。'
                      : '点击上方「扫描本机 ~/.config/magpie/library/skills」或切换至目录选择即可导入 Magpie 技能包。');
                listSlot.innerHTML =
                  '<div class="sk-mg-empty">' +
                    '<span class="material-symbols-outlined" style="font-size:24px;color:var(--text-muted)">extension</span>' +
                    '<div style="font-weight:600;color:var(--text-primary)">' + (mState.scanMeta ? '未检测到可导入的 Magpie Skills' : '等待扫描 Magpie 技能源') + '</div>' +
                    '<div style="max-width:520px;line-height:1.55">' + esc(emptyHint) + '</div>' +
                  '</div>';
              } else {
                var visible = getFilteredDiscovered();
                if (visible.length === 0) {
                  listSlot.innerHTML =
                    '<div class="sk-mg-empty" style="padding:22px 16px">' +
                      '<span class="material-symbols-outlined" style="font-size:20px;color:var(--text-muted)">search</span>' +
                      '<div>没有匹配「' + esc(mState.searchQuery) + '」的 Magpie Skill</div>' +
                    '</div>';
                } else {
                  listSlot.innerHTML =
                    '<div class="sk-mg-list">' +
                      visible.map(function (sk) {
                        var checked = Boolean(mState.selectedMap[sk.slug]);
                        var badgeHtml = sk.diffStatus === 'new'
                          ? '<span class="wb-badge wb-badge-emerald">新增</span>'
                          : (sk.diffStatus === 'updated'
                              ? '<span class="wb-badge wb-badge-amber">有更新</span>'
                              : '<span class="wb-badge wb-badge-neutral">已一致</span>');

                        var hashNote = sk.diffStatus === 'updated' && sk.existingHash
                          ? (sk.existingHash.slice(0, 7) + ' → ' + (sk.hash || '').slice(0, 7))
                          : (sk.hash || '').slice(0, 7);

                        var agentSet = {};
                        (sk.agents || []).forEach(function (a) { agentSet[a.toLowerCase()] = 1; });

                        var tagPills = ['<span class="sk-mg-tag is-source">magpie</span>'];
                        (sk.agents || []).forEach(function (ag) {
                          tagPills.push('<span class="sk-mg-tag is-agent">' + esc(ag) + '</span>');
                        });
                        (sk.tags || []).forEach(function (tg) {
                          var low = String(tg || '').toLowerCase();
                          if (low === 'magpie' || agentSet[low]) return;
                          tagPills.push('<span class="sk-mg-tag">' + esc(tg) + '</span>');
                        });

                        return (
                          '<div class="sk-mg-row' + (checked ? ' is-checked' : '') + '" data-mg-row-slug="' + esc(sk.slug) + '">' +
                            '<input type="checkbox" data-mg-check="' + esc(sk.slug) + '"' + (checked ? ' checked' : '') + ' />' +
                            '<div class="sk-mg-row-main">' +
                              '<div class="sk-mg-row-top">' +
                                '<div class="sk-mg-row-title-group">' +
                                  '<span class="sk-mg-row-name">' + esc(sk.name || sk.slug) + '</span>' +
                                  (sk.name && sk.name !== sk.slug ? '<span class="sk-mg-row-slug">' + esc(sk.slug) + '</span>' : '') +
                                  '<span class="sk-mg-row-slug">v' + esc(sk.version || '1.0.0') + '</span>' +
                                  badgeHtml +
                                '</div>' +
                                '<span class="sk-mg-row-meta">' + sk.fileCount + ' files · ' + esc(formatSkillKB(sk.totalBytes)) + (hashNote ? (' · ' + esc(hashNote)) : '') + '</span>' +
                              '</div>' +
                              '<div class="sk-mg-row-desc">' + esc(sk.description || ('包含 SKILL.md 等 ' + sk.fileCount + ' 个技能文件')) + '</div>' +
                              '<div class="sk-mg-row-tags">' + tagPills.join('') + '</div>' +
                            '</div>' +
                          '</div>'
                        );
                      }).join('') +
                    '</div>';
                }
              }

              var disableImport = stats.selectedCount === 0 || mState.loading || mState.importing;
              footerSlot.innerHTML =
                '<div style="font-size:12px;color:var(--text-secondary)">' +
                  (stats.total > 0
                    ? ('已选 <strong style="color:var(--text-primary)">' + stats.selectedCount + '</strong> / ' + stats.total + ' 个 Skills · 共 <span class="wb-mono">' + esc(formatSkillKB(stats.selectedBytes)) + '</span>')
                    : '支持将 Magpie 技能一键纳管至本方技能库并分发到多台机器') +
                '</div>' +
                '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
                  '<button type="button" class="wb-btn wb-btn-ghost" data-mg-act="close">取消</button>' +
                  '<button type="button" class="wb-btn wb-btn-primary" data-mg-act="confirm-import"' + (disableImport ? ' disabled' : '') + '>' +
                    '<span>📥 导入已选 ' + stats.selectedCount + ' 个 Skills 至本方技能库</span>' +
                  '</button>' +
                '</div>';
            }

            function refreshModalAll() {
              if (mState.disposed) return;
              renderSourcesSlot();
              renderActionSlot();
              renderStatusSlot();
              renderListAndFooter();
            }

            function runDeployerScan(isSilentAutoProbe) {
              var seq = ++mState.scanSeq;
              var cleanUrl = saveMagpieDeployerUrl(mState.deployerUrl);
              mState.deployerUrl = cleanUrl;
              mState.loading = true;
              mState.loadingText = '正在通过本机 Deployer (' + cleanUrl + ') 扫描 ~/.config/magpie/library/skills …';
              mState.errorMsg = '';
              refreshModalAll();

              callScanLocalMagpieSkills(cleanUrl).then(function (res) {
                if (mState.disposed || seq !== mState.scanSeq) return;
                mState.loading = false;
                var rawList = [];
                if (res && Array.isArray(res.skills)) {
                  rawList = res.skills;
                } else if (res && Array.isArray(res.files)) {
                  rawList = extractMagpieSkillsFromFileEntries(res.files, ctx.store, {
                    allowDirectSkillFolders: false,
                    includeInlineLibrarySkills: true
                  }).skills;
                }
                buildDiffEnrichedList(rawList);
                var devLabel = (res && res.deviceName) ? (res.deviceName + ' · ') : '';
                var dirPath = (res && (res.skillsDir || res.magpieDir || res.configDir)) || '~/.config/magpie/library/skills';
                mState.scanMeta = {
                  label: '本机 Magpie 扫描完成（发现 ' + mState.discovered.length + ' 个 Skills）',
                  subLabel: devLabel + dirPath,
                  skippedCount: Number(res && res.skippedBinaryOrLargeCount) || 0
                };
                refreshModalAll();
              }).catch(function (err) {
                if (mState.disposed || seq !== mState.scanSeq) return;
                mState.loading = false;
                mState.discovered = [];
                mState.selectedMap = {};
                mState.scanMeta = null;
                mState.errorMsg = (err && err.message) || '无法连接本机 Deployer';
                if (!isSilentAutoProbe) {
                  ctx.ui.toast(mState.errorMsg, 'warning', 3600);
                }
                refreshModalAll();
              });
            }

            function runBrowserFolderFilesScan(fileList) {
              if (!fileList || !fileList.length) return;
              var seq = ++mState.scanSeq;
              mState.loading = true;
              mState.loadingText = '正在解析本地 Magpie 目录树（共 ' + fileList.length + ' 个文件项）…';
              mState.errorMsg = '';
              refreshModalAll();

              scanBrowserMagpieFileList(
                fileList,
                ctx.store,
                function onProgress(done, total) {
                  if (mState.disposed || seq !== mState.scanSeq) return;
                  mState.loadingText = '正在读取技能文件 (' + done + ' / ' + total + ')…';
                  renderStatusSlot();
                },
                function isCancelled() {
                  return mState.disposed || seq !== mState.scanSeq;
                }
              ).then(function (res) {
                if (!res || mState.disposed || seq !== mState.scanSeq) return;
                mState.loading = false;
                buildDiffEnrichedList(res.skills || []);
                mState.scanMeta = {
                  label: '本地目录解析完成（发现 ' + mState.discovered.length + ' 个 Skills）',
                  subLabel: res.dirLabel || '本地 Magpie 目录',
                  skippedCount: Number(res.skippedBinaryOrLargeCount) || 0
                };
                refreshModalAll();
              }).catch(function (err) {
                if (mState.disposed || seq !== mState.scanSeq) return;
                mState.loading = false;
                mState.errorMsg = '解析所选目录失败：' + ((err && err.message) || String(err));
                refreshModalAll();
              });
            }

            function runDroppedFolderScan(dataTransfer) {
              if (!dataTransfer) return;
              if (dataTransfer.files && dataTransfer.files.length > 0 && (!dataTransfer.items || !dataTransfer.items[0] || typeof dataTransfer.items[0].webkitGetAsEntry !== 'function')) {
                runBrowserFolderFilesScan(dataTransfer.files);
                return;
              }
              var seq = ++mState.scanSeq;
              mState.loading = true;
              mState.loadingText = '正在读取拖入的 Magpie 目录结构…';
              mState.errorMsg = '';
              refreshModalAll();

              collectDroppedFiles(dataTransfer).then(function (rawEntries) {
                if (mState.disposed || seq !== mState.scanSeq) return;
                mState.loading = false;
                var normalized = (rawEntries || []).map(function (e) {
                  return { path: e.relPath, content: e.content, encoding: 'utf8' };
                });
                var extracted = extractMagpieSkillsFromFileEntries(normalized, ctx.store, {
                  allowDirectSkillFolders: true,
                  includeInlineLibrarySkills: true
                });
                buildDiffEnrichedList(extracted.skills || []);
                mState.scanMeta = {
                  label: '拖入目录解析完成（发现 ' + mState.discovered.length + ' 个 Skills）',
                  subLabel: '拖拽目录导入',
                  skippedCount: 0
                };
                refreshModalAll();
              }).catch(function (err) {
                if (mState.disposed || seq !== mState.scanSeq) return;
                mState.loading = false;
                mState.errorMsg = '读取拖入目录失败：' + ((err && err.message) || String(err));
                refreshModalAll();
              });
            }

            function runCloudMasterScan() {
              var seq = ++mState.scanSeq;
              var servers = getState().servers || [];
              var targetSrv = servers.find(function (s) { return s.id === mState.cloudServerId; }) || resolveDefaultMagpieServer();
              mState.loading = true;
              mState.loadingText = '正在从云端 Magpie 备份主库 (master) 拉取并提取 Skills …';
              mState.errorMsg = '';
              refreshModalAll();

              callFetchMagpieMasterSnapshot(targetSrv).then(function (res) {
                if (mState.disposed || seq !== mState.scanSeq) return;
                mState.loading = false;
                var snap = (res && res.snapshot && typeof res.snapshot === 'object') ? res.snapshot : (res || {});
                var rawFiles = Array.isArray(snap.files)
                  ? snap.files
                  : (Array.isArray(res && res.files) ? res.files : null);

                if (!rawFiles) {
                  var fMap = snap.fileMap || (res && res.fileMap);
                  if (fMap && typeof fMap === 'object') {
                    rawFiles = Object.keys(fMap).map(function (k) {
                      var val = fMap[k];
                      if (val && typeof val === 'object' && val.content !== undefined) {
                        return { path: k, content: val.content, encoding: val.encoding || 'utf8' };
                      }
                      return { path: k, content: String(val == null ? '' : val), encoding: 'utf8' };
                    });
                  }
                }

                var extractedSkills = Array.isArray(snap.skills)
                  ? snap.skills
                  : extractMagpieSkillsFromFileEntries(rawFiles || [], ctx.store, {
                      allowDirectSkillFolders: false,
                      includeInlineLibrarySkills: true
                    }).skills;

                buildDiffEnrichedList(extractedSkills);
                var revText = snap.revision ? ('rev ' + snap.revision) : 'master';
                mState.scanMeta = {
                  label: '云端 Magpie 主库提取完成（发现 ' + mState.discovered.length + ' 个 Skills）',
                  subLabel: ((targetSrv && targetSrv.name) ? (targetSrv.name + ' · ') : '') + 'master (' + revText + ')',
                  skippedCount: 0
                };
                refreshModalAll();
              }).catch(function (err) {
                if (mState.disposed || seq !== mState.scanSeq) return;
                mState.loading = false;
                mState.discovered = [];
                mState.selectedMap = {};
                mState.scanMeta = null;
                mState.errorMsg = (err && err.message) || '从云端 Magpie 主库提取失败';
                refreshModalAll();
              });
            }

            function switchSource(nextSrc) {
              if (!nextSrc || mState.source === nextSrc) return;
              mState.scanSeq++;
              mState.source = nextSrc;
              mState.loading = false;
              mState.errorMsg = '';
              mState.discovered = [];
              mState.selectedMap = {};
              mState.scanMeta = null;
              mState.searchQuery = '';
              if (searchInput) searchInput.value = '';
              refreshModalAll();
              if (nextSrc === 'deployer') {
                runDeployerScan(true);
              } else if (nextSrc === 'cloud') {
                runCloudMasterScan();
              }
            }

            function confirmBatchImport() {
              if (mState.importing || mState.loading) return;
              var selectedPayloads = mState.discovered
                .filter(function (sk) { return Boolean(mState.selectedMap[sk.slug]); })
                .map(function (sk) {
                  return {
                    slug: sk.slug,
                    name: sk.name || sk.slug,
                    version: sk.version || '1.0.0',
                    description: sk.description || '',
                    tags: sk.tags || ['magpie'],
                    files: sk.files || []
                  };
                });

              if (selectedPayloads.length === 0) {
                ctx.ui.toast('请至少勾选 1 个需要导入的 Magpie Skill', 'info');
                return;
              }

              mState.importing = true;
              renderListAndFooter();

              try {
                upsertSkillsToStore(ctx.store, selectedPayloads);
                closeModal();
                uiState.activeTab = 'library';
                renderAll();
                ctx.ui.toast('已从 Magpie 导入 ' + selectedPayloads.length + ' 个 Skills 至本方技能库，已自动同步至服务端', 'success', 4000);
              } catch (err) {
                mState.importing = false;
                renderListAndFooter();
                ctx.ui.toast('导入失败：' + ((err && err.message) || String(err)), 'error');
              }
            }

            // IME-safe search filter binding
            if (searchInput) {
              var flushModalSearch = function () {
                mState.searchQuery = searchInput.value || '';
                renderListAndFooter();
              };
              searchInput.addEventListener('input', function (e) {
                mState.searchQuery = searchInput.value || '';
                if (e && e.isComposing) return;
                flushModalSearch();
              });
              searchInput.addEventListener('compositionend', function () {
                flushModalSearch();
              });
            }

            if (dirInput) {
              dirInput.addEventListener('change', function () {
                if (!dirInput.files || !dirInput.files.length) return;
                var picked = Array.prototype.slice.call(dirInput.files);
                dirInput.value = '';
                runBrowserFolderFilesScan(picked);
              });
            }

            bodyEl.addEventListener('click', function (ev) {
              var t = ev.target;
              if (!t) return;

              var srcBtn = t.closest('[data-mg-source]');
              if (srcBtn) {
                switchSource(srcBtn.getAttribute('data-mg-source'));
                return;
              }

              var switchBtn = t.closest('[data-mg-switch-src]');
              if (switchBtn) {
                switchSource(switchBtn.getAttribute('data-mg-switch-src'));
                return;
              }

              var selBtn = t.closest('[data-mg-sel]');
              if (selBtn) {
                var mode = selBtn.getAttribute('data-mg-sel');
                if (mode === 'all') {
                  var targets = mState.searchQuery.trim() ? getFilteredDiscovered() : mState.discovered;
                  targets.forEach(function (sk) { mState.selectedMap[sk.slug] = true; });
                } else if (mode === 'changed') {
                  mState.discovered.forEach(function (sk) {
                    mState.selectedMap[sk.slug] = (sk.diffStatus === 'new' || sk.diffStatus === 'updated');
                  });
                } else if (mode === 'none') {
                  mState.selectedMap = {};
                }
                renderListAndFooter();
                return;
              }

              var actBtn = t.closest('[data-mg-act]');
              if (actBtn) {
                var act = actBtn.getAttribute('data-mg-act');
                if (act === 'scan-deployer') {
                  runDeployerScan(false);
                } else if (act === 'pick-folder') {
                  if (dirInput) dirInput.click();
                } else if (act === 'scan-cloud') {
                  runCloudMasterScan();
                } else if (act === 'confirm-import') {
                  confirmBatchImport();
                } else if (act === 'close') {
                  closeModal();
                }
                return;
              }

              var checkEl = t.closest('[data-mg-check]');
              if (checkEl) {
                var cSlug = checkEl.getAttribute('data-mg-check');
                mState.selectedMap[cSlug] = Boolean(checkEl.checked);
                renderListAndFooter();
                return;
              }

              var rowEl = t.closest('[data-mg-row-slug]');
              if (rowEl) {
                var rSlug = rowEl.getAttribute('data-mg-row-slug');
                mState.selectedMap[rSlug] = !mState.selectedMap[rSlug];
                renderListAndFooter();
              }
            });

            refreshModalAll();
            if (mState.source === 'deployer') {
              runDeployerScan(true);
            } else if (mState.source === 'cloud') {
              runCloudMasterScan();
            }

            return function onModalCleanup() {
              mState.disposed = true;
              mState.scanSeq++;
            };
          }
        });
      }

      /* ---------------- 1-Click Windows + WSL Local Multi-Client Sync Modal ---------------- */

      function callDiscoverLocalClients(deployerUrl) {
        var base = saveMagpieDeployerUrl(deployerUrl);
        if (ctx.adapter && typeof ctx.adapter.discoverLocalClients === 'function') {
          return ctx.adapter.discoverLocalClients(base);
        }
        return window.fetch(base + '/api/local-clients/discover', {
          method: 'GET',
          headers: { Accept: 'application/json' }
        }).then(
          function (res) {
            return res.json().catch(function () { return {}; }).then(function (data) {
              if (!res.ok || (data && data.ok === false)) {
                throw new Error((data && (data.error || data.message)) || ('探测本地客户端失败 (HTTP ' + res.status + ')'));
              }
              return Object.assign({ ok: true, deployerUrl: base }, data || {});
            });
          },
          function () {
            var st = getState();
            var isLive = Boolean(st && st.settings && st.settings.connectionMode === 'live');
            if (!isLive) {
              return {
                ok: true,
                hostName: 'Desktop-Win11',
                platform: 'win32',
                wslDistros: ['Rocky-EDA'],
                targets: [
                  { id: 'win:claude', env: 'windows', distro: null, client: 'claude', clientName: 'Claude Code', skillsDir: 'C:\\Users\\dev\\.claude\\skills', detected: true, existingSkillsCount: 4 },
                  { id: 'win:codex', env: 'windows', distro: null, client: 'codex', clientName: 'Codex', skillsDir: 'C:\\Users\\dev\\.codex\\skills', detected: true, existingSkillsCount: 3 },
                  { id: 'win:antigravity', env: 'windows', distro: null, client: 'antigravity', clientName: 'Antigravity', skillsDir: 'C:\\Users\\dev\\.gemini\\config\\skills', detected: true, existingSkillsCount: 2 },
                  { id: 'win:cursor', env: 'windows', distro: null, client: 'cursor', clientName: 'Cursor', skillsDir: 'C:\\Users\\dev\\.cursor\\skills', detected: false, existingSkillsCount: 0 },
                  { id: 'win:agents', env: 'windows', distro: null, client: 'agents', clientName: '通用 .agents', skillsDir: 'C:\\Users\\dev\\.agents\\skills', detected: true, existingSkillsCount: 2 },
                  { id: 'wsl:Rocky-EDA:eda:claude', env: 'wsl', distro: 'Rocky-EDA', user: 'eda', client: 'claude', clientName: 'Claude Code', skillsDir: '\\\\wsl.localhost\\Rocky-EDA\\home\\eda\\.claude\\skills', detected: true, existingSkillsCount: 3 },
                  { id: 'wsl:Rocky-EDA:eda:codex', env: 'wsl', distro: 'Rocky-EDA', user: 'eda', client: 'codex', clientName: 'Codex', skillsDir: '\\\\wsl.localhost\\Rocky-EDA\\home\\eda\\.codex\\skills', detected: true, existingSkillsCount: 2 }
                ]
              };
            }
            throw new Error('请先在本机启动 agent-nexus-deployer.exe（默认监听 127.0.0.1:17880），即可免选目录一键直写 Windows 本机与全部 WSL 发行版客户端。');
          }
        );
      }

      function callSyncToLocalClients(deployerUrl, payload) {
        var base = saveMagpieDeployerUrl(deployerUrl);
        if (ctx.adapter && typeof ctx.adapter.syncToLocalClients === 'function') {
          return ctx.adapter.syncToLocalClients(base, payload);
        }
        return window.fetch(base + '/api/local-clients/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json'
          },
          body: JSON.stringify(payload || {})
        }).then(
          function (res) {
            return res.json().catch(function () { return {}; }).then(function (data) {
              if (!res.ok || (data && data.ok === false)) {
                throw new Error((data && (data.error || data.message)) || ('写入本地客户端失败 (HTTP ' + res.status + ')'));
              }
              return Object.assign({ ok: true }, data || {});
            });
          },
          function () {
            var st = getState();
            var isLive = Boolean(st && st.settings && st.settings.connectionMode === 'live');
            if (!isLive) {
              var tIds = Array.isArray(payload && payload.targetIds) ? payload.targetIds : [];
              var skArr = Array.isArray(payload && payload.skills) ? payload.skills : [];
              var fCnt = skArr.reduce(function (acc, s) { return acc + ((s && Array.isArray(s.files)) ? s.files.length : 0); }, 0);
              return {
                ok: true,
                syncedAt: new Date().toISOString(),
                results: tIds.map(function (tid) {
                  var isWsl = tid.indexOf('wsl:') === 0;
                  var parts = tid.split(':');
                  return {
                    targetId: tid,
                    label: tid,
                    env: isWsl ? 'wsl' : 'windows',
                    distro: isWsl ? (parts[1] || 'WSL') : null,
                    skillsWritten: skArr.length,
                    filesWritten: fCnt,
                    status: 'ok'
                  };
                })
              };
            }
            throw new Error('无法连接本机 Deployer (' + base + ')，请确认 agent-nexus-deployer.exe 已在当前电脑启动');
          }
        );
      }

      function openLocalClientSkillSyncModal(modalCtx, preselectedSkillIds) {
        var activeCtx = modalCtx || ctx;
        if (!activeCtx || !activeCtx.ui || typeof activeCtx.ui.openModal !== 'function') return;

        var allSkills = (getState().skills || []).slice();
        var preSet = {};
        var hasPreselected = false;
        if (Array.isArray(preselectedSkillIds) && preselectedSkillIds.length > 0) {
          preselectedSkillIds.forEach(function (idOrSlug) {
            if (idOrSlug) {
              preSet[String(idOrSlug)] = true;
              hasPreselected = true;
            }
          });
        }

        var selectedSkillMap = {};
        allSkills.forEach(function (sk) {
          if (!sk) return;
          if (hasPreselected) {
            if (preSet[sk.id] || preSet[sk.slug]) {
              selectedSkillMap[sk.slug] = true;
            }
          } else {
            selectedSkillMap[sk.slug] = true;
          }
        });
        if (hasPreselected && Object.keys(selectedSkillMap).length === 0) {
          allSkills.forEach(function (sk) {
            if (sk && sk.slug) selectedSkillMap[sk.slug] = true;
          });
        }

        var lcState = {
          deployerUrl: loadSavedMagpieDeployerUrl(),
          discovering: false,
          syncing: false,
          errorMsg: '',
          hostName: '',
          targets: [],
          selectedTargets: {},
          skillSearch: '',
          syncResult: null,
          disposed: false,
          probeSeq: 0
        };

        function getFilteredSkills() {
          var q = lcState.skillSearch.trim().toLowerCase();
          if (!q) return allSkills;
          return allSkills.filter(function (sk) {
            var hay = [sk.name, sk.slug, sk.description, (sk.tags || []).join(' ')].join(' ').toLowerCase();
            return hay.indexOf(q) !== -1;
          });
        }

        function groupTargets(targets) {
          var groups = [];
          var groupMap = {};
          (Array.isArray(targets) ? targets : []).forEach(function (t) {
            if (!t || !t.id) return;
            var gTitle = formatLocalClientGroupTitle(t);
            if (!groupMap[gTitle]) {
              groupMap[gTitle] = { title: gTitle, env: t.env || 'windows', distro: t.distro || '', items: [] };
              groups.push(groupMap[gTitle]);
            }
            groupMap[gTitle].items.push(t);
          });
          return groups;
        }

        activeCtx.ui.openModal({
          title: '本机 + WSL 多客户端一键直写',
          subtitle: '通过本机 Deployer 桥接器自动探测 Windows 宿主机与全部 WSL 发行版中的 AI 客户端目录，一键无损写入。',
          width: 840,
          render: function (bodyEl, closeModal) {
            bodyEl.innerHTML =
              '<div class="sk-lc-modal">' +
                '<div class="sk-lc-bridge-bar">' +
                  '<span class="material-symbols-outlined" style="font-size:17px;color:var(--accent)">devices</span>' +
                  '<input type="text" class="wb-input wb-mono" data-lc-url value="' + esc(lcState.deployerUrl) + '" placeholder="http://127.0.0.1:17880" />' +
                  '<button type="button" class="wb-btn wb-btn-sm" data-lc-act="probe">' +
                    '<span class="material-symbols-outlined" data-lc-probe-icon style="font-size:15px">refresh</span>' +
                    '<span>重新探测</span>' +
                  '</button>' +
                  '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" onclick="window.MCPRelay&&window.MCPRelay.pairLocalBridge&&window.MCPRelay.pairLocalBridge(this.parentElement.querySelector(\'[data-lc-url]\').value)">' +
                    '<span class="material-symbols-outlined" style="font-size:15px">verified_user</span>' +
                    '<span>一键授权当前网页</span>' +
                  '</button>' +
                  '<a class="wb-btn wb-btn-ghost wb-btn-sm" href="/downloads/agent-nexus-deployer.exe" download="agent-nexus-deployer.exe" style="text-decoration:none">' +
                    '<span class="material-symbols-outlined" style="font-size:15px">download</span>' +
                    '<span>下载本机助手 EXE</span>' +
                  '</a>' +
                  '<span data-lc-bridge-badge></span>' +
                '</div>' +

                '<div data-lc-banner-slot></div>' +

                '<div class="sk-lc-split">' +
                  '<div class="sk-lc-col">' +
                    '<div class="sk-lc-col-head">' +
                      '<span class="sk-lc-col-title">' +
                        '<span class="material-symbols-outlined" style="font-size:15px;color:var(--accent)">laptop_mac</span>' +
                        '<span>目标客户端环境</span>' +
                      '</span>' +
                      '<div style="display:inline-flex;gap:4px;flex-wrap:wrap">' +
                        '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-lc-tsel="detected" style="height:24px;padding:0 7px;font-size:11px">全选已探测环境</button>' +
                        '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-lc-tsel="all" style="height:24px;padding:0 7px;font-size:11px">全选</button>' +
                        '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-lc-tsel="none" style="height:24px;padding:0 7px;font-size:11px">清空</button>' +
                      '</div>' +
                    '</div>' +
                    '<div class="sk-lc-scroll" data-lc-targets-slot></div>' +
                  '</div>' +

                  '<div class="sk-lc-col">' +
                    '<div class="sk-lc-col-head">' +
                      '<span class="sk-lc-col-title">' +
                        '<span class="material-symbols-outlined" style="font-size:15px;color:var(--accent)">auto_awesome</span>' +
                        '<span>选择要下发的技能</span>' +
                      '</span>' +
                      '<div style="display:inline-flex;gap:4px">' +
                        '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-lc-ssel="all" style="height:24px;padding:0 7px;font-size:11px">全选</button>' +
                        '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" data-lc-ssel="none" style="height:24px;padding:0 7px;font-size:11px">清空</button>' +
                      '</div>' +
                    '</div>' +
                    '<div class="sk-mg-search-wrap" style="min-width:0">' +
                      '<span class="material-symbols-outlined">search</span>' +
                      '<input type="text" class="wb-input" data-lc-skill-search placeholder="搜索技能名称、标识或标签..." autocomplete="off" />' +
                    '</div>' +
                    '<div class="sk-lc-scroll" style="max-height:262px" data-lc-skills-slot></div>' +
                  '</div>' +
                '</div>' +

                '<div class="sk-mg-footer" data-lc-footer-slot></div>' +
              '</div>';

            var urlInput = bodyEl.querySelector('[data-lc-url]');
            var probeIcon = bodyEl.querySelector('[data-lc-probe-icon]');
            var bridgeBadgeSlot = bodyEl.querySelector('[data-lc-bridge-badge]');
            var bannerSlot = bodyEl.querySelector('[data-lc-banner-slot]');
            var targetsSlot = bodyEl.querySelector('[data-lc-targets-slot]');
            var skillsSlot = bodyEl.querySelector('[data-lc-skills-slot]');
            var skillSearchInput = bodyEl.querySelector('[data-lc-skill-search]');
            var footerSlot = bodyEl.querySelector('[data-lc-footer-slot]');

            function getSelectedTargetIds() {
              return lcState.targets
                .filter(function (t) { return Boolean(t && lcState.selectedTargets[t.id]); })
                .map(function (t) { return t.id; });
            }

            function getSelectedSkills() {
              return allSkills.filter(function (sk) {
                return Boolean(sk && selectedSkillMap[sk.slug]);
              });
            }

            function renderBridgeHeader() {
              if (probeIcon) {
                probeIcon.classList.toggle('sk-mg-spin', lcState.discovering);
              }
              if (!bridgeBadgeSlot) return;
              if (lcState.discovering) {
                bridgeBadgeSlot.innerHTML = '<span class="wb-badge wb-badge-cyan">探测中…</span>';
              } else if (lcState.errorMsg && lcState.targets.length === 0) {
                bridgeBadgeSlot.innerHTML = '<span class="wb-badge wb-badge-amber">未检测到本机桥接器</span>';
              } else if (lcState.targets.length > 0) {
                bridgeBadgeSlot.innerHTML = '<span class="wb-badge wb-badge-emerald">本机桥接器已连接' + (lcState.hostName ? (' · ' + esc(lcState.hostName)) : '') + '</span>';
              } else {
                bridgeBadgeSlot.innerHTML = '';
              }
            }

            function renderBanner() {
              if (!bannerSlot) return;
              if (lcState.errorMsg) {
                bannerSlot.innerHTML =
                  '<div class="sk-mg-banner is-warn">' +
                    '<div style="display:flex;align-items:center;gap:8px;flex:1">' +
                      '<span class="material-symbols-outlined" style="font-size:16px">warning</span>' +
                      '<span>' + esc(lcState.errorMsg) + '</span>' +
                    '</div>' +
                  '</div>';
                return;
              }
              if (lcState.syncResult && Array.isArray(lcState.syncResult.results)) {
                var resList = lcState.syncResult.results;
                var errCount = resList.filter(function (r) { return r && r.status === 'error'; }).length;
                var targetLookup = {};
                lcState.targets.forEach(function (t) { if (t && t.id) targetLookup[t.id] = t; });

                bannerSlot.innerHTML =
                  '<div class="sk-lc-res-box' + (errCount > 0 ? ' is-warn' : '') + '">' +
                    '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
                      '<div style="display:flex;align-items:center;gap:7px;font-size:12.5px;font-weight:600;color:var(--text-primary)">' +
                        '<span class="material-symbols-outlined" style="font-size:16px;color:' + (errCount > 0 ? 'var(--amber)' : 'var(--emerald)') + '">' + (errCount > 0 ? 'warning' : 'check_circle') + '</span>' +
                        '<span>Windows + WSL 原子直写完成，WSL 已自动标准化为 LF 换行</span>' +
                      '</div>' +
                      '<span class="wb-badge wb-badge-' + (errCount > 0 ? 'amber' : 'emerald') + '">成功 ' + (resList.length - errCount) + ' / ' + resList.length + '</span>' +
                    '</div>' +
                    '<div class="sk-lc-res-list">' +
                      resList.map(function (r) {
                        var tMeta = targetLookup[r.targetId] || r;
                        var gName = formatLocalClientGroupTitle(tMeta);
                        var cName = formatLocalClientName(tMeta);
                        var ok = r.status !== 'error';
                        return (
                          '<div class="sk-lc-res-row">' +
                            '<span style="font-weight:500;color:var(--text-primary)">' + esc(gName + ' · ' + cName) + '</span>' +
                            (ok
                              ? '<span class="wb-mono" style="font-size:11px;color:var(--emerald)">已写入 ' + Number(r.skillsWritten || 0) + ' 个技能 · ' + Number(r.filesWritten || 0) + ' 个文件</span>'
                              : '<span class="wb-mono" style="font-size:11px;color:var(--rose)">' + esc(r.error || '写入失败') + '</span>') +
                          '</div>'
                        );
                      }).join('') +
                    '</div>' +
                  '</div>';
                return;
              }
              bannerSlot.innerHTML = '';
            }

            function renderTargets() {
              if (!targetsSlot) return;
              if (lcState.discovering && lcState.targets.length === 0) {
                targetsSlot.innerHTML =
                  '<div class="sk-mg-empty" style="padding:26px 14px">' +
                    '<span class="material-symbols-outlined sk-mg-spin" style="font-size:20px;color:var(--accent)">sync</span>' +
                    '<div>正在探测本机与 WSL 客户端环境…</div>' +
                  '</div>';
                return;
              }
              if (lcState.targets.length === 0) {
                targetsSlot.innerHTML =
                  '<div class="sk-mg-empty" style="padding:24px 14px">' +
                    '<span class="material-symbols-outlined" style="font-size:22px;color:var(--text-muted)">devices</span>' +
                    '<div>暂未发现可用客户端目录，请确认本机已运行 agent-nexus-deployer.exe 后点击「重新探测」。</div>' +
                  '</div>';
                return;
              }

              var groups = groupTargets(lcState.targets);
              targetsSlot.innerHTML = groups.map(function (grp) {
                var isWsl = grp.env === 'wsl';
                return (
                  '<div class="sk-lc-group">' +
                    '<div class="sk-lc-group-label">' +
                      '<span style="display:inline-flex;align-items:center;gap:6px">' +
                        '<span class="wb-dot wb-dot-' + (isWsl ? 'cyan' : 'emerald') + '"></span>' +
                        '<span>' + esc(grp.title) + '</span>' +
                      '</span>' +
                      '<span class="wb-mono" style="font-size:10.5px;color:var(--text-muted)">' + grp.items.length + ' 个客户端</span>' +
                    '</div>' +
                    grp.items.map(function (t) {
                      var checked = Boolean(lcState.selectedTargets[t.id]);
                      var cName = formatLocalClientName(t);
                      var installedCount = Number(t.existingSkillsCount || t.installedSkillsCount || 0);
                      var userSuffix = (t.env === 'wsl' && t.user) ? (' (' + t.user + ')') : '';
                      return (
                        '<label class="sk-lc-item' + (checked ? ' is-checked' : '') + '">' +
                          '<input type="checkbox" data-lc-target-cb="' + esc(t.id) + '"' + (checked ? ' checked' : '') + ' />' +
                          '<div class="sk-lc-item-body">' +
                            '<div class="sk-lc-item-top">' +
                              '<span class="sk-lc-item-name">' +
                                '<span>' + esc(cName + userSuffix) + '</span>' +
                                (t.detected
                                  ? '<span class="wb-badge wb-badge-emerald" style="font-size:10px;padding:1px 6px">目录已存在</span>'
                                  : '<span class="wb-badge wb-badge-neutral" style="font-size:10px;padding:1px 6px">写入时自动创建</span>') +
                              '</span>' +
                              '<span class="wb-badge wb-badge-cyan" style="font-size:10.5px;padding:1px 7px">已装 ' + installedCount + ' 个技能</span>' +
                            '</div>' +
                            '<div class="sk-lc-item-path" title="' + esc(t.skillsDir || '') + '">' + esc(t.skillsDir || t.baseDir || '') + '</div>' +
                          '</div>' +
                        '</label>'
                      );
                    }).join('') +
                  '</div>'
                );
              }).join('');
            }

            function renderSkillsList() {
              if (!skillsSlot) return;
              if (allSkills.length === 0) {
                skillsSlot.innerHTML =
                  '<div class="sk-mg-empty" style="padding:24px 14px">' +
                    '<span class="material-symbols-outlined" style="font-size:22px;color:var(--text-muted)">auto_awesome</span>' +
                    '<div>当前技能库为空，请先新建或导入技能包。</div>' +
                  '</div>';
                return;
              }
              var visible = getFilteredSkills();
              if (visible.length === 0) {
                skillsSlot.innerHTML =
                  '<div class="sk-mg-empty" style="padding:20px 14px">' +
                    '<div>没有匹配「' + esc(lcState.skillSearch) + '」的技能</div>' +
                  '</div>';
                return;
              }
              skillsSlot.innerHTML = visible.map(function (sk) {
                var checked = Boolean(selectedSkillMap[sk.slug]);
                var fCount = getSkillFileCount(sk);
                var byteSize = computeSkillsPayloadBytes([sk]);
                return (
                  '<label class="sk-lc-item' + (checked ? ' is-checked' : '') + '">' +
                    '<input type="checkbox" data-lc-skill-cb="' + esc(sk.slug) + '"' + (checked ? ' checked' : '') + ' />' +
                    '<div class="sk-lc-item-body">' +
                      '<div class="sk-lc-item-top">' +
                        '<span class="sk-lc-item-name">' +
                          '<span class="wb-mono">' + esc(sk.slug) + '</span>' +
                          '<span class="wb-badge wb-badge-neutral" style="font-size:10px;padding:1px 6px">v' + esc(sk.version || '1.0.0') + '</span>' +
                        '</span>' +
                        '<span class="wb-mono" style="font-size:10.5px;color:var(--text-muted)">' + fCount + ' 个文件 · ' + esc(formatSkillKB(byteSize)) + '</span>' +
                      '</div>' +
                      '<div class="sk-lc-item-path" style="font-family:var(--font-body)">' + esc(sk.description || sk.name || sk.slug) + '</div>' +
                    '</div>' +
                  '</label>'
                );
              }).join('');
            }

            function renderFooter() {
              if (!footerSlot) return;
              var selTargets = getSelectedTargetIds();
              var selSkills = getSelectedSkills();
              var disabled = lcState.discovering || lcState.syncing || selTargets.length === 0 || selSkills.length === 0;
              footerSlot.innerHTML =
                '<div style="font-size:12px;color:var(--text-secondary)">' +
                  '已选 <strong style="color:var(--text-primary)">' + selTargets.length + '</strong> 个客户端 · ' +
                  '<strong style="color:var(--text-primary)">' + selSkills.length + '</strong> / ' + allSkills.length + ' 个技能' +
                '</div>' +
                '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
                  '<button type="button" class="wb-btn wb-btn-ghost" data-lc-act="close">' + (lcState.syncResult ? '完成' : '取消') + '</button>' +
                  '<button type="button" class="wb-btn wb-btn-primary" data-lc-act="sync"' + (disabled ? ' disabled' : '') + '>' +
                    '<span class="material-symbols-outlined' + (lcState.syncing ? ' sk-mg-spin' : '') + '" style="font-size:15px">' + (lcState.syncing ? 'sync' : 'rocket_launch') + '</span>' +
                    '<span>' + (lcState.syncing ? '正在下发至本机与 WSL 客户端…' : '一键直写至所选客户端') + '</span>' +
                  '</button>' +
                '</div>';
            }

            function refreshModal() {
              if (lcState.disposed) return;
              renderBridgeHeader();
              renderBanner();
              renderTargets();
              renderSkillsList();
              renderFooter();
            }

            function runProbe(preserveSelection) {
              var seq = ++lcState.probeSeq;
              lcState.deployerUrl = saveMagpieDeployerUrl(urlInput ? urlInput.value : lcState.deployerUrl);
              if (urlInput) urlInput.value = lcState.deployerUrl;
              lcState.discovering = true;
              lcState.errorMsg = '';
              refreshModal();

              callDiscoverLocalClients(lcState.deployerUrl).then(function (res) {
                if (lcState.disposed || seq !== lcState.probeSeq) return;
                lcState.discovering = false;
                lcState.hostName = (res && res.hostName) || '';
                var targets = (res && Array.isArray(res.targets)) ? res.targets : [];
                lcState.targets = targets;
                if (!preserveSelection) {
                  var nextSel = {};
                  targets.forEach(function (t) {
                    if (t && t.id && t.detected) nextSel[t.id] = true;
                  });
                  lcState.selectedTargets = nextSel;
                }
                refreshModal();
              }).catch(function (err) {
                if (lcState.disposed || seq !== lcState.probeSeq) return;
                lcState.discovering = false;
                lcState.targets = [];
                lcState.selectedTargets = {};
                lcState.errorMsg = (err && err.message) || '未检测到本机 Deployer 桥接器';
                refreshModal();
              });
            }

            function executeDirectSync() {
              if (lcState.syncing || lcState.discovering) return;
              var targetIds = getSelectedTargetIds();
              var pickedSkills = getSelectedSkills();
              if (targetIds.length === 0) {
                activeCtx.ui.toast('请至少勾选 1 个目标客户端环境', 'warning');
                return;
              }
              if (pickedSkills.length === 0) {
                activeCtx.ui.toast('请至少勾选 1 个要下发的技能', 'warning');
                return;
              }

              lcState.syncing = true;
              lcState.errorMsg = '';
              lcState.syncResult = null;
              refreshModal();

              var selectedSlugs = pickedSkills.map(function (s) { return s.slug || s.id; }).filter(Boolean);
              var hydratePromise = (activeCtx.store && typeof activeCtx.store.ensureSkillsBatchLoaded === 'function')
                ? Promise.resolve(activeCtx.store.ensureSkillsBatchLoaded(selectedSlugs)).then(function () {
                    return ensureSkillsBatchHydrated(pickedSkills);
                  })
                : ensureSkillsBatchHydrated(pickedSkills);

              hydratePromise.then(function (hydratedSkills) {
                var skillsPayload = (hydratedSkills || []).map(function (sk) {
                  var cleanFiles = (sk.files || []).filter(function (f) {
                    return f && isSafeRelativeSkillPath(f.path) && !f.offloaded;
                  }).map(function (f) {
                    return {
                      path: String(f.path).trim().replace(/\\/g, '/').replace(/^\/+/, ''),
                      content: String(f.content == null ? '' : f.content),
                      encoding: f.encoding === 'base64' ? 'base64' : 'utf8'
                    };
                  });
                  return {
                    slug: sanitizeSlug(sk.slug),
                    name: sk.name || sk.slug,
                    version: sk.version || '1.0.0',
                    files: cleanFiles
                  };
                }).filter(function (item) {
                  return item.files.length > 0;
                });

                if (skillsPayload.length === 0) {
                  throw new Error('所选技能文件内容为空或加载失败，请重试');
                }

                return callSyncToLocalClients(lcState.deployerUrl, {
                  targetIds: targetIds,
                  skills: skillsPayload
                });
              }).then(function (res) {
                if (lcState.disposed) return;
                lcState.syncing = false;
                lcState.syncResult = res || { ok: true, results: [] };
                var results = Array.isArray(res && res.results) ? res.results : [];
                var failCount = results.filter(function (r) { return r && r.status === 'error'; }).length;
                if (failCount === 0) {
                  activeCtx.ui.toast('Windows + WSL 原子直写完成，WSL 已自动标准化为 LF 换行', 'success', 4200);
                } else {
                  activeCtx.ui.toast('部分客户端写入完成（失败 ' + failCount + ' 项）', 'warning', 4200);
                }
                refreshModal();
                // Refresh installed skill counts quietly in background
                callDiscoverLocalClients(lcState.deployerUrl).then(function (fresh) {
                  if (lcState.disposed || !fresh || !Array.isArray(fresh.targets)) return;
                  lcState.targets = fresh.targets;
                  renderTargets();
                }).catch(function () {});
              }).catch(function (err) {
                if (lcState.disposed) return;
                lcState.syncing = false;
                lcState.errorMsg = (err && err.message) || '写入客户端失败';
                activeCtx.ui.toast(lcState.errorMsg, 'error', 4200);
                refreshModal();
              });
            }

            if (urlInput) {
              urlInput.addEventListener('input', function () {
                lcState.deployerUrl = urlInput.value;
              });
              urlInput.addEventListener('keydown', function (e) {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  runProbe(false);
                }
              });
            }

            if (skillSearchInput) {
              var flushSkillSearch = function () {
                lcState.skillSearch = skillSearchInput.value || '';
                renderSkillsList();
              };
              skillSearchInput.addEventListener('input', function (e) {
                lcState.skillSearch = skillSearchInput.value || '';
                if (e && e.isComposing) return;
                flushSkillSearch();
              });
              skillSearchInput.addEventListener('compositionend', flushSkillSearch);
            }

            bodyEl.addEventListener('change', function (ev) {
              var el = ev.target;
              if (!el) return;
              if (el.matches('[data-lc-target-cb]')) {
                var tid = el.getAttribute('data-lc-target-cb');
                lcState.selectedTargets[tid] = Boolean(el.checked);
                var tRow = el.closest('.sk-lc-item');
                if (tRow) tRow.classList.toggle('is-checked', el.checked);
                renderFooter();
              } else if (el.matches('[data-lc-skill-cb]')) {
                var skSlug = el.getAttribute('data-lc-skill-cb');
                selectedSkillMap[skSlug] = Boolean(el.checked);
                var sRow = el.closest('.sk-lc-item');
                if (sRow) sRow.classList.toggle('is-checked', el.checked);
                renderFooter();
              }
            });

            bodyEl.addEventListener('click', function (ev) {
              var t = ev.target;
              if (!t) return;

              var tSelBtn = t.closest('[data-lc-tsel]');
              if (tSelBtn) {
                var tMode = tSelBtn.getAttribute('data-lc-tsel');
                var nextT = {};
                if (tMode === 'detected') {
                  lcState.targets.forEach(function (item) {
                    if (item && item.detected) nextT[item.id] = true;
                  });
                } else if (tMode === 'all') {
                  lcState.targets.forEach(function (item) {
                    if (item && item.id) nextT[item.id] = true;
                  });
                }
                lcState.selectedTargets = nextT;
                renderTargets();
                renderFooter();
                return;
              }

              var sSelBtn = t.closest('[data-lc-ssel]');
              if (sSelBtn) {
                var sMode = sSelBtn.getAttribute('data-lc-ssel');
                if (sMode === 'all') {
                  var listToSel = lcState.skillSearch.trim() ? getFilteredSkills() : allSkills;
                  listToSel.forEach(function (sk) {
                    if (sk && sk.slug) selectedSkillMap[sk.slug] = true;
                  });
                } else {
                  selectedSkillMap = {};
                }
                renderSkillsList();
                renderFooter();
                return;
              }

              var actBtn = t.closest('[data-lc-act]');
              if (actBtn) {
                var act = actBtn.getAttribute('data-lc-act');
                if (act === 'probe') {
                  runProbe(false);
                } else if (act === 'sync') {
                  executeDirectSync();
                } else if (act === 'close') {
                  closeModal();
                }
              }
            });

            refreshModal();
            runProbe(false);

            return function onCleanup() {
              lcState.disposed = true;
              lcState.probeSeq++;
            };
          }
        });
      }

      function bindDynamicControls() {
        var searchInp = container.querySelector('[data-sk-search]');
        if (searchInp) {
          var flushSearchGrid = function () {
            uiState.search = searchInp.value;
            var gridSlot = container.querySelector('[data-sk-grid-slot]');
            if (gridSlot) {
              gridSlot.innerHTML = renderLibraryGridHtml(getState());
            } else {
              renderAll();
            }
          };
          searchInp.addEventListener('input', function (e) {
            uiState.search = searchInp.value;
            if (e && e.isComposing) return;
            flushSearchGrid();
          });
          searchInp.addEventListener('compositionend', function () {
            flushSearchGrid();
          });
        }

        var tagSel = container.querySelector('[data-sk-tag-filter]');
        if (tagSel) {
          tagSel.addEventListener('change', function () {
            uiState.tagFilter = tagSel.value;
            renderAll();
          });
        }

        var syncSel = container.querySelector('[data-sk-sync-filter]');
        if (syncSel) {
          syncSel.addEventListener('change', function () {
            uiState.syncFilter = syncSel.value;
            renderAll();
          });
        }

        var dz = container.querySelector('#sk-dropzone');
        if (dz) {
          dz.addEventListener('dragover', function (e) { e.preventDefault(); dz.classList.add('is-dragover'); });
          dz.addEventListener('dragleave', function (e) {
            if (!dz.contains(e.relatedTarget)) {
              dz.classList.remove('is-dragover');
            }
          });
          dz.addEventListener('drop', function (e) {
            e.preventDefault();
            dz.classList.remove('is-dragover');
            collectDroppedFiles(e.dataTransfer).then(handleImportRawEntries);
          });
        }

        var folderInp = container.querySelector('#sk-folder-input');
        if (folderInp) {
          folderInp.addEventListener('change', function () {
            if (!folderInp.files || !folderInp.files.length) return;
            collectDroppedFiles({ files: folderInp.files }).then(handleImportRawEntries);
          });
        }

        var fileInp = container.querySelector('#sk-file-input');
        if (fileInp) {
          fileInp.addEventListener('change', function () {
            if (!fileInp.files || !fileInp.files.length) return;
            collectDroppedFiles({ files: fileInp.files }).then(handleImportRawEntries);
          });
        }

        var createForm = container.querySelector('#sk-create-form');
        if (createForm) {
          createForm.addEventListener('submit', function (e) {
            e.preventDefault();
            var fd = new FormData(createForm);
            var slug = sanitizeSlug(fd.get('slug'));
            var version = String(fd.get('version') || '1.0.0').trim() || '1.0.0';
            var desc = String(fd.get('description') || '').trim();
            var tags = String(fd.get('tags') || '').split(',').map(function (t) { return t.trim(); }).filter(Boolean);
            var body = String(fd.get('body') || '').trim() || ('# ' + slug + '\n\n' + desc + '\n');
            var mdContent = [
              '---',
              'name: ' + slug,
              'version: ' + version,
              'description: ' + desc,
              tags.length ? ('tags: [' + tags.join(', ') + ']') : null,
              '---',
              '',
              body
            ].filter(function (x) { return x !== null; }).join('\n') + '\n';

            ctx.store.addSkill({
              slug: slug,
              name: slug,
              version: version,
              description: desc,
              tags: tags,
              files: [{ path: 'SKILL.md', content: mdContent, encoding: 'utf8' }]
            });
            ctx.ui.toast('已创建 Skill「' + slug + '」并保存至云端资产库', 'success');
            uiState.activeTab = 'library';
            renderAll();
          });
        }
      }

      /* ---------------- Event Delegation ---------------- */

      function onContainerClick(ev) {
        var target = ev.target;
        if (!target || !container.contains(target)) return;

        var skActBtn = target.closest('[data-sk-action]');
        if (skActBtn) {
          var skAction = skActBtn.getAttribute('data-sk-action');
          if (skAction === 'open-magpie-import') {
            openMagpieSkillImportModal();
            return;
          }
          if (skAction === 'open-local-client-sync') {
            var preSlugs = Object.keys(uiState.selectedSlugs).filter(function (k) {
              return Boolean(uiState.selectedSlugs[k]);
            });
            openLocalClientSkillSyncModal(ctx, preSlugs.length > 0 ? preSlugs : null);
            return;
          }
        }

        var tabBtn = target.closest('[data-sk-tab]');
        if (tabBtn) {
          uiState.activeTab = tabBtn.getAttribute('data-sk-tab');
          renderAll();
          return;
        }

        var shellBtn = target.closest('[data-script-shell]');
        if (shellBtn) {
          uiState.scriptShell = shellBtn.getAttribute('data-script-shell');
          renderAll();
          return;
        }

        var dirChip = target.closest('[data-toggle-dir]');
        if (dirChip) {
          var dirPath = dirChip.getAttribute('data-toggle-dir');
          var dirs = getTargetDirs(getState()).slice();
          var idx = dirs.indexOf(dirPath);
          if (idx >= 0) {
            if (dirs.length > 1) dirs.splice(idx, 1);
            else ctx.ui.toast('至少保留 1 个目标目录', 'info');
          } else {
            dirs.push(dirPath);
          }
          ctx.store.updateSettings({ skillTargetDirs: dirs });
          renderAll();
          return;
        }

        var cardActBtn = target.closest('[data-card-act]');
        if (cardActBtn) {
          ev.stopPropagation();
          var act = cardActBtn.getAttribute('data-card-act');
          var skId = cardActBtn.getAttribute('data-skill-id');
          if (act === 'local-wsl') openLocalClientSkillSyncModal(ctx, [skId]);
          else if (act === 'edit' || act === 'inspect') openSkillDetailDrawer(skId, 'files');
          else if (act === 'distribute') openSkillDetailDrawer(skId, 'distribute');
          else if (act === 'export-json') exportSingleSkillJson(skId);
          else if (act === 'script') openSkillDetailDrawer(skId, 'script');
          else if (act === 'delete') {
            var sk = (getState().skills || []).find(function (s) { return s.id === skId; });
            ctx.ui.confirm({
              title: '删除 Skill 资产？',
              message: '确认从云端资产库移除「' + (sk ? sk.slug : skId) + '」吗？（不会删除已写入远端服务器的文件）',
              confirmText: '确认删除',
              danger: true
            }).then(function (ok) {
              if (!ok) return;
              ctx.store.deleteSkill(skId);
              ctx.ui.toast('已删除 Skill', 'info');
              renderAll();
            });
          }
          return;
        }

        var openCard = target.closest('[data-open-skill]');
        if (openCard) {
          openSkillDetailDrawer(openCard.getAttribute('data-open-skill'), 'files');
          return;
        }

        var pushLocalBtn = target.closest('[data-push-local]');
        if (pushLocalBtn) {
          var lSk = (getState().skills || []).find(function (s) { return s.id === pushLocalBtn.getAttribute('data-push-local'); });
          if (lSk) pushSkillsToLocalDir([lSk]);
          return;
        }

        var pushCellBtn = target.closest('[data-push-cell]');
        if (pushCellBtn) {
          var pSk = (getState().skills || []).find(function (s) { return s.id === pushCellBtn.getAttribute('data-push-cell'); });
          var pSrv = (getState().servers || []).find(function (s) { return s.id === pushCellBtn.getAttribute('data-srv-id'); });
          if (pSk && pSrv) {
            pushCellBtn.disabled = true;
            ensureOneSkillHydrated(pSk).then(function (hydratedSk) {
              return ctx.adapter.pushSkillsToServer(pSrv, [hydratedSk || pSk], getTargetDirs(getState()));
            }).then(function () {
              ctx.ui.toast('已推送「' + pSk.slug + '」至 ' + pSrv.name, 'success');
              renderAll();
            }).catch(function (err) {
              ctx.ui.toast('推送失败：' + (err && err.message ? err.message : ''), 'error');
              renderAll();
            });
          }
          return;
        }

        var pullCellBtn = target.closest('[data-pull-cell]');
        if (pullCellBtn) {
          var slug = pullCellBtn.getAttribute('data-pull-cell');
          var rSrv = (getState().servers || []).find(function (s) { return s.id === pullCellBtn.getAttribute('data-srv-id'); });
          if (slug && rSrv) {
            pullCellBtn.disabled = true;
            var dir = getTargetDirs(getState())[0] || '~/.claude/skills';
            ctx.adapter.pullSkillFromServer(rSrv, slug, dir).then(function () {
              ctx.ui.toast('已从 ' + rSrv.name + ' 拉取 Skill「' + slug + '」至云端库', 'success');
              renderAll();
            }).catch(function (err) {
              ctx.ui.toast('拉取失败：' + (err && err.message ? err.message : ''), 'error');
              renderAll();
            });
          }
          return;
        }

        var importLocBtn = target.closest('[data-import-local-slug]');
        if (importLocBtn) {
          var locSlug = importLocBtn.getAttribute('data-import-local-slug');
          if (localScannedSkills[locSlug]) {
            ctx.store.addSkill(localScannedSkills[locSlug]);
            ctx.ui.toast('已将本机 Skill「' + locSlug + '」加入云端资产库', 'success');
            renderAll();
          }
          return;
        }

        var actBtn = target.closest('[data-action]');
        if (actBtn) {
          var action = actBtn.getAttribute('data-action');
          if (action === 'goto-cloud-settings') {
            ctx.navigate('settings', { section: 'cloud' });
          } else if (action === 'goto-import') {
            uiState.activeTab = 'import';
            renderAll();
          } else if (action === 'scan-local-dir') {
            triggerLocalScan();
          } else if (action === 'scan-remote-all') {
            scanAllRemoteServers();
          } else if (action === 'sync-all-ready') {
            pushBatchToAllMachines(getState().skills || []);
          } else if (action === 'push-selected-all') {
            var st = getState();
            var sel = (st.skills || []).filter(function (s) { return uiState.selectedSlugs[s.slug]; });
            pushBatchToAllMachines(sel.length > 0 ? sel : (st.skills || []));
          } else if (action === 'push-all-local') {
            pushSkillsToLocalDir(getState().skills || []);
          } else if (action === 'load-sample-skill') {
            ctx.store.addSkill(SAMPLE_SKILL_TEMPLATE);
            ctx.ui.toast('已载入示例 Skill：code-review-pro', 'success');
            uiState.activeTab = 'library';
            renderAll();
          } else if (action === 'pick-folder') {
            var fi = container.querySelector('#sk-folder-input');
            if (fi) fi.click();
          } else if (action === 'pick-files') {
            var f2 = container.querySelector('#sk-file-input');
            if (f2) f2.click();
          } else if (action === 'add-custom-dir') {
            var inp = container.querySelector('#sk-custom-dir-input');
            var val = inp ? inp.value.trim() : '';
            if (!val) return;
            var curDirs = getTargetDirs(getState()).slice();
            if (curDirs.indexOf(val) === -1) {
              curDirs.push(val);
              ctx.store.updateSettings({ skillTargetDirs: curDirs });
              ctx.ui.toast('已添加目标目录：' + val, 'success');
              renderAll();
            }
          } else if (action === 'copy-sync-script') {
            var curSt = getState();
            var selSk = (curSt.skills || []).filter(function (s) { return uiState.selectedSlugs[s.slug]; });
            var targetList = selSk.length > 0 ? selSk : (curSt.skills || []);
            actBtn.disabled = true;
            ensureSkillsBatchHydrated(targetList).then(function (hydratedList) {
              actBtn.disabled = false;
              var txt = generateSyncScript(hydratedList, getTargetDirs(getState()), uiState.scriptShell);
              ctx.ui.copyText(txt, '跨平台 Skill 同步脚本已复制');
            }).catch(function (err) {
              actBtn.disabled = false;
              ctx.ui.toast('生成同步脚本失败：' + ((err && err.message) || String(err)), 'error');
            });
          }
        }
      }

      function onContainerChange(ev) {
        var el = ev.target;
        if (!el) return;
        if (el.matches('[data-select-skill]')) {
          var slug = el.getAttribute('data-select-skill');
          uiState.selectedSlugs[slug] = Boolean(el.checked);
          renderAll();
        }
      }

      container.addEventListener('click', onContainerClick);
      container.addEventListener('change', onContainerChange);

      activeApi = {
        switchTab: function (tab) {
          uiState.activeTab = tab;
          renderAll();
        },
        triggerLocalScan: triggerLocalScan,
        openSkillDetailDrawer: openSkillDetailDrawer,
        openMagpieSkillImportModal: openMagpieSkillImportModal,
        openLocalClientSkillSyncModal: function (preIds) {
          openLocalClientSkillSyncModal(ctx, preIds);
        }
      };

      renderAll();

      if (ctx.routeParams && ctx.routeParams.openMagpieImport) {
        var initialMagpieSrc = typeof ctx.routeParams.magpieSource === 'string'
          ? ctx.routeParams.magpieSource
          : '';
        openMagpieSkillImportModal(initialMagpieSrc);
      } else if (ctx.routeParams && ctx.routeParams.openLocalClientSync) {
        openLocalClientSkillSyncModal(ctx, ctx.routeParams.preselectedSkillIds || null);
      }

      return function cleanup() {
        container.removeEventListener('click', onContainerClick);
        container.removeEventListener('change', onContainerChange);
        activeApi = null;
      };
    },

    onStateChange: function (state, container) {
      if (!container) return;
      // Avoid tearing down focused inputs while typing in Create Form or Search
      var activeEl = document.activeElement;
      if (activeEl && container.contains(activeEl) && /^(INPUT|TEXTAREA|SELECT)$/.test(activeEl.tagName)) {
        return;
      }
      if (activeApi) {
        // Re-render only when not editing inside an input
        var activeTabBtn = container.querySelector('.sk-seg-tab.is-active');
        if (activeTabBtn && activeTabBtn.getAttribute('data-sk-tab') !== 'import') {
          activeApi.switchTab(activeTabBtn.getAttribute('data-sk-tab'));
        }
      }
    }
  });
})();
