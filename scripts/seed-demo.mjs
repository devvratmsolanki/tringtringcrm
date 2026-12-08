#!/usr/bin/env node
// Demo data: a believable working week (and the six weeks before it) on every screen.
//
//   npm run seed:demo -- --reset          (wipes everything except the admin account and the email templates)
//   DEMO_PASSWORD=... npm run seed:demo -- --reset   (otherwise a password is generated and printed once)
//
// How: the script replays the last ~45 days with a simulated clock. It calls the app's own functions
// (createLead, callOutcome, setStatus, saveForm, the job runner) at scripted moments, and runs the job runner every
// simulated hour, so follow-ups, reminders, tasks and timestamps are exactly what the app would have produced.
// SOP 2 steps that exist only as server actions (they need a signed-in request) are mirrored from app/actions.ts.
// Email stays "logged" (SMTP is switched off for this process); AI calls go to a local stub, never a phone.
// Every price, tax rate, seller detail and live detail below is a SAMPLE value, marked as such.
import { registerHooks } from 'node:module';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

if (process.env.NODE_ENV === 'production') { console.error('Refusing to seed demo data with NODE_ENV=production.'); process.exit(1); }
const RESET = process.argv.includes('--reset');
const ROOT = path.resolve(import.meta.dirname, '..');
process.chdir(ROOT);

// No real side effects from this process: no SMTP, no Jira; the calling API is a local stub (set below).
for (const k of ['SMTP_URL', 'MAIL_FROM', 'JIRA_BASE_URL', 'JIRA_EMAIL', 'JIRA_API_TOKEN', 'JIRA_PROJECT_KEY', 'TRINGTRING_API_KEY']) delete process.env[k];

// lib/*.ts use extensionless imports (Next resolves them); teach Node to try ".ts".
registerHooks({ resolve(spec, ctx, next) { try { return next(spec, ctx); } catch (e) { if (spec.startsWith('.') && !/\.[cm]?[jt]s$/.test(spec)) return next(spec + '.ts', ctx); throw e; } } });

// ---- Simulated clock: every `new Date()` / Date.now() in the app reads it ----
const RealDate = Date;
const REAL_NOW = RealDate.now();
let sim = REAL_NOW;
class SimDate extends RealDate {
  constructor(...a) { if (a.length) super(...a); else super(sim); }
  static now() { return sim; }
}
globalThis.Date = SimDate;
const H = 3600000, D = 24 * H;
const OFF = Number(process.env.TZ_OFFSET_MINUTES ?? 330) * 60000;
const local = (ms) => new RealDate(ms + OFF).toISOString(); // app-local wall clock as ISO text
const localDate = (ms) => local(ms).slice(0, 10);
const localDT = (ms) => local(ms).slice(0, 16);
/** A moment `daysAgo` days back at local hh:mm. */
const at = (daysAgo, hh = 11, mm = 0) => { const d = new RealDate(REAL_NOW + OFF - daysAgo * D); d.setUTCHours(hh, mm, 0, 0); return d.getTime() - OFF; };

const { all, get, run, hashPassword, DATA_DIR } = await import('../lib/db.ts');
const E = await import('../lib/engine.ts');
const O = await import('../lib/onboarding.ts');
const T = await import('../lib/time.ts');
const { FORM, SEGMENTS, ALL_USE_CASES, INDUSTRIES, QA_CHECKS, LOST_REASONS } = await import('../lib/sop.ts');

// ---- Safety: back up, then wipe (only with --reset) ----
const leadsNow = get('select count(*) n from leads').n;
if (leadsNow && !RESET) { console.error(`The database has ${leadsNow} leads. Run with --reset to replace everything except the admin account and the email templates (a backup is made first).`); process.exit(1); }
const admin = get("select id, email from users where role='admin' order by id limit 1");
if (!admin) { console.error('No admin account. Start the app once with ADMIN_EMAIL / ADMIN_PASSWORD first.'); process.exit(1); }
if (RESET) {
  const b = spawnSync(process.execPath, ['scripts/backup.mjs'], { encoding: 'utf8' });
  if (b.status !== 0) { console.error('Backup failed, nothing was changed:\n' + b.stderr); process.exit(1); }
  console.log('Backup made first:\n' + b.stdout.trim());
  for (const t of ['activities', 'tasks', 'jobs', 'emails', 'payments', 'invoices', 'tickets', 'uploads', 'quotations', 'clients', 'leads', 'audit'])
    run(`delete from ${t}`);
  run('delete from sessions where user_id<>?', admin.id);
  run('delete from users where id<>?', admin.id);
  fs.rmSync(path.join(DATA_DIR, 'uploads'), { recursive: true, force: true });
}

// ---- People (the team named in the SOP) ----
const password = process.env.DEMO_PASSWORD || randomBytes(9).toString('base64url');
const person = (name, role) => Number(run('insert into users(email,name,role,password_hash,created_at) values(?,?,?,?,?)',
  `${name.split(' ')[0].toLowerCase()}@tringtring.local`, name, role, hashPassword(password), new RealDate(REAL_NOW - 60 * D).toISOString()).lastInsertRowid);
const shivi = person('Shivi', 'team'), pj = person('Pratik Jain', 'team'), devansh = person('Devansh', 'team'), apeksha = person('Apeksha', 'dev');
const TEAM = [shivi, pj, devansh];
for (const [n, r] of [['shivi', 'team'], ['pratik', 'team'], ['devansh', 'team'], ['apeksha', 'dev']]) E.audit(admin.id, 'user.add', `${n}@tringtring.local as ${r} (demo data)`);
E.audit(admin.id, 'settings.save', 'sample seller details set; advance payment before development: off (demo data)');

// ---- Settings: clearly sample seller details (the real ones come from the business) ----
for (const [k, v] of [['seller_name', 'Sample seller details — replace in Settings'], ['seller_address', 'Sample address — replace in Settings'], ['seller_tax_id', 'SAMPLE-TAX-ID'], ['seller_bank', 'Sample bank details — replace in Settings']])
  run('insert into settings(key,value) values(?,?) on conflict(key) do update set value=excluded.value', k, v);
run("insert into settings(key,value) values('advance_required','0') on conflict(key) do update set value='0'");
// The SOP names Devansh as the person who runs onboarding: new clients and their onboarding tasks are his.
run("insert into settings(key,value) values('delivery_lead_id',?) on conflict(key) do update set value=excluded.value", String(devansh));

// ---- Local stand-in for the calling API: answers 200, places no call ----
const stub = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"queued":true}'); }); });
await new Promise((r) => stub.listen(0, '127.0.0.1', r));
process.env.TRINGTRING_CALL_URL = `http://127.0.0.1:${stub.address().port}/call`;

// ---- The leads ----
// [company, contact, industry, source]. Phones use +91 00000 …, which no Indian subscriber number can be.
const CO = [
  ['Sharma Dental Care', 'Ritu Sharma', 'Healthcare', 'Google Ads'], ['UrbanKart Retail', 'Arjun Mehta', 'E-commerce', 'Website form'],
  ['Bluestone Realty', 'Kavya Nair', 'Real estate', 'LinkedIn'], ['Lakshmi Finserv', 'Suresh Iyer', 'Fintech', 'Referral'],
  ['Zenith Holidays', 'Neha Kapoor', 'Travel', 'Website form'], ['Brightpath Academy', 'Rahul Verma', 'Education', 'Google Ads'],
  ['Saffron Stays', 'Priya Menon', 'Hospitality', 'IndiaMART'], ['Apex Freight Lines', 'Vikram Singh', 'Logistics', 'Trade show'],
  ['Nirmal Insurance Brokers', 'Anita Desai', 'Insurance', 'Referral'], ['Mehta Motors', 'Karan Mehta', 'Automotive', 'Website form'],
  ['LexCounsel Associates', 'Farah Khan', 'Legal', 'LinkedIn'], ['Coastal Telecom', 'Joseph D\'Souza', 'Telecom', 'Cold outreach'],
  ['CloudNest Software', 'Ishaan Gupta', 'SaaS', 'Website form'], ['Greenleaf Utilities', 'Meera Pillai', 'Utilities', 'Trade show'],
  ['TalentBridge Staffing', 'Rohan Das', 'Recruiting', 'LinkedIn'], ['Kaveri Multispeciality Hospital', 'Dr. Lakshmi Rao', 'Healthcare', 'Referral'],
  ['Pinkcity Handicrafts', 'Aditya Jain', 'E-commerce', 'IndiaMART'], ['Skyline Developers', 'Sneha Kulkarni', 'Real estate', 'Google Ads'],
  ['PayNest Wallet', 'Varun Bhatia', 'Fintech', 'Website form'], ['Himalayan Trails', 'Tenzin Norbu', 'Travel', 'Cold outreach'],
  ['Vidya Coaching Centre', 'Pooja Saxena', 'Education', 'Website form'], ['Royal Orchid Banquets', 'Manish Agarwal', 'Hospitality', 'Referral'],
  ['SwiftShip Couriers', 'Deepak Yadav', 'Logistics', 'Google Ads'], ['SecureLife Assurance', 'Nandini Reddy', 'Insurance', 'LinkedIn'],
  ['Galaxy Honda Service', 'Harpreet Gill', 'Automotive', 'Website form'], ['Patel & Partners Law', 'Hetal Patel', 'Legal', 'Referral'],
  ['FiberLink Broadband', 'Sanjay Kumar', 'Telecom', 'Trade show'], ['HireFlow HR', 'Ananya Bose', 'SaaS', 'LinkedIn'],
  ['MetroGas Distribution', 'Rajesh Pandey', 'Utilities', 'Cold outreach'], ['CareerKraft Placements', 'Simran Kaur', 'Recruiting', 'IndiaMART'],
  ['Sunrise Diagnostics', 'Amit Chauhan', 'Healthcare', 'Website form'], ['StyleBazaar', 'Tanvi Shah', 'E-commerce', 'Google Ads'],
  ['Prestige Homes Pune', 'Omkar Joshi', 'Real estate', 'Referral'], ['QuickLoan Finance', 'Nikhil Arora', 'Fintech', 'Google Ads'],
  ['Wanderlust Tours', 'Aisha Siddiqui', 'Travel', 'Website form'], ['EduSpark Online', 'Gaurav Mishra', 'Education', 'LinkedIn'],
  ['Coral Bay Resort', 'Maria Fernandes', 'Hospitality', 'Trade show'], ['Shree Ganesh Transport', 'Ramesh Patil', 'Logistics', 'IndiaMART'],
  ['Kotak Motors Nashik', 'Sameer Kotak', 'Automotive', 'Cold outreach'], ['NetVista ISP', 'Divya Krishnan', 'Telecom', 'Website form'],
  ['Annapurna Foods', 'Sunita Rao', 'Other', 'Referral'], ['Medilink Pharmacy', 'Imran Qureshi', 'Healthcare', 'Website form'],
  ['BuildRight Infra', 'Prakash Shetty', 'Real estate', 'Cold outreach'], ['Fintrust Advisors', 'Kunal Malhotra', 'Fintech', 'LinkedIn'],
  ['Spice Route Restaurants', 'Rohit Kapoor', 'Hospitality', 'Website form'],
];
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const QUALITY_NOTES = { 'good fit': 'Clear use case and budget owner on the call.', 'poor fit': 'Needs a chatbot more than a voice agent.', junk: 'Student project, not a business.' };

// Final status per lead, in the same order as CO. 19 Closed leads become the clients below.
const PLAN = [
  'Closed', 'Closed', 'Closed', 'Closed', 'Closed', 'Closed', 'Closed', 'Closed', 'Closed', 'Closed',
  'Closed', 'Closed', 'Closed', 'Closed', 'Closed', 'Closed', 'Closed', 'Closed', 'Closed',
  'Qualified', 'Qualified', 'Demo done', 'Demo done', 'Demo scheduled', 'Demo scheduled', 'Demo scheduled',
  'Connected', 'Connected', 'Connected', 'No response', 'No response', 'No response', 'Nurture', 'Nurture',
  'Lost', 'Lost', 'Lost', 'Lost', 'Invalid', 'Attempting contact', 'Attempting contact', 'Attempting contact',
  'New', 'New', 'New',
];
// Onboarding target per Closed lead: [stage, variant]. Variants cover every quotation, project, invoice and ticket state.
const CLIENTS = [
  [10, 'tickets-a'], [10, 'tickets-b'], [9, 'live'], [9, 'deploying'], [9, 'approved'], [8, 'vetting'], [7, 'qa'],
  [6, 'fixing'], [6, 'blocked'], [6, 'dev'], [6, 'notstarted'], [5, 'scope'], [4, 'docs'],
  [3, 'q-declined'], [3, 'q-sent-after-decline'], [3, 'q-approved-after-changes'], [3, 'q-draft'], [2, 'form-draft'], [1, 'email'],
];
// Days from closing to reach each stage (later stages need older leads).
const NEED = { 1: 1, 2: 3, 3: 6, 4: 9, 5: 11, 6: 15, 7: 19, 8: 21, 9: 25, 10: 34 };

// ---- Event queue, replayed in time order with the job runner ticking every simulated hour ----
const events = [];
const on = (ms, label, fn) => events.push({ ms, label, fn });
const outcomes = new Map(); // leadId -> scripted call outcomes, consumed as the runner places calls
const ids = []; // lead id per CO index

const sampleItems = (i) => [ // SAMPLE prices: round placeholders, not Tring Tring's pricing
  { desc: 'AI voice agent setup and training (sample price)', qty: 1, price: 50000 + 10000 * (i % 3) },
  { desc: 'Monthly platform fee, first 3 months (sample price)', qty: 3, price: 15000 },
  ...(i % 2 ? [{ desc: 'Extra language (sample price)', qty: 1, price: 10000 }] : []),
];
const TAX = 18; // SAMPLE tax rate

for (const [i, [company, contact, industry, source]] of CO.entries()) {
  const status = PLAN[i], first = contact.replace(/^Dr\. /, '').split(' ')[0].toLowerCase();
  const uc = [ALL_USE_CASES[(2 * i) % ALL_USE_CASES.length], ALL_USE_CASES[(2 * i + 1) % ALL_USE_CASES.length]];
  const segment = Object.entries(SEGMENTS).find(([, list]) => list.includes(uc[0]))[0];
  const owner = TEAM[i % 3];
  const ci = PLAN.slice(0, i).filter((s) => s === 'Closed').length; // client index for Closed leads
  const target = status === 'Closed' ? CLIENTS[ci] : null;
  // When the lead arrived: Closed leads early enough to reach their stage, others spread over the last 2 weeks.
  const closeAgo = target ? NEED[target[0]] + (ci % 3) : 0;
  const created = target ? at(closeAgo + 8 + (i % 4), 10 + (i % 6), 15 * (i % 4))
    : status === 'New' ? REAL_NOW - (2 + 3 * (i % 3)) * 60000 // after the last simulated tick: their AI call is still queued
    : at({ 'Attempting contact': 1, Connected: 3, 'No response': 9, 'Demo scheduled': 6, 'Demo done': 10, Qualified: 12, Nurture: 14, Lost: 16, Invalid: 2 }[status] + (i % 3), 9 + (i % 8), 10 * (i % 6));
  const phone = status === 'Invalid' ? '+91 00000' : `+91 00000 ${String(10001 + i).padStart(5, '0')}`;
  const lead = { name: contact, phone, email: i % 11 === 10 ? '' : `${first}@${slug(company)}.example.${i % 2 ? 'in' : 'com'}`, company, source, industry, segment, use_cases: uc.join(', '), interest: `${uc[0]} for ${company}`, website: `https://www.${slug(company)}.example.in` };
  if (status === 'Closed' && !lead.email) lead.email = `${first}@${slug(company)}.example.in`; // Closed needs an email

  on(created, `lead ${company}`, async () => {
    const r = await E.createLead(lead, i % 4 === 0 ? null : owner);
    ids[i] = r.id;
    run('update leads set owner_id=? where id=?', owner, r.id);
    // What the calling API reports for each placed call (the runner places them at the right times).
    const script = { 'Attempting contact': ['no_answer', 'callback'], 'No response': ['no_answer', 'no_answer', 'no_answer'], Lost: [i % 4 === 0 ? 'do_not_contact' : 'interested'], New: [] }[status] ?? (i % 3 === 0 ? ['no_answer', 'interested'] : ['interested']);
    outcomes.set(r.id, { script, done: 0 });
  });
  if (status === 'No response') { // personal calls after the AI attempts ran out: 1, 2 and all 3 attempts on the three leads
    const tries = 1 + PLAN.slice(0, i).filter((x) => x === 'No response').length;
    for (let k = 0; k < tries; k++) on(created + (4 + 2 * k) * D, 'personal call', () => E.personalAttempt(ids[i], ['no answer', 'busy', 'no answer'][k], k === 1 ? 'Line busy twice.' : '', owner));
  }
  if (status === 'Invalid' || status === 'New' || status === 'Attempting contact' || status === 'No response') continue;
  if (status === 'Lost' && i % 4 === 0) continue; // asked not to be contacted on the AI call

  // Sales steps after the AI call connected (scheduled from day 2 so the call has happened).
  const day = (n, hh = 11) => created + n * D + (hh - 11) * H;
  const demoAt = (ms) => localDT(ms);
  if (status === 'Nurture') { on(day(2), 'nurture', () => E.setStatus(ids[i], 'Nurture', owner, { nurture_date: localDate(REAL_NOW + (10 + 10 * (i % 2)) * D) })); continue; }
  if (status === 'Lost') {
    const reason = { 34: 'no budget', 35: 'chose a competitor', 37: 'bad timing' }[i] ?? 'no need';
    if (reason === 'chose a competitor') { on(day(2), 'demo', () => E.setStatus(ids[i], 'Demo scheduled', owner, { demo_at: demoAt(day(4, 15)) })); on(day(4, 17), 'demo done', () => E.setStatus(ids[i], 'Demo done', owner)); }
    on(day(reason === 'chose a competitor' ? 6 : 3), 'lost', () => E.setStatus(ids[i], 'Lost', owner, { lost_reason: reason, note: reason === 'chose a competitor' ? 'Went with an in-house IVR vendor.' : '' }));
    continue;
  }
  if (status === 'Connected') continue;
  const demoDay = status === 'Demo scheduled' ? null : day(4, 15);
  on(day(2), 'demo booked', () => E.setStatus(ids[i], 'Demo scheduled', owner, { demo_at: demoAt(demoDay ?? at(-(1 + (i % 3)), i % 2 ? 15 : 11)) }));
  if (status === 'Demo scheduled') continue;
  on(day(4, 17), 'demo done', () => E.setStatus(ids[i], 'Demo done', owner));
  if (i % 5 === 1) on(day(4, 18), 'quality', () => { run('update leads set quality=?, quality_reason=? where id=?', 'good fit', QUALITY_NOTES['good fit'], ids[i]); E.log(ids[i], 'system', `Lead quality: good fit. ${QUALITY_NOTES['good fit']}`, owner); });
  if (status === 'Demo done') continue;
  on(day(5), 'qualified', async () => { await E.setStatus(ids[i], 'Qualified', owner); run('update leads set requirements=? where id=?', `Requirements call with Devansh: ${uc.join(' and ').toLowerCase()}, about ${100 + 50 * (i % 5)} calls a day, English and Hindi.`, ids[i]); });
  if (status === 'Qualified') continue;
  on(at(closeAgo, 12), 'closed', () => E.setStatus(ids[i], 'Closed', owner));
  onboarding(i, ci, at(closeAgo, 12), target, owner);
}

// Quality ratings on a spread of leads (the growth team's feedback loop).
for (const [k, q] of [[29, 'poor fit'], [31, 'junk'], [36, 'poor fit'], [40, 'good fit'], [33, 'good fit']])
  on(at(1, 16, k), 'rating', () => { if (!ids[k]) return; run('update leads set quality=?, quality_reason=? where id=?', q, QUALITY_NOTES[q], ids[k]); E.log(ids[k], 'system', `Lead quality: ${q}. ${QUALITY_NOTES[q]}`, TEAM[k % 3]); });

// ---- SOP 2 per client (mirrors app/actions.ts, step for step) ----
function onboarding(i, ci, closedAt, [targetStage, variant], owner) {
  const c = () => get('select * from clients where lead_id=?', ids[i]);
  const L = () => get('select * from leads where id=?', ids[i]);
  const step = (dayN, label, fn) => on(closedAt + dayN * D, label, fn);
  const stage = (n) => run('update clients set stage=? where id=?', n, c().id);
  const q = () => get('select * from quotations where client_id=? order by version desc limit 1', c().id);
  const items = sampleItems(i);

  if (targetStage === 1) return; // stays at "send the onboarding email"
  step(0.1, 'onboarding email', () => { stage(2); E.log(ids[i], 'onboarding', 'Onboarding email marked as sent by hand', owner); });
  const fd = (complete) => {
    const f = new FormData();
    const set = (k, v) => (Array.isArray(v) ? v.forEach((x) => f.append(k, x)) : f.append(k, v));
    set('q1', i % 2 ? 'Female' : 'Male'); set('q2', ['Asha', 'Riya', 'Kabir', 'Meera'][i % 4]); set('q3', 'English, Hindi'); set('q4', 'English');
    set('q5', ['Inbound']); set('q6', '3 minutes'); set('q8', L().website);
    if (complete) {
      set('q9', 'What are your timings? Do you take walk-ins? How do I reschedule? What does it cost? Where are you located?');
      set('q11', localDate(closedAt + 30 * D)); set('q12', L().use_cases.split(', ')); set('q13_n', String(100 + 50 * (i % 5))); set('q13_per', 'Per day');
      set('q14_days', ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']); set('q14_from', '09:00'); set('q14_to', '19:00'); set('q14_after', 'Take a message');
      set('q15_name', 'Front desk'); set('q15_phone', '+91 00000 30001'); set('q15_when', 'When the caller asks for a person or is upset.');
      set('q16_line', `Hello, thank you for calling ${L().company}. How can I help?`); set('q16_tone', 'Warm and empathetic'); set('q17', ['CRM', 'Calendar']);
      set('q18_choice', 'Use an existing virtual number'); set('q18_number', `+91 00000 5${String(1000 + i)}`);
      set('q19', 'Discounts and anything medical or legal advice.'); set('q20', ['Booked', 'Resolved']);
      set('q21_a_name', L().name); set('q21_a_email', L().email); set('q21_a_phone', L().phone);
      set('q21_t_name', 'IT desk'); set('q21_t_email', `it@${slug(L().company)}.example.in`); set('q21_t_phone', '+91 00000 30002');
      set('q22', ['I confirm we have the right to share these recordings and files']);
      f.append('q10', new File([samplePdf(L().company)], `${slug(L().company)}-brochure.pdf`, { type: 'application/pdf' }));
      f.append('q7', new File([`Sample call notes for ${L().company}: greeting, three common questions, hand-off phrase.`], 'sample-call-notes.txt', { type: 'text/plain' }));
    }
    return f;
  };
  if (targetStage === 2) { step(1.5, 'form draft', () => O.saveForm(c(), fd(false), false)); return; }
  step(2, 'form submitted', () => O.saveForm(c(), fd(true), true));
  const price = (v = items, tax = TAX) => run('update quotations set items=?, tax_pct=?, valid_until=?, payment_terms=?, timeline=? where id=?', JSON.stringify(v), tax, localDate(closedAt + 25 * D), '50% on acceptance, 50% on delivery (sample terms)', '3 weeks from signed contract (sample)', q().id);
  const approve = (who = 'Shivi') => { run("update quotations set status='approved', approved_by=?, approved_at=? where id=?", who, new Date().toISOString(), q().id); E.log(ids[i], 'onboarding', `Quotation v${q().version} approved`, shivi); };
  const send = () => { run("update quotations set status='sent', sent_at=? where id=?", new Date().toISOString(), q().id); E.log(ids[i], 'onboarding', `Quotation v${q().version} sent to the client`, owner); };
  const answer = (a, note = '') => { // answerQuote() in app/actions.ts
    const v = q(); E.cancelJobs(ids[i]);
    if (a === 'accepted') { run("update quotations set status='accepted' where id=?", v.id); stage(4); E.log(ids[i], 'onboarding', `Quotation v${v.version} accepted`); E.addTask(ids[i], 'Send the final contract for signature'); }
    if (a === 'changes') { run("update quotations set status='changes' where id=?", v.id); run('insert into quotations(client_id,version,items,tax_pct,valid_until,payment_terms,timeline,created_at) values(?,?,?,?,?,?,?,?)', c().id, v.version + 1, v.items, v.tax_pct, v.valid_until, v.payment_terms, v.timeline, new Date().toISOString()); E.log(ids[i], 'onboarding', `Changes requested on quotation v${v.version}${note ? `: ${note}` : ''}. Draft v${v.version + 1} created.`); E.addTask(ids[i], 'Revise the quotation and get it re-approved'); }
    if (a === 'declined') { run("update quotations set status='declined' where id=?", v.id); E.log(ids[i], 'onboarding', `Quotation v${v.version} declined${note ? `: ${note}` : ''}`, owner); E.addTask(ids[i], 'Quotation declined: speak to the client', T.days(1)); }
  };
  step(2.5, 'priced', () => { price(); E.log(ids[i], 'onboarding', `Quotation v1 draft edited (${items.length} lines)`, pj); });
  if (variant === 'q-draft') return;
  step(3, 'approved', () => approve());
  step(3.1, 'sent', () => send());
  if (variant === 'q-declined') { step(5, 'declined', () => answer('declined', 'Budget frozen until next quarter.')); return; }
  if (variant === 'q-sent-after-decline') { step(4.5, 'declined', () => answer('declined', 'Too expensive for one location.')); step(5, 'revision asked', () => answer('changes', 'Can you quote for one branch first?')); step(5.2, 'v2 priced', () => { price(items.slice(0, 2)); E.log(ids[i], 'onboarding', 'Quotation v2 draft edited (2 lines)', pj); }); step(5.4, 'v2 approved', () => approve('Pratik Jain')); step(5.5, 'v2 sent', () => send()); return; }
  if (variant === 'q-approved-after-changes') { step(5, 'changes', () => answer('changes', 'Please add Marathi as a language.')); step(5.3, 'v2 priced', () => { price([...items, { desc: 'Marathi language (sample price)', qty: 1, price: 10000 }]); E.log(ids[i], 'onboarding', `Quotation v2 draft edited (${items.length + 1} lines)`, pj); }); step(5.5, 'v2 approved', () => approve()); return; }
  step(5, 'accepted', () => answer('accepted'));

  // Invoices (finance actions): advance invoice for 50% of the accepted quotation.
  const invoice = (dayN, kind, label = '50% advance') => {
    step(dayN, 'invoice draft', () => {
      const acc = get("select * from quotations where client_id=? and status='accepted' order by version desc limit 1", c().id);
      const half = JSON.parse(acc.items).map((x) => ({ ...x, desc: x.desc.replace(' (sample price)', ` — ${label} (sample price)`), price: x.price / 2 }));
      const id = Number(run('insert into invoices(client_id,items,tax_pct,due_date,created_by,created_at) values(?,?,?,?,?,?)', c().id, JSON.stringify(half), acc.tax_pct, localDate(new Date().getTime() + 10 * D), devansh, new Date().toISOString()).lastInsertRowid);
      E.log(ids[i], 'finance', `Draft invoice ${id} created from quotation v${acc.version}`, devansh);
      if (kind === 'draft') return;
      const year = localDate(new Date().getTime()).slice(0, 4), n = (get("select max(cast(substr(number,10) as integer)) n from invoices where number like ? and status<>'Draft'", `INV-${year}-%`)?.n ?? 0) + 1, number = `INV-${year}-${String(n).padStart(4, '0')}`;
      run("update invoices set status='Sent', sent_at=?, number=? where id=?", new Date().toISOString(), number, id);
      E.log(ids[i], 'finance', `Invoice ${number} marked as sent`, devansh);
      const total = half.reduce((s, x) => s + x.qty * x.price, 0) * (1 + acc.tax_pct / 100);
      const pay = (amt, d) => { run('insert into payments(invoice_id,paid_on,amount,method,reference,created_by,created_at) values(?,?,?,?,?,?,?)', id, localDate(new Date().getTime() + d * D), Math.round(amt * 100) / 100, 'Bank transfer', `UTR-SAMPLE-${id}${d}`, devansh, new Date().toISOString()); E.log(ids[i], 'finance', `Payment of ${amt.toFixed(2)} recorded on ${number}`, devansh); };
      if (kind === 'part') pay(Math.round(total * 0.4), 0);
      if (kind === 'paid') pay(total, 0);
    });
  };
  const invoiceKind = { docs: 'draft', scope: 'sent', notstarted: 'part', qa: 'overdue', live: 'paid', 'tickets-a': 'paid', 'tickets-b': 'paid', vetting: 'part' }[variant];
  if (invoiceKind) invoice(5.5, invoiceKind); // just after acceptance; the overdue one is old enough to be past its due date

  step(6, 'NDA', async () => { await O.storeUpload(c().id, 'nda', new File([samplePdf(`Signed NDA, ${L().company} (sample)`)], 'nda-signed.pdf', { type: 'application/pdf' })); run('update clients set nda_signed_at=? where id=?', new Date().toISOString(), c().id); E.log(ids[i], 'documents', 'Signed NDA uploaded: nda-signed.pdf', owner); });
  if (variant === 'docs') return;
  step(8, 'contract', async () => { await O.storeUpload(c().id, 'contract', new File([samplePdf(`Signed contract, ${L().company} (sample)`)], 'contract-signed.pdf', { type: 'application/pdf' })); run('update clients set contract_signed_at=? where id=?', new Date().toISOString(), c().id); E.log(ids[i], 'documents', 'Signed contract uploaded: contract-signed.pdf', owner); });
  step(8.2, 'scope started', () => { stage(5); E.log(ids[i], 'onboarding', 'Documents signed. Scope analysis started.', owner); });
  const scope = () => ({ in: `Inbound ${L().use_cases.toLowerCase()} in English and Hindi, hand-off to the front desk, call summaries by email.`, out: 'Outbound campaigns, payments over the phone, WhatsApp integration.', assumptions: 'Client keeps the existing number; FAQs as supplied in the form.', client: 'Final FAQ list and two sample recordings.', criteria: 'Answers the top 20 FAQs correctly; hands off within 10 seconds when asked; never quotes prices not in the knowledge base.' });
  if (variant === 'scope') { step(9, 'scope draft', () => run('update clients set scope=?, due_date=?, assignee_id=? where id=?', JSON.stringify(scope()), localDate(closedAt + 30 * D), apeksha, c().id)); return; }
  step(10, 'ticket', () => {
    run('update clients set scope=?, due_date=?, assignee_id=? where id=?', JSON.stringify(scope()), localDate(closedAt + 32 * D), apeksha, c().id);
    const text = O.ticketText(c(), L(), all("select filename from uploads where client_id=? and question like 'q%'", c().id));
    run("update clients set ticket=?, stage=6, project_status='Not started' where id=?", text, c().id);
    E.log(ids[i], 'onboarding', 'Ticket text generated (Jira is not configured). Development started.', owner);
    E.addTask(ids[i], 'Walk the developer through the ticket before work starts');
  });
  const proj = (dayN, to, extra = '') => step(dayN, to, () => { const from = c().project_status; run('update clients set project_status=? where id=?', to, c().id); E.log(ids[i], 'onboarding', `Project status: ${from} → ${to}${extra ? `. ${extra}` : ''}`, apeksha); });
  if (variant === 'notstarted') return;
  proj(10.5, 'In development');
  if (variant === 'dev') return;
  if (variant === 'blocked') { step(12, 'blocked', () => { const why = 'Waiting on the client: final FAQ document and the hand-off number'; run("update clients set project_status='Blocked', blocked_reason=? where id=?", why, c().id); E.log(ids[i], 'onboarding', `Project status: In development → Blocked. ${why}`, apeksha); E.addTask(ids[i], `Project blocked. ${why}`, T.days(1)); }); return; }
  const toQa = (dayN) => step(dayN, 'to QA', () => { run("update clients set stage=7, qa='[]', project_status='In QA', built_by=? where id=?", apeksha, c().id); E.log(ids[i], 'onboarding', 'Ready for QA. Build handed to QA: test number +91 00000 40001', apeksha); });
  toQa(14);
  if (variant === 'fixing') { step(15, 'QA failed', () => { run("update clients set stage=6, qa_rounds=qa_rounds+1, qa=?, project_status='Fixing' where id=?", JSON.stringify([0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11]), c().id); E.log(ids[i], 'onboarding', `QA failed (round 1). Back to development:\n- ${QA_CHECKS[3]}\nIt guessed an answer about parking instead of offering a hand-off.`, shivi); }); return; }
  if (variant === 'qa') { step(15, 'QA in progress', () => run('update clients set qa=? where id=?', JSON.stringify([0, 1, 2, 3, 4]), c().id)); return; }
  step(16, 'QA passed', () => { run("update clients set stage=8, qa=?, project_status='In vetting' where id=?", JSON.stringify(QA_CHECKS.map((_, k) => k)), c().id); E.log(ids[i], 'onboarding', 'QA passed (round 1)', shivi); });
  if (variant === 'vetting') return;
  step(18, 'vetted', () => { run("update clients set stage=9, vetted_by='Pratik Jain', vetted_at=?, project_status='Approved for delivery' where id=?", new Date().toISOString(), c().id); E.log(ids[i], 'onboarding', 'Vetting approved. Ready for delivery.', pj); });
  if (variant === 'approved') return;
  proj(19, 'Deploying');
  if (variant === 'deploying') return;
  step(20, 'live', () => { const live = `Agent live on +91 00000 5${String(1000 + i).slice(-4)} (sample number); test link https://agents.example.in/${slug(L().company)}`; run("update clients set project_status='Live', live_details=? where id=?", live, c().id); E.log(ids[i], 'onboarding', `Project status: Deploying → Live. Production details: ${live}`, apeksha); E.addTask(ids[i], 'The agent is live: send the delivery pack and mark it delivered'); });
  if (variant === 'live') return;
  step(22, 'delivered', async () => {
    run("update clients set stage=10, delivered_at=?, project_status='Delivered' where id=?", new Date().toISOString(), c().id);
    E.log(ids[i], 'onboarding', 'Delivered to the client with the delivery pack.', owner);
    E.addJob('checkin', ids[i], T.days(7), { title: 'Post-delivery check-in call (day 7)' });
    E.addJob('checkin', ids[i], T.days(30), { title: 'Post-delivery check-in call (day 30)' });
    await E.sendTemplate(L(), 'D1', { vars: { live_details: c().live_details ?? '', form_link: E.formLink(c().token) } }); // as deliver() does
  });
  invoice(22.2, variant === 'tickets-a' ? 'sent' : 'paid', '50% on delivery');
  // Support tickets on delivered clients, one in each state.
  const ticket = (dayN, title, body, status, pr, kind = 'in scope', by = 'client') => step(dayN, 'ticket', () => {
    const id = Number(run('insert into tickets(client_id,title,description,priority,status,kind,assignee_id,raised_by,created_at,updated_at) values(?,?,?,?,?,?,?,?,?,?)', c().id, title, body, pr, status, kind, status === 'Open' ? null : apeksha, by === 'client' ? 'client' : 'Devansh', new Date().toISOString(), new Date(Math.min(Date.now() + (status === 'Open' ? 0 : 1.5 * D), REAL_NOW - H)).toISOString()).lastInsertRowid);
    E.log(ids[i], 'support', by === 'client' ? `Ticket #${id} raised by the client: ${title}` : `Ticket #${id} opened (${pr}, ${kind}): ${title}`, by === 'client' ? null : devansh);
    if (status !== 'Open') E.log(ids[i], 'support', `Ticket #${id}: status Open → ${status}`, devansh);
    if (kind === 'new requirement') E.addTask(ids[i], `New requirement from a delivered client: quote it as new scope ("${title}")`, T.days(1), 'team');
  });
  if (variant === 'tickets-a') {
    ticket(24, 'Agent mispronounces our clinic name', 'Callers hear "Sharm-a Dental". Please fix the pronunciation.', 'Resolved', 'Normal');
    ticket(27, 'Calls after 7 pm are not taking messages', 'Two callers last night said the agent hung up.', 'In progress', 'High');
    ticket(30, 'Add appointment booking for the new branch', 'We opened a second branch and want bookings there too.', 'Open', 'Normal', 'new requirement', 'team');
  } else {
    ticket(24, 'Update holiday timings for Diwali', 'Closed on two days; please update the message.', 'Closed', 'Low');
    ticket(26, 'Hand-off number changed', 'New front desk number from next week. We will confirm it.', 'Waiting on client', 'Normal');
    ticket(28, 'Agent cuts off long questions', 'Customers with long questions get interrupted.', 'Open', 'Urgent');
  }
}

function samplePdf(company) {
  const text = `Sample brochure for ${company}. Demo data.`.replace(/[()\\]/g, '');
  const body = `BT /F1 14 Tf 72 720 Td (${text}) Tj ET`;
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', `<< /Length ${body.length} >>\nstream\n${body}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let pdf = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, k) => { offs.push(pdf.length); pdf += `${k + 1} 0 obj\n${o}\nendobj\n`; });
  const x = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return pdf;
}

// ---- Replay ----
events.sort((a, b) => a.ms - b.ms);
const lastCall = new Map();
// The runner ticks every 10 simulated minutes, so a call outcome (about 15 minutes after the call) lands before the 30-minute watchdog.
const TICK = 10 * 60000;
async function tick() {
  await E.runDueJobs();
  // The calling API reports an outcome ~15 minutes after each call it was asked to place.
  for (const [leadId, o] of outcomes) {
    const l = get('select ai_attempts, status from leads where id=?', leadId);
    if (!l || o.done >= o.script.length || l.ai_attempts <= o.done) continue;
    const placed = lastCall.get(leadId) ?? (lastCall.set(leadId, sim), sim);
    if (sim - placed < 15 * 60000) continue;
    const outcome = o.script[o.done++]; lastCall.delete(leadId);
    await E.callOutcome(leadId, outcome, { callback_at: new RealDate(at(-1, 11)).toISOString(), summary: { no_answer: 'No answer after 6 rings.', callback: 'Busy right now; asked us to call back tomorrow at 11.', interested: 'Interested; asked for a demo this week.', do_not_contact: 'Asked us not to call again.' }[outcome] });
  }
}
let n = 0;
sim = Math.min(...events.map((e) => e.ms)) - H;
for (const e of events) {
  while (sim + TICK < e.ms) { sim += TICK; await tick(); }
  sim = e.ms;
  await e.fn();
  n++;
}
while (sim + TICK < REAL_NOW) { sim += TICK; await tick(); }
sim = REAL_NOW;
delete process.env.TRINGTRING_CALL_URL; // as configured on this machine: a due AI call becomes a "call personally" task, the lead stays New
await E.runDueJobs(); // nothing is left due, so the first dashboard load changes nothing

// Work the team already did: a task raised before the lead's latest status or stage change belonged to an earlier step, so it is done
// (closed shortly after that change). What stays open is the current step's work, some of it overdue.
for (const t of all("select t.id, (select max(a.created_at) from activities a where a.lead_id=t.lead_id and a.type in ('status','onboarding') and a.body not like 'Project status%') moved from tasks t where t.done_at is null"))
  if (t.moved && get('select 1 from tasks where id=? and created_at < ?', t.id, t.moved)) run('update tasks set done_at=? where id=?', new RealDate(Date.parse(t.moved) + 2 * H).toISOString(), t.id);
// A few tasks due today, so "today" is never empty.
const todays = all('select id from tasks where done_at is null order by id desc limit 4');
todays.forEach((t, k) => run('update tasks set due_at=? where id=?', new RealDate(at(0, 17 + k)).toISOString(), t.id));
run('update jobs set locked_until=null');

globalThis.Date = RealDate;
stub.close();
const count = (t, w = '') => get(`select count(*) n from ${t} ${w}`).n;
console.log(`\nSeeded ${n} scripted events over ${Math.round((REAL_NOW - Math.min(...events.map((e) => e.ms))) / D)} days:`);
console.log(`  ${count('leads')} leads, ${count('clients')} clients, ${count('quotations')} quotations, ${count('invoices')} invoices, ${count('payments')} payments, ${count('tickets')} tickets,`);
console.log(`  ${count('activities')} activities, ${count('emails')} emails (all "logged"), ${count('tasks', 'where done_at is null')} open tasks, ${count('jobs', 'where done_at is null')} scheduled jobs.`);
console.log(`\nDemo users (role): shivi@tringtring.local (team), pratik@tringtring.local (team), devansh@tringtring.local (team), apeksha@tringtring.local (dev). Admin unchanged: ${admin.email}.`);
console.log(process.env.DEMO_PASSWORD ? 'Demo password: the DEMO_PASSWORD you set.' : `Demo password (shown once, not stored anywhere): ${password}`);
