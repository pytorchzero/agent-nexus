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
    { path: '~/.agents/skills', label: 'Universal (.agents)' },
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

  function summarizeSkillFiles(files) {
    var list = Array.isArray(files) ? files : [];
    var hasMd = false;
    var scripts = 0;
    var refs = 0;
    var others = 0;
    list.forEach(function (f) {
      var p = String(f.path || '').toLowerCase();
      if (p === 'skill.md') hasMd = true;
      else if (p.indexOf('script') !== -1 || /\.(sh|py|js|mjs|ps1|ts)$/.test(p)) scripts++;
      else if (p.indexOf('ref') !== -1 || p.endsWith('.md')) refs++;
      else others++;
    });
    var parts = [];
    if (hasMd) parts.push('SKILL.md');
    if (scripts > 0) parts.push(scripts + ' scripts');
    if (refs > 0) parts.push(refs + ' ref');
    if (others > 0) parts.push(others + ' assets');
    return parts.length > 0 ? parts.join(' · ') : (list.length + ' files');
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
          total += String((f && f.content) || '').length;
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
      return acc + ((sk && Array.isArray(sk.files)) ? sk.files.length : 0);
    }, 0);
    var lines = [
      shellType === 'powershell'
        ? '# MCP Relay — Cross-Machine Skill Sync Script Preview (Windows PowerShell)'
        : '#!/usr/bin/env bash\n# MCP Relay — Cross-Machine Skill Sync Script Preview (Linux / macOS)',
      '# [轻量摘要预览] 待同步总大小 ' + formatBytes(totalBytes) + ' (> 256 KB)，共 ' + list.length + ' 个 Skill / ' + fileCount + ' 个文件。',
      '# 为避免大体积 Base64 阻塞页面渲染，此处仅展示脚本摘要；点击右上角「复制脚本」即可按需即时生成完整可执行脚本。',
      '#',
      '# Target Directories (' + dirs.length + '):'
    ];
    dirs.forEach(function (d) {
      lines.push('#   - ' + String(d || ''));
    });
    lines.push('#');
    lines.push('# Skills (' + list.length + '):');
    list.slice(0, 30).forEach(function (sk) {
      var skBytes = typeof sk.totalBytes === 'number' && sk.totalBytes > 0
        ? sk.totalBytes
        : computeSkillsPayloadBytes([sk]);
      lines.push('#   - ' + sanitizeSlug(sk.slug) + ' (v' + String(sk.version || '1.0.0') + ', ' + ((sk.files && sk.files.length) || 0) + ' files, ' + formatBytes(skBytes) + ')');
    });
    if (list.length > 30) {
      lines.push('#   ... 以及其余 ' + (list.length - 30) + ' 个 Skill');
    }
    return lines.join('\n');
  }

  function generateSyncScript(skills, targetDirs, shellType) {
    var list = Array.isArray(skills) ? skills : [];
    var dirs = Array.isArray(targetDirs) && targetDirs.length > 0 ? targetDirs : ['~/.claude/skills'];
    if (list.length === 0) {
      return '# 当前未选择任何 Skill';
    }

    if (shellType === 'powershell') {
      var psLines = [
        '# MCP Relay — Cross-Machine Skill Sync Script (Windows PowerShell)',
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
      '# MCP Relay — Cross-Machine Skill Sync Script (Linux / macOS)',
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
      '.sk-file-pill.is-active { color: var(--accent); border-color: var(--accent-border); background: var(--accent-soft); }'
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

  /* ---------------- Page Controller & Registration ---------------- */

  var activeApi = null;

  window.MCPRelay.registerPage({
    id: 'skills',
    group: 'workspace',
    title: 'Skill 同步',
    enTitle: 'Skill Sync Hub',
    description: '跨机器管理与同步 AI Agent Skill（SKILL.md、脚本与参考文档）',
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
                '<span>' + esc(summarizeSkillFiles(sk.files)) + '</span>' +
                '<span class="sk-hash">' + esc((sk.hash || '').slice(0, 7)) + '</span>' +
              '</div>' +
              '<div class="sk-card-foot">' +
                '<div class="sk-machines">' + machinePills.join('') + '</div>' +
                '<div class="sk-card-actions">' +
                  '<button type="button" class="sk-icon-btn" data-card-act="edit" data-skill-id="' + esc(sk.id) + '" title="编辑文件"><span class="material-symbols-outlined" style="font-size:15px">edit_note</span></button>' +
                  '<button type="button" class="sk-icon-btn" data-card-act="distribute" data-skill-id="' + esc(sk.id) + '" title="推送同步"><span class="material-symbols-outlined" style="font-size:15px">cloud_upload</span></button>' +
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
            '<button type="button" class="wb-btn" data-action="sync-all-ready"' + (uiState.syncingAll ? ' disabled' : '') + '>' +
              '<span class="material-symbols-outlined" style="font-size:15px">sync</span>' +
              '<span>' + (uiState.syncingAll ? '正在同步…' : '一键全部同步') + '</span>' +
            '</button>' +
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
        var scriptText = totalScriptBytes > LAZY_SCRIPT_PREVIEW_BYTES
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

      /* ---------------- Skill Detail / Editor Slide-Over Drawer ---------------- */

      function openSkillDrawer(skillId, initialTab) {
        var state = getState();
        var sk = (state.skills || []).find(function (s) { return s.id === skillId || s.slug === skillId; });
        if (!sk || !ctx.ui || typeof ctx.ui.openDrawer !== 'function') return;

        var drawerTab = initialTab || 'files'; // 'files' | 'distribute' | 'script'
        var activeFilePath = (sk.files && sk.files[0] && sk.files[0].path) || 'SKILL.md';
        var draftFiles = JSON.parse(JSON.stringify(sk.files || []));
        var draftDesc = sk.description || '';
        var draftVer = sk.version || '1.0.0';
        var drawerShell = 'bash';

        ctx.ui.openDrawer({
          title: sk.slug,
          subtitle: 'v' + sk.version + ' · SHA256 ' + (sk.hash || '').slice(0, 12),
          width: 600,
          render: function (bodyEl, close) {
            function draw() {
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
                  '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:16px">' +
                    (activeFile && activeFile.path.toLowerCase() !== 'skill.md'
                      ? '<button type="button" class="wb-btn wb-btn-danger wb-btn-sm" data-dact="del-file">删除当前文件</button>'
                      : '<span style="font-size:11.5px;color:var(--text-muted)">保存后自动重新计算 SHA-256 并触发云同步</span>') +
                    '<button type="button" class="wb-btn wb-btn-primary" data-dact="save-files">保存修改</button>' +
                  '</div>';
              } else if (drawerTab === 'distribute') {
                contentHtml =
                  '<div style="display:flex;flex-direction:column;gap:16px">' +
                    '<div>' +
                      '<div style="font-size:12.5px;font-weight:500;color:var(--text-secondary);margin-bottom:8px">目标同步目录</div>' +
                      '<div style="display:flex;flex-wrap:wrap;gap:6px">' +
                        dirs.map(function (d) { return '<span class="wb-badge wb-badge-cyan wb-mono">' + esc(d) + '</span>'; }).join('') +
                      '</div>' +
                    '</div>' +
                    '<div>' +
                      '<div style="font-size:12.5px;font-weight:500;color:var(--text-secondary);margin-bottom:8px">推送到本机目录</div>' +
                      '<button type="button" class="wb-btn" data-dact="push-local-now" style="width:100%;justify-content:center">' +
                        '<span class="material-symbols-outlined" style="font-size:16px">laptop_mac</span>' +
                        '<span>' + (localDirHandle ? ('立即写入本机目录：' + esc(localDirName)) : '选择本机 Skills 目录并写入') + '</span>' +
                      '</button>' +
                    '</div>' +
                    '<div>' +
                      '<div style="font-size:12.5px;font-weight:500;color:var(--text-secondary);margin-bottom:8px">推送到远端服务器节点</div>' +
                      (readyServers.length === 0
                        ? '<div style="font-size:12.5px;color:var(--text-muted);padding:14px;border-radius:8px;background:var(--bg-inset)">暂无 Agent Ready 远端节点，请先前往「服务器配置」初始化节点或使用右侧「终端安装脚本」。</div>'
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
                var oneScript = singleBytes > LAZY_SCRIPT_PREVIEW_BYTES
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
                  } else if (a === 'push-local-now') {
                    pushSkillsToLocalDir([sk]).then(function () { renderAll(); draw(); });
                  } else if (a === 'push-srv') {
                    var sid = b.getAttribute('data-srv-id');
                    var srv = getState().servers.find(function (s) { return s.id === sid; });
                    if (srv) {
                      b.disabled = true;
                      ctx.adapter.pushSkillsToServer(srv, [sk], getTargetDirs(getState())).then(function () {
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
                    var txt = generateSyncScript([sk], getTargetDirs(getState()), drawerShell);
                    ctx.ui.copyText(txt, '单 Skill 终端同步脚本已复制');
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

            draw();
          }
        });
      }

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
            ctx.ui.toast('请使用下方 PowerShell / Bash 脚本同步到本机', 'info');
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
          for (var i = 0; i < skillList.length; i++) {
            await writeSkillToLocalHandle(localDirHandle, skillList[i]);
            localScannedSkills[skillList[i].slug] = {
              slug: skillList[i].slug,
              hash: skillList[i].hash,
              files: skillList[i].files
            };
          }
          ctx.ui.toast('已将 ' + skillList.length + ' 个 Skill 写入本机目录「' + localDirName + '」', 'success');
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
          if (localDirHandle) {
            await pushSkillsToLocalDir(list);
            okNodes++;
          }
          for (var i = 0; i < readyServers.length; i++) {
            try {
              await ctx.adapter.pushSkillsToServer(readyServers[i], list, dirs);
              okNodes++;
            } catch (err) {
              ctx.ui.toast('推送至 ' + readyServers[i].name + ' 失败：' + (err && err.message ? err.message : ''), 'error');
            }
          }
          if (okNodes > 0) {
            ctx.ui.toast('同步完成：已推送 ' + list.length + ' 个 Skill 至 ' + okNodes + ' 台机器', 'success');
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
        grouped.forEach(function (sk) {
          ctx.store.addSkill(sk);
        });
        ctx.ui.toast('成功导入 ' + grouped.length + ' 个 Skill 至云端资产库', 'success');
        uiState.activeTab = 'library';
        renderAll();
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
          if (act === 'edit') openSkillDrawer(skId, 'files');
          else if (act === 'distribute') openSkillDrawer(skId, 'distribute');
          else if (act === 'script') openSkillDrawer(skId, 'script');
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
          openSkillDrawer(openCard.getAttribute('data-open-skill'), 'files');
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
            ctx.adapter.pushSkillsToServer(pSrv, [pSk], getTargetDirs(getState())).then(function () {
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
            var txt = generateSyncScript(selSk.length > 0 ? selSk : (curSt.skills || []), getTargetDirs(curSt), uiState.scriptShell);
            ctx.ui.copyText(txt, '跨平台 Skill 同步脚本已复制');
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
        triggerLocalScan: triggerLocalScan
      };

      renderAll();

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
