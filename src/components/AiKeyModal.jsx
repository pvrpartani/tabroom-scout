import React, { useState } from 'react';
import { X, Sparkles, ExternalLink, CheckCircle2 } from 'lucide-react';

const FALLBACK_MODELS = [
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (Recommended · Free Tier)' },
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash (Fast · Free Tier)' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Fastest · Free Tier)' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Frontier Fast · Paid)' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon (Deep Frontier Reasoning · Paid)' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon (Strongest Reasoning · Paid)' },
];

export default function AiKeyModal({ apiKey, model, aiStatus, onSave, onClose }) {
  const [value, setValue] = useState(apiKey || '');
  const [selectedModel, setSelectedModel] = useState(model || aiStatus.default_model || 'gemini-3.8-flash');

  const models = aiStatus.available_models?.length ? aiStatus.available_models : FALLBACK_MODELS;

  function handleSubmit(e) {
    e.preventDefault();
    onSave(value.trim(), selectedModel);
    onClose();
  }

  return (
    <div className="modal-center" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <div>
            <h2>Google Gemini AI Settings</h2>
            <div className="sub-cell">
              Choose your Gemini model (Gemini 3.8 Flash or Gemini 4 frontier models) and API key.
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
                <strong>Server GEMINI_API_KEY is active</strong>. Everyone on your team can use Gemini AI automatically!
              </span>
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <div style={{ marginBottom: 16 }}>
              <label className="field-label" htmlFor="gemini-model-select">
                Gemini Model
              </label>
              <select
                id="gemini-model-select"
                className="select-input"
                style={{ width: '100%' }}
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
              >
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
              <div className="sub-cell" style={{ marginTop: 6 }}>
                <strong>Gemini 3.8 Flash</strong> works on Google AI Studio&apos;s Free Tier. Select <strong>Gemini 4</strong> (Hydrogen / Carbon / Neon) if your API key has billing enabled for maximum reasoning depth.
              </div>
            </div>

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
              . To enable it for your entire team on Render, add <code>GEMINI_API_KEY</code> (and optionally <code>GEMINI_MODEL</code>) in Render Dashboard → Environment.
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 18 }}>
              {apiKey ? (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    onSave('', selectedModel);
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
                  <Sparkles size={14} /> Save Settings
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
