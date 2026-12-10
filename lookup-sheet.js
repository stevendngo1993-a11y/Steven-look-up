/**
 * Instant Word & Phrase Lookup Sheet for Steven Vocab iOS PWA (v2.1.0).
 * Flat root module with:
 * - Instant Free Dictionary (IPA, POS, US audio MP3, extra senses, synonyms) + EN->VI translation
 * - Full 3-Card Bilingual AI Explanation (OpenAI, Groq, xAI Grok, Gemini) respecting EN/VI order
 * - Click-to-Lookup Chain Lookup inside definitions/examples + Back button
 * - US API TTS playback (OpenAI/Groq/ElevenLabs) or US dictionary MP3 (zero Google/browser speech)
 * - 1-tap Google Pictures link
 * - Active Book / Album picker + 1-tap Save Word (syncs via Private GitHub Gist)
 * - Recent Lookups history + swipe-down to dismiss
 */

import {
  autoFillWordOnMobile,
  explainWordOnMobile,
  resolveAiProvider,
  speakUsText,
} from './ai-services.js';
import {
  addRecentLookup,
  clearRecentLookups,
  getRecentLookups,
  normalizeWordKey,
} from './store.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Wraps English words (>= 2 letters) in clickable chain-lookup spans while preserving punctuation.
 */
function linkifyEnglish(text, skipWord = '') {
  const skip = normalizeWordKey(skipWord);
  const safe = escapeHtml(text);
  return safe.replace(/\b([A-Za-z][A-Za-z'’-]{1,})\b/g, (match) => {
    const clean = match.replace(/^['’-]+|['’-]+$/g, '');
    if (clean.length < 2 || clean.toLowerCase() === skip) return match;
    return `<span class="lookup-chain-word" data-chain="${escapeHtml(clean)}">${match}</span>`;
  });
}

export function createIosLookupSheet(hooks) {
  const backdrop = document.getElementById('lookupSheetBackdrop');
  const sheet = document.getElementById('lookupSheet');
  const handleEl = document.getElementById('lookupSheetHandle');
  const headerEl = document.getElementById('lookupSheetHeader');
  const backBtn = document.getElementById('lookupBackBtn');
  const closeBtn = document.getElementById('closeLookupSheetBtn');
  const form = document.getElementById('lookupSearchForm');
  const queryInput = document.getElementById('lookupQueryInput');
  const clearInputBtn = document.getElementById('lookupClearInputBtn');
  const ctxToggleBtn = document.getElementById('lookupCtxToggleBtn');
  const ctxWrap = document.getElementById('lookupCtxWrap');
  const ctxInput = document.getElementById('lookupCtxInput');
  const bodyEl = document.getElementById('lookupSheetBody');
  const footerEl = document.getElementById('lookupSheetFooter');
  const bookSelect = document.getElementById('lookupBookSelect');
  const saveBtn = document.getElementById('lookupSaveBtn');
  const editSavedBtn = document.getElementById('lookupEditSavedBtn');

  let state = null; // { word, contextSentence, dict, ai, dictLoading, aiLoading, error }
  let historyStack = []; // chain-lookup stack of { word, contextSentence }
  let seq = 0;

  function findSaved(word) {
    const key = normalizeWordKey(word);
    if (!key) return null;
    return (
      (hooks.getVocabulary() || []).find(
        (v) => (v.normalizedKey || normalizeWordKey(v.word)) === key
      ) || null
    );
  }

  function populateBookSelect() {
    if (!bookSelect) return;
    const cols = hooks.getCollections() || [];
    const activeId = hooks.getSettings()?.activeCollectionId || '';
    bookSelect.innerHTML = [
      `<option value="">📖 Save to: Unassigned</option>`,
      ...cols.map(
        (c) =>
          `<option value="${escapeHtml(c.id)}" ${activeId === c.id ? 'selected' : ''}>${
            c.type === 'album' ? '🗂 ' : '📖 '
          }${escapeHtml(c.name)}</option>`
      ),
    ].join('');
  }

  function renderFooter() {
    if (!state || !state.word) {
      footerEl.classList.add('hidden');
      return;
    }
    footerEl.classList.remove('hidden');
    populateBookSelect();
    const existing = findSaved(state.word);
    if (existing) {
      saveBtn.textContent = 'Saved ✓';
      saveBtn.disabled = true;
      editSavedBtn.classList.remove('hidden');
    } else {
      saveBtn.textContent = '+ Save Word';
      saveBtn.disabled = false;
      editSavedBtn.classList.add('hidden');
    }
  }

  function renderRecentSection() {
    const recents = getRecentLookups();
    if (recents.length === 0) {
      return `
        <div class="lookup-empty">
          <div class="lookup-empty-icon">🔍</div>
          <div class="lookup-empty-title">Instant EN ↔ VI Word Lookup</div>
          <div class="lookup-empty-desc">
            Type any English word, phrasal verb, or idiom above to get pronunciation, 3-card AI explanations, Vietnamese nuance, and 1-tap Save to your vocabulary.
          </div>
        </div>
      `;
    }
    return `
      <div class="lookup-recent-head">
        <span class="field-label">Recent Lookups (${recents.length})</span>
        <button type="button" id="lookupClearRecentBtn" class="btn-link-muted">Clear</button>
      </div>
      <div class="lookup-recent-list">
        ${recents
          .map(
            (r) => `
          <button type="button" class="lookup-recent-row" data-recent-word="${escapeHtml(r.word)}">
            <span class="lookup-recent-word">${escapeHtml(r.word)}</span>
            ${r.vietnamese ? `<span class="lookup-recent-vi">${escapeHtml(r.vietnamese)}</span>` : ''}
          </button>
        `
          )
          .join('')}
      </div>
    `;
  }

  function renderBody() {
    backBtn.classList.toggle('hidden', historyStack.length === 0);
    clearInputBtn.classList.toggle('hidden', !queryInput.value.trim());

    if (!state) {
      bodyEl.innerHTML = renderRecentSection();
      renderFooter();
      return;
    }

    const st = state;
    const settings = hooks.getSettings() || {};
    const existing = findSaved(st.word);
    const phonetic = st.dict?.phonetic || existing?.phonetic || '';
    const pos = st.dict?.partOfSpeech || existing?.partOfSpeech || '';
    const enDef = st.ai?.simpleDef || st.dict?.definition || existing?.definition || '';
    const collocs = Array.isArray(st.ai?.collocations) ? st.ai.collocations : [];
    const inCtx = st.ai?.inCtx || '';
    const viMean = st.ai?.viMean || st.dict?.vietnamese || existing?.vietnamese || '';
    const viCtx = st.ai?.viCtx || '';
    const example = st.ai?.exampleSent || st.dict?.example || '';
    const extraMeanings = Array.isArray(st.dict?.extraMeanings) ? st.dict.extraMeanings : [];
    const synonyms = Array.isArray(st.dict?.synonyms) ? st.dict.synonyms : [];
    const gImgUrl = `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(st.word)}`;
    const hasAi = Boolean(resolveAiProvider(settings));

    // Build 3-card blocks respecting user's EN-first or VI-first language order
    const enCardHtml =
      enDef || collocs.length || example
        ? `
        <div class="pdf-card-block amber">
          <div class="pdf-card-lbl">Simple English Definition</div>
          ${enDef ? `<div class="lookup-card-text">${linkifyEnglish(enDef, st.word)}</div>` : ''}
          ${
            collocs.length
              ? `<div class="lookup-chip-row">
                  ${collocs
                    .map(
                      (c) =>
                        `<button type="button" class="colloc-chip" data-chain="${escapeHtml(c)}">${escapeHtml(c)}</button>`
                    )
                    .join('')}
                </div>`
              : ''
          }
          ${
            example
              ? `<div class="lookup-example-row">
                  <span class="lookup-example-text">“${linkifyEnglish(example, st.word)}”</span>
                  <button type="button" class="lookup-mini-speak" data-speak-example="1" aria-label="Play example">🔊</button>
                </div>`
              : ''
          }
        </div>
      `
        : '';

    const ctxCardHtml = inCtx
      ? `
        <div class="pdf-card-block sky">
          <div class="pdf-card-lbl">${st.contextSentence ? 'In This Context' : 'Everyday Usage'}</div>
          <div class="lookup-card-text">${linkifyEnglish(inCtx, st.word)}</div>
        </div>
      `
      : '';

    const viCardHtml =
      viMean || viCtx
        ? `
        <div class="pdf-card-block emerald">
          <div class="pdf-card-lbl">Tiếng Việt</div>
          ${viMean ? `<div class="lookup-vi-main">${escapeHtml(viMean)}</div>` : ''}
          ${viCtx ? `<div class="lookup-vi-sub">${escapeHtml(viCtx)}</div>` : ''}
        </div>
      `
        : '';

    const isEnFirst = (settings.langOrder || 'en-first') === 'en-first';
    const orderedCards = (isEnFirst ? [enCardHtml, ctxCardHtml, viCardHtml] : [viCardHtml, enCardHtml, ctxCardHtml])
      .filter(Boolean)
      .join('');

    const extraDictHtml =
      !st.ai?.ok && (extraMeanings.length || synonyms.length)
        ? `
        <div class="lookup-extra-box">
          ${
            extraMeanings.length
              ? `<div class="pdf-card-lbl" style="color:var(--text-muted);">More Meanings</div>
                 ${extraMeanings
                   .map(
                     (m) => `
                   <div class="lookup-extra-item">
                     ${m.partOfSpeech ? `<span class="lookup-pos-tag">${escapeHtml(m.partOfSpeech)}</span>` : ''}
                     <span>${linkifyEnglish(m.definition, st.word)}</span>
                   </div>
                 `
                   )
                   .join('')}`
              : ''
          }
          ${
            synonyms.length
              ? `<div class="lookup-chip-row" style="margin-top:8px;">
                  ${synonyms
                    .map(
                      (s) =>
                        `<button type="button" class="chip" data-chain="${escapeHtml(s)}">${escapeHtml(s)}</button>`
                    )
                    .join('')}
                </div>`
              : ''
          }
        </div>
      `
        : '';

    const aiStatusHtml = st.aiLoading
      ? `<div class="lookup-status-pill">✨ Generating bilingual AI explanation…</div>`
      : st.ai?.providerLabel
        ? `<div class="lookup-provider-note">✨ ${escapeHtml(st.ai.providerLabel)} • Tap any word to chain-lookup</div>`
        : !hasAi && !st.dictLoading
          ? `<div class="lookup-ai-nudge">
               <span>Want rich 3-card AI explanations &amp; collocations?</span>
               <button type="button" id="lookupGoSettingsBtn" class="btn-link-accent">Add API key in Sync →</button>
             </div>`
          : st.ai?.error
            ? `<div class="lookup-provider-note" style="color:var(--danger-text);">AI note: ${escapeHtml(st.ai.error)}</div>`
            : '';

    const notFoundHtml =
      !st.dictLoading && !st.aiLoading && !orderedCards
        ? `<div class="lookup-empty" style="padding:18px 8px;">
             <div class="lookup-empty-title">No quick definition found</div>
             <div class="lookup-empty-desc">Check the spelling or add an AI API key in Sync &amp; Settings to explain any phrase, slang, or full sentence.</div>
           </div>`
        : '';

    bodyEl.innerHTML = `
      <div class="lookup-word-head">
        <div class="lookup-word-meta">
          <div class="lookup-word-title-row">
            <span class="lookup-word-text">${escapeHtml(st.word)}</span>
            ${existing ? `<span class="mastery-badge mastery-${escapeHtml(existing.mastery || 'new')}">Saved</span>` : ''}
          </div>
          <div class="lookup-word-sub">
            ${phonetic ? `<span class="phonetic-pill">${escapeHtml(phonetic)}</span>` : ''}
            ${pos ? `<span class="lookup-pos-text">${escapeHtml(pos)}</span>` : ''}
          </div>
        </div>
        <div class="lookup-word-actions">
          <button type="button" id="lookupSpeakBtn" class="btn-pill-sm accent">🔊 US</button>
          <a href="${escapeHtml(gImgUrl)}" target="_blank" rel="noopener noreferrer" class="btn-pill-sm" style="text-decoration:none;">🖼 Images</a>
        </div>
      </div>

      ${
        st.contextSentence
          ? `<div class="block-context" style="margin-bottom:4px;">“${escapeHtml(st.contextSentence)}”</div>`
          : ''
      }

      ${st.dictLoading ? `<div class="lookup-status-pill">Looking up “${escapeHtml(st.word)}”…</div>` : ''}
      ${orderedCards}
      ${extraDictHtml}
      ${notFoundHtml}
      ${aiStatusHtml}
    `;

    renderFooter();
  }

  async function runLookup(rawWord, contextSentence = '', { pushHistory = false } = {}) {
    const cleanWord = String(rawWord || '').trim().replace(/\s+/g, ' ');
    if (!cleanWord) return;
    const cleanCtx = String(contextSentence || '').trim();

    if (pushHistory && state?.word && normalizeWordKey(state.word) !== normalizeWordKey(cleanWord)) {
      historyStack.push({ word: state.word, contextSentence: state.contextSentence || '' });
      if (historyStack.length > 12) historyStack.shift();
    }

    seq += 1;
    const mySeq = seq;
    queryInput.value = cleanWord;
    if (cleanCtx) {
      ctxInput.value = cleanCtx;
      ctxWrap.classList.remove('hidden');
      ctxToggleBtn.textContent = '− Context';
    }

    const curSettings = hooks.getSettings() || {};
    const hasAi = Boolean(resolveAiProvider(curSettings));

    state = {
      word: cleanWord,
      contextSentence: cleanCtx,
      dict: null,
      ai: null,
      dictLoading: true,
      aiLoading: hasAi,
      error: '',
    };
    renderBody();
    bodyEl.scrollTop = 0;

    // Fire dictionary + AI in parallel for snappy iPhone responsiveness!
    const dictPromise = autoFillWordOnMobile(cleanWord)
      .then((res) => {
        if (mySeq !== seq || !state) return;
        state.dict = res?.ok ? res : null;
        state.dictLoading = false;
        addRecentLookup(cleanWord, state.ai?.viMean || state.dict?.vietnamese || '');
        hooks.onRecentChange?.();
        renderBody();
      })
      .catch(() => {
        if (mySeq !== seq || !state) return;
        state.dictLoading = false;
        renderBody();
      });

    const aiPromise = hasAi
      ? explainWordOnMobile({ word: cleanWord, contextSentence: cleanCtx }, curSettings)
          .then((res) => {
            if (mySeq !== seq || !state) return;
            state.aiLoading = false;
            state.ai = res || null;
            if (res?.viMean) {
              addRecentLookup(cleanWord, res.viMean);
              hooks.onRecentChange?.();
            }
            renderBody();
          })
          .catch(() => {
            if (mySeq !== seq || !state) return;
            state.aiLoading = false;
            renderBody();
          })
      : Promise.resolve();

    await Promise.all([dictPromise, aiPromise]);
  }

  function open(initialWord = '', initialContext = '') {
    backdrop.classList.remove('hidden');
    populateBookSelect();
    const clean = String(initialWord || '').trim();
    if (clean) {
      historyStack = [];
      runLookup(clean, initialContext || '');
    } else {
      state = null;
      historyStack = [];
      queryInput.value = '';
      ctxInput.value = '';
      ctxWrap.classList.add('hidden');
      ctxToggleBtn.textContent = '+ Context';
      renderBody();
      setTimeout(() => queryInput.focus(), 60);
    }
  }

  function close() {
    backdrop.classList.add('hidden');
    queryInput.blur();
    ctxInput.blur();
  }

  // --- Wire Events ---
  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  backBtn.addEventListener('click', () => {
    const prev = historyStack.pop();
    if (prev) runLookup(prev.word, prev.contextSentence, { pushHistory: false });
  });

  queryInput.addEventListener('input', () => {
    clearInputBtn.classList.toggle('hidden', !queryInput.value.trim());
  });

  clearInputBtn.addEventListener('click', () => {
    queryInput.value = '';
    state = null;
    historyStack = [];
    renderBody();
    queryInput.focus();
  });

  ctxToggleBtn.addEventListener('click', () => {
    const isHidden = ctxWrap.classList.toggle('hidden');
    ctxToggleBtn.textContent = isHidden ? '+ Context' : '− Context';
    if (!isHidden) ctxInput.focus();
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = queryInput.value.trim();
    if (!q) {
      queryInput.focus();
      return;
    }
    queryInput.blur();
    ctxInput.blur();
    historyStack = [];
    runLookup(q, ctxInput.value.trim());
  });

  bookSelect.addEventListener('change', () => {
    hooks.setActiveCollectionId?.(bookSelect.value || '');
  });

  saveBtn.addEventListener('click', () => {
    if (!state?.word) return;
    if (findSaved(state.word)) return;
    const enDef = state.ai?.simpleDef || state.dict?.definition || '';
    const viMean = state.ai?.viMean || state.dict?.vietnamese || '';
    const example = state.ai?.exampleSent || state.dict?.example || '';
    hooks.saveWord({
      word: state.word,
      phonetic: state.dict?.phonetic || '',
      partOfSpeech: state.dict?.partOfSpeech || '',
      definition: enDef,
      vietnamese: viMean,
      contextSentence: state.contextSentence || example || '',
      sourceTitle: 'iOS Quick Lookup',
      audioUrl: state.dict?.audioUrl || '',
      collectionId: bookSelect.value || '',
      structuredExplanation: state.ai?.ok
        ? {
            simpleDef: state.ai.simpleDef,
            collocations: state.ai.collocations || [],
            inCtx: state.ai.inCtx,
            viMean: state.ai.viMean,
            viCtx: state.ai.viCtx,
            exampleSent: state.ai.exampleSent,
          }
        : null,
    });
    hooks.showToast(`Saved "${state.word}" ✓`);
    renderBody();
  });

  editSavedBtn.addEventListener('click', () => {
    if (!state?.word) return;
    const item = findSaved(state.word);
    if (item) {
      close();
      hooks.openEditWord?.(item);
    }
  });

  // Delegated clicks inside lookup body (speak, chain-lookup, recent lookups, settings link)
  bodyEl.addEventListener('click', async (e) => {
    if (e.target.closest('#lookupSpeakBtn')) {
      if (!state?.word) return;
      const res = await speakUsText(state.word, state.dict?.audioUrl || '', hooks.getSettings());
      if (!res?.ok && res?.error) hooks.showToast(res.error);
      return;
    }
    if (e.target.closest('[data-speak-example]')) {
      const ex = state?.ai?.exampleSent || state?.dict?.example || '';
      if (!ex) return;
      const res = await speakUsText(ex, '', hooks.getSettings());
      if (!res?.ok && res?.error) hooks.showToast(res.error);
      return;
    }
    if (e.target.closest('#lookupClearRecentBtn')) {
      clearRecentLookups();
      hooks.onRecentChange?.();
      renderBody();
      return;
    }
    if (e.target.closest('#lookupGoSettingsBtn')) {
      close();
      hooks.openSyncSettings?.();
      return;
    }
    const recentBtn = e.target.closest('[data-recent-word]');
    if (recentBtn) {
      historyStack = [];
      runLookup(recentBtn.dataset.recentWord, '');
      return;
    }
    const chainEl = e.target.closest('[data-chain]');
    if (chainEl) {
      const targetWord = chainEl.dataset.chain;
      if (targetWord) {
        runLookup(targetWord, '', { pushHistory: true });
      }
    }
  });

  // Swipe down on handle or header to dismiss sheet (doesn't interfere with body scrolling!)
  let dragStartY = 0;
  for (const dragArea of [handleEl, headerEl]) {
    if (!dragArea) continue;
    dragArea.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length === 1) dragStartY = e.touches[0].clientY;
      },
      { passive: true }
    );
    dragArea.addEventListener(
      'touchend',
      (e) => {
        const endY = e.changedTouches?.[0]?.clientY || 0;
        if (endY - dragStartY > 55) close();
      },
      { passive: true }
    );
  }

  return {
    open,
    close,
    refreshIfOpen() {
      if (!backdrop.classList.contains('hidden')) renderBody();
    },
  };
}
