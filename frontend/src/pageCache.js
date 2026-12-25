// Five-page prefetch window plus two pages of headroom.
export const PAGE_CACHE_LIMIT = 7;

export function createPageCache(renderPage, { onEvict, limit = PAGE_CACHE_LIMIT } = {}) {
  const entries = new Map();
  const pending = new Map();
  let active = true;
  let prefetchToken = 0;
  let prefetchPage = 0;
  let prefetchController = null;

  function evict(entry) {
    if (entry) onEvict?.(entry);
  }

  function cancelPrefetch() {
    prefetchToken += 1;
    prefetchController?.abort();
    prefetchController = null;
    prefetchPage = 0;
  }

  function get(pageNumber) {
    const entry = entries.get(pageNumber);
    if (entry) {
      entries.delete(pageNumber);
      entries.set(pageNumber, entry);
    }
    return entry;
  }

  function startLoad(pageNumber, signal) {
    if (pending.has(pageNumber)) return pending.get(pageNumber);

    const promise = Promise.resolve()
      .then(() => renderPage(pageNumber, { signal }))
      .then((entry) => {
        if (!active || signal?.aborted) {
          evict(entry);
          return entry;
        }
        entries.delete(pageNumber);
        entries.set(pageNumber, entry);
        if (entries.size > limit) {
          const oldestKey = entries.keys().next().value;
          const oldestEntry = entries.get(oldestKey);
          entries.delete(oldestKey);
          evict(oldestEntry);
        }
        return entry;
      })
      .finally(() => {
        pending.delete(pageNumber);
        if (prefetchPage === pageNumber) {
          prefetchPage = 0;
          prefetchController = null;
        }
      });

    pending.set(pageNumber, promise);
    return promise;
  }

  function load(pageNumber) {
    const cached = get(pageNumber);
    if (cached) return Promise.resolve(cached);
    if (pending.has(pageNumber)) {
      if (prefetchPage === pageNumber) {
        // Promote the active prefetch to foreground so subsequent prefetch() calls won't cancel it.
        prefetchPage = 0;
        prefetchController = null;
      }
      return pending.get(pageNumber);
    }

    // ponytail: abort stale background prefetch so jumps don't queue behind it on PDF.js's single worker.
    cancelPrefetch();
    return startLoad(pageNumber);
  }

  // ponytail: sequential prefetch avoids saturating the single PDF.js worker on tablets.
  function prefetch(pageNumbers) {
    const token = ++prefetchToken;
    if (prefetchController && !pageNumbers.includes(prefetchPage)) {
      prefetchController.abort();
      prefetchController = null;
      prefetchPage = 0;
    }
    (async () => {
      for (const pageNumber of pageNumbers) {
        if (!active || token !== prefetchToken) return;
        if (entries.has(pageNumber)) continue;
        if (pending.has(pageNumber)) {
          try {
            await pending.get(pageNumber);
          } catch {
            // Ignore background errors.
          }
          continue;
        }
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        prefetchController = controller;
        prefetchPage = pageNumber;
        try {
          await startLoad(pageNumber, controller?.signal);
        } catch {
          // Ignore background prefetch errors and cancellations.
        }
      }
    })();
  }

  function clear() {
    active = false;
    cancelPrefetch();
    entries.forEach(evict);
    entries.clear();
    pending.clear();
  }

  return { get, load, prefetch, clear };
}
