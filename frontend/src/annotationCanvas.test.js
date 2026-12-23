import test from 'node:test';
import assert from 'node:assert/strict';
import { getAnnotationCanvasSize, MAX_ANNOTATION_CANVAS_DIM, shouldRecordPoint } from './annotationCanvas.js';

test('annotation bitmap follows display scale, caps max dimension, and filters sub-pixel points', () => {
  assert.deepEqual(
    getAnnotationCanvasSize({ width: 600, height: 800 }, 2, 1.5),
    { width: 1800, height: 2400 },
  );
  assert.deepEqual(
    getAnnotationCanvasSize({ width: 900, height: 1200 }, 4, 3),
    { width: 2304, height: MAX_ANNOTATION_CANVAS_DIM },
  );
  assert.deepEqual(
    getAnnotationCanvasSize({ width: 1, height: 1 }, 0.1, 1),
    { width: 1, height: 1 },
  );
  assert.equal(shouldRecordPoint({ x: 0.5, y: 0.5 }, { x: 0.5001, y: 0.5001 }), false);
  assert.equal(shouldRecordPoint({ x: 0.5, y: 0.5 }, { x: 0.502, y: 0.5 }), true);
});
