/**
 * resize.js — PicBlender Image Resizer
 * Layout: live preview top · wide controls bar below · single view
 * Live preview updates automatically as width / height / format changes.
 */
(function () {
  'use strict';

  /* ── DOM refs ── */
  var fileInput   = document.getElementById('fileInput');
  var fileListEl  = document.getElementById('fileList');
  var widthInput  = document.getElementById('width');
  var heightInput = document.getElementById('height');
  var lockRatio   = document.getElementById('lockRatio');
  var lockIcon    = document.getElementById('lockIcon');
  var fmtSelect   = document.getElementById('format');
  var clearBtn    = document.getElementById('clearBtn');
  var liveDlBtn   = document.getElementById('liveDlBtn');
  var fileRow     = document.getElementById('fileRow');
  var filenameBar = document.getElementById('filenameBar');
  var filenameTxt = document.getElementById('filenameTxt');

  if (!fileInput || !fileListEl || !widthInput || !heightInput) {
    console.warn('resize.js: required DOM elements missing.'); return;
  }

  /* ── Preview refs ── */
  var previewPlaceholder = document.getElementById('previewPlaceholder');
  var previewSbs         = document.getElementById('previewSbs');
  var previewStats       = document.getElementById('previewStats');
  var liveOrigImg        = document.getElementById('liveOrigImg');
  var liveResizedImg     = document.getElementById('liveResizedImg');
  var liveResizedPane    = document.getElementById('liveResizedPane');
  var origDimsEl         = document.getElementById('origDims');
  var resizedDimsEl      = document.getElementById('resizedDims');
  var statOrigDims       = document.getElementById('statOrigDims');
  var statNewDims        = document.getElementById('statNewDims');
  var statFmt            = document.getElementById('statFmt');
  var statSize           = document.getElementById('statSize');
  var liveFilename       = document.getElementById('liveFilename');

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
    scheduleLiveRender();
  }
  if (metaToggle) metaToggle.addEventListener('change', syncMetaToggle);

  /* ── State ── */
  var storedFiles   = [];
  var activeFile    = null;
  var activeImage   = null;   // original Image object for the live preview
  var activeOrigURL = null;   // data URL of first file
  var activeResURL  = null;   // current live resized blob URL
  var activeResFmt  = 'image/jpeg';
  var firstImgRatio = null;
  var objectURLs    = [];
  var flashTimer    = null;
  var renderTimer   = null;

  /* ══ LOCK RATIO ══ */
  if (lockRatio && lockIcon) {
    lockRatio.addEventListener('change', function () {
      lockIcon.className = lockRatio.checked ? 'ri-lock-line' : 'ri-lock-unlock-line';
      if (lockRatio.checked && firstImgRatio) {
        var w = parseInt(widthInput.value);
        if (w > 0) heightInput.value = Math.round(w / firstImgRatio);
      }
      scheduleLiveRender();
    });
  }
  widthInput.addEventListener('input', function () {
    if (lockRatio && lockRatio.checked && firstImgRatio) {
      var w = parseInt(widthInput.value);
      if (w > 0) heightInput.value = Math.round(w / firstImgRatio);
    }
    scheduleLiveRender();
  });
  heightInput.addEventListener('input', function () {
    if (lockRatio && lockRatio.checked && firstImgRatio) {
      var h = parseInt(heightInput.value);
      if (h > 0) widthInput.value = Math.round(h * firstImgRatio);
    }
    scheduleLiveRender();
  });
  if (fmtSelect) fmtSelect.addEventListener('change', scheduleLiveRender);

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

  /* ══ HANDLE FILES ══ */
  function handleFiles(files) {
    if (!files || !files.length) return;
    revokeAll();
    fileListEl.innerHTML = '';
    firstImgRatio = null;
    storedFiles = Array.from(files);
    setFilenameDisplay(files);
    if (clearBtn) clearBtn.style.display = 'inline-flex';

    /* Seed dimensions from first image, then show preview */
    seedFromFirst(storedFiles[0], function () {
      doLiveRender();
      processAllCards();
    });
  }

  function seedFromFirst(file, callback) {
    var reader = new FileReader();
    reader.onload = function (e) {
      activeOrigURL = e.target.result;
      var img = new Image();
      img.onload = function () {
        activeFile    = file;
        activeImage   = img;
        firstImgRatio = img.width / img.height;
        widthInput.value  = img.width;
        heightInput.value = img.height;

        if (liveOrigImg)  liveOrigImg.src = activeOrigURL;
        if (liveFilename) liveFilename.textContent = file.name;
        if (origDimsEl)   origDimsEl.textContent   = img.width + '\u00d7' + img.height;

        /* Show panels */
        if (previewPlaceholder) previewPlaceholder.style.display = 'none';
        if (previewSbs)   previewSbs.style.display   = 'grid';
        if (previewStats) previewStats.style.display = 'grid';
        if (liveDlBtn) liveDlBtn.disabled = true;

        if (statOrigDims) statOrigDims.textContent = img.width + '\u00d7' + img.height + ' px';

        callback();
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  }

  /* ══ DEBOUNCED LIVE RENDER — fires automatically on any control change ══ */
  function scheduleLiveRender() {
    if (!activeImage) return;
    clearTimeout(renderTimer);
    renderTimer = setTimeout(function () {
      doLiveRender();
      revokeAll();
      fileListEl.innerHTML = '';
      processAllCards();
    }, 300);
  }

  /* ══ LIVE RENDER (preview pane only, first file) ══ */
  function doLiveRender() {
    if (!activeImage || !activeFile) return;

    var newW = Math.max(1, parseInt(widthInput.value)  || activeImage.naturalWidth);
    var newH = Math.max(1, parseInt(heightInput.value) || activeImage.naturalHeight);
    if (lockRatio && lockRatio.checked) {
      newH = Math.max(1, Math.round(newW / (activeImage.naturalWidth / activeImage.naturalHeight)));
    }

    var fmt = fmtSelect.value;

    var canvas = document.createElement('canvas');
    canvas.width = newW; canvas.height = newH;
    var ctx = canvas.getContext('2d');
    if (fmt === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, newW, newH); }
    ctx.drawImage(activeImage, 0, 0, newW, newH);

    canvas.toBlob(function (blob) {
      activeResURL = URL.createObjectURL(blob);
      activeResFmt = fmt;

      if (liveResizedImg) liveResizedImg.src = activeResURL;

      var toFmt = fmt.split('/')[1].toUpperCase();
      if (resizedDimsEl) resizedDimsEl.textContent = newW + '\u00d7' + newH;
      if (statNewDims)   statNewDims.textContent   = newW + '\u00d7' + newH + ' px';
      if (statFmt)       statFmt.textContent       = toFmt;
      if (statSize)      statSize.textContent      = (blob.size / 1024).toFixed(1) + ' KB';

      /* Flash glow */
      if (liveResizedPane) {
        liveResizedPane.classList.remove('pane-comp-flash');
        clearTimeout(flashTimer);
        void liveResizedPane.offsetWidth;
        liveResizedPane.classList.add('pane-comp-flash');
        flashTimer = setTimeout(function () { liveResizedPane.classList.remove('pane-comp-flash'); }, 500);
      }

      if (liveDlBtn) liveDlBtn.disabled = false;
    }, fmt, 1);
  }

  /* ══ DOWNLOAD (live preview result) ══ */
  if (liveDlBtn) {
    liveDlBtn.addEventListener('click', function () {
      if (!activeResURL || !activeFile) return;
      var ext = activeResFmt.split('/')[1];
      var a = document.createElement('a');
      a.href     = activeResURL;
      a.download = 'PicBlender_resized_' + activeFile.name.replace(/\.[^.]+$/, '') + '.' + ext;
      a.click();
    });
  }

  /* ══ PROCESS ALL — build result cards ══ */
  function processAllCards() {
    storedFiles.forEach(function (file) { resizeAndCard(file); });
  }

  function resizeAndCard(file) {
    var reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = function (e) {
      var origURL = e.target.result;
      var img     = new Image();
      img.onload  = function () {
        var newW = Math.max(1, parseInt(widthInput.value)  || img.width);
        var newH = Math.max(1, parseInt(heightInput.value) || img.height);
        if (lockRatio && lockRatio.checked) {
          newH = Math.max(1, Math.round(newW / (img.width / img.height)));
        }
        var fmt     = fmtSelect.value;
        
        var canvas   = document.createElement('canvas');
        canvas.width = newW; canvas.height = newH;
        var ctx = canvas.getContext('2d');
        if (fmt === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, newW, newH); }
        ctx.drawImage(img, 0, 0, newW, newH);
        canvas.toBlob(function (blob) {
          var resURL = URL.createObjectURL(blob);
          objectURLs.push(resURL);
          var origKB = (file.size / 1024).toFixed(1);
          var resKB  = (blob.size  / 1024).toFixed(1);

          var card = document.createElement('div');
          card.className = 'file-card';

          var thumb = document.createElement('img');
          thumb.src = resURL; thumb.className = 'file-thumb'; thumb.alt = '';

          var meta = document.createElement('div');
          meta.className = 'file-meta';
          meta.innerHTML =
            '<div class="file-name">' + esc(file.name) + '</div>' +
            '<div class="file-stats">' +
              '<span class="badge">' + img.width + '&times;' + img.height + 'px original</span>' +
              '<span class="badge blue">' + newW + '&times;' + newH + 'px resized</span>' +
              '<span class="badge">' + origKB + ' KB &rarr; ' + resKB + ' KB</span>' +
            '</div>';

          var acts = document.createElement('div');
          acts.className = 'file-actions';

          var dlBtn = document.createElement('button');
          dlBtn.className = 'icon-btn dl';
          dlBtn.title     = 'Download resized image';
          dlBtn.innerHTML = '<i class="ri-download-2-line"></i>';
          (function (url, name, format) {
            dlBtn.addEventListener('click', function () {
              var ext = format.split('/')[1];
              var a = document.createElement('a');
              a.href = url; a.download = 'PicBlender_resized_' + name.replace(/\.[^.]+$/, '') + '.' + ext;
              a.click();
            });
          })(resURL, file.name, fmt);

          acts.appendChild(dlBtn);
          card.appendChild(thumb); card.appendChild(meta); card.appendChild(acts);
          fileListEl.appendChild(card);
        }, fmt, 1);
      };
      img.src = origURL;
    };
  }

  /* ══ CLEAR ══ */
  if (clearBtn) {
    clearBtn.addEventListener('click', function () {
      revokeAll();
      if (activeResURL) { URL.revokeObjectURL(activeResURL); activeResURL = null; }
      storedFiles = []; activeFile = null; activeImage = null; firstImgRatio = null;
      fileListEl.innerHTML = ''; fileInput.value = '';
      clearBtn.style.display = 'none';
      setFilenameDisplay(null);
      if (previewPlaceholder) previewPlaceholder.style.display = 'block';
      if (previewSbs)   previewSbs.style.display   = 'none';
      if (previewStats) previewStats.style.display = 'none';
      if (liveDlBtn) liveDlBtn.disabled = true;
      if (liveFilename) liveFilename.textContent = 'No file selected';
    });
  }

  /* ══ HELPERS ══ */
  function revokeAll() {
    objectURLs.forEach(function (u) { URL.revokeObjectURL(u); });
    objectURLs = [];
  }
  function esc(s) {
    return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }

})();
