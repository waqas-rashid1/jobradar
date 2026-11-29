# JobsRadar

JobsRadar scans public job boards in real time, keeps only listings a Pakistan-based candidate can actually apply to (or that are worldwide), and finds companies that are hiring for data annotation and labeling. It is also a small company system: people sign in, track every application they send, and managers and admins see how the team is doing.

**Live app:** https://globalpulse-scout.vercel.app

**How to use it:** [User manual](USER_MANUAL.md)

## What it does

- **Accounts and roles.** Sign-in is required. An **admin** adds and removes people and assigns managers. A **manager** follows the progress of their team. A **BD / User** searches jobs, saves or applies with one click, and keeps their own pipeline, dashboard, and CV documents. Details in the [user manual](USER_MANUAL.md#working-as-a-team).
- **Application pipeline.** Saved, Applied, Interview, Offer, Joined, Rejected, Dropped, with a history for every change, comments, deadlines, and a duplicate warning when a teammate already applied to the same job.
- **Dashboards.** Funnel and reply rates, weekly goal, monthly and daily activity, upcoming deadlines, and stale applications for each person. Managers get a team overview.

- A normal scrape queries Greenhouse, Lever, Ashby, Himalayas, RemoteOK, Arbeitnow, Jobicy, Dice, Flexa, DiversityJobs, LinkedIn guest search, Wellfound, We Work Remotely, PowerToFly’s public jobs API, Aquent’s public jobs RSS, Working Nomads’ public feed, Remote First Jobs’ public API, and the public RSS feeds of Jobspresso, NoDesk and LaraJobs, plus the monthly Hacker News “Who is hiring” thread. Adzuna, USAJobs, and Jooble join every scrape once you add their free keys (see Environment). The connector catalog also includes Workable, SmartRecruiters, Remotive, and the browser-only boards below.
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
| `npx tsx scripts/test-work-flow.ts` | Browser check of the admin, manager and BD flows against a running local app (needs `ADMIN_PASSWORD`) |
| `npm run typecheck` | TypeScript check |
| `npm run build:extension` | Regenerates `extension/reader.js` and `extension/boards.js` after changing the card reader or board list |
| `npm run worker -- --sync http://localhost:3000` | Local Playwright scrape of boards the cloud cannot reach. Add `--query "your role"` to narrow it. |

## Environment

Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` (5+ characters for this account only; other passwords need 10+) to create the first administrator. The account is created once on first start and never overwritten, so changing the password inside the app sticks. Everything else is optional. The hosted app already has a Neon Postgres database.

| Variable | Used for |
| --- | --- |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | The first admin account. Sign in with it, then add managers and BD / Users from the Admin tab. |
| `DATABASE_URL` | `postgres://` or `postgresql://` uses Neon. `libsql://` uses Turso (`TURSO_AUTH_TOKEN`). If unset, local runs use `data/globalpulse.db` and the hosted app falls back to memory. |
| `CRON_SECRET` | Protects `/api/cron/scrape`, the scheduled server scrape. Vercel Cron sends it automatically (once a day, see `vercel.json`). Unset, the endpoint refuses every request. |
| `INGEST_SECRET` | Required on Vercel before the Playwright worker can push jobs to `/api/ingest`. Pass the same value as `--secret` or as the env var when you run the worker. |
| `GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY` | Optional server-side LLM keys. Browser keys are stored only in that browser. |
| `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`, `ADZUNA_COUNTRY` | Optional. Free key from [developer.adzuna.com](https://developer.adzuna.com/). Adds Adzuna to every scrape. `ADZUNA_COUNTRY` is a two-letter market code (default `us`). |
| `USAJOBS_API_KEY`, `USAJOBS_EMAIL` | Optional. Free key from [developer.usajobs.gov](https://developer.usajobs.gov/). Adds US federal jobs. The email is the one you registered with. |
| `JOOBLE_API_KEY` | Optional. Free key from [jooble.org/api/about](https://jooble.org/api/about). Adds Jooble to every scrape. |
| `OLLAMA_BASE_URL` | Local Ollama. Ignored for arbitrary client URLs; only loopback is accepted, and only off Vercel. |

Jobs older than 45 days are deleted when a server process starts. Lead status, notes, and drafts are kept when the same company is discovered again.

## Docs

Day-to-day use, filters, leads, the bookmarklet, and the worker are in the [user manual](USER_MANUAL.md).

## Keeping the shared list fresh

- **Scheduled:** `vercel.json` runs `/api/cron/scrape` daily (01:00 UTC). Vercel's free plan allows one scheduled run per day.
- **On use:** while anyone has the app open it asks the server to refresh, and the server scrapes only if its last good run is over 15 minutes old and none is running. Jobs found this way are saved for everyone.
- **More often:** call `GET /api/cron/scrape` with `Authorization: Bearer $CRON_SECRET` from any scheduler (GitHub Actions, cron-job.org, a server cron). Each run is recorded in the `scrape_runs` table and shown in the About window.
- The **Live Pulse** badge shows when the live stream last checked and how many jobs it added to your list this session. Live Pulse jobs stay in your browser; the scrapes above are what fill the shared database.

## Accounts and security notes

- Passwords are hashed with scrypt. Sessions are random tokens kept in an httpOnly cookie, stored hashed, and expire after 14 days. Repeated wrong passwords are throttled.
- Accounts are created by an admin. Nothing is emailed: the admin copies the one-time password and shares it. The person must choose their own at first sign-in.
- A manager can read and comment on their team's applications but cannot change them. Only the owner or an admin edits an application.
- CV files (PDF, DOC, DOCX, up to 4 MB) are stored in the database, so they survive Vercel deploys.
