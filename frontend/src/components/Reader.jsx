import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import Icon from './Icons.jsx';
import ScorePage, { loadPdf } from './ScorePage.jsx';

const tools = [
  { id: 'pen', label: 'Pen', icon: 'pen' },
  { id: 'highlighter', label: 'Highlighter', icon: 'highlighter' },
  { id: 'eraser', label: 'Eraser', icon: 'eraser' },
];

export default function Reader({ score, onBack, onLogout }) {
  const readerRef = useRef(null);
  const viewportRef = useRef(null);
  const pointers = useRef(new Map());
  const gesture = useRef({});
  const [pdf, setPdf] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(score.page_count || 1);
  const [editing, setEditing] = useState(false);
  const [banner, setBanner] = useState(false);
  const [tool, setTool] = useState('pen');
  const [annotations, setAnnotations] = useState({});
  const [history, setHistory] = useState({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedMessage, setSavedMessage] = useState('');
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [fullscreen, setFullscreen] = useState(false);
  const strokes = annotations[page] || [];

  useEffect(() => {
    let active = true;
    let pdfDocument;
    loadPdf(score.id).then((loaded) => {
      if (!active) {
        loaded.destroy();
        return;
      }
      pdfDocument = loaded;
      setPdf(loaded);
      setPageCount(loaded.numPages);
    }).catch((error) => active && setLoadError(error.message));
    return () => {
      active = false;
      pdfDocument?.destroy();
    };
  }, [score.id]);

  useEffect(() => {
    let active = true;
    api.annotations(score.id).then((rows) => {
      if (active) setAnnotations(Object.fromEntries(rows.map((row) => [row.page, row.strokes])));
    }).catch((error) => active && setLoadError(error.message));
    return () => { active = false; };
  }, [score.id]);

  useEffect(() => {
    function onFullscreenChange() { setFullscreen(Boolean(document.fullscreenElement)); }
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    setPan({ x: 0, y: 0 });
    setScale(1);
  }, [page]);

  function turn(direction) {
    setPage((current) => Math.max(1, Math.min(pageCount, current + direction)));
    setBanner(false);
  }

  function changeStrokes(next) {
    setAnnotations((current) => ({ ...current, [page]: next }));
    setHistory((current) => ({ ...current, [page]: [...(current[page] || []), strokes].slice(-50) }));
    setDirty(true);
    setSavedMessage('');
  }

  function undo() {
    const past = history[page] || [];
    if (!past.length) return;
    const previous = past[past.length - 1];
    setAnnotations((current) => ({ ...current, [page]: previous }));
    setHistory((current) => ({ ...current, [page]: past.slice(0, -1) }));
    setDirty(true);
    setSavedMessage('');
  }

  async function saveAll() {
    setSaving(true);
    setSavedMessage('');
    try {
      await Promise.all(Object.entries(annotations).map(([pageNumber, items]) => api.saveAnnotations(score.id, Number(pageNumber), items)));
      setDirty(false);
      setSavedMessage('Annotations saved.');
    } catch (error) {
      setSavedMessage(error.message);
    } finally {
      setSaving(false);
    }
  }

  function leave() {
    if (dirty && !window.confirm('Discard unsaved annotations?')) return;
    onBack();
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else readerRef.current?.requestFullscreen?.();
  }

  function pointerDown(event) {
    if (editing && event.pointerType === 'pen') return;
    viewportRef.current?.setPointerCapture?.(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 1) {
      gesture.current = { startX: event.clientX, startY: event.clientY, startPan: pan, startScale: scale, moved: false, initialDistance: 0 };
    } else if (pointers.current.size === 2) {
      const [first, second] = [...pointers.current.values()];
      gesture.current = {
        ...gesture.current,
        startPan: pan,
        startScale: scale,
        startMid: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
        initialDistance: Math.hypot(first.x - second.x, first.y - second.y),
        moved: true,
      };
    }
  }

  function pointerMove(event) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = [...pointers.current.values()];
    if (points.length >= 2 && gesture.current.initialDistance > 0) {
      const [first, second] = points;
      const distance = Math.hypot(first.x - second.x, first.y - second.y);
      const mid = { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
      setScale(Math.max(0.5, Math.min(4, gesture.current.startScale * distance / gesture.current.initialDistance)));
      setPan({ x: gesture.current.startPan.x + mid.x - gesture.current.startMid.x, y: gesture.current.startPan.y + mid.y - gesture.current.startMid.y });
      gesture.current.moved = true;
    } else if (points.length === 1 && event.pointerType !== 'pen') {
      const dx = event.clientX - gesture.current.startX;
      const dy = event.clientY - gesture.current.startY;
      if (Math.hypot(dx, dy) > 8) {
        gesture.current.moved = true;
        setPan({ x: gesture.current.startPan.x + dx, y: gesture.current.startPan.y + dy });
      }
    }
  }

  function pointerUp(event) {
    const point = pointers.current.get(event.pointerId);
    const wasSingle = pointers.current.size === 1;
    const tap = wasSingle && point && !gesture.current.moved && !(editing && event.pointerType === 'pen');
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) gesture.current.initialDistance = 0;
    if (tap && !editing) {
      const rect = viewportRef.current.getBoundingClientRect();
      turn(event.clientX < rect.left + rect.width / 2 ? -1 : 1);
    }
    if (!pointers.current.size) gesture.current.moved = false;
  }

  function pointerCancel(event) {
    pointers.current.delete(event.pointerId);
    if (!pointers.current.size) gesture.current.moved = false;
  }

  const markerLeft = pageCount <= 1 ? 0 : ((page - 1) / (pageCount - 1)) * 100;

  return (
    <div className="reader-page" ref={readerRef}>
      <button className="reader-top-zone" onClick={() => setBanner(true)} aria-label="Open score menu" />
      {banner && <div className="reader-banner">
        <div className="reader-banner-main">
          <button className="banner-button" onClick={leave}><Icon name="back" size={18} />Library</button>
          <div className="reader-banner-title"><b>{score.title}</b><span>{score.composer}{score.collection ? ` · ${score.collection}` : ''}</span></div>
          <button className="banner-button" onClick={() => setEditing((current) => !current)}><Icon name={editing ? 'book' : 'edit'} size={18} />{editing ? 'Read' : 'Edit'}</button>
          <button className="banner-button" onClick={toggleFullscreen}><Icon name="fullscreen" size={18} />{fullscreen ? 'Exit fullscreen' : 'Fullscreen'}</button>
          <button className="icon-button banner-logout" onClick={() => { if (!dirty || window.confirm('Discard unsaved annotations?')) onLogout(); }} aria-label="Sign out"><Icon name="logout" size={18} /></button>
        </div>
        {editing && <div className="edit-toolbar">
          <div className="tool-group">{tools.map((item) => <button key={item.id} className={tool === item.id ? 'selected' : ''} onClick={() => setTool(item.id)}><Icon name={item.icon} size={18} />{item.label}</button>)}</div>
          <div className="edit-actions"><button onClick={undo} disabled={!history[page]?.length}><Icon name="undo" size={18} />Undo</button><button className="save-button" onClick={saveAll} disabled={saving || !dirty}><Icon name="save" size={18} />{saving ? 'Saving…' : 'Save'}</button></div>
        </div>}
      </div>}
      <div className="reader-viewport" ref={viewportRef} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerCancel}>
        {loadError ? <div className="reader-error"><h2>Unable to open this score</h2><p>{loadError}</p><button className="secondary-button" onClick={onBack}>Back to library</button></div> : pdf ? <div className="reader-page-transform" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})` }}><ScorePage pdf={pdf} pageNumber={page} strokes={strokes} editing={editing} tool={tool} onToolChange={setTool} onStrokesChange={changeStrokes} /></div> : <div className="reader-loading">Rendering your score…</div>}
      </div>
      {!fullscreen && <div className="reader-ribbon"><span>Page {page} of {pageCount}</span><div className="staff-lines reader-staff">{Array.from({ length: 5 }, (_, index) => <i key={index} />)}<span className="staff-marker" style={{ left: `${markerLeft}%` }} /></div><span>{editing ? 'Edit mode · stylus only' : 'Tap left or right to turn'}</span></div>}
      {savedMessage && <div className="reader-saved" role="status">{savedMessage}</div>}
    </div>
  );
}
