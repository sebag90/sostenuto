import test from 'node:test';
import assert from 'node:assert/strict';
import { createPageCache, PAGE_CACHE_LIMIT } from './pageCache.js';

test('page cache reuses pages and shares in-flight renders', async () => {
  let renders = 0;
  const cache = createPageCache(async (pageNumber) => {
    renders += 1;
    return { pageNumber };
  });

  const first = cache.load(1);
  const second = cache.load(1);
  assert.strictEqual(first, second);
  const rendered = await first;
  assert.strictEqual(cache.get(1), rendered);
  await cache.load(1);
  assert.equal(renders, 1);
});

test('page cache evicts the least recently used page', async () => {
  const cache = createPageCache(async (pageNumber) => ({ pageNumber }));
  for (let pageNumber = 1; pageNumber <= PAGE_CACHE_LIMIT; pageNumber += 1) {
    await cache.load(pageNumber);
  }

  assert.equal(cache.get(1).pageNumber, 1);
  await cache.load(PAGE_CACHE_LIMIT + 1);
  assert.equal(cache.get(2), undefined);
  assert.equal(cache.get(1).pageNumber, 1);
});

test('page cache prefetches sequentially and invokes onEvict on eviction and clear', async () => {
  let inFlight = 0;
  let maxConcurrent = 0;
  const evicted = [];
  const cache = createPageCache(async (pageNumber) => {
    inFlight += 1;
    maxConcurrent = Math.max(maxConcurrent, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 5));
    inFlight -= 1;
    return { pageNumber };
  }, { onEvict: (entry) => evicted.push(entry.pageNumber) });

  cache.prefetch([2, 3, 4]);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(maxConcurrent, 1);
  assert.equal(cache.get(4)?.pageNumber, 4);

  cache.clear();
  assert.deepEqual(evicted.sort((a, b) => a - b), [2, 3, 4]);
});

test('page cache cancels stale prefetch on foreground jump and respects custom limit', async () => {
  const aborted = [];
  const cache = createPageCache(async (pageNumber, { signal } = {}) => {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, pageNumber === 2 ? 40 : 5);
      signal?.addEventListener('abort', () => {
        clearTimeout(timer);
        aborted.push(pageNumber);
        reject(new DOMException('Aborted', 'AbortError'));
      }, { once: true });
    });
    return { pageNumber };
  }, { limit: 12 });

  cache.prefetch([2, 3]);
  await new Promise((resolve) => setTimeout(resolve, 5));
  const jumped = await cache.load(10);
  assert.equal(jumped.pageNumber, 10);
  assert.deepEqual(aborted, [2]);

  for (let pageNumber = 1; pageNumber <= 12; pageNumber += 1) {
    await cache.load(pageNumber);
  }
  assert.equal(cache.get(1)?.pageNumber, 1);
});
