import React, { useState } from 'react';
import { X, Search, Sparkles, Loader2, ExternalLink, FileText, AlertCircle, CheckCircle2 } from 'lucide-react';
import AiMarkdown from './AiMarkdown.jsx';

const FORMAT_OPTIONS = [
  { id: 'ALL', label: 'All HS Debate (LD + Policy + PF)' },
  { id: 'LD', label: 'HS LD' },
  { id: 'CX', label: 'HS Policy (CX)' },
  { id: 'PF', label: 'HS PF' },
  { id: 'COLLEGE_CX', label: 'College Policy' },
  { id: 'OPENEV', label: 'OpenEv Files' },
];

const EXAMPLE_QUERIES = [
  { label: 'Set col K-Aff in LD (Nov/Dec)', query: 'set col Kaff in LD on Nov/Dec topic', formats: ['LD'] },
  { label: 'De-extinction PIC / X-Risk Aff (LD)', query: 'de-extinction existential risk or PIC in LD Nov/Dec', formats: ['LD'] },
  { label: 'Medicare for All / Single-Payer Aff (Policy)', query: 'single payer or Medicare for All aff in Policy', formats: ['CX'] },
  { label: 'Cap K / Antiblackness K (All HS)', query: 'capitalism K or antiblackness K', formats: ['ALL'] },
  { label: 'NATO / Nuclear Ban (PF Nov/Dec)', query: 'NATO TPNW nuclear deterrence or proliferation in PF Nov/Dec', formats: ['PF'] },
];

export default function CaseSearchModal({
  onClose,
  caselistConfigured,
  caselistToken,
  geminiApiKey,
  geminiModel,
  selectedTournId,
  selectedTournName,
  onOpenCaselistLogin,
  onOpenAiSettings,
}) {
  const [query, setQuery] = useState('');
  const [selectedFormats, setSelectedFormats] = useState(['ALL']);
  const [onlyInTournament, setOnlyInTournament] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  function toggleFormat(id) {
    if (id === 'ALL') {
      setSelectedFormats(['ALL']);
      return;
    }
    setSelectedFormats((prev) => {
      const withoutAll = prev.filter((f) => f !== 'ALL');
      if (withoutAll.includes(id)) {
        const next = withoutAll.filter((f) => f !== id);
        return next.length > 0 ? next : ['ALL'];
      }
      // Cap at 3 formats to respect OpenCaselist's 4-searches/min limit
      if (withoutAll.length >= 3) {
        return [...withoutAll.slice(1), id];
      }
      return [...withoutAll, id];
    });
  }

  async function runSearch(e, overrideQuery = null, overrideFormats = null, forceRefresh = false) {
    if (e) e.preventDefault();
    const q = (overrideQuery ?? query).trim();
    const fmts = overrideFormats ?? selectedFormats;
    if (!q) return;

    setLoading(true);
    setError('');
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (caselistToken) headers['x-caselist-token'] = caselistToken;
      if (geminiApiKey) headers['x-gemini-api-key'] = geminiApiKey;
      if (geminiModel) headers['x-gemini-model'] = geminiModel;

      const res = await fetch('/api/caselist/ai-search', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          query: q,
          formats: fmts,
          tournId: selectedTournId || null,
          onlyInTournament: Boolean(onlyInTournament && selectedTournId),
          forceRefresh,
        }),
      });
      const data = await res.json();
      if (!data.ok) {
        if (data.needs_caselist_login) {
          setError(data.error || 'Please sign in to OpenCaselist first.');
          return;
        }
        throw new Error(data.error || 'AI Case Search failed.');
      }
      setResult(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function applyExample(ex) {
    setQuery(ex.query);
    setSelectedFormats(ex.formats);
    if (caselistConfigured) {
      runSearch(null, ex.query, ex.formats, false);
    }
  }

  function confidenceBadgeStyle(conf) {
    const c = String(conf || '').toLowerCase();
    if (c === 'high') return { background: '#dcfce7', color: '#166534', border: '1px solid #86efac' };
    if (c === 'aligned') return { background: '#e0e7ff', color: '#3730a3', border: '1px solid #a5b4fc' };
    if (c === 'medium') return { background: '#fef3c7', color: '#92400e', border: '1px solid #fcd34d' };
    return { background: '#f1f5f9', color: '#475569', border: '1px solid #cbd5e1' };
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 920, width: '95vw', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={18} color="var(--navy)" />
            <div>
              <h2 style={{ margin: 0, fontSize: 18 }}>Gemini AI Case Search (OpenCaselist)</h2>
              <div className="sub-cell">
                Search disclosed cases &amp; open-source docs across debate formats using natural language
              </div>
            </div>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ overflowY: 'auto', flex: 1 }}>
          {!caselistConfigured && (
            <div className="alert alert-info" style={{ marginBottom: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <AlertCircle size={16} />
                <span>
                  Sign in to <strong>OpenCaselist</strong> (using your Tabroom account) to search disclosed cases and open-source documents.
                </span>
              </div>
              <button className="btn btn-primary btn-sm" onClick={onOpenCaselistLogin}>
                Sign in to OpenCaselist
              </button>
            </div>
          )}

          {/* Debate Type Selector */}
          <div style={{ marginBottom: 12 }}>
            <div className="kpi-label" style={{ marginBottom: 6 }}>
              Debate Type(s) to Search <span style={{ fontWeight: 400, textTransform: 'none' }}>(pick All HS or up to 3 specific formats)</span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {FORMAT_OPTIONS.map((opt) => {
                const active = selectedFormats.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className={`btn btn-sm ${active ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => toggleFormat(opt.id)}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Search Form */}
          <form onSubmit={(e) => runSearch(e)} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <div style={{ position: 'relative', flex: '1 1 360px' }}>
              <Search
                size={15}
                style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--ink-muted)' }}
              />
              <input
                type="text"
                className="search-input"
                style={{ width: '100%', paddingLeft: 36, height: 40 }}
                placeholder='e.g. "set col Kaff in LD on Nov/Dec topic" or "Medicare for All aff in Policy"'
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                disabled={loading}
              />
            </div>
            <button
              type="submit"
              className="btn btn-primary"
              style={{ height: 40 }}
              disabled={loading || !query.trim() || !caselistConfigured}
            >
              {loading ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />}
              {loading ? 'Searching & Analyzing...' : 'Search with Gemini'}
            </button>
          </form>

          {selectedTournId && (
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                fontSize: 13,
                color: 'var(--ink-muted)',
                marginBottom: 12,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={onlyInTournament}
                onChange={(e) => setOnlyInTournament(e.target.checked)}
              />
              <span>
                Only show teams competing in <strong>{selectedTournName || `Tournament #${selectedTournId}`}</strong>
              </span>
            </label>
          )}

          {/* Example Prompts */}
          {!result && !loading && (
            <div style={{ marginTop: 6, marginBottom: 12 }}>
              <div className="sub-cell" style={{ marginBottom: 6 }}>Try an example search:</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {EXAMPLE_QUERIES.map((ex) => (
                  <button
                    key={ex.label}
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ border: '1px solid var(--border)', fontSize: 12 }}
                    onClick={() => applyExample(ex)}
                  >
                    {ex.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {error && (
            <div className="alert alert-error" style={{ marginTop: 10 }}>
              <span>{error}</span>
              {error.toLowerCase().includes('opencaselist') && (
                <button className="btn btn-secondary btn-sm" onClick={onOpenCaselistLogin}>
                  Sign in to OpenCaselist
                </button>
              )}
              {error.toLowerCase().includes('gemini') && (
                <button className="btn btn-secondary btn-sm" onClick={onOpenAiSettings}>
                  Gemini Settings
                </button>
              )}
            </div>
          )}

          {loading && (
            <div style={{ textAlign: 'center', padding: '44px 16px', color: 'var(--ink-muted)' }}>
              <Loader2 size={26} className="spin" />
              <div style={{ marginTop: 10, fontWeight: 500, color: 'var(--ink)' }}>
                Translating query, searching OpenCaselist full-text index, and filtering with Gemini...
              </div>
              <div className="sub-cell" style={{ marginTop: 4 }}>
                Checking disclosed cites &amp; open-source files for exact side, argument, and topic matches
              </div>
            </div>
          )}

          {result && !loading && (
            <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Interpretation & Search Metadata */}
              <div
                style={{
                  background: 'var(--surface-2)',
                  border: '1px solid var(--border)',
                  borderRadius: 10,
                  padding: '10px 14px',
                  fontSize: 13,
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
                  <div>
                    <strong>Gemini Intent:</strong> {result.interpreted?.interpreted_intent}
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                    {result.results.length} matched · {result.total_raw_hits} raw file/cite hits
                    {result.enriched_teams > 0 ? ` · ${result.enriched_teams} wikis deep-read` : ''} ·{' '}
                    {(result.shards_searched || []).map((s) => s.slug).join(', ')}
                  </div>
                </div>
                {result.interpreted?.related_concepts?.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6, alignItems: 'center' }}>
                    <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-muted)' }}>Angles &amp; Authors Searched:</span>
                    {result.interpreted.related_concepts.map((c) => (
                      <span key={c} className="event-chip" style={{ fontSize: 11 }}>
                        {c}
                      </span>
                    ))}
                  </div>
                )}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6, fontSize: 12, color: 'var(--ink-muted)' }}>
                  {result.interpreted?.target_side && result.interpreted.target_side !== 'Any' && (
                    <span className="event-chip">Side: {result.interpreted.target_side}</span>
                  )}
                  {result.interpreted?.topic_detected && (
                    <span className="event-chip">Topic: {result.interpreted.topic_detected}</span>
                  )}
                  <span className="mono" style={{ fontSize: 11 }}>
                    Boolean Query: {result.sanitized_query}
                  </span>
                </div>
                {result.rate_limited && (
                  <div style={{ marginTop: 6, color: '#b45309', fontSize: 12 }}>
                    OpenCaselist rate limit (4 searches/min) reached for remaining formats—wait ~60s before searching additional formats.
                  </div>
                )}
              </div>

              {/* Gemini Coaching Summary */}
              {result.coaching_summary && (
                <div className="ai-panel" style={{ margin: 0 }}>
                  <div className="ai-panel-header" style={{ padding: '10px 14px' }}>
                    <div className="ai-panel-title" style={{ fontSize: 13 }}>
                      <Sparkles size={14} />
                      <span>Gemini Case Meta &amp; Prep Takeaways</span>
                      {result.ai_model && <span className="event-chip mono">{result.ai_model}</span>}
                    </div>
                  </div>
                  <div className="ai-panel-body" style={{ padding: '12px 14px' }}>
                    <AiMarkdown content={result.coaching_summary} />
                  </div>
                </div>
              )}

              {/* Matched Teams List */}
              {result.results.length === 0 ? (
                <div
                  style={{
                    textAlign: 'center',
                    padding: '32px 16px',
                    border: '1px dashed var(--border)',
                    borderRadius: 10,
                    color: 'var(--ink-muted)',
                  }}
                >
                  <FileText size={24} style={{ opacity: 0.5, marginBottom: 8 }} />
                  <div style={{ fontWeight: 600, color: 'var(--ink)' }}>
                    No exact matching teams found on OpenCaselist for that query.
                  </div>
                  <div style={{ fontSize: 13, marginTop: 4 }}>
                    Try broadening the topic wording, switching formats (e.g., All HS Debate), or unchecking &ldquo;Only current tournament&rdquo;.
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {result.results.map((item, idx) => (
                    <div
                      key={`${item.key}-${idx}`}
                      style={{
                        border: item.in_current_tournament ? '1.5px solid var(--navy)' : '1px solid var(--border)',
                        borderRadius: 10,
                        padding: '12px 14px',
                        background: 'var(--surface)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <strong style={{ fontSize: 15 }}>{item.team_display}</strong>
                            {item.school_display && (
                              <span style={{ color: 'var(--ink-muted)', fontSize: 13 }}>{item.school_display}</span>
                            )}
                            <span className="event-chip">{item.format_label || item.format}</span>
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 600,
                                padding: '2px 8px',
                                borderRadius: 99,
                                ...confidenceBadgeStyle(item.confidence),
                              }}
                            >
                              {item.confidence} Match
                            </span>
                            {item.side && item.side !== 'Unknown' && (
                              <span className="event-chip" style={{ fontWeight: 600 }}>
                                {item.side}
                              </span>
                            )}
                            {item.in_current_tournament && (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  fontSize: 11,
                                  fontWeight: 600,
                                  padding: '2px 8px',
                                  borderRadius: 99,
                                  background: 'var(--navy)',
                                  color: '#fff',
                                }}
                              >
                                <CheckCircle2 size={11} /> In Current Tournament
                              </span>
                            )}
                          </div>
                          <div style={{ marginTop: 4, fontSize: 13, fontWeight: 600, color: 'var(--navy)' }}>
                            {item.case_title}
                            {item.topic_match && item.topic_match !== 'Unclear' && (
                              <span style={{ fontWeight: 400, color: 'var(--ink-muted)', marginLeft: 8 }}>
                                · {item.topic_match}
                              </span>
                            )}
                          </div>
                        </div>

                        <a
                          href={item.wiki_url}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-secondary btn-sm"
                          style={{ textDecoration: 'none', flexShrink: 0 }}
                        >
                          OpenCaselist Wiki <ExternalLink size={12} />
                        </a>
                      </div>

                      {item.reason && (
                        <div style={{ marginTop: 8, fontSize: 13, lineHeight: 1.5, color: 'var(--ink)' }}>
                          {item.reason}
                        </div>
                      )}

                      {item.matches?.length > 0 && (
                        <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 5 }}>
                          {item.matches.slice(0, 2).map((m, mi) => (
                            <div
                              key={mi}
                              style={{
                                fontSize: 12,
                                color: 'var(--ink-muted)',
                                background: 'var(--surface-2)',
                                padding: '6px 10px',
                                borderRadius: 6,
                                borderLeft: '3px solid var(--border)',
                              }}
                            >
                              <div style={{ fontWeight: 600, color: 'var(--ink)', marginBottom: 2 }}>
                                {m.type === 'file' ? 'Doc: ' : 'Cite: '}
                                {m.title}
                              </div>
                              {m.snippet_text && (
                                <div style={{ lineHeight: 1.4 }}>{m.snippet_text}</div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
