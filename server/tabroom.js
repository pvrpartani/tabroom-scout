import https from 'node:https';
import zlib from 'node:zlib';
import db from './db.js';
import { classifyEventFamily, isDebateFamily, resolveDebateTopic } from './topics.js';

const USER_AGENT = 'TabroomScout/1.0 (+https://github.com/pvrpartani/tabroom-scout)';

// Verified 2026-2027 season high-volume regional & national TOC circuit tournaments (public JSON with ballots)
export const SEASON_2026_27_IDS = [
  // California / Bay Area / CFL / West Circuit (prioritized first for fast regional sync)
  39935, // Stephen Stewart Memorial Invitational (Sep 2026, CA)
  39924, // John Lewis SVUDL / formerly SCU Dempsey-Cronin (Nov 2026, CA)
  41209, // CFL Super Debate 1 (Oct 2026, CA)
  41213, // CFL Parli Policy (Nov 2026, CA)
  41214, // CFL LD PF (Nov 2026, CA)
  40450, // Jack Howe Memorial Tournament (Oct 2026, CA)
  40374, // Quarry Lane Invitational (Oct 2026, CA)
  40829, // Regent Legacy Invitational (Dec 2026, CA)
  40414, // The Aggie Invitational at UC Davis (Oct 2026, CA)
  40372, // UCLA Invitational (Oct 2026, CA)
  41249, // Nano Nagle Tournament (Oct 2026, CA)
  41454, // Karen Keefer Novice Invitational (Oct 2026, CA)
  40494, // Damus Hollywood Invitational (Nov 2026, CA)
  40906, // La Costa Canyon Winter Classic (Dec 2026, CA)
  39906, // The Meadows School Invitational (Oct 2026, NV)
  41206, // DVC Viking Invitational (Nov 2026, CA)
  41226, // National Parliamentary Debate Invitational (Nov 2026, CA)
  41527, // GGSA Debate 1 LD Policy PF (Oct 2026, CA)
  42205, // GGSA Debate 2 Policy LD PF (Nov 2026, CA)
  41211, // CFL Congress 1 (Oct 2026, CA)
  41215, // CFL Congress 2 (Dec 2026, CA)
  // Major National TOC Circuit (Fall 2026)
  40192, // Greenhill Fall Classic (Sep 2026, TX)
  38436, // Yale Invitational (Oct 2026, CT)
  39028, // New York City Invitational / Bronx (Oct 2026, NY)
  40242, // Heart of Texas / St. Mark's Invitational (Oct 2026, TX)
  38785, // Florida Blue Key Speech & Debate (Oct 2026, FL)
  38061, // Apple Valley MinneApple Debate Tournament (Nov 2026, MN)
  39301, // Glenbrooks Speech and Debate Tournament (Nov 2026, IL/Online)
  40811, // Princeton Classic (Dec 2026, NJ)
  38583, // The Longhorn Classic (Dec 2026, TX)
];

// Backward-compatible alias
export const FALL_2026_CIRCUIT_IDS = SEASON_2026_27_IDS;

/**
 * Parse a Tabroom URL or raw tournament ID into { tournId, eventId }
 */
export function parseTabroomInput(input) {
  const trimmed = String(input || '').trim();
  if (!trimmed) throw new Error('Please provide a Tabroom tournament URL or numeric tournament ID.');

  if (/^\d{4,7}$/.test(trimmed)) {
    return { tournId: parseInt(trimmed, 10), eventId: null, sourceUrl: `https://www.tabroom.com/index/tourn/index.mhtml?tourn_id=${trimmed}` };
  }

  let url;
  try {
    url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    throw new Error('Could not parse URL. Paste a Tabroom link containing tourn_id=... or enter the numeric tournament ID.');
  }

  const tournParam = url.searchParams.get('tourn_id');
  const eventParam = url.searchParams.get('event_id');

  if (!tournParam || !/^\d+$/.test(tournParam)) {
    // Fallback regex in case URL was copied weirdly
    const match = trimmed.match(/tourn_id=(\d+)/i);
    if (!match) {
      throw new Error('No tourn_id parameter found in that Tabroom link. Example: https://www.tabroom.com/index/tourn/fields.mhtml?tourn_id=40829');
    }
    return {
      tournId: parseInt(match[1], 10),
      eventId: eventParam && /^\d+$/.test(eventParam) ? parseInt(eventParam, 10) : null,
      sourceUrl: trimmed,
    };
  }

  return {
    tournId: parseInt(tournParam, 10),
    eventId: eventParam && /^\d+$/.test(eventParam) ? parseInt(eventParam, 10) : null,
    sourceUrl: trimmed,
  };
}

/**
 * IPv4-forced HTTPS GET helper (Tabroom IPv6 frequently times out from cloud hosts).
 */
function httpsGetIPv4(urlStr, timeoutMs = 25000, redirects = 3) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      urlStr,
      {
        family: 4,
        headers: {
          'User-Agent': USER_AGENT,
          'Accept-Encoding': 'gzip, deflate',
          Accept: 'application/json, text/html, */*',
        },
        timeout: timeoutMs,
      },
      (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
          const nextUrl = new URL(res.headers.location, urlStr).toString();
          res.resume();
          resolve(httpsGetIPv4(nextUrl, timeoutMs, redirects - 1));
          return;
        }
        if (res.statusCode >= 400) {
          res.resume();
          reject(new Error(`Tabroom returned HTTP ${res.statusCode} for ${urlStr}`));
          return;
        }

        const chunks = [];
        let stream = res;
        const enc = (res.headers['content-encoding'] || '').toLowerCase();
        if (enc === 'gzip') stream = res.pipe(zlib.createGunzip());
        else if (enc === 'deflate') stream = res.pipe(zlib.createInflate());

        stream.on('data', (c) => chunks.push(c));
        stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        stream.on('error', reject);
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Timed out connecting to Tabroom (${timeoutMs}ms)`));
    });
    req.on('error', reject);
  });
}

function normalizeName(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildTeamKey(studentIds, entryName, schoolName) {
  const cleanIds = (studentIds || [])
    .map((id) => String(id).trim())
    .filter((id) => /^\d+$/.test(id))
    .sort();
  if (cleanIds.length > 0) {
    return `stu:${cleanIds.join('-')}`;
  }
  return `name:${normalizeName(schoolName)}::${normalizeName(entryName)}`;
}

function buildJudgeKey(judgePersonId, chapterJudgeId, first, last) {
  if (judgePersonId && Number(judgePersonId) > 0) {
    return `person:${Number(judgePersonId)}`;
  }
  const norm = normalizeName(`${first || ''} ${last || ''}`);
  if (norm) return `jname:${norm}`;
  if (chapterJudgeId && Number(chapterJudgeId) > 0) {
    return `chapj:${Number(chapterJudgeId)}`;
  }
  return `jname:unknown`;
}

/**
 * Fetch and ingest a full Tabroom tournament into SQLite via /api/download_data.mhtml
 */
export async function ingestTournament(tournId, sourceUrl = null, forceRefresh = false) {
  const existing = db.prepare('SELECT * FROM tournaments WHERE tourn_id = ?').get(tournId);
  if (existing && !forceRefresh) {
    return { tournament: existing, cached: true };
  }

  const apiUrl = `https://www.tabroom.com/api/download_data.mhtml?tourn_id=${tournId}`;
  const rawText = await httpsGetIPv4(apiUrl, 30000);

  let data;
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error(
      `Tabroom did not return valid JSON for tournament #${tournId}. The tournament may be private or the ID may not exist.`
    );
  }

  if (!data || !data.id) {
    throw new Error(`Tournament #${tournId} returned empty data from Tabroom.`);
  }

  // Build school & student lookup maps
  const schoolById = new Map();
  const studentById = new Map();
  const rawEntries = [];

  for (const school of data.schools || []) {
    const sid = String(school.id);
    const schoolName = school.name || school.code || `School ${sid}`;
    schoolById.set(sid, schoolName);

    for (const stu of school.students || []) {
      const fullName = `${stu.first || ''} ${stu.last || ''}`.trim();
      studentById.set(String(stu.id), fullName);
    }

    for (const entry of school.entries || []) {
      rawEntries.push({ ...entry, _schoolName: schoolName });
    }
  }

  // Build event metadata & map of judge_id -> judge_person_id from ballots
  const eventMeta = new Map();
  const judgePersonByJudgeId = new Map();
  const judgePersonByName = new Map();

  for (const cat of data.categories || []) {
    const catName = cat.name || 'General';
    for (const ev of cat.events || []) {
      const family = classifyEventFamily(ev.name, ev.abbr, ev.type);
      const topic = resolveDebateTopic(family, data.start, ev.name);
      eventMeta.set(Number(ev.id), {
        event_id: Number(ev.id),
        category_name: catName,
        name: ev.name || `Event ${ev.id}`,
        abbr: ev.abbr || '',
        type: ev.type || '',
        event_family: family,
        topic_label: topic.label,
        topic_resolution: topic.resolution,
        rounds: ev.rounds || [],
      });

      // Pre-scan ballots to recover global judge_person IDs for judges in the pool
      for (const rd of ev.rounds || []) {
        for (const sec of rd.sections || []) {
          for (const b of sec.ballots || []) {
            if (b.judge && b.judge_person) {
              judgePersonByJudgeId.set(String(b.judge), Number(b.judge_person));
            }
            if (b.judge_person && (b.judge_first || b.judge_last)) {
              const jn = normalizeName(`${b.judge_first || ''} ${b.judge_last || ''}`);
              if (jn) judgePersonByName.set(jn, Number(b.judge_person));
            }
          }
        }
      }
    }
  }

  // Entry map for ballot resolution
  const entryById = new Map();
  const entryCountsByEvent = new Map();
  const parsedEntries = [];

  for (const e of rawEntries) {
    const evId = Number(e.event);
    const meta = eventMeta.get(evId);
    const family = meta ? meta.event_family : 'Debate';
    const studentIds = (e.students || []).map((s) => String(s));
    const studentNames = studentIds.map((id) => studentById.get(id)).filter(Boolean);
    const entryName = e.name || studentNames.join(' & ') || e.code || `Entry ${e.id}`;
    const schoolName = e._schoolName || schoolById.get(String(e.school)) || 'Independent';
    const teamKey = buildTeamKey(studentIds, entryName, schoolName);

    const record = {
      tourn_id: tournId,
      event_id: evId,
      entry_id: Number(e.id),
      team_key: teamKey,
      entry_name: entryName,
      entry_code: e.code || '',
      school_name: schoolName,
      student_ids_json: JSON.stringify(studentIds),
      student_names_json: JSON.stringify(studentNames),
      dropped: e.dropped ? 1 : 0,
      waitlist: e.waitlist ? 1 : 0,
      event_family: family,
    };

    parsedEntries.push(record);
    entryById.set(Number(e.id), record);
    if (!record.dropped && !record.waitlist) {
      entryCountsByEvent.set(evId, (entryCountsByEvent.get(evId) || 0) + 1);
    }
  }

  // Parse judges across all categories
  const parsedJudges = [];
  const seenJudgeIds = new Set();

  for (const cat of data.categories || []) {
    const catName = cat.name || 'General';
    for (const j of cat.judges || []) {
      const jid = Number(j.id);
      if (seenJudgeIds.has(jid)) continue;
      seenJudgeIds.add(jid);

      const first = (j.first || '').trim();
      const last = (j.last || '').trim();
      const fullName = `${first} ${last}`.trim() || `Judge ${jid}`;
      const normName = normalizeName(fullName);
      const judgePersonId =
        judgePersonByJudgeId.get(String(jid)) ||
        (j.person ? Number(j.person) : null) ||
        judgePersonByName.get(normName) ||
        null;
      const chapterJudgeId = j.chapter_judge ? Number(j.chapter_judge) : null;
      const judgeKey = buildJudgeKey(judgePersonId, chapterJudgeId, first, last);
      const schoolName = schoolById.get(String(j.school)) || 'Hired / Independent';

      parsedJudges.push({
        tourn_id: tournId,
        judge_id: jid,
        judge_key: judgeKey,
        judge_person_id: judgePersonId,
        chapter_judge_id: chapterJudgeId,
        first_name: first,
        last_name: last,
        full_name: fullName,
        school_name: schoolName,
        category_name: catName,
        active: j.active === 0 ? 0 : 1,
      });
    }
  }

  // Parse rounds & ballots for debate events
  const parsedBallots = [];
  let totalRounds = 0;

  for (const [, ev] of eventMeta.entries()) {
    if (!isDebateFamily(ev.event_family)) continue;

    for (const rd of ev.rounds || []) {
      totalRounds += 1;
      const roundId = Number(rd.id) || 0;
      const roundName = String(rd.label || rd.name || 'Round');
      const roundType = String(rd.type || '').toLowerCase();
      const roundNameLower = roundName.toLowerCase();
      const isPrelim = roundType.includes('prelim') || roundNameLower.includes('prelim') || roundType === 'highlow' || roundType === 'highhigh';
      const isElim =
        !isPrelim &&
        ['elim', 'final', 'quarter', 'semi', 'octa', 'double', 'triple'].some(
          (k) => roundType.includes(k) || roundNameLower.includes(k)
        )
          ? 1
          : 0;

      for (const sec of rd.sections || []) {
        const sectionId = Number(sec.id) || 0;
        const rawBallots = sec.ballots || [];
        if (rawBallots.length === 0) continue;

        // Group ballots in this section by judge to pair Aff/Pro vs Neg/Con and compute panel majority
        const byJudge = new Map();
        for (const b of rawBallots) {
          if (b.bye || b.noshow) continue;
          const jid = String(b.judge || b.judge_person || 'unknown');
          if (!byJudge.has(jid)) byJudge.set(jid, []);
          byJudge.get(jid).push(b);
        }

        const panelSize = byJudge.size;
        // Count judge votes per entry in this section for panel agreement / squirrel calculation
        const votesByEntry = new Map();
        for (const [, jBallots] of byJudge.entries()) {
          for (const b of jBallots) {
            const winScore = (b.scores || []).find((s) => s.tag === 'winloss');
            if (winScore && Number(winScore.value) === 1) {
              const eid = Number(b.entry);
              votesByEntry.set(eid, (votesByEntry.get(eid) || 0) + 1);
            }
          }
        }

        let majorityWinnerEntryId = null;
        if (panelSize >= 2 && votesByEntry.size > 0) {
          let bestCount = -1;
          for (const [eid, cnt] of votesByEntry.entries()) {
            if (cnt > bestCount) {
              bestCount = cnt;
              majorityWinnerEntryId = eid;
            }
          }
        }

        for (const [, jBallots] of byJudge.entries()) {
          // For 2-team debates (PF, LD, CX, WSD, Parli), pair opponent
          const distinctEntries = jBallots.map((b) => Number(b.entry));

          for (const b of jBallots) {
            const entryId = Number(b.entry);
            const entryObj = entryById.get(entryId);
            const entryName = entryObj?.entry_name || b.entry_name || b.entry_code || `Entry ${entryId}`;
            const entryCode = entryObj?.entry_code || b.entry_code || '';
            const schoolName = entryObj?.school_name || '';
            const teamKey = entryObj?.team_key || buildTeamKey([], entryName, schoolName);

            // Opponent (in 2-entry rounds)
            let oppEntryId = null;
            let oppTeamKey = null;
            let oppName = null;
            let oppCode = null;
            if (distinctEntries.length === 2) {
              const oppBallot = jBallots.find((ob) => Number(ob.entry) !== entryId);
              if (oppBallot) {
                oppEntryId = Number(oppBallot.entry);
                const oppObj = entryById.get(oppEntryId);
                oppTeamKey = oppObj?.team_key || buildTeamKey([], oppBallot.entry_name, '');
                oppName = oppObj?.entry_name || oppBallot.entry_name || oppBallot.entry_code || '';
                oppCode = oppObj?.entry_code || oppBallot.entry_code || '';
              }
            }

            const scores = b.scores || [];
            const winScore = scores.find((s) => s.tag === 'winloss');
            const pointScores = scores.filter((s) => s.tag === 'point' && s.value != null && !Number.isNaN(Number(s.value)));
            const rankScore = scores.find((s) => s.tag === 'rank' && s.value != null && !Number.isNaN(Number(s.value)));

            const won = winScore != null ? (Number(winScore.value) === 1 ? 1 : 0) : null;
            const avgPoints =
              pointScores.length > 0
                ? pointScores.reduce((acc, s) => acc + Number(s.value), 0) / pointScores.length
                : null;
            const rankVal = rankScore != null ? Number(rankScore.value) : null;

            // Skip ballots with no recorded decision/rank/points yet
            if (won === null && avgPoints === null && rankVal === null) continue;

            const jFirst = (b.judge_first || '').trim();
            const jLast = (b.judge_last || '').trim();
            const jName = `${jFirst} ${jLast}`.trim() || `Judge ${b.judge || ''}`;
            const jPersonId = b.judge_person ? Number(b.judge_person) : null;
            const jKey = buildJudgeKey(jPersonId, null, jFirst, jLast);

            let panelAgreed = null;
            if (panelSize >= 2 && majorityWinnerEntryId != null && won !== null) {
              const judgeVotedForMajority =
                (won === 1 && entryId === majorityWinnerEntryId) ||
                (won === 0 && entryId !== majorityWinnerEntryId);
              panelAgreed = judgeVotedForMajority ? 1 : 0;
            }

            parsedBallots.push({
              tourn_id: tournId,
              event_id: ev.event_id,
              round_id: roundId,
              round_name: roundName,
              round_type: roundType,
              section_id: sectionId,
              event_family: ev.event_family,
              topic_label: ev.topic_label,
              topic_resolution: ev.topic_resolution,
              tourn_date: (data.start || '').slice(0, 10),
              judge_key: jKey,
              judge_person_id: jPersonId,
              judge_name: jName,
              entry_id: entryId,
              team_key: teamKey,
              entry_name: entryName,
              entry_code: entryCode,
              school_name: schoolName,
              opponent_entry_id: oppEntryId,
              opponent_team_key: oppTeamKey,
              opponent_name: oppName,
              opponent_code: oppCode,
              side: b.side != null ? Number(b.side) : null,
              won,
              speaker_points: avgPoints,
              rank_val: rankVal,
              panel_size: panelSize,
              panel_agreed: panelAgreed,
              is_elim: isElim,
            });
          }
        }
      }
    }
  }

  // Persist atomically inside a transaction
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM ballots WHERE tourn_id = ?').run(tournId);
    db.prepare('DELETE FROM judges WHERE tourn_id = ?').run(tournId);
    db.prepare('DELETE FROM entries WHERE tourn_id = ?').run(tournId);
    db.prepare('DELETE FROM events WHERE tourn_id = ?').run(tournId);
    db.prepare('DELETE FROM tournaments WHERE tourn_id = ?').run(tournId);

    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO tournaments (
        tourn_id, name, start_date, end_date, city, state, country, webname, source_url,
        entry_count, judge_count, round_count, ballot_count, ingested_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      tournId,
      data.name || `Tournament #${tournId}`,
      (data.start || '').slice(0, 10),
      (data.end || '').slice(0, 10),
      data.city || '',
      data.state || '',
      data.country || '',
      data.webname || '',
      sourceUrl || `https://www.tabroom.com/index/tourn/index.mhtml?tourn_id=${tournId}`,
      parsedEntries.filter((e) => !e.dropped && !e.waitlist && isDebateFamily(e.event_family)).length,
      parsedJudges.length,
      totalRounds,
      parsedBallots.length,
      now
    );

    const insertEvent = db.prepare(`
      INSERT INTO events (
        tourn_id, event_id, category_name, name, abbr, type, event_family,
        topic_label, topic_resolution, entry_count, round_count
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const [, ev] of eventMeta.entries()) {
      insertEvent.run(
        tournId,
        ev.event_id,
        ev.category_name,
        ev.name,
        ev.abbr,
        ev.type,
        ev.event_family,
        ev.topic_label,
        ev.topic_resolution,
        entryCountsByEvent.get(ev.event_id) || 0,
        (ev.rounds || []).length
      );
    }

    const insertEntry = db.prepare(`
      INSERT INTO entries (
        tourn_id, event_id, entry_id, team_key, entry_name, entry_code, school_name,
        student_ids_json, student_names_json, dropped, waitlist, event_family
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const e of parsedEntries) {
      insertEntry.run(
        e.tourn_id, e.event_id, e.entry_id, e.team_key, e.entry_name, e.entry_code,
        e.school_name, e.student_ids_json, e.student_names_json, e.dropped, e.waitlist, e.event_family
      );
    }

    const insertJudge = db.prepare(`
      INSERT INTO judges (
        tourn_id, judge_id, judge_key, judge_person_id, chapter_judge_id,
        first_name, last_name, full_name, school_name, category_name, active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const j of parsedJudges) {
      insertJudge.run(
        j.tourn_id, j.judge_id, j.judge_key, j.judge_person_id, j.chapter_judge_id,
        j.first_name, j.last_name, j.full_name, j.school_name, j.category_name, j.active
      );
    }

    const insertBallot = db.prepare(`
      INSERT INTO ballots (
        tourn_id, event_id, round_id, round_name, round_type, section_id,
        event_family, topic_label, topic_resolution, tourn_date,
        judge_key, judge_person_id, judge_name,
        entry_id, team_key, entry_name, entry_code, school_name,
        opponent_entry_id, opponent_team_key, opponent_name, opponent_code,
        side, won, speaker_points, rank_val, panel_size, panel_agreed, is_elim
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const b of parsedBallots) {
      insertBallot.run(
        b.tourn_id, b.event_id, b.round_id, b.round_name, b.round_type, b.section_id,
        b.event_family, b.topic_label, b.topic_resolution, b.tourn_date,
        b.judge_key, b.judge_person_id, b.judge_name,
        b.entry_id, b.team_key, b.entry_name, b.entry_code, b.school_name,
        b.opponent_entry_id, b.opponent_team_key, b.opponent_name, b.opponent_code,
        b.side, b.won, b.speaker_points, b.rank_val, b.panel_size, b.panel_agreed, b.is_elim
      );
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const saved = db.prepare('SELECT * FROM tournaments WHERE tourn_id = ?').get(tournId);
  return { tournament: saved, cached: false };
}

// Cached discovery list from Tabroom's public homepage
let discoverCache = { fetchedAt: 0, items: [] };

function parseTabroomDateRange(dateStr, nowDate = new Date()) {
  const matches = [...String(dateStr || '').matchAll(/(\d{1,2})\/(\d{1,2})/g)];
  if (matches.length === 0) return { startIso: null, endIso: null };

  const curYear = nowDate.getUTCFullYear();
  const curMonth = nowDate.getUTCMonth() + 1;

  const toDate = (mStr, dStr) => {
    const m = parseInt(mStr, 10);
    const d = parseInt(dStr, 10);
    let y = curYear;
    // Handle Dec -> Jan/Feb rollover
    if (curMonth >= 10 && m <= 3) y = curYear + 1;
    else if (curMonth <= 2 && m >= 11) y = curYear - 1;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt;
  };

  const startDt = toDate(matches[0][1], matches[0][2]);
  const endDt = matches.length > 1 ? toDate(matches[matches.length - 1][1], matches[matches.length - 1][2]) : startDt;

  return {
    startDate: startDt,
    endDate: endDt,
    startIso: startDt.toISOString().slice(0, 10),
    endIso: endDt.toISOString().slice(0, 10),
  };
}

export async function discoverTabroomTournaments(daysAhead = 30) {
  const now = Date.now();
  if (discoverCache.items.length > 0 && now - discoverCache.fetchedAt < 15 * 60 * 1000) {
    return discoverCache.items;
  }

  const html = await httpsGetIPv4('https://www.tabroom.com/index/index.mhtml', 20000);
  const items = [];
  const seen = new Set();

  const today = new Date();
  const todayUtc = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const cutoffUtc = new Date(todayUtc.getTime() + daysAhead * 24 * 60 * 60 * 1000);

  // Match all tournament table rows from homepage
  const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch;
  while ((rowMatch = rowRegex.exec(html)) !== null) {
    const row = rowMatch[1];
    const linkMatch = row.match(/tourn_id=(\d+)[^>]*>([\s\S]*?)<\/a>/i);
    if (!linkMatch) continue;
    const tournId = parseInt(linkMatch[1], 10);
    if (seen.has(tournId)) continue;
    seen.add(tournId);

    const name = linkMatch[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (!name) continue;

    const tds = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) =>
      m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    );

    const rawDates = tds[0] || '';
    const parsed = parseTabroomDateRange(rawDates, today);
    if (parsed.startDate && parsed.endDate) {
      // Keep tournaments currently running or starting within the next `daysAhead` days
      if (parsed.endDate < todayUtc) continue;
      if (parsed.startDate > cutoffUtc) continue;
    }

    items.push({
      tourn_id: tournId,
      dates: rawDates,
      start_date: parsed.startIso || '',
      end_date: parsed.endIso || '',
      name,
      location: tds[2] || '',
      url: `https://www.tabroom.com/index/tourn/index.mhtml?tourn_id=${tournId}`,
    });
  }

  items.sort((a, b) => (a.start_date || '9999').localeCompare(b.start_date || '9999') || a.name.localeCompare(b.name));

  discoverCache = { fetchedAt: now, items };
  return items;
}
