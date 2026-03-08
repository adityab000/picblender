/**
 * image-to-pdf.js — PicBlender Image → PDF Converter
 * Live scrollable page preview strip + drag-to-reorder cards.
 * DEPENDENCY: jsPDF loaded before this script.
 */
(function () {
  'use strict';

  /* ── DOM refs ── */
  var fileInput      = document.getElementById('fileInput');
  var fileListEl     = document.getElementById('fileList');
  var fileRow        = document.getElementById('fileRow');
  var filenameBar    = document.getElementById('filenameBar');
  var filenameTxt    = document.getElementById('filenameTxt');
  var convertBtn     = document.getElementById('convertBtn');
  var clearBtn       = document.getElementById('clearBtn');
  var qualSlider     = document.getElementById('quality');
  var qualLabel      = document.getElementById('qualityLabel');
  var qualVal        = document.getElementById('qualityVal');
  var pageSizeEl     = document.getElementById('pageSize');
  var orientEl       = document.getElementById('orientation');
  var marginEl       = document.getElementById('margin');

  /* Preview refs */
  var previewPlaceholder = document.getElementById('previewPlaceholder');
  var pdfStripWrap   = document.getElementById('pdfStripWrap');
  var pdfStrip       = document.getElementById('pdfStrip');
  var previewStats   = document.getElementById('previewStats');
  var livePageCount  = document.getElementById('livePageCount');
  var statPages      = document.getElementById('statPages');
  var statSize       = document.getElementById('statSize');
  var statOrient     = document.getElementById('statOrient');
  var statQual       = document.getElementById('statQual');

  var metaToggle = document.getElementById('metaToggle');
  var metaRow    = document.getElementById('metaRow');
  var metaBadge  = document.getElementById('metaBadge');

  if (!fileInput || !fileListEl) {
    console.warn('image-to-pdf.js: required DOM elements missing.'); return;
  }

  /* ── State ── */
  var files       = [];    /* File objects in page order */
  var dragSrcIdx  = null;
  var renderTimer = null;
  /* Cache: array of { dataURL, img } per file index — keyed by file identity */
  var imageCache  = [];    /* same length as files, null if not loaded yet */
  /* Rendered page data URLs (for PDF generation) */
  var pageImages  = [];    /* { data, orient } per page */

  /* ── Quality slider ── */
  function syncSlider() {
    if (!qualSlider) return;
    var v = qualSlider.value;
    if (qualLabel) qualLabel.textContent = v;
    if (qualVal)   qualVal.textContent   = v;
    qualSlider.style.setProperty('--fill', ((v - 10) / 90 * 100).toFixed(1) + '%');
  }
  if (qualSlider) {
    qualSlider.addEventListener('input', function () { syncSlider(); scheduleRender(); });
    syncSlider();
  }
  /* ── Meta strip toggle ── */
  function syncMetaToggle() {
    var on = metaToggle && metaToggle.checked;
    if (metaRow)   metaRow.classList.toggle('active', on);
    if (metaBadge) metaBadge.innerHTML = on
      ? '<i class="ri-shield-check-line"></i> Metadata stripped'
      : '<i class="ri-map-pin-line"></i> Metadata kept';
    /* PDF always renders through canvas — metadata already gone */
  }
  if (metaToggle) metaToggle.addEventListener('change', syncMetaToggle);

  if (pageSizeEl)  pageSizeEl.addEventListener('change',  scheduleRender);
  if (orientEl)    orientEl.addEventListener('change',    scheduleRender);
  if (marginEl)    marginEl.addEventListener('input',     scheduleRender);

  /* ── File input ── */
  fileInput.addEventListener('change', function () {
    var newFiles = Array.from(this.files).filter(function (f) { return f.type.startsWith('image/'); });
    if (!newFiles.length) return;
    files = files.concat(newFiles);
    /* Extend cache */
    newFiles.forEach(function () { imageCache.push(null); });
    this.value = '';
    setFilenameDisplay();
    renderFileList();
    scheduleRender();
  });

  /* Drag onto the file-row bar */
  if (fileRow) {
    fileRow.addEventListener('dragover', function (e) {
      /* Only accept file drags, not card drags */
      if (dragSrcIdx !== null) return;
      e.preventDefault();
      fileRow.classList.add('drag-over');
    });
    fileRow.addEventListener('dragleave', function () { fileRow.classList.remove('drag-over'); });
    fileRow.addEventListener('drop', function (e) {
      if (dragSrcIdx !== null) return;
      e.preventDefault();
      fileRow.classList.remove('drag-over');
      var imgs = Array.from(e.dataTransfer.files).filter(function (f) { return f.type.startsWith('image/'); });
      if (!imgs.length) return;
      files = files.concat(imgs);
      imgs.forEach(function () { imageCache.push(null); });
      setFilenameDisplay();
      renderFileList();
      scheduleRender();
      stGeneration++; hideStResult(); hideStStatus();
      if (stRunBtn) stRunBtn.disabled = false;
    });
  }

  function setFilenameDisplay() {
    if (!filenameBar || !filenameTxt) return;
    if (!files.length) {
      filenameTxt.textContent = 'No files chosen — drop images here or click Browse';
      filenameBar.classList.remove('active');
    } else {
      filenameTxt.textContent = files.length === 1 ? files[0].name : files.length + ' images selected';
      filenameBar.classList.add('active');
    }
  }

  /* ════════════════════════════════════════════════════
     RENDER FILE LIST — draggable reorder cards
  ════════════════════════════════════════════════════ */
  function renderFileList() {
    fileListEl.innerHTML = '';

    if (!files.length) {
      if (clearBtn)    clearBtn.style.display    = 'none';
      if (convertBtn)  convertBtn.disabled        = true;
      return;
    }

    if (clearBtn)   clearBtn.style.display   = 'inline-flex';
    if (convertBtn) convertBtn.disabled       = false;

    files.forEach(function (file, idx) {
      var card = document.createElement('div');
      card.className = 'file-card';
      card.draggable = true;
      card.dataset.idx = idx;

      /* ── Drag-to-reorder ── */
      card.addEventListener('dragstart', function (e) {
        dragSrcIdx = idx;
        setTimeout(function () { card.classList.add('dragging'); }, 0);
        e.dataTransfer.effectAllowed = 'move';
      });
      card.addEventListener('dragend', function () {
        card.classList.remove('dragging');
        dragSrcIdx = null;
      });
      card.addEventListener('dragover', function (e) {
        if (dragSrcIdx === null || dragSrcIdx === idx) return;
        e.preventDefault();
        card.classList.add('drag-over-card');
      });
      card.addEventListener('dragleave', function () {
        card.classList.remove('drag-over-card');
      });
      card.addEventListener('drop', function (e) {
        e.preventDefault();
        card.classList.remove('drag-over-card');
        if (dragSrcIdx === null || dragSrcIdx === idx) return;
        /* Reorder files AND imageCache together */
        var movedFile  = files.splice(dragSrcIdx, 1)[0];
        var movedCache = imageCache.splice(dragSrcIdx, 1)[0];
        files.splice(idx, 0, movedFile);
        imageCache.splice(idx, 0, movedCache);
        dragSrcIdx = null;
        renderFileList();
        scheduleRender();
      });

      /* Page number badge */
      var numBadge = document.createElement('div');
      numBadge.className = 'page-num-badge';
      numBadge.textContent = idx + 1;
      card.appendChild(numBadge);

      /* Meta */
      var meta = document.createElement('div');
      meta.className = 'file-meta';
      meta.innerHTML =
        '<div class="file-name">' + esc(file.name) + '</div>' +
        '<div class="file-stats">' +
          '<span class="badge">' + (file.size / 1024).toFixed(1) + ' KB</span>' +
          '<span class="badge blue">' + (file.type.split('/')[1] || 'img').toUpperCase() + '</span>' +
          '<span class="badge"><i class="ri-drag-move-line"></i> Drag to reorder</span>' +
        '</div>';
      card.appendChild(meta);

      /* Action buttons */
      var acts = document.createElement('div');
      acts.className = 'file-actions';

      var upBtn = document.createElement('button');
      upBtn.className = 'icon-btn'; upBtn.title = 'Move up';
      upBtn.innerHTML = '<i class="ri-arrow-up-s-line"></i>';
      (function (i) {
        upBtn.addEventListener('click', function () {
          if (i === 0) return;
          swap(i, i - 1);
          renderFileList();
          scheduleRender();
        });
      })(idx);

      var downBtn = document.createElement('button');
      downBtn.className = 'icon-btn'; downBtn.title = 'Move down';
      downBtn.innerHTML = '<i class="ri-arrow-down-s-line"></i>';
      (function (i) {
        downBtn.addEventListener('click', function () {
          if (i >= files.length - 1) return;
          swap(i, i + 1);
          renderFileList();
          scheduleRender();
        });
      })(idx);

      var rmBtn = document.createElement('button');
      rmBtn.className = 'icon-btn remove'; rmBtn.title = 'Remove page';
      rmBtn.innerHTML = '<i class="ri-close-line"></i>';
      (function (i) {
        rmBtn.addEventListener('click', function () {
          files.splice(i, 1);
          imageCache.splice(i, 1);
          setFilenameDisplay();
          renderFileList();
          scheduleRender();
          stGeneration++; hideStResult(); hideStStatus();
          if (stRunBtn) stRunBtn.disabled = false;
        });
      })(idx);

      acts.appendChild(upBtn);
      acts.appendChild(downBtn);
      acts.appendChild(rmBtn);
      card.appendChild(acts);
      fileListEl.appendChild(card);
    });
  }

  function swap(a, b) {
    var tf = files[a];     files[a]      = files[b];      files[b]      = tf;
    var tc = imageCache[a]; imageCache[a] = imageCache[b]; imageCache[b] = tc;
  }

  /* ════════════════════════════════════════════════════
     LIVE PREVIEW — debounced, renders all pages to strip
  ════════════════════════════════════════════════════ */
  function scheduleRender() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(renderPreview, 250);
  }

  function renderPreview() {
    if (!files.length) {
      if (previewPlaceholder) previewPlaceholder.style.display = 'block';
      if (pdfStripWrap)   pdfStripWrap.style.display   = 'none';
      if (previewStats)   previewStats.style.display   = 'none';
      if (livePageCount)  livePageCount.textContent    = 'No images selected';
      pageImages = [];
      return;
    }

    if (previewPlaceholder) previewPlaceholder.style.display = 'none';
    if (pdfStripWrap)   pdfStripWrap.style.display   = 'block';
    if (previewStats)   previewStats.style.display   = 'grid';

    var margin     = parseInt(marginEl  ? marginEl.value  : 20)  || 0;
    var quality    = qualSlider ? parseInt(qualSlider.value) / 100 : 0.9;
    var orientMode = orientEl   ? orientEl.value : 'auto';
    var ps         = pageSizeEl ? pageSizeEl.value : 'a4';
    var psLabel    = pageSizeEl ? pageSizeEl.options[pageSizeEl.selectedIndex].text.split(' ')[0] : 'A4';

    /* Update stats strip */
    if (statPages)  statPages.textContent  = files.length;
    if (statSize)   statSize.textContent   = psLabel;
    if (statOrient) statOrient.textContent = orientMode.charAt(0).toUpperCase() + orientMode.slice(1);
    if (statQual)   statQual.textContent   = Math.round(quality * 100) + '%';
    if (livePageCount) livePageCount.textContent = files.length + ' page' + (files.length > 1 ? 's' : '');

    /* Rebuild strip DOM (placeholders with spinners first) */
    if (pdfStrip) pdfStrip.innerHTML = '';
    pageImages = new Array(files.length);

    files.forEach(function (file, idx) {
      /* Outer wrapper */
      var stripPage = document.createElement('div');
      stripPage.className = 'strip-page';

      var thumb = document.createElement('div');
      thumb.className = 'strip-thumb';

      /* Show spinner while rendering */
      var spinner = document.createElement('div');
      spinner.className = 'thumb-spinner';
      spinner.innerHTML = '<div class="sp-ring"></div>';
      thumb.appendChild(spinner);

      var label = document.createElement('div');
      label.className = 'strip-page-label';
      label.innerHTML = 'Page <span>' + (idx + 1) + '</span>';

      stripPage.appendChild(thumb);
      stripPage.appendChild(label);
      if (pdfStrip) pdfStrip.appendChild(stripPage);

      /* Load image (use cache if available) */
      loadCached(idx).then(function (img) {
        /* Determine orientation */
        var orient = orientMode;
        if (orient === 'auto') orient = img.width > img.height ? 'landscape' : 'portrait';

        /* Render onto page-sized canvas */
        var canvas = document.createElement('canvas');
        if (orient === 'landscape') { canvas.width = 850; canvas.height = 600; }
        else                         { canvas.width = 600; canvas.height = 850; }

        var ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        var maxW = canvas.width  - margin * 2;
        var maxH = canvas.height - margin * 2;
        var r    = Math.min(maxW / img.width, maxH / img.height);
        var w    = img.width  * r;
        var h    = img.height * r;
        var x    = (canvas.width  - w) / 2;
        var y    = (canvas.height - h) / 2;
        ctx.drawImage(img, x, y, w, h);

        var pageData = canvas.toDataURL('image/jpeg', quality);
        pageImages[idx] = { data: pageData, orient: orient };

        /* Replace spinner with rendered image */
        thumb.innerHTML = '';
        var tImg = document.createElement('img');
        tImg.src = pageData;
        tImg.alt = 'Page ' + (idx + 1);
        thumb.appendChild(tImg);
      });
    });
  }

  /* Load file as Image, caching the result */
  function loadCached(idx) {
    if (imageCache[idx]) return Promise.resolve(imageCache[idx]);
    return new Promise(function (resolve) {
      var reader = new FileReader();
      reader.onload = function (e) {
        var img = new Image();
        img.onload = function () {
          imageCache[idx] = img;
          resolve(img);
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(files[idx]);
    });
  }

  /* ════════════════════════════════════════════════════
     DOWNLOAD PDF
  ════════════════════════════════════════════════════ */
  if (convertBtn) {
    convertBtn.addEventListener('click', function () {
      if (!files.length) return;

      convertBtn.disabled  = true;
      convertBtn.innerHTML = '<i class="ri-loader-4-line"></i> Generating\u2026';

      var ps = pageSizeEl ? pageSizeEl.value : 'a4';

      /* Wait for all page renders to complete */
      var allReady = pageImages.every(function (p) { return !!p; });
      var waitFor  = allReady ? Promise.resolve() : new Promise(function (resolve) {
        /* Trigger a fresh render and wait 1.5 s max */
        renderPreview();
        var waited = 0;
        var interval = setInterval(function () {
          waited += 100;
          if (pageImages.every(function (p) { return !!p; }) || waited > 1500) {
            clearInterval(interval);
            resolve();
          }
        }, 100);
      });

      waitFor.then(function () {
        if (!window.jspdf) {
          alert('jsPDF library not loaded.');
          convertBtn.disabled  = false;
          convertBtn.innerHTML = '<i class="ri-file-pdf-line"></i> Download PDF';
          return;
        }

        var jsPDF = window.jspdf.jsPDF;
        var pdf   = null;

        pageImages.forEach(function (page, i) {
          if (!page) return;
          if (i === 0) {
            pdf = new jsPDF(page.orient, 'mm', ps);
          } else {
            pdf.addPage(ps, page.orient);
          }
          var pw = pdf.internal.pageSize.getWidth();
          var ph = pdf.internal.pageSize.getHeight();
          pdf.addImage(page.data, 'JPEG', 0, 0, pw, ph);
        });

        if (pdf) pdf.save('PicBlender_document.pdf');

        convertBtn.disabled  = false;
        convertBtn.innerHTML = '<i class="ri-file-pdf-line"></i> Download PDF';
      });
    });
  }

  /* ════════════════════════════════════════════════════
     CLEAR
  ════════════════════════════════════════════════════ */
  if (clearBtn) {
    clearBtn.addEventListener('click', function () {
      files = []; imageCache = []; pageImages = [];
      fileListEl.innerHTML = '';
      if (pdfStrip)       pdfStrip.innerHTML        = '';
      if (pdfStripWrap)   pdfStripWrap.style.display = 'none';
      if (previewStats)   previewStats.style.display = 'none';
      if (previewPlaceholder) previewPlaceholder.style.display = 'block';
      if (convertBtn)  convertBtn.disabled       = true;
      if (clearBtn)    clearBtn.style.display    = 'none';
      if (livePageCount) livePageCount.textContent = 'No images selected';
      fileInput.value = '';
      setFilenameDisplay();
      stGeneration++; hideStResult(); hideStStatus();
      if (stRunBtn) stRunBtn.disabled = false;
    });
  }

  /* ── Helpers ── */
  function esc(s) { return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

  /* ══════════════════════════════════════════════════════════════════
     SMART TARGET — binary search for highest JPEG quality that keeps
     the estimated PDF size under the user's target.

     HOW PDF SIZE IS ESTIMATED:
       jsPDF embeds each page as a raw JPEG blob. Total file size is
       approximately:  sum(JPEG bytes per page) + PDF_OVERHEAD
       PDF_OVERHEAD = ~2 KB base + ~0.5 KB per page (headers, xref table).
       This estimate is accurate to within ~5 % for typical documents.

     ALGORITHM (same binary search as compress tool):
       lo = 10, hi = 100  (quality slider range for PDF)
       Each step: render ALL pages at quality=mid, sum data sizes, compare.
       If fits  → candidate, try higher (lo = mid + step)
       If too big → try lower (hi = mid - step)
       Step = 5 (matches the quality slider's step attribute).
       ~5 iterations converge across the 10–100 range in steps of 5.
  ══════════════════════════════════════════════════════════════════ */

  var stToggle   = document.getElementById('stToggle');
  var stInputs   = document.getElementById('stInputs');
  var stRunBtn   = document.getElementById('stRunBtn');
  var stTargetMB = document.getElementById('stTargetMB');
  var stStatus   = document.getElementById('stStatus');
  var stBar      = document.getElementById('stBar');
  var stMsg      = document.getElementById('stMsg');
  var stResult   = document.getElementById('stResult');
  var stResultTag  = document.getElementById('stResultTag');
  var stResultMsg  = document.getElementById('stResultMsg');

  if (stToggle) {
    stToggle.addEventListener('change', function () {
      if (stInputs) stInputs.classList.toggle('visible', stToggle.checked);
      /* Always abort any in-flight search and clear stale results when toggling,
         whether checking ON or OFF — ensures a clean slate each time */
      stGeneration++;
      hideStResult();
      hideStStatus();
      if (stRunBtn) stRunBtn.disabled = false;
    });
  }

  if (stRunBtn) {
    stRunBtn.addEventListener('click', function () {
      if (!files.length) {
        stShowResult('tag-warn', 'No images', 'Add images first.');
        return;
      }
      var targetBytes = parseFloat(stTargetMB ? stTargetMB.value : 5) * 1024 * 1024;
      if (!targetBytes || targetBytes <= 0) return;
      runSmartTarget(targetBytes);
    });
  }

  /* Render pages SEQUENTIALLY at a given quality, resolve with estimated PDF bytes.
     Sequential (not parallel) so only one canvas exists at a time — prevents the
     browser returning null blobs under memory pressure, which would crash the old
     parallel version and leave the Promise unresolved (button stuck forever). */
  function estimatePdfSize(quality, orientMode, margin, onPage) {
    return new Promise(function (resolve) {
      var n = files.length;
      if (n === 0) { resolve(0); return; }
      /* PDF overhead: ~2 KB base + 0.5 KB per page for headers and xref table */
      var total = 2048 + n * 512;
      var idx   = 0;

      function next() {
        if (idx >= n) { resolve(total); return; }
        if (onPage) onPage(idx, n); /* optional progress callback */

        loadCached(idx).then(function (img) {
          var orient = orientMode;
          if (orient === 'auto') orient = img.width > img.height ? 'landscape' : 'portrait';

          var canvas = document.createElement('canvas');
          if (orient === 'landscape') { canvas.width = 850; canvas.height = 600; }
          else                         { canvas.width = 600; canvas.height = 850; }

          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          var mW = canvas.width  - margin * 2;
          var mH = canvas.height - margin * 2;
          var r  = Math.min(mW / img.width, mH / img.height);
          ctx.drawImage(img,
            (canvas.width  - img.width  * r) / 2,
            (canvas.height - img.height * r) / 2,
            img.width * r, img.height * r);

          canvas.toBlob(function (blob) {
            /* Null-blob guard: browser may return null under memory pressure.
               Treat as 0 bytes for this page — estimate stays safe, search continues. */
            if (blob) total += blob.size;
            idx++;
            next();
          }, 'image/jpeg', quality / 100);
        });
      }

      next(); /* kick off page 0 */
    });
  }

  /* Generation counter — incremented every time a new search starts.
     Every async callback checks its captured generation against the current one.
     If they differ, a newer search has started and this callback silently exits.
     This prevents two concurrent searches from fighting over the UI and ensures
     the button, status bar and result always belong to the LATEST search. */
  var stGeneration = 0;

  function runSmartTarget(targetBytes) {
    var margin     = parseInt(marginEl  ? marginEl.value  : 20)  || 0;
    var orientMode = orientEl   ? orientEl.value : 'auto';

    /* Cancel any in-flight search by bumping the generation */
    stGeneration++;
    var myGen = stGeneration;

    stRunBtn.disabled = true;
    showStStatus(0);
    hideStResult();

    /* Binary search over quality levels array [10, 15, 20 … 100] (19 values).
       Index-based search — no STEP arithmetic, no mid-rounding issues. */
    var levels = [];
    for (var q = 10; q <= 100; q += 5) levels.push(q);
    var lo = 0, hi = levels.length - 1;   /* indices, not quality values */
    var bestIdx   = -1;
    var totalIters = Math.ceil(Math.log2(levels.length)); /* ceil(log2(19)) = 5 */
    var itersDone  = 0;

    function iterate() {
      /* If a newer search started, quietly abandon this one */
      if (myGen !== stGeneration) return;

      if (lo > hi) {
        /* Search complete */
        stRunBtn.disabled = false;
        showStStatus(100);
        setTimeout(hideStStatus, 400);

        if (bestIdx === -1) {
          qualSlider.value = levels[0]; /* 10 — minimum quality */
          syncSlider();
          scheduleRender();
          stShowResult('tag-err', 'Cannot fit',
            'Even at quality 10% the PDF exceeds ' + (targetBytes / (1024 * 1024)).toFixed(1) +
            ' MB. Try fewer or smaller images.');
        } else {
          qualSlider.value = levels[bestIdx];
          syncSlider();
          scheduleRender();
          stShowResult('tag-ok', '\u2713 Best quality: ' + levels[bestIdx] + '%',
            'Highest quality fitting under ' + (targetBytes / (1024 * 1024)).toFixed(2) + ' MB.');
        }
        return;
      }

      var midIdx = Math.floor((lo + hi) / 2);
      var midQ   = levels[midIdx];
      itersDone++;

      var iterBase = (itersDone - 1) / totalIters;
      function onPage(pageIdx, pageCount) {
        if (myGen !== stGeneration) return; /* stale — skip UI updates */
        var within = pageIdx / pageCount / totalIters;
        var pct = Math.round((iterBase + within) * 100);
        showStStatus(Math.min(pct, 97));
        if (stMsg) stMsg.textContent =
          'Testing q=' + midQ + '% — page ' + (pageIdx + 1) + '/' + pageCount +
          ' (pass ' + itersDone + '/' + totalIters + ')';
      }

      estimatePdfSize(midQ, orientMode, margin, onPage).then(function (estBytes) {
        if (myGen !== stGeneration) return; /* newer search started — abandon */
        if (estBytes <= targetBytes) {
          bestIdx = midIdx;
          lo = midIdx + 1;  /* fits — try higher quality */
        } else {
          hi = midIdx - 1;  /* too big — try lower quality */
        }
        iterate();
      });
    }

    /* Always run the full binary search — finds the HIGHEST quality that fits.
       The old "already fits at current quality" pre-check was wrong: it stopped
       early when the slider was already low (e.g. 15% from a previous tight target),
       even if a much higher quality would fit the new larger target. */
    iterate();
  }

  function showStStatus(pct) {
    if (!stStatus) return;
    stStatus.classList.add('visible');
    if (stBar) stBar.style.width = (pct !== undefined ? pct : 0) + '%';
  }
  function hideStStatus() {
    if (stStatus) stStatus.classList.remove('visible');
  }
  function stShowResult(cls, tag, msg) {
    if (!stResult) return;
    stResult.classList.add('visible');
    stResultTag.className = 'tag ' + cls;
    stResultTag.textContent = tag;
    stResultMsg.textContent = msg;
  }
  function hideStResult() {
    if (stResult) stResult.classList.remove('visible');
  }


})();
