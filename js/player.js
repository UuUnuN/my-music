/* ==========================================================================
   My Music · 播放器
   顺序 / 随机 / 单曲循环 / 列表循环、播放队列、进度、音量、LocalStorage 记忆
   ========================================================================== */
(function (MM) {
  'use strict';

  var U = MM.util;
  var L = MM.Library;

  var P = {
    audio: null,
    queue: [],
    index: -1,
    songsMap: {},
    shuffle: false,
    repeat: 'all',
    volume: 0.8,
    muted: false,
    ready: false,
    dragging: false,
    shufflePlayed: [],
    errorCount: 0,
    rangeWarned: false,
    raf: 0,
    onUpdate: null,
    onFavoritesChange: null,
    els: {}
  };

  /* ----------------------------- 初始化 ----------------------------- */

  P.init = function () {
    if (P.ready) return;
    P.ready = true;

    var settings = L.settings();
    P.volume = settings.volume;
    P.muted = settings.muted;
    P.shuffle = settings.shuffle;
    P.repeat = settings.repeat;

    P.els.title = document.getElementById('pTitle');
    P.els.artist = document.getElementById('pArtist');
    P.els.cover = document.getElementById('pCover');
    P.els.coverImg = document.getElementById('pCoverImg');
    P.els.play = document.getElementById('pPlay');
    P.els.seek = document.getElementById('seek');
    P.els.cur = document.getElementById('pCur');
    P.els.dur = document.getElementById('pDur');
    P.els.volume = document.getElementById('volume');
    P.els.mute = document.getElementById('pMute');
    P.els.fav = document.getElementById('pFav');
    P.els.shuffle = document.getElementById('pShuffle');
    P.els.repeat = document.getElementById('pRepeat');
    P.els.mProgress = document.getElementById('mProgress');
    P.els.queuePanel = document.getElementById('queuePanel');
    P.els.queueList = document.getElementById('queueList');
    P.els.queueNow = document.getElementById('queueNow');
    P.els.queueSummary = document.getElementById('queueSummary');
    P.els.queueCount = document.getElementById('queueCount');
    P.els.queueBtn = document.getElementById('pQueueBtn');
    P.els.queueBackdrop = document.getElementById('queueBackdrop');

    var audio = new Audio();
    audio.preload = 'metadata';
    audio.volume = P.volume;
    audio.muted = P.muted;
    P.audio = audio;

    bindAudio();
    bindControls();
    bindKeyboard();
    bindMediaSession();

    P.syncUI();
    window.addEventListener('beforeunload', function () {
      P.saveLastPosition();
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') P.saveLastPosition();
    });
  };

  function bindAudio() {
    var audio = P.audio;

    audio.addEventListener('play', function () {
      document.body.classList.add('is-playing');
      document.body.classList.remove('is-buffering');
      P.syncPlayButton();
      if (P.onUpdate) P.onUpdate();
      startTick();
      updateMediaSession();
    });

    audio.addEventListener('pause', function () {
      document.body.classList.remove('is-playing');
      stopTick();
      P.syncPlayButton();
      if (P.onUpdate) P.onUpdate();
      saveSettings();
    });

    audio.addEventListener('waiting', function () {
      document.body.classList.add('is-buffering');
    });

    audio.addEventListener('playing', function () {
      document.body.classList.remove('is-buffering');
      P.errorCount = 0;
    });

    audio.addEventListener('canplay', function () {
      document.body.classList.remove('is-buffering');
    });

    audio.addEventListener('loadedmetadata', function () {
      if (P.pendingSeek != null) {
        try { audio.currentTime = P.pendingSeek; } catch (e) { /* noop */ }
        P.pendingSeek = null;
      }
      P.syncUI();
    });

    audio.addEventListener('durationchange', function () {
      P.syncUI();
    });

    audio.addEventListener('timeupdate', function () {
      if (!P.dragging) updateProgress();
      throttledSave();
    });

    audio.addEventListener('ended', function () {
      if (P.repeat === 'one') {
        audio.currentTime = 0;
        audio.play().catch(function () { /* noop */ });
        return;
      }
      P.next(true, false);
    });

    audio.addEventListener('error', function () {
      var song = P.current();
      if (!song) return;
      P.errorCount++;
      var messages = {
        1: '播放被中止',
        2: '网络错误，音频加载失败',
        3: '音频解码失败，浏览器可能不支持该格式',
        4: '音频地址无效或文件不存在'
      };
      var code = audio.error ? audio.error.code : 0;
      U.toast('「' + song.title + '」' + (messages[code] || '播放失败'), 'error');
      if (P.errorCount > Math.min(P.queue.length, 3)) {
        P.errorCount = 0;
        document.body.classList.remove('is-buffering');
        return;
      }
      setTimeout(function () {
        if (P.index < P.queue.length - 1 || P.repeat === 'all') {
          P.next(true, false);
        } else {
          document.body.classList.remove('is-buffering');
        }
      }, 800);
    });
  }

  var lastSave = 0;
  function throttledSave() {
    var now = Date.now();
    if (now - lastSave > 5000) {
      lastSave = now;
      P.saveLastPosition();
    }
  }

  /* ----------------------------- 控件绑定 ----------------------------- */

  function bindControls() {
    document.addEventListener('click', function (e) {
      var el = e.target.closest('[data-act]');
      if (!el) return;
      var act = el.getAttribute('data-act');

      if (act === 'toggle-play') {
        e.preventDefault();
        P.toggle();
      } else if (act === 'prev') {
        e.preventDefault();
        P.prev();
      } else if (act === 'next') {
        e.preventDefault();
        P.next(false, true);
      } else if (act === 'toggle-mute') {
        e.preventDefault();
        P.toggleMute();
      } else if (act === 'mode-shuffle') {
        e.preventDefault();
        P.toggleShuffle();
      } else if (act === 'mode-repeat') {
        e.preventDefault();
        P.cycleRepeat();
      } else if (act === 'fav-current') {
        e.preventDefault();
        P.toggleFavoriteCurrent();
      } else if (act === 'toggle-queue') {
        e.preventDefault();
        P.toggleQueue();
      } else if (act === 'close-queue') {
        e.preventDefault();
        P.closeQueue();
      } else if (act === 'clear-queue') {
        e.preventDefault();
        P.clearQueue();
      }
    });

    // 播放队列中的行
    if (P.els.queueList) {
      P.els.queueList.addEventListener('click', function (e) {
        var remove = e.target.closest('[data-q-remove]');
        if (remove) {
          e.stopPropagation();
          P.removeAt(Number(remove.getAttribute('data-q-remove')));
          return;
        }
        var row = e.target.closest('[data-q-index]');
        if (row) {
          P.playAt(Number(row.getAttribute('data-q-index')));
        }
      });
    }

    // 进度条
    var seek = P.els.seek;
    if (seek) {
      seek.addEventListener('pointerdown', function () { P.dragging = true; });
      seek.addEventListener('input', function () {
        var dur = P.audio.duration || 0;
        var pct = Number(seek.value) / 10;
        seek.style.setProperty('--pct', pct + '%');
        if (P.els.cur && dur) {
          P.els.cur.textContent = U.fmtTime((pct / 100) * dur);
        }
      });
      seek.addEventListener('change', function () {
        var dur = P.audio.duration || 0;
        var target = dur ? (Number(seek.value) / 1000) * dur : 0;
        if (dur) {
          P.audio.currentTime = target;
        }
        P.dragging = false;

        // 提示：部分本地服务器（如 python -m http.server）不支持 Range，
        // 会导致音频无法跳转进度。GitHub Pages 支持 Range，不受影响。
        if (target > 2 && !P.rangeWarned) {
          setTimeout(function () {
            if (P.rangeWarned || P.audio.paused) return;
            if (P.audio.currentTime < target - 1.5) {
              P.rangeWarned = true;
              U.toast('当前服务器不支持音频 Range 请求，进度跳转无效。请换用支持 Range 的静态服务器（如 npx serve），或直接部署到 GitHub Pages。', 'warn', 7000);
            }
          }, 900);
        }
      });
      seek.addEventListener('pointerup', function () { P.dragging = false; });
      seek.addEventListener('blur', function () { P.dragging = false; });
      seek.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          var dur = P.audio.duration || 0;
          if (!dur) return;
          var delta = e.key === 'ArrowRight' ? 5 : -5;
          P.audio.currentTime = U.clamp(P.audio.currentTime + delta, 0, dur);
        }
      });
    }

    // 移动端顶部细进度条（支持点击 / 拖动跳转）
    var mSeek = document.getElementById('mSeek');
    if (mSeek) {
      var seekFromClientX = function (clientX) {
        var rect = mSeek.getBoundingClientRect();
        if (!rect.width || !P.audio.duration) return;
        var ratio = U.clamp((clientX - rect.left) / rect.width, 0, 1);
        P.audio.currentTime = ratio * P.audio.duration;
      };
      mSeek.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        try { mSeek.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
        seekFromClientX(e.clientX);
      });
      mSeek.addEventListener('pointermove', function (e) {
        if (e.buttons) seekFromClientX(e.clientX);
      });
      mSeek.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        if (!P.audio.duration) return;
        P.audio.currentTime = U.clamp(P.audio.currentTime + (e.key === 'ArrowRight' ? 5 : -5), 0, P.audio.duration);
      });
    }

    // 音量
    var vol = P.els.volume;
    if (vol) {
      vol.addEventListener('input', function () {
        var value = Number(vol.value) / 100;
        P.volume = value;
        P.muted = value === 0;
        P.audio.volume = value;
        P.audio.muted = P.muted;
        updateVolumeUI();
        scheduleSaveSettings();
      });
    }

    // 点击队列面板外部关闭
    document.addEventListener('click', function (e) {
      if (!P.els.queuePanel || !P.els.queuePanel.classList.contains('is-open')) return;
      if (e.target.closest('#queuePanel') || e.target.closest('#pQueueBtn') || e.target.closest('[data-act="toggle-queue"]')) return;
      P.closeQueue();
    });

    if (P.els.queueBackdrop) {
      P.els.queueBackdrop.addEventListener('click', function () {
        P.closeQueue();
      });
    }

    window.addEventListener('resize', U.debounce(function () {
      P.updateQueueBackdrop();
    }, 200));
  }

  var saveTimer = 0;
  function scheduleSaveSettings() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveSettings, 300);
  }

  function saveSettings() {
    L.saveSettings({
      volume: P.volume,
      muted: P.muted,
      shuffle: P.shuffle,
      repeat: P.repeat
    });
  }

  function bindKeyboard() {
    document.addEventListener('keydown', function (e) {
      var t = e.target;
      if (!t) return;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' ||
        t.tagName === 'BUTTON' || t.tagName === 'A' || t.isContentEditable) return;
      if (t.closest && t.closest('[data-act], [data-u-act], .dropzone')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.code === 'Space') {
        if (!P.current()) return;
        e.preventDefault();
        P.toggle();
      } else if (e.key === 'ArrowRight' && P.audio.duration) {
        e.preventDefault();
        P.audio.currentTime = U.clamp(P.audio.currentTime + 5, 0, P.audio.duration);
      } else if (e.key === 'ArrowLeft' && P.audio.duration) {
        e.preventDefault();
        P.audio.currentTime = U.clamp(P.audio.currentTime - 5, 0, P.audio.duration);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        P.setVolume(P.volume + 0.05);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        P.setVolume(P.volume - 0.05);
      } else if (e.key === 'm' || e.key === 'M') {
        P.toggleMute();
      }
    });
  }

  function bindMediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler('play', function () { P.play(); });
      navigator.mediaSession.setActionHandler('pause', function () { P.audio.pause(); });
      navigator.mediaSession.setActionHandler('previoustrack', function () { P.prev(); });
      navigator.mediaSession.setActionHandler('nexttrack', function () { P.next(false, true); });
      navigator.mediaSession.setActionHandler('seekto', function (details) {
        if (details.seekTime != null) P.audio.currentTime = details.seekTime;
      });
    } catch (e) { /* noop */ }
  }

  function updateMediaSession() {
    if (!('mediaSession' in navigator) || typeof window.MediaMetadata === 'undefined') return;
    var song = P.current();
    if (!song) return;
    try {
      navigator.mediaSession.metadata = new window.MediaMetadata({
        title: song.title,
        artist: song.artist || '未知艺术家',
        album: song.album || '',
        artwork: [{ src: new URL(U.coverFor(song), location.href).href, sizes: '512x512', type: 'image/jpeg' }]
      });
    } catch (e) { /* noop */ }
  }

  /* ----------------------------- 曲库 ----------------------------- */

  P.setSongs = function (songs) {
    var map = {};
    (songs || []).forEach(function (song) {
      if (song && song.id) map[song.id] = song;
    });
    P.songsMap = map;

    // 刷新队列中的歌曲引用
    P.queue = P.queue.map(function (song) {
      return (song && map[song.id]) || song;
    }).filter(Boolean);

    P.syncUI();
    P.renderQueue();
  };

  P.getSong = function (id) {
    return P.songsMap[id] || null;
  };

  P.current = function () {
    return P.queue[P.index] || null;
  };

  P.currentId = function () {
    var song = P.current();
    return song ? song.id : null;
  };

  /* ----------------------------- 播放控制 ----------------------------- */

  P.playList = function (list, startIndex) {
    var source = list || [];
    var items = source.filter(function (s) { return s && s.src; });
    if (!items.length) {
      U.toast('这个列表里还没有可播放的歌曲', 'warn');
      return;
    }
    var wanted = source[Number(startIndex) || 0];
    var index = items.indexOf(wanted);
    if (index === -1) index = 0;
    P.queue = items.slice();
    P.index = index;
    P.shufflePlayed = [index];
    P.errorCount = 0;
    P.load(true);
  };

  P.playAt = function (index) {
    if (index < 0 || index >= P.queue.length) return;
    P.index = index;
    P.errorCount = 0;
    P.load(true);
  };

  P.load = function (autoplay) {
    var song = P.current();
    if (!song) return;
    if (!song.src) {
      U.toast('这首歌缺少音频地址，无法播放', 'error');
      return;
    }
    P.pendingSeek = null;
    P.audio.src = song.src;
    P.audio.load();
    document.body.classList.add('is-buffering');
    P.syncUI();
    P.renderQueue();
    if (typeof P.onUpdate === 'function') P.onUpdate();
    L.pushRecent(song.id);
    if (autoplay) {
      var promise = P.audio.play();
      if (promise && typeof promise.catch === 'function') {
        promise.catch(function (err) {
          document.body.classList.remove('is-buffering');
          if (err && err.name === 'NotAllowedError') {
            U.toast('浏览器阻止了自动播放，请点击播放按钮', 'warn');
          } else if (err && err.name === 'NotSupportedError') {
            U.toast('浏览器不支持该音频格式（如 Safari 不支持 OGG）', 'error');
          }
        });
      }
    }
  };

  P.play = function () {
    if (!P.current()) {
      U.toast('请先选择一首歌曲', 'info');
      return;
    }
    if (!P.audio.src) {
      P.load(true);
      return;
    }
    P.audio.play().catch(function (err) {
      if (err && err.name === 'NotAllowedError') {
        U.toast('浏览器阻止了播放，请再点一次播放按钮', 'warn');
      } else if (err && err.name !== 'AbortError') {
        U.toast('播放失败：' + (err.message || '未知错误'), 'error');
      }
    });
  };

  P.pause = function () {
    P.audio.pause();
  };

  P.toggle = function () {
    if (!P.current()) return;
    if (P.audio.paused) P.play();
    else P.pause();
  };

  P.pickNextIndex = function (manual) {
    var len = P.queue.length;
    if (!len) return -1;

    if (P.shuffle) {
      if (len === 1) return P.repeat === 'off' && !manual ? -1 : 0;
      var played = P.shufflePlayed;
      var remaining = [];
      for (var i = 0; i < len; i++) {
        if (played.indexOf(i) === -1 && i !== P.index) remaining.push(i);
      }
      if (!remaining.length) {
        if (P.repeat === 'off' && !manual) return -1;
        P.shufflePlayed = [P.index];
        for (var j = 0; j < len; j++) {
          if (j !== P.index) remaining.push(j);
        }
      }
      var pick = remaining[Math.floor(Math.random() * remaining.length)];
      return pick;
    }

    var next = P.index + 1;
    if (next >= len) {
      if (P.repeat === 'all' || manual) return 0;
      return -1;
    }
    return next;
  };

  P.next = function (auto, manual) {
    if (!P.queue.length) return;
    if (auto && P.repeat === 'one' && P.current()) {
      P.audio.currentTime = 0;
      P.audio.play().catch(function () { /* noop */ });
      return;
    }
    var nextIndex = P.pickNextIndex(!!manual);
    if (nextIndex === -1) {
      P.audio.pause();
      if (auto) U.toast('播放列表已结束', 'info', 2000);
      stopTick();
      P.syncPlayButton();
      return;
    }
    P.index = nextIndex;
    if (P.shuffle && P.shufflePlayed.indexOf(nextIndex) === -1) {
      P.shufflePlayed.push(nextIndex);
    }
    P.load(true);
  };

  P.prev = function () {
    if (!P.queue.length) return;
    if (P.audio.currentTime > 3 && P.audio.duration) {
      P.audio.currentTime = 0;
      return;
    }
    var prev = P.index - 1;
    if (prev < 0) prev = P.repeat === 'all' ? P.queue.length - 1 : 0;
    P.index = prev;
    P.load(true);
  };

  P.seekTo = function (seconds) {
    if (P.audio.duration) {
      P.audio.currentTime = U.clamp(seconds, 0, P.audio.duration);
    }
  };

  /* ----------------------------- 队列操作 ----------------------------- */

  P.addToQueue = function (song) {
    if (!song) return;
    P.queue.push(song);
    if (P.index === -1) {
      P.index = 0;
      P.load(false);
    }
    P.renderQueue();
    U.toast('已添加到播放队列', 'ok', 1800);
  };

  P.playNext = function (song) {
    if (!song) return;
    if (!P.queue.length) {
      P.queue = [song];
      P.index = 0;
      P.load(true);
      return;
    }
    P.queue.splice(P.index + 1, 0, song);
    P.shufflePlayed = [P.index];
    P.renderQueue();
    U.toast('已设为下一首播放', 'ok', 1800);
  };

  P.removeAt = function (index) {
    if (index < 0 || index >= P.queue.length) return;
    var wasCurrent = index === P.index;
    P.queue.splice(index, 1);
    if (!P.queue.length) {
      P.index = -1;
      P.audio.pause();
      P.audio.removeAttribute('src');
      P.audio.load();
      document.body.classList.remove('is-playing', 'is-buffering');
      P.syncUI();
      P.renderQueue();
      return;
    }
    if (wasCurrent) {
      P.index = Math.min(index, P.queue.length - 1);
      P.load(!P.audio.paused);
    } else if (index < P.index) {
      P.index--;
    }
    P.renderQueue();
  };

  P.clearQueue = function () {
    if (!P.queue.length) return;
    P.queue = [];
    P.index = -1;
    P.audio.pause();
    P.audio.removeAttribute('src');
    P.audio.load();
    document.body.classList.remove('is-playing', 'is-buffering');
    P.syncUI();
    P.renderQueue();
    U.toast('播放队列已清空', 'info', 1800);
  };

  /* ----------------------------- 音量 / 模式 ----------------------------- */

  P.setVolume = function (value) {
    P.volume = U.clamp(value, 0, 1);
    P.audio.volume = P.volume;
    if (P.volume > 0 && P.muted) {
      P.muted = false;
      P.audio.muted = false;
    }
    updateVolumeUI();
    scheduleSaveSettings();
  };

  P.toggleMute = function () {
    if (P.volume === 0) {
      P.setVolume(0.5);
      return;
    }
    P.muted = !P.muted;
    P.audio.muted = P.muted;
    updateVolumeUI();
    scheduleSaveSettings();
  };

  P.toggleShuffle = function () {
    P.shuffle = !P.shuffle;
    P.shufflePlayed = P.index >= 0 ? [P.index] : [];
    saveSettings();
    P.syncModeUI();
    U.toast(P.shuffle ? '随机播放已开启' : '随机播放已关闭', 'info', 1600);
  };

  P.cycleRepeat = function () {
    P.repeat = P.repeat === 'all' ? 'one' : P.repeat === 'one' ? 'off' : 'all';
    saveSettings();
    P.syncModeUI();
    var labels = { all: '列表循环', one: '单曲循环', off: '顺序播放' };
    U.toast(labels[P.repeat], 'info', 1600);
  };

  P.toggleFavoriteCurrent = function () {
    var song = P.current();
    if (!song) {
      U.toast('还没有播放歌曲', 'info', 1800);
      return;
    }
    var added = L.toggleFavorite(song.id);
    P.syncUI();
    U.toast(added ? '已加入收藏' : '已取消收藏', added ? 'ok' : 'info', 1600);
    if (typeof P.onFavoritesChange === 'function') P.onFavoritesChange();
  };

  /* ----------------------------- 进度 ----------------------------- */

  function startTick() {
    stopTick();
    function tick() {
      if (!P.dragging) updateProgress();
      P.raf = requestAnimationFrame(tick);
    }
    P.raf = requestAnimationFrame(tick);
  }

  function stopTick() {
    if (P.raf) cancelAnimationFrame(P.raf);
    P.raf = 0;
    updateProgress();
  }

  function updateProgress() {
    var audio = P.audio;
    var dur = audio.duration;
    if (!isFinite(dur) || dur <= 0) dur = 0;
    var cur = isFinite(audio.currentTime) ? audio.currentTime : 0;
    var pct = dur ? (cur / dur) * 100 : 0;

    if (P.els.seek) P.els.seek.value = String(Math.round(pct * 10));
    if (P.els.cur) P.els.cur.textContent = U.fmtTime(cur);
    if (P.els.dur) P.els.dur.textContent = dur ? U.fmtTime(dur) : (P.current() && P.current().duration ? U.fmtTime(P.current().duration) : '0:00');
    if (P.els.mProgress) P.els.mProgress.style.width = pct + '%';
    var mSeek = document.getElementById('mSeek');
    if (mSeek) mSeek.setAttribute('aria-valuenow', String(Math.round(pct)));
    setRangeFill(P.els.seek, pct);
  }

  function setRangeFill(el, pct) {
    if (!el) return;
    el.style.setProperty('--pct', U.clamp(pct, 0, 100) + '%');
  }

  function updateVolumeUI() {
    if (P.els.volume) P.els.volume.value = String(Math.round((P.muted ? 0 : P.volume) * 100));
    setRangeFill(P.els.volume, (P.muted ? 0 : P.volume) * 100);
    document.body.classList.toggle('is-muted', !!(P.muted || P.volume === 0));
  }

  /* ----------------------------- UI 同步 ----------------------------- */

  P.syncPlayButton = function () {
    var playing = !P.audio.paused && P.audio.src;
    document.body.classList.toggle('is-playing', !!playing);
    if (P.els.play) P.els.play.setAttribute('aria-label', playing ? '暂停' : '播放');
  };

  P.syncModeUI = function () {
    if (P.els.shuffle) {
      P.els.shuffle.classList.toggle('is-on', P.shuffle);
      P.els.shuffle.setAttribute('aria-pressed', String(P.shuffle));
      P.els.shuffle.setAttribute('aria-label', P.shuffle ? '随机播放：开' : '随机播放：关');
      P.els.shuffle.title = P.shuffle ? '随机播放：开' : '随机播放：关';
    }
    if (P.els.repeat) {
      P.els.repeat.classList.toggle('repeat-one', P.repeat === 'one');
      P.els.repeat.classList.toggle('is-on', P.repeat !== 'off');
      P.els.repeat.setAttribute('aria-pressed', String(P.repeat !== 'off'));
      var labels = { all: '列表循环', one: '单曲循环', off: '顺序播放' };
      P.els.repeat.setAttribute('aria-label', '播放模式：' + labels[P.repeat]);
      P.els.repeat.title = labels[P.repeat];
    }
  };

  P.syncUI = function () {
    if (!P.ready) return;
    var song = P.current();

    if (P.els.title) P.els.title.textContent = song ? song.title : '还没有播放歌曲';
    if (P.els.artist) {
      P.els.artist.textContent = song
        ? [song.artist || '未知艺术家', song.album].filter(Boolean).join(' · ')
        : '从音乐库中选择一首开始';
    }

    if (P.els.coverImg) {
      if (song) {
        P.els.coverImg.src = U.coverFor(song);
        P.els.cover.classList.add('has-img');
      } else {
        P.els.coverImg.removeAttribute('src');
        P.els.cover.classList.remove('has-img');
      }
    }

    if (P.els.fav) {
      var isFav = song ? L.isFavorite(song.id) : false;
      P.els.fav.classList.toggle('is-fav', isFav);
      P.els.fav.setAttribute('aria-pressed', String(isFav));
      P.els.fav.disabled = !song;
    }

    if (P.els.dur) {
      var dur = P.audio.duration;
      P.els.dur.textContent = isFinite(dur) && dur > 0 ? U.fmtTime(dur) : song && song.duration ? U.fmtTime(song.duration) : '0:00';
    }

    updateVolumeUI();
    updateProgress();
    P.syncModeUI();
    P.syncPlayButton();

    if (P.els.queueCount) {
      P.els.queueCount.textContent = String(P.queue.length);
      P.els.queueCount.hidden = !P.queue.length;
    }

    document.title = song ? song.title + ' · ' + (song.artist || 'My Music') : (L.siteName() + ' · 个人音乐库');

    if ('mediaSession' in navigator) {
      try { navigator.mediaSession.playbackState = P.audio.paused ? 'paused' : 'playing'; } catch (e) { /* noop */ }
    }
  };

  P.renderQueue = function () {
    if (!P.ready || !P.els.queueList) return;
    var song = P.current();
    if (P.els.queueSummary) {
      P.els.queueSummary.textContent = P.queue.length ? P.queue.length + ' 首歌曲' : '队列为空';
    }
    if (P.els.queueCount) {
      P.els.queueCount.textContent = String(P.queue.length);
      P.els.queueCount.hidden = !P.queue.length;
    }

    if (P.els.queueNow) {
      if (song) {
        P.els.queueNow.classList.add('has-track');
        P.els.queueNow.innerHTML =
          '<div class="queue-now-label">正在播放</div>' +
          '<div class="queue-now-card">' +
          '<img src="' + U.esc(U.coverFor(song)) + '" alt="">' +
          '<div style="min-width:0">' +
          '<div class="q-title">' + U.esc(song.title) + '</div>' +
          '<div class="q-artist">' + U.esc(song.artist || '未知艺术家') + '</div>' +
          '</div></div>';
      } else {
        P.els.queueNow.classList.remove('has-track');
        P.els.queueNow.innerHTML = '';
      }
    }

    if (!P.queue.length) {
      P.els.queueList.innerHTML = '<div class="queue-empty">队列为空。<br>播放任意歌曲后，这里会显示播放顺序。</div>';
      return;
    }

    var upcoming = P.queue.length > 1
      ? '<div class="queue-subhead"><span>播放队列</span><span>' + P.queue.length + '</span></div>'
      : '';

    P.els.queueList.innerHTML = upcoming + P.queue.map(function (item, i) {
      var isCurrent = i === P.index;
      return (
        '<div class="q-row' + (isCurrent ? ' is-current' : '') + '" data-q-index="' + i + '" role="button" tabindex="0">' +
        '<span class="q-index">' + (isCurrent ? '▶' : i + 1) + '</span>' +
        '<div class="q-body"><div class="q-title">' + U.esc(item.title) + '</div>' +
        '<div class="q-artist">' + U.esc(item.artist || '未知艺术家') + '</div></div>' +
        '<button class="q-remove" data-q-remove="' + i + '" aria-label="从队列移除">' + U.icon('close') + '</button>' +
        '</div>'
      );
    }).join('');
  };

  P.toggleQueue = function () {
    if (!P.els.queuePanel) return;
    if (P.els.queuePanel.classList.contains('is-open')) P.closeQueue();
    else P.openQueue();
  };

  P.openQueue = function () {
    if (!P.els.queuePanel) return;
    P.renderQueue();
    P.els.queuePanel.classList.add('is-open');
    P.els.queuePanel.setAttribute('aria-hidden', 'false');
    if (P.els.queueBtn) P.els.queueBtn.setAttribute('aria-expanded', 'true');
    P.updateQueueBackdrop();
  };

  P.closeQueue = function () {
    if (!P.els.queuePanel) return;
    P.els.queuePanel.classList.remove('is-open');
    P.els.queuePanel.setAttribute('aria-hidden', 'true');
    if (P.els.queueBtn) P.els.queueBtn.setAttribute('aria-expanded', 'false');
    if (P.els.queueBackdrop) P.els.queueBackdrop.hidden = true;
  };

  P.updateQueueBackdrop = function () {
    if (!P.els.queueBackdrop) return;
    var isOpen = P.els.queuePanel && P.els.queuePanel.classList.contains('is-open');
    P.els.queueBackdrop.hidden = !(isOpen && window.innerWidth <= 900);
  };

  /* ----------------------------- 记忆播放位置 ----------------------------- */

  P.saveLastPosition = function () {
    var song = P.current();
    if (!song) return;
    L.saveLastPlay(song.id, P.audio.currentTime || 0);
  };

  P.restoreLast = function () {
    var last = L.lastPlay();
    if (!last) return;
    var song = P.getSong(last.id);
    if (!song) return;
    P.queue = [song];
    P.index = 0;
    P.pendingSeek = last.position || 0;
    P.audio.src = song.src;
    P.audio.load();
    P.syncUI();
    P.renderQueue();
    if (typeof P.onUpdate === 'function') P.onUpdate();
  };

  MM.Player = P;
})(window.MM);
