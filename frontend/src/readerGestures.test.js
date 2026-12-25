import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampPan,
  DEFAULT_PAGE_SPLIT,
  findWhitespaceSplit,
  getCenteredPan,
  getFitScale,
  getHalfPageSlice,
  getMaxHalfFraction,
  getPinchTransform,
  resolveReaderTap,
  stepReaderPage,
} from './readerGestures.js';

test('fit scale uses the limiting page dimension and pinch respects it', () => {
  assert.equal(getFitScale({
    pageWidth: 900,
    pageHeight: 1200,
    viewportWidth: 900,
    viewportHeight: 600,
  }), 0.5);
  assert.equal(getFitScale({
    pageWidth: 1200,
    pageHeight: 900,
    viewportWidth: 600,
    viewportHeight: 900,
  }), 0.5);

  const result = getPinchTransform({
    startPan: { x: 0, y: 0 },
    startScale: 1,
    startMid: { x: 200, y: 200 },
    startRect: { left: 100, top: 100 },
    mid: { x: 200, y: 200 },
    distance: 50,
    initialDistance: 100,
    minScale: 0.75,
  });
  assert.equal(result.scale, 0.75);
});

test('pinch zoom stays anchored to the fingers and clamps scale', () => {
  const anchored = getPinchTransform({
    startPan: { x: 0, y: 0 },
    startScale: 1,
    startMid: { x: 200, y: 300 },
    startRect: { left: 100, top: 200 },
    mid: { x: 200, y: 300 },
    distance: 200,
    initialDistance: 100,
  });
  assert.deepEqual(anchored, { scale: 2, pan: { x: -100, y: -100 } });

  const clamped = getPinchTransform({
    startPan: { x: 10, y: 20 },
    startScale: 2,
    startMid: { x: 100, y: 100 },
    startRect: { left: 50, top: 50 },
    mid: { x: 130, y: 160 },
    distance: 400,
    initialDistance: 100,
  });
  assert.deepEqual(clamped, { scale: 4, pan: { x: -10, y: 30 } });
});

test('clampPan centers pages smaller than viewport and bounds zoomed pages', () => {
  const centered = getCenteredPan({
    pageWidth: 800,
    pageHeight: 1000,
    viewportWidth: 1000,
    viewportHeight: 800,
    paddingLeft: 24,
    paddingTop: 24,
    scale: 0.8,
  });
  assert.deepEqual(centered, { x: 204, y: 24 });

  assert.deepEqual(
    clampPan({
      pan: { x: -500, y: 400 },
      pageWidth: 800,
      pageHeight: 1000,
      viewportWidth: 1000,
      viewportHeight: 800,
      paddingLeft: 24,
      paddingTop: 24,
      scale: 0.8,
    }),
    centered,
  );

  assert.deepEqual(
    clampPan({
      pan: { x: 200, y: -2000 },
      pageWidth: 800,
      pageHeight: 1000,
      viewportWidth: 1000,
      viewportHeight: 800,
      paddingLeft: 24,
      paddingTop: 24,
      scale: 2,
    }),
    { x: 24, y: -1176 },
  );
});

test('resolveReaderTap routes top HUD zone, page turns, and zoomed double-tap', () => {
  const rect = { left: 0, top: 0, width: 800, height: 1200 };

  assert.equal(resolveReaderTap({ x: 400, y: 60, rect, hudOpen: false, editing: false, isFitted: true }), 'open-hud');
  assert.equal(resolveReaderTap({ x: 400, y: 60, rect, hudOpen: false, editing: false, isFitted: false }), 'open-hud');
  assert.equal(resolveReaderTap({ x: 700, y: 600, rect, hudOpen: true, editing: false, isFitted: true }), 'close-hud');
  assert.equal(resolveReaderTap({ x: 200, y: 600, rect, hudOpen: false, editing: false, isFitted: true }), 'prev-page');
  assert.equal(resolveReaderTap({ x: 600, y: 600, rect, hudOpen: false, editing: false, isFitted: true }), 'next-page');
  assert.equal(resolveReaderTap({ x: 600, y: 600, rect, hudOpen: false, editing: false, isFitted: false }), 'none');
  assert.equal(resolveReaderTap({ x: 600, y: 600, rect, hudOpen: false, editing: false, isFitted: false, isDoubleTap: true }), 'reset-zoom');
  assert.equal(resolveReaderTap({ x: 600, y: 600, rect, hudOpen: false, editing: true, isFitted: true }), 'none');
});

test('findWhitespaceSplit snaps to clean inter-system gaps, handles speckle, and falls back safely', () => {
  // 300 rows spanning 0.35..0.65 (each row = 0.001 of page height)
  const fourSystem = Array.from({ length: 300 }, (_, i) => (i >= 130 && i < 170 ? 0 : 120));
  assert.deepEqual(findWhitespaceSplit(fourSystem, 1000), { topEnd: 0.5, bottomStart: 0.5, isClean: true });

  // 5-system page: middle system (rows 90..210) has a 2px vertical barline across its internal gap;
  // true empty inter-system gaps sit around 0.41 (rows 40..80) and 0.59 (rows 220..255).
  const fiveSystem = Array.from({ length: 300 }, (_, i) => {
    if (i >= 40 && i < 80) return 0;
    if (i >= 220 && i < 255) return 0;
    if (i >= 135 && i < 165) return 2; // barline inside middle grand staff
    return 180;
  });
  const fiveSplit = findWhitespaceSplit(fiveSystem, 1000);
  assert.equal(fiveSplit.isClean, true);
  assert.equal(fiveSplit.topEnd, 0.41);
  assert.equal(fiveSplit.bottomStart, 0.41);

  // Speckled scan: 3px noise in inter-system gap around 0.52, heavier ink elsewhere.
  const speckled = Array.from({ length: 300 }, (_, i) => (i >= 150 && i < 190 ? 3 : 80));
  assert.deepEqual(findWhitespaceSplit(speckled, 1000), { topEnd: 0.52, bottomStart: 0.52, isClean: true });

  // Dense page with no clean gap falls back to overlapping default split.
  const dense = Array.from({ length: 300 }, () => 150);
  assert.deepEqual(findWhitespaceSplit(dense, 1000), DEFAULT_PAGE_SPLIT);
});

test('half-page fit keeps consistent scale, pins split to top, and clamps zoom to active half', () => {
  const split = { topEnd: 0.58, bottomStart: 0.58, isClean: true };
  const scale = getFitScale({
    pageWidth: 900,
    pageHeight: 1200,
    viewportWidth: 1280,
    viewportHeight: 800,
    sliceFraction: getMaxHalfFraction(split),
  });
  assert.equal(scale, 800 / (1200 * 0.58));

  const bottomSlice = getHalfPageSlice(split, 1);
  const bottomPan = getCenteredPan({
    pageWidth: 900,
    pageHeight: 1200,
    viewportWidth: 1280,
    viewportHeight: 800,
    paddingLeft: 0,
    paddingTop: 16,
    scale,
    slice: bottomSlice,
  });
  // Split line (y = 0.58 * pageHeight) is pinned directly to paddingTop (16).
  assert.ok(Math.abs(bottomPan.y - (16 - 0.58 * 1200 * scale)) < 1e-9);

  // At fitted scale, vertical drag stays anchored to the bottom half.
  assert.deepEqual(
    clampPan({
      pan: { x: bottomPan.x, y: 200 },
      pageWidth: 900,
      pageHeight: 1200,
      viewportWidth: 1280,
      viewportHeight: 800,
      paddingLeft: 0,
      paddingTop: 16,
      scale,
      slice: bottomSlice,
    }),
    bottomPan,
  );

  // When zoomed 2x, panning stays inside [0.58, 1.0] and never drifts into the hidden top half.
  const zoomedScale = scale * 2;
  const maxY = 16 - 0.58 * 1200 * zoomedScale;
  const minY = 16 + 800 - 1200 * zoomedScale;
  assert.equal(
    clampPan({
      pan: { x: 0, y: 500 },
      pageWidth: 900,
      pageHeight: 1200,
      viewportWidth: 1280,
      viewportHeight: 800,
      paddingLeft: 0,
      paddingTop: 16,
      scale: zoomedScale,
      slice: bottomSlice,
    }).y,
    maxY,
  );
  assert.equal(
    clampPan({
      pan: { x: 0, y: -5000 },
      pageWidth: 900,
      pageHeight: 1200,
      viewportWidth: 1280,
      viewportHeight: 800,
      paddingLeft: 0,
      paddingTop: 16,
      scale: zoomedScale,
      slice: bottomSlice,
    }).y,
    minY,
  );
});

test('stepReaderPage navigates halves and page boundaries', () => {
  assert.deepEqual(stepReaderPage({ page: 1, half: 0, pageCount: 3, direction: 1, halfPage: true }), { page: 1, half: 1 });
  assert.deepEqual(stepReaderPage({ page: 1, half: 1, pageCount: 3, direction: 1, halfPage: true }), { page: 2, half: 0 });
  assert.deepEqual(stepReaderPage({ page: 3, half: 1, pageCount: 3, direction: 1, halfPage: true }), { page: 3, half: 1 });
  assert.deepEqual(stepReaderPage({ page: 2, half: 0, pageCount: 3, direction: -1, halfPage: true }), { page: 1, half: 1 });
  assert.deepEqual(stepReaderPage({ page: 1, half: 1, pageCount: 3, direction: -1, halfPage: true }), { page: 1, half: 0 });
  assert.deepEqual(stepReaderPage({ page: 1, half: 0, pageCount: 3, direction: -1, halfPage: true }), { page: 1, half: 0 });
  assert.deepEqual(stepReaderPage({ page: 2, half: 0, pageCount: 3, direction: -1, halfPage: false, preferHalf: true }), { page: 1, half: 1 });
});
