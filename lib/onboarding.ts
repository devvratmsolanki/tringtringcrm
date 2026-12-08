// SOP 2 helpers: the requirements form, uploads, the Jira ticket.
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { DATA_DIR, get, run, now } from './db';
import { sendMail } from './mail';
import { addTask, appUrl, log, ownerTask, type Row } from './engine';
import { FORM, formProblems, missingAnswers } from './sop';
import { todayLocal } from './time';

const ALLOWED = /\.(pdf|docx?|txt|csv|xlsx?|pptx?|png|jpe?g|mp3|wav|m4a|ogg|mp4)$/i;
const MAX_FILE = 25 * 1024 * 1024; // ponytail: 25 MB per file through the form. Larger recordings need a direct-to-storage upload.

/** Why this upload is refused, or null. Same rules for the client's form and the team's signed documents. */
export const fileError = (f: File) => (!ALLOWED.test(f.name) ? `"${f.name}" is not a file type we accept.` : f.size > MAX_FILE ? `"${f.name}" is larger than 25 MB.` : null);

/** Writes a checked upload under uploads/<client>/ with a random name and records it. */
export async function storeUpload(clientId: number, question: string, f: File) {
  const dir = path.join(DATA_DIR, 'uploads', String(clientId));
  fs.mkdirSync(dir, { recursive: true });
  const stored = path.join(dir, randomBytes(8).toString('hex') + path.extname(f.name).toLowerCase());
  fs.writeFileSync(stored, Buffer.from(await f.arrayBuffer()));
  return Number(run('insert into uploads(client_id,question,filename,path,created_at) values(?,?,?,?,?)', clientId, question, path.basename(f.name).replace(/[\x00-\x1f]/g, ' ').slice(0, 200), stored, now()).lastInsertRowid);
}

/** Reads the public form's fields. Text answers go to `form`; files are saved to disk. Returns an error or null. */
export async function saveForm(client: Row, fd: FormData, submit: boolean): Promise<string | null> {
  if (client.form_submitted_at) return 'This form has already been submitted. Contact us to change an answer.';
  const form: Row = {};
  const read = (id: string, type: string, options?: string[]) => {
    if (type === 'checks') return fd.getAll(id).map(String).filter((v) => options!.includes(v));
    const v = String(fd.get(id) ?? '').trim().slice(0, 5000);
    return type === 'choice' && v && !options!.includes(v) ? '' : v;
  };
  for (const q of FORM) {
    if (q.type === 'file') continue;
    if (q.parts) { for (const p of q.parts) form[p.id] = read(p.id, p.type, p.options); form[q.id] = q.sum!(form); }
    else form[q.id] = read(q.id, q.type, q.options);
  }
  // Typed answers are saved first and every file is checked before any is written,
  // so one bad file neither loses the answers nor leaves half the files stored.
  if (!run('update clients set form=? where id=? and form_submitted_at is null', JSON.stringify(form), client.id).changes) return 'This form has already been submitted. Contact us to change an answer.';
  const files = FORM.filter((q) => q.type === 'file').flatMap((q) => fd.getAll(q.id).filter((f): f is File => f instanceof File && f.size > 0).map((f) => ({ q, f })));
  for (const { f } of files) { const err = fileError(f); if (err) return `${err} Your typed answers are saved.`; }
  for (const { q, f } of files) await storeUpload(client.id, q.id, f);
  const wrong = formProblems(form, todayLocal());
  // One line per item: Notice renders the lines after the first as a list.
  if (!submit) return wrong.length ? ['Saved, but please correct these before you submit:', ...wrong].join('\n') : null;

  const missing = missingAnswers(form);
  if (missing.length || wrong.length) return ['Saved, not submitted yet. Please complete or correct:', ...missing.map((q) => `${q.label}: still needed`), ...wrong].join('\n');
  // Compare-and-swap: two submits racing past the check above must not create two v1 quotations.
  if (!run('update clients set form_submitted_at=?, stage=3 where id=? and form_submitted_at is null', now(), client.id).changes) return null;
  run("insert into quotations(client_id,version,items,created_at) values(?,1,'[]',?)", client.id, now());
  const l = get<Row>('select * from leads where id=?', client.lead_id)!;
  log(l.id, 'onboarding', 'Requirements form submitted. Quotation draft created.');
  ownerTask(l.id, 'Check the requirements form for unclear answers', new Date(Date.now() + 86400000));
  addTask(l.id, 'Price and approve the quotation draft');
  if (l.email) {
    const body = `Hi ${l.name.split(' ')[0]},\n\nWe have your answers. Here is a copy.\n\n${answersText(form)}\n\nYour quotation comes next.\n\nTring Tring`;
    const r = await sendMail(l.email, 'We received your requirements', body, l.cc);
    run('insert into emails(lead_id,code,to_addr,subject,body,status,error,created_at) values(?,?,?,?,?,?,?,?)', l.id, 'FORM', l.email + (l.cc ? `, cc ${l.cc}` : ''), 'We received your requirements', body, r.status, r.error ?? null, now());
  }
  return null;
}

const show = (v: any) => (Array.isArray(v) ? v.join(', ') : String(v ?? '')) || '-';
export const answersText = (form: Row) => FORM.filter((q) => q.type !== 'file').map((q) => `${q.label}: ${show(form[q.id])}`).join('\n');

/** The Jira ticket body, generated from the client record so nothing is retyped. */
export function ticketText(c: Row, l: Row, files: Row[]) {
  const f = JSON.parse(c.form), s = JSON.parse(c.scope);
  const a = (id: string) => show(f[id]);
  return [
    `Client: ${l.company} (${l.name}, ${l.email}, ${l.phone})`,
    `CRM record: ${appUrl()}/clients/${c.id}`,
    `Industry: ${l.industry || '-'}`,
    `Due date: ${c.due_date || '-'}`,
    `\nAGENT SETUP\nVoice: ${a('q1')}\nName: ${a('q2')}\nLanguages: ${a('q3')}\nStarts in: ${a('q4')}\nDirection: ${a('q5')}\nCall length: ${a('q6')}`,
    `\nUSE CASES\n${a('q12')}\nSuccess means: ${a('q20')}\nExpected calls: ${a('q13')}`,
    `\nKNOWLEDGE BASE\nWebsite: ${a('q8')}\nFAQs: ${a('q9')}\nFiles: ${files.map((u) => u.filename).join(', ') || 'none'} (download from the CRM record)`,
    `\nCALL HANDLING\nHours: ${a('q14')}\nHand-off: ${a('q15')}\nOpening line and tone: ${a('q16')}\nTopics to avoid: ${a('q19')}`,
    `\nINTEGRATIONS\nSystems: ${a('q17')}\nPhone number: ${a('q18')}`,
    `\nSCOPE NOTE\nIn scope: ${s.in || '-'}\nOut of scope: ${s.out || '-'}\nAssumptions: ${s.assumptions || '-'}\nClient still to provide: ${s.client || '-'}`,
    `\nACCEPTANCE CRITERIA\n${s.criteria || '-'}`,
  ].join('\n');
}

/** Creates the Jira issue when Jira is configured. Returns null when it is not, so the ticket text can be copied by hand. */
export async function createJira(summary: string, description: string, due?: string): Promise<{ key: string; url: string } | { error: string } | null> {
  const { JIRA_BASE_URL: base, JIRA_EMAIL: email, JIRA_API_TOKEN: token, JIRA_PROJECT_KEY: project } = process.env;
  if (!base || !email || !token || !project) return null;
  try {
    const res = await fetch(`${base.replace(/\/$/, '')}/rest/api/2/issue`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Basic ' + Buffer.from(`${email}:${token}`).toString('base64') },
      body: JSON.stringify({ fields: { project: { key: project }, summary, description, issuetype: { name: process.env.JIRA_ISSUE_TYPE || 'Task' }, ...(due ? { duedate: due } : {}) } }),
      signal: AbortSignal.timeout(15000),
    });
    const j = await res.json();
    if (!res.ok) return { error: `Jira answered ${res.status}: ${JSON.stringify(j.errors ?? j.errorMessages ?? j).slice(0, 300)}` };
    return { key: j.key, url: `${base.replace(/\/$/, '')}/browse/${j.key}` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
