/* ==========================================================================
   My Music · 音频元数据读取（原生 JS，无需第三方库）
   支持：MP3(ID3v2/ID3v1)、FLAC、OGG(Vorbis/Opus)、M4A(MP4 atoms)、WAV(INFO)
   读取失败时不影响上传，用户可手动填写。
   ========================================================================== */
(function (MM) {
  'use strict';

  var U = MM.util;

  var AUDIO_EXTS = ['mp3', 'wav', 'flac', 'ogg', 'm4a'];
  var IMAGE_EXTS = ['jpg', 'jpeg', 'png', 'webp'];

  var decoders = {};
  function decoder(label) {
    if (!decoders[label]) {
      try {
        decoders[label] = new TextDecoder(label);
      } catch (e) {
        decoders[label] = null;
      }
    }
    return decoders[label];
  }

  function decode(bytes, label) {
    if (!bytes || !bytes.length) return '';
    var dec = decoder(label);
    if (!dec) {
      var out = '';
      for (var i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
      return out;
    }
    try {
      return dec.decode(bytes);
    } catch (e) {
      return '';
    }
  }

  function clean(str) {
    return String(str || '')
      .replace(/\u0000/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function u32be(b, o) {
    return (((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0);
  }

  function u32le(b, o) {
    return ((b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0);
  }

  function u64be(b, o) {
    return u32be(b, o) * 4294967296 + u32be(b, o + 4);
  }

  function u24be(b, o) {
    return (b[o] << 16) | (b[o + 1] << 8) | b[o + 2];
  }

  function syncsafe(b, o) {
    return ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f);
  }

  function fourcc(b, o) {
    return String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  }

  function indexOfSeq(buf, seq) {
    var limit = buf.length - seq.length;
    outer:
    for (var i = 0; i <= limit; i++) {
      for (var j = 0; j < seq.length; j++) {
        if (buf[i + j] !== seq[j]) continue outer;
      }
      return i;
    }
    return -1;
  }

  function slice(file, start, end) {
    start = Math.max(0, start | 0);
    end = Math.min(file.size, end | 0);
    if (end <= start) return Promise.resolve(new Uint8Array(0));
    return file.slice(start, end).arrayBuffer().then(function (buf) {
      return new Uint8Array(buf);
    });
  }

  function trimIndex(bytes, from) {
    var end = bytes.length;
    while (end > from && (bytes[end - 1] === 0 || bytes[end - 1] === 32)) end--;
    return end;
  }

  /* ----------------------------- ID3v2 / MP3 ----------------------------- */

  function decodeId3Text(payload) {
    if (!payload || !payload.length) return '';
    var enc = payload[0];
    var body = payload.subarray(1);
    if (enc === 0) return clean(decode(body, 'iso-8859-1'));
    if (enc === 3) return clean(decode(body, 'utf-8'));
    if (enc === 1) {
      if (body.length >= 2 && body[0] === 0xff && body[1] === 0xfe) {
        return clean(decode(body.subarray(2), 'utf-16le'));
      }
      if (body.length >= 2 && body[0] === 0xfe && body[1] === 0xff) {
        return clean(decode(body.subarray(2), 'utf-16be'));
      }
      return clean(decode(body, 'utf-16le'));
    }
    if (enc === 2) return clean(decode(body, 'utf-16be'));
    return clean(decode(body, 'utf-8'));
  }

  function parseApic(payload) {
    if (!payload || payload.length < 4) return null;
    var enc = payload[0];
    var pos = 1;
    var mimeEnd = pos;
    while (mimeEnd < payload.length && payload[mimeEnd] !== 0) mimeEnd++;
    var mime = clean(decode(payload.subarray(pos, mimeEnd), 'iso-8859-1')).toLowerCase() || 'image/jpeg';
    pos = mimeEnd + 1;
    pos += 1; // picture type
    if (enc === 1 || enc === 2) {
      // UTF-16 描述以 00 00 结束
      while (pos + 1 < payload.length && !(payload[pos] === 0 && payload[pos + 1] === 0)) pos += 2;
      pos += 2;
    } else {
      while (pos < payload.length && payload[pos] !== 0) pos++;
      pos += 1;
    }
    if (pos >= payload.length) return null;
    var data = payload.subarray(pos);
    if (!data.length) return null;
    if (mime.indexOf('/') === -1) mime = 'image/jpeg';
    if (mime === 'image/jpg') mime = 'image/jpeg';
    return { mime: mime, bytes: data };
  }

  function parseId3v2(bytes) {
    var out = {};
    if (bytes.length < 10) return out;
    if (!(bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33)) return out;
    var major = bytes[3];
    var flags = bytes[5];
    var limit = Math.min(bytes.length, 10 + syncsafe(bytes, 6));
    var pos = 10;
    if (flags & 0x40) {
      var extSize = major >= 4 ? syncsafe(bytes, pos) : u32be(bytes, pos);
      pos += (major >= 4 ? extSize : extSize + 4);
    }
    var guard = 0;
    while (pos + 10 <= limit && guard++ < 512) {
      var id = fourcc(bytes, pos);
      if (!/^[A-Z0-9]{4}$/.test(id)) break;
      var size = major >= 4 ? syncsafe(bytes, pos + 4) : u32be(bytes, pos + 4);
      if (size <= 0 || pos + 10 + size > limit) break;
      var payload = bytes.subarray(pos + 10, pos + 10 + size);
      if (id === 'TIT2') out.title = decodeId3Text(payload);
      else if (id === 'TPE1') out.artist = decodeId3Text(payload);
      else if (id === 'TALB') out.album = decodeId3Text(payload);
      else if (id === 'TCON') out.genre = cleanGenre(decodeId3Text(payload));
      else if (id === 'APIC') out.picture = out.picture || parseApic(payload);
      pos += 10 + size;
    }
    return out;
  }

  function parseId3v1(tail) {
    if (tail.length < 128) return {};
    var start = tail.length - 128;
    if (!(tail[start] === 0x54 && tail[start + 1] === 0x41 && tail[start + 2] === 0x47)) return {};
    function field(offset, length) {
      var end = offset + length;
      for (var i = offset; i < end; i++) {
        if (tail[i] === 0) { end = i; break; }
      }
      return clean(decode(tail.subarray(offset, end), 'iso-8859-1'));
    }
    return {
      title: field(start + 3, 30),
      artist: field(start + 33, 30),
      album: field(start + 63, 30)
    };
  }

  function cleanGenre(raw) {
    var value = clean(raw);
    if (!value) return '';
    // 形如 "(17)Rock" 或 "(17)"
    var m = /^\((\d+)\)(.*)$/.exec(value);
    if (m) return clean(m[2]);
    if (/^\d+$/.test(value)) return '';
    return value;
  }

  function parseMp3(file) {
    return slice(file, 0, Math.min(file.size, 4 * 1024 * 1024)).then(function (head) {
      var tags = {};
      try {
        tags = parseId3v2(head);
      } catch (e) { /* noop */ }
      if (tags.title && tags.artist) return tags;
      return slice(file, Math.max(0, file.size - 128), file.size).then(function (tail) {
        var v1 = {};
        try { v1 = parseId3v1(tail); } catch (e) { /* noop */ }
        return {
          title: tags.title || v1.title || '',
          artist: tags.artist || v1.artist || '',
          album: tags.album || v1.album || '',
          genre: tags.genre || v1.genre || '',
          picture: tags.picture || v1.picture || null
        };
      });
    });
  }

  /* ----------------------------- Vorbis Comment ----------------------------- */

  function parseVorbisComment(bytes, start, end) {
    var out = {};
    var pos = start;
    var limit = typeof end === 'number' ? Math.min(end, bytes.length) : bytes.length;
    if (pos + 4 > limit) return out;
    var vendorLen = u32le(bytes, pos);
    pos += 4;
    if (vendorLen > 65536 || pos + vendorLen + 4 > limit) return out;
    pos += vendorLen;
    var count = u32le(bytes, pos);
    pos += 4;
    if (count > 512) count = 512;
    for (var i = 0; i < count; i++) {
      if (pos + 4 > limit) break;
      var len = u32le(bytes, pos);
      pos += 4;
      if (len > 262144 || pos + len > limit) break;
      var entry = decode(bytes.subarray(pos, pos + len), 'utf-8');
      pos += len;
      var eq = entry.indexOf('=');
      if (eq === -1) continue;
      var key = entry.slice(0, eq).toUpperCase();
      var value = clean(entry.slice(eq + 1));
      if (!value) continue;
      if (key === 'TITLE' && !out.title) out.title = value;
      else if ((key === 'ARTIST' || key === 'PERFORMER') && !out.artist) out.artist = value;
      else if (key === 'ALBUM' && !out.album) out.album = value;
      else if (key === 'GENRE' && !out.genre) out.genre = value;
    }
    return out;
  }

  function parseFlacPicture(bytes, start, end) {
    var pos = start;
    var limit = Math.min(end, bytes.length);
    if (pos + 8 > limit) return null;
    var mimeLen = u32be(bytes, pos);
    pos += 4;
    if (pos + mimeLen + 4 > limit) return null;
    var mime = clean(decode(bytes.subarray(pos, pos + mimeLen), 'iso-8859-1')).toLowerCase() || 'image/jpeg';
    pos += mimeLen;
    var descLen = u32be(bytes, pos);
    pos += 4 + descLen;
    if (pos + 20 > limit) return null;
    pos += 16; // width height depth colors
    var dataLen = u32be(bytes, pos);
    pos += 4;
    if (dataLen <= 0 || pos + dataLen > limit) return null;
    if (mime === 'image/jpg') mime = 'image/jpeg';
    if (mime.indexOf('/') === -1) mime = 'image/jpeg';
    return { mime: mime, bytes: bytes.subarray(pos, pos + dataLen) };
  }

  function parseFlac(file) {
    return slice(file, 0, 4).then(function (magic) {
      if (fourcc(magic, 0) !== 'fLaC') return {};
      var out = {};
      var pos = 4;
      var guard = 0;

      function next() {
        if (guard++ > 128 || pos + 4 > file.size) return Promise.resolve(out);
        return slice(file, pos, pos + 4).then(function (header) {
          var isLast = !!(header[0] & 0x80);
          var type = header[0] & 0x7f;
          var length = u24be(header, 1);
          var bodyStart = pos + 4;
          pos = bodyStart + length;
          if ((type === 4 || type === 6) && length > 0 && length < 16 * 1024 * 1024) {
            return slice(file, bodyStart, bodyStart + length).then(function (body) {
              if (type === 4) {
                var tags = parseVorbisComment(body, 0, body.length);
                out.title = out.title || tags.title;
                out.artist = out.artist || tags.artist;
                out.album = out.album || tags.album;
                out.genre = out.genre || tags.genre;
              } else {
                out.picture = out.picture || parseFlacPicture(body, 0, body.length);
              }
              return isLast ? out : next();
            });
          }
          return isLast ? out : next();
        });
      }

      return next();
    });
  }

  /* ----------------------------- OGG ----------------------------- */

  function parseOgg(file) {
    var size = Math.min(file.size, 1024 * 1024);
    return slice(file, 0, size).then(function (bytes) {
      var idx = indexOfSeq(bytes, [0x03, 0x76, 0x6f, 0x72, 0x62, 0x69, 0x73]); // \x03vorbis
      if (idx !== -1) {
        try { return parseVorbisComment(bytes, idx + 7); } catch (e) { return {}; }
      }
      var opus = indexOfSeq(bytes, [0x4f, 0x70, 0x75, 0x73, 0x54, 0x61, 0x67, 0x73]); // OpusTags
      if (opus !== -1) {
        try { return parseVorbisComment(bytes, opus + 8); } catch (e) { return {}; }
      }
      return {};
    });
  }

  /* ----------------------------- M4A / MP4 ----------------------------- */

  var MP4_TAGS = {
    '©nam': 'title',
    '©ART': 'artist',
    'aART': 'albumartist',
    '©alb': 'album',
    '©gen': 'genre',
    'gnre': 'genre'
  };

  function parseM4A(file) {
    var out = {};
    var visited = 0;

    function readTag(cs, ce) {
      var pos = cs;
      var guard = 0;
      function step() {
        if (pos + 8 > ce || guard++ > 16) return Promise.resolve(null);
        return slice(file, pos, pos + 8).then(function (head) {
          var size = u32be(head, 0);
          var type = fourcc(head, 4);
          if (size < 8) return null;
          if (type === 'data') {
            return slice(file, pos + 8, pos + 16).then(function (meta) {
              var flag = u32be(meta, 0) & 0xffffff;
              return slice(file, pos + 16, pos + size).then(function (payload) {
                return { flag: flag, payload: payload };
              });
            });
          }
          pos += size;
          return step();
        });
      }
      return step();
    }

    function walk(start, end, depth) {
      if (depth > 9 || visited++ > 4096) return Promise.resolve();
      var pos = start;
      function step() {
        if (pos + 8 > end) return Promise.resolve();
        return slice(file, pos, pos + 8).then(function (head) {
          var size = u32be(head, 0);
          var type = fourcc(head, 4);
          var headerLen = 8;
          var extra = null;
          if (size === 1) {
            headerLen = 16;
            extra = slice(file, pos + 8, pos + 16);
          } else if (size === 0) {
            size = end - pos;
          }
          var proceed = extra
            ? extra.then(function (ext) { size = u64be(ext, 0); })
            : Promise.resolve();

          return proceed.then(function () {
            if (!size || size < headerLen) return;
            var cs = pos + headerLen;
            var ce = Math.min(pos + size, end, file.size);
            var action = Promise.resolve();
            if (type === 'moov' || type === 'trak' || type === 'mdia' || type === 'minf' ||
              type === 'stbl' || type === 'udta' || type === 'ilst') {
              action = walk(cs, ce, depth + 1);
            } else if (type === 'meta') {
              action = walk(cs + 4, ce, depth + 1);
            } else if (MP4_TAGS[type] || type === 'covr') {
              action = readTag(cs, ce).then(function (data) {
                if (!data) return;
                if (type === 'covr') {
                  var mime = data.flag === 14 ? 'image/png' : data.flag === 13 ? 'image/jpeg' : 'image/jpeg';
                  out.picture = out.picture || { mime: mime, bytes: data.payload };
                } else {
                  var key = MP4_TAGS[type];
                  if (key === 'genre' && type === 'gnre' && data.payload.length === 2) {
                    out.genre = out.genre || '';
                  } else {
                    var text = clean(decode(data.payload, 'utf-8'));
                    if (key === 'albumartist') {
                      if (!out.artist) out.artist = text;
                    } else if (!out[key]) {
                      out[key] = text;
                    }
                  }
                }
              });
            }
            return action.then(function () {
              pos += size;
              return step();
            });
          });
        });
      }
      return step();
    }

    return walk(0, file.size, 0).then(function () {
      return out;
    });
  }

  /* ----------------------------- WAV ----------------------------- */

  function parseWav(file) {
    return slice(file, 0, Math.min(file.size, 512 * 1024)).then(function (bytes) {
      if (bytes.length < 12) return {};
      if (fourcc(bytes, 0) !== 'RIFF' || fourcc(bytes, 8) !== 'WAVE') return {};
      var out = {};
      var pos = 12;
      var guard = 0;
      while (pos + 8 <= bytes.length && guard++ < 64) {
        var type = fourcc(bytes, pos);
        var size = u32le(bytes, pos + 4);
        var start = pos + 8;
        if (size < 0 || start + size > bytes.length) break;
        if (type === 'LIST' && fourcc(bytes, start) === 'INFO') {
          var p = start + 4;
          var g2 = 0;
          while (p + 8 <= start + size && g2++ < 32) {
            var id = fourcc(bytes, p);
            var len = u32le(bytes, p + 4);
            var vstart = p + 8;
            if (len < 0 || vstart + len > start + size) break;
            var value = clean(decode(bytes.subarray(vstart, vstart + len), 'utf-8'));
            if (id === 'INAM') out.title = value;
            else if (id === 'IART') out.artist = value;
            else if (id === 'IPRD') out.album = value;
            else if (id === 'IGNR') out.genre = value;
            p = vstart + len + (len % 2);
          }
        }
        pos = start + size + (size % 2);
      }
      return out;
    });
  }

  /* ----------------------------- 时长 ----------------------------- */

  function probeDuration(file) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file);
      var audio = document.createElement('audio');
      var finished = false;
      var timer = setTimeout(function () { finish(0); }, 15000);

      function cleanup() {
        clearTimeout(timer);
        audio.removeAttribute('src');
        try { audio.load(); } catch (e) { /* noop */ }
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      }

      function finish(value) {
        if (finished) return;
        finished = true;
        cleanup();
        resolve(Math.max(0, Math.round(value || 0)));
      }

      audio.preload = 'metadata';
      audio.addEventListener('loadedmetadata', function () {
        finish(isFinite(audio.duration) ? audio.duration : 0);
      });
      audio.addEventListener('error', function () { finish(0); });
      audio.src = url;
    });
  }

  /* ----------------------------- 对外接口 ----------------------------- */

  var M = {};

  M.audioExts = AUDIO_EXTS;
  M.imageExts = IMAGE_EXTS;

  M.isAudio = function (file) {
    var ext = U.extOf(file && file.name);
    if (AUDIO_EXTS.indexOf(ext) !== -1) return true;
    return !!(file && file.type && file.type.indexOf('audio/') === 0);
  };

  M.isImage = function (file) {
    var ext = U.extOf(file && file.name);
    if (IMAGE_EXTS.indexOf(ext) !== -1) return true;
    return !!(file && file.type && /^image\/(jpeg|png|webp)$/.test(file.type));
  };

  M.cleanFileName = function (name) {
    return clean(
      String(name || '')
        .replace(/\.[a-z0-9]+$/i, '')
        .replace(/[-_]+/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .replace(/^\s*\d{1,3}[\s.\-]+/, '')
    );
  };

  M.duration = probeDuration;

  M.read = function (file) {
    if (!file) return Promise.resolve(null);
    var ext = U.extOf(file.name);
    var tagPromise;
    if (ext === 'mp3') tagPromise = parseMp3(file);
    else if (ext === 'flac') tagPromise = parseFlac(file);
    else if (ext === 'ogg') tagPromise = parseOgg(file);
    else if (ext === 'm4a' || ext === 'mp4') tagPromise = parseM4A(file);
    else if (ext === 'wav') tagPromise = parseWav(file);
    else tagPromise = Promise.resolve({});

    var durationPromise = probeDuration(file).catch(function () { return 0; });

    return Promise.all([
      tagPromise.catch(function (err) {
        console.warn('[MyMusic] 标签解析失败：', err);
        return {};
      }),
      durationPromise
    ]).then(function (results) {
      var tags = results[0] || {};
      return {
        title: clean(tags.title) || M.cleanFileName(file.name),
        artist: clean(tags.artist),
        album: clean(tags.album),
        genre: clean(tags.genre),
        picture: tags.picture || null,
        duration: results[1] || 0
      };
    });
  };

  /** 把内嵌封面转换成可直接上传的 Blob */
  M.pictureToBlob = function (picture, baseName) {
    if (!picture || !picture.bytes || !picture.bytes.length) return null;
    var mime = picture.mime || 'image/jpeg';
    var ext = mime.indexOf('png') !== -1 ? 'png' : mime.indexOf('webp') !== -1 ? 'webp' : 'jpg';
    if (mime.indexOf('png') !== -1) mime = 'image/png';
    else if (mime.indexOf('webp') !== -1) mime = 'image/webp';
    else mime = 'image/jpeg';
    var blob = new Blob([picture.bytes], { type: mime });
    return {
      blob: blob,
      mime: mime,
      ext: ext,
      name: (baseName || 'cover') + '.' + ext
    };
  };

  MM.Metadata = M;
})(window.MM);
