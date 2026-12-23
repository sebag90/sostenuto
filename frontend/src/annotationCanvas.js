// ponytail: cap backing canvas dimension so 4x zoom on high-DPR tablets never blows GPU memory.
export const MAX_ANNOTATION_CANVAS_DIM = 3072;
export const MIN_POINT_DISTANCE = 0.0005;

export function getAnnotationCanvasSize(size, displayScale, pixelRatio = 1, maxDim = MAX_ANNOTATION_CANVAS_DIM) {
  const ratio = displayScale * pixelRatio;
  let width = Math.max(1, Math.round(size.width * ratio));
  let height = Math.max(1, Math.round(size.height * ratio));
  const longest = Math.max(width, height);
  if (longest > maxDim) {
    const scale = maxDim / longest;
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }
  return { width, height };
}

export function shouldRecordPoint(lastPoint, nextPoint, minDistance = MIN_POINT_DISTANCE) {
  if (!lastPoint) return true;
  return Math.hypot(nextPoint.x - lastPoint.x, nextPoint.y - lastPoint.y) >= minDistance;
}
