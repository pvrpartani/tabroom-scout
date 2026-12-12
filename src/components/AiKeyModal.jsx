import React, { useState } from 'react';
import { X, Sparkles, ExternalLink, CheckCircle2 } from 'lucide-react';

export default function AiKeyModal({ apiKey, aiStatus, onSave, onClose }) {
  const [value, setValue] = useState(apiKey || '');

  function handleSubmit(e) {
    e.preventDefault();
    onSave(value.trim());
    onClose();
  }

  return (
    <div className="modal-center" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <div>
            <h2>Google Gemini AI Settings</h2>
            <div className="sub-cell">
              Powers executive tournament scouting briefs, team counter-strategies, judge persuasion playbooks, and pre-round gameplans.
            </div>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close modal">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {aiStatus.server_configured && (
            <div className="alert alert-info" style={{ marginBottom: 16 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <CheckCircle2 size={16} color="var(--aff)" />
                <strong>Server GEMINI_API_KEY is active</strong> ({aiStatus.model}). Everyone on your team can use Gemini AI automatically!
              </span>
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <label className="field-label" htmlFor="gemini-key-input">
              Browser Gemini API Key {aiStatus.server_configured ? '(Optional Override)' : '(Required if not set on Render)'}
            </label>
            <input
              id="gemini-key-input"
              type="password"
              className="ingest-input"
              style={{ width: '100%', fontFamily: 'var(--font-mono)', fontSize: 12.5 }}
              placeholder="AIzaSy..."
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
            <div className="sub-cell" style={{ marginTop: 8 }}>
              Saved only in your browser&apos;s localStorage. Get a free API key from{' '}
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                style={{ color: 'var(--navy)', fontWeight: 500 }}
              >
                Google AI Studio <ExternalLink size={11} style={{ verticalAlign: -1 }} />
              </a>
              . To enable it for your entire team on Render, add <code>GEMINI_API_KEY</code> in your Render Dashboard → Environment.
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 18 }}>
              {apiKey ? (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    onSave('');
                    onClose();
                  }}
                >
                  Clear Saved Key
                </button>
              ) : (
                <span />
              )}
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={onClose}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  <Sparkles size={14} /> Save Key
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
