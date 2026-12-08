// Integration tests against a throwaway database: SOP 1 status rules, call outcomes and the watchdog, personal attempts,
// the job runner (lease, retry, escalation), and the role guard on every server action. No network beyond 127.0.0.1.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

// lib/*.ts import each other without extensions (Next resolves them); let Node try ".ts".
registerHooks({ resolve(spec, ctx, next) { try { return next(spec, ctx); } catch (e) { if (spec.startsWith('.') && !/\.[cm]?[jt]s$/.test(spec)) return next(spec + '.ts', ctx); throw e; } } });
// Pin the app's time zone so "now" is a weekday noon: the calling-hours rule must not make this test pass or fail by time of day.
const utc = new Date();
let OFF_MIN = 12 * 60 - (utc.getUTCHours() * 60 + utc.getUTCMinutes());
if (new Date(utc.getTime() + OFF_MIN * 60000).getUTCDay() === 0) OFF_MIN += 24 * 60; // Sunday: no calls
process.env.TZ_OFFSET_MINUTES = String(OFF_MIN);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-test-'));
process.env.DATA_DIR = dir;
for (const k of ['SMTP_URL', 'MAIL_FROM', 'TRINGTRING_CALL_URL', 'JIRA_BASE_URL', 'ADMIN_EMAIL', 'ADMIN_PASSWORD']) delete process.env[k];
const { all, get, run } = await import('./db.ts');
const E = await import('./engine.ts');
const sop = await import('./sop.ts');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const lead = async (over: Record<string, string> = {}) => (await E.createLead({ name: 'Test Lead', phone: `+91 00000 ${String(Math.random()).slice(2, 7)}`, email: `t${Math.random()}@example.com`, company: 'Test Co', ...over })).id!;
const L = (id: number) => get('select * from leads where id=?', id);
const future = (days: number) => new Date(Date.now() + days * 86400000 + OFF_MIN * 60000).toISOString().slice(0, 16);
const dueNow = (kind: string, id: number) => run("update jobs set due_at='2000-01-01T00:00:00.000Z' where kind=? and lead_id=? and done_at is null", kind, id);

test('setStatus enforces every SOP 1 rule', async () => {
  const id = await lead();
  assert.equal(L(id).status, 'New');
  assert.ok(get("select 1 from jobs where lead_id=? and kind='ai_call' and done_at is null", id), 'a new lead queues the AI call');
  assert.match((await E.setStatus(id, 'Bogus', null))!, /Unknown status/);
  assert.match((await E.setStatus(id, 'Lost', null))!, /loss reason/);
  assert.match((await E.setStatus(id, 'Lost', null, { lost_reason: 'made up' }))!, /loss reason/);
  assert.match((await E.setStatus(id, 'Nurture', null))!, /follow-up date/);
  assert.match((await E.setStatus(id, 'Nurture', null, { nurture_date: '2026-02-31' }))!, /date does not look right/);
  assert.match((await E.setStatus(id, 'Demo scheduled', null))!, /demo date/);
  assert.equal(await E.setStatus(id, 'Connected', null), null);
  assert.ok(!get("select 1 from jobs where lead_id=? and kind='ai_call' and done_at is null", id), 'a person taking over cancels the AI call');
  assert.equal(await E.setStatus(id, 'Demo scheduled', null, { demo_at: future(2) }), null);
  assert.equal(all("select * from jobs where lead_id=? and kind='demo_reminder' and done_at is null", id).length, 2, 'reminders 24h and 1h before');
  assert.match((await E.setStatus(id, 'Connected', null))!, /backwards needs a note/);
  assert.equal(await E.setStatus(id, 'Demo done', null), null);
  assert.equal(await E.setStatus(id, 'Qualified', null), null);
  const noEmail = await lead({ email: '' });
  await E.setStatus(noEmail, 'Qualified', null);
  assert.match((await E.setStatus(noEmail, 'Closed', null))!, /needs a contact name, an email and a company/);
  assert.equal(await E.setStatus(id, 'Closed', null), null);
  const c = get('select * from clients where lead_id=?', id);
  assert.ok(c && c.token.length > 16, 'Closed creates the client with a private link');
  assert.equal(c.stage, 1, 'with email only logged, the onboarding email step is still open');
  assert.match((await E.setStatus(id, 'Lost', null, { lost_reason: 'no need' }))!, /Closed lead/);
  assert.ok(all('select status from emails where lead_id=?', id).every((e) => e.status === 'logged'), 'no SMTP: every email is only logged');
  assert.equal(L(await lead({ phone: '+91 123' })).status, 'Invalid', 'a too-short phone is Invalid at intake');
});

test('call outcomes, retries to No response, and the watchdog', async () => {
  const stub = http.createServer((q, s) => { q.resume(); q.on('end', () => s.end('{}')); });
  await new Promise<void>((r) => stub.listen(0, '127.0.0.1', () => r()));
  process.env.TRINGTRING_CALL_URL = `http://127.0.0.1:${(stub.address() as { port: number }).port}/call`;
  try {
    const id = await lead();
    for (let n = 1; n <= 3; n++) {
      dueNow('ai_call', id);
      await E.runDueJobs(); // places the call (the pinned clock is inside calling hours)
      assert.equal(L(id).ai_attempts, n);
      assert.equal(L(id).outcome_for, n - 1, 'no outcome yet for this attempt');
      // No outcome arrives: the watchdog turns it into "no answer".
      dueNow('call_watchdog', id);
      await E.runDueJobs();
    }
    assert.equal(L(id).status, 'No response', 'three unanswered AI attempts end in No response');
    assert.ok(get("select 1 from tasks where lead_id=? and title like 'Call personally%' and done_at is null", id), 'with the manual-call task');
    const late = await lead();
    await E.placeCall(late);
    await E.callOutcome(late, 'interested', {});
    dueNow('call_watchdog', late);
    await E.runDueJobs();
    assert.equal(L(late).status, 'Connected', 'the watchdog stands down when the outcome arrived');
    // Regression: a requested callback reuses the attempt number; the watchdog must still catch a silent callback call.
    const cb = await lead();
    E.cancelJobs(cb);
    await E.placeCall(cb);
    await E.callOutcome(cb, 'callback', { callback_at: new Date(Date.now() - 60000).toISOString() });
    await E.runDueJobs(); // the callback call
    dueNow('call_watchdog', cb);
    await E.runDueJobs();
    assert.ok(get("select 1 from activities where lead_id=? and body like '%treated as no answer%'", cb), 'the silent callback counts as no answer');
    assert.ok(get("select 1 from jobs where lead_id=? and kind='ai_call' and done_at is null", cb) || L(cb).status === 'No response', 'and the lead moves on instead of sticking');
    const dnc = await lead();
    await E.placeCall(dnc);
    await E.callOutcome(dnc, 'do_not_contact', {});
    assert.equal(L(dnc).status, 'Lost');
    assert.equal(L(dnc).do_not_contact, 1);
  } finally {
    delete process.env.TRINGTRING_CALL_URL;
    stub.close();
  }
});

test('personal call attempts follow SOP 1 step 5', async () => {
  const id = await lead();
  assert.match((await E.personalAttempt(id, 'no answer', '', null))!, /No response leads/);
  await E.setStatus(id, 'No response', null);
  for (let n = 1; n <= sop.PERSONAL_ATTEMPTS; n++) assert.equal(await E.personalAttempt(id, 'no answer', '', null), null);
  assert.equal(L(id).manual_attempts, sop.PERSONAL_ATTEMPTS);
  assert.ok(get("select 1 from tasks where lead_id=? and title like 'No contact after%' and done_at is null", id), 'prompts Lost (unreachable) or Nurture');
  assert.match((await E.personalAttempt(id, 'no answer', '', null))!, /All 3 personal attempts/);
  const reached = await lead();
  await E.setStatus(reached, 'No response', null);
  assert.equal(await E.personalAttempt(reached, 'reached', '', null), null);
  assert.equal(L(reached).status, 'Connected');
});

test('job runner: lease, retry, escalation to a task', async () => {
  const id = await lead();
  E.cancelJobs(id);
  const job = (extra = '') => Number(run(`insert into jobs(kind,lead_id,payload,due_at${extra ? ',locked_until' : ''}) values('followup',?,'{"code":"L2"}','2000-01-01T00:00:00.000Z'${extra ? ',?' : ''})`, id, ...(extra ? [extra] : [])).lastInsertRowid);
  const leased = job(new Date(Date.now() + 600000).toISOString());
  await E.runDueJobs();
  assert.equal(get('select done_at from jobs where id=?', leased).done_at, null, 'a job leased by another runner is left alone');
  run("update jobs set locked_until='2000-01-01T00:00:00.000Z' where id=?", leased);
  await E.runDueJobs();
  assert.ok(get('select done_at from jobs where id=?', leased).done_at, 'an expired lease (crashed runner) runs again');

  process.env.SMTP_URL = 'smtp://127.0.0.1:1'; // nothing listens: the send fails fast
  process.env.MAIL_FROM = 'test@example.com';
  try {
    const failing = job();
    for (let n = 1; n <= 3; n++) {
      await E.runDueJobs();
      const j = get('select * from jobs where id=?', failing);
      assert.equal(j.attempts, n);
      assert.ok(j.error);
      if (n < 3) { assert.equal(j.done_at, null, 'retried later'); run("update jobs set locked_until='2000-01-01T00:00:00.000Z' where id=?", failing); }
      else assert.ok(j.done_at, 'given up after 3 tries');
    }
    assert.ok(get("select 1 from tasks where lead_id=? and title like 'Automation failed after 3 tries%'", id), 'and a person gets a task');
  } finally {
    delete process.env.SMTP_URL;
    delete process.env.MAIL_FROM;
  }
  assert.ok(get("select value from settings where key='jobs_last_run'"), 'the last run is recorded for /api/health');
});

test('every server action is guarded, and the role matrix matches lib/sop.ts', () => {
  const src = fs.readFileSync(path.join(import.meta.dirname, '../app/actions.ts'), 'utf8');
  const PUBLIC = ['loginAction', 'logoutAction', 'submitForm', 'clientQuoteAnswer', 'raiseIssue', 'clientUpload']; // the client's link or sign-in itself
  const guard = new Map<string, string>();
  for (const m of src.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{([\s\S]*?)\n\}/g)) {
    const [, name, body] = m;
    const g = body.match(/\b(?:need|at)\((?:fd, )?(\[[^\]]*\]|[A-Z_]+)/)?.[1] ?? (/requireUser\(\)/.test(body) ? 'SIGNED_IN' : 'NONE');
    guard.set(name, g);
  }
  assert.ok(guard.size > 40);
  for (const [name, g] of guard) if (!PUBLIC.includes(name)) assert.notEqual(g, 'NONE', `${name} has no role guard`);
  const allowed = (role: string, g: string) => g === 'SIGNED_IN' ? sop.ROLES.includes(role) : g.startsWith('[') ? JSON.parse(g.replace(/'/g, '"')).includes(role) : (sop as Record<string, any>)[g].includes(role);
  const can = (role: string) => [...guard].filter(([n, g]) => !PUBLIC.includes(n) && allowed(role, g)).map(([n]) => n).sort();
  // admin: everything; team: everything except managing users and settings; dev: only build steps and notes.
  assert.deepEqual(can('admin'), [...guard.keys()].filter((n) => !PUBLIC.includes(n) && guard.get(n) !== "['partner']").sort());
  for (const adminOnly of ['saveSettings', 'setCommissionRate']) assert.ok(!can('team').includes(adminOnly), `team must not ${adminOnly}`);
  assert.deepEqual(can('dev').filter((n) => !['addNote', 'doneTask', 'runJobs', 'addUser', 'setPassword'].includes(n)), ['setProjectStatus', 'toQa']);
  assert.ok(src.includes("if (u.role !== 'admin') go('/', 'Only an admin can manage users.')"), 'addUser checks admin inside the action');
  for (const parked of ['bd', 'finance', 'support', 'partner']) assert.deepEqual(can(parked).filter((n) => guard.get(n) !== "['partner']"), [], `${parked} grants nothing`);
});
