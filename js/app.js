/* ==========================================================================
   My Music · 应用主逻辑
   路由 / 视图渲染 / 搜索 / 收藏 / 歌单 / 数据加载
   ========================================================================== */
(function (MM) {
  'use strict';

  var U = MM.util;
  var L = MM.Library;
  var Player = MM.Player;
  var esc = U.esc;
  var icon = U.icon;

  var PAGE_SIZE = 30;

  var state = {
    songs: [],
    loaded: false,
    error: null,
    view: 'home',
    param: '',
    sort: 'newest',
    page: 1,
    pageSize: PAGE_SIZE,
    contexts: [],
    searchTerm: ''
  };

  var els = {};

  var SORT_LABELS = {
    newest: '最近添加',
    oldest: '最早添加',
    title: '歌曲名称',
    artist: '歌手',
    album: '专辑',
    duration: '时长'
  };

  /* ==========================================================================
     初始化
     ========================================================================== */

  function init() {
    els.view = document.getElementById('view');
    els.main = document.getElementById('main');
    els.search = document.getElementById('searchInput');
    els.searchClear = document.getElementById('searchClear');
    els.sidebar = document.getElementById('sidebar');
    els.sideBackdrop = document.getElementById('sideBackdrop');
    els.sidePlaylists = document.getElementById('sidePlaylists');
    els.sideStats = document.getElementById('sideStats');
    els.brandName = document.getElementById('brandName');
    els.tokenDot = document.getElementById('tokenDot');

    Player.init();
    Player.onUpdate = syncMarkers;
    Player.onFavoritesChange = function () {
      if (state.view === 'favorites') render({ preserveScroll: true });
      else {
        refreshFavButtons();
        syncMarkers();
      }
    };

    document.body.classList.remove('is-loading');

    bindGlobal();
    bindSearch();
    route();
    render();
    loadSongs();
    applySiteName(L.siteName());
  }

  function applySiteName(name) {
    if (els.brandName) els.brandName.textContent = name;
    var current = Player.current();
    document.title = current
      ? current.title + ' · ' + (current.artist || name)
      : name + ' · 个人音乐库';
  }

  /* ==========================================================================
     数据加载
     ========================================================================== */

  function normalizeSong(song, index) {
    return {
      id: String(song.id || 's_' + (index + 1) + '_' + U.hash((song.title || '') + index)),
      title: String(song.title || '未命名歌曲'),
      artist: String(song.artist || '未知艺术家'),
      album: String(song.album || ''),
      genre: String(song.genre || ''),
      duration: Number(song.duration) || 0,
      src: String(song.src || ''),
      cover: String(song.cover || ''),
      addedAt: song.addedAt || '',
      size: Number(song.size) || 0
    };
  }

  function normalizeSongs(list) {
    var seen = {};
    return (Array.isArray(list) ? list : [])
      .map(normalizeSong)
      .filter(function (song) {
        if (seen[song.id]) return false;
        seen[song.id] = true;
        return true;
      });
  }

  function loadSongs() {
    var cached = L.cachedSongs(10 * 60 * 1000);
    if (cached && cached.songs.length) {
      state.songs = normalizeSongs(cached.songs);
      state.loaded = true;
      onSongsChanged(true);
    }

    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () {
      if (controller) controller.abort();
    }, 20000);

    fetch('data/songs.json?t=' + Date.now(), {
      cache: 'no-store',
      signal: controller ? controller.signal : undefined
    })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (json) {
        var list = Array.isArray(json) ? json : (json && json.songs) || [];
        state.songs = normalizeSongs(list);
        state.error = null;
        L.cacheSongs(state.songs);
      })
      .catch(function (err) {
        console.warn('[MyMusic] 读取歌曲数据失败：', err);
        state.error = err;
        if (!state.songs.length) state.songs = [];
      })
      .then(function () {
        clearTimeout(timer);
        state.loaded = true;
        onSongsChanged(false);
      });
  }

  function onSongsChanged(fromCache) {
    Player.setSongs(state.songs);
    renderSidebar();
    if (state.view !== 'upload') render({ preserveScroll: fromCache });
    else if (MM.Upload && MM.Upload.renderStorage) MM.Upload.renderStorage();
    // 只有在用户还没有开始播放时才恢复上次播放，避免覆盖用户刚点的歌曲
    if (!fromCache && !Player.currentId()) {
      Player.restoreLast();
      syncMarkers();
    }
    if (state.error && !fromCache) {
      U.toast('读取 data/songs.json 失败：' + state.error.message, 'error', 5200);
    }
  }

  function refreshSongs(showToast) {
    return fetch('data/songs.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (json) {
        var list = Array.isArray(json) ? json : (json && json.songs) || [];
        state.songs = normalizeSongs(list);
        state.error = null;
        L.cacheSongs(state.songs);
        Player.setSongs(state.songs);
        renderSidebar();
        if (state.view !== 'upload') render({ preserveScroll: true });
        syncMarkers();
        if (showToast) U.toast('歌曲列表已刷新', 'ok', 2200);
        return state.songs;
      })
      .catch(function (err) {
        state.error = err;
        if (showToast) U.toast('刷新失败：' + err.message, 'error', 4200);
        throw err;
      });
  }

  /* ==========================================================================
     路由
     ========================================================================== */

  var VIEWS = ['home', 'songs', 'albums', 'album', 'artists', 'artist', 'favorites', 'playlists', 'playlist', 'recent', 'search', 'genre', 'upload'];

  function route() {
    var hash = location.hash.replace(/^#\/?/, '');
    var parts = hash.split('/');
    var name = parts[0] || 'home';
    if (VIEWS.indexOf(name) === -1) name = 'home';
    var param = parts.slice(1).join('/');
    try {
      param = decodeURIComponent(param);
    } catch (e) { /* 保留原值 */ }
    state.view = name;
    state.param = param;
    state.page = 1;

    if (els.search) {
      if (name === 'search') {
        if (els.search.value !== param && document.activeElement !== els.search) {
          els.search.value = param;
        }
      } else if (document.activeElement !== els.search) {
        els.search.value = '';
      }
      if (els.searchClear) els.searchClear.hidden = !els.search.value;
    }
  }

  function navigate(path) {
    var target = '#/' + path;
    if (location.hash === target) {
      route();
      render();
      if (els.main) els.main.scrollTop = 0;
    } else {
      location.hash = target;
    }
  }

  function updateNav() {
    var map = {
      home: 'home',
      songs: 'songs',
      albums: 'albums',
      album: 'albums',
      artists: 'artists',
      artist: 'artists',
      favorites: 'favorites',
      playlists: 'playlists',
      playlist: 'playlists',
      recent: 'recent',
      search: 'songs',
      genre: 'songs',
      upload: 'upload'
    };
    var active = map[state.view] || 'home';

    document.querySelectorAll('[data-nav]').forEach(function (link) {
      link.classList.toggle('is-active', link.getAttribute('data-nav') === active);
    });

    document.querySelectorAll('#sidePlaylists a').forEach(function (link) {
      link.classList.toggle('is-active', state.view === 'playlist' && link.getAttribute('data-pl') === state.param);
    });

    document.querySelectorAll('.side-list a.is-active').forEach(function (link) {
      link.style.background = 'rgba(255,255,255,.06)';
      link.style.color = '#fff';
    });
    document.querySelectorAll('#sidePlaylists a:not(.is-active)').forEach(function (link) {
      link.style.background = '';
      link.style.color = '';
    });
  }

  /* ==========================================================================
     渲染入口
     ========================================================================== */

  function render(opts) {
    opts = opts || {};
    if (!els.view) return;
    var scroll = els.main ? els.main.scrollTop : 0;
    state.contexts = [];

    updateNav();
    renderSidebar();

    if (state.view === 'upload' && MM.Upload) {
      els.view.innerHTML = '';
      MM.Upload.mount(els.view);
      if (opts.preserveScroll) els.main.scrollTop = scroll;
      return;
    }

    var html = '';
    try {
      html = renderView();
    } catch (err) {
      console.error(err);
      html = '<div class="empty">' + '<div class="empty-icon">' + icon('alert') + '</div>' +
        '<h3>页面渲染出错</h3><p>' + esc(err.message) + '</p></div>';
    }

    els.view.innerHTML = html;
    bindView();
    hydrateCovers();
    syncMarkers();

    if (typeof opts.scrollTop === 'number') els.main.scrollTop = opts.scrollTop;
    else if (opts.preserveScroll) els.main.scrollTop = scroll;
  }

  function renderView() {
    if (!state.loaded && !state.songs.length && !state.error) return skeletonHtml();
    switch (state.view) {
      case 'songs': return viewSongs();
      case 'albums': return viewAlbums();
      case 'album': return viewAlbum(state.param);
      case 'artists': return viewArtists();
      case 'artist': return viewArtist(state.param);
      case 'favorites': return viewFavorites();
      case 'playlists': return viewPlaylists();
      case 'playlist': return viewPlaylist(state.param);
      case 'recent': return viewRecent();
      case 'search': return viewSearch(state.param);
      case 'genre': return viewGenre(state.param);
      default: return viewHome();
    }
  }

  function skeletonHtml() {
    var cards = '';
    for (var i = 0; i < 6; i++) cards += '<div class="skeleton-card"></div>';
    return '<div class="skeleton-hero"></div><div class="skeleton-grid">' + cards + '</div>';
  }

  function bindView() {
    var sortSelect = document.getElementById('sortSelect');
    if (sortSelect) {
      sortSelect.value = state.sort;
      sortSelect.addEventListener('change', function () {
        state.sort = sortSelect.value;
        state.page = 1;
        render({ preserveScroll: true });
      });
    }
    hydrateCovers();
  }

  function hydrateCovers() {
    if (!els.view) return;
    els.view.querySelectorAll('img').forEach(function (img) {
      if (img.complete && img.naturalWidth > 0) img.classList.add('is-loaded');
    });
  }

  function syncMarkers() {
    var curId = Player.currentId();
    var playing = Player.audio && !Player.audio.paused;
    document.querySelectorAll('[data-song-id]').forEach(function (el) {
      var isCur = !!curId && el.getAttribute('data-song-id') === curId;
      el.classList.toggle('is-current', isCur);
      el.classList.toggle('is-playing', !!(isCur && playing));
    });
    refreshFavButtons();
  }

  function refreshFavButtons() {
    document.querySelectorAll('[data-act="fav"]').forEach(function (btn) {
      var id = btn.getAttribute('data-id');
      if (id) btn.classList.toggle('is-fav', L.isFavorite(id));
    });
    var cur = Player.current();
    if (cur && els.main) {
      var bottomFav = document.getElementById('pFav');
      if (bottomFav) {
        bottomFav.classList.toggle('is-fav', L.isFavorite(cur.id));
        bottomFav.setAttribute('aria-pressed', String(L.isFavorite(cur.id)));
      }
    }
  }

  /* ==========================================================================
     侧边栏
     ========================================================================== */

  function renderSidebar() {
    if (!els.sidePlaylists) return;
    var playlists = L.playlists();
    if (playlists.length) {
      els.sidePlaylists.innerHTML = playlists.map(function (p) {
        return '<a href="#/playlist/' + encodeURIComponent(p.id) + '" data-pl="' + esc(p.id) + '">' +
          icon('list', 'ico') +
          '<span>' + esc(p.name) + '</span>' +
          '</a>';
      }).join('');
    } else {
      els.sidePlaylists.innerHTML = '<div class="side-empty">还没有歌单，点击右上角 + 新建</div>';
    }

    if (els.sideStats) {
      var albums = albumGroups();
      var artists = artistGroups();
      if (!state.loaded && !state.songs.length) els.sideStats.textContent = '正在读取音乐库…';
      else if (state.songs.length) {
        els.sideStats.textContent = state.songs.length + ' 首歌曲 · ' + albums.length + ' 张专辑 · ' + artists.length + ' 位艺术家';
      } else {
        els.sideStats.textContent = state.error ? '歌曲数据读取失败' : '音乐库为空，去上传第一首歌吧';
      }
    }

    if (els.tokenDot) {
      var cfg = L.config();
      els.tokenDot.classList.toggle('on', L.hasConfig());
      els.tokenDot.title = L.hasConfig()
        ? '已配置上传凭证：' + cfg.owner + '/' + cfg.repo
        : '未配置上传凭证';
    }

    updateNav();
  }

  /* ==========================================================================
     通用视图组件
     ========================================================================== */

  function pageHead(title, desc, actions) {
    return '<div class="page-head">' +
      '<div class="page-head-copy"><h1 class="page-title">' + title + '</h1>' +
      (desc ? '<p class="page-desc">' + desc + '</p>' : '') + '</div>' +
      (actions ? '<div class="page-head-side">' + actions + '</div>' : '') +
      '</div>';
  }

  function sectionHead(title, desc, actions, iconName) {
    return '<div class="section-head">' +
      '<div><div class="section-title">' + (iconName ? icon(iconName) : '') + esc(title) + '</div>' +
      (desc ? '<div class="section-sub">' + desc + '</div>' : '') + '</div>' +
      (actions ? '<div class="section-actions">' + actions + '</div>' : '') +
      '</div>';
  }

  function emptyState(opts) {
    return '<div class="empty">' +
      '<div class="empty-icon">' + icon(opts.icon || 'music') + '</div>' +
      '<h3>' + esc(opts.title || '这里还是空的') + '</h3>' +
      '<p>' + (opts.desc || '') + '</p>' +
      (opts.actions ? '<div class="empty-actions">' + opts.actions + '</div>' : '') +
      '</div>';
  }

  function errorNotice() {
    if (!state.error) return '';
    var isFile = location.protocol === 'file:';
    return '<div class="notice notice-danger">' + icon('alert') +
      '<div><strong>读取 data/songs.json 失败</strong>：' + esc(state.error.message || '未知错误') + '<br>' +
      (isFile
        ? '当前是用 file:// 直接打开的页面，浏览器会阻止读取本地 JSON。请在项目目录运行 <code>python -m http.server 8000</code>，然后访问 http://localhost:8000 。'
        : '请检查 data/songs.json 是否存在、格式是否正确（应为歌曲数组或包含 songs 数组的对象）。') +
      ' <button class="btn btn-sm btn-ghost" data-act="refresh-songs">' + icon('refresh') + '重试</button>' +
      '</div></div>';
  }

  function registerCtx(list) {
    state.contexts.push(list);
    return state.contexts.length - 1;
  }

  function coverImgFor(song) {
    return '<img src="' + esc(U.coverFor(song)) + '" alt="' + esc(song.title) + ' 封面" loading="lazy" decoding="async" ' +
      'data-ph="1" data-title="' + esc(song.title) + '" data-artist="' + esc(song.artist) + '">';
  }

  function songCard(song, index, ctxIndex) {
    return '<article class="card" data-act="play-song" data-ctx="' + ctxIndex + '" data-idx="' + index + '" ' +
      'data-song-id="' + esc(song.id) + '" tabindex="0" role="button" aria-label="播放 ' + esc(song.title) + '">' +
      '<div class="card-cover">' + coverImgFor(song) +
      '<button class="card-play" data-act="play-song" data-ctx="' + ctxIndex + '" data-idx="' + index + '" aria-label="播放 ' + esc(song.title) + '">' + icon('play') + '</button>' +
      '</div>' +
      '<div class="card-body"><div class="card-title">' + esc(song.title) + '</div>' +
      '<div class="card-meta">' + esc(song.artist) + (song.album ? ' · ' + esc(song.album) : '') + '</div></div>' +
      '</article>';
  }

  function cardGrid(list, ctxIndex) {
    return '<div class="grid">' + list.map(function (song, i) {
      return songCard(song, i, ctxIndex);
    }).join('') + '</div>';
  }

  function eqHtml() {
    return '<span class="eq"><span></span><span></span><span></span><span></span></span>';
  }

  function songRow(song, index, ctxIndex, opts) {
    opts = opts || {};
    var fav = L.isFavorite(song.id);
    var actions =
      (opts.playlistId
        ? '<button class="icon-btn" data-act="pl-move" data-id="' + esc(song.id) + '" data-idx="' + index + '" data-dir="-1" aria-label="上移">' + icon('arrow-up') + '</button>' +
          '<button class="icon-btn" data-act="pl-move" data-id="' + esc(song.id) + '" data-idx="' + index + '" data-dir="1" aria-label="下移">' + icon('arrow-down') + '</button>' +
          '<button class="icon-btn" data-act="pl-remove" data-id="' + esc(song.id) + '" aria-label="从歌单移除">' + icon('close') + '</button>'
        : '<button class="icon-btn fav-btn' + (fav ? ' is-fav' : '') + '" data-act="fav" data-id="' + esc(song.id) + '" aria-label="收藏 ' + esc(song.title) + '" aria-pressed="' + fav + '">' + icon('heart') + '</button>') +
      '<button class="icon-btn" data-act="more" data-id="' + esc(song.id) + '" aria-label="更多操作">' + icon('more') + '</button>';

    return '<div class="tl-row" data-act="play-row" data-ctx="' + ctxIndex + '" data-idx="' + index + '" ' +
      'data-song-id="' + esc(song.id) + '" tabindex="0" role="button">' +
      '<div class="tl-index"><span class="num">' + (index + 1) + '</span>' + eqHtml() +
      '<button class="row-play" data-act="toggle-row-play" data-id="' + esc(song.id) + '" data-ctx="' + ctxIndex + '" data-idx="' + index + '" aria-label="播放或暂停">' + icon('play') + '</button></div>' +
      '<div class="tl-title">' +
      '<div class="tl-cover">' + coverImgFor(song) + '</div>' +
      '<div class="tl-text"><div class="tl-name">' + esc(song.title) + '</div>' +
      '<div class="tl-artist">' + esc(song.artist) + '</div></div></div>' +
      '<div class="tl-album" data-act="goto-album" data-id="' + esc(song.album) + '" title="' + esc(song.album || '未分类') + '">' +
      esc(song.album || '—') + '</div>' +
      '<div class="tl-time">' + (song.duration ? U.fmtTime(song.duration) : '--:--') + '</div>' +
      '<div class="tl-actions">' + actions + '</div>' +
      '</div>';
  }

  function songTable(list, opts) {
    opts = opts || {};
    if (!list.length) return opts.empty || '';
    var pageSize = opts.pageSize || state.pageSize;
    var totalPages = Math.max(1, Math.ceil(list.length / pageSize));
    var page = Math.min(Math.max(1, state.page), totalPages);
    state.page = page;
    var start = (page - 1) * pageSize;
    var slice = list.slice(start, start + pageSize);
    var ctxIndex = registerCtx(list);

    var rows = slice.map(function (song, i) {
      return songRow(song, start + i, ctxIndex, opts);
    }).join('');

    var head = '<div class="tl-head"><span>#</span><span>标题</span>' +
      '<span class="tl-album-head">专辑</span><span class="tl-time-head">时长</span><span></span></div>';

    return '<div class="panel">' + (opts.toolbar || '') +
      '<div class="tracklist">' + head + rows + '</div></div>' +
      (totalPages > 1 ? pager(page, totalPages) : '');
  }

  function pager(page, totalPages) {
    var buttons = [];
    buttons.push('<button data-act="page" data-page="' + (page - 1) + '"' + (page <= 1 ? ' disabled' : '') + ' aria-label="上一页">' + icon('chevron-left') + '</button>');

    var pages = [];
    var from = Math.max(1, page - 2);
    var to = Math.min(totalPages, from + 4);
    from = Math.max(1, to - 4);
    for (var i = from; i <= to; i++) pages.push(i);

    if (from > 1) {
      buttons.push('<button data-act="page" data-page="1">1</button>');
      if (from > 2) buttons.push('<span class="pager-info">…</span>');
    }
    pages.forEach(function (n) {
      buttons.push('<button data-act="page" data-page="' + n + '" class="' + (n === page ? 'is-active' : '') + '">' + n + '</button>');
    });
    if (to < totalPages) {
      if (to < totalPages - 1) buttons.push('<span class="pager-info">…</span>');
      buttons.push('<button data-act="page" data-page="' + totalPages + '">' + totalPages + '</button>');
    }

    buttons.push('<button data-act="page" data-page="' + (page + 1) + '"' + (page >= totalPages ? ' disabled' : '') + ' aria-label="下一页">' + icon('chevron-right') + '</button>');

    return '<div class="pager">' + buttons.join('') + '<span class="pager-info">第 ' + page + ' / ' + totalPages + ' 页</span></div>';
  }

  /* ==========================================================================
     排序 / 分组
     ========================================================================== */

  function sortedSongs(list, sort) {
    var arr = list.slice();
    var byTime = function (s) {
      var t = new Date(s.addedAt).getTime();
      return isFinite(t) ? t : 0;
    };
    switch (sort) {
      case 'oldest':
        return arr.sort(function (a, b) { return byTime(a) - byTime(b); });
      case 'title':
        return arr.sort(function (a, b) { return a.title.localeCompare(b.title, 'zh-Hans-CN'); });
      case 'artist':
        return arr.sort(function (a, b) { return a.artist.localeCompare(b.artist, 'zh-Hans-CN'); });
      case 'album':
        return arr.sort(function (a, b) { return (a.album || '').localeCompare(b.album || '', 'zh-Hans-CN'); });
      case 'duration':
        return arr.sort(function (a, b) { return b.duration - a.duration; });
      default:
        return arr.sort(function (a, b) { return byTime(b) - byTime(a); });
    }
  }

  function newestSongs(limit) {
    var arr = state.songs.slice().sort(function (a, b) {
      var ta = new Date(a.addedAt).getTime();
      var tb = new Date(b.addedAt).getTime();
      if (!isFinite(ta)) ta = 0;
      if (!isFinite(tb)) tb = 0;
      return tb - ta;
    });
    return limit ? arr.slice(0, limit) : arr;
  }

  function albumGroups() {
    var map = {};
    state.songs.forEach(function (song) {
      var name = song.album || '未知专辑';
      if (!map[name]) {
        map[name] = { name: name, artist: song.artist, songs: [], cover: '', duration: 0 };
      }
      map[name].songs.push(song);
      map[name].duration += song.duration || 0;
      if (!map[name].cover && song.cover) map[name].cover = song.cover;
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) {
      return b.songs.length - a.songs.length || a.name.localeCompare(b.name, 'zh-Hans-CN');
    });
  }

  function artistGroups() {
    var map = {};
    state.songs.forEach(function (song) {
      var name = song.artist || '未知艺术家';
      if (!map[name]) {
        map[name] = { name: name, songs: [], cover: '', albums: {} };
      }
      map[name].songs.push(song);
      if (song.album) map[name].albums[song.album] = true;
      if (!map[name].cover && song.cover) map[name].cover = song.cover;
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) {
      return b.songs.length - a.songs.length || a.name.localeCompare(b.name, 'zh-Hans-CN');
    });
  }

  function genreGroups() {
    var map = {};
    state.songs.forEach(function (song) {
      var name = song.genre || '未分类';
      map[name] = (map[name] || 0) + 1;
    });
    return Object.keys(map).map(function (name) {
      return { name: name, count: map[name] };
    }).sort(function (a, b) { return b.count - a.count; });
  }

  function totalDuration(list) {
    return (list || state.songs).reduce(function (sum, s) { return sum + (s.duration || 0); }, 0);
  }

  function matchQuery(song, q) {
    var text = U.norm([song.title, song.artist, song.album, song.genre].join(' '));
    return text.indexOf(q) !== -1;
  }

  function getSong(id) {
    if (!id) return null;
    return state.songs.filter(function (s) { return s.id === id; })[0] || null;
  }

  function greeting() {
    var h = new Date().getHours();
    if (h < 5) return '夜深了';
    if (h < 11) return '早上好';
    if (h < 14) return '中午好';
    if (h < 18) return '下午好';
    return '晚上好';
  }

  /* ==========================================================================
     收藏 / 播放列表辅助
     ========================================================================== */

  function favoriteSongs() {
    return L.favorites().map(getSong).filter(Boolean);
  }

  function playlistSongs(playlist) {
    if (!playlist) return [];
    return playlist.songIds.map(getSong).filter(Boolean);
  }

  /* ==========================================================================
     首页
     ========================================================================== */

  function viewHome() {
    var siteName = L.siteName();
    var albums = albumGroups();
    var artists = artistGroups();
    var genres = genreGroups();
    var recents = L.recent().slice(0, 10).map(function (r) {
      var song = getSong(r.id);
      if (!song) return null;
      return { song: song, at: r.at };
    }).filter(Boolean);
    var latest = newestSongs(6);

    var stats =
      '<div class="hero-stats">' +
      '<div class="hero-stat"><b>' + state.songs.length + '</b><span>首歌曲</span></div>' +
      '<div class="hero-stat"><b>' + albums.length + '</b><span>张专辑</span></div>' +
      '<div class="hero-stat"><b>' + artists.length + '</b><span>位艺术家</span></div>' +
      '<div class="hero-stat"><b>' + U.fmtTime(totalDuration()) + '</b><span>总时长</span></div>' +
      '</div>';

    var hero =
      '<section class="hero">' +
      '<div class="hero-orbs" aria-hidden="true"><span></span><span></span><span></span></div>' +
      '<div class="hero-inner">' +
      '<span class="hero-eyebrow">' + icon('sparkles') + 'PERSONAL MUSIC LIBRARY</span>' +
      '<h1>' + greeting() + '，欢迎回到 <span class="grad">' + esc(siteName) + '</span></h1>' +
      '<p class="hero-desc">你的私人音乐空间：收藏喜欢的旋律、整理自己的歌单，或把电脑里的音乐上传到 GitHub 仓库，打开网页就能听。</p>' +
      stats +
      '<div class="hero-actions">' +
      '<button class="btn btn-accent" data-act="shuffle-all"' + (state.songs.length ? '' : ' disabled') + '>' + icon('shuffle') + '随机播放</button>' +
      '<a class="btn" href="#/songs">' + icon('music') + '浏览全部歌曲</a>' +
      '<a class="btn btn-ghost" href="#/upload">' + icon('upload') + '上传音乐</a>' +
      '</div></div></section>';

    if (!state.songs.length) {
      return hero + errorNotice() + emptyState({
        icon: 'music',
        title: '音乐库还是空的',
        desc: state.error
          ? '无法读取歌曲数据。请确认 <code>data/songs.json</code> 存在且格式正确，或点击下方按钮重新读取。'
          : '打开「上传音乐」，把 MP3 / FLAC / WAV 等文件上传到你的 GitHub 仓库，歌曲会自动出现在这里。',
        actions:
          '<a class="btn btn-accent" href="#/upload">' + icon('upload') + '上传第一首歌</a>' +
          '<button class="btn" data-act="refresh-songs">' + icon('refresh') + '重新读取歌曲</button>'
      });
    }

    var latestCtx = registerCtx(latest);
    var latestSection = sectionHead('最近添加', '刚刚入库的新鲜声音',
      '<a class="link-more" href="#/songs">全部歌曲' + icon('chevron-right') + '</a>', 'sparkles') +
      cardGrid(latest, latestCtx);

    var recentSection;
    if (recents.length) {
      var ctxRecent = registerCtx(recents.map(function (r) { return r.song; }));
      recentSection = sectionHead('最近播放', '接着上次的节奏继续',
        '<a class="link-more" href="#/recent">查看全部' + icon('chevron-right') + '</a>', 'clock') +
        '<div class="row-scroll">' + recents.map(function (item, i) {
          return '<button class="mini-card" data-act="play-song" data-ctx="' + ctxRecent + '" data-idx="' + i + '" data-song-id="' + esc(item.song.id) + '">' +
            '<span class="mini-cover">' + coverImgFor(item.song) + '<span class="play-ov">' + icon('play') + '</span></span>' +
            '<span class="mini-body"><span class="mini-title">' + esc(item.song.title) + '</span>' +
            '<span class="mini-meta">' + esc(item.song.artist) + '</span></span>' +
            '<span class="mini-time">' + U.fmtDate(item.at) + '</span>' +
            '</button>';
        }).join('') + '</div>';
    } else {
      recentSection = sectionHead('最近播放', '播放过的歌曲会出现在这里', '', 'clock') +
        '<div class="notice">' + icon('info') + '<div>还没有播放记录。点击任意歌曲开始，系统会自动记录最近播放（仅保存在当前浏览器）。</div></div>';
    }

    var albumSection = '';
    if (albums.length) {
      albumSection = sectionHead('推荐专辑', '按曲目数量为你挑选',
        '<a class="link-more" href="#/albums">全部专辑' + icon('chevron-right') + '</a>', 'disc') +
        '<div class="grid">' + albums.slice(0, 6).map(albumCard).join('') + '</div>';
    }

    var genreSection = '';
    if (genres.length) {
      genreSection = sectionHead('音乐分类', '按标签快速筛选', '', 'list') +
        '<div class="chips">' +
        '<a class="chip" href="#/songs">全部 <b>' + state.songs.length + '</b></a>' +
        genres.map(function (g) {
          return '<a class="chip" href="#/genre/' + encodeURIComponent(g.name) + '">' + esc(g.name) + ' <b>' + g.count + '</b></a>';
        }).join('') +
        '</div>';
    }

    return hero + errorNotice() + latestSection + recentSection + albumSection + genreSection;
  }

  function albumCard(album) {
    return '<article class="card album-card" data-act="open-album" data-album="' + esc(album.name) + '" tabindex="0" role="button">' +
      '<div class="card-cover">' +
      (album.cover
        ? '<img src="' + esc(album.cover) + '" alt="' + esc(album.name) + ' 封面" loading="lazy" decoding="async" data-ph="1" data-title="' + esc(album.name) + '">'
        : '<img src="' + esc(U.placeholderCover({ title: album.name })) + '" alt="' + esc(album.name) + ' 封面" class="is-loaded">') +
      '<span class="album-badge">' + album.songs.length + ' 首</span>' +
      '<button class="card-play" data-act="play-album" data-album="' + esc(album.name) + '" aria-label="播放专辑">' + icon('play') + '</button>' +
      '</div>' +
      '<div class="card-body"><div class="card-title">' + esc(album.name) + '</div>' +
      '<div class="card-meta">' + esc(album.artist || '未知艺术家') + ' · ' + U.fmtTime(album.duration) + '</div></div>' +
      '</article>';
  }

  /* ==========================================================================
     全部歌曲
     ========================================================================== */

  function viewSongs() {
    var list = sortedSongs(state.songs, state.sort);

    var toolbar = '<div class="panel-head">' +
      '<span class="count">共 <b>' + list.length + '</b> 首 · 总时长 ' + U.fmtTime(totalDuration(list)) + '</span>' +
      '<div class="panel-tools">' +
      '<select class="select" id="sortSelect" aria-label="排序方式">' +
      Object.keys(SORT_LABELS).map(function (key) {
        return '<option value="' + key + '">' + SORT_LABELS[key] + '</option>';
      }).join('') +
      '</select>' +
      '<button class="icon-btn" data-act="refresh-songs" title="刷新歌曲数据" aria-label="刷新歌曲数据">' + icon('refresh') + '</button>' +
      '</div></div>';

    var actions = '<a class="btn btn-accent" href="#/upload">' + icon('upload') + '上传音乐</a>';

    var content = state.songs.length
      ? songTable(list, {
        toolbar: toolbar,
        empty: ''
      })
      : emptyState({
        icon: 'music',
        title: '还没有歌曲',
        desc: '上传音乐文件到 <code>music/</code> 目录并更新 <code>data/songs.json</code>，或直接使用上传功能。',
        actions: '<a class="btn btn-accent" href="#/upload">' + icon('upload') + '上传音乐</a>'
      });

    return pageHead('全部歌曲', '共 ' + state.songs.length + ' 首歌曲 · 总时长 ' + U.fmtTime(totalDuration()), actions) +
      errorNotice() + content;
  }

  /* ==========================================================================
     专辑
     ========================================================================== */

  function viewAlbums() {
    var albums = albumGroups();
    if (!state.songs.length) {
      return pageHead('专辑', '按专辑浏览你的音乐库') + emptyState({
        icon: 'disc',
        title: '还没有专辑',
        desc: '上传带有专辑信息的歌曲后，这里会自动按专辑归类。',
        actions: '<a class="btn btn-accent" href="#/upload">' + icon('upload') + '上传音乐</a>'
      });
    }
    return pageHead('专辑', albums.length + ' 张专辑 · 共 ' + state.songs.length + ' 首歌曲') +
      '<div class="grid">' + albums.map(albumCard).join('') + '</div>';
  }

  function viewAlbum(name) {
    var albums = albumGroups();
    var album = albums.filter(function (a) { return a.name === name; })[0];
    if (!album) {
      return pageHead('未找到专辑', '') + emptyState({
        icon: 'disc',
        title: '找不到这张专辑',
        desc: '它可能已经被删除，或者歌曲数据尚未更新。',
        actions: '<a class="btn" href="#/albums">返回专辑列表</a>'
      });
    }
    var songs = sortedSongs(album.songs, 'newest');
    var ctx = registerCtx(songs);

    var head = '<section class="detail-head">' +
      '<div class="detail-cover">' +
      '<img src="' + esc(album.cover || U.placeholderCover({ title: album.name })) + '" alt="' + esc(album.name) + ' 封面" data-ph="1" data-title="' + esc(album.name) + '">' +
      '</div>' +
      '<div class="detail-info">' +
      '<div class="detail-eyebrow">ALBUM</div>' +
      '<h1 class="detail-title">' + esc(album.name) + '</h1>' +
      '<div class="detail-meta"><span>' + esc(album.artist || '未知艺术家') + '</span><span class="dot">·</span>' +
      '<span>' + songs.length + ' 首歌曲</span><span class="dot">·</span><span>' + U.fmtTime(album.duration) + '</span></div>' +
      '<div class="detail-actions">' +
      '<button class="btn btn-accent" data-act="play-ctx" data-ctx="' + ctx + '">' + icon('play') + '播放全部</button>' +
      '<button class="btn" data-act="shuffle-ctx" data-ctx="' + ctx + '">' + icon('shuffle') + '随机播放</button>' +
      '<button class="btn btn-ghost" data-act="back">' + icon('chevron-left') + '返回</button>' +
      '</div></div></section>';

    return head + '<div style="margin-top:24px">' + songTable(songs, {}) + '</div>';
  }

  /* ==========================================================================
     艺术家
     ========================================================================== */

  function artistCard(artist) {
    var avatar = artist.cover || U.placeholderCover({ title: artist.name });
    return '<article class="card artist-card" data-act="open-artist" data-artist="' + esc(artist.name) + '" tabindex="0" role="button">' +
      '<div class="artist-avatar"><img src="' + esc(avatar) + '" alt="' + esc(artist.name) + '" loading="lazy" decoding="async"' +
      (artist.cover ? ' data-ph="1" data-title="' + esc(artist.name) + '"' : ' class="is-loaded"') + '></div>' +
      '<div class="artist-name">' + esc(artist.name) + '</div>' +
      '<div class="artist-meta">' + artist.songs.length + ' 首歌 · ' + Object.keys(artist.albums).length + ' 张专辑</div>' +
      '</article>';
  }

  function viewArtists() {
    var artists = artistGroups();
    if (!artists.length) {
      return pageHead('艺术家', '按艺术家浏览你的音乐库') + emptyState({
        icon: 'mic',
        title: '还没有艺术家信息',
        desc: '上传歌曲时会自动读取歌曲中的艺术家标签，也可以在上传页面手动填写。',
        actions: '<a class="btn btn-accent" href="#/upload">' + icon('upload') + '上传音乐</a>'
      });
    }
    return pageHead('艺术家', artists.length + ' 位艺术家') +
      '<div class="grid artist-grid">' + artists.map(artistCard).join('') + '</div>';
  }

  function viewArtist(name) {
    var artists = artistGroups();
    var artist = artists.filter(function (a) { return a.name === name; })[0];
    if (!artist) {
      return pageHead('未找到艺术家', '') + emptyState({
        icon: 'mic',
        title: '找不到这位艺术家',
        desc: '歌曲数据可能已更新。',
        actions: '<a class="btn" href="#/artists">返回艺术家列表</a>'
      });
    }
    var songs = sortedSongs(artist.songs, 'newest');
    var ctx = registerCtx(songs);
    var albums = Object.keys(artist.albums);

    var head = '<section class="detail-head">' +
      '<div class="detail-cover round">' +
      '<img src="' + esc(artist.cover || U.placeholderCover({ title: artist.name })) + '" alt="' + esc(artist.name) + '">' +
      '</div>' +
      '<div class="detail-info">' +
      '<div class="detail-eyebrow">ARTIST</div>' +
      '<h1 class="detail-title">' + esc(artist.name) + '</h1>' +
      '<div class="detail-meta"><span>' + songs.length + ' 首歌曲</span><span class="dot">·</span>' +
      '<span>' + albums.length + ' 张专辑</span><span class="dot">·</span><span>' + U.fmtTime(totalDuration(songs)) + '</span></div>' +
      '<div class="detail-actions">' +
      '<button class="btn btn-accent" data-act="play-ctx" data-ctx="' + ctx + '">' + icon('play') + '播放全部</button>' +
      '<button class="btn" data-act="shuffle-ctx" data-ctx="' + ctx + '">' + icon('shuffle') + '随机播放</button>' +
      '<button class="btn btn-ghost" data-act="back">' + icon('chevron-left') + '返回</button>' +
      '</div></div></section>';

    return head + '<div style="margin-top:24px">' + songTable(songs, {}) + '</div>';
  }

  /* ==========================================================================
     收藏 / 最近播放 / 分类
     ========================================================================== */

  function viewFavorites() {
    var songs = favoriteSongs();
    var actions = songs.length
      ? '<button class="btn btn-ghost" data-act="play-ctx" data-ctx="' + registerCtx(songs) + '">' + icon('play') + '播放全部</button>'
      : '';

    if (!songs.length) {
      return pageHead('我的收藏', '收藏的歌曲保存在当前浏览器') + emptyState({
        icon: 'heart',
        title: '还没有收藏',
        desc: '点击歌曲右侧的心形按钮即可收藏，收藏记录只保存在这台设备的浏览器里。',
        actions: '<a class="btn btn-accent" href="#/songs">' + icon('music') + '去挑选歌曲</a>'
      });
    }

    return pageHead('我的收藏', songs.length + ' 首歌曲 · 保存在当前浏览器', actions) +
      songTable(songs, {});
  }

  function viewRecent() {
    var recent = L.recent();
    var items = recent.map(function (r) {
      var song = getSong(r.id);
      return song ? { song: song, at: r.at } : null;
    }).filter(Boolean);

    var actions = items.length
      ? '<button class="btn btn-ghost" data-act="play-ctx" data-ctx="' + registerCtx(items.map(function (i) { return i.song; })) + '">' + icon('play') + '播放全部</button>' +
        '<button class="btn btn-danger btn-sm" data-act="clear-recent">' + icon('trash') + '清空记录</button>'
      : '';

    if (!items.length) {
      return pageHead('最近播放', '播放记录保存在当前浏览器，最多保留 60 首') + emptyState({
        icon: 'clock',
        title: '还没有播放记录',
        desc: '播放任意歌曲后，这里会自动记录你最近听过的音乐。',
        actions: '<a class="btn btn-accent" href="#/songs">' + icon('play') + '开始播放</a>'
      });
    }

    var table = songTable(items.map(function (i) { return i.song; }), {});
    var latest = items[0] ? ' · 最近一次 ' + U.fmtDate(items[0].at) : '';

    return pageHead('最近播放', '共 ' + items.length + ' 首' + latest + ' · 记录保存在当前浏览器', actions) + table;
  }

  function viewGenre(name) {
    var songs = state.songs.filter(function (song) {
      return (song.genre || '未分类') === name;
    });
    songs = sortedSongs(songs, 'newest');
    if (!songs.length) {
      return pageHead(esc(name), '分类') + emptyState({
        icon: 'list',
        title: '这个分类下还没有歌曲',
        desc: '分类来自歌曲的流派标签（如 ID3 的 Genre）。',
        actions: '<a class="btn" href="#/songs">返回全部歌曲</a>'
      });
    }
    var ctx = registerCtx(songs);
    var actions = '<button class="btn btn-accent" data-act="play-ctx" data-ctx="' + ctx + '">' + icon('play') + '播放全部</button>';
    return pageHead(esc(name), songs.length + ' 首歌曲', actions) + songTable(songs, {});
  }

  /* ==========================================================================
     播放列表
     ========================================================================== */

  function viewPlaylists() {
    var playlists = L.playlists();
    var actions = '<button class="btn btn-accent" data-act="new-playlist">' + icon('plus') + '新建歌单</button>';

    if (!playlists.length) {
      return pageHead('我的播放列表', '歌单保存在当前浏览器，不需要登录', actions) + emptyState({
        icon: 'list',
        title: '还没有播放列表',
        desc: '创建歌单，把喜欢的歌曲按心情或场景整理起来。',
        actions: '<button class="btn btn-accent" data-act="new-playlist">' + icon('plus') + '创建第一个歌单</button>'
      });
    }

    var cards = playlists.map(function (playlist) {
      var songs = playlistSongs(playlist);
      var cover = songs.filter(function (s) { return s.cover; })[0];
      var coverSrc = cover ? cover.cover : U.placeholderCover({ title: playlist.name });
      return '<article class="card" data-act="open-playlist" data-id="' + esc(playlist.id) + '" tabindex="0" role="button">' +
        '<div class="card-cover">' +
        '<img src="' + esc(coverSrc) + '" alt="' + esc(playlist.name) + '" loading="lazy" class="is-loaded">' +
        '<button class="card-play" data-act="play-playlist" data-id="' + esc(playlist.id) + '" aria-label="播放歌单">' + icon('play') + '</button>' +
        '</div>' +
        '<div class="card-body"><div class="card-title">' + esc(playlist.name) + '</div>' +
        '<div class="card-meta">' + songs.length + ' 首歌曲' + (playlist.updatedAt ? ' · ' + U.fmtDate(playlist.updatedAt) : '') + '</div></div>' +
        '</article>';
    }).join('');

    return pageHead('我的播放列表', playlists.length + ' 个歌单 · 保存在当前浏览器', actions) +
      '<div class="grid">' + cards + '</div>';
  }

  function viewPlaylist(id) {
    var playlist = L.getPlaylist(id);
    if (!playlist) {
      return pageHead('未找到歌单', '') + emptyState({
        icon: 'list',
        title: '找不到这个播放列表',
        desc: '它可能已经被删除。',
        actions: '<a class="btn" href="#/playlists">返回歌单列表</a>'
      });
    }

    var songs = playlistSongs(playlist);
    var ctx = registerCtx(songs);
    var coverSong = songs.filter(function (s) { return s.cover; })[0];
    var coverSrc = coverSong ? coverSong.cover : U.placeholderCover({ title: playlist.name });

    var head = '<section class="detail-head">' +
      '<div class="detail-cover">' +
      '<img src="' + esc(coverSrc) + '" alt="' + esc(playlist.name) + '">' +
      '</div>' +
      '<div class="detail-info">' +
      '<div class="detail-eyebrow">PLAYLIST</div>' +
      '<h1 class="detail-title">' + esc(playlist.name) + '</h1>' +
      '<div class="detail-meta"><span>' + songs.length + ' 首歌曲</span><span class="dot">·</span>' +
      '<span>' + U.fmtTime(totalDuration(songs)) + '</span>' +
      (playlist.updatedAt ? '<span class="dot">·</span><span>更新于 ' + U.fmtDate(playlist.updatedAt) + '</span>' : '') +
      '</div>' +
      '<div class="detail-actions">' +
      '<button class="btn btn-accent" data-act="play-ctx" data-ctx="' + ctx + '"' + (songs.length ? '' : ' disabled') + '>' + icon('play') + '播放全部</button>' +
      '<button class="btn" data-act="shuffle-ctx" data-ctx="' + ctx + '"' + (songs.length ? '' : ' disabled') + '>' + icon('shuffle') + '随机播放</button>' +
      '<button class="btn btn-ghost" data-act="rename-playlist" data-id="' + esc(playlist.id) + '">' + icon('edit') + '重命名</button>' +
      '<button class="btn btn-danger btn-sm" data-act="delete-playlist" data-id="' + esc(playlist.id) + '">' + icon('trash') + '删除</button>' +
      '</div></div></section>';

    var body = songs.length
      ? '<div style="margin-top:24px">' + songTable(songs, { playlistId: playlist.id, pageSize: 500, empty: '' }) + '</div>'
      : '<div style="margin-top:24px">' + emptyState({
        icon: 'list',
        title: '歌单里还没有歌曲',
        desc: '在歌曲列表点击「更多」，选择「添加到播放列表」即可加入这个歌单。',
        actions: '<a class="btn btn-accent" href="#/songs">' + icon('music') + '去添加歌曲</a>'
      }) + '</div>';

    return head + body;
  }

  /* ==========================================================================
     搜索
     ========================================================================== */

  function viewSearch(query) {
    var q = U.norm(query);
    if (!q) {
      return pageHead('搜索', '输入歌曲名、歌手或专辑名开始搜索') + emptyState({
        icon: 'search',
        title: '想听点什么？',
        desc: '在顶部搜索框输入关键词，支持歌曲名、歌手和专辑。',
        actions: '<a class="btn" href="#/songs">' + icon('music') + '浏览全部歌曲</a>'
      });
    }

    var songs = sortedSongs(state.songs.filter(function (song) { return matchQuery(song, q); }), 'newest');
    var albums = albumGroups().filter(function (a) {
      return U.norm(a.name + ' ' + (a.artist || '')).indexOf(q) !== -1;
    }).slice(0, 8);
    var artists = artistGroups().filter(function (a) {
      return U.norm(a.name).indexOf(q) !== -1;
    }).slice(0, 8);

    var head = pageHead('搜索 “' + esc(query) + '”', '找到 ' + songs.length + ' 首歌曲 · ' + albums.length + ' 张专辑 · ' + artists.length + ' 位艺术家',
      '<button class="btn btn-ghost" data-act="clear-search">' + icon('close') + '清除搜索</button>');

    if (!songs.length && !albums.length && !artists.length) {
      return head + emptyState({
        icon: 'search',
        title: '没有找到匹配的结果',
        desc: '试试更短的关键词，或者检查歌曲的标题、歌手、专辑信息是否正确。',
        actions: '<a class="btn" href="#/songs">' + icon('music') + '浏览全部歌曲</a>'
      });
    }

    var sections = '';
    if (albums.length) {
      sections += sectionHead('匹配的专辑', '', '', 'disc') + '<div class="grid">' + albums.map(albumCard).join('') + '</div>';
    }
    if (artists.length) {
      sections += sectionHead('匹配的艺术家', '', '', 'mic') + '<div class="grid artist-grid">' + artists.map(artistCard).join('') + '</div>';
    }
    if (songs.length) {
      sections += sectionHead('匹配的歌曲', '', '', 'music') + songTable(songs, { pageSize: 50 });
    }

    return head + sections;
  }

  /* ==========================================================================
     事件
     ========================================================================== */

  var BIND_ONCE = false;

  function bindGlobal() {
    if (BIND_ONCE) return;
    BIND_ONCE = true;

    document.addEventListener('click', function (e) {
      var el = e.target.closest('[data-act]');
      if (!el) return;
      var act = el.getAttribute('data-act');
      var song;

      switch (act) {
        case 'toggle-sidebar':
          e.preventDefault();
          toggleSidebar();
          break;

        case 'open-settings':
          e.preventDefault();
          openSettings();
          break;

        case 'new-playlist':
          e.preventDefault();
          createNewPlaylist();
          break;

        case 'play-song':
        case 'play-row': {
          e.preventDefault();
          var ctx = state.contexts[Number(el.getAttribute('data-ctx'))];
          var idx = Number(el.getAttribute('data-idx'));
          if (ctx && ctx.length) Player.playList(ctx, idx);
          break;
        }

        case 'toggle-row-play': {
          e.preventDefault();
          e.stopPropagation();
          var tid = el.getAttribute('data-id');
          if (Player.currentId() === tid) {
            Player.toggle();
          } else {
            var tctx = state.contexts[Number(el.getAttribute('data-ctx'))];
            if (tctx) Player.playList(tctx, Number(el.getAttribute('data-idx')));
          }
          break;
        }

        case 'play-ctx': {
          e.preventDefault();
          var pctx = state.contexts[Number(el.getAttribute('data-ctx'))];
          if (pctx && pctx.length) Player.playList(pctx, 0);
          break;
        }

        case 'shuffle-ctx': {
          e.preventDefault();
          var sctx = state.contexts[Number(el.getAttribute('data-ctx'))];
          if (sctx && sctx.length) {
            if (!Player.shuffle) Player.toggleShuffle();
            Player.playList(sctx, Math.floor(Math.random() * sctx.length));
          }
          break;
        }

        case 'shuffle-all':
          e.preventDefault();
          if (!state.songs.length) return;
          if (!Player.shuffle) Player.toggleShuffle();
          Player.playList(sortedSongs(state.songs, state.sort), Math.floor(Math.random() * state.songs.length));
          break;

        case 'fav': {
          e.preventDefault();
          e.stopPropagation();
          var favId = el.getAttribute('data-id');
          song = getSong(favId);
          if (!song) return;
          var added = L.toggleFavorite(favId);
          el.classList.toggle('is-fav', added);
          el.setAttribute('aria-pressed', String(added));
          U.toast(added ? '已收藏「' + song.title + '」' : '已取消收藏', added ? 'ok' : 'info', 1800);
          Player.syncUI();
          if (state.view === 'favorites') render({ preserveScroll: true });
          else syncMarkers();
          break;
        }

        case 'more': {
          e.preventDefault();
          e.stopPropagation();
          openSongMenu(el.getAttribute('data-id'));
          break;
        }

        case 'goto-album': {
          e.preventDefault();
          e.stopPropagation();
          var albumName = el.getAttribute('data-id');
          if (albumName) navigate('album/' + encodeURIComponent(albumName));
          break;
        }

        case 'open-album':
          e.preventDefault();
          navigate('album/' + encodeURIComponent(el.getAttribute('data-album') || ''));
          break;

        case 'play-album': {
          e.preventDefault();
          e.stopPropagation();
          var alb = albumGroups().filter(function (a) { return a.name === el.getAttribute('data-album'); })[0];
          if (alb) Player.playList(sortedSongs(alb.songs, 'newest'), 0);
          break;
        }

        case 'open-artist':
          e.preventDefault();
          navigate('artist/' + encodeURIComponent(el.getAttribute('data-artist') || ''));
          break;

        case 'open-playlist':
          e.preventDefault();
          navigate('playlist/' + encodeURIComponent(el.getAttribute('data-id')));
          break;

        case 'play-playlist': {
          e.preventDefault();
          e.stopPropagation();
          var pl = L.getPlaylist(el.getAttribute('data-id'));
          var plSongs = playlistSongs(pl);
          if (plSongs.length) Player.playList(plSongs, 0);
          else U.toast('这个歌单还没有歌曲', 'warn');
          break;
        }

        case 'rename-playlist': {
          e.preventDefault();
          var rp = L.getPlaylist(el.getAttribute('data-id'));
          if (!rp) return;
          U.prompt({
            title: '重命名播放列表',
            label: '歌单名称',
            value: rp.name,
            confirmText: '保存'
          }).then(function (name) {
            if (!name) return;
            L.renamePlaylist(rp.id, name);
            renderSidebar();
            render({ preserveScroll: true });
            U.toast('已重命名', 'ok', 1800);
          });
          break;
        }

        case 'delete-playlist': {
          e.preventDefault();
          var dp = L.getPlaylist(el.getAttribute('data-id'));
          if (!dp) return;
          U.confirm({
            title: '删除播放列表',
            sub: '「' + esc(dp.name) + '」中的歌曲不会从音乐库删除。',
            confirmText: '删除',
            danger: true
          }).then(function (ok) {
            if (!ok) return;
            L.deletePlaylist(dp.id);
            renderSidebar();
            navigate('playlists');
            U.toast('歌单已删除', 'info', 1800);
          });
          break;
        }

        case 'pl-move': {
          e.preventDefault();
          e.stopPropagation();
          var movePl = L.getPlaylist(state.param);
          if (!movePl) return;
          var moveIdx = Number(el.getAttribute('data-idx'));
          var dir = Number(el.getAttribute('data-dir'));
          if (L.movePlaylistSong(movePl.id, moveIdx, dir)) {
            render({ preserveScroll: true });
          }
          break;
        }

        case 'pl-remove': {
          e.preventDefault();
          e.stopPropagation();
          var rmPl = L.getPlaylist(state.param);
          if (!rmPl) return;
          L.removeFromPlaylist(rmPl.id, el.getAttribute('data-id'));
          render({ preserveScroll: true });
          U.toast('已从歌单移除', 'info', 1600);
          break;
        }

        case 'clear-recent':
          e.preventDefault();
          U.confirm({
            title: '清空最近播放',
            sub: '只会清除当前浏览器中的播放记录。',
            confirmText: '清空',
            danger: true
          }).then(function (ok) {
            if (!ok) return;
            L.clearRecent();
            render();
            U.toast('播放记录已清空', 'info', 1800);
          });
          break;

        case 'page': {
          e.preventDefault();
          var target = Number(el.getAttribute('data-page'));
          if (!isFinite(target)) return;
          state.page = target;
          render({ preserveScroll: true });
          if (els.main) els.main.scrollTo({ top: Math.max(0, els.main.scrollTop - 260), behavior: 'smooth' });
          break;
        }

        case 'refresh-songs':
          e.preventDefault();
          refreshSongs(true).catch(function () { /* 已提示 */ });
          break;

        case 'clear-search':
          e.preventDefault();
          if (els.search) els.search.value = '';
          if (els.searchClear) els.searchClear.hidden = true;
          navigate('songs');
          break;

        case 'back':
          e.preventDefault();
          if (history.length > 1) history.back();
          else navigate('home');
          break;

        default:
          break;
      }
    });

    // 键盘可访问性：卡片 / 列表行支持 Enter / Space
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var el = e.target.closest('[data-act="play-row"], [data-act="play-song"], .card[data-act], .q-row');
      if (!el) return;
      if (e.target !== el) return;
      e.preventDefault();
      el.click();
    });

    // 导航点击后关闭移动端侧栏
    document.addEventListener('click', function (e) {
      if (e.target.closest('#sidebar a, .tabbar a')) closeSidebar();
    });

    if (els.sideBackdrop) {
      els.sideBackdrop.addEventListener('click', closeSidebar);
    }

    window.addEventListener('hashchange', function () {
      route();
      render();
      if (els.main) els.main.scrollTop = 0;
    });

    // 图片懒加载完成 / 失败兜底
    document.addEventListener('load', function (e) {
      var img = e.target;
      if (img && img.tagName === 'IMG') img.classList.add('is-loaded');
    }, true);

    document.addEventListener('error', function (e) {
      var img = e.target;
      if (!img || img.tagName !== 'IMG') return;
      if (img.dataset.phDone === '1' || img.dataset.ph !== '1') return;
      img.dataset.phDone = '1';
      img.src = U.placeholderCover({ title: img.dataset.title || '', artist: img.dataset.artist || '' });
      img.classList.add('is-loaded');
    }, true);
  }

  function bindSearch() {
    if (!els.search) return;
    var run = U.debounce(function () {
      var q = els.search.value.trim();
      if (els.searchClear) els.searchClear.hidden = !q;
      if (q) {
        navigate('search/' + encodeURIComponent(q));
      } else if (state.view === 'search') {
        navigate('songs');
      }
    }, 300);

    els.search.addEventListener('input', run);
    els.search.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        var q = els.search.value.trim();
        if (q) navigate('search/' + encodeURIComponent(q));
      }
      if (e.key === 'Escape') {
        els.search.value = '';
        els.search.blur();
        if (els.searchClear) els.searchClear.hidden = true;
        if (state.view === 'search') navigate('songs');
      }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== '/' || e.ctrlKey || e.metaKey) return;
      var t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      e.preventDefault();
      els.search.focus();
      els.search.select();
    });
  }

  function toggleSidebar() {
    if (!els.sidebar) return;
    var open = els.sidebar.classList.toggle('is-open');
    if (els.sideBackdrop) els.sideBackdrop.hidden = !open;
  }

  function closeSidebar() {
    if (!els.sidebar) return;
    els.sidebar.classList.remove('is-open');
    if (els.sideBackdrop) els.sideBackdrop.hidden = true;
  }

  /* ==========================================================================
     弹窗：歌曲菜单 / 添加到歌单 / 设置
     ========================================================================== */

  function openSongMenu(id) {
    var song = getSong(id);
    if (!song) return;
    var fav = L.isFavorite(song.id);

    U.modal({
      title: song.title,
      sub: esc(song.artist + (song.album ? ' · ' + song.album : '')),
      body:
        '<div class="modal-list">' +
        '<button data-m="play">' + icon('play') + '立即播放</button>' +
        '<button data-m="next">' + icon('play-circle') + '下一首播放</button>' +
        '<button data-m="queue">' + icon('queue') + '添加到播放队列</button>' +
        '<button data-m="fav">' + icon('heart') + (fav ? '取消收藏' : '收藏这首歌') + '</button>' +
        '<button data-m="playlist">' + icon('plus') + '添加到播放列表</button>' +
        (song.album ? '<button data-m="album">' + icon('disc') + '查看专辑</button>' : '') +
        '<button data-m="artist">' + icon('mic') + '查看艺术家</button>' +
        '</div>',
      onMount: function (modal, close) {
        modal.querySelectorAll('[data-m]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            var action = btn.getAttribute('data-m');
            if (action === 'play') {
              var list = sorterForContext();
              var idx = list.indexOf(song);
              Player.playList(list, idx === -1 ? 0 : idx);
            } else if (action === 'next') {
              Player.playNext(song);
            } else if (action === 'queue') {
              Player.addToQueue(song);
            } else if (action === 'fav') {
              var added = L.toggleFavorite(song.id);
              U.toast(added ? '已收藏' : '已取消收藏', 'ok', 1600);
              Player.syncUI();
              if (state.view === 'favorites') render({ preserveScroll: true });
              else syncMarkers();
            } else if (action === 'playlist') {
              close();
              setTimeout(function () { openAddToPlaylist(song.id); }, 60);
              return;
            } else if (action === 'album') {
              navigate('album/' + encodeURIComponent(song.album));
            } else if (action === 'artist') {
              navigate('artist/' + encodeURIComponent(song.artist));
            }
            close();
          });
        });
      }
    });
  }

  function sorterForContext() {
    return sortedSongs(state.songs, state.sort);
  }

  function openAddToPlaylist(songId) {
    var song = getSong(songId);
    if (!song) return;
    var playlists = L.playlists();

    var body =
      (playlists.length
        ? '<div class="modal-list">' + playlists.map(function (p) {
          var has = p.songIds.indexOf(songId) !== -1;
          return '<button data-pl="' + esc(p.id) + '"' + (has ? ' disabled style="opacity:.5;cursor:default"' : '') + '>' +
            icon('list') + esc(p.name) +
            '<span class="ml-meta">' + (has ? '已在歌单中' : p.songIds.length + ' 首') + '</span></button>';
        }).join('') + '</div>'
        : '<p class="field-hint">还没有播放列表，先在下方创建一个。</p>') +
      '<div class="field" style="margin-top:6px"><label for="newPlName">新建歌单</label>' +
      '<div style="display:flex;gap:8px"><input class="input" id="newPlName" placeholder="例如：深夜循环" maxlength="60">' +
      '<button class="btn btn-accent" id="createPlAndAdd">创建并添加</button></div></div>';

    U.modal({
      title: '添加到播放列表',
      sub: '「' + esc(song.title) + '」',
      body: body,
      actions: [{ label: '关闭', class: 'btn-ghost' }],
      onMount: function (modal, close) {
        modal.querySelectorAll('[data-pl]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            if (btn.disabled) return;
            var result = L.addToPlaylist(btn.getAttribute('data-pl'), songId);
            if (result === 'added') {
              U.toast('已添加到歌单', 'ok', 1800);
              close();
            } else if (result === 'exists') {
              U.toast('这首歌已经在歌单中', 'info', 1800);
            }
          });
        });

        var createBtn = modal.querySelector('#createPlAndAdd');
        var input = modal.querySelector('#newPlName');
        function create() {
          var name = input ? input.value.trim() : '';
          if (!name) {
            if (input) input.focus();
            return;
          }
          var pl = L.createPlaylist(name);
          L.addToPlaylist(pl.id, songId);
          renderSidebar();
          U.toast('已创建歌单并添加歌曲', 'ok', 2000);
          close();
        }
        if (createBtn) createBtn.addEventListener('click', create);
        if (input) {
          input.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
              e.preventDefault();
              create();
            }
          });
        }
      }
    });
  }

  function createNewPlaylist() {
    U.prompt({
      title: '新建播放列表',
      label: '歌单名称',
      placeholder: '例如：深夜循环',
      confirmText: '创建'
    }).then(function (name) {
      if (!name) return;
      L.createPlaylist(name);
      renderSidebar();
      if (state.view === 'playlists' || state.view === 'playlist') render({ preserveScroll: true });
      U.toast('歌单「' + name + '」已创建', 'ok', 2000);
    });
  }

  function openSettings() {
    var cfg = L.config();
    var configured = L.hasConfig();
    var isPublic = location.protocol === 'https:' && !/^localhost|127\.0\.0\.1$/.test(location.hostname);

    var body =
      '<div class="field"><label for="siteNameInput">网站名称</label>' +
      '<input class="input" id="siteNameInput" maxlength="28" value="' + esc(L.siteName()) + '">' +
      '<p class="field-hint">显示在侧边栏和浏览器标题中，默认 My Music。</p></div>' +

      '<div class="notice' + (isPublic ? ' notice-warn' : '') + '">' + icon(isPublic ? 'alert' : 'info') +
      '<div><strong>上传凭证</strong>：' + (configured
        ? '已配置 <b>' + esc(cfg.owner + '/' + cfg.repo) + '</b>（分支 ' + esc(cfg.branch) + '）'
        : '尚未配置') +
      '。Token 只保存在此浏览器，不会写入仓库。' +
      (isPublic ? '<br>当前是公开站点，请不要在访客也能打开的浏览器中保存 Token，建议在本地运行网站后上传。' : '') +
      ' <a href="#/upload" data-close-modal>前往上传页配置</a></div></div>' +

      '<div class="field"><span class="field-label">本地数据</span>' +
      '<p class="field-hint">收藏、歌单、播放记录、播放器设置都保存在当前浏览器。歌曲数据来自仓库的 <code>data/songs.json</code>。</p></div>';

    U.modal({
      title: '设置',
      sub: '个性化你的音乐空间',
      wide: true,
      body: body,
      actions: [
        {
          label: '清除本地数据',
          class: 'btn-danger',
          onClick: function (ctx) {
            ctx.close();
            setTimeout(clearLocalData, 120);
          }
        },
        { label: '重新读取歌曲', class: 'btn-ghost', onClick: function () { refreshSongs(true).catch(function () { }); } },
        {
          label: '保存',
          class: 'btn-accent',
          onClick: function (ctx) {
            var input = ctx.modal.querySelector('#siteNameInput');
            var name = L.setSiteName(input ? input.value : '');
            applySiteName(name);
            U.toast('设置已保存', 'ok', 1800);
          }
        }
      ],
      onMount: function (modal, close) {
        modal.querySelectorAll('[data-close-modal]').forEach(function (a) {
          a.addEventListener('click', function () {
            close();
            closeSidebar();
          });
        });
      }
    });
  }

  function clearLocalData() {
    U.confirm({
      title: '清除本地数据',
      sub: '将删除收藏、歌单、播放记录、播放设置和歌曲缓存，但不会删除 GitHub 仓库中的音乐文件。',
      confirmText: '全部清除',
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      L.clearAllLocal();
      U.toast('本地数据已清除，正在刷新…', 'info', 1500);
      setTimeout(function () { location.reload(); }, 900);
    });
  }

  /* ==========================================================================
     对外 API（供上传模块调用）
     ========================================================================== */

  MM.App = {
    getSongs: function () { return state.songs; },
    getSong: getSong,
    refreshSongs: refreshSongs,
    render: render,
    navigate: navigate,
    applySiteName: applySiteName,
    renderSidebar: renderSidebar,
    onUploaded: function (newSongs) {
      if (!newSongs || !newSongs.length) return;
      var normalized = normalizeSongs(newSongs);
      var existing = {};
      state.songs.forEach(function (s) { existing[s.id] = true; });
      var merged = normalized.filter(function (s) { return !existing[s.id]; }).concat(state.songs);
      state.songs = merged;
      L.cacheSongs(state.songs);
      Player.setSongs(state.songs);
      renderSidebar();
      if (state.view !== 'upload') render({ preserveScroll: true });
      syncMarkers();
    },
    toast: U.toast
  };

  /* ==========================================================================
     启动
     ========================================================================== */

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window.MM);
