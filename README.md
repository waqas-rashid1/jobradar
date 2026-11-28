# JobsRadar

JobsRadar scans public job boards in real time, keeps only listings a Pakistan-based candidate can actually apply to (or that are worldwide), and finds companies that are hiring for data annotation and labeling.

**Live app:** https://globalpulse-scout.vercel.app

**How to use it:** [User manual](USER_MANUAL.md)

## What it does

- A normal scrape queries Greenhouse, Lever, Ashby, Himalayas, RemoteOK, Arbeitnow, Jobicy, Dice, Flexa, DiversityJobs, LinkedIn guest search, Wellfound, We Work Remotely, PowerToFly’s public jobs API, Aquent’s public jobs RSS, and Working Nomads’ public feed. Adzuna, USAJobs, and Jooble join every scrape once you add their free keys (see Environment). The connector catalog also includes Workable, SmartRecruiters, Remotive, and the browser-only boards below.
- Filters by posted time, from under 1 second up to a custom range. "Posted" is the employer's timestamp, not the moment the scraper first saw the job.
- Classifies location eligibility: worldwide, Pakistan-listed, APAC-friendly, country-restricted, or unclear. A bare "Remote" is left unclear.
- Reads salaries only when the posting states them. Missing currency stays blank.
- Streams new matches over a live connection while the Jobs tab is open.
- Discovers annotation and labeling leads from hiring posts, Hacker News jobs, verified Hugging Face organizations, GitHub orgs, and YC companies.
- Switches between a built-in zero-key parser and optional Groq, Gemini, OpenRouter, or local Ollama.

Boards that block datacenter IPs (Indeed, Glassdoor, ZipRecruiter, Hiring Cafe, SimplyHired, AAPC, and others) run through the **JobsRadar Collector** browser extension (`extension/`, load it unpacked), the local Playwright worker, or the browser bookmarklet. The extension opens each board in your own browser and reads the job cards. If a board shows a human check, you complete it and the run continues; nothing here solves or bypasses checks. See the [user manual](USER_MANUAL.md#boards-that-need-your-browser).

## Run locally

Node.js 22.

```bash
npm install
npx playwright install chromium   # only if you use the local worker
npm run dev
```

Open http://localhost:3000.

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` / `npm start` | Production build and server |
| `npm test` | Unit tests |
| `npm run typecheck` | TypeScript check |
| `npm run build:extension` | Regenerates `extension/reader.js` and `extension/boards.js` after changing the card reader or board list |
| `npm run worker -- --sync http://localhost:3000` | Local Playwright scrape of boards the cloud cannot reach. Add `--query "your role"` to narrow it. |

## Environment

Nothing is required to run. The hosted app already has a Neon Postgres database.

| Variable | Used for |
| --- | --- |
| `DATABASE_URL` | `postgres://` or `postgresql://` uses Neon. `libsql://` uses Turso (`TURSO_AUTH_TOKEN`). If unset, local runs use `data/globalpulse.db` and the hosted app falls back to memory. |
| `INGEST_SECRET` | Required on Vercel before the Playwright worker can push jobs to `/api/ingest`. Pass the same value as `--secret` or as the env var when you run the worker. |
| `GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY` | Optional server-side LLM keys. Browser keys are stored only in that browser. |
| `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`, `ADZUNA_COUNTRY` | Optional. Free key from [developer.adzuna.com](https://developer.adzuna.com/). Adds Adzuna to every scrape. `ADZUNA_COUNTRY` is a two-letter market code (default `us`). |
| `USAJOBS_API_KEY`, `USAJOBS_EMAIL` | Optional. Free key from [developer.usajobs.gov](https://developer.usajobs.gov/). Adds US federal jobs. The email is the one you registered with. |
| `JOOBLE_API_KEY` | Optional. Free key from [jooble.org/api/about](https://jooble.org/api/about). Adds Jooble to every scrape. |
| `OLLAMA_BASE_URL` | Local Ollama. Ignored for arbitrary client URLs; only loopback is accepted, and only off Vercel. |

Jobs older than 45 days are deleted when a server process starts. Lead status, notes, and drafts are kept when the same company is discovered again.

## Docs

Day-to-day use, filters, leads, the bookmarklet, and the worker are in the [user manual](USER_MANUAL.md).
