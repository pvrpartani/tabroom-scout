# Tabroom Scout

High school debate tournament scouting, team power rankings, judge verdict analytics, and topic intelligence powered by [Tabroom.com](https://www.tabroom.com).

Supports **all high school debate formats**: Public Forum (PF), Lincoln-Douglas (LD), Policy (CX), Congressional Debate, World Schools (WSD), Parliamentary, and Big Questions.

## Features

- **One-Click Tabroom Link Analyzer**: Paste any Tabroom competition URL (e.g. `fields.mhtml?tourn_id=...`, `index.mhtml?tourn_id=...`) or numeric tournament ID. Uses Tabroom's public `/api/download_data.mhtml` JSON endpoint over IPv4 — no login required.
- **Multi-Tournament Local SQLite Database**: Every tournament you analyze (or batch-crawl via **Batch Crawl**) is indexed into a local SQLite database (`data/tabroom_scout.db`), matching partnerships across competitions by global Tabroom student IDs and matching judges by global person ID / normalized name.
- **Team Power Rankings**: Ranks every participating team by a transparent 0–100 Composite Power Score combining Bayesian-smoothed win rate, tournaments competed, elimination round pedigree, and average speaker points (or Congress rank), with S / A / B / C threat tiers and Aff/Pro vs Neg/Con side splits.
- **Judge Verdict & Bias Analytics**: Analyzes every entered judge's historical rounds — Aff/Pro vs Neg/Con voting split, panel agreement / squirrel rate, speaker point generosity, topic-by-topic voting tendencies, complete ballot verdict log, and direct Tabroom paradigm link.
- **NSDA Topic & Resolution Intelligence**: Automatically maps every historical round and judge verdict to the active NSDA high school debate resolution (PF, LD, CX, Congress, WSD) and tracks topic-level side skew.
- **Pre-Round Prep Brief & Markdown Export**: Select your team, target opponent, and assigned judge to generate a strategic pre-round gameplan, or export the full tournament scouting packet as Markdown (`.md`).

## Deploy Free as a Public Webpage (Render)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/pvrpartani/tabroom-scout)

1. Click **Deploy to Render** above (or go to [render.com](https://render.com), sign in with GitHub, and select `pvrpartani/tabroom-scout`).
2. Render automatically reads `render.yaml`, selects the **Free** plan, and prompts for `GEMINI_API_KEY` (get a free key at [Google AI Studio](https://aistudio.google.com/apikey) to enable smart Gemini AI tournament, team, judge, and pre-round analysis for your entire team).
3. Click **Apply** to get your live `https://tabroom-scout.onrender.com` URL.

> **Note on free tier:** Render's free tier sleeps after 15 minutes of inactivity (takes ~30s to wake on the first visit) and resets the local SQLite cache on redeploy — just re-paste or batch-crawl your tournament links anytime.

## Quick Start (Local)

Requires **Node.js 22+** (uses Node's built-in `node:sqlite`).

```bash
npm install
npm run dev
```

- Web UI: `http://localhost:5173`
- API Server: `http://localhost:3001`

For a single-port production build:

```bash
npm run build
npm start
```

## Notes on Tabroom Data

- Written ballot comments / RFDs are private on Tabroom and are never exposed publicly; Tabroom Scout analyzes public ballot **verdicts** (winner, side, panel agreement, speaker points, ranks) and links directly to each judge's Tabroom paradigm page.
- Batch crawling includes polite delays between requests and caches tournaments locally in SQLite to avoid overloading Tabroom's servers.
