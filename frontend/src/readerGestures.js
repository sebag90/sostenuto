export const MIN_SCALE = 0.5;
export const MAX_SCALE = 4;

export const DEFAULT_PAGE_SPLIT = Object.freeze({
  topEnd: 0.54,
  bottomStart: 0.46,
  isClean: false,
});

const SPLIT_BAND_START = 0.35;
const SPLIT_BAND_END = 0.65;
const MIN_GAP_FRACTION = 0.012;

export function getHudZoneHeight(viewportHeight) {
  return Math.max(64, viewportHeight * 0.12);
}

export function resolveReaderTap({ x, y, rect, hudOpen, editing, isFitted, isDoubleTap = false }) {
  if (editing) return 'none';
  if (hudOpen) return 'close-hud';
  if (y < rect.top + getHudZoneHeight(rect.height)) return 'open-hud';
  if (!isFitted) return isDoubleTap ? 'reset-zoom' : 'none';
  return x < rect.left + rect.width / 2 ? 'prev-page' : 'next-page';
}

// ponytail: client-side row-ink scan avoids slicing through grand staves without storing per-page split points.
export function findWhitespaceSplit(
  rowDarkCounts,
  rowWidth,
  { bandStart = SPLIT_BAND_START, bandEnd = SPLIT_BAND_END } = {},
) {
  const count = rowDarkCounts?.length || 0;
  const bandSpan = bandEnd - bandStart;
  if (!count || rowWidth <= 0 || bandSpan <= 0) return DEFAULT_PAGE_SPLIT;

  const minRunRows = Math.max(2, Math.round((MIN_GAP_FRACTION / bandSpan) * count));

  function bestGap(maxDark) {
    let best = null;
    let runStart = -1;

    function finishRun(runEnd) {
      const length = runEnd - runStart + 1;
      if (length < minRunRows) return;
      const height = (length / count) * bandSpan;
      const mid = bandStart + ((runStart + runEnd + 1) / (2 * count)) * bandSpan;
      const score = height * (1 - 1.5 * Math.abs(mid - 0.5));
      if (!best || score > best.score) best = { mid, score };
    }

    for (let i = 0; i < count; i += 1) {
      if (rowDarkCounts[i] <= maxDark) {
        if (runStart < 0) runStart = i;
      } else if (runStart >= 0) {
        finishRun(i - 1);
        runStart = -1;
      }
    }
    if (runStart >= 0) finishRun(count - 1);
    return best;
  }

  let match = bestGap(0);
  if (!match) {
    let minDark = rowWidth;
    for (let i = 0; i < count; i += 1) {
      if (rowDarkCounts[i] < minDark) minDark = rowDarkCounts[i];
    }
    if (minDark / rowWidth <= 0.015) {
      const tolerance = Math.min(
        Math.floor(rowWidth * 0.01),
        minDark + Math.max(2, Math.floor(rowWidth * 0.002)),
      );
      match = bestGap(tolerance);
    }
  }

  if (!match) return DEFAULT_PAGE_SPLIT;
  const y = Math.round(match.mid * 1000) / 1000;
  return { topEnd: y, bottomStart: y, isClean: true };
}

export function getHalfPageSlice(split = DEFAULT_PAGE_SPLIT, half = 0) {
  return half === 0
    ? { top: 0, bottom: split.topEnd }
    : { top: split.bottomStart, bottom: 1 };
}

export function getMaxHalfFraction(split = DEFAULT_PAGE_SPLIT) {
  return Math.max(split.topEnd, 1 - split.bottomStart);
}

export function stepReaderPage({ page, half = 0, pageCount, direction, halfPage = false, preferHalf = false }) {
  if (!direction) return { page, half };
  if (halfPage) {
    if (direction > 0) {
      if (half === 0) return { page, half: 1 };
      if (page < pageCount) return { page: page + 1, half: 0 };
      return { page, half };
    }
    if (half === 1) return { page, half: 0 };
    if (page > 1) return { page: page - 1, half: 1 };
    return { page, half };
  }
  const nextPage = Math.max(1, Math.min(pageCount, page + direction));
  if (nextPage === page) return { page, half: 0 };
  return { page: nextPage, half: direction < 0 && preferHalf ? 1 : 0 };
}

export function getFitScale({ pageWidth, pageHeight, viewportWidth, viewportHeight, sliceFraction = 1 }) {
  return Math.min(viewportWidth / pageWidth, viewportHeight / (pageHeight * sliceFraction));
}

export function getCenteredPan({
  pageWidth,
  pageHeight,
  viewportWidth,
  viewportHeight,
  paddingLeft = 0,
  paddingTop = 0,
  scale,
  slice = null,
}) {
  const x = paddingLeft + (viewportWidth - pageWidth * scale) / 2;
  if (slice) {
    return { x, y: paddingTop - slice.top * pageHeight * scale };
  }
  return {
    x,
    y: paddingTop + (viewportHeight - pageHeight * scale) / 2,
  };
}

export function clampPan({
  pan,
  pageWidth,
  pageHeight,
  viewportWidth,
  viewportHeight,
  paddingLeft = 0,
  paddingTop = 0,
  scale,
  slice = null,
}) {
  const scaledWidth = pageWidth * scale;
  const sliceTop = slice ? slice.top * pageHeight * scale : 0;
  const sliceBottom = (slice ? slice.bottom : 1) * pageHeight * scale;
  const sliceHeight = sliceBottom - sliceTop;
  const centered = getCenteredPan({
    pageWidth,
    pageHeight,
    viewportWidth,
    viewportHeight,
    paddingLeft,
    paddingTop,
    scale,
    slice,
  });

  return {
    x: scaledWidth <= viewportWidth
      ? centered.x
      : Math.max(paddingLeft + viewportWidth - scaledWidth, Math.min(paddingLeft, pan.x)),
    y: sliceHeight <= viewportHeight
      ? centered.y
      : Math.max(paddingTop + viewportHeight - sliceBottom, Math.min(paddingTop - sliceTop, pan.y)),
  };
}

export function getPinchTransform({ startPan, startScale, startMid, startRect, mid, distance, initialDistance, minScale = MIN_SCALE }) {
  const maxScale = Math.max(MAX_SCALE, minScale);
  const scale = Math.max(minScale, Math.min(maxScale, startScale * distance / initialDistance));
  const ratio = scale / startScale;

  return {
    scale,
    pan: {
      x: startPan.x + mid.x - startMid.x + (1 - ratio) * (startMid.x - startRect.left),
      y: startPan.y + mid.y - startMid.y + (1 - ratio) * (startMid.y - startRect.top),
    },
  };
}
