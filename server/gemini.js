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
async function callGemini({ apiKey, model = DEFAULT_MODEL, cacheKey, systemInstruction, prompt, forceRefresh = false }) {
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
  // allocate generous maxOutputTokens to accommodate reasoning + structured markdown output.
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
    generationConfig: {
      maxOutputTokens: 4096,
    },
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

export async function analyzeTournamentWithGemini({ apiKey, model, report, forceRefresh = false }) {
  const { tournament, summary, teams, judges, top_schools, topic_breakdown, db_summary } = report;

  const compactTeams = teams.slice(0, 25).map((t) => ({
    rank: t.rank,
    name: t.entry_name,
    school: t.school_name,
    event: t.event_family,
    comps: t.tournaments_count,
    record: `${t.wins}-${t.losses}`,
    win_rate: t.win_rate,
    aff_wr: t.aff_win_rate,
    neg_wr: t.neg_win_rate,
    elim_wins: t.elim_wins,
    avg_pts: t.avg_speaker_points,
    power: t.power_score,
    tier: t.tier,
  }));

  const compactJudges = judges.slice(0, 25).map((j) => ({
    name: j.full_name,
    school: j.school_name,
    pool: j.category_name,
    rounds: j.rounds_judged,
    aff_pct: j.aff_pct,
    neg_pct: j.neg_pct,
    bias: j.bias_label,
    squirrel_pct: j.squirrel_rate,
    avg_pts: j.avg_speaker_points,
  }));

  const cacheKey = `overview:${tournament.tourn_id}:${db_summary.ballots}:${summary.total_entries}:${summary.total_judges}`;

  const prompt = `Analyze this high school debate tournament and produce an Executive Scouting & Prep Brief.

TOURNAMENT: ${tournament.name} (${tournament.start_date} to ${tournament.end_date}, ${tournament.city} ${tournament.state})
SUMMARY: ${JSON.stringify(summary)}
DATABASE CONTEXT: ${JSON.stringify(db_summary)}
TOP SCHOOLS: ${JSON.stringify(top_schools.slice(0, 10))}
TOPIC SIDE-BIAS DATA: ${JSON.stringify(topic_breakdown.slice(0, 8))}
TOP 25 TEAMS IN FIELD: ${JSON.stringify(compactTeams)}
TOP 25 JUDGES IN POOL: ${JSON.stringify(compactJudges)}

Provide these exact sections:
### 1. Field Strength & Championship Contenders
Identify the toughest threats, powerhouse schools, and any dark horses or side-imbalanced top seeds.
### 2. Judge Pool Meta & Adaptation
Analyze overall Aff/Neg skew, high-squirrel judges to watch out for in elims, speaker point scales, and how debaters should adapt their framing/delivery.
### 3. Topic & Side Strategy
Evaluate the active resolution(s) and side-bias stats to recommend coin-flip/side strategy and core prep angles.
### 4. Top 5 Pre-Tournament Prep Priorities
Give 5 concrete, high-leverage actions for the team before Round 1.`;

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
