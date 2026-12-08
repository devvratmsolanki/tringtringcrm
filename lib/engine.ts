// SOP 1 automation: status rules, emails, follow-ups, AI call and retries.
import { randomBytes } from 'node:crypto';
import { all, get, run, now } from './db';
import { sendMail, type MailResult } from './mail';
import { nextCallTime, retryTime } from './calltime';
import { fmtTime, days, localToIso, validLocal } from './time';
import { INDUSTRIES, LOST_REASONS, PERSONAL_ATTEMPTS, PIPELINE, STATUSES, STATUS_TEMPLATE, missingAnswers } from './sop';

export type Row = Record<string, any>;
type Uid = number | null;

export const appUrl = () => (process.env.APP_URL || 'http://localhost:3210').replace(/\/$/, '');
export const formLink = (token: string) => `${(process.env.ONBOARDING_BASE_URL || appUrl() + '/onboarding').replace(/\/$/, '')}/${token}`;

export const log = (leadId: number, type: string, body: string, userId: Uid = null) =>
  run('insert into activities(lead_id,user_id,type,body,created_at) values(?,?,?,?,?)', leadId, userId, type, body, now());
/** Who changed what outside a lead's history: templates, users, settings. */
export const audit = (userId: Uid, action: string, detail: string) => run('insert into audit(user_id,action,detail,created_at) values(?,?,?,?)', userId, action, detail, now());
export const addTask = (leadId: number, title: string, due?: Date, role: string | null = null, userId: number | null = null) =>
  run('insert into tasks(lead_id,title,due_at,created_at,role,user_id) values(?,?,?,?,?,?)', leadId, title, due?.toISOString() ?? null, now(), role, userId);
/** The delivery lead set in Settings (Devansh in the SOP): new clients are theirs, and so are the SOP 2 tasks. Null until an admin picks one. */
export const defaultDeliveryLead = () => Number(get<{ value: string }>("select s.value from settings s join users u on u.id=s.value where s.key='delivery_lead_id' and u.role in ('admin','team')")?.value) || null;
/** A task for the client's delivery lead (anyone on the team when no lead is set). */
export const ownerTask = (leadId: number, title: string, due?: Date) =>
  addTask(leadId, title, due, null, get<{ owner_id: number | null }>('select owner_id from clients where lead_id=?', leadId)?.owner_id ?? null);
export const addJob = (kind: string, leadId: number, due: Date, payload: Row = {}) =>
  run('insert into jobs(kind,lead_id,payload,due_at) values(?,?,?,?)', kind, leadId, JSON.stringify(payload), due.toISOString());
export const cancelJobs = (leadId: number) => run('update jobs set done_at=? where lead_id=? and done_at is null', now(), leadId);
const lead = (id: number) => get<Row>('select * from leads where id=?', id);

export async function sendTemplate(l: Row, code: string, o: { prefix?: string; vars?: Row; append?: string; quiet?: boolean } = {}): Promise<MailResult | undefined> {
  const t = get<Row>('select * from email_templates where code=?', code);
  if (!t) return;
  if (l.do_not_contact) return void log(l.id, 'email', `${code} not sent: lead is marked Do not contact`);
  if (!l.email) return void log(l.id, 'email', `${code} not sent: lead has no email address`);
  const owner = l.owner_id ? get<Row>('select name from users where id=?', l.owner_id) : null;
  const vars: Row = {
    first_name: l.name.split(' ')[0], name: l.name, company: l.company || 'your business', phone: l.phone,
    demo_time: fmtTime(l.demo_at), owner_name: owner?.name || 'The Tring Tring team', form_link: '', ...o.vars,
  };
  const fill = (s: string) => s.replace(/\{(\w+)\}/g, (_, k) => (Object.hasOwn(vars, k) ? vars[k] ?? '' : ''));
  const subject = (o.prefix ?? '') + fill(t.subject), body = fill(t.body) + (o.append ?? '');
  const r = await sendMail(l.email, subject, body, l.cc); // l.cc: extra receivers the team added for this lead
  run('insert into emails(lead_id,code,to_addr,subject,body,status,error,created_at) values(?,?,?,?,?,?,?,?)', l.id, code, l.email + (l.cc ? `, cc ${l.cc}` : ''), subject, body, r.status, r.error ?? null, now());
  log(l.id, 'email', `${code} ${t.name}: ${r.status === 'sent' ? 'sent' : r.status === 'logged' ? 'recorded only, email sending is not configured' : 'failed, ' + r.error}`);
  if (r.status === 'failed' && !o.quiet) addTask(l.id, `Email ${code} failed (${r.error}). Check the address and the mail settings, then send it by hand.`);
  return r;
}

function scheduleFollowups(l: Row, code: string) {
  const t = get<Row>('select followups from email_templates where code=?', code);
  for (const d of (t?.followups ?? '').split(',').map(Number).filter(Boolean)) addJob('followup', l.id, days(d), { code });
}

/** Creates the onboarding record for a Closed lead and returns its form token. */
function createClient(l: Row) {
  const slug = (l.company as string).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'client';
  const token = `${slug}-${randomBytes(12).toString('base64url')}`;
  run('insert into clients(lead_id,token,created_at,owner_id) values(?,?,?,?)', l.id, token, now(), defaultDeliveryLead());
  return token;
}

/** The single place a lead's status changes. Returns an error message, or null on success. */
export async function setStatus(leadId: number, status: string, userId: Uid, x: { lost_reason?: string; nurture_date?: string; demo_at?: string; note?: string } = {}): Promise<string | null> {
  const old = lead(leadId);
  if (!old) return 'Lead not found.';
  if (!(STATUSES as readonly string[]).includes(status)) return 'Unknown status.';
  if (old.status === 'Closed') return 'A Closed lead is tracked in onboarding. Its status cannot change.';
  if (status === old.status && status !== 'Demo scheduled') return null;
  if (status === 'Lost' && !LOST_REASONS.includes(x.lost_reason ?? '')) return 'Pick a loss reason.';
  if (status === 'Nurture' && !x.nurture_date) return 'Set a follow-up date for Nurture.';
  if (status === 'Demo scheduled' && !x.demo_at) return 'Set the demo date and time.';
  if ((status === 'Nurture' && !validLocal(x.nurture_date!)) || (status === 'Demo scheduled' && !validLocal(x.demo_at!))) return 'That date does not look right.';
  if (status === 'Closed' && !(old.name && old.email && old.company)) return 'Closed needs a contact name, an email and a company name. Add them first.';
  const from = PIPELINE.indexOf(old.status), to = PIPELINE.indexOf(status);
  if (from > -1 && to > -1 && to < from && !x.note?.trim()) return 'Moving a lead backwards needs a note.';

  run('update leads set status=?, lost_reason=?, nurture_date=?, demo_at=coalesce(?,demo_at), updated_at=? where id=?',
    status, status === 'Lost' ? x.lost_reason! : null, status === 'Nurture' ? localToIso(x.nurture_date!) : null,
    status === 'Demo scheduled' ? localToIso(x.demo_at!) : null, now(), leadId);
  log(leadId, 'status', `${old.status} → ${status}${x.lost_reason && status === 'Lost' ? ` (${x.lost_reason})` : ''}${x.note?.trim() ? `. ${x.note.trim()}` : ''}`, userId);
  cancelJobs(leadId);
  const l = lead(leadId)!;

  const vars: Row = {};
  if (status === 'Closed') vars.form_link = formLink(createClient(l));
  const code = STATUS_TEMPLATE[status];
  if (code) {
    const r = await sendTemplate(l, code, { vars });
    scheduleFollowups(l, code);
    // Stage 1 is done only when the onboarding email has really gone out.
    if (status === 'Closed' && r?.status === 'sent') run('update clients set stage=2 where lead_id=?', leadId);
  }

  if (status === 'New') addJob('ai_call', leadId, nextCallTime(new Date()));
  if (status === 'Connected') addTask(leadId, 'Book the demo');
  if (status === 'No response') run('update leads set manual_attempts=0 where id=?', leadId); // a fresh round of personal calls each time
  if (status === 'No response' && !l.do_not_contact) addTask(leadId, 'Call personally (up to 3 attempts over 5 working days)', days(1));
  if (status === 'Qualified') addTask(leadId, 'Run the requirements call with Devansh');
  if (status === 'Nurture') addJob('nurture', leadId, new Date(l.nurture_date));
  if (status === 'Demo scheduled') {
    addTask(leadId, 'Build the demo agent on the slug and pass one test call', days(-1, new Date(l.demo_at)));
    for (const h of [24, 1]) { const at = new Date(Date.parse(l.demo_at) - h * 3600000); if (at > new Date()) addJob('demo_reminder', leadId, at); }
  }
  if (status === 'Closed') {
    ownerTask(leadId, 'New client in onboarding: confirm the onboarding email went out');
    for (const d of [2, 4]) addJob('form_reminder', leadId, days(d));
    addJob('form_call', leadId, days(6));
  }
  return null;
}

// ponytail: 30 minutes is an engineering choice (the SOP sets no window); a call plus the API's callback fits well inside it.
const WATCHDOG_MS = 30 * 60000;

/** Step 2: place the AI call through the Tring Tring calling API. */
export async function placeCall(leadId: number) {
  const l = lead(leadId);
  if (!l || l.do_not_contact || !['New', 'Attempting contact'].includes(l.status)) return;
  const url = process.env.TRINGTRING_CALL_URL;
  const manual = (why: string) => { log(leadId, 'call', `AI call not placed: ${why}`); addTask(leadId, 'Call this lead personally (AI call could not be placed)'); };
  const opens = nextCallTime(new Date());
  if (opens > new Date()) return void addJob('ai_call', leadId, opens); // outside calling hours (late runner): wait for the window
  if (!url) return manual('the calling API is not configured (TRINGTRING_CALL_URL)');
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.TRINGTRING_API_KEY ?? ''}` },
      body: JSON.stringify({ lead_id: l.id, name: l.name, phone: l.phone, company: l.company, interest: l.interest, callback_url: `${appUrl()}/api/calls/outcome` }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return manual(`the calling API answered ${res.status}`);
  } catch (e) {
    return manual(e instanceof Error ? e.message : String(e));
  }
  run("update leads set ai_attempts=ai_attempts+1, status='Attempting contact', updated_at=? where id=?", now(), leadId);
  log(leadId, 'call', `AI call attempt ${l.ai_attempts + 1} placed`);
  // Watchdog: an outcome that never arrives counts as no answer, so the lead cannot sit in Attempting contact forever.
  addJob('call_watchdog', leadId, new Date(Date.now() + WATCHDOG_MS), { attempt: l.ai_attempts + 1 });
}

/** The calling API reports how a call ended. Maps each outcome to the SOP's next step. */
export async function callOutcome(leadId: number, outcome: string, d: { summary?: string; recording_url?: string; transcript?: string; callback_at?: string; reason?: string }) {
  const l = lead(leadId);
  if (!l) return 'Lead not found.';
  run('update leads set outcome_for=max(outcome_for, ai_attempts) where id=?', leadId); // this attempt has its outcome; the watchdog stands down
  log(leadId, 'call', [`AI call outcome: ${outcome}`, d.summary, d.recording_url && `Recording: ${d.recording_url}`, d.transcript && `Transcript:\n${d.transcript}`].filter(Boolean).join('\n'));
  if (!['New', 'Attempting contact'].includes(l.status)) return null; // a person has already taken over
  switch (outcome) {
    case 'interested': return setStatus(leadId, 'Connected', null);
    case 'not_interested': return setStatus(leadId, 'Lost', null, { lost_reason: LOST_REASONS.includes(d.reason ?? '') ? d.reason : 'no need' });
    case 'wrong_number': return setStatus(leadId, 'Invalid', null);
    case 'do_not_contact':
      run('update leads set do_not_contact=1 where id=?', leadId);
      return setStatus(leadId, 'Lost', null, { lost_reason: 'other', note: 'Asked not to be contacted' });
    case 'callback': {
      const at = d.callback_at && !isNaN(Date.parse(d.callback_at)) ? new Date(d.callback_at) : retryTime(1, new Date());
      // A requested callback does not use up a retry; the callback call reuses this attempt number, so the watchdog must watch it again.
      run('update leads set ai_attempts=max(ai_attempts-1,0), outcome_for=max(ai_attempts-1,0) where id=?', leadId);
      if (!pendingCall(leadId)) addJob('ai_call', leadId, at);
      return null;
    }
    case 'no_answer':
      if (l.ai_attempts >= 3) return setStatus(leadId, 'No response', null);
      if (!pendingCall(leadId)) addJob('ai_call', leadId, retryTime(l.ai_attempts, new Date()));
      return null;
    default: return 'Unknown outcome.';
  }
}

// A retried webhook must not queue a second call to the same person.
const pendingCall = (leadId: number) => get("select 1 from jobs where lead_id=? and kind='ai_call' and done_at is null", leadId);

const LEASE_MS = 10 * 60000, MAX_TRIES = 3;

/**
 * Runs every job that is due.
 * Each job is claimed with a lease instead of being marked done first: if the process dies mid-job the lease runs out and
 * the job runs again (at-least-once; a crash between the side effect and "done" can repeat that one step). Two runners
 * never hold the same job at once. A job that throws is retried after 15 and 30 minutes, then becomes a task for a person.
 * Triggered every few minutes by instrumentation.ts (in-process) and by POST /api/cron. ponytail: jobs run one after another; a hung mail server slows the batch (each send times out at about 10 s).
 */
export async function runDueJobs() {
  const t = now();
  const due = all<Row>('select * from jobs where done_at is null and due_at<=? and (locked_until is null or locked_until<?) order by due_at limit 50', t, t);
  let ran = 0;
  for (const j of due) {
    if (!run('update jobs set locked_until=?, attempts=attempts+1 where id=? and done_at is null and (locked_until is null or locked_until<?)', new Date(Date.now() + LEASE_MS).toISOString(), j.id, now()).changes) continue; // another runner has it
    ran++;
    try {
      await runJob(j);
      run('update jobs set done_at=?, error=null where id=?', now(), j.id);
    } catch (e) {
      const msg = (e instanceof Error ? e.message : String(e)).slice(0, 500), last = j.attempts + 1 >= MAX_TRIES;
      run('update jobs set error=?, locked_until=?, done_at=? where id=?', msg, last ? null : new Date(Date.now() + (j.attempts + 1) * 15 * 60000).toISOString(), last ? now() : null, j.id);
      log(j.lead_id, 'system', `Automation step ${j.kind} failed (try ${j.attempts + 1} of ${MAX_TRIES}): ${msg}`);
      if (last) addTask(j.lead_id, `Automation failed after ${MAX_TRIES} tries: ${j.kind} (${msg}). Do this step by hand.`);
    }
  }
  run("insert into settings(key,value) values('jobs_last_run',?) on conflict(key) do update set value=excluded.value", now()); // shown by /api/health
  return ran;
}

async function runJob(j: Row) {
  const l = lead(j.lead_id);
  if (!l) return;
  const p = JSON.parse(j.payload);
  // Emails sent by jobs throw on failure so the runner retries them; the person-facing task comes only after the last try.
  const mail = async (code: string, o: Parameters<typeof sendTemplate>[2] = {}) => { const r = await sendTemplate(l, code, { ...o, quiet: true }); if (r?.status === 'failed') throw new Error(`email ${code}: ${r.error}`); };
  if (j.kind === 'ai_call') await placeCall(l.id);
  if (j.kind === 'call_watchdog' && l.status === 'Attempting contact' && l.ai_attempts === p.attempt && l.outcome_for < p.attempt)
    await callOutcome(l.id, 'no_answer', { summary: 'No outcome arrived from the calling API within 30 minutes; treated as no answer.' });
  if (j.kind === 'followup') { const c = get<Row>('select token from clients where lead_id=?', l.id); await mail(p.code, { prefix: 'Following up: ', vars: c ? { form_link: formLink(c.token) } : {} }); }
  if (j.kind === 'email') await mail(p.code);
  if (j.kind === 'demo_reminder') await mail('L4', { prefix: 'Reminder: ' });
  if (j.kind === 'nurture') { await mail('L9'); scheduleFollowups(l, 'L9'); addTask(l.id, 'Nurture date reached: follow up'); }
  // Check-in calls are team work (they show on the Support screen).
  if (j.kind === 'checkin') addTask(l.id, p.title, undefined, 'team');
  if (j.kind === 'form_reminder' || j.kind === 'form_call') {
    const c = get<Row>('select * from clients where lead_id=?', l.id);
    if (!c || c.form_submitted_at) return;
    if (j.kind === 'form_call') return void ownerTask(l.id, 'Call the client: onboarding form still not submitted');
    const missing = missingAnswers(JSON.parse(c.form)).map((q) => `- ${q.label}`).join('\n');
    await mail('L8', { prefix: 'Reminder: ', vars: { form_link: formLink(c.token) }, append: Object.keys(JSON.parse(c.form)).length ? `\n\nStill missing:\n${missing}` : '' });
  }
}

/**
 * SOP 1 step 5: a personal call on a No response lead. Up to PERSONAL_ATTEMPTS; then the next step is Lost ("unreachable") or Nurture.
 * Returns an error message, or null.
 */
export async function personalAttempt(leadId: number, outcome: string, note: string, userId: Uid) {
  const l = lead(leadId);
  if (!l) return 'Lead not found.';
  if (l.status !== 'No response') return 'Personal call attempts are logged on No response leads.';
  if (l.do_not_contact) return 'This lead is marked Do not contact.';
  if (l.manual_attempts >= PERSONAL_ATTEMPTS) return `All ${PERSONAL_ATTEMPTS} personal attempts are logged. Set Lost (unreachable) or Nurture with a date.`;
  const n = l.manual_attempts + 1;
  run('update leads set manual_attempts=?, updated_at=? where id=?', n, now(), leadId);
  run("update tasks set done_at=? where lead_id=? and done_at is null and title like 'Call personally%'", now(), leadId);
  log(leadId, 'call', `Personal call attempt ${n} of ${PERSONAL_ATTEMPTS}: ${outcome}${note ? `. ${note}` : ''}`, userId);
  if (outcome === 'reached') return setStatus(leadId, 'Connected', userId, { note: 'Reached on a personal call' });
  if (outcome === 'wrong number') return setStatus(leadId, 'Invalid', userId);
  if (n >= PERSONAL_ATTEMPTS) addTask(leadId, `No contact after ${PERSONAL_ATTEMPTS} personal attempts: set Lost (unreachable) or Nurture with a date`);
  else addTask(leadId, `Call personally (attempt ${n + 1} of ${PERSONAL_ATTEMPTS})`, days(2));
  return null;
}

const normPhone = (p: string) => p.replace(/[^\d+]/g, '');

/** Step 1: lead intake with duplicate and validity checks. Used by the Add lead form and POST /api/leads. */
export async function createLead(d: Row, userId: Uid = null, partnerId: number | null = null, deferEmail = false): Promise<{ id?: number; error?: string; duplicate?: boolean }> {
  // API input is untrusted JSON: accept only strings/numbers, and cap lengths so one lead cannot bloat every page.
  const str = (v: unknown, max = 500) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
  const name = str(d.name, 200), phone = normPhone(str(d.phone, 40)), email = str(d.email, 254).toLowerCase();
  if (!name || !phone) return { error: 'Name and phone are required.' };
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: 'That email address does not look right.' };
  const s = (k: string) => str(d[k], k === 'notes' ? 5000 : 500) || null;
  const industry = s('industry') && (INDUSTRIES.find((i) => i.toLowerCase() === s('industry')!.toLowerCase()) ?? false);
  if (industry === false) return { error: `Unknown industry. Use one of: ${INDUSTRIES.join(', ')}.` };
  // Phones match on digits only, so "+9190..." and "9190..." are the same lead. ponytail: a full scan; add a digits column + index past ~100k leads.
  const dup = get<Row>("select id from leads where replace(phone,'+','')=? or (email is not null and email<>'' and email=?)", phone.replace(/\D/g, ''), email);
  if (dup) {
    run('update leads set email=coalesce(nullif(email,\'\'),?), company=coalesce(company,?), source=coalesce(source,?), industry=coalesce(industry,?), updated_at=? where id=?', email || null, s('company'), s('source'), industry || null, now(), dup.id);
    log(dup.id, 'system', `Duplicate lead received${s('source') ? ` from ${s('source')}` : ''}. Existing record updated.`, userId);
    return { id: dup.id, duplicate: true };
  }
  const owner = get<Row>("select id from users where role in ('team','admin') order by role='team' desc, id limit 1");
  const valid = phone.replace(/\D/g, '').length >= 8;
  const r = run('insert into leads(name,phone,email,company,source,industry,interest,segment,use_cases,website,notes,status,owner_id,created_at,updated_at,partner_id) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    name, phone, email || null, s('company'), s('source'), industry || null, s('interest'), s('segment'), s('use_cases'), s('website'), s('notes'), valid ? 'New' : 'Invalid', owner?.id ?? null, now(), now(), partnerId);
  const id = Number(r.lastInsertRowid);
  log(id, 'system', `Lead created${s('source') ? ` from ${s('source')}` : ''}`, userId);
  if (!valid) { log(id, 'status', 'Marked Invalid: phone number is too short'); return { id }; }
  if (!email) log(id, 'system', 'No email address. The lead can be called but cannot reach Closed until one is added.');
  const l = lead(id)!;
  // Bulk and machine intake (CSV, API, partners) queue the welcome email for the job runner, so a slow mail server cannot stall the request.
  if (deferEmail) addJob('email', id, new Date(), { code: 'L1' });
  else await sendTemplate(l, 'L1');
  addJob('ai_call', id, nextCallTime(new Date()));
  return { id };
}
