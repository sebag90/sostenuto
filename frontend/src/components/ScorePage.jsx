import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { createPageCache, PAGE_CACHE_LIMIT } from '../pageCache.js';
import { getAnnotationCanvasSize, MAX_ANNOTATION_CANVAS_DIM, shouldRecordPoint } from '../annotationCanvas.js';
import { DEFAULT_PAGE_SPLIT, findWhitespaceSplit } from '../readerGestures.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const BASE_PDF_SCALE = 1.5;
const MAX_PDF_CANVAS_DIM = 4096;
const FULL_PRELOAD_MAX_PAGES = 24;
const MAX_STROKE_POINTS = 10000;

export function loadPdf(scoreId) {
  return pdfjsLib.getDocument({
    url: `/api/scores/${scoreId}/file`,
    withCredentials: true,
  });
}

function getBitmapMultiplier(baseWidth, baseHeight, desired, maxDim = MAX_ANNOTATION_CANVAS_DIM) {
  const maxMultiplier = maxDim / Math.max(baseWidth, baseHeight);
  return Math.max(0.5, Math.min(desired, maxMultiplier));
}

function detectPageSplit(canvas) {
  const { width, height } = canvas;
  if (width < 10 || height < 10 || height <= width) return DEFAULT_PAGE_SPLIT;
  const xStart = Math.floor(width * 0.05);
  const xWidth = Math.max(1, Math.floor(width * 0.9));
  const yStart = Math.floor(height * 0.35);
  const yEnd = Math.ceil(height * 0.65);
  const bandHeight = Math.max(1, yEnd - yStart);
  const stepY = Math.max(1, Math.floor(height / 1200));

  try {
    const { data } = canvas.getContext('2d').getImageData(xStart, yStart, xWidth, bandHeight);
    const counts = [];
    for (let y = 0; y < bandHeight; y += stepY) {
      let dark = 0;
      const rowOffset = y * xWidth * 4;
      for (let x = 0; x < xWidth; x += 1) {
        const i = rowOffset + x * 4;
        const a = data[i + 3];
        if (a === 0) continue;
        const luma = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
        const effective = a === 255 ? luma : 255 - (((255 - luma) * a) >> 8);
        if (effective < 200) dark += 1;
      }
      counts.push(dark);
    }
    return findWhitespaceSplit(counts, xWidth, {
      bandStart: yStart / height,
      bandEnd: yEnd / height,
    });
  } catch {
    return DEFAULT_PAGE_SPLIT;
  }
}

async function renderPdfPage(pdf, pageNumber, scaleMultiplier = 1, signal) {
  const page = await pdf.getPage(pageNumber);
  let renderTask;
  const canvas = document.createElement('canvas');
  const onAbort = () => renderTask?.cancel();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const baseViewport = page.getViewport({ scale: BASE_PDF_SCALE });
    const pixelRatio = getBitmapMultiplier(
      baseViewport.width,
      baseViewport.height,
      scaleMultiplier,
      MAX_PDF_CANVAS_DIM,
    );
    const viewport = page.getViewport({ scale: BASE_PDF_SCALE * pixelRatio });
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    renderTask = page.render({ canvasContext: canvas.getContext('2d'), viewport });
    if (signal?.aborted) renderTask.cancel();
    await renderTask.promise;
    return {
      canvas,
      width: baseViewport.width,
      height: baseViewport.height,
      pixelRatio,
      split: detectPageSplit(canvas),
    };
  } catch (error) {
    canvas.width = 0;
    canvas.height = 0;
    throw error;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    page.cleanup();
  }
}

function releaseCanvas(entry) {
  if (!entry?.canvas) return;
  entry.canvas.width = 0;
  entry.canvas.height = 0;
}

function pointFromEvent(event, canvas) {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const x = (event.clientX - rect.left) / rect.width;
  const y = (event.clientY - rect.top) / rect.height;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return {
    x: Math.max(0, Math.min(1, x)),
    y: Math.max(0, Math.min(1, y)),
  };
}

function applyStrokeStyle(context, stroke, width) {
  const erasing = stroke.tool === 'eraser';
  const highlighting = stroke.tool === 'highlighter';
  const lineWidth = (stroke.size || (erasing ? 0.018 : highlighting ? 0.012 : 0.003)) * width;
  context.globalCompositeOperation = erasing ? 'destination-out' : 'source-over';
  context.globalAlpha = highlighting ? 0.34 : 1;
  context.strokeStyle = highlighting ? '#D99A2B' : stroke.color || '#1E2421';
  context.fillStyle = context.strokeStyle;
  context.lineWidth = lineWidth;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  return lineWidth;
}

function drawStroke(context, stroke, width, height) {
  if (!stroke.points?.length) return;
  context.save();
  const lineWidth = applyStrokeStyle(context, stroke, width);
  context.beginPath();
  if (stroke.points.length === 1) {
    const point = stroke.points[0];
    context.arc(point.x * width, point.y * height, lineWidth / 2, 0, Math.PI * 2);
    context.fill();
  } else {
    stroke.points.forEach((point, index) => {
      const x = point.x * width;
      const y = point.y * height;
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.stroke();
  }
  context.restore();
}

function drawStrokes(canvas, strokes, width, height) {
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, width, height);
  strokes.forEach((stroke) => drawStroke(context, stroke, width, height));
}

function drawSegment(canvas, stroke, from, to) {
  const context = canvas.getContext('2d');
  const { width, height } = canvas;
  context.save();
  applyStrokeStyle(context, stroke, width);
  context.beginPath();
  context.moveTo(from.x * width, from.y * height);
  context.lineTo(to.x * width, to.y * height);
  context.stroke();
  context.restore();
}

export default function ScorePage({
  pdf,
  pageNumber,
  strokes,
  editing,
  tool,
  onStrokesChange,
  onPenStart,
  onPageSize,
  displayScale = 1,
  penColor = '#1E2421',
  penThickness = 3,
}) {
  const pdfCanvas = useRef(null);
  const annotationCanvas = useRef(null);
  const cacheRef = useRef(null);
  const draftRef = useRef(null);
  const highlighterBaseRef = useRef(null);
  const highlighterRafRef = useRef(0);
  const strokesRef = useRef(strokes);
  const renderedPageRef = useRef(0);
  const renderedRatioRef = useRef(1);
  const displayScaleRef = useRef(displayScale);
  const onPageSizeRef = useRef(onPageSize);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [renderedPage, setRenderedPage] = useState(0);
  strokesRef.current = strokes;
  displayScaleRef.current = displayScale;
  onPageSizeRef.current = onPageSize;

  function clearHighlighterBuffer() {
    if (highlighterRafRef.current) {
      window.cancelAnimationFrame(highlighterRafRef.current);
      highlighterRafRef.current = 0;
    }
    if (highlighterBaseRef.current) {
      highlighterBaseRef.current.width = 0;
      highlighterBaseRef.current.height = 0;
      highlighterBaseRef.current = null;
    }
  }

  useEffect(() => {
    const limit = pdf.numPages <= FULL_PRELOAD_MAX_PAGES ? pdf.numPages : PAGE_CACHE_LIMIT;
    const cache = createPageCache(
      (number, { signal } = {}) => renderPdfPage(
        pdf,
        number,
        Math.max(1, displayScaleRef.current) * Math.min(window.devicePixelRatio || 1, 2),
        signal,
      ),
      { onEvict: releaseCanvas, limit },
    );
    cacheRef.current = cache;
    renderedPageRef.current = 0;
    setRenderedPage(0);
    setSize({ width: 0, height: 0 });
    return () => {
      cache.clear();
      if (cacheRef.current === cache) cacheRef.current = null;
    };
  }, [pdf]);

  useEffect(() => {
    const cache = cacheRef.current;
    if (!cache) return undefined;
    let active = true;

    draftRef.current = null;
    clearHighlighterBuffer();

    function applyEntry(entry) {
      if (!pdfCanvas.current) return;
      const canvas = pdfCanvas.current;
      if (canvas.width !== entry.canvas.width || canvas.height !== entry.canvas.height) {
        canvas.width = entry.canvas.width;
        canvas.height = entry.canvas.height;
      }
      canvas.getContext('2d').drawImage(entry.canvas, 0, 0);
      renderedRatioRef.current = entry.pixelRatio;
      renderedPageRef.current = pageNumber;
      setRenderedPage(pageNumber);
      setSize((current) => (
        current.width === entry.width && current.height === entry.height
          ? current
          : { width: entry.width, height: entry.height }
      ));
      onPageSizeRef.current?.({ width: entry.width, height: entry.height, split: entry.split });
      const queue = pdf.numPages <= FULL_PRELOAD_MAX_PAGES
        ? [
            ...Array.from({ length: pdf.numPages - pageNumber }, (_, i) => pageNumber + 1 + i),
            ...Array.from({ length: pageNumber - 1 }, (_, i) => pageNumber - 1 - i),
          ]
        : [pageNumber + 1, pageNumber - 1, pageNumber + 2, pageNumber - 2]
            .filter((number) => number >= 1 && number <= pdf.numPages);
      cache.prefetch(queue);
    }

    const cached = cache.get(pageNumber);
    if (cached) {
      applyEntry(cached);
      return undefined;
    }

    // Clear annotations immediately on cache miss so new strokes never bleed over the prior page.
    renderedPageRef.current = 0;
    setRenderedPage(0);
    if (annotationCanvas.current) {
      const ctx = annotationCanvas.current.getContext('2d');
      ctx.clearRect(0, 0, annotationCanvas.current.width, annotationCanvas.current.height);
    }

    cache.load(pageNumber).then((entry) => {
      if (active) applyEntry(entry);
    }).catch((error) => {
      if (active && error?.name !== 'RenderingCancelledException') console.error(error);
    });

    return () => { active = false; };
  }, [pdf, pageNumber]);

  // Lazily sharpen the visible PDF canvas when settled at a higher zoom level.
  useEffect(() => {
    if (renderedPage !== pageNumber || !size.width || !size.height) return undefined;
    const desiredRatio = getBitmapMultiplier(
      size.width,
      size.height,
      displayScale * Math.min(window.devicePixelRatio || 1, 2),
      MAX_PDF_CANVAS_DIM,
    );
    if (desiredRatio <= renderedRatioRef.current * 1.15) return undefined;

    let cancelled = false;
    let renderTask;
    let tempCanvas;

    const timer = window.setTimeout(async () => {
      const page = await pdf.getPage(pageNumber);
      try {
        if (cancelled) return;
        const viewport = page.getViewport({ scale: BASE_PDF_SCALE * desiredRatio });
        tempCanvas = document.createElement('canvas');
        tempCanvas.width = Math.max(1, Math.round(viewport.width));
        tempCanvas.height = Math.max(1, Math.round(viewport.height));
        renderTask = page.render({ canvasContext: tempCanvas.getContext('2d'), viewport });
        await renderTask.promise;
        if (cancelled || !pdfCanvas.current || renderedPageRef.current !== pageNumber) return;
        const canvas = pdfCanvas.current;
        canvas.width = tempCanvas.width;
        canvas.height = tempCanvas.height;
        canvas.getContext('2d').drawImage(tempCanvas, 0, 0);
        renderedRatioRef.current = desiredRatio;
      } catch (error) {
        if (!cancelled && error?.name !== 'RenderingCancelledException') console.error(error);
      } finally {
        if (tempCanvas) {
          tempCanvas.width = 0;
          tempCanvas.height = 0;
        }
        page.cleanup();
      }
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      renderTask?.cancel();
    };
  }, [pdf, pageNumber, renderedPage, size, displayScale]);

  useEffect(() => {
    const canvas = annotationCanvas.current;
    if (!canvas || !size.width || !size.height) return undefined;

    function drawAnnotations() {
      const { width, height } = getAnnotationCanvasSize(
        size,
        displayScale,
        window.devicePixelRatio || 1,
      );
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      if (renderedPage !== pageNumber) {
        canvas.getContext('2d').clearRect(0, 0, width, height);
        return;
      }
      const list = draftRef.current ? [...strokesRef.current, draftRef.current] : strokesRef.current;
      drawStrokes(canvas, list, width, height);
    }

    drawAnnotations();
    window.addEventListener('resize', drawAnnotations);
    return () => window.removeEventListener('resize', drawAnnotations);
  }, [strokes, size, displayScale, renderedPage, pageNumber]);

  const prevEditingRef = useRef(editing);

  useEffect(() => {
    const wasEditing = prevEditingRef.current;
    prevEditingRef.current = editing;
    if (wasEditing && !editing && draftRef.current) {
      draftRef.current = null;
      clearHighlighterBuffer();
      const canvas = annotationCanvas.current;
      if (canvas) drawStrokes(canvas, strokesRef.current, canvas.width, canvas.height);
    }
  }, [editing]);

  useEffect(() => () => clearHighlighterBuffer(), []);

  function startStroke(event) {
    if (event.pointerType !== 'pen' || renderedPageRef.current !== pageNumber) return;
    if (!editing && !onPenStart) return;
    const barrelEraser = event.button === 2 || event.button === 5 || (event.buttons & 34) !== 0;
    const activeTool = barrelEraser ? 'eraser' : tool;

    const point = pointFromEvent(event, event.currentTarget);
    if (!point) return;

    event.preventDefault();
    event.stopPropagation();
    try { event.currentTarget.setPointerCapture?.(event.pointerId); } catch {}
    onPenStart?.();

    const stroke = {
      tool: activeTool,
      color: activeTool === 'pen' ? penColor : activeTool === 'highlighter' ? '#D99A2B' : '#1E2421',
      size: activeTool === 'pen' ? penThickness / 1000 : activeTool === 'highlighter' ? 0.012 : 0.018,
      points: [point],
    };
    draftRef.current = stroke;

    const canvas = annotationCanvas.current;
    if (!canvas) return;
    if (activeTool === 'highlighter') {
      clearHighlighterBuffer();
      const base = document.createElement('canvas');
      base.width = canvas.width;
      base.height = canvas.height;
      base.getContext('2d').drawImage(canvas, 0, 0);
      highlighterBaseRef.current = base;
    }
    drawStroke(canvas.getContext('2d'), stroke, canvas.width, canvas.height);
  }

  function moveStroke(event) {
    if (!draftRef.current || event.pointerType !== 'pen') return;
    const point = pointFromEvent(event, event.currentTarget);
    if (!point) return;
    event.preventDefault();
    event.stopPropagation();

    const points = draftRef.current.points;
    const previous = points[points.length - 1];
    if (!shouldRecordPoint(previous, point) || points.length >= MAX_STROKE_POINTS) return;
    points.push(point);

    const canvas = annotationCanvas.current;
    if (!canvas) return;
    if (draftRef.current.tool === 'highlighter') {
      if (!highlighterRafRef.current) {
        highlighterRafRef.current = window.requestAnimationFrame(() => {
          highlighterRafRef.current = 0;
          const activeCanvas = annotationCanvas.current;
          const base = highlighterBaseRef.current;
          const activeDraft = draftRef.current;
          if (!activeCanvas || !activeDraft) return;
          const context = activeCanvas.getContext('2d');
          context.clearRect(0, 0, activeCanvas.width, activeCanvas.height);
          if (base) context.drawImage(base, 0, 0, activeCanvas.width, activeCanvas.height);
          drawStroke(context, activeDraft, activeCanvas.width, activeCanvas.height);
        });
      }
    } else {
      drawSegment(canvas, draftRef.current, previous, point);
    }
  }

  function finishStroke(event) {
    if (!draftRef.current || event.pointerType !== 'pen') return;
    event.preventDefault();
    event.stopPropagation();
    const stroke = draftRef.current;
    draftRef.current = null;
    clearHighlighterBuffer();
    onStrokesChange([...strokesRef.current, stroke]);
  }

  function cancelStroke(event) {
    if (!draftRef.current || event.pointerType !== 'pen') return;
    event.preventDefault();
    event.stopPropagation();
    draftRef.current = null;
    clearHighlighterBuffer();
    const canvas = annotationCanvas.current;
    if (canvas) drawStrokes(canvas, strokesRef.current, canvas.width, canvas.height);
  }

  return (
    <div className="page-stack" style={size.width ? { width: size.width, height: size.height } : undefined}>
      <canvas ref={pdfCanvas} className="pdf-canvas" aria-label={`PDF page ${pageNumber}`} />
      <canvas
        ref={annotationCanvas}
        className={`annotation-canvas ${editing ? 'is-editing' : 'is-reading'}`}
        width={1}
        height={1}
        onPointerDown={startStroke}
        onPointerMove={moveStroke}
        onPointerUp={finishStroke}
        onPointerCancel={cancelStroke}
        onContextMenu={(event) => {
          if (editing || draftRef.current) event.preventDefault();
        }}
        aria-label={editing ? `Annotation canvas for page ${pageNumber}. Use a stylus to draw.` : `Annotations for page ${pageNumber}`}
      />
    </div>
  );
}
