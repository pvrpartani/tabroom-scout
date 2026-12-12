import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'tabroom_scout.db');
const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;

  CREATE TABLE IF NOT EXISTS tournaments (
    tourn_id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    start_date TEXT,
    end_date TEXT,
    city TEXT,
    state TEXT,
    country TEXT,
    webname TEXT,
    source_url TEXT,
    entry_count INTEGER DEFAULT 0,
    judge_count INTEGER DEFAULT 0,
    round_count INTEGER DEFAULT 0,
    ballot_count INTEGER DEFAULT 0,
    ingested_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS events (
    tourn_id INTEGER NOT NULL,
    event_id INTEGER NOT NULL,
    category_name TEXT,
    name TEXT NOT NULL,
    abbr TEXT,
    type TEXT,
    event_family TEXT NOT NULL,
    topic_label TEXT,
    topic_resolution TEXT,
    entry_count INTEGER DEFAULT 0,
    round_count INTEGER DEFAULT 0,
    PRIMARY KEY (tourn_id, event_id)
  );

  CREATE TABLE IF NOT EXISTS entries (
    tourn_id INTEGER NOT NULL,
    event_id INTEGER NOT NULL,
    entry_id INTEGER NOT NULL,
    team_key TEXT NOT NULL,
    entry_name TEXT NOT NULL,
    entry_code TEXT,
    school_name TEXT,
    student_ids_json TEXT,
    student_names_json TEXT,
    dropped INTEGER DEFAULT 0,
    waitlist INTEGER DEFAULT 0,
    event_family TEXT NOT NULL,
    PRIMARY KEY (tourn_id, entry_id)
  );

  CREATE TABLE IF NOT EXISTS judges (
    tourn_id INTEGER NOT NULL,
    judge_id INTEGER NOT NULL,
    judge_key TEXT NOT NULL,
    judge_person_id INTEGER,
    chapter_judge_id INTEGER,
    first_name TEXT,
    last_name TEXT,
    full_name TEXT NOT NULL,
    school_name TEXT,
    category_name TEXT,
    active INTEGER DEFAULT 1,
    PRIMARY KEY (tourn_id, judge_id)
  );

  CREATE TABLE IF NOT EXISTS ballots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tourn_id INTEGER NOT NULL,
    event_id INTEGER NOT NULL,
    round_id INTEGER,
    round_name TEXT,
    round_type TEXT,
    section_id INTEGER,
    event_family TEXT NOT NULL,
    topic_label TEXT,
    topic_resolution TEXT,
    tourn_date TEXT,
    judge_key TEXT NOT NULL,
    judge_person_id INTEGER,
    judge_name TEXT NOT NULL,
    entry_id INTEGER NOT NULL,
    team_key TEXT NOT NULL,
    entry_name TEXT NOT NULL,
    entry_code TEXT,
    school_name TEXT,
    opponent_entry_id INTEGER,
    opponent_team_key TEXT,
    opponent_name TEXT,
    opponent_code TEXT,
    side INTEGER,
    won INTEGER,
    speaker_points REAL,
    rank_val REAL,
    panel_size INTEGER DEFAULT 1,
    panel_agreed INTEGER,
    is_elim INTEGER DEFAULT 0
  );

  CREATE INDEX IF NOT EXISTS idx_entries_tourn ON entries(tourn_id, event_id);
  CREATE INDEX IF NOT EXISTS idx_entries_team ON entries(team_key);
  CREATE INDEX IF NOT EXISTS idx_judges_tourn ON judges(tourn_id);
  CREATE INDEX IF NOT EXISTS idx_judges_key ON judges(judge_key);
  CREATE INDEX IF NOT EXISTS idx_judges_person ON judges(judge_person_id);
  CREATE INDEX IF NOT EXISTS idx_ballots_team ON ballots(team_key);
  CREATE INDEX IF NOT EXISTS idx_ballots_judge ON ballots(judge_key);
  CREATE INDEX IF NOT EXISTS idx_ballots_judge_person ON ballots(judge_person_id);
  CREATE INDEX IF NOT EXISTS idx_ballots_tourn ON ballots(tourn_id);
  CREATE INDEX IF NOT EXISTS idx_ballots_topic ON ballots(topic_label);

  CREATE TABLE IF NOT EXISTS ai_cache (
    cache_key TEXT PRIMARY KEY,
    model TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS caselist_cache (
    team_key TEXT PRIMARY KEY,
    caselist_slug TEXT,
    school_slug TEXT,
    team_slug TEXT,
    wiki_url TEXT,
    payload_json TEXT NOT NULL,
    fetched_at TEXT NOT NULL
  );
`);

export default db;
