import test from 'node:test';
import assert from 'node:assert/strict';
import { getRecentScores, getSavedPosition, saveReadingPosition } from './readingState.js';

function memoryStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
  };
}

test('readingState persists last page/half, clamps out-of-range pages, and orders recent scores', () => {
  const storage = memoryStorage();
  assert.deepEqual(getSavedPosition(7, 10, storage), { page: 1, half: 0 });

  saveReadingPosition(7, { page: 5, half: 1 }, storage, 100);
  assert.deepEqual(getSavedPosition(7, 10, storage), { page: 5, half: 1 });
  assert.deepEqual(getSavedPosition(7, 3, storage), { page: 3, half: 1 });

  saveReadingPosition(12, { page: 2, half: 0 }, storage, 200);
  saveReadingPosition(99, { page: 4, half: 0 }, storage, 300); // deleted score

  const scores = [
    { id: 7, title: 'Nocturne', composer: 'Chopin', page_count: 10 },
    { id: 12, title: 'Clair de lune', composer: 'Debussy', page_count: 6 },
    { id: 15, title: 'Prelude', composer: 'Bach', page_count: 4 },
  ];

  const recent = getRecentScores(scores, 3, storage);
  assert.deepEqual(
    recent.map((item) => ({ id: item.score.id, page: item.page, half: item.half })),
    [
      { id: 12, page: 2, half: 0 },
      { id: 7, page: 5, half: 1 },
    ],
  );
});
