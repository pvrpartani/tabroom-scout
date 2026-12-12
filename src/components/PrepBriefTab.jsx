import React, { useState } from 'react';
import { Swords, Copy, Check, Loader2 } from 'lucide-react';

export default function PrepBriefTab({ tournId, teams, judges }) {
  const [ourTeamKey, setOurTeamKey] = useState('');
  const [opponentTeamKey, setOpponentTeamKey] = useState(teams[0]?.team_key || '');
  const [judgeKey, setJudgeKey] = useState(judges[0]?.judge_key || '');
  const [brief, setBrief] = useState(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  async function runBrief() {
    setLoading(true);
    try {
      const res = await fetch(`/api/tournaments/${tournId}/prep-brief`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ourTeamKey, opponentTeamKey, judgeKey }),
      });
      const data = await res.json();
      if (data.ok) setBrief(data.brief);
    } finally {
      setLoading(false);
    }
  }

  function copyBrief() {
    if (!brief) return;
    const text = [
      `# Pre-Round Prep Brief — ${brief.tournament.name}`,
      brief.our_team ? `Our Team: ${brief.our_team.entry_name} (${brief.our_team.school_name})` : null,
      brief.opponent ? `Opponent: ${brief.opponent.entry_name} (${brief.opponent.school_name}) | ${brief.opponent.wins}-${brief.opponent.losses} | Power ${brief.opponent.power_score}` : null,
      brief.judge ? `Judge: ${brief.judge.full_name} (${brief.judge.school_name}) | ${brief.judge.bias_label}` : null,
      '',
      '## Key Recommendations',
      ...brief.recommendations.map((r) => `- ${r}`),
    ]
      .filter(Boolean)
      .join('\n');
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="card">
      <div className="prep-controls">
        <div>
          <label className="field-label" htmlFor="prep-our-team">
            Our Team (Optional)
          </label>
          <select
            id="prep-our-team"
            className="select-input"
            style={{ width: '100%' }}
            value={ourTeamKey}
            onChange={(e) => setOurTeamKey(e.target.value)}
          >
            <option value="">— Any / Scout Opponent Only —</option>
            {teams.map((t) => (
              <option key={t.entry_id} value={t.team_key}>
                {t.entry_name} ({t.school_name}) — {t.event_family}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="field-label" htmlFor="prep-opponent">
            Target Opponent
          </label>
          <select
            id="prep-opponent"
            className="select-input"
            style={{ width: '100%' }}
            value={opponentTeamKey}
            onChange={(e) => setOpponentTeamKey(e.target.value)}
          >
            <option value="">— Select Opponent —</option>
            {teams.map((t) => (
              <option key={t.entry_id} value={t.team_key}>
                #{t.rank} {t.entry_name} ({t.school_name}) [{t.wins}-{t.losses}]
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="field-label" htmlFor="prep-judge">
            Assigned Judge
          </label>
          <select
            id="prep-judge"
            className="select-input"
            style={{ width: '100%' }}
            value={judgeKey}
            onChange={(e) => setJudgeKey(e.target.value)}
          >
            <option value="">— Select Judge —</option>
            {judges.map((j) => (
              <option key={j.judge_id} value={j.judge_key}>
                {j.full_name} ({j.school_name}) [{j.rounds_judged} rds]
              </option>
            ))}
          </select>
        </div>
      </div>

      <div style={{ padding: '16px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)' }}>
        <div style={{ color: 'var(--ink-secondary)', fontSize: 13 }}>
          Combines opponent side splits, judge Aff/Neg skew, squirrel rate, and head-to-head history.
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {brief && (
            <button className="btn btn-secondary btn-sm" onClick={copyBrief}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? 'Copied' : 'Copy Markdown'}
            </button>
          )}
          <button className="btn btn-primary btn-sm" onClick={runBrief} disabled={loading}>
            {loading ? <Loader2 size={14} className="spin" /> : <Swords size={14} />}
            Generate Prep Brief
          </button>
        </div>
      </div>

      <div style={{ padding: 20 }}>
        {!brief ? (
          <div style={{ textAlign: 'center', padding: '32px 16px', color: 'var(--ink-muted)' }}>
            Select an opponent and/or judge above and click <strong>Generate Prep Brief</strong> to build a pre-round gameplan.
          </div>
        ) : (
          <div>
            <div className="section-title" style={{ marginTop: 0 }}>
              Strategic Gameplan
            </div>
            <ul className="rec-list">
              {brief.recommendations.map((rec, idx) => (
                <li key={idx} className="rec-item">
                  {rec}
                </li>
              ))}
            </ul>

            {brief.head_to_head?.length > 0 && (
              <>
                <div className="section-title">Direct Head-to-Head History</div>
                <div className="card">
                  <table>
                    <thead>
                      <tr>
                        <th>Tournament</th>
                        <th>Topic</th>
                        <th>Round</th>
                        <th>Judge</th>
                        <th>Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {brief.head_to_head.map((h, i) => (
                        <tr key={i}>
                          <td>{h.tourn_name}</td>
                          <td>{h.topic_label}</td>
                          <td className="mono">{h.round_name}</td>
                          <td>{h.judge_name}</td>
                          <td>
                            <span className={`badge ${h.won === 1 ? 'badge-aff' : 'badge-neg'}`}>
                              {h.won === 1 ? 'Win' : 'Loss'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
