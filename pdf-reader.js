/**
 * Built-in Offline PDF Reader for Steven Vocab iOS PWA (v2.0.0).
 * Flat root module using bundled PDF.js 4.10.38 legacy ES module.
 * Supports importing PDFs from iPhone Files app, IndexedDB library with last-page resume,
 * tap-any-word lookup, AI bilingual explanation, US pronunciation, and auto-Book saving.
 */

import * as pdfjsLib from './pdf.min.mjs';
import {
  autoFillWordOnMobile,
  explainWordOnMobile,
  resolveAiProvider,
  speakUsText,
} from './ai-services.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = './pdf.worker.min.mjs';

const DB_NAME = 'steven_ios_pdf_library_v1';
const DB_STORE = 'pdfs';
const META_STORE = 'pdf_meta';
const DB_VERSION = 2;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cleanPdfTitle(name) {
  return String(name || 'Untitled PDF')
    .replace(/\.pdf$/i, '')
    .replace(/[_]+/g, ' ')
    .trim();
}

function toMeta(rec) {
  return {
    id: rec.id,
    name: rec.name,
    size: rec.size,
    pageCount: rec.pageCount,
    lastPage: rec.lastPage,
    addedAt: rec.addedAt,
    updatedAt: rec.updatedAt,
  };
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DB_STORE)) {
        db.createObjectStore(DB_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function listPdfs() {
  try {
    const db = await openDb();
    const metaList = await new Promise((resolve, reject) => {
      const tx = db.transaction(META_STORE, 'readonly');
      const req = tx.objectStore(META_STORE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    if (metaList.length > 0) {
      return metaList.sort((a, b) => (b.updatedAt || b.addedAt || 0) - (a.updatedAt || a.addedAt || 0));
    }
    // One-time migration backfill from v1 pdfs store if meta store is empty
    const backfilled = await new Promise((resolve, reject) => {
      const out = [];
      const tx = db.transaction([DB_STORE, META_STORE], 'readwrite');
      const cursorReq = tx.objectStore(DB_STORE).openCursor();
      cursorReq.onsuccess = () => {
        const cur = cursorReq.result;
        if (cur) {
          const m = toMeta(cur.value);
          out.push(m);
          tx.objectStore(META_STORE).put(m);
          cur.continue();
        }
      };
      tx.oncomplete = () => resolve(out);
      tx.onerror = () => reject(tx.error);
    });
    return backfilled.sort((a, b) => (b.updatedAt || b.addedAt || 0) - (a.updatedAt || a.addedAt || 0));
  } catch {
    return [];
  }
}

async function getPdfRecord(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readonly');
    const req = tx.objectStore(DB_STORE).get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function putPdfRecord(record) {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction([DB_STORE, META_STORE], 'readwrite');
      tx.objectStore(DB_STORE).put(record);
      tx.objectStore(META_STORE).put(toMeta(record));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage quota errors — PDF still opens in memory
  }
}

async function updatePdfMetaPage(id, lastPage) {
  if (!id) return;
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(META_STORE, 'readwrite');
      const store = tx.objectStore(META_STORE);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const m = getReq.result;
        if (m) {
          m.lastPage = lastPage;
          m.updatedAt = Date.now();
          store.put(m);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

async function removePdfRecord(id) {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction([DB_STORE, META_STORE], 'readwrite');
    tx.objectStore(DB_STORE).delete(id);
    tx.objectStore(META_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function createIosPdfReader(containerEl, hooks) {
  let mounted = false;
  let currentPdf = null;
  let currentDoc = null;
  let currentPage = 1;
  let zoomMode = 'fit';
  let scale = 1.0;
  let linkedBookId = '';
  let renderedPages = new Set();
  let renderingPages = new Set();
  let pageObs = null;
  let scrollObs = null;
  let activeLookup = null; // { word, contextSentence, data, ai, loading, aiLoading, saved }
  let lookupSeq = 0;

  let touchStartX = 0;
  let touchStartY = 0;
  let touchMoved = false;

  function ensureShell() {
    if (mounted) return;
    mounted = true;
    containerEl.innerHTML = `
      <div class="pdf-ios-wrap">
        <div class="pdf-ios-toolbar card">
          <div class="pdf-ios-row">
            <button id="iosPdfImportBtn" type="button" class="btn-pill-sm accent">+ Import PDF</button>
            <input id="iosPdfFileInput" type="file" accept=".pdf,application/pdf" class="hidden" />
            <button id="iosPdfLibBtn" type="button" class="btn-pill-sm">📚 Library</button>
            <span id="iosPdfTitle" class="pdf-ios-title">No PDF open</span>
          </div>
          <div id="iosPdfControlsRow" class="pdf-ios-row hidden">
            <div class="pdf-ios-nav">
              <button id="iosPdfPrevBtn" type="button" class="btn-pill-sm">‹</button>
              <input id="iosPdfPageInput" type="number" min="1" value="1" class="pdf-ios-page-in" aria-label="Page number" />
              <span class="pdf-ios-page-of">/ <span id="iosPdfTotalPages">0</span></span>
              <button id="iosPdfNextBtn" type="button" class="btn-pill-sm">›</button>
            </div>
            <div class="pdf-ios-nav">
              <button id="iosPdfZoomOut" type="button" class="btn-pill-sm">−</button>
              <button id="iosPdfZoomFit" type="button" class="btn-pill-sm">Fit</button>
              <button id="iosPdfZoomIn" type="button" class="btn-pill-sm">+</button>
            </div>
          </div>
          <div id="iosPdfBookRow" class="pdf-ios-row hidden">
            <select id="iosPdfBookSelect" class="ios-select pdf-ios-book-sel" aria-label="Save words to Book"></select>
            <button id="iosPdfMakeBookBtn" type="button" class="btn-pill-sm">+ Book</button>
          </div>
        </div>

        <div id="iosPdfLibraryBox" class="card pdf-ios-lib"></div>
        <div id="iosPdfLoading" class="card pdf-ios-loading hidden">Opening PDF…</div>
        <div id="iosPdfPages" class="pdf-ios-pages hidden"></div>
      </div>

      <div id="iosPdfLookupBackdrop" class="sheet-backdrop hidden" role="dialog" aria-modal="true">
        <div id="iosPdfLookupSheet" class="ios-sheet pdf-lookup-sheet">
          <div class="sheet-handle"></div>
          <div id="iosPdfLookupBody" class="sheet-body"></div>
        </div>
      </div>
    `;

    wireEvents();
  }

  function el(id) {
    return containerEl.querySelector(`#${id}`);
  }

  async function refreshBookSelect() {
    const sel = el('iosPdfBookSelect');
    const makeBtn = el('iosPdfMakeBookBtn');
    if (!sel) return;
    const cols = hooks.getCollections() || [];
    sel.innerHTML = [
      `<option value="">📖 Save to: Unassigned</option>`,
      ...cols.map(
        (c) =>
          `<option value="${escapeHtml(c.id)}" ${linkedBookId === c.id ? 'selected' : ''}>${c.type === 'album' ? '🗂 ' : '📖 '}${escapeHtml(c.name)}</option>`
      ),
    ].join('');
    if (currentDoc && makeBtn) {
      const norm = cleanPdfTitle(currentDoc.name).toLowerCase();
      const exists = cols.some((c) => c.normalizedName === norm);
      makeBtn.classList.toggle('hidden', exists);
    }
  }

  async function refreshLibrary() {
    const box = el('iosPdfLibraryBox');
    if (!box) return;
    const list = await listPdfs();
    if (list.length === 0) {
      box.innerHTML = `
        <div style="text-align:center;padding:18px 8px;">
          <div style="font-size:34px;margin-bottom:6px;">📄</div>
          <div style="font-size:16px;font-weight:700;margin-bottom:6px;">Read Any PDF with Steven Vocab</div>
          <div style="font-size:13px;color:var(--text-muted);line-height:1.45;margin-bottom:14px;">
            Import a PDF from your iPhone <strong>Files</strong> app. Tap any word on a page to get instant EN↔VI definitions, AI context, US pronunciation, and 1-tap Save to a Book.
          </div>
          <button id="iosPdfEmptyImportBtn" type="button" class="btn-primary-lg">Choose PDF from Files</button>
        </div>
      `;
      el('iosPdfEmptyImportBtn')?.addEventListener('click', () => {
        const inp = el('iosPdfFileInput');
        inp.value = '';
        inp.click();
      });
      return;
    }

    box.innerHTML = `
      <div class="section-title" style="margin-bottom:8px;">Saved PDFs on This Device (${list.length})</div>
      <div class="pdf-ios-lib-list">
        ${list
          .map((item) => {
            const active = currentDoc?.id === item.id;
            const mb = item.size ? `${(item.size / (1024 * 1024)).toFixed(1)} MB` : '';
            const pg = item.pageCount ? `Page ${item.lastPage || 1} / ${item.pageCount}` : '';
            return `
              <div class="pdf-ios-lib-item ${active ? 'active' : ''}" data-open-pdf="${escapeHtml(item.id)}">
                <div style="min-width:0;flex:1;">
                  <div class="pdf-ios-lib-name">📄 ${escapeHtml(cleanPdfTitle(item.name))}</div>
                  <div class="pdf-ios-lib-meta">${[pg, mb].filter(Boolean).join(' • ')}</div>
                </div>
                <button type="button" class="pdf-ios-del" data-del-pdf="${escapeHtml(item.id)}" aria-label="Remove PDF">✕</button>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  async function renderPage(num, wrap) {
    if (!currentPdf || renderedPages.has(num) || renderingPages.has(num)) return;
    renderingPages.add(num);
    try {
      const page = await currentPdf.getPage(num);
      const viewport = page.getViewport({ scale });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      wrap.style.width = `${Math.floor(viewport.width)}px`;
      wrap.style.height = `${Math.floor(viewport.height)}px`;
      wrap.style.setProperty('--scale-factor', String(viewport.scale));

      let canvas = wrap.querySelector('canvas');
      if (!canvas) {
        canvas = document.createElement('canvas');
        wrap.prepend(canvas);
      }
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;

      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      await page.render({ canvasContext: ctx, viewport }).promise;

      let textDiv = wrap.querySelector('.textLayer');
      if (textDiv) textDiv.remove();
      textDiv = document.createElement('div');
      textDiv.className = 'textLayer';
      textDiv.style.setProperty('--scale-factor', String(viewport.scale));
      wrap.appendChild(textDiv);

      const tl = new pdfjsLib.TextLayer({
        textContentSource: page.streamTextContent(),
        container: textDiv,
        viewport,
      });
      await tl.render();
      renderedPages.add(num);
    } catch {
      // ignore transient page render errors
    } finally {
      renderingPages.delete(num);
    }
  }

  async function rebuildPages(targetPage = 1) {
    if (!currentPdf) return;
    if (pageObs) pageObs.disconnect();
    if (scrollObs) scrollObs.disconnect();
    renderedPages.clear();
    renderingPages.clear();

    const pagesEl = el('iosPdfPages');
    pagesEl.innerHTML = '';

    const p1 = await currentPdf.getPage(1);
    const baseVp = p1.getViewport({ scale: 1 });
    if (zoomMode === 'fit') {
      const avail = Math.max(280, Math.min(760, (pagesEl.clientWidth || window.innerWidth) - 8));
      scale = Math.max(0.45, Math.min(2.2, avail / baseVp.width));
    }
    el('iosPdfZoomFit').textContent = zoomMode === 'fit' ? 'Fit' : `${Math.round(scale * 100)}%`;

    const estW = Math.floor(baseVp.width * scale);
    const estH = Math.floor(baseVp.height * scale);

    const frag = document.createDocumentFragment();
    for (let i = 1; i <= currentPdf.numPages; i++) {
      const wrap = document.createElement('div');
      wrap.className = 'pdf-ios-page-wrap';
      wrap.dataset.pageNum = String(i);
      wrap.style.width = `${estW}px`;
      wrap.style.height = `${estH}px`;
      wrap.innerHTML = `<span class="pdf-ios-badge">${i} / ${currentPdf.numPages}</span>`;
      frag.appendChild(wrap);
    }
    pagesEl.appendChild(frag);

    pageObs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const n = Number(entry.target.dataset.pageNum);
            if (n) renderPage(n, entry.target);
          }
        }
      },
      { rootMargin: '500px 0px' }
    );

    let saveTimer = null;
    scrollObs = new IntersectionObserver(
      (entries) => {
        let best = null;
        for (const entry of entries) {
          if (entry.isIntersecting && (!best || entry.intersectionRatio > best.intersectionRatio)) {
            best = entry;
          }
        }
        if (best) {
          const n = Number(best.target.dataset.pageNum);
          if (n && n !== currentPage) {
            currentPage = n;
            el('iosPdfPageInput').value = String(n);
            clearTimeout(saveTimer);
            saveTimer = setTimeout(() => {
              if (currentDoc?.id) {
                currentDoc.lastPage = n;
                updatePdfMetaPage(currentDoc.id, n);
              }
            }, 600);
          }
        }
      },
      { threshold: [0.25, 0.55] }
    );

    pagesEl.querySelectorAll('.pdf-ios-page-wrap').forEach((w) => {
      pageObs.observe(w);
      scrollObs.observe(w);
    });

    if (targetPage > 1 && targetPage <= currentPdf.numPages) {
      jumpToPage(targetPage, 'auto');
    } else {
      const first = pagesEl.querySelector('[data-page-num="1"]');
      if (first) renderPage(1, first);
    }
  }

  function jumpToPage(num, behavior = 'smooth') {
    if (!currentPdf) return;
    const clamped = Math.max(1, Math.min(currentPdf.numPages, Math.floor(Number(num) || 1)));
    currentPage = clamped;
    el('iosPdfPageInput').value = String(clamped);
    const target = el('iosPdfPages')?.querySelector(`[data-page-num="${clamped}"]`);
    if (target) {
      target.scrollIntoView({ behavior, block: 'start' });
      renderPage(clamped, target);
    }
  }

  async function openBuffer(arrayBuffer, meta) {
    el('iosPdfLibraryBox').classList.add('hidden');
    el('iosPdfPages').classList.add('hidden');
    el('iosPdfLoading').classList.remove('hidden');
    el('iosPdfLoading').textContent = `Opening "${cleanPdfTitle(meta.name)}"…`;

    try {
      if (currentPdf) {
        await currentPdf.destroy().catch(() => {});
        currentPdf = null;
      }
      const copy = arrayBuffer.slice(0);
      currentPdf = await pdfjsLib.getDocument({ data: new Uint8Array(copy) }).promise;
      const now = Date.now();
      currentDoc = {
        id: meta.id || `ios-pdf-${now}-${Math.random().toString(36).slice(2, 6)}`,
        name: meta.name || 'Document.pdf',
        size: arrayBuffer.byteLength,
        pageCount: currentPdf.numPages,
        lastPage: Math.max(1, Math.min(currentPdf.numPages, Number(meta.lastPage) || 1)),
        addedAt: meta.addedAt || now,
        updatedAt: now,
        data: arrayBuffer,
      };
      await putPdfRecord(currentDoc);

      const title = cleanPdfTitle(currentDoc.name);
      el('iosPdfTitle').textContent = title;
      el('iosPdfTotalPages').textContent = String(currentPdf.numPages);
      el('iosPdfPageInput').max = String(currentPdf.numPages);
      el('iosPdfPageInput').value = String(currentDoc.lastPage);
      el('iosPdfControlsRow').classList.remove('hidden');
      el('iosPdfBookRow').classList.remove('hidden');
      el('iosPdfLoading').classList.add('hidden');
      el('iosPdfPages').classList.remove('hidden');

      await Promise.all([refreshBookSelect(), refreshLibrary()]);
      await rebuildPages(currentDoc.lastPage);
      hooks.showToast(`Opened "${title}" (${currentPdf.numPages}p) — tap any word!`);
    } catch (err) {
      el('iosPdfLoading').classList.add('hidden');
      el('iosPdfLibraryBox').classList.remove('hidden');
      hooks.showToast(err?.message || 'Could not open PDF.');
    }
  }

  // --- Tap-a-Word Lookup Bottom Sheet ---
  function extractTappedWord(clientX, clientY) {
    let textNode = null;
    let offset = 0;
    try {
      if (typeof document.caretRangeFromPoint === 'function') {
        const r = document.caretRangeFromPoint(clientX, clientY);
        if (r?.startContainer?.nodeType === Node.TEXT_NODE) {
          textNode = r.startContainer;
          offset = r.startOffset;
        }
      } else if (typeof document.caretPositionFromPoint === 'function') {
        const pos = document.caretPositionFromPoint(clientX, clientY);
        if (pos?.offsetNode?.nodeType === Node.TEXT_NODE) {
          textNode = pos.offsetNode;
          offset = pos.offset;
        }
      }
    } catch {
      return null;
    }
    if (!textNode) return null;
    const textLayer = textNode.parentElement?.closest?.('.textLayer');
    if (!textLayer) return null;

    const raw = textNode.nodeValue || '';
    const isWordCh = (c) => /[A-Za-z'’-]/.test(c);
    let idx = offset;
    if (idx === raw.length || !isWordCh(raw[idx])) {
      if (idx > 0 && isWordCh(raw[idx - 1])) idx -= 1;
      else return null;
    }
    let s = idx;
    let e = idx;
    while (s > 0 && isWordCh(raw[s - 1])) s -= 1;
    while (e < raw.length && isWordCh(raw[e])) e += 1;
    const word = raw.slice(s, e).replace(/^['’-]+|['’-]+$/g, '').trim();
    if (word.length < 2 || !/[A-Za-z]/.test(word)) return null;

    // Extract nearby context from surrounding spans in the textLayer
    const allSpans = Array.from(textLayer.querySelectorAll('span'));
    const curSpan = textNode.parentElement?.closest?.('span');
    const posIdx = allSpans.indexOf(curSpan);
    const slice =
      posIdx >= 0
        ? allSpans.slice(Math.max(0, posIdx - 6), Math.min(allSpans.length, posIdx + 8))
        : [];
    const contextSentence = slice
      .map((sp) => sp.textContent || '')
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 220);

    return { word, contextSentence };
  }

  function renderLookupSheet() {
    const backdrop = el('iosPdfLookupBackdrop');
    const body = el('iosPdfLookupBody');
    if (!activeLookup) {
      backdrop.classList.add('hidden');
      return;
    }
    backdrop.classList.remove('hidden');
    const st = activeLookup;
    const curSettings = hooks.getSettings() || {};
    const gImgUrl = `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(st.word)}`;
    const enDef = st.ai?.simpleDef || st.data?.definition || '';
    const collocs = Array.isArray(st.ai?.collocations) ? st.ai.collocations : [];
    const viMean = st.ai?.viMean || st.data?.vietnamese || '';
    const inCtx = st.ai?.inCtx || '';
    const viCtx = st.ai?.viCtx || '';
    const example = st.ai?.exampleSent || st.data?.example || '';

    const enBlock =
      enDef || collocs.length || example
        ? `<div class="pdf-card-block amber">
            <div class="pdf-card-lbl">Simple English Definition</div>
            ${enDef ? `<div>${escapeHtml(enDef)}</div>` : ''}
            ${
              collocs.length
                ? `<div class="lookup-chip-row">${collocs
                    .map((c) => `<span class="colloc-chip">${escapeHtml(c)}</span>`)
                    .join('')}</div>`
                : ''
            }
            ${example ? `<div style="margin-top:4px;font-style:italic;opacity:0.9;">"${escapeHtml(example)}"</div>` : ''}
          </div>`
        : '';
    const ctxBlock = inCtx
      ? `<div class="pdf-card-block sky">
          <div class="pdf-card-lbl">In This Context</div>
          <div>${escapeHtml(inCtx)}</div>
        </div>`
      : '';
    const viBlock =
      viMean || viCtx
        ? `<div class="pdf-card-block emerald">
            <div class="pdf-card-lbl">Tiếng Việt</div>
            ${viMean ? `<div style="font-weight:700;">${escapeHtml(viMean)}</div>` : ''}
            ${viCtx ? `<div style="margin-top:3px;">${escapeHtml(viCtx)}</div>` : ''}
          </div>`
        : '';
    const orderedBlocks = (
      (curSettings.langOrder || 'en-first') === 'en-first'
        ? [enBlock, ctxBlock, viBlock]
        : [viBlock, enBlock, ctxBlock]
    )
      .filter(Boolean)
      .join('');

    body.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
        <div>
          <div style="font-size:20px;font-weight:800;color:var(--text-strong);">${escapeHtml(st.word)}</div>
          <div style="font-size:12px;color:var(--text-muted);">
            ${escapeHtml(st.data?.phonetic || '')} ${st.data?.partOfSpeech ? `• ${escapeHtml(st.data.partOfSpeech)}` : ''}
          </div>
        </div>
        <div style="display:flex;gap:6px;">
          <button id="iosPdfSpeakBtn" type="button" class="btn-pill-sm accent">🔊 US</button>
          <a href="${escapeHtml(gImgUrl)}" target="_blank" rel="noopener noreferrer" class="btn-pill-sm" style="text-decoration:none;">🖼 Images</a>
          <button id="iosPdfCloseLookupBtn" type="button" class="btn-pill-sm">✕</button>
        </div>
      </div>

      ${st.loading ? `<div style="font-size:13px;color:var(--text-muted);padding:10px 0;">Looking up "${escapeHtml(st.word)}"…</div>` : ''}
      ${orderedBlocks}
      ${st.aiLoading ? `<div style="font-size:12px;color:var(--text-muted);margin-top:4px;">✨ Generating contextual AI explanation…</div>` : ''}

      <div style="display:flex;gap:8px;margin-top:12px;">
        <button id="iosPdfSaveWordBtn" type="button" class="btn-primary-lg" style="flex:1;" ${st.saved ? 'disabled' : ''}>
          ${st.saved ? 'Saved to Vocabulary ✓' : '+ Save Word'}
        </button>
      </div>
    `;

    el('iosPdfCloseLookupBtn')?.addEventListener('click', closeLookupSheet);
    el('iosPdfSpeakBtn')?.addEventListener('click', async () => {
      const res = await speakUsText(st.word, st.data?.audioUrl || '', hooks.getSettings());
      if (!res?.ok && res?.error) hooks.showToast(res.error);
    });
    el('iosPdfSaveWordBtn')?.addEventListener('click', () => {
      if (st.saved) return;
      hooks.saveWord({
        word: st.word,
        phonetic: st.data?.phonetic || '',
        partOfSpeech: st.data?.partOfSpeech || '',
        definition: enDef,
        vietnamese: viMean,
        contextSentence: st.contextSentence || '',
        sourceTitle: currentDoc ? cleanPdfTitle(currentDoc.name) : 'PDF Reader',
        audioUrl: st.data?.audioUrl || '',
        collectionId: linkedBookId || '',
        structuredExplanation: st.ai?.ok
          ? {
              simpleDef: st.ai.simpleDef,
              collocations: st.ai.collocations || [],
              inCtx: st.ai.inCtx,
              viMean: st.ai.viMean,
              viCtx: st.ai.viCtx,
              exampleSent: st.ai.exampleSent,
            }
          : null,
      });
      st.saved = true;
      renderLookupSheet();
      hooks.showToast(`Saved "${st.word}" ✓`);
    });
  }

  function closeLookupSheet() {
    activeLookup = null;
    renderLookupSheet();
  }

  async function openWordLookup(word, contextSentence) {
    lookupSeq += 1;
    const seq = lookupSeq;
    const vocab = hooks.getVocabulary() || [];
    const alreadySaved = vocab.some((v) => v.normalizedKey === word.toLowerCase());
    const curSettings = hooks.getSettings();
    const hasAi = Boolean(resolveAiProvider(curSettings));
    activeLookup = {
      word,
      contextSentence,
      data: null,
      ai: null,
      loading: true,
      aiLoading: hasAi,
      saved: alreadySaved,
    };
    renderLookupSheet();

    const dictPromise = autoFillWordOnMobile(word)
      .then((dictData) => {
        if (seq !== lookupSeq || !activeLookup) return;
        activeLookup.data = dictData;
        activeLookup.loading = false;
        renderLookupSheet();
      })
      .catch(() => {
        if (seq !== lookupSeq || !activeLookup) return;
        activeLookup.loading = false;
        renderLookupSheet();
      });

    const aiPromise = hasAi
      ? explainWordOnMobile({ word, contextSentence }, curSettings)
          .then((aiRes) => {
            if (seq !== lookupSeq || !activeLookup) return;
            activeLookup.aiLoading = false;
            if (aiRes?.ok) activeLookup.ai = aiRes;
            renderLookupSheet();
          })
          .catch(() => {
            if (seq !== lookupSeq || !activeLookup) return;
            activeLookup.aiLoading = false;
            renderLookupSheet();
          })
      : Promise.resolve();

    await Promise.all([dictPromise, aiPromise]);
  }

  function wireEvents() {
    el('iosPdfImportBtn').addEventListener('click', () => {
      const inp = el('iosPdfFileInput');
      inp.value = '';
      inp.click();
    });

    el('iosPdfFileInput').addEventListener('change', async () => {
      const f = el('iosPdfFileInput').files?.[0];
      if (!f) return;
      const buf = await f.arrayBuffer();
      await openBuffer(buf, { name: f.name, lastPage: 1 });
    });

    el('iosPdfLibBtn').addEventListener('click', async () => {
      await refreshLibrary();
      el('iosPdfLibraryBox').classList.toggle('hidden');
    });

    el('iosPdfLibraryBox').addEventListener('click', async (e) => {
      const del = e.target.closest('[data-del-pdf]');
      if (del) {
        e.stopPropagation();
        await removePdfRecord(del.dataset.delPdf);
        await refreshLibrary();
        hooks.showToast('Removed PDF');
        return;
      }
      const row = e.target.closest('[data-open-pdf]');
      if (!row) return;
      const pdfId = row.dataset.openPdf;
      const [rec, metaList] = await Promise.all([getPdfRecord(pdfId), listPdfs()]);
      if (rec?.data) {
        const meta = metaList.find((m) => m.id === pdfId);
        await openBuffer(rec.data, { ...rec, lastPage: meta?.lastPage || rec.lastPage || 1 });
      }
    });

    el('iosPdfPrevBtn').addEventListener('click', () => jumpToPage(currentPage - 1));
    el('iosPdfNextBtn').addEventListener('click', () => jumpToPage(currentPage + 1));
    el('iosPdfPageInput').addEventListener('change', () => jumpToPage(el('iosPdfPageInput').value));

    el('iosPdfZoomOut').addEventListener('click', () => {
      if (!currentPdf) return;
      zoomMode = 'custom';
      scale = Math.max(0.5, Math.round((scale - 0.15) * 100) / 100);
      rebuildPages(currentPage);
    });
    el('iosPdfZoomIn').addEventListener('click', () => {
      if (!currentPdf) return;
      zoomMode = 'custom';
      scale = Math.min(2.4, Math.round((scale + 0.15) * 100) / 100);
      rebuildPages(currentPage);
    });
    el('iosPdfZoomFit').addEventListener('click', () => {
      if (!currentPdf) return;
      zoomMode = 'fit';
      rebuildPages(currentPage);
    });

    el('iosPdfBookSelect').addEventListener('change', () => {
      linkedBookId = el('iosPdfBookSelect').value || '';
    });

    el('iosPdfMakeBookBtn').addEventListener('click', async () => {
      if (!currentDoc) return;
      const col = hooks.createCollection({
        name: cleanPdfTitle(currentDoc.name).slice(0, 60),
        type: 'book',
        tags: ['Study'],
      });
      if (col?.id) {
        linkedBookId = col.id;
        await refreshBookSelect();
        hooks.showToast(`Created Book "${col.name}" ✓`);
      }
    });

    // Tap word on PDF textLayer (ignore drags/scrolls)
    const pagesEl = el('iosPdfPages');
    pagesEl.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length !== 1) return;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
        touchMoved = false;
      },
      { passive: true }
    );
    pagesEl.addEventListener(
      'touchmove',
      (e) => {
        if (touchMoved || e.touches.length !== 1) return;
        if (
          Math.hypot(e.touches[0].clientX - touchStartX, e.touches[0].clientY - touchStartY) > 10
        ) {
          touchMoved = true;
        }
      },
      { passive: true }
    );
    pagesEl.addEventListener('click', (e) => {
      if (touchMoved) return;
      const sel = window.getSelection();
      const selected = String(sel?.toString() || '').trim().replace(/\s+/g, ' ');
      if (selected && selected.length <= 60 && /[A-Za-z]/.test(selected)) {
        openWordLookup(selected, '');
        return;
      }
      const hit = extractTappedWord(e.clientX, e.clientY);
      if (hit) openWordLookup(hit.word, hit.contextSentence);
    });

    // Scroll-safe swipe down or tap backdrop to dismiss lookup sheet
    const backdrop = el('iosPdfLookupBackdrop');
    const sheet = el('iosPdfLookupSheet');
    const lookupBody = el('iosPdfLookupBody');
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeLookupSheet();
    });
    let sheetStartY = 0;
    let canSwipeDismiss = false;
    sheet.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length !== 1) return;
        sheetStartY = e.touches[0].clientY;
        const onHandle = Boolean(e.target.closest?.('.sheet-handle'));
        canSwipeDismiss = onHandle || (lookupBody?.scrollTop || 0) <= 0;
      },
      { passive: true }
    );
    sheet.addEventListener(
      'touchend',
      (e) => {
        if (!canSwipeDismiss) return;
        const endY = e.changedTouches?.[0]?.clientY || 0;
        if (endY - sheetStartY > 65) closeLookupSheet();
      },
      { passive: true }
    );

    // Refit pages cleanly on iPhone rotation or resize
    let refitTimer = null;
    window.addEventListener('resize', () => {
      if (!currentPdf || zoomMode !== 'fit') return;
      clearTimeout(refitTimer);
      refitTimer = setTimeout(() => rebuildPages(currentPage), 240);
    });
  }

  return {
    async render() {
      ensureShell();
      if (!linkedBookId) {
        linkedBookId = hooks.getSettings()?.activeCollectionId || '';
      }
      await Promise.all([refreshLibrary(), refreshBookSelect()]);
    },
  };
}
