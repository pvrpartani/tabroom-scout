import React, { useState, useEffect } from 'react';
import { X, Loader2, Compass, Layers, CheckCircle2, AlertCircle } from 'lucide-react';

export default function BatchModal({ mode, onClose, onComplete }) {
  const [text, setText] = useState('');
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState([]);
  const [discoverItems, setDiscoverItems] = useState([]);
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [discoverSearch, setDiscoverSearch] = useState('');
  const [ingestingId, setIngestingId] = useState(null);

  useEffect(() => {
    if (mode === 'discover') {
      setDiscoverLoading(true);
      fetch('/api/discover')
        .then((r) => r.json())
        .then((d) => setDiscoverItems(d.items || []))
        .catch(() => {})
        .finally(() => setDiscoverLoading(false));
    }
  }, [mode]);

  const filteredDiscover = discoverSearch.trim()
    ? discoverItems.filter((it) => {
        const q = discoverSearch.trim().toLowerCase();
        return (
          it.name.toLowerCase().includes(q) ||
          (it.location || '').toLowerCase().includes(q) ||
          (it.dates || '').toLowerCase().includes(q) ||
          String(it.tourn_id).includes(q)
        );
      })
    : discoverItems;

  async function runBatch() {
    const urls = text
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (urls.length === 0) return;

    setRunning(true);
    setResults([]);
    try {
      const res = await fetch('/api/tournaments/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls }),
      });
      const data = await res.json();
      setResults(data.results || []);
      onComplete(data);
    } finally {
      setRunning(false);
    }
  }

  async function ingestOne(item) {
    setIngestingId(item.tourn_id);
    try {
      const res = await fetch('/api/tournaments/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: item.url }),
      });
      const data = await res.json();
      if (data.ok) {
        onComplete(data, item.tourn_id);
        onClose();
      }
    } finally {
      setIngestingId(null);
    }
  }

  return (
    <div className="modal-center" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <div>
            <h2>{mode === 'batch' ? 'Batch Crawl Tabroom Competitions' : 'Upcoming Tabroom Tournaments (Next 30 Days)'}</h2>
            <div className="sub-cell">
              {mode === 'batch'
                ? 'Paste multiple past or upcoming Tabroom links (one per line) to build your local circuit scouting database.'
                : `Live calendar from Tabroom.com (${filteredDiscover.length} tournament${filteredDiscover.length === 1 ? '' : 's'} in the next 30 days) — click any to analyze.`}
            </div>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close modal">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {mode === 'batch' ? (
            <>
              <label className="field-label" htmlFor="batch-urls">
                Tabroom URLs or Tournament IDs (up to 25 at a time)
              </label>
              <textarea
                id="batch-urls"
                rows={7}
                className="ingest-input"
                style={{ width: '100%', height: 'auto', padding: 12, fontFamily: 'var(--font-mono)', fontSize: 12.5 }}
                placeholder={`https://www.tabroom.com/index/tourn/fields.mhtml?tourn_id=40829\nhttps://www.tabroom.com/index/tourn/index.mhtml?tourn_id=30082\n30082`}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                <button className="btn btn-secondary" onClick={onClose}>
                  Close
                </button>
                <button className="btn btn-primary" onClick={runBatch} disabled={running || !text.trim()}>
                  {running ? <Loader2 size={15} className="spin" /> : <Layers size={15} />}
                  {running ? 'Crawling Tabroom...' : 'Crawl & Index All'}
                </button>
              </div>

              {results.length > 0 && (
                <div style={{ marginTop: 16 }}>
                  <div className="section-title" style={{ marginTop: 0 }}>
                    Crawl Results
                  </div>
                  {results.map((r, i) => (
                    <div
                      key={i}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 10px',
                        borderBottom: '1px solid var(--border)',
                        fontSize: 13,
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                        {r.ok ? <CheckCircle2 size={15} color="var(--aff)" /> : <AlertCircle size={15} color="var(--neg)" />}
                        <strong>{r.ok ? r.name : r.input}</strong>
                      </span>
                      <span className="sub-cell mono">
                        {r.ok ? (r.cached ? 'Cached' : `Indexed #${r.tourn_id}`) : r.error}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <div style={{ marginBottom: 12 }}>
                <input
                  type="text"
                  className="ingest-input"
                  style={{ width: '100%' }}
                  placeholder="Filter by tournament name, city/state, date, or ID..."
                  value={discoverSearch}
                  onChange={(e) => setDiscoverSearch(e.target.value)}
                />
              </div>
              {discoverLoading ? (
                <div style={{ textAlign: 'center', padding: 40, color: 'var(--ink-muted)' }}>
                  <Loader2 size={22} className="spin" />
                  <div style={{ marginTop: 8 }}>Fetching live 30-day calendar from Tabroom.com...</div>
                </div>
              ) : (
                <div className="card">
                  <table>
                    <thead>
                      <tr>
                        <th>Dates</th>
                        <th>Tournament</th>
                        <th>Location</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {filteredDiscover.map((item) => (
                        <tr key={item.tourn_id}>
                          <td className="mono" style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                            {item.dates}
                          </td>
                          <td>
                            <div className="primary-cell">{item.name}</div>
                            <div className="sub-cell mono">#{item.tourn_id}</div>
                          </td>
                          <td style={{ fontSize: 12.5 }}>{item.location}</td>
                          <td style={{ textAlign: 'right' }}>
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => ingestOne(item)}
                              disabled={ingestingId === item.tourn_id}
                            >
                              {ingestingId === item.tourn_id ? <Loader2 size={13} className="spin" /> : <Compass size={13} />}
                              Analyze
                            </button>
                          </td>
                        </tr>
                      ))}
                      {filteredDiscover.length === 0 && (
                        <tr>
                          <td colSpan={4} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-muted)' }}>
                            No upcoming tournaments match &quot;{discoverSearch}&quot;.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
