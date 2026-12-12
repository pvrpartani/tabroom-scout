import React, { useState, useEffect } from 'react';
import { X, Trophy, Layers, Sparkles, Loader2, RefreshCw, FileText, ExternalLink } from 'lucide-react';
import AiMarkdown from './AiMarkdown.jsx';

export default function TeamDrawer({
  team,
  tournId,
  geminiApiKey,
  geminiModel,
  caselistToken,
  caselistConnected,
  onNeedKey,
  onNeedCaselist,
  onClose,
}) {
  const [aiContent, setAiContent] = useState('');
  const [aiMeta, setAiMeta] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

  const [clData, setClData] = useState(null);
  const [clLoading, setClLoading] = useState(false);
  const [clError, setClError] = useState('');

  const [flContent, setFlContent] = useState('');
  const [flMeta, setFlMeta] = useState(null);
  const [flLoading, setFlLoading] = useState(false);
  const [flError, setFlError] = useState('');

  useEffect(() => {
    setAiContent('');
    setAiMeta(null);
    setAiError('');
    setClData(null);
    setClError('');
    setFlContent('');
    setFlMeta(null);
    setFlError('');
  }, [team?.team_key]);

  if (!team) return null;

  const supportsCaselist = ['LD', 'PF', 'CX'].includes(team.event_family);

  async function fetchCaselist(forceRefresh = false) {
    if (!caselistConnected) {
      onNeedCaselist?.();
      return;
    }
    setClLoading(true);
    setClError('');
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (caselistToken) headers['x-caselist-token'] = caselistToken;
      const res = await fetch(`/api/tournaments/${tournId}/caselist/team`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ teamKey: team.team_key, forceRefresh }),
      });
      const data = await res.json();
      if (!data.ok) {
        if ((data.error || '').toLowerCase().includes('not connected') || (data.error || '').toLowerCase().includes('expired')) {
          onNeedCaselist?.();
        }
        throw new Error(data.error || 'Failed to fetch OpenCaselist data.');
      }
      setClData(data.caselist);
    } catch (err) {
      setClError(err.message);
    } finally {
      setClLoading(false);
    }
  }

  async function runAiScout(forceRefresh = false) {
    setAiLoading(true);
    setAiError('');
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (geminiApiKey) headers['x-gemini-api-key'] = geminiApiKey;
      if (geminiModel) headers['x-gemini-model'] = geminiModel;
      if (caselistToken) headers['x-caselist-token'] = caselistToken;
      const res = await fetch(`/api/tournaments/${tournId}/ai/team`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ teamKey: team.team_key, forceRefresh }),
      });
      const data = await res.json();
      if (!data.ok) {
        if ((data.error || '').toLowerCase().includes('api key')) onNeedKey?.();
        throw new Error(data.error || 'Gemini AI request failed.');
      }
      setAiContent(data.content);
      setAiMeta({ model: data.model, cached: data.cached, used_caselist: data.used_caselist });
    } catch (err) {
      setAiError(err.message);
    } finally {
      setAiLoading(false);
    }
  }

  async function runFrontline(forceRefresh = false) {
    setFlLoading(true);
    setFlError('');
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (geminiApiKey) headers['x-gemini-api-key'] = geminiApiKey;
      if (geminiModel) headers['x-gemini-model'] = geminiModel;
      if (caselistToken) headers['x-caselist-token'] = caselistToken;
      const res = await fetch(`/api/tournaments/${tournId}/ai/frontline`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ teamKey: team.team_key, forceRefresh }),
      });
      const data = await res.json();
      if (!data.ok) {
        if ((data.error || '').toLowerCase().includes('api key')) onNeedKey?.();
        throw new Error(data.error || 'Frontline block generation failed.');
      }
      setFlContent(data.content);
      setFlMeta({ model: data.model, cached: data.cached, used_caselist: data.used_caselist });
    } catch (err) {
      setFlError(err.message);
    } finally {
      setFlLoading(false);
    }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="drawer" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <div>
            <h2>{team.entry_name}</h2>
            <div className="tourn-sub">
              <span>{team.school_name}</span>
              {team.entry_code && <span className="mono">{team.entry_code}</span>}
              <span className="event-chip">{team.event_name}</span>
              <span className={`badge badge-${team.tier === 'Unscouted' ? 'new' : team.tier.toLowerCase()}`}>
                {team.tier === 'Unscouted' ? 'Unscouted' : `${team.tier}-Tier`}
              </span>
            </div>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close drawer">
            <X size={18} />
          </button>
        </div>

        <div className="drawer-body">
          {/* Gemini AI Team Scouting & Frontline Panel */}
          <div className="ai-panel">
            <div className="ai-panel-header">
              <div className="ai-panel-title">
                <Sparkles size={15} /> Gemini AI — Scout &amp; Frontline Blocks
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button className="btn btn-primary btn-sm" onClick={() => runAiScout(Boolean(aiContent))} disabled={aiLoading}>
                  {aiLoading ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
                  {aiLoading ? 'Scouting...' : aiContent ? 'Refresh Scout' : 'AI Scout Report'}
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => runFrontline(Boolean(flContent))} disabled={flLoading}>
                  {flLoading ? <Loader2 size={13} className="spin" /> : <FileText size={13} />}
                  {flLoading ? 'Drafting...' : flContent ? 'Refresh Blocks' : 'Draft Frontline & Cross-Ex'}
                </button>
              </div>
            </div>
            {(aiError || aiContent) && (
              <div className="ai-panel-body" style={{ borderBottom: flContent || flError ? '1px solid var(--border)' : 'none' }}>
                {aiError && <div className="alert alert-error" style={{ marginBottom: 0 }}>{aiError}</div>}
                {aiContent && (
                  <>
                    <AiMarkdown content={aiContent} />
                    {aiMeta && (
                      <div className="sub-cell mono" style={{ marginTop: 10 }}>
                        Scout Report · {aiMeta.model} {aiMeta.cached ? '· cached' : '· live'}
                        {aiMeta.used_caselist ? ' · enriched with OpenCaselist cases' : ''}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
            {(flError || flContent) && (
              <div className="ai-panel-body">
                {flError && <div className="alert alert-error" style={{ marginBottom: 0 }}>{flError}</div>}
                {flContent && (
                  <>
                    <AiMarkdown content={flContent} />
                    {flMeta && (
                      <div className="sub-cell mono" style={{ marginTop: 10 }}>
                        Frontline &amp; Cross-Ex Sheet · {flMeta.model} {flMeta.cached ? '· cached' : '· live'}
                        {flMeta.used_caselist ? ' · targeted to OpenCaselist cases' : ''}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* OpenCaselist Disclosed Cases Panel */}
          {supportsCaselist && (
            <div className="card" style={{ marginBottom: 18 }}>
              <div
                style={{
                  padding: '12px 16px',
                  background: 'var(--surface-subtle)',
                  borderBottom: '1px solid var(--border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 600, fontSize: 13.5 }}>
                  <FileText size={15} color="var(--navy)" />
                  OpenCaselist Disclosed Cases &amp; Rounds
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {clData?.wiki_url && (
                    <a href={clData.wiki_url} target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">
                      Wiki Page <ExternalLink size={12} />
                    </a>
                  )}
                  <button className="btn btn-secondary btn-sm" onClick={() => fetchCaselist(Boolean(clData))} disabled={clLoading}>
                    {clLoading ? <Loader2 size={12} className="spin" /> : <RefreshCw size={12} />}
                    {clLoading ? 'Fetching...' : clData ? 'Refresh Wiki' : caselistConnected ? 'Load Disclosed Cases' : 'Sign In to Load Cases'}
                  </button>
                </div>
              </div>

              {(clError || clData) && (
                <div style={{ padding: 14 }}>
                  {clError && <div className="alert alert-error" style={{ marginBottom: 0 }}>{clError}</div>}
                  {clData && !clData.found && (
                    <div className="sub-cell" style={{ padding: '4px 2px' }}>
                      {clData.reason}
                    </div>
                  )}
                  {clData && clData.found && (
                    <>
                      <div className="sub-cell" style={{ marginBottom: 10 }}>
                        Matched <strong>{clData.team_display}</strong> ({clData.school_display}) on{' '}
                        <span className="event-chip">{clData.caselist_slug}</span> — {clData.rounds?.length || 0} disclosed round(s),{' '}
                        {clData.cites?.length || 0} cite(s).
                      </div>

                      {clData.rounds?.length > 0 && (
                        <div className="table-wrap" style={{ marginBottom: clData.cites?.length ? 12 : 0 }}>
                          <table>
                            <thead>
                              <tr>
                                <th>Tournament / Rd</th>
                                <th>Side</th>
                                <th>Case / Round Report</th>
                              </tr>
                            </thead>
                            <tbody>
                              {clData.rounds.slice(0, 12).map((r, i) => (
                                <tr key={i}>
                                  <td>
                                    <div className="primary-cell">{r.tournament || '—'}</div>
                                    <div className="sub-cell mono">
                                      Rd {r.round || '—'} {r.opponent ? `vs ${r.opponent}` : ''}
                                    </div>
                                  </td>
                                  <td>
                                    <span className={`badge ${String(r.side).toLowerCase().startsWith('a') || String(r.side).toLowerCase().startsWith('p') ? 'badge-aff' : 'badge-neg'}`}>
                                      {r.side || '—'}
                                    </span>
                                  </td>
                                  <td style={{ fontSize: 12.5 }}>
                                    {r.report ? r.report.slice(0, 260) : <span className="sub-cell">No round report text</span>}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

                      {clData.cites?.length > 0 && (
                        <div>
                          <div className="section-title" style={{ marginTop: 8 }}>
                            Disclosed Case Titles &amp; Cites
                          </div>
                          {clData.cites.slice(0, 8).map((c, i) => (
                            <div
                              key={i}
                              style={{
                                padding: '8px 10px',
                                background: 'var(--surface-subtle)',
                                borderRadius: 6,
                                marginBottom: 6,
                                fontSize: 12.5,
                              }}
                            >
                              <div className="primary-cell">{c.title}</div>
                              {c.cites && (
                                <div className="sub-cell" style={{ whiteSpace: 'pre-line', marginTop: 3 }}>
                                  {c.cites.slice(0, 280)}
                                  {c.cites.length > 280 ? '…' : ''}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="drawer-stats">
            <div className="mini-stat">
              <div className="mini-stat-label">Power Score</div>
              <div className="mini-stat-val">{team.power_score ?? '—'}</div>
            </div>
            <div className="mini-stat">
              <div className="mini-stat-label">Past W–L</div>
              <div className="mini-stat-val">
                {team.total_rounds > 0 ? `${team.wins}–${team.losses}` : '—'}
              </div>
            </div>
            <div className="mini-stat">
              <div className="mini-stat-label">Past Comps</div>
              <div className="mini-stat-val">{team.tournaments_count > 0 ? team.tournaments_count : '—'}</div>
            </div>
            <div className="mini-stat">
              <div className="mini-stat-label">{team.event_family === 'Congress' ? 'Avg Rank' : 'Avg Speaks'}</div>
              <div className="mini-stat-val">
                {team.event_family === 'Congress' ? (team.avg_rank ?? '—') : (team.avg_speaker_points ?? '—')}
              </div>
            </div>
          </div>

          <div className="drawer-stats" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
            <div className="mini-stat">
              <div className="mini-stat-label">Aff / Pro Win %</div>
              <div className="mini-stat-val" style={{ color: 'var(--aff)' }}>
                {team.aff_win_rate != null ? `${team.aff_win_rate}%` : '—'}
              </div>
              <div className="sub-cell mono">
                {team.aff_wins}W–{team.aff_losses}L
              </div>
            </div>
            <div className="mini-stat">
              <div className="mini-stat-label">Neg / Con Win %</div>
              <div className="mini-stat-val" style={{ color: 'var(--neg)' }}>
                {team.neg_win_rate != null ? `${team.neg_win_rate}%` : '—'}
              </div>
              <div className="sub-cell mono">
                {team.neg_wins}W–{team.neg_losses}L
              </div>
            </div>
            <div className="mini-stat">
              <div className="mini-stat-label">Elim Pedigree</div>
              <div className="mini-stat-val">{team.elim_wins}W</div>
              <div className="sub-cell mono">{team.elim_rounds} elim rd(s)</div>
            </div>
          </div>

          {team.topics?.length > 0 && (
            <>
              <div className="section-title">
                <Layers size={13} style={{ verticalAlign: -2, marginRight: 5 }} />
                Performance by Debate Topic
              </div>
              <div className="card" style={{ marginBottom: 16 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Topic</th>
                      <th>W–L</th>
                      <th>Win %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {team.topics.map((tp) => {
                      const tot = tp.wins + tp.losses;
                      const pct = tot > 0 ? Math.round((tp.wins / tot) * 100) : null;
                      return (
                        <tr key={tp.topic_label}>
                          <td>
                            <div className="primary-cell">{tp.topic_label}</div>
                            <div className="sub-cell">{tp.topic_resolution}</div>
                          </td>
                          <td className="mono">
                            {tp.wins}–{tp.losses}
                          </td>
                          <td className="mono">{pct != null ? `${pct}%` : '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <div className="section-title">
            <Trophy size={13} style={{ verticalAlign: -2, marginRight: 5 }} />
            Match &amp; Ballot History ({team.recent_rounds?.length || 0} rounds)
          </div>

          {team.recent_rounds?.length > 0 ? (
            <div className="card">
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Tournament / Topic</th>
                      <th>Rd</th>
                      <th>Side</th>
                      <th>Opponent</th>
                      <th>Result</th>
                      <th>Pts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {team.recent_rounds.map((r, i) => (
                      <tr key={i}>
                        <td>
                          <div className="primary-cell">{r.tourn_name}</div>
                          <div className="sub-cell">
                            {r.tourn_date} · {r.topic_label}
                          </div>
                        </td>
                        <td className="mono">
                          {r.round_name}
                          {r.is_elim ? ' ★' : ''}
                        </td>
                        <td>
                          <span className={`badge ${r.side === 'Aff' || r.side === 'Pro' ? 'badge-aff' : r.side === 'Neg' || r.side === 'Con' ? 'badge-neg' : 'badge-neutral'}`}>
                            {r.side}
                          </span>
                        </td>
                        <td>
                          <div>{r.opponent_name}</div>
                          <div className="sub-cell">Judge: {r.judges.join(', ')}</div>
                        </td>
                        <td>
                          <span className={`badge ${r.result === 'W' ? 'badge-aff' : r.result === 'L' ? 'badge-neg' : 'badge-neutral'}`}>
                            {r.result} ({r.panel_vote})
                          </span>
                        </td>
                        <td className="mono">{r.avg_points ?? r.avg_rank ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="alert alert-info">
              No historical rounds recorded for this team yet. Use <strong>Batch Crawl</strong> to ingest past tournaments from your circuit so Tabroom Scout can track their win/loss record.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
