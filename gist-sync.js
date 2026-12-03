/**
 * Private GitHub Gist Two-Way Sync Client for Steven-Look-up iOS PWA.
 * Speaks the exact same `steven-lookup-sync.json` schema (v2) & merge algorithm
 * as Steven-Look-up Chrome/Safari Extension v1.7.0 (including Books & Albums).
 */

import {
  getCollections,
  getDailyFocus,
  getDeletedCollections,
  getDeletedKeys,
  getLocalDateString,
  getSettings,
  getStudyStats,
  getVocabulary,
  normalizeTags,
  normalizeWordKey,
  setCollections,
  setDailyFocusRaw,
  setDeletedCollections,
  setDeletedKeys,
  setStudyStats,
  setSyncMeta,
  setVocabulary,
  updateSettings,
} from './store.js';

export const GIST_SYNC_FILENAME = 'steven-lookup-sync.json';
export const GIST_SYNC_DESCRIPTION = 'Steven-Look-up Vocabulary Sync (Private)';
const GITHUB_API_BASE = 'https://api.github.com';
const TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const MASTERY_RANK = { new: 0, learning: 1, active: 2, mastered: 3 };

function cleanToken(raw) {
  return String(raw || '')
    .replace(/^Bearer\s+/i, '')
    .replace(/^token\s+/i, '')
    .replace(/\s+/g, '')
    .trim();
}

function cleanGistId(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const m = trimmed.match(/gist\.github\.com\/(?:[^/]+\/)?([a-f0-9]{16,64})/i);
  if (m) return m[1];
  return trimmed.replace(/[^a-zA-Z0-9_-]/g, '');
}

function itemFreshnessTs(item) {
  if (!item || typeof item !== 'object') return 0;
  return Math.max(
    Number(item.updatedAt) || 0,
    Number(item.lastReviewedAt) || 0,
    Number(item.lastUsedAt) || 0,
    Number(item.lastSeenAt) || 0,
    Number(item.createdAt) || 0
  );
}

function mergeTwoEntries(a, b) {
  const aFresh = itemFreshnessTs(a);
  const bFresh = itemFreshnessTs(b);
  const primary = bFresh > aFresh ? b : a;
  const secondary = bFresh > aFresh ? a : b;

  const aRank = MASTERY_RANK[a.mastery] ?? 0;
  const bRank = MASTERY_RANK[b.mastery] ?? 0;
  const mergedMastery =
    (Number(b.lastReviewedAt) || 0) > (Number(a.lastReviewedAt) || 0)
      ? b.mastery || a.mastery || 'new'
      : (Number(a.lastReviewedAt) || 0) > (Number(b.lastReviewedAt) || 0)
        ? a.mastery || b.mastery || 'new'
        : bRank > aRank
          ? b.mastery
          : a.mastery || 'new';

  const mergedTags = normalizeTags([...(a.tags || []), ...(b.tags || [])]);
  const mergedSentences = Array.from(
    new Set([
      ...(Array.isArray(primary.userSentences) ? primary.userSentences : []),
      ...(Array.isArray(secondary.userSentences) ? secondary.userSentences : []),
    ])
  )
    .filter(Boolean)
    .slice(0, 5);

  const reviewWinner =
    (Number(b.lastReviewedAt) || 0) >= (Number(a.lastReviewedAt) || 0) ? b : a;

  return {
    ...secondary,
    ...primary,
    id: a.id || b.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    word: primary.word || secondary.word,
    normalizedKey: normalizeWordKey(primary.word || secondary.word),
    phonetic: primary.phonetic || secondary.phonetic || '',
    partOfSpeech: primary.partOfSpeech || secondary.partOfSpeech || '',
    definition: primary.definition || secondary.definition || '',
    definitions:
      Array.isArray(primary.definitions) && primary.definitions.length > 0
        ? primary.definitions
        : Array.isArray(secondary.definitions)
          ? secondary.definitions
          : [],
    vietnamese: primary.vietnamese || secondary.vietnamese || '',
    aiExplanation: primary.aiExplanation || secondary.aiExplanation || '',
    structuredExplanation:
      primary.structuredExplanation || secondary.structuredExplanation || null,
    contextSentence: primary.contextSentence || secondary.contextSentence || '',
    sourceUrl: primary.sourceUrl || secondary.sourceUrl || '',
    sourceTitle: primary.sourceTitle || secondary.sourceTitle || '',
    audioUrl: primary.audioUrl || secondary.audioUrl || '',
    notes: primary.notes || secondary.notes || '',
    tags: mergedTags,
    collectionId: primary.collectionId || secondary.collectionId || '',
    userSentences: mergedSentences,
    mastery: mergedMastery,
    encounters: Math.max(1, Number(a.encounters) || 1, Number(b.encounters) || 1),
    reviewCount: Math.max(0, Number(a.reviewCount) || 0, Number(b.reviewCount) || 0),
    usedCount: Math.max(0, Number(a.usedCount) || 0, Number(b.usedCount) || 0),
    lapseCount: Math.max(0, Number(a.lapseCount) || 0, Number(b.lapseCount) || 0),
    intervalDays: Number(reviewWinner.intervalDays) || 0,
    easeFactor: Number(reviewWinner.easeFactor) || 2.5,
    streak: Number(reviewWinner.streak) || 0,
    nextReviewAt: Number(reviewWinner.nextReviewAt) || Date.now(),
    lastReviewedAt: Math.max(Number(a.lastReviewedAt) || 0, Number(b.lastReviewedAt) || 0) || null,
    lastUsedAt: Math.max(Number(a.lastUsedAt) || 0, Number(b.lastUsedAt) || 0) || null,
    lastSeenAt: Math.max(Number(a.lastSeenAt) || 0, Number(b.lastSeenAt) || 0, Date.now()),
    createdAt: Math.min(Number(a.createdAt) || Date.now(), Number(b.createdAt) || Date.now()),
    updatedAt: Math.max(aFresh, bFresh),
  };
}

function pruneDeleted(map, now = Date.now()) {
  const clean = {};
  if (!map || typeof map !== 'object') return clean;
  for (const [k, ts] of Object.entries(map)) {
    const key = normalizeWordKey(k);
    const num = Number(ts) || 0;
    if (key && num > 0 && now - num < TOMBSTONE_TTL_MS) clean[key] = num;
  }
  return clean;
}

function mergeTwoCollections(a, b) {
  const aTs = Math.max(Number(a.updatedAt) || 0, Number(a.createdAt) || 0);
  const bTs = Math.max(Number(b.updatedAt) || 0, Number(b.createdAt) || 0);
  const primary = bTs > aTs ? b : a;
  const secondary = bTs > aTs ? a : b;
  const name = primary.name || secondary.name;
  return {
    id: a.id || b.id || `col-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    normalizedName: normalizeWordKey(name),
    type: primary.type === 'album' || secondary.type === 'album' ? primary.type || secondary.type : 'book',
    tags: normalizeTags([...(a.tags || []), ...(b.tags || [])]),
    notes: primary.notes || secondary.notes || '',
    createdAt: Math.min(Number(a.createdAt) || Date.now(), Number(b.createdAt) || Date.now()),
    updatedAt: Math.max(aTs, bTs),
  };
}

export function mergeGistPayloads(localPayload, remotePayload, now = Date.now()) {
  const localList = Array.isArray(localPayload?.vocabulary) ? localPayload.vocabulary : [];
  const remoteList = Array.isArray(remotePayload?.vocabulary) ? remotePayload.vocabulary : [];
  const localCols = Array.isArray(localPayload?.collections) ? localPayload.collections : [];
  const remoteCols = Array.isArray(remotePayload?.collections) ? remotePayload.collections : [];

  // 1. Merge Books / Albums (Collections) with tombstones & build ID remap table
  const mergedDeletedCols = pruneDeleted(localPayload?.deletedCollections, now);
  const remoteDeletedCols = pruneDeleted(remotePayload?.deletedCollections, now);
  for (const [k, ts] of Object.entries(remoteDeletedCols)) {
    mergedDeletedCols[k] = Math.max(mergedDeletedCols[k] || 0, ts);
  }

  const colByNorm = new Map();
  const normByAnyColId = new Map();
  for (const col of [...localCols, ...remoteCols]) {
    const norm = col?.normalizedName || normalizeWordKey(col?.name);
    if (col?.id && norm) normByAnyColId.set(col.id, norm);
  }

  for (const col of localCols) {
    const norm = col?.normalizedName || normalizeWordKey(col?.name);
    if (!norm) continue;
    const delTs = mergedDeletedCols[norm] || 0;
    const freshTs = Math.max(Number(col.updatedAt) || 0, Number(col.createdAt) || 0);
    if (delTs > freshTs) continue;
    if (delTs > 0) delete mergedDeletedCols[norm];
    colByNorm.set(norm, { ...col, normalizedName: norm, tags: normalizeTags(col.tags) });
  }

  for (const col of remoteCols) {
    const norm = col?.normalizedName || normalizeWordKey(col?.name);
    if (!norm) continue;
    const delTs = mergedDeletedCols[norm] || 0;
    const freshTs = Math.max(Number(col.updatedAt) || 0, Number(col.createdAt) || 0);
    if (delTs > freshTs) continue;
    if (delTs > 0) delete mergedDeletedCols[norm];
    if (colByNorm.has(norm)) {
      colByNorm.set(norm, mergeTwoCollections(colByNorm.get(norm), col));
    } else {
      colByNorm.set(norm, { ...col, normalizedName: norm, tags: normalizeTags(col.tags) });
    }
  }

  const collections = Array.from(colByNorm.values()).sort(
    (a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)
  );
  const validColIds = new Set(collections.map((c) => c.id));
  const canonicalColIdByNorm = new Map(collections.map((c) => [c.normalizedName, c.id]));
  const remapCollectionId = (rawId) => {
    const id = String(rawId || '').trim();
    if (!id) return '';
    if (validColIds.has(id)) return id;
    const norm = normByAnyColId.get(id);
    if (norm && canonicalColIdByNorm.has(norm)) return canonicalColIdByNorm.get(norm);
    return '';
  };

  // 2. Merge Vocabulary words
  const mergedDeleted = pruneDeleted(localPayload?.deletedKeys, now);
  const remoteDeleted = pruneDeleted(remotePayload?.deletedKeys, now);
  for (const [k, ts] of Object.entries(remoteDeleted)) {
    mergedDeleted[k] = Math.max(mergedDeleted[k] || 0, ts);
  }

  const byKey = new Map();
  let addedFromRemote = 0;

  for (const item of localList) {
    const key = item.normalizedKey || normalizeWordKey(item.word);
    if (!key) continue;
    const delTs = mergedDeleted[key] || 0;
    if (delTs > itemFreshnessTs(item)) continue;
    if (delTs > 0) delete mergedDeleted[key];
    byKey.set(key, {
      ...item,
      normalizedKey: key,
      collectionId: remapCollectionId(item.collectionId),
    });
  }

  for (const item of remoteList) {
    const key = item.normalizedKey || normalizeWordKey(item.word);
    if (!key) continue;
    const delTs = mergedDeleted[key] || 0;
    if (delTs > itemFreshnessTs(item)) continue;
    if (delTs > 0) delete mergedDeleted[key];

    const normalizedRemote = {
      ...item,
      normalizedKey: key,
      collectionId: remapCollectionId(item.collectionId),
    };
    if (byKey.has(key)) {
      const mergedItem = mergeTwoEntries(byKey.get(key), normalizedRemote);
      mergedItem.collectionId = remapCollectionId(mergedItem.collectionId);
      byKey.set(key, mergedItem);
    } else {
      byKey.set(key, normalizedRemote);
      addedFromRemote += 1;
    }
  }

  const vocabulary = Array.from(byKey.values()).sort(
    (a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)
  );

  const ls = localPayload?.studyStats || {};
  const rs = remotePayload?.studyStats || {};
  const lastStudyDate =
    String(rs.lastStudyDate || '') > String(ls.lastStudyDate || '')
      ? rs.lastStudyDate
      : ls.lastStudyDate || '';
  const todayStr = getLocalDateString(now);
  const studyStats = {
    currentStreak: Math.max(Number(ls.currentStreak) || 0, Number(rs.currentStreak) || 0),
    longestStreak: Math.max(Number(ls.longestStreak) || 0, Number(rs.longestStreak) || 0),
    lastStudyDate,
    reviewedToday:
      lastStudyDate === todayStr
        ? Math.max(
            ls.lastStudyDate === todayStr ? Number(ls.reviewedToday) || 0 : 0,
            rs.lastStudyDate === todayStr ? Number(rs.reviewedToday) || 0 : 0
          )
        : 0,
    totalReviews: Math.max(Number(ls.totalReviews) || 0, Number(rs.totalReviews) || 0),
  };

  const lf = localPayload?.dailyFocus || null;
  const rf = remotePayload?.dailyFocus || null;
  const idByKey = new Map(vocabulary.map((w) => [w.normalizedKey, w.id]));
  const keyByAnyId = new Map();
  for (const w of [...localList, ...remoteList]) {
    const key = w.normalizedKey || normalizeWordKey(w.word);
    if (w.id && key) keyByAnyId.set(w.id, key);
  }
  const resolveId = (rawId) => {
    const key = keyByAnyId.get(rawId);
    return key ? idByKey.get(key) || null : null;
  };

  let dailyFocus = null;
  const localFocusToday = lf?.date === todayStr ? lf : null;
  const remoteFocusToday = rf?.date === todayStr ? rf : null;
  if (localFocusToday || remoteFocusToday) {
    const baseIds = (remoteFocusToday?.ids || localFocusToday?.ids || [])
      .map(resolveId)
      .filter(Boolean);
    const mergedCompleted = Array.from(
      new Set(
        [
          ...(localFocusToday?.completedIds || []),
          ...(remoteFocusToday?.completedIds || []),
        ]
          .map(resolveId)
          .filter(Boolean)
      )
    );
    dailyFocus = {
      date: todayStr,
      ids: Array.from(new Set(baseIds)).slice(0, 3),
      completedIds: mergedCompleted,
    };
  }

  return {
    vocabulary,
    collections,
    deletedKeys: mergedDeleted,
    deletedCollections: mergedDeletedCols,
    studyStats,
    dailyFocus,
    addedFromRemote,
  };
}

function ghHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

async function readGhErr(res) {
  try {
    const d = await res.json();
    if (res.status === 401) return 'Invalid GitHub token (401). Make sure it has "gist" scope.';
    if (res.status === 403) return d?.message || 'GitHub API limit or permission error (403).';
    if (res.status === 404) return 'Sync Gist not found (404). Clear Gist ID to auto-find it.';
    return d?.message || `GitHub error (HTTP ${res.status})`;
  } catch {
    return `GitHub error (HTTP ${res.status})`;
  }
}

export async function syncWithGitHubGist(options = {}, fetchImpl = fetch) {
  const settings = getSettings();
  const token = cleanToken(options.token !== undefined ? options.token : settings.gistToken);
  let gistId = cleanGistId(options.gistId !== undefined ? options.gistId : settings.gistId);

  if (!token) {
    return {
      ok: false,
      error: 'Paste your GitHub Personal Access Token ("gist" scope) in Sync & Settings.',
    };
  }

  try {
    let remoteGist = null;
    if (gistId) {
      const res = await fetchImpl(`${GITHUB_API_BASE}/gists/${encodeURIComponent(gistId)}`, {
        headers: ghHeaders(token),
      });
      if (res.ok) remoteGist = await res.json();
      else if (res.status !== 404) throw new Error(await readGhErr(res));
    }

    if (!remoteGist) {
      const listRes = await fetchImpl(`${GITHUB_API_BASE}/gists?per_page=100`, {
        headers: ghHeaders(token),
      });
      if (!listRes.ok) throw new Error(await readGhErr(listRes));
      const list = await listRes.json();
      const hit = Array.isArray(list)
        ? list.find((g) => g?.files && g.files[GIST_SYNC_FILENAME])
        : null;
      if (hit?.id) {
        gistId = hit.id;
        const fullRes = await fetchImpl(`${GITHUB_API_BASE}/gists/${encodeURIComponent(gistId)}`, {
          headers: ghHeaders(token),
        });
        if (!fullRes.ok) throw new Error(await readGhErr(fullRes));
        remoteGist = await fullRes.json();
      }
    }

    let remotePayload = null;
    if (remoteGist?.files?.[GIST_SYNC_FILENAME]) {
      const file = remoteGist.files[GIST_SYNC_FILENAME];
      let text = file.content || '';
      if (file.truncated && file.raw_url) {
        const rawRes = await fetchImpl(file.raw_url, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (rawRes.ok) text = await rawRes.text();
      }
      try {
        remotePayload = text.trim() ? JSON.parse(text) : null;
      } catch {
        remotePayload = null;
      }
    }

    const now = Date.now();
    const merged = mergeGistPayloads(
      {
        vocabulary: getVocabulary(),
        collections: getCollections(),
        deletedKeys: getDeletedKeys(),
        deletedCollections: getDeletedCollections(),
        studyStats: getStudyStats(now),
        dailyFocus: getDailyFocus(null, false, now),
      },
      remotePayload,
      now
    );

    const nextPayload = {
      schemaVersion: 2,
      updatedAt: now,
      source: 'ios-pwa',
      vocabulary: merged.vocabulary,
      collections: merged.collections,
      deletedKeys: merged.deletedKeys,
      deletedCollections: merged.deletedCollections,
      studyStats: merged.studyStats,
      dailyFocus: merged.dailyFocus,
    };

    const writeUrl = gistId
      ? `${GITHUB_API_BASE}/gists/${encodeURIComponent(gistId)}`
      : `${GITHUB_API_BASE}/gists`;
    const writeRes = await fetchImpl(writeUrl, {
      method: gistId ? 'PATCH' : 'POST',
      headers: ghHeaders(token),
      body: JSON.stringify({
        description: GIST_SYNC_DESCRIPTION,
        ...(gistId ? {} : { public: false }),
        files: {
          [GIST_SYNC_FILENAME]: { content: JSON.stringify(nextPayload, null, 2) },
        },
      }),
    });
    if (!writeRes.ok) throw new Error(await readGhErr(writeRes));
    const savedGist = await writeRes.json();
    const finalGistId = savedGist?.id || gistId;

    setVocabulary(merged.vocabulary);
    setCollections(merged.collections);
    setDeletedKeys(merged.deletedKeys);
    setDeletedCollections(merged.deletedCollections);
    setStudyStats(merged.studyStats);
    if (merged.dailyFocus) setDailyFocusRaw(merged.dailyFocus);
    setSyncMeta({
      gistId: finalGistId,
      syncedAt: now,
      wordCount: merged.vocabulary.length,
      collectionCount: merged.collections.length,
      addedFromRemote: merged.addedFromRemote,
    });
    if (finalGistId && finalGistId !== settings.gistId) {
      updateSettings({ gistId: finalGistId });
    }

    return {
      ok: true,
      gistId: finalGistId,
      wordCount: merged.vocabulary.length,
      collectionCount: merged.collections.length,
      addedFromRemote: merged.addedFromRemote,
      syncedAt: now,
    };
  } catch (err) {
    return { ok: false, error: err?.message || 'Sync failed.' };
  }
}
