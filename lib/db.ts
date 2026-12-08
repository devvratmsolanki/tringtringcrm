import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { randomBytes, scryptSync } from 'node:crypto';
import { FORMER_TEAM_ROLES, ROLES, TEMPLATES } from './sop';
import { DOC_DEFAULTS } from './doctemplates';

// ponytail: one SQLite file on one server. Plenty for an internal team; move to Postgres if this ever runs on more than one machine.
export const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data');

const SCHEMA = `
create table if not exists users(id integer primary key, email text unique not null, name text not null, role text not null, password_hash text not null, created_at text not null);
create table if not exists sessions(token text primary key, user_id integer not null, expires_at text not null);
create table if not exists leads(id integer primary key, name text not null, phone text not null, email text, company text, source text, interest text, segment text, use_cases text, website text, notes text, status text not null default 'New', lost_reason text, nurture_date text, demo_at text, demo_slug text, quality text, quality_reason text, do_not_contact integer not null default 0, ai_attempts integer not null default 0, requirements text, owner_id integer, created_at text not null, updated_at text not null);
create index if not exists leads_phone on leads(phone);
create index if not exists leads_status on leads(status);
create table if not exists activities(id integer primary key, lead_id integer not null, user_id integer, type text not null, body text not null, created_at text not null);
create index if not exists activities_lead on activities(lead_id);
create table if not exists tasks(id integer primary key, lead_id integer not null, title text not null, due_at text, done_at text, created_at text not null);
create table if not exists jobs(id integer primary key, kind text not null, lead_id integer not null, payload text not null default '{}', due_at text not null, done_at text);
create table if not exists doc_templates(code text primary key, title text not null, body text not null, prev_body text, updated_at text);
create table if not exists email_templates(code text primary key, name text not null, subject text not null, body text not null, followups text not null default '', prev_subject text, prev_body text, updated_at text);
create table if not exists emails(id integer primary key, lead_id integer, code text, to_addr text not null, subject text not null, body text not null, status text not null, error text, created_at text not null);
create table if not exists clients(id integer primary key, lead_id integer unique not null, token text unique not null, stage integer not null default 1, form text not null default '{}', form_submitted_at text, nda_signed_at text, contract_signed_at text, scope text not null default '{}', due_date text, assignee_id integer, jira_key text, jira_url text, ticket text, qa text not null default '[]', qa_rounds integer not null default 0, vetted_by text, vetted_at text, delivered_at text, created_at text not null);
create table if not exists quotations(id integer primary key, client_id integer not null, version integer not null, items text not null default '[]', tax_pct real not null default 0, valid_until text, payment_terms text, timeline text, status text not null default 'draft', approved_by text, approved_at text, sent_at text, created_at text not null);
create table if not exists uploads(id integer primary key, client_id integer not null, question text not null, filename text not null, path text not null, created_at text not null);
create table if not exists audit(id integer primary key, user_id integer, action text not null, detail text not null, created_at text not null);
create table if not exists settings(key text primary key, value text not null);
create table if not exists login_fails(key text primary key, n integer not null, until text, updated_at text not null);
create table if not exists invoices(id integer primary key, client_id integer not null, number text, items text not null, tax_pct real not null default 0, due_date text, status text not null default 'Draft', sent_at text, created_by integer, created_at text not null);
create table if not exists payments(id integer primary key, invoice_id integer not null, paid_on text not null, amount real not null, method text not null, reference text, created_by integer, created_at text not null);
create table if not exists tickets(id integer primary key, client_id integer not null, title text not null, description text not null, priority text not null default 'Normal', status text not null default 'Open', kind text not null default 'in scope', assignee_id integer, raised_by text not null, created_at text not null, updated_at text not null);
`;

// Columns added after the first release. `create table if not exists` never alters an existing table, so each is added once here.
const COLUMNS: [table: string, column: string, type: string][] = [
  ['leads', 'industry', 'text'],
  ['leads', 'cc', 'text'], // extra email receivers for this lead, added beside a Send button
  ['invoices', 'bill_address', 'text'], ['invoices', 'bill_tax_id', 'text'], ['invoices', 'place_of_supply', 'text'], // what a tax invoice must say about the buyer
  ['clients', 'owner_id', 'integer'], // delivery lead: runs SOP 2 for this client, scope analysis included
  ['tasks', 'user_id', 'integer'],
  ['tasks', 'step', 'text'], // set on the one task that says whose move a build is; closed automatically when the build moves on // a task for one named person; null means anyone with the role
  ['jobs', 'locked_until', 'text'], // lease: a claimed job whose process died is picked up again after this
  ['jobs', 'attempts', 'integer not null default 0'],
  ['jobs', 'error', 'text'],
  ['clients', 'project_status', 'text'],
  ['clients', 'blocked_reason', 'text'],
  ['clients', 'live_details', 'text'],
  ['clients', 'built_by', 'integer'],
  ['leads', 'outcome_for', 'integer not null default 0'], // AI attempt number the last call outcome belonged to (watchdog)
  ['leads', 'manual_attempts', 'integer not null default 0'], // personal call attempts on a No response lead // who handed the build to QA: they may not QA, vet or deliver it, even after a reassign
  ['leads', 'partner_id', 'integer'], // the partner who submitted it, if any
  ['leads', 'commission_paid_at', 'text'],
  ['users', 'commission_rate', 'real'], // partner commission %, null = none set
  ['tasks', 'role', 'text'], // the role a task is routed to (null = whoever owns the lead)
];
const INDEXES = `
create index if not exists jobs_due on jobs(due_at) where done_at is null;
create index if not exists jobs_lead on jobs(lead_id);
create index if not exists tasks_lead on tasks(lead_id);
create index if not exists emails_lead on emails(lead_id);
create index if not exists quotations_client on quotations(client_id, version);
create index if not exists uploads_client on uploads(client_id);
create index if not exists leads_email on leads(email);
create index if not exists leads_partner on leads(partner_id);
create index if not exists invoices_client on invoices(client_id);
create index if not exists payments_invoice on payments(invoice_id);
create index if not exists tickets_client on tickets(client_id);
update invoices set number=null where status='Draft' and number is not null; -- numbers are given at send time; older drafts were numbered at creation
`;

export const now = () => new Date().toISOString();

export function hashPassword(pw: string) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + scryptSync(pw, salt, 64).toString('hex');
}

function open() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const d = new DatabaseSync(path.join(DATA_DIR, 'crm.db'), { timeout: 5000 });
  d.exec('pragma journal_mode=WAL;');
  d.exec(SCHEMA);
  for (const [t, c, type] of COLUMNS)
    if (!(d.prepare(`pragma table_info(${t})`).all() as { name: string }[]).some((x) => x.name === c)) d.exec(`alter table ${t} add column ${c} ${type}`);
  d.exec(INDEXES);
  // Invoice numbers are legal identifiers: unique at the database level. A database that already holds duplicates (old test data) keeps working and says so.
  try { d.exec('create unique index if not exists invoices_number on invoices(number) where number is not null'); }
  catch { console.warn('crm: duplicate invoice numbers exist; the unique index was not created. Fix them, then restart.'); }
  // Every build between scope and delivery has exactly one open "whose move is it" task (tasks.step). Builds that were
  // already under way when that was introduced get theirs here; app/actions.ts stepTask keeps it current from then on.
  d.prepare(`insert into tasks(lead_id,title,due_at,created_at,user_id,step)
    select c.lead_id,
      case c.stage when 5 then 'Run the scope analysis and raise the Jira ticket' when 6 then 'Build the agent to the ticket, test it with real calls, then hand it to QA'
        when 7 then 'Run QA: every check with real calls' when 8 then 'Vet the build: call the agent the way the client''s customer would, then approve or send it back'
        else case when c.project_status='Live' then 'The agent is live: send the delivery pack and mark it delivered' else 'Vetting approved: deploy to production and set the project Live' end end,
      null, ?,
      case when c.stage=6 or (c.stage=9 and coalesce(c.project_status,'')<>'Live') then c.assignee_id when c.stage=8 then null
        when c.owner_id is not c.assignee_id and c.owner_id is not c.built_by then c.owner_id end,
      case c.stage when 5 then 'scope' when 6 then 'build' when 7 then 'qa' when 8 then 'vet' else case when c.project_status='Live' then 'deliver' else 'deploy' end end
    from clients c where c.stage between 5 and 9 and not exists (select 1 from tasks t where t.lead_id=c.lead_id and t.step is not null and t.done_at is null)`).run(new Date().toISOString());
  // Nine user types became three: the six office roles are now "team". Partner rows are left as they are (they cannot sign in).
  const old = FORMER_TEAM_ROLES.map(() => '?').join(',');
  d.prepare(`update users set role='team' where role in (${old})`).run(...FORMER_TEAM_ROLES);
  d.prepare(`update tasks set role='team' where role in (${old})`).run(...FORMER_TEAM_ROLES); // tasks routed to an old role
  // Sessions of parked or unknown roles are dropped, so re-enabling a role later does not revive old logins.
  d.prepare(`delete from sessions where user_id in (select id from users where role not in (${ROLES.map(() => '?').join(',')}))`).run(...ROLES);
  const t = d.prepare('insert or ignore into email_templates(code,name,subject,body,followups,updated_at) values(?,?,?,?,?,?)');
  for (const row of TEMPLATES) t.run(...row, now());
  // Document templates: the first draft of each is copied in once, then edited on the Templates page.
  const dt = d.prepare('insert or ignore into doc_templates(code,title,body,updated_at) values(?,?,?,?)');
  for (const x of DOC_DEFAULTS) dt.run(x.code, x.title, x.body, now());
  const { n } = d.prepare('select count(*) n from users').get() as { n: number };
  if (!n && process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD)
    d.prepare('insert into users(email,name,role,password_hash,created_at) values(?,?,?,?,?)')
      .run(process.env.ADMIN_EMAIL.toLowerCase(), process.env.ADMIN_NAME || 'Admin', 'admin', hashPassword(process.env.ADMIN_PASSWORD), now());
  return d;
}

// Opened on first query, not on import, so `next build` (which imports every route in parallel) never touches the file.
const g = globalThis as { __crmdb?: DatabaseSync };
const db = () => (g.__crmdb ??= open());

type P = string | number | null;
export const all = <T = any>(sql: string, ...p: P[]) => db().prepare(sql).all(...p) as T[];
export const get = <T = any>(sql: string, ...p: P[]) => db().prepare(sql).get(...p) as T | undefined;
// ---- Live refresh: every write tells the open pages that something changed (app/api/live streams it) ----
// ponytail: an in-process emitter, so it only reaches browsers connected to this server process. Put Redis pub/sub
// (or Postgres LISTEN/NOTIFY) behind `changed` if the app ever runs as more than one process.
const live = ((globalThis as { __crmlive?: EventEmitter }).__crmlive ??= new EventEmitter().setMaxListeners(0));
let pending: ReturnType<typeof setTimeout> | null = null;
/** At most one "changed" per 300 ms, however many rows an action writes. */
const changed = () => { pending ??= setTimeout(() => { pending = null; live.emit('change'); }, 300); };
/** Calls `fn` after each burst of writes. Returns the unsubscribe function. */
export const onChange = (fn: () => void) => { live.on('change', fn); return () => void live.off('change', fn); };
export const liveCount = () => live.listenerCount('change');

export const run = (sql: string, ...p: P[]) => { const r = db().prepare(sql).run(...p); if (r.changes) changed(); return r; };
