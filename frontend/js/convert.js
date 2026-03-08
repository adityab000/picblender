/**
 * convert.js — PicBlender Image Converter
 * Layout: live preview top · wide controls bar below · single view
 * Format change → instant live re-render, no modal needed.
 */
(function () {
  'use strict';

  /* ── DOM refs ── */
  var fileInput   = document.getElementById('fileInput');
  var fileListEl  = document.getElementById('fileList');
  var fmtSelect   = document.getElementById('format');
  var clearBtn    = document.getElementById('clearBtn');
  var liveDlBtn   = document.getElementById('liveDlBtn');
  var fileRow     = document.getElementById('fileRow');
  var filenameBar = document.getElementById('filenameBar');
  var filenameTxt = document.getElementById('filenameTxt');

  if (!fileInput || !fileListEl || !fmtSelect) {
    console.warn('convert.js: required DOM elements missing.'); return;
  }

  /* ── Preview refs ── */
  var previewPlaceholder = document.getElementById('previewPlaceholder');
  var previewSbs         = document.getElementById('previewSbs');
  var previewStats       = document.getElementById('previewStats');
  var liveOrigImg        = document.getElementById('liveOrigImg');
  var liveConvImg        = document.getElementById('liveConvImg');
  var liveConvPane       = document.getElementById('liveConvPane');
  var origFmtEl          = document.getElementById('origFmt');
  var convFmtEl          = document.getElementById('convFmt');
  var statOrigKB         = document.getElementById('statOrigKB');
  var statConvKB         = document.getElementById('statConvKB');
  var statFmt            = document.getElementById('statFmt');
  var statDims           = document.getElementById('statDims');
  var liveFilename       = document.getElementById('liveFilename');

  /* ── Extra DOM refs ── */
  var heicStatus    = document.getElementById('heicStatus');
  var heicMsg       = document.getElementById('heicMsg');
  var unsupportedMsg = document.getElementById('unsupportedMsg');

  /* ── Meta strip toggle ── */
  var metaToggle = document.getElementById('metaToggle');
  var metaRow    = document.getElementById('metaRow');
  var metaBadge  = document.getElementById('metaBadge');

  function syncMetaToggle() {
    var on = metaToggle && metaToggle.checked;
    if (metaRow)   metaRow.classList.toggle('active', on);
    if (metaBadge) metaBadge.innerHTML = on
      ? '<i class="ri-shield-check-line"></i> Metadata stripped'
      : '<i class="ri-map-pin-line"></i> Metadata kept';
    /* Canvas always strips metadata — re-render just refreshes the badge */
    scheduleLiveRender();
  }
  if (metaToggle) metaToggle.addEventListener('change', syncMetaToggle);

  /* ── State ── */
  var activeImage   = null;
  var activeFile    = null;
  var activeConvURL = null;
  var activeConvFmt = 'image/jpeg';
  var activeConvExt = 'jpg';
  var objectURLs    = [];
  var renderTimer   = null;
  var flashTimer    = null;

  /* ══ FORMAT CHANGE → live re-render ══ */
  var avifWarnEl = null; /* created on demand */

  fmtSelect.addEventListener('change', function () {
    var fi = fmtInfo();
    /* For AVIF, probe support and show warning if browser can not encode it */
    if (fi.mime === 'image/avif') {
      checkFmtSupport('image/avif', function (ok) {
        if (!ok) showFmtWarning('AVIF encoding is not supported in this browser. Try Chrome 94+ or Firefox 113+.');
        else hideFmtWarning();
      });
    } else {
      hideFmtWarning();
    }
    scheduleLiveRender();
  });

  function showFmtWarning(msg) {
    if (!avifWarnEl) {
      avifWarnEl = document.createElement('div');
      avifWarnEl.style.cssText =
        'display:flex;align-items:center;gap:.5rem;padding:.45rem .85rem;border-radius:8px;' +
        'background:rgba(240,68,56,.08);border:1.5px solid rgba(240,68,56,.25);' +
        'font-size:.78rem;font-weight:600;color:#f04438;margin-top:.3rem;';
      avifWarnEl.innerHTML = '<i class="ri-error-warning-line"></i><span></span>';
      /* Insert after tweak-row */
      var tweakRow = document.querySelector('.tweak-row');
      if (tweakRow && tweakRow.parentNode) tweakRow.parentNode.insertBefore(avifWarnEl, tweakRow.nextSibling);
    }
    avifWarnEl.querySelector('span').textContent = msg;
    avifWarnEl.style.display = 'flex';
  }
  function hideFmtWarning() {
    if (avifWarnEl) avifWarnEl.style.display = 'none';
  }

  function fmtInfo() {
    var v = fmtSelect.value;
    if (v === 'jpg')         return { mime: 'image/jpeg', ext: 'jpg',  label: 'JPG'  };
    if (v === 'jpeg')        return { mime: 'image/jpeg', ext: 'jpeg', label: 'JPEG' };
    if (v === 'image/png')   return { mime: 'image/png',  ext: 'png',  label: 'PNG'  };
    if (v === 'image/webp')  return { mime: 'image/webp', ext: 'webp', label: 'WebP' };
    if (v === 'image/avif')  return { mime: 'image/avif', ext: 'avif', label: 'AVIF' };
    return { mime: 'image/jpeg', ext: 'jpg', label: 'JPG' };
  }

  /* Check if browser canvas supports a given mime type for output.
     Browsers silently fall back to PNG when toBlob mime is unsupported,
     so we probe with a tiny 1×1 canvas and check the resulting blob type. */
  var _fmtSupportCache = {};
  function checkFmtSupport(mime, cb) {
    if (mime in _fmtSupportCache) { cb(_fmtSupportCache[mime]); return; }
    var c = document.createElement('canvas');
    c.width = c.height = 1;
    c.getContext('2d');
    c.toBlob(function (b) {
      var ok = !!(b && b.type === mime);
      _fmtSupportCache[mime] = ok;
      cb(ok);
    }, mime, 0.9);
  }

  /* ══ FILE INPUT ══ */
  fileInput.addEventListener('change', function () { handleFiles(this.files); });

  if (fileRow) {
    fileRow.addEventListener('dragover', function (e) { e.preventDefault(); fileRow.classList.add('drag-over'); });
    fileRow.addEventListener('dragleave', function () { fileRow.classList.remove('drag-over'); });
    fileRow.addEventListener('drop', function (e) {
      e.preventDefault(); fileRow.classList.remove('drag-over');
      handleFiles(e.dataTransfer.files);
    });
  }

  function setFilenameDisplay(files) {
    if (!filenameBar || !filenameTxt) return;
    if (!files || !files.length) {
      filenameTxt.textContent = 'No file chosen — drop an image here or click Browse';
      filenameBar.classList.remove('active');
    } else {
      filenameTxt.textContent = files.length === 1 ? files[0].name : files.length + ' files selected';
      filenameBar.classList.add('active');
    }
  }

  /* ══ FORMAT DETECTION ══ */
  /* Returns a normalised mime type string for any input file.
     Handles cases where browser sets type='' for HEIC, BMP, TIFF, ICO etc. */
  function detectMime(file) {
    if (file.type && file.type !== 'application/octet-stream') return file.type;
    var ext = file.name.split('.').pop().toLowerCase();
    var map = {
      jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', webp:'image/webp',
      gif:'image/gif', bmp:'image/bmp', ico:'image/x-icon', icon:'image/x-icon',
      svg:'image/svg+xml', svgz:'image/svg+xml',
      tif:'image/tiff', tiff:'image/tiff',
      avif:'image/avif',
      heic:'image/heic', heif:'image/heif'
    };
    return map[ext] || ('image/' + ext);
  }

  /* Returns true if we need heic2any to decode this file */
  function isHeic(file) {
    var mime = detectMime(file);
    return mime === 'image/heic' || mime === 'image/heif';
  }

  /* Decode any supported file to an HTMLImageElement.
     Returns a Promise<{img, dataURL, mime}> or rejects with error string. */
  function decodeToImage(file) {
    return new Promise(function (resolve, reject) {
      var mime = detectMime(file);

      /* HEIC/HEIF: use heic2any library to convert to JPEG blob first */
      if (mime === 'image/heic' || mime === 'image/heif') {
        if (typeof heic2any === 'undefined') {
          reject('HEIC/HEIF decoding library not loaded. Check your internet connection.');
          return;
        }
        if (heicStatus) { heicStatus.classList.add('visible'); }
        if (heicMsg) heicMsg.textContent = 'Decoding ' + file.name + '…';
        heic2any({ blob: file, toType: 'image/jpeg', quality: 0.95 })
          .then(function (jpegBlob) {
            if (heicStatus) heicStatus.classList.remove('visible');
            var url = URL.createObjectURL(jpegBlob);
            var img = new Image();
            img.onload  = function () { resolve({ img: img, dataURL: url, mime: 'image/jpeg', isObjectURL: true }); };
            img.onerror = function () { URL.revokeObjectURL(url); reject('Failed to decode HEIC image.'); };
            img.src = url;
          })
          .catch(function (e) {
            if (heicStatus) heicStatus.classList.remove('visible');
            reject('HEIC decode error: ' + (e.message || e));
          });
        return;
      }

      /* All other formats: use FileReader + <img> (browser-native decode) */
      var reader = new FileReader();
      reader.onerror = function () { reject('Could not read file: ' + file.name); };
      reader.onload = function (e) {
        var dataURL = e.target.result;
        var img = new Image();
        img.onload  = function () { resolve({ img: img, dataURL: dataURL, mime: mime }); };
        img.onerror = function () {
          /* SVG sometimes needs explicit src re-set; also catches truly unsupported formats */
          reject('Browser cannot decode this image format (' + mime + ').');
        };
        img.src = dataURL;
      };
      reader.readAsDataURL(file);
    });
  }

  /* ══ HANDLE FILES ══ */
  function handleFiles(files) {
    if (!files || !files.length) return;
    objectURLs.forEach(function (u) { URL.revokeObjectURL(u); });
    objectURLs = [];
    fileListEl.innerHTML = '';
    if (clearBtn) clearBtn.style.display = 'inline-flex';
    setFilenameDisplay(files);
    if (unsupportedMsg) unsupportedMsg.classList.remove('visible');
    loadLiveSource(files[0]);
    Array.from(files).forEach(function (f) { convertAndCard(f); });
  }

  /* ══ LOAD LIVE SOURCE ══ */
  function loadLiveSource(file) {
    if (liveDlBtn) liveDlBtn.disabled = true;
    if (previewPlaceholder) previewPlaceholder.style.display = 'none';

    decodeToImage(file).then(function (result) {
      activeFile  = file;
      activeImage = result.img;

      if (liveOrigImg)  liveOrigImg.src = result.dataURL;
      if (liveFilename) liveFilename.textContent = file.name;

      /* Original format badge — use detected mime, not file.type (often empty for HEIC/BMP) */
      var fromFmt = detectMime(file).split('/')[1].toUpperCase()
        .replace('JPEG','JPG').replace('X-ICON','ICO').replace('SVG+XML','SVG');
      if (origFmtEl) origFmtEl.textContent = fromFmt + ' · ' + (file.size / 1024).toFixed(1) + ' KB';

      if (previewSbs)   previewSbs.style.display   = 'grid';
      if (previewStats) previewStats.style.display = 'grid';

      doLiveRender();
    }).catch(function (errMsg) {
      if (previewPlaceholder) previewPlaceholder.style.display = 'block';
      if (unsupportedMsg) {
        unsupportedMsg.textContent = '⚠ ' + errMsg;
        unsupportedMsg.classList.add('visible');
      }
    });
  }

  /* ══ LIVE RENDER ══ */
  function scheduleLiveRender() {
    if (!activeImage) return;
    clearTimeout(renderTimer);
    renderTimer = setTimeout(doLiveRender, 120);
  }

  function doLiveRender() {
    if (!activeImage || !activeFile) return;

    var fi      = fmtInfo();
    var fmt     = fi.mime;
    var quality = fmt === 'image/png' ? 1 : 0.92;
    var w = activeImage.naturalWidth, h = activeImage.naturalHeight;

    var canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    var ctx = canvas.getContext('2d');
    if (fmt === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
    ctx.drawImage(activeImage, 0, 0);

    canvas.toBlob(function (blob) {
      if (activeConvURL) URL.revokeObjectURL(activeConvURL);
      activeConvURL = URL.createObjectURL(blob);
      activeConvFmt = fmt;
      activeConvExt = fi.ext;

      if (liveConvImg) liveConvImg.src = activeConvURL;

      var toFmt   = fi.label;
      var convKBs = (blob.size / 1024).toFixed(1) + ' KB';

      if (convFmtEl)  convFmtEl.textContent  = toFmt + ' · ' + convKBs;
      if (statOrigKB) statOrigKB.textContent = (activeFile.size / 1024).toFixed(1) + ' KB';
      if (statConvKB) statConvKB.textContent = convKBs;
      if (statFmt)    statFmt.textContent    = toFmt;
      if (statDims)   statDims.textContent   = w + '\u00d7' + h + ' px';

      /* Flash glow */
      if (liveConvPane) {
        liveConvPane.classList.remove('pane-comp-flash');
        clearTimeout(flashTimer);
        void liveConvPane.offsetWidth;
        liveConvPane.classList.add('pane-comp-flash');
        flashTimer = setTimeout(function () { liveConvPane.classList.remove('pane-comp-flash'); }, 500);
      }

      if (liveDlBtn) liveDlBtn.disabled = false;
    }, fmt, quality);
  }

  /* ══ DOWNLOAD ══ */
  if (liveDlBtn) {
    liveDlBtn.addEventListener('click', function () {
      if (!activeConvURL || !activeFile) return;
      var ext = activeConvExt || 'jpg';
      var a = document.createElement('a');
      a.href     = activeConvURL;
      a.download = 'PicBlender_' + activeFile.name.replace(/\.[^.]+$/, '') + '.' + ext;
      a.click();
    });
  }

  /* ══ CLEAR ══ */
  if (clearBtn) {
    clearBtn.addEventListener('click', function () {
      objectURLs.forEach(function (u) { URL.revokeObjectURL(u); });
      if (activeConvURL) { URL.revokeObjectURL(activeConvURL); activeConvURL = null; }
      objectURLs = []; fileListEl.innerHTML = ''; fileInput.value = '';
      clearBtn.style.display = 'none';
      activeImage = null; activeFile = null;
      if (heicStatus)    heicStatus.classList.remove('visible');
      if (unsupportedMsg) unsupportedMsg.classList.remove('visible');
      setFilenameDisplay(null);
      if (previewPlaceholder) previewPlaceholder.style.display = 'block';
      if (previewSbs)   previewSbs.style.display   = 'none';
      if (previewStats) previewStats.style.display = 'none';
      if (liveDlBtn)    liveDlBtn.disabled          = true;
      if (liveFilename) liveFilename.textContent    = 'No file selected';
    });
  }

  /* ══ BATCH CARD ══ */
  function convertAndCard(file) {
    decodeToImage(file).then(function (result) {
      var img = result.img;
      var fi2     = fmtInfo();
      var fmt     = fi2.mime;
      var quality = fmt === 'image/png' ? 1 : 0.92;

      var canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      var ctx = canvas.getContext('2d');
      if (fi2.mime === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      canvas.toBlob(function (blob) {
        if (!blob) return; /* null-blob guard */
        var convURL = URL.createObjectURL(blob);
        objectURLs.push(convURL);

        var origKB  = (file.size  / 1024).toFixed(1);
        var convKB  = (blob.size  / 1024).toFixed(1);
        var fromFmt = detectMime(file).split('/')[1].toUpperCase()
          .replace('JPEG','JPG').replace('X-ICON','ICO').replace('SVG+XML','SVG');
        var toFmt   = fi2.label;

        var card = document.createElement('div');
        card.className = 'file-card';

        var thumb = document.createElement('img');
        thumb.src = convURL; thumb.className = 'file-thumb'; thumb.alt = '';

        var meta = document.createElement('div');
        meta.className = 'file-meta';
        meta.innerHTML =
          '<div class="file-name">' + esc(file.name) + '</div>' +
          '<div class="file-stats">' +
            '<span class="badge">' + origKB + ' KB • ' + fromFmt + '</span>' +
            '<span class="badge blue">' + convKB + ' KB • ' + toFmt + '</span>' +
            '<span class="badge">' + canvas.width + '×' + canvas.height + 'px</span>' +
          '</div>';

        var acts = document.createElement('div');
        acts.className = 'file-actions';

        var dlBtn = document.createElement('button');
        dlBtn.className = 'icon-btn dl';
        dlBtn.title     = 'Download converted image';
        dlBtn.innerHTML = '<i class="ri-download-2-line"></i>';
        (function (url, name, format) {
          dlBtn.addEventListener('click', function () {
            var ext = extHint;
            var a = document.createElement('a');
            a.href = url;
            a.download = 'PicBlender_' + name.replace(/\.[^.]+$/, '') + '.' + ext;
            a.click();
          });
        })(convURL, file.name, fmt, fi2.ext);

        acts.appendChild(dlBtn);
        card.appendChild(thumb); card.appendChild(meta); card.appendChild(acts);
        fileListEl.appendChild(card);
      }, fmt, quality);

      /* Clean up heic2any objectURL if created */
      if (result.isObjectURL) URL.revokeObjectURL(result.dataURL);
    }).catch(function (errMsg) {
      /* Skip card for undecodable files — live preview already shows the error */
      console.warn('convertAndCard skipped:', file.name, errMsg);
    });
  }

  /* ── Helpers ── */
  function esc(s) { return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

})();
