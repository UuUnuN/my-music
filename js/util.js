/* ==========================================================================
   My Music · 通用工具
   ========================================================================== */
window.MM = window.MM || {};

(function (MM) {
  'use strict';

  var U = {};

  /* ----------------------------- 文本与格式 ----------------------------- */

  var ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  U.esc = function (value) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/[&<>"']/g, function (c) {
      return ESC_MAP[c];
    });
  };

  U.icon = function (name, cls) {
    return '<svg class="icon ' + (cls || '') + '" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
  };

  U.fmtTime = function (seconds) {
    var s = Math.floor(Number(seconds) || 0);
    if (!isFinite(s) || s < 0) s = 0;
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var sec = s % 60;
    if (h > 0) {
      return h + ':' + String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
    }
    return m + ':' + String(sec).padStart(2, '0');
  };

  U.fmtBytes = function (bytes) {
    var n = Number(bytes) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
    return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB';
  };

  U.fmtDate = function (input) {
    var t = new Date(input).getTime();
    if (!isFinite(t)) return '';
    var diff = Date.now() - t;
    var min = 60 * 1000;
    var hour = 60 * min;
    var day = 24 * hour;
    if (diff < 0) diff = 0;
    if (diff < min) return '刚刚';
    if (diff < hour) return Math.floor(diff / min) + ' 分钟前';
    if (diff < day) return Math.floor(diff / hour) + ' 小时前';
    if (diff < 2 * day) return '昨天';
    if (diff < 7 * day) return Math.floor(diff / day) + ' 天前';
    var d = new Date(t);
    return d.getFullYear() + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getDate()).padStart(2, '0');
  };

  U.uid = function (prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  };

  U.debounce = function (fn, wait) {
    var timer = null;
    return function () {
      var args = arguments;
      var ctx = this;
      clearTimeout(timer);
      timer = setTimeout(function () {
        fn.apply(ctx, args);
      }, wait || 200);
    };
  };

  U.sleep = function (ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  };

  U.clamp = function (n, min, max) {
    return Math.min(max, Math.max(min, n));
  };

  U.hash = function (str) {
    var h = 0;
    var s = String(str || '');
    for (var i = 0; i < s.length; i++) {
      h = (h * 31 + s.charCodeAt(i)) | 0;
    }
    return Math.abs(h);
  };

  /** 生成 URL 安全的文件名主体：20261127-1530-ab12-night-flight */
  U.fileBase = function (title) {
    var d = new Date();
    var stamp =
      d.getFullYear() +
      String(d.getMonth() + 1).padStart(2, '0') +
      String(d.getDate()).padStart(2, '0') +
      '-' +
      String(d.getHours()).padStart(2, '0') +
      String(d.getMinutes()).padStart(2, '0') +
      String(d.getSeconds()).padStart(2, '0');
    var rand = Math.random().toString(36).slice(2, 6);
    var slug = String(title || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 34);
    return [stamp, rand, slug || 'track'].join('-');
  };

  U.extOf = function (name) {
    var m = /\.([a-z0-9]+)$/i.exec(String(name || ''));
    return m ? m[1].toLowerCase() : '';
  };

  U.norm = function (str) {
    return String(str || '').toLowerCase().replace(/\s+/g, ' ').trim();
  };

  U.initial = function (str) {
    var s = String(str || '').trim();
    return s ? s.slice(0, 1).toUpperCase() : '?';
  };

  /* ----------------------------- 封面处理 ----------------------------- */

  U.hue = function (seed) {
    return U.hash(seed) % 360;
  };

  /** 生成渐变占位封面（无封面时使用，避免额外请求） */
  U.placeholderCover = function (song) {
    var title = (song && song.title) || 'Music';
    var artist = (song && song.artist) || '';
    var h = U.hue(title + artist);
    var h2 = (h + 46) % 360;
    var letter = U.initial(title).replace(/[<>&"']/g, '');
    var svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="hsl(' + h + ' 64% 46%)"/>' +
      '<stop offset="1" stop-color="hsl(' + h2 + ' 68% 24%)"/>' +
      '</linearGradient></defs>' +
      '<rect width="300" height="300" fill="url(#g)"/>' +
      '<circle cx="238" cy="64" r="96" fill="rgba(255,255,255,.10)"/>' +
      '<circle cx="58" cy="256" r="78" fill="rgba(0,0,0,.16)"/>' +
      '<circle cx="150" cy="150" r="86" fill="none" stroke="rgba(255,255,255,.16)" stroke-width="1.5"/>' +
      '<circle cx="150" cy="150" r="60" fill="none" stroke="rgba(255,255,255,.10)" stroke-width="1"/>' +
      '<text x="150" y="153" font-family="Segoe UI,PingFang SC,Microsoft YaHei,sans-serif" font-size="112" font-weight="700" fill="rgba(255,255,255,.92)" text-anchor="middle" dominant-baseline="central">' +
      letter +
      '</text></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  };

  U.coverFor = function (song) {
    if (song && song.cover) return song.cover;
    return U.placeholderCover(song || {});
  };

  U.coverImg = function (song, alt, extra) {
    var src = U.coverFor(song);
    return (
      '<img src="' + U.esc(src) + '" alt="' + U.esc(alt || (song && song.title) || '封面') +
      '" loading="lazy" decoding="async" data-ph="1" data-title="' + U.esc((song && song.title) || '') +
      '" data-artist="' + U.esc((song && song.artist) || '') + '"' + (extra ? ' ' + extra : '') + '>'
    );
  };

  /* ----------------------------- Toast ----------------------------- */

  U.toast = function (message, type, duration) {
    var wrap = document.getElementById('toasts');
    if (!wrap) return;
    type = type || 'info';
    var iconName = type === 'ok' ? 'check' : type === 'error' ? 'alert' : type === 'warn' ? 'alert' : 'info';
    var el = document.createElement('div');
    el.className = 'toast is-' + type;
    el.innerHTML = U.icon(iconName) + '<div>' + U.esc(message) + '</div>';
    wrap.appendChild(el);

    var closed = false;
    function close() {
      if (closed) return;
      closed = true;
      el.classList.add('is-out');
      setTimeout(function () {
        el.remove();
      }, 230);
    }
    el.addEventListener('click', close);
    setTimeout(close, duration || 3600);
  };

  /* ----------------------------- 弹窗 ----------------------------- */

  var activeModal = null;

  function closeModal() {
    var overlay = document.getElementById('overlay');
    if (!overlay) return;
    overlay.hidden = true;
    document.body.style.removeProperty('overflow');
    document.onkeydown = null;
    if (activeModal && activeModal.onClose) {
      try { activeModal.onClose(); } catch (e) { /* noop */ }
    }
    var restore = activeModal && activeModal.restoreFocus;
    activeModal = null;
    if (restore && typeof restore.focus === 'function') {
      try { restore.focus(); } catch (e) { /* noop */ }
    }
  }

  /**
   * 打开弹窗
   * @param {{title:string, sub?:string, body?:string, actions?:Array, wide?:boolean,
   *          closable?:boolean, onMount?:Function, onClose?:Function}} opts
   */
  U.modal = function (opts) {
    var overlay = document.getElementById('overlay');
    var modal = document.getElementById('modal');
    if (!overlay || !modal) return { close: function () {} };

    opts = opts || {};
    var actions = opts.actions || [];
    var bodyHtml = opts.body || '';

    modal.className = 'modal' + (opts.wide ? ' modal-wide' : '');
    modal.innerHTML =
      '<div class="modal-head">' +
      '<div><h3 id="modalTitle">' + U.esc(opts.title || '') + '</h3>' +
      (opts.sub ? '<p class="modal-sub">' + opts.sub + '</p>' : '') +
      '</div>' +
      (opts.closable === false ? '' : '<button class="icon-btn" data-modal-close aria-label="关闭">' + U.icon('close') + '</button>') +
      '</div>' +
      '<div class="modal-body">' + bodyHtml + '</div>' +
      (actions.length
        ? '<div class="modal-actions">' +
          actions
            .map(function (a, i) {
              return (
                '<button class="btn ' + (a.class || '') + '" data-modal-action="' + i + '"' +
                (a.disabled ? ' disabled' : '') + '>' +
                (a.icon ? U.icon(a.icon) : '') + U.esc(a.label || '') +
                '</button>'
              );
            })
            .join('') +
          '</div>'
        : '');

    activeModal = {
      restoreFocus: document.activeElement,
      onClose: opts.onClose
    };

    overlay.hidden = false;
    document.body.style.overflow = 'hidden';

    modal.querySelectorAll('[data-modal-close]').forEach(function (btn) {
      btn.addEventListener('click', closeModal);
    });

    modal.querySelectorAll('[data-modal-action]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var action = actions[Number(btn.getAttribute('data-modal-action'))];
        if (!action) return;
        var stayOpen = false;
        if (typeof action.onClick === 'function') {
          var result = action.onClick({ modal: modal, close: closeModal, button: btn });
          stayOpen = result === false || action.keepOpen === true;
        }
        if (!stayOpen) closeModal();
      });
    });

    overlay.onmousedown = function (e) {
      if (e.target === overlay && opts.closable !== false) closeModal();
    };

    document.onkeydown = function (e) {
      if (e.key === 'Escape' && activeModal) {
        e.preventDefault();
        closeModal();
      }
    };

    if (typeof opts.onMount === 'function') {
      try { opts.onMount(modal, closeModal); } catch (e) { console.error(e); }
    }

    var focusTarget = modal.querySelector('input:not([type=hidden]), textarea, select, .btn-accent, button');
    if (focusTarget) {
      setTimeout(function () {
        try { focusTarget.focus(); } catch (e) { /* noop */ }
      }, 40);
    }

    return { close: closeModal, el: modal };
  };

  U.confirm = function (opts) {
    return new Promise(function (resolve) {
      var done = false;
      U.modal({
        title: opts.title || '确认操作',
        sub: opts.sub ? U.esc(opts.sub) : '',
        body: opts.body || '',
        closable: true,
        onClose: function () {
          if (!done) resolve(false);
        },
        actions: [
          { label: opts.cancelText || '取消', class: 'btn-ghost' },
          {
            label: opts.confirmText || '确定',
            class: opts.danger ? 'btn-danger' : 'btn-accent',
            onClick: function () {
              done = true;
              resolve(true);
            }
          }
        ]
      });
    });
  };

  U.prompt = function (opts) {
    return new Promise(function (resolve) {
      var done = false;
      var value = opts.value || '';
      U.modal({
        title: opts.title || '输入内容',
        sub: opts.sub ? U.esc(opts.sub) : '',
        body:
          '<div class="field"><label for="promptInput">' + U.esc(opts.label || '名称') + '</label>' +
          '<input class="input" id="promptInput" maxlength="' + (opts.maxLength || 60) + '" placeholder="' +
          U.esc(opts.placeholder || '') + '" value="' + U.esc(value) + '"></div>',
        onClose: function () {
          if (!done) resolve(null);
        },
        actions: [
          { label: '取消', class: 'btn-ghost' },
          {
            label: opts.confirmText || '保存',
            class: 'btn-accent',
            onClick: function (ctx) {
              var input = ctx.modal.querySelector('#promptInput');
              var v = input ? input.value.trim() : '';
              if (!v) {
                if (input) input.focus();
                return false;
              }
              done = true;
              resolve(v);
            }
          }
        ],
        onMount: function (modal) {
          var input = modal.querySelector('#promptInput');
          if (input) {
            input.addEventListener('keydown', function (e) {
              if (e.key === 'Enter') {
                e.preventDefault();
                var btn = modal.querySelector('[data-modal-action="1"]');
                if (btn) btn.click();
              }
            });
          }
        }
      });
    });
  };

  MM.util = U;
})(window.MM);
