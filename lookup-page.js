/**
 * Dedicated, Clean Full-Page Word & Phrase Lookup for Steven Vocab iOS PWA (v2.2.0).
 * Flat root module featuring:
 * - Distraction-free search bar + optional Context Sentence toggle
 * - Quick US Voice Switcher pill right on the Look Up page (OpenAI / Groq Orpheus / ElevenLabs)
 * - Instant Dictionary (IPA, POS, US audio MP3, extra senses, synonyms) + EN->VI translation
 * - Full 3-Card Bilingual AI Explanation with Click-to-Lookup Chain Lookup + Back button
 * - US API TTS playback + 1-tap Google Pictures link
 * - Book/Album picker + 1-tap Save Word (auto-syncs via Private GitHub Gist)
 * - Compact Recent Lookups list
 */

import {
  TTS_VOICES,
  autoFillWordOnMobile,
  explainWordOnMobile,
  getActiveTtsVoice,
  getVoiceSettingKey,
  resolveAiProvider,
  resolveTtsProvider,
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

function linkifyEnglish(text, skipWord = '') {
  const skip = normalizeWordKey(skipWord);
  const safe = escapeHtml(text);
  return safe.replace(/\b([A-Za-z][A-Za-z'’-]{1,})\b/g, (match) => {
    const clean = match.replace(/^['’-]+|['’-]+$/g, '');
    if (clean.length < 2 || clean.toLowerCase() === skip) return match;
    return `<span class="lookup-chain-word" data-chain="${escapeHtml(clean)}">${match}</span>`;
  });
}

export function createIosLookupPage(containerEl, hooks) {
  let mounted = false;
  let state = null; // { word, contextSentence, dict, ai, dictLoading, aiLoading }
  let historyStack = [];
  let ctxOpen = false;
  let seq = 0;

  function el(id) {
    return containerEl.querySelector(`#${id}`);
  }

  function findSaved(word) {
    const key = normalizeWordKey(word);
    if (!key) return null;
    return (
      (hooks.getVocabulary() || []).find(
        (v) => (v.normalizedKey || normalizeWordKey(v.word)) === key
      ) || null
    );
  }

  function resolveVoiceProvider(settings) {
    const resolved = resolveTtsProvider(settings);
    if (resolved) return resolved;
    if (settings?.ttsProvider && settings.ttsProvider !== 'auto' && TTS_VOICES[settings.ttsProvider]) {
      return settings.ttsProvider;
    }
    return 'openai';
  }

  function ensureShell() {
    if (mounted) return;
    mounted = true;
    containerEl.innerHTML = `
      <div class="lp-wrap">
        <form id="lpSearchForm" class="lp-search-shell">
          <div class="lp-search-row">
            <div class="quick-lookup-input-wrap">
              <span class="quick-lookup-icon" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="11" cy="11" r="7.5"></circle>
                  <line x1="20" y1="20" x2="16.5" y2="16.5"></line>
                </svg>
              </span>
              <input
                id="lpQueryInput"
                type="search"
                enterkeyhint="search"
                class="ios-input lp-input"
                placeholder="Look up a word or phrase…"
                autocomplete="off"
                autocorrect="off"
                spellcheck="false"
              />
              <button id="lpClearBtn" type="button" class="lookup-clear-btn hidden" aria-label="Clear">✕</button>
            </div>
            <button type="submit" class="lp-go-btn">Look Up</button>
          </div>

          <div class="lp-toolbar-row">
            <div class="lp-toolbar-left">
              <button id="lpBackBtn" type="button" class="lp-pill-btn hidden">← Back</button>
              <button id="lpCtxToggleBtn" type="button" class="lp-pill-btn">+ Context</button>
            </div>
            <div class="lp-toolbar-right">
              <div class="lp-size-pill" role="group" aria-label="Definition text size">
                <button id="lpFontDownBtn" type="button" class="lp-size-btn" title="Smaller text" aria-label="Smaller definition text">A−</button>
                <span class="lp-size-sep" aria-hidden="true"></span>
                <button id="lpFontUpBtn" type="button" class="lp-size-btn" title="Larger text" aria-label="Larger definition text">A+</button>
              </div>
              <div id="lpVoiceWrap" class="lp-voice-wrap"></div>
            </div>
          </div>

          <div id="lpCtxWrap" class="hidden">
            <input
              id="lpCtxInput"
              type="text"
              class="ios-input lp-ctx-input"
              placeholder="Optional: paste sentence for exact context…"
            />
          </div>
        </form>

        <div id="lpContent" class="lp-content"></div>
      </div>
    `;

    wireShellEvents();
  }

  function renderFontSizeButtons() {
    const scale = Number(hooks.getSettings()?.lookupFontScale) || 1;
    const downBtn = el('lpFontDownBtn');
    const upBtn = el('lpFontUpBtn');
    if (downBtn) downBtn.disabled = scale <= 0.86;
    if (upBtn) upBtn.disabled = scale >= 1.44;
  }

  function renderVoiceControl() {
    renderFontSizeButtons();
    const wrap = el('lpVoiceWrap');
    if (!wrap) return;
    const settings = hooks.getSettings() || {};
    const activeProvider = resolveTtsProvider(settings);
    const prov = resolveVoiceProvider(settings);
    const voices = TTS_VOICES[prov] || TTS_VOICES.openai;
    const curVoice = getActiveTtsVoice(prov, settings);
    const hasCustom = !voices.some((v) => v.id === curVoice);

    if (!activeProvider) {
      wrap.innerHTML = `<button type="button" id="lpSetupVoiceBtn" class="lp-pill-btn">🔊 US Voice…</button>`;
      el('lpSetupVoiceBtn')?.addEventListener('click', () => hooks.openSettings?.());
      return;
    }

    wrap.innerHTML = `
      <label class="lp-voice-pill" title="Change US TTS voice">
        <span aria-hidden="true">🔊</span>
        <select id="lpVoiceSelect" class="lp-voice-select" aria-label="US TTS Voice">
          ${voices
            .map(
              (v) =>
                `<option value="${escapeHtml(v.id)}" ${curVoice === v.id ? 'selected' : ''}>${escapeHtml(v.name.replace(/\s*\([^)]*\)/, ''))}</option>`
            )
            .join('')}
          ${hasCustom ? `<option value="${escapeHtml(curVoice)}" selected>Custom</option>` : ''}
        </select>
      </label>
    `;
    el('lpVoiceSelect')?.addEventListener('change', (e) => {
      const nextVoice = e.target.value;
      const key = getVoiceSettingKey(prov);
      hooks.updateSettings?.({ [key]: nextVoice });
      const label = voices.find((v) => v.id === nextVoice)?.name || nextVoice;
      hooks.showToast?.(`US Voice: ${label}`);
    });
  }

  function renderIdleState() {
    const recents = getRecentLookups();
    if (recents.length === 0) {
      return `
        <div class="lp-idle">
          <div class="lp-idle-icon">✦</div>
          <div class="lp-idle-title">Clean EN ↔ VI Dictionary</div>
          <div class="lp-idle-desc">
            Type any word, phrasal verb, or idiom above for instant pronunciation, simple English definitions, Vietnamese nuance, and 1-tap Save.
          </div>
        </div>
      `;
    }
    return `
      <div class="lp-recent-card">
        <div class="lookup-recent-head">
          <span class="field-label">Recent Lookups</span>
          <button type="button" id="lpClearRecentBtn" class="btn-link-muted">Clear</button>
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
      </div>
    `;
  }

  function renderContent() {
    ensureShell();
    renderVoiceControl();

    const queryInput = el('lpQueryInput');
    el('lpBackBtn').classList.toggle('hidden', historyStack.length === 0);
    el('lpClearBtn').classList.toggle('hidden', !queryInput.value.trim());

    const contentEl = el('lpContent');
    if (!state) {
      contentEl.innerHTML = renderIdleState();
      return;
    }

    const st = state;
    const settings = hooks.getSettings() || {};
    const cols = hooks.getCollections() || [];
    const activeColId = settings.activeCollectionId || '';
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
    const orderedCards = (
      isEnFirst ? [enCardHtml, ctxCardHtml, viCardHtml] : [viCardHtml, enCardHtml, ctxCardHtml]
    )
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
              ? `<div class="lookup-chip-row" style="margin-top:6px;">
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
               <span>Add an AI key for 3-card context explanations &amp; collocations.</span>
               <button type="button" id="lpGoSettingsBtn" class="btn-link-accent">Open Settings →</button>
             </div>`
          : st.ai?.error
            ? `<div class="lookup-provider-note" style="color:var(--danger-text);">${escapeHtml(st.ai.error)}</div>`
            : '';

    const notFoundHtml =
      !st.dictLoading && !st.aiLoading && !orderedCards
        ? `<div class="lp-idle" style="padding:20px 8px;">
             <div class="lp-idle-title">No quick definition found</div>
             <div class="lp-idle-desc">Check the spelling or add an AI API key in Settings to explain any phrase, slang, or sentence.</div>
           </div>`
        : '';

    const bookOptions = [
      `<option value="">📖 Save to: Unassigned</option>`,
      ...cols.map(
        (c) =>
          `<option value="${escapeHtml(c.id)}" ${activeColId === c.id ? 'selected' : ''}>${
            c.type === 'album' ? '🗂 ' : '📖 '
          }${escapeHtml(c.name)}</option>`
      ),
    ].join('');

    contentEl.innerHTML = `
      <article class="lp-result-card">
        <div class="lookup-word-head">
          <div class="lookup-word-meta">
            <div class="lookup-word-title-row">
              <span class="lp-word-text">${escapeHtml(st.word)}</span>
              ${existing ? `<span class="mastery-badge mastery-${escapeHtml(existing.mastery || 'new')}">Saved</span>` : ''}
            </div>
            <div class="lookup-word-sub">
              ${phonetic ? `<span class="phonetic-pill">${escapeHtml(phonetic)}</span>` : ''}
              ${pos ? `<span class="lookup-pos-text">${escapeHtml(pos)}</span>` : ''}
            </div>
          </div>
          <div class="lookup-word-actions">
            <button type="button" id="lpSpeakBtn" class="btn-pill-sm accent">🔊 US</button>
            <a href="${escapeHtml(gImgUrl)}" target="_blank" rel="noopener noreferrer" class="btn-pill-sm" style="text-decoration:none;">🖼 Images</a>
          </div>
        </div>

        ${
          st.contextSentence
            ? `<div class="block-context">“${escapeHtml(st.contextSentence)}”</div>`
            : ''
        }

        ${st.dictLoading ? `<div class="lookup-status-pill">Looking up “${escapeHtml(st.word)}”…</div>` : ''}
        <div class="lp-cards-stack">
          ${orderedCards}
          ${extraDictHtml}
        </div>
        ${notFoundHtml}
        ${aiStatusHtml}

        <div class="lp-save-bar">
          <select id="lpBookSelect" class="ios-select lookup-book-sel" aria-label="Save word to Book or Album">
            ${bookOptions}
          </select>
          <div class="lookup-footer-row">
            <button id="lpSaveBtn" type="button" class="btn-primary-lg" style="flex:1;" ${existing ? 'disabled' : ''}>
              ${existing ? 'Saved ✓' : '+ Save Word'}
            </button>
            ${existing ? `<button id="lpEditSavedBtn" type="button" class="btn-outline-sm">Edit</button>` : ''}
          </div>
        </div>
      </article>
    `;
  }

  async function runLookup(rawWord, contextSentence = '', { pushHistory = false } = {}) {
    ensureShell();
    const cleanWord = String(rawWord || '').trim().replace(/\s+/g, ' ');
    if (!cleanWord) return;
    const cleanCtx = String(contextSentence || '').trim();

    if (pushHistory && state?.word && normalizeWordKey(state.word) !== normalizeWordKey(cleanWord)) {
      historyStack.push({ word: state.word, contextSentence: state.contextSentence || '' });
      if (historyStack.length > 12) historyStack.shift();
    }

    seq += 1;
    const mySeq = seq;
    el('lpQueryInput').value = cleanWord;
    if (cleanCtx) {
      ctxOpen = true;
      el('lpCtxInput').value = cleanCtx;
      el('lpCtxWrap').classList.remove('hidden');
      el('lpCtxToggleBtn').textContent = '− Context';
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
    };
    renderContent();

    const dictPromise = autoFillWordOnMobile(cleanWord)
      .then((res) => {
        if (mySeq !== seq || !state) return;
        state.dict = res?.ok ? res : null;
        state.dictLoading = false;
        addRecentLookup(cleanWord, state.ai?.viMean || state.dict?.vietnamese || '');
        renderContent();
      })
      .catch(() => {
        if (mySeq !== seq || !state) return;
        state.dictLoading = false;
        renderContent();
      });

    const aiPromise = hasAi
      ? explainWordOnMobile({ word: cleanWord, contextSentence: cleanCtx }, curSettings)
          .then((res) => {
            if (mySeq !== seq || !state) return;
            state.aiLoading = false;
            state.ai = res || null;
            if (res?.viMean) {
              addRecentLookup(cleanWord, res.viMean);
            }
            renderContent();
          })
          .catch(() => {
            if (mySeq !== seq || !state) return;
            state.aiLoading = false;
            renderContent();
          })
      : Promise.resolve();

    await Promise.all([dictPromise, aiPromise]);
  }

  function wireShellEvents() {
    const queryInput = el('lpQueryInput');
    const clearBtn = el('lpClearBtn');
    const ctxToggle = el('lpCtxToggleBtn');
    const ctxWrap = el('lpCtxWrap');
    const ctxInput = el('lpCtxInput');
    const contentEl = el('lpContent');

    queryInput.addEventListener('input', () => {
      clearBtn.classList.toggle('hidden', !queryInput.value.trim());
    });

    clearBtn.addEventListener('click', () => {
      queryInput.value = '';
      ctxInput.value = '';
      state = null;
      historyStack = [];
      renderContent();
      queryInput.focus();
    });

    el('lpBackBtn').addEventListener('click', () => {
      const prev = historyStack.pop();
      if (prev) runLookup(prev.word, prev.contextSentence, { pushHistory: false });
    });

    const stepFontScale = (delta) => {
      const cur = Number(hooks.getSettings()?.lookupFontScale) || 1;
      const next = Math.max(0.85, Math.min(1.45, Math.round((cur + delta) * 100) / 100));
      if (Math.abs(next - cur) < 0.01) return;
      hooks.updateSettings?.({ lookupFontScale: next });
      renderFontSizeButtons();
      hooks.showToast?.(`Text size: ${Math.round(next * 100)}%`);
    };
    el('lpFontDownBtn')?.addEventListener('click', () => stepFontScale(-0.15));
    el('lpFontUpBtn')?.addEventListener('click', () => stepFontScale(0.15));

    ctxToggle.addEventListener('click', () => {
      ctxOpen = !ctxOpen;
      ctxWrap.classList.toggle('hidden', !ctxOpen);
      ctxToggle.textContent = ctxOpen ? '− Context' : '+ Context';
      if (ctxOpen) ctxInput.focus();
    });

    el('lpSearchForm').addEventListener('submit', (e) => {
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

    contentEl.addEventListener('change', (e) => {
      if (e.target.id === 'lpBookSelect') {
        hooks.updateSettings?.({ activeCollectionId: e.target.value || '' });
      }
    });

    contentEl.addEventListener('click', async (e) => {
      if (e.target.closest('#lpSpeakBtn')) {
        if (!state?.word) return;
        const res = await speakUsText(state.word, state.dict?.audioUrl || '', hooks.getSettings());
        if (!res?.ok && res?.error) hooks.showToast?.(res.error);
        return;
      }
      if (e.target.closest('[data-speak-example]')) {
        const ex = state?.ai?.exampleSent || state?.dict?.example || '';
        if (!ex) return;
        const res = await speakUsText(ex, '', hooks.getSettings());
        if (!res?.ok && res?.error) hooks.showToast?.(res.error);
        return;
      }
      if (e.target.closest('#lpSaveBtn')) {
        if (!state?.word || findSaved(state.word)) return;
        const enDef = state.ai?.simpleDef || state.dict?.definition || '';
        const viMean = state.ai?.viMean || state.dict?.vietnamese || '';
        const example = state.ai?.exampleSent || state.dict?.example || '';
        const colId = el('lpBookSelect')?.value || hooks.getSettings()?.activeCollectionId || '';
        hooks.saveWord({
          word: state.word,
          phonetic: state.dict?.phonetic || '',
          partOfSpeech: state.dict?.partOfSpeech || '',
          definition: enDef,
          vietnamese: viMean,
          contextSentence: state.contextSentence || example || '',
          sourceTitle: 'iOS Lookup',
          audioUrl: state.dict?.audioUrl || '',
          collectionId: colId,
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
        hooks.showToast?.(`Saved "${state.word}" ✓`);
        renderContent();
        return;
      }
      if (e.target.closest('#lpEditSavedBtn')) {
        if (!state?.word) return;
        const item = findSaved(state.word);
        if (item) hooks.openEditWord?.(item);
        return;
      }
      if (e.target.closest('#lpClearRecentBtn')) {
        clearRecentLookups();
        renderContent();
        return;
      }
      if (e.target.closest('#lpGoSettingsBtn')) {
        hooks.openSettings?.();
        return;
      }
      const recentBtn = e.target.closest('[data-recent-word]');
      if (recentBtn) {
        historyStack = [];
        runLookup(recentBtn.dataset.recentWord, '');
        return;
      }
      const chainEl = e.target.closest('[data-chain]');
      if (chainEl?.dataset.chain) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        runLookup(chainEl.dataset.chain, '', { pushHistory: true });
      }
    });
  }

  return {
    render() {
      renderContent();
    },
    lookup(word, contextSentence = '') {
      ensureShell();
      historyStack = [];
      if (String(word || '').trim()) {
        runLookup(word, contextSentence);
      } else {
        renderContent();
        setTimeout(() => el('lpQueryInput')?.focus(), 50);
      }
    },
  };
}
