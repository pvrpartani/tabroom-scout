import db from './db.js';

const API_BASE = 'https://api.opencaselist.com/v1';

// In-memory short-lived caches for caselist metadata & school lists to stay super polite to OpenCaselist
let caselistsCache = { fetchedAt: 0, items: [] };
const schoolsCache = new Map(); // slug -> { fetchedAt, items }
const teamsCache = new Map(); // slug/school -> { fetchedAt, items }

export function resolveCaselistToken(req) {
  const headerToken = req?.headers?.['x-caselist-token'];
  const bodyToken = req?.body?.caselistToken;
  const tok =
    (typeof headerToken === 'string' && headerToken.trim()) ||
    (typeof bodyToken === 'string' && bodyToken.trim()) ||
    (process.env.OPENCASELIST_TOKEN || '').trim();
  return tok || null;
}

export function getCaselistStatus(req) {
  const serverConfigured = Boolean((process.env.OPENCASELIST_TOKEN || '').trim());
  const configured = Boolean(resolveCaselistToken(req));
  return { configured, server_configured: serverConfigured };
}

/**
 * Authenticate with OpenCaselist using a Tabroom account (returns caselist_token cookie value)
 */
export async function loginOpenCaselist({ username, password }) {
  if (!username || !password) {
    throw new Error('Please enter both your Tabroom email/username and password.');
  }

  const res = await fetch(`${API_BASE}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: username.trim(), password, remember: true }),
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody?.message || `OpenCaselist login failed (HTTP ${res.status}). Check your Tabroom credentials.`);
  }

  // Extract caselist_token from Set-Cookie header(s)
  const setCookies =
    typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [res.headers.get('set-cookie') || ''];

  let token = null;
  for (const cookieStr of setCookies) {
    const match = String(cookieStr).match(/caselist_token=([^;]+)/i);
    if (match) {
      token = match[1].trim();
      break;
    }
  }

  if (!token) {
    throw new Error('Login succeeded but no caselist_token cookie was returned by OpenCaselist.');
  }

  return { token };
}

async function caselistGet(path, token) {
  if (!token) {
    throw new Error('OpenCaselist is not connected. Click "OpenCaselist" in the top bar and sign in with your Tabroom account.');
  }
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      Cookie: `caselist_token=${token}`,
      Accept: 'application/json',
    },
  });
  if (res.status === 401 || res.status === 403) {
    throw new Error('OpenCaselist session expired or unauthorized. Please sign in again via the OpenCaselist button.');
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.message || `OpenCaselist API error (HTTP ${res.status})`);
  }
  return res.json();
}

function normalize(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/\b(high school|hs|preparatory|prep|academy|school|senior|township|twp|regional|charter|college)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenOverlap(a, b) {
  const setA = new Set(normalize(a).split(' ').filter((w) => w.length > 1));
  const setB = new Set(normalize(b).split(' ').filter((w) => w.length > 1));
  if (setA.size === 0 || setB.size === 0) return 0;
  let common = 0;
  for (const w of setA) if (setB.has(w)) common++;
  return common / Math.max(setA.size, setB.size);
}

/**
 * Pick candidate OpenCaselist slugs (current + previous season) for a debate event family
 */
async function findCandidateCaselists(eventFamily, tournDate, token) {
  const now = Date.now();
  if (caselistsCache.items.length === 0 || now - caselistsCache.fetchedAt > 30 * 60 * 1000) {
    const [active, archived] = await Promise.all([
      caselistGet('/caselists?archived=false', token),
      caselistGet('/caselists?archived=true', token).catch(() => []),
    ]);
    caselistsCache = { fetchedAt: now, items: [...(active || []), ...(archived || [])] };
  }

  const familyPrefixMap = {
    LD: 'hsld',
    PF: 'hspf',
    CX: 'hspolicy',
  };
  const prefix = familyPrefixMap[eventFamily];
  if (!prefix) return [];

  // Determine academic season year from tournament date (Aug-Dec -> year, Jan-Jul -> year-1)
  let targetYear = new Date().getFullYear();
  if (tournDate && /^\d{4}-\d{2}/.test(tournDate)) {
    const y = parseInt(tournDate.slice(0, 4), 10);
    const m = parseInt(tournDate.slice(5, 7), 10);
    targetYear = m >= 8 ? y : y - 1;
  }

  const matching = caselistsCache.items
    .filter((c) => {
      const slug = String(c.slug || '').toLowerCase();
      return slug.startsWith(prefix);
    })
    .sort((a, b) => {
      const da = Math.abs((Number(a.year) || 0) - targetYear);
      const db = Math.abs((Number(b.year) || 0) - targetYear);
      return da - db || (Number(b.year) || 0) - (Number(a.year) || 0);
    });

  return matching.slice(0, 2);
}

async function getSchoolsForCaselist(slug, token) {
  const cached = schoolsCache.get(slug);
  if (cached && Date.now() - cached.fetchedAt < 30 * 60 * 1000) return cached.items;
  const items = await caselistGet(`/caselists/${encodeURIComponent(slug)}/schools`, token);
  schoolsCache.set(slug, { fetchedAt: Date.now(), items: items || [] });
  return items || [];
}

async function getTeamsForSchool(slug, schoolName, token) {
  const key = `${slug}/${schoolName}`;
  const cached = teamsCache.get(key);
  if (cached && Date.now() - cached.fetchedAt < 30 * 60 * 1000) return cached.items;
  const items = await caselistGet(
    `/caselists/${encodeURIComponent(slug)}/schools/${encodeURIComponent(schoolName)}/teams`,
    token
  );
  teamsCache.set(key, { fetchedAt: Date.now(), items: items || [] });
  return items || [];
}

/**
 * Look up a Tabroom team on OpenCaselist and return their disclosed rounds, cases, and cites.
 */
export async function fetchTeamCasesFromOpenCaselist({
  token,
  teamKey,
  entryName,
  schoolName,
  studentIds = [],
  studentNames = [],
  eventFamily,
  tournDate,
  forceRefresh = false,
}) {
  if (!forceRefresh) {
    const cached = db.prepare('SELECT * FROM caselist_cache WHERE team_key = ?').get(teamKey);
    if (cached) {
      return { ...JSON.parse(cached.payload_json), cached: true };
    }
  }

  if (!['LD', 'PF', 'CX'].includes(eventFamily)) {
    return {
      found: false,
      reason: `OpenCaselist covers Policy (CX), Lincoln-Douglas (LD), and Public Forum (PF). (${eventFamily} is not tracked on OpenCaselist.)`,
      rounds: [],
      cites: [],
    };
  }

  const candidateCaselists = await findCandidateCaselists(eventFamily, tournDate, token);
  if (candidateCaselists.length === 0) {
    return { found: false, reason: `No matching OpenCaselist wiki found for ${eventFamily}.`, rounds: [], cites: [] };
  }

  const cleanStuIds = new Set((studentIds || []).map((id) => String(id).trim()).filter(Boolean));
  const lastNames = new Set(
    [
      ...(studentNames || []).map((n) => String(n).trim().split(/\s+/).pop()),
      ...String(entryName || '')
        .split(/[&/,]+/)
        .map((n) => n.trim().split(/\s+/).pop()),
    ]
      .map((s) => normalize(s))
      .filter((s) => s.length >= 2)
  );

  let matched = null;

  for (const cl of candidateCaselists) {
    const schools = await getSchoolsForCaselist(cl.slug, token);
    // Score schools by name similarity
    const rankedSchools = schools
      .map((s) => ({
        school: s,
        score: Math.max(tokenOverlap(schoolName, s.displayName || s.name), tokenOverlap(schoolName, s.name)),
      }))
      .filter((x) => x.score >= 0.4)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);

    for (const { school } of rankedSchools) {
      const teams = await getTeamsForSchool(cl.slug, school.name, token);
      // 1. Try exact Tabroom student_id match first
      let foundTeam = null;
      if (cleanStuIds.size > 0) {
        foundTeam = teams.find((t) => {
          const ids = [
            t.debater1_student_id,
            t.debater2_student_id,
            t.debater3_student_id,
            t.debater4_student_id,
          ]
            .filter(Boolean)
            .map(String);
          return ids.some((id) => cleanStuIds.has(id));
        });
      }

      // 2. Fallback: match by debater last name(s)
      if (!foundTeam && lastNames.size > 0) {
        foundTeam = teams.find((t) => {
          const teamLasts = [t.debater1_last, t.debater2_last, t.debater3_last, t.debater4_last]
            .map((l) => normalize(l))
            .filter(Boolean);
          const teamDisplay = normalize(t.display_name || t.name);
          let hits = 0;
          for (const ln of lastNames) {
            if (teamLasts.includes(ln) || teamDisplay.includes(ln)) hits++;
          }
          return hits >= Math.min(lastNames.size, eventFamily === 'LD' ? 1 : 2);
        });
      }

      if (foundTeam) {
        matched = { caselist: cl, school, team: foundTeam };
        break;
      }
    }
    if (matched) break;
  }

  if (!matched) {
    const notFoundPayload = {
      found: false,
      reason: `No OpenCaselist wiki entry found for ${entryName} (${schoolName}) in ${candidateCaselists.map((c) => c.slug).join(', ')}.`,
      rounds: [],
      cites: [],
      search_url: `https://opencaselist.com/${candidateCaselists[0].slug}`,
    };
    return notFoundPayload;
  }

  const { caselist, school, team } = matched;
  const basePath = `/caselists/${encodeURIComponent(caselist.slug)}/schools/${encodeURIComponent(school.name)}/teams/${encodeURIComponent(team.name)}`;

  const [rounds, cites] = await Promise.all([
    caselistGet(`${basePath}/rounds`, token).catch(() => []),
    caselistGet(`${basePath}/cites`, token).catch(() => []),
  ]);

  const wikiUrl = `https://opencaselist.com/${encodeURIComponent(caselist.slug)}/${encodeURIComponent(school.name)}/${encodeURIComponent(team.name)}`;

  const formattedRounds = (rounds || []).map((r) => ({
    round_id: r.round_id || r.id,
    tourn_id: r.tourn_id && /^\d+$/.test(String(r.tourn_id)) ? Number(r.tourn_id) : null,
    tournament: r.tournament || '',
    side: r.side || '',
    round: r.round || '',
    opponent: r.opponent || '',
    judge: r.judge || '',
    report: r.report || '',
    opensource: r.opensource || null,
  }));

  const formattedCites = (cites || []).map((c) => ({
    cite_id: c.cite_id,
    round_id: c.round_id,
    title: c.title || 'Untitled Case / Cite',
    cites: String(c.cites || '').slice(0, 1200),
  }));

  const payload = {
    found: true,
    caselist_slug: caselist.slug,
    caselist_name: caselist.name || caselist.slug,
    school_slug: school.name,
    school_display: school.displayName || school.name,
    team_slug: team.name,
    team_display: team.display_name || team.name,
    notes: team.notes || '',
    wiki_url: wikiUrl,
    rounds: formattedRounds,
    cites: formattedCites,
  };

  db.prepare(`
    INSERT INTO caselist_cache (team_key, caselist_slug, school_slug, team_slug, wiki_url, payload_json, fetched_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(team_key) DO UPDATE SET
      caselist_slug = excluded.caselist_slug,
      school_slug = excluded.school_slug,
      team_slug = excluded.team_slug,
      wiki_url = excluded.wiki_url,
      payload_json = excluded.payload_json,
      fetched_at = excluded.fetched_at
  `).run(teamKey, caselist.slug, school.name, team.name, wikiUrl, JSON.stringify(payload), new Date().toISOString());

  return { ...payload, cached: false };
}

export function getCachedTeamCases(teamKey) {
  const row = db.prepare('SELECT payload_json FROM caselist_cache WHERE team_key = ?').get(teamKey);
  if (!row) return null;
  try {
    return JSON.parse(row.payload_json);
  } catch {
    return null;
  }
}

export function getCachedCasesForTeams(teamKeys = []) {
  if (!teamKeys.length) return [];
  const results = [];
  const stmt = db.prepare('SELECT team_key, payload_json FROM caselist_cache WHERE team_key = ?');
  for (const tk of teamKeys) {
    const row = stmt.get(tk);
    if (!row) continue;
    try {
      const parsed = JSON.parse(row.payload_json);
      if (parsed?.found) results.push({ team_key: tk, ...parsed });
    } catch {
      // ignore
    }
  }
  return results;
}

/**
 * Bulk-scan OpenCaselist for top N LD/PF/CX teams in a tournament (polite 250ms pacing)
 */
export async function bulkFetchTournamentCases({ token, tournament, teams, limit = 20, forceRefresh = false }) {
  const eligible = (teams || []).filter((t) => ['LD', 'PF', 'CX'].includes(t.event_family)).slice(0, Math.min(limit, 30));
  const summary = {
    scanned: 0,
    matched: 0,
    cached_hits: 0,
    total_rounds: 0,
    total_cites: 0,
    discovered_tourn_ids: [],
    items: [],
  };
  const tournFreq = new Map();

  for (let i = 0; i < eligible.length; i++) {
    const team = eligible[i];
    summary.scanned += 1;
    try {
      const data = await fetchTeamCasesFromOpenCaselist({
        token,
        teamKey: team.team_key,
        entryName: team.entry_name,
        schoolName: team.school_name,
        studentIds: team.student_ids,
        studentNames: team.student_names,
        eventFamily: team.event_family,
        tournDate: tournament.start_date,
        forceRefresh,
      });
      if (data.cached) summary.cached_hits += 1;
      if (data.found) {
        summary.matched += 1;
        summary.total_rounds += data.rounds?.length || 0;
        summary.total_cites += data.cites?.length || 0;

        // Collect unique past Tabroom tourn_ids this team competed in
        const teamTourns = new Set();
        for (const r of data.rounds || []) {
          if (r.tourn_id && Number(r.tourn_id) !== Number(tournament.tourn_id)) {
            teamTourns.add(Number(r.tourn_id));
          }
        }
        for (const tid of teamTourns) {
          tournFreq.set(tid, (tournFreq.get(tid) || 0) + 1);
        }

        summary.items.push({
          team_key: team.team_key,
          entry_name: team.entry_name,
          school_name: team.school_name,
          event_family: team.event_family,
          rank: team.rank,
          caselist_slug: data.caselist_slug,
          wiki_url: data.wiki_url,
          rounds_count: data.rounds?.length || 0,
          cites_count: data.cites?.length || 0,
          rounds: (data.rounds || []).slice(0, 6),
          cites: (data.cites || []).slice(0, 5),
        });
      }
      if (!data.cached && i < eligible.length - 1) {
        await new Promise((r) => setTimeout(r, 250));
      }
    } catch (err) {
      // Stop early on auth failure so user knows to re-login
      if (String(err.message || '').toLowerCase().includes('unauthorized') || String(err.message || '').toLowerCase().includes('expired')) {
        throw err;
      }
    }
  }

  summary.discovered_tourn_ids = [...tournFreq.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([tourn_id, team_count]) => ({ tourn_id, team_count }));

  return summary;
}

// --- Full-Text OpenCaselist Search (Apache Solr) ---

const searchCache = new Map(); // "shard::query" -> { fetchedAt, items }

const FORMAT_PREFIX_MAP = {
  LD: { prefix: 'hsld', label: 'HS Lincoln-Douglas (LD)' },
  CX: { prefix: 'hspolicy', label: 'HS Policy (CX)' },
  PF: { prefix: 'hspf', label: 'HS Public Forum (PF)' },
  COLLEGE_CX: { prefix: 'opencaselist', label: 'College Policy (NDT/CEDA)' },
  NFA_LD: { prefix: 'nfald', label: 'College NFA LD' },
  OPENEV: { prefix: 'openev', label: 'Open Evidence Project' },
};

const teamWikiEnrichCache = new Map(); // "slug/school/team" -> { fetchedAt, rounds, cites }

export function sanitizeSolrQuery(raw) {
  return String(raw || '')
    .replace(/[|~^;?!&%$*+=]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 280);
}

/**
 * Resolve requested debate format codes into active OpenCaselist shard slugs (max 3 per request to respect 4/min rate limit).
 */
export async function resolveSearchShards(formats = ['ALL'], token) {
  const now = Date.now();
  if (caselistsCache.items.length === 0 || now - caselistsCache.fetchedAt > 30 * 60 * 1000) {
    const [active, archived] = await Promise.all([
      caselistGet('/caselists?archived=false', token),
      caselistGet('/caselists?archived=true', token).catch(() => []),
    ]);
    caselistsCache = { fetchedAt: now, items: [...(active || []), ...(archived || [])] };
  }

  let requested = Array.isArray(formats) ? formats.map((f) => String(f).toUpperCase()) : [String(formats || 'ALL').toUpperCase()];
  if (requested.length === 0 || requested.includes('ALL')) {
    requested = ['LD', 'CX', 'PF'];
  }
  // Respect OpenCaselist's 4 searches/min per-user rate limit
  requested = [...new Set(requested)].filter((f) => FORMAT_PREFIX_MAP[f]).slice(0, 3);
  if (requested.length === 0) requested = ['LD', 'CX', 'PF'];

  const activeOnly = caselistsCache.items.filter((c) => !c.archived);
  const pool = activeOnly.length > 0 ? activeOnly : caselistsCache.items;

  const shards = [];
  for (const fmt of requested) {
    const meta = FORMAT_PREFIX_MAP[fmt];
    if (fmt === 'OPENEV') {
      shards.push({ format: fmt, label: meta.label, slug: 'openev', name: 'Open Evidence Project' });
      continue;
    }
    const candidates = pool
      .filter((c) => String(c.slug || c.name || '').toLowerCase().startsWith(meta.prefix))
      .sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0));

    if (candidates.length > 0) {
      const best = candidates[0];
      shards.push({
        format: fmt,
        label: meta.label,
        slug: best.slug || best.name,
        name: best.display_name || best.name || best.slug,
        year: best.year,
      });
    } else {
      // Fallback to 2026-27 season slug convention
      shards.push({
        format: fmt,
        label: meta.label,
        slug: `${meta.prefix}26`,
        name: `${meta.label} 2026–27`,
        year: 2026,
      });
    }
  }

  return shards;
}

function stripHtmlTags(str) {
  return String(str || '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function runSingleShardSearch(shard, sanitizedQuery, token) {
  const cacheKey = `${shard.slug.toLowerCase()}::${sanitizedQuery.toLowerCase()}`;
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 15 * 60 * 1000) {
    return { rows: cached.items, rateLimited: false };
  }
  try {
    const rows = await caselistGet(
      `/search?q=${encodeURIComponent(sanitizedQuery)}&shard=${encodeURIComponent(shard.slug)}`,
      token
    );
    const list = Array.isArray(rows) ? rows : [];
    searchCache.set(cacheKey, { fetchedAt: Date.now(), items: list });
    return { rows: list, rateLimited: false };
  } catch (err) {
    const msg = String(err.message || '');
    if (msg.includes('429') || msg.toLowerCase().includes('4 searches')) {
      return { rows: [], rateLimited: true };
    }
    if (msg.toLowerCase().includes('unauthorized') || msg.toLowerCase().includes('expired')) {
      throw err;
    }
    return { rows: [], rateLimited: false };
  }
}

async function enrichCandidateWiki(candidate, token) {
  if (!candidate.caselist_slug || !candidate.school_slug || !candidate.team_slug) return;
  const key = `${candidate.caselist_slug}/${candidate.school_slug}/${candidate.team_slug}`;
  const cached = teamWikiEnrichCache.get(key);
  if (cached && Date.now() - cached.fetchedAt < 15 * 60 * 1000) {
    candidate.enriched_rounds = cached.rounds;
    candidate.enriched_cites = cached.cites;
    return;
  }
  const basePath = `/caselists/${encodeURIComponent(candidate.caselist_slug)}/schools/${encodeURIComponent(candidate.school_slug)}/teams/${encodeURIComponent(candidate.team_slug)}`;
  try {
    const [rounds, cites] = await Promise.all([
      caselistGet(`${basePath}/rounds`, token).catch(() => []),
      caselistGet(`${basePath}/cites`, token).catch(() => []),
    ]);
    const fmtRounds = (rounds || []).slice(0, 12).map((r) => ({
      side: r.side || '',
      tournament: r.tournament || '',
      round: r.round || '',
      report: String(r.report || '').slice(0, 220),
      opensource: r.opensource ? String(r.opensource).split('/').pop() : null,
    }));
    const fmtCites = (cites || []).slice(0, 8).map((c) => ({
      title: c.title || 'Untitled Cite',
      excerpt: stripHtmlTags(c.cites || '').slice(0, 240),
    }));
    teamWikiEnrichCache.set(key, { fetchedAt: Date.now(), rounds: fmtRounds, cites: fmtCites });
    candidate.enriched_rounds = fmtRounds;
    candidate.enriched_cites = fmtCites;
  } catch {
    // Non-fatal enrichment
  }
}

/**
 * Search OpenCaselist's Apache Solr index (cites + full-text .docx open-source files) across selected debate formats.
 * Automatically runs a broader conceptual fallback if a strict Boolean query returns few teams, and enriches top
 * candidate teams with their actual wiki round reports (Aff/Neg) & cites.
 */
export async function searchOpenCaselistFullText({ token, query, broadQuery = null, formats = ['ALL'] }) {
  const sanitized = sanitizeSolrQuery(query);
  const sanitizedBroad = broadQuery ? sanitizeSolrQuery(broadQuery) : '';
  if (!sanitized) {
    throw new Error('Search query cannot be empty.');
  }

  const shards = await resolveSearchShards(formats, token);
  const allRawHits = [];
  let rateLimited = false;
  let usedBroadFallback = false;

  for (let i = 0; i < shards.length; i++) {
    const shard = shards[i];
    const out = await runSingleShardSearch(shard, sanitized, token);
    if (out.rateLimited) {
      rateLimited = true;
      break;
    }
    for (const r of out.rows) {
      allRawHits.push({
        ...r,
        _format: shard.format,
        _format_label: shard.label,
        _shard_slug: shard.slug,
      });
    }
  }

  // Helper to group hits by team
  const buildGrouped = (hits) => {
    const grouped = new Map();
    for (const hit of hits) {
      const caselist = hit.caselist || hit._shard_slug || '';
      const school = hit.school || '';
      const team = hit.team || '';
      const isFileOnly = !team && hit.path;
      const key = isFileOnly
        ? `file::${caselist}::${hit.path}`
        : `${caselist.toLowerCase()}::${school.toLowerCase()}::${team.toLowerCase()}`;

      if (!grouped.has(key)) {
        const teamPath = school && team ? `${caselist}/${school}/${team}` : hit.path || caselist;
        grouped.set(key, {
          key,
          format: hit._format,
          format_label: hit._format_label,
          caselist_slug: caselist,
          caselist_name: hit.caselist_display_name || caselist,
          school_slug: school,
          school_display: hit.school_display_name || school || (hit._format === 'OPENEV' ? 'Open Evidence' : ''),
          team_slug: team,
          team_display: hit.team_display_name || team || hit.title || 'OpenEv File',
          wiki_url: `https://opencaselist.com/${teamPath.split('/').map(encodeURIComponent).join('/')}`,
          hit_count: 0,
          file_hit_count: 0,
          matches: [],
          enriched_rounds: [],
          enriched_cites: [],
        });
      }

      const entry = grouped.get(key);
      entry.hit_count += 1;
      if (hit.type === 'file') entry.file_hit_count += 1;
      const title = hit.title || (hit.path ? hit.path.split('/').pop() : 'Disclosed Entry');
      const alreadyHasTitle = entry.matches.some((m) => m.title === title && m.type === (hit.type || 'cite'));
      if (entry.matches.length < 6 && !alreadyHasTitle) {
        const rawSnippet = hit.snippet || '';
        entry.matches.push({
          type: hit.type || 'cite',
          title,
          snippet_html: rawSnippet.slice(0, 480),
          snippet_text: stripHtmlTags(rawSnippet).slice(0, 440),
          path: hit.path || '',
          download_path: hit.download_path || null,
        });
      }
    }
    return [...grouped.values()].sort(
      (a, b) => (b.file_hit_count * 2 + b.hit_count) - (a.file_hit_count * 2 + a.hit_count)
    );
  };

  let teams = buildGrouped(allRawHits);

  // If the strict Boolean query returned fewer than 6 teams and we have rate-limit headroom, run the broader conceptual fallback
  if (teams.length < 6 && !rateLimited && sanitizedBroad && sanitizedBroad.toLowerCase() !== sanitized.toLowerCase() && shards.length <= 2) {
    usedBroadFallback = true;
    for (let i = 0; i < shards.length; i++) {
      const shard = shards[i];
      const out = await runSingleShardSearch(shard, sanitizedBroad, token);
      if (out.rateLimited) {
        rateLimited = true;
        break;
      }
      for (const r of out.rows) {
        allRawHits.push({
          ...r,
          _format: shard.format,
          _format_label: shard.label,
          _shard_slug: shard.slug,
        });
      }
    }
    teams = buildGrouped(allRawHits);
  }

  // Enrich top 10 matched teams with actual wiki /rounds (Aff vs Neg!) & /cites (not subject to search rate limit)
  const toEnrich = teams.filter((t) => t.school_slug && t.team_slug).slice(0, 10);
  if (toEnrich.length > 0) {
    await Promise.all(toEnrich.map((t) => enrichCandidateWiki(t, token)));
  }

  return {
    shards_searched: shards,
    sanitized_query: sanitized,
    broad_query_used: usedBroadFallback ? sanitizedBroad : null,
    total_raw_hits: allRawHits.length,
    total_teams: teams.length,
    enriched_teams: toEnrich.length,
    rate_limited: rateLimited,
    teams,
  };
}


