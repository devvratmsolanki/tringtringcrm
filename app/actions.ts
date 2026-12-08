'use server';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { clientIp, limited, login, logout, requireUser, type User } from '@/lib/auth';
import { all, get, run, now, hashPassword } from '@/lib/db';
import { parseCc } from '@/lib/mail';
import { addJob, addTask, audit, cancelJobs, createLead, formLink, log, ownerTask, personalAttempt, runDueJobs, sendTemplate, setStatus, type Row } from '@/lib/engine';
import { SIGNABLE } from '@/lib/docs';
import { createJira, fileError, saveForm, storeUpload, ticketText } from '@/lib/onboarding';
import { randomBytes } from 'node:crypto';
import { APPROVER_ROLES, ASSIGN_ROLES, DEV_MOVES, DEV_ROLES, FINANCE_ROLES, INDUSTRIES, INTAKE_ROLES, ONBOARDING_ROLES, PERSONAL_OUTCOMES, PRIORITIES, QA_CHECKS, QUALITY, ROLES, PROJECT_VIEW_ROLES, SALES_ROLES, STAFF_ROLES, SUPPORT_ROLES, TICKET_KINDS, TICKET_STATUSES, projectStatus } from '@/lib/sop';
import { COMPANY_OPTIONAL, INVOICE_OPTIONAL, SELLER_FIELDS, advanceRequired, hasPayment, invoiceTotals, invoices, paymentError, saveSetting, sellerMissing } from '@/lib/finance';
import { parseCsv } from '@/lib/csv';
import { days, todayLocal, validLocal } from '@/lib/time';

const S = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
// "back" must stay on this site. Parse it the way a browser will (tabs/newlines stripped, backslashes as slashes) and rebuild the path.
const local = (p: string) => { try { const u = new URL(p, 'http://x'); return p.startsWith('/') && u.origin === 'http://x' ? u.pathname + u.search + u.hash : null; } catch { return null; } };
function go(path: string, msg?: string | null, kind: 'error' | 'ok' = 'error'): never {
  revalidatePath('/', 'layout');
  const [base, hash] = path.split('#');
  redirect(msg ? `${base}${base.includes('?') ? '&' : '?'}${kind}=${encodeURIComponent(msg)}${hash ? '#' + hash : ''}` : path);
}

const DENY = 'Your role cannot do this. Ask an admin if you need it.';
/** Signed in and one of `roles`. Every server action is a public POST endpoint, so this check lives here, not only in the UI. */
async function need(roles: readonly string[], back = '/') {
  const u = await requireUser();
  if (!roles.includes(u.role)) go(u.role === 'dev' ? '/projects' : back, DENY);
  return u;
}
/** A developer may touch only the leads behind projects assigned to them. */
const mine = (u: User, leadId: number) => u.role !== 'dev' || !!get('select 1 from clients where lead_id=? and assignee_id=?', leadId, u.id);
/** May this user write on this lead (notes, tasks)? Only where they can also read it: office roles anywhere, a developer on their own projects. */
const canTouch = (u: User, leadId: number) => [...INTAKE_ROLES, ...ONBOARDING_ROLES].includes(u.role) || (u.role === 'dev' && mine(u, leadId));

// ---- Sign in ----
export async function loginAction(fd: FormData) {
  if (limited('login:' + (await clientIp()), 20)) redirect('/login?error=' + encodeURIComponent('Too many attempts from this network. Wait a minute.'));
  const err = await login(S(fd, 'email'), S(fd, 'password'), await clientIp());
  redirect(err ? `/login?error=${encodeURIComponent(err)}` : '/'); // "/" sends a developer on to /projects
}
export async function logoutAction() { await logout(); redirect('/login'); }

// ---- Leads (SOP 1) ----
export async function addLead(fd: FormData) {
  const u = await need(INTAKE_ROLES, '/leads');
  const r = await createLead(Object.fromEntries(fd), u.id, null, true); // welcome email queued: the form never waits on the mail server
  if (r.error) go('/leads', r.error);
  go(`/leads/${r.id}`, r.duplicate ? 'This lead already existed. The existing record was updated.' : null, 'ok');
}

const IMPORT_COLUMNS = ['name', 'phone', 'email', 'company', 'source', 'industry', 'interest', 'segment', 'use_cases', 'website', 'notes'];
/** CSV import: every row goes through createLead, so duplicates, invalid phones, the L1 email and the AI call follow the SOP. */
export async function importLeads(fd: FormData) {
  const u = await need(INTAKE_ROLES, '/leads');
  const f = fd.get('csv');
  if (!(f instanceof File) || !f.size) go('/leads', 'Choose a CSV file to import.');
  if (f.size > 2 * 1024 * 1024) go('/leads', 'The CSV is larger than 2 MB. Split it into smaller files.');
  let parsed: string[][] = [];
  try { parsed = parseCsv(await f.text()); } catch (e) { go('/leads', `Nothing was imported. ${e instanceof Error ? e.message : e}`); }
  const [head = [], ...rows] = parsed;
  const cols = head.map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  if (!cols.includes('name') || !cols.includes('phone')) go('/leads', `The first row must be column names, including name and phone. Known columns: ${IMPORT_COLUMNS.join(', ')}.`);
  // ponytail: 1000 rows per file, imported in this request. A background import is the upgrade if files get bigger.
  if (rows.length > 1000) go('/leads', 'At most 1000 rows per file. Split it into smaller files.');
  let added = 0, dup = 0;
  const errors: string[] = [];
  for (const [i, r] of rows.entries()) {
    const d = Object.fromEntries(cols.map((c, k) => [c, r[k] ?? '']).filter(([c]) => IMPORT_COLUMNS.includes(c)));
    const res = await createLead(d, u.id, null, true);
    if (res.error) errors.push(`Row ${i + 2}: ${res.error}`);
    else if (res.duplicate) dup++;
    else added++;
  }
  audit(u.id, 'leads.import', `${f.name}: ${added} added, ${dup} duplicates updated, ${errors.length} rejected`);
  const summary = `Imported ${added} new lead${added === 1 ? '' : 's'}, updated ${dup} duplicate${dup === 1 ? '' : 's'}.`;
  if (!errors.length) go('/leads', summary, 'ok');
  go('/leads', `${summary} ${errors.length} row${errors.length === 1 ? '' : 's'} not imported:\n${errors.slice(0, 25).join('\n')}${errors.length > 25 ? `\n…and ${errors.length - 25} more` : ''}`);
}

export async function updateLead(fd: FormData) {
  const u = await need(INTAKE_ROLES, '/leads');
  const id = Number(S(fd, 'id')), email = S(fd, 'email').toLowerCase();
  if (S(fd, 'industry') && !INDUSTRIES.includes(S(fd, 'industry'))) go(`/leads/${id}`, 'Pick an industry from the list.');
  if (!S(fd, 'name') || !S(fd, 'phone')) go(`/leads/${id}`, 'Name and phone are required.');
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) go(`/leads/${id}`, 'That email address does not look right.');
  run('update leads set name=?, phone=?, email=?, company=?, source=?, interest=?, segment=?, use_cases=?, website=?, demo_slug=?, requirements=?, industry=?, updated_at=? where id=?',
    S(fd, 'name'), S(fd, 'phone').replace(/[^\d+]/g, ''), email || null, S(fd, 'company') || null, S(fd, 'source') || null, S(fd, 'interest') || null, S(fd, 'segment') || null,
    fd.getAll('use_cases').join(', ') || null, S(fd, 'website') || null, S(fd, 'demo_slug') || null, S(fd, 'requirements') || null, S(fd, 'industry') || null, now(), id);
  log(id, 'system', 'Lead details updated', u.id);
  go(`/leads/${id}`, 'Saved.', 'ok');
}

export async function changeStatus(fd: FormData) {
  const u = await need(SALES_ROLES, `/leads/${Number(S(fd, 'id'))}`);
  const id = Number(S(fd, 'id'));
  const err = await setStatus(id, S(fd, 'status'), u.id, { lost_reason: S(fd, 'lost_reason'), nurture_date: S(fd, 'nurture_date'), demo_at: S(fd, 'demo_at'), note: S(fd, 'note') });
  if (err) go(`/leads/${id}`, err);
  const c = get<Row>('select id from clients where lead_id=?', id);
  go(c ? `/clients/${c.id}` : `/leads/${id}`, c ? 'Closed. Onboarding has started.' : 'Status updated.', 'ok');
}

export async function addNote(fd: FormData) {
  const u = await need(STAFF_ROLES);
  const id = Number(S(fd, 'id'));
  if (!get('select 1 from leads where id=?', id) || !canTouch(u, id)) go(u.role === 'dev' ? '/projects' : '/', 'Not found.');
  // "project" notes come from the build view and are the only notes developers and support see (sales notes may hold prices).
  const asked = S(fd, 'type');
  const type = (['call', 'project'].includes(asked) ? asked : null) ?? (PROJECT_VIEW_ROLES.includes(u.role) && ![...INTAKE_ROLES, ...ONBOARDING_ROLES].includes(u.role) ? 'project' : 'note');
  if (S(fd, 'body')) log(id, type, S(fd, 'body').slice(0, 5000), u.id);
  go(local(S(fd, 'back')) || `/leads/${id}`);
}

export async function rateQuality(fd: FormData) {
  const u = await need(SALES_ROLES, `/leads/${Number(S(fd, 'id'))}`);
  const id = Number(S(fd, 'id')), q = S(fd, 'quality');
  if (!QUALITY.includes(q) || !S(fd, 'reason')) go(`/leads/${id}`, 'Pick a rating and give a one-line reason.');
  run('update leads set quality=?, quality_reason=? where id=?', q, S(fd, 'reason'), id);
  log(id, 'system', `Lead quality: ${q}. ${S(fd, 'reason')}`, u.id);
  go(`/leads/${id}`, 'Rating saved.', 'ok');
}

/** SOP 1 step 5: log one personal call attempt on a No response lead. */
export async function logCallAttempt(fd: FormData) {
  const id = Number(S(fd, 'id'));
  const u = await need(SALES_ROLES, `/leads/${id}`);
  if (!PERSONAL_OUTCOMES.includes(S(fd, 'outcome'))) go(`/leads/${id}#status`, 'Pick how the call went.');
  const err = await personalAttempt(id, S(fd, 'outcome'), S(fd, 'note').slice(0, 1000), u.id);
  go(`/leads/${id}#status`, err ?? 'Call attempt logged.', err ? 'error' : 'ok');
}

export async function missedDemo(fd: FormData) {
  const u = await need(SALES_ROLES, `/leads/${Number(S(fd, 'id'))}`);
  const id = Number(S(fd, 'id'));
  const l = get<Row>('select * from leads where id=?', id);
  if (!l) go('/leads', 'Lead not found.');
  log(id, 'note', 'Lead did not attend the demo', u.id);
  await sendTemplate(l, 'L5');
  addTask(id, 'Missed demo: make one reschedule attempt', days(2));
  go(`/leads/${id}`, 'Missed-demo email handled.', 'ok');
}

export async function toggleDnc(fd: FormData) {
  const u = await need(SALES_ROLES, `/leads/${Number(S(fd, 'id'))}`);
  const id = Number(S(fd, 'id'));
  if (!get('select 1 from leads where id=?', id)) go('/leads', 'Lead not found.');
  run('update leads set do_not_contact=1-do_not_contact where id=?', id);
  const l = get<Row>('select do_not_contact from leads where id=?', id)!;
  if (l.do_not_contact) cancelJobs(id);
  log(id, 'system', l.do_not_contact ? 'Marked Do not contact. All calls and emails stopped.' : 'Do not contact removed.', u.id);
  go(`/leads/${id}`);
}

export async function doneTask(fd: FormData) {
  const u = await need(STAFF_ROLES);
  const t = get<Row>('select lead_id from tasks where id=?', Number(S(fd, 'id')));
  if (t && canTouch(u, t.lead_id)) run('update tasks set done_at=? where id=? and done_at is null', now(), Number(S(fd, 'id')));
  go(local(S(fd, 'back')) || '/');
}

export async function runJobs() {
  await need(STAFF_ROLES);
  const n = await runDueJobs();
  go('/', `${n} due job${n === 1 ? '' : 's'} run.`, 'ok');
}

// ---- Templates and users ----
export async function saveTemplate(fd: FormData) {
  const u = await need(SALES_ROLES, '/templates');
  const code = S(fd, 'code');
  if (!get('select 1 from email_templates where code=?', code)) go('/templates', 'Unknown template.');
  if (!S(fd, 'subject') || !S(fd, 'body')) go('/templates', 'Subject and body cannot be empty.');
  if (!/^(\d{1,3}(,\d{1,3})*)?$/.test(S(fd, 'followups'))) go('/templates', 'Follow-up days must look like 3,7.');
  run('update email_templates set prev_subject=subject, prev_body=body, subject=?, body=?, followups=?, updated_at=? where code=?', S(fd, 'subject'), String(fd.get('body')).trim(), S(fd, 'followups'), now(), code);
  audit(u.id, 'template.save', `${code}: subject "${S(fd, 'subject').slice(0, 120)}", follow-ups "${S(fd, 'followups')}"`);
  go('/templates', `${code} saved. The previous version is kept.`, 'ok');
}

/** A document template's wording. The previous version is kept, like email templates. */
export async function saveDocTemplate(fd: FormData) {
  const u = await need(SALES_ROLES, '/templates');
  const code = S(fd, 'code'), title = S(fd, 'title').slice(0, 120), body = String(fd.get('body') ?? '').trim().slice(0, 40000);
  if (!get('select 1 from doc_templates where code=?', code)) go('/templates', 'Unknown document.');
  if (!title || !body) go(`/templates#d-${code}`, 'Title and text cannot be empty.');
  run('update doc_templates set prev_body=body, title=?, body=?, updated_at=? where code=?', title, body, now(), code);
  audit(u.id, 'doc.save', `${code}: "${title}"`);
  go(`/templates#d-${code}`, `${title} saved. The previous version is kept.`, 'ok');
}

/** Admin: change what a user may do. Takes effect on their next click (the role is read on every request). */
export async function setRole(fd: FormData) {
  const u = await need(['admin'], '/users');
  const id = Number(S(fd, 'id')), role = S(fd, 'role');
  const t = get<Row>('select id, email, role from users where id=?', id);
  if (!t || !ROLES.includes(role)) go('/users#users', 'Pick a user and one of the roles in use.');
  if (t.role === role) go('/users#users');
  // An admin cannot demote themselves, so there is always at least one admin who can undo a mistake.
  if (t.id === u.id) go('/users#users', 'You cannot change your own role. Ask another admin.');
  run('update users set role=? where id=?', role, id);
  // Work named for them that the new role cannot do goes back to the team rather than sitting with someone locked out of it.
  if (role === 'dev') { run('update clients set owner_id=null where owner_id=?', id); run("update tasks set user_id=null where user_id=? and done_at is null and coalesce(step,'') not in ('build','deploy')", id); }
  audit(u.id, 'user.role', `${t.email}: ${t.role} -> ${role}`);
  go('/users#users', `${t.email} is now ${role}.`, 'ok');
}

export async function addUser(fd: FormData) {
  const u = await requireUser();
  if (u.role !== 'admin') go('/', 'Only an admin can manage users.');
  const email = S(fd, 'email').toLowerCase(), pw = S(fd, 'password');
  if (!S(fd, 'name') || !email || pw.length < 10 || !ROLES.includes(S(fd, 'role'))) go('/users', 'Name, email, a role and a password of at least 10 characters are required.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) go('/users', 'That email address does not look right.');
  if (get('select 1 from users where email=?', email)) go('/users', 'That email already has an account.');
  run('insert into users(email,name,role,password_hash,created_at) values(?,?,?,?,?)', email, S(fd, 'name'), S(fd, 'role'), hashPassword(pw), now());
  audit(u.id, 'user.add', `${email} as ${S(fd, 'role')}`);
  go('/users', 'User added.', 'ok');
}

export async function setPassword(fd: FormData) {
  const u = await requireUser();
  const id = Number(S(fd, 'id')), pw = S(fd, 'password');
  if (u.role !== 'admin' && u.id !== id) go('/', 'Only an admin can change another user\'s password.');
  if (pw.length < 10) go('/users', 'Passwords need at least 10 characters.');
  const target = get<Row>('select email from users where id=?', id);
  if (!target) go('/users', 'User not found.');
  run('update users set password_hash=? where id=?', hashPassword(pw), id);
  run('delete from sessions where user_id=? and token<>?', id, (await cookies()).get('sid')?.value ?? ''); // keep only the session making this change
  audit(u.id, 'user.password', u.id === id ? 'changed own password' : `reset the password of ${target.email}`);
  go('/users', 'Password changed.', 'ok');
}

// ---- Onboarding (SOP 2) ----
const client = (id: number) => get<Row>('select * from clients where id=?', id);
const leadOf = (c: Row) => get<Row>('select * from leads where id=?', c.lead_id)!;
/** Scope analysis and the ticket belong to the client's delivery lead. An admin can always step in; with no lead set, anyone on the team may. */
const ownsScope = (u: User, c: Row) => u.role === 'admin' || !c.owner_id || c.owner_id === u.id;
const notOwner = (c: Row) => `Scope analysis for this client is ${get<Row>('select name from users where id=?', c.owner_id)?.name ?? 'the delivery lead'}'s step. An admin can change the delivery lead on this page.`;
/**
 * Whose move is it? Each hand-over between scope, development, QA, vetting and delivery closes the previous step's task and
 * opens one for the person who acts next: the delivery lead, the developer, or (userId null) anyone on the team.
 */
function stepTask(c: Row, step: string, title: string, userId: number | null, due = days(1)) {
  run('update tasks set done_at=? where lead_id=? and step is not null and done_at is null', now(), c.lead_id);
  if (title) run('insert into tasks(lead_id,title,due_at,created_at,user_id,step) values(?,?,?,?,?,?)', c.lead_id, title, due.toISOString(), now(), userId, step);
}
/** Documents are the gate into scope work: once the quotation is accepted and both are signed, the client moves on by itself and the delivery lead is told. */
function scopeIfReady(clientId: number, leadId: number) {
  if (!run('update clients set stage=5 where id=? and stage=4 and nda_signed_at is not null and contract_signed_at is not null', clientId).changes) return false;
  log(leadId, 'onboarding', 'NDA and contract signed. Scope analysis started.');
  const c = client(clientId)!;
  stepTask(c, 'scope', 'Run the scope analysis and raise the Jira ticket', c.owner_id);
  return true;
}
/** Loads the client for an onboarding step and checks role, stage and (for a developer) that the project is theirs. */
async function at(fd: FormData, roles: readonly string[], ...stages: number[]) {
  const u = await requireUser();
  const dev = u.role === 'dev';
  if (!roles.includes(u.role)) go(dev ? '/projects' : '/', DENY); // before the lookup, so a refused role cannot probe which ids exist
  const c = client(Number(S(fd, 'id')));
  if (!c || (dev && c.assignee_id !== u.id)) return go(dev ? '/projects' : '/clients', 'Client not found.');
  const back = dev ? `/projects/${c.id}` : `/clients/${c.id}`;
  if (stages.length && !stages.includes(c.stage)) go(back, 'That step is not available at this stage.');
  return { u, c, l: leadOf(c), back };
}
/** Separation of duties is per person: whoever is assigned to the build, or handed it to QA, cannot check it. A reassign does not wash that out. */
const builtBy = (c: Row, u: User) => c.assignee_id === u.id || c.built_by === u.id;
const builderMsg = (c: Row, u: User, step: string) => `You ${c.built_by === u.id ? 'handed this build to QA' : 'are the developer on this build'}, so someone else has to ${step}. Sign in as another team member; reassigning the developer does not change this.`;
/** Project status changes are logged with who and when, like every other step. */
const setProject = (c: Row, status: string, by: number | null, extra = '') => {
  run('update clients set project_status=? where id=?', status, c.id);
  log(c.lead_id, 'onboarding', `Project status: ${projectStatus(c) || '-'} → ${status}${extra ? `. ${extra}` : ''}`, by);
};
// Compare-and-swap on the stage the caller checked, so a slow request cannot overwrite a newer stage.
const stage = (c: Row, n: number) => run('update clients set stage=? where id=? and stage=?', n, c.id, c.stage);

/** Extra receivers typed beside a Send button: checked, then kept on the lead so follow-ups and later emails reach the same people. */
function setCc(fd: FormData, l: Row, back: string) {
  if (!fd.has('cc')) return;
  const r = parseCc(S(fd, 'cc'));
  if ('error' in r) go(back, r.error);
  run('update leads set cc=? where id=?', (l.cc = r.cc || null), l.id);
}

export async function onboardingEmail(fd: FormData) {
  const { u, c, l, back } = await at(fd, ONBOARDING_ROLES, 1);
  if (S(fd, 'manual')) { stage(c, 2); log(l.id, 'onboarding', 'Onboarding email marked as sent by hand', u.id); go(back, 'Marked as sent.', 'ok'); }
  setCc(fd, l, back);
  const r = await sendTemplate(l, 'L8', { vars: { form_link: formLink(c.token) } });
  if (r?.status === 'sent') { stage(c, 2); go(back, 'Onboarding email sent.', 'ok'); }
  go(back, r?.status === 'logged' ? 'Email sending is not configured. Send the link yourself, then mark it as sent.' : 'The email could not be sent. Check the address.');
}

export async function toggleDoc(fd: FormData) {
  const { u, c, l, back } = await at(fd, ONBOARDING_ROLES, 1, 2, 3, 4); // documents are settled before scope work starts
  if (!['nda', 'contract'].includes(S(fd, 'doc'))) go(back, 'Unknown document.');
  const col = S(fd, 'doc') === 'nda' ? 'nda_signed_at' : 'contract_signed_at';
  if (col === 'contract_signed_at' && c.stage < 4) go(back, 'The contract is signed after the quotation is accepted.');
  run(`update clients set ${col}=case when ${col} is null then ? else null end where id=?`, now(), c.id);
  log(l.id, 'onboarding', `${col === 'nda_signed_at' ? 'NDA' : 'Contract'} ${c[col] ? 'unmarked' : 'marked as signed'}`, u.id);
  go(back, scopeIfReady(c.id, l.id) ? 'Both documents are signed. Scope analysis has started.' : null, 'ok');
}

/** Line items and tax from a quotation or invoice form. Blank qty means 1, blank price 0; anything else must be a finite number in range. */
function readItems(fd: FormData, back: string) {
  const d = fd.getAll('desc').map(String), qty = fd.getAll('qty').map((v) => String(v).trim()), price = fd.getAll('price').map((v) => String(v).trim());
  const items = d.map((desc, i) => ({ desc: desc.trim().slice(0, 500), qty: qty[i] ? Number(qty[i]) : 1, price: price[i] ? Number(price[i]) : 0 })).filter((i) => i.desc);
  const tax = Number(S(fd, 'tax_pct') || 0);
  if (!(tax >= 0 && tax <= 100)) go(back, 'Tax must be a number from 0 to 100.');
  if (items.length > 100) go(back, 'At most 100 lines.');
  if (items.some((i) => !(i.qty > 0 && i.qty < 1e6) || !(i.price >= 0 && i.price < 1e12))) go(back, 'Each quantity must be more than 0 and each price 0 or more.');
  return { items, tax };
}

/** A user who may be assigned a build: admin, team or dev (never a parked or unknown role). */
const isBuilder = (id: number) => get<Row>(`select id, name from users where id=? and role in (${DEV_ROLES.map(() => '?').join(',')})`, id, ...DEV_ROLES);

/** Upload the signed NDA or contract. Same file rules as the client's form; marks the document signed if it was not yet. */
export async function uploadDoc(fd: FormData) {
  const { u, c, l, back } = await at(fd, ONBOARDING_ROLES);
  const doc = S(fd, 'doc'), file = fd.get('file');
  if (!['nda', 'contract'].includes(doc)) go(back, 'Unknown document.');
  if (!(file instanceof File) || !file.size) go(`${back}#documents`, 'Choose the signed file.');
  const err = fileError(file);
  if (err) go(`${back}#documents`, err);
  if (doc === 'contract' && c.stage < 4) go(`${back}#documents`, 'The contract is signed after the quotation is accepted.');
  await storeUpload(c.id, doc, file);
  const col = doc === 'nda' ? 'nda_signed_at' : 'contract_signed_at';
  run(`update clients set ${col}=coalesce(${col}, ?) where id=?`, now(), c.id);
  log(l.id, 'documents', `Signed ${doc === 'nda' ? 'NDA' : 'contract'} uploaded: ${file.name.slice(0, 120)}`, u.id); // not "onboarding": developers see those
  go(`${back}#documents`, scopeIfReady(c.id, l.id) ? 'Uploaded. Both documents are signed, so scope analysis has started.' : 'Uploaded.', 'ok');
}

/** A new private link for the client; the old one stops working at once. Links never expire on their own (clients raise support issues on them). */
export async function regenerateLink(fd: FormData) {
  const { u, c, l, back } = await at(fd, ONBOARDING_ROLES);
  const slug = String(l.company ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'client';
  run('update clients set token=? where id=?', `${slug}-${randomBytes(12).toString('base64url')}`, c.id);
  log(l.id, 'onboarding', 'Client link regenerated; the old link no longer works.', u.id);
  audit(u.id, 'client.link', `regenerated the client link for ${l.company} (client ${c.id})`);
  go(`${back}#client-page`, 'New link created. Send it to the client; the old one no longer works.', 'ok');
}

const quote = (c: Row) => get<Row>('select * from quotations where client_id=? order by version desc limit 1', c.id)!;

/** Writes the draft quotation form. Shared by Save draft and Approve, so approving never ignores what is on screen. */
function saveQuoteEdits(fd: FormData, q: Row, back: string, leadId: number, userId: number) {
  const { items, tax } = readItems(fd, back);
  if (S(fd, 'valid_until') && !validLocal(S(fd, 'valid_until'))) go(back, 'The validity date does not look right.');
  run('update quotations set items=?, tax_pct=?, valid_until=?, payment_terms=?, timeline=? where id=?', JSON.stringify(items), tax, S(fd, 'valid_until') || null, (S(fd, 'payment_terms_other') || S(fd, 'payment_terms')).slice(0, 200) || null, (S(fd, 'timeline_other') || S(fd, 'timeline')).slice(0, 200) || null, q.id);
  // No amounts here: onboarding entries are shown to developers and support. The figures are on the quotation itself.
  log(leadId, 'onboarding', `Quotation v${q.version} draft edited (${items.length} line${items.length === 1 ? '' : 's'})`, userId);
}

export async function saveQuote(fd: FormData) {
  const { u, c, l, back } = await at(fd, ONBOARDING_ROLES, 3);
  const q = quote(c);
  if (q.status !== 'draft') go(back, 'Only a draft can be edited. Record "changes requested" to start a new version.');
  saveQuoteEdits(fd, q, back, l.id, u.id);
  go(back, 'Quotation saved.', 'ok');
}

export async function approveQuote(fd: FormData) {
  const { u, c, l, back } = await at(fd, APPROVER_ROLES, 3);
  const q = quote(c);
  if (!APPROVER_ROLES.includes(u.role)) go(back, 'Only Devvrat, Shivi or PJ can approve a quotation.');
  if (q.status !== 'draft') go(back, 'This version is already approved.');
  if (fd.has('valid_until')) { saveQuoteEdits(fd, q, back, l.id, u.id); Object.assign(q, quote(c)); }
  if (!JSON.parse(q.items).length || !q.valid_until) go(back, 'Add at least one line item and a validity date before approving.');
  // ponytail: one approver is enough. The SOP's open question is whether all three must approve.
  run("update quotations set status='approved', approved_by=?, approved_at=? where id=?", u.name, now(), q.id);
  log(l.id, 'onboarding', `Quotation v${q.version} approved`, u.id);
  go(back, 'Approved. You can now send it.', 'ok');
}

export async function sendQuote(fd: FormData) {
  const { u, c, l, back } = await at(fd, ONBOARDING_ROLES, 3);
  const q = quote(c);
  if (q.status !== 'approved') go(back, 'A quotation is sent only after approval.');
  const sent = () => { run("update quotations set status='sent', sent_at=? where id=?", now(), q.id); log(l.id, 'onboarding', `Quotation v${q.version} sent to the client`, u.id); };
  if (S(fd, 'manual')) { sent(); go(back, 'Marked as sent.', 'ok'); }
  setCc(fd, l, back);
  const r = await sendTemplate(l, 'Q1', { vars: { form_link: formLink(c.token) } });
  if (r?.status !== 'sent') go(back, r?.status === 'logged' ? 'Email sending is not configured. Send the link yourself, then mark it as sent.' : 'The email could not be sent.');
  sent();
  for (const d of [3, 7]) addJob('followup', l.id, days(d), { code: 'Q1' });
  go(back, 'Quotation sent.', 'ok');
}

/** Records the client's answer. Shared by the team's buttons and the client's own page. */
async function answerQuote(c: Row, answer: string, note: string, userId: number | null) {
  const q = quote(c), l = leadOf(c);
  if (!q || q.status !== 'sent' && !(answer === 'changes' && q.status === 'declined')) return 'There is no sent quotation to answer.';
  cancelJobs(l.id);
  if (answer === 'accepted') {
    run("update quotations set status='accepted' where id=?", q.id);
    stage(c, 4);
    log(l.id, 'onboarding', `Quotation v${q.version} accepted`, userId);
    ownerTask(l.id, 'Send the final contract for signature');
  } else if (answer === 'changes') {
    run("update quotations set status='changes' where id=?", q.id);
    run("insert into quotations(client_id,version,items,tax_pct,valid_until,payment_terms,timeline,created_at) values(?,?,?,?,?,?,?,?)", c.id, q.version + 1, q.items, q.tax_pct, q.valid_until, q.payment_terms, q.timeline, now());
    log(l.id, 'onboarding', `Changes requested on quotation v${q.version}${note ? `: ${note}` : ''}. Draft v${q.version + 1} created.`, userId);
    addTask(l.id, 'Revise the quotation and get it re-approved');
  } else if (answer === 'declined') {
    run("update quotations set status='declined' where id=?", q.id);
    log(l.id, 'onboarding', `Quotation v${q.version} declined${note ? `: ${note}` : ''}`, userId);
    addTask(l.id, 'Quotation declined: speak to the client', days(1));
  } else return 'Unknown answer.';
  return null;
}

export async function quoteAnswer(fd: FormData) {
  const { u, c, back } = await at(fd, ONBOARDING_ROLES, 3);
  go(back, await answerQuote(c, S(fd, 'answer'), S(fd, 'note'), u.id));
}

export async function startScope(fd: FormData) {
  const { u, c, l, back } = await at(fd, ONBOARDING_ROLES, 4);
  // Normally automatic (scopeIfReady); this is the manual way in for a client whose documents were signed before that existed.
  if (!c.nda_signed_at || !c.contract_signed_at) go(back, `Scope work starts only when the NDA and the contract are both signed. Still to sign: ${[!c.nda_signed_at && 'NDA', !c.contract_signed_at && 'contract'].filter(Boolean).join(' and ')}.`);
  if (!ownsScope(u, c)) go(back, notOwner(c));
  if (!scopeIfReady(c.id, l.id)) go(back);
  go(back, 'Scope analysis has started.', 'ok');
}

export async function saveScope(fd: FormData) {
  const { u, c, l, back } = await at(fd, ONBOARDING_ROLES, 5);
  if (!ownsScope(u, c)) go(back, notOwner(c));
  const scope = { in: S(fd, 'in'), out: S(fd, 'out'), assumptions: S(fd, 'assumptions'), client: S(fd, 'client'), criteria: S(fd, 'criteria') };
  const dev = Number(S(fd, 'assignee_id')) || null;
  if (dev && !isBuilder(dev)) go(back, 'Assign a developer (or another build role).');
  run('update clients set scope=?, due_date=?, assignee_id=? where id=?', JSON.stringify(scope), S(fd, 'due_date') || null, dev, c.id);
  if (!S(fd, 'ticket')) go(back, 'Scope saved.', 'ok');
  if (!scope.in || !scope.criteria || !validLocal(S(fd, 'due_date')) || !dev) go(back, 'The ticket needs what is in scope, acceptance criteria, a due date and an assignee.');
  if (advanceRequired() && !hasPayment(c.id)) go(back, 'Development starts after the first payment is recorded (the advance-payment rule is on in Settings).');
  const fresh = client(c.id)!;
  const text = ticketText(fresh, l, all<Row>("select filename from uploads where client_id=? and question like 'q%'", c.id));
  const j = await createJira(`${l.company}: AI voice agent`, text, fresh.due_date);
  if (j && 'error' in j) go(back, `Jira ticket not created. ${j.error}`);
  if (!run('update clients set ticket=?, jira_key=?, jira_url=?, stage=6, project_status=? where id=? and stage=5', text, j?.key ?? null, j?.url ?? null, 'Not started', c.id).changes) go(back);
  log(l.id, 'onboarding', j ? `Jira ticket ${j.key} created. Development started.` : 'Ticket text generated (Jira is not configured). Development started.', u.id);
  ownerTask(l.id, 'Walk the developer through the ticket before work starts');
  stepTask(c, 'build', 'Build the agent to the ticket, test it with real calls, then hand it to QA', dev, fresh.due_date ? new Date(fresh.due_date) : days(7));
  go(back, j ? `Jira ticket ${j.key} created.` : 'Jira is not configured. Copy the ticket text below into Jira.', 'ok');
}

/** Ready for QA: the developer hands the build over (stage 6 to 7). */
export async function toQa(fd: FormData) {
  const { u, c, l, back } = await at(fd, DEV_ROLES, 6);
  if (!['In development', 'Fixing'].includes(projectStatus(c))) go(back, 'Set the project to In development first. A blocked or not-started build cannot go to QA.');
  // The builder on record is the assigned developer, not whoever pressed the button for them.
  if (!run("update clients set stage=7, qa='[]', project_status='In QA', built_by=? where id=? and stage=6", c.assignee_id ?? u.id, c.id).changes) go(back);
  log(l.id, 'onboarding', `Ready for QA. Build handed to QA${S(fd, 'note') ? `: ${S(fd, 'note')}` : ''}`, u.id);
  stepTask(c, 'qa', `Run QA (round ${c.qa_rounds + 1}): all ${QA_CHECKS.length} checks with real calls`, c.owner_id && c.owner_id !== u.id && c.owner_id !== c.assignee_id ? c.owner_id : null);
  go(back);
}

/** The developer's own status moves (see DEV_MOVES in lib/sop.ts). */
export async function setProjectStatus(fd: FormData) {
  const to = S(fd, 'status'), move = DEV_MOVES[to];
  const { u, c, l, back } = await at(fd, DEV_ROLES, ...(move ? [move.stage] : [-1]));
  if (!move.from.includes(projectStatus(c))) go(back, `${to} cannot follow ${projectStatus(c)}.`);
  let extra = '';
  if (to === 'Blocked') {
    const on = S(fd, 'waiting_on'), why = S(fd, 'reason').slice(0, 1000);
    if (!['client', 'internal'].includes(on) || !why) go(back, 'Say why the work is blocked and whether it is waiting on the client or on us.');
    extra = `Waiting on ${on === 'client' ? 'the client' : 'us (internal)'}: ${why}`;
    run('update clients set blocked_reason=? where id=?', extra, c.id);
    addTask(l.id, `Project blocked. ${extra}`, days(1));
  }
  if (to === 'Live') {
    const live = S(fd, 'live_details').slice(0, 2000);
    if (!live) go(back, 'Add the production details the client will use (for example the live phone number or agent link).');
    run('update clients set live_details=? where id=?', live, c.id);
    extra = `Production details: ${live}`;
    stepTask(c, 'deliver', 'The agent is live: send the delivery pack and mark it delivered', c.owner_id && c.owner_id !== c.assignee_id && c.owner_id !== c.built_by ? c.owner_id : null);
  }
  if (to === 'In development') run('update clients set blocked_reason=null where id=?', c.id);
  setProject(c, to, u.id, extra);
  go(back, `Status set to ${to}.`, 'ok');
}

/** Reassign the developer, at any stage from scope (5) on. */
export async function reassign(fd: FormData) {
  const { u, c, l, back } = await at(fd, ASSIGN_ROLES, 5, 6, 7, 8, 9, 10);
  const to = isBuilder(Number(S(fd, 'assignee_id')) || 0);
  if (!to) go(back, 'Pick a developer (or another build role).');
  const from = c.assignee_id ? get<Row>('select name from users where id=?', c.assignee_id) : null;
  run('update clients set assignee_id=? where id=?', to.id, c.id);
  run("update tasks set user_id=? where lead_id=? and done_at is null and step in ('build','deploy')", to.id, c.lead_id);
  log(l.id, 'onboarding', `Developer reassigned: ${from?.name ?? 'nobody'} → ${to.name}`, u.id);
  go(back, `Assigned to ${to.name}.`, 'ok');
}

export async function qa(fd: FormData) {
  const { u, c, l, back } = await at(fd, ONBOARDING_ROLES, 7);
  if (builtBy(c, u)) go(back, builderMsg(c, u, 'run its QA'));
  if (!ownsScope(u, c)) go(back, notOwner(c).replace('Scope analysis', 'QA'));
  // Distinct, in-range indices only: a crafted request must not pass QA with check=0 repeated.
  const checked = [...new Set(fd.getAll('check').map(Number))].filter((i) => Number.isInteger(i) && i >= 0 && i < QA_CHECKS.length);
  run('update clients set qa=? where id=?', JSON.stringify(checked), c.id);
  const result = S(fd, 'result');
  if (result === 'pass') {
    if (checked.length < QA_CHECKS.length) go(back, 'Every check must pass before the build moves to vetting.');
    if (!stage(c, 8).changes) go(back);
    run("update clients set project_status='In vetting' where id=?", c.id);
    log(l.id, 'onboarding', `QA passed (round ${c.qa_rounds + 1})`, u.id);
    stepTask(c, 'vet', 'Vet the build: call the agent the way the client\'s customer would, then approve or send it back', null);
  }
  if (result === 'fail') {
    const failed = QA_CHECKS.filter((_, i) => !checked.includes(i));
    if (!failed.length) go(back, 'Untick the checks that failed before sending the build back.');
    if (!run("update clients set stage=6, qa_rounds=qa_rounds+1, project_status='Fixing' where id=? and stage=7", c.id).changes) go(back);
    stepTask(c, 'build', `QA failed (round ${c.qa_rounds + 1}): fix the failed checks and hand it back to QA`, c.assignee_id);
    log(l.id, 'onboarding', `QA failed (round ${c.qa_rounds + 1}). Back to development:\n- ${failed.join('\n- ')}${S(fd, 'note') ? `\n${S(fd, 'note')}` : ''}`, u.id);
  }
  go(back, result ? null : 'Checklist saved.', 'ok');
}

export async function vet(fd: FormData) {
  const { u, c, l, back } = await at(fd, APPROVER_ROLES, 8);
  if (builtBy(c, u)) go(back, builderMsg(c, u, 'vet it'));
  if (!APPROVER_ROLES.includes(u.role)) go(back, 'Only Devvrat, Shivi or PJ can vet a build.');
  if (S(fd, 'result') === 'approve') {
    if (!run("update clients set stage=9, vetted_by=?, vetted_at=?, project_status='Approved for delivery' where id=? and stage=8", u.name, now(), c.id).changes) go(back);
    log(l.id, 'onboarding', 'Vetting approved. Ready for delivery.', u.id);
    stepTask(c, 'deploy', 'Vetting approved: deploy to production and set the project Live', c.assignee_id);
  } else {
    if (!S(fd, 'note')) go(back, 'Say what needs fixing before sending the build back.');
    if (!run("update clients set stage=6, project_status='Fixing' where id=? and stage=8", c.id).changes) go(back);
    log(l.id, 'onboarding', `Vetting sent the build back to development: ${S(fd, 'note')}`, u.id);
    stepTask(c, 'build', 'Vetting sent the build back: fix it and hand it to QA again', c.assignee_id);
  }
  go(back);
}

export async function deliver(fd: FormData) {
  const { u, c, l, back } = await at(fd, ONBOARDING_ROLES, 9);
  if (builtBy(c, u)) go(back, builderMsg(c, u, 'mark it delivered'));
  if (projectStatus(c) !== 'Live') go(back, 'The developer marks the agent Live, with its production details, before it can be delivered.');
  setCc(fd, l, back); // before the stage moves: a mistyped address must not half-deliver
  if (!run("update clients set stage=10, delivered_at=?, project_status='Delivered' where id=? and stage=9", now(), c.id).changes) go(back);
  log(l.id, 'onboarding', 'Delivered to the client with the delivery pack.', u.id);
  stepTask(c, 'done', '', null); // closes the last step's task
  addJob('checkin', l.id, days(7), { title: 'Post-delivery check-in call (day 7)' });
  addJob('checkin', l.id, days(30), { title: 'Post-delivery check-in call (day 30)' });
  const r = await sendTemplate(l, 'D1', { vars: { live_details: c.live_details ?? '', form_link: formLink(c.token) } });
  go(back, `Marked as delivered. ${r?.status === 'sent' ? 'The delivery email went out.' : r?.status === 'logged' ? 'The delivery email is recorded (email sending is not configured).' : !r ? 'No delivery email: the client has no email address or is marked Do not contact.' : 'The delivery email could not be sent; see Emails.'} Check-ins are scheduled for day 7 and day 30.`, 'ok');
}

// ---- Finance ----
const invBack = (id: number) => `/finance/invoices/${id}`;
const invoice = (id: number) => invoices('where i.id=?', id)[0];

/** A draft invoice copied from the accepted quotation (items and tax, never retyped). */
export async function createInvoice(fd: FormData) {
  const u = await need(FINANCE_ROLES, '/finance');
  const c = client(Number(S(fd, 'id')));
  if (!c) go('/finance', 'Client not found.');
  const q = get<Row>("select * from quotations where client_id=? and status='accepted' order by version desc limit 1", c.id);
  if (!q) go(`/clients/${c.id}#invoices`, 'Invoices are created from the accepted quotation, and this client has none yet.');
  const draft = get<Row>("select id from invoices where client_id=? and status='Draft'", c.id);
  if (draft) go(invBack(draft.id), 'This client already has a draft invoice. Finish or edit that one.');
  // The buyer's billing details carry over from this client's last invoice, so they are typed once.
  const last = get<Row>('select bill_address, bill_tax_id, place_of_supply from invoices where client_id=? order by id desc limit 1', c.id);
  const id = Number(run('insert into invoices(client_id,items,tax_pct,created_by,created_at,bill_address,bill_tax_id,place_of_supply) values(?,?,?,?,?,?,?,?)', c.id, q.items, q.tax_pct, u.id, now(), last?.bill_address ?? null, last?.bill_tax_id ?? null, last?.place_of_supply ?? null).lastInsertRowid);
  log(c.lead_id, 'finance', `Draft invoice ${id} created from quotation v${q.version}`, u.id);
  go(invBack(id), 'Draft created from the accepted quotation. Adjust it if this is a part payment, set the due date, then send it.', 'ok');
}

/** Writes the draft form's items, tax and due date. Shared by Save draft and Mark as sent, so sending never ignores what is on screen. */
function saveInvoiceEdits(fd: FormData, inv: Row, userId: number) {
  const { items, tax } = readItems(fd, invBack(inv.id));
  if (S(fd, 'due_date') && !validLocal(S(fd, 'due_date'))) go(invBack(inv.id), 'The due date does not look right.');
  run("update invoices set items=?, tax_pct=?, due_date=?, bill_address=?, bill_tax_id=?, place_of_supply=? where id=? and status='Draft'", JSON.stringify(items), tax, S(fd, 'due_date') || null,
    S(fd, 'bill_address').slice(0, 500) || null, S(fd, 'bill_tax_id').slice(0, 40) || null, S(fd, 'place_of_supply').slice(0, 60) || null, inv.id);
  log(get<Row>('select lead_id from clients where id=?', inv.client_id)!.lead_id, 'finance', `Invoice ${inv.number} draft edited: total ${invoiceTotals(items, tax).total.toFixed(2)}`, userId);
}

export async function saveInvoice(fd: FormData) {
  const u = await need(FINANCE_ROLES, '/finance');
  const inv = invoice(Number(S(fd, 'id')));
  if (!inv) go('/finance', 'Invoice not found.');
  if (inv.status !== 'Draft') go(invBack(inv.id), 'A sent invoice cannot be edited.');
  saveInvoiceEdits(fd, inv, u.id);
  go(invBack(inv.id), 'Saved.', 'ok');
}

export async function sendInvoice(fd: FormData) {
  const u = await need(FINANCE_ROLES, '/finance');
  const inv = invoice(Number(S(fd, 'id')));
  if (!inv) go('/finance', 'Invoice not found.');
  const back = invBack(inv.id), missing = sellerMissing();
  if (inv.status !== 'Draft') go(back, 'This invoice has already been sent.');
  if (missing.length) go(back, `An admin must fill in the seller details in Settings first: ${missing.join(', ')}.`);
  // "Mark as sent" sits in the edit form: save what is on screen first, then send that.
  if (fd.has('due_date')) { saveInvoiceEdits(fd, inv, u.id); Object.assign(inv, invoice(inv.id)); }
  if (!inv.due_date) go(back, 'Set a due date before sending.');
  if (!(inv.total > 0)) go(back, 'The invoice total must be more than 0.');
  // All invoices for a client together may not exceed the accepted quotation (part invoices are fine).
  const q = get<Row>("select items, tax_pct from quotations where client_id=? and status='accepted' order by version desc limit 1", inv.client_id);
  const quoted = q ? invoiceTotals(JSON.parse(q.items), q.tax_pct).total : 0, already = invoices("where i.client_id=? and i.status<>'Draft'", inv.client_id).reduce((s, i) => s + i.total, 0);
  if (already + inv.total > quoted + 0.005) go(back, `This would invoice ${(already + inv.total).toFixed(2)} against an accepted quotation of ${quoted.toFixed(2)}. Reduce this invoice.`);
  // Numbers are given when an invoice is sent, so abandoned drafts leave no gaps in the issued sequence.
  // Next number in the year. The read and the write are synchronous, so two sends in this process cannot interleave; the unique
  // index (lib/db.ts) catches a second process, and then the next number is tried.
  const year = todayLocal().slice(0, 4);
  let number = '';
  for (let attempt = 0; attempt < 5 && !number; attempt++) {
    const n = (get<{ n: number | null }>("select max(cast(substr(number, 10) as integer)) n from invoices where number like ? and status<>'Draft'", `INV-${year}-%`)?.n ?? 0) + 1;
    try {
      if (!run("update invoices set status='Sent', sent_at=?, number=? where id=? and status='Draft'", now(), `INV-${year}-${String(n).padStart(4, '0')}`, inv.id).changes) go(back);
      number = `INV-${year}-${String(n).padStart(4, '0')}`;
    } catch (e) { if (!/UNIQUE/i.test(String(e))) throw e; }
  }
  if (!number) go(back, 'Could not give this invoice a number. Try again.');
  inv.number = number;
  log(get<Row>('select lead_id from clients where id=?', inv.client_id)!.lead_id, 'finance', `Invoice ${inv.number} marked as sent (total ${inv.total.toFixed(2)}, due ${inv.due_date})`, u.id);
  go(back, 'Marked as sent. Print or save it as PDF and email it to the client.', 'ok');
}

export async function addPayment(fd: FormData) {
  const u = await need(FINANCE_ROLES, '/finance');
  const inv = invoice(Number(S(fd, 'id')));
  if (!inv) go('/finance', 'Invoice not found.');
  const back = invBack(inv.id), amount = Number(S(fd, 'amount'));
  if (inv.status === 'Draft') go(back, 'Send the invoice before recording a payment.');
  if (!validLocal(S(fd, 'paid_on')) || S(fd, 'paid_on') > todayLocal()) go(back, 'Enter the date the payment arrived (not in the future).');
  if (!S(fd, 'method')) go(back, 'Say how it was paid.');
  const err = paymentError(amount, inv.balance);
  if (err) go(back, err);
  run('insert into payments(invoice_id,paid_on,amount,method,reference,created_by,created_at) values(?,?,?,?,?,?,?)', inv.id, S(fd, 'paid_on'), Math.round(amount * 100) / 100, S(fd, 'method').slice(0, 60), S(fd, 'reference').slice(0, 200) || null, u.id, now());
  log(get<Row>('select lead_id from clients where id=?', inv.client_id)!.lead_id, 'finance', `Payment of ${amount.toFixed(2)} recorded on invoice ${inv.number} (${S(fd, 'method').slice(0, 60)})`, u.id);
  go(back, 'Payment recorded.', 'ok');
}

export async function setCommissionPaid(fd: FormData) {
  const u = await need(FINANCE_ROLES, '/finance');
  const l = get<Row>('select id, partner_id, commission_paid_at from leads where id=? and partner_id is not null', Number(S(fd, 'id')));
  if (!l) go('/finance#commission', 'Not a partner lead.');
  run('update leads set commission_paid_at=? where id=?', l.commission_paid_at ? null : now(), l.id);
  audit(u.id, 'commission.paid', `lead ${l.id}: ${l.commission_paid_at ? 'marked unpaid' : 'marked paid'}`);
  go('/finance#commission');
}

// ---- Admin settings ----
/** Admin: who runs SOP 2 for this client (scope analysis, the ticket, QA hand-offs). Their open tasks for the client move with it. */
export async function setOwner(fd: FormData) {
  const u = await need(['admin'], '/clients');
  const c = client(Number(S(fd, 'id')));
  if (!c) go('/clients', 'Client not found.');
  const owner = Number(S(fd, 'owner_id')) || null, who = owner ? get<Row>("select name from users where id=? and role in ('admin','team')", owner) : null;
  if (owner && !who) go(`/clients/${c.id}`, 'The delivery lead must be an admin or team member.');
  run('update clients set owner_id=? where id=?', owner, c.id);
  run('update tasks set user_id=? where lead_id=? and done_at is null and user_id is ?', owner, c.lead_id, c.owner_id);
  log(c.lead_id, 'onboarding', `Delivery lead set to ${who?.name ?? 'anyone on the team'}`, u.id);
  audit(u.id, 'client.owner', `client ${c.id}: ${who?.name ?? 'none'}`);
  go(`/clients/${c.id}`, 'Delivery lead changed.', 'ok');
}

export async function saveSettings(fd: FormData) {
  const u = await need(['admin']);
  for (const [k] of [...SELLER_FIELDS, ...INVOICE_OPTIONAL, ...COMPANY_OPTIONAL]) saveSetting(k, S(fd, k).slice(0, 1000));
  saveSetting('advance_required', S(fd, 'advance_required') === '1' ? '1' : '0');
  const lead = Number(S(fd, 'delivery_lead_id')) || 0;
  if (lead && !get("select 1 from users where id=? and role in ('admin','team')", lead)) go('/users#settings', 'The delivery lead must be an admin or team member.');
  saveSetting('delivery_lead_id', lead ? String(lead) : '');
  // Clients still in onboarding with nobody named go to the new lead. Their existing tasks stay open to the whole team.
  if (lead) run('update clients set owner_id=? where owner_id is null and stage<10', lead);
  audit(u.id, 'settings.save', `seller details saved; advance payment before development: ${S(fd, 'advance_required') === '1' ? 'on' : 'off'}`);
  go('/users#settings', 'Settings saved.', 'ok');
}

export async function setCommissionRate(fd: FormData) {
  const u = await need(['admin']);
  const p = get<Row>("select id, email from users where id=? and role='partner'", Number(S(fd, 'id')));
  if (!p) go('/users', 'Not a partner.');
  const raw = S(fd, 'rate'), rate = raw === '' ? null : Number(raw);
  if (rate !== null && !(rate >= 0 && rate <= 100)) go('/users', 'The commission rate is a percentage from 0 to 100, or blank for none.');
  run('update users set commission_rate=? where id=?', rate, p.id);
  audit(u.id, 'partner.rate', `${p.email}: ${rate === null ? 'no rate' : rate + '%'}`);
  go('/users', 'Commission rate saved.', 'ok');
}

// ---- Support ----
const ticketBack = (id: number) => `/support/${id}`;
/** New scope is quoted separately (SOP): a new-requirement ticket becomes a task for sales. */
const quoteTask = (leadId: number, title: string) => addTask(leadId, `New requirement from a delivered client: quote it as new scope ("${title.slice(0, 120)}")`, days(1), 'team');

export async function createTicket(fd: FormData) {
  const u = await need(SUPPORT_ROLES, '/support');
  const c = client(Number(S(fd, 'id')));
  if (!c || c.stage !== 10) go('/support', 'Tickets are raised for delivered clients.');
  const title = S(fd, 'title').slice(0, 200), body = S(fd, 'description').slice(0, 5000), pr = S(fd, 'priority'), kind = S(fd, 'kind');
  if (!title || !body || !PRIORITIES.includes(pr) || !TICKET_KINDS.includes(kind)) go(`/support?client=${c.id}`, 'A ticket needs a title, a description, a priority and a type.');
  const id = Number(run('insert into tickets(client_id,title,description,priority,kind,raised_by,created_at,updated_at) values(?,?,?,?,?,?,?,?)', c.id, title, body, pr, kind, u.name, now(), now()).lastInsertRowid);
  log(c.lead_id, 'support', `Ticket #${id} opened (${pr}, ${kind}): ${title}`, u.id);
  if (kind === 'new requirement') quoteTask(c.lead_id, title);
  go(ticketBack(id), 'Ticket opened.', 'ok');
}

export async function updateTicket(fd: FormData) {
  const u = await need(SUPPORT_ROLES, '/support');
  const t = get<Row>('select t.*, c.lead_id from tickets t join clients c on c.id=t.client_id where t.id=?', Number(S(fd, 'id')));
  if (!t) go('/support', 'Ticket not found.');
  const st = S(fd, 'status'), pr = S(fd, 'priority'), kind = S(fd, 'kind'), who = Number(S(fd, 'assignee_id')) || null, note = S(fd, 'note').slice(0, 5000);
  if (!TICKET_STATUSES.includes(st) || !PRIORITIES.includes(pr) || !TICKET_KINDS.includes(kind)) go(ticketBack(t.id), 'Pick a status, priority and type from the lists.');
  if (who && !get("select 1 from users where id=? and role in ('admin','team','dev')", who)) go(ticketBack(t.id), 'Assign a team member or a developer.');
  run('update tickets set status=?, priority=?, kind=?, assignee_id=?, updated_at=? where id=?', st, pr, kind, who, now(), t.id);
  const changes = [st !== t.status && `status ${t.status} → ${st}`, pr !== t.priority && `priority ${pr}`, kind !== t.kind && `type ${kind}`, who !== t.assignee_id && 'reassigned'].filter(Boolean).join(', ');
  if (changes || note) log(t.lead_id, 'support', `Ticket #${t.id}${changes ? `: ${changes}` : ''}${note ? `\n${note}` : ''}`, u.id);
  if (kind === 'new requirement' && t.kind !== kind) quoteTask(t.lead_id, t.title);
  go(ticketBack(t.id), 'Ticket updated.', 'ok');
}

// ---- Partners (external) ----
export async function partnerLead(fd: FormData) {
  const u = await need(['partner'], '/partner');
  if (limited('partner:' + u.id, 30)) go('/partner', 'Too many submissions. Wait a minute.');
  const d = { name: S(fd, 'name'), phone: S(fd, 'phone'), email: S(fd, 'email'), company: S(fd, 'company'), interest: S(fd, 'interest'), notes: S(fd, 'notes'), source: `Partner: ${u.name}` };
  const r = await createLead(d, u.id, u.id, true);
  if (r.error) go('/partner', r.error);
  // Never reveal or link another lead: a duplicate only says we already know this contact.
  go('/partner', r.duplicate ? 'Thank you. This contact is already known to us, so it was not added as a new lead.' : 'Lead submitted. You can follow it below.', 'ok');
}

// ---- Public: the client's own page (no login; the unguessable token is the key) ----
const publicLimited = async () => limited('public:' + (await clientIp()), 30);

/** The client sends back a signed document from their link. It is filed on their record and the delivery lead checks it; it never marks anything signed by itself. */
export async function clientUpload(fd: FormData) {
  const token = S(fd, 'token'), back = `/onboarding/${encodeURIComponent(token)}`;
  if (await publicLimited()) redirect(`${back}?error=${encodeURIComponent('Too many requests. Wait a minute and try again.')}#documents`);
  const c = get<Row>('select * from clients where token=?', token);
  if (!c) redirect('/login');
  const code = S(fd, 'doc'), d = code === 'other' ? { code, title: 'Other document', from: 1 } : SIGNABLE().find((x) => x.code === code), file = fd.get('file');
  const fail = (m: string) => redirect(`${back}?error=${encodeURIComponent(m)}#documents`);
  if (!d || c.stage < d.from) return fail('Choose which document this is.');
  if (!(file instanceof File) || !file.size) return fail('Choose the signed file.');
  const err = fileError(file);
  if (err) return fail(err);
  // ponytail: at most 20 client uploads per record, so a leaked link cannot fill the disk. Raise it if a real client needs more.
  if (all("select 1 from uploads where client_id=? and question like 'client-%'", c.id).length >= 20) return fail('This page has reached its upload limit. Please email the file to your contact.');
  await storeUpload(c.id, `client-${code}`, file);
  log(c.lead_id, 'documents', `Client uploaded: ${d.title} (${file.name.slice(0, 120)})`);
  ownerTask(c.lead_id, `Client uploaded "${d.title}": check it${['nda', 'contract'].includes(code) ? ' and mark it signed' : ''}`, days(1));
  redirect(`${back}?ok=${encodeURIComponent('Received. Thank you, we will check it and confirm.')}#documents`);
}

export async function submitForm(fd: FormData) {
  const token = S(fd, 'token');
  if (await publicLimited()) redirect(`/onboarding/${encodeURIComponent(token)}?error=${encodeURIComponent('Too many requests. Wait a minute and try again.')}`);
  const c = get<Row>('select * from clients where token=?', token);
  if (!c) redirect('/login');
  const submit = S(fd, 'intent') === 'submit';
  const err = await saveForm(c, fd, submit);
  redirect(`/onboarding/${token}?${err ? 'error' : 'ok'}=${encodeURIComponent(err ?? (submit ? 'Thank you. We have your answers.' : 'Saved. You can come back to this link any time.'))}`);
}

/** A delivered client raises an issue from their private link. */
export async function raiseIssue(fd: FormData) {
  const token = S(fd, 'token'), back = `/onboarding/${encodeURIComponent(token)}`;
  if (await publicLimited()) redirect(`${back}?error=${encodeURIComponent('Too many requests. Wait a minute and try again.')}`);
  const c = get<Row>('select * from clients where token=?', token);
  if (!c) redirect('/login');
  const title = S(fd, 'title').slice(0, 200), body = S(fd, 'description').slice(0, 5000);
  if (c.stage !== 10) redirect(`${back}?error=${encodeURIComponent('Support requests open once your agent is delivered.')}`);
  if (!title || !body) redirect(`${back}?error=${encodeURIComponent('Give the issue a short title and describe it.')}#support`);
  if ((get<{ n: number }>("select count(*) n from tickets where client_id=? and raised_by='client' and created_at>?", c.id, new Date(Date.now() - 86400000).toISOString())?.n ?? 0) >= 20) redirect(`${back}?error=${encodeURIComponent('You have raised many issues today. We will be in touch.')}`);
  const id = Number(run("insert into tickets(client_id,title,description,raised_by,created_at,updated_at) values(?,?,?,'client',?,?)", c.id, title, body, now(), now()).lastInsertRowid);
  log(c.lead_id, 'support', `Ticket #${id} raised by the client: ${title}`);
  addTask(c.lead_id, `Client raised support ticket #${id}: ${title.slice(0, 120)}`, undefined, 'team');
  redirect(`${back}?ok=${encodeURIComponent(`Thank you. Your issue is ticket #${id}; you can follow it on this page.`)}#support`);
}

export async function clientQuoteAnswer(fd: FormData) {
  const token = S(fd, 'token');
  if (await publicLimited()) redirect(`/onboarding/${encodeURIComponent(token)}?error=${encodeURIComponent('Too many requests. Wait a minute and try again.')}`);
  const c = get<Row>('select * from clients where token=?', token);
  if (!c) redirect('/login');
  const answer = S(fd, 'answer') === 'accepted' ? 'accepted' : 'changes';
  if (answer === 'changes' && !S(fd, 'note')) redirect(`/onboarding/${token}?error=${encodeURIComponent('Tell us what you would like changed.')}`);
  const err = await answerQuote(c, answer, S(fd, 'note').slice(0, 2000), null);
  redirect(`/onboarding/${token}?${err ? 'error' : 'ok'}=${encodeURIComponent(err ?? 'Thank you. We have recorded your answer.')}`);
}
