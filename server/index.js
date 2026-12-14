import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import db from './db.js';
import { parseTabroomInput, ingestTournament, discoverTabroomTournaments, SEASON_2026_27_IDS, FALL_2026_CIRCUIT_IDS } from './tabroom.js';
import {
  getDatabaseSummary,
  listTournaments,
  getTournamentReport,
  generatePrepBrief,
  buildMarkdownExport,
} from './analytics.js';
import {
  resolveApiKey,
  resolveModel,
  getAiStatus,
  analyzeTournamentWithGemini,
  analyzeTeamWithGemini,
  analyzeJudgeWithGemini,
  analyzePrepBriefWithGemini,
  analyzeCaseMetaWithGemini,
  analyzePrefSheetWithGemini,
  generateFrontlineBlocksWithGemini,
  translateCaseSearchQueryWithGemini,
  rankCaseSearchResultsWithGemini,
} from './gemini.js';
import {
  resolveCaselistToken,
  getCaselistStatus,
  loginOpenCaselist,
  fetchTeamCasesFromOpenCaselist,
  getCachedTeamCases,
  getCachedCasesForTeams,
  bulkFetchTournamentCases,
  searchOpenCaselistFullText,
} from './opencaselist.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json({ limit: '2mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, db: getDatabaseSummary() });
});

app.get('/api/tournaments', (_req, res) => {
  res.json({
    tournaments: listTournaments(),
    summary: getDatabaseSummary(),
  });
});

app.post('/api/tournaments/ingest', async (req, res) => {
  try {
    const { url, forceRefresh = false } = req.body || {};
    const parsed = parseTabroomInput(url);
    const result = await ingestTournament(parsed.tournId, parsed.sourceUrl, Boolean(forceRefresh));
    res.json({
      ok: true,
      tourn_id: parsed.tournId,
      event_id: parsed.eventId,
      cached: result.cached,
      tournament: result.tournament,
      summary: getDatabaseSummary(),
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message || 'Failed to ingest tournament.' });
  }
});

app.post('/api/tournaments/batch', async (req, res) => {
  const { urls = [], forceRefresh = false } = req.body || {};
  if (!Array.isArray(urls) || urls.length === 0) {
    return res.status(400).json({ ok: false, error: 'Provide an array of Tabroom URLs or tournament IDs.' });
  }

  const results = [];
  for (let i = 0; i < Math.min(urls.length, 25); i++) {
    const raw = urls[i];
    if (!String(raw || '').trim()) continue;
    try {
      const parsed = parseTabroomInput(raw);
      const out = await ingestTournament(parsed.tournId, parsed.sourceUrl, Boolean(forceRefresh));
      results.push({ input: raw, ok: true, tourn_id: parsed.tournId, name: out.tournament.name, cached: out.cached });
      // Be polite to Tabroom servers between uncached fetches
      if (!out.cached && i < urls.length - 1) {
        await new Promise((r) => setTimeout(r, 700));
      }
    } catch (err) {
      results.push({ input: raw, ok: false, error: err.message });
    }
  }

  res.json({
    ok: true,
    results,
    tournaments: listTournaments(),
    summary: getDatabaseSummary(),
  });
});

app.delete('/api/tournaments/:tournId', (req, res) => {
  const tournId = Number(req.params.tournId);
  if (!Number.isFinite(tournId)) {
    return res.status(400).json({ ok: false, error: 'Invalid tournId' });
  }
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM ballots WHERE tourn_id = ?').run(tournId);
    db.prepare('DELETE FROM judges WHERE tourn_id = ?').run(tournId);
    db.prepare('DELETE FROM entries WHERE tourn_id = ?').run(tournId);
    db.prepare('DELETE FROM events WHERE tourn_id = ?').run(tournId);
    db.prepare('DELETE FROM tournaments WHERE tourn_id = ?').run(tournId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    return res.status(500).json({ ok: false, error: err.message });
  }
  res.json({ ok: true, summary: getDatabaseSummary() });
});

app.get('/api/tournaments/:tournId/report', (req, res) => {
  const tournId = Number(req.params.tournId);
  const eventId = req.query.eventId ? Number(req.query.eventId) : null;
  const eventFamily = req.query.eventFamily ? String(req.query.eventFamily) : null;
  const historyFormat = req.query.historyFormat ? String(req.query.historyFormat) : 'ALL';

  const report = getTournamentReport(tournId, { eventId, eventFamily, historyFormat });
  if (!report) {
    return res.status(404).json({ ok: false, error: `Tournament #${tournId} has not been ingested yet.` });
  }
  res.json(report);
});

app.post('/api/tournaments/:tournId/prep-brief', (req, res) => {
  try {
    const tournId = Number(req.params.tournId);
    const { ourTeamKey, opponentTeamKey, judgeKey } = req.body || {};
    const brief = generatePrepBrief({ tournId, ourTeamKey, opponentTeamKey, judgeKey });
    res.json({ ok: true, brief });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/tournaments/:tournId/export', (req, res) => {
  const tournId = Number(req.params.tournId);
  const eventId = req.query.eventId ? Number(req.query.eventId) : null;
  const eventFamily = req.query.eventFamily ? String(req.query.eventFamily) : null;
  const historyFormat = req.query.historyFormat ? String(req.query.historyFormat) : 'ALL';
  const report = getTournamentReport(tournId, { eventId, eventFamily, historyFormat });
  if (!report) {
    return res.status(404).send('Tournament not found');
  }
  const md = buildMarkdownExport(report);
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="tabroom-scout-${tournId}.md"`);
  res.send(md);
});

app.get('/api/discover', async (_req, res) => {
  try {
    const items = await discoverTabroomTournaments();
    res.json({ ok: true, items });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// --- Google Gemini AI Scouting Routes ---

app.get('/api/ai/status', (req, res) => {
  res.json({ ok: true, ...getAiStatus(req) });
});

app.post('/api/tournaments/:tournId/ai/overview', async (req, res) => {
  try {
    const tournId = Number(req.params.tournId);
    const { eventId = null, eventFamily = null, historyFormat = 'ALL', search = '', forceRefresh = false } = req.body || {};
    const report = getTournamentReport(tournId, { eventId, eventFamily, historyFormat });
    if (!report) return res.status(404).json({ ok: false, error: `Tournament #${tournId} not found.` });

    const q = String(search || '').trim().toLowerCase();
    if (q) {
      report.teams = report.teams.filter(
        (t) =>
          t.entry_name.toLowerCase().includes(q) ||
          t.school_name.toLowerCase().includes(q) ||
          (t.entry_code || '').toLowerCase().includes(q) ||
          (t.event_name || '').toLowerCase().includes(q)
      );
      report.summary.total_entries = report.teams.length;
      report.summary.scouted_entries = report.teams.filter((t) => t.total_rounds > 0).length;
    }

    const selectedEv = eventId ? report.events.find((e) => e.event_id === Number(eventId)) : null;
    const baseScope = selectedEv ? selectedEv.name : eventFamily && eventFamily !== 'ALL' ? `${eventFamily} Debate` : 'All Debate Events';
    const histPart = historyFormat && historyFormat !== 'ALL' ? `Past: ${historyFormat}` : 'Past: All';
    const searchPart = q ? ` · Search: "${search.trim()}" (${report.teams.length} teams)` : '';
    const filterLabel = `${baseScope} (${histPart})${searchPart}`;

    const scopedEvents = selectedEv
      ? [selectedEv]
      : eventFamily && eventFamily !== 'ALL'
      ? report.events.filter((e) => e.event_family === eventFamily)
      : report.events;
    const activeTopics = [...new Map(
      scopedEvents.map((e) => [e.topic_label, { event: e.name, family: e.event_family, topic: e.topic_label, resolution: e.topic_resolution }])
    ).values()];

    // Gather cached OpenCaselist cases for teams in this filtered division; quick-scan top 10 if connected & few cached
    let teamCases = getCachedCasesForTeams(report.teams.map((t) => t.team_key));
    const clToken = resolveCaselistToken(req);
    if (clToken && teamCases.length < 3) {
      await bulkFetchTournamentCases({
        token: clToken,
        tournament: report.tournament,
        teams: report.teams,
        limit: 10,
      }).catch(() => null);
      teamCases = getCachedCasesForTeams(report.teams.map((t) => t.team_key));
    }

    const apiKey = resolveApiKey(req);
    const model = resolveModel(req);
    const result = await analyzeTournamentWithGemini({
      apiKey,
      model,
      report,
      filterLabel,
      activeTopics,
      teamCases,
      forceRefresh: Boolean(forceRefresh),
    });
    res.json({ ok: true, filter_label: filterLabel, caselist_teams_used: teamCases.length, ...result });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/tournaments/:tournId/ai/team', async (req, res) => {
  try {
    const tournId = Number(req.params.tournId);
    const { teamKey, forceRefresh = false } = req.body || {};
    const report = getTournamentReport(tournId);
    if (!report) return res.status(404).json({ ok: false, error: `Tournament #${tournId} not found.` });
    const team = report.teams.find((t) => t.team_key === teamKey);
    if (!team) return res.status(404).json({ ok: false, error: 'Team not found in this tournament.' });

    // Pull cached OpenCaselist cases (or fetch live if caselist token is connected)
    let caselistData = getCachedTeamCases(team.team_key);
    const clToken = resolveCaselistToken(req);
    if (!caselistData && clToken && ['LD', 'PF', 'CX'].includes(team.event_family)) {
      caselistData = await fetchTeamCasesFromOpenCaselist({
        token: clToken,
        teamKey: team.team_key,
        entryName: team.entry_name,
        schoolName: team.school_name,
        studentIds: team.student_ids,
        studentNames: team.student_names,
        eventFamily: team.event_family,
        tournDate: report.tournament.start_date,
      }).catch(() => null);
    }

    const apiKey = resolveApiKey(req);
    const model = resolveModel(req);
    const result = await analyzeTeamWithGemini({
      apiKey,
      model,
      tournament: report.tournament,
      team,
      caselistData,
      dbBallotsCount: report.db_summary.ballots,
      forceRefresh: Boolean(forceRefresh),
    });
    res.json({ ok: true, used_caselist: Boolean(caselistData?.found), ...result });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/tournaments/:tournId/ai/judge', async (req, res) => {
  try {
    const tournId = Number(req.params.tournId);
    const { judgeKey, forceRefresh = false } = req.body || {};
    const report = getTournamentReport(tournId);
    if (!report) return res.status(404).json({ ok: false, error: `Tournament #${tournId} not found.` });
    const judge = report.judges.find((j) => j.judge_key === judgeKey);
    if (!judge) return res.status(404).json({ ok: false, error: 'Judge not found in this tournament.' });

    const apiKey = resolveApiKey(req);
    const model = resolveModel(req);
    const result = await analyzeJudgeWithGemini({
      apiKey,
      model,
      tournament: report.tournament,
      judge,
      dbBallotsCount: report.db_summary.ballots,
      forceRefresh: Boolean(forceRefresh),
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/tournaments/:tournId/ai/prep-brief', async (req, res) => {
  try {
    const tournId = Number(req.params.tournId);
    const { ourTeamKey, opponentTeamKey, judgeKey, forceRefresh = false } = req.body || {};
    const brief = generatePrepBrief({ tournId, ourTeamKey, opponentTeamKey, judgeKey });

    let opponentCases = brief.opponent ? getCachedTeamCases(brief.opponent.team_key) : null;
    const clToken = resolveCaselistToken(req);
    if (!opponentCases && clToken && brief.opponent && ['LD', 'PF', 'CX'].includes(brief.opponent.event_family)) {
      opponentCases = await fetchTeamCasesFromOpenCaselist({
        token: clToken,
        teamKey: brief.opponent.team_key,
        entryName: brief.opponent.entry_name,
        schoolName: brief.opponent.school_name,
        studentIds: brief.opponent.student_ids,
        studentNames: brief.opponent.student_names,
        eventFamily: brief.opponent.event_family,
        tournDate: brief.tournament.start_date,
      }).catch(() => null);
    }

    const apiKey = resolveApiKey(req);
    const model = resolveModel(req);
    const result = await analyzePrepBriefWithGemini({
      apiKey,
      model,
      brief,
      opponentCases,
      dbBallotsCount: getDatabaseSummary().ballots,
      forceRefresh: Boolean(forceRefresh),
    });
    res.json({ ok: true, brief, used_caselist: Boolean(opponentCases?.found), ...result });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// --- OpenCaselist Disclosed Cases Routes ---

app.get('/api/caselist/status', (req, res) => {
  res.json({ ok: true, ...getCaselistStatus(req) });
});

app.post('/api/caselist/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    const result = await loginOpenCaselist({ username, password });
    res.json({ ok: true, token: result.token });
  } catch (err) {
    res.status(401).json({ ok: false, error: err.message });
  }
});

app.post('/api/tournaments/:tournId/caselist/team', async (req, res) => {
  try {
    const tournId = Number(req.params.tournId);
    const { teamKey, forceRefresh = false } = req.body || {};
    const report = getTournamentReport(tournId);
    if (!report) return res.status(404).json({ ok: false, error: `Tournament #${tournId} not found.` });
    const team = report.teams.find((t) => t.team_key === teamKey);
    if (!team) return res.status(404).json({ ok: false, error: 'Team not found in this tournament.' });

    const token = resolveCaselistToken(req);
    const data = await fetchTeamCasesFromOpenCaselist({
      token,
      teamKey: team.team_key,
      entryName: team.entry_name,
      schoolName: team.school_name,
      studentIds: team.student_ids,
      studentNames: team.student_names,
      eventFamily: team.event_family,
      tournDate: report.tournament.start_date,
      forceRefresh: Boolean(forceRefresh),
    });
    res.json({ ok: true, caselist: data });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/tournaments/:tournId/caselist/bulk', async (req, res) => {
  try {
    const tournId = Number(req.params.tournId);
    const { eventId = null, eventFamily = null, limit = 20, forceRefresh = false } = req.body || {};
    const report = getTournamentReport(tournId, { eventId, eventFamily });
    if (!report) return res.status(404).json({ ok: false, error: `Tournament #${tournId} not found.` });

    const token = resolveCaselistToken(req);
    const summary = await bulkFetchTournamentCases({
      token,
      tournament: report.tournament,
      teams: report.teams,
      limit: Number(limit) || 20,
      forceRefresh: Boolean(forceRefresh),
    });
    res.json({ ok: true, summary });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/tournaments/:tournId/ai/case-meta', async (req, res) => {
  try {
    const tournId = Number(req.params.tournId);
    const { eventId = null, eventFamily = null, forceRefresh = false } = req.body || {};
    const report = getTournamentReport(tournId, { eventId, eventFamily });
    if (!report) return res.status(404).json({ ok: false, error: `Tournament #${tournId} not found.` });

    const cachedCases = getCachedCasesForTeams(report.teams.map((t) => t.team_key));
    if (cachedCases.length === 0) {
      return res.status(400).json({
        ok: false,
        error: 'No OpenCaselist cases loaded for this tournament yet. Click "Scan Top Teams on OpenCaselist" first.',
      });
    }

    const apiKey = resolveApiKey(req);
    const model = resolveModel(req);
    const result = await analyzeCaseMetaWithGemini({
      apiKey,
      model,
      tournament: report.tournament,
      cachedCases,
      teams: report.teams,
      forceRefresh: Boolean(forceRefresh),
    });
    res.json({ ok: true, cases_count: cachedCases.length, ...result });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/tournaments/:tournId/ai/pref-sheet', async (req, res) => {
  try {
    const tournId = Number(req.params.tournId);
    const { teamStyle = 'Balanced', ourSchool = '', forceRefresh = false } = req.body || {};
    const report = getTournamentReport(tournId);
    if (!report) return res.status(404).json({ ok: false, error: `Tournament #${tournId} not found.` });

    const apiKey = resolveApiKey(req);
    const model = resolveModel(req);
    const result = await analyzePrefSheetWithGemini({
      apiKey,
      model,
      tournament: report.tournament,
      judges: report.judges,
      teamStyle,
      ourSchool,
      forceRefresh: Boolean(forceRefresh),
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/tournaments/:tournId/ai/frontline', async (req, res) => {
  try {
    const tournId = Number(req.params.tournId);
    const { teamKey, forceRefresh = false } = req.body || {};
    const report = getTournamentReport(tournId);
    if (!report) return res.status(404).json({ ok: false, error: `Tournament #${tournId} not found.` });
    const team = report.teams.find((t) => t.team_key === teamKey);
    if (!team) return res.status(404).json({ ok: false, error: 'Team not found in this tournament.' });

    let caselistData = getCachedTeamCases(team.team_key);
    const clToken = resolveCaselistToken(req);
    if (!caselistData && clToken && ['LD', 'PF', 'CX'].includes(team.event_family)) {
      caselistData = await fetchTeamCasesFromOpenCaselist({
        token: clToken,
        teamKey: team.team_key,
        entryName: team.entry_name,
        schoolName: team.school_name,
        studentIds: team.student_ids,
        studentNames: team.student_names,
        eventFamily: team.event_family,
        tournDate: report.tournament.start_date,
      }).catch(() => null);
    }

    const ev = report.events.find((e) => e.event_id === team.event_id);
    const apiKey = resolveApiKey(req);
    const model = resolveModel(req);
    const result = await generateFrontlineBlocksWithGemini({
      apiKey,
      model,
      tournament: report.tournament,
      team,
      caselistData,
      topicLabel: ev?.topic_label || '',
      topicResolution: ev?.topic_resolution || '',
      forceRefresh: Boolean(forceRefresh),
    });
    res.json({ ok: true, used_caselist: Boolean(caselistData?.found), ...result });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

/**
 * 1-Click Auto-Scout for a selected tournament:
 * 1. Crawls verified Fall 2026 circuit tournaments from Tabroom (no login required) to populate W/L, Aff/Neg, speaker points, and judge histories
 * 2. If OpenCaselist is connected, also scans top teams on OpenCaselist for disclosed cases & any extra past tourn_ids
 * 3. Recomputes the full report for the selected tournament
 */
app.post('/api/tournaments/:tournId/auto-scout', async (req, res) => {
  try {
    const tournId = Number(req.params.tournId);
    const { eventId = null, eventFamily = null, teamLimit = 15, maxPastTourns = 8 } = req.body || {};
    const report = getTournamentReport(tournId, { eventId, eventFamily });
    if (!report) return res.status(404).json({ ok: false, error: `Tournament #${tournId} not found.` });

    const token = resolveCaselistToken(req);
    let clSummary = { scanned: 0, matched: 0, total_rounds: 0, total_cites: 0, discovered_tourn_ids: [] };

    // 1. If OpenCaselist is connected, scan top teams for disclosed cases & any linked past tourn_ids
    if (token) {
      try {
        clSummary = await bulkFetchTournamentCases({
          token,
          tournament: report.tournament,
          teams: report.teams,
          limit: Math.min(Number(teamLimit) || 15, 25),
        });
      } catch {
        // Don't fail the entire auto-scout if OpenCaselist hiccups; still crawl Tabroom circuit history
      }
    }

    // 2. Build deduplicated list of past Tabroom tournaments to crawl:
    //    OpenCaselist-discovered tourn_ids first, then verified Fall 2026 circuit tournaments
    const candidateIds = [];
    const seen = new Set([tournId]);
    for (const item of clSummary.discovered_tourn_ids || []) {
      const id = Number(item.tourn_id);
      if (id && !seen.has(id)) {
        seen.add(id);
        candidateIds.push(id);
      }
    }
    for (const id of FALL_2026_CIRCUIT_IDS) {
      if (!seen.has(id)) {
        seen.add(id);
        candidateIds.push(id);
      }
    }

    const pastToCrawl = candidateIds.slice(0, Math.min(Number(maxPastTourns) || 10, 12));
    const crawledPast = [];
    for (let i = 0; i < pastToCrawl.length; i++) {
      const pastId = pastToCrawl[i];
      try {
        const out = await ingestTournament(pastId, null, false);
        crawledPast.push({
          tourn_id: pastId,
          name: out.tournament.name,
          ballot_count: out.tournament.ballot_count,
          cached: out.cached,
        });
        if (!out.cached && i < pastToCrawl.length - 1) {
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch {
        // Skip unavailable past tournaments gracefully
      }
    }

    // 3. Recompute report with newly ingested past records & judge verdicts
    const updatedReport = getTournamentReport(tournId, { eventId, eventFamily });

    res.json({
      ok: true,
      caselist_scanned: clSummary.scanned,
      caselist_matched: clSummary.matched,
      caselist_rounds: clSummary.total_rounds,
      caselist_cites: clSummary.total_cites,
      past_tournaments_crawled: crawledPast,
      summary: updatedReport.summary,
      db_summary: updatedReport.db_summary,
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

/**
 * 2026-2027 Season Auto-Sync Status & Chunked Batch Crawler
 * Allows the frontend to automatically sync all current-season tournaments in small, timeout-safe batches.
 */
function getSeasonStatusPayload(skipIds = []) {
  const skipSet = new Set((skipIds || []).map(Number).filter(Boolean));
  const rows = db.prepare('SELECT tourn_id FROM tournaments').all();
  const existing = new Set(rows.map((r) => Number(r.tourn_id)));
  const ingestedIds = SEASON_2026_27_IDS.filter((id) => existing.has(id));
  const remainingIds = SEASON_2026_27_IDS.filter((id) => !existing.has(id) && !skipSet.has(id));
  return {
    season: '2026–2027',
    total: SEASON_2026_27_IDS.length,
    ingested: ingestedIds.length,
    remaining: remainingIds.length,
    remaining_ids: remainingIds,
    done: remainingIds.length === 0,
  };
}

app.get('/api/season/status', (_req, res) => {
  res.json({
    ok: true,
    ...getSeasonStatusPayload(),
    summary: getDatabaseSummary(),
  });
});

app.post('/api/season/sync-batch', async (req, res) => {
  try {
    const { batchSize = 3, excludeTournId = null, skipIds = [] } = req.body || {};
    const limit = Math.max(1, Math.min(Number(batchSize) || 3, 6));
    const skipSet = new Set((skipIds || []).map(Number).filter(Boolean));
    if (excludeTournId) skipSet.add(Number(excludeTournId));

    const before = getSeasonStatusPayload([...skipSet]);
    const toCrawl = before.remaining_ids.slice(0, limit);
    const crawled = [];
    const failed = [];

    for (let i = 0; i < toCrawl.length; i++) {
      const tid = toCrawl[i];
      try {
        const out = await ingestTournament(tid, null, false);
        crawled.push({
          tourn_id: tid,
          name: out.tournament.name,
          ballot_count: out.tournament.ballot_count,
          cached: out.cached,
        });
        if (!out.cached && i < toCrawl.length - 1) {
          await new Promise((r) => setTimeout(r, 200));
        }
      } catch (err) {
        failed.push({ tourn_id: tid, error: err.message });
        skipSet.add(tid);
      }
    }

    const after = getSeasonStatusPayload([...skipSet]);
    res.json({
      ok: true,
      ...after,
      crawled,
      failed,
      summary: getDatabaseSummary(),
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message || 'Season sync batch failed.' });
  }
});

/**
 * Gemini-Powered OpenCaselist Semantic Case Search
 * 1. Gemini translates natural-language debate jargon (e.g. "set col Kaff in LD on Nov/Dec topic") into a Solr query
 * 2. Searches OpenCaselist full-text index across selected debate formats (LD, Policy/CX, PF, College, OpenEv, or ALL HS)
 * 3. Cross-references with the currently selected tournament (if any)
 * 4. Gemini reads the actual cite titles & document snippets to filter false positives, rank matches, and summarize prep angles
 */
app.post('/api/caselist/ai-search', async (req, res) => {
  try {
    const token = resolveCaselistToken(req);
    if (!token) {
      return res.status(401).json({
        ok: false,
        needs_caselist_login: true,
        error: 'Please sign in to OpenCaselist first (click "OpenCaselist" in the top bar) to search disclosed cases.',
      });
    }

    const { query = '', formats = ['ALL'], tournId = null, onlyInTournament = false, forceRefresh = false } = req.body || {};
    const userQuery = String(query || '').trim();
    if (!userQuery) {
      return res.status(400).json({ ok: false, error: 'Please enter a case type or argument to search for.' });
    }

    const apiKey = resolveApiKey(req);
    const model = resolveModel(req);

    // Stage 1: Gemini Query Translation (falls back cleanly if Gemini key not set)
    let interpreted = {
      solr_query: userQuery,
      target_side: 'Any',
      topic_detected: null,
      interpreted_intent: `Searching OpenCaselist for "${userQuery}"`,
      model: null,
    };
    if (apiKey) {
      try {
        interpreted = await translateCaseSearchQueryWithGemini({
          apiKey,
          model,
          userQuery,
          formats,
          forceRefresh: Boolean(forceRefresh),
        });
      } catch {
        // Keep raw userQuery fallback if translation fails
      }
    }

    // Stage 2: OpenCaselist Apache Solr Full-Text Search (cites + full-text .docx files + top-team wiki enrichment)
    const rawSearch = await searchOpenCaselistFullText({
      token,
      query: interpreted.solr_query,
      broadQuery: interpreted.broad_query || null,
      formats,
    });

    // Optional cross-reference with currently selected tournament
    let tournTeamMatchers = [];
    if (tournId) {
      const report = getTournamentReport(Number(tournId));
      if (report?.teams?.length) {
        tournTeamMatchers = report.teams.map((t) => ({
          team_key: t.team_key,
          entry_name: t.entry_name,
          school_name: t.school_name,
          event_name: t.event_name,
          schoolNorm: String(t.school_name || '').toLowerCase().replace(/[^a-z0-9]/g, ''),
          lastNames: String(t.entry_name || '')
            .split(/[&/,]+/)
            .map((s) => s.trim().split(/\s+/).pop()?.toLowerCase().replace(/[^a-z]/g, ''))
            .filter((s) => s && s.length >= 2),
        }));
      }
    }

    let candidates = rawSearch.teams.map((c) => {
      let matchedTournTeam = null;
      if (tournTeamMatchers.length > 0 && c.team_display) {
        const teamLower = `${c.team_display} ${c.team_slug}`.toLowerCase();
        const schoolNorm = String(c.school_display || c.school_slug || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        matchedTournTeam = tournTeamMatchers.find((tt) => {
          const schoolHit =
            schoolNorm.length >= 3 &&
            tt.schoolNorm.length >= 3 &&
            (schoolNorm.includes(tt.schoolNorm.slice(0, 6)) || tt.schoolNorm.includes(schoolNorm.slice(0, 6)));
          if (!schoolHit) return false;
          return tt.lastNames.some((ln) => teamLower.includes(ln));
        });
      }
      return {
        ...c,
        in_current_tournament: Boolean(matchedTournTeam),
        tournament_entry: matchedTournTeam
          ? { entry_name: matchedTournTeam.entry_name, school_name: matchedTournTeam.school_name, event_name: matchedTournTeam.event_name }
          : null,
      };
    });

    if (onlyInTournament && tournId) {
      candidates = candidates.filter((c) => c.in_current_tournament);
    }

    // Stage 3: Gemini Precision Filter, Ranking & Coaching Summary
    let rankedMatches = [];
    let coachingSummary = '';
    let aiUsed = false;
    let aiModelUsed = null;

    if (apiKey && candidates.length > 0) {
      try {
        const aiRank = await rankCaseSearchResultsWithGemini({
          apiKey,
          model,
          userQuery,
          interpreted,
          formats,
          candidates,
          forceRefresh: Boolean(forceRefresh),
        });
        aiUsed = true;
        aiModelUsed = aiRank.model;
        coachingSummary = aiRank.coaching_summary || '';

        const usedIdx = new Set();
        for (const m of aiRank.matches || []) {
          const idx = Number(m.idx);
          if (!Number.isInteger(idx) || idx < 0 || idx >= candidates.length || usedIdx.has(idx)) continue;
          usedIdx.add(idx);
          rankedMatches.push({
            ...candidates[idx],
            confidence: m.confidence || 'Medium',
            side: m.side || 'Unknown',
            case_title: m.case_title || candidates[idx].matches?.[0]?.title || 'Disclosed Case',
            topic_match: m.topic_match || null,
            reason: m.reason || '',
          });
        }
      } catch (err) {
        // Fallback to raw Solr order if Gemini ranking fails
        coachingSummary = `*(Gemini ranking unavailable: ${err.message}. Showing direct OpenCaselist full-text matches.)*`;
      }
    }

    // If Gemini wasn't configured or returned 0 matches while raw hits exist, return top raw candidates cleanly
    if (rankedMatches.length === 0 && candidates.length > 0 && !aiUsed) {
      rankedMatches = candidates.slice(0, 25).map((c) => ({
        ...c,
        confidence: 'Keyword',
        side: 'Unknown',
        case_title: c.matches?.[0]?.title || 'Disclosed Case',
        topic_match: null,
        reason: c.matches?.[0]?.snippet_text || 'Matched OpenCaselist full-text search.',
      }));
    }

    res.json({
      ok: true,
      query: userQuery,
      interpreted,
      shards_searched: rawSearch.shards_searched,
      sanitized_query: rawSearch.sanitized_query,
      broad_query_used: rawSearch.broad_query_used || null,
      enriched_teams: rawSearch.enriched_teams || 0,
      total_raw_hits: rawSearch.total_raw_hits,
      total_candidates: candidates.length,
      rate_limited: rawSearch.rate_limited,
      ai_used: aiUsed,
      ai_model: aiModelUsed,
      coaching_summary: coachingSummary,
      results: rankedMatches,
    });
  } catch (err) {
    const status = String(err.message || '').toLowerCase().includes('unauthorized') || String(err.message || '').toLowerCase().includes('expired') ? 401 : 400;
    res.status(status).json({ ok: false, error: err.message || 'OpenCaselist AI search failed.' });
  }
});

// Serve built frontend in production
const distDir = path.resolve(__dirname, '../dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Tabroom Scout API listening on http://127.0.0.1:${PORT}`);
});
