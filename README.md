# DataForge AI

DataForge AI turns web pages into clean, structured data. It scrapes single pages or whole sites, saves articles with AI summaries, builds editable datasets, extracts records such as products or jobs, watches pages for changes, runs multi-step workflows, and answers questions about everything you saved. The AI runs locally through [Ollama](https://ollama.com); no page content leaves your machine except to the sites you scrape and the webhooks you configure.

It is a single-user application: one dashboard password, plus API keys for your own scripts.

## Features

| Area | What it does |
| --- | --- |
| Web Scraper | Saves a page as an article with a summary, or extracts structured records from it. Uses a real browser (Playwright) when a page needs JavaScript. |
| Domain Crawler | Crawls one site with page, depth and delay limits; respects robots.txt and Crawl-delay; can be paused, resumed and canceled; continues after a restart. |
| Dataset Studio | Editable tables with search, filters, sorting, column controls, undo, cleaning, conflict-safe saving, and export to CSV, Excel, JSON, JSON Lines, SQL and a typed schema. |
| AI Assistant | Answers questions about all saved articles, a folder, one article or one dataset, naming its sources. Keeps conversation history. |
| Workflows | Saved step lists (scrape, clean, extract, summarize, embed, save as dataset) run in the background with per-step status and errors. |
| Site Monitor | Checks pages on a schedule, shows which lines appeared or disappeared, and records failed checks. |
| API Keys and Integrations | Hashed, scoped, rate-limited API keys with a request log; webhook and Slack delivery with status and last error. |

## Requirements

- Node.js 20.9 or later (tested with Node 24)
- About 1 GB of free memory for the app; Ollama models need more (see below)
- Optional: [Ollama](https://ollama.com) for summaries, extraction, embeddings and the assistant. Without it, the app still scrapes, crawls and edits data, summaries are made from sentences of the page, and AI features say that the AI is offline.

## Setup

```bash
npm ci
cp .env.example .env              # then edit .env, see "Configuration"
npx prisma migrate deploy         # creates prisma/dev.db from the migrations
npx playwright install chromium   # browser for JavaScript-heavy pages
```

Create a session secret and put it in `.env` as `SESSION_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Optional AI models:

```bash
ollama pull phi                  # default chat model (about 1.6 GB); set OLLAMA_MODEL to use another
ollama pull nomic-embed-text     # search by meaning (about 0.3 GB)
```

## Running

Development (hot reload, uses more memory):

```bash
npm run dev
```

Production:

```bash
npm run build
npm start                        # http://localhost:3000, PORT=8080 npm start for another port
```

Sign in with `DASHBOARD_PASSWORD`. Sessions last 12 hours; changing `SESSION_SECRET` signs everyone out.

## Configuration

All settings are environment variables; `.env.example` lists and explains every one. At startup the server checks them and logs each problem by name (`config.invalid` for errors, `config.warning` for ignored values). It never logs the values themselves.

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | SQLite file, relative to `prisma/schema.prisma`, e.g. `file:./dev.db` |
| `DASHBOARD_PASSWORD` | yes | Dashboard password. Use 12 or more characters. |
| `SESSION_SECRET` | yes | At least 32 random characters; signs session cookies |
| `SESSION_COOKIE_SECURE` | no | Forces the cookie's Secure flag; on by default in production |
| `TRUST_PROXY` | no | `true` only behind a reverse proxy that overwrites `X-Forwarded-For` |
| `LOG_LEVEL` | no | `debug`, `info` (default), `warn`, `error` or `silent` |
| `API_SLOW_MS` | no | Requests slower than this are logged as `api.slow_request` (default 10000) |
| `PLAYWRIGHT_DISABLE_SANDBOX` | no | `true` only in containers where the Chromium sandbox cannot start |
| `OLLAMA_HOST`, `OLLAMA_MODEL`, `OLLAMA_EMBED_MODEL` | no | Ollama address and models |
| `OLLAMA_NUM_CTX`, `AI_*` | no | Context window, answer length, retrieval and timeouts |

## Database and migrations

The database is SQLite (`prisma/dev.db`). Schema changes are made with migrations:

```bash
npx prisma migrate dev --name describe-the-change   # development: creates a migration
npx prisma migrate deploy                           # production: applies pending migrations
npx prisma migrate status                           # shows what is applied
```

The tests build their database from the migrations, so a schema change without a migration fails `npm test`.

**Backups:** stop the server (or make sure nothing is writing) and copy `prisma/dev.db`. `*.db` files are git-ignored and never committed.

## Tests and checks

```bash
npm test             # Vitest: API routes, services, security, crawler, datasets (uses prisma/test.db)
npx tsc --noEmit     # types
npm run lint         # ESLint
npm run build        # production build
```

The tests do not need Ollama, the internet or a browser: network, AI and Playwright are mocked.

## API

- Developer API under `/api/v1`, documented as OpenAPI at `GET /api/v1/docs` (public). The dashboard has an API playground (API Keys, then Try the API).
- Authenticate with an API key in the `x-api-key` header. Keys are created on the API Keys page, shown once, stored hashed, and have `read` or `read`+`write` scope and a per-minute limit.
- Key and integration management (`/api/v1/keys`, `/api/v1/integrations`) and the dashboard's own endpoints (`/api/*` outside `/api/v1`) accept only the signed-in dashboard session, never API keys.
- Errors are JSON: `{ "success": false, "message", "code", "requestId" }`. The `requestId` is also in the `x-request-id` header and in the server log.
- `GET /api/health` (public) returns `{ status, database, ai, uptimeSeconds }`: 200 when the database answers, 503 when it does not. The AI being offline does not fail the check.

Main endpoints: `scrape`, `batch-scrape`, `crawl` (plus `crawl/{jobId}` and `crawl/{jobId}/pages`), `extract-structured`, `extractions`, `clean`, `embed`, `export`, `datasets` (plus `datasets/{id}`), `workflows`, `monitor`, `keys`, `integrations`.

## Security

- Dashboard: password checked in constant time; failed sign-ins are throttled per IP; HttpOnly, SameSite=Strict, signed session cookie; state-changing requests must come from the app's own origin.
- Server-side request forgery: every outgoing request (scraping, crawling, browser navigation, webhooks) refuses private, loopback, link-local and cloud-metadata addresses, including after redirects and DNS resolution.
- Logs redact passwords, secrets, cookies, tokens and API keys.
- Responses carry `X-Content-Type-Options`, `X-Frame-Options: DENY`, a `frame-ancestors 'none'` content security policy, `Referrer-Policy` and `Permissions-Policy`.
- The "CSV for Excel" exports guard against spreadsheet formula injection; plain CSV keeps values exactly as they are.

## Logging and monitoring

The server writes one JSON object per line (`ts`, `level`, `event`, fields) to stdout and stderr. Useful events:

| Event | Meaning |
| --- | --- |
| `server.started` | Startup, with the number of configuration problems |
| `config.invalid`, `config.warning` | A setting is missing or ignored |
| `api.unhandled_error` | A bug: full error with stack; the client only got a request ID |
| `api.upstream_error` | A website, the AI or a webhook failed (5xx) |
| `api.slow_request` | A request took longer than `API_SLOW_MS` |
| `api.auth_rejected`, `auth.login_failed` | Refused credentials |
| `next.request_error` | An error outside the API (for example a page that failed to render) |
| `process.uncaught_exception` | A crash |

Send the output to your log collector and alert on `level` `error`, and poll `/api/health`.

## Deployment

DataForge AI keeps crawl runners, the monitor scheduler, the sign-in throttle and the SQLite database in one process, so **run exactly one instance**. Do not run it on serverless platforms (Vercel and similar): background crawls, workflows and scheduled checks need a long-running server, and SQLite needs a persistent disk.

1. On a server with Node 20.9+, clone the repository and follow **Setup**. Set `NODE_ENV=production` (`npm start` does this).
2. `npm run build`, then start with a process manager that restarts on failure, for example:
   ```bash
   pm2 start npm --name dataforge -- start
   ```
   or a systemd service running `npm start` in the project folder.
3. Put a reverse proxy (Caddy, nginx) in front for HTTPS, and set `TRUST_PROXY=true` only if it overwrites `X-Forwarded-For`. Do not expose port 3000 directly.
4. If Ollama runs on the same machine, keep it bound to 127.0.0.1; it has no authentication.
5. Point an uptime monitor at `/api/health` and keep regular copies of `prisma/dev.db`.

**Updating:** pull, `npm ci`, `npx prisma migrate deploy`, `npm run build`, restart. Interrupted crawls continue and interrupted workflow runs are closed when the server starts.

## Project structure

```
app/            pages and API routes (app/api/**/route.ts, all wrapped in apiRoute())
components/     React UI, grouped by screen; components/ui holds shared pieces
lib/            scraping, crawling, AI client, security, validation, logging
services/       business logic used by the routes
prisma/         schema and migrations
tests/          Vitest tests
types/          shared TypeScript types
```
