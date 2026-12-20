(function (global) {
  'use strict';

  global.MCPRelay = global.MCPRelay || {};

  var GROUP_ORDER = { workspace: 0, extensions: 1, system: 2 };

  var pagesMap = {};
  var booted = false;
  var activePageId = null;
  var activeCleanup = null;
  var activeRouteParams = {};
  var suppressHashChange = false;
  var healthPollTimer = null;
  var lastConsoleBodySig = '';
  var lastRenderedLang = null;

  function getI18n() {
    return global.MCPRelayI18n || (global.MCPRelay && global.MCPRelay.i18n) || null;
  }

  function isEn() {
    var i18n = getI18n();
    if (i18n && typeof i18n.isEn === 'function') return i18n.isEn();
    var st = global.MCPRelay && global.MCPRelay.store;
    return Boolean(st && typeof st.getState === 'function' && st.getState().settings && st.getState().settings.language === 'en-US');
  }

  function tr(zhText, enText) {
    return isEn() ? enText : zhText;
  }

  function loc(str) {
    if (str === null || str === undefined) return '';
    var s = String(str);
    var i18n = getI18n();
    if (!i18n) return s;
    return isEn() ? i18n.toEn(s) : i18n.cleanZh(s);
  }

  function getGroupLabel(groupKey) {
    if (isEn()) {
      if (groupKey === 'workspace') return 'Workspace';
      if (groupKey === 'extensions') return 'Extensions';
      if (groupKey === 'system') return 'System';
      return groupKey;
    }
    if (groupKey === 'workspace') return '核心工作区';
    if (groupKey === 'extensions') return '扩展模块';
    if (groupKey === 'system') return '系统设置';
    return groupKey;
  }

  function getPageDisplayTitle(page) {
    if (!page) return tr('智枢台', 'AgentNexus');
    var i18n = getI18n();
    if (isEn()) {
      return page.enTitle || (i18n && i18n.toEn(page.title)) || page.title || page.id;
    }
    return (i18n && i18n.cleanZh(page.title)) || page.title || page.id;
  }

  function getPageDisplayDescription(page) {
    if (!page) return '';
    var desc = page.description || '';
    if (!desc) return '#' + page.id;
    return loc(desc);
  }

  // Shell DOM references
  var els = {
    app: null,
    sidebar: null,
    brandName: null,
    brandSub: null,
    collapseBtn: null,
    nav: null,
    clusterPill: null,
    breadcrumbRoot: null,
    breadcrumbCurrent: null,
    serverSwitcher: null,
    serverTrigger: null,
    serverMenu: null,
    cmdTrigger: null,
    langToggleBtn: null,
    themeToggleBtn: null,
    exeDownloadBtn: null,
    cloudPill: null,
    modePill: null,
    headerActions: null,
    lockBtn: null,
    consoleTopBtn: null,
    canvas: null,
    pageContainer: null,
    consoleRoot: null,
    consoleTabs: null,
    consoleModeTag: null,
    consoleClearBtn: null,
    consoleToggleBtn: null,
    consoleBody: null,
    drawerBackdrop: null,
    drawerEl: null,
    modalBackdrop: null,
    modalEl: null,
    paletteBackdrop: null,
    paletteInput: null,
    paletteResults: null,
    toastStack: null
  };

  // Overlay state
  var drawerCleanup = null;
  var modalCleanup = null;
  var paletteOpen = false;
  var paletteItems = [];
  var paletteSelectedIdx = 0;

  function getStore() {
    return global.MCPRelay.store;
  }

  function getAdapter() {
    return global.MCPRelay.adapter;
  }

  /* ==========================================================================
     Shared UI Helpers (window.MCPRelay.ui)
     ========================================================================== */

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function ensureOverlayRoots() {
    if (!global.document || !global.document.body) return;
    if (!els.drawerBackdrop) {
      var drawerBd = document.createElement('div');
      drawerBd.className = 'wb-drawer-backdrop';
      drawerBd.setAttribute('aria-hidden', 'true');
      drawerBd.innerHTML = '<aside class="wb-drawer" role="dialog" aria-modal="true"></aside>';
      drawerBd.addEventListener('click', function (e) {
        if (e.target === drawerBd) closeDrawer();
      });
      document.body.appendChild(drawerBd);
      els.drawerBackdrop = drawerBd;
      els.drawerEl = drawerBd.querySelector('.wb-drawer');
    }

    if (!els.modalBackdrop) {
      var modalBd = document.createElement('div');
      modalBd.className = 'wb-modal-backdrop';
      modalBd.setAttribute('aria-hidden', 'true');
      modalBd.innerHTML = '<div class="wb-modal" role="dialog" aria-modal="true"></div>';
      modalBd.addEventListener('click', function (e) {
        if (e.target === modalBd) closeModal();
      });
      document.body.appendChild(modalBd);
      els.modalBackdrop = modalBd;
      els.modalEl = modalBd.querySelector('.wb-modal');
    }

    if (!els.paletteBackdrop) {
      var palBd = document.createElement('div');
      palBd.className = 'wb-palette-backdrop';
      palBd.setAttribute('aria-hidden', 'true');
      palBd.innerHTML =
        '<div class="wb-palette" role="dialog" aria-modal="true" aria-label="' + escapeHtml(tr('命令面板', 'Command Palette')) + '">' +
          '<div class="wb-palette-search">' +
            '<span class="material-symbols-outlined">search</span>' +
            '<input type="text" class="wb-palette-input" placeholder="' + escapeHtml(tr('搜索页面、服务器节点、MCP 实例或快捷命令...', 'Search pages, server nodes, MCP instances, or commands...')) + '" autocomplete="off" spellcheck="false" />' +
            '<span class="wb-kbd">ESC</span>' +
          '</div>' +
          '<div class="wb-palette-results"></div>' +
          '<div class="wb-palette-footer">' +
            '<div class="wb-row" style="gap:10px">' +
              '<span><span class="wb-kbd">↑</span> <span class="wb-kbd">↓</span> <span data-pal-lbl-select>' + escapeHtml(tr('选择', 'Select')) + '</span></span>' +
              '<span><span class="wb-kbd">Enter</span> <span data-pal-lbl-run>' + escapeHtml(tr('执行', 'Run')) + '</span></span>' +
            '</div>' +
            '<span data-pal-lbl-alt>' + escapeHtml(tr('Alt+1..9 快速切换子页面', 'Alt+1..9 Quick page switch')) + '</span>' +
          '</div>' +
        '</div>';
      palBd.addEventListener('click', function (e) {
        if (e.target === palBd) closePalette();
      });
      document.body.appendChild(palBd);
      els.paletteBackdrop = palBd;
      els.paletteInput = palBd.querySelector('.wb-palette-input');
      els.paletteResults = palBd.querySelector('.wb-palette-results');

      els.paletteInput.addEventListener('input', function () {
        paletteSelectedIdx = 0;
        renderPaletteResults(els.paletteInput.value);
      });

      els.paletteInput.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (paletteItems.length) {
            paletteSelectedIdx = (paletteSelectedIdx + 1) % paletteItems.length;
            highlightPaletteItem();
          }
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (paletteItems.length) {
            paletteSelectedIdx = (paletteSelectedIdx - 1 + paletteItems.length) % paletteItems.length;
            highlightPaletteItem();
          }
        } else if (e.key === 'Enter') {
          e.preventDefault();
          executePaletteIndex(paletteSelectedIdx);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          closePalette();
        }
      });
    }

    if (!els.toastStack) {
      var stack = document.createElement('div');
      stack.className = 'wb-toast-stack';
      stack.setAttribute('aria-live', 'polite');
      document.body.appendChild(stack);
      els.toastStack = stack;
    }
  }

  function syncPaletteStaticChrome() {
    if (!els.paletteBackdrop) return;
    var pal = els.paletteBackdrop.querySelector('.wb-palette');
    if (pal) pal.setAttribute('aria-label', tr('命令面板', 'Command Palette'));
    if (els.paletteInput) {
      els.paletteInput.setAttribute('placeholder', tr('搜索页面、服务器节点、MCP 实例或快捷命令...', 'Search pages, server nodes, MCP instances, or commands...'));
    }
    var selLbl = els.paletteBackdrop.querySelector('[data-pal-lbl-select]');
    if (selLbl) selLbl.textContent = tr('选择', 'Select');
    var runLbl = els.paletteBackdrop.querySelector('[data-pal-lbl-run]');
    if (runLbl) runLbl.textContent = tr('执行', 'Run');
    var altLbl = els.paletteBackdrop.querySelector('[data-pal-lbl-alt]');
    if (altLbl) altLbl.textContent = tr('Alt+1..9 快速切换子页面', 'Alt+1..9 Quick page switch');
  }

  function toast(message, type, durationMs) {
    ensureOverlayRoots();
    var kind = ['info', 'success', 'warning', 'error'].indexOf(type) >= 0 ? type : 'info';
    var dur = typeof durationMs === 'number' && durationMs > 0 ? durationMs : 3200;
    var iconMap = {
      info: 'info',
      success: 'check_circle',
      warning: 'warning',
      error: 'error'
    };

    var el = document.createElement('div');
    el.className = 'wb-toast wb-toast-' + kind;
    el.innerHTML =
      '<span class="material-symbols-outlined wb-toast-icon" style="font-size:17px;margin-top:1px">' + iconMap[kind] + '</span>' +
      '<div class="wb-toast-msg">' + escapeHtml(loc(message)) + '</div>' +
      '<button type="button" class="wb-toast-close" aria-label="' + escapeHtml(tr('关闭通知', 'Dismiss notification')) + '">' +
        '<span class="material-symbols-outlined" style="font-size:15px">close</span>' +
      '</button>';

    var dismissed = false;
    function dismiss() {
      if (dismissed) return;
      dismissed = true;
      el.classList.add('is-leaving');
      global.setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 180);
    }

    el.querySelector('.wb-toast-close').addEventListener('click', dismiss);
    els.toastStack.appendChild(el);

    while (els.toastStack.children.length > 5) {
      els.toastStack.removeChild(els.toastStack.firstChild);
    }

    global.setTimeout(dismiss, dur);
    return dismiss;
  }

  function openDrawer(options) {
    ensureOverlayRoots();
    closeDrawer();
    var opts = options || {};
    var width = Number(opts.width) || 520;
    els.drawerEl.style.width = 'min(' + width + 'px, 94vw)';

    var badgeHtml = '';
    if (opts.badge) {
      if (typeof opts.badge === 'string') {
        badgeHtml = '<span class="wb-badge wb-badge-cyan">' + escapeHtml(loc(opts.badge)) + '</span>';
      } else if (opts.badge.text) {
        var tone = opts.badge.tone || 'cyan';
        badgeHtml = '<span class="wb-badge wb-badge-' + escapeHtml(tone) + '">' + escapeHtml(loc(opts.badge.text)) + '</span>';
      }
    }

    els.drawerEl.innerHTML =
      '<div class="wb-drawer-header">' +
        '<div class="wb-drawer-title-wrap">' +
          '<div class="wb-drawer-title-row">' +
            '<h3 class="wb-drawer-title">' + escapeHtml(loc(opts.title || tr('详情', 'Details'))) + '</h3>' +
            badgeHtml +
          '</div>' +
          (opts.subtitle ? '<div class="wb-drawer-subtitle">' + escapeHtml(loc(opts.subtitle)) + '</div>' : '') +
        '</div>' +
        '<button type="button" class="wb-btn wb-btn-icon wb-btn-sm" data-drawer-close title="' + escapeHtml(tr('关闭 (Esc)', 'Close (Esc)')) + '">' +
          '<span class="material-symbols-outlined">close</span>' +
        '</button>' +
      '</div>' +
      '<div class="wb-drawer-body"></div>';

    var bodyEl = els.drawerEl.querySelector('.wb-drawer-body');
    els.drawerEl.querySelector('[data-drawer-close]').addEventListener('click', closeDrawer);

    if (typeof opts.render === 'function') {
      var maybeCleanup = opts.render(bodyEl, closeDrawer);
      if (typeof maybeCleanup === 'function') {
        drawerCleanup = maybeCleanup;
      }
    }

    var i18n = getI18n();
    if (i18n && typeof i18n.hydrate === 'function') {
      i18n.hydrate(els.drawerEl);
    }

    els.drawerBackdrop.setAttribute('aria-hidden', 'false');
    els.drawerBackdrop.classList.add('is-open');
    return { close: closeDrawer, bodyEl: bodyEl };
  }

  function closeDrawer() {
    if (!els.drawerBackdrop || !els.drawerBackdrop.classList.contains('is-open')) return;
    if (typeof drawerCleanup === 'function') {
      try { drawerCleanup(); } catch (e) {}
      drawerCleanup = null;
    }
    els.drawerBackdrop.classList.remove('is-open');
    els.drawerBackdrop.setAttribute('aria-hidden', 'true');
  }

  function openModal(options) {
    ensureOverlayRoots();
    closeModal();
    var opts = options || {};
    var width = Number(opts.width) || 560;
    els.modalEl.style.width = 'min(' + width + 'px, 100%)';

    els.modalEl.innerHTML =
      '<div class="wb-modal-header">' +
        '<div>' +
          '<h3 class="wb-modal-title">' + escapeHtml(loc(opts.title || tr('提示', 'Notice'))) + '</h3>' +
          (opts.subtitle ? '<div class="wb-modal-subtitle">' + escapeHtml(loc(opts.subtitle)) + '</div>' : '') +
        '</div>' +
        '<button type="button" class="wb-btn wb-btn-icon wb-btn-sm" data-modal-close title="' + escapeHtml(tr('关闭 (Esc)', 'Close (Esc)')) + '">' +
          '<span class="material-symbols-outlined">close</span>' +
        '</button>' +
      '</div>' +
      '<div class="wb-modal-body"></div>';

    var bodyEl = els.modalEl.querySelector('.wb-modal-body');
    els.modalEl.querySelector('[data-modal-close]').addEventListener('click', closeModal);

    if (typeof opts.render === 'function') {
      var maybeCleanup = opts.render(bodyEl, closeModal);
      if (typeof maybeCleanup === 'function') {
        modalCleanup = maybeCleanup;
      }
    }

    var i18n = getI18n();
    if (i18n && typeof i18n.hydrate === 'function') {
      i18n.hydrate(els.modalEl);
    }

    els.modalBackdrop.setAttribute('aria-hidden', 'false');
    els.modalBackdrop.classList.add('is-open');
    return { close: closeModal, bodyEl: bodyEl };
  }

  function closeModal() {
    if (!els.modalBackdrop || !els.modalBackdrop.classList.contains('is-open')) return;
    var cb = modalCleanup;
    modalCleanup = null;
    els.modalBackdrop.classList.remove('is-open');
    els.modalBackdrop.setAttribute('aria-hidden', 'true');
    if (typeof cb === 'function') {
      try { cb(); } catch (e) {}
    }
  }

  function confirmDialog(options) {
    var opts = options || {};
    return new Promise(function (resolve) {
      var settled = false;
      function finish(val) {
        if (settled) return;
        settled = true;
        resolve(Boolean(val));
      }

      openModal({
        title: loc(opts.title || tr('请确认操作', 'Confirm Action')),
        subtitle: opts.subtitle ? loc(opts.subtitle) : '',
        width: 440,
        render: function (bodyEl, close) {
          bodyEl.innerHTML =
            '<p style="color:var(--text-secondary);line-height:1.6">' + escapeHtml(loc(opts.message || tr('确认执行此操作吗？', 'Are you sure you want to proceed?'))) + '</p>' +
            '<div class="wb-confirm-actions">' +
              '<button type="button" class="wb-btn wb-btn-ghost" data-confirm-cancel>' + escapeHtml(loc(opts.cancelText || tr('取消', 'Cancel'))) + '</button>' +
              '<button type="button" class="wb-btn ' + (opts.danger ? 'wb-btn-danger' : 'wb-btn-primary') + '" data-confirm-ok>' + escapeHtml(loc(opts.confirmText || tr('确认', 'Confirm'))) + '</button>' +
            '</div>';

          bodyEl.querySelector('[data-confirm-cancel]').addEventListener('click', function () {
            finish(false);
            close();
          });
          bodyEl.querySelector('[data-confirm-ok]').addEventListener('click', function () {
            finish(true);
            close();
          });

          return function onModalDismiss() {
            finish(false);
          };
        }
      });
    });
  }

  function copyText(text, label) {
    var str = String(text == null ? '' : text);
    var msg = loc(label || tr('已复制', 'Copied'));

    function fallbackCopy() {
      try {
        var ta = document.createElement('textarea');
        ta.value = str;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-9999px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) {
          toast(msg, 'success', 2200);
          return true;
        }
      } catch (e) {}
      toast(tr('复制失败，请手动选中复制', 'Copy failed — please select and copy manually'), 'error', 2600);
      return false;
    }

    if (global.navigator && global.navigator.clipboard && typeof global.navigator.clipboard.writeText === 'function') {
      return global.navigator.clipboard.writeText(str).then(
        function () {
          toast(msg, 'success', 2200);
          return true;
        },
        function () {
          return fallbackCopy();
        }
      );
    }
    return Promise.resolve(fallbackCopy());
  }

  function openConsole(tab) {
    var st = getStore();
    var validTab = ['logs', 'transfers', 'diagnostics'].indexOf(tab) >= 0 ? tab : 'logs';
    if (st) {
      st.setConsoleState({ activeTab: validTab, collapsed: false });
    }
  }

  function formatRelativeTime(isoString) {
    if (!isoString) return tr('从未', 'Never');
    var ts = Date.parse(isoString);
    if (isNaN(ts)) return String(isoString);
    var diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    var en = isEn();
    if (diffSec < 15) return en ? 'Just now' : '刚刚';
    if (diffSec < 60) return en ? (diffSec + 's ago') : (diffSec + ' 秒前');
    var mins = Math.floor(diffSec / 60);
    if (mins < 60) return en ? (mins + 'm ago') : (mins + ' 分钟前');
    var hours = Math.floor(mins / 60);
    if (hours < 24) return en ? (hours + 'h ago') : (hours + ' 小时前');
    var days = Math.floor(hours / 24);
    if (days < 30) return en ? (days + 'd ago') : (days + ' 天前');
    return new Date(ts).toLocaleDateString(en ? 'en-US' : 'zh-CN');
  }

  function formatDuration(seconds) {
    var s = Math.max(0, Math.floor(Number(seconds) || 0));
    if (s === 0) return '0s';
    var days = Math.floor(s / 86400);
    var hours = Math.floor((s % 86400) / 3600);
    var mins = Math.floor((s % 3600) / 60);
    var secs = s % 60;
    if (days > 0) return days + 'd ' + hours + 'h';
    if (hours > 0) return hours + 'h ' + mins + 'm';
    if (mins > 0) return mins + 'm ' + secs + 's';
    return secs + 's';
  }

  function generateToken(prefix) {
    var p = prefix !== undefined ? String(prefix) : 'mcpr_live_';
    var alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
    var out = '';
    if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
      var arr = new Uint8Array(32);
      global.crypto.getRandomValues(arr);
      for (var i = 0; i < arr.length; i++) {
        out += alphabet[arr[i] % alphabet.length];
      }
    } else {
      for (var j = 0; j < 32; j++) {
        out += alphabet[Math.floor(Math.random() * alphabet.length)];
      }
    }
    return p + out;
  }

  function renderSparkline(values, color) {
    var arr = Array.isArray(values) && values.length
      ? values.map(function (v) { var n = Number(v); return isFinite(n) ? n : 0; })
      : [0, 0, 0, 0];
    var strokeColor = color || 'var(--accent)';
    var w = 84;
    var h = 22;
    var pad = 2;
    var min = Math.min.apply(null, arr);
    var max = Math.max.apply(null, arr);
    var span = max - min;
    var points = arr.map(function (v, idx) {
      var x = arr.length === 1 ? w / 2 : (idx / (arr.length - 1)) * (w - pad * 2) + pad;
      var y = span === 0 ? h / 2 : h - pad - ((v - min) / span) * (h - pad * 2);
      return (isFinite(x) ? x : w / 2).toFixed(1) + ',' + (isFinite(y) ? y : h / 2).toFixed(1);
    });
    var lastPt = points[points.length - 1].split(',');
    return (
      '<svg class="wb-sparkline" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" fill="none" aria-hidden="true">' +
        '<polyline points="' + points.join(' ') + '" stroke="' + escapeHtml(strokeColor) + '" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"></polyline>' +
        '<circle cx="' + lastPt[0] + '" cy="' + lastPt[1] + '" r="2" fill="' + escapeHtml(strokeColor) + '"></circle>' +
      '</svg>'
    );
  }

  var ui = {
    escapeHtml: escapeHtml,
    toast: toast,
    confirm: confirmDialog,
    copyText: copyText,
    openDrawer: openDrawer,
    closeDrawer: closeDrawer,
    openModal: openModal,
    closeModal: closeModal,
    openConsole: openConsole,
    formatRelativeTime: formatRelativeTime,
    formatDuration: formatDuration,
    generateToken: generateToken,
    renderSparkline: renderSparkline
  };

  /* ==========================================================================
     Page Registry & Context
     ========================================================================== */

  function getPages() {
    var list = Object.keys(pagesMap).map(function (k) { return pagesMap[k]; });
    list.sort(function (a, b) {
      var ga = GROUP_ORDER[a.group] !== undefined ? GROUP_ORDER[a.group] : 1;
      var gb = GROUP_ORDER[b.group] !== undefined ? GROUP_ORDER[b.group] : 1;
      if (ga !== gb) return ga - gb;
      var oa = typeof a.order === 'number' ? a.order : 50;
      var ob = typeof b.order === 'number' ? b.order : 50;
      if (oa !== ob) return oa - ob;
      return String(a.title || a.id).localeCompare(String(b.title || b.id));
    });
    return list;
  }

  function registerPage(pageDef) {
    if (!pageDef || !pageDef.id) {
      throw new Error('registerPage requires a page definition with a unique id');
    }
    var normalized = Object.assign(
      {
        group: 'extensions',
        title: pageDef.id,
        enTitle: '',
        description: '',
        icon: 'extension',
        order: 50,
        shortcut: null,
        badge: null,
        headerActions: null,
        mount: function () {},
        onStateChange: null
      },
      pageDef
    );
    pagesMap[normalized.id] = normalized;
    if (booted) {
      renderSidebarNav();
      if (activePageId === normalized.id) {
        mountActivePage();
      }
    }
    return normalized;
  }

  function unregisterPage(id) {
    if (!pagesMap[id]) return false;
    delete pagesMap[id];
    if (booted) {
      renderSidebarNav();
      if (activePageId === id) {
        var fallback = resolveInitialPageId();
        if (fallback) navigate(fallback);
      }
    }
    return true;
  }

  function buildContext() {
    return {
      store: getStore(),
      adapter: getAdapter(),
      ui: ui,
      pages: getPages,
      navigate: navigate,
      routeParams: Object.assign({}, activeRouteParams)
    };
  }

  function resolveInitialPageId() {
    var hashId = String(global.location.hash || '').replace(/^#\/?/, '').split('?')[0].trim();
    if (hashId && pagesMap[hashId]) return hashId;
    var st = getStore();
    var pref = st && st.getState().settings && st.getState().settings.defaultPage;
    if (pref && pagesMap[pref]) return pref;
    if (pagesMap['mcp-hub']) return 'mcp-hub';
    var all = getPages();
    return all.length ? all[0].id : null;
  }

  function navigate(pageId, params) {
    var targetId = pagesMap[pageId] ? pageId : resolveInitialPageId();
    if (!targetId || !pagesMap[targetId]) return;

    activeRouteParams = params && typeof params === 'object' ? Object.assign({}, params) : {};
    activePageId = targetId;

    var desiredHash = '#' + targetId;
    if (global.location.hash !== desiredHash) {
      suppressHashChange = true;
      global.location.hash = desiredHash;
      global.setTimeout(function () { suppressHashChange = false; }, 0);
    }

    if (booted) {
      closeServerMenu();
      mountActivePage();
      renderSidebarNav();
      renderTopbarChrome();
    }
  }

  function mountActivePage() {
    if (!els.pageContainer) return;
    if (typeof activeCleanup === 'function') {
      try { activeCleanup(); } catch (err) {
        if (global.console && global.console.error) {
          global.console.error('[MCPRelay] page cleanup error:', err);
        }
      }
      activeCleanup = null;
    }

    var page = pagesMap[activePageId];
    els.pageContainer.innerHTML = '';
    if (!page) {
      els.pageContainer.innerHTML =
        '<div class="wb-empty">' +
          '<span class="material-symbols-outlined">extension_off</span>' +
          '<div class="wb-empty-title">' + escapeHtml(tr('暂无已注册的子页面', 'No Registered Pages')) + '</div>' +
          '<div class="wb-empty-desc">' + escapeHtml(tr('请通过 window.MCPRelay.registerPage() 注册工作台模块。', 'Register workbench modules via window.MCPRelay.registerPage().')) + '</div>' +
        '</div>';
      return;
    }

    if (els.canvas) els.canvas.scrollTop = 0;
    var ctx = buildContext();
    try {
      var maybeCleanup = page.mount(els.pageContainer, ctx);
      if (typeof maybeCleanup === 'function') {
        activeCleanup = maybeCleanup;
      }
    } catch (err) {
      if (global.console && global.console.error) {
        global.console.error('[MCPRelay] mount error in page "' + page.id + '":', err);
      }
      els.pageContainer.innerHTML =
        '<div class="wb-empty">' +
          '<span class="material-symbols-outlined" style="color:var(--rose)">error</span>' +
          '<div class="wb-empty-title">' + escapeHtml(tr('页面渲染异常', 'Page Render Error')) + ' (' + escapeHtml(getPageDisplayTitle(page)) + ')</div>' +
          '<div class="wb-empty-desc wb-mono">' + escapeHtml(err && err.message ? err.message : String(err)) + '</div>' +
        '</div>';
    }
    var i18n = getI18n();
    if (i18n && typeof i18n.hydrate === 'function') {
      i18n.hydrate(els.pageContainer);
    }
    renderHeaderActions();
  }

  /* ==========================================================================
     Shell Rendering (Sidebar, Topbar, Server Switcher, Console)
     ========================================================================== */

  function serverStatusTone(agentState) {
    if (agentState === 'ready') return 'emerald';
    if (agentState === 'bare' || agentState === 'degraded') return 'amber';
    return 'rose';
  }

  function serverStatusText(server) {
    if (!server) return tr('未配置节点', 'No Node');
    if (server.agentState === 'ready') {
      return server.latencyMs != null ? server.latencyMs + 'ms' : tr('就绪', 'Ready');
    }
    if (server.agentState === 'bare') return tr('未初始化', 'Uninitialized');
    if (server.agentState === 'degraded') return tr('告警', 'Warning');
    return tr('离线', 'Offline');
  }

  function renderStaticShellLabels() {
    if (els.collapseBtn) {
      els.collapseBtn.title = tr('折叠/展开侧边栏', 'Collapse / Expand Sidebar');
    }
    if (els.nav) {
      els.nav.setAttribute('aria-label', tr('主导航', 'Primary Navigation'));
    }
    if (els.breadcrumbRoot) {
      els.breadcrumbRoot.textContent = tr('工作台', 'Workbench');
    }
    if (els.cmdTrigger) {
      els.cmdTrigger.title = tr('打开命令面板 (Ctrl+K)', 'Open Command Palette (Ctrl+K)');
    }
    if (els.langToggleBtn) {
      var enNow = isEn();
      els.langToggleBtn.textContent = enNow ? '中文' : 'EN';
      els.langToggleBtn.title = enNow ? 'Switch to Simplified Chinese' : '切换为纯英文界面';
      els.langToggleBtn.setAttribute('aria-label', enNow ? 'Switch to Simplified Chinese' : '切换为纯英文界面');
    }
    if (els.exeDownloadBtn) {
      els.exeDownloadBtn.title = tr('下载 Windows 本机桥接与部署助手 (agent-nexus-deployer.exe)', 'Download Windows Local Bridge & Deployer (agent-nexus-deployer.exe)');
      var exeLbl = els.exeDownloadBtn.querySelector('[data-exe-btn-lbl]');
      if (exeLbl) exeLbl.textContent = tr('本机助手 EXE', 'Bridge EXE');
    }
    if (els.lockBtn) {
      els.lockBtn.title = tr('锁定工作台 / 退出登录', 'Lock Workbench / Sign Out');
      els.lockBtn.setAttribute('aria-label', tr('锁定工作台', 'Lock Workbench'));
    }
    if (els.consoleTopBtn) {
      els.consoleTopBtn.title = tr('切换底部控制台 (Ctrl+`)', 'Toggle Bottom Console (Ctrl+`)');
    }
    if (els.consoleRoot) {
      els.consoleRoot.setAttribute('aria-label', tr('控制台输出', 'Console Output'));
    }
    if (els.consoleClearBtn) {
      els.consoleClearBtn.title = tr('清空当前标签页', 'Clear Current Tab');
      var clrSpan = els.consoleClearBtn.querySelector('[data-console-clear-lbl]');
      if (clrSpan) clrSpan.textContent = tr('清空', 'Clear');
    }
    if (els.consoleToggleBtn) {
      els.consoleToggleBtn.title = tr('折叠/展开控制台', 'Collapse / Expand Console');
    }
    syncPaletteStaticChrome();
  }

  function buildShellDom() {
    els.app = document.getElementById('app');
    if (!els.app) return;
    var enNow = isEn();

    els.app.innerHTML =
      '<aside class="wb-sidebar" id="wb-sidebar">' +
        '<div class="wb-sidebar-top">' +
          '<div class="wb-brand">' +
            '<div class="wb-brand-id">' +
              '<div class="wb-brand-logo"><span class="material-symbols-outlined">hub</span></div>' +
              '<div class="wb-brand-copy">' +
                '<span class="wb-brand-name" id="wb-brand-name" data-i18n-skip="true">' + escapeHtml(tr('智枢台', 'AgentNexus')) + '</span>' +
                '<span class="wb-brand-sub" id="wb-brand-sub">prod-hk-01</span>' +
              '</div>' +
            '</div>' +
            '<button type="button" class="wb-sidebar-collapse-btn" id="wb-sidebar-collapse-btn" title="' + escapeHtml(tr('折叠/展开侧边栏', 'Collapse / Expand Sidebar')) + '">' +
              '<span class="material-symbols-outlined" style="font-size:17px">dock_to_right</span>' +
            '</button>' +
          '</div>' +
          '<nav class="wb-nav" id="wb-nav" aria-label="' + escapeHtml(tr('主导航', 'Primary Navigation')) + '"></nav>' +
        '</div>' +
        '<div class="wb-sidebar-footer">' +
          '<button type="button" class="wb-cluster-pill" id="wb-cluster-pill" title="' + escapeHtml(tr('查看集群节点状态', 'View Cluster Node Status')) + '"></button>' +
        '</div>' +
      '</aside>' +
      '<div class="wb-main-col">' +
        '<header class="wb-topbar">' +
          '<div class="wb-topbar-left">' +
            '<div class="wb-breadcrumb">' +
              '<span id="wb-breadcrumb-root">' + escapeHtml(tr('工作台', 'Workbench')) + '</span>' +
              '<span class="wb-breadcrumb-sep">/</span>' +
              '<span class="wb-breadcrumb-current" id="wb-breadcrumb-current">' + escapeHtml(tr('智枢台', 'AgentNexus')) + '</span>' +
            '</div>' +
            '<div class="wb-topbar-divider" id="wb-server-divider"></div>' +
            '<div class="wb-server-switcher" id="wb-server-switcher">' +
              '<button type="button" class="wb-server-trigger" id="wb-server-trigger" aria-haspopup="listbox" aria-expanded="false"></button>' +
              '<div class="wb-server-menu" id="wb-server-menu" role="listbox"></div>' +
            '</div>' +
          '</div>' +
          '<div class="wb-topbar-right">' +
            '<button type="button" class="wb-cmd-trigger" id="wb-cmd-trigger" title="' + escapeHtml(tr('打开命令面板 (Ctrl+K)', 'Open Command Palette (Ctrl+K)')) + '">' +
              '<span class="wb-cmd-trigger-left">' +
                '<span class="material-symbols-outlined" style="font-size:15px">search</span>' +
              '</span>' +
              '<span class="wb-kbd">Ctrl K</span>' +
            '</button>' +
            '<button type="button" class="wb-btn wb-btn-sm wb-lang-btn" id="wb-lang-toggle-btn" data-i18n-skip="true" title="' + escapeHtml(enNow ? 'Switch to Simplified Chinese' : '切换为纯英文界面') + '" aria-label="' + escapeHtml(enNow ? 'Switch to Simplified Chinese' : '切换为纯英文界面') + '">' +
              (enNow ? '中文' : 'EN') +
            '</button>' +
            '<button type="button" class="wb-btn wb-btn-icon wb-btn-sm" id="wb-theme-toggle-btn" title="' + escapeHtml(tr('切换浅色 / 深色主题', 'Toggle Light / Dark Theme')) + '" aria-label="' + escapeHtml(tr('切换浅色 / 深色主题', 'Toggle Light / Dark Theme')) + '" style="height:32px;width:32px">' +
              '<span class="material-symbols-outlined" style="font-size:16px">light_mode</span>' +
            '</button>' +
            '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" id="wb-exe-download-btn" title="' + escapeHtml(tr('下载 Windows 本机桥接与部署助手 (agent-nexus-deployer.exe)', 'Download Windows Local Bridge & Deployer (agent-nexus-deployer.exe)')) + '" style="height:32px;padding:0 10px;gap:5px;font-size:12px">' +
              '<span class="material-symbols-outlined" style="font-size:15px">download</span>' +
              '<span data-exe-btn-lbl>' + escapeHtml(tr('本机助手 EXE', 'Bridge EXE')) + '</span>' +
            '</button>' +
            '<button type="button" class="wb-cloud-pill is-synced" id="wb-cloud-pill" title="' + escapeHtml(tr('服务端实时持久化状态', 'Live Server Persistence Status')) + '">' +
              '<span class="material-symbols-outlined" style="font-size:15px">cloud_done</span>' +
              '<span>' + escapeHtml(tr('服务端实时持久化', 'Server Live Sync')) + '</span>' +
            '</button>' +
            '<button type="button" class="wb-mode-pill" id="wb-mode-pill" title="' + escapeHtml(tr('点击切换回 Live 实连模式', 'Click to return to Live Mode')) + '" style="display:none"></button>' +
            '<div class="wb-topbar-actions" id="wb-header-actions"></div>' +
            '<button type="button" class="wb-btn wb-btn-icon wb-btn-sm" id="wb-lock-btn" title="' + escapeHtml(tr('锁定工作台 / 退出登录', 'Lock Workbench / Sign Out')) + '" aria-label="' + escapeHtml(tr('锁定工作台', 'Lock Workbench')) + '" style="height:32px;width:32px">' +
              '<span class="material-symbols-outlined" style="font-size:15px">lock</span>' +
            '</button>' +
            '<button type="button" class="wb-btn wb-btn-icon wb-btn-sm" id="wb-console-top-btn" title="' + escapeHtml(tr('切换底部控制台 (Ctrl+`)', 'Toggle Bottom Console (Ctrl+`)')) + '" style="display:none">' +
              '<span class="material-symbols-outlined">terminal</span>' +
            '</button>' +
          '</div>' +
        '</header>' +
        '<main class="wb-canvas" id="wb-canvas">' +
          '<div class="wb-page-container" id="wb-page-root"></div>' +
        '</main>' +
        '<section class="wb-console" id="wb-console" aria-label="' + escapeHtml(tr('控制台输出', 'Console Output')) + '">' +
          '<div class="wb-console-header">' +
            '<div class="wb-console-tabs" id="wb-console-tabs"></div>' +
            '<div class="wb-console-controls">' +
              '<span class="wb-badge wb-badge-cyan" id="wb-console-mode-tag">' + escapeHtml(tr('演示沙箱', 'MOCK SANDBOX')) + '</span>' +
              '<button type="button" class="wb-btn wb-btn-ghost wb-btn-sm" id="wb-console-clear-btn" title="' + escapeHtml(tr('清空当前标签页', 'Clear Current Tab')) + '">' +
                '<span class="material-symbols-outlined" style="font-size:14px">delete_sweep</span>' +
                '<span data-console-clear-lbl>' + escapeHtml(tr('清空', 'Clear')) + '</span>' +
              '</button>' +
              '<button type="button" class="wb-btn wb-btn-icon wb-btn-sm" id="wb-console-toggle-btn" title="' + escapeHtml(tr('折叠/展开控制台', 'Collapse / Expand Console')) + '">' +
                '<span class="material-symbols-outlined" style="font-size:17px">keyboard_arrow_down</span>' +
              '</button>' +
            '</div>' +
          '</div>' +
          '<div class="wb-console-body" id="wb-console-body"></div>' +
        '</section>' +
      '</div>';

    els.sidebar = document.getElementById('wb-sidebar');
    els.brandName = document.getElementById('wb-brand-name');
    els.brandSub = document.getElementById('wb-brand-sub');
    els.collapseBtn = document.getElementById('wb-sidebar-collapse-btn');
    els.nav = document.getElementById('wb-nav');
    els.clusterPill = document.getElementById('wb-cluster-pill');
    els.breadcrumbRoot = document.getElementById('wb-breadcrumb-root');
    els.breadcrumbCurrent = document.getElementById('wb-breadcrumb-current');
    els.serverSwitcher = document.getElementById('wb-server-switcher');
    els.serverTrigger = document.getElementById('wb-server-trigger');
    els.serverMenu = document.getElementById('wb-server-menu');
    els.cmdTrigger = document.getElementById('wb-cmd-trigger');
    els.langToggleBtn = document.getElementById('wb-lang-toggle-btn');
    els.themeToggleBtn = document.getElementById('wb-theme-toggle-btn');
    els.exeDownloadBtn = document.getElementById('wb-exe-download-btn');
    els.cloudPill = document.getElementById('wb-cloud-pill');
    els.modePill = document.getElementById('wb-mode-pill');
    els.headerActions = document.getElementById('wb-header-actions');
    els.lockBtn = document.getElementById('wb-lock-btn');
    els.consoleTopBtn = document.getElementById('wb-console-top-btn');
    els.canvas = document.getElementById('wb-canvas');
    els.pageContainer = document.getElementById('wb-page-root');
    els.consoleRoot = document.getElementById('wb-console');
    els.consoleTabs = document.getElementById('wb-console-tabs');
    els.consoleModeTag = document.getElementById('wb-console-mode-tag');
    els.consoleClearBtn = document.getElementById('wb-console-clear-btn');
    els.consoleToggleBtn = document.getElementById('wb-console-toggle-btn');
    els.consoleBody = document.getElementById('wb-console-body');

    // Bind Shell Events
    els.collapseBtn.addEventListener('click', function () {
      var st = getStore();
      var collapsed = Boolean(st.getState().settings.sidebarCollapsed);
      st.updateSettings({ sidebarCollapsed: !collapsed });
    });

    els.clusterPill.addEventListener('click', function () {
      navigate('servers');
    });

    els.serverTrigger.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = els.serverSwitcher.classList.toggle('is-open');
      els.serverTrigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    });

    els.cmdTrigger.addEventListener('click', openPalette);

    if (els.langToggleBtn) {
      els.langToggleBtn.addEventListener('click', toggleLanguage);
    }

    if (els.themeToggleBtn) {
      els.themeToggleBtn.addEventListener('click', toggleLightDarkTheme);
    }

    if (els.exeDownloadBtn) {
      els.exeDownloadBtn.addEventListener('click', openDeployerDownloadModal);
    }

    if (els.cloudPill) {
      els.cloudPill.addEventListener('click', function () {
        navigate('settings', { section: 'cloud' });
      });
    }

    els.modePill.addEventListener('click', toggleConnectionMode);

    if (els.lockBtn) {
      els.lockBtn.addEventListener('click', function () {
        lockWorkbench();
      });
    }

    els.consoleTopBtn.addEventListener('click', toggleConsoleCollapsed);
    els.consoleToggleBtn.addEventListener('click', toggleConsoleCollapsed);

    els.consoleClearBtn.addEventListener('click', function () {
      var st = getStore();
      var tab = st.getState().console.activeTab || 'logs';
      st.clearConsoleLogs(tab);
      toast(tr('已清空当前控制台标签页', 'Cleared current console tab'), 'info', 1800);
    });

    lastConsoleBodySig = '';
  }

  function closeServerMenu() {
    if (!els.serverSwitcher) return;
    els.serverSwitcher.classList.remove('is-open');
    if (els.serverTrigger) els.serverTrigger.setAttribute('aria-expanded', 'false');
  }

  function toggleLanguage() {
    var st = getStore();
    var nextLang = isEn() ? 'zh-CN' : 'en-US';
    if (st && typeof st.updateSettings === 'function') {
      st.updateSettings({ language: nextLang });
    } else {
      var i18n = getI18n();
      if (i18n && typeof i18n.setLang === 'function') {
        i18n.setLang(nextLang);
      }
    }
    toast(nextLang === 'en-US' ? 'Switched to English interface' : '已切换为简体中文界面', 'info', 1800);
  }

  var lastDarkTheme = 'obsidian';

  function toggleLightDarkTheme() {
    var st = getStore();
    var current = st.getState().settings.themeVariant || 'light';
    var next;
    if (current === 'light') {
      next = lastDarkTheme || 'obsidian';
    } else {
      lastDarkTheme = current;
      next = 'light';
    }
    st.updateSettings({ themeVariant: next });
    toast(
      next === 'light'
        ? tr('已切换至清爽浅色模式', 'Switched to Daylight light theme')
        : tr('已切换至深色工作台模式', 'Switched to dark workbench theme'),
      'info',
      1800
    );
  }

  function cleanupOnWorkbenchLock() {
    if (typeof activeCleanup === 'function') {
      try { activeCleanup(); } catch (_) {}
      activeCleanup = null;
    }
    if (healthPollTimer) {
      global.clearInterval(healthPollTimer);
      healthPollTimer = null;
    }
    closeDrawer();
    closeModal();
    closePalette();
    closeServerMenu();
    booted = false;
  }

  function lockWorkbench(reason) {
    cleanupOnWorkbenchLock();
    if (!global.MCPRelay.auth) return;
    global.MCPRelay.auth.lock(reason);
  }

  function toggleConnectionMode() {
    var st = getStore();
    var current = st.getState().settings.connectionMode === 'live' ? 'live' : 'mock';
    var next = current === 'live' ? 'mock' : 'live';
    st.updateSettings({ connectionMode: next });
    st.appendConsoleLog({
      level: next === 'live' ? 'SUCCESS' : 'INFO',
      server: 'workbench',
      source: 'mode',
      message: next === 'live'
        ? tr('已切换至远端实连模式 — 将直接向远端 mcp-relay-agent 发送 HTTP 请求', 'Switched to Live Agent Mode — sending direct HTTP requests to remote mcp-relay-agent')
        : tr('已切换至本地模拟演示模式 — 所有部署与诊断均在本地安全模拟', 'Switched to Mock Sandbox Mode — all deployments and diagnostics simulated safely in browser'),
      category: 'logs'
    });
    toast(
      next === 'live'
        ? tr('已切换至远端实连模式', 'Switched to Live Agent Mode')
        : tr('已切换至本地模拟演示模式', 'Switched to Mock Sandbox Mode'),
      next === 'live' ? 'success' : 'info',
      2600
    );
    setupHealthPolling();
  }

  function toggleConsoleCollapsed() {
    var st = getStore();
    var cur = Boolean(st.getState().console.collapsed);
    st.setConsoleState({ collapsed: !cur });
  }

  function renderBadgeHtml(badgeSpec) {
    if (badgeSpec === null || badgeSpec === undefined || badgeSpec === '') return '';
    var text = '';
    var tone = 'neutral';
    if (typeof badgeSpec === 'object') {
      text = badgeSpec.text !== undefined ? String(badgeSpec.text) : '';
      tone = badgeSpec.tone || 'cyan';
    } else {
      text = String(badgeSpec);
      tone = 'cyan';
    }
    if (!text) return '';
    return '<span class="wb-nav-badge wb-badge-' + escapeHtml(tone) + '">' + escapeHtml(loc(text)) + '</span>';
  }

  function renderSidebarNav() {
    if (!els.nav) return;
    var st = getStore();
    var state = st.getState();
    var collapsed = Boolean(state.settings.sidebarCollapsed);

    els.sidebar.classList.toggle('is-collapsed', collapsed);
    els.collapseBtn.querySelector('.material-symbols-outlined').textContent = collapsed ? 'dock_to_left' : 'dock_to_right';

    var activeSrv = st.getActiveServer();
    if (els.brandName) {
      els.brandName.textContent = tr('智枢台', 'AgentNexus');
    }
    if (els.brandSub) {
      els.brandSub.textContent = activeSrv ? activeSrv.name : 'no-server';
    }

    var allPages = getPages();
    var groups = { workspace: [], extensions: [], system: [] };
    allPages.forEach(function (p) {
      var g = groups[p.group] ? p.group : 'extensions';
      groups[g].push(p);
    });

    var html = '';
    ['workspace', 'extensions', 'system'].forEach(function (groupKey) {
      var items = groups[groupKey];
      html += '<div class="wb-nav-group">';
      html += '<div class="wb-nav-group-header"><span class="wb-nav-group-label">' + escapeHtml(getGroupLabel(groupKey)) + '</span>';
      if (groupKey === 'extensions' && items.length > 0) {
        html += '<button type="button" class="wb-nav-group-add" data-open-extensions title="' + escapeHtml(tr('管理扩展与插槽', 'Manage Extensions & Slots')) + '"><span class="material-symbols-outlined" style="font-size:14px">add</span></button>';
      }
      html += '</div>';

      if (groupKey === 'extensions' && items.length === 0) {
        html +=
          '<button type="button" class="wb-nav-item wb-nav-item-slot" data-open-extensions title="' + escapeHtml(tr('扩展槽位：动态注册自定义子页面', 'Extension Slot: Register custom pages dynamically')) + '">' +
            '<span class="wb-nav-item-main">' +
              '<span class="material-symbols-outlined">extension</span>' +
              '<span class="wb-nav-item-label">' + escapeHtml(tr('+ 扩展槽位', '+ Extension Slot')) + '</span>' +
            '</span>' +
          '</button>';
      } else {
        items.forEach(function (p) {
          var isActive = p.id === activePageId;
          var badgeRes = null;
          if (typeof p.badge === 'function') {
            try { badgeRes = p.badge(state); } catch (e) { badgeRes = null; }
          } else if (p.badge) {
            badgeRes = p.badge;
          }
          var displayTitle = getPageDisplayTitle(p);
          var shortcutTip = p.shortcut ? ' (Alt+' + p.shortcut + ')' : '';
          html +=
            '<button type="button" class="wb-nav-item' + (isActive ? ' is-active' : '') + '" data-nav-page="' + escapeHtml(p.id) + '" title="' + escapeHtml(displayTitle + shortcutTip) + '">' +
              '<span class="wb-nav-item-main">' +
                '<span class="material-symbols-outlined' + (isActive ? ' is-filled' : '') + '">' + escapeHtml(p.icon || 'extension') + '</span>' +
                '<span class="wb-nav-item-label">' + escapeHtml(displayTitle) + '</span>' +
              '</span>' +
              renderBadgeHtml(badgeRes) +
            '</button>';
        });
      }
      html += '</div>';
    });

    els.nav.innerHTML = html;

    els.nav.querySelectorAll('[data-nav-page]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        navigate(btn.getAttribute('data-nav-page'));
      });
    });

    els.nav.querySelectorAll('[data-open-extensions]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        navigate('settings', { tab: 'extensions' });
      });
    });

    // Bottom Cluster Health Pill
    var total = state.servers.length;
    var ready = state.servers.filter(function (s) { return s.agentState === 'ready'; }).length;
    var pillTone = total === 0 ? 'neutral' : (ready === total ? 'emerald' : (ready > 0 ? 'emerald' : 'rose'));
    var iconName = ready === 0 ? 'error' : (ready === total ? 'check_circle' : 'dns');
    var pillLabel = isEn() ? (ready + '/' + total + ' Nodes Ready') : (ready + '/' + total + ' 节点就绪');
    els.clusterPill.innerHTML =
      '<span class="wb-cluster-pill-main">' +
        '<span class="wb-dot wb-dot-' + pillTone + (ready > 0 ? ' wb-dot-pulse' : '') + '"></span>' +
        '<span class="wb-cluster-pill-text">' + escapeHtml(pillLabel) + '</span>' +
      '</span>' +
      '<span class="material-symbols-outlined wb-cluster-pill-icon" style="font-size:16px;color:var(--' + pillTone + ')">' + iconName + '</span>';
    els.clusterPill.title = pillLabel + tr(' — 点击管理节点', ' — Click to manage nodes');
  }

  function renderTopbarChrome() {
    var st = getStore();
    var state = st.getState();
    var page = pagesMap[activePageId];
    if (els.breadcrumbRoot) {
      els.breadcrumbRoot.textContent = tr('工作台', 'Workbench');
    }
    if (els.breadcrumbCurrent) {
      els.breadcrumbCurrent.textContent = page ? getPageDisplayTitle(page) : tr('智枢台', 'AgentNexus');
    }
    if (els.langToggleBtn) {
      var enNow = isEn();
      els.langToggleBtn.textContent = enNow ? '中文' : 'EN';
      els.langToggleBtn.title = enNow ? 'Switch to Simplified Chinese' : '切换为纯英文界面';
      els.langToggleBtn.setAttribute('aria-label', enNow ? 'Switch to Simplified Chinese' : '切换为纯英文界面');
    }
    if (els.exeDownloadBtn) {
      els.exeDownloadBtn.title = tr('下载 Windows 本机桥接与部署助手 (agent-nexus-deployer.exe)', 'Download Windows Local Bridge & Deployer (agent-nexus-deployer.exe)');
      var exeLbl = els.exeDownloadBtn.querySelector('[data-exe-btn-lbl]');
      if (exeLbl) exeLbl.textContent = tr('本机助手 EXE', 'Bridge EXE');
    }

    // Active Server Switcher (hidden cleanly when 0 servers exist to keep topbar serene)
    var hasServers = Array.isArray(state.servers) && state.servers.length > 0;
    var dividerEl = document.getElementById('wb-server-divider');
    if (dividerEl) dividerEl.style.display = hasServers ? '' : 'none';
    if (els.serverSwitcher) els.serverSwitcher.style.display = hasServers ? '' : 'none';

    var activeSrv = st.getActiveServer();
    if (els.serverTrigger && hasServers) {
      var tone = activeSrv ? serverStatusTone(activeSrv.agentState) : 'neutral';
      var label = activeSrv ? (activeSrv.name + ' · ' + serverStatusText(activeSrv)) : tr('选择节点', 'Select Node');
      els.serverTrigger.innerHTML =
        '<span class="wb-dot wb-dot-' + tone + '"></span>' +
        '<span>' + escapeHtml(label) + '</span>' +
        '<span class="material-symbols-outlined" style="font-size:15px;color:var(--text-muted)">expand_more</span>';
    }

    if (els.serverMenu) {
      var menuIsOpen = Boolean(els.serverSwitcher && els.serverSwitcher.classList.contains('is-open'));
      var existingServerOptionIds = menuIsOpen
        ? Array.prototype.map.call(els.serverMenu.querySelectorAll('[data-select-srv]'), function (b) {
            return b.getAttribute('data-select-srv');
          }).join('|')
        : '';
      var currentServerIds = state.servers.map(function (s) { return s.id; }).join('|');
      var skipOpenMenuRebuild = menuIsOpen && existingServerOptionIds === currentServerIds && els.serverMenu.children.length > 0;

      if (!skipOpenMenuRebuild) {
        var mcpCountBySrv = {};
        state.mcps.forEach(function (m) {
          mcpCountBySrv[m.serverId] = (mcpCountBySrv[m.serverId] || 0) + 1;
        });
        var itemsHtml = state.servers.map(function (srv) {
          var selected = activeSrv && srv.id === activeSrv.id;
          var tone = serverStatusTone(srv.agentState);
          var count = mcpCountBySrv[srv.id] || 0;
          return (
            '<button type="button" class="wb-server-option' + (selected ? ' is-active' : '') + '" data-select-srv="' + escapeHtml(srv.id) + '">' +
              '<div class="wb-server-option-left">' +
                '<span class="wb-dot wb-dot-' + tone + '"></span>' +
                '<div style="min-width:0">' +
                  '<div class="wb-server-option-name">' +
                    '<span>' + escapeHtml(srv.name) + '</span>' +
                    '<span class="wb-badge wb-badge-neutral" style="font-size:9.5px;padding:1px 5px">' + escapeHtml(srv.env) + '</span>' +
                  '</div>' +
                  '<div class="wb-server-option-meta wb-truncate">' + escapeHtml(srv.host + ':' + srv.gatewayPort) + '</div>' +
                '</div>' +
              '</div>' +
              '<div class="wb-server-option-right">' +
                '<div>' + escapeHtml(serverStatusText(srv)) + '</div>' +
                '<div class="wb-text-muted">' + count + ' MCP</div>' +
              '</div>' +
            '</button>'
          );
        }).join('');

        var countText = isEn() ? (state.servers.length + ' nodes') : (state.servers.length + ' 台');
        els.serverMenu.innerHTML =
          '<div class="wb-server-menu-header"><span>' + escapeHtml(tr('目标服务器节点', 'Target Server Nodes')) + '</span><span>' + escapeHtml(countText) + '</span></div>' +
          '<div class="wb-server-menu-list">' + (itemsHtml || '<div class="wb-hint" style="padding:10px">' + escapeHtml(tr('暂无服务器节点', 'No server nodes')) + '</div>') + '</div>' +
          '<div class="wb-server-menu-footer">' +
            '<button type="button" class="wb-server-menu-action" data-goto-servers>' +
              '<span class="material-symbols-outlined" style="font-size:15px">add_circle</span>' +
              '<span>' + escapeHtml(tr('管理服务器节点与初始化', 'Manage Server Nodes & Bootstrap')) + '</span>' +
            '</button>' +
          '</div>';

        els.serverMenu.querySelectorAll('[data-select-srv]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            var id = btn.getAttribute('data-select-srv');
            st.setActiveServer(id);
            var picked = st.getServerById(id);
            closeServerMenu();
            if (picked) toast(tr('已切换活跃节点: ', 'Switched active node: ') + picked.name, 'info', 1800);
          });
        });

        var gotoBtn = els.serverMenu.querySelector('[data-goto-servers]');
        if (gotoBtn) {
          gotoBtn.addEventListener('click', function () {
            closeServerMenu();
            navigate('servers');
          });
        }
      }
    }

    // Theme Quick Toggle Button
    var currentTheme = state.settings.themeVariant || 'light';
    if (currentTheme !== 'light') {
      lastDarkTheme = currentTheme;
    }
    if (els.themeToggleBtn) {
      var isLightNow = currentTheme === 'light';
      els.themeToggleBtn.title = isLightNow
        ? tr('切换为深色工作台', 'Switch to Dark Workbench')
        : tr('切换为清爽浅色模式', 'Switch to Daylight Mode');
      els.themeToggleBtn.innerHTML =
        '<span class="material-symbols-outlined" style="font-size:16px">' + (isLightNow ? 'dark_mode' : 'light_mode') + '</span>';
    }

    // Server Persistence Pill
    renderCloudPill();

    // Mock / Live Mode Pill (hidden in normal Live Mode unless user explicitly enables Mock Demo Sandbox in Settings)
    var isLive = state.settings.connectionMode === 'live';
    if (els.modePill) {
      if (isLive) {
        els.modePill.style.display = 'none';
      } else {
        els.modePill.style.display = '';
        els.modePill.className = 'wb-mode-pill is-mock';
        els.modePill.title = tr('当前处于本地演示沙箱，点击切回服务端实连模式', 'Currently in local Mock Sandbox — click to return to Live Mode');
        els.modePill.innerHTML =
          '<span class="wb-dot wb-dot-violet"></span>' +
          '<span>' + escapeHtml(tr('演示沙箱 · 切回实连', 'Mock Sandbox · Go Live')) + '</span>';
      }
    }
  }

  function renderCloudPill() {
    if (!els.cloudPill) return;
    var st = getStore();
    if (!st || typeof st.getServerSyncStatus !== 'function') {
      els.cloudPill.style.display = 'none';
      return;
    }
    els.cloudPill.style.display = '';
    var sync = st.getServerSyncStatus();
    var isMock = st.getState().settings.connectionMode === 'mock';
    var cls = 'wb-cloud-pill';
    var icon = 'cloud_done';
    var label = tr('服务端实时持久化', 'Server Live Sync');
    var tip = tr(
      '工作台所有状态变更自动实时持久化至同源服务端 (/api/workbench/state)',
      'All workbench state changes persist automatically to the same-origin server (/api/workbench/state)'
    );

    if (isMock) {
      icon = 'science';
      label = tr('演示沙箱 (暂停同步)', 'Mock Sandbox (Sync Paused)');
      tip = tr(
        '当前为演示沙箱模式，不会覆盖服务端数据；点击管理服务端持久化设置',
        'Mock Sandbox active — server state will not be overwritten. Click to manage server persistence.'
      );
    } else if (sync.state === 'saving') {
      cls += ' is-syncing';
      icon = 'sync';
      label = tr('保存中...', 'Saving...');
      tip = tr(
        '正在将变更持久化保存至服务端 (/api/workbench/state)…',
        'Persisting changes to server (/api/workbench/state)…'
      );
    } else if (sync.state === 'error') {
      cls += ' is-error';
      icon = 'warning';
      label = tr('持久化异常', 'Sync Error');
      tip = tr('服务端状态同步出错：', 'Server persistence sync error: ') + (loc(sync.error) || tr('点击前往设置页查看或重试', 'Click to inspect or retry in Settings'));
    } else if (sync.state === 'offline') {
      icon = 'cloud_off';
      label = tr('本地离线预览', 'Local Offline Preview');
      tip = tr('当前通过 file:// 本地打开，状态暂存于浏览器本地', 'Opened via local file:// — state is stored locally in browser');
    } else {
      cls += ' is-synced';
      icon = 'cloud_done';
      label = sync.lastSavedAt ? tr('服务端已同步', 'Server Synced') : tr('服务端实时持久化', 'Server Live Sync');
      tip = tr('服务端实时持久化已就绪', 'Server live persistence ready') +
        (sync.lastSavedAt ? (tr(' · 最近同步：', ' · Last synced: ') + formatRelativeTime(sync.lastSavedAt)) : '');
    }

    els.cloudPill.className = cls;
    els.cloudPill.title = tip;
    els.cloudPill.innerHTML =
      '<span class="material-symbols-outlined" style="font-size:15px">' + icon + '</span>' +
      '<span>' + escapeHtml(label) + '</span>';
  }

  function renderHeaderActions() {
    if (!els.headerActions) return;
    var page = pagesMap[activePageId];
    els.headerActions.innerHTML = '';
    if (!page || typeof page.headerActions !== 'function') return;

    var ctx = buildContext();
    var actions = [];
    try {
      actions = page.headerActions(ctx) || [];
    } catch (e) {
      actions = [];
    }

    actions.forEach(function (act) {
      if (!act) return;
      var btn = document.createElement('button');
      btn.type = 'button';
      var variantCls = act.variant === 'primary'
        ? 'wb-btn-primary'
        : (act.variant === 'danger' ? 'wb-btn-danger' : (act.variant === 'ghost' ? 'wb-btn-ghost' : ''));
      btn.className = 'wb-btn wb-btn-sm ' + variantCls;
      if (act.id) btn.setAttribute('data-action-id', act.id);
      if (act.title) btn.title = loc(act.title);
      if (act.disabled) btn.disabled = true;
      btn.innerHTML =
        (act.icon ? '<span class="material-symbols-outlined">' + escapeHtml(act.icon) + '</span>' : '') +
        (act.label ? '<span>' + escapeHtml(loc(act.label)) + '</span>' : '');
      if (typeof act.onClick === 'function') {
        btn.addEventListener('click', function () { act.onClick(ctx); });
      }
      els.headerActions.appendChild(btn);
    });
  }

  function renderConsoleDrawer() {
    if (!els.consoleRoot) return;
    var st = getStore();
    var state = st.getState();
    var con = state.console || { activeTab: 'logs', collapsed: false, logs: [], transfers: [], diagnostics: [] };
    var activeTab = ['logs', 'transfers', 'diagnostics'].indexOf(con.activeTab) >= 0 ? con.activeTab : 'logs';

    els.consoleRoot.classList.toggle('is-collapsed', Boolean(con.collapsed));
    if (els.consoleToggleBtn) {
      els.consoleToggleBtn.querySelector('.material-symbols-outlined').textContent = con.collapsed ? 'keyboard_arrow_up' : 'keyboard_arrow_down';
    }

    if (els.consoleModeTag) {
      var isLive = state.settings.connectionMode === 'live';
      els.consoleModeTag.className = 'wb-badge ' + (isLive ? 'wb-badge-emerald' : 'wb-badge-violet');
      els.consoleModeTag.textContent = isLive
        ? tr('实时连接', 'LIVE STREAM')
        : tr('演示沙箱', 'MOCK SANDBOX');
    }

    if (els.consoleClearBtn) {
      var clrSpan = els.consoleClearBtn.querySelector('[data-console-clear-lbl]');
      if (clrSpan) clrSpan.textContent = tr('清空', 'Clear');
      els.consoleClearBtn.title = tr('清空当前标签页', 'Clear Current Tab');
    }

    var tabs = [
      { id: 'logs', label: tr('部署与运行日志', 'Deploy & Runtime Logs'), icon: 'terminal', count: (con.logs || []).length },
      { id: 'transfers', label: tr('传输队列', 'Transfer Queue'), icon: 'cloud_upload', count: (con.transfers || []).length },
      { id: 'diagnostics', label: tr('连接诊断', 'Connection Diagnostics'), icon: 'network_check', count: (con.diagnostics || []).length }
    ];

    els.consoleTabs.innerHTML = tabs.map(function (t) {
      return (
        '<button type="button" class="wb-console-tab' + (t.id === activeTab ? ' is-active' : '') + '" data-console-tab="' + t.id + '">' +
          '<span class="material-symbols-outlined" style="font-size:14px">' + t.icon + '</span>' +
          '<span>' + escapeHtml(t.label) + '</span>' +
          '<span class="wb-console-count">' + t.count + '</span>' +
        '</button>'
      );
    }).join('');

    els.consoleTabs.querySelectorAll('[data-console-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var nextTab = btn.getAttribute('data-console-tab');
        if (nextTab === activeTab && !con.collapsed) {
          st.setConsoleState({ collapsed: true });
        } else {
          st.setConsoleState({ activeTab: nextTab, collapsed: false });
        }
      });
    });

    if (con.collapsed) return;

    var hasConsoleSelection = false;
    if (global.getSelection && els.consoleBody) {
      var sel = global.getSelection();
      if (sel && !sel.isCollapsed && sel.rangeCount) {
        hasConsoleSelection = Boolean(
          (sel.anchorNode && els.consoleBody.contains(sel.anchorNode)) ||
          (sel.focusNode && els.consoleBody.contains(sel.focusNode))
        );
      }
    }

    var langTag = isEn() ? 'en' : 'zh';

    if (activeTab === 'transfers') {
      var transfers = con.transfers || [];
      var txSig = langTag + ':transfers:' + transfers.map(function (tx) {
        return [tx.id, tx.progress, tx.status, tx.speed].join(':');
      }).join('|');
      if (txSig === lastConsoleBodySig && els.consoleBody.children.length > 0) return;
      if (hasConsoleSelection && els.consoleBody.children.length > 0) return;
      lastConsoleBodySig = txSig;
      var prevTxScroll = els.consoleBody.scrollTop;
      if (!transfers.length) {
        els.consoleBody.innerHTML = '<div class="wb-text-muted" style="padding:18px 0;text-align:center">' + escapeHtml(tr('暂无文件传输记录', 'No file transfer records')) + '</div>';
      } else {
        els.consoleBody.innerHTML = transfers.map(function (tx) {
          var tone = tx.status === 'done' ? 'emerald' : (tx.status === 'error' ? 'rose' : 'cyan');
          var statusText = tx.status === 'done'
            ? tr('已完成', 'Completed')
            : (tx.status === 'error' ? tr('失败', 'Failed') : tr('传输中', 'Transferring'));
          var pct = Math.max(0, Math.min(100, Number(tx.progress) || 0));
          return (
            '<div class="wb-transfer-row">' +
              '<span class="wb-truncate" style="color:var(--text-primary)">' + escapeHtml(tx.name) + '</span>' +
              '<span class="wb-text-accent wb-truncate">@' + escapeHtml(tx.serverName) + '</span>' +
              '<div class="wb-row-nowrap" style="gap:8px">' +
                '<div class="wb-progress"><div class="wb-progress-bar is-' + tone + '" style="width:' + pct + '%"></div></div>' +
                '<span style="min-width:34px;text-align:right">' + pct + '%</span>' +
              '</div>' +
              '<span class="wb-text-muted">' + escapeHtml(tx.speed || '') + '</span>' +
              '<span class="wb-badge wb-badge-' + tone + '" style="justify-self:end">' + escapeHtml(statusText) + '</span>' +
            '</div>'
          );
        }).join('');
        els.consoleBody.scrollTop = prevTxScroll;
      }
      return;
    }

    var rows = activeTab === 'diagnostics' ? (con.diagnostics || []) : (con.logs || []);
    var lastRow = rows.length ? rows[rows.length - 1] : null;
    var firstRow = rows.length ? rows[0] : null;
    var logSig = langTag + ':' + activeTab + ':' + rows.length + ':' + ((firstRow && firstRow.id) || '') + ':' + ((lastRow && (lastRow.id || lastRow.ts + lastRow.message)) || '');
    if (logSig === lastConsoleBodySig && els.consoleBody.children.length > 0) return;
    if (hasConsoleSelection && els.consoleBody.children.length > 0) return;
    lastConsoleBodySig = logSig;

    if (!rows.length) {
      els.consoleBody.innerHTML = '<div class="wb-text-muted" style="padding:18px 0;text-align:center">' + escapeHtml(tr('暂无控制台输出', 'No console output')) + '</div>';
    } else {
      var hadExistingLines = els.consoleBody.querySelectorAll('.wb-console-line').length > 0;
      var prevScrollTop = els.consoleBody.scrollTop;
      var wasAtBottom = !hadExistingLines || (els.consoleBody.scrollHeight - els.consoleBody.scrollTop - els.consoleBody.clientHeight <= 28);
      els.consoleBody.innerHTML = rows.map(function (entry) {
        var lvl = String(entry.level || 'INFO').toUpperCase();
        var lvlClass = lvl === 'ERROR'
          ? 'wb-console-lvl-error'
          : (lvl === 'WARN' ? 'wb-console-lvl-warn' : (lvl === 'SUCCESS' ? 'wb-console-lvl-success' : 'wb-console-lvl-info'));
        return (
          '<div class="wb-console-line">' +
            '<span class="wb-console-ts">[' + escapeHtml(entry.ts || '--:--:--') + ']</span>' +
            '<span class="wb-console-lvl ' + lvlClass + '">' + escapeHtml(lvl) + '</span>' +
            '<span class="wb-console-srv">[' + escapeHtml(entry.server || 'workbench') + ']</span>' +
            '<span class="wb-console-src">' + escapeHtml(entry.source || 'sys') + ':</span>' +
            '<span class="wb-console-msg">' + escapeHtml(entry.message || '') + '</span>' +
          '</div>'
        );
      }).join('');
      els.consoleBody.scrollTop = wasAtBottom ? els.consoleBody.scrollHeight : prevScrollTop;
    }
  }

  /* ==========================================================================
     Ctrl+K Command Palette
     ========================================================================== */

  function buildPaletteCommands() {
    var st = getStore();
    var state = st.getState();
    var en = isEn();
    var cmds = [];

    // 1. All dynamically registered pages — single-language title & subtitle (no bilingual mixing!)
    getPages().forEach(function (p) {
      var displayTitle = getPageDisplayTitle(p);
      var displaySub = getPageDisplayDescription(p);
      cmds.push({
        group: tr('导航页面', 'Navigation Pages'),
        icon: p.icon || 'extension',
        title: displayTitle,
        subtitle: displaySub,
        shortcut: p.shortcut ? 'Alt+' + p.shortcut : '',
        keywords: [p.id, p.title, p.enTitle, p.description, displayTitle, displaySub, p.group].join(' ').toLowerCase(),
        run: function () {
          navigate(p.id);
        }
      });
    });

    // 2. All configured servers
    state.servers.forEach(function (srv) {
      cmds.push({
        group: tr('服务器节点', 'Server Nodes'),
        icon: 'dns',
        title: srv.name + ' (' + srv.env + ')',
        subtitle: srv.host + ':' + srv.gatewayPort + ' · ' + serverStatusText(srv),
        shortcut: srv.isDefault ? tr('默认', 'DEFAULT') : '',
        keywords: [srv.name, srv.host, srv.env, srv.region, srv.agentState].join(' ').toLowerCase(),
        run: function () {
          st.setActiveServer(srv.id);
          navigate('servers', { serverId: srv.id });
        }
      });
    });

    // 3. All MCP instances
    state.mcps.forEach(function (mcp) {
      var srv = st.getServerById(mcp.serverId);
      var toolsNum = mcp.toolsCount || 0;
      cmds.push({
        group: tr('MCP 实例', 'MCP Instances'),
        icon: 'deployed_code',
        title: mcp.name,
        subtitle: ((srv && srv.name) || 'unknown') + ' · ' + mcp.exposedProtocol + ' · ' + (en ? mcp.status : loc(mcp.status)),
        shortcut: en ? (toolsNum + ' tools') : (toolsNum + ' 工具'),
        keywords: [mcp.name, mcp.slug, mcp.status, mcp.exposedProtocol, srv ? srv.name : ''].join(' ').toLowerCase(),
        run: function () {
          if (srv) st.setActiveServer(srv.id);
          navigate('mcp-hub', { inspectMcpId: mcp.id, serverId: mcp.serverId });
        }
      });
    });

    // 4. Quick actions
    var isLive = state.settings.connectionMode === 'live';
    cmds.push({
      group: tr('快捷操作', 'Quick Actions'),
      icon: 'add_circle',
      title: tr('新增服务器节点', 'Add Server Node'),
      subtitle: tr('打开服务器配置页并创建新的 Linux / Docker 节点', 'Open Server Config to create a new Linux / Docker node'),
      shortcut: tr('操作', 'Action'),
      keywords: 'new add server node host 新增 服务器 节点',
      run: function () {
        navigate('servers', { createNew: true });
      }
    });

    cmds.push({
      group: tr('快捷操作', 'Quick Actions'),
      icon: 'sync_alt',
      title: en ? 'Switch Interface Language to Simplified Chinese' : '切换界面语言为纯英文',
      subtitle: en ? 'Current language: English (en-US)' : '当前语言: 简体中文',
      shortcut: en ? '中文' : 'EN',
      keywords: 'language english chinese i18n 语言 英文 中文 切换',
      run: function () {
        toggleLanguage();
      }
    });

    cmds.push({
      group: tr('快捷操作', 'Quick Actions'),
      icon: state.settings.themeVariant === 'light' ? 'dark_mode' : 'light_mode',
      title: state.settings.themeVariant === 'light'
        ? tr('切换至深色工作台模式', 'Switch to Dark Workbench Mode')
        : tr('切换至清爽浅色模式', 'Switch to Daylight Light Mode'),
      subtitle: tr('当前主题: ', 'Current theme: ') + (state.settings.themeVariant || 'light'),
      shortcut: tr('主题', 'Theme'),
      keywords: 'light dark theme mode 浅色 深色 主题 外观 日间 夜间',
      run: function () {
        toggleLightDarkTheme();
      }
    });

    cmds.push({
      group: tr('快捷操作', 'Quick Actions'),
      icon: 'cloud_upload',
      title: tr('立即同步状态至服务端', 'Sync State to Server Now'),
      subtitle: tr('立即将当前工作台全部配置持久化保存至同源服务端 (/api/workbench/state)', 'Persist all current workbench settings to the same-origin server (/api/workbench/state)'),
      shortcut: tr('同步', 'Sync'),
      keywords: 'server sync push save backup 服务端 保存 同步 持久化',
      run: function () {
        if (!st || typeof st.saveToServerNow !== 'function') return;
        st.saveToServerNow().then(function () {
          toast(tr('已成功将工作台状态同步至服务端', 'Workbench state synced to server'), 'success');
        }).catch(function (err) {
          toast(tr('同步至服务端失败：', 'Server sync failed: ') + (err && err.message ? loc(err.message) : tr('请检查连接', 'Check connection')), 'error', 4000);
        });
      }
    });

    cmds.push({
      group: tr('快捷操作', 'Quick Actions'),
      icon: 'cloud_download',
      title: tr('从服务端重新拉取最新状态', 'Pull Latest State from Server'),
      subtitle: tr('从同源服务端重新读取工作台状态与已托管 MCP 列表', 'Reload workbench state and hosted MCP list from the same-origin server'),
      shortcut: tr('拉取', 'Pull'),
      keywords: 'server sync pull restore 服务端 拉取 恢复 同步',
      run: function () {
        if (!st || typeof st.hydrateFromServer !== 'function') return;
        st.hydrateFromServer().then(function (res) {
          if (res && res.ok) {
            toast(
              en
                ? ('Pulled ' + res.serversCount + ' server configurations from server')
                : ('已从服务端重新拉取 ' + res.serversCount + ' 台服务器配置'),
              'success'
            );
          } else {
            toast(loc((res && res.error) || tr('当前为离线预览模式', 'Offline preview mode active')), 'info');
          }
        });
      }
    });

    cmds.push({
      group: tr('快捷操作', 'Quick Actions'),
      icon: 'lock',
      title: tr('锁定工作台 / 退出登录', 'Lock Workbench / Sign Out'),
      subtitle: tr('立即清空当前会话并返回账号密码登录门禁', 'Clear current session and return to login gate'),
      shortcut: tr('锁定', 'Lock'),
      keywords: 'lock logout signout auth 锁定 退出 登录',
      run: function () {
        lockWorkbench();
      }
    });

    cmds.push({
      group: tr('快捷操作', 'Quick Actions'),
      icon: 'sync_alt',
      title: isLive
        ? tr('切换至本地模拟演示模式', 'Switch to Mock Sandbox Mode')
        : tr('切换至远端实连模式', 'Switch to Live Agent Mode'),
      subtitle: tr('当前模式: ', 'Current mode: ') + (isLive ? tr('远端实连', 'Live Mode') : tr('模拟演示', 'Mock Mode')),
      shortcut: tr('模式', 'Mode'),
      keywords: 'mock live mode switch toggle 模式 切换 实连 模拟',
      run: function () {
        toggleConnectionMode();
      }
    });

    cmds.push({
      group: tr('快捷操作', 'Quick Actions'),
      icon: 'network_check',
      title: tr('批量检测所有服务器连通性', 'Batch Test All Server Connections'),
      subtitle: en
        ? ('Run 5-stage diagnostics across all ' + state.servers.length + ' nodes and open console')
        : ('对全部 ' + state.servers.length + ' 台节点执行 5 阶段诊断并打开诊断控制台'),
      shortcut: tr('诊断', 'Diag'),
      keywords: 'test all servers diagnostics health check 批量 测试 检测 连通性',
      run: function () {
        openConsole('diagnostics');
        toast(
          en
            ? ('Testing connectivity across ' + state.servers.length + ' servers…')
            : ('开始批量检测 ' + state.servers.length + ' 台服务器连通性…'),
          'info',
          2200
        );
        var adp = getAdapter();
        Promise.all(state.servers.map(function (srv) {
          return adp.testServerConnection(srv);
        })).then(function (results) {
          var passed = results.filter(function (r) { return r && r.ok; }).length;
          toast(
            en
              ? ('Batch diagnostics complete: ' + passed + '/' + results.length + ' nodes ready')
              : ('批量诊断完成：' + passed + '/' + results.length + ' 台节点就绪'),
            passed > 0 ? 'success' : 'warning',
            3200
          );
        });
      }
    });

    cmds.push({
      group: tr('快捷操作', 'Quick Actions'),
      icon: 'terminal',
      title: state.console.collapsed
        ? tr('展开底部控制台抽屉', 'Expand Bottom Console Drawer')
        : tr('折叠底部控制台抽屉', 'Collapse Bottom Console Drawer'),
      subtitle: tr('切换部署日志 / 传输队列 / 连接诊断面板', 'Switch between deploy logs, transfer queue, and diagnostics'),
      shortcut: 'Ctrl+`',
      keywords: 'console terminal logs drawer 控制台 终端 日志',
      run: function () {
        toggleConsoleCollapsed();
      }
    });

    cmds.push({
      group: tr('快捷操作', 'Quick Actions'),
      icon: 'download',
      title: tr('下载 Windows 本机桥接与部署助手 (EXE)', 'Download Windows Local Bridge & Deployer (EXE)'),
      subtitle: tr('获取单文件 agent-nexus-deployer.exe，开启本机 Magpie 秒扫、Windows+WSL 直写与 SSH 大包直传', 'Get standalone agent-nexus-deployer.exe for local Magpie scan, Windows+WSL direct sync, and SSH streaming'),
      shortcut: 'EXE',
      keywords: 'exe download deployer bridge local windows wsl 下载 本机助手 部署器',
      run: function () {
        openDeployerDownloadModal();
      }
    });

    cmds.push({
      group: tr('快捷操作', 'Quick Actions'),
      icon: 'extension',
      title: tr('打开扩展插槽与注册 API 说明', 'Open Extension Slot & Registration API Docs'),
      subtitle: tr('在设置页动态挂载自定义页面插件', 'Mount custom page plugins dynamically in Settings'),
      shortcut: tr('扩展', 'Plugin'),
      keywords: 'extensions plugins registerPage 扩展 插件',
      run: function () {
        navigate('settings', { tab: 'extensions' });
      }
    });

    return cmds;
  }

  function openPalette() {
    ensureOverlayRoots();
    syncPaletteStaticChrome();
    paletteOpen = true;
    paletteSelectedIdx = 0;
    els.paletteInput.value = '';
    renderPaletteResults('');
    els.paletteBackdrop.setAttribute('aria-hidden', 'false');
    els.paletteBackdrop.classList.add('is-open');
    global.setTimeout(function () {
      if (els.paletteInput) els.paletteInput.focus();
    }, 10);
  }

  function closePalette() {
    if (!paletteOpen || !els.paletteBackdrop) return;
    paletteOpen = false;
    els.paletteBackdrop.classList.remove('is-open');
    els.paletteBackdrop.setAttribute('aria-hidden', 'true');
  }

  function renderPaletteResults(query) {
    var q = String(query || '').trim().toLowerCase();
    var all = buildPaletteCommands();
    paletteItems = q
      ? all.filter(function (c) { return c.keywords.indexOf(q) >= 0 || c.title.toLowerCase().indexOf(q) >= 0; })
      : all;

    if (!paletteItems.length) {
      els.paletteResults.innerHTML =
        '<div class="wb-empty" style="padding:26px;border:none">' +
          '<div class="wb-empty-title">' + escapeHtml(tr('没有匹配结果', 'No Matching Results')) + '</div>' +
          '<div class="wb-empty-desc">' + escapeHtml(tr('尝试搜索节点名称、MCP 服务名或快捷命令。', 'Try searching by node name, MCP service name, or quick action.')) + '</div>' +
        '</div>';
      return;
    }

    if (paletteSelectedIdx >= paletteItems.length) paletteSelectedIdx = 0;

    var grouped = {};
    var order = [];
    paletteItems.forEach(function (item, idx) {
      item._idx = idx;
      if (!grouped[item.group]) {
        grouped[item.group] = [];
        order.push(item.group);
      }
      grouped[item.group].push(item);
    });

    els.paletteResults.innerHTML = order.map(function (grp) {
      var rows = grouped[grp].map(function (item) {
        return (
          '<button type="button" class="wb-palette-item' + (item._idx === paletteSelectedIdx ? ' is-selected' : '') + '" data-pal-idx="' + item._idx + '">' +
            '<div class="wb-palette-item-left">' +
              '<span class="wb-palette-item-icon"><span class="material-symbols-outlined" style="font-size:16px">' + escapeHtml(item.icon) + '</span></span>' +
              '<div style="min-width:0">' +
                '<div class="wb-palette-item-title">' + escapeHtml(item.title) + '</div>' +
                '<div class="wb-palette-item-sub">' + escapeHtml(item.subtitle) + '</div>' +
              '</div>' +
            '</div>' +
            (item.shortcut ? '<span class="wb-kbd">' + escapeHtml(item.shortcut) + '</span>' : '') +
          '</button>'
        );
      }).join('');
      return '<div class="wb-palette-group-title">' + escapeHtml(grp) + '</div>' + rows;
    }).join('');

    els.paletteResults.querySelectorAll('[data-pal-idx]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        executePaletteIndex(Number(btn.getAttribute('data-pal-idx')));
      });
      btn.addEventListener('mouseenter', function () {
        paletteSelectedIdx = Number(btn.getAttribute('data-pal-idx'));
        highlightPaletteItem(false);
      });
    });
  }

  function highlightPaletteItem(shouldScroll) {
    if (!els.paletteResults) return;
    var nodes = els.paletteResults.querySelectorAll('[data-pal-idx]');
    nodes.forEach(function (el) {
      var active = Number(el.getAttribute('data-pal-idx')) === paletteSelectedIdx;
      el.classList.toggle('is-selected', active);
      if (active && shouldScroll !== false && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  function executePaletteIndex(idx) {
    var item = paletteItems[idx];
    if (!item) return;
    closePalette();
    try {
      item.run();
    } catch (err) {
      toast(tr('执行命令失败: ', 'Command failed: ') + err.message, 'error');
    }
  }

  /* ==========================================================================
     Keyboard Shortcuts & Background Live Polling
     ========================================================================== */

  function bindGlobalEvents() {
    global.addEventListener('hashchange', function () {
      if (suppressHashChange) return;
      var nextId = resolveInitialPageId();
      if (nextId && nextId !== activePageId) {
        navigate(nextId);
      }
    });

    document.addEventListener('click', function (e) {
      if (els.serverSwitcher && !els.serverSwitcher.contains(e.target)) {
        closeServerMenu();
      }
    });

    document.addEventListener('keydown', function (e) {
      if (global.MCPRelay.auth && !global.MCPRelay.auth.isAuthenticated()) {
        return;
      }
      var key = String(e.key || '').toLowerCase();

      // Ctrl+K / Cmd+K -> Command Palette
      if ((e.ctrlKey || e.metaKey) && key === 'k') {
        e.preventDefault();
        if (paletteOpen) closePalette();
        else openPalette();
        return;
      }

      // Ctrl+` -> Toggle Console
      if ((e.ctrlKey || e.metaKey) && e.key === '`') {
        e.preventDefault();
        toggleConsoleCollapsed();
        return;
      }

      // Escape -> Close topmost overlay
      if (e.key === 'Escape') {
        if (paletteOpen) {
          e.preventDefault();
          closePalette();
          return;
        }
        if (els.modalBackdrop && els.modalBackdrop.classList.contains('is-open')) {
          e.preventDefault();
          closeModal();
          return;
        }
        if (els.drawerBackdrop && els.drawerBackdrop.classList.contains('is-open')) {
          e.preventDefault();
          closeDrawer();
          return;
        }
        closeServerMenu();
        return;
      }

      // Alt+1..9 -> Navigate registered pages
      if (e.altKey && !e.ctrlKey && !e.metaKey && /^[1-9]$/.test(e.key)) {
        var pages = getPages();
        var match = pages.find(function (p) { return String(p.shortcut) === e.key; }) || pages[Number(e.key) - 1];
        if (match) {
          e.preventDefault();
          navigate(match.id);
        }
      }
    });
  }

  function setupHealthPolling() {
    if (healthPollTimer) {
      global.clearInterval(healthPollTimer);
      healthPollTimer = null;
    }
    var st = getStore();
    if (!st) return;
    var settings = st.getState().settings;
    var intervalSec = Number(settings.healthPollIntervalSec) || 0;
    if (settings.connectionMode !== 'live' || intervalSec <= 0) return;

    healthPollTimer = global.setInterval(function () {
      if (global.document && global.document.visibilityState === 'hidden') return;
      if (global.MCPRelay.auth && typeof global.MCPRelay.auth.isAuthenticated === 'function' && !global.MCPRelay.auth.isAuthenticated()) return;
      var state = st.getState();
      if (state.settings.connectionMode !== 'live') return;
      var activeSrv = st.getActiveServer();
      if (activeSrv && (activeSrv.isSelfHost || activeSrv.id === 'srv-self-host' || (activeSrv.host && activeSrv.token))) {
        getAdapter().testServerConnection(activeSrv);
      }
    }, Math.max(10, intervalSec) * 1000);
  }

  /* ==========================================================================
     Boot Entry Point
     ========================================================================== */

  function onStoreUpdate(nextState) {
    var nextLang = (nextState && nextState.settings && nextState.settings.language) === 'en-US' ? 'en-US' : 'zh-CN';
    var i18n = getI18n();
    var langChanged = Boolean(lastRenderedLang && lastRenderedLang !== nextLang);
    lastRenderedLang = nextLang;

    if (i18n && typeof i18n.setLang === 'function') {
      i18n.setLang(nextLang);
    }

    if (langChanged) {
      lastConsoleBodySig = '';
      renderStaticShellLabels();
      renderSidebarNav();
      renderTopbarChrome();
      renderConsoleDrawer();
      if (paletteOpen && els.paletteInput) {
        renderPaletteResults(els.paletteInput.value);
      }
      mountActivePage();
      if (i18n && typeof i18n.hydrate === 'function' && global.document && global.document.body) {
        i18n.hydrate(global.document.body);
      }
      if (global.MCPRelayIcons && typeof global.MCPRelayIcons.hydrate === 'function' && global.document && global.document.body) {
        global.MCPRelayIcons.hydrate(global.document.body);
      }
      return;
    }

    renderSidebarNav();
    renderTopbarChrome();
    renderHeaderActions();
    renderConsoleDrawer();

    var page = pagesMap[activePageId];
    if (page && typeof page.onStateChange === 'function' && els.pageContainer) {
      try {
        page.onStateChange(nextState, els.pageContainer, buildContext());
      } catch (err) {
        if (global.console && global.console.error) {
          global.console.error('[MCPRelay] onStateChange error in "' + page.id + '":', err);
        }
      }
    }
  }

  var shellListenersBound = false;

  function startShell() {
    var st = getStore();
    var state = st ? st.getState() : null;
    if (st && typeof st.applyAppearance === 'function') {
      st.applyAppearance(state.settings);
    }

    var initLang = (state && state.settings && state.settings.language) === 'en-US' ? 'en-US' : 'zh-CN';
    var i18n = getI18n();
    if (i18n && typeof i18n.setLang === 'function') {
      i18n.setLang(initLang);
    }
    lastRenderedLang = initLang;

    buildShellDom();
    ensureOverlayRoots();

    if (!shellListenersBound) {
      shellListenersBound = true;
      bindGlobalEvents();
      if (st) {
        st.subscribe(onStoreUpdate);
      }
      global.addEventListener('mcprelay:syncstatus', function () {
        renderCloudPill();
      });
      setupHealthPolling();
    } else {
      setupHealthPolling();
    }

    var initialPage = activePageId && pagesMap[activePageId] ? activePageId : resolveInitialPageId();
    if (initialPage) {
      activePageId = initialPage;
    }

    renderStaticShellLabels();
    renderSidebarNav();
    renderTopbarChrome();
    renderConsoleDrawer();
    mountActivePage();
    if (i18n && typeof i18n.hydrate === 'function' && global.document && global.document.body) {
      i18n.hydrate(global.document.body);
    }
    booted = true;
  }

  function hydrateAndMountShell() {
    var st = getStore();
    var appEl = document.getElementById('app');
    if (appEl && !booted) {
      appEl.style.display = '';
      appEl.innerHTML =
        '<div class="wb-boot-splash">' +
          '<div class="wb-boot-mark"><span class="material-symbols-outlined">hub</span></div>' +
          '<div class="wb-boot-text">' + escapeHtml(tr('正在从同源服务端加载智枢台状态…', 'Loading AgentNexus state from same-origin server…')) + '</div>' +
        '</div>';
      if (global.MCPRelayIcons && typeof global.MCPRelayIcons.hydrate === 'function') {
        global.MCPRelayIcons.hydrate(appEl);
      }
    }

    var hydratePromise = (st && typeof st.hydrateFromServer === 'function')
      ? Promise.resolve(st.hydrateFromServer()).catch(function () { return null; })
      : Promise.resolve(null);

    return hydratePromise.then(function () {
      startShell();
    });
  }

  function boot() {
    var st = getStore();
    if (st && typeof st.applyAppearance === 'function') {
      st.applyAppearance(st.getState().settings);
    }

    var authApi = global.MCPRelay.auth;
    if (authApi && typeof authApi.onLock === 'function') {
      authApi.onLock(cleanupOnWorkbenchLock);
    }
    if (authApi && typeof authApi.requireUnlock === 'function') {
      authApi.requireUnlock(function () {
        hydrateAndMountShell();
      });
      return;
    }
    if (authApi && typeof authApi.ensureAuthenticated === 'function') {
      authApi.ensureAuthenticated(function () {
        hydrateAndMountShell();
      });
      return;
    }

    if (booted) return;
    hydrateAndMountShell();
  }

  function pairLocalBridgeNow(baseUrl) {
    var base = String(baseUrl || 'http://127.0.0.1:17880').trim().replace(/\/+$/, '') || 'http://127.0.0.1:17880';
    var originParam = (global.location && global.location.origin) ? ('?trustOrigin=' + encodeURIComponent(global.location.origin)) : '';
    if (typeof global.fetch !== 'function') {
      global.open(base + '/' + originParam, '_blank');
      return Promise.resolve({ ok: false });
    }
    toast(tr('正在向本机助手发起授权请求，请留意桌面弹出的确认窗口…', 'Requesting authorization from Local Bridge — check your desktop dialog…'), 'info', 2800);
    return global.fetch(base + '/api/bridge/request-trust', {
      method: 'POST',
      headers: { Accept: 'application/json' }
    }).then(function (r) {
      if (r.status === 404) {
        toast(tr('当前运行的本机助手为旧版本，请先关闭旧窗口并在右上角「本机助手 EXE」重新下载最新版（或在打开的 127.0.0.1:17880 面板中保存一次当前服务器 IP）', 'Your running Local Bridge is an older build. Re-download the latest EXE from top-right "Bridge EXE", or save this server IP once in 127.0.0.1:17880.'), 'warning', 5200);
        global.open(base + '/' + originParam, '_blank');
        return { ok: false, legacy: true };
      }
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.ok && d && d.ok) {
          toast(tr('已成功授权并永久信任当前网页地址！', 'Successfully authorized and trusted this server permanently!'), 'success', 3000);
          return { ok: true };
        }
        global.open(base + '/' + originParam, '_blank');
        return { ok: false };
      });
    }).catch(function () {
      toast(tr('未检测到本机助手运行 (127.0.0.1:17880)，请先下载并双击启动 agent-nexus-deployer.exe', 'Local Bridge is not running on 127.0.0.1:17880. Download and run agent-nexus-deployer.exe first.'), 'warning', 4200);
      return { ok: false, offline: true };
    });
  }

  function openDeployerDownloadModal() {
    ui.openModal({
      title: tr('下载 Windows 本机桥接与部署助手', 'Download Windows Local Bridge & Deployer'),
      subtitle: tr('单文件零依赖可执行程序 agent-nexus-deployer.exe（无需安装 Node.js，双击即用）', 'Standalone zero-dependency binary agent-nexus-deployer.exe (no Node.js install required)'),
      width: 580,
      render: function (bodyEl) {
        var state = {
          loading: true,
          localOnline: false,
          originTrusted: false,
          legacyExe: false,
          pairing: false,
          serverHosted: false,
          sizeBytes: null,
          directUrl: '/downloads/agent-nexus-deployer.exe',
          githubReleaseUrl: 'https://github.com/pytorchzero/agent-nexus/releases/latest'
        };

        function fmtMb(bytes) {
          if (!bytes || !(bytes > 0)) return '';
          return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
        }

        function draw() {
          var sizeTag = state.sizeBytes ? (' · ' + fmtMb(state.sizeBytes)) : '';
          var localBadge = state.loading
            ? '<span class="wb-badge wb-badge-neutral">' + escapeHtml(tr('正在检测当前电脑 127.0.0.1:17880 状态…', 'Probing local 127.0.0.1:17880 bridge…')) + '</span>'
            : (state.localOnline
                ? (state.originTrusted
                    ? '<span class="wb-badge wb-badge-emerald"><span class="material-symbols-outlined" style="font-size:13px;margin-right:4px">check_circle</span>' + escapeHtml(tr('当前电脑本机助手已在线并已授权 (127.0.0.1:17880)', 'Local Bridge Online & Trusted on This PC')) + '</span>'
                    : (state.legacyExe
                        ? '<span class="wb-badge wb-badge-amber"><span class="material-symbols-outlined" style="font-size:13px;margin-right:4px">warning</span>' + escapeHtml(tr('检测到旧版 EXE 运行中 — 请关闭旧进程并下载下方新版 EXE', 'Older EXE running — Close it & download latest EXE below')) + '</span>'
                        : '<span class="wb-badge wb-badge-amber"><span class="material-symbols-outlined" style="font-size:13px;margin-right:4px">shield_lock</span>' + escapeHtml(tr('本机助手已运行，请点击右侧「一键授权当前网页」', 'Local Bridge Running — Click "Authorize This Server"')) + '</span>'))
                : '<span class="wb-badge wb-badge-amber"><span class="material-symbols-outlined" style="font-size:13px;margin-right:4px">info</span>' + escapeHtml(tr('当前电脑未运行本机助手 (127.0.0.1:17880) — 下载双击即可启用', 'Local Bridge Not Running on This PC — Download & run to enable')) + '</span>');

          var cmdText = '.\\agent-nexus-deployer.exe --port 17880';

          bodyEl.innerHTML =
            '<div style="display:flex;flex-direction:column;gap:14px">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">' +
                localBadge +
                '<div style="display:inline-flex;align-items:center;gap:6px">' +
                  '<button type="button" class="wb-btn ' + (state.originTrusted ? 'wb-btn-ghost' : 'wb-btn-primary') + ' wb-btn-sm" id="wb-pair-local-bridge-btn"' + (state.pairing ? ' disabled' : '') + '><span class="material-symbols-outlined" style="font-size:14px">verified_user</span><span>' + escapeHtml(state.pairing ? tr('正在弹窗授权…', 'Authorizing…') : tr('一键授权当前网页', 'Authorize This Server')) + '</span></button>' +
                  (state.localOnline
                    ? '<a class="wb-btn wb-btn-ghost wb-btn-sm" href="http://127.0.0.1:17880/' + (!state.originTrusted && global.location ? ('?trustOrigin=' + encodeURIComponent(global.location.origin)) : '') + '" target="_blank" rel="noopener" style="text-decoration:none"><span class="material-symbols-outlined" style="font-size:14px">open_in_new</span><span>' + escapeHtml(tr('打开本机部署器面板', 'Open Local Deployer UI')) + '</span></a>'
                    : '') +
                '</div>' +
              '</div>' +
              '<div style="padding:14px;border-radius:10px;background:var(--bg-elevated, var(--surface-2));border:1px solid var(--border-subtle);display:flex;flex-direction:column;gap:10px">' +
                '<div style="font-weight:600;font-size:13.5px;color:var(--text-primary)">' + escapeHtml(tr('选择下载通道', 'Choose Download Channel')) + '</div>' +
                '<div style="display:flex;flex-wrap:wrap;gap:10px">' +
                  '<a class="wb-btn wb-btn-primary" href="' + escapeHtml(state.directUrl) + '" download="agent-nexus-deployer.exe" style="text-decoration:none;flex:1;min-width:230px;justify-content:center">' +
                    '<span class="material-symbols-outlined" style="font-size:17px">download</span>' +
                    '<span>' + escapeHtml(tr('服务端高速直下 (.exe)', 'Direct Server Download (.exe)') + sizeTag) + '</span>' +
                  '</a>' +
                  '<a class="wb-btn wb-btn-ghost" href="' + escapeHtml(state.githubReleaseUrl) + '" target="_blank" rel="noopener" style="text-decoration:none;justify-content:center">' +
                    '<span class="material-symbols-outlined" style="font-size:16px">open_in_new</span>' +
                    '<span>' + escapeHtml(tr('GitHub Releases 下载', 'GitHub Releases')) + '</span>' +
                  '</a>' +
                '</div>' +
                '<div style="font-size:12px;color:var(--text-muted)">' +
                  escapeHtml(
                    state.serverHosted
                      ? tr('服务端已就绪本地安装包，点击「服务端高速直下」直接走你的云服务器带宽高速下载（支持 HTTP Range 断点续传）。', 'Binary is hosted directly on your server with HTTP Range resume support.')
                      : tr('点击「服务端高速直下」将自动获取最新版 agent-nexus-deployer.exe 安装包。', 'Click Direct Download to fetch the latest agent-nexus-deployer.exe binary.')
                  ) +
                '</div>' +
              '</div>' +
              '<div style="padding:12px 14px;border-radius:10px;border:1px solid var(--border-subtle);font-size:12.5px;line-height:1.7;color:var(--text-secondary)">' +
                '<div style="font-weight:600;color:var(--text-primary);margin-bottom:4px">' + escapeHtml(tr('在新电脑运行本机助手后即可解锁：', 'What the Local Bridge Unlocks on Any Workstation:')) + '</div>' +
                '<div>• ' + escapeHtml(tr('本机 ~/.config/magpie 核心配置毫秒级扫描采集、对比合并与自动 .bak 备份写回', 'Millisecond ~/.config/magpie scan, smart union merge, and safe .bak write-back')) + '</div>' +
                '<div>• ' + escapeHtml(tr('Windows 本机与全部 WSL 发行版客户端 Skills、规则与 MCP 网关一键原子直写', '1-click atomic write of Skills, Rules, and MCP Gateways across Windows & all WSL distros')) + '</div>' +
                '<div>• ' + escapeHtml(tr('新 Linux 服务器 SSH 一键装机初始化与大体积离线包 SSH 直传', '1-click bare-metal Linux server SSH provisioning and large archive SSH streaming')) + '</div>' +
              '</div>' +
              '<div style="display:flex;align-items:center;gap:8px">' +
                '<input type="text" class="wb-input wb-mono" readonly value="' + escapeHtml(cmdText) + '" style="flex:1;font-size:12px;height:34px" />' +
                '<button type="button" class="wb-btn wb-btn-sm" id="wb-copy-exe-cmd-btn">' +
                  '<span class="material-symbols-outlined" style="font-size:14px">content_copy</span>' +
                  '<span>' + escapeHtml(tr('复制静默启动命令', 'Copy Start Command')) + '</span>' +
                '</button>' +
              '</div>' +
            '</div>';

          if (global.MCPRelayIcons && typeof global.MCPRelayIcons.hydrate === 'function') {
            global.MCPRelayIcons.hydrate(bodyEl);
          }
          var copyBtn = bodyEl.querySelector('#wb-copy-exe-cmd-btn');
          if (copyBtn) {
            copyBtn.addEventListener('click', function () {
              ui.copyText(cmdText, tr('已复制启动命令', 'Copied start command'));
            });
          }
          var pairBtn = bodyEl.querySelector('#wb-pair-local-bridge-btn');
          if (pairBtn) {
            pairBtn.addEventListener('click', function () {
              state.pairing = true;
              draw();
              pairLocalBridgeNow('http://127.0.0.1:17880').then(function (res) {
                state.pairing = false;
                if (res && res.ok) {
                  state.localOnline = true;
                  state.originTrusted = true;
                  state.legacyExe = false;
                }
                draw();
              });
            });
          }
        }

        draw();

        var infoP = (typeof global.fetch === 'function')
          ? global.fetch('/api/downloads/info', { headers: { Accept: 'application/json' }, cache: 'no-store' })
              .then(function (r) { return r.ok ? r.json() : null; })
              .catch(function () { return null; })
          : Promise.resolve(null);

        var localP = (typeof global.fetch === 'function')
          ? global.fetch('http://127.0.0.1:17880/api/bridge/ping', { headers: { Accept: 'application/json' } })
              .then(function (r) { return r.ok ? r.json() : null; })
              .catch(function () { return null; })
          : Promise.resolve(null);

        Promise.all([infoP, localP]).then(function (res) {
          var info = res[0];
          var ping = res[1];
          state.localOnline = Boolean(ping && ping.ok);
          state.legacyExe = Boolean(ping && ping.ok && typeof ping.originTrusted !== 'boolean');
          state.originTrusted = Boolean(ping && ping.originTrusted === true);
          if (info && info.ok) {
            state.serverHosted = Boolean(info.localHosted);
            state.sizeBytes = info.sizeBytes || null;
            if (info.directUrl) state.directUrl = info.directUrl;
            if (info.githubReleaseUrl) state.githubReleaseUrl = info.githubReleaseUrl;
          }
          state.loading = false;
          draw();
        });
      }
    });
  }

  // Export public API onto window.MCPRelay without overwriting store/adapter
  global.MCPRelay.ui = ui;
  global.MCPRelay.registerPage = registerPage;
  global.MCPRelay.unregisterPage = unregisterPage;
  global.MCPRelay.getPages = getPages;
  global.MCPRelay.navigate = navigate;
  global.MCPRelay.openPalette = openPalette;
  global.MCPRelay.openDeployerDownloadModal = openDeployerDownloadModal;
  global.MCPRelay.pairLocalBridge = pairLocalBridgeNow;
  global.MCPRelay.boot = boot;
  global.AgentNexus = global.MCPRelay;
})(window);
