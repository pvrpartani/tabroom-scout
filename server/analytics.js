import db from './db.js';
import { isDebateFamily } from './topics.js';

function round1(n) {
  return n == null || Number.isNaN(n) ? null : Math.round(n * 10) / 10;
}

function normalizeName(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Compute transparent Composite Power Score (0–100) for a debate team
 */
function computePowerScore({ wins, losses, tournamentsCount, elimWins, avgPoints, avgRank, eventFamily }) {
  const totalRounds = wins + losses;
  if (totalRounds === 0 && avgRank == null) return 0;

  // Bayesian-smoothed win rate (prior: 2W-2L) so 1-0 doesn't beat 15-3
  const smoothedWinRate = (wins + 2) / (totalRounds + 4);
  const winComponent = smoothedWinRate * 55;

  // Experience volume (rounds + distinct tournaments)
  const roundExp = Math.min(1, Math.log(1 + totalRounds) / Math.log(25));
  const tournExp = Math.min(1, tournamentsCount / 5);
  const expComponent = (roundExp * 0.6 + tournExp * 0.4) * 20;

  // Elimination round pedigree
  const elimComponent = Math.min(10, elimWins * 2.5);

  // Speaker points (typical HS scale 25–30) or Congress rank (1–8, lower is better)
  let qualityComponent = 7.5;
  if (eventFamily === 'Congress' && avgRank != null) {
    qualityComponent = Math.max(0, Math.min(15, ((9 - avgRank) / 8) * 15));
  } else if (avgPoints != null && avgPoints > 0) {
    // Normalize 26.0..30.0 -> 0..15 (handle 0-100 scale if WSD/other)
    if (avgPoints > 35) {
      qualityComponent = Math.max(0, Math.min(15, ((avgPoints - 60) / 25) * 15));
    } else {
      qualityComponent = Math.max(0, Math.min(15, ((avgPoints - 25.5) / 4.5) * 15));
    }
  }

  return Math.round((winComponent + expComponent + elimComponent + qualityComponent) * 10) / 10;
}

function getTier(score, totalRounds) {
  if (totalRounds === 0) return 'Unscouted';
  if (score >= 76) return 'S';
  if (score >= 63) return 'A';
  if (score >= 50) return 'B';
  return 'C';
}

function getSideLabel(side, eventFamily) {
  if (side === 1) return eventFamily === 'PF' ? 'Pro' : 'Aff';
  if (side === 2) return eventFamily === 'PF' ? 'Con' : 'Neg';
  return 'N/A';
}

export function getDatabaseSummary() {
  const counts = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM tournaments) AS tournaments,
      (SELECT COUNT(DISTINCT team_key) FROM entries WHERE dropped = 0 AND event_family != 'Speech') AS teams,
      (SELECT COUNT(DISTINCT judge_key) FROM judges) AS judges,
      (SELECT COUNT(*) FROM ballots) AS ballots
  `).get();
  return counts;
}

export function listTournaments() {
  return db.prepare(`
    SELECT * FROM tournaments
    ORDER BY start_date DESC, ingested_at DESC
  `).all();
}

export function getTournamentReport(tournId, { eventId = null, eventFamily = null, historyFormat = 'ALL' } = {}) {
  const tournament = db.prepare('SELECT * FROM tournaments WHERE tourn_id = ?').get(tournId);
  if (!tournament) return null;

  const allEvents = db.prepare(`
    SELECT * FROM events WHERE tourn_id = ? ORDER BY entry_count DESC, name ASC
  `).all(tournId);

  const debateEvents = allEvents.filter((e) => isDebateFamily(e.event_family));

  // Filter target entries
  let entrySql = `
    SELECT e.*, ev.name AS event_name, ev.abbr AS event_abbr, ev.topic_label, ev.topic_resolution
    FROM entries e
    LEFT JOIN events ev ON ev.tourn_id = e.tourn_id AND ev.event_id = e.event_id
    WHERE e.tourn_id = ? AND e.dropped = 0 AND e.waitlist = 0 AND e.event_family != 'Speech'
  `;
  const entryParams = [tournId];
  if (eventId) {
    entrySql += ' AND e.event_id = ?';
    entryParams.push(Number(eventId));
  } else if (eventFamily && eventFamily !== 'ALL') {
    entrySql += ' AND e.event_family = ?';
    entryParams.push(eventFamily);
  }
  const targetEntries = db.prepare(entrySql).all(...entryParams);

  // Load tournament name map for readable histories
  const tournMap = new Map();
  for (const t of db.prepare('SELECT tourn_id, name, start_date, city, state FROM tournaments').all()) {
    tournMap.set(t.tourn_id, t);
  }

  const activeHistoryFormat = historyFormat && historyFormat !== 'ALL' ? String(historyFormat) : null;

  // Build student_id -> all team_keys map across the DB so students who switch events (CX/PF <-> LD) or partners keep their full history
  const teamKeysByStudentId = new Map();
  const entryTournsByStudentId = new Map();
  const entryFilterSql = activeHistoryFormat
    ? 'SELECT tourn_id, team_key, student_ids_json FROM entries WHERE dropped = 0 AND event_family = ?'
    : 'SELECT tourn_id, team_key, student_ids_json FROM entries WHERE dropped = 0';
  const entryRows = activeHistoryFormat
    ? db.prepare(entryFilterSql).all(activeHistoryFormat)
    : db.prepare(entryFilterSql).all();

  for (const row of entryRows) {
    let sids = [];
    try {
      sids = JSON.parse(row.student_ids_json || '[]');
    } catch {
      continue;
    }
    for (const sid of sids) {
      const s = String(sid);
      if (!teamKeysByStudentId.has(s)) teamKeysByStudentId.set(s, new Set());
      teamKeysByStudentId.get(s).add(row.team_key);
      if (row.tourn_id !== tournId) {
        if (!entryTournsByStudentId.has(s)) entryTournsByStudentId.set(s, new Set());
        entryTournsByStudentId.get(s).add(row.tourn_id);
      }
    }
  }

  // Collect all relevant team_keys (exact + individual student_id matches)
  const expandedKeySet = new Set();
  const keysForEntry = new Map(); // entry_id -> { sids, exactKey, allKeys }
  for (const e of targetEntries) {
    expandedKeySet.add(e.team_key);
    let sids = [];
    try {
      sids = JSON.parse(e.student_ids_json || '[]').map(String);
    } catch {
      sids = [];
    }
    const related = new Set([e.team_key]);
    for (const sid of sids) {
      const set = teamKeysByStudentId.get(sid);
      if (set) {
        for (const tk of set) {
          related.add(tk);
          expandedKeySet.add(tk);
        }
      }
    }
    keysForEntry.set(e.entry_id, { sids, exactKey: e.team_key, allKeys: [...related] });
  }

  const allLookupKeys = [...expandedKeySet];
  const ballotsByTeam = new Map();
  const entriesCountByTeam = new Map();

  if (allLookupKeys.length > 0) {
    // Chunk IN clauses safely for SQLite
    const chunkSize = 400;
    for (let i = 0; i < allLookupKeys.length; i += chunkSize) {
      const chunk = allLookupKeys.slice(i, i + chunkSize);
      const placeholders = chunk.map(() => '?').join(',');

      const ballotSql = activeHistoryFormat
        ? `SELECT * FROM ballots WHERE event_family = ? AND team_key IN (${placeholders}) ORDER BY tourn_date DESC, id DESC`
        : `SELECT * FROM ballots WHERE team_key IN (${placeholders}) ORDER BY tourn_date DESC, id DESC`;
      const rows = activeHistoryFormat
        ? db.prepare(ballotSql).all(activeHistoryFormat, ...chunk)
        : db.prepare(ballotSql).all(...chunk);

      for (const r of rows) {
        if (!ballotsByTeam.has(r.team_key)) ballotsByTeam.set(r.team_key, []);
        ballotsByTeam.get(r.team_key).push(r);
      }

      const compSql = activeHistoryFormat
        ? `SELECT team_key, COUNT(DISTINCT tourn_id) AS tourn_count FROM entries WHERE dropped = 0 AND tourn_id != ? AND event_family = ? AND team_key IN (${placeholders}) GROUP BY team_key`
        : `SELECT team_key, COUNT(DISTINCT tourn_id) AS tourn_count FROM entries WHERE dropped = 0 AND tourn_id != ? AND team_key IN (${placeholders}) GROUP BY team_key`;
      const compRows = activeHistoryFormat
        ? db.prepare(compSql).all(tournId, activeHistoryFormat, ...chunk)
        : db.prepare(compSql).all(tournId, ...chunk);

      for (const cr of compRows) {
        entriesCountByTeam.set(cr.team_key, cr.tourn_count);
      }
    }
  }

  const isUpcoming = (tournament.ballot_count || 0) === 0;

  // Analyze each team
  const teams = targetEntries.map((entry) => {
    const metaKeys = keysForEntry.get(entry.entry_id) || { sids: [], exactKey: entry.team_key, allKeys: [entry.team_key] };
    const exactBallots = ballotsByTeam.get(entry.team_key) || [];
    const exactFiltered = isUpcoming ? exactBallots.filter((b) => b.tourn_id !== tournId) : exactBallots;

    // For solo entries (LD/Congress), ALWAYS include all past ballots for that student across any event/partnership (respecting activeHistoryFormat).
    // For 2-person teams (PF/CX), prefer exact partnership ballots, falling back to individual student history if new partnership.
    let history = exactFiltered;
    if (metaKeys.sids.length === 1 || exactFiltered.length === 0) {
      const combined = [];
      for (const tk of metaKeys.allKeys) {
        const list = ballotsByTeam.get(tk) || [];
        for (const b of list) {
          if (isUpcoming && b.tourn_id === tournId) continue;
          combined.push(b);
        }
      }
      combined.sort((a, b) => (b.tourn_date || '').localeCompare(a.tourn_date || '') || b.id - a.id);
      history = combined;
    }
    // Deduplicate panel ballots into unique rounds for W-L record (majority vote wins the round)
    const roundMap = new Map();
    for (const b of history) {
      const rKey = `${b.tourn_id}:${b.event_id}:${b.round_id}:${b.section_id}:${b.entry_id}`;
      if (!roundMap.has(rKey)) {
        roundMap.set(rKey, {
          tourn_id: b.tourn_id,
          tourn_name: tournMap.get(b.tourn_id)?.name || `Tournament #${b.tourn_id}`,
          tourn_date: b.tourn_date,
          event_family: b.event_family,
          topic_label: b.topic_label,
          topic_resolution: b.topic_resolution,
          round_name: b.round_name,
          is_elim: b.is_elim,
          side: b.side,
          opponent_name: b.opponent_name,
          opponent_code: b.opponent_code,
          opponent_team_key: b.opponent_team_key,
          judges: [],
          votes_won: 0,
          votes_lost: 0,
          points: [],
          ranks: [],
        });
      }
      const rd = roundMap.get(rKey);
      rd.judges.push({
        judge_name: b.judge_name,
        judge_key: b.judge_key,
        judge_person_id: b.judge_person_id,
        won: b.won,
        speaker_points: b.speaker_points,
      });
      if (b.won === 1) rd.votes_won += 1;
      else if (b.won === 0) rd.votes_lost += 1;
      if (b.speaker_points != null) rd.points.push(b.speaker_points);
      if (b.rank_val != null) rd.ranks.push(b.rank_val);
    }

    let wins = 0;
    let losses = 0;
    let affWins = 0;
    let affLosses = 0;
    let negWins = 0;
    let negLosses = 0;
    let elimRounds = 0;
    let elimWins = 0;
    const allPoints = [];
    const allRanks = [];
    const topicStats = new Map();
    const recentRounds = [];
    const distinctTourns = new Set();

    for (const rd of roundMap.values()) {
      distinctTourns.add(rd.tourn_id);
      const hasDecision = rd.votes_won + rd.votes_lost > 0;
      const roundWon = hasDecision ? rd.votes_won >= rd.votes_lost : null;

      if (roundWon === true) wins += 1;
      else if (roundWon === false) losses += 1;

      if (rd.side === 1) {
        if (roundWon === true) affWins += 1;
        else if (roundWon === false) affLosses += 1;
      } else if (rd.side === 2) {
        if (roundWon === true) negWins += 1;
        else if (roundWon === false) negLosses += 1;
      }

      if (rd.is_elim) {
        elimRounds += 1;
        if (roundWon === true) elimWins += 1;
      }

      for (const p of rd.points) allPoints.push(p);
      for (const rk of rd.ranks) allRanks.push(rk);

      if (rd.topic_label) {
        if (!topicStats.has(rd.topic_label)) {
          topicStats.set(rd.topic_label, {
            topic_label: rd.topic_label,
            topic_resolution: rd.topic_resolution,
            wins: 0,
            losses: 0,
          });
        }
        const ts = topicStats.get(rd.topic_label);
        if (roundWon === true) ts.wins += 1;
        else if (roundWon === false) ts.losses += 1;
      }

      recentRounds.push({
        tourn_id: rd.tourn_id,
        tourn_name: rd.tourn_name,
        tourn_date: rd.tourn_date,
        event_family: rd.event_family,
        topic_label: rd.topic_label,
        round_name: rd.round_name,
        is_elim: Boolean(rd.is_elim),
        side: getSideLabel(rd.side, rd.event_family),
        opponent_name: rd.opponent_name || '—',
        opponent_code: rd.opponent_code || '',
        result: roundWon === true ? 'W' : roundWon === false ? 'L' : '—',
        panel_vote: hasDecision ? `${rd.votes_won}-${rd.votes_lost}` : '—',
        avg_points: rd.points.length > 0 ? round1(rd.points.reduce((a, b) => a + b, 0) / rd.points.length) : null,
        avg_rank: rd.ranks.length > 0 ? round1(rd.ranks.reduce((a, b) => a + b, 0) / rd.ranks.length) : null,
        judges: rd.judges.map((j) => j.judge_name),
      });
    }

    const totalRounds = wins + losses;
    const pastComps = Math.max(entriesCountByTeam.get(entry.team_key) || 0, distinctTourns.size);
    const tournamentsCount = isUpcoming ? pastComps : Math.max(pastComps + 1, distinctTourns.size);
    const avgPoints = allPoints.length > 0 ? round1(allPoints.reduce((a, b) => a + b, 0) / allPoints.length) : null;
    const avgRank = allRanks.length > 0 ? round1(allRanks.reduce((a, b) => a + b, 0) / allRanks.length) : null;

    const powerScore =
      totalRounds > 0 || avgRank != null
        ? computePowerScore({
            wins,
            losses,
            tournamentsCount: Math.max(1, tournamentsCount),
            elimWins,
            avgPoints,
            avgRank,
            eventFamily: entry.event_family,
          })
        : null;

    return {
      entry_id: entry.entry_id,
      team_key: entry.team_key,
      entry_name: entry.entry_name,
      entry_code: entry.entry_code,
      school_name: entry.school_name,
      event_id: entry.event_id,
      event_name: entry.event_name || entry.event_family,
      event_family: entry.event_family,
      student_ids: JSON.parse(entry.student_ids_json || '[]'),
      student_names: JSON.parse(entry.student_names_json || '[]'),
      tournaments_count: tournamentsCount,
      total_rounds: totalRounds,
      wins,
      losses,
      win_rate: totalRounds > 0 ? round1((wins / totalRounds) * 100) : null,
      aff_wins: affWins,
      aff_losses: affLosses,
      aff_win_rate: affWins + affLosses > 0 ? round1((affWins / (affWins + affLosses)) * 100) : null,
      neg_wins: negWins,
      neg_losses: negLosses,
      neg_win_rate: negWins + negLosses > 0 ? round1((negWins / (negWins + negLosses)) * 100) : null,
      elim_rounds: elimRounds,
      elim_wins: elimWins,
      avg_speaker_points: avgPoints,
      avg_rank: avgRank,
      power_score: powerScore,
      tier: getTier(powerScore ?? 0, totalRounds),
      past_formats: [...new Set(history.map((b) => b.event_family).filter(Boolean))],
      topics: [...topicStats.values()],
      recent_rounds: recentRounds.slice(0, 30),
    };
  });

  // Sort teams by power score descending, then win rate, then total rounds, then name
  teams.sort((a, b) => {
    if ((b.power_score ?? -1) !== (a.power_score ?? -1)) return (b.power_score ?? -1) - (a.power_score ?? -1);
    if ((b.win_rate ?? -1) !== (a.win_rate ?? -1)) return (b.win_rate ?? -1) - (a.win_rate ?? -1);
    if (b.total_rounds !== a.total_rounds) return b.total_rounds - a.total_rounds;
    return a.entry_name.localeCompare(b.entry_name);
  });
  teams.forEach((t, idx) => {
    t.rank = idx + 1;
  });

  // Analyze every judge entered in the target tournament
  const targetJudges = db.prepare(`
    SELECT * FROM judges WHERE tourn_id = ? ORDER BY last_name ASC, first_name ASC
  `).all(tournId);

  // Pull ballots across the DB for matching judges (respecting activeHistoryFormat if set)
  const allBallots = activeHistoryFormat
    ? db.prepare('SELECT * FROM ballots WHERE event_family = ? ORDER BY tourn_date DESC, id DESC').all(activeHistoryFormat)
    : db.prepare('SELECT * FROM ballots ORDER BY tourn_date DESC, id DESC').all();

  const ballotsByPersonId = new Map();
  const ballotsByNormName = new Map();
  for (const b of allBallots) {
    if (b.judge_person_id) {
      if (!ballotsByPersonId.has(b.judge_person_id)) ballotsByPersonId.set(b.judge_person_id, []);
      ballotsByPersonId.get(b.judge_person_id).push(b);
    }
    const nn = normalizeName(b.judge_name);
    if (nn) {
      if (!ballotsByNormName.has(nn)) ballotsByNormName.set(nn, []);
      ballotsByNormName.get(nn).push(b);
    }
  }

  const judges = targetJudges.map((j) => {
    const normName = normalizeName(j.full_name);
    const matchedBallots =
      (j.judge_person_id && ballotsByPersonId.get(j.judge_person_id)) ||
      ballotsByNormName.get(normName) ||
      [];

    // Resolve judge_person_id from matched ballots if missing on upcoming tournament roster
    const resolvedPersonId =
      j.judge_person_id ||
      matchedBallots.find((b) => b.judge_person_id)?.judge_person_id ||
      null;

    // Group matched ballots by section (one verdict per judged round)
    const roundGroups = new Map();
    for (const b of matchedBallots) {
      const k = `${b.tourn_id}:${b.event_id}:${b.round_id}:${b.section_id}`;
      if (!roundGroups.has(k)) roundGroups.set(k, []);
      roundGroups.get(k).push(b);
    }

    let affVotes = 0;
    let negVotes = 0;
    let panelRounds = 0;
    let panelAgreed = 0;
    const allPts = [];
    const winPts = [];
    const losePts = [];
    const eventsSet = new Set();
    const tournsSet = new Set();
    const topicMap = new Map();
    const verdicts = [];

    for (const group of roundGroups.values()) {
      const first = group[0];
      tournsSet.add(first.tourn_id);
      eventsSet.add(first.event_family);

      const affBallot = group.find((b) => b.side === 1);
      const negBallot = group.find((b) => b.side === 2);
      const winnerBallot = group.find((b) => b.won === 1);
      const loserBallot = group.find((b) => b.won === 0);

      for (const b of group) {
        if (b.speaker_points != null) {
          allPts.push(b.speaker_points);
          if (b.won === 1) winPts.push(b.speaker_points);
          else if (b.won === 0) losePts.push(b.speaker_points);
        }
      }

      if (winnerBallot) {
        if (winnerBallot.side === 1) affVotes += 1;
        else if (winnerBallot.side === 2) negVotes += 1;

        if (winnerBallot.panel_size >= 2 && winnerBallot.panel_agreed != null) {
          panelRounds += 1;
          if (winnerBallot.panel_agreed === 1) panelAgreed += 1;
        }

        if (first.topic_label) {
          if (!topicMap.has(first.topic_label)) {
            topicMap.set(first.topic_label, {
              topic_label: first.topic_label,
              topic_resolution: first.topic_resolution,
              rounds: 0,
              aff_votes: 0,
              neg_votes: 0,
            });
          }
          const tm = topicMap.get(first.topic_label);
          tm.rounds += 1;
          if (winnerBallot.side === 1) tm.aff_votes += 1;
          else if (winnerBallot.side === 2) tm.neg_votes += 1;
        }

        verdicts.push({
          tourn_id: first.tourn_id,
          tourn_name: tournMap.get(first.tourn_id)?.name || `Tournament #${first.tourn_id}`,
          tourn_date: first.tourn_date,
          event_family: first.event_family,
          topic_label: first.topic_label,
          topic_resolution: first.topic_resolution,
          round_name: first.round_name,
          is_elim: Boolean(first.is_elim),
          aff_team: affBallot ? `${affBallot.entry_name}${affBallot.entry_code ? ` (${affBallot.entry_code})` : ''}` : '—',
          neg_team: negBallot ? `${negBallot.entry_name}${negBallot.entry_code ? ` (${negBallot.entry_code})` : ''}` : '—',
          voted_for: winnerBallot.entry_name,
          voted_for_code: winnerBallot.entry_code,
          voted_side: getSideLabel(winnerBallot.side, first.event_family),
          winner_points: winnerBallot.speaker_points != null ? round1(winnerBallot.speaker_points) : null,
          loser_points: loserBallot?.speaker_points != null ? round1(loserBallot.speaker_points) : null,
          panel_size: winnerBallot.panel_size,
          panel_agreed: winnerBallot.panel_agreed === null ? null : Boolean(winnerBallot.panel_agreed),
        });
      }
    }

    const decidedRounds = affVotes + negVotes;
    const affPct = decidedRounds > 0 ? round1((affVotes / decidedRounds) * 100) : null;
    const negPct = decidedRounds > 0 ? round1((negVotes / decidedRounds) * 100) : null;
    const squirrelRate = panelRounds > 0 ? round1(((panelRounds - panelAgreed) / panelRounds) * 100) : null;

    let biasLabel = 'No History Yet';
    let biasSeverity = 'neutral';
    if (decidedRounds >= 3) {
      if (affPct >= 62) {
        biasLabel = `Aff/Pro Lean (${affPct}%)`;
        biasSeverity = 'aff';
      } else if (negPct >= 62) {
        biasLabel = `Neg/Con Lean (${negPct}%)`;
        biasSeverity = 'neg';
      } else {
        biasLabel = 'Balanced';
        biasSeverity = 'balanced';
      }
    } else if (decidedRounds > 0) {
      biasLabel = `Small Sample (${decidedRounds} rd${decidedRounds === 1 ? '' : 's'})`;
      biasSeverity = 'neutral';
    }

    let archetype = 'Likely Parent / New';
    if (roundGroups.size >= 3) {
      if (squirrelRate != null && squirrelRate >= 35 && panelRounds >= 2) {
        archetype = 'High Squirrel / Wildcard';
      } else if (biasSeverity === 'aff') {
        archetype = 'Aff/Pro Leaning';
      } else if (biasSeverity === 'neg') {
        archetype = 'Neg/Con Leaning';
      } else if (roundGroups.size >= 8) {
        archetype = 'Experienced Balanced';
      } else {
        archetype = 'Moderate Experience';
      }
    }

    return {
      judge_id: j.judge_id,
      judge_key: j.judge_key,
      judge_person_id: resolvedPersonId,
      full_name: j.full_name,
      school_name: j.school_name,
      category_name: j.category_name,
      active: Boolean(j.active),
      tournaments_judged: tournsSet.size,
      rounds_judged: roundGroups.size,
      decided_rounds: decidedRounds,
      aff_votes: affVotes,
      neg_votes: negVotes,
      aff_pct: affPct,
      neg_pct: negPct,
      bias_label: biasLabel,
      bias_severity: biasSeverity,
      archetype,
      panel_rounds: panelRounds,
      squirrel_rate: squirrelRate,
      avg_speaker_points: allPts.length > 0 ? round1(allPts.reduce((a, b) => a + b, 0) / allPts.length) : null,
      winner_avg_points: winPts.length > 0 ? round1(winPts.reduce((a, b) => a + b, 0) / winPts.length) : null,
      loser_avg_points: losePts.length > 0 ? round1(losePts.reduce((a, b) => a + b, 0) / losePts.length) : null,
      events_judged: [...eventsSet],
      topics_judged: [...topicMap.values()],
      verdicts: verdicts.slice(0, 40),
      paradigm_url: resolvedPersonId
        ? `https://www.tabroom.com/index/paradigm.mhtml?judge_person_id=${resolvedPersonId}`
        : `https://www.tabroom.com/index/paradigm.mhtml?search_first=${encodeURIComponent(j.first_name || '')}&search_last=${encodeURIComponent(j.last_name || '')}`,
    };
  });

  // Sort judges by rounds judged desc, then name
  judges.sort((a, b) => {
    if (b.rounds_judged !== a.rounds_judged) return b.rounds_judged - a.rounds_judged;
    return a.full_name.localeCompare(b.full_name);
  });

  // Judge pool archetype breakdown
  const archetypeCounts = {};
  for (const j of judges) {
    archetypeCounts[j.archetype] = (archetypeCounts[j.archetype] || 0) + 1;
  }

  // School power summary
  const schoolAgg = new Map();
  for (const t of teams) {
    if (!schoolAgg.has(t.school_name)) {
      schoolAgg.set(t.school_name, { school_name: t.school_name, entries: 0, scouted: 0, totalWins: 0, totalLosses: 0, powerSum: 0 });
    }
    const sa = schoolAgg.get(t.school_name);
    sa.entries += 1;
    sa.totalWins += t.wins;
    sa.totalLosses += t.losses;
    if (t.total_rounds > 0) {
      sa.scouted += 1;
      sa.powerSum += t.power_score;
    }
  }
  const topSchools = [...schoolAgg.values()]
    .map((s) => ({
      ...s,
      avg_power: s.scouted > 0 ? round1(s.powerSum / s.scouted) : 0,
      win_rate: s.totalWins + s.totalLosses > 0 ? round1((s.totalWins / (s.totalWins + s.totalLosses)) * 100) : null,
    }))
    .sort((a, b) => b.avg_power - a.avg_power || b.entries - a.entries)
    .slice(0, 12);

  // Topic side-bias stats scoped to activeHistoryFormat or this tournament's event family(ies)
  const activeFamilies = activeHistoryFormat
    ? [activeHistoryFormat]
    : [...new Set(teams.map((t) => t.event_family).filter(Boolean))];
  const famClause = activeFamilies.length > 0 ? `AND event_family IN (${activeFamilies.map(() => '?').join(',')})` : '';
  const topicBreakdown = db.prepare(`
    SELECT
      topic_label,
      MAX(topic_resolution) AS topic_resolution,
      event_family,
      COUNT(*) AS ballot_count,
      SUM(CASE WHEN side = 1 AND won = 1 THEN 1 ELSE 0 END) AS aff_wins,
      SUM(CASE WHEN side = 2 AND won = 1 THEN 1 ELSE 0 END) AS neg_wins,
      AVG(speaker_points) AS avg_points
    FROM ballots
    WHERE topic_label IS NOT NULL AND won IS NOT NULL ${famClause}
    GROUP BY topic_label, event_family
    ORDER BY ballot_count DESC
    LIMIT 20
  `).all(...activeFamilies).map((row) => {
    const total = (row.aff_wins || 0) + (row.neg_wins || 0);
    return {
      ...row,
      decided: total,
      aff_win_pct: total > 0 ? round1((row.aff_wins / total) * 100) : null,
      neg_win_pct: total > 0 ? round1((row.neg_wins / total) * 100) : null,
      avg_points: round1(row.avg_points),
    };
  });

  const scoutedTeams = teams.filter((t) => t.total_rounds > 0);
  const scoutedJudges = judges.filter((j) => j.rounds_judged > 0);

  return {
    tournament,
    events: debateEvents,
    active_history_format: activeHistoryFormat || 'ALL',
    summary: {
      total_entries: teams.length,
      scouted_entries: scoutedTeams.length,
      total_judges: judges.length,
      scouted_judges: scoutedJudges.length,
      schools_count: schoolAgg.size,
      avg_field_power: scoutedTeams.length > 0
        ? round1(scoutedTeams.reduce((acc, t) => acc + t.power_score, 0) / scoutedTeams.length)
        : null,
      s_tier_count: teams.filter((t) => t.tier === 'S').length,
      a_tier_count: teams.filter((t) => t.tier === 'A').length,
    },
    teams,
    judges,
    judge_archetypes: archetypeCounts,
    top_schools: topSchools,
    all_schools: [...schoolAgg.keys()].sort(),
    topic_breakdown: topicBreakdown,
    db_summary: getDatabaseSummary(),
  };
}

export function generatePrepBrief({ tournId, ourTeamKey, opponentTeamKey, judgeKey }) {
  const report = getTournamentReport(tournId);
  if (!report) throw new Error(`Tournament #${tournId} not found.`);

  const ourTeam = ourTeamKey ? report.teams.find((t) => t.team_key === ourTeamKey) : null;
  const opponent = opponentTeamKey ? report.teams.find((t) => t.team_key === opponentTeamKey) : null;
  const judge = judgeKey ? report.judges.find((j) => j.judge_key === judgeKey) : null;

  // Check direct head-to-head history across DB
  let headToHead = [];
  if (ourTeam && opponent) {
    headToHead = db.prepare(`
      SELECT b.tourn_date, t.name AS tourn_name, b.round_name, b.topic_label, b.side, b.won, b.judge_name
      FROM ballots b
      LEFT JOIN tournaments t ON t.tourn_id = b.tourn_id
      WHERE b.team_key = ? AND b.opponent_team_key = ?
      ORDER BY b.tourn_date DESC
    `).all(ourTeam.team_key, opponent.team_key);
  }

  const recommendations = [];

  if (judge) {
    if (judge.bias_severity === 'aff') {
      recommendations.push(
        `Side Strategy: ${judge.full_name} votes Aff/Pro ${judge.aff_pct}% of the time across ${judge.decided_rounds} decided rounds. Prioritize winning the flip for Aff/Pro if possible, or prepare strong framework/presumption turns on Neg/Con.`
      );
    } else if (judge.bias_severity === 'neg') {
      recommendations.push(
        `Side Strategy: ${judge.full_name} votes Neg/Con ${judge.neg_pct}% of the time across ${judge.decided_rounds} decided rounds. Favor Neg/Con if you win the flip; on Aff/Pro, preempt standard status-quo/disad defense early.`
      );
    } else if (judge.decided_rounds > 0) {
      recommendations.push(
        `Side Strategy: ${judge.full_name} has a balanced record (${judge.aff_pct}% Aff / ${judge.neg_pct}% Neg across ${judge.decided_rounds} rounds). Pick whichever side your team executes cleanest.`
      );
    }

    if (judge.squirrel_rate != null && judge.squirrel_rate >= 30) {
      recommendations.push(
        `Panel Alert: ${judge.full_name} dissents on ${judge.squirrel_rate}% of multi-judge panels (${judge.panel_rounds} panels). Do not rely on implicit conventions—explicitly signpost voters and weigh impacts cleanly.`
      );
    }

    if (judge.avg_speaker_points != null) {
      recommendations.push(
        `Speaker Point Baseline: Averages ${judge.avg_speaker_points} pts (${judge.winner_avg_points ?? '—'} to winners vs ${judge.loser_avg_points ?? '—'} to losers).`
      );
    }
  }

  if (opponent) {
    if (opponent.tier === 'S' || opponent.tier === 'A') {
      recommendations.push(
        `Opponent Threat (${opponent.tier}-Tier, Score ${opponent.power_score}): ${opponent.entry_name} (${opponent.school_name}) is ${opponent.wins}-${opponent.losses} (${opponent.win_rate}%) across ${opponent.tournaments_count} tournament(s) with ${opponent.elim_wins} elim win(s).`
      );
    }
    if (opponent.aff_win_rate != null && opponent.neg_win_rate != null) {
      const diff = opponent.aff_win_rate - opponent.neg_win_rate;
      if (diff >= 15) {
        recommendations.push(
          `Opponent Side Split: ${opponent.entry_name} is notably stronger on Aff/Pro (${opponent.aff_win_rate}%) than Neg/Con (${opponent.neg_win_rate}%). Force them onto Neg/Con if you control side choice.`
        );
      } else if (diff <= -15) {
        recommendations.push(
          `Opponent Side Split: ${opponent.entry_name} is notably stronger on Neg/Con (${opponent.neg_win_rate}%) than Aff/Pro (${opponent.aff_win_rate}%). Put them on Aff/Pro if you control side choice.`
        );
      }
    }
  }

  if (recommendations.length === 0) {
    recommendations.push(
      'Ingest additional past circuit tournaments to unlock historical win/loss splits, side biases, and head-to-head trends for this matchup.'
    );
  }

  return {
    tournament: report.tournament,
    our_team: ourTeam,
    opponent,
    judge,
    head_to_head: headToHead,
    recommendations,
  };
}

export function buildMarkdownExport(report) {
  const { tournament, summary, teams, judges } = report;
  const lines = [
    `# Scouting Report: ${tournament.name}`,
    `**Dates:** ${tournament.start_date || 'TBD'} to ${tournament.end_date || 'TBD'} | **Location:** ${[tournament.city, tournament.state].filter(Boolean).join(', ') || 'Online / TBD'}`,
    `**Tabroom Link:** ${tournament.source_url}`,
    '',
    `## Field Overview`,
    `- **Debate Entries:** ${summary.total_entries} (${summary.scouted_entries} with historical round data)`,
    `- **Judges Entered:** ${summary.total_judges} (${summary.scouted_judges} with voting history)`,
    `- **Schools Represented:** ${summary.schools_count}`,
    `- **S-Tier / A-Tier Threats:** ${summary.s_tier_count} S-Tier, ${summary.a_tier_count} A-Tier`,
    '',
    `## Top Ranked Teams`,
    `| Rank | Team | School | Event | Tourns | W-L | Win % | Avg Pts | Power | Tier |`,
    `|---:|---|---|---|---:|---:|---:|---:|---:|---|`,
  ];

  for (const t of teams.slice(0, 40)) {
    lines.push(
      `| ${t.rank} | ${t.entry_name} | ${t.school_name} | ${t.event_family} | ${t.tournaments_count} | ${t.wins}-${t.losses} | ${t.win_rate != null ? `${t.win_rate}%` : '—'} | ${t.avg_speaker_points ?? '—'} | ${t.power_score} | ${t.tier} |`
    );
  }

  lines.push(
    '',
    `## Judge Voting Profiles`,
    `| Judge | School | Rounds | Aff/Pro % | Neg/Con % | Bias | Squirrel % | Avg Pts |`,
    `|---|---|---:|---:|---:|---|---:|---:|`
  );

  for (const j of judges.slice(0, 40)) {
    lines.push(
      `| ${j.full_name} | ${j.school_name} | ${j.rounds_judged} | ${j.aff_pct != null ? `${j.aff_pct}%` : '—'} | ${j.neg_pct != null ? `${j.neg_pct}%` : '—'} | ${j.bias_label} | ${j.squirrel_rate != null ? `${j.squirrel_rate}%` : '—'} | ${j.avg_speaker_points ?? '—'} |`
    );
  }

  return lines.join('\n');
}
