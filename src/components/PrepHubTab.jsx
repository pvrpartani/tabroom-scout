import React, { useState, useMemo } from 'react';
import {
  Sparkles,
  FileText,
  Scale,
  Target,
  Loader2,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import AiMarkdown from './AiMarkdown.jsx';

const STYLES = [
  'Balanced',
  'Aff/Pro-Strong',
  'Neg/Con-Strong',
  'Progressive / Tech',
  'Traditional / Lay',
];

function scoreJudgeForStyle(j, style) {
  let score = 50;
  if (j.rounds_judged >= 8) score += 16;
  else if (j.rounds_judged >= 3) score += 8;
  else score -= 6;

  if (j.squirrel_rate != null) {
    if (j.squirrel_rate >= 40) score -= 22;
    else if (j.squirrel_rate >= 25) score -= 10;
    else if (j.panel_rounds >= 2 && j.squirrel_rate <= 10) score += 10;
  }

  if (j.avg_speaker_points != null) {
    if (j.avg_speaker_points >= 28.8) score += 6;
    else if (j.avg_speaker_points <= 27.5) score -= 6;
  }

  if (style === 'Aff/Pro-Strong') {
    if (j.aff_pct != null && j.aff_pct >= 60) score += 18;
    if (j.neg_pct != null && j.neg_pct >= 62) score -= 18;
  } else if (style === 'Neg/Con-Strong') {
    if (j.neg_pct != null && j.neg_pct >= 60) score += 18;
    if (j.aff_pct != null && j.aff_pct >= 62) score -= 18;
  } else if (style === 'Progressive / Tech') {
    if (j.rounds_judged >= 8) score += 12;
    if (j.rounds_judged === 0) score -= 15;
  } else if (style === 'Traditional / Lay') {
    if (j.bias_severity === 'balanced') score += 8;
    if (j.squirrel_rate != null && j.squirrel_rate >= 35) score -= 10;
  } else {
    if (j.bias_severity === 'balanced') score += 12;
    else if (j.bias_severity === 'aff' || j.bias_severity === 'neg') score -= 8;
  }

  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  let tier = 'Tier 2 · Solid';
  let badge = 'badge-a';
  if (clamped >= 70) {
    tier = 'Tier 1 · Top Pref';
    badge = 'badge-aff';
  } else if (clamped < 42) {
    tier = 'Tier 4 · Strike';
    badge = 'badge-neg';
  } else if (clamped < 55) {
    tier = 'Tier 3 · Caution';
    badge = 'badge-s';
  }

  return { pref_score: clamped, pref_tier: tier, pref_badge: badge };
}

export default function PrepHubTab({
  report,
  eventId,
  eventFamily,
  geminiApiKey,
  geminiModel,
  caselistToken,
  caselistConnected,
  onNeedKey,
  onNeedCaselist,
  onSelectTeam,
  onSelectJudge,
}) {
  const [ourSchool, setOurSchool] = useState('');
  const [teamStyle, setTeamStyle] = useState('Balanced');

  // Bulk OpenCaselist scan state
  const [bulkScanning, setBulkScanning] = useState(false);
  const [bulkSummary, setBulkSummary] = useState(null);
  const [bulkError, setBulkError] = useState('');

  // Gemini Case Meta state
  const [metaLoading, setMetaLoading] = useState(false);
  const [metaContent, setMetaContent] = useState('');
  const [metaInfo, setMetaInfo] = useState(null);
  const [metaError, setMetaError] = useState('');

  // Gemini Pref Sheet state
  const [prefLoading, setPrefLoading] = useState(false);
  const [prefContent, setPrefContent] = useState('');
  const [prefInfo, setPrefInfo] = useState(null);
  const [prefError, setPrefError] = useState('');

  const tournId = report.tournament.tourn_id;

  const prefRankedJudges = useMemo(() => {
    return report.judges
      .filter((j) => !ourSchool || j.school_name.toLowerCase() !== ourSchool.toLowerCase())
      .map((j) => ({ ...j, ...scoreJudgeForStyle(j, teamStyle) }))
      .sort((a, b) => b.pref_score - a.pref_score || b.rounds_judged - a.rounds_judged);
  }, [report.judges, ourSchool, teamStyle]);

  const priorityOpponents = useMemo(() => {
    return report.teams
      .filter((t) => !ourSchool || t.school_name.toLowerCase() !== ourSchool.toLowerCase())
      .slice(0, 15);
  }, [report.teams, ourSchool]);

  const estimatedBreak = useMemo(() => {
    const n = report.teams.length;
    if (n <= 16) return 'Top 4 (Semis) — likely 3–1 or 4–2';
    if (n <= 40) return 'Top 8 (Quarters) — likely 4–2 on high speaks';
    if (n <= 85) return 'Top 16 (Octos) — likely 4–2 (all/most)';
    return 'Top 32 (Doubles) — likely 4–2 on mid/high speaks';
  }, [report.teams.length]);

  async function runBulkScan() {
    if (!caselistConnected) {
      onNeedCaselist?.();
      return;
    }
    setBulkScanning(true);
    setBulkError('');
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (caselistToken) headers['x-caselist-token'] = caselistToken;
      const res = await fetch(`/api/tournaments/${tournId}/caselist/bulk`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          eventId: eventId ? Number(eventId) : null,
          eventFamily: eventFamily !== 'ALL' ? eventFamily : null,
          limit: 20,
        }),
      });
      const data = await res.json();
      if (!data.ok) {
        if ((data.error || '').toLowerCase().includes('not connected') || (data.error || '').toLowerCase().includes('expired')) {
          onNeedCaselist?.();
        }
        throw new Error(data.error || 'Bulk OpenCaselist scan failed.');
      }
      setBulkSummary(data.summary);
    } catch (err) {
      setBulkError(err.message);
    } finally {
      setBulkScanning(false);
    }
  }

  async function runCaseMeta(forceRefresh = false) {
    setMetaLoading(true);
    setMetaError('');
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (geminiApiKey) headers['x-gemini-api-key'] = geminiApiKey;
      if (geminiModel) headers['x-gemini-model'] = geminiModel;
      const res = await fetch(`/api/tournaments/${tournId}/ai/case-meta`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          eventId: eventId ? Number(eventId) : null,
          eventFamily: eventFamily !== 'ALL' ? eventFamily : null,
          forceRefresh,
        }),
      });
      const data = await res.json();
      if (!data.ok) {
        if ((data.error || '').toLowerCase().includes('api key')) onNeedKey?.();
        throw new Error(data.error || 'Case Meta AI failed.');
      }
      setMetaContent(data.content);
      setMetaInfo({ model: data.model, cached: data.cached, count: data.cases_count });
    } catch (err) {
      setMetaError(err.message);
    } finally {
      setMetaLoading(false);
    }
  }

  async function runPrefSheet(forceRefresh = false) {
    setPrefLoading(true);
    setPrefError('');
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (geminiApiKey) headers['x-gemini-api-key'] = geminiApiKey;
      if (geminiModel) headers['x-gemini-model'] = geminiModel;
      const res = await fetch(`/api/tournaments/${tournId}/ai/pref-sheet`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ teamStyle, ourSchool, forceRefresh }),
      });
      const data = await res.json();
      if (!data.ok) {
        if ((data.error || '').toLowerCase().includes('api key')) onNeedKey?.();
        throw new Error(data.error || 'Pref Sheet AI failed.');
      }
      setPrefContent(data.content);
      setPrefInfo({ model: data.model, cached: data.cached });
    } catch (err) {
      setPrefError(err.message);
    } finally {
      setPrefLoading(false);
    }
  }

  const archetypeEntries = Object.entries(report.judge_archetypes || {}).sort((a, b) => b[1] - a[1]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Team Context Bar */}
      <div className="card" style={{ padding: '16px 18px', display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', flex: 1 }}>
          <div style={{ minWidth: 220 }}>
            <label className="field-label" htmlFor="hub-school">
              Our School (Excludes Teammates &amp; Conflicts)
            </label>
            <select
              id="hub-school"
              className="select-input"
              style={{ width: '100%' }}
              value={ourSchool}
              onChange={(e) => setOurSchool(e.target.value)}
            >
              <option value="">— All Schools (No Exclusions) —</option>
              {(report.all_schools || []).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div style={{ minWidth: 200 }}>
            <label className="field-label" htmlFor="hub-style">
              Our Team Style (For Judge Prefs)
            </label>
            <select
              id="hub-style"
              className="select-input"
              style={{ width: '100%' }}
              value={teamStyle}
              onChange={(e) => setTeamStyle(e.target.value)}
            >
              {STYLES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mini-stat" style={{ minWidth: 240 }}>
          <div className="mini-stat-label">Estimated Elim Break Cutoff</div>
          <div style={{ fontWeight: 600, fontSize: 13, marginTop: 2 }}>{estimatedBreak}</div>
        </div>
      </div>

      {/* SECTION 1: TOURNAMENT CASE META MAP (BULK OPENCASELIST + GEMINI) */}
      <div className="card">
        <div className="ai-panel-header">
          <div className="ai-panel-title">
            <FileText size={16} />
            <span>1. Tournament Case Meta Map &amp; Master Blockfile (OpenCaselist + Gemini)</span>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-secondary btn-sm" onClick={runBulkScan} disabled={bulkScanning}>
              {bulkScanning ? <Loader2 size={13} className="spin" /> : <FileText size={13} />}
              {bulkScanning
                ? 'Scanning Top 20 Wikis...'
                : caselistConnected
                ? 'Scan Top 20 Teams on OpenCaselist'
                : 'Connect OpenCaselist to Scan'}
            </button>
            <button className="btn btn-primary btn-sm" onClick={() => runCaseMeta(false)} disabled={metaLoading}>
              {metaLoading ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
              {metaLoading ? 'Clustering Cases...' : 'Generate AI Case Meta Map'}
            </button>
          </div>
        </div>

        <div style={{ padding: 18 }}>
          {bulkError && <div className="alert alert-error">{bulkError}</div>}
          {metaError && <div className="alert alert-error">{metaError}</div>}

          {bulkSummary && (
            <div className="alert alert-info">
              <span>
                Scanned <strong>{bulkSummary.scanned}</strong> top LD/PF/CX teams → matched{' '}
                <strong>{bulkSummary.matched}</strong> OpenCaselist wikis ({bulkSummary.total_rounds} disclosed rounds,{' '}
                {bulkSummary.total_cites} cites). Click <strong>Generate AI Case Meta Map</strong> to cluster dominant arguments &amp; build your blockfile checklist!
              </span>
            </div>
          )}

          {metaContent && (
            <div style={{ marginBottom: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span className="sub-cell mono">
                  Synthesized from {metaInfo?.count} team wikis via {metaInfo?.model} {metaInfo?.cached ? '· cached' : '· live'}
                </span>
                <button className="btn btn-ghost btn-sm" onClick={() => runCaseMeta(true)} disabled={metaLoading}>
                  <RefreshCw size={12} /> Regenerate
                </button>
              </div>
              <AiMarkdown content={metaContent} />
            </div>
          )}

          {bulkSummary?.items?.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Team</th>
                    <th>Wiki</th>
                    <th>Disclosed</th>
                    <th>Sample Cases / Rounds</th>
                  </tr>
                </thead>
                <tbody>
                  {bulkSummary.items.map((item) => (
                    <tr key={item.team_key}>
                      <td>
                        <div className="primary-cell">
                          #{item.rank} {item.entry_name}
                        </div>
                        <div className="sub-cell">{item.school_name}</div>
                      </td>
                      <td>
                        <a href={item.wiki_url} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">
                          {item.caselist_slug} <ExternalLink size={11} />
                        </a>
                      </td>
                      <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                        {item.rounds_count} rds · {item.cites_count} cites
                      </td>
                      <td style={{ fontSize: 12.5 }}>
                        {item.cites.slice(0, 3).map((c) => c.title).join(' · ') ||
                          item.rounds.slice(0, 2).map((r) => `${r.side}: ${r.report?.slice(0, 60) || r.tournament}`).join(' | ') ||
                          '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!bulkSummary && !metaContent && (
            <div className="sub-cell" style={{ padding: '6px 2px' }}>
              Click <strong>Scan Top 20 Teams on OpenCaselist</strong> to pull disclosed cases across this tournament&apos;s top contenders, then click <strong>Generate AI Case Meta Map</strong> for a Master Blockfile checklist of the exact arguments dominating this field.
            </div>
          )}
        </div>
      </div>

      {/* SECTION 2: JUDGE POOL ARCHETYPES & PREF/STRIKE SHEET */}
      <div className="card">
        <div className="ai-panel-header">
          <div className="ai-panel-title">
            <Scale size={16} />
            <span>2. Judge Pool Archetypes &amp; Pref / Strike Sheet ({teamStyle})</span>
          </div>
          <button className="btn btn-primary btn-sm" onClick={() => runPrefSheet(false)} disabled={prefLoading}>
            {prefLoading ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
            {prefLoading ? 'Building Pref Strategy...' : 'Generate AI Pref & Strike Strategy'}
          </button>
        </div>

        <div style={{ padding: 18 }}>
          {/* Archetype Chips */}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
            {archetypeEntries.map(([name, count]) => (
              <div key={name} className="mini-stat" style={{ minWidth: 150, flex: '1 1 150px' }}>
                <div className="mini-stat-label">{name}</div>
                <div className="mini-stat-val">{count}</div>
              </div>
            ))}
          </div>

          {prefError && <div className="alert alert-error">{prefError}</div>}

          {prefContent && (
            <div className="ai-panel" style={{ marginBottom: 16 }}>
              <div className="ai-panel-body">
                <AiMarkdown content={prefContent} />
                {prefInfo && (
                  <div className="sub-cell mono" style={{ marginTop: 10 }}>
                    Generated by {prefInfo.model} {prefInfo.cached ? '· cached' : '· live'}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Pref Tier</th>
                  <th>Judge / School</th>
                  <th>Archetype</th>
                  <th>Rds</th>
                  <th>Aff / Neg</th>
                  <th>Squirrel</th>
                  <th>Fit Score</th>
                </tr>
              </thead>
              <tbody>
                {prefRankedJudges.slice(0, 25).map((j) => (
                  <tr key={j.judge_id} className="clickable" onClick={() => onSelectJudge(j)}>
                    <td>
                      <span className={`badge ${j.pref_badge}`}>{j.pref_tier}</span>
                    </td>
                    <td>
                      <div className="primary-cell">{j.full_name}</div>
                      <div className="sub-cell">{j.school_name}</div>
                    </td>
                    <td>
                      <span className="event-chip">{j.archetype}</span>
                    </td>
                    <td className="mono">{j.rounds_judged}</td>
                    <td className="mono" style={{ fontSize: 12 }}>
                      {j.decided_rounds > 0 ? `${j.aff_pct}% / ${j.neg_pct}%` : '—'}
                    </td>
                    <td className="mono">{j.squirrel_rate != null ? `${j.squirrel_rate}%` : '—'}</td>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {j.pref_score}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* SECTION 3: PRIORITY OPPONENT TARGETS */}
      <div className="card">
        <div className="ai-panel-header">
          <div className="ai-panel-title">
            <Target size={16} />
            <span>3. Priority Opponents to Prep First {ourSchool ? `(Excluding ${ourSchool})` : ''}</span>
          </div>
          <span className="sub-cell">Click any opponent to load OpenCaselist cases &amp; draft Frontline Blocks</span>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Rank</th>
                <th>Opponent</th>
                <th>Event</th>
                <th>W–L</th>
                <th>Aff / Neg</th>
                <th>Power</th>
                <th>Tier</th>
              </tr>
            </thead>
            <tbody>
              {priorityOpponents.map((t) => (
                <tr key={t.entry_id} className="clickable" onClick={() => onSelectTeam(t)}>
                  <td className="mono" style={{ color: 'var(--ink-muted)' }}>
                    #{t.rank}
                  </td>
                  <td>
                    <div className="primary-cell">{t.entry_name}</div>
                    <div className="sub-cell">{t.school_name}</div>
                  </td>
                  <td>
                    <span className="event-chip">{t.event_family}</span>
                  </td>
                  <td className="mono">
                    {t.wins}–{t.losses}
                  </td>
                  <td className="mono" style={{ fontSize: 12 }}>
                    <span style={{ color: 'var(--aff)' }}>{t.aff_win_rate != null ? `${t.aff_win_rate}%` : '—'}</span>
                    {' / '}
                    <span style={{ color: 'var(--neg)' }}>{t.neg_win_rate != null ? `${t.neg_win_rate}%` : '—'}</span>
                  </td>
                  <td className="mono" style={{ fontWeight: 600 }}>
                    {t.power_score}
                  </td>
                  <td>
                    <span className={`badge badge-${t.tier === 'Unscouted' ? 'new' : t.tier.toLowerCase()}`}>
                      {t.tier}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
