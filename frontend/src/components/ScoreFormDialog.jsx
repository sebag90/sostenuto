import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import Icon from './Icons.jsx';
import { scoreSuggestions } from '../scoreSuggestions.js';

export default function ScoreFormDialog({ mode, score, scores, onClose, onSaved, onUnauthorized }) {
  const editing = mode === 'edit';
  const [values, setValues] = useState({
    composer: score?.composer || '',
    collection: score?.collection || '',
    title: score?.title || '',
  });
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const suggestions = scoreSuggestions(scores, values);

  useEffect(() => {
    function onKey(event) {
      if (event.key === 'Escape' && !saving) onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  function change(field, value) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    if (!editing && !file) {
      setError('Choose a PDF to upload.');
      return;
    }
    setSaving(true);
    try {
      let saved;
      if (editing) {
        saved = await api.update(score.id, values);
      } else {
        const form = new FormData();
        form.append('composer', values.composer);
        form.append('collection', values.collection);
        form.append('title', values.title);
        form.append('file', file);
        saved = await api.upload(form);
      }
      onSaved(saved, editing);
    } catch (err) {
      if (err.status === 401) onUnauthorized?.();
      else setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !saving) onClose();
    }}>
      <section className="score-dialog" role="dialog" aria-modal="true" aria-labelledby="score-dialog-title">
        <div className="dialog-head">
          <div><h2 id="score-dialog-title">{editing ? 'Edit metadata' : 'Add a score'}</h2></div>
          <button className="icon-button" onClick={onClose} disabled={saving} aria-label="Close"><Icon name="close" /></button>
        </div>
        <form onSubmit={submit} className="score-form">
          <label>Composer<input list="score-composers" value={values.composer} onChange={(e) => change('composer', e.target.value)} placeholder="Bach" required maxLength={200} /><datalist id="score-composers">{suggestions.composers.map((value) => <option key={value} value={value} />)}</datalist></label>
          <label>Collection <span className="optional">optional</span><input list="score-collections" value={values.collection} onChange={(e) => change('collection', e.target.value)} placeholder="Well-Tempered Klavier" maxLength={200} /><datalist id="score-collections">{suggestions.collections.map((value) => <option key={value} value={value} />)}</datalist></label>
          <label>Piece or score title<input list="score-titles" value={values.title} onChange={(e) => change('title', e.target.value)} placeholder={editing ? '' : 'Prelude No. 1'} maxLength={200} /><datalist id="score-titles">{suggestions.titles.map((value) => <option key={value} value={value} />)}</datalist></label>
          {!editing && <label className="file-label">PDF file<input type="file" accept="application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} required /><span>{file ? file.name : 'Choose a PDF from your computer'}</span></label>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="dialog-actions"><button type="button" className="secondary-button" onClick={onClose} disabled={saving}>Cancel</button><button className="primary-button" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Upload score'}</button></div>
        </form>
      </section>
    </div>
  );
}
