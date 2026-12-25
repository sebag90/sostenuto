import React, { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import Library from './components/Library.jsx';
import Login from './components/Login.jsx';
import Reader from './components/Reader.jsx';
import ScoreFormDialog from './components/ScoreFormDialog.jsx';
import Icon from './components/Icons.jsx';

export default function App() {
  const [user, setUser] = useState(undefined);
  const [scores, setScores] = useState([]);
  const [selectedScore, setSelectedScore] = useState(null);
  const [form, setForm] = useState(null);
  const [notice, setNotice] = useState('');
  const [loadError, setLoadError] = useState('');

  const handleUnauthorized = useCallback(() => {
    setUser(null);
    setScores([]);
    setSelectedScore(null);
    setForm(null);
  }, []);

  const loadScores = useCallback(async () => {
    try {
      setScores(await api.scores());
      setLoadError('');
    } catch (err) {
      if (err.status === 401) handleUnauthorized();
      else setLoadError(err.message);
    }
  }, [handleUnauthorized]);

  useEffect(() => {
    api.me().then((result) => setUser(result.user)).catch((err) => {
      setLoadError(err.message);
      setUser(null);
    });
  }, []);

  useEffect(() => {
    if (user) loadScores();
  }, [user, loadScores]);

  useEffect(() => {
    document.activeElement?.blur?.();
    window.scrollTo(0, 0);
  }, [user, selectedScore]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(''), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function logout() {
    try {
      await api.logout();
      handleUnauthorized();
    } catch (err) {
      if (err.status === 401) handleUnauthorized();
      else setLoadError(err.message);
    }
  }

  async function saved(score, editing) {
    setForm(null);
    await loadScores();
    setSelectedScore((current) => current?.id === score.id ? { ...current, ...score } : current);
    setNotice(editing ? 'Score details updated.' : 'Score added to your library.');
  }

  async function remove(score) {
    if (!window.confirm(`Delete “${score.title}”? This also removes annotations for every user.`)) return;
    try {
      await api.remove(score.id);
      setScores((current) => current.filter((item) => item.id !== score.id));
      setNotice('Score deleted.');
    } catch (err) {
      if (err.status === 401) handleUnauthorized();
      else setLoadError(err.message);
    }
  }

  const errorBanner = loadError && (
    <div className="global-error" role="alert">
      {loadError}
      <button onClick={() => setLoadError('')} aria-label="Dismiss"><Icon name="close" size={18} /></button>
    </div>
  );

  if (user === undefined) return <div className="app-loading"><div className="brand"><span className="brand-dot" />Sostenuto</div><p>Opening your library…</p></div>;
  if (!user) return <>{errorBanner}<Login onLogin={setUser} /></>;
  if (selectedScore) return <>{errorBanner}<Reader key={selectedScore.id} score={selectedScore} onBack={() => setSelectedScore(null)} onLogout={logout} onUnauthorized={handleUnauthorized} /></>;

  return (
    <>
      {errorBanner}
      <Library scores={scores} user={user} onUpload={() => setForm({ mode: 'upload' })} onEdit={(score) => setForm({ mode: 'edit', score })} onDelete={remove} onRead={setSelectedScore} onLogout={logout} />
      {form && <ScoreFormDialog mode={form.mode} score={form.score} scores={scores} onClose={() => setForm(null)} onSaved={saved} onUnauthorized={handleUnauthorized} />}
      {notice && <div className="toast" role="status">{notice}</div>}
    </>
  );
}
