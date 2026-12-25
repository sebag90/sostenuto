import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import Icon from './Icons.jsx';
import TrebleClef from './TrebleClef.jsx';
import ScorePage, { loadPdf } from './ScorePage.jsx';
import {
  clampPan,
  DEFAULT_PAGE_SPLIT,
  getCenteredPan,
  getFitScale,
  getHalfPageSlice,
  getMaxHalfFraction,
  getPinchTransform,
  MIN_SCALE,
  resolveReaderTap,
  stepReaderPage,
} from '../readerGestures.js';
import { getSavedPosition, saveReadingPosition } from '../readingState.js';

const AUTO_SAVE_MS = 800;
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 32;
const HALF_PAGE_KEY = 'sostenuto.halfPage';
const WARM_PAPER_KEY = 'sostenuto.warmPaper';

function readBoolPref(key) {
  try { return window.localStorage.getItem(key) === '1'; } catch { return false; }
}

function formatClipPath(slice) {
  if (!slice) return '';
  return `inset(${slice.top * 100}% 0 ${(1 - slice.bottom) * 100}% 0)`;
}

const PEN_COLORS = [
  { value: '#1E2421', label: 'Ink black' },
  { value: '#B5382E', label: 'Crimson red' },
  { value: '#2A5C8A', label: 'Slate blue' },
  { value: '#5E6761', label: 'Pencil graphite' },
];

const PEN_SIZES = [
  { value: 2, label: 'Fine pen', dot: 5 },
  { value: 3, label: 'Medium pen', dot: 9 },
  { value: 6, label: 'Bold pen', dot: 13 },
];

function getFullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null;
}

function formatTransform(pan, scale) {
  return `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale})`;
}

export default function Reader({ score, onBack, onUnauthorized }) {
  const readerRef = useRef(null);
  const viewportRef = useRef(null);
  const pageRef = useRef(null);
  const pointers = useRef(new Map());
  const gesture = useRef({});
  const lastTapRef = useRef({ time: 0, x: 0, y: 0 });
  const transformRef = useRef({ pan: { x: 0, y: 0 }, scale: 1, clipPath: '' });
  const pageSizeRef = useRef(null);
  const pageSplitRef = useRef(DEFAULT_PAGE_SPLIT);
  const viewportMetricsRef = useRef(null);
  const minScaleRef = useRef(MIN_SCALE);
  const isFittedRef = useRef(true);
  const halfRef = useRef(0);
  const halfPagePrefRef = useRef(false);
  const activeHalfPageRef = useRef(false);
  const activeSliceRef = useRef(null);
  const wasNativeFullscreenRef = useRef(false);
  const dirtyPagesRef = useRef(new Set());
  const annotationsRef = useRef({});
  const saveTimerRef = useRef(0);
  const savedFadeTimerRef = useRef(0);
  const savePromiseRef = useRef(null);
  const mountedRef = useRef(true);

  const [pdf, setPdf] = useState(null);
  const [pageSize, setPageSize] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [position, setPosition] = useState(() => getSavedPosition(score.id, score.page_count || 1));
  const [halfPagePref, setHalfPagePref] = useState(() => readBoolPref(HALF_PAGE_KEY));
  const [warmPaper, setWarmPaper] = useState(() => readBoolPref(WARM_PAPER_KEY));
  const [isLandscape, setIsLandscape] = useState(false);
  const [pageCount, setPageCount] = useState(score.page_count || 1);
  const [markerTop, setMarkerTop] = useState(4);
  const [hudOpen, setHudOpen] = useState(true);
  const [editing, setEditing] = useState(false);
  const [dockPosition, setDockPosition] = useState('bottom');
  const [penMenuOpen, setPenMenuOpen] = useState(false);
  const [tool, setTool] = useState('pen');
  const [penColor, setPenColor] = useState(PEN_COLORS[0].value);
  const [penThickness, setPenThickness] = useState(PEN_SIZES[1].value);
  const [annotations, setAnnotations] = useState({});
  const [history, setHistory] = useState({});
  const [saveState, setSaveState] = useState('idle');
  const [saveError, setSaveError] = useState('');
  const [displayScale, setDisplayScale] = useState(1);
  const [isZoomed, setIsZoomed] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  const { page, half } = position;
  const strokes = annotations[page] || [];
  const isPortraitPage = Boolean(pageSize && pageSize.height > pageSize.width);
  const isHalfPageActive = halfPagePref && isLandscape && isPortraitPage;
  annotationsRef.current = annotations;
  halfRef.current = half;
  halfPagePrefRef.current = halfPagePref;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      window.clearTimeout(saveTimerRef.current);
      window.clearTimeout(savedFadeTimerRef.current);
    };
  }, []);

  // ponytail: native Screen Wake Lock keeps tablet awake during piano reading; silent no-op if unsupported.
  useEffect(() => {
    if (!navigator.wakeLock?.request) return undefined;
    let active = true;
    let sentinel = null;

    async function requestLock() {
      if (!active || document.visibilityState !== 'visible') return;
      try {
        sentinel = await navigator.wakeLock.request('screen');
      } catch {
        // Ignore battery-saver or permission rejections.
      }
    }

    requestLock();
    document.addEventListener('visibilitychange', requestLock);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', requestLock);
      sentinel?.release?.().catch(() => {});
    };
  }, []);

  // ponytail: mutate transform on the DOM node during 240Hz gestures; commit React scale only when settled.
  const applyTransform = useCallback((pan, scale, commit = false, clipPath = transformRef.current.clipPath) => {
    transformRef.current = { pan, scale, clipPath };
    if (pageRef.current) {
      pageRef.current.style.transform = formatTransform(pan, scale);
      pageRef.current.style.clipPath = clipPath;
    }
    if (commit) {
      setDisplayScale(scale);
      setIsZoomed(!isFittedRef.current);
    }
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

    const nextLandscape = viewportWidth > viewportHeight;
    setIsLandscape(nextLandscape);

    const prevMetrics = viewportMetricsRef.current;
    viewportMetricsRef.current = { viewportWidth, viewportHeight, paddingLeft, paddingTop };
    if (!size?.width || !size?.height) return;

    const activeHalfPage = halfPagePrefRef.current && nextLandscape && size.height > size.width;
    if (activeHalfPage !== activeHalfPageRef.current) {
      activeHalfPageRef.current = activeHalfPage;
      isFittedRef.current = true;
    }

    const split = pageSplitRef.current || DEFAULT_PAGE_SPLIT;
    const slice = activeHalfPage ? getHalfPageSlice(split, halfRef.current) : null;
    activeSliceRef.current = slice;
    const clipPath = formatClipPath(slice);

    const fitScale = getFitScale({
      pageWidth: size.width,
      pageHeight: size.height,
      viewportWidth,
      viewportHeight,
      sliceFraction: activeHalfPage ? getMaxHalfFraction(split) : 1,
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
        slice,
      });
      applyTransform(centered, fitScale, true, clipPath);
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
      slice,
    });
    applyTransform(clamped, nextScale, true, clipPath);
  }, [applyTransform]);

  const handlePageSize = useCallback((nextSize) => {
    const prev = pageSizeRef.current;
    const prevSplit = pageSplitRef.current;
    const nextSplit = nextSize.split || DEFAULT_PAGE_SPLIT;
    const sizeChanged = !prev || prev.width !== nextSize.width || prev.height !== nextSize.height;
    const splitChanged = (
      prevSplit.topEnd !== nextSplit.topEnd
      || prevSplit.bottomStart !== nextSplit.bottomStart
    );
    pageSizeRef.current = { width: nextSize.width, height: nextSize.height };
    pageSplitRef.current = nextSplit;
    if (sizeChanged) setPageSize({ width: nextSize.width, height: nextSize.height });
    if (sizeChanged || splitChanged) syncViewportFit();
  }, [syncViewportFit]);

  useEffect(() => {
    let active = true;
    window.clearTimeout(saveTimerRef.current);
    window.clearTimeout(savedFadeTimerRef.current);
    setPdf(null);
    setPageSize(null);
    pageSizeRef.current = null;
    pageSplitRef.current = DEFAULT_PAGE_SPLIT;
    activeHalfPageRef.current = false;
    activeSliceRef.current = null;
    isFittedRef.current = true;
    dirtyPagesRef.current = new Set();
    setSaveState('idle');
    setSaveError('');
    setHistory({});
    setLoadError('');
    setPosition(getSavedPosition(score.id, score.page_count || 1));
    setHudOpen(true);
    setEditing(false);
    setPenMenuOpen(false);
    setIsZoomed(false);

    const task = loadPdf(score.id);
    task.promise.then((loaded) => {
      if (!active) return;
      setPdf(loaded);
      setPageCount(loaded.numPages);
      setPosition((current) => (
        current.page > loaded.numPages ? { page: loaded.numPages, half: 0 } : current
      ));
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
      const active = Boolean(getFullscreenElement());
      if (active) {
        wasNativeFullscreenRef.current = true;
        setFullscreen(true);
      } else if (wasNativeFullscreenRef.current) {
        wasNativeFullscreenRef.current = false;
        setFullscreen(false);
      }
    }
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
    };
  }, []);

  const hasUnsavedWork = dirtyPagesRef.current.size > 0 || saveState === 'saving' || saveState === 'error';

  useEffect(() => {
    if (!hasUnsavedWork) return undefined;
    function onBeforeUnload(event) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedWork]);

  useEffect(() => {
    saveReadingPosition(score.id, { page, half });
  }, [score.id, page, half]);

  useLayoutEffect(() => {
    if (pageRef.current) {
      const { pan, scale, clipPath } = transformRef.current;
      pageRef.current.style.transform = formatTransform(pan, scale);
      pageRef.current.style.clipPath = clipPath;
    }
  }, [pdf]);

  useLayoutEffect(() => {
    syncViewportFit({ reset: true });
    setMarkerTop(4 + Math.floor(Math.random() * 9) * 4);
  }, [page, half, halfPagePref, syncViewportFit]);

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

  // ponytail: single serialized flush loop prevents out-of-order PUTs on the same page.
  const flushSave = useCallback(async () => {
    window.clearTimeout(saveTimerRef.current);
    if (savePromiseRef.current) return savePromiseRef.current;
    if (!dirtyPagesRef.current.size) return true;

    const scoreId = score.id;
    const run = (async () => {
      if (mountedRef.current) {
        window.clearTimeout(savedFadeTimerRef.current);
        setSaveState('saving');
        setSaveError('');
      }
      try {
        while (dirtyPagesRef.current.size > 0) {
          const pagesToSave = [...dirtyPagesRef.current];
          const snapshot = Object.fromEntries(
            pagesToSave.map((p) => [p, annotationsRef.current[p] || []]),
          );
          await Promise.all(pagesToSave.map(async (pageNumber) => {
            await api.saveAnnotations(scoreId, pageNumber, snapshot[pageNumber]);
            if ((annotationsRef.current[pageNumber] || []) === snapshot[pageNumber]) {
              dirtyPagesRef.current.delete(pageNumber);
            }
          }));
        }
        if (mountedRef.current) {
          setSaveState('saved');
          savedFadeTimerRef.current = window.setTimeout(() => {
            if (mountedRef.current) setSaveState('idle');
          }, 1800);
        }
        return true;
      } catch (error) {
        if (mountedRef.current) {
          if (error?.status === 401) {
            onUnauthorized?.();
          } else {
            setSaveState('error');
            setSaveError(error?.message || 'Could not save annotations.');
          }
        }
        return false;
      } finally {
        savePromiseRef.current = null;
      }
    })();

    savePromiseRef.current = run;
    return run;
  }, [score.id, onUnauthorized]);

  const scheduleSave = useCallback(() => {
    window.clearTimeout(saveTimerRef.current);
    window.clearTimeout(savedFadeTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      flushSave();
    }, AUTO_SAVE_MS);
  }, [flushSave]);

  const turn = useCallback((direction, keepHud = false) => {
    setPosition((current) => stepReaderPage({
      page: current.page,
      half: current.half,
      pageCount,
      direction,
      halfPage: activeHalfPageRef.current,
      preferHalf: halfPagePrefRef.current && Boolean(
        viewportMetricsRef.current
        && viewportMetricsRef.current.viewportWidth > viewportMetricsRef.current.viewportHeight,
      ),
    }));
    setPenMenuOpen(false);
    if (!keepHud) setHudOpen(false);
  }, [pageCount]);

  const jumpToPage = useCallback((target) => {
    const nextPage = Math.max(1, Math.min(pageCount, Math.round(target)));
    setPosition((current) => (
      current.page === nextPage && current.half === 0
        ? current
        : { page: nextPage, half: 0 }
    ));
    setPenMenuOpen(false);
  }, [pageCount]);

  const toggleHalfPage = useCallback(() => {
    setHalfPagePref((current) => {
      const next = !current;
      try { window.localStorage.setItem(HALF_PAGE_KEY, next ? '1' : '0'); } catch {}
      return next;
    });
    setPosition((current) => (current.half === 0 ? current : { ...current, half: 0 }));
  }, []);

  const toggleWarmPaper = useCallback(() => {
    setWarmPaper((current) => {
      const next = !current;
      try { window.localStorage.setItem(WARM_PAPER_KEY, next ? '1' : '0'); } catch {}
      return next;
    });
  }, []);

  const finishAnnotating = useCallback(() => {
    setEditing(false);
    setPenMenuOpen(false);
    if (dirtyPagesRef.current.size > 0) flushSave();
  }, [flushSave]);

  const enterFullscreen = useCallback(async () => {
    setHudOpen(false);
    setPenMenuOpen(false);
    const el = readerRef.current;
    const request = el?.requestFullscreen || el?.webkitRequestFullscreen;
    if (request) {
      try {
        await request.call(el);
        wasNativeFullscreenRef.current = true;
        setFullscreen(true);
        return;
      } catch {
        // Fall through to CSS full-picture black mode when Fullscreen API is unavailable.
      }
    }
    setFullscreen(true);
  }, []);

  const exitFullscreen = useCallback(async () => {
    setHudOpen(false);
    setPenMenuOpen(false);
    if (getFullscreenElement()) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      try {
        await exit?.call(document);
      } catch {
        // Ignore browser exit errors and clear local state below.
      }
    }
    wasNativeFullscreenRef.current = false;
    setFullscreen(false);
  }, []);

  useEffect(() => {
    function onKeyDown(event) {
      if (event.target?.matches?.('input, textarea, select')) return;
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') turn(-1, editing);
      else if (event.key === 'ArrowRight' || event.key === 'PageDown') turn(1, editing);
      else if (event.key === 'Escape') {
        if (penMenuOpen) setPenMenuOpen(false);
        else if (editing) finishAnnotating();
        else if (hudOpen) setHudOpen(false);
        else if (fullscreen && !getFullscreenElement()) setFullscreen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [turn, editing, hudOpen, penMenuOpen, fullscreen, finishAnnotating]);

  const handlePenStart = useCallback(() => {
    setHudOpen(false);
    setPenMenuOpen(false);
    setEditing(true);
  }, []);

  function changeStrokes(next) {
    dirtyPagesRef.current.add(page);
    setAnnotations((current) => ({ ...current, [page]: next }));
    setHistory((current) => ({ ...current, [page]: [...(current[page] || []), strokes].slice(-50) }));
    if (saveState === 'error' || saveState === 'saved') setSaveState('idle');
    setSaveError('');
    scheduleSave();
  }

  function undo() {
    const past = history[page] || [];
    if (!past.length) return;
    const previous = past[past.length - 1];
    dirtyPagesRef.current.add(page);
    setAnnotations((current) => ({ ...current, [page]: previous }));
    setHistory((current) => ({ ...current, [page]: past.slice(0, -1) }));
    if (saveState === 'error' || saveState === 'saved') setSaveState('idle');
    setSaveError('');
    scheduleSave();
  }

  async function leave() {
    if (dirtyPagesRef.current.size > 0 || savePromiseRef.current) {
      const ok = await flushSave();
      if (!ok && !window.confirm('Some annotations could not be saved. Leave and discard unsaved changes?')) {
        return;
      }
    }
    if (fullscreen || getFullscreenElement()) await exitFullscreen();
    onBack();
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
      slice: activeSliceRef.current,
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
    if (event.target?.closest?.('button, a, input, label, .reader-banner, .annotate-dock, .reader-save-error')) return;
    if (event.pointerType === 'pen') return;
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
    if (wasMulti || !pointers.current.size) {
      setDisplayScale(transformRef.current.scale);
      setIsZoomed(!isFittedRef.current);
    }

    if (!tap) return;

    if (editing) {
      if (penMenuOpen) setPenMenuOpen(false);
      return;
    }

    const now = performance.now();
    const prev = lastTapRef.current;
    const isDoubleTap = (
      now - prev.time < DOUBLE_TAP_MS
      && Math.hypot(event.clientX - prev.x, event.clientY - prev.y) < DOUBLE_TAP_PX
    );

    const rect = viewportRef.current.getBoundingClientRect();
    const action = resolveReaderTap({
      x: event.clientX,
      y: event.clientY,
      rect,
      hudOpen,
      editing,
      isFitted: isFittedRef.current,
      isDoubleTap,
    });

    if (action === 'reset-zoom') {
      lastTapRef.current = { time: 0, x: 0, y: 0 };
      syncViewportFit({ reset: true });
      return;
    }

    lastTapRef.current = { time: now, x: event.clientX, y: event.clientY };

    if (action === 'close-hud') setHudOpen(false);
    else if (action === 'open-hud') setHudOpen(true);
    else if (action === 'prev-page') turn(-1);
    else if (action === 'next-page') turn(1);
  }

  function pointerCancel(event) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.delete(event.pointerId);
    rebaseGesture(true);
    if (pointers.current.size < 2) {
      setDisplayScale(transformRef.current.scale);
      setIsZoomed(!isFittedRef.current);
    }
  }

  function selectPenTool() {
    if (tool === 'pen') setPenMenuOpen((open) => !open);
    else {
      setTool('pen');
      setPenMenuOpen(false);
    }
  }

  const totalSteps = isHalfPageActive ? pageCount * 2 : pageCount;
  const currentStep = isHalfPageActive ? (page - 1) * 2 + half : page - 1;
  const markerLeft = totalSteps <= 1 ? 0 : (currentStep / (totalSteps - 1)) * 100;
  const pageLabel = isHalfPageActive ? `${page}${half === 0 ? 'a' : 'b'}` : String(page);
  const canTurnPrev = page > 1 || (isHalfPageActive && half > 0);
  const canTurnNext = page < pageCount || (isHalfPageActive && half === 0);
  const activePenColor = PEN_COLORS.find((item) => item.value === penColor)?.label || 'Pen';

  return (
    <div className={`reader-page${fullscreen ? ' is-fullscreen' : ''}${warmPaper ? ' is-warm-paper' : ''}`} ref={readerRef}>
      {!hudOpen && !editing && !loadError && (
        <button
          type="button"
          className="reader-hud-handle"
          onClick={() => setHudOpen(true)}
          aria-label="Show score controls"
        >
          <span className="reader-hud-handle-bar" aria-hidden="true" />
        </button>
      )}

      {hudOpen && !editing && (
        <header className="reader-banner" role="toolbar" aria-label="Score controls">
          <div className="reader-banner-main">
            <button type="button" className="banner-button banner-compact" onClick={leave} aria-label="Back to library">
              <Icon name="back" size={18} />
              <span>Library</span>
            </button>
            <div className="reader-banner-title">
              <b>{score.title}</b>
              <span>
                {score.composer}
                {score.collection ? ` · ${score.collection}` : ''}
                {` · ${pageLabel} / ${pageCount}`}
              </span>
            </div>
            {isZoomed && (
              <button
                type="button"
                className="banner-button"
                onClick={() => {
                  syncViewportFit({ reset: true });
                  setHudOpen(false);
                }}
              >
                Reset zoom
              </button>
            )}
            {isLandscape && (!pageSize || isPortraitPage) && (
              <button
                type="button"
                className={`banner-button banner-compact${halfPagePref ? ' is-active' : ''}`}
                onClick={toggleHalfPage}
                aria-pressed={halfPagePref}
                aria-label={halfPagePref ? 'Switch to full page view' : 'Switch to half page view'}
              >
                <Icon name="splitPage" size={18} />
                <span>Half page</span>
              </button>
            )}
            <button
              type="button"
              className={`banner-button banner-compact${warmPaper ? ' is-active' : ''}`}
              onClick={toggleWarmPaper}
              aria-pressed={warmPaper}
              aria-label={warmPaper ? 'Turn off warm paper tint' : 'Turn on warm paper tint'}
            >
              <Icon name="warmPaper" size={18} />
              <span>Warm</span>
            </button>
            <button
              type="button"
              className="banner-button banner-compact"
              onClick={() => {
                setHudOpen(false);
                setEditing(true);
              }}
              aria-label="Annotate score"
            >
              <Icon name="pen" size={18} />
              <span>Annotate</span>
            </button>
            <button
              type="button"
              className="banner-button banner-fullscreen"
              onClick={fullscreen ? exitFullscreen : enterFullscreen}
              aria-label={fullscreen ? 'Exit full screen' : 'Full screen'}
            >
              <Icon name={fullscreen ? 'exitFullscreen' : 'fullscreen'} size={18} />
              <span>{fullscreen ? 'Exit' : 'Full screen'}</span>
            </button>
          </div>
          {pageCount > 1 && (
            <div className="reader-scrubber">
              <span>1</span>
              <input
                type="range"
                min={1}
                max={pageCount}
                value={page}
                onChange={(event) => jumpToPage(Number(event.target.value))}
                aria-label="Jump to page"
              />
              <span>{pageCount}</span>
            </div>
          )}
        </header>
      )}

      {editing && !loadError && (
        <div className={`annotate-dock is-${dockPosition}`}>
          {tool === 'pen' && penMenuOpen && (
            <div className="pen-popover" role="group" aria-label="Pen options">
              <div className="pen-swatches">
                {PEN_COLORS.map((swatch) => (
                  <button
                    key={swatch.value}
                    type="button"
                    className={`swatch-button${penColor === swatch.value ? ' selected' : ''}`}
                    onClick={() => setPenColor(swatch.value)}
                    aria-label={swatch.label}
                    aria-pressed={penColor === swatch.value}
                    title={swatch.label}
                  >
                    <span className="swatch-fill" style={{ background: swatch.value }} />
                  </button>
                ))}
              </div>
              <span className="pill-divider" aria-hidden="true" />
              <div className="pen-sizes">
                {PEN_SIZES.map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    className={`size-button${penThickness === preset.value ? ' selected' : ''}`}
                    onClick={() => setPenThickness(preset.value)}
                    aria-label={preset.label}
                    aria-pressed={penThickness === preset.value}
                    title={preset.label}
                  >
                    <span
                      className="size-dot"
                      style={{ width: preset.dot, height: preset.dot }}
                    />
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="annotate-pill" role="toolbar" aria-label="Annotation tools">
            <button
              type="button"
              className={`pill-button${tool === 'pen' ? ' selected' : ''}`}
              onClick={selectPenTool}
              aria-label={`Pen (${activePenColor}). Tap again for color and size`}
              aria-pressed={tool === 'pen'}
              aria-expanded={tool === 'pen' && penMenuOpen}
              title="Pen (tap again for color & size)"
            >
              <Icon name="pen" size={18} />
              <span className="pen-swatch-dot" style={{ background: penColor }} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`pill-button${tool === 'highlighter' ? ' selected' : ''}`}
              onClick={() => { setTool('highlighter'); setPenMenuOpen(false); }}
              aria-label="Highlighter"
              aria-pressed={tool === 'highlighter'}
              title="Highlighter"
            >
              <Icon name="highlighter" size={18} />
            </button>
            <button
              type="button"
              className={`pill-button${tool === 'eraser' ? ' selected' : ''}`}
              onClick={() => { setTool('eraser'); setPenMenuOpen(false); }}
              aria-label="Eraser"
              aria-pressed={tool === 'eraser'}
              title="Eraser"
            >
              <Icon name="eraser" size={18} />
            </button>

            <span className="pill-divider" aria-hidden="true" />

            <button
              type="button"
              className="pill-button pill-nav"
              onClick={() => turn(-1, true)}
              disabled={!canTurnPrev}
              aria-label="Previous page"
              title="Previous page"
            >
              <Icon name="chevronLeft" size={18} />
            </button>
            <span className="pill-page" aria-live="polite">{pageLabel} / {pageCount}</span>
            <button
              type="button"
              className="pill-button pill-nav"
              onClick={() => turn(1, true)}
              disabled={!canTurnNext}
              aria-label="Next page"
              title="Next page"
            >
              <Icon name="chevron" size={18} />
            </button>

            <span className="pill-divider" aria-hidden="true" />

            <button
              type="button"
              className="pill-button"
              onClick={undo}
              disabled={!history[page]?.length}
              aria-label="Undo"
              title="Undo"
            >
              <Icon name="undo" size={18} />
            </button>
            <button
              type="button"
              className="pill-button"
              onClick={() => {
                setPenMenuOpen(false);
                setDockPosition((pos) => (pos === 'bottom' ? 'top' : 'bottom'));
              }}
              aria-label={dockPosition === 'bottom' ? 'Move toolbar to top' : 'Move toolbar to bottom'}
              title={dockPosition === 'bottom' ? 'Move toolbar to top' : 'Move toolbar to bottom'}
            >
              <Icon name={dockPosition === 'bottom' ? 'chevronUp' : 'chevronDown'} size={18} />
            </button>

            {(saveState === 'saving' || saveState === 'saved') && (
              <span className="pill-status" role="status">
                {saveState === 'saving' ? 'Saving…' : 'Saved'}
              </span>
            )}

            <button type="button" className="pill-done" onClick={finishAnnotating}>
              <Icon name="check" size={18} />
              <span>Done</span>
            </button>
          </div>
        </div>
      )}

      {saveState === 'error' && (
        <div className="reader-save-error" role="alert">
          <span>{saveError || 'Could not save annotations.'}</span>
          <button type="button" onClick={() => flushSave()}>Retry</button>
        </div>
      )}

      <div
        className="reader-viewport"
        ref={viewportRef}
        onPointerDown={pointerDown}
        onPointerMove={pointerMove}
        onPointerUp={pointerUp}
        onPointerCancel={pointerCancel}
      >
        {loadError ? (
          <div className="reader-error">
            <h2>Unable to open this score</h2>
            <p>{loadError}</p>
            <button type="button" className="secondary-button" onClick={onBack}>Back to library</button>
          </div>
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
                  onPenStart={handlePenStart}
                  onPageSize={handlePageSize}
                />
              </div>
            )}
            {(!pdf || !pageSize) && <div className="reader-loading">Rendering your score…</div>}
          </>
        )}
      </div>

      {!fullscreen && (
        <div className="reader-ribbon">
          <span>Page {pageLabel} of {pageCount}</span>
          <div className="reader-staff">
            <TrebleClef width={34} height={34} className="reader-clef" fill="currentColor" />
            <div className="staff-lines reader-staff-lines">
              {Array.from({ length: 5 }, (_, index) => <i key={index} />)}
              <span className="staff-marker" style={{ left: `${markerLeft}%`, top: `${markerTop}px` }} />
              {pageCount > 1 && (
                <input
                  type="range"
                  className="reader-staff-range"
                  min={1}
                  max={pageCount}
                  value={page}
                  onChange={(event) => jumpToPage(Number(event.target.value))}
                  aria-label="Jump to page"
                />
              )}
            </div>
          </div>
          <span>{editing ? 'Annotating · stylus writes, fingers pan' : 'Tap top for controls · Left / right to turn'}</span>
        </div>
      )}
    </div>
  );
}
