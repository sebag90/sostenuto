// Five-page prefetch window plus two pages of headroom.
export const PAGE_CACHE_LIMIT = 7;

export function createPageCache(renderPage, { onEvict } = {}) {
  const entries = new Map();
  const pending = new Map();
  let active = true;
  let prefetchToken = 0;

  function evict(entry) {
    if (entry) onEvict?.(entry);
  }

  function get(pageNumber) {
    const entry = entries.get(pageNumber);
    if (entry) {
      entries.delete(pageNumber);
      entries.set(pageNumber, entry);
    }
    return entry;
  }

  function load(pageNumber) {
    const cached = get(pageNumber);
    if (cached) return Promise.resolve(cached);
    if (pending.has(pageNumber)) return pending.get(pageNumber);

    const promise = Promise.resolve()
      .then(() => renderPage(pageNumber))
      .then((entry) => {
        if (!active) {
          evict(entry);
          return entry;
        }
        entries.delete(pageNumber);
        entries.set(pageNumber, entry);
        if (entries.size > PAGE_CACHE_LIMIT) {
          const oldestKey = entries.keys().next().value;
          const oldestEntry = entries.get(oldestKey);
          entries.delete(oldestKey);
          evict(oldestEntry);
        }
        return entry;
      })
      .finally(() => pending.delete(pageNumber));

    pending.set(pageNumber, promise);
    return promise;
  }

  // ponytail: sequential prefetch avoids saturating the single PDF.js worker on tablets.
  function prefetch(pageNumbers) {
    const token = ++prefetchToken;
    (async () => {
      for (const pageNumber of pageNumbers) {
        if (!active || token !== prefetchToken) return;
        if (entries.has(pageNumber)) continue;
        try {
          await load(pageNumber);
        } catch {
          // Ignore background prefetch errors.
        }
      }
    })();
  }

  function clear() {
    active = false;
    prefetchToken += 1;
    entries.forEach(evict);
    entries.clear();
    pending.clear();
  }

  return { get, load, prefetch, clear };
}
