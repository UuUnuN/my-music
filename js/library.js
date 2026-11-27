/* ==========================================================================
   My Music · 本地资料库（收藏 / 歌单 / 最近播放 / 设置）
   全部使用 LocalStorage（凭证可选择仅保存在当前会话）
   ========================================================================== */
(function (MM) {
  'use strict';

  var KEYS = {
    favorites: 'mm.favorites',
    playlists: 'mm.playlists',
    recent: 'mm.recent',
    settings: 'mm.settings',
    github: 'mm.github',
    siteName: 'mm.siteName',
    lastPlay: 'mm.lastPlay',
    songsCache: 'mm.songsCache'
  };

  var DEFAULTS = {
    volume: 0.8,
    muted: false,
    shuffle: false,
    repeat: 'all'
  };

  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var value = JSON.parse(raw);
      return value === null || value === undefined ? fallback : value;
    } catch (e) {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      console.warn('[MyMusic] 本地存储写入失败：', e);
      return false;
    }
  }

  var L = {};

  L.keys = KEYS;

  /* ----------------------------- 收藏 ----------------------------- */

  L.favorites = function () {
    var list = readJSON(KEYS.favorites, []);
    return Array.isArray(list) ? list : [];
  };

  L.isFavorite = function (songId) {
    return L.favorites().indexOf(songId) !== -1;
  };

  L.toggleFavorite = function (songId) {
    var list = L.favorites();
    var idx = list.indexOf(songId);
    var added;
    if (idx === -1) {
      list.unshift(songId);
      added = true;
    } else {
      list.splice(idx, 1);
      added = false;
    }
    writeJSON(KEYS.favorites, list);
    return added;
  };

  L.clearFavorites = function () {
    writeJSON(KEYS.favorites, []);
  };

  /* ----------------------------- 播放列表 ----------------------------- */

  L.playlists = function () {
    var list = readJSON(KEYS.playlists, []);
    return Array.isArray(list) ? list.filter(function (p) { return p && p.id && p.name; }) : [];
  };

  L.getPlaylist = function (id) {
    return L.playlists().filter(function (p) { return p.id === id; })[0] || null;
  };

  L.savePlaylists = function (list) {
    return writeJSON(KEYS.playlists, list);
  };

  L.createPlaylist = function (name) {
    var list = L.playlists();
    var playlist = {
      id: MM.util.uid('pl'),
      name: String(name || '未命名歌单').trim().slice(0, 60) || '未命名歌单',
      songIds: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    list.push(playlist);
    L.savePlaylists(list);
    return playlist;
  };

  L.renamePlaylist = function (id, name) {
    var list = L.playlists();
    var target = list.filter(function (p) { return p.id === id; })[0];
    if (!target) return false;
    target.name = String(name || '').trim().slice(0, 60) || target.name;
    target.updatedAt = new Date().toISOString();
    L.savePlaylists(list);
    return true;
  };

  L.deletePlaylist = function (id) {
    L.savePlaylists(L.playlists().filter(function (p) { return p.id !== id; }));
  };

  /** 返回 'added' | 'exists' */
  L.addToPlaylist = function (playlistId, songId) {
    var list = L.playlists();
    var target = list.filter(function (p) { return p.id === playlistId; })[0];
    if (!target) return 'missing';
    if (target.songIds.indexOf(songId) !== -1) return 'exists';
    target.songIds.push(songId);
    target.updatedAt = new Date().toISOString();
    L.savePlaylists(list);
    return 'added';
  };

  L.removeFromPlaylist = function (playlistId, songId) {
    var list = L.playlists();
    var target = list.filter(function (p) { return p.id === playlistId; })[0];
    if (!target) return;
    target.songIds = target.songIds.filter(function (id) { return id !== songId; });
    target.updatedAt = new Date().toISOString();
    L.savePlaylists(list);
  };

  /** direction: -1 上移 / 1 下移 */
  L.movePlaylistSong = function (playlistId, index, direction) {
    var list = L.playlists();
    var target = list.filter(function (p) { return p.id === playlistId; })[0];
    if (!target) return false;
    var to = index + direction;
    if (index < 0 || to < 0 || to >= target.songIds.length) return false;
    var tmp = target.songIds[index];
    target.songIds[index] = target.songIds[to];
    target.songIds[to] = tmp;
    target.updatedAt = new Date().toISOString();
    L.savePlaylists(list);
    return true;
  };

  L.setPlaylistSongs = function (playlistId, songIds) {
    var list = L.playlists();
    var target = list.filter(function (p) { return p.id === playlistId; })[0];
    if (!target) return;
    target.songIds = songIds.slice();
    target.updatedAt = new Date().toISOString();
    L.savePlaylists(list);
  };

  /* ----------------------------- 最近播放 ----------------------------- */

  L.recent = function () {
    var list = readJSON(KEYS.recent, []);
    return Array.isArray(list) ? list.filter(function (r) { return r && r.id; }) : [];
  };

  L.pushRecent = function (songId) {
    var list = L.recent().filter(function (r) { return r.id !== songId; });
    list.unshift({ id: songId, at: new Date().toISOString() });
    writeJSON(KEYS.recent, list.slice(0, 60));
  };

  L.clearRecent = function () {
    writeJSON(KEYS.recent, []);
  };

  /* ----------------------------- 设置 ----------------------------- */

  L.settings = function () {
    var saved = readJSON(KEYS.settings, {}) || {};
    var volume = typeof saved.volume === 'number' ? MM.util.clamp(saved.volume, 0, 1) : DEFAULTS.volume;
    var repeat = ['off', 'all', 'one'].indexOf(saved.repeat) === -1 ? DEFAULTS.repeat : saved.repeat;
    return {
      volume: volume,
      muted: !!saved.muted,
      shuffle: !!saved.shuffle,
      repeat: repeat
    };
  };

  L.saveSettings = function (patch) {
    var next = Object.assign(L.settings(), patch || {});
    writeJSON(KEYS.settings, next);
    return next;
  };

  L.lastPlay = function () {
    var data = readJSON(KEYS.lastPlay, null);
    if (!data || !data.id) return null;
    return {
      id: data.id,
      position: typeof data.position === 'number' ? data.position : 0
    };
  };

  L.saveLastPlay = function (songId, position) {
    writeJSON(KEYS.lastPlay, {
      id: songId,
      position: Number(position) || 0,
      at: new Date().toISOString()
    });
  };

  /* ----------------------------- 站点名称 ----------------------------- */

  L.siteName = function () {
    var name = '';
    try { name = localStorage.getItem(KEYS.siteName) || ''; } catch (e) { name = ''; }
    return name.trim() || 'My Music';
  };

  L.setSiteName = function (name) {
    var value = String(name || '').trim().slice(0, 28) || 'My Music';
    try { localStorage.setItem(KEYS.siteName, value); } catch (e) { /* noop */ }
    return value;
  };

  /* ----------------------------- GitHub 配置 ----------------------------- */
  /* Token 只保存在浏览器本地，不会写入任何仓库文件。
     公开站点（GitHub Pages）上配置 Token 仍然存在风险，README 中有详细说明。 */

  L.config = function () {
    var session = null;
    try {
      session = sessionStorage.getItem(KEYS.github);
    } catch (e) { /* noop */ }
    if (session) {
      try {
        var parsed = JSON.parse(session);
        if (parsed && parsed.token) return normalizeConfig(parsed);
      } catch (e) { /* noop */ }
    }
    var stored = readJSON(KEYS.github, null);
    return stored ? normalizeConfig(stored) : normalizeConfig({});
  };

  function normalizeConfig(c) {
    c = c || {};
    return {
      owner: String(c.owner || '').trim(),
      repo: String(c.repo || '').trim(),
      branch: String(c.branch || 'main').trim() || 'main',
      token: String(c.token || '').trim(),
      remember: c.remember !== false
    };
  }

  L.saveConfig = function (config) {
    var data = normalizeConfig(config);
    // 不把 remember 标记以外的内容同时留在两处，避免旧 Token 复活
    try {
      localStorage.removeItem(KEYS.github);
      sessionStorage.removeItem(KEYS.github);
    } catch (e) { /* noop */ }
    if (data.remember) {
      writeJSON(KEYS.github, data);
    } else {
      try {
        sessionStorage.setItem(KEYS.github, JSON.stringify(data));
      } catch (e) { /* noop */ }
    }
    return data;
  };

  L.clearConfig = function () {
    try {
      localStorage.removeItem(KEYS.github);
      sessionStorage.removeItem(KEYS.github);
    } catch (e) { /* noop */ }
  };

  L.hasConfig = function () {
    var c = L.config();
    return !!(c.owner && c.repo && c.token);
  };

  /* ----------------------------- 歌曲缓存 ----------------------------- */

  L.cacheSongs = function (songs) {
    writeJSON(KEYS.songsCache, { at: Date.now(), songs: songs || [] });
  };

  L.cachedSongs = function (maxAgeMs) {
    var data = readJSON(KEYS.songsCache, null);
    if (!data || !Array.isArray(data.songs)) return null;
    if (maxAgeMs && Date.now() - (data.at || 0) > maxAgeMs) return null;
    return data;
  };

  L.clearSongsCache = function () {
    try { localStorage.removeItem(KEYS.songsCache); } catch (e) { /* noop */ }
  };

  /* ----------------------------- 清理全部本地数据 ----------------------------- */

  L.clearAllLocal = function () {
    Object.keys(KEYS).forEach(function (k) {
      if (k === 'github' || k === 'siteName') return;
      try { localStorage.removeItem(KEYS[k]); } catch (e) { /* noop */ }
    });
    try { sessionStorage.removeItem(KEYS.github); } catch (e) { /* noop */ }
  };

  MM.Library = L;
})(window.MM);
