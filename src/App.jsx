import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  RefreshCw,
  Download,
  Layers,
  Compass,
  Users,
  Scale,
  BookOpen,
  Swords,
  Loader2,
  ExternalLink,
  Trash2,
  ArrowUpDown,
  Sparkles,
  FileText,
  Target,
} from 'lucide-react';
import TeamDrawer from './components/TeamDrawer.jsx';
import JudgeDrawer from './components/JudgeDrawer.jsx';
import PrepBriefTab from './components/PrepBriefTab.jsx';
import PrepHubTab from './components/PrepHubTab.jsx';
import BatchModal from './components/BatchModal.jsx';
import AiMarkdown from './components/AiMarkdown.jsx';
import AiKeyModal from './components/AiKeyModal.jsx';
import CaselistModal from './components/CaselistModal.jsx';
import CaseSearchModal from './components/CaseSearchModal.jsx';

export default function App() {
  const [urlInput, setUrlInput] = useState('');
  const [ingesting, setIngesting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [tournaments, setTournaments] = useState([]);
  const [dbSummary, setDbSummary] = useState({ tournaments: 0, teams: 0, judges: 0, ballots: 0 });
  const [selectedTournId, setSelectedTournId] = useState(null);

  const [report, setReport] = useState(null);
  const [loadingReport, setLoadingReport] = useState(false);

  const [activeTab, setActiveTab] = useState('teams');
  const [eventFamily, setEventFamily] = useState('ALL');
  const [eventId, setEventId] = useState('');
  const [historyFormat, setHistoryFormat] = useState('ALL');
  const [search, setSearch] = useState('');

  const [teamSort, setTeamSort] = useState({ key: 'power_score', dir: 'desc' });
  const [judgeSort, setJudgeSort] = useState({ key: 'rounds_judged', dir: 'desc' });

  const [selectedTeam, setSelectedTeam] = useState(null);
  const [selectedJudge, setSelectedJudge] = useState(null);
  const [modalMode, setModalMode] = useState(null); // 'batch' | 'discover' | null

  const [geminiApiKey, setGeminiApiKey] = useState(() => localStorage.getItem('tabroom_scout_gemini_key') || '');
  const [geminiModel, setGeminiModel] = useState(() => localStorage.getItem('tabroom_scout_gemini_model') || 'gemini-3.8-flash');
  const [aiStatus, setAiStatus] = useState({ configured: false, server_configured: false, model: 'gemini-3.8-flash', default_model: 'gemini-3.8-flash', available_models: [] });
  const [showAiModal, setShowAiModal] = useState(false);

  const [caselistToken, setCaselistToken] = useState(() => localStorage.getItem('tabroom_scout_caselist_token') || '');
  const [caselistStatus, setCaselistStatus] = useState({ configured: false, server_configured: false });
  const [showCaselistModal, setShowCaselistModal] = useState(false);
  const [showCaseSearch, setShowCaseSearch] = useState(false);

  const [aiOverview, setAiOverview] = useState('');
  const [aiOverviewMeta, setAiOverviewMeta] = useState(null);
  const [aiOverviewLoading, setAiOverviewLoading] = useState(false);
  const [aiOverviewError, setAiOverviewError] = useState('');
  const [autoScouting, setAutoScouting] = useState(false);

  const [seasonSync, setSeasonSync] = useState({
    running: false,
    ingested: 0,
    total: 0,
    remaining: 0,
    lastCrawled: '',
    cancelled: false,
  });
  const seasonSyncRunningRef = useRef(false);
  const seasonSyncCancelRef = useRef(false);
  const selectedTournIdRef = useRef(selectedTournId);
  const eventFamilyRef = useRef(eventFamily);
  const eventIdRef = useRef(eventId);
  const historyFormatRef = useRef(historyFormat);

  selectedTournIdRef.current = selectedTournId;
  eventFamilyRef.current = eventFamily;
  eventIdRef.current = eventId;
  historyFormatRef.current = historyFormat;

  function cancelSeasonSync() {
    seasonSyncCancelRef.current = true;
    setSeasonSync((prev) => ({ ...prev, running: false, cancelled: true }));
  }

  async function runSeasonSync(excludeId = null, forceResume = false) {
    if (seasonSyncRunningRef.current) return;
    if (seasonSyncCancelRef.current && !forceResume) return;

    try {
      const statusRes = await fetch('/api/season/status');
      const statusData = await statusRes.json();
      if (!statusData.ok) return;

      if (statusData.done) {
        setSeasonSync({
          running: false,
          ingested: statusData.ingested,
          total: statusData.total,
          remaining: 0,
          lastCrawled: '',
          cancelled: false,
        });
        return;
      }

      seasonSyncRunningRef.current = true;
      seasonSyncCancelRef.current = false;
      setSeasonSync({
        running: true,
        ingested: statusData.ingested,
        total: statusData.total,
        remaining: statusData.remaining,
        lastCrawled: 'Scanning 2026–27 Tabroom season tournaments...',
        cancelled: false,
      });

      const failedIds = [];
      while (!seasonSyncCancelRef.current) {
        const res = await fetch('/api/season/sync-batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            batchSize: 3,
            excludeTournId: excludeId || selectedTournIdRef.current || null,
            skipIds: failedIds,
          }),
        });
        const data = await res.json();
        if (!data.ok) break;

        for (const f of data.failed || []) {
          if (f.tourn_id) failedIds.push(f.tourn_id);
        }

        const justCrawled = (data.crawled || []).map((c) => c.name).join(', ');
        if (data.summary) setDbSummary(data.summary);

        setSeasonSync({
          running: !data.done && !seasonSyncCancelRef.current,
          ingested: data.ingested,
          total: data.total,
          remaining: data.remaining,
          lastCrawled: justCrawled || 'Updating season database...',
          cancelled: seasonSyncCancelRef.current,
        });

        // Quietly refresh tournament list & active report so W-L, Power, Tier, and Judge Verdicts update live
        await loadTournaments(selectedTournIdRef.current);
        if (selectedTournIdRef.current) {
          await loadReport(
            selectedTournIdRef.current,
            eventFamilyRef.current,
            eventIdRef.current,
            historyFormatRef.current,
            true
          );
        }

        if (data.done || ((data.crawled || []).length === 0 && (data.failed || []).length === 0)) {
          break;
        }
      }
    } catch {
      // Fail quietly so UI remains usable
    } finally {
      seasonSyncRunningRef.current = false;
      setSeasonSync((prev) => ({ ...prev, running: false }));
    }
  }

  async function runAutoScout() {
    if (!selectedTournId) return;
    setAutoScouting(true);
    setError('');
    setNotice('');
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (caselistToken) headers['x-caselist-token'] = caselistToken;
      const res = await fetch(`/api/tournaments/${selectedTournId}/auto-scout`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          eventId: eventId ? Number(eventId) : null,
          eventFamily: eventFamily !== 'ALL' ? eventFamily : null,
          teamLimit: 15,
          maxPastTourns: 10,
        }),
      });
      const data = await res.json();
      if (!data.ok) {
        throw new Error(data.error || 'Auto-scout failed.');
      }
      await loadTournaments(selectedTournId);
      await loadReport(selectedTournId, eventFamily, eventId, historyFormat, true);
      const pastNames = (data.past_tournaments_crawled || []).map((p) => p.name).slice(0, 4).join(', ');
      const clPart = data.caselist_matched > 0 ? ` + matched ${data.caselist_matched} OpenCaselist wikis` : '';
      setNotice(
        `Auto-Scout complete! Crawled ${data.past_tournaments_crawled.length} past circuit tournament(s)${pastNames ? ` (${pastNames}${data.past_tournaments_crawled.length > 4 ? '…' : ''})` : ''}${clPart}. Now showing past records for ${data.summary.scouted_entries}/${data.summary.total_entries} teams and ${data.summary.scouted_judges}/${data.summary.total_judges} judges!`
      );
      // Also finish syncing any remaining 2026-27 season tournaments in the background
      runSeasonSync(selectedTournId, true);
    } catch (err) {
      setError(err.message);
    } finally {
      setAutoScouting(false);
    }
  }

  async function loadCaselistStatus(tokOverride = caselistToken) {
    try {
      const headers = tokOverride ? { 'x-caselist-token': tokOverride } : {};
      const res = await fetch('/api/caselist/status', { headers });
      const data = await res.json();
      if (data.ok) setCaselistStatus(data);
    } catch {
      // ignore
    }
  }

  function saveCaselistToken(nextToken) {
    setCaselistToken(nextToken);
    if (nextToken) localStorage.setItem('tabroom_scout_caselist_token', nextToken);
    else localStorage.removeItem('tabroom_scout_caselist_token');
    loadCaselistStatus(nextToken);
  }

  async function loadAiStatus(keyOverride = geminiApiKey, modelOverride = geminiModel) {
    try {
      const headers = {};
      if (keyOverride) headers['x-gemini-api-key'] = keyOverride;
      if (modelOverride) headers['x-gemini-model'] = modelOverride;
      const res = await fetch('/api/ai/status', { headers });
      const data = await res.json();
      if (data.ok) setAiStatus(data);
    } catch {
      // ignore
    }
  }

  function saveGeminiSettings(nextKey, nextModel) {
    setGeminiApiKey(nextKey);
    if (nextKey) localStorage.setItem('tabroom_scout_gemini_key', nextKey);
    else localStorage.removeItem('tabroom_scout_gemini_key');
    if (nextModel) {
      setGeminiModel(nextModel);
      localStorage.setItem('tabroom_scout_gemini_model', nextModel);
    }
    loadAiStatus(nextKey, nextModel || geminiModel);
  }

  async function runAiOverview(forceRefresh = false) {
    if (!selectedTournId) return;
    setAiOverviewLoading(true);
    setAiOverviewError('');
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (geminiApiKey) headers['x-gemini-api-key'] = geminiApiKey;
      if (geminiModel) headers['x-gemini-model'] = geminiModel;
      if (caselistToken) headers['x-caselist-token'] = caselistToken;
      const res = await fetch(`/api/tournaments/${selectedTournId}/ai/overview`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          eventId: eventId ? Number(eventId) : null,
          eventFamily: eventFamily !== 'ALL' ? eventFamily : null,
          historyFormat,
          search: search.trim(),
          forceRefresh,
        }),
      });
      const data = await res.json();
      if (!data.ok) {
        if ((data.error || '').toLowerCase().includes('api key')) setShowAiModal(true);
        throw new Error(data.error || 'Gemini AI analysis failed.');
      }
      setAiOverview(data.content);
      setAiOverviewMeta({ model: data.model, cached: data.cached, caselist_teams_used: data.caselist_teams_used || 0 });
    } catch (err) {
      setAiOverviewError(err.message);
    } finally {
      setAiOverviewLoading(false);
    }
  }

  async function loadTournaments(selectId = null) {
    const res = await fetch('/api/tournaments');
    const data = await res.json();
    setTournaments(data.tournaments || []);
    setDbSummary(data.summary || { tournaments: 0, teams: 0, judges: 0, ballots: 0 });
    if (selectId) {
      setSelectedTournId(selectId);
    } else if (!selectedTournId && data.tournaments?.length > 0) {
      setSelectedTournId(data.tournaments[0].tourn_id);
    }
  }

  async function loadReport(tid, fam = eventFamily, evId = eventId, histFmt = historyFormat, quiet = false) {
    if (!tid) return;
    if (!quiet) {
      setLoadingReport(true);
      setError('');
      setAiOverview('');
      setAiOverviewMeta(null);
      setAiOverviewError('');
    }
    try {
      const qs = new URLSearchParams();
      if (evId) qs.set('eventId', evId);
      else if (fam && fam !== 'ALL') qs.set('eventFamily', fam);
      if (histFmt && histFmt !== 'ALL') qs.set('historyFormat', histFmt);
      const res = await fetch(`/api/tournaments/${tid}/report?${qs.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load report');
      setReport(data);
      if (data.db_summary) setDbSummary(data.db_summary);
    } catch (err) {
      if (!quiet) setError(err.message);
    } finally {
      if (!quiet) setLoadingReport(false);
    }
  }

  useEffect(() => {
    loadTournaments();
    loadAiStatus();
    loadCaselistStatus();
  }, []);

  useEffect(() => {
    if (selectedTournId) {
      loadReport(selectedTournId, eventFamily, eventId, historyFormat);
    } else {
      setReport(null);
    }
  }, [selectedTournId, eventFamily, eventId, historyFormat]);

  // Automatically scan all current 2026-27 season tournaments by default when viewing a tournament
  useEffect(() => {
    if (selectedTournId) {
      runSeasonSync(selectedTournId, false);
    }
  }, [selectedTournId]);

  async function handleIngest(e, overrideUrl = null, forceRefresh = false) {
    if (e) e.preventDefault();
    const target = (overrideUrl ?? urlInput).trim();
    if (!target) return;

    setIngesting(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/tournaments/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: target, forceRefresh }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Failed to analyze Tabroom link.');

      setUrlInput('');
      setEventFamily('ALL');
      setEventId(data.event_id ? String(data.event_id) : '');
      await loadTournaments(data.tourn_id);
      if (data.tourn_id === selectedTournId) {
        await loadReport(data.tourn_id, 'ALL', data.event_id ? String(data.event_id) : '');
      }
      setNotice(
        `${data.cached ? 'Loaded cached' : 'Crawled & indexed'} "${data.tournament.name}" (${data.tournament.entry_count} debate entries, ${data.tournament.judge_count} judges, ${data.tournament.ballot_count} ballots).`
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setIngesting(false);
    }
  }

  async function handleDeleteTournament(tid) {
    await fetch(`/api/tournaments/${tid}`, { method: 'DELETE' });
    const nextList = tournaments.filter((t) => t.tourn_id !== tid);
    setTournaments(nextList);
    if (selectedTournId === tid) {
      setSelectedTournId(nextList[0]?.tourn_id || null);
    }
    loadTournaments();
  }

  const eventFamilies = useMemo(() => {
    if (!report?.events) return [];
    return [...new Set(report.events.map((e) => e.event_family))];
  }, [report]);

  const filteredTeams = useMemo(() => {
    if (!report?.teams) return [];
    const q = search.trim().toLowerCase();
    const list = q
      ? report.teams.filter(
          (t) =>
            t.entry_name.toLowerCase().includes(q) ||
            t.school_name.toLowerCase().includes(q) ||
            (t.entry_code || '').toLowerCase().includes(q) ||
            t.event_name.toLowerCase().includes(q)
        )
      : [...report.teams];

    const { key, dir } = teamSort;
    list.sort((a, b) => {
      const av = a[key] ?? -999;
      const bv = b[key] ?? -999;
      if (typeof av === 'string') return dir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
      return dir === 'asc' ? av - bv : bv - av;
    });
    return list;
  }, [report, search, teamSort]);

  const filteredJudges = useMemo(() => {
    if (!report?.judges) return [];
    const q = search.trim().toLowerCase();
    const list = q
      ? report.judges.filter(
          (j) =>
            j.full_name.toLowerCase().includes(q) ||
            j.school_name.toLowerCase().includes(q) ||
            (j.category_name || '').toLowerCase().includes(q) ||
            (j.bias_label || '').toLowerCase().includes(q)
        )
      : [...report.judges];

    const { key, dir } = judgeSort;
    list.sort((a, b) => {
      const av = a[key] ?? -999;
      const bv = b[key] ?? -999;
      if (typeof av === 'string') return dir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
      return dir === 'asc' ? av - bv : bv - av;
    });
    return list;
  }, [report, search, judgeSort]);

  function toggleTeamSort(key) {
    setTeamSort((prev) => ({ key, dir: prev.key === key && prev.dir === 'desc' ? 'asc' : 'desc' }));
  }

  function toggleJudgeSort(key) {
    setJudgeSort((prev) => ({ key, dir: prev.key === key && prev.dir === 'desc' ? 'asc' : 'desc' }));
  }

  return (
    <div>
      {/* Sticky Top Command Bar */}
      <header className="topbar">
        <div className="topbar-inner">
          <button
            type="button"
            className="brand brand-btn"
            onClick={() => {
              setSelectedTournId(null);
              setReport(null);
              setUrlInput('');
              setSearch('');
              setEventFamily('ALL');
              setEventId('');
              setHistoryFormat('ALL');
              setActiveTab('teams');
              setError('');
              setNotice('');
              setAiOverview('');
              setAiOverviewMeta(null);
              setAiOverviewError('');
              setSelectedTeam(null);
              setSelectedJudge(null);
            }}
            title="Start afresh"
          >
            <div className="brand-mark">TBS</div>
            <div style={{ textAlign: 'left' }}>
              <div className="brand-title">Tabroom Scout</div>
              <div className="brand-sub">High School Debate &amp; Judge Intelligence</div>
            </div>
          </button>

          <form className="ingest-form" onSubmit={handleIngest}>
            <input
              id="tabroom-url-input"
              type="text"
              className="ingest-input"
              placeholder="Paste Tabroom competition link or tourn_id (e.g. 40829 or 30082)..."
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
            />
            <button id="analyze-btn" type="submit" className="btn btn-primary" disabled={ingesting || !urlInput.trim()}>
              {ingesting ? <Loader2 size={15} className="spin" /> : <Search size={15} />}
              {ingesting ? 'Crawling...' : 'Analyze'}
            </button>
          </form>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button id="gemini-settings-btn" className="btn btn-secondary" onClick={() => setShowAiModal(true)}>
              <span className={`ai-dot ${aiStatus.configured ? 'ai-dot-on' : 'ai-dot-off'}`} />
              <Sparkles size={14} /> {aiStatus.configured ? 'Gemini AI' : 'Set Gemini Key'}
            </button>
            <button id="caselist-btn" className="btn btn-secondary" onClick={() => setShowCaselistModal(true)}>
              <span className={`ai-dot ${caselistStatus.configured ? 'ai-dot-on' : 'ai-dot-off'}`} />
              <FileText size={14} /> OpenCaselist
            </button>
            <button id="case-search-btn" className="btn btn-secondary" onClick={() => setShowCaseSearch(true)}>
              <Search size={14} /> AI Case Search
            </button>
            <button id="batch-crawl-btn" className="btn btn-secondary" onClick={() => setModalMode('batch')}>
              <Layers size={15} /> Batch Crawl
            </button>
            <button id="discover-btn" className="btn btn-secondary" onClick={() => setModalMode('discover')}>
              <Compass size={15} /> Discover
            </button>
          </div>
        </div>
      </header>

      <main className="container">
        {error && (
          <div className="alert alert-error">
            <span>{error}</span>
            <button className="btn btn-ghost btn-sm" onClick={() => setError('')}>
              Dismiss
            </button>
          </div>
        )}

        {notice && (
          <div className="alert alert-info">
            <span>{notice}</span>
            <button className="btn btn-ghost btn-sm" onClick={() => setNotice('')}>
              Dismiss
            </button>
          </div>
        )}

        {seasonSync.running && seasonSync.total > 0 && (
          <div className="alert alert-info" style={{ flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: '1 1 320px', minWidth: 0 }}>
              <Loader2 size={15} className="spin" style={{ flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>
                  Auto-syncing 2026–27 season history: {seasonSync.ingested} / {seasonSync.total} tournaments
                </div>
                <div className="sub-cell" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {seasonSync.lastCrawled ? `Synced: ${seasonSync.lastCrawled}` : 'Scanning past Tabroom records & judge ballots...'}
                </div>
                <div style={{ height: 4, background: 'rgba(15, 23, 42, 0.12)', borderRadius: 99, marginTop: 6, overflow: 'hidden' }}>
                  <div
                    style={{
                      height: '100%',
                      width: `${Math.round((seasonSync.ingested / Math.max(seasonSync.total, 1)) * 100)}%`,
                      background: 'var(--navy)',
                      transition: 'width 0.3s ease',
                    }}
                  />
                </div>
              </div>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={cancelSeasonSync}>
              Pause
            </button>
          </div>
        )}

        {!seasonSync.running && seasonSync.cancelled && seasonSync.remaining > 0 && (
          <div className="alert alert-info">
            <span>
              2026–27 season sync paused ({seasonSync.ingested} / {seasonSync.total} tournaments loaded).
            </span>
            <button className="btn btn-secondary btn-sm" onClick={() => runSeasonSync(selectedTournId, true)}>
              Resume Sync ({seasonSync.remaining} left)
            </button>
          </div>
        )}

        {/* Indexed Tournaments Switcher Bar */}
        {tournaments.length > 0 && (
          <div className="db-bar">
            <div className="tourn-pills">
              {tournaments.map((t) => (
                <button
                  key={t.tourn_id}
                  className={`tourn-pill ${t.tourn_id === selectedTournId ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedTournId(t.tourn_id);
                    setEventFamily('ALL');
                    setEventId('');
                  }}
                >
                  <span>{t.name}</span>
                  <span className="mono" style={{ opacity: 0.72, fontSize: 11 }}>
                    #{t.tourn_id}
                  </span>
                </button>
              ))}
            </div>
            <div className="db-meta">
              <span>{dbSummary.tournaments} tourns</span>
              <span>·</span>
              <span>{dbSummary.teams} teams</span>
              <span>·</span>
              <span>{dbSummary.judges} judges</span>
              <span>·</span>
              <span>{dbSummary.ballots} ballots</span>
            </div>
          </div>
        )}

        {/* Empty State */}
        {!selectedTournId && !loadingReport && (
          <section className="empty-hero">
            <h1>Scout every team and judge before round one.</h1>
            <p>
              Paste any Tabroom.com tournament link above to crawl entries, rank competing teams by win/loss history and speaker points, and analyze every judge&apos;s voting bias and past verdicts by debate topic.
            </p>
            <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
              <button className="btn btn-primary" onClick={() => setModalMode('discover')}>
                <Compass size={15} /> Browse Live Tabroom Tournaments
              </button>
              <button className="btn btn-secondary" onClick={() => setModalMode('batch')}>
                <Layers size={15} /> Batch Crawl Past Circuit Competitions
              </button>
              <button className="btn btn-secondary" onClick={() => setShowCaseSearch(true)}>
                <Sparkles size={15} /> AI Case Search (OpenCaselist)
              </button>
            </div>
            <div className="sample-list">
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => handleIngest(null, '30082')}
                disabled={ingesting}
              >
                Try sample: IDC Varsity State (#30082)
              </button>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => handleIngest(null, '40829')}
                disabled={ingesting}
              >
                Try sample: Regent Legacy Invitational (#40829)
              </button>
            </div>
          </section>
        )}

        {/* Active Tournament Report */}
        {loadingReport && (
          <div style={{ textAlign: 'center', padding: 64, color: 'var(--ink-muted)' }}>
            <Loader2 size={26} className="spin" />
            <div style={{ marginTop: 10 }}>Computing team rankings &amp; judge verdict analytics...</div>
          </div>
        )}

        {report && !loadingReport && (
          <>
            <div className="tourn-header">
              <div>
                <h1>{report.tournament.name}</h1>
                <div className="tourn-sub">
                  <span>
                    {report.tournament.start_date || 'Date TBD'}
                    {report.tournament.end_date && report.tournament.end_date !== report.tournament.start_date
                      ? ` → ${report.tournament.end_date}`
                      : ''}
                  </span>
                  {(report.tournament.city || report.tournament.state) && (
                    <span>{[report.tournament.city, report.tournament.state].filter(Boolean).join(', ')}</span>
                  )}
                  <a
                    href={report.tournament.source_url}
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: 'var(--navy)', display: 'inline-flex', alignItems: 'center', gap: 4, textDecoration: 'none', fontWeight: 500 }}
                  >
                    Open on Tabroom <ExternalLink size={12} />
                  </a>
                </div>
              </div>

              <div className="tourn-actions">
                <button
                  id="auto-scout-btn"
                  className="btn btn-primary btn-sm"
                  onClick={runAutoScout}
                  disabled={autoScouting || ingesting}
                >
                  {autoScouting ? <Loader2 size={13} className="spin" /> : <Target size={13} />}
                  {autoScouting ? 'Auto-Scouting Past Season...' : 'Auto-Scout Past Records & Cases'}
                </button>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => handleIngest(null, String(report.tournament.tourn_id), true)}
                  disabled={ingesting || autoScouting}
                >
                  <RefreshCw size={13} className={ingesting ? 'spin' : ''} /> Refresh
                </button>
                <a
                  className="btn btn-secondary btn-sm"
                  href={`/api/tournaments/${report.tournament.tourn_id}/export?${new URLSearchParams(
                    eventId ? { eventId } : eventFamily !== 'ALL' ? { eventFamily } : {}
                  ).toString()}`}
                  style={{ textDecoration: 'none' }}
                >
                  <Download size={13} /> Export Report (.md)
                </a>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => handleDeleteTournament(report.tournament.tourn_id)}
                  title="Remove from local database"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>

            {/* KPI Strip */}
            <section className="kpi-grid">
              <div className="kpi-card">
                <div className="kpi-label">Debate Entries</div>
                <div className="kpi-value">{report.summary.total_entries}</div>
                <div className="kpi-foot">
                  {report.summary.scouted_entries} with recorded W–L history
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Judge Pool</div>
                <div className="kpi-value">{report.summary.total_judges}</div>
                <div className="kpi-foot">
                  {report.summary.scouted_judges} with recorded ballot verdicts
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Top Threats (S / A Tier)</div>
                <div className="kpi-value">
                  {report.summary.s_tier_count} <span style={{ color: 'var(--ink-muted)', fontSize: 18 }}>/ {report.summary.a_tier_count}</span>
                </div>
                <div className="kpi-foot">
                  Avg scouted power: {report.summary.avg_field_power ?? '—'}
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Schools Competing</div>
                <div className="kpi-value">{report.summary.schools_count}</div>
                <div className="kpi-foot">
                  Across {report.events.length} debate event{report.events.length === 1 ? '' : 's'}
                </div>
              </div>
            </section>

            {/* Gemini AI Executive Tournament Brief */}
            <section className="ai-panel">
              <div className="ai-panel-header">
                <div className="ai-panel-title">
                  <Sparkles size={16} />
                  <span>Gemini AI Coach — Executive Tournament Scouting Brief</span>
                  <span className="event-chip">
                    {eventId
                      ? report.events.find((e) => String(e.event_id) === String(eventId))?.name || 'Filtered Division'
                      : eventFamily !== 'ALL'
                      ? `${eventFamily} Only`
                      : 'All Debate'}
                    {historyFormat !== 'ALL' ? ` · ${historyFormat} Hist` : ''}
                    {search.trim() ? ` · "${search.trim()}" (${filteredTeams.length})` : ` (${filteredTeams.length})`}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  {aiOverview && (
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => runAiOverview(true)}
                      disabled={aiOverviewLoading}
                    >
                      <RefreshCw size={12} className={aiOverviewLoading ? 'spin' : ''} /> Regenerate
                    </button>
                  )}
                  <button
                    id="ai-overview-btn"
                    className="btn btn-primary btn-sm"
                    onClick={() => runAiOverview(false)}
                    disabled={aiOverviewLoading}
                  >
                    {aiOverviewLoading ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
                    {aiOverviewLoading
                      ? 'Analyzing Field & Judges...'
                      : aiOverview
                      ? 'Refresh Brief'
                      : 'Generate AI Scouting Brief'}
                  </button>
                </div>
              </div>
              {(aiOverviewError || aiOverview) && (
                <div className="ai-panel-body">
                  {aiOverviewError && (
                    <div className="alert alert-error" style={{ marginBottom: 0 }}>
                      <span>{aiOverviewError}</span>
                      <button className="btn btn-secondary btn-sm" onClick={() => setShowAiModal(true)}>
                        Configure Gemini Key
                      </button>
                    </div>
                  )}
                  {aiOverview && (
                    <>
                      <AiMarkdown content={aiOverview} />
                      {aiOverviewMeta && (
                        <div className="sub-cell mono" style={{ marginTop: 12 }}>
                          Generated by Google {aiOverviewMeta.model} {aiOverviewMeta.cached ? '· cached in SQLite' : '· live analysis'}
                          {aiOverviewMeta.caselist_teams_used > 0
                            ? ` · enriched with ${aiOverviewMeta.caselist_teams_used} OpenCaselist team wiki(s)`
                            : ''}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </section>

            {/* Tabs & Filters */}
            <div className="controls-row">
              <div className="tabs" role="tablist">
                <button
                  className={`tab-btn ${activeTab === 'teams' ? 'active' : ''}`}
                  onClick={() => setActiveTab('teams')}
                >
                  <Users size={14} /> Teams ({filteredTeams.length})
                </button>
                <button
                  className={`tab-btn ${activeTab === 'judges' ? 'active' : ''}`}
                  onClick={() => setActiveTab('judges')}
                >
                  <Scale size={14} /> Judges ({filteredJudges.length})
                </button>
                <button
                  className={`tab-btn ${activeTab === 'topics' ? 'active' : ''}`}
                  onClick={() => setActiveTab('topics')}
                >
                  <BookOpen size={14} /> Topics &amp; Schools
                </button>
                <button
                  className={`tab-btn ${activeTab === 'hub' ? 'active' : ''}`}
                  onClick={() => setActiveTab('hub')}
                >
                  <Target size={14} /> Student Prep Hub
                </button>
                <button
                  className={`tab-btn ${activeTab === 'prep' ? 'active' : ''}`}
                  onClick={() => setActiveTab('prep')}
                >
                  <Swords size={14} /> Matchup Brief
                </button>
              </div>

              <div className="filters-group">
                {(activeTab === 'teams' || activeTab === 'judges') && (
                  <input
                    type="text"
                    className="search-input"
                    placeholder={activeTab === 'teams' ? 'Filter team, school, code...' : 'Filter judge, school, bias...'}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                )}

                <select
                  id="history-format-select"
                  className="select-input"
                  value={historyFormat}
                  onChange={(e) => setHistoryFormat(e.target.value)}
                  title="Filter past W-L, judge verdicts, and analytics by debate type"
                >
                  <option value="ALL">Past History: All Formats</option>
                  <option value="LD">Past History: LD Only</option>
                  <option value="PF">Past History: PF Only</option>
                  <option value="CX">Past History: Policy (CX) Only</option>
                  <option value="Congress">Past History: Congress Only</option>
                  <option value="WSD">Past History: World Schools Only</option>
                  <option value="Parli">Past History: Parli Only</option>
                </select>

                {eventFamilies.length > 1 && (
                  <select
                    className="select-input"
                    value={eventFamily}
                    onChange={(e) => {
                      setEventFamily(e.target.value);
                      setEventId('');
                    }}
                  >
                    <option value="ALL">Entries: All Formats</option>
                    {eventFamilies.map((f) => (
                      <option key={f} value={f}>
                        Entries: {f}
                      </option>
                    ))}
                  </select>
                )}

                {report.events.length > 1 && (
                  <select
                    className="select-input"
                    value={eventId}
                    onChange={(e) => setEventId(e.target.value)}
                  >
                    <option value="">All Divisions</option>
                    {report.events.map((ev) => (
                      <option key={ev.event_id} value={ev.event_id}>
                        {ev.name} ({ev.entry_count})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {/* TAB 1: TEAM RANKINGS */}
            {activeTab === 'teams' && (
              <>
                {report.summary.scouted_entries === 0 && report.summary.total_entries > 0 && (
                  <div className="alert alert-info" style={{ marginBottom: 14 }}>
                    <span>
                      <strong>Upcoming tournament — no past records loaded yet.</strong> All W–L, Past Comps, Win %, Aff/Neg, Avg Pts, and Power stats come from prior tournaments. Click{' '}
                      <strong>Auto-Scout Past Records &amp; Cases</strong> to automatically pull this season&apos;s past circuit tournaments &amp; OpenCaselist cases.
                    </span>
                    <button className="btn btn-primary btn-sm" onClick={runAutoScout} disabled={autoScouting}>
                      {autoScouting ? <Loader2 size={13} className="spin" /> : <Target size={13} />}
                      {autoScouting ? 'Auto-Scouting...' : 'Auto-Scout Now'}
                    </button>
                  </div>
                )}
                <div className="card">
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th className="sortable" onClick={() => toggleTeamSort('rank')}>
                            Rank <ArrowUpDown size={11} />
                          </th>
                          <th className="sortable" onClick={() => toggleTeamSort('entry_name')}>
                            Team / School <ArrowUpDown size={11} />
                          </th>
                          <th>Event</th>
                          <th className="sortable" onClick={() => toggleTeamSort('tournaments_count')}>
                            Past Comps <ArrowUpDown size={11} />
                          </th>
                          <th className="sortable" onClick={() => toggleTeamSort('wins')}>
                            Past W–L <ArrowUpDown size={11} />
                          </th>
                          <th className="sortable" onClick={() => toggleTeamSort('win_rate')}>
                            Win % <ArrowUpDown size={11} />
                          </th>
                          <th>Aff / Neg</th>
                          <th className="sortable" onClick={() => toggleTeamSort('avg_speaker_points')}>
                            Avg Pts <ArrowUpDown size={11} />
                          </th>
                          <th className="sortable" onClick={() => toggleTeamSort('power_score')}>
                            Power <ArrowUpDown size={11} />
                          </th>
                          <th>Tier</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredTeams.map((t) => (
                          <tr key={t.entry_id} className="clickable" onClick={() => setSelectedTeam(t)}>
                            <td className="mono" style={{ fontWeight: 600, color: 'var(--ink-muted)' }}>
                              {t.total_rounds > 0 ? `#${t.rank}` : '—'}
                            </td>
                            <td>
                              <div className="primary-cell">{t.entry_name}</div>
                              <div className="sub-cell">
                                {t.school_name}
                                {t.entry_code ? ` · ${t.entry_code}` : ''}
                              </div>
                            </td>
                            <td>
                              <span className="event-chip">{t.event_family}</span>
                              <div className="sub-cell">{t.event_name}</div>
                            </td>
                            <td className="mono">{t.tournaments_count > 0 ? t.tournaments_count : '—'}</td>
                            <td className="mono">
                              {t.total_rounds > 0 ? (
                                <>
                                  {t.wins}–{t.losses}
                                  {t.elim_wins > 0 && <span className="sub-cell"> ({t.elim_wins}E)</span>}
                                  {t.past_formats?.some((f) => f !== t.event_family) && (
                                    <div className="sub-cell">{t.past_formats.join(' + ')}</div>
                                  )}
                                </>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="mono" style={{ fontWeight: 600 }}>
                              {t.win_rate != null ? `${t.win_rate}%` : '—'}
                            </td>
                            <td className="mono" style={{ fontSize: 12 }}>
                              <span style={{ color: 'var(--aff)' }}>{t.aff_win_rate != null ? `${t.aff_win_rate}%` : '—'}</span>
                              {' / '}
                              <span style={{ color: 'var(--neg)' }}>{t.neg_win_rate != null ? `${t.neg_win_rate}%` : '—'}</span>
                            </td>
                            <td className="mono">
                              {t.event_family === 'Congress' ? (t.avg_rank != null ? `Rk ${t.avg_rank}` : '—') : (t.avg_speaker_points ?? '—')}
                            </td>
                            <td>
                              {t.power_score != null ? (
                                <div className="power-bar-wrap">
                                  <div className="power-bar-track">
                                    <div className="power-bar-fill" style={{ width: `${Math.min(100, t.power_score)}%` }} />
                                  </div>
                                  <span className="mono" style={{ fontSize: 12, fontWeight: 600, width: 34, textAlign: 'right' }}>
                                    {t.power_score}
                                  </span>
                                </div>
                              ) : (
                                <span className="sub-cell mono">—</span>
                              )}
                            </td>
                            <td>
                              <span className={`badge badge-${t.tier === 'Unscouted' ? 'new' : t.tier.toLowerCase()}`}>
                                {t.tier}
                              </span>
                            </td>
                          </tr>
                        ))}
                        {filteredTeams.length === 0 && (
                          <tr>
                            <td colSpan={10} style={{ textAlign: 'center', padding: 36, color: 'var(--ink-muted)' }}>
                              No debate entries match your current filter.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            {/* TAB 2: JUDGE VERDICT ANALYTICS */}
            {activeTab === 'judges' && (
              <div className="card">
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th className="sortable" onClick={() => toggleJudgeSort('full_name')}>
                          Judge / Affiliation <ArrowUpDown size={11} />
                        </th>
                        <th>Pool</th>
                        <th className="sortable" onClick={() => toggleJudgeSort('rounds_judged')}>
                          Rds (Tourns) <ArrowUpDown size={11} />
                        </th>
                        <th className="sortable" onClick={() => toggleJudgeSort('aff_pct')}>
                          Aff/Pro vs Neg/Con <ArrowUpDown size={11} />
                        </th>
                        <th>Verdict Bias</th>
                        <th className="sortable" onClick={() => toggleJudgeSort('squirrel_rate')}>
                          Squirrel % <ArrowUpDown size={11} />
                        </th>
                        <th className="sortable" onClick={() => toggleJudgeSort('avg_speaker_points')}>
                          Avg Pts <ArrowUpDown size={11} />
                        </th>
                        <th>Paradigm</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredJudges.map((j) => (
                        <tr key={j.judge_id} className="clickable" onClick={() => setSelectedJudge(j)}>
                          <td>
                            <div className="primary-cell">{j.full_name}</div>
                            <div className="sub-cell">{j.school_name}</div>
                          </td>
                          <td>
                            <span className="event-chip">{j.category_name}</span>
                          </td>
                          <td className="mono">
                            <strong>{j.rounds_judged}</strong>{' '}
                            <span className="sub-cell">({j.tournaments_judged})</span>
                          </td>
                          <td>
                            {j.decided_rounds > 0 ? (
                              <div>
                                <div className="split-bar">
                                  <div className="split-aff" style={{ width: `${j.aff_pct}%` }} />
                                  <div className="split-neg" style={{ width: `${j.neg_pct}%` }} />
                                </div>
                                <div className="split-labels">
                                  <span style={{ color: 'var(--aff)' }}>A {j.aff_pct}%</span>
                                  <span style={{ color: 'var(--neg)' }}>N {j.neg_pct}%</span>
                                </div>
                              </div>
                            ) : (
                              <span className="sub-cell">No ballots yet</span>
                            )}
                          </td>
                          <td>
                            <span className={`badge badge-${j.bias_severity}`}>{j.bias_label}</span>
                          </td>
                          <td className="mono">
                            {j.squirrel_rate != null ? `${j.squirrel_rate}%` : '—'}
                            {j.panel_rounds > 0 && <div className="sub-cell">{j.panel_rounds} panels</div>}
                          </td>
                          <td className="mono">{j.avg_speaker_points ?? '—'}</td>
                          <td onClick={(e) => e.stopPropagation()}>
                            <a
                              href={j.paradigm_url}
                              target="_blank"
                              rel="noreferrer"
                              className="btn btn-ghost btn-sm"
                            >
                              View <ExternalLink size={12} />
                            </a>
                          </td>
                        </tr>
                      ))}
                      {filteredJudges.length === 0 && (
                        <tr>
                          <td colSpan={8} style={{ textAlign: 'center', padding: 36, color: 'var(--ink-muted)' }}>
                            No judges match your current filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* TAB 3: TOPICS & SCHOOLS */}
            {activeTab === 'topics' && (
              <div className="two-col">
                <div className="card">
                  <div style={{ padding: '16px 18px', borderBottom: '1px solid var(--border)', fontWeight: 600 }}>
                    Debate Topics &amp; Side Bias Across Indexed Tournaments
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Topic &amp; Resolution</th>
                          <th>Ballots</th>
                          <th>Aff/Pro vs Neg/Con</th>
                          <th>Avg Pts</th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.topic_breakdown.map((tp) => (
                          <tr key={`${tp.topic_label}-${tp.event_family}`}>
                            <td>
                              <div className="primary-cell">
                                <span className="event-chip" style={{ marginRight: 7 }}>
                                  {tp.event_family}
                                </span>
                                {tp.topic_label}
                              </div>
                              <div className="sub-cell">{tp.topic_resolution}</div>
                            </td>
                            <td className="mono">{tp.decided}</td>
                            <td>
                              {tp.decided > 0 ? (
                                <div>
                                  <div className="split-bar">
                                    <div className="split-aff" style={{ width: `${tp.aff_win_pct}%` }} />
                                    <div className="split-neg" style={{ width: `${tp.neg_win_pct}%` }} />
                                  </div>
                                  <div className="split-labels">
                                    <span style={{ color: 'var(--aff)' }}>A {tp.aff_win_pct}%</span>
                                    <span style={{ color: 'var(--neg)' }}>N {tp.neg_win_pct}%</span>
                                  </div>
                                </div>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="mono">{tp.avg_points ?? '—'}</td>
                          </tr>
                        ))}
                        {report.topic_breakdown.length === 0 && (
                          <tr>
                            <td colSpan={4} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-muted)' }}>
                              No completed ballots indexed yet. Ingest past tournaments to see topic-level side skew.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="card">
                  <div style={{ padding: '16px 18px', borderBottom: '1px solid var(--border)', fontWeight: 600 }}>
                    Strongest Schools in This Field
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>School</th>
                          <th>Entries</th>
                          <th>Win %</th>
                          <th>Avg Power</th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.top_schools.map((s) => (
                          <tr key={s.school_name}>
                            <td className="primary-cell">{s.school_name}</td>
                            <td className="mono">{s.entries}</td>
                            <td className="mono">{s.win_rate != null ? `${s.win_rate}%` : '—'}</td>
                            <td className="mono" style={{ fontWeight: 600 }}>
                              {s.avg_power || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: STUDENT PREP HUB */}
            {activeTab === 'hub' && (
              <PrepHubTab
                report={report}
                eventId={eventId}
                eventFamily={eventFamily}
                geminiApiKey={geminiApiKey}
                geminiModel={geminiModel}
                caselistToken={caselistToken}
                caselistConnected={caselistStatus.configured}
                onNeedKey={() => setShowAiModal(true)}
                onNeedCaselist={() => setShowCaselistModal(true)}
                onSelectTeam={(t) => setSelectedTeam(t)}
                onSelectJudge={(j) => setSelectedJudge(j)}
              />
            )}

            {/* TAB 5: PRE-ROUND MATCHUP BRIEF */}
            {activeTab === 'prep' && (
              <PrepBriefTab
                tournId={report.tournament.tourn_id}
                teams={report.teams}
                judges={report.judges}
                geminiApiKey={geminiApiKey}
                geminiModel={geminiModel}
                caselistToken={caselistToken}
                onNeedKey={() => setShowAiModal(true)}
              />
            )}
          </>
        )}
      </main>

      {/* Detail Drawers & Modals */}
      <TeamDrawer
        team={selectedTeam}
        tournId={selectedTournId}
        geminiApiKey={geminiApiKey}
        geminiModel={geminiModel}
        caselistToken={caselistToken}
        caselistConnected={caselistStatus.configured}
        onNeedKey={() => setShowAiModal(true)}
        onNeedCaselist={() => setShowCaselistModal(true)}
        onClose={() => setSelectedTeam(null)}
      />
      <JudgeDrawer
        judge={selectedJudge}
        tournId={selectedTournId}
        geminiApiKey={geminiApiKey}
        geminiModel={geminiModel}
        onNeedKey={() => setShowAiModal(true)}
        onClose={() => setSelectedJudge(null)}
      />
      {modalMode && (
        <BatchModal
          mode={modalMode}
          onClose={() => setModalMode(null)}
          onComplete={async (_data, selectTid = null) => {
            await loadTournaments(selectTid);
            if (selectedTournId) {
              await loadReport(selectTid || selectedTournId, eventFamily, eventId);
            }
          }}
        />
      )}
      {showAiModal && (
        <AiKeyModal
          apiKey={geminiApiKey}
          model={geminiModel}
          aiStatus={aiStatus}
          onSave={saveGeminiSettings}
          onClose={() => setShowAiModal(false)}
        />
      )}
      {showCaselistModal && (
        <CaselistModal
          caselistToken={caselistToken}
          caselistStatus={caselistStatus}
          onSaveToken={saveCaselistToken}
          onClose={() => setShowCaselistModal(false)}
        />
      )}
      {showCaseSearch && (
        <CaseSearchModal
          onClose={() => setShowCaseSearch(false)}
          caselistConfigured={caselistStatus.configured}
          caselistToken={caselistToken}
          geminiApiKey={geminiApiKey}
          geminiModel={geminiModel}
          selectedTournId={selectedTournId}
          selectedTournName={report?.tournament?.name || ''}
          onOpenCaselistLogin={() => setShowCaselistModal(true)}
          onOpenAiSettings={() => setShowAiModal(true)}
        />
      )}
    </div>
  );
}
