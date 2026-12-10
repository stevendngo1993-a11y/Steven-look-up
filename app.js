import {
  COLLECTION_SUGGESTED_TAGS,
  SITUATION_TAGS,
  computeNextSrsState,
  deleteCollection,
  deleteWord,
  getCollections,
  getDailyFocus,
  getSettings,
  getStudyStats,
  getSyncMeta,
  getVocabulary,
  importVocabularyItems,
  isWordDue,
  isWordLeech,
  markWordUsedToday,
  normalizeTags,
  recordReview,
  saveCollection,
  saveWord,
  updateCollection,
  updateSettings,
  updateWord,
  updateWordMastery,
} from './store.js';
import { syncWithGitHubGist } from './gist-sync.js';
import {
  TTS_VOICES,
  autoFillWordOnMobile,
  coachSentence,
  getActiveTtsVoice,
  getVoiceSettingKey,
  resolveAiProvider,
  resolveTtsProvider,
  speakUsText,
} from './ai-services.js';
import { createIosPdfReader } from './pdf-reader.js';
import { createIosLookupPage } from './lookup-page.js';

const topbarTitle = document.getElementById('topbarTitle');
const topbarSub = document.getElementById('topbarSub');
const streakBadge = document.getElementById('streakBadge');
const topSettingsBtn = document.getElementById('topSettingsBtn');
const topSyncBtn = document.getElementById('topSyncBtn');
const topAddBtn = document.getElementById('topAddBtn');
const practiceTabBadge = document.getElementById('practiceTabBadge');
const themeColorMeta = document.getElementById('themeColorMeta');

const tabButtons = document.querySelectorAll('.tabbar-item');
const viewLookup = document.getElementById('viewLookup');
const viewToday = document.getElementById('viewToday');
const viewPractice = document.getElementById('viewPractice');
const viewPdf = document.getElementById('viewPdf');
const viewVocab = document.getElementById('viewVocab');
const viewSync = document.getElementById('viewSync');

const wordSheetBackdrop = document.getElementById('wordSheetBackdrop');
const wordSheetForm = document.getElementById('wordSheetForm');
const wordSheetTitle = document.getElementById('wordSheetTitle');
const closeWordSheetBtn = document.getElementById('closeWordSheetBtn');
const sheetAutoFillBtn = document.getElementById('sheetAutoFillBtn');
const sheetWordInput = document.getElementById('sheetWordInput');
const sheetPhoneticInput = document.getElementById('sheetPhoneticInput');
const sheetPosInput = document.getElementById('sheetPosInput');
const sheetViInput = document.getElementById('sheetViInput');
const sheetDefInput = document.getElementById('sheetDefInput');
const sheetContextInput = document.getElementById('sheetContextInput');
const sheetCollectionSelect = document.getElementById('sheetCollectionSelect');
const sheetNewCollectionBtn = document.getElementById('sheetNewCollectionBtn');
const sheetTagChips = document.getElementById('sheetTagChips');
const sheetTagsInput = document.getElementById('sheetTagsInput');
const sheetNotesInput = document.getElementById('sheetNotesInput');
const deleteWordSheetBtn = document.getElementById('deleteWordSheetBtn');

const collectionSheetBackdrop = document.getElementById('collectionSheetBackdrop');
const collectionSheetForm = document.getElementById('collectionSheetForm');
const collectionSheetTitle = document.getElementById('collectionSheetTitle');
const closeCollectionSheetBtn = document.getElementById('closeCollectionSheetBtn');
const colSheetTypeBook = document.getElementById('colSheetTypeBook');
const colSheetTypeAlbum = document.getElementById('colSheetTypeAlbum');
const colSheetNameInput = document.getElementById('colSheetNameInput');
const colSheetTagChips = document.getElementById('colSheetTagChips');
const colSheetTagsInput = document.getElementById('colSheetTagsInput');
const colSheetNotesInput = document.getElementById('colSheetNotesInput');
const deleteCollectionSheetBtn = document.getElementById('deleteCollectionSheetBtn');

const importJsonInput = document.getElementById('importJsonInput');
const toastEl = document.getElementById('toast');

const FLASHCARD_MODES = [
  { id: 'en-vi', label: 'EN→VI' },
  { id: 'vi-en', label: 'VI→EN' },
  { id: 'type', label: '⌨️ Type' },
  { id: 'listen', label: '🎧 Listen' },
];

let settings = getSettings();
let vocabulary = getVocabulary();
let collections = getCollections();
let dailyFocus = getDailyFocus(vocabulary, false);

let activeTab = 'lookup'; // 'lookup' | 'today' | 'practice' | 'vocab' | 'pdf' | 'sync'
let practiceSubTab = 'flashcards'; // 'flashcards' | 'coach'

// Vocab filters
let vocabSearch = '';
let vocabSort = 'newest';
let vocabFilter = 'all';
let vocabTag = '';
let vocabCollectionId = ''; // '' | '__unassigned__' | col.id
let vocabCollectionTag = '';

// Flashcards state
let deckMode = 'due'; // 'due' | 'unmastered' | 'all'
let fcCollectionId = ''; // '' | '__unassigned__' | col.id
let flashcardMode = 'en-vi';
let deck = [];
let deckIndex = 0;
let isFlipped = false;
let showContextHint = false;
let typedAnswer = '';
let typedCheckResult = null;
let letterHintLevel = 0;
let sessionCompleted = 0;

// AI Sentence Coach state
let coachMode = 'single'; // 'single' | 'story'
let coachWordId = null;
let coachInput = '';
let coachFollowUp = '';
let coachLoading = false;
let coachResult = null;
let coachError = '';

// Sheet state
let editingWordId = null;
let sheetAudioUrl = '';
let editingCollectionId = null;
let colSheetType = 'book';
let onColSheetSaved = null;

// Sync state
let isSyncing = false;
let syncStatusMsg = '';
let syncStatusOk = true;
let showTokenPlain = true;
let autoSyncTimer = null;
let toastTimer = null;

const darkMedia = window.matchMedia?.('(prefers-color-scheme: dark)');

/* ---------------- Helpers ---------------- */

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function showToast(msg, ms = 2400) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), ms);
}

function applyTheme(themeMode) {
  const mode = themeMode || 'system';
  const isDark = mode === 'dark' || (mode === 'system' && Boolean(darkMedia?.matches));
  const isCalm = mode === 'calm';
  document.body.classList.toggle('theme-dark', isDark);
  document.body.classList.toggle('theme-calm', isCalm);
  if (themeColorMeta) {
    themeColorMeta.setAttribute('content', isDark ? '#111114' : isCalm ? '#f5efe3' : '#faf8f5');
  }
}

function applyLookupFontScale(scale) {
  const num = Math.max(0.85, Math.min(1.45, Number(scale) || 1));
  document.documentElement.style.setProperty('--lookup-fs', String(num));
}

darkMedia?.addEventListener?.('change', () => {
  if ((settings.theme || 'system') === 'system') applyTheme('system');
});

function highlightWordInSentence(sentence, word, mask = false) {
  const safe = escapeHtml(sentence);
  const w = String(word || '').trim();
  if (!w) return safe;
  try {
    const rx = new RegExp(`(${escapeRegExp(escapeHtml(w))})`, 'gi');
    return safe.replace(rx, mask ? '<mark>_____</mark>' : '<mark>$1</mark>');
  } catch {
    return safe;
  }
}

function nextMastery(cur) {
  if (cur === 'new') return 'learning';
  if (cur === 'learning') return 'active';
  if (cur === 'active') return 'mastered';
  return 'new';
}

function formatInterval(days) {
  if (!days || days <= 0) return 'Now';
  if (days === 1) return '1d';
  if (days < 30) return `${days}d`;
  return `${Math.round(days / 30)}mo`;
}

function normalizeAnswer(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/['’`]/g, "'")
    .replace(/[^a-z0-9'\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
  }
  return dp[m][n];
}

function checkTypedAnswer(guess, target) {
  const g = normalizeAnswer(guess);
  const t = normalizeAnswer(target);
  if (!g) return { grade: 'miss', message: `Expected: "${target}"` };
  if (g === t) return { grade: 'exact', message: `Exact match! "${target}" ✓` };
  const tol = t.length >= 9 ? 2 : t.length >= 5 ? 1 : 0;
  if (levenshtein(g, t) <= tol) {
    return { grade: 'close', message: `Almost exact — spelling: "${target}"` };
  }
  return { grade: 'miss', message: `You typed "${guess.trim()}" → Expected: "${target}"` };
}

function buildLetterHint(word, level = 1) {
  const reveal = level >= 2 ? 3 : 1;
  return String(word || '')
    .trim()
    .split(/\s+/)
    .map((p) => (p.length <= reveal ? p : `${p.slice(0, reveal)}${'_'.repeat(Math.max(2, p.length - reveal))}`))
    .join(' ');
}

function sentenceUsesWord(sentence, word) {
  const sent = String(sentence || '').toLowerCase();
  const t = String(word || '').trim().toLowerCase();
  if (!sent || !t) return false;
  try {
    const esc = escapeRegExp(t).replace(/\s+/g, '\\s+');
    if (new RegExp(`\\b${esc}(?:s|es|ed|d|ing|ly|er|est)?\\b`, 'i').test(sent)) return true;
    if (!t.includes(' ') && t.length >= 5 && t.endsWith('e')) {
      const stem = escapeRegExp(t.slice(0, -1));
      if (new RegExp(`\\b${stem}(?:ing|ed|es|er|s)?\\b`, 'i').test(sent)) return true;
    }
  } catch {
    return sent.includes(t);
  }
  return false;
}

async function speakWord(text, audioUrl = '') {
  const res = await speakUsText(text, audioUrl, settings);
  if (!res.ok && res.error) showToast(res.error, 3200);
}

function renderExplanationBlocks(item) {
  const st = item.structuredExplanation;
  if (!st || typeof st !== 'object') {
    return [
      item.vietnamese ? `<div class="block-vi">${escapeHtml(item.vietnamese)}</div>` : '',
      item.definition
        ? `<div class="block-ai">${item.partOfSpeech ? `<div class="block-label">${escapeHtml(item.partOfSpeech)}</div>` : ''}<div>${escapeHtml(item.definition)}</div></div>`
        : '',
      item.aiExplanation
        ? `<div class="block-ai">${escapeHtml(item.aiExplanation).replace(/\n/g, '<br>')}</div>`
        : '',
    ]
      .filter(Boolean)
      .join('');
  }

  const enLines = [];
  if (st.simpleDef) {
    enLines.push(
      `<div><span class="block-label">Simple Definition${st.partOfSpeech ? ` (${escapeHtml(st.partOfSpeech)})` : ''}</span><div>${escapeHtml(st.simpleDef)}</div></div>`
    );
  }
  if (st.usageTip) {
    enLines.push(`<div><strong>Tip:</strong> ${escapeHtml(st.usageTip)}</div>`);
  }
  if (Array.isArray(st.collocations) && st.collocations.length > 0) {
    enLines.push(
      `<div class="chip-wrap" style="margin-top:4px;">${st.collocations
        .slice(0, 4)
        .map(
          (c) =>
            `<button type="button" class="colloc-chip" data-speak-chunk="${escapeHtml(c)}">🔊 ${escapeHtml(c)}</button>`
        )
        .join('')}</div>`
    );
  }
  if (st.exampleSent) {
    enLines.push(`<div style="font-style:italic;opacity:0.9;">“${escapeHtml(st.exampleSent)}”</div>`);
  }

  const enBlock = enLines.length ? `<div class="block-ai">${enLines.join('')}</div>` : '';
  const ctxBlock = st.inCtx
    ? `<div class="block-sky"><div class="block-label">In Context</div><div>${escapeHtml(st.inCtx)}</div></div>`
    : '';
  const viHead = st.viMean || item.vietnamese || st.viDef;
  const viBlock =
    viHead || st.viCtx
      ? `<div class="block-vi">${viHead ? `<div>${escapeHtml(viHead)}</div>` : ''}${
          st.viCtx ? `<div style="font-size:12.5px;font-weight:450;margin-top:4px;opacity:0.9;">${escapeHtml(st.viCtx)}</div>` : ''
        }</div>`
      : '';

  const isEnFirst = (settings.langOrder || 'en-first') === 'en-first';
  return (isEnFirst ? [enBlock, ctxBlock, viBlock] : [viBlock, enBlock, ctxBlock])
    .filter(Boolean)
    .join('');
}

/* ---------------- Data Refresh & Auto Sync ---------------- */

function getCollectionById(id) {
  if (!id) return null;
  return collections.find((c) => c.id === id) || null;
}

function collectionIcon(type) {
  return type === 'album' ? '🗂️' : '📖';
}

function refreshLocalState() {
  settings = getSettings();
  vocabulary = getVocabulary();
  collections = getCollections();
  dailyFocus = getDailyFocus(vocabulary, false);
  updateHeaderChrome();
}

function scheduleAutoSync(delayMs = 4500) {
  if (!settings.gistToken || !settings.autoSync) return;
  clearTimeout(autoSyncTimer);
  autoSyncTimer = setTimeout(() => {
    runSyncNow({ silent: true });
  }, delayMs);
}

async function runSyncNow({ silent = false, token = undefined, gistId = undefined } = {}) {
  if (isSyncing) return { ok: false, error: 'Sync already in progress.' };
  const effectiveToken = token !== undefined ? token : settings.gistToken;
  if (!effectiveToken) {
    if (!silent) {
      showToast('Connect your GitHub token in Sync tab first');
      switchTab('sync');
    }
    return { ok: false, error: 'Missing GitHub token' };
  }

  isSyncing = true;
  topSyncBtn.classList.add('spinning');
  if (activeTab === 'sync') {
    const btn = document.getElementById('saveAndSyncBtn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Syncing…';
    }
  }
  let res = { ok: false, error: 'Sync failed.' };
  try {
    res = await syncWithGitHubGist({ token: effectiveToken, gistId });
    refreshLocalState();
    if (res.ok) {
      const extra = res.addedFromRemote > 0 ? ` (+${res.addedFromRemote} new)` : '';
      syncStatusOk = true;
      syncStatusMsg = `Synced ${res.wordCount} words ✓${extra}`;
      if (!silent) showToast(syncStatusMsg);
    } else {
      syncStatusOk = false;
      syncStatusMsg = res.error || 'Sync failed.';
      if (!silent) showToast(syncStatusMsg, 3800);
    }
    return res;
  } catch (err) {
    syncStatusOk = false;
    syncStatusMsg = err?.message || 'Network error while syncing with GitHub.';
    if (!silent) showToast(syncStatusMsg, 3800);
    return { ok: false, error: syncStatusMsg };
  } finally {
    isSyncing = false;
    topSyncBtn.classList.remove('spinning');
    renderActiveView();
  }
}

function updateHeaderChrome() {
  const stats = getStudyStats();
  const dueCount = vocabulary.filter((w) => isWordDue(w)).length;
  const meta = getSyncMeta();

  const titles = {
    lookup: 'Look Up',
    today: 'Today',
    practice: practiceSubTab === 'flashcards' ? 'Flashcards' : 'AI Coach',
    pdf: 'PDF Reader',
    vocab: `Vocabulary (${vocabulary.length})`,
    sync: 'Sync & Settings',
  };
  topbarTitle.textContent = titles[activeTab] || 'Steven Vocab';
  topSettingsBtn?.classList.toggle('active', activeTab === 'sync');

  if (settings.gistToken && meta?.syncedAt) {
    const timeStr = new Date(meta.syncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    topbarSub.textContent = `Synced ${timeStr} • ${vocabulary.length} words`;
  } else if (settings.gistToken) {
    topbarSub.textContent = 'Ready to sync with Chrome';
  } else {
    topbarSub.textContent = 'Tap ⚙️ to link GitHub sync & US voice';
  }

  if (stats.currentStreak > 0 || stats.reviewedToday > 0) {
    streakBadge.textContent = `🔥 ${Math.max(1, stats.currentStreak)}d`;
    streakBadge.classList.remove('hidden');
  } else {
    streakBadge.classList.add('hidden');
  }

  if (dueCount > 0) {
    practiceTabBadge.textContent = dueCount > 99 ? '99+' : String(dueCount);
    practiceTabBadge.classList.remove('hidden');
  } else {
    practiceTabBadge.classList.add('hidden');
  }
}

/* ---------------- Tab 1: Today ---------------- */

function renderTodayView() {
  const now = Date.now();
  const stats = getStudyStats(now);
  const total = vocabulary.length;
  const counts = { due: 0, new: 0, learning: 0, active: 0, mastered: 0, tricky: 0 };
  for (const w of vocabulary) {
    if (isWordDue(w, now)) counts.due += 1;
    if (isWordLeech(w)) counts.tricky += 1;
    if (w.mastery === 'learning') counts.learning += 1;
    else if (w.mastery === 'active') counts.active += 1;
    else if (w.mastery === 'mastered') counts.mastered += 1;
    else counts.new += 1;
  }

  const pctMastered = total ? Math.round((counts.mastered / total) * 100) : 0;
  const pctActive = total ? Math.round((counts.active / total) * 100) : 0;
  const pctLearning = total ? Math.round((counts.learning / total) * 100) : 0;

  const focusWords = dailyFocus.words || [];
  const doneSet = new Set(dailyFocus.completedIds || []);
  const doneCount = focusWords.filter((w) => doneSet.has(w.id)).length;

  const syncNudgeHtml = !settings.gistToken
    ? `
      <div class="card">
        <div class="section-header">
          <span class="section-title">Link with Chrome Extension</span>
          <span class="section-meta">Private Gist</span>
        </div>
        <div style="font-size:13.5px;color:var(--text-body);">
          Paste your GitHub token in <strong>Settings (⚙️)</strong> to automatically pull every word you save on Chrome or Safari straight to your iPhone.
        </div>
        <button type="button" id="todayConnectSyncBtn" class="btn-secondary-lg">Connect GitHub Gist Sync →</button>
      </div>
    `
    : '';

  if (total === 0) {
    viewToday.innerHTML = `
      ${syncNudgeHtml}
      <div class="empty-card">
        <div class="empty-title">Your mobile vocab coach is ready</div>
        <div class="empty-desc">
          Use the <strong>Look Up</strong> tab to save new words, sync from Chrome/Safari, or tap <strong>+</strong> above to add your first word.
        </div>
        <button type="button" id="todayEmptyAddBtn" class="btn-primary-lg" style="margin-top:6px;">+ Add First Word</button>
      </div>
    `;
    document.getElementById('todayConnectSyncBtn')?.addEventListener('click', () => switchTab('sync'));
    document.getElementById('todayEmptyAddBtn')?.addEventListener('click', () => openWordSheet(null));
    return;
  }

  viewToday.innerHTML = `
    <div class="hero-review-card">
      <div class="hero-top">
        <div>
          <div class="hero-count">${counts.due > 0 ? `${counts.due} due` : 'All caught up'}</div>
          <div class="hero-caption">
            ${stats.reviewedToday > 0 ? `${stats.reviewedToday} reviewed today • ` : ''}${counts.mastered + counts.active}/${total} active or mastered
          </div>
        </div>
        <span class="btn-pill-sm accent">${Math.round(((counts.mastered + counts.active) / total) * 100)}%</span>
      </div>

      <div class="mastery-bar-track" aria-label="Mastery breakdown">
        <div class="bar-seg-mastered" style="width:${pctMastered}%"></div>
        <div class="bar-seg-active" style="width:${pctActive}%"></div>
        <div class="bar-seg-learning" style="width:${pctLearning}%"></div>
      </div>

      <div class="mastery-legend">
        <span><span class="legend-dot" style="background:#059669"></span>Mastered ${counts.mastered}</span>
        <span><span class="legend-dot" style="background:#0284c7"></span>Active ${counts.active}</span>
        <span><span class="legend-dot" style="background:#d97706"></span>Learning ${counts.learning}</span>
        <span>New ${counts.new}</span>
      </div>

      <button type="button" id="todayStartReviewBtn" class="btn-primary-lg">
        ${counts.due > 0 ? `⚡ Start Flashcards (${counts.due} due)` : '⚡ Practice Flashcards Ahead'}
      </button>
    </div>

    <div class="card">
      <div class="section-header">
        <div>
          <div class="section-title">🎯 Today's Focus ${focusWords.length}</div>
          <div class="section-meta">${doneCount}/${focusWords.length} applied in real life today</div>
        </div>
        <div style="display:flex;gap:6px;">
          ${
            focusWords.length >= 2
              ? `<button type="button" id="todayStoryBtn" class="btn-pill-sm accent">📖 Story</button>`
              : ''
          }
          <button type="button" id="todaySwapFocusBtn" class="btn-pill-sm">↻ Swap</button>
        </div>
      </div>

      <div class="focus-list">
        ${focusWords
          .map((w) => {
            const done = doneSet.has(w.id);
            const vi = w.vietnamese || w.structuredExplanation?.viMean || w.definition || '';
            return `
              <div class="focus-item ${done ? 'done' : ''}" data-word-id="${escapeHtml(w.id)}">
                <div class="focus-word-col">
                  <div class="focus-word">${escapeHtml(w.word)}</div>
                  ${vi ? `<div class="focus-vi">${escapeHtml(vi)}</div>` : ''}
                </div>
                <div class="focus-actions">
                  <button type="button" class="icon-circle speak" data-today-act="speak" title="Pronounce">🔊</button>
                  <button type="button" class="icon-circle" data-today-act="coach" title="Write a sentence">✍️</button>
                  <button type="button" class="btn-pill-sm ${done ? 'checked' : 'used'}" data-today-act="used">
                    ${done ? '✓ Done' : '✓ Used'}
                  </button>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    </div>

    ${
      counts.tricky > 0
        ? `
      <div class="card">
        <div class="section-header">
          <span class="section-title">⚠ ${counts.tricky} Tricky ${counts.tricky === 1 ? 'Word' : 'Words'}</span>
          <button type="button" id="todayReviewTrickyBtn" class="btn-pill-sm">Inspect →</button>
        </div>
        <div style="font-size:13px;color:var(--text-muted);">
          Words you missed 3+ times. Add a short personal Memory Hook or write 1 sentence with them to break the habit.
        </div>
      </div>
    `
        : ''
    }

    ${syncNudgeHtml}
  `;

  document.getElementById('todayConnectSyncBtn')?.addEventListener('click', () => switchTab('sync'));
  document.getElementById('todayStartReviewBtn')?.addEventListener('click', () => {
    practiceSubTab = 'flashcards';
    deckMode = counts.due > 0 ? 'due' : 'unmastered';
    buildDeck(false);
    switchTab('practice');
  });
  document.getElementById('todayStoryBtn')?.addEventListener('click', () => {
    openCoachForStory();
  });
  document.getElementById('todaySwapFocusBtn')?.addEventListener('click', () => {
    dailyFocus = getDailyFocus(vocabulary, true);
    renderTodayView();
    scheduleAutoSync();
    showToast("Refreshed Today's Focus 3");
  });
  document.getElementById('todayReviewTrickyBtn')?.addEventListener('click', () => {
    vocabFilter = 'tricky';
    switchTab('vocab');
  });

  viewToday.querySelectorAll('button[data-today-act]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const row = btn.closest('.focus-item');
      const id = row?.dataset.wordId;
      const word = vocabulary.find((w) => w.id === id);
      if (!word) return;
      const act = btn.dataset.todayAct;
      if (act === 'speak') {
        speakWord(word.word, word.audioUrl);
      } else if (act === 'coach') {
        openCoachForWord(word.id);
      } else if (act === 'used') {
        markWordUsedToday(word.id);
        refreshLocalState();
        renderTodayView();
        scheduleAutoSync();
        showToast(`Logged real-life use for "${word.word}" ✓`);
      }
    });
  });
}

/* ---------------- Tab 2: Practice (Flashcards + AI Coach) ---------------- */

function resetCardInput() {
  typedAnswer = '';
  typedCheckResult = null;
  letterHintLevel = 0;
}

function buildDeck(shuffle = false) {
  if (
    fcCollectionId &&
    fcCollectionId !== '__unassigned__' &&
    !getCollectionById(fcCollectionId)
  ) {
    fcCollectionId = '';
  }
  const now = Date.now();
  let base = vocabulary;
  if (fcCollectionId === '__unassigned__') {
    base = vocabulary.filter((w) => !w.collectionId || !getCollectionById(w.collectionId));
  } else if (fcCollectionId) {
    base = vocabulary.filter((w) => w.collectionId === fcCollectionId);
  }

  let pool;
  if (deckMode === 'due') pool = base.filter((w) => isWordDue(w, now));
  else if (deckMode === 'unmastered') pool = base.filter((w) => w.mastery !== 'mastered');
  else pool = [...base];

  deck = [...pool];
  if (shuffle) {
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
  }
  deckIndex = 0;
  isFlipped = false;
  showContextHint = false;
  resetCardInput();
  sessionCompleted = 0;
}

function openCoachForWord(wordId) {
  practiceSubTab = 'coach';
  coachMode = 'single';
  coachWordId = wordId;
  coachInput = '';
  coachFollowUp = '';
  coachResult = null;
  coachError = '';
  switchTab('practice');
}

function openCoachForStory() {
  practiceSubTab = 'coach';
  coachMode = 'story';
  coachInput = '';
  coachFollowUp = '';
  coachResult = null;
  coachError = '';
  switchTab('practice');
}

function renderPracticeView() {
  const segHtml = `
    <div class="segmented" role="tablist">
      <button type="button" class="seg-btn ${practiceSubTab === 'flashcards' ? 'active' : ''}" data-psub="flashcards">Flashcards</button>
      <button type="button" class="seg-btn ${practiceSubTab === 'coach' ? 'active' : ''}" data-psub="coach">✍️ AI Sentence Coach</button>
    </div>
  `;

  if (vocabulary.length === 0) {
    viewPractice.innerHTML = `
      ${segHtml}
      <div class="empty-card">
        <div class="empty-title">No words to practice yet</div>
        <div class="empty-desc">Sync from Chrome or tap <strong>+</strong> above to add words.</div>
      </div>
    `;
    bindPracticeSubSwitch();
    return;
  }

  if (practiceSubTab === 'flashcards') {
    renderFlashcardsInsidePractice(segHtml);
  } else {
    renderCoachInsidePractice(segHtml);
  }
  bindPracticeSubSwitch();
}

function bindPracticeSubSwitch() {
  viewPractice.querySelectorAll('button[data-psub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.psub;
      if (next === practiceSubTab) return;
      practiceSubTab = next;
      if (practiceSubTab === 'flashcards' && deck.length === 0) buildDeck(false);
      updateHeaderChrome();
      renderPracticeView();
    });
  });
}

function renderFlashcardsInsidePractice(segHtml) {
  const curModeObj = FLASHCARD_MODES.find((m) => m.id === flashcardMode) || FLASHCARD_MODES[0];

  const colSelectHtml =
    collections.length > 0
      ? (() => {
          const colIds = new Set(collections.map((c) => c.id));
          const counts = new Map();
          let unassigned = 0;
          for (const w of vocabulary) {
            if (w.collectionId && colIds.has(w.collectionId)) {
              counts.set(w.collectionId, (counts.get(w.collectionId) || 0) + 1);
            } else {
              unassigned += 1;
            }
          }
          return `
            <select id="fcCollectionSelect" class="ios-select" style="width:100%;font-size:14px;" aria-label="Filter flashcards by Book or Album">
              <option value="">📚 All Books &amp; Albums (${vocabulary.length})</option>
              ${collections
                .map(
                  (c) =>
                    `<option value="${escapeHtml(c.id)}" ${fcCollectionId === c.id ? 'selected' : ''}>${collectionIcon(c.type)} ${escapeHtml(c.name)} (${counts.get(c.id) || 0})</option>`
                )
                .join('')}
              ${
                unassigned > 0
                  ? `<option value="__unassigned__" ${fcCollectionId === '__unassigned__' ? 'selected' : ''}>📝 Unassigned (${unassigned})</option>`
                  : ''
              }
            </select>
          `;
        })()
      : '';

  const toolbarHtml = `
    <div class="fc-toolbar">
      <div style="display:flex;gap:5px;">
        <button type="button" class="chip ${deckMode === 'due' ? 'active' : ''}" data-deck="due">Due</button>
        <button type="button" class="chip ${deckMode === 'unmastered' ? 'active' : ''}" data-deck="unmastered">To Learn</button>
        <button type="button" class="chip ${deckMode === 'all' ? 'active' : ''}" data-deck="all">All</button>
      </div>
      <div style="display:flex;gap:5px;">
        <button type="button" id="fcModeCycleBtn" class="btn-pill-sm ${flashcardMode !== 'en-vi' ? 'accent' : ''}">${escapeHtml(curModeObj.label)}</button>
        <button type="button" id="fcShuffleBtn" class="btn-pill-sm">Shuffle</button>
      </div>
    </div>
    ${colSelectHtml}
  `;

  if (deck.length === 0) {
    viewPractice.innerHTML = `
      ${segHtml}
      ${toolbarHtml}
      <div class="empty-card">
        <div class="empty-title">All caught up!</div>
        <div class="empty-desc">${
          deckMode === 'due'
            ? 'No cards are due right now. Tap <strong>To Learn</strong> or <strong>All</strong> to practice ahead.'
            : 'Every word is Mastered! Tap <strong>All</strong> to review them again.'
        }</div>
      </div>
    `;
    bindFlashcardToolbar();
    return;
  }

  if (deckIndex >= deck.length) {
    viewPractice.innerHTML = `
      ${segHtml}
      ${toolbarHtml}
      <div class="empty-card">
        <div class="empty-title">Session complete! 🎉</div>
        <div class="empty-desc">Reviewed ${sessionCompleted} ${sessionCompleted === 1 ? 'card' : 'cards'}. Your SRS progress will sync back to Chrome automatically.</div>
        <div style="display:flex;flex-direction:column;gap:8px;width:100%;max-width:260px;margin-top:6px;">
          <button type="button" id="fcRestartBtn" class="btn-secondary-lg">Review Again</button>
          <button type="button" id="fcJumpCoachBtn" class="btn-primary-lg">✍️ Practice Sentences</button>
        </div>
      </div>
    `;
    bindFlashcardToolbar();
    document.getElementById('fcRestartBtn')?.addEventListener('click', () => {
      buildDeck(true);
      renderPracticeView();
    });
    document.getElementById('fcJumpCoachBtn')?.addEventListener('click', () => {
      practiceSubTab = 'coach';
      updateHeaderChrome();
      renderPracticeView();
    });
    return;
  }

  const card = deck[deckIndex];
  const progressPct = Math.round(((deckIndex + 1) / deck.length) * 100);
  const mastery = card.mastery || 'new';
  const goodNext = computeNextSrsState(card, 'good');
  const easyNext = computeNextSrsState(card, 'easy');

  const isViEn = flashcardMode === 'vi-en';
  const isType = flashcardMode === 'type';
  const isListen = flashcardMode === 'listen';
  const hideWord = isViEn || isType || isListen;

  const typeBoxHtml = `
    <div class="fc-type-box" data-no-flip="true">
      <div class="fc-type-row">
        <input id="fcTypeInput" type="text" class="ios-input" value="${escapeHtml(typedAnswer)}" placeholder="${isListen ? 'Type what you heard…' : 'Type the English word…'}" autocomplete="off" autocapitalize="none" spellcheck="false" />
        <button id="fcCheckBtn" type="button" class="btn-outline-sm" style="background:var(--accent);color:#fff;border:none;">Check</button>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <button id="fcLetterHintBtn" type="button" class="fc-hint-link">
          ${letterHintLevel === 0 ? 'Hint: 1st letter' : letterHintLevel === 1 ? 'More letters' : 'Hint shown'}
        </button>
        ${
          letterHintLevel > 0
            ? `<span style="font-family:ui-monospace,Menlo,monospace;font-weight:750;color:var(--accent-text);">${escapeHtml(buildLetterHint(card.word, letterHintLevel))}</span>`
            : ''
        }
      </div>
    </div>
  `;

  let frontHtml = '';
  if (isType) {
    const promptText = card.vietnamese || card.definition || '(Recall the English word)';
    const cloze = card.contextSentence
      ? highlightWordInSentence(card.contextSentence, card.word, true)
      : card.structuredExplanation?.exampleSent
        ? highlightWordInSentence(card.structuredExplanation.exampleSent, card.word, true)
        : '';
    frontHtml = `
      <div class="fc-center">
        ${card.partOfSpeech ? `<span class="phonetic-pill">${escapeHtml(card.partOfSpeech)}</span>` : ''}
        <div class="fc-vi-prompt">${escapeHtml(promptText)}</div>
        ${cloze ? `<div class="block-context" style="width:100%;text-align:left;">${cloze}</div>` : ''}
        ${typeBoxHtml}
      </div>
    `;
  } else if (isListen) {
    frontHtml = `
      <div class="fc-center">
        <button id="fcListenPlayBtn" type="button" class="fc-listen-btn" data-no-flip="true">🔊 Play US Audio</button>
        <div style="font-size:13px;color:var(--text-muted);">Listen first, then recall or type below</div>
        ${typeBoxHtml}
      </div>
    `;
  } else if (isViEn) {
    frontHtml = `
      <div class="fc-center">
        ${card.partOfSpeech ? `<span class="phonetic-pill">${escapeHtml(card.partOfSpeech)}</span>` : ''}
        <div class="fc-vi-prompt">${escapeHtml(card.vietnamese || card.definition || '(No Vietnamese meaning)')}</div>
        ${
          card.contextSentence
            ? showContextHint
              ? `<div class="block-context" style="width:100%;text-align:left;">${highlightWordInSentence(card.contextSentence, card.word, true)}</div>`
              : `<button id="fcShowCtxBtn" type="button" class="fc-hint-link" data-no-flip="true">Show fill-in-the-blank context</button>`
            : ''
        }
      </div>
    `;
  } else {
    frontHtml = `
      <div class="fc-center">
        <div class="fc-word">${escapeHtml(card.word)}</div>
        ${card.phonetic ? `<span class="phonetic-pill">${escapeHtml(card.phonetic)}</span>` : ''}
        ${
          card.contextSentence
            ? showContextHint
              ? `<div class="block-context" style="width:100%;text-align:left;">${highlightWordInSentence(card.contextSentence, card.word)}</div>`
              : `<button id="fcShowCtxBtn" type="button" class="fc-hint-link" data-no-flip="true">Show context sentence</button>`
            : ''
        }
      </div>
    `;
  }

  viewPractice.innerHTML = `
    ${segHtml}
    ${toolbarHtml}

    <div>
      <div class="fc-progress-row">
        <span>Card ${deckIndex + 1} of ${deck.length}</span>
        <span>${progressPct}%</span>
      </div>
      <div class="fc-progress-track">
        <div class="fc-progress-fill" style="width:${progressPct}%"></div>
      </div>
    </div>

    <div id="fcCard" class="fc-card" role="button" tabindex="0">
      <div class="fc-card-top">
        <span class="fc-tag">${isFlipped ? 'Answer' : escapeHtml(curModeObj.label)}</span>
        <div style="display:flex;align-items:center;gap:6px;">
          <span class="mastery-pill mastery-${escapeHtml(mastery)}">${escapeHtml(mastery)}</span>
          ${
            !hideWord || isListen || isFlipped
              ? `<button id="fcSpeakBtn" type="button" class="icon-circle speak" data-no-flip="true" title="Pronounce">🔊</button>`
              : ''
          }
        </div>
      </div>

      ${
        !isFlipped
          ? `${frontHtml}<div style="text-align:center;font-size:12px;color:var(--text-faint);">Tap card to reveal answer</div>`
          : `
          <div style="display:flex;flex-direction:column;gap:10px;text-align:left;">
            ${
              typedCheckResult
                ? `<div class="fc-type-feedback ${escapeHtml(typedCheckResult.grade)}">${escapeHtml(typedCheckResult.message)}</div>`
                : ''
            }
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span style="font-size:21px;font-weight:800;">${escapeHtml(card.word)}</span>
              ${card.phonetic ? `<span class="phonetic-pill">${escapeHtml(card.phonetic)}</span>` : ''}
            </div>
            ${renderExplanationBlocks(card)}
            ${card.notes ? `<div class="block-note"><strong>Memory Hook:</strong> ${escapeHtml(card.notes)}</div>` : ''}
            ${card.contextSentence ? `<div class="block-context">${highlightWordInSentence(card.contextSentence, card.word)}</div>` : ''}
          </div>
        `
      }
    </div>

    ${
      !isFlipped
        ? `<button id="fcRevealBtn" type="button" class="btn-primary-lg">Show Answer</button>`
        : `
        <div class="fc-grade-grid">
          <button id="fcAgainBtn" type="button" class="grade-btn grade-again">
            <span>Again</span>
            <span class="grade-sub">Now</span>
          </button>
          <button id="fcGoodBtn" type="button" class="grade-btn grade-good">
            <span>Good</span>
            <span class="grade-sub">${escapeHtml(formatInterval(goodNext.intervalDays))}</span>
          </button>
          <button id="fcEasyBtn" type="button" class="grade-btn grade-easy">
            <span>Easy</span>
            <span class="grade-sub">${escapeHtml(formatInterval(easyNext.intervalDays))}</span>
          </button>
        </div>
      `
    }
  `;

  bindFlashcardToolbar();

  const submitTyped = () => {
    const inp = document.getElementById('fcTypeInput');
    typedAnswer = inp ? inp.value : typedAnswer;
    typedCheckResult = checkTypedAnswer(typedAnswer, card.word);
    isFlipped = true;
    renderPracticeView();
  };

  document.getElementById('fcSpeakBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    speakWord(card.word, card.audioUrl);
  });
  document.getElementById('fcListenPlayBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    speakWord(card.word, card.audioUrl);
  });
  document.getElementById('fcShowCtxBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    showContextHint = true;
    renderPracticeView();
  });
  document.getElementById('fcLetterHintBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    letterHintLevel = Math.min(2, letterHintLevel + 1);
    renderPracticeView();
  });
  document.getElementById('fcCheckBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    submitTyped();
  });
  const typeInput = document.getElementById('fcTypeInput');
  typeInput?.addEventListener('input', () => {
    typedAnswer = typeInput.value;
  });
  typeInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitTyped();
    }
  });

  document.getElementById('fcCard')?.addEventListener('click', (e) => {
    if (e.target.closest('[data-no-flip="true"]')) return;
    const chunk = e.target.closest('button[data-speak-chunk]');
    if (chunk?.dataset.speakChunk) {
      e.stopPropagation();
      speakWord(chunk.dataset.speakChunk);
      return;
    }
    isFlipped = !isFlipped;
    renderPracticeView();
  });

  document.getElementById('fcRevealBtn')?.addEventListener('click', () => {
    if ((isType || isListen) && typedAnswer.trim()) {
      typedCheckResult = checkTypedAnswer(typedAnswer, card.word);
    }
    isFlipped = true;
    renderPracticeView();
  });

  const grade = (rating) => {
    recordReview(card.id, rating);
    sessionCompleted += 1;
    if (rating === 'again' && !card.__requeued) {
      deck.push({ ...card, mastery: 'learning', streak: 0, __requeued: true });
    }
    deckIndex += 1;
    isFlipped = false;
    showContextHint = false;
    resetCardInput();
    refreshLocalState();
    scheduleAutoSync();
    renderPracticeView();
  };

  document.getElementById('fcAgainBtn')?.addEventListener('click', () => grade('again'));
  document.getElementById('fcGoodBtn')?.addEventListener('click', () => grade('good'));
  document.getElementById('fcEasyBtn')?.addEventListener('click', () => grade('easy'));
}

function bindFlashcardToolbar() {
  viewPractice.querySelectorAll('button[data-deck]').forEach((btn) => {
    btn.addEventListener('click', () => {
      deckMode = btn.dataset.deck;
      buildDeck(false);
      renderPracticeView();
    });
  });
  document.getElementById('fcModeCycleBtn')?.addEventListener('click', () => {
    const idx = FLASHCARD_MODES.findIndex((m) => m.id === flashcardMode);
    flashcardMode = FLASHCARD_MODES[(idx + 1) % FLASHCARD_MODES.length].id;
    isFlipped = false;
    showContextHint = false;
    resetCardInput();
    renderPracticeView();
  });
  document.getElementById('fcShuffleBtn')?.addEventListener('click', () => {
    buildDeck(true);
    renderPracticeView();
    showToast('Shuffled deck');
  });
  document.getElementById('fcCollectionSelect')?.addEventListener('change', (e) => {
    fcCollectionId = e.target.value || '';
    buildDeck(false);
    renderPracticeView();
  });
}

function getCoachTargets() {
  if (coachMode === 'story') {
    const fw = dailyFocus.words || [];
    return fw.length > 0 ? fw : vocabulary.slice(0, 3);
  }
  const exact = coachWordId ? vocabulary.find((w) => w.id === coachWordId) : null;
  if (exact) return [exact];
  const doneSet = new Set(dailyFocus.completedIds || []);
  const pending = (dailyFocus.words || []).find((w) => !doneSet.has(w.id));
  const pick = pending || dailyFocus.words?.[0] || vocabulary[0];
  if (pick) coachWordId = pick.id;
  return pick ? [pick] : [];
}

function renderCoachInsidePractice(segHtml) {
  const targets = getCoachTargets();
  const activeWord = targets[0] || vocabulary[0];
  const aiReady = Boolean(resolveAiProvider(settings));
  const collocs =
    coachMode === 'single' && Array.isArray(activeWord?.structuredExplanation?.collocations)
      ? activeWord.structuredExplanation.collocations.slice(0, 4)
      : [];
  const meaningHint =
    coachMode === 'single' && activeWord
      ? [
          activeWord.vietnamese || activeWord.structuredExplanation?.viMean || '',
          activeWord.structuredExplanation?.simpleDef || activeWord.definition || '',
        ]
          .filter(Boolean)
          .join(' — ')
      : '';

  const coachCardHtml = coachResult?.coach
    ? (() => {
        const c = coachResult.coach;
        return `
          <div class="card">
            <div class="section-header">
              <span class="coach-rating ${escapeHtml(c.rating)}">${escapeHtml(c.ratingLabel)}</span>
              <span class="section-meta">${escapeHtml(coachResult.providerLabel || 'AI Coach')}</span>
            </div>
            ${c.feedback ? `<div style="font-size:14px;color:var(--text-body);">${escapeHtml(c.feedback)}</div>` : ''}
            ${
              c.naturalVersion
                ? `
              <div class="block-sky">
                <div class="block-label">Natural Everyday US Version</div>
                <div style="font-size:14.5px;font-weight:650;color:var(--text);margin:4px 0 8px;">“${escapeHtml(c.naturalVersion)}”</div>
                <div style="display:flex;gap:8px;">
                  <button type="button" id="coachListenNatBtn" class="btn-pill-sm accent">🔊 Listen</button>
                  <button type="button" id="coachSaveNatBtn" class="btn-pill-sm used">✓ Save Natural</button>
                </div>
              </div>
            `
                : ''
            }
            ${c.viTip ? `<div class="block-vi" style="font-weight:500;font-size:13.5px;"><strong>Mẹo thực tế:</strong> ${escapeHtml(c.viTip)}</div>` : ''}
            ${
              c.followUp
                ? `
              <div class="block-ai">
                <div><strong>Coach asks:</strong> ${escapeHtml(c.followUp)}</div>
                <div><button type="button" id="coachReplyBtn" class="btn-pill-sm accent" style="margin-top:4px;">Reply using this word →</button></div>
              </div>
            `
                : ''
            }
          </div>
        `;
      })()
    : '';

  viewPractice.innerHTML = `
    ${segHtml}

    <div style="display:flex;gap:8px;">
      <button type="button" class="chip ${coachMode === 'single' ? 'active' : ''}" data-cmode="single" style="flex:1;text-align:center;">✍️ Single Word</button>
      <button type="button" class="chip ${coachMode === 'story' ? 'active' : ''}" data-cmode="story" style="flex:1;text-align:center;">📖 Focus 3 Story</button>
    </div>

    <div class="card">
      ${
        coachMode === 'single'
          ? `
        <div class="inline-field">
          <select id="coachWordSelect" class="ios-select" style="flex:1;">
            ${vocabulary
              .map(
                (w) =>
                  `<option value="${escapeHtml(w.id)}" ${w.id === activeWord?.id ? 'selected' : ''}>${escapeHtml(w.word)}${w.vietnamese ? ` — ${escapeHtml(w.vietnamese.slice(0, 26))}` : ''}</option>`
              )
              .join('')}
          </select>
          <button id="coachSpeakTargetBtn" type="button" class="icon-circle speak" title="Pronounce">🔊</button>
          <button id="coachNextWordBtn" type="button" class="btn-outline-sm">Next</button>
        </div>
      `
          : `
        <div class="section-header">
          <span style="font-size:13.5px;font-weight:700;">Use all ${targets.length} Focus Words in 2–3 sentences:</span>
          <button id="coachSwap3Btn" type="button" class="btn-pill-sm">↻ Swap 3</button>
        </div>
      `
      }

      <div id="coachTargetPills" class="chip-wrap">
        ${targets
          .map((w) => {
            const ok = sentenceUsesWord(coachInput, w.word);
            return `<span class="word-pill-target ${ok ? 'matched' : ''}" data-tword="${escapeHtml(w.word)}">${ok ? '✓' : '○'} ${escapeHtml(w.word)}</span>`;
          })
          .join('')}
      </div>

      ${meaningHint ? `<div style="font-size:13px;color:var(--text-muted);">${escapeHtml(meaningHint)}</div>` : ''}

      ${
        collocs.length > 0
          ? `
        <div>
          <div class="field-label" style="margin-bottom:5px;">Tap a natural chunk to insert:</div>
          <div class="chip-wrap">
            ${collocs.map((c) => `<button type="button" class="colloc-chip" data-insert="${escapeHtml(c)}">+ ${escapeHtml(c)}</button>`).join('')}
          </div>
        </div>
      `
          : ''
      }

      ${coachFollowUp ? `<div class="block-ai"><strong>Answering Coach:</strong> ${escapeHtml(coachFollowUp)}</div>` : ''}

      <textarea id="coachTextarea" class="ios-textarea" placeholder="${
        coachMode === 'story'
          ? `Write a quick everyday mini-story using: ${targets.map((w) => w.word).join(', ')}…`
          : `Write a real sentence about your day using "${activeWord?.word || ''}"…`
      }">${escapeHtml(coachInput)}</textarea>

      ${coachError ? `<div class="fc-type-feedback miss">${escapeHtml(coachError)}</div>` : ''}

      <div style="display:flex;flex-direction:column;gap:8px;">
        <button id="coachSubmitBtn" type="button" class="btn-primary-lg" ${coachLoading ? 'disabled' : ''}>
          ${coachLoading ? '✦ Coaching…' : aiReady ? '✦ Check with AI Coach' : '✦ Check with AI (Add Key in Sync)'}
        </button>
        <button id="coachSaveUsedBtn" type="button" class="btn-secondary-lg">
          ✓ Save Sentence &amp; Mark Used Today
        </button>
      </div>
    </div>

    ${coachCardHtml}
  `;

  viewPractice.querySelectorAll('button[data-cmode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.cmode === coachMode) return;
      coachMode = btn.dataset.cmode;
      coachInput = '';
      coachFollowUp = '';
      coachResult = null;
      coachError = '';
      renderPracticeView();
    });
  });

  document.getElementById('coachWordSelect')?.addEventListener('change', (e) => {
    coachWordId = e.target.value;
    coachInput = '';
    coachFollowUp = '';
    coachResult = null;
    coachError = '';
    renderPracticeView();
  });

  document.getElementById('coachSpeakTargetBtn')?.addEventListener('click', () => {
    if (activeWord) speakWord(activeWord.word, activeWord.audioUrl);
  });

  document.getElementById('coachNextWordBtn')?.addEventListener('click', () => {
    const pool = vocabulary.filter((w) => w.id !== activeWord?.id);
    if (!pool.length) return;
    const unmastered = pool.filter((w) => w.mastery !== 'mastered');
    const src = unmastered.length ? unmastered : pool;
    openCoachForWord(src[Math.floor(Math.random() * src.length)].id);
  });

  document.getElementById('coachSwap3Btn')?.addEventListener('click', () => {
    dailyFocus = getDailyFocus(vocabulary, true);
    coachInput = '';
    coachFollowUp = '';
    coachResult = null;
    coachError = '';
    scheduleAutoSync();
    renderPracticeView();
  });

  const ta = document.getElementById('coachTextarea');
  ta?.addEventListener('input', () => {
    coachInput = ta.value;
    viewPractice.querySelectorAll('#coachTargetPills .word-pill-target').forEach((pill) => {
      const w = pill.dataset.tword || '';
      const ok = sentenceUsesWord(coachInput, w);
      pill.classList.toggle('matched', ok);
      pill.textContent = `${ok ? '✓' : '○'} ${w}`;
    });
  });

  viewPractice.querySelectorAll('button[data-insert]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const chunk = btn.dataset.insert;
      if (!chunk || !ta) return;
      const cur = ta.value;
      ta.value = `${cur}${cur && !/\s$/.test(cur) ? ' ' : ''}${chunk} `;
      coachInput = ta.value;
      ta.dispatchEvent(new Event('input'));
      ta.focus();
    });
  });

  const saveAndMark = (sent) => {
    const clean = String(sent || '').trim();
    if (!clean) {
      showToast('Write a sentence first');
      ta?.focus();
      return;
    }
    const matched =
      coachMode === 'story' ? targets.filter((w) => sentenceUsesWord(clean, w.word)) : targets;
    const toMark = matched.length ? matched : targets.slice(0, 1);
    for (const w of toMark) markWordUsedToday(w.id, clean);
    refreshLocalState();
    scheduleAutoSync();
    showToast(
      toMark.length > 1
        ? `Saved story & marked ${toMark.length} words used ✓`
        : `Saved sentence & marked "${toMark[0].word}" active ✓`
    );
  };

  document.getElementById('coachSaveUsedBtn')?.addEventListener('click', () => saveAndMark(coachInput));

  document.getElementById('coachSubmitBtn')?.addEventListener('click', async () => {
    if (!coachInput.trim()) {
      coachError = 'Write a sentence first, then tap Check with AI Coach.';
      renderPracticeView();
      return;
    }
    coachLoading = true;
    coachError = '';
    renderPracticeView();

    const res = await coachSentence(
      {
        targetWords: targets.map((w) => w.word),
        userSentence: coachInput,
        contextHint: meaningHint,
        mode: coachMode,
      },
      settings
    );
    coachLoading = false;
    if (res.ok) {
      coachResult = res;
      coachError = '';
    } else {
      coachError = res.error || 'Could not reach AI Coach.';
    }
    renderPracticeView();
  });

  document.getElementById('coachListenNatBtn')?.addEventListener('click', () => {
    if (coachResult?.coach?.naturalVersion) speakWord(coachResult.coach.naturalVersion);
  });
  document.getElementById('coachSaveNatBtn')?.addEventListener('click', () => {
    saveAndMark(coachResult?.coach?.naturalVersion || coachInput);
  });
  document.getElementById('coachReplyBtn')?.addEventListener('click', () => {
    coachFollowUp = coachResult?.coach?.followUp || '';
    coachInput = '';
    coachResult = null;
    coachError = '';
    renderPracticeView();
  });
}

/* ---------------- Tab 3: Vocabulary List ---------------- */

function getScopedVocabForView() {
  if (vocabCollectionId === '__unassigned__') {
    return vocabulary.filter((w) => !w.collectionId || !getCollectionById(w.collectionId));
  }
  if (vocabCollectionId) {
    return vocabulary.filter((w) => w.collectionId === vocabCollectionId);
  }
  if (vocabCollectionTag) {
    const matchIds = new Set(
      collections
        .filter((c) => normalizeTags(c.tags).includes(vocabCollectionTag))
        .map((c) => c.id)
    );
    return vocabulary.filter((w) => w.collectionId && matchIds.has(w.collectionId));
  }
  return vocabulary;
}

function renderVocabView() {
  if (
    vocabCollectionId &&
    vocabCollectionId !== '__unassigned__' &&
    !getCollectionById(vocabCollectionId)
  ) {
    vocabCollectionId = '';
  }

  // Build Books & Albums metadata
  const colIdsSet = new Set(collections.map((c) => c.id));
  const countsByCol = new Map();
  let unassignedCount = 0;
  for (const w of vocabulary) {
    if (w.collectionId && colIdsSet.has(w.collectionId)) {
      countsByCol.set(w.collectionId, (countsByCol.get(w.collectionId) || 0) + 1);
    } else {
      unassignedCount += 1;
    }
  }

  const colTagCounts = new Map();
  for (const c of collections) {
    for (const tag of normalizeTags(c.tags)) {
      colTagCounts.set(tag, (colTagCounts.get(tag) || 0) + 1);
    }
  }
  if (vocabCollectionTag && !colTagCounts.has(vocabCollectionTag)) {
    vocabCollectionTag = '';
  }
  const orderedColTags = [
    ...COLLECTION_SUGGESTED_TAGS.filter((t) => colTagCounts.has(t)),
    ...Array.from(colTagCounts.keys())
      .filter((t) => !COLLECTION_SUGGESTED_TAGS.includes(t))
      .sort((a, b) => a.localeCompare(b)),
  ];
  const visibleCols = vocabCollectionTag
    ? collections.filter((c) => normalizeTags(c.tags).includes(vocabCollectionTag))
    : collections;
  const activeCol =
    vocabCollectionId && vocabCollectionId !== '__unassigned__'
      ? getCollectionById(vocabCollectionId)
      : null;

  const scoped = getScopedVocabForView();
  const now = Date.now();
  const counts = { all: scoped.length, due: 0, new: 0, learning: 0, active: 0, mastered: 0, tricky: 0 };
  const tagCounts = new Map();

  for (const w of scoped) {
    if (isWordDue(w, now)) counts.due += 1;
    if (isWordLeech(w)) counts.tricky += 1;
    if (w.mastery === 'learning') counts.learning += 1;
    else if (w.mastery === 'active') counts.active += 1;
    else if (w.mastery === 'mastered') counts.mastered += 1;
    else counts.new += 1;
    for (const t of normalizeTags(w.tags)) tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
  }

  const q = vocabSearch.trim().toLowerCase();
  const filtered = scoped
    .filter((item) => {
      if (vocabFilter === 'due' && !isWordDue(item, now)) return false;
      if (vocabFilter === 'tricky' && !isWordLeech(item)) return false;
      if (!['all', 'due', 'tricky'].includes(vocabFilter) && (item.mastery || 'new') !== vocabFilter) {
        return false;
      }
      if (vocabTag && !normalizeTags(item.tags).includes(vocabTag)) return false;
      if (!q) return true;
      const col = getCollectionById(item.collectionId);
      return (
        item.word.toLowerCase().includes(q) ||
        (item.vietnamese || '').toLowerCase().includes(q) ||
        (item.definition || '').toLowerCase().includes(q) ||
        (item.notes || '').toLowerCase().includes(q) ||
        normalizeTags(item.tags).some((t) => t.toLowerCase().includes(q)) ||
        (col && col.name.toLowerCase().includes(q)) ||
        (col && normalizeTags(col.tags).some((t) => t.toLowerCase().includes(q)))
      );
    })
    .sort((a, b) => {
      if (vocabSort === 'az') return a.word.localeCompare(b.word);
      if (vocabSort === 'used') return (Number(b.usedCount) || 0) - (Number(a.usedCount) || 0);
      if (vocabSort === 'due') {
        const ad = isWordDue(a, now) ? 0 : 1;
        const bd = isWordDue(b, now) ? 0 : 1;
        if (ad !== bd) return ad - bd;
        return (a.nextReviewAt || 0) - (b.nextReviewAt || 0);
      }
      return (b.createdAt || 0) - (a.createdAt || 0);
    });

  const orderedTags = [
    ...SITUATION_TAGS.filter((t) => tagCounts.has(t)),
    ...Array.from(tagCounts.keys()).filter((t) => !SITUATION_TAGS.includes(t)),
  ];

  const shelfHtml = `
    <div class="card" style="gap:9px;padding:12px 14px;">
      <div class="section-header">
        <span class="section-title">📚 Books &amp; Albums${collections.length ? ` (${collections.length})` : ''}</span>
        <button id="vocabNewColBtn" type="button" class="btn-pill-sm accent">+ Book / Album</button>
      </div>
      ${
        orderedColTags.length > 0
          ? `<div class="chip-scroll">
              <button type="button" class="chip ${!vocabCollectionTag ? 'active' : ''}" data-ctag="">All Shelves</button>
              ${orderedColTags
                .map(
                  (t) =>
                    `<button type="button" class="chip ${vocabCollectionTag === t ? 'active' : ''}" data-ctag="${escapeHtml(t)}">#${escapeHtml(t)} (${colTagCounts.get(t)})</button>`
                )
                .join('')}
            </div>`
          : ''
      }
      ${
        collections.length === 0
          ? `<div style="font-size:12.5px;color:var(--text-muted);">
              Organize words by <strong>📖 Books</strong> or <strong>🗂️ Albums / Shows</strong> — with independent tags for both books/albums and words.
            </div>`
          : `<div class="ios-col-row">
              <button type="button" class="ios-col-card ${!vocabCollectionId ? 'active' : ''}" data-cid="">
                <div class="ios-col-top">
                  <span class="ios-col-name">📚 ${vocabCollectionTag ? `#${escapeHtml(vocabCollectionTag)}` : 'All Words'}</span>
                  <span class="ios-col-count">${vocabCollectionTag ? scoped.length : vocabulary.length}</span>
                </div>
              </button>
              ${visibleCols
                .map((c) => {
                  const tags = normalizeTags(c.tags);
                  return `
                    <button type="button" class="ios-col-card ${vocabCollectionId === c.id ? 'active' : ''}" data-cid="${escapeHtml(c.id)}">
                      <div class="ios-col-top">
                        <span class="ios-col-name">${collectionIcon(c.type)} ${escapeHtml(c.name)}</span>
                        <span class="ios-col-count">${countsByCol.get(c.id) || 0}</span>
                      </div>
                      ${
                        tags.length > 0
                          ? `<div class="ios-col-tags">${tags
                              .slice(0, 2)
                              .map((t) => `<span class="ios-col-tag">#${escapeHtml(t)}</span>`)
                              .join('')}${tags.length > 2 ? `<span class="ios-col-tag">+${tags.length - 2}</span>` : ''}</div>`
                          : ''
                      }
                    </button>
                  `;
                })
                .join('')}
              ${
                !vocabCollectionTag && unassignedCount > 0
                  ? `<button type="button" class="ios-col-card ${vocabCollectionId === '__unassigned__' ? 'active' : ''}" data-cid="__unassigned__">
                      <div class="ios-col-top">
                        <span class="ios-col-name">📝 Unassigned</span>
                        <span class="ios-col-count">${unassignedCount}</span>
                      </div>
                    </button>`
                  : ''
              }
            </div>`
      }
      ${
        activeCol
          ? (() => {
              const colTags = normalizeTags(activeCol.tags);
              const wordCount = countsByCol.get(activeCol.id) || 0;
              return `
                <div class="block-sky" style="display:flex;flex-direction:column;gap:7px;">
                  <div class="section-header" style="align-items:flex-start;">
                    <div>
                      <div style="font-size:14.5px;font-weight:800;color:var(--text);">${collectionIcon(activeCol.type)} ${escapeHtml(activeCol.name)} <span style="font-size:12px;font-weight:600;opacity:0.75;">(${wordCount})</span></div>
                      ${activeCol.notes ? `<div style="font-size:12px;color:var(--text-muted);margin-top:2px;">${escapeHtml(activeCol.notes)}</div>` : ''}
                    </div>
                    <button type="button" id="vocabClearColBtn" class="btn-pill-sm">✕ All</button>
                  </div>
                  ${
                    colTags.length > 0
                      ? `<div class="chip-wrap">${colTags
                          .map((t) => `<span class="ios-col-tag">#${escapeHtml(t)}</span>`)
                          .join('')}</div>`
                      : ''
                  }
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button type="button" id="vocabColFlashcardsBtn" class="btn-pill-sm accent">⚡ Flashcards</button>
                    <button type="button" id="vocabColAddWordBtn" class="btn-pill-sm">+ Word</button>
                    <button type="button" id="vocabColEditBtn" class="btn-pill-sm">Edit</button>
                  </div>
                </div>
              `;
            })()
          : ''
      }
    </div>
  `;

  const listHtml =
    vocabulary.length === 0
      ? `<div class="empty-card"><div class="empty-title">No saved words yet</div><div class="empty-desc">Sync from Chrome, tap <strong>🔍</strong> above to look up a word, or tap <strong>+</strong> to add words.</div>${vocabSearch.trim() ? `<button type="button" id="vocabLookupQueryBtn" class="btn-primary-lg" style="margin-top:6px;">🔍 Look up “${escapeHtml(vocabSearch.trim())}”</button>` : ''}</div>`
      : filtered.length === 0
        ? `<div class="empty-card"><div class="empty-title">${activeCol ? `No words in "${escapeHtml(activeCol.name)}"` : 'No matching words'}</div><div class="empty-desc">${activeCol ? 'Tap <strong>+ Word</strong> above to add words to this book/album, or edit existing words to assign them here.' : 'Try a different search, book/album, or tag filter.'}</div>${vocabSearch.trim() ? `<button type="button" id="vocabLookupQueryBtn" class="btn-primary-lg" style="margin-top:6px;">🔍 Look up “${escapeHtml(vocabSearch.trim())}”</button>` : ''}</div>`
        : filtered
            .map((item) => {
              const mastery = item.mastery || 'new';
              const used = Number(item.usedCount) || 0;
              const leech = isWordLeech(item);
              const tags = normalizeTags(item.tags);
              const col = getCollectionById(item.collectionId);
              const userSents = Array.isArray(item.userSentences) ? item.userSentences : [];
              return `
                <article class="card" data-wid="${escapeHtml(item.id)}">
                  <div class="section-header" style="align-items:flex-start;">
                    <div style="min-width:0;">
                      <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                        <span style="font-size:18px;font-weight:800;word-break:break-word;">${escapeHtml(item.word)}</span>
                        ${item.phonetic ? `<span class="phonetic-pill">${escapeHtml(item.phonetic)}</span>` : ''}
                      </div>
                    </div>
                    <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                      <button type="button" class="mastery-pill mastery-${escapeHtml(mastery)}" data-vact="mastery">${escapeHtml(mastery)}</button>
                      <button type="button" class="icon-circle speak" data-vact="speak" title="Pronounce">🔊</button>
                    </div>
                  </div>

                  ${
                    col || leech || used > 0 || tags.length > 0
                      ? `<div class="chip-wrap">
                          ${col ? `<button type="button" class="ios-col-badge" data-vact="filter-col" data-col-id="${escapeHtml(col.id)}">${collectionIcon(col.type)} ${escapeHtml(col.name)}</button>` : ''}
                          ${leech ? `<button type="button" class="btn-pill-sm" style="border-color:var(--danger-border);color:var(--danger-text);background:var(--danger-bg);" data-vact="hook">⚠ Tricky • Add hook</button>` : ''}
                          ${used > 0 ? `<span class="btn-pill-sm used" style="cursor:default;">Used ${used}×</span>` : ''}
                          ${tags.map((t) => `<span class="btn-pill-sm" style="cursor:default;">#${escapeHtml(t)}</span>`).join('')}
                        </div>`
                      : ''
                  }

                  ${renderExplanationBlocks(item)}

                  ${item.notes ? `<div class="block-note"><strong>Memory Hook:</strong> ${escapeHtml(item.notes)}</div>` : ''}

                  ${
                    userSents.length > 0
                      ? `<div class="block-vi" style="font-weight:450;font-size:13px;">
                          <div class="block-label" style="color:var(--vi-text);margin-bottom:3px;">My Everyday Sentences</div>
                          ${userSents.slice(0, 2).map((s) => `<div>“${highlightWordInSentence(s, item.word)}”</div>`).join('')}
                        </div>`
                      : ''
                  }

                  ${item.contextSentence ? `<div class="block-context">${highlightWordInSentence(item.contextSentence, item.word)}</div>` : ''}

                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-top:2px;">
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                      <button type="button" class="btn-pill-sm accent" data-vact="coach">✍️ Practice</button>
                      <button type="button" class="btn-pill-sm used" data-vact="used">✓ Used</button>
                    </div>
                    <button type="button" class="btn-pill-sm" data-vact="edit">Edit</button>
                  </div>
                </article>
              `;
            })
            .join('');

  viewVocab.innerHTML = `
    ${shelfHtml}

    <div class="search-row">
      <input id="vocabSearchInput" type="search" class="ios-input" value="${escapeHtml(vocabSearch)}" placeholder="Search words, books, albums, tags…" />
      <select id="vocabSortSelect" class="ios-select">
        <option value="newest" ${vocabSort === 'newest' ? 'selected' : ''}>Newest</option>
        <option value="due" ${vocabSort === 'due' ? 'selected' : ''}>Due First</option>
        <option value="used" ${vocabSort === 'used' ? 'selected' : ''}>Most Used</option>
        <option value="az" ${vocabSort === 'az' ? 'selected' : ''}>A → Z</option>
      </select>
    </div>

    <div class="chip-scroll">
      <button type="button" class="chip ${vocabFilter === 'all' ? 'active' : ''}" data-vf="all">All (${counts.all})</button>
      <button type="button" class="chip ${vocabFilter === 'due' ? 'active' : ''}" data-vf="due">Due (${counts.due})</button>
      <button type="button" class="chip ${vocabFilter === 'new' ? 'active' : ''}" data-vf="new">New (${counts.new})</button>
      <button type="button" class="chip ${vocabFilter === 'learning' ? 'active' : ''}" data-vf="learning">Learning (${counts.learning})</button>
      <button type="button" class="chip ${vocabFilter === 'active' ? 'active' : ''}" data-vf="active">Active (${counts.active})</button>
      <button type="button" class="chip ${vocabFilter === 'mastered' ? 'active' : ''}" data-vf="mastered">Mastered (${counts.mastered})</button>
      ${
        counts.tricky > 0 || vocabFilter === 'tricky'
          ? `<button type="button" class="chip tricky ${vocabFilter === 'tricky' ? 'active' : ''}" data-vf="tricky">⚠ Tricky (${counts.tricky})</button>`
          : ''
      }
    </div>

    ${
      orderedTags.length > 0
        ? `<div class="chip-scroll">
            <button type="button" class="chip ${!vocabTag ? 'active' : ''}" data-vt="">All Word Tags</button>
            ${orderedTags.map((t) => `<button type="button" class="chip ${vocabTag === t ? 'active' : ''}" data-vt="${escapeHtml(t)}">#${escapeHtml(t)} (${tagCounts.get(t)})</button>`).join('')}
          </div>`
        : ''
    }

    <div id="vocabCardsContainer" style="display:flex;flex-direction:column;gap:12px;">
      ${listHtml}
    </div>
  `;

  document.getElementById('vocabLookupQueryBtn')?.addEventListener('click', () => {
    const q = vocabSearch.trim();
    switchTab('lookup');
    iosLookupPage.lookup(q);
  });
  document.getElementById('vocabNewColBtn')?.addEventListener('click', () => {
    openCollectionSheet(null);
  });
  document.getElementById('vocabClearColBtn')?.addEventListener('click', () => {
    vocabCollectionId = '';
    renderVocabView();
  });
  document.getElementById('vocabColEditBtn')?.addEventListener('click', () => {
    const col = getCollectionById(vocabCollectionId);
    if (col) openCollectionSheet(col);
  });
  document.getElementById('vocabColAddWordBtn')?.addEventListener('click', () => {
    openWordSheet(null, false, vocabCollectionId);
  });
  document.getElementById('vocabColFlashcardsBtn')?.addEventListener('click', () => {
    fcCollectionId = vocabCollectionId;
    practiceSubTab = 'flashcards';
    deckMode = 'all';
    buildDeck(false);
    switchTab('practice');
  });

  viewVocab.querySelectorAll('button[data-ctag]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const clicked = btn.dataset.ctag || '';
      vocabCollectionTag = vocabCollectionTag === clicked ? '' : clicked;
      if (vocabCollectionTag && vocabCollectionId) {
        const cur = getCollectionById(vocabCollectionId);
        if (!cur || !normalizeTags(cur.tags).includes(vocabCollectionTag)) {
          vocabCollectionId = '';
        }
      }
      renderVocabView();
    });
  });

  viewVocab.querySelectorAll('button[data-cid]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.cid || '';
      vocabCollectionId = vocabCollectionId === id ? '' : id;
      renderVocabView();
    });
  });

  const searchInp = document.getElementById('vocabSearchInput');
  searchInp?.addEventListener('input', () => {
    const pos = searchInp.selectionStart;
    vocabSearch = searchInp.value;
    renderVocabView();
    const again = document.getElementById('vocabSearchInput');
    if (again) {
      again.focus();
      again.setSelectionRange(pos, pos);
    }
  });
  document.getElementById('vocabSortSelect')?.addEventListener('change', (e) => {
    vocabSort = e.target.value;
    renderVocabView();
  });
  viewVocab.querySelectorAll('button[data-vf]').forEach((btn) => {
    btn.addEventListener('click', () => {
      vocabFilter = btn.dataset.vf;
      renderVocabView();
    });
  });
  viewVocab.querySelectorAll('button[data-vt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      vocabTag = vocabTag === btn.dataset.vt ? '' : btn.dataset.vt;
      renderVocabView();
    });
  });

  document.getElementById('vocabCardsContainer')?.addEventListener('click', (e) => {
    const chunkBtn = e.target.closest('button[data-speak-chunk]');
    if (chunkBtn?.dataset.speakChunk) {
      speakWord(chunkBtn.dataset.speakChunk);
      return;
    }
    const btn = e.target.closest('button[data-vact]');
    if (!btn) return;
    const act = btn.dataset.vact;
    if (act === 'filter-col') {
      const colId = btn.dataset.colId || '';
      vocabCollectionId = vocabCollectionId === colId ? '' : colId;
      renderVocabView();
      return;
    }

    const card = btn.closest('article[data-wid]');
    const word = vocabulary.find((w) => w.id === card?.dataset.wid);
    if (!word) return;

    if (act === 'speak') {
      speakWord(word.word, word.audioUrl);
    } else if (act === 'mastery') {
      const next = nextMastery(word.mastery || 'new');
      updateWordMastery(word.id, next);
      refreshLocalState();
      renderVocabView();
      scheduleAutoSync();
      showToast(`Marked "${word.word}" as ${next}`);
    } else if (act === 'coach') {
      openCoachForWord(word.id);
    } else if (act === 'used') {
      markWordUsedToday(word.id);
      refreshLocalState();
      renderVocabView();
      scheduleAutoSync();
      showToast(`Logged real-life use for "${word.word}" ✓`);
    } else if (act === 'edit') {
      openWordSheet(word, false);
    } else if (act === 'hook') {
      openWordSheet(word, true);
    }
  });
}

/* ---------------- Tab 4: Sync & Settings ---------------- */

function renderSyncView() {
  const meta = getSyncMeta();
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)')?.matches || window.navigator.standalone === true;

  viewSync.innerHTML = `
    <div class="card">
      <div class="section-header">
        <span class="section-title">📱 Private GitHub Gist Sync</span>
        <span class="section-meta">${settings.gistToken ? 'Connected' : 'Not linked'}</span>
      </div>
      <div style="font-size:13px;color:var(--text-muted);">
        Paste the exact same GitHub Personal Access Token (<code>gist</code> scope) you used in the Chrome Extension. Your Gist is auto-discovered and stays 100% private. API keys are never uploaded.
      </div>
      <div class="field-group">
        <label for="syncTokenInput" class="field-label">GitHub Token (<code>gist</code> scope)</label>
        <div class="inline-field">
          <input
            id="syncTokenInput"
            type="${showTokenPlain ? 'text' : 'password'}"
            class="ios-input"
            value="${escapeHtml(settings.gistToken || '')}"
            placeholder="ghp_… or github_pat_…"
            autocomplete="off"
            autocapitalize="none"
            autocorrect="off"
            spellcheck="false"
            inputmode="text"
          />
          <button id="pasteTokenBtn" type="button" class="btn-outline-sm">Paste</button>
          <button id="toggleTokenVisBtn" type="button" class="btn-outline-sm">${showTokenPlain ? 'Hide' : 'Show'}</button>
        </div>
        <a href="https://github.com/settings/tokens/new?description=Steven-Look-up+Vocab+Sync&scopes=gist" target="_blank" rel="noopener noreferrer" style="font-size:12.5px;color:var(--accent-text);text-decoration:underline;">
          Create GitHub token with only “gist” scope →
        </a>
      </div>
      <div class="field-group">
        <label for="syncGistIdInput" class="field-label">Private Gist ID (optional — auto-detected)</label>
        <input
          id="syncGistIdInput"
          type="text"
          class="ios-input"
          value="${escapeHtml(settings.gistId || '')}"
          placeholder="Leave blank to auto-find"
          autocomplete="off"
          autocapitalize="none"
          autocorrect="off"
          spellcheck="false"
        />
      </div>
      <label class="toggle-row">
        <span>Auto-sync on changes &amp; launch</span>
        <input id="syncAutoToggle" type="checkbox" ${settings.autoSync !== false ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--accent);" />
      </label>
      ${
        syncStatusMsg
          ? `<div class="${syncStatusOk ? 'block-vi' : 'fc-type-feedback miss'}" style="font-size:12.5px;font-weight:650;">${escapeHtml(syncStatusMsg)}</div>`
          : meta?.syncedAt
            ? `<div class="block-vi" style="font-size:12.5px;font-weight:600;">Last synced ${new Date(meta.syncedAt).toLocaleString()} • ${meta.wordCount} words</div>`
            : ''
      }
      <button id="saveAndSyncBtn" type="button" class="btn-primary-lg" ${isSyncing ? 'disabled' : ''}>
        ${isSyncing ? 'Syncing…' : '⇄ Save & Sync Now'}
      </button>
    </div>

    ${
      !isStandalone
        ? `
      <div class="card">
        <div class="section-title">📲 Install as iPhone App</div>
        <div style="font-size:13.5px;color:var(--text-body);line-height:1.55;">
          1. Open this page in <strong>Safari</strong> on your iPhone.<br/>
          2. Tap the <strong>Share</strong> button (square with arrow ↑).<br/>
          3. Tap <strong>Add to Home Screen</strong> → <strong>Add</strong>.<br/>
          Works full-screen &amp; offline like a native iOS app!
        </div>
      </div>
    `
        : ''
    }

    <div class="card">
      <div class="section-title">✦ AI &amp; US Voice (Local Only)</div>
      <div style="font-size:12.5px;color:var(--text-muted);">
        Stored only on this iPhone — never uploaded to GitHub. US English API TTS only (no Google Speech).
      </div>

      ${(() => {
        const activeTtsProv =
          resolveTtsProvider(settings) ||
          (settings.ttsProvider && settings.ttsProvider !== 'auto' ? settings.ttsProvider : 'openai');
        const voiceList = TTS_VOICES[activeTtsProv] || TTS_VOICES.openai;
        const currentVoice = getActiveTtsVoice(activeTtsProv, settings);
        const provLabelMap = {
          openai: 'OpenAI US Voice',
          groq: 'Groq Orpheus US Voice',
          elevenlabs: 'ElevenLabs US Voice',
        };
        const curRate = Number(settings.ttsRate) || 0.95;
        return `
      <div class="two-col">
        <div class="field-group">
          <label for="setAiProvider" class="field-label">AI Engine</label>
          <select id="setAiProvider" class="ios-select" style="font-size:14px;">
            <option value="auto" ${settings.aiProvider === 'auto' ? 'selected' : ''}>Auto</option>
            <option value="openai" ${settings.aiProvider === 'openai' ? 'selected' : ''}>OpenAI</option>
            <option value="groq" ${settings.aiProvider === 'groq' ? 'selected' : ''}>Groq</option>
            <option value="grok" ${settings.aiProvider === 'grok' ? 'selected' : ''}>xAI Grok</option>
            <option value="gemini" ${settings.aiProvider === 'gemini' ? 'selected' : ''}>Gemini</option>
          </select>
        </div>
        <div class="field-group">
          <label for="setTtsProvider" class="field-label">US Voice Engine</label>
          <select id="setTtsProvider" class="ios-select" style="font-size:14px;">
            <option value="auto" ${settings.ttsProvider === 'auto' ? 'selected' : ''}>Auto</option>
            <option value="openai" ${settings.ttsProvider === 'openai' ? 'selected' : ''}>OpenAI TTS</option>
            <option value="groq" ${settings.ttsProvider === 'groq' ? 'selected' : ''}>Groq Orpheus</option>
            <option value="elevenlabs" ${settings.ttsProvider === 'elevenlabs' ? 'selected' : ''}>ElevenLabs</option>
          </select>
        </div>
      </div>

      <div class="field-group">
        <label for="setTtsVoice" class="field-label">${provLabelMap[activeTtsProv] || 'US Voice'}</label>
        <div class="inline-field">
          <select id="setTtsVoice" class="ios-select" style="flex:1;font-size:14px;" data-voice-prov="${escapeHtml(activeTtsProv)}">
            ${voiceList
              .map(
                (v) =>
                  `<option value="${escapeHtml(v.id)}" ${currentVoice === v.id ? 'selected' : ''}>${escapeHtml(v.name)}</option>`
              )
              .join('')}
            ${
              !voiceList.some((v) => v.id === currentVoice)
                ? `<option value="${escapeHtml(currentVoice)}" selected>Custom (${escapeHtml(currentVoice.slice(0, 12))})</option>`
                : ''
            }
          </select>
          <button id="testTtsVoiceBtn" type="button" class="btn-outline-sm">🔊 Test</button>
        </div>
      </div>

      ${
        activeTtsProv === 'elevenlabs'
          ? `<div class="field-group">
              <label for="setElevenCustomVoice" class="field-label">Custom ElevenLabs Voice ID (optional)</label>
              <input id="setElevenCustomVoice" type="text" class="ios-input" value="${escapeHtml(settings.elevenlabsTtsVoice || '')}" placeholder="e.g. EXAVITQu4vr4xnSDxMaL" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" />
            </div>`
          : ''
      }

      <div class="field-group">
        <label for="setTtsRate" class="field-label">Speaking Speed</label>
        <select id="setTtsRate" class="ios-select" style="font-size:14px;">
          <option value="0.75" ${Math.abs(curRate - 0.75) < 0.03 ? 'selected' : ''}>0.75× Slower (Careful)</option>
          <option value="0.85" ${Math.abs(curRate - 0.85) < 0.03 ? 'selected' : ''}>0.85× Clear</option>
          <option value="0.95" ${Math.abs(curRate - 0.95) < 0.03 ? 'selected' : ''}>0.95× Natural (Default)</option>
          <option value="1.05" ${Math.abs(curRate - 1.05) < 0.03 ? 'selected' : ''}>1.05× Conversational</option>
          <option value="1.15" ${Math.abs(curRate - 1.15) < 0.03 ? 'selected' : ''}>1.15× Fast</option>
        </select>
      </div>
        `;
      })()}

      <div class="field-group">
        <label for="setOpenAiKey" class="field-label">OpenAI API Key (Lookup + Coach + US TTS)</label>
        <input id="setOpenAiKey" type="text" class="ios-input" value="${escapeHtml(settings.openaiApiKey || '')}" placeholder="sk-…" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" />
      </div>
      <div class="field-group">
        <label for="setGroqKey" class="field-label">Groq API Key (Lookup + Coach + Orpheus US TTS)</label>
        <input id="setGroqKey" type="text" class="ios-input" value="${escapeHtml(settings.groqApiKey || '')}" placeholder="gsk_…" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" />
      </div>
      <div class="field-group">
        <label for="setElevenKey" class="field-label">ElevenLabs API Key (US Voices)</label>
        <input id="setElevenKey" type="text" class="ios-input" value="${escapeHtml(settings.elevenlabsApiKey || '')}" placeholder="sk_…" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" />
      </div>
      <div class="field-group">
        <label for="setGeminiKey" class="field-label">Gemini API Key (Lookup + Coach)</label>
        <input id="setGeminiKey" type="text" class="ios-input" value="${escapeHtml(settings.geminiApiKey || '')}" placeholder="AIza…" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" />
      </div>
      <div class="field-group">
        <label for="setGrokKey" class="field-label">xAI Grok API Key (Lookup + Coach)</label>
        <input id="setGrokKey" type="text" class="ios-input" value="${escapeHtml(settings.grokApiKey || '')}" placeholder="xai-…" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" />
      </div>
      <button id="saveAiSettingsBtn" type="button" class="btn-secondary-lg">Save AI &amp; Voice Settings</button>
    </div>

    <div class="card">
      <div class="section-title">Appearance &amp; Backup</div>
      <div class="two-col">
        <div class="field-group">
          <label for="setTheme" class="field-label">Theme</label>
          <select id="setTheme" class="ios-select" style="font-size:14px;">
            <option value="system" ${settings.theme === 'system' ? 'selected' : ''}>System</option>
            <option value="light" ${settings.theme === 'light' ? 'selected' : ''}>Paper Light</option>
            <option value="calm" ${settings.theme === 'calm' ? 'selected' : ''}>Warm Calm</option>
            <option value="dark" ${settings.theme === 'dark' ? 'selected' : ''}>Obsidian Dark</option>
          </select>
        </div>
        <div class="field-group">
          <label for="setLangOrder" class="field-label">Card Order</label>
          <select id="setLangOrder" class="ios-select" style="font-size:14px;">
            <option value="en-first" ${settings.langOrder === 'en-first' ? 'selected' : ''}>EN First</option>
            <option value="vi-first" ${settings.langOrder === 'vi-first' ? 'selected' : ''}>VI First</option>
          </select>
        </div>
      </div>
      <div class="field-group" style="margin-top:8px;">
        <label for="setLookupFontScale" class="field-label">Lookup Definition Text Size</label>
        <select id="setLookupFontScale" class="ios-select" style="font-size:14px;">
          ${(() => {
            const fs = Number(settings.lookupFontScale) || 1;
            const opts = [
              [0.85, 'Small (85%)'],
              [1.0, 'Default (100%)'],
              [1.15, 'Large (115%)'],
              [1.3, 'Extra Large (130%)'],
              [1.45, 'Huge (145%)'],
            ];
            return opts
              .map(
                ([val, label]) =>
                  `<option value="${val}" ${Math.abs(fs - val) < 0.04 ? 'selected' : ''}>${label}</option>`
              )
              .join('');
          })()}
        </select>
      </div>
      <div class="field-group" style="margin-top:8px;">
        <label for="setAiStyle" class="field-label">AI Explanation &amp; Coach Style</label>
        <select id="setAiStyle" class="ios-select" style="font-size:14px;">
          <option value="everyday" ${(settings.aiStyle || 'everyday') === 'everyday' ? 'selected' : ''}>Everyday Spoken American</option>
          <option value="intermediate" ${settings.aiStyle === 'intermediate' ? 'selected' : ''}>Intermediate Learner (B1–B2)</option>
          <option value="advanced" ${settings.aiStyle === 'advanced' ? 'selected' : ''}>Advanced Nuance &amp; Idioms (C1–C2)</option>
          <option value="business" ${settings.aiStyle === 'business' ? 'selected' : ''}>Work, Tech &amp; Business English</option>
          <option value="ielts" ${settings.aiStyle === 'ielts' ? 'selected' : ''}>Academic &amp; IELTS Band 7.5+</option>
        </select>
      </div>
      <div class="two-col" style="margin-top:10px;">
        <button id="exportJsonBtn" type="button" class="btn-secondary-lg">Export JSON</button>
        <button id="importJsonBtn" type="button" class="btn-secondary-lg">Import JSON</button>
      </div>
    </div>
  `;

  const syncTokenInput = document.getElementById('syncTokenInput');
  const syncGistIdInput = document.getElementById('syncGistIdInput');

  // Persist typed/pasted token immediately so switching apps on iPhone never loses it
  syncTokenInput?.addEventListener('change', () => {
    settings = updateSettings({ gistToken: syncTokenInput.value.trim() });
  });
  syncGistIdInput?.addEventListener('change', () => {
    settings = updateSettings({ gistId: syncGistIdInput.value.trim() });
  });

  document.getElementById('pasteTokenBtn')?.addEventListener('click', async () => {
    try {
      const clip = await navigator.clipboard?.readText?.();
      if (clip && clip.trim()) {
        syncTokenInput.value = clip.trim();
        settings = updateSettings({ gistToken: clip.trim() });
        showToast('Pasted token ✓ — tap Save & Sync Now');
      } else {
        syncTokenInput?.focus();
        showToast('Clipboard is empty — tap inside the box and paste');
      }
    } catch {
      syncTokenInput?.focus();
      showToast('Tap inside the token box and choose Paste');
    }
  });

  document.getElementById('toggleTokenVisBtn')?.addEventListener('click', () => {
    if (syncTokenInput) {
      settings = updateSettings({ gistToken: syncTokenInput.value.trim() });
    }
    showTokenPlain = !showTokenPlain;
    renderSyncView();
  });

  document.getElementById('saveAndSyncBtn')?.addEventListener('click', async () => {
    const token = (syncTokenInput?.value || '').replace(/\s+/g, '').trim();
    const gistId = (syncGistIdInput?.value || '').trim();
    const autoSync = Boolean(document.getElementById('syncAutoToggle')?.checked);
    settings = updateSettings({ gistToken: token, gistId, autoSync });
    if (!token) {
      syncStatusOk = true;
      syncStatusMsg = 'Disconnected GitHub Gist sync.';
      showToast('Disconnected GitHub Gist sync');
      updateHeaderChrome();
      renderSyncView();
      return;
    }
    await runSyncNow({ silent: false, token, gistId });
  });

  function readAndPersistAiVoiceFields() {
    const voiceSel = document.getElementById('setTtsVoice');
    const provForVoice = voiceSel?.dataset.voiceProv || 'openai';
    const voiceKey = getVoiceSettingKey(provForVoice);
    const customEleven = document.getElementById('setElevenCustomVoice')?.value?.trim();
    const chosenVoice =
      provForVoice === 'elevenlabs' && customEleven ? customEleven : voiceSel?.value;

    settings = updateSettings({
      aiProvider: document.getElementById('setAiProvider')?.value || settings.aiProvider,
      ttsProvider: document.getElementById('setTtsProvider')?.value || settings.ttsProvider,
      ...(chosenVoice ? { [voiceKey]: chosenVoice } : {}),
      ttsRate: Number(document.getElementById('setTtsRate')?.value) || 0.95,
      openaiApiKey: document.getElementById('setOpenAiKey')?.value.trim() ?? settings.openaiApiKey,
      groqApiKey: document.getElementById('setGroqKey')?.value.trim() ?? settings.groqApiKey,
      elevenlabsApiKey:
        document.getElementById('setElevenKey')?.value.trim() ?? settings.elevenlabsApiKey,
      geminiApiKey: document.getElementById('setGeminiKey')?.value.trim() ?? settings.geminiApiKey,
      grokApiKey: document.getElementById('setGrokKey')?.value.trim() ?? settings.grokApiKey,
    });
  }

  document.getElementById('setTtsProvider')?.addEventListener('change', () => {
    readAndPersistAiVoiceFields();
    renderSyncView();
  });

  document.getElementById('setTtsVoice')?.addEventListener('change', (e) => {
    const prov = e.target.dataset.voiceProv || 'openai';
    const key = getVoiceSettingKey(prov);
    settings = updateSettings({ [key]: e.target.value });
    const customInput = document.getElementById('setElevenCustomVoice');
    if (customInput && prov === 'elevenlabs') customInput.value = e.target.value;
    showToast('Updated US Voice ✓');
  });

  document.getElementById('setElevenCustomVoice')?.addEventListener('change', (e) => {
    const val = e.target.value.trim();
    if (val) {
      settings = updateSettings({ elevenlabsTtsVoice: val });
      showToast('Saved custom ElevenLabs voice ✓');
    }
  });

  document.getElementById('setTtsRate')?.addEventListener('change', (e) => {
    settings = updateSettings({ ttsRate: Number(e.target.value) || 0.95 });
    showToast(`Voice speed: ${settings.ttsRate}×`);
  });

  document.getElementById('testTtsVoiceBtn')?.addEventListener('click', async () => {
    readAndPersistAiVoiceFields();
    const btn = document.getElementById('testTtsVoiceBtn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = '…';
    }
    try {
      const res = await speakUsText("Welcome back! Let's practice American English.", '', settings);
      if (!res?.ok) showToast(res?.error || 'Add an OpenAI, Groq, or ElevenLabs key first');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '🔊 Test';
      }
    }
  });

  document.getElementById('saveAiSettingsBtn')?.addEventListener('click', () => {
    readAndPersistAiVoiceFields();
    renderSyncView();
    showToast('Saved AI & US Voice settings ✓');
  });

  document.getElementById('setTheme')?.addEventListener('change', (e) => {
    settings = updateSettings({ theme: e.target.value });
    applyTheme(settings.theme);
  });

  document.getElementById('setLangOrder')?.addEventListener('change', (e) => {
    settings = updateSettings({ langOrder: e.target.value });
    showToast('Updated explanation order');
  });

  document.getElementById('setLookupFontScale')?.addEventListener('change', (e) => {
    const scale = Number(e.target.value) || 1;
    settings = updateSettings({ lookupFontScale: scale });
    applyLookupFontScale(scale);
    showToast(`Lookup text size: ${Math.round(scale * 100)}%`);
  });

  document.getElementById('setAiStyle')?.addEventListener('change', (e) => {
    settings = updateSettings({ aiStyle: e.target.value || 'everyday' });
    showToast('Updated AI Coach style ✓');
  });

  document.getElementById('exportJsonBtn')?.addEventListener('click', () => {
    const blob = new Blob(
      [
        JSON.stringify(
          { version: '2.2.1', exportedAt: new Date().toISOString(), collections, vocabulary },
          null,
          2
        ),
      ],
      { type: 'application/json' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `steven-vocab-ios-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Exported ${vocabulary.length} words & ${collections.length} books/albums`);
  });

  document.getElementById('importJsonBtn')?.addEventListener('click', () => {
    importJsonInput.value = '';
    importJsonInput.click();
  });
}

importJsonInput.addEventListener('change', async () => {
  const file = importJsonInput.files?.[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const idMap = new Map();
    if (Array.isArray(data?.collections)) {
      for (const col of data.collections) {
        if (!col?.name) continue;
        try {
          const saved = saveCollection({
            name: col.name,
            type: col.type,
            tags: col.tags,
            notes: col.notes,
          });
          if (saved?.collection && col.id) idMap.set(col.id, saved.collection.id);
        } catch {
          // ignore malformed collection
        }
      }
    }
    let items = Array.isArray(data) ? data : Array.isArray(data?.vocabulary) ? data.vocabulary : [];
    if (idMap.size > 0) {
      items = items.map((w) =>
        w?.collectionId && idMap.has(w.collectionId)
          ? { ...w, collectionId: idMap.get(w.collectionId) }
          : w
      );
    }
    const res = importVocabularyItems(items);
    refreshLocalState();
    renderActiveView();
    scheduleAutoSync();
    showToast(`Imported ${res.added} new words`);
  } catch {
    showToast('Invalid JSON backup file');
  }
});

/* ---------------- Add / Edit Word Bottom Sheet ---------------- */

function populateSheetCollectionSelect(selectedId = '') {
  if (!sheetCollectionSelect) return;
  sheetCollectionSelect.innerHTML = [
    `<option value="">— None (Unassigned) —</option>`,
    ...collections.map(
      (c) =>
        `<option value="${escapeHtml(c.id)}" ${c.id === selectedId ? 'selected' : ''}>${collectionIcon(c.type)} ${escapeHtml(c.name)}</option>`
    ),
  ].join('');
  sheetCollectionSelect.value = selectedId && getCollectionById(selectedId) ? selectedId : '';
}

function renderSheetTagChips() {
  const active = new Set(normalizeTags(sheetTagsInput.value));
  sheetTagChips.innerHTML = SITUATION_TAGS.map(
    (tag) =>
      `<button type="button" class="chip ${active.has(tag) ? 'active' : ''}" data-stag="${escapeHtml(tag)}">#${escapeHtml(tag)}</button>`
  ).join('');
}

sheetTagChips.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-stag]');
  if (!btn) return;
  const tag = btn.dataset.stag;
  const cur = normalizeTags(sheetTagsInput.value);
  const next = cur.includes(tag) ? cur.filter((t) => t !== tag) : [...cur, tag];
  sheetTagsInput.value = next.join(', ');
  renderSheetTagChips();
});

sheetTagsInput.addEventListener('input', renderSheetTagChips);

function openWordSheet(item = null, focusNotes = false, presetCollectionId = '') {
  editingWordId = item ? item.id : null;
  sheetAudioUrl = item?.audioUrl || '';
  wordSheetTitle.textContent = item ? 'Edit Word' : 'Add Word';
  sheetWordInput.value = item?.word || '';
  sheetPhoneticInput.value = item?.phonetic || '';
  sheetPosInput.value = item?.partOfSpeech || '';
  sheetViInput.value = item?.vietnamese || '';
  sheetDefInput.value = item?.definition || '';
  sheetContextInput.value = item?.contextSentence || '';
  const defaultColId =
    item !== null
      ? item.collectionId || ''
      : presetCollectionId ||
        (vocabCollectionId && vocabCollectionId !== '__unassigned__' ? vocabCollectionId : '');
  populateSheetCollectionSelect(defaultColId);
  sheetTagsInput.value = normalizeTags(item?.tags).join(', ');
  sheetNotesInput.value = item?.notes || '';
  deleteWordSheetBtn.classList.toggle('hidden', !item);
  renderSheetTagChips();
  wordSheetBackdrop.classList.remove('hidden');
  (focusNotes ? sheetNotesInput : sheetWordInput).focus();
}

function closeWordSheet() {
  wordSheetBackdrop.classList.add('hidden');
  editingWordId = null;
  sheetAudioUrl = '';
}

topAddBtn.addEventListener('click', () => openWordSheet(null));
closeWordSheetBtn.addEventListener('click', closeWordSheet);
wordSheetBackdrop.addEventListener('click', (e) => {
  if (e.target === wordSheetBackdrop) closeWordSheet();
});

sheetNewCollectionBtn?.addEventListener('click', () => {
  openCollectionSheet(null, (createdCol) => {
    if (createdCol) populateSheetCollectionSelect(createdCol.id);
  });
});

sheetAutoFillBtn.addEventListener('click', async () => {
  const q = sheetWordInput.value.trim();
  if (!q) {
    sheetWordInput.focus();
    return;
  }
  sheetAutoFillBtn.disabled = true;
  sheetAutoFillBtn.textContent = '…';
  try {
    const d = await autoFillWordOnMobile(q);
    if (d.ok) {
      if (d.phonetic && !sheetPhoneticInput.value.trim()) sheetPhoneticInput.value = d.phonetic;
      if (d.partOfSpeech && !sheetPosInput.value.trim()) sheetPosInput.value = d.partOfSpeech;
      if (d.vietnamese && !sheetViInput.value.trim()) sheetViInput.value = d.vietnamese;
      if (d.definition && !sheetDefInput.value.trim()) sheetDefInput.value = d.definition;
      if (d.example && !sheetContextInput.value.trim()) sheetContextInput.value = d.example;
      if (d.audioUrl) sheetAudioUrl = d.audioUrl;
      showToast(`Auto-filled "${q}" ✓`);
    } else {
      showToast('Could not auto-fill word');
    }
  } finally {
    sheetAutoFillBtn.disabled = false;
    sheetAutoFillBtn.textContent = 'Auto-fill';
  }
});

wordSheetForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const word = sheetWordInput.value.trim();
  if (!word) return;
  const fields = {
    word,
    phonetic: sheetPhoneticInput.value.trim(),
    partOfSpeech: sheetPosInput.value.trim(),
    vietnamese: sheetViInput.value.trim(),
    definition: sheetDefInput.value.trim(),
    contextSentence: sheetContextInput.value.trim(),
    collectionId: sheetCollectionSelect ? sheetCollectionSelect.value : '',
    tags: normalizeTags(sheetTagsInput.value),
    notes: sheetNotesInput.value.trim(),
    ...(sheetAudioUrl ? { audioUrl: sheetAudioUrl } : {}),
  };
  if (editingWordId) {
    updateWord(editingWordId, fields);
    showToast(`Updated "${word}"`);
  } else {
    saveWord({ ...fields, sourceTitle: 'Added on iOS' });
    showToast(`Added "${word}"`);
  }
  closeWordSheet();
  refreshLocalState();
  renderActiveView();
  scheduleAutoSync();
});

deleteWordSheetBtn.addEventListener('click', () => {
  if (!editingWordId) return;
  deleteWord(editingWordId);
  closeWordSheet();
  refreshLocalState();
  renderActiveView();
  scheduleAutoSync();
  showToast('Deleted word');
});

/* ---------------- Add / Edit Book or Album Bottom Sheet ---------------- */

function renderColSheetTagChips() {
  if (!colSheetTagChips || !colSheetTagsInput) return;
  const active = new Set(normalizeTags(colSheetTagsInput.value));
  colSheetTagChips.innerHTML = COLLECTION_SUGGESTED_TAGS.map(
    (tag) =>
      `<button type="button" class="chip ${active.has(tag) ? 'active' : ''}" data-cstag="${escapeHtml(tag)}">#${escapeHtml(tag)}</button>`
  ).join('');
}

function setColSheetType(nextType) {
  colSheetType = nextType === 'album' ? 'album' : 'book';
  colSheetTypeBook?.classList.toggle('active', colSheetType === 'book');
  colSheetTypeAlbum?.classList.toggle('active', colSheetType === 'album');
}

colSheetTypeBook?.addEventListener('click', () => setColSheetType('book'));
colSheetTypeAlbum?.addEventListener('click', () => setColSheetType('album'));

colSheetTagChips?.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-cstag]');
  if (!btn || !colSheetTagsInput) return;
  const tag = btn.dataset.cstag;
  const cur = normalizeTags(colSheetTagsInput.value);
  const next = cur.includes(tag) ? cur.filter((t) => t !== tag) : [...cur, tag];
  colSheetTagsInput.value = next.join(', ');
  renderColSheetTagChips();
});

colSheetTagsInput?.addEventListener('input', renderColSheetTagChips);

function openCollectionSheet(col = null, onSaved = null) {
  if (!collectionSheetBackdrop) return;
  editingCollectionId = col ? col.id : null;
  onColSheetSaved = typeof onSaved === 'function' ? onSaved : null;
  collectionSheetTitle.textContent = col
    ? `Edit ${col.type === 'album' ? 'Album' : 'Book'}`
    : 'New Book or Album';
  setColSheetType(col?.type || 'book');
  colSheetNameInput.value = col?.name || '';
  colSheetTagsInput.value = normalizeTags(col?.tags).join(', ');
  colSheetNotesInput.value = col?.notes || '';
  deleteCollectionSheetBtn?.classList.toggle('hidden', !col);
  renderColSheetTagChips();
  collectionSheetBackdrop.classList.remove('hidden');
  colSheetNameInput.focus();
}

function closeCollectionSheet() {
  collectionSheetBackdrop?.classList.add('hidden');
  editingCollectionId = null;
  onColSheetSaved = null;
}

closeCollectionSheetBtn?.addEventListener('click', closeCollectionSheet);
collectionSheetBackdrop?.addEventListener('click', (e) => {
  if (e.target === collectionSheetBackdrop) closeCollectionSheet();
});

collectionSheetForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = colSheetNameInput.value.trim();
  if (!name) return;
  const payload = {
    name,
    type: colSheetType,
    tags: normalizeTags(colSheetTagsInput ? colSheetTagsInput.value : ''),
    notes: colSheetNotesInput ? colSheetNotesInput.value.trim() : '',
  };
  let saved = null;
  if (editingCollectionId) {
    saved = updateCollection(editingCollectionId, payload);
    showToast(`Updated "${name}"`);
  } else {
    const res = saveCollection(payload);
    saved = res.collection;
    showToast(res.alreadyExisted ? `Updated "${name}"` : `Created ${collectionIcon(payload.type)} "${name}"`);
  }
  const cb = onColSheetSaved;
  closeCollectionSheet();
  refreshLocalState();
  if (cb && saved) cb(saved);
  renderActiveView();
  scheduleAutoSync();
});

deleteCollectionSheetBtn?.addEventListener('click', () => {
  if (!editingCollectionId) return;
  const col = getCollectionById(editingCollectionId);
  const label = col?.name || 'this collection';
  if (!confirm(`Delete "${label}"? Words inside will be kept safely as unassigned.`)) return;
  deleteCollection(editingCollectionId);
  if (vocabCollectionId === editingCollectionId) vocabCollectionId = '';
  if (fcCollectionId === editingCollectionId) fcCollectionId = '';
  closeCollectionSheet();
  refreshLocalState();
  renderActiveView();
  scheduleAutoSync();
  showToast(`Deleted "${label}" (words kept)`);
});

/* ---------------- Navigation & Boot ---------------- */

const iosPdfReader = createIosPdfReader(viewPdf, {
  getSettings: () => settings,
  getVocabulary: () => vocabulary,
  getCollections: () => collections,
  saveWord: (payload) => {
    saveWord(payload);
    refreshLocalState();
    scheduleAutoSync();
  },
  createCollection: (payload) => {
    const res = saveCollection(payload);
    refreshLocalState();
    scheduleAutoSync();
    return res?.collection || null;
  },
  showToast,
});

const iosLookupPage = createIosLookupPage(viewLookup, {
  getSettings: () => settings,
  getVocabulary: () => vocabulary,
  getCollections: () => collections,
  updateSettings: (patch) => {
    settings = updateSettings(patch);
    if (patch?.lookupFontScale !== undefined) {
      applyLookupFontScale(settings.lookupFontScale);
    }
    return settings;
  },
  saveWord: (payload) => {
    saveWord(payload);
    refreshLocalState();
    scheduleAutoSync();
  },
  openEditWord: (item) => openWordSheet(item),
  openSettings: () => switchTab('sync'),
  showToast,
});

let lastNonSyncTab = 'lookup';

function renderActiveView() {
  updateHeaderChrome();
  if (activeTab === 'lookup') iosLookupPage.render();
  else if (activeTab === 'today') renderTodayView();
  else if (activeTab === 'practice') renderPracticeView();
  else if (activeTab === 'pdf') iosPdfReader.render();
  else if (activeTab === 'vocab') renderVocabView();
  else if (activeTab === 'sync') renderSyncView();
}

function switchTab(next) {
  if (next !== 'sync') lastNonSyncTab = next;
  activeTab = next;
  tabButtons.forEach((b) => {
    const isSel = b.dataset.tab === activeTab;
    b.classList.toggle('active', isSel);
    b.setAttribute('aria-selected', String(isSel));
  });
  viewLookup.classList.toggle('active', activeTab === 'lookup');
  viewToday.classList.toggle('active', activeTab === 'today');
  viewPractice.classList.toggle('active', activeTab === 'practice');
  viewPdf.classList.toggle('active', activeTab === 'pdf');
  viewVocab.classList.toggle('active', activeTab === 'vocab');
  viewSync.classList.toggle('active', activeTab === 'sync');

  if (activeTab === 'practice' && practiceSubTab === 'flashcards' && deck.length === 0) {
    buildDeck(false);
  }
  renderActiveView();
  window.scrollTo(0, 0);
}

tabButtons.forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

topSettingsBtn?.addEventListener('click', () => {
  switchTab(activeTab === 'sync' ? lastNonSyncTab : 'sync');
});
topSyncBtn.addEventListener('click', () => runSyncNow({ silent: false }));

document.addEventListener('visibilitychange', () => {
  if (
    document.visibilityState === 'visible' &&
    activeTab !== 'sync' &&
    settings.gistToken &&
    settings.autoSync
  ) {
    runSyncNow({ silent: true });
  }
});

// Register offline Service Worker and check for updates
if ('serviceWorker' in navigator && /^https?:$/i.test(window.location.protocol)) {
  navigator.serviceWorker
    .register('./sw.js')
    .then((reg) => reg.update?.())
    .catch(() => {});
}

// Initial boot
applyTheme(settings.theme);
applyLookupFontScale(settings.lookupFontScale);
refreshLocalState();
renderActiveView();

if (settings.gistToken && settings.autoSync) {
  runSyncNow({ silent: true });
}
