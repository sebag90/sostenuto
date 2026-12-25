const READING_STATE_KEY = 'sostenuto.readingState';
const MAX_SAVED_SCORES = 100;

function readMap(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem?.(READING_STATE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function clampPage(page, pageCount) {
  const max = Math.max(1, Number(pageCount) || 1);
  const num = Math.floor(Number(page) || 1);
  return Math.max(1, Math.min(max, num));
}

export function getSavedPosition(scoreId, pageCount = 1, storage = globalThis.localStorage) {
  const entry = readMap(storage)[String(scoreId)];
  if (!entry || typeof entry !== 'object') return { page: 1, half: 0 };
  return {
    page: clampPage(entry.page, pageCount),
    half: entry.half === 1 ? 1 : 0,
  };
}

// ponytail: localStorage keeps last-page memory per device with zero backend schema changes.
export function saveReadingPosition(scoreId, { page, half = 0 }, storage = globalThis.localStorage, now = Date.now()) {
  if (scoreId == null) return;
  const map = readMap(storage);
  map[String(scoreId)] = {
    page: Math.max(1, Math.floor(Number(page) || 1)),
    half: half === 1 ? 1 : 0,
    openedAt: now,
  };
  const entries = Object.entries(map);
  if (entries.length > MAX_SAVED_SCORES) {
    entries.sort(([, a], [, b]) => (b?.openedAt || 0) - (a?.openedAt || 0));
    entries.length = MAX_SAVED_SCORES;
  }
  try {
    storage?.setItem?.(READING_STATE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

export function getRecentScores(scores, limit = 3, storage = globalThis.localStorage) {
  const map = readMap(storage);
  return scores
    .map((score) => {
      const entry = map[String(score.id)];
      if (!entry || !entry.openedAt) return null;
      return {
        score,
        page: clampPage(entry.page, score.page_count),
        half: entry.half === 1 ? 1 : 0,
        openedAt: entry.openedAt,
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.openedAt - a.openedAt)
    .slice(0, limit);
}
