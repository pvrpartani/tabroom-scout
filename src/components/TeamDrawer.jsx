import React, { useState, useEffect } from 'react';
import { X, Trophy, Layers, Sparkles, Loader2, RefreshCw } from 'lucide-react';
import AiMarkdown from './AiMarkdown.jsx';

export default function TeamDrawer({ team, tournId, geminiApiKey, geminiModel, onNeedKey, onClose }) {
  const [aiContent, setAiContent] = useState('');
  const [aiMeta, setAiMeta] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

  useEffect(() => {
    setAiContent('');
    setAiMeta(null);
    setAiError('');
  }, [team?.team_key]);

  if (!team) return null;

  async function runAiScout(forceRefresh = false) {
    setAiLoading(true);
    setAiError('');
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (geminiApiKey) headers['x-gemini-api-key'] = geminiApiKey;
      if (geminiModel) headers['x-gemini-model'] = geminiModel;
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
      setAiMeta({ model: data.model, cached: data.cached });
    } catch (err) {
      setAiError(err.message);
    } finally {
      setAiLoading(false);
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
          {/* Gemini AI Team Scouting Panel */}
          <div className="ai-panel">
            <div className="ai-panel-header">
              <div className="ai-panel-title">
                <Sparkles size={15} /> Gemini AI — How to Beat {team.entry_name}
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                {aiContent && (
                  <button className="btn btn-secondary btn-sm" onClick={() => runAiScout(true)} disabled={aiLoading}>
                    <RefreshCw size={12} className={aiLoading ? 'spin' : ''} /> Regenerate
                  </button>
                )}
                {!aiContent && (
                  <button className="btn btn-primary btn-sm" onClick={() => runAiScout(false)} disabled={aiLoading}>
                    {aiLoading ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
                    {aiLoading ? 'Analyzing...' : 'Generate AI Scout Report'}
                  </button>
                )}
              </div>
            </div>
            {(aiError || aiContent) && (
              <div className="ai-panel-body">
                {aiError && <div className="alert alert-error" style={{ marginBottom: 0 }}>{aiError}</div>}
                {aiContent && (
                  <>
                    <AiMarkdown content={aiContent} />
                    {aiMeta && (
                      <div className="sub-cell mono" style={{ marginTop: 10 }}>
                        Powered by {aiMeta.model} {aiMeta.cached ? '· cached' : '· live'}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          <div className="drawer-stats">
            <div className="mini-stat">
              <div className="mini-stat-label">Power Score</div>
              <div className="mini-stat-val">{team.power_score}</div>
            </div>
            <div className="mini-stat">
              <div className="mini-stat-label">W–L Record</div>
              <div className="mini-stat-val">
                {team.wins}–{team.losses}
              </div>
            </div>
            <div className="mini-stat">
              <div className="mini-stat-label">Competitions</div>
              <div className="mini-stat-val">{team.tournaments_count}</div>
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
