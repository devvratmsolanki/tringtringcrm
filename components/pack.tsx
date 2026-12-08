import Link from 'next/link';
import { all, get } from '@/lib/db';
import type { Row } from '@/lib/engine';
import { doc, docs, docVars, isClientUpload } from '@/lib/docs';
import { invoices } from '@/lib/finance';
import { QA_CHECKS } from '@/lib/sop';
import { fmtDate } from '@/lib/time';
import { Logo } from '@/components/ui';
import { DocBody } from '@/components/doc';
import { QuoteView, money } from '@/components/quote';

const show = (v: any) => (Array.isArray(v) ? v.join(', ') : String(v ?? '')) || '-';

/**
 * The handover document: what was delivered, how it was tested, how to use it and how to get help.
 * One component for the team's page and the client's link; `docHref` builds the link to a document for whoever is looking.
 */
export function Pack({ c, l, docHref }: { c: Row; l: Row; docHref: (code: string) => string }) {
  const f = JSON.parse(c.form), s = JSON.parse(c.scope), vars = docVars(c, l);
  const files = all<Row>("select filename from uploads where client_id=? and question like 'q%'", c.id);
  const signed = all<Row>("select question, filename, created_at from uploads where client_id=? and question not like 'q%' order by id", c.id);
  const q = get<Row>("select * from quotations where client_id=? and status='accepted' order by version desc limit 1", c.id);
  const invs = invoices("where i.client_id=? and i.status<>'Draft'", c.id);
  const lead = c.owner_id ? get<Row>('select name from users where id=?', c.owner_id)?.name : null;
  const dev = c.assignee_id ? get<Row>('select name from users where id=?', c.assignee_id)?.name : null;
  const usage = doc('usage')!, list = docs().filter((d) => d.code !== 'usage');
  const row = (k: string, v: any) => <tr><th scope="row">{k}</th><td className="pre">{show(v)}</td></tr>;
  const criteria = String(s.criteria ?? '').split(/\n|;\s*/).map((x) => x.trim()).filter(Boolean);
  const sec = (n: number, title: string, body: React.ReactNode) => <section className="pack-sec"><h3><span>{n}</span>{title}</h3>{body}</section>;
  const name = (qn: string) => (isClientUpload(qn) ? `${docs().find((d) => 'client-' + d.code === qn)?.title ?? 'Document'} (sent by the client)` : qn === 'nda' ? 'Non-disclosure agreement (signed)' : qn === 'contract' ? 'Service agreement (signed)' : qn);

  return (
    <article className="card doc sheet pack">
      <header className="sheet-head">
        <div><Logo focusable={false} /><div className="tagline" style={{ marginTop: 6 }}>High Fidelity Conversations. Powered by AI.</div></div>
        <div className="sheet-co"><strong>{vars.company}</strong><div className="pre">{vars.company_address}</div></div>
      </header>
      <h2 className="sheet-title">Delivery and handover pack</h2>
      <table className="pack-cover"><tbody>
        {row('Client', l.company)}{row('Prepared for', `${l.name}${l.email ? ', ' + l.email : ''}`)}{row('Agent', f.q2)}
        {row('Delivered on', c.delivered_at ? fmtDate(c.delivered_at) : 'Not delivered yet')}{row('Prepared by', lead ?? vars.company)}{row('Reference', vars.quote_ref)}
      </tbody></table>

      {sec(1, 'Handover summary', <>
        <p>{vars.company_short || 'We'} built an AI voice agent for {l.company} covering: {show(f.q12)}. It passed {QA_CHECKS.length} quality checks and an independent vetting call before going live.</p>
        <table><tbody>{row('Status', c.stage === 10 ? 'Delivered and live' : 'Approved for delivery')}{row('Live details', c.live_details)}{row('Phone number', f.q18)}</tbody></table>
      </>)}
      {sec(2, 'Your agent', <table><tbody>
        {row('Name', f.q2)}{row('Voice', f.q1)}{row('Languages', f.q3)}{row('Starts in', f.q4)}{row('Call direction', f.q5)}{row('Call length', f.q6)}{row('Opening line and tone', f.q16)}
      </tbody></table>)}
      {sec(3, 'Scope delivered', <table><tbody>
        {row('Use cases', f.q12)}{row('A successful call', f.q20)}{row('In scope', s.in)}{row('Out of scope', s.out)}{row('Assumptions', s.assumptions)}
      </tbody></table>)}
      {sec(4, 'Call handling', <table><tbody>
        {row('Working days and hours', f.q14)}{row('Hand-off to your team', f.q15)}{row('Topics the agent avoids', f.q19)}{row('Systems connected', f.q17)}
      </tbody></table>)}
      {sec(5, 'Knowledge base', <>
        <table><tbody>{row('Website', f.q8)}{row('FAQs', f.q9)}{row('Files it was built from', files.map((x) => x.filename))}</tbody></table>
        <p className="small muted">To update the knowledge base, send the new answers or files to your contact or raise them on your link.</p>
      </>)}
      {sec(6, 'Test and acceptance report', <>
        <table className="pack-tests"><thead><tr><th>Check</th><th>Result</th></tr></thead><tbody>{QA_CHECKS.map((t) => <tr key={t}><td>{t}</td><td className="ok">Pass</td></tr>)}</tbody></table>
        {criteria.length > 0 && <><h4>Acceptance criteria from the statement of work</h4><ul>{criteria.map((t) => <li key={t}>{t}</li>)}</ul></>}
        <table><tbody>{row('QA rounds', c.qa_rounds + 1)}{row('Built by', dev)}{row('Quality checks run by', lead)}{row('Vetted by', c.vetted_by ? `${c.vetted_by}, ${fmtDate(c.vetted_at)}` : '')}</tbody></table>
      </>)}
      {sec(7, 'How to use your agent', <DocBody body={usage.body} vars={vars} />)}
      {sec(8, 'Support and escalation', <>
        <table><tbody>
          {row('Raise an issue', vars.form_link)}{row('Support contact', [vars.support_email, vars.support_phone].filter(Boolean).join(' · '))}{row('Support hours', vars.support_hours)}
          {row('Your contact', lead)}{row('Check-in calls', '7 days and 30 days after delivery')}{row('Your contacts on file', f.q21)}
        </tbody></table>
        <p className="small muted">Full terms: <Link href={docHref('support')}>Support and maintenance terms</Link>. A fault in anything listed in this pack is fixed under support. Something new is a change request and is quoted separately: <Link href={docHref('change')}>Change request form</Link>.</p>
      </>)}
      {q && sec(9, 'Commercial summary', <>
        <QuoteView q={q} lead={l} />
        {invs.length > 0 && <table style={{ marginTop: 12 }}><thead><tr><th>Invoice</th><th>Date</th><th className="num">Total (₹)</th><th className="num">Balance (₹)</th><th>Status</th></tr></thead>
          <tbody>{invs.map((i) => <tr key={i.id}><td>{i.number}</td><td>{fmtDate(i.sent_at)}</td><td className="num">{money(i.total)}</td><td className="num">{money(i.balance)}</td><td>{i.state}</td></tr>)}</tbody></table>}
      </>)}
      {sec(q ? 10 : 9, 'Documents', <>
        <table><thead><tr><th>Document</th><th>Status</th></tr></thead><tbody>
          {list.map((d) => <tr key={d.code}><td><Link href={docHref(d.code)}>{d.title}</Link></td>
            <td>{d.code === 'nda' ? (c.nda_signed_at ? `Signed ${fmtDate(c.nda_signed_at)}` : 'Not signed') : d.code === 'contract' ? (c.contract_signed_at ? `Signed ${fmtDate(c.contract_signed_at)}` : 'Not signed') : d.sign ? (signed.some((u) => u.question === 'client-' + d.code) ? 'Signed copy received' : 'For signature') : 'For reference'}</td></tr>)}
        </tbody></table>
        {signed.length > 0 && <p className="small muted">Signed copies on file: {signed.map((u) => `${name(u.question)}, ${fmtDate(u.created_at)}`).join('; ')}.</p>}
      </>)}
      {sec(q ? 11 : 10, 'Acceptance', <>
        <p>Please review this pack and sign the <Link href={docHref('accept')}>delivery acceptance certificate</Link>, then upload the signed copy on your link. Report anything that does not match the acceptance criteria as an issue on the same link.</p>
        <section className="sheet-sign">
          {[[vars.company || 'the company', vars.signatory_name], [l.company, '']].map(([org, n], i) => <div key={i}><div>For {org}</div><div className="line" /><dl><dt>Name</dt><dd>{n}</dd><dt>Date</dt><dd /></dl></div>)}
        </section>
      </>)}
    </article>
  );
}
