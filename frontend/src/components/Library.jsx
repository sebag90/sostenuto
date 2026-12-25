import React, { useMemo, useState } from 'react';
import Icon from './Icons.jsx';
import BassClef from './BassClef.jsx';
import { getRecentScores } from '../readingState.js';

function ScoreRow({ score, onRead, onEdit, onDelete }) {
  return (
    <article className="score-row">
      <button className="score-title-button" onClick={() => onRead(score)}>
        <span className="score-title">{score.title}</span>
        <span className="score-meta">{score.page_count} {score.page_count === 1 ? 'page' : 'pages'}</span>
      </button>
      <div className="score-actions">
        <button className="text-button" onClick={() => onRead(score)}><Icon name="book" size={17} />Read</button>
        <button className="text-button" onClick={() => onEdit(score)}><Icon name="edit" size={17} />Edit</button>
        <button className="text-button danger" onClick={() => onDelete(score)}><Icon name="trash" size={17} />Delete</button>
      </div>
    </article>
  );
}

const OPEN_GROUPS_KEY = 'sostenuto.openGroups';

function loadOpenGroups() {
  try {
    const raw = localStorage.getItem(OPEN_GROUPS_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

function CollectionGroup({ name, scores, open, onToggle, onRead, onEdit, onDelete }) {
  return (
    <details className="collection-group" open={open} onToggle={(e) => onToggle(e.currentTarget.open)}>
      <summary className="collection-heading">
        <Icon name="chevron" size={16} className="disclosure-icon" />
        <h3>{name}</h3>
      </summary>
      <div className="score-list">{scores.map((score) => <ScoreRow key={score.id} score={score} onRead={onRead} onEdit={onEdit} onDelete={onDelete} />)}</div>
    </details>
  );
}

export default function Library({ scores, user, onUpload, onEdit, onDelete, onRead, onLogout }) {
  const [query, setQuery] = useState('');
  const [openGroups, setOpenGroups] = useState(loadOpenGroups);
  const isSearching = query.trim().length > 0;

  const setGroupOpen = (key, isOpen) => {
    if (isSearching) return;
    setOpenGroups((prev) => {
      if (prev.has(key) === isOpen) return prev;
      const next = new Set(prev);
      if (isOpen) next.add(key);
      else next.delete(key);
      try {
        localStorage.setItem(OPEN_GROUPS_KEY, JSON.stringify([...next]));
      } catch {}
      return next;
    });
  };
  const groups = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = scores.filter((score) => !needle || `${score.composer} ${score.collection || ''} ${score.title}`.toLowerCase().includes(needle));
    const composers = new Map();
    filtered.forEach((score) => {
      if (!composers.has(score.composer)) composers.set(score.composer, { collections: new Map(), standalone: [] });
      const group = composers.get(score.composer);
      if (score.collection) {
        if (!group.collections.has(score.collection)) group.collections.set(score.collection, []);
        group.collections.get(score.collection).push(score);
      } else group.standalone.push(score);
    });
    return [...composers.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [scores, query]);

  const recentScores = useMemo(() => getRecentScores(scores, 3), [scores]);
  const rowProps = { onRead, onEdit, onDelete };

  return (
    <div className="library-page">
      <header className="topbar">
        <div className="brand"><span className="brand-dot" />Sostenuto</div>
        <span className="topbar-label">Score library</span>
        <div className="topbar-spacer" />
        <label className="search-box"><Icon name="search" size={18} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search scores" aria-label="Search scores" /></label>
        <button className="primary-button topbar-upload" onClick={onUpload}><Icon name="upload" size={18} />Upload PDF</button>
        <div className="user-menu"><span title={user}><Icon name="user" size={18} />{user}</span><button className="icon-button" onClick={onLogout} aria-label="Sign out" title="Sign out"><Icon name="logout" size={18} /></button></div>
      </header>
      <section className="staff-ribbon" aria-label={`Library staff ribbon: ${scores.length} ${scores.length === 1 ? 'score' : 'scores'}`}>
        <BassClef width={44} height={44} className="library-clef" fill="currentColor" />
        <div className="staff-lines">{Array.from({ length: 5 }, (_, index) => <i key={index} />)}<span className="staff-marker" style={{ left: scores.length ? '8%' : '0%' }} /></div>
      </section>
      {scores.length === 0 ? (
        <main className="empty-library">
          <section className="empty-copy">
            <h1>Your library starts here.</h1>
            <p>Upload a score and Sostenuto will keep it organized by composer, collection, and piece.</p>
            <ol className="workflow-steps">
              <li><b>Upload</b><span>Add a PDF on your desktop.</span></li>
              <li><b>Organize</b><span>Composer, collection, piece.</span></li>
              <li><b>Play</b><span>Read and annotate at the piano.</span></li>
            </ol>
          </section>
          <section className="upload-sheet">
            <div className="upload-sheet-plus"><Icon name="plus" size={34} /></div>
            <h2>Add your first score</h2>
            <p>Your original PDF stays untouched. Annotations are saved privately as overlays.</p>
            <button className="primary-button" onClick={onUpload}>Choose a PDF</button>
            <small>Private to your account</small>
            <div className="sheet-lines">{Array.from({ length: 5 }, (_, index) => <i key={index} />)}</div>
          </section>
        </main>
      ) : (
        <main className="library-main">
          <div className="library-heading"><h1>Your library</h1><p>{query ? 'Scores matching your search.' : 'Composer, collection, piece — ready when you are.'}</p></div>
          {!isSearching && recentScores.length > 0 && (
            <section className="recent-strip" aria-label="Continue reading">
              <h2 className="recent-heading">Continue reading</h2>
              <div className="recent-list">
                {recentScores.map(({ score, page }) => (
                  <button key={score.id} type="button" className="recent-item" onClick={() => onRead(score)}>
                    <span className="recent-title">{score.title}</span>
                    <span className="recent-meta">
                      {score.composer}
                      {score.page_count > 1 ? ` · p. ${page} / ${score.page_count}` : ''}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
          {groups.length === 0 ? <div className="no-results"><h2>No scores match “{query}”</h2><button className="secondary-button" onClick={() => setQuery('')}>Clear search</button></div> : groups.map(([composer, group]) => {
            const count = group.standalone.length + [...group.collections.values()].reduce((total, items) => total + items.length, 0);
            const composerKey = `composer:${composer}`;
            return <details
              className="composer-group"
              key={`${composer}-${query}`}
              open={isSearching || openGroups.has(composerKey)}
              onToggle={(e) => setGroupOpen(composerKey, e.currentTarget.open)}
            >
              <summary className="composer-heading">
                <Icon name="chevron" size={18} className="disclosure-icon" />
                <h2>{composer}</h2>
                <span>{count} {count === 1 ? 'score' : 'scores'}</span>
              </summary>
              {[...group.collections.entries()].map(([collection, items]) => {
                const collectionKey = `collection:${composer}\0${collection}`;
                return <CollectionGroup
                  key={collection}
                  name={collection}
                  scores={items}
                  open={isSearching || openGroups.has(collectionKey)}
                  onToggle={(isOpen) => setGroupOpen(collectionKey, isOpen)}
                  {...rowProps}
                />;
              })}
              {group.standalone.length > 0 && (
                <CollectionGroup
                  name="Standalone scores"
                  scores={group.standalone}
                  open={isSearching || openGroups.has(`collection:${composer}\0`)}
                  onToggle={(isOpen) => setGroupOpen(`collection:${composer}\0`, isOpen)}
                  {...rowProps}
                />
              )}
            </details>;
          })}
        </main>
      )}
    </div>
  );
}
