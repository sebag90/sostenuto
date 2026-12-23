import React, { useState } from 'react';
import { api } from '../api.js';
import Icon from './Icons.jsx';

export default function Login({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const result = await api.login(username, password);
      document.activeElement?.blur?.();
      window.scrollTo(0, 0);
      onLogin(result.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-panel">
        <div className="brand login-brand"><span className="brand-dot" />Sostenuto</div>
        <h1>Welcome back to the piano.</h1>
        <p className="login-copy">Sign in with your htpasswd account to open your scores and annotations.</p>
        <form onSubmit={submit} className="login-form">
          <label>Username<input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required /></label>
          <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="primary-button" disabled={loading}>{loading ? 'Signing in…' : 'Sign in'}</button>
        </form>
        <div className="login-foot"><Icon name="user" size={17} /><span>No registration. Access is managed by your htpasswd file.</span></div>
      </section>
    </main>
  );
}
