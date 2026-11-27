/* ==========================================================================
   My Music · GitHub REST API 客户端
   - Contents API 读写仓库文件
   - 使用文件 sha 做乐观锁，冲突时重新读取并合并，避免并发覆盖
   - 处理限流、网络错误与权限问题
   说明：base64 仅作为 GitHub API 的传输编码，仓库中保存的仍是二进制音频文件。
   ========================================================================== */
(function (MM) {
  'use strict';

  var U = MM.util;
  var API = 'https://api.github.com';

  function encodePath(path) {
    return String(path)
      .split('/')
      .map(function (seg) { return encodeURIComponent(seg); })
      .join('/');
  }

  function repoPath(cfg) {
    return '/repos/' + encodeURIComponent(cfg.owner) + '/' + encodeURIComponent(cfg.repo);
  }

  function authHeaders(cfg) {
    return {
      Authorization: 'Bearer ' + cfg.token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
  }

  function headerMap(res) {
    var map = {};
    res.headers.forEach(function (value, key) {
      map[key.toLowerCase()] = value;
    });
    return map;
  }

  function makeError(status, data, headers) {
    var err = new Error('GitHub 请求失败');
    err.status = status;
    err.data = data || null;
    headers = headers || {};
    err.rate = {
      limit: headers['x-ratelimit-limit'],
      remaining: headers['x-ratelimit-remaining'],
      reset: headers['x-ratelimit-reset']
    };

    var detail = (data && data.message) || '';
    var resetAt = err.rate.reset ? new Date(Number(err.rate.reset) * 1000) : null;

    if (status === 401) {
      err.message = 'Token 无效或已过期，请重新填写 GitHub Token。';
    } else if ((status === 403 || status === 429) && String(err.rate.remaining) === '0') {
      err.message =
        'GitHub API 调用次数已用尽（限流）' +
        (resetAt ? '，请在 ' + resetAt.toLocaleTimeString() + ' 后重试。' : '，请稍后重试。');
    } else if (status === 403) {
      err.message = 'GitHub 拒绝了本次操作：' + (detail || '权限不足') + '。请确认 Token 拥有该仓库的 Contents 读写权限。';
    } else if (status === 404) {
      err.message = '仓库、分支或文件不存在，或 Token 没有访问权限：' + (detail || 'Not Found');
    } else if (status === 409) {
      err.message = '文件冲突（可能有人同时修改），正在重新合并…';
    } else if (status === 413) {
      err.message = '文件太大，GitHub 拒绝接收（单个文件上限 100MB）。';
    } else if (status === 422) {
      err.message = 'GitHub 拒绝了请求：' + (detail || '参数无效') + (err.rate.remaining !== undefined ? '（剩余额度 ' + err.rate.remaining + '）' : '');
    } else if (status >= 500) {
      err.message = 'GitHub 服务暂时不可用（HTTP ' + status + '），请稍后重试。';
    } else {
      err.message = 'GitHub 请求失败（HTTP ' + status + '）：' + detail;
    }
    return err;
  }

  /* ----------------------------- 基础请求 ----------------------------- */

  function request(cfg, path, options) {
    options = options || {};
    var url = API + path;
    return fetch(url, {
      method: options.method || 'GET',
      headers: Object.assign(authHeaders(cfg), options.headers || {}),
      body: options.body,
      cache: 'no-store'
    }).then(function (res) {
      var headers = headerMap(res);
      return res.text().then(function (text) {
        var data = null;
        if (text) {
          try { data = JSON.parse(text); } catch (e) { data = { message: text.slice(0, 200) }; }
        }
        if (!res.ok) throw makeError(res.status, data, headers);
        return { data: data, headers: headers, status: res.status };
      });
    }).catch(function (err) {
      if (err && (err.status || err.name === 'AbortError')) throw err;
      throw new Error('网络错误：无法连接 api.github.com，请检查网络、代理或防火墙设置。');
    });
  }

  /* ----------------------------- Base64 ----------------------------- */

  function arrayBufferToBase64(buffer) {
    var bytes = new Uint8Array(buffer);
    var binary = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function textToBase64(text) {
    if (typeof TextEncoder !== 'undefined') {
      return arrayBufferToBase64(new TextEncoder().encode(text).buffer);
    }
    return btoa(unescape(encodeURIComponent(text)));
  }

  /** Blob → base64（借助 FileReader，浏览器内部实现，内存占用更友好） */
  function blobToBase64(blob, onProgress) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onprogress = function (e) {
        if (e.lengthComputable && onProgress) {
          onProgress(Math.min(0.999, e.loaded / e.total));
        }
      };
      reader.onload = function () {
        var result = String(reader.result || '');
        var comma = result.indexOf(',');
        resolve(comma === -1 ? result : result.slice(comma + 1));
      };
      reader.onerror = function () {
        reject(new Error('读取本地文件失败，请重试。'));
      };
      reader.readAsDataURL(blob);
    });
  }

  function base64ToText(base64) {
    var clean = String(base64 || '').replace(/\s+/g, '');
    var binary = atob(clean);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(bytes);
    return decodeURIComponent(escape(binary));
  }

  /* ----------------------------- Contents API ----------------------------- */

  function getContents(cfg, path) {
    var url = repoPath(cfg) + '/contents/' + encodePath(path) + '?ref=' + encodeURIComponent(cfg.branch || 'main');
    return request(cfg, url).then(function (res) {
      var data = res.data;
      if (!data || Array.isArray(data) || data.type !== 'file') {
        throw new Error('路径 ' + path + ' 不是文件，请检查仓库结构。');
      }
      return {
        sha: data.sha,
        size: data.size,
        path: data.path,
        text: data.content ? base64ToText(data.content) : '',
        headers: res.headers
      };
    }).catch(function (err) {
      if (err.status === 404) return null;
      throw err;
    });
  }

  /**
   * 上传 / 更新单个文件
   * @param {object} cfg
   * @param {string} path 仓库内路径，如 music/xxx.mp3
   * @param {{blob?:Blob, base64?:string, message:string, sha?:string,
   *          onEncodeProgress?:Function, onUploadProgress?:Function}} options
   */
  function putFile(cfg, path, options) {
    options = options || {};
    var base64Promise = options.base64
      ? Promise.resolve(options.base64)
      : blobToBase64(options.blob, options.onEncodeProgress);

    return base64Promise.then(function (base64) {
      var payload = {
        message: options.message || ('upload ' + path),
        content: base64,
        branch: cfg.branch || 'main'
      };
      if (options.sha) payload.sha = options.sha;

      return new Promise(function (resolve, reject) {
        var xhr = new XMLHttpRequest();
        xhr.open('PUT', API + repoPath(cfg) + '/contents/' + encodePath(path), true);
        xhr.setRequestHeader('Authorization', 'Bearer ' + cfg.token);
        xhr.setRequestHeader('Accept', 'application/vnd.github+json');
        xhr.setRequestHeader('Content-Type', 'application/json');
        xhr.setRequestHeader('X-GitHub-Api-Version', '2022-11-28');
        xhr.timeout = 10 * 60 * 1000;

        xhr.upload.onprogress = function (e) {
          if (e.lengthComputable && options.onUploadProgress) {
            options.onUploadProgress(e.loaded / e.total);
          }
        };

        xhr.onload = function () {
          var headers = {};
          xhr.getAllResponseHeaders().trim().split(/[\r\n]+/).forEach(function (line) {
            var parts = line.split(': ');
            var key = parts.shift();
            if (key) headers[key.toLowerCase()] = parts.join(': ');
          });
          var data = null;
          try { data = JSON.parse(xhr.responseText || 'null'); } catch (e) { data = null; }
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(data);
          } else {
            reject(makeError(xhr.status, data, headers));
          }
        };

        xhr.onerror = function () {
          reject(new Error('网络错误：无法连接 api.github.com，请检查网络或代理设置。'));
        };
        xhr.ontimeout = function () {
          reject(new Error('上传超时，请检查网络后重试（大文件建议压缩到 25MB 以内）。'));
        };
        xhr.onabort = function () {
          reject(new Error('上传已取消'));
        };

        xhr.send(JSON.stringify(payload));
      });
    });
  }

  /* ----------------------------- 仓库信息 ----------------------------- */

  function verify(cfg) {
    if (!cfg.owner || !cfg.repo || !cfg.token) {
      return Promise.reject(new Error('请先填写仓库所有者和仓库名称，以及 GitHub Token。'));
    }
    return request(cfg, repoPath(cfg)).then(function (res) {
      var info = res.data || {};
      var branch = cfg.branch || info.default_branch || 'main';
      var branchCfg = Object.assign({}, cfg, { branch: branch });

      return getContents(branchCfg, 'data/songs.json')
        .catch(function () { return null; })
        .then(function (file) {
          var count = 0;
          var valid = false;
          if (file && file.text) {
            try {
              var parsed = JSON.parse(file.text);
              var songs = Array.isArray(parsed) ? parsed : parsed && parsed.songs;
              if (Array.isArray(songs)) {
                count = songs.length;
                valid = true;
              }
            } catch (e) { /* 忽略损坏的统计 */ }
          }
          return {
            owner: info.owner && info.owner.login,
            repo: info.name,
            private: !!info.private,
            sizeKB: info.size || 0,
            defaultBranch: info.default_branch || 'main',
            branch: branch,
            branchMismatch: !!(info.default_branch && info.default_branch !== branch),
            permissions: info.permissions || {},
            songsFileExists: !!file,
            songsValid: valid,
            songsCount: count,
            rate: {
              limit: res.headers['x-ratelimit-limit'],
              remaining: res.headers['x-ratelimit-remaining'],
              reset: res.headers['x-ratelimit-reset']
            }
          };
        });
    });
  }

  /* ----------------------------- 歌曲数据 ----------------------------- */

  function parseSongsText(text) {
    var parsed = JSON.parse(text);
    if (Array.isArray(parsed)) {
      return { songs: parsed, wrapper: { version: 1 } };
    }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.songs)) {
      throw new Error('data/songs.json 格式不正确：应为歌曲数组或包含 songs 数组的对象。');
    }
    return { songs: parsed.songs, wrapper: parsed };
  }

  /**
   * 把新歌合并进 data/songs.json
   * 使用 sha 乐观锁；冲突时重新读取最新文件再合并，避免覆盖别人刚提交的数据。
   */
  function appendSongs(cfg, newSongs, options) {
    options = options || {};
    var maxTries = options.maxTries || 4;
    var added = newSongs.slice();
    var message = options.message || ('chore(data): 新增 ' + newSongs.length + ' 首歌曲');

    function attempt(tryIndex) {
      return getContents(cfg, 'data/songs.json').then(function (file) {
        var base = { songs: [], wrapper: { version: 1 } };
        if (file && file.text.trim()) {
          base = parseSongsText(file.text);
        }

        var seen = {};
        base.songs.forEach(function (song) {
          if (song && song.id) seen[song.id] = true;
        });

        var merged = base.songs.slice();
        var newlyAdded = [];
        added.forEach(function (song) {
          if (song && song.id && !seen[song.id]) {
            seen[song.id] = true;
            merged.push(song);
            newlyAdded.push(song);
          }
        });

        var payload = Object.assign({}, base.wrapper, {
          version: base.wrapper.version || 1,
          updatedAt: new Date().toISOString(),
          songs: merged
        });

        var text = JSON.stringify(payload, null, 2) + '\n';

        return putFile(cfg, 'data/songs.json', {
          base64: textToBase64(text),
          sha: file ? file.sha : undefined,
          message: message + (tryIndex > 0 ? '（合并重试）' : '')
        }).then(function () {
          return { songs: merged, added: newlyAdded };
        });
      }).catch(function (err) {
        var retryable = err.status === 409 || err.status === 422 || err.status === 500 || err.status === 502 || err.status === 503;
        if (retryable && tryIndex + 1 < maxTries) {
          return U.sleep(500 * Math.pow(2, tryIndex)).then(function () {
            return attempt(tryIndex + 1);
          });
        }
        throw err;
      });
    }

    return attempt(0);
  }

  MM.GitHub = {
    API: API,
    verify: verify,
    getContents: getContents,
    putFile: putFile,
    appendSongs: appendSongs,
    parseSongsText: parseSongsText,
    textToBase64: textToBase64,
    blobToBase64: blobToBase64,
    base64ToText: base64ToText
  };
})(window.MM);
