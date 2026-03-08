/**
 * compress.js — PicBlender Image Compressor
 * Layout: live preview top · wide controls bar below · single view
 *
 * KEY BEHAVIOUR:
 *   quality = 100 AND no dimension change → original file bytes served directly,
 *   zero re-encode, zero quality loss. This is the only truly lossless path for
 *   JPEG/WebP since canvas.toBlob always re-encodes even at quality=1.
 *
 *   quality < 100 OR dimensions change → canvas re-encode at chosen quality.
 */
(function () {
  'use strict';

  /* ── Controls ── */
  var fileInput    = document.getElementById('fileInput');
  var fileListEl   = document.getElementById('fileList');
  var qualSlider   = document.getElementById('quality');
  var qualDisplay  = document.getElementById('qualityValue');
  var qualBig      = document.getElementById('qualityBig');
  var fmtSelect    = document.getElementById('format');
  var clearBtn     = document.getElementById('clearBtn');
  var maxWInput    = document.getElementById('maxWidth');
  var maxHInput    = document.getElementById('maxHeight');
  var liveDlBtn    = document.getElementById('liveDlBtn');
  var fileRow      = document.getElementById('fileRow');
  var filenameBar  = document.getElementById('filenameBar');
  var filenameTxt  = document.getElementById('filenameTxt');

  if (!fileInput || !fileListEl || !qualSlider || !fmtSelect) {
    console.warn('compress.js: required DOM elements missing.'); return;
  }

  /* ── Preview panel ── */
  var previewPlaceholder = document.getElementById('previewPlaceholder');
  var previewSbs         = document.getElementById('previewSbs');
  var previewStats       = document.getElementById('previewStats');
  var liveOrigImg        = document.getElementById('liveOrigImg');
  var liveCompImg        = document.getElementById('liveCompImg');
  var liveCompPane       = document.getElementById('liveCompPane');
  var origKBEl           = document.getElementById('origKB');
  var compKBEl           = document.getElementById('compKB');
  var liveOrigKBStat     = document.getElementById('liveOrigKBStat');
  var liveCompKBStat     = document.getElementById('liveCompKBStat');
  var liveSaved          = document.getElementById('liveSaved');
  var liveDims           = document.getElementById('liveDims');
  var liveSpinner        = document.getElementById('liveSpinner');
  var liveFilename       = document.getElementById('liveFilename');
  var liveSavedBadge     = document.getElementById('liveSavedBadge');
  var liveSavedText      = document.getElementById('liveSavedText');
  var metaToggle         = document.getElementById('metaToggle');
  var metaRow            = document.getElementById('metaRow');
  var metaBadge          = document.getElementById('metaBadge');

  /* ── Meta strip toggle ── */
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
  var activeImage   = null;
  var activeFile    = null;
  var activeCompURL = null;
  var activeCompFmt = 'image/jpeg';
  var objectURLs    = [];
  var renderTimer   = null;
  var flashTimer    = null;

  /* ══ QUALITY SLIDER ══ */
  function syncSlider() {
    var v = qualSlider.value;
    var pct = ((v - 1) / 99 * 100).toFixed(1) + '%';
    if (qualDisplay) qualDisplay.textContent = v;
    if (qualBig)     qualBig.textContent     = v;
    qualSlider.style.setProperty('--fill', pct);
  }
  qualSlider.addEventListener('input', function () { syncSlider(); scheduleLiveRender(); });
  syncSlider();

  fmtSelect.addEventListener('change', function () {
    var isPng = fmtSelect.value === 'image/png';
    qualSlider.disabled = isPng;
    if (isPng) {
      if (qualDisplay) qualDisplay.textContent = 'N/A';
      if (qualBig)     qualBig.textContent     = 'N/A';
    } else { syncSlider(); }
    scheduleLiveRender();
  });

  if (maxWInput) maxWInput.addEventListener('input', scheduleLiveRender);
  if (maxHInput) maxHInput.addEventListener('input', scheduleLiveRender);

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
    } else if (files.length === 1) {
      filenameTxt.textContent = files[0].name;
      filenameBar.classList.add('active');
    } else {
      filenameTxt.textContent = files.length + ' files selected';
      filenameBar.classList.add('active');
    }
  }

  /* ══ HANDLE FILES ══ */
  function handleFiles(files) {
    if (!files || !files.length) return;
    objectURLs.forEach(function (u) { URL.revokeObjectURL(u); });
    objectURLs = [];
    fileListEl.innerHTML = '';
    if (clearBtn) clearBtn.style.display = 'inline-flex';
    setFilenameDisplay(files);
    loadLiveSource(files[0]);
    Array.from(files).forEach(function (f) { compressAndCard(f); });
  }

  /* ══ LOAD LIVE SOURCE ══ */
  function loadLiveSource(file) {
    var reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = function (e) {
      var dataURL = e.target.result;
      var img     = new Image();
      img.onload  = function () {
        activeFile  = file;
        activeImage = img;

        if (liveOrigImg)  liveOrigImg.src = dataURL;
        if (liveFilename) liveFilename.textContent = file.name;

        var origStr = (file.size / 1024).toFixed(1) + ' KB';
        if (origKBEl)       origKBEl.textContent       = origStr;
        if (liveOrigKBStat) liveOrigKBStat.textContent = origStr;

        if (previewPlaceholder) previewPlaceholder.style.display = 'none';
        if (previewSbs)   previewSbs.style.display   = 'grid';
        if (previewStats) previewStats.style.display = 'grid';

        if (liveDlBtn) liveDlBtn.disabled = true;
        if (liveSavedBadge) liveSavedBadge.classList.remove('show');

        doLiveRender();
      };
      img.src = dataURL;
    };
  }

  /* ══ LIVE RENDER — debounced ══ */
  function scheduleLiveRender() {
    if (!activeImage) return;
    clearTimeout(renderTimer);
    if (liveSpinner) liveSpinner.style.display = 'flex';
    if (liveSavedBadge) liveSavedBadge.classList.remove('show');
    renderTimer = setTimeout(doLiveRender, 160);
  }

  function doLiveRender() {
    if (!activeImage || !activeFile) return;

    var maxW    = parseInt((maxWInput && maxWInput.value) || 1920) || 1920;
    var maxH    = parseInt((maxHInput && maxHInput.value) || 1920) || 1920;
    var fmt     = fmtSelect.value;
    var qualVal = parseInt(qualSlider.value);
    var quality = fmt === 'image/png' ? 1 : qualVal / 100;

    var w = activeImage.naturalWidth, h = activeImage.naturalHeight;
    var ratio = Math.min(maxW / w, maxH / h, 1);
    w = Math.round(w * ratio); h = Math.round(h * ratio);

    var noResize = (w === activeImage.naturalWidth && h === activeImage.naturalHeight);

    /* ────────────────────────────────────────────────────────────────────
       At quality=100 with no dimension change → bypass canvas entirely.
       Serve the original file bytes as-is so there is ZERO re-encode loss.
       JPEG/WebP decoded through canvas and re-encoded always loses data,
       even at quality=1. PNG is already lossless so this also applies.
    ──────────────────────────────────────────────────────────────────── */
    /* If strip-metadata is ON, always go through canvas even at q=100 */
    var stripMeta = metaToggle && metaToggle.checked;

    if (qualVal === 100 && noResize && !stripMeta) {
      if (activeCompURL) URL.revokeObjectURL(activeCompURL);
      activeCompURL = URL.createObjectURL(activeFile);
      activeCompFmt = activeFile.type || fmt;

      if (liveCompImg) liveCompImg.src = activeCompURL;

      var origKBStr = (activeFile.size / 1024).toFixed(1) + ' KB';
      if (compKBEl)       compKBEl.textContent       = origKBStr;
      if (liveCompKBStat) liveCompKBStat.textContent = origKBStr;
      if (liveSaved) { liveSaved.textContent = '0% saved (lossless)'; liveSaved.className = 'stat-val'; }
      if (liveDims)  liveDims.textContent    = w + '\u00d7' + h + ' px';
      if (liveSavedText)  liveSavedText.textContent  = '0% · lossless';
      if (liveSavedBadge) liveSavedBadge.classList.add('show');

      flashPane();
      if (liveDlBtn)   liveDlBtn.disabled = false;
      if (liveSpinner) liveSpinner.style.display = 'none';
      return;
    }

    /* ── Below 100% or dimension change → canvas re-encode ── */
    var canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    var ctx = canvas.getContext('2d');
    if (fmt === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
    ctx.drawImage(activeImage, 0, 0, w, h);

    canvas.toBlob(function (blob) {
      if (activeCompURL) URL.revokeObjectURL(activeCompURL);
      activeCompURL = URL.createObjectURL(blob);
      activeCompFmt = fmt;

      if (liveCompImg) liveCompImg.src = activeCompURL;

      var compKB = (blob.size / 1024).toFixed(1);
      var saved  = ((1 - blob.size / activeFile.size) * 100).toFixed(1);
      if (saved < 0) saved = 0;
      var compStr = compKB + ' KB';

      if (compKBEl)       compKBEl.textContent       = compStr;
      if (liveCompKBStat) liveCompKBStat.textContent = compStr;
      if (liveSaved) {
        liveSaved.textContent = saved + '% saved';
        liveSaved.className   = 'stat-val ' + (parseFloat(saved) > 0 ? 'green' : '');
      }
      if (liveDims)       liveDims.textContent       = w + '\u00d7' + h + ' px';
      if (liveSavedText)  liveSavedText.textContent  = saved + '% saved';
      if (liveSavedBadge) liveSavedBadge.classList.add('show');

      flashPane();
      if (liveDlBtn)   liveDlBtn.disabled = false;
      if (liveSpinner) liveSpinner.style.display = 'none';
    }, fmt, quality);
  }

  function flashPane() {
    if (!liveCompPane) return;
    liveCompPane.classList.remove('pane-comp-flash');
    clearTimeout(flashTimer);
    void liveCompPane.offsetWidth;
    liveCompPane.classList.add('pane-comp-flash');
    flashTimer = setTimeout(function () { liveCompPane.classList.remove('pane-comp-flash'); }, 500);
  }

  /* ══ DOWNLOAD ══ */
  if (liveDlBtn) {
    liveDlBtn.addEventListener('click', function () {
      if (!activeCompURL || !activeFile) return;
      /* At 100% quality the URL points to the original file — keep its real extension */
      var ext = activeCompFmt.split('/')[1];
      if (ext === 'jpeg') ext = 'jpg';
      var a = document.createElement('a');
      a.href     = activeCompURL;
      a.download = 'PicBlender_compressed_' + activeFile.name.replace(/\.[^.]+$/, '') + '.' + ext;
      a.click();
    });
  }

  /* ══ CLEAR ══ */
  if (clearBtn) {
    clearBtn.addEventListener('click', function () {
      objectURLs.forEach(function (u) { URL.revokeObjectURL(u); });
      if (activeCompURL) { URL.revokeObjectURL(activeCompURL); activeCompURL = null; }
      objectURLs = []; fileListEl.innerHTML = ''; fileInput.value = '';
      clearBtn.style.display = 'none';
      activeImage = null; activeFile = null;
      setFilenameDisplay(null);

      if (previewPlaceholder) previewPlaceholder.style.display = 'block';
      if (previewSbs)   previewSbs.style.display   = 'none';
      if (previewStats) previewStats.style.display = 'none';
      if (liveDlBtn)    liveDlBtn.disabled          = true;
      if (liveSavedBadge) liveSavedBadge.classList.remove('show');
      if (liveFilename) liveFilename.textContent = 'No file selected';
    });
  }

  /* ══ BATCH CARD ══ */
  function compressAndCard(file) {
    var reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = function (e) {
      var img = new Image();
      img.onload = function () {
        var maxW    = parseInt((maxWInput && maxWInput.value) || 1920) || 1920;
        var maxH    = parseInt((maxHInput && maxHInput.value) || 1920) || 1920;
        var fmt     = fmtSelect.value;
        var qualVal = parseInt(qualSlider.value);
        var quality = fmt === 'image/png' ? 1 : qualVal / 100;
        var w = img.width, h = img.height;
        var ratio = Math.min(maxW / w, maxH / h, 1);
        w = Math.round(w * ratio); h = Math.round(h * ratio);

        var noResize = (w === img.naturalWidth && h === img.naturalHeight);

        /* At 100% quality with no resize and meta NOT stripped → original bytes */
        var stripMeta = metaToggle && metaToggle.checked;
        if (qualVal === 100 && noResize && !stripMeta) {
          buildCard(file, file.size, file.size, w, h, URL.createObjectURL(file), file.name, file.type || fmt);
          return;
        }

        var canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        var ctx = canvas.getContext('2d');
        if (fmt === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob(function (blob) {
          var compURL = URL.createObjectURL(blob);
          objectURLs.push(compURL);
          buildCard(file, file.size, blob.size, w, h, compURL, file.name, fmt);
        }, fmt, quality);
      };
      img.src = e.target.result;
    };
  }

  function buildCard(file, origBytes, compBytes, w, h, compURL, name, fmt) {
    objectURLs.push(compURL);
    var origKB = (origBytes / 1024).toFixed(1);
    var compKB = (compBytes / 1024).toFixed(1);
    var saved  = ((1 - compBytes / origBytes) * 100).toFixed(1);
    if (saved < 0) saved = 0;

    var card = document.createElement('div');
    card.className = 'file-card';

    var thumb = document.createElement('img');
    thumb.src = compURL; thumb.className = 'file-thumb'; thumb.alt = '';

    var meta = document.createElement('div');
    meta.className = 'file-meta';
    meta.innerHTML =
      '<div class="file-name">' + name + '</div>' +
      '<div class="file-stats">' +
        '<span class="badge">' + origKB + ' KB original</span>' +
        '<span class="badge blue">' + compKB + ' KB output</span>' +
        '<span class="badge ' + (parseFloat(saved) > 0 ? 'green' : '') + '">' +
          (parseFloat(saved) > 0 ? '<i class="ri-arrow-down-line"></i> ' + saved + '% saved' : 'lossless') +
        '</span>' +
        '<span class="badge">' + w + '\u00d7' + h + 'px</span>' +
      '</div>' +
      '<div class="prog-wrap"><div class="prog-bar" style="width:' + (100 - saved) + '%"></div></div>';

    var acts = document.createElement('div');
    acts.className = 'file-actions';

    var focusBtn = document.createElement('button');
    focusBtn.className = 'icon-btn';
    focusBtn.title = 'Set as live preview';
    focusBtn.innerHTML = '<i class="ri-focus-3-line"></i>';
    focusBtn.addEventListener('click', function () {
      loadLiveSource(file);
      document.querySelectorAll('.file-card').forEach(function (c) { c.classList.remove('active-card'); });
      card.classList.add('active-card');
    });

    var dlBtn = document.createElement('button');
    dlBtn.className = 'icon-btn dl';
    dlBtn.title = 'Download output';
    dlBtn.innerHTML = '<i class="ri-download-2-line"></i>';
    (function (url, origName, format) {
      dlBtn.addEventListener('click', function () {
        var ext = format.split('/')[1];
        if (ext === 'jpeg') ext = 'jpg';
        var a = document.createElement('a');
        a.href = url;
        a.download = 'PicBlender_compressed_' + origName.replace(/\.[^.]+$/, '') + '.' + ext;
        a.click();
      });
    })(compURL, name, fmt);

    acts.appendChild(focusBtn);
    acts.appendChild(dlBtn);
    card.appendChild(thumb); card.appendChild(meta); card.appendChild(acts);
    fileListEl.appendChild(card);
  }

  /* ══════════════════════════════════════════════════════════════════
     SMART TARGET — binary search for highest quality ≤ target KB
     ══════════════════════════════════════════════════════════════════
     Algorithm:
       lo=1, hi=99 (never 100 — that path bypasses canvas entirely).
       Each iteration: mid = floor((lo+hi)/2), encode at mid, check size.
       If blob ≤ target  → result is a candidate, lo = mid+1 (try higher).
       If blob > target  → too big, hi = mid-1.
       After ~7 iterations (log2(99)≈6.6) we converge on best quality.
       Edge cases:
         • Even quality=1 is too big  → warn user, apply q=1 anyway.
         • Original already fits       → apply q=100 (lossless passthrough).
  ══════════════════════════════════════════════════════════════════ */

  var stToggle   = document.getElementById('stToggle');
  var stInputs   = document.getElementById('stInputs');
  var stRunBtn   = document.getElementById('stRunBtn');
  var stTargetKB = document.getElementById('stTargetKB');
  var stStatus   = document.getElementById('stStatus');
  var stBar      = document.getElementById('stBar');
  var stMsg      = document.getElementById('stMsg');
  var stResult   = document.getElementById('stResult');
  var stResultTag= document.getElementById('stResultTag');
  var stResultMsg= document.getElementById('stResultMsg');

  if (stToggle) {
    stToggle.addEventListener('change', function () {
      if (stInputs) stInputs.classList.toggle('visible', stToggle.checked);
      if (!stToggle.checked) {
        hideStResult();
        hideStStatus();
      }
    });
  }

  if (stRunBtn) {
    stRunBtn.addEventListener('click', function () {
      if (!activeImage || !activeFile) {
        stShowResult('tag-warn', '⚠ No image', 'Upload an image first.');
        return;
      }
      var targetBytes = parseFloat(stTargetKB ? stTargetKB.value : 200) * 1024;
      if (!targetBytes || targetBytes <= 0) return;
      runSmartTarget(targetBytes);
    });
  }

  function runSmartTarget(targetBytes) {
    var fmt = fmtSelect ? fmtSelect.value : 'image/jpeg';

    /* PNG is lossless — quality param has no effect, skip search */
    if (fmt === 'image/png') {
      stShowResult('tag-warn', 'PNG is lossless', 'Quality does not affect PNG size. Switch to JPEG or WebP for Smart Target.');
      return;
    }

    /* Check if original already fits */
    if (activeFile.size <= targetBytes) {
      /* Apply q=100 (lossless passthrough) */
      qualSlider.value = 100;
      syncSlider();
      doLiveRender();
      stShowResult('tag-ok', '✓ Already fits!',
        'Original (' + (activeFile.size / 1024).toFixed(1) + ' KB) is under target. Quality set to 100% (lossless).');
      return;
    }

    /* Get current canvas dimensions (respects max W/H) */
    var maxW  = parseInt((maxWInput && maxWInput.value)  || 1920) || 1920;
    var maxH  = parseInt((maxHInput && maxHInput.value) || 1920) || 1920;
    var iw = activeImage.naturalWidth, ih = activeImage.naturalHeight;
    var ratio = Math.min(maxW / iw, maxH / ih, 1);
    var cw = Math.round(iw * ratio), ch = Math.round(ih * ratio);

    stRunBtn.disabled = true;
    showStStatus();
    hideStResult();

    var lo = 1, hi = 99;
    var bestQuality = -1;
    var itersDone   = 0;
    var totalIters  = Math.ceil(Math.log2(99)); /* 7 */

    function iterate() {
      if (lo > hi) {
        /* Search finished */
        stRunBtn.disabled = false;
        hideStStatus();
        if (bestQuality === -1) {
          /* Even q=1 too big */
          qualSlider.value = 1;
          syncSlider();
          doLiveRender();
          stShowResult('tag-err', '⚠ Cannot fit',
            'Even at quality 1 the image exceeds ' + (targetBytes / 1024).toFixed(0) +
            ' KB. Try reducing Max W/H or switching to WebP.');
        } else {
          qualSlider.value = bestQuality;
          syncSlider();
          doLiveRender();
          stShowResult('tag-ok', '✓ Best quality: ' + bestQuality + '%',
            'Highest quality that fits under ' + (targetBytes / 1024).toFixed(0) + ' KB.');
        }
        return;
      }

      var mid = Math.floor((lo + hi) / 2);
      itersDone++;
      var progress = Math.round((itersDone / totalIters) * 100);
      if (stBar) stBar.style.width = Math.min(progress, 99) + '%'; /* 99% until done, then hideStStatus */
      if (stMsg) stMsg.textContent = 'Testing quality ' + mid + '% … (' + itersDone + '/' + totalIters + ')';

      /* Render at mid quality */
      var canvas = document.createElement('canvas');
      canvas.width = cw; canvas.height = ch;
      var ctx = canvas.getContext('2d');
      if (fmt === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cw, ch); }
      ctx.drawImage(activeImage, 0, 0, cw, ch);

      canvas.toBlob(function (blob) {
        if (!blob) {
          /* Browser returned null (canvas memory pressure) — treat as too big, try lower */
          hi = mid - 1;
          iterate();
          return;
        }
        if (blob.size <= targetBytes) {
          bestQuality = mid;  /* fits — try higher */
          lo = mid + 1;
        } else {
          hi = mid - 1;       /* too big — try lower */
        }
        iterate();
      }, fmt, mid / 100);
    }

    iterate();
  }

  function showStStatus() {
    if (stStatus) { stStatus.classList.add('visible'); stBar.style.width = '0%'; }
  }
  function hideStStatus() {
    if (stStatus) stStatus.classList.remove('visible');
  }
  function stShowResult(tagClass, tagText, msg) {
    if (!stResult) return;
    stResult.classList.add('visible');
    stResultTag.className = 'tag ' + tagClass;
    stResultTag.textContent = tagText;
    stResultMsg.textContent = msg;
  }
  function hideStResult() {
    if (stResult) stResult.classList.remove('visible');
  }


})();
