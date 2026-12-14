import db from './db.js';

export const AVAILABLE_MODELS = [
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (Recommended · Free Tier)', tier: 'free' },
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash (Fast · Free Tier)', tier: 'free' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Fastest · Free Tier)', tier: 'free' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Frontier Fast · Paid)', tier: 'paid' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon (Deep Frontier Reasoning · Paid)', tier: 'paid' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon (Strongest Reasoning · Paid)', tier: 'paid' },
];

const DEFAULT_MODEL = (process.env.GEMINI_MODEL || 'gemini-3.8-flash').trim();

export function resolveApiKey(req) {
  const headerKey = req?.headers?.['x-gemini-api-key'];
  const bodyKey = req?.body?.apiKey;
  const key =
    (typeof headerKey === 'string' && headerKey.trim()) ||
    (typeof bodyKey === 'string' && bodyKey.trim()) ||
    (process.env.GEMINI_API_KEY || '').trim();
  return key || null;
}

export function resolveModel(req) {
  const headerModel = req?.headers?.['x-gemini-model'];
  const bodyModel = req?.body?.model;
  const candidate =
    (typeof headerModel === 'string' && headerModel.trim()) ||
    (typeof bodyModel === 'string' && bodyModel.trim()) ||
    DEFAULT_MODEL;
  // Allow only safe model ID characters
  return /^[a-zA-Z0-9._-]+$/.test(candidate) ? candidate : DEFAULT_MODEL;
}

export function getAiStatus(req) {
  const serverConfigured = Boolean((process.env.GEMINI_API_KEY || '').trim());
  const requestConfigured = Boolean(resolveApiKey(req));
  return {
    configured: requestConfigured,
    server_configured: serverConfigured,
    model: resolveModel(req),
    default_model: DEFAULT_MODEL,
    available_models: AVAILABLE_MODELS,
  };
}

/**
 * Call Google Gemini REST API (generativelanguage.googleapis.com) with SQLite caching
 */
async function callGemini({ apiKey, model = DEFAULT_MODEL, cacheKey, systemInstruction, prompt, forceRefresh = false, jsonMode = false }) {
  if (!apiKey) {
    throw new Error(
      'Google Gemini API key not configured. Set GEMINI_API_KEY in Render Environment Variables or click "Set Gemini Key" in the top bar.'
    );
  }

  const fullCacheKey = cacheKey ? `${model}::${cacheKey}` : null;

  if (fullCacheKey && !forceRefresh) {
    const cached = db.prepare('SELECT * FROM ai_cache WHERE cache_key = ?').get(fullCacheKey);
    if (cached) {
      return { content: cached.content, model: cached.model, cached: true, created_at: cached.created_at };
    }
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  // Note: Gemini 3.6+ and Gemini 4 models use native reasoning and ignore custom temperature values;
  // allocate generous maxOutputTokens to accommodate reasoning + structured markdown/JSON output.
  const generationConfig = {
    maxOutputTokens: 4096,
  };
  if (jsonMode) {
    generationConfig.responseMimeType = 'application/json';
  }

  const payload = {
    system_instruction: {
      parts: [{ text: systemInstruction }],
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: prompt }],
      },
    ],
    generationConfig,
  };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `Gemini API returned HTTP ${res.status}`;
    throw new Error(msg);
  }

  const text =
    data?.candidates?.[0]?.content?.parts
      ?.filter((p) => !p.thought)
      ?.map((p) => p.text || '')
      .join('')
      .trim() || '';

  if (!text) {
    throw new Error('Gemini returned an empty response. Please try again or switch models in Gemini AI settings.');
  }

  const now = new Date().toISOString();
  if (fullCacheKey) {
    db.prepare(`
      INSERT INTO ai_cache (cache_key, model, content, created_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(cache_key) DO UPDATE SET model = excluded.model, content = excluded.content, created_at = excluded.created_at
    `).run(fullCacheKey, model, text, now);
  }

  return { content: text, model, cached: false, created_at: now };
}

const DEBATE_COACH_SYSTEM = `You are an elite national-circuit high school debate head coach and scouting analyst (expert in Public Forum, Lincoln-Douglas, Policy/CX, Congress, World Schools, and Parliamentary debate).
Your job is to turn raw Tabroom.com tournament, team, judge, and topic statistics into sharp, actionable, concrete scouting intelligence that high school debaters can immediately use to win rounds.
Rules:
- Cite specific numbers, team names, judge names, W-L records, Aff/Neg splits, squirrel rates, and speaker point averages from the provided data.
- Never invent statistics or rounds that are not in the data. If historical ballot data is sparse or 0 (e.g., an upcoming tournament without past circuit tournaments crawled yet), explicitly state what is known from the entry/judge pool and recommend which past circuit tournaments to crawl next.
- Write cleanly in Markdown with crisp headings and bullet points. Keep every insight practical and specific—no generic debate platitudes.`;

export async function analyzeTournamentWithGemini({
  apiKey,
  model,
  report,
  filterLabel = 'All Debate Events',
  activeTopics = [],
  teamCases = [],
  forceRefresh = false,
}) {
  const { tournament, summary, teams, judges, top_schools, topic_breakdown, db_summary } = report;

  const caseByTeamKey = new Map(teamCases.map((c) => [c.team_key, c]));

  const compactTeams = teams.slice(0, 35).map((t) => {
    const cl = caseByTeamKey.get(t.team_key);
    return {
      rank: t.rank,
      name: t.entry_name,
      school: t.school_name,
      event: t.event_family,
      division: t.event_name,
      comps: t.tournaments_count,
      record: `${t.wins}-${t.losses}`,
      win_rate: t.win_rate,
      aff_wr: t.aff_win_rate,
      neg_wr: t.neg_win_rate,
      elim_wins: t.elim_wins,
      avg_pts: t.avg_speaker_points,
      power: t.power_score,
      tier: t.tier,
      disclosed_cases: cl
        ? {
            wiki: cl.caselist_slug,
            rounds: (cl.rounds || []).slice(0, 4).map((r) => ({
              side: r.side,
              tourn: r.tournament,
              report: String(r.report || '').slice(0, 180),
            })),
            cites: (cl.cites || []).slice(0, 4).map((ct) => ct.title),
          }
        : null,
    };
  });

  const compactJudges = judges.slice(0, 25).map((j) => ({
    name: j.full_name,
    school: j.school_name,
    pool: j.category_name,
    archetype: j.archetype,
    rounds: j.rounds_judged,
    aff_pct: j.aff_pct,
    neg_pct: j.neg_pct,
    bias: j.bias_label,
    squirrel_pct: j.squirrel_rate,
    avg_pts: j.avg_speaker_points,
  }));

  const cacheKey = `overview2:${tournament.tourn_id}:${filterLabel}:${db_summary.ballots}:${summary.total_entries}:${summary.total_judges}:cl=${teamCases.length}`;

  const prompt = `Analyze the teams entered in this high school debate tournament and produce a practical Opposition & Case Presentation Brief scoped strictly to: ${filterLabel}.

TOURNAMENT: ${tournament.name} (${tournament.start_date} to ${tournament.end_date}, ${tournament.city} ${tournament.state})
ACTIVE FILTER SCOPE: ${filterLabel}
ACTIVE TOPIC / RESOLUTION(S): ${JSON.stringify(activeTopics)}
SUMMARY: ${JSON.stringify(summary)}
TOP SCHOOLS IN FIELD: ${JSON.stringify(top_schools.slice(0, 10))}
TOPIC SIDE-BIAS DATA: ${JSON.stringify(topic_breakdown.slice(0, 6))}
TEAMS IN THIS FIELD (up to 35, with OpenCaselist disclosed cases where available):
${JSON.stringify(compactTeams)}
JUDGE POOL (top 25): ${JSON.stringify(compactJudges)}

Provide these exact sections so competing students know what opponents will present and how to beat them:
### 1. What Teams in This Field Will Present (Aff/Pro & Neg/Con Breakdown)
- For teams with OpenCaselist disclosures, explicitly list the exact cases, plans, contentions, frameworks, DAs, CPs, and Ks they have run.
- For teams/divisions without disclosures (e.g., Novice or unscouted entries), analyze the active topic resolution and division level (${filterLabel}) to predict the core Aff/Pro cases and Neg/Con strategies these teams and schools are most likely to present.
### 2. Team-by-Team Watchlist (Key Opponents & Likely Presentations)
Highlight the standout teams and powerhouse schools in this exact field—what each is likely to run (citing their disclosed cases or school/division tendencies) and the #1 way to counter them.
### 3. Judge Pool Meta & Winning Strategy
Explain how this judge pool's Aff/Neg skew, squirrel rate, and experienced vs. parent/lay mix should shape which arguments and delivery style students run.
### 4. Pre-Tournament Prep & Blockfile Checklist
Give 5–6 specific frontline blocks, turns, or framework answers students should write before Round 1.`;

  return callGemini({ apiKey, model, cacheKey, systemInstruction: DEBATE_COACH_SYSTEM, prompt, forceRefresh });
}

export async function analyzeTeamWithGemini({ apiKey, model, tournament, team, caselistData = null, dbBallotsCount, forceRefresh = false }) {
  const hasCases = Boolean(caselistData?.found && (caselistData.rounds?.length || caselistData.cites?.length));
  const cacheKey = `team:${tournament.tourn_id}:${team.team_key}:${dbBallotsCount}:cl=${hasCases ? caselistData.rounds.length + '-' + caselistData.cites.length : 0}`;

  const caselistSection = hasCases
    ? `\nOPENCASELIST DISCLOSED CASES & ROUNDS (${caselistData.caselist_slug}, ${caselistData.wiki_url}):
NOTES: ${caselistData.notes || 'None'}
DISCLOSED ROUNDS (what they ran): ${JSON.stringify((caselistData.rounds || []).slice(0, 15))}
DISCLOSED CASE TITLES & CITES: ${JSON.stringify((caselistData.cites || []).slice(0, 12).map((c) => ({ title: c.title, excerpt: String(c.cites || '').slice(0, 450) })))}`
    : '\nOPENCASELIST DATA: None linked yet for this team.';

  const prompt = `Produce a tactical "How to Beat This Team" scouting report for an upcoming round at ${tournament.name}.

TEAM PROFILE:
${JSON.stringify({
    name: team.entry_name,
    school: team.school_name,
    event: team.event_name,
    family: team.event_family,
    rank: team.rank,
    power_score: team.power_score,
    tier: team.tier,
    competitions: team.tournaments_count,
    record: `${team.wins}-${team.losses}`,
    win_rate: team.win_rate,
    aff_record: `${team.aff_wins}-${team.aff_losses} (${team.aff_win_rate ?? 'N/A'}%)`,
    neg_record: `${team.neg_wins}-${team.neg_losses} (${team.neg_win_rate ?? 'N/A'}%)`,
    elim_record: `${team.elim_wins} wins in ${team.elim_rounds} elim rounds`,
    avg_speaker_points: team.avg_speaker_points,
    avg_rank: team.avg_rank,
    topics: team.topics,
    recent_rounds: (team.recent_rounds || []).slice(0, 15),
  })}
${caselistSection}

Provide these concise sections:
### Threat Profile & Strengths
### Disclosed Cases & Argument Tendencies (Aff/Pro vs Neg/Con)
### Exploitable Weaknesses & Counter-Arguments / Blocks to Prep
### Side-Choice & Round Strategy`;

  return callGemini({ apiKey, model, cacheKey, systemInstruction: DEBATE_COACH_SYSTEM, prompt, forceRefresh });
}

export async function analyzeJudgeWithGemini({ apiKey, model, tournament, judge, dbBallotsCount, forceRefresh = false }) {
  const cacheKey = `judge:${tournament.tourn_id}:${judge.judge_key}:${dbBallotsCount}`;

  const prompt = `Produce a tactical "How to Win This Judge's Ballot" persuasion playbook for ${tournament.name}.

JUDGE PROFILE:
${JSON.stringify({
    name: judge.full_name,
    school: judge.school_name,
    pool: judge.category_name,
    tournaments_judged: judge.tournaments_judged,
    rounds_judged: judge.rounds_judged,
    aff_votes: judge.aff_votes,
    neg_votes: judge.neg_votes,
    aff_pct: judge.aff_pct,
    neg_pct: judge.neg_pct,
    bias_label: judge.bias_label,
    panel_rounds: judge.panel_rounds,
    squirrel_rate: judge.squirrel_rate,
    avg_speaker_points: judge.avg_speaker_points,
    winner_avg_points: judge.winner_avg_points,
    loser_avg_points: judge.loser_avg_points,
    topics_judged: judge.topics_judged,
    recent_verdicts: (judge.verdicts || []).slice(0, 18),
  })}

Provide these concise sections:
### Decision-Making & Bias Profile
### Side Strategy (Aff/Pro vs Neg/Con)
### Panel & Squirrel Risk Assessment
### Tactical Do's & Don'ts to Win Their Ballot & Speaker Points`;

  return callGemini({ apiKey, model, cacheKey, systemInstruction: DEBATE_COACH_SYSTEM, prompt, forceRefresh });
}

export async function analyzePrepBriefWithGemini({ apiKey, model, brief, opponentCases = null, dbBallotsCount, forceRefresh = false }) {
  const hasCases = Boolean(opponentCases?.found && (opponentCases.rounds?.length || opponentCases.cites?.length));
  const cacheKey = `prep:${brief.tournament.tourn_id}:${brief.our_team?.team_key || 'none'}:${brief.opponent?.team_key || 'none'}:${brief.judge?.judge_key || 'none'}:${dbBallotsCount}:cl=${hasCases ? 1 : 0}`;

  const oppCaseSection = hasCases
    ? `\nOPPONENT OPENCASELIST DISCLOSED CASES (${opponentCases.caselist_slug}):
ROUNDS: ${JSON.stringify((opponentCases.rounds || []).slice(0, 12))}
CASES/CITES: ${JSON.stringify((opponentCases.cites || []).slice(0, 10).map((c) => ({ title: c.title, excerpt: String(c.cites || '').slice(0, 350) })))}`
    : '';

  const prompt = `Build a round-ready Coach's Pre-Round Gameplan for ${brief.tournament.name}.

OUR TEAM: ${brief.our_team ? JSON.stringify({
    name: brief.our_team.entry_name,
    school: brief.our_team.school_name,
    record: `${brief.our_team.wins}-${brief.our_team.losses}`,
    aff_wr: brief.our_team.aff_win_rate,
    neg_wr: brief.our_team.neg_win_rate,
    avg_pts: brief.our_team.avg_speaker_points,
    power: brief.our_team.power_score,
  }) : 'Not specified'}

OPPONENT: ${brief.opponent ? JSON.stringify({
    name: brief.opponent.entry_name,
    school: brief.opponent.school_name,
    event: brief.opponent.event_name,
    record: `${brief.opponent.wins}-${brief.opponent.losses}`,
    aff_wr: brief.opponent.aff_win_rate,
    neg_wr: brief.opponent.neg_win_rate,
    elim_wins: brief.opponent.elim_wins,
    avg_pts: brief.opponent.avg_speaker_points,
    power: brief.opponent.power_score,
    tier: brief.opponent.tier,
    recent_rounds: (brief.opponent.recent_rounds || []).slice(0, 8),
  }) : 'Not specified'}
${oppCaseSection}

ASSIGNED JUDGE: ${brief.judge ? JSON.stringify({
    name: brief.judge.full_name,
    school: brief.judge.school_name,
    rounds: brief.judge.rounds_judged,
    aff_pct: brief.judge.aff_pct,
    neg_pct: brief.judge.neg_pct,
    bias: brief.judge.bias_label,
    squirrel_rate: brief.judge.squirrel_rate,
    avg_pts: brief.judge.avg_speaker_points,
    recent_verdicts: (brief.judge.verdicts || []).slice(0, 8),
  }) : 'Not specified'}

HEAD-TO-HEAD HISTORY: ${JSON.stringify(brief.head_to_head || [])}
BASELINE SIGNALS: ${JSON.stringify(brief.recommendations || [])}

Provide a sharp, ready-to-read pre-round card with:
### 1. Coin Flip / Side Recommendation
### 2. Win Condition & Framing for This Judge
### 3. Attacking This Opponent's Specific Cases & Weaknesses
### 4. Pitfalls to Avoid in Rebuttals`;

  return callGemini({ apiKey, model, cacheKey, systemInstruction: DEBATE_COACH_SYSTEM, prompt, forceRefresh });
}

export async function analyzeCaseMetaWithGemini({ apiKey, model, tournament, cachedCases = [], teams = [], forceRefresh = false }) {
  const teamByKey = new Map(teams.map((t) => [t.team_key, t]));
  const compactCases = cachedCases.slice(0, 25).map((c) => {
    const t = teamByKey.get(c.team_key);
    return {
      team: t ? `${t.entry_name} (${t.school_name}, #${t.rank}, ${t.wins}-${t.losses})` : c.team_display,
      event: t?.event_family || c.caselist_slug,
      rounds: (c.rounds || []).slice(0, 6).map((r) => ({ side: r.side, tourn: r.tournament, report: String(r.report || '').slice(0, 220) })),
      cites: (c.cites || []).slice(0, 5).map((ct) => ({ title: ct.title, excerpt: String(ct.cites || '').slice(0, 220) })),
    };
  });

  const cacheKey = `casemeta:${tournament.tourn_id}:${compactCases.length}:${compactCases.map((c) => c.rounds.length).join(',')}`;

  const prompt = `Analyze the disclosed OpenCaselist cases across the field at ${tournament.name} and produce a Tournament Case Meta Map & Master Blockfile Checklist for students.

TOURNAMENT: ${tournament.name} (${tournament.start_date})
TEAMS WITH DISCLOSED CASES (${compactCases.length}):
${JSON.stringify(compactCases)}

Provide these exact sections:
### 1. Dominant Aff / Pro Cases in This Field
Cluster the most common Affirmative/Pro cases, plans, frameworks, and contentions being run, naming which specific teams run each.
### 2. Dominant Neg / Con Strategies
Cluster the most common Negative/Con arguments (Disads, Counterplans, Kritiks, Theory, Frameworks, Contentions) and which teams rely on them.
### 3. Progressive vs. Traditional Meta Split
Assess how technical/progressive vs. traditional/lay the field's disclosed arguments are.
### 4. Master Blockfile Research Checklist (Top 6 Blocks to Write Before Friday)
Give a concrete checklist of the 6 highest-ROI frontline blocks the team should split up and write before Round 1.`;

  return callGemini({ apiKey, model, cacheKey, systemInstruction: DEBATE_COACH_SYSTEM, prompt, forceRefresh });
}

export async function analyzePrefSheetWithGemini({ apiKey, model, tournament, judges = [], teamStyle = 'Balanced', ourSchool = '', forceRefresh = false }) {
  const eligibleJudges = judges
    .filter((j) => !ourSchool || j.school_name.toLowerCase() !== ourSchool.toLowerCase())
    .slice(0, 45)
    .map((j) => ({
      name: j.full_name,
      school: j.school_name,
      pool: j.category_name,
      archetype: j.archetype,
      rounds: j.rounds_judged,
      aff_pct: j.aff_pct,
      neg_pct: j.neg_pct,
      squirrel_pct: j.squirrel_rate,
      avg_pts: j.avg_speaker_points,
    }));

  const cacheKey = `prefsheet:${tournament.tourn_id}:${teamStyle}:${ourSchool || 'all'}:${eligibleJudges.length}`;

  const prompt = `Build a Judge Pool Strategy & Pref/Strike Sheet for ${tournament.name}.

OUR TEAM STYLE: ${teamStyle}
OUR SCHOOL (excluded from prefs): ${ourSchool || 'Not specified'}
JUDGE POOL (${eligibleJudges.length} judges shown):
${JSON.stringify(eligibleJudges)}

Provide these exact sections:
### 1. Judge Pool Profile & Key Risks
Summarize the balance of experienced circuit judges vs. likely parent/new judges, overall Aff/Neg skew, and squirrel risks.
### 2. Top Pref Targets (Tier 1 — Must-Pref Judges)
Name specific judges from the list who best fit a "${teamStyle}" team and explain why based on their voting stats and speaker points.
### 3. Strike / Bottom-Pref Candidates
Name specific judges who pose the highest risk (heavy opposite-side bias, high squirrel rate, or harsh speaker points) and explain why.
### 4. Adaptation Rules for Unscouted / Parent Judges
Give 3 crisp rules for adapting when students draw one of the unscouted/new judges in this pool.`;

  return callGemini({ apiKey, model, cacheKey, systemInstruction: DEBATE_COACH_SYSTEM, prompt, forceRefresh });
}

export async function generateFrontlineBlocksWithGemini({ apiKey, model, tournament, team, caselistData = null, topicLabel = '', topicResolution = '', forceRefresh = false }) {
  const hasCases = Boolean(caselistData?.found && (caselistData.rounds?.length || caselistData.cites?.length));
  const cacheKey = `frontline:${tournament.tourn_id}:${team.team_key}:cl=${hasCases ? caselistData.rounds.length + '-' + caselistData.cites.length : 0}`;

  const caseDetails = hasCases
    ? `DISCLOSED OPENCASELIST ROUNDS: ${JSON.stringify((caselistData.rounds || []).slice(0, 12))}
DISCLOSED CASE TITLES & CITES: ${JSON.stringify((caselistData.cites || []).slice(0, 10).map((c) => ({ title: c.title, excerpt: String(c.cites || '').slice(0, 500) })))}`
    : 'No OpenCaselist cases linked yet—base frontline prep on their event format, active topic resolution, and side win/loss profile.';

  const prompt = `Draft a tournament-ready Frontline Block & Cross-Ex Attack Sheet against ${team.entry_name} (${team.school_name}) for ${tournament.name}.

EVENT: ${team.event_name} (${team.event_family})
ACTIVE TOPIC: ${topicLabel || 'Current Season Topic'} — ${topicResolution || ''}
OPPONENT STATS: Rank #${team.rank}, ${team.wins}-${team.losses} (${team.win_rate ?? 'N/A'}%), Aff ${team.aff_win_rate ?? 'N/A'}% / Neg ${team.neg_win_rate ?? 'N/A'}%, Avg Speaks ${team.avg_speaker_points ?? 'N/A'}
${caseDetails}

Produce a sharp, practical student prep sheet with:
### 1. Frontline Responses to Their Aff / Pro Case
3–4 crisp frontline arguments (claim + warrant + weighing/impact turn) directly targeting their disclosed Aff/Pro case or typical high-level Aff on this topic.
### 2. Frontline Responses to Their Neg / Con Strategy
3–4 crisp responses/blocks targeting their disclosed Neg/Con arguments (or common Neg answers they run).
### 3. Impact Calculus & Weighing Angles
How to frame the round in rebuttals to beat their core offense.
### 4. 5 Sharp Cross-Ex / Crossfire Trap Questions
Exact questions designed to expose gaps in their link chain, evidence, or framing.`;

  return callGemini({ apiKey, model, cacheKey, systemInstruction: DEBATE_COACH_SYSTEM, prompt, forceRefresh });
}

const SEASON_2026_27_TOPICS_REF = `Official 2026–2027 High School Debate Resolutions:
- Policy (CX) 2026–27: Resolved: The United States federal government should establish national health insurance in the United States.
- LD Sep/Oct 2026: Resolved: Outer space colonization is a moral imperative.
- LD Nov/Dec 2026: Resolved: De-extinction is unethical.
- LD Jan/Feb 2027: Resolved: The use of artificial intelligence for offensive military operations is immoral.
- PF Sep/Oct 2026: Resolved: The United States federal government should enact a moratorium on hyperscale data center construction.
- PF Nov/Dec 2026: Resolved: European members of the North Atlantic Treaty Organization should ratify the Treaty on the Prohibition of Nuclear Weapons.
- PF Jan 2027: Resolved: In the United States, the benefits of big box retailers outweigh the harms.`;

function safeParseJson(raw, fallback = null) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    const cleaned = String(raw)
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();
    try {
      return JSON.parse(cleaned);
    } catch {
      return fallback;
    }
  }
}

/**
 * Stage 1 of Gemini OpenCaselist Search:
 * Translates natural-language debate jargon (e.g. "set col Kaff in LD on Nov/Dec topic") into:
 *  - A precision Boolean Apache Solr query (using AND / OR / quotes / parentheses) that searches full-text .docx files & cites
 *  - A broader conceptual fallback query (including key authors & adjacent frameworks) in case teams title the file differently
 */
export async function translateCaseSearchQueryWithGemini({ apiKey, model, userQuery, formats = ['ALL'], forceRefresh = false }) {
  const fmtStr = Array.isArray(formats) ? formats.join(',') : String(formats || 'ALL');
  const cacheKey = `cl-qtrans:v2:${fmtStr}:${String(userQuery || '').trim().toLowerCase()}`;

  const prompt = `You are an elite national-circuit debate researcher translating a debater's natural-language case search into Apache Solr full-text queries for OpenCaselist (which indexes cite titles, round reports, AND the full text of uploaded open-source .docx Word files).

${SEASON_2026_27_TOPICS_REF}

USER SEARCH REQUEST: "${userQuery}"
SELECTED DEBATE FORMATS: ${fmtStr}

CRITICAL INSIGHT:
Teams rarely title a file with the exact shorthand a debater types (e.g., a "set col K aff on de-extinction" might be titled "Indigenous Sovereignty Aff", "Biocolonialism", "Fortress Conservation", "Decoloniality", or cite authors like "TallBear", "Whyte", "Tuck", "Wolfe", "Coulthard").
Because OpenCaselist's Solr uses q.op=OR by default, putting generic words like "aff" or "de-extinction" in a plain OR query floods results with unrelated files!
Instead, use Boolean AND/OR with parentheses so Solr finds files whose FULL TEXT contains BOTH the argument/theory/authors AND the topic!

Rules for Solr queries:
- ALLOWED syntax: double quotes "phrase", parentheses ( ... ), uppercase AND, uppercase OR.
- FORBIDDEN characters (NEVER USE ANY OF THESE): | ~ ^ ; ? ! & % $ * + =
- Do NOT include bare generic words like "aff", "neg", "case", "debate", "topic", "LD", "policy" as standalone OR terms.
- "solr_query": If the user specifies BOTH an argument/framework AND a topic (e.g. "set col K aff on de-extinction / Nov-Dec LD"), build a Boolean AND query:
  (<5-9 argument synonyms, adjacent frameworks, and signature authors joined by OR>) AND (<3-6 topic keywords joined by OR>)
  Example for "set col K aff on de-extinction":
  ("settler colonialism" OR "biocolonialism" OR "colonialism" OR "decolonial" OR "indigenous" OR "TallBear" OR "Whyte" OR "Tuck" OR "land back") AND ("de-extinction" OR "deextinction" OR "extinction" OR "species" OR "mammoth" OR "conservation")
  If no specific topic is mentioned, put the best 6-10 argument/author phrases joined by OR.
  Keep "solr_query" under 260 characters.
- "broad_query": A shorter, high-signal conceptual/author fallback query (without the topic AND clause, 5-7 distinct phrases joined by OR, under 180 chars) to catch files that discuss the argument/authors even if they use different topic phrasing.
- "related_concepts": Array of 4-7 adjacent case names, frameworks, or signature authors that align with the user's request.

Return ONLY valid JSON matching this schema:
{
  "solr_query": "string",
  "broad_query": "string",
  "related_concepts": ["string"],
  "target_side": "Aff" | "Neg" | "Any",
  "topic_detected": "string or null",
  "interpreted_intent": "one concise sentence describing what cases and closely aligned frameworks we are looking for"
}`;

  const res = await callGemini({
    apiKey,
    model,
    cacheKey,
    systemInstruction: 'You are a high school & college debate research expert. Output strictly valid JSON.',
    prompt,
    forceRefresh,
    jsonMode: true,
  });

  const parsed = safeParseJson(res.content, {});
  return {
    solr_query: typeof parsed?.solr_query === 'string' && parsed.solr_query.trim() ? parsed.solr_query.trim() : userQuery,
    broad_query: typeof parsed?.broad_query === 'string' && parsed.broad_query.trim() ? parsed.broad_query.trim() : userQuery,
    related_concepts: Array.isArray(parsed?.related_concepts) ? parsed.related_concepts.slice(0, 8) : [],
    target_side: parsed?.target_side || 'Any',
    topic_detected: parsed?.topic_detected || null,
    interpreted_intent: parsed?.interpreted_intent || `Searching OpenCaselist files & cites for "${userQuery}"`,
    model: res.model,
    cached: res.cached,
  };
}

/**
 * Stage 3 of Gemini OpenCaselist Search:
 * Reads actual OpenCaselist open-source file snippets + enriched team round reports (Aff/Neg!) & cites
 * to surface BOTH exact matches AND closely aligned thematic cases even when titled differently.
 */
export async function rankCaseSearchResultsWithGemini({
  apiKey,
  model,
  userQuery,
  interpreted,
  formats = ['ALL'],
  candidates = [],
  forceRefresh = false,
}) {
  const topCandidates = candidates.slice(0, 40).map((c, idx) => ({
    idx,
    team: c.team_display,
    school: c.school_display,
    format: c.format,
    caselist: c.caselist_slug,
    hits: c.hit_count,
    file_hits: (c.matches || []).filter((m) => m.type === 'file').length,
    samples: (c.matches || []).slice(0, 5).map((m) => ({
      type: m.type,
      title: m.title,
      snippet: m.snippet_text,
    })),
    wiki_rounds: (c.enriched_rounds || []).slice(0, 8).map((r) => ({
      side: r.side,
      tourn: r.tournament,
      round: r.round,
      report: r.report,
      opensource: r.opensource,
    })),
    wiki_cites: (c.enriched_cites || []).slice(0, 6).map((ct) => ({
      title: ct.title,
      excerpt: ct.excerpt,
    })),
  }));

  const fmtStr = Array.isArray(formats) ? formats.join(',') : String(formats || 'ALL');
  const sig = topCandidates.map((c) => `${c.caselist}/${c.school}/${c.team}`).join('|').slice(0, 200);
  const cacheKey = `cl-rank:v2:${fmtStr}:${String(userQuery || '').trim().toLowerCase()}:${topCandidates.length}:${sig.length}`;

  const prompt = `A debater searched OpenCaselist (cites AND full-text open-source .docx files) for:
USER REQUEST: "${userQuery}"
INTERPRETED INTENT: ${interpreted?.interpreted_intent || userQuery}
RELATED CONCEPTS / AUTHORS: ${JSON.stringify(interpreted?.related_concepts || [])}
TARGET SIDE: ${interpreted?.target_side || 'Any'}
DETECTED TOPIC: ${interpreted?.topic_detected || 'Any'}
FORMATS SEARCHED: ${fmtStr}

${SEASON_2026_27_TOPICS_REF}

Below are ${topCandidates.length} candidate teams/files returned by OpenCaselist's full-text search (many enriched with their actual wiki round reports showing Aff vs Neg side and open-source filenames).

EVALUATION RULES:
1. Remember that teams often name cases differently on the wiki! Look INSIDE the file snippets, cite excerpts, and round reports for thematic/author alignment (e.g., an "Indigenous Sovereignty", "Biocolonialism", "Fortress Conservation", "Decoloniality", or "TallBear / Whyte / Western Science" Aff on de-extinction strongly aligns with a "set col K-Aff" even if it isn't literally named "Set Col K-Aff"!).
2. Use these 3 confidence tiers clearly:
   - "High": Directly runs the requested case/argument on the right side & topic (or clearly titled/evidenced in their .docx/cites).
   - "Aligned": Runs a closely related / adjacent framework or case on the topic that aligns with what the student wants (explain how it aligns or differs, e.g., "Indigenous/Biocolonialism Aff on de-extinction — closely aligns with a Set Col K-Aff" or "Runs Set Col on Neg / on Sep-Oct topic, adaptable to Nov/Dec Aff").
   - "Medium": Partial or likely match based on file snippets, though side or topic isn't 100% explicit in the excerpt.
3. Exclude totally unrelated false positives, BUT if there are no exact "High" matches, ALWAYS surface the best "Aligned" or "Medium" matches so the debater has concrete files and teams to study and adapt!
4. Check "wiki_rounds" and filenames carefully to accurately label "side" ("Aff", "Neg", "Both", or "Unknown").
5. Rank from strongest ("High" -> "Aligned" -> "Medium"), returning up to 25 matches.

CANDIDATES:
${JSON.stringify(topCandidates)}

Return ONLY valid JSON matching this schema:
{
  "matches": [
    {
      "idx": 0,
      "confidence": "High" | "Aligned" | "Medium",
      "side": "Aff" | "Neg" | "Both" | "Unknown",
      "case_title": "specific title of the case or open-source file they ran",
      "topic_match": "e.g. LD Nov/Dec (De-extinction) or LD Sep/Oct or Unclear",
      "reason": "1-2 concrete sentences citing what inside their file snippet, cite, or round report proves it matches or aligns"
    }
  ],
  "coaching_summary": "Concise Markdown summary (3-5 bullet points) explaining what exact or closely aligned versions of this case were found in the open-source files/cites, key authors/arguments spotted, and how to prep or adapt them."
}`;

  const res = await callGemini({
    apiKey,
    model,
    cacheKey,
    systemInstruction: DEBATE_COACH_SYSTEM + '\nOutput strictly valid JSON matching the requested schema.',
    prompt,
    forceRefresh,
    jsonMode: true,
  });

  const parsed = safeParseJson(res.content, { matches: [], coaching_summary: '' });
  return {
    matches: Array.isArray(parsed?.matches) ? parsed.matches : [],
    coaching_summary: typeof parsed?.coaching_summary === 'string' ? parsed.coaching_summary : '',
    model: res.model,
    cached: res.cached,
  };
}


