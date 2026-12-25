export const MIN_SCALE = 0.5;
export const MAX_SCALE = 4;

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

export function getFitScale({ pageWidth, pageHeight, viewportWidth, viewportHeight }) {
  return Math.min(viewportWidth / pageWidth, viewportHeight / pageHeight);
}

export function getCenteredPan({
  pageWidth,
  pageHeight,
  viewportWidth,
  viewportHeight,
  paddingLeft = 0,
  paddingTop = 0,
  scale,
}) {
  return {
    x: paddingLeft + (viewportWidth - pageWidth * scale) / 2,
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
}) {
  const scaledWidth = pageWidth * scale;
  const scaledHeight = pageHeight * scale;
  const centered = getCenteredPan({
    pageWidth,
    pageHeight,
    viewportWidth,
    viewportHeight,
    paddingLeft,
    paddingTop,
    scale,
  });

  return {
    x: scaledWidth <= viewportWidth
      ? centered.x
      : Math.max(paddingLeft + viewportWidth - scaledWidth, Math.min(paddingLeft, pan.x)),
    y: scaledHeight <= viewportHeight
      ? centered.y
      : Math.max(paddingTop + viewportHeight - scaledHeight, Math.min(paddingTop, pan.y)),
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
