// Client documents: templates from the database, filled from the client record and Settings.
import { all, get } from './db';
import { formLink, type Row } from './engine';
import { DOC_DEFAULTS, type DocDef } from './doctemplates';
import { invoiceTotals } from './money';
import { fmtDate, todayLocal } from './time';

export type Doc = DocDef & { updated_at?: string };
const def = (code: string) => DOC_DEFAULTS.find((d) => d.code === code);
/** Every template, in process order, with the stored (edited) title and body. */
export function docs(): Doc[] {
  const stored = new Map(all<Row>('select * from doc_templates').map((r) => [r.code, r]));
  return DOC_DEFAULTS.map((d) => ({ ...d, title: stored.get(d.code)?.title ?? d.title, body: stored.get(d.code)?.body ?? d.body, updated_at: stored.get(d.code)?.updated_at }));
}
export const doc = (code: string) => (def(code) ? docs().find((d) => d.code === code)! : null);
/** Documents the client signs and sends back; "other" is the catch-all on the upload form. */
export const SIGNABLE = () => docs().filter((d) => d.sign);
export const isClientUpload = (question: string) => question.startsWith('client-');

const money = (n: number) => '₹ ' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const text = (v: any) => (Array.isArray(v) ? v.join(', ') : String(v ?? '').trim());
/** Every {name} a template may use. An empty value prints as a highlighted gap, so nothing goes out with a silent blank. */
export function docVars(c: Row, l: Row): Record<string, string> {
  const s = Object.fromEntries(all<Row>('select key, value from settings').map((r) => [r.key, r.value])) as Record<string, string>;
  const f = JSON.parse(c.form), sc = JSON.parse(c.scope);
  const q = get<Row>("select * from quotations where client_id=? and status in ('accepted','sent','approved') order by status='accepted' desc, version desc limit 1", c.id);
  const bill = get<Row>('select bill_address, bill_tax_id from invoices where client_id=? and bill_address is not null order by id desc limit 1', c.id);
  const lead = c.owner_id ? get<Row>('select name from users where id=?', c.owner_id)?.name : '';
  return {
    company: s.seller_name, company_short: s.company_short || s.seller_name, company_address: s.seller_address, company_tax_id: s.seller_tax_id,
    signatory_name: s.signatory_name, signatory_title: s.signatory_title, jurisdiction: s.jurisdiction,
    support_email: s.support_email, support_phone: s.support_phone, support_hours: s.support_hours, grievance_contact: s.grievance_contact,
    client_company: l.company, client_contact: l.name, client_email: l.email, client_phone: l.phone, client_address: bill?.bill_address, client_tax_id: bill?.bill_tax_id,
    date: fmtDate(todayLocal()), delivery_lead: lead, form_link: formLink(c.token),
    agent_name: f.q2, agent_voice: f.q1, languages: f.q3, call_direction: text(f.q5), working_hours: f.q14, handoff: f.q15, phone_number: f.q18, use_cases: text(f.q12),
    scope_in: sc.in, scope_out: sc.out, assumptions: sc.assumptions, client_to_provide: sc.client, acceptance_criteria: sc.criteria, due_date: c.due_date ? fmtDate(c.due_date) : '',
    quote_ref: q ? `Q-${c.id}-v${q.version}` : '', quote_total: q ? money(invoiceTotals(JSON.parse(q.items), q.tax_pct).total) : '', payment_terms: q?.payment_terms, timeline: q?.timeline,
    live_details: c.live_details, delivered_on: c.delivered_at ? fmtDate(c.delivered_at) : '', vetted_by: c.vetted_by,
  } as Record<string, string>;
}
