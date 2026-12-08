# Tring Tring CRM

Internal CRM that runs the company's two SOPs:

- **SOP 1, leads to close.** A lead comes in (form, CSV import or `POST /api/leads`), gets the welcome email and an AI call within the calling window (10:00 to 19:00, Monday to Saturday), and moves through New, Attempting contact, Connected, Demo scheduled, Demo done, Qualified and Closed (or Nurture, Lost, Invalid). Each status sends its email template and queues follow-ups, reminders and tasks.
- **SOP 2, onboarding to delivery.** A closed lead becomes a client and goes through ten stages: onboarding email, requirements form, quotation, documents, scope and Jira, development, QA, vetting, delivery, delivered. Finance (invoices, payments) and support tickets hang off the client.

The rules live in `lib/sop.ts` (lists, roles, templates, the form, QA checks) and `lib/engine.ts` (status rules, emails, AI call, the job runner). SOP 2 helpers are in `lib/onboarding.ts`.

Stack: Next.js 16 App Router, React 19, Node's built-in `node:sqlite` (one file, `data/crm.db`, plus uploads in `data/uploads/<client id>/`), nodemailer.

## Setup

1. Node 26 (uses `node:sqlite` and runs TypeScript tests directly).
2. `npm install`
3. Create `.env.local` (see the table below). For a first run you need `ADMIN_EMAIL`, `ADMIN_PASSWORD` and `API_KEY`.
4. `npm run dev` (port 3210).
5. Sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`. The admin is created only when the `users` table is empty, so changing these later does nothing; change the password in the app (Users page). Add the other users there.

## Environment variables

| Variable | Purpose | Required | Default / when unset |
|---|---|---|---|
| `DATA_DIR` | Folder holding `crm.db` and `uploads/` | No | `./data` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | First admin, seeded only when there are no users | First run | No admin is created; nobody can sign in |
| `ADMIN_NAME` | Name of that admin | No | `Admin` |
| `API_KEY` | Bearer token for `/api/leads`, `/api/calls/outcome`, `/api/cron` | Yes, for any integration | Every one of those endpoints answers 401 |
| `APP_URL` | Public URL, used in links (CRM record in Jira tickets, call callback URL, onboarding links) | Yes in production | `http://localhost:3210` |
| `ONBOARDING_BASE_URL` | Base of the client form links in emails, e.g. `https://onboarding.example.com` | No | `APP_URL + /onboarding` |
| `SMTP_URL` | nodemailer SMTP URL, e.g. `smtps://user:pass@smtp.example.com` | For real email | Emails are only recorded in the outbox with status "logged", never sent |
| `MAIL_FROM` | Sender address | With `SMTP_URL` | None; set it whenever `SMTP_URL` is set |
| `TRINGTRING_CALL_URL` | Calling API endpoint the AI call is POSTed to | For AI calls | No call is placed; the lead gets a "Call this lead personally" task |
| `TRINGTRING_API_KEY` | Bearer token for that API | With the URL | Empty bearer |
| `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`, `JIRA_PROJECT_KEY` | Create the Jira issue at the scope stage | All four, for Jira | If any is missing, no issue is created and the ticket text is shown to copy by hand |
| `JIRA_ISSUE_TYPE` | Issue type | No | `Task` |
| `TZ_OFFSET_MINUTES` | One time zone for calling hours and displayed times | No | `330` (IST) |
| `JOB_INTERVAL_MINUTES` | How often the server runs due automation in-process | No | `5`; `0` turns the in-process runner off (use cron instead) |
| `NODE_ENV` | Set to `production` by `next build`/`next start` | No | In production: Secure cookies, HSTS, no `unsafe-eval` in the CSP |

The dashboard says which of email, the calling API and Jira are not configured.

## Roles

Three user types:

| Role | Can |
|---|---|
| admin | Everything, including users, settings and the audit log. |
| team | All day-to-day work: leads and imports, statuses and demos, templates, onboarding, quotations (including approval), QA, vetting, delivery, invoices and payments, support tickets. Not users or settings. |
| dev | Sees only the projects assigned to them, with everything the client provided; sets the build status. No sales data or prices. |

Permissions are enforced in the server actions (`app/actions.ts`) and in each page, not only hidden in the UI. The groups in `lib/sop.ts` (`SALES_ROLES`, `FINANCE_ROLES`, `SUPPORT_ROLES` and so on) name who may do what, so a narrower role can be split out of `team` later by changing those lists.

Rules that are about the person, not the role, still hold: the developer assigned to a build cannot run its QA or vet it, and delivery requires the developer to mark the agent Live first.

Earlier versions had nine types. On start-up, users with the old office roles (bd, approver, delivery, growth, finance, support) become `team`. The **partner** portal is parked: its code is still in the app (`app/(app)/partner`), but `partner` is not an active role, so partner accounts cannot sign in and cannot be created. Add `partner` back to `ROLES` in `lib/sop.ts` to bring it back.

## Client links, documents and delivery

- Each client's private link never expires: after delivery they raise support issues on it. **Regenerate link** on the client page replaces it at once (the old one stops working) and is recorded in the audit log.
- The signed NDA and contract are uploaded on the client page (same file rules as the client's form). Uploading marks the document signed; both appear in the delivery pack. Developers cannot download them.
- **Deliver** sends the client the D1 delivery email (editable on Email templates) with the live details and their link; it is only recorded while email sending is not configured.
- On a No response lead the team logs up to three personal call attempts (SOP 1 step 5); after the third the lead page asks for Lost (unreachable) or Nurture.

## Production

```sh
npm ci
npm run build
npm start            # next start on port 3210; or: npx next start -p <port>
```

- `next start` reads `.env.local` too; or set the variables in the service manager. Set `DATA_DIR` to a persistent disk outside the app folder.
- Run it behind exactly one reverse proxy (nginx, Caddy) that terminates TLS and adds `X-Forwarded-For`. The app trusts only the **last** entry (the one your proxy appended), so a client cannot pick its own network for the rate limits and the lockout. With nginx the default `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` works; `$remote_addr` is fine too. Rate limits (sign-in 20/min, public form 30/min, API 120/min) are per IP taken from that header. Without a proxy every visitor shares one bucket.
- Rate limits are in memory, per process. The sign-in lockout is stored in the database: 5 wrong passwords lock that email **from that network** for 15 minutes (a stranger elsewhere cannot lock the real user out), and 50 wrong passwords from one network lock that network for 15 minutes. Run a single instance: SQLite is one file on one disk anyway.
- Cookies are `Secure` when `NODE_ENV=production`, so the site must be served over HTTPS.
- Security headers (CSP, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy; HSTS in production) are set in `next.config.ts`.
- Server actions accept bodies up to 100 MB, for call recordings uploaded on the onboarding form. Let the proxy allow that too (nginx: `client_max_body_size 100m;`).

### Onboarding subdomain

`next.config.ts` rewrites `onboarding.<anything>/:token` to `/onboarding/:token`. To use it:

1. Add a DNS record for `onboarding.<your domain>` pointing at the same server, and route it through the proxy to the same app (with a TLS certificate for it).
2. Set `ONBOARDING_BASE_URL=https://onboarding.<your domain>` so emailed links use it.

### Scheduled jobs

Follow-ups, reminders, AI-call retries and call watchdogs are rows in the `jobs` table. The server runs the due ones every 5 minutes by itself (`instrumentation.ts`, `JOB_INTERVAL_MINUTES`), so one server needs no cron. Hosts that prefer cron can set `JOB_INTERVAL_MINUTES=0` and call `POST /api/cron` instead:

```cron
*/5 * * * * curl -fsS -X POST -H "Authorization: Bearer $API_KEY" https://crm.example.com/api/cron >/dev/null
```

Each job is claimed with a 10-minute lease, so a job whose process died runs again. A failing job is retried after 15 and then 30 minutes; after 3 failures it becomes a task for a person. An AI call whose outcome never arrives counts as "no answer" after 30 minutes (an engineering choice; the SOP sets no window) and follows the normal retry path.

### Health check

`GET /api/health` returns 200 with `{"ok":true,"jobs":{"due":0,"failing":0,"lastRun":"…"}}` when the database answers, 503 otherwise. Alert when `due` keeps growing or `lastRun` is older than a few intervals: the job runner has stopped.

## Backup and restore

```sh
npm run backup                 # into backups/<UTC timestamp>/
npm run backup -- /path/to/dir # or a folder of your choice
```

`scripts/backup.mjs` honours `DATA_DIR`, copies `crm.db` with SQLite's online backup API and copies `uploads/` recursively. It is safe while the app runs, prints what it wrote and exits non-zero on failure. It refuses to overwrite an existing backup.

Do not just copy `crm.db` while the app runs: the database is in WAL mode, so recent writes live in `crm.db-wal` until a checkpoint. A plain copy of `crm.db` can miss them or catch a half-written page; copying the three files separately is not atomic either.

Restore:

1. Stop the app.
2. Either point `DATA_DIR` at the backup folder, or replace the contents of `DATA_DIR` with it. Delete any old `crm.db-wal` and `crm.db-shm` first: a stale WAL next to a different `crm.db` corrupts it.
3. Start the app and check `/api/health`. File downloads are rebuilt from `DATA_DIR/uploads/<client id>/`, so a restored folder works at any path.

Check a backup with `sqlite3 <backup>/crm.db 'pragma integrity_check'`.

Schedule it (for example hourly, with `cd /srv/crm && DATA_DIR=... npm run backup` in cron), copy the folder off the server, prune old ones, and test a restore now and then.

## Demo data

```sh
npm run seed:demo -- --reset                     # a demo password is generated and printed once
DEMO_PASSWORD=... npm run seed:demo -- --reset   # or choose it
```

Replaces every record except the admin account and the email templates with about six weeks of believable activity: 45 leads in every status, 19 clients covering every onboarding stage and project status, quotations, invoices and tickets in every state. It first runs the backup script, refuses to run with `NODE_ENV=production`, and refuses to touch a database that has leads unless `--reset` is given. It replays the period with a simulated clock through the app's own functions (lead intake, call outcomes, status changes, the form, the job runner), so the data is something the app itself could have produced. Email stays "logged" and AI calls go to a local stub. Demo users: Shivi, Pratik Jain and Devansh (team) and Apeksha (dev), at `@tringtring.local`. Prices, tax rate, seller details and live phone numbers in it are sample values.

## Isolation self-check

`scripts/check-isolation.mjs` runs against a running server. It always checks that a request with no session (including the forged RSC header that once skipped the layout check) gets no record data. While the partner type is parked it then prints `SKIPPED partner checks` and exits 0; with partners enabled it proves a partner cannot see or change another partner's leads or internal data. Run it against local or staging only: with partners enabled it creates test accounts and a lead (named `ISO-CHECK ...`). If a production build is newer than the running dev server, pass `MANIFEST=.next/dev/server/server-reference-manifest.json`.

```sh
BASE=http://localhost:3210 ADMIN_EMAIL=... ADMIN_PASSWORD=... node scripts/check-isolation.mjs
```

## Tests

```sh
npm test            # node --test lib/: unit tests plus integration tests on a temporary database
                    # (status rules, call outcomes and the watchdog, personal attempts, the job runner, the role guard on every action)
npx tsc --noEmit
```

## Before going live, you must provide

- `SMTP_URL` and `MAIL_FROM`.
- The calling API: `TRINGTRING_CALL_URL` and `TRINGTRING_API_KEY`.
- Jira credentials: `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`, `JIRA_PROJECT_KEY`.
- Seller details for invoices (legal name, address, tax number, bank details) in admin Settings on the Users page.
- The advance-payment rule (Settings: development starts only after the first payment; off by default).
- Support terms.
- `APP_URL` and `ONBOARDING_BASE_URL`, with DNS and TLS for both hosts.
- A strong `API_KEY` and a strong admin password.
- Backups scheduled and copied off the server.
