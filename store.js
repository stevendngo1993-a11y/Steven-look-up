/**
 * Local storage, 4-stage SRS scheduler, Daily Focus 3, Situation Tags,
 * Leech detection, and CSV/JSON import-export for Steven-Look-up iOS PWA.
 *
 * 100% schema-compatible with Steven-Look-up Chrome Extension v1.7.0.
 */

export const STORAGE_KEYS = {
  SETTINGS: 'steven_ios_settings_v1',
  VOCABULARY: 'steven_ios_vocabulary_v1',
  COLLECTIONS: 'steven_ios_collections_v1',
  STUDY_STATS: 'steven_ios_study_stats_v1',
  DAILY_FOCUS: 'steven_ios_daily_focus_v1',
  DELETED_KEYS: 'steven_ios_deleted_keys_v1',
  DELETED_COLLECTIONS: 'steven_ios_deleted_collections_v1',
  SYNC_META: 'steven_ios_sync_meta_v1',
  RECENT_LOOKUPS: 'steven_ios_recent_lookups_v1',
};

export const SITUATION_TAGS = ['Work', 'Daily Talk', 'Movies', 'Writing', 'Tech'];
export const COLLECTION_TYPES = ['book', 'album'];
export const COLLECTION_SUGGESTED_TAGS = [
  'Fiction',
  'Non-Fiction',
  'Work',
  'Movies',
  'Daily Talk',
  'Tech',
  'Study',
];
export const VALID_MASTERIES = ['new', 'learning', 'active', 'mastered'];

export const DEFAULT_SETTINGS = {
  theme: 'system', // 'system' | 'light' | 'calm' | 'dark'
  langOrder: 'en-first', // 'en-first' | 'vi-first'
  lookupFontScale: 1, // 0.85 .. 1.45
  autoPronounceFlashcards: false,
  ttsRate: 0.95,
  activeCollectionId: '',
  // Sync (local only, never uploaded)
  gistToken: '',
  gistId: '',
  autoSync: true,
  // AI Coach (local only, never uploaded)
  aiProvider: 'auto', // 'auto' | 'openai' | 'groq' | 'grok' | 'gemini' | 'none'
  aiStyle: 'everyday', // 'everyday' | 'intermediate' | 'advanced' | 'business' | 'ielts'
  openaiApiKey: '',
  openaiExplainModel: 'gpt-6-luna',
  groqApiKey: '',
  groqExplainModel: 'openai/gpt-oss-120b',
  grokApiKey: '',
  grokExplainModel: 'grok-2-latest',
  geminiApiKey: '',
  geminiExplainModel: 'gemini-2.5-flash',
  // US Speech TTS (API only — zero Google/browser speech)
  ttsProvider: 'auto', // 'auto' | 'openai' | 'groq' | 'elevenlabs'
  openaiTtsModel: 'gpt-4o-mini-tts',
  openaiTtsVoice: 'alloy',
  groqTtsModel: 'canopylabs/orpheus-v1-english',
  groqTtsVoice: 'autumn',
  elevenlabsApiKey: '',
  elevenlabsTtsModel: 'eleven_flash_v2_5',
  elevenlabsTtsVoice: 'EXAVITQu4vr4xnSDxMaL',
};

const DAY_MS = 24 * 60 * 60 * 1000;

function readJson(key, fallback) {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

export function normalizeWordKey(word) {
  return String(word || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function normalizeTags(raw) {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[,;|]/)
      : [];
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const clean = String(item || '').trim().replace(/\s+/g, ' ').slice(0, 28);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
    if (out.length >= 6) break;
  }
  return out;
}

export function getLocalDateString(ts = Date.now()) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getSettings() {
  return { ...DEFAULT_SETTINGS, ...(readJson(STORAGE_KEYS.SETTINGS, {}) || {}) };
}

export function updateSettings(patch) {
  const next = { ...getSettings(), ...(patch || {}) };
  writeJson(STORAGE_KEYS.SETTINGS, next);
  return next;
}

export function getVocabulary() {
  const list = readJson(STORAGE_KEYS.VOCABULARY, []);
  return Array.isArray(list) ? list : [];
}

export function setVocabulary(list) {
  writeJson(STORAGE_KEYS.VOCABULARY, Array.isArray(list) ? list : []);
}

export function getDeletedKeys() {
  const map = readJson(STORAGE_KEYS.DELETED_KEYS, {});
  return map && typeof map === 'object' ? map : {};
}

export function setDeletedKeys(map) {
  writeJson(STORAGE_KEYS.DELETED_KEYS, map && typeof map === 'object' ? map : {});
}

export function getCollections() {
  const list = readJson(STORAGE_KEYS.COLLECTIONS, []);
  return Array.isArray(list) ? list : [];
}

export function setCollections(list) {
  writeJson(STORAGE_KEYS.COLLECTIONS, Array.isArray(list) ? list : []);
}

export function getDeletedCollections() {
  const map = readJson(STORAGE_KEYS.DELETED_COLLECTIONS, {});
  return map && typeof map === 'object' ? map : {};
}

export function setDeletedCollections(map) {
  writeJson(STORAGE_KEYS.DELETED_COLLECTIONS, map && typeof map === 'object' ? map : {});
}

export function saveCollection(payload) {
  const name = String(payload?.name || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  const norm = normalizeWordKey(name);
  if (!norm) throw new Error('Book or Album title cannot be empty');
  const type = COLLECTION_TYPES.includes(payload?.type) ? payload.type : 'book';
  const tags = normalizeTags(payload?.tags);
  const notes = String(payload?.notes || '').trim().slice(0, 280);
  const now = Date.now();

  const deleted = getDeletedCollections();
  if (deleted[norm]) {
    delete deleted[norm];
    setDeletedCollections(deleted);
  }

  const list = getCollections();
  const idx = list.findIndex((c) => normalizeWordKey(c.name) === norm);
  if (idx >= 0) {
    const existing = list[idx];
    const updated = {
      ...existing,
      name,
      normalizedName: norm,
      type,
      tags: payload?.tags !== undefined ? tags : existing.tags || [],
      notes: payload?.notes !== undefined ? notes : existing.notes || '',
      updatedAt: now,
    };
    list[idx] = updated;
    setCollections(list);
    return { collection: updated, alreadyExisted: true };
  }

  const collection = {
    id: `col-${now}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    normalizedName: norm,
    type,
    tags,
    notes,
    createdAt: now,
    updatedAt: now,
  };
  setCollections([collection, ...list]);
  return { collection, alreadyExisted: false };
}

export function updateCollection(id, patch) {
  const list = getCollections();
  const now = Date.now();
  let updated = null;
  const next = list.map((c) => {
    if (c.id !== id) return c;
    const nextName =
      patch.name !== undefined
        ? String(patch.name).trim().replace(/\s+/g, ' ').slice(0, 80) || c.name
        : c.name;
    updated = {
      ...c,
      ...patch,
      name: nextName,
      normalizedName: normalizeWordKey(nextName),
      type: COLLECTION_TYPES.includes(patch.type) ? patch.type : c.type || 'book',
      tags: patch.tags !== undefined ? normalizeTags(patch.tags) : c.tags || [],
      notes: patch.notes !== undefined ? String(patch.notes || '').trim().slice(0, 280) : c.notes || '',
      updatedAt: now,
    };
    return updated;
  });
  if (!updated) return null;
  setCollections(next);
  return updated;
}

export function deleteCollection(id) {
  const list = getCollections();
  const target = list.find((c) => c.id === id);
  const next = list.filter((c) => c.id !== id);
  const now = Date.now();
  setCollections(next);
  const vocab = getVocabulary().map((w) =>
    w.collectionId === id ? { ...w, collectionId: '', updatedAt: now } : w
  );
  setVocabulary(vocab);
  if (target) {
    const deleted = getDeletedCollections();
    deleted[target.normalizedName || normalizeWordKey(target.name)] = now;
    setDeletedCollections(deleted);
  }
  return next;
}

export function getSyncMeta() {
  return readJson(STORAGE_KEYS.SYNC_META, null);
}

export function setSyncMeta(meta) {
  writeJson(STORAGE_KEYS.SYNC_META, meta);
}

export function isWordLeech(item) {
  return (Number(item?.lapseCount) || 0) >= 3 && item?.mastery !== 'mastered';
}

export function isWordDue(item, now = Date.now()) {
  if (!item) return false;
  if (item.nextReviewAt !== undefined && item.nextReviewAt !== null) {
    return item.nextReviewAt <= now;
  }
  return item.mastery !== 'mastered';
}

export function computeNextSrsState(item, rating, now = Date.now()) {
  const prevInterval = Math.max(0, Number(item.intervalDays) || 0);
  const prevEase = Number(item.easeFactor) || 2.5;
  const prevStreak = Math.max(0, Number(item.streak) || 0);
  const prevLapses = Math.max(0, Number(item.lapseCount) || 0);
  const usedCount = Math.max(0, Number(item.usedCount) || 0);

  let intervalDays = prevInterval;
  let easeFactor = prevEase;
  let streak = prevStreak;
  let lapseCount = prevLapses;
  let mastery = item.mastery || 'new';

  if (rating === 'again') {
    intervalDays = 0;
    streak = 0;
    lapseCount = prevLapses + 1;
    easeFactor = Math.max(1.3, prevEase - 0.2);
    mastery = 'learning';
  } else if (rating === 'good') {
    streak = prevStreak + 1;
    if (streak === 1) {
      intervalDays = 1;
    } else if (streak === 2) {
      intervalDays = 3;
    } else {
      intervalDays = Math.max(7, Math.round(Math.max(3, prevInterval) * prevEase));
    }
    easeFactor = Math.min(2.8, Math.max(1.3, prevEase));
    if (
      (intervalDays >= 21 && streak >= 4) ||
      (intervalDays >= 14 && streak >= 3 && usedCount >= 1)
    ) {
      mastery = 'mastered';
    } else if (intervalDays >= 7 || streak >= 3 || usedCount >= 1) {
      mastery = 'active';
    } else {
      mastery = 'learning';
    }
  } else {
    // easy
    streak = prevStreak + 1;
    if (streak === 1) {
      intervalDays = 4;
    } else {
      intervalDays = Math.max(7, Math.round(Math.max(4, prevInterval) * (prevEase + 0.15)));
    }
    easeFactor = Math.min(3.0, prevEase + 0.15);
    if (intervalDays >= 21 || (intervalDays >= 14 && usedCount >= 1)) {
      mastery = 'mastered';
    } else if (intervalDays >= 7 || streak >= 2 || usedCount >= 1) {
      mastery = 'active';
    } else {
      mastery = 'learning';
    }
  }

  return {
    mastery,
    intervalDays,
    easeFactor: Number(easeFactor.toFixed(2)),
    streak,
    lapseCount,
    nextReviewAt: now + intervalDays * DAY_MS,
    lastReviewedAt: now,
    updatedAt: now,
  };
}

export function getStudyStats(now = Date.now()) {
  const saved = readJson(STORAGE_KEYS.STUDY_STATS, {}) || {};
  const today = getLocalDateString(now);
  const yesterday = getLocalDateString(now - DAY_MS);

  const lastDate = saved.lastStudyDate || '';
  const streakAlive = lastDate === today || lastDate === yesterday;
  return {
    currentStreak: streakAlive ? Math.max(0, Number(saved.currentStreak) || 0) : 0,
    longestStreak: Math.max(0, Number(saved.longestStreak) || 0),
    lastStudyDate: lastDate,
    reviewedToday: lastDate === today ? Math.max(0, Number(saved.reviewedToday) || 0) : 0,
    totalReviews: Math.max(0, Number(saved.totalReviews) || 0),
  };
}

export function setStudyStats(stats) {
  writeJson(STORAGE_KEYS.STUDY_STATS, stats);
}

export function recordStudyActivity(count = 1, now = Date.now()) {
  const prev = readJson(STORAGE_KEYS.STUDY_STATS, {}) || {};
  const today = getLocalDateString(now);
  const yesterday = getLocalDateString(now - DAY_MS);
  const lastDate = prev.lastStudyDate || '';

  let currentStreak = Math.max(0, Number(prev.currentStreak) || 0);
  let reviewedToday = Math.max(0, Number(prev.reviewedToday) || 0);

  if (lastDate === today) {
    reviewedToday += count;
    if (currentStreak === 0) currentStreak = 1;
  } else if (lastDate === yesterday) {
    currentStreak += 1;
    reviewedToday = count;
  } else {
    currentStreak = 1;
    reviewedToday = count;
  }

  const next = {
    currentStreak,
    longestStreak: Math.max(currentStreak, Number(prev.longestStreak) || 0),
    lastStudyDate: today,
    reviewedToday,
    totalReviews: Math.max(0, Number(prev.totalReviews) || 0) + count,
  };
  writeJson(STORAGE_KEYS.STUDY_STATS, next);
  return next;
}

export function saveWord(payload) {
  const cleanWord = String(payload?.word || '').trim().replace(/\s+/g, ' ');
  const key = normalizeWordKey(cleanWord);
  if (!key) throw new Error('Word cannot be empty');

  const list = getVocabulary();
  const now = Date.now();
  const idx = list.findIndex((item) => item.normalizedKey === key);

  const deleted = getDeletedKeys();
  if (deleted[key]) {
    delete deleted[key];
    setDeletedKeys(deleted);
  }

  if (idx >= 0) {
    const existing = list[idx];
    const updated = {
      ...existing,
      word: cleanWord,
      phonetic: payload.phonetic ?? existing.phonetic,
      partOfSpeech: payload.partOfSpeech ?? existing.partOfSpeech,
      definition: payload.definition ?? existing.definition,
      vietnamese: payload.vietnamese ?? existing.vietnamese,
      contextSentence: payload.contextSentence ?? existing.contextSentence,
      notes: payload.notes ?? existing.notes,
      tags: payload.tags !== undefined ? normalizeTags(payload.tags) : existing.tags || [],
      collectionId:
        payload.collectionId !== undefined
          ? String(payload.collectionId || '').trim()
          : existing.collectionId || '',
      audioUrl: payload.audioUrl || existing.audioUrl || '',
      updatedAt: now,
    };
    list[idx] = updated;
    setVocabulary(list);
    return { entry: updated, alreadyExisted: true };
  }

  const entry = {
    id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
    word: cleanWord,
    normalizedKey: key,
    phonetic: String(payload.phonetic || '').trim(),
    partOfSpeech: String(payload.partOfSpeech || '').trim(),
    definition: String(payload.definition || '').trim(),
    definitions: Array.isArray(payload.definitions) ? payload.definitions : [],
    vietnamese: String(payload.vietnamese || '').trim(),
    aiExplanation: String(payload.aiExplanation || '').trim(),
    structuredExplanation: payload.structuredExplanation || null,
    contextSentence: String(payload.contextSentence || '').trim(),
    sourceUrl: String(payload.sourceUrl || '').trim(),
    sourceTitle: String(payload.sourceTitle || 'Added on iOS').trim(),
    audioUrl: String(payload.audioUrl || '').trim(),
    notes: String(payload.notes || '').trim(),
    tags: normalizeTags(payload.tags),
    collectionId: String(payload.collectionId || '').trim(),
    mastery: VALID_MASTERIES.includes(payload.mastery) ? payload.mastery : 'new',
    encounters: Math.max(1, Number(payload.encounters) || 1),
    usedCount: Math.max(0, Number(payload.usedCount) || 0),
    lastUsedAt: payload.lastUsedAt || null,
    userSentences: Array.isArray(payload.userSentences) ? payload.userSentences.slice(0, 5) : [],
    lapseCount: Math.max(0, Number(payload.lapseCount) || 0),
    lastSeenAt: now,
    createdAt: now,
    updatedAt: now,
    reviewCount: 0,
    lastReviewedAt: null,
    intervalDays: 0,
    easeFactor: 2.5,
    streak: 0,
    nextReviewAt: now,
  };

  setVocabulary([entry, ...list]);
  return { entry, alreadyExisted: false };
}

export function updateWord(id, patch) {
  const list = getVocabulary();
  const now = Date.now();
  let updated = null;
  const next = list.map((item) => {
    if (item.id !== id) return item;
    const nextWord = patch.word !== undefined ? String(patch.word).trim() : item.word;
    updated = {
      ...item,
      ...patch,
      word: nextWord || item.word,
      normalizedKey: normalizeWordKey(nextWord || item.word),
      ...(patch.tags !== undefined ? { tags: normalizeTags(patch.tags) } : {}),
      ...(patch.collectionId !== undefined
        ? { collectionId: String(patch.collectionId || '').trim() }
        : {}),
      updatedAt: now,
    };
    return updated;
  });
  setVocabulary(next);
  return updated;
}

export function updateWordMastery(id, mastery) {
  const valid = VALID_MASTERIES.includes(mastery) ? mastery : 'new';
  const now = Date.now();
  const list = getVocabulary();
  let updated = null;
  const next = list.map((item) => {
    if (item.id !== id) return item;
    const intervalDays =
      valid === 'mastered' ? Math.max(21, item.intervalDays || 21) : valid === 'active' ? Math.max(7, item.intervalDays || 7) : valid === 'learning' ? 1 : 0;
    updated = {
      ...item,
      mastery: valid,
      intervalDays,
      nextReviewAt: now + intervalDays * DAY_MS,
      updatedAt: now,
    };
    return updated;
  });
  setVocabulary(next);
  return updated;
}

export function recordReview(id, rating, now = Date.now()) {
  const list = getVocabulary();
  let updated = null;
  const next = list.map((item) => {
    if (item.id !== id) return item;
    const srs = computeNextSrsState(item, rating, now);
    updated = {
      ...item,
      ...srs,
      reviewCount: (Number(item.reviewCount) || 0) + 1,
    };
    return updated;
  });
  setVocabulary(next);
  if (updated) recordStudyActivity(1, now);
  return updated;
}

export function deleteWord(id) {
  const list = getVocabulary();
  const target = list.find((w) => w.id === id);
  const next = list.filter((w) => w.id !== id);
  setVocabulary(next);
  if (target) {
    const deleted = getDeletedKeys();
    deleted[target.normalizedKey || normalizeWordKey(target.word)] = Date.now();
    setDeletedKeys(deleted);
  }
  return next;
}

export function getDailyFocus(vocabList = null, forceRefresh = false, now = Date.now()) {
  const list = Array.isArray(vocabList) ? vocabList : getVocabulary();
  const today = getLocalDateString(now);
  const byId = new Map(list.map((w) => [w.id, w]));
  const prev = readJson(STORAGE_KEYS.DAILY_FOCUS, null);

  let ids = [];
  let completedIds = [];
  if (!forceRefresh && prev && prev.date === today && Array.isArray(prev.ids)) {
    ids = prev.ids.filter((id) => byId.has(id));
    completedIds = Array.isArray(prev.completedIds)
      ? prev.completedIds.filter((id) => ids.includes(id))
      : [];
  }

  const prevIdSet = new Set(forceRefresh && prev?.date === today ? prev.ids || [] : []);

  if (ids.length < 3 && list.length > 0) {
    const existingSet = new Set(ids);
    const scoreWord = (w) => {
      let score = 0;
      if (w.mastery === 'learning') score += 30;
      else if (w.mastery === 'new') score += 24;
      else if (w.mastery === 'active') score += 16;
      else score -= 40;
      if (isWordDue(w, now)) score += 18;
      if (isWordLeech(w)) score += 15;
      score += Math.min(20, (Number(w.encounters) || 1) * 4);
      if ((Number(w.usedCount) || 0) === 0) score += 10;
      if (forceRefresh && prevIdSet.has(w.id)) score -= 35;
      return score;
    };

    const ranked = list
      .filter((w) => !existingSet.has(w.id))
      .sort((a, b) => scoreWord(b) - scoreWord(a));

    for (const candidate of ranked) {
      if (ids.length >= 3) break;
      ids.push(candidate.id);
    }
  }

  const state = { date: today, ids, completedIds };
  writeJson(STORAGE_KEYS.DAILY_FOCUS, state);
  return {
    ...state,
    words: ids.map((id) => byId.get(id)).filter(Boolean),
  };
}

export function setDailyFocusRaw(focus) {
  if (focus && focus.date && Array.isArray(focus.ids)) {
    writeJson(STORAGE_KEYS.DAILY_FOCUS, focus);
  }
}

export function markWordUsedToday(id, userSentence = '', now = Date.now()) {
  const list = getVocabulary();
  const cleanSent = String(userSentence || '').trim().slice(0, 280);
  let updated = null;

  const next = list.map((item) => {
    if (item.id !== id) return item;
    const prevSents = Array.isArray(item.userSentences) ? item.userSentences : [];
    const nextSents =
      cleanSent && !prevSents.includes(cleanSent)
        ? [cleanSent, ...prevSents].slice(0, 5)
        : prevSents;
    const nextUsed = Math.max(0, Number(item.usedCount) || 0) + 1;
    const nextMastery =
      item.mastery === 'mastered'
        ? 'mastered'
        : (Number(item.intervalDays) || 0) >= 14 && (Number(item.streak) || 0) >= 3
          ? 'mastered'
          : 'active';
    updated = {
      ...item,
      usedCount: nextUsed,
      lastUsedAt: now,
      updatedAt: now,
      userSentences: nextSents,
      mastery: nextMastery,
    };
    return updated;
  });

  if (!updated) return null;
  setVocabulary(next);
  recordStudyActivity(1, now);

  const today = getLocalDateString(now);
  const focus = readJson(STORAGE_KEYS.DAILY_FOCUS, null);
  if (focus && focus.date === today && Array.isArray(focus.ids) && focus.ids.includes(id)) {
    const completedIds = Array.from(new Set([...(focus.completedIds || []), id]));
    writeJson(STORAGE_KEYS.DAILY_FOCUS, { ...focus, completedIds });
  }
  return updated;
}

export function importVocabularyItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) return { added: 0, skipped: 0 };
  const list = getVocabulary();
  const existingKeys = new Set(list.map((w) => w.normalizedKey || normalizeWordKey(w.word)));
  let added = 0;
  let skipped = 0;
  const toAdd = [];
  const now = Date.now();
  for (let i = 0; i < rawItems.length; i++) {
    const r = rawItems[i];
    const word = String(r?.word || '').trim().replace(/\s+/g, ' ');
    const key = normalizeWordKey(word);
    if (!key || existingKeys.has(key)) {
      skipped += 1;
      continue;
    }
    existingKeys.add(key);
    added += 1;
    toAdd.push({
      ...r,
      id: r.id || `${now}-${i}-${Math.random().toString(36).slice(2, 7)}`,
      word,
      normalizedKey: key,
      tags: normalizeTags(r.tags),
      collectionId: String(r.collectionId || '').trim(),
      mastery: VALID_MASTERIES.includes(r.mastery) ? r.mastery : 'new',
      encounters: Math.max(1, Number(r.encounters) || 1),
      usedCount: Math.max(0, Number(r.usedCount) || 0),
      lapseCount: Math.max(0, Number(r.lapseCount) || 0),
      userSentences: Array.isArray(r.userSentences) ? r.userSentences.slice(0, 5) : [],
      createdAt: Number(r.createdAt) || now - i,
      updatedAt: now,
      nextReviewAt: Number(r.nextReviewAt) || now,
    });
  }
  if (toAdd.length > 0) setVocabulary([...toAdd, ...list]);
  return { added, skipped };
}

export function getRecentLookups() {
  const list = readJson(STORAGE_KEYS.RECENT_LOOKUPS, []);
  return Array.isArray(list) ? list : [];
}

export function addRecentLookup(word, vietnamese = '') {
  const clean = String(word || '').trim().replace(/\s+/g, ' ');
  const key = normalizeWordKey(clean);
  if (!key) return getRecentLookups();
  const prev = getRecentLookups().filter((r) => normalizeWordKey(r?.word) !== key);
  const next = [
    { word: clean, vietnamese: String(vietnamese || '').trim().slice(0, 90), at: Date.now() },
    ...prev,
  ].slice(0, 20);
  writeJson(STORAGE_KEYS.RECENT_LOOKUPS, next);
  return next;
}

export function clearRecentLookups() {
  writeJson(STORAGE_KEYS.RECENT_LOOKUPS, []);
  return [];
}

