/* ==========================================================================
   My Music · 上传音乐
   本地元数据读取 → GitHub Contents API 上传 → 自动更新 data/songs.json
   ========================================================================== */
(function (MM) {
  'use strict';

  var U = MM.util;
  var L = MM.Library;
  var GH = MM.GitHub;
  var Meta = MM.Metadata;
  var esc = U.esc;
  var icon = U.icon;

  var MB = 1024 * 1024;
  var LIMITS = {
    hard: 100 * MB,
    strongWarn: 50 * MB,
    warn: 25 * MB
  };

  var state = {
    items: [],
    busy: false,
    draft: null,
    info: null,
    verifying: false,
    verifyError: '',
    mounted: false,
    autoVerified: false
  };

  var els = {};

  /* ==========================================================================
     挂载
     ========================================================================== */

  function mount(root) {
    els.root = root;
    state.draft = L.config();

    root.innerHTML = pageHtml();
    els.list = root.querySelector('#uploadList');
    els.bar = root.querySelector('#uploadBar');
    els.configCard = root.querySelector('#configCard');
    els.configStatus = root.querySelector('#configStatus');
    els.storage = root.querySelector('#storageCard');
    els.audioPicker = root.querySelector('#audioPicker');
    els.coverPicker = root.querySelector('#coverPicker');

    renderList();
    renderBar();
    renderConfigCard();
    renderStorage();
    renderConfigStatus();

    if (!state.mounted) {
      bind(root);
      state.mounted = true;
    }

    if (L.hasConfig() && !state.autoVerified) {
      state.autoVerified = true;
      verifyConnection(false);
    }
  }

  function pageHtml() {
    return '<div class="page-head">' +
      '<div class="page-head-copy">' +
      '<h1 class="page-title">上传音乐</h1>' +
      '<p class="page-desc">直接上传到你自己的 GitHub 仓库，歌曲数据会自动写入 <code>data/songs.json</code>，前台列表随之更新。</p>' +
      '</div>' +
      '<div class="page-head-side">' +
      '<a class="btn btn-ghost" href="#/songs">' + icon('music') + '查看歌曲列表</a>' +
      '</div>' +
      '</div>' +

      '<div class="notice notice-warn" style="margin-top:18px">' + icon('alert') +
      '<div><strong>关于安全</strong>：GitHub Pages 是公开静态站点，写权限 Token 只保存在当前浏览器的本地存储中，不会写进网页文件或仓库。' +
      '建议在<strong>本地运行网站</strong>时上传（例如 <code>npx serve</code>），上传完成后可点击「清除」删除 Token。' +
      '不要在共用电脑或访客可访问的浏览器里保存 Token。</div></div>' +

      '<div class="upload-layout" style="margin-top:18px">' +
      '<div class="upload-main">' +

      '<div class="dropzone" data-u-act="pick-files" role="button" tabindex="0" aria-label="选择音乐文件">' +
      '<div class="dz-icon">' + icon('cloud') + '</div>' +
      '<div class="dz-title">拖拽音乐到这里，或 <em>点击选择文件</em></div>' +
      '<div class="dz-desc">支持 MP3 · WAV · FLAC · OGG · M4A，可一次选择多首<br>单个文件不超过 100MB（GitHub 限制），建议 25MB 以内<br>点击歌曲封面可更换封面图片（JPG / PNG / WebP）</div>' +
      '<input id="audioPicker" type="file" multiple accept=".mp3,.wav,.flac,.ogg,.m4a,audio/*" hidden>' +
      '</div>' +
      '<input id="coverPicker" type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" hidden>' +

      '<div id="uploadBar"></div>' +
      '<div class="upload-list" id="uploadList"></div>' +
      '</div>' +

      '<aside class="upload-side">' +
      '<section class="config-card" id="configCard"></section>' +
      '<section class="config-card" id="storageCard"></section>' +
      limitsCard() +
      '</aside>' +
      '</div>';
  }

  function limitsCard() {
    return '<section class="config-card">' +
      '<div class="config-head">' + icon('info') + 'GitHub 限制' +
      '<span class="pill">请留意</span></div>' +
      '<div class="config-body">' +
      '<div class="field-hint">' +
      '• 单个文件硬限制 <b>100MB</b>，超过会被 GitHub 拒绝<br>' +
      '• 建议单曲压缩到 <b>25MB</b> 以内，移动端加载更快<br>' +
      '• GitHub Pages 站点总大小限制约 <b>1GB</b><br>' +
      '• Pages 每月软带宽限制约 <b>100GB</b><br>' +
      '• 音频请使用二进制文件直接上传，不要把音频转成 Base64 存进仓库，也不要用 Git LFS 提供 Pages 音频' +
      '</div>' +
      '<div class="notice" style="margin-top:2px">' + icon('info') +
      '<div>上传时使用 base64 只是 GitHub API 的<strong>传输格式</strong>，仓库里保存的仍是原始音频文件。' +
      '每次上传都会产生一次 Commit，Pages 通常 1–2 分钟内更新。</div></div>' +
      '</div></section>';
  }

  /* ==========================================================================
     事件绑定
     ========================================================================== */

  function bind(root) {
    root.addEventListener('click', function (e) {
      var el = e.target.closest('[data-u-act]');
      if (!el) return;
      var act = el.getAttribute('data-u-act');
      var uid = el.getAttribute('data-uid');

      if (act === 'pick-files') {
        e.preventDefault();
        if (els.audioPicker) els.audioPicker.click();
      } else if (act === 'pick-cover') {
        e.preventDefault();
        if (!els.coverPicker) return;
        els.coverPicker.setAttribute('data-uid', uid);
        els.coverPicker.click();
      } else if (act === 'remove') {
        e.preventDefault();
        removeItem(uid);
      } else if (act === 'retry') {
        e.preventDefault();
        retryItem(uid);
      } else if (act === 'upload-all') {
        e.preventDefault();
        uploadAll();
      } else if (act === 'clear-list') {
        e.preventDefault();
        clearList();
      } else if (act === 'save-config') {
        e.preventDefault();
        saveConfig();
      } else if (act === 'verify') {
        e.preventDefault();
        verifyConnection(true);
      } else if (act === 'clear-config') {
        e.preventDefault();
        clearConfig();
      } else if (act === 'toggle-token') {
        e.preventDefault();
        var input = root.querySelector('[data-cfg="token"]');
        if (input) input.type = input.type === 'password' ? 'text' : 'password';
      }
    });

    root.addEventListener('input', function (e) {
      var field = e.target.closest('[data-field]');
      if (field) {
        var item = findItem(field.getAttribute('data-uid'));
        if (item) {
          var key = field.getAttribute('data-field');
          item[key] = field.value;
          item.touched[key] = true;
        }
        return;
      }
      var cfg = e.target.closest('[data-cfg]');
      if (cfg && state.draft) {
        var k = cfg.getAttribute('data-cfg');
        state.draft[k] = cfg.type === 'checkbox' ? cfg.checked : cfg.value;
      }
    });

    root.addEventListener('change', function (e) {
      if (e.target === els.audioPicker) {
        addFiles(e.target.files);
        e.target.value = '';
        return;
      }
      if (e.target === els.coverPicker) {
        var uid = e.target.getAttribute('data-uid');
        var item = findItem(uid);
        if (item && e.target.files && e.target.files[0]) {
          setCover(item, e.target.files[0]);
        }
        e.target.value = '';
      }
    });

    // 键盘：空格 / 回车打开文件选择
    root.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var dz = e.target.closest('.dropzone');
      if (dz) {
        e.preventDefault();
        if (els.audioPicker) els.audioPicker.click();
      }
    });

    // 拖拽
    root.addEventListener('dragenter', function (e) {
      var dz = e.target.closest('.dropzone');
      if (!dz) return;
      e.preventDefault();
      dz.classList.add('is-over');
    });

    root.addEventListener('dragover', function (e) {
      if (e.target.closest('.dropzone')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }
    });

    root.addEventListener('dragleave', function (e) {
      var dz = e.target.closest('.dropzone');
      if (dz && !dz.contains(e.relatedTarget)) dz.classList.remove('is-over');
    });

    root.addEventListener('drop', function (e) {
      var dz = e.target.closest('.dropzone');
      if (!dz) return;
      e.preventDefault();
      dz.classList.remove('is-over');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        addFiles(e.dataTransfer.files);
      }
    });

    window.addEventListener('beforeunload', function (e) {
      if (state.busy) {
        e.preventDefault();
        e.returnValue = '歌曲正在上传中，确定要离开吗？';
        return e.returnValue;
      }
    });
  }

  /* ==========================================================================
     文件与元数据
     ========================================================================== */

  function findItem(uid) {
    return state.items.filter(function (i) { return i.uid === uid; })[0] || null;
  }

  function addFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    var added = 0;

    files.forEach(function (file) {
      if (!Meta.isAudio(file) || ['mp3', 'wav', 'flac', 'ogg', 'm4a'].indexOf(U.extOf(file.name)) === -1) {
        U.toast('跳过不支持的文件：' + file.name, 'warn', 2600);
        return;
      }
      var duplicate = state.items.some(function (i) {
        return i.file && i.file.name === file.name && i.file.size === file.size;
      });
      if (duplicate) {
        U.toast('文件已在列表中：' + file.name, 'info', 2200);
        return;
      }

      var item = {
        uid: U.uid('u'),
        file: file,
        title: Meta.cleanFileName(file.name) || file.name,
        artist: '',
        album: '',
        genre: '',
        duration: 0,
        coverBlob: null,
        coverMime: '',
        coverUrl: '',
        coverFromTag: false,
        status: 'reading',
        progress: 0,
        stage: '读取元数据…',
        error: '',
        song: null,
        touched: { title: false, artist: false, album: false, genre: false }
      };

      if (file.size > LIMITS.hard) {
        item.status = 'blocked';
        item.error = '文件大小 ' + U.fmtBytes(file.size) + '，超过 GitHub 单文件 100MB 限制，无法上传。';
      }

      state.items.unshift(item);
      added++;
      if (item.status !== 'blocked') readMetadata(item);
      else renderList();
    });

    if (added) {
      renderList();
      renderBar();
      U.toast('已添加 ' + added + ' 个文件', 'ok', 1800);
    }
  }

  function readMetadata(item) {
    Meta.read(item.file).then(function (tags) {
      if (!tags) { item.status = 'ready'; updateItemDom(item); renderBar(); return; }

      Object.keys(item.touched).forEach(function (key) {
        if (!item.touched[key] && tags[key]) item[key] = tags[key];
      });

      item.duration = tags.duration || 0;

      if (tags.picture && !item.coverBlob) {
        var pic = Meta.pictureToBlob(tags.picture, U.fileBase(item.title || 'cover'));
        if (pic) {
          item.coverBlob = pic.blob;
          item.coverMime = pic.mime;
          item.coverFromTag = true;
          if (item.coverUrl) URL.revokeObjectURL(item.coverUrl);
          item.coverUrl = URL.createObjectURL(pic.blob);
        }
      }

      item.status = item.file.size > LIMITS.hard ? 'blocked' : 'ready';
      if (item.file.size > LIMITS.strongWarn) {
        item.stage = '文件较大（' + U.fmtBytes(item.file.size) + '），上传可能较慢';
      } else if (item.file.size > LIMITS.warn) {
        item.stage = '文件偏大，建议压缩后再上传';
      }
      updateItemDom(item);
      renderBar();
    }).catch(function (err) {
      console.warn(err);
      item.status = 'ready';
      item.stage = '未能读取标签，可手动填写';
      updateItemDom(item);
      renderBar();
    });
  }

  function setCover(item, file) {
    if (!Meta.isImage(file)) {
      U.toast('封面仅支持 JPG / PNG / WebP', 'warn');
      return;
    }
    if (file.size > 8 * MB) {
      U.toast('封面图片不能超过 8MB', 'warn');
      return;
    }
    item.coverBlob = file;
    item.coverMime = file.type || 'image/jpeg';
    item.coverFromTag = false;
    item.coverUploaded = false;
    item.coverPath = '';
    if (item.coverUrl) URL.revokeObjectURL(item.coverUrl);
    item.coverUrl = URL.createObjectURL(file);
    updateItemDom(item);
    U.toast('封面已更新', 'ok', 1600);
  }

  function removeItem(uid) {
    var item = findItem(uid);
    if (!item) return;
    if (item.status === 'uploading' || state.busy) {
      U.toast('正在上传，暂时不能移除', 'warn');
      return;
    }
    if (item.coverUrl) URL.revokeObjectURL(item.coverUrl);
    state.items = state.items.filter(function (i) { return i.uid !== uid; });
    renderList();
    renderBar();
  }

  function clearList() {
    if (state.busy) {
      U.toast('上传进行中，请等待完成', 'warn');
      return;
    }
    var keep = state.items.filter(function (i) { return i.status === 'uploading'; });
    state.items.forEach(function (i) {
      if (i.coverUrl && keep.indexOf(i) === -1) URL.revokeObjectURL(i.coverUrl);
    });
    state.items = keep;
    renderList();
    renderBar();
  }

  /* ==========================================================================
     列表渲染
     ========================================================================== */

  function itemHtml(item) {
    var ext = U.extOf(item.file.name).toUpperCase();
    var cover = item.coverUrl || U.placeholderCover({ title: item.title });
    return '<article class="u-item' + (item.status === 'done' ? ' is-done' : item.status === 'error' || item.status === 'blocked' ? ' is-error' : '') + '" data-item="' + esc(item.uid) + '">' +
      '<div class="u-cover" data-u-act="pick-cover" data-uid="' + esc(item.uid) + '" title="点击更换封面">' +
      '<img src="' + esc(cover) + '" alt="封面预览">' +
      '</div>' +
      '<div class="u-main">' +
      '<div class="u-top">' +
      '<div style="min-width:0"><div class="u-name">' + esc(item.file.name) + '</div>' +
      '<div class="u-sub">' + ext + ' · ' + U.fmtBytes(item.file.size) +
      (item.duration ? ' · ' + U.fmtTime(item.duration) : '') +
      (item.coverFromTag ? ' · 已读取内嵌封面' : '') + '</div></div>' +
      '<button class="icon-btn" data-u-act="remove" data-uid="' + esc(item.uid) + '" aria-label="移除文件" title="移除">' + icon('close') + '</button>' +
      '</div>' +
      '<div class="u-fields">' +
      '<input class="input" data-field="title" data-uid="' + esc(item.uid) + '" value="' + esc(item.title) + '" placeholder="歌曲名称" aria-label="歌曲名称">' +
      '<input class="input" data-field="artist" data-uid="' + esc(item.uid) + '" value="' + esc(item.artist) + '" placeholder="歌手" aria-label="歌手">' +
      '<input class="input" data-field="album" data-uid="' + esc(item.uid) + '" value="' + esc(item.album) + '" placeholder="专辑" aria-label="专辑">' +
      '<input class="input" data-field="genre" data-uid="' + esc(item.uid) + '" value="' + esc(item.genre) + '" placeholder="流派（可选）" aria-label="流派">' +
      '</div>' +
      '<div class="u-foot">' +
      '<div class="u-progress"><div class="progress"><i style="width:' + Math.round(item.progress * 100) + '%"></i></div>' +
      '<div class="u-stage">' + esc(stageText(item)) + '</div></div>' +
      '<button class="btn btn-sm btn-ghost" data-u-act="retry" data-uid="' + esc(item.uid) + '"' +
      (item.status === 'error' || item.status === 'blocked' ? '' : ' hidden') + '>' + icon('refresh') + '重试</button>' +
      '</div></div></article>';
  }

  function stageText(item) {
    if (item.status === 'reading') return '读取元数据…';
    if (item.status === 'uploading') return item.stage + (item.progress > 0 ? ' · ' + Math.round(item.progress * 100) + '%' : '');
    if (item.status === 'done') return '上传成功，歌曲已加入音乐库';
    if (item.status === 'error' || item.status === 'blocked') return item.error || '上传失败';
    if (item.status === 'ready') {
      if (item.file.size > LIMITS.hard) return '超过 GitHub 单文件限制';
      if (item.file.size > LIMITS.strongWarn) return '文件较大（' + U.fmtBytes(item.file.size) + '），上传较慢';
      if (item.file.size > LIMITS.warn) return '文件偏大，建议压缩到 25MB 以内';
      return '等待上传';
    }
    return item.stage || '等待上传';
  }

  function renderList() {
    if (!els.list) return;
    if (!state.items.length) {
      els.list.innerHTML = '<div class="notice">' + icon('info') +
        '<div>选择音乐后，这里会显示文件信息。歌曲标题、歌手、专辑会自动从文件标签读取，读取失败时可以手动填写。</div></div>';
      return;
    }
    els.list.innerHTML = state.items.map(itemHtml).join('');
  }

  function updateItemDom(item) {
    if (!els.list) return;
    var el = els.list.querySelector('[data-item="' + cssEscape(item.uid) + '"]');
    if (!el) return;

    var titleInput = el.querySelector('[data-field="title"]');
    var artistInput = el.querySelector('[data-field="artist"]');
    var albumInput = el.querySelector('[data-field="album"]');
    var genreInput = el.querySelector('[data-field="genre"]');
    if (titleInput && !item.touched.title) titleInput.value = item.title;
    if (artistInput && !item.touched.artist) artistInput.value = item.artist;
    if (albumInput && !item.touched.album) albumInput.value = item.album;
    if (genreInput && !item.touched.genre) genreInput.value = item.genre;

    var coverImg = el.querySelector('.u-cover img');
    if (coverImg && item.coverUrl && coverImg.getAttribute('src') !== item.coverUrl) {
      coverImg.src = item.coverUrl;
    }

    var sub = el.querySelector('.u-sub');
    if (sub) {
      sub.textContent = U.extOf(item.file.name).toUpperCase() + ' · ' + U.fmtBytes(item.file.size) +
        (item.duration ? ' · ' + U.fmtTime(item.duration) : '') +
        (item.coverFromTag ? ' · 已读取内嵌封面' : '');
    }

    var bar = el.querySelector('.progress');
    var fill = el.querySelector('.progress > i');
    var stage = el.querySelector('.u-stage');
    var retry = el.querySelector('[data-u-act="retry"]');
    var remove = el.querySelector('[data-u-act="remove"]');

    el.classList.toggle('is-done', item.status === 'done');
    el.classList.toggle('is-error', item.status === 'error' || item.status === 'blocked');
    if (bar) {
      bar.classList.toggle('is-done', item.status === 'done');
      bar.classList.toggle('is-error', item.status === 'error' || item.status === 'blocked');
    }
    if (fill) fill.style.width = Math.round(item.progress * 100) + '%';
    if (stage) stage.textContent = stageText(item);
    if (retry) retry.hidden = !(item.status === 'error' || item.status === 'blocked');
    if (remove) remove.disabled = item.status === 'uploading';

    // 同步顶部总进度（不重建 DOM，避免按钮闪烁）
    var totalFill = document.querySelector('#uploadBar .ub-total .progress > i');
    if (totalFill && state.items.length) {
      var sum = state.items.reduce(function (acc, i) {
        return acc + (i.status === 'done' ? 1 : (i.progress || 0));
      }, 0);
      totalFill.style.width = Math.round((sum / state.items.length) * 100) + '%';
    }
  }

  function cssEscape(value) {
    if (window.CSS && typeof CSS.escape === 'function') return CSS.escape(value);
    return String(value).replace(/["\\]/g, '\\$&');
  }

  function renderBar() {
    if (!els.bar) return;
    var total = state.items.length;
    var done = state.items.filter(function (i) { return i.status === 'done'; }).length;
    var failed = state.items.filter(function (i) { return i.status === 'error' || i.status === 'blocked'; }).length;
    var pending = state.items.filter(function (i) { return i.status === 'ready' || i.status === 'reading'; }).length;
    var uploading = state.items.filter(function (i) { return i.status === 'uploading'; }).length;
    var totalBytes = state.items.reduce(function (sum, i) { return sum + (i.file ? i.file.size : 0); }, 0);
    var progress = total ? state.items.reduce(function (sum, i) { return sum + (i.status === 'done' ? 1 : i.progress); }, 0) / total : 0;

    var configured = L.hasConfig();
    var canUpload = total > 0 && (pending + uploading) > 0 && !state.busy && configured;

    els.bar.innerHTML =
      '<div class="upload-bar">' +
      '<div class="ub-info">' +
      '<div class="ub-title">' + (total ? '共 ' + total + ' 个文件 · ' + U.fmtBytes(totalBytes) : '还没有选择文件') + '</div>' +
      '<div class="ub-sub">' +
      '待上传 ' + pending + ' · 已完成 ' + done + (failed ? ' · 失败 ' + failed : '') +
      (!configured ? ' · 请先在「GitHub 上传配置」中保存仓库与 Token' : '') +
      '</div></div>' +
      '<div class="ub-actions">' +
      '<button class="btn btn-ghost btn-sm" data-u-act="clear-list"' + (state.busy || !total ? ' disabled' : '') + '>清空列表</button>' +
      '<button class="btn btn-accent" data-u-act="upload-all"' + (canUpload ? '' : ' disabled') + '>' +
      icon('upload') + (state.busy ? '上传中…' : '开始上传') + '</button>' +
      '</div>' +
      (total ? '<div class="ub-total"><div class="progress' + (done === total && total ? ' is-done' : '') + '"><i style="width:' + Math.round(progress * 100) + '%"></i></div></div>' : '') +
      '</div>';
  }

  /* ==========================================================================
     配置与连接测试
     ========================================================================== */

  function renderConfigCard() {
    if (!els.configCard) return;
    var cfg = state.draft || L.config();
    var configured = L.hasConfig();

    els.configCard.innerHTML =
      '<div class="config-head">' + icon('github') + 'GitHub 上传配置' +
      '<span class="pill ' + (configured ? 'pill-ok' : 'pill-warn') + '">' + (configured ? '已保存' : '未配置') + '</span></div>' +
      '<div class="config-body">' +
      '<div class="config-row">' +
      '<div class="field"><label for="cfgOwner">仓库所有者</label>' +
      '<input class="input" id="cfgOwner" data-cfg="owner" value="' + esc(cfg.owner) + '" placeholder="your-name" autocomplete="off" spellcheck="false"></div>' +
      '<div class="field"><label for="cfgRepo">仓库名称</label>' +
      '<input class="input" id="cfgRepo" data-cfg="repo" value="' + esc(cfg.repo) + '" placeholder="my-music" autocomplete="off" spellcheck="false"></div>' +
      '</div>' +
      '<div class="field"><label for="cfgBranch">分支</label>' +
      '<input class="input" id="cfgBranch" data-cfg="branch" value="' + esc(cfg.branch || 'main') + '" placeholder="main" autocomplete="off" spellcheck="false"></div>' +
      '<div class="field"><label for="cfgToken">Fine-grained Token</label>' +
      '<div class="token-wrap">' +
      '<input class="input" id="cfgToken" data-cfg="token" type="password" value="" placeholder="' +
      (configured && cfg.token ? '已保存，留空则保持不变' : 'github_pat_...') + '" autocomplete="off" spellcheck="false">' +
      '<button class="icon-btn" data-u-act="toggle-token" aria-label="显示或隐藏 Token" title="显示 / 隐藏">' + icon('key') + '</button>' +
      '</div>' +
      '<p class="field-hint">仅需对该仓库开放 <b>Contents: Read and write</b> 权限。Token 不会写入仓库。</p></div>' +
      '<label class="checkline"><input type="checkbox" data-cfg="remember"' + (cfg.remember !== false ? ' checked' : '') + '> 在此浏览器记住配置（取消则仅当前标签页有效）</label>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<button class="btn btn-accent btn-sm" data-u-act="save-config">' + icon('check') + '保存配置</button>' +
      '<button class="btn btn-sm" data-u-act="verify"' + (state.verifying ? ' disabled' : '') + '>' + icon('refresh') + '测试连接</button>' +
      '<button class="btn btn-sm btn-danger" data-u-act="clear-config">清除凭证</button>' +
      '</div>' +
      '<div class="field-hint" id="configStatus">' + statusText() + '</div>' +
      '</div>';

    els.configStatus = document.getElementById('configStatus');
  }

  function statusText() {
    if (state.verifying) return '正在连接 GitHub…';
    if (state.verifyError) return '<span style="color:#fca5a5">' + esc(state.verifyError) + '</span>';
    if (state.info) {
      var info = state.info;
      return '<span class="pill pill-ok">已连接</span> ' + esc(info.owner + '/' + info.repo) +
        ' · 分支 ' + esc(info.branch) +
        ' · 已有 ' + info.songsCount + ' 首歌' +
        (info.rate && info.rate.remaining != null ? ' · API 剩余 ' + esc(info.rate.remaining) : '') +
        (info.branchMismatch ? '<br>提示：仓库默认分支是 ' + esc(info.defaultBranch) + '，请确认上传分支正确。' : '');
    }
    return '填写后点击「测试连接」检查仓库与权限。';
  }

  function renderConfigStatus() {
    var el = document.getElementById('configStatus');
    if (el) {
      el.innerHTML = statusText();
    } else {
      renderConfigCard();
      return;
    }
    var verifyBtn = els.root && els.root.querySelector('[data-u-act="verify"]');
    if (verifyBtn) verifyBtn.disabled = state.verifying;
  }

  function saveConfig() {
    var draft = state.draft || {};
    var owner = String(draft.owner || '').trim();
    var repo = String(draft.repo || '').trim();
    var branch = String(draft.branch || 'main').trim() || 'main';
    var token = String(draft.token || '').trim() || L.config().token;

    if (!owner || !repo || !token) {
      U.toast('请填写仓库所有者、仓库名称和 Token', 'warn', 3000);
      return;
    }
    if (!/^[A-Za-z0-9-_.]+$/.test(owner) || !/^[A-Za-z0-9-_.]+$/.test(repo)) {
      U.toast('仓库所有者 / 名称格式不正确', 'warn', 2800);
      return;
    }

    L.saveConfig({
      owner: owner,
      repo: repo,
      branch: branch,
      token: token,
      remember: draft.remember !== false
    });
    state.draft = L.config();
    state.info = null;
    state.verifyError = '';
    renderConfigCard();
    renderBar();
    if (MM.App && MM.App.renderSidebar) MM.App.renderSidebar();
    U.toast('上传配置已保存到当前浏览器', 'ok', 2600);
    verifyConnection(false);
  }

  function clearConfig() {
    U.confirm({
      title: '清除上传凭证',
      sub: '会从当前浏览器删除仓库配置和 Token，已上传的音乐不受影响。',
      confirmText: '清除',
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      L.clearConfig();
      state.draft = L.config();
      state.info = null;
      state.verifyError = '';
      renderConfigCard();
      renderStorage();
      renderBar();
      if (MM.App && MM.App.renderSidebar) MM.App.renderSidebar();
      U.toast('凭证已清除', 'info', 2000);
    });
  }

  function verifyConnection(showToast) {
    var cfg = {
      owner: String((state.draft && state.draft.owner) || '').trim(),
      repo: String((state.draft && state.draft.repo) || '').trim(),
      branch: String((state.draft && state.draft.branch) || 'main').trim() || 'main',
      token: String((state.draft && state.draft.token) || '').trim() || L.config().token
    };

    if (!cfg.owner || !cfg.repo || !cfg.token) {
      if (showToast) U.toast('请先填写并保存仓库信息与 Token', 'warn');
      return;
    }

    state.verifying = true;
    state.verifyError = '';
    renderConfigStatus();

    GH.verify(cfg)
      .then(function (info) {
        state.info = info;
        state.verifying = false;
        renderConfigStatus();
        renderStorage();
        if (showToast) {
          U.toast('连接成功：' + info.owner + '/' + info.repo + '（' + info.songsCount + ' 首歌曲）', 'ok', 3200);
        }
      })
      .catch(function (err) {
        state.verifying = false;
        state.verifyError = err.message || '连接失败';
        renderConfigStatus();
        if (showToast) U.toast('连接失败：' + state.verifyError, 'error', 5200);
      });
  }

  /* ==========================================================================
     存储信息
     ========================================================================== */

  function renderStorage() {
    if (!els.storage) return;
    var info = state.info;
    var songsCount = MM.App ? MM.App.getSongs().length : 0;
    var sizeMB = info ? info.sizeKB / 1024 : 0;
    var pct = info ? Math.min(100, (sizeMB / 1024) * 100) : 0;

    els.storage.innerHTML =
      '<div class="config-head">' + icon('folder') + '仓库用量' +
      '<span class="pill">' + (info ? '最近检测' : '未检测') + '</span></div>' +
      '<div class="config-body">' +
      '<div class="storage-row"><span>仓库体积</span><b>' + (info ? sizeMB.toFixed(1) + ' MB' : '—') + '</b></div>' +
      '<div class="storage-bar"><i' + (pct > 70 ? ' class="warn"' : '') + ' style="width:' + pct.toFixed(1) + '%"></i></div>' +
      '<div class="storage-row"><span>Pages 站点上限</span><b>1 GB</b></div>' +
      '<div class="storage-row" style="margin-top:4px"><span>当前歌曲</span><b>' + songsCount + ' 首</b></div>' +
      (info && info.rate && info.rate.remaining != null
        ? '<div class="storage-row"><span>API 剩余额度</span><b>' + esc(info.rate.remaining) + ' / ' + esc(info.rate.limit || '5000') + '</b></div>'
        : '') +
      (sizeMB > 800
        ? '<div class="notice notice-danger">' + icon('alert') + '<div>仓库体积已接近 1GB，建议压缩音频或清理不再使用的文件。</div></div>'
        : '') +
      '<p class="field-hint">仓库体积来自 GitHub API 统计，GitHub 按推送历史计算，可能略大于实际文件总和。</p>' +
      '</div>';
  }

  /* ==========================================================================
     上传
     ========================================================================== */

  function uploadAll() {
    if (state.busy) return;

    var cfg = L.config();
    if (!cfg.owner || !cfg.repo || !cfg.token) {
      U.toast('请先保存 GitHub 上传配置', 'warn', 3000);
      return;
    }

    var queue = state.items.filter(function (i) {
      return i.status === 'ready' || i.status === 'error';
    });

    if (!queue.length) {
      U.toast('没有待上传的文件', 'warn', 2200);
      return;
    }

    // 简单校验必填字段
    var invalid = queue.filter(function (i) { return !String(i.title || '').trim(); });
    if (invalid.length) {
      U.toast('有 ' + invalid.length + ' 个文件缺少歌曲名称', 'warn', 3200);
      return;
    }

    state.busy = true;
    renderBar();

    var succeeded = [];
    var failed = 0;

    function step(index) {
      if (index >= queue.length) {
        state.busy = false;
        renderBar();
        renderList();
        if (succeeded.length) {
          MM.App.onUploaded(succeeded);
          U.toast('成功上传 ' + succeeded.length + ' 首歌曲' + (failed ? '，' + failed + ' 首失败' : ''), 'ok', 4200);
        } else if (failed) {
          U.toast('上传失败，请检查右侧连接状态后重试', 'error', 4200);
        }
        if (state.info) {
          state.info.songsCount += succeeded.length;
          renderStorage();
          renderConfigStatus();
        }
        return;
      }

      var item = queue[index];
      if (!item || item.status === 'done') {
        step(index + 1);
        return;
      }

      uploadItem(item, cfg).then(function (song) {
        succeeded.push(song);
        step(index + 1);
      }).catch(function (err) {
        failed++;
        console.warn('[MyMusic] 上传失败：', err);
        item.status = 'error';
        item.error = err.message || '上传失败';
        item.stage = item.error;
        updateItemDom(item);
        renderBar();
        step(index + 1);
      });
    }

    step(0);
  }

  function retryItem(uid) {
    var item = findItem(uid);
    if (!item || state.busy) return;
    if (item.status === 'blocked') {
      U.toast(item.error, 'warn', 3600);
      return;
    }
    var cfg = L.config();
    if (!cfg.owner || !cfg.repo || !cfg.token) {
      U.toast('请先保存 GitHub 上传配置', 'warn');
      return;
    }
    if (!item.title.trim()) {
      U.toast('请填写歌曲名称', 'warn');
      return;
    }
    state.busy = true;
    renderBar();
    uploadItem(item, cfg).then(function (song) {
      state.busy = false;
      renderBar();
      renderList();
      MM.App.onUploaded([song]);
      U.toast('「' + song.title + '」上传成功', 'ok', 3000);
    }).catch(function (err) {
      state.busy = false;
      item.status = 'error';
      item.error = err.message || '上传失败';
      updateItemDom(item);
      renderBar();
      U.toast('上传失败：' + item.error, 'error', 5200);
    });
  }

  function uploadItem(item, cfg) {
    return new Promise(function (resolve, reject) {
      if (item.file.size > LIMITS.hard) {
        item.status = 'blocked';
        item.error = '文件超过 GitHub 单文件 100MB 限制';
        updateItemDom(item);
        reject(new Error(item.error));
        return;
      }

      item.status = 'uploading';
      item.progress = 0.02;
      item.error = '';
      item.stage = '准备上传';
      updateItemDom(item);
      renderBar();

      // 重试时复用仓库路径与 sha，避免重复文件或 sha 缺失导致的 422
      var base = item.repoBase || (item.repoBase = U.fileBase(item.title || item.file.name));
      var ext = U.extOf(item.file.name);
      var audioPath = item.audioPath || (item.audioPath = 'music/' + base + '.' + ext);
      var coverPath = item.coverPath || '';
      var songId = item.songId || (item.songId = 's_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6));

      var coverPromise = Promise.resolve();
      if (item.coverBlob) {
        var coverExt = coverMimeExt(item.coverMime);
        if (!coverPath) {
          coverPath = item.coverPath = 'covers/' + base + '.' + coverExt;
        }
        if (!item.coverUploaded) {
          item.stage = '上传封面';
          item.progress = 0.05;
          updateItemDom(item);
          coverPromise = GH.putFile(cfg, coverPath, {
            blob: item.coverBlob,
            message: 'feat(covers): 上传封面 ' + base,
            sha: item.coverSha || undefined,
            onUploadProgress: function (p) {
              item.progress = 0.05 + p * 0.1;
              updateItemDom(item);
            }
          }).then(function (res) {
            item.coverUploaded = true;
            item.coverSha = res && res.content ? res.content.sha : item.coverSha;
          });
        }
      }

      coverPromise.then(function () {
        if (item.audioUploaded) {
          item.stage = '音频已上传';
          item.progress = 0.88;
          updateItemDom(item);
          return null;
        }
        item.stage = '编码音频';
        item.progress = 0.16;
        updateItemDom(item);
        return GH.putFile(cfg, audioPath, {
          blob: item.file,
          message: 'feat(music): 添加《' + (item.title || item.file.name) + '》',
          sha: item.audioSha || undefined,
          onEncodeProgress: function (p) {
            item.progress = 0.16 + p * 0.14;
            updateItemDom(item);
          },
          onUploadProgress: function (p) {
            item.progress = 0.3 + p * 0.58;
            updateItemDom(item);
          }
        }).then(function (res) {
          item.audioUploaded = true;
          item.audioSha = res && res.content ? res.content.sha : item.audioSha;
        });
      }).then(function () {
        item.stage = '更新歌曲列表';
        item.progress = 0.9;
        updateItemDom(item);

        var song = {
          id: songId,
          title: String(item.title || '').trim() || Meta.cleanFileName(item.file.name),
          artist: String(item.artist || '').trim() || '未知艺术家',
          album: String(item.album || '').trim(),
          genre: String(item.genre || '').trim(),
          duration: item.duration || 0,
          src: audioPath,
          cover: coverPath,
          addedAt: new Date().toISOString(),
          size: item.file.size
        };

        return GH.appendSongs(cfg, [song], {
          message: 'chore(data): 添加《' + song.title + '》'
        }).then(function (result) {
          item.status = 'done';
          item.progress = 1;
          item.stage = '已完成';
          item.song = result.added[0] || song;
          updateItemDom(item);
          renderBar();
          resolve(item.song);
        });
      }).catch(function (err) {
        item.status = 'error';
        item.error = err.message || '上传失败';
        item.stage = item.error;
        item.progress = Math.min(item.progress, 0.99);
        updateItemDom(item);
        renderBar();
        reject(err);
      });
    });
  }

  function coverMimeExt(mime) {
    if (!mime) return 'jpg';
    if (mime.indexOf('png') !== -1) return 'png';
    if (mime.indexOf('webp') !== -1) return 'webp';
    return 'jpg';
  }

  /* ==========================================================================
     导出
     ========================================================================== */

  MM.Upload = {
    mount: mount,
    renderStorage: renderStorage
  };
})(window.MM);
