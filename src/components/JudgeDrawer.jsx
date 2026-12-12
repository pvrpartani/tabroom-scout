import React from 'react';
import { X, ExternalLink, Scale, Layers } from 'lucide-react';

export default function JudgeDrawer({ judge, onClose }) {
  if (!judge) return null;

  return (
    <div className="overlay" onClick={onClose}>
      <div className="drawer" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <div>
            <h2>{judge.full_name}</h2>
            <div className="tourn-sub">
              <span>{judge.school_name}</span>
              <span className="event-chip">{judge.category_name}</span>
              <span className={`badge badge-${judge.bias_severity}`}>{judge.bias_label}</span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <a
              href={judge.paradigm_url}
              target="_blank"
              rel="noreferrer"
              className="btn btn-secondary btn-sm"
            >
              Paradigm <ExternalLink size={13} />
            </a>
            <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close drawer">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="drawer-body">
          <div className="drawer-stats">
            <div className="mini-stat">
              <div className="mini-stat-label">Rounds Judged</div>
              <div className="mini-stat-val">{judge.rounds_judged}</div>
            </div>
            <div className="mini-stat">
              <div className="mini-stat-label">Aff / Pro Votes</div>
              <div className="mini-stat-val" style={{ color: 'var(--aff)' }}>
                {judge.aff_pct != null ? `${judge.aff_pct}%` : '—'}
              </div>
              <div className="sub-cell mono">{judge.aff_votes} votes</div>
            </div>
            <div className="mini-stat">
              <div className="mini-stat-label">Neg / Con Votes</div>
              <div className="mini-stat-val" style={{ color: 'var(--neg)' }}>
                {judge.neg_pct != null ? `${judge.neg_pct}%` : '—'}
              </div>
              <div className="sub-cell mono">{judge.neg_votes} votes</div>
            </div>
            <div className="mini-stat">
              <div className="mini-stat-label">Squirrel Rate</div>
              <div className="mini-stat-val">
                {judge.squirrel_rate != null ? `${judge.squirrel_rate}%` : '—'}
              </div>
              <div className="sub-cell mono">{judge.panel_rounds} panel(s)</div>
            </div>
          </div>

          <div className="drawer-stats" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
            <div className="mini-stat">
              <div className="mini-stat-label">Avg Speaker Pts</div>
              <div className="mini-stat-val">{judge.avg_speaker_points ?? '—'}</div>
            </div>
            <div className="mini-stat">
              <div className="mini-stat-label">Winner Avg Pts</div>
              <div className="mini-stat-val">{judge.winner_avg_points ?? '—'}</div>
            </div>
            <div className="mini-stat">
              <div className="mini-stat-label">Loser Avg Pts</div>
              <div className="mini-stat-val">{judge.loser_avg_points ?? '—'}</div>
            </div>
          </div>

          {judge.topics_judged?.length > 0 && (
            <>
              <div className="section-title">
                <Layers size={13} style={{ verticalAlign: -2, marginRight: 5 }} />
                Voting Tendencies by Debate Topic
              </div>
              <div className="card" style={{ marginBottom: 16 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Topic / Resolution</th>
                      <th>Rds</th>
                      <th>Aff/Pro</th>
                      <th>Neg/Con</th>
                    </tr>
                  </thead>
                  <tbody>
                    {judge.topics_judged.map((tp) => (
                      <tr key={tp.topic_label}>
                        <td>
                          <div className="primary-cell">{tp.topic_label}</div>
                          <div className="sub-cell">{tp.topic_resolution}</div>
                        </td>
                        <td className="mono">{tp.rounds}</td>
                        <td className="mono" style={{ color: 'var(--aff)' }}>{tp.aff_votes}</td>
                        <td className="mono" style={{ color: 'var(--neg)' }}>{tp.neg_votes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <div className="section-title">
            <Scale size={13} style={{ verticalAlign: -2, marginRight: 5 }} />
            Recorded Judge Verdicts ({judge.verdicts?.length || 0})
          </div>

          {judge.verdicts?.length > 0 ? (
            <div className="card">
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Tournament &amp; Topic</th>
                      <th>Rd</th>
                      <th>Matchup (Aff vs Neg)</th>
                      <th>Voted For</th>
                      <th>Pts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {judge.verdicts.map((v, i) => (
                      <tr key={i}>
                        <td>
                          <div className="primary-cell">{v.tourn_name}</div>
                          <div className="sub-cell">
                            {v.tourn_date} · {v.topic_label}
                          </div>
                        </td>
                        <td className="mono">
                          {v.round_name}
                          {v.is_elim ? ' ★' : ''}
                        </td>
                        <td>
                          <div style={{ fontSize: 12.5 }}>
                            <strong style={{ color: 'var(--aff)' }}>A:</strong> {v.aff_team}
                          </div>
                          <div style={{ fontSize: 12.5 }}>
                            <strong style={{ color: 'var(--neg)' }}>N:</strong> {v.neg_team}
                          </div>
                        </td>
                        <td>
                          <div className="primary-cell">{v.voted_for}</div>
                          <div style={{ display: 'flex', gap: 5, marginTop: 3 }}>
                            <span className={`badge ${v.voted_side === 'Aff' || v.voted_side === 'Pro' ? 'badge-aff' : 'badge-neg'}`}>
                              {v.voted_side}
                            </span>
                            {v.panel_size >= 2 && v.panel_agreed === false && (
                              <span className="badge badge-s">Squirrel</span>
                            )}
                          </div>
                        </td>
                        <td className="mono">
                          {v.winner_points != null ? `${v.winner_points}` : '—'}
                          {v.loser_points != null ? ` / ${v.loser_points}` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="alert alert-info">
              No past verdicts recorded for {judge.full_name} in your local database yet. Ingest past tournaments from your circuit to analyze their voting record, Aff/Neg skew, and speaker point tendencies.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
