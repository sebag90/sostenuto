import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

export async function loadPdf(scoreId) {
  const response = await fetch(`/api/scores/${scoreId}/file`, { credentials: 'same-origin' });
  if (!response.ok) throw new Error('The PDF could not be opened. Please try again.');
  const data = await response.arrayBuffer();
  return pdfjsLib.getDocument({ data }).promise;
}

function pointFromEvent(event, canvas) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
    y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
  };
}

function drawStrokes(canvas, strokes, width, height) {
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, width, height);
  strokes.forEach((stroke) => {
    if (!stroke.points?.length) return;
    const erasing = stroke.tool === 'eraser';
    const highlighting = stroke.tool === 'highlighter';
    const lineWidth = (stroke.size || (erasing ? 0.018 : highlighting ? 0.012 : 0.003)) * width;
    context.save();
    context.globalCompositeOperation = erasing ? 'destination-out' : 'source-over';
    context.globalAlpha = highlighting ? 0.34 : 1;
    context.strokeStyle = highlighting ? '#D99A2B' : stroke.color || '#1E2421';
    context.fillStyle = context.strokeStyle;
    context.lineWidth = lineWidth;
    context.lineCap = 'round';
    context.lineJoin = 'round';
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
  });
}

export default function ScorePage({ pdf, pageNumber, strokes, editing, tool, onToolChange, onStrokesChange }) {
  const pdfCanvas = useRef(null);
  const annotationCanvas = useRef(null);
  const draftRef = useRef(null);
  const strokesRef = useRef(strokes);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [draft, setDraft] = useState(null);
  strokesRef.current = strokes;

  useEffect(() => {
    let cancelled = false;
    let renderTask;
    async function renderPage() {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1.5 });
      if (cancelled) return;
      setSize({ width: viewport.width, height: viewport.height });
      const canvas = pdfCanvas.current;
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      renderTask = page.render({ canvasContext: canvas.getContext('2d'), viewport });
      await renderTask.promise;
    }
    renderPage().catch((error) => {
      if (!cancelled && error?.name !== 'RenderingCancelledException') console.error(error);
    });
    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdf, pageNumber]);

  useEffect(() => {
    if (!annotationCanvas.current || !size.width) return;
    drawStrokes(annotationCanvas.current, draft ? [...strokes, draft] : strokes, size.width, size.height);
  }, [strokes, draft, size]);

  function startStroke(event) {
    if (!editing || event.pointerType !== 'pen') return;
    if (event.button === 2 || event.button === 5) {
      onToolChange('eraser');
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const stroke = {
      tool,
      color: tool === 'highlighter' ? '#D99A2B' : '#1E2421',
      size: tool === 'highlighter' ? 0.012 : tool === 'eraser' ? 0.018 : 0.003,
      points: [pointFromEvent(event, event.currentTarget)],
    };
    draftRef.current = stroke;
    setDraft(stroke);
  }

  function moveStroke(event) {
    if (!draftRef.current || event.pointerType !== 'pen') return;
    event.preventDefault();
    event.stopPropagation();
    const point = pointFromEvent(event, event.currentTarget);
    const points = [...draftRef.current.points, point];
    draftRef.current = { ...draftRef.current, points };
    setDraft(draftRef.current);
  }

  function finishStroke(event) {
    if (!draftRef.current || event.pointerType !== 'pen') return;
    event.preventDefault();
    event.stopPropagation();
    const stroke = draftRef.current;
    draftRef.current = null;
    setDraft(null);
    onStrokesChange([...strokesRef.current, stroke]);
  }

  return (
    <div className={`page-stack ${size.width ? '' : 'page-loading'}`} style={size.width ? { width: size.width, height: size.height } : undefined}>
      <canvas ref={pdfCanvas} className="pdf-canvas" aria-label={`PDF page ${pageNumber}`} />
      <canvas
        ref={annotationCanvas}
        className={`annotation-canvas ${editing ? 'is-editing' : 'is-reading'}`}
        width={size.width || 1}
        height={size.height || 1}
        onPointerDown={startStroke}
        onPointerMove={moveStroke}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        onContextMenu={(event) => {
          if (editing) {
            event.preventDefault();
            onToolChange('eraser');
          }
        }}
        aria-label={editing ? `Annotation canvas for page ${pageNumber}. Use a stylus to draw.` : `Annotations for page ${pageNumber}`}
      />
      {!size.width && <div className="page-loading-label">Rendering page…</div>}
    </div>
  );
}
