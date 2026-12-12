import React, { useState } from 'react';
import { X, FileText, Loader2, CheckCircle2, ExternalLink } from 'lucide-react';

export default function CaselistModal({ caselistToken, caselistStatus, onSaveToken, onClose }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleLogin(e) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/caselist/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Login failed');
      onSaveToken(data.token);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="modal-center" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <div>
            <h2>Connect OpenCaselist Wiki</h2>
            <div className="sub-cell">
              Pull every team&apos;s disclosed Aff/Pro &amp; Neg/Con cases, round reports, and cites from{' '}
              <a href="https://opencaselist.com" target="_blank" rel="noreferrer" style={{ color: 'var(--navy)' }}>
                opencaselist.com <ExternalLink size={11} style={{ verticalAlign: -1 }} />
              </a>{' '}
              directly into team scouting and Gemini AI analysis.
            </div>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close modal">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {caselistStatus.server_configured && (
            <div className="alert alert-info" style={{ marginBottom: 16 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <CheckCircle2 size={16} color="var(--aff)" />
                <strong>Server OPENCASELIST_TOKEN is active</strong>. Your whole team can fetch OpenCaselist cases automatically.
              </span>
            </div>
          )}

          {caselistToken && !caselistStatus.server_configured && (
            <div className="alert alert-info" style={{ marginBottom: 16 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <CheckCircle2 size={16} color="var(--aff)" />
                <strong>OpenCaselist connected</strong> in this browser.
              </span>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  onSaveToken('');
                  onClose();
                }}
              >
                Disconnect
              </button>
            </div>
          )}

          {error && <div className="alert alert-error">{error}</div>}

          <form onSubmit={handleLogin}>
            <div style={{ marginBottom: 12 }}>
              <label className="field-label" htmlFor="cl-username">
                Tabroom.com Email / Username
              </label>
              <input
                id="cl-username"
                type="text"
                className="ingest-input"
                style={{ width: '100%' }}
                placeholder="your.email@school.org"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </div>

            <div style={{ marginBottom: 12 }}>
              <label className="field-label" htmlFor="cl-password">
                Tabroom.com Password
              </label>
              <input
                id="cl-password"
                type="password"
                className="ingest-input"
                style={{ width: '100%' }}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            <div className="sub-cell" style={{ marginBottom: 16 }}>
              OpenCaselist requires a standard Tabroom account to read team wikis. Your password is sent directly to <code>api.opencaselist.com/v1/login</code> and is <strong>never stored</strong>—only the session token is kept in your browser.
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={loading || !username || !password}>
                {loading ? <Loader2 size={14} className="spin" /> : <FileText size={14} />}
                {loading ? 'Signing in...' : 'Connect OpenCaselist'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
