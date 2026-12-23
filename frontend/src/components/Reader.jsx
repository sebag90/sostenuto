import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import Icon from './Icons.jsx';
import TrebleClef from './TrebleClef.jsx';
import ScorePage, { loadPdf } from './ScorePage.jsx';
import { clampPan, getCenteredPan, getFitScale, getPinchTransform, MIN_SCALE } from '../readerGestures.js';

const tools = [
  { id: 'pen', label: 'Pen', icon: 'pen' },
  { id: 'highlighter', label: 'Highlighter', icon: 'highlighter' },
  { id: 'eraser', label: 'Eraser', icon: 'eraser' },
];

function getFullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null;
}

function formatTransform(pan, scale) {
  return `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale})`;
}

export default function Reader({ score, onBack, onLogout, onUnauthorized }) {
  const readerRef = useRef(null);
  const viewportRef = useRef(null);
  const pageRef = useRef(null);
  const pointers = useRef(new Map());
  const gesture = useRef({});
  const transformRef = useRef({ pan: { x: 0, y: 0 }, scale: 1 });
  const pageSizeRef = useRef(null);
  const viewportMetricsRef = useRef(null);
  const minScaleRef = useRef(MIN_SCALE);
  const isFittedRef = useRef(true);
  const dirtyPagesRef = useRef(new Set());
  const annotationsRef = useRef({});
  const [pdf, setPdf] = useState(null);
  const [pageSize, setPageSize] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(score.page_count || 1);
  const [markerTop, setMarkerTop] = useState(4);
  const [editing, setEditing] = useState(false);
  const [banner, setBanner] = useState(false);
  const [tool, setTool] = useState('pen');
  const [penColor, setPenColor] = useState('#1E2421');
  const [penThickness, setPenThickness] = useState(3);
  const [annotations, setAnnotations] = useState({});
  const [history, setHistory] = useState({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedMessage, setSavedMessage] = useState('');
  const [displayScale, setDisplayScale] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const strokes = annotations[page] || [];
  annotationsRef.current = annotations;

  // ponytail: mutate transform on the DOM node during 240Hz gestures; commit React scale only when settled.
  const applyTransform = useCallback((pan, scale, commit = false) => {
    transformRef.current = { pan, scale };
    if (pageRef.current) pageRef.current.style.transform = formatTransform(pan, scale);
    if (commit) setDisplayScale(scale);
  }, []);

  const syncViewportFit = useCallback(({ reset = false } = {}) => {
    if (reset) isFittedRef.current = true;
    const viewport = viewportRef.current;
    const size = pageSizeRef.current;
    if (!viewport) return;

    const style = getComputedStyle(viewport);
    const paddingLeft = parseFloat(style.paddingLeft) || 0;
    const paddingRight = parseFloat(style.paddingRight) || 0;
    const paddingTop = parseFloat(style.paddingTop) || 0;
    const paddingBottom = parseFloat(style.paddingBottom) || 0;
    const viewportWidth = viewport.clientWidth - paddingLeft - paddingRight;
    const viewportHeight = viewport.clientHeight - paddingTop - paddingBottom;
    if (viewportWidth <= 0 || viewportHeight <= 0) return;

    const prevMetrics = viewportMetricsRef.current;
    viewportMetricsRef.current = { viewportWidth, viewportHeight, paddingLeft, paddingTop };
    if (!size?.width || !size?.height) return;

    const fitScale = getFitScale({
      pageWidth: size.width,
      pageHeight: size.height,
      viewportWidth,
      viewportHeight,
    });
    minScaleRef.current = fitScale;

    if (isFittedRef.current) {
      const centered = getCenteredPan({
        pageWidth: size.width,
        pageHeight: size.height,
        viewportWidth,
        viewportHeight,
        paddingLeft,
        paddingTop,
        scale: fitScale,
      });
      applyTransform(centered, fitScale, true);
      return;
    }

    const current = transformRef.current;
    const nextScale = Math.max(fitScale, current.scale);
    if (nextScale <= fitScale * 1.005) isFittedRef.current = true;

    let shiftedPan = current.pan;
    if (prevMetrics) {
      const prevCenterX = prevMetrics.paddingLeft + prevMetrics.viewportWidth / 2;
      const prevCenterY = prevMetrics.paddingTop + prevMetrics.viewportHeight / 2;
      const nextCenterX = paddingLeft + viewportWidth / 2;
      const nextCenterY = paddingTop + viewportHeight / 2;
      const ratio = nextScale / current.scale;
      shiftedPan = {
        x: nextCenterX - (prevCenterX - current.pan.x) * ratio,
        y: nextCenterY - (prevCenterY - current.pan.y) * ratio,
      };
    }

    const clamped = clampPan({
      pan: shiftedPan,
      pageWidth: size.width,
      pageHeight: size.height,
      viewportWidth,
      viewportHeight,
      paddingLeft,
      paddingTop,
      scale: nextScale,
    });
    applyTransform(clamped, nextScale, true);
  }, [applyTransform]);

  const handlePageSize = useCallback((nextSize) => {
    const prev = pageSizeRef.current;
    const changed = !prev || prev.width !== nextSize.width || prev.height !== nextSize.height;
    pageSizeRef.current = nextSize;
    if (changed) {
      setPageSize(nextSize);
      syncViewportFit();
    }
  }, [syncViewportFit]);

  useEffect(() => {
    let active = true;
    setPdf(null);
    setPageSize(null);
    pageSizeRef.current = null;
    isFittedRef.current = true;
    dirtyPagesRef.current = new Set();
    setDirty(false);
    setHistory({});
    setLoadError('');
    setPage(1);

    const task = loadPdf(score.id);
    task.promise.then((loaded) => {
      if (!active) return;
      setPdf(loaded);
      setPageCount(loaded.numPages);
    }).catch((error) => {
      if (!active) return;
      if (error?.status === 401) onUnauthorized?.();
      else setLoadError(error?.message || 'The PDF could not be opened. Please try again.');
    });

    return () => {
      active = false;
      task.destroy().catch(() => {});
    };
  }, [score.id, onUnauthorized]);

  useEffect(() => {
    let active = true;
    api.annotations(score.id).then((rows) => {
      if (active) setAnnotations(Object.fromEntries(rows.map((row) => [row.page, row.strokes])));
    }).catch((error) => {
      if (!active) return;
      if (error?.status === 401) onUnauthorized?.();
      else setLoadError(error.message);
    });
    return () => { active = false; };
  }, [score.id, onUnauthorized]);

  useEffect(() => {
    function onFullscreenChange() {
      setFullscreen(Boolean(getFullscreenElement()));
    }
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
    };
  }, []);

  useEffect(() => {
    if (!savedMessage) return undefined;
    const timer = window.setTimeout(() => setSavedMessage(''), 3500);
    return () => window.clearTimeout(timer);
  }, [savedMessage]);

  useEffect(() => {
    if (!dirty) return undefined;
    function onBeforeUnload(event) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  useLayoutEffect(() => {
    if (pageRef.current) {
      const { pan, scale } = transformRef.current;
      pageRef.current.style.transform = formatTransform(pan, scale);
    }
  }, [pdf]);

  useLayoutEffect(() => {
    syncViewportFit({ reset: true });
    setMarkerTop(4 + Math.floor(Math.random() * 9) * 4);
  }, [page, syncViewportFit]);

  useLayoutEffect(() => {
    syncViewportFit();
  }, [fullscreen, syncViewportFit]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return undefined;
    const onResize = () => syncViewportFit();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(onResize) : null;
    observer?.observe(viewport);
    window.addEventListener('resize', onResize);
    syncViewportFit();
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [pdf, loadError, syncViewportFit]);

  const turn = useCallback((direction, keepBanner = false) => {
    setPage((current) => Math.max(1, Math.min(pageCount, current + direction)));
    if (!keepBanner) setBanner(false);
  }, [pageCount]);

  useEffect(() => {
    function onKeyDown(event) {
      if (event.target?.matches?.('input, textarea, select')) return;
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') turn(-1, editing);
      else if (event.key === 'ArrowRight' || event.key === 'PageDown') turn(1, editing);
      else if (event.key === 'Escape' && banner) setBanner(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [turn, editing, banner]);

  function changeStrokes(next) {
    dirtyPagesRef.current.add(page);
    setAnnotations((current) => ({ ...current, [page]: next }));
    setHistory((current) => ({ ...current, [page]: [...(current[page] || []), strokes].slice(-50) }));
    setDirty(true);
    setSavedMessage('');
  }

  function undo() {
    const past = history[page] || [];
    if (!past.length) return;
    const previous = past[past.length - 1];
    dirtyPagesRef.current.add(page);
    setAnnotations((current) => ({ ...current, [page]: previous }));
    setHistory((current) => ({ ...current, [page]: past.slice(0, -1) }));
    setDirty(true);
    setSavedMessage('');
  }

  async function saveAll() {
    const pagesToSave = [...dirtyPagesRef.current];
    if (!pagesToSave.length) {
      setDirty(false);
      return;
    }
    const snapshot = Object.fromEntries(pagesToSave.map((p) => [p, annotationsRef.current[p] || []]));
    setSaving(true);
    setSavedMessage('');
    try {
      await Promise.all(pagesToSave.map(async (pageNumber) => {
        await api.saveAnnotations(score.id, pageNumber, snapshot[pageNumber]);
        if ((annotationsRef.current[pageNumber] || []) === snapshot[pageNumber]) {
          dirtyPagesRef.current.delete(pageNumber);
        }
      }));
      setDirty(dirtyPagesRef.current.size > 0);
      setSavedMessage('Annotations saved.');
    } catch (error) {
      if (error?.status === 401) onUnauthorized?.();
      else setSavedMessage(error.message);
    } finally {
      setSaving(false);
    }
  }

  function leave() {
    if (dirty && !window.confirm('Discard unsaved annotations?')) return;
    onBack();
  }

  function toggleFullscreen() {
    try {
      if (getFullscreenElement()) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        Promise.resolve(exit?.call(document)).catch(() => {});
      } else {
        const el = readerRef.current;
        const request = el?.requestFullscreen || el?.webkitRequestFullscreen;
        Promise.resolve(request?.call(el)).catch(() => {});
      }
    } catch {
      // Ignore unsupported fullscreen errors.
    }
  }

  function clampToViewport(pan, scale) {
    const metrics = viewportMetricsRef.current;
    const size = pageSizeRef.current;
    if (!metrics || !size?.width || !size?.height) return pan;
    return clampPan({
      pan,
      pageWidth: size.width,
      pageHeight: size.height,
      ...metrics,
      scale,
    });
  }

  function rebaseGesture(moved) {
    const points = [...pointers.current.values()];
    if (!points.length) {
      gesture.current = {};
      return;
    }
    const { pan: startPan, scale: startScale } = transformRef.current;
    if (points.length === 1) {
      gesture.current = {
        startX: points[0].x,
        startY: points[0].y,
        startPan,
        startScale,
        moved,
        initialDistance: 0,
      };
      return;
    }
    const [first, second] = points;
    gesture.current = {
      startPan,
      startScale,
      startMid: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
      startRect: pageRef.current?.getBoundingClientRect(),
      initialDistance: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)),
      moved: true,
    };
  }

  function pointerDown(event) {
    if (loadError || !pdf || !pageSizeRef.current) return;
    if (event.target?.closest?.('button, a, input, label')) return;
    if (editing && event.pointerType === 'pen') return;
    if (event.button !== 0) return;

    viewportRef.current?.setPointerCapture?.(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    rebaseGesture(pointers.current.size > 1);
  }

  function pointerMove(event) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = [...pointers.current.values()];

    if (points.length >= 2 && gesture.current.initialDistance > 0) {
      if (!gesture.current.startRect) return;
      const [first, second] = points;
      const distance = Math.hypot(first.x - second.x, first.y - second.y);
      const mid = { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
      const next = getPinchTransform({
        startPan: gesture.current.startPan,
        startScale: gesture.current.startScale,
        startMid: gesture.current.startMid,
        startRect: gesture.current.startRect,
        mid,
        distance,
        initialDistance: gesture.current.initialDistance,
        minScale: minScaleRef.current,
      });
      const clampedPan = clampToViewport(next.pan, next.scale);
      isFittedRef.current = next.scale <= minScaleRef.current * 1.005;
      applyTransform(clampedPan, next.scale, false);
      gesture.current.moved = true;
    } else if (points.length === 1) {
      const dx = event.clientX - gesture.current.startX;
      const dy = event.clientY - gesture.current.startY;
      if (gesture.current.moved || Math.hypot(dx, dy) > 8) {
        gesture.current.moved = true;
        const clampedPan = clampToViewport(
          { x: gesture.current.startPan.x + dx, y: gesture.current.startPan.y + dy },
          gesture.current.startScale,
        );
        applyTransform(clampedPan, gesture.current.startScale, false);
      }
    }
  }

  function pointerUp(event) {
    if (!pointers.current.has(event.pointerId)) return;
    const wasSingle = pointers.current.size === 1;
    const tap = wasSingle && !gesture.current.moved;
    const wasMulti = pointers.current.size >= 2;
    pointers.current.delete(event.pointerId);
    rebaseGesture(true);
    if (wasMulti || !pointers.current.size) setDisplayScale(transformRef.current.scale);

    if (tap) {
      if (banner) {
        setBanner(false);
        return;
      }
      const rect = viewportRef.current.getBoundingClientRect();
      if (event.clientY < rect.top + rect.height / 6) {
        setBanner(true);
      } else if (!editing) {
        turn(event.clientX < rect.left + rect.width / 2 ? -1 : 1);
      }
    }
  }

  function pointerCancel(event) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.delete(event.pointerId);
    rebaseGesture(true);
    if (pointers.current.size < 2) setDisplayScale(transformRef.current.scale);
  }

  const markerLeft = pageCount <= 1 ? 0 : ((page - 1) / (pageCount - 1)) * 100;

  return (
    <div className={`reader-page${fullscreen ? ' is-fullscreen' : ''}`} ref={readerRef}>
      {!banner && !loadError && (
        <button className="reader-menu-trigger" onClick={() => setBanner(true)} aria-label="Open score menu">
          Open menu
        </button>
      )}
      {banner && <div className="reader-banner">
        <div className="reader-banner-main">
          <button className="banner-button" onClick={leave}><Icon name="back" size={18} />Library</button>
          <div className="reader-banner-title"><b>{score.title}</b><span>{score.composer}{score.collection ? ` · ${score.collection}` : ''}</span></div>
          <button className="banner-button" onClick={() => setEditing((current) => !current)}><Icon name={editing ? 'book' : 'edit'} size={18} />{editing ? 'Read' : 'Edit'}</button>
          <button className="banner-button" onClick={toggleFullscreen}><Icon name="fullscreen" size={18} />{fullscreen ? 'Exit fullscreen' : 'Fullscreen'}</button>
          <button className="icon-button banner-logout" onClick={() => { if (!dirty || window.confirm('Discard unsaved annotations?')) onLogout(); }} aria-label="Sign out" title="Sign out"><Icon name="logout" size={18} /></button>
          <button className="icon-button banner-close" onClick={() => setBanner(false)} aria-label="Close menu" title="Close menu"><Icon name="close" size={18} /></button>
        </div>
        {editing && <div className="edit-toolbar">
          <div className="tool-group">{tools.map((item) => <button key={item.id} className={tool === item.id ? 'selected' : ''} onClick={() => setTool(item.id)}><Icon name={item.icon} size={18} />{item.label}</button>)}</div>
          {tool === 'pen' && <div className="pen-controls">
            <label className="pen-control"><span>Color</span><input type="color" value={penColor} onChange={(event) => setPenColor(event.target.value)} aria-label="Pen color" /></label>
            <label className="pen-control"><span>Thickness {penThickness}</span><input type="range" min="1" max="10" step="1" value={penThickness} onChange={(event) => setPenThickness(Number(event.target.value))} aria-label="Pen thickness" /></label>
          </div>}
          <div className="edit-actions">
            <button onClick={() => turn(-1, true)} disabled={page <= 1} aria-label="Previous page">Prev</button>
            <span className="edit-page-indicator">{page} / {pageCount}</span>
            <button onClick={() => turn(1, true)} disabled={page >= pageCount} aria-label="Next page">Next</button>
            <button onClick={undo} disabled={!history[page]?.length}><Icon name="undo" size={18} />Undo</button>
            <button className="save-button" onClick={saveAll} disabled={saving || !dirty}><Icon name="save" size={18} />{saving ? 'Saving…' : 'Save'}</button>
          </div>
        </div>}
      </div>}
      <div className="reader-viewport" ref={viewportRef} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerCancel}>
        {loadError ? (
          <div className="reader-error"><h2>Unable to open this score</h2><p>{loadError}</p><button className="secondary-button" onClick={onBack}>Back to library</button></div>
        ) : (
          <>
            {pdf && (
              <div ref={pageRef} className={`reader-page-transform${pageSize ? '' : ' is-hidden'}`}>
                <ScorePage
                  pdf={pdf}
                  pageNumber={page}
                  displayScale={displayScale}
                  strokes={strokes}
                  editing={editing}
                  tool={tool}
                  penColor={penColor}
                  penThickness={penThickness}
                  onStrokesChange={changeStrokes}
                  onPageSize={handlePageSize}
                />
              </div>
            )}
            {(!pdf || !pageSize) && <div className="reader-loading">Rendering your score…</div>}
          </>
        )}
      </div>
      {!fullscreen && <div className="reader-ribbon"><span>Page {page} of {pageCount}</span><div className="reader-staff"><TrebleClef width={34} height={34} className="reader-clef" fill="currentColor" /><div className="staff-lines reader-staff-lines">{Array.from({ length: 5 }, (_, index) => <i key={index} />)}<span className="staff-marker" style={{ left: `${markerLeft}%`, top: `${markerTop}px` }} /></div></div><span>{editing ? 'Edit mode · stylus only' : 'Tap left or right to turn'}</span></div>}
      {savedMessage && <div className="reader-saved" role="status">{savedMessage}</div>}
    </div>
  );
}
