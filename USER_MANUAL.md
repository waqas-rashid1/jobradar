# JobsRadar user manual

JobsRadar is a job search desk and a small CRM for companies that need data annotation. Use the hosted app at https://globalpulse-scout.vercel.app, or run it yourself (see the [README](README.md)).

Your browser keeps a copy of jobs, leads, and LLM settings. The server keeps a shared copy in Postgres, so a scrape on one device shows up for others. Lead status you set in the browser is also saved on the server when that lead already exists there.

## Signing in and the workspaces

You need an account. Your admin creates it and gives you a one-time password; JobsRadar asks you to choose your own the first time you sign in. Click your name (top right) to set your **skills** and change your password.

The top bar has these tabs. Which ones you see depends on your role.

- **Jobs** searches and filters job listings. Each card has **Save** and **I applied**, and a **% match** when you have set skills. Sort by **My Skills Match** to put the best fits first.
- **My Pipeline** is your own list of applications, as a board or a table. Add jobs found anywhere with **Add application**.
- **My Dashboard** shows your numbers: funnel, weekly goal, activity, deadlines, and applications that have gone quiet.
- **Documents** keeps your CVs and cover letters (PDF, DOC or DOCX, up to 4 MB).
- **Annotation Leads** finds companies that look like they need labeling, RLHF, or data-ops help, and lets you track outreach.
- **Team** (managers and admins) follows each person's progress.
- **Admin** (admins only) adds, removes, and organises people.

**Live Pulse** (top right) keeps a stream open. New jobs and leads that match the last search you submitted appear without another click. The number next to it is how long the last check took. Pause it if you do not want the list to keep growing.

The Live Pulse button shows **checked Ns ago** (when the stream last looked at the sources; it turns amber if it falls behind or is reconnecting) and **+N new**, the jobs added to your list since you opened the page. Hover it for how many of those were posted in the last 24 hours, because the stream also sends older listings it has not shown you yet. Jobs found by Live Pulse live in your browser. The server also collects jobs for everyone once a day and whenever someone opens JobsRadar and the shared list is over 15 minutes old.

The **i** icon (top right) opens **About**, which lists every platform JobsRadar is attached to, how each one connects (live from the cloud, best effort, needs your browser, or needs an API key), which ones the Live Pulse checks, and how many of the jobs on your screen came from each. The list is built from the connector catalog, so new platforms show up there automatically.

**LLM** opens the model switcher. **Playwright & Clip** opens the bookmarklet and the local-browser scraper.

## Working as a team

### BD / User
1. Find a job in **Jobs**, or paste a link in **My Pipeline > Add application** and press **Read link** to fill in the title and company.
2. Press **I applied** when you apply, or **Save** to come back later. Saved jobs can have an **Apply by** date; the dashboard warns you before it passes.
3. Open any application to change its status (Interview, Offer, Joined, Rejected, Dropped), attach the CV you used, add notes and a cover letter, and read the history.
4. If a teammate already tracks the same job you get a heads-up. Nothing is blocked; it is so two people do not send the same company two applications.

Your dashboard counts an application the day you mark it applied. The weekly goal is the number of applications in the last 7 days against the goal your admin or manager set.

### Manager
**Team** lists each person who reports to you with their pipeline, last 7 days against goal, interview rate, and last activity. To add someone, use **Add a team member** at the top: enter their name and email (and weekly goal). They join your team as a BD / User and get a one-time password to share with them. You can only add BD / Users to your own team; your admin handles other roles and moving people between teams. Click a person to read their dashboard, applications, and documents. You can leave a comment on any of their applications; you cannot edit them. The same page flags jobs that more than one person is chasing.

### Admin
**Admin** is the people list. Add a person with a name, email, role, manager, and weekly goal; a one-time password is shown once for you to share. You can change roles and managers, set goals, deactivate (keeps the data, blocks sign-in), reset a password, or delete someone for good, which also deletes their applications and documents. You cannot demote, deactivate or delete yourself, or the last active admin.

Nobody is emailed. Share passwords privately.

## Finding jobs

### Search

1. Leave **Scrape query** empty and click **Scrape 20+ Sources** to pull every role the connected boards return. Type a title only when you want to narrow it (for example `nurse`, `accountant`, or `data analyst`), then press Enter.
2. The app asks the cloud sources for that query and adds the matches to the list. An empty query is every role, not one default title.
3. The second box, **Instant client filter**, narrows what is already loaded. It does not start a new scrape. Clearing the scrape box also clears this filter.

A search matches whole words. `analyst` matches "Business Analyst". Several words must all appear (`data analyst` requires both).

### Presets

| Preset | Effect |
| --- | --- |
| Tech & Business Analysts (Global / PK) | Sets the query to business analyst, remote only, Pakistan-or-worldwide only, analyst roles. Does not scrape by itself. |
| Real-Time (< 1m / < 1s) | Shows jobs posted in the last minute. |
| AI / ML / Data | Scrapes `machine learning` and keeps data/AI and annotation roles that are Pakistan-or-worldwide. |
| Annotation / RLHF Jobs | Scrapes `annotation` and keeps annotation-related roles only. |
| AAPC Medical Coding | Scrapes `medical coding` and keeps medical-coding roles. |
| All Worldwide Remote | Remote plus Pakistan-or-worldwide, no role limit. Does not scrape by itself. |

### Freshness

The left sidebar controls how new a job must be. Windows run from **< 1 sec** through **< 7 days**, plus **Custom** and **All Time**.

**Time filter is based on** has three modes:

- **Posted** (the default). Uses the time the board says the job was published. This is the mode you want for "< 1 sec" and "< 1 min".
- **First seen**. Uses the moment JobsRadar first stored the job. A fresh scrape makes old jobs look new.
- **Either**. Uses the posted time when the board gave one. If the board gave none, it uses first-seen time.

Jobs whose board only gives a calendar day cannot pass a window shorter than a day. Jobs with no posted date are hidden in Posted mode. A note under the search bar tells you how many, and how to include them with Either.

Custom range uses your local time. Leave both ends empty and every job matches. A window moves with the clock: a job posted 2 minutes ago leaves a "< 1 min" filter on its own.

### Pakistan and worldwide

**World / Pakistan Eligible Only** keeps jobs the classifier marks as open to a candidate in Pakistan:

- the posting says worldwide, anywhere, or no country restriction
- it names Pakistan
- it is limited to a region that includes Pakistan, such as APAC or South Asia

It does **not** treat these as eligible:

- a named city or country (Berlin, United States, London)
- "US only", visa, or work-authorization limits
- EMEA by itself
- a timezone range that does not cover UTC+5
- the word "Remote" with no country stated (that stays **Remote (Unspecified)**)

The badge on each card follows that result: **Global / PK**, **Restricted**, or **Check Geo**. The pill in the toolbar counts how many of the jobs **currently on screen** are open to Pakistan. Open a card to read the evidence sentence. An LLM audit, if you turn one on, prefixes that sentence with `[Audited]`.

### Other filters

- **Workplace**: remote, hybrid, onsite, unspecified.
- **Role**: business analyst, tech analyst, data/AI, annotation, medical coding, product/ops, engineering, other.
- **Platforms**, **employment type**, **seniority**.
- **Salary**. Min and max are yearly, in the currency you pick (USD if you pick none). Monthly and hourly pay is converted to yearly. A job in another currency is excluded once you set a min or max. "Disclosed salary only" hides jobs with no parsed pay. JobsRadar does not invent a salary when the posting does not state one.
- **Location contains**. Substring of the location line, such as `Lahore`.
- **Skills**. Click a suggested skill or type one and press Enter. Every selected skill must be present.
- **Exclude keywords**. Comma-separated. A keyword matches as a whole word.
- **Verification tier**. Direct ATS, official board, aggregator, or browser capture.
- **Sort**. Newest posted first (jobs with no posted date sink to the bottom), best match, highest yearly salary, geo confidence, or company A–Z.

### Auto-Filter

The **Ask AI filter** box turns a sentence into sidebar filters, then scrapes if it finds role words. With no API key it uses the built-in parser, which understands:

- time: `last hour`, `last 2 weeks`, `today`, `< 1 sec` (these force **Posted** mode)
- pay: `above $80k`, `under PKR 200k` (PKR and INR amounts without a period are treated as monthly and converted to yearly)
- place and workplace: `onsite in Lahore`, `hybrid`, `remote`, `worldwide`
- negation: `not senior` goes to exclude keywords

Example: `onsite business analyst in Lahore last 2 weeks above PKR 200k not senior`.

A new sentence replaces the previous sentence's salary, location, and exclusions. It does not stack on them.

### Reading a job

Click a card. The drawer shows the geo reason, posted time and precision, first-seen time, workplace, seniority, the salary exactly as parsed (currency and per year, month, or hour), skills, and the description text that was extracted. **Apply** and **Source** open the original URL. Only http and https links are used.

**Re-Audit with LLM** replaces the geo result only when a configured model actually answers. If the model is unavailable, the rule-based result stays and the drawer says so.

### Export

**CSV**, **Excel TSV**, and **JSON** export the jobs that pass the current filters, not every job ever loaded. Cells that start with `=` are prefixed so a spreadsheet does not treat them as formulas.

### Direct career URL

Paste up to 8 `http` or `https` career-page URLs in **Direct Career URL(s)** and scrape. JobsRadar fetches pages that are on the public internet only. Private addresses, localhost, and link-local hosts are refused. JSON-LD `JobPosting` blocks on the page are turned into listings.

## Annotation leads

Open **Annotation Leads CRM** and click **Discover Real-Time Leads**.

Sources you can toggle:

- **ATS Annotator Hiring**. Annotation-related jobs already on known ATS boards and remote feeds.
- **HN Live Stream**. Hacker News posts whose type is `job` and whose title names a company (`Acme (YC W24) is hiring…`). Ordinary stories are ignored.
- **Hugging Face Orgs**. Organizations (not personal accounts) that recently updated a relevant model. The domain shown is their Hugging Face profile, not a guessed `.ai` site.
- **GitHub AI Repos**. GitHub organizations with recent activity on annotation, vision, speech, or OCR repositories.
- **YC AI Startups**. Active YC companies whose description matches AI data work. "Is hiring" on YC is not treated as proof they are hiring annotators.

You can also type up to 6 company domains (`scale.com, roboflow.com`). Each site is fetched from the public internet and scanned for a company name, emails, and careers or contact links. A crawl has no publish date.

Each lead shows an urgency score, the signal (why it was picked), and modalities such as text/RLHF, image, audio, or OCR. If none of those are clear, the card says **Modality unclear**.

**Status** starts at **To review**. Qualified, pitched, replied, partnered, and archived are kept when that company is discovered again. Notes and drafted email or LinkedIn text are kept the same way.

**Draft Email & LinkedIn DM** writes a short outreach note from the lead's evidence. With no model configured, it uses a fixed template and says so. Copy the draft from the card. Edit it before you send it. JobsRadar does not send email or LinkedIn messages.

**Export Leads CSV** downloads the leads that pass the lead filters (search, freshness, modality, signal, minimum urgency, "has public email").

## Boards that need your browser

Some sites return nothing to a cloud server. They are labeled **Local Playwright / Clip** in **Playwright & Clip → 20+ Connectors Matrix**. The matrix shows the last run for this session: how many matching jobs came back, or that the source was empty, blocked, or not run yet.

### Browser extension (collects every board for you)

The **JobsRadar Collector** extension visits the boards one after another in your own browser, reads the job cards on each page, and sends them to JobsRadar. You press one button instead of opening each site.

Install it once (Chrome, Edge, Brave):

1. Download or clone this repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder.

Use it:

1. Click the JobsRadar Collector icon.
2. Type a role, or leave it empty for every job. Keep **JobsRadar address** as the hosted site, or enter `http://localhost:3000` if you run the app yourself.
3. Tick the boards you want. Add any other careers page under **Extra pages** (one address per line). The browser asks once for permission to read each new address.
4. Click **Collect jobs**. A tab opens and moves through the boards. The popup shows how many jobs each one returned.

If a board shows a "verify you are human" page, the extension brings that tab to the front and waits up to 2.5 minutes. Complete the check yourself and the run continues. It does not solve or skip checks. A board that needs a login works when you are already logged in to it in this browser.

When it finishes, the jobs are saved in JobsRadar and the list shows the boards you just collected. Click **Reset** in the sidebar to see everything again. Cards carry no posted date, so the list sorts them by when you collected them.

### Bookmarklet

1. Open **Playwright & Clip**.
2. Drag **JobsRadar Clip** to your bookmarks bar. Allow pop-ups on the job site.
3. On a results page (LinkedIn, Indeed, Glassdoor, ZipRecruiter, Hiring Cafe, and similar), click the bookmark.
4. It reads job cards on that page, opens JobsRadar, and hands the cards to the open tab. They are saved in this browser.

Re-drag the bookmark after the app origin changes (localhost versus the hosted site). The bookmark talks to the site you dragged it from.

### Local Playwright worker

On your own computer, with the repo installed:

```bash
npx playwright install chromium
npm run worker -- --sync http://localhost:3000
```

Useful flags:

- `--headed true` shows the browser.
- `--platforms indeed,glassdoor` limits which boards run.
- `--sync https://globalpulse-scout.vercel.app` pushes into the hosted app. The hosted ingest endpoint stays off until `INGEST_SECRET` is set on the project. Then run with `--secret <that value>` or export `INGEST_SECRET`.

On localhost, the checkbox **Local Playwright** on the search bar includes these boards in a normal scrape. That checkbox is hidden on the hosted site, because Vercel cannot run a browser.

## LLM switcher

**LLM** in the top bar:

| Provider | Needs |
| --- | --- |
| Zero-Key Built-In Engine | Nothing. Parses filters and writes the template outreach locally. |
| Groq, Gemini, OpenRouter | A key in the form, or the matching env var on the server. Saving is blocked until one of those exists. |
| Local Ollama | JobsRadar running on your machine, and Ollama on `127.0.0.1:11434`. Not available on the hosted app. |

Keys stay in this browser. Each request sends them in a header so the server can call the provider. They are not written to the database. **Auto-Fallback** tries another configured provider when the selected one errors or returns an empty answer.

## What the badges mean

- **100% Free • Vercel Cloud (neon)** or **Localhost (sqlite_local)**. Where this session is running and which database answered.
- **Posted 3h**. Age of the employer's timestamp. **source gives date only** means the board did not give a clock time, so the age is in days.
- **Posted date unknown**. The board did not give a date. The smaller line is when JobsRadar first saw it.
- **Annotation/RLHF** on a job card. The title or description matched annotation work, not a loose word like "label".

## Limits worth knowing

- Skill match compares your listed skills with each job's tags and text. It is a quick signal, not a reading of your CV.
- A geo badge is a reading of the text, not a promise the employer will accept a Pakistan-based applicant. Open the card and read the evidence.
- A salary appears only when the posting states one. Funding amounts, headcount, and years are not treated as pay.
- Cloud scrapes can return nothing from a source that rate-limits or blocks automated requests. The connector matrix says so instead of pretending the source is healthy.
- The live stream follows the last submitted search, not every keystroke.
- Server copies of jobs older than 45 days are removed. The copy in your browser remains until you clear site data.
- If the browser is in a mode that blocks storage, a banner says jobs and lead status will disappear when you close the tab.
