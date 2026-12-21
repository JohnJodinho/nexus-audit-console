# Nexus Audit — Console Guide

**Status:** Live documentation, 20 Dec 2026, ~21:40 WAT.
**Scope:** console `main` `74bcad1f` (merge of PR #2) and backend `main`
`baa49efd` (merge of PR #3, the N4 drain-gate fix), Vercel production
READY 19:41:24 WAT 20 Dec 2026, Render deploy
`dep-dck3kvd9el5s73bd2j3g` (LIVE 20:29:51Z, 20 Dec 2026).
**Audience:** a new engineer who must understand, operate and change the
Nexus Audit console without asking John.
**Companion docs:** the backend guide `docs/nexus-architecture.md` and
`docs/scaling.md` in `JohnJodinho/nexus-audit-crawler` (architecture, API
contracts, worker lifecycle, schema, deployment, scaling). This file is
the console side only; it does not repeat the backend guide.
**Sources:** console code at live `main` `74bcad1f`, verified by diff in
this task (the Phase 3 recon copy was stale — live `src/api/sse.ts` and
`src/lib/crawl-progress.ts` carry the Phase 2 behaviour plus
`onReconnect`/`onStreamFailed` callbacks, `StreamOptions` and
malformed-frame diagnostics); `PHASE3_MEASUREMENT.md` for measured
figures; `PHASE3_FAILURE_MODES.md` for failure modes FM-01–FM-20,
FM-A1–FM-A7. The Phase 3 working papers live in the audit workspace,
not in this repo; this guide cites them by name and section.

**What this document is not:** documentation only. No code was changed
to write it, no config, secret, env var or database row was touched.
No secret value appears in it.

---

## 1. What the console is

- **Operator UI (React 19 + Vite, SPA)** at `https://console.jouledynamics.me`
  (Vercel project `prj_5g45gRauv5OqZgsCyMoJCat3C2x4`). Production
  deployment READY 19:41:24 WAT 20 Dec 2026. SPA shell served in
  0.54–0.84 s (measured, n=3).
- **Build:** `tsc -b && vite build` (`npm run build`); `npm run validate`
  = lint + build; `npm run test` = vitest. Node >= 20.19.0. There is no
  `npm run verify` in this repo — `validate` + `test` is the baseline.
- **Test baseline (main `74bcad1f`, 20 Dec 2026):** `npm run validate`
  passes (lint + build, exit 0); `npm run test` **45 passed / 45**
  (13 files) — but only with `VITE_API_BASE_URL` set (e.g. from
  `.env.example`). Without it, 4 test files fail at import because
  `src/config.ts` throws when the variable is missing. That is a
  pre-existing environment requirement, not a code failure: run tests
  as `VITE_API_BASE_URL=https://nexus-query-api.onrender.com npm run test`.
- **It stores no crawl data and no credentials.** Everything is read
  through the backend REST API and the SSE stream. The console touches
  Appwrite **zero** times — all storage goes through the backend.
- **Deploy:** merge to `main`; Vercel production deploys automatically.
  Confirm `https://console.jouledynamics.me` returns 200 and serves
  the SPA shell. Merge rule (same as the backend): PR, John merges;
  never push directly to `main`, never merge your own PR. Docs-only PRs
  deploy nothing but follow the same rule.

## 2. Auth and session

- **Login** (`/login`) takes the operator username + password and calls
  `POST /api/auth/login`. The backend issues a Bearer token with
  `expires_in: 3600` (3600 s / 60 min).
- **The token lives in memory only** (`src/auth.tsx`, `useState`):
  any reload forces re-login. There is no refresh endpoint.
- **Expiry / 401:** any API call returning 401 signs the operator out
  with the message "Session expired — please sign in again"
  (`SESSION_EXPIRED_MESSAGE`, `src/auth.tsx`). A long crawl can
  outlast the session; the operator signs in again and the crawl
  itself is unaffected.
- **Health banner:** the backend health banner shows on all pages
  including `/login`.

## 3. Routes (from `src/App.tsx` at `74bcad1f`)

| Route | Page |
|---|---|
| `/login` | Login |
| `/` → `/crawls` | Crawl list (redirect) |
| `/crawls` | Crawl list |
| `/crawls/new` | New crawl |
| `/crawls/:crawlId` | Crawl detail (overview) |
| `/crawls/:crawlId/pages`, `…/pages/:pageId`, `…/pages/:pageId/content` | Pages, page detail, page content |
| `/crawls/:crawlId/findings` | Findings |
| `/crawls/:crawlId/graph` | Crawl graph (counts; no renderer) |
| `/crawls/:crawlId/operations` | Operations (telemetry / DLQ) |
| `/crawls/:crawlId/paths`, `…/contacts`, `…/search`, `…/statistics`, `…/failures`, `…/artifacts` | Inspection pages |
| `/crawls/:crawlId/exports` | Exports |
| `/crawls/:crawlId/url-rules` | URL-rules preview |

The crawl list's "Last updated" column renders
`finished_at ?? started_at` — the backend has no `updated_at` column
on `crawls`. Finding items carry `page_url`; page list items carry
`finding_counts` (dict) and `findings_count`. See the backend guide
§3.2 for the API behind each page.

## 4. Live updates — the SSE client

`src/api/sse.ts` (`startEventStream`), consumed via the
`useCrawlEventStream` hook (`src/api/use-crawl-event-stream.ts`) for
crawl detail and directly in `CrawlsPage` for the list. Verified
against live `main` `74bcad1f`:

- **Transport:** `text/event-stream` from `GET /api/crawls/{id}/events/stream`
  (or `/api/events`). `Last-Event-ID` is a **header only** and must be a
  non-negative integer (else 422). A cursor before the earliest retained
  event yields a `resync_required` frame — the detail page re-fetches
  on it.
- **Reconnect:** doubling backoff to a **30 s cap**; **max 5 attempts**
  (`StreamOptions.maxAttempts`, default 5), then `onStreamFailed` fires
  once and the UI shows a visible error state with a Retry action
  (Retry bumps `retryKey` and restarts the stream). **60 s inactivity
  timeout** (`StreamOptions.inactivityTimeoutMs`, default 60,000 ms):
  no bytes for 60 s treats the stream as dead.
- **Re-fetch on reconnect:** `onReconnect` fires at the start of every
  (re)connect attempt after the first and when a live stream drops;
  both pages re-fetch current state from REST there
  (`CrawlDetailPage.tsx:141`, `CrawlsPage.tsx:113`). A dropped stream
  must never leave a stale display — this is the Phase 2 fix for N2,
  when a finished crawl displayed as Queued for 15 minutes.
- **Polling fallback (while the stream is down):** detail page
  re-fetches every **10 s** while the crawl is active and the stream
  is not `connected` (`CrawlDetailPage.tsx`); list page re-fetches
  every **15 s** while the stream is down (`CrawlsPage.tsx`). Both stop
  once the stream connects (detail also stops at a terminal status).
- **Malformed frames:** a frame whose `data:` payload is not valid JSON
  is counted in `sseDiagnostics.malformedFrames`, logged with a
  warning, and dropped — never crashing the stream
  (`resetSseDiagnostics` exists for tests).
- **Event names the console handles** (backend emits — see backend
  guide §3.3): `crawl.created`, `crawl.status_changed`,
  `crawl.completed`, `crawl.progress`, `page.available`,
  `finding.available`, `finding.status_changed`, `telemetry.updated`,
  `dlq.updated`, `action.outcome`, `crawl.deleted`,
  `crawl.tasks_retried`. `crawl.stats_updated` is handled but **never
  emitted** — a dead handler, harmless.
- **Gap (FM-16):** an SSE disconnect still leaves no durable record
  anywhere. The console knows (pill changes) and the backend logs at
  most a debug line. Phase 3 Part B proposes server-side disconnect
  rows plus client-side disconnect reports — **implemented on
  branches, not merged** (see §7).

## 5. Progress rendering — the corrected rules

`src/lib/crawl-progress.ts` (live `main` `74bcad1f`). The backend's
`pages_discovered` is a **live count** (max of the Postgres count and
the Redis ledger), seeded as 1 at creation, +1 per `URL_DISCOVERED`;
`discovery_complete` is false while discovery is still running and true
once the total is final. The console rules:

- `isDiscoveryComplete(crawl)` is true when the backend says
  `discovery_complete === true` **or** the crawl is terminal
  (`isTerminalCrawl`: `completed`, `finished`, `failed`, `cancelled`).
  While discovery is still running, `pages_discovered` is a running
  count, never a total.
- **Label:** an actively processing crawl (`queued`, `running`,
  `paused`, `draining`, `consolidating`) reads **"Discovering…"**
  while discovery is incomplete and **"Estimated progress"** once
  complete. A queued crawl reads "Waiting to start".
- **Counts line:** "N processed · M discovered so far" while
  discovering; "N processed of M discovered" only when discovery is
  complete (or terminal). **Never** "N processed of 0 discovered";
  an actively processing crawl never reads "Progress unavailable".
- **Still unverified live:** the mid-run "Discovering…" wording — the
  6-page crawl finishes in ~2 min, faster than a ~1 min check
  interval. It needs a larger site (zibeh.ng, Max pages 200, ~25 min)
  watched mid-run; the browser-watch plan is in `PHASE2_SUMMARY.md`.

## 6. N4 — "Finished before all data arrived" — from the console side

**No console change was needed and none was made.** The console
faithfully rendered the backend's contradictory state: on 20 Dec 2026
crawl `f37e70ca` first showed Finished with 1 processed / 4 findings,
then updated to 6 / 35 without the status changing, because the backend
consolidated on `workers_done` alone while result messages were still
unread (three `finished` emissions in the event log; see backend guide
§4.6).

**Fixed backend-only (PR #3, merged 20 Dec 2026 ~21:28 WAT, merge
`baa49efd`, deployed live 20:29:51Z):** one shared drain gate
`crawl_fully_drained` guards every auto-consolidation trigger and the
manual consolidate endpoint (409 "crawl still draining" while
draining); the persistence worker no longer flips a terminal crawl
back to `running`. The console's parallel `getCrawl` + `getCrawlStatus`
double-consolidation is harmless once gated.

**What to expect now:** a `finished` label is trustworthy at the
moment it appears — processed and findings must not change after the
flip. If they climb after Finished, that is a new bug: record the
before/after counts and times. **Still open:** live verification of
the fix itself — the zibeh.ng browser-watch plan (Max pages 200)
doubles as the N4 verification: Finished must appear only once, with
final counts already in place, and counts must not move in the 2–3
minutes after Finished.

## 7. Observability — implemented on a branch, not live

Phase 3 Part B (`PHASE3_FAILURE_MODES.md` §B) designs one new backend
table `system_logs`, a writer, 8 wiring points, 12 tests, plus a
console reporter (`src/lib/observability.ts`) that would `POST` to a
new backend endpoint `POST /api/telemetry/client-events` on every SSE
reconnect and on giving up. **That work is implemented on branches,
not merged:** backend `phase-3-observability-backend` (remote head
`a9605c9`, 20 Dec 2026 ~21:48 WAT — `system_logs` migration 3,
`app/observability.py`, wiring W-1–W-8, the client-events endpoint)
and console `phase-3-observability-console` (remote head `687b8757`,
PR #4: https://github.com/JohnJodinho/nexus-audit-console/pull/4 —
new `src/lib/observability.ts` with `reportClientEvent`, fire-and-forget,
swallowing its own errors; `src/api/sse.ts` reports `sse_disconnect` on
every stream drop with duration + retry count and on final give-up, and
`sse_reconnect` when a retry is attempted; no UI change). **Neither
branch is merged to `main`; PRs are open for both** (backend PR #4:
https://github.com/JohnJodinho/nexus-audit-crawler/pull/4; console PR #4
above; checked 20 Dec 2026 ~22:20 WAT). The console reporter
depends on the backend endpoint, so it cannot work until both merge
and deploy. Do not present Part B as live. What exists on `main` today
is §4's client-side behaviour (pill, retry, polling fallback) with no
durable record of disconnects (FM-16).

## 8. Environment variables (Vercel project env vars)

From `.env.example` and `src/config.ts`:

| Variable | Value in `.env.example` | If wrong / missing |
|---|---|---|
| `VITE_API_BASE_URL` | `https://nexus-query-api.onrender.com` | **Required — the module throws at import if missing.** Wrong → every API call fails; the console cannot load. Also required to run the test suite (see §1). |
| `VITE_API_TIMEOUT_MS` | `30000` | Defaults to 30000 if unset/invalid. Too low → slow API responses (p95 `/health` 2.17 s idle; cold Render wake ~1 min) abort client-side. |
| `VITE_API_DOCS_URL` | `https://nexus-query-api.onrender.com/docs` | Optional; defaults to `{VITE_API_BASE_URL}/docs`. Cosmetic link only. |
| `VITE_PUBLIC_SITE_URL` | `https://www.jouledynamics.me` | Optional; public-site link. |
| `VITE_SUPPORT_EMAIL` | `support@jouledynamics.me` | Optional; support link. |

## 9. Quick reference

- **Live URLs:** console `https://console.jouledynamics.me` ·
  API `https://nexus-query-api.onrender.com` ·
  API docs `https://nexus-query-api.onrender.com/docs`.
- **Repos:** console `JohnJodinho/nexus-audit-console` (`main` `74bcad1f`)
  · backend `JohnJodinho/nexus-audit-crawler` (`main` `baa49efd`).
  Docs: console `docs/console.md` (this file); backend
  `docs/nexus-architecture.md` + `docs/scaling.md`.
- **Token:** 3600 s, memory-only, no refresh; 401 signs out with
  "Session expired — please sign in again".
- **SSE:** reconnect doubling backoff to 30 s, max 5 attempts, 60 s
  inactivity timeout, re-fetch on reconnect, polling fallback 10 s
  detail / 15 s list while the stream is down.
- **Terminal crawl status:** `finished` (never `completed` for crawls).
- **Known open items:** N4 **fixed** backend-side (PR #3) — live
  verification still open; observability Part B implemented on
  branches (`phase-3-observability-backend` / `-console`), not merged;
  PRs #4 open in both repos; mid-run "Discovering…" wording unverified live.
- **Never:** paste a secret anywhere; push directly to `main`; merge
  your own PR.

## 10. Sources

- Console code at live `main` `74bcad1f`: `src/App.tsx`,
  `src/api/sse.ts`, `src/api/use-crawl-event-stream.ts`,
  `src/api/client.ts`, `src/config.ts`, `src/auth.tsx`,
  `src/lib/crawl-progress.ts`, `src/pages/CrawlDetailPage.tsx`,
  `src/pages/CrawlsPage.tsx`, `.env.example`, `package.json`.
- Backend guide (`docs/nexus-architecture.md`, `docs/scaling.md` in
  `JohnJodinho/nexus-audit-crawler`) for the API, the N4 fix, and
  scaling.
- `PHASE3_MEASUREMENT.md` — all performance figures (§0–§9, Appendix).
- `PHASE3_FAILURE_MODES.md` — FM-01–FM-20, FM-A1–FM-A7, Part B
  observability spec (not implemented).
- `PHASE2_SUMMARY.md` — merges/deploys, N3/N4 records, zibeh.ng
  browser-watch plan.
