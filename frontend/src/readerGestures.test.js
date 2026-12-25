import test from 'node:test';
import assert from 'node:assert/strict';
import { clampPan, getCenteredPan, getFitScale, getPinchTransform, resolveReaderTap } from './readerGestures.js';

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
