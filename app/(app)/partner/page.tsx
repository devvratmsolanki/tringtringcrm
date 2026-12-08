import { requireRole } from '@/lib/auth';
import { all, get } from '@/lib/db';
import type { Row } from '@/lib/engine';
import { commission } from '@/lib/finance';
import { money, totals } from '@/components/quote';
import { PARTNER_STAGE } from '@/lib/sop';
import { fmtDate } from '@/lib/time';
import { partnerLead } from '../../actions';
import { Notice } from '@/components/ui';

/**
 * A partner's whole world: a form to submit leads and the leads they submitted, nothing else.
 * Isolation: every query here is scoped to partner_id = the signed-in user, and only these columns are read.
 */
export default async function Partner({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const u = await requireRole(['partner']); // the layout alone is not a guard
  const rate = get<Row>('select commission_rate from users where id=?', u.id)?.commission_rate ?? null;
  const leads = all<Row>(
    `select l.id, l.company, l.name, l.status, l.created_at, l.updated_at, l.commission_paid_at,
            (select q.items from quotations q join clients c on c.id=q.client_id where c.lead_id=l.id and q.status='accepted' order by q.version desc limit 1) items
     from leads l where l.partner_id=? order by l.id desc`, u.id);
  return (
    <>
      <div className="head"><div><h1>My leads</h1><p className="muted">Introduce a business to Tring Tring and follow its progress here.</p></div></div>
      <Notice sp={await searchParams} />
      <details className="card" open={leads.length === 0}>
        <summary>Submit a lead</summary>
        <form action={partnerLead}>
          <div className="fields">
            <div className="field"><label htmlFor="name">Contact name</label><input id="name" name="name" required maxLength={200} /></div>
            <div className="field"><label htmlFor="phone">Phone, with country code</label><input id="phone" name="phone" type="tel" required maxLength={40} placeholder="+91..." /></div>
            <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" maxLength={254} /></div>
            <div className="field"><label htmlFor="company">Company</label><input id="company" name="company" maxLength={500} /></div>
          </div>
          <div className="field"><label htmlFor="interest">What they are looking for</label><input id="interest" name="interest" maxLength={500} /></div>
          <div className="field"><label htmlFor="notes">Anything else we should know</label><textarea id="notes" name="notes" maxLength={5000} /></div>
          <button className="btn primary">Submit lead</button>
        </form>
      </details>
      <div className="card">
        <h2>Leads you submitted ({leads.length})</h2>
        {rate === null && <p className="small muted">No commission rate has been agreed for your account yet.</p>}
        {leads.length === 0 ? <p className="muted">None yet.</p> : (
          <div className="scroll"><table>
            <thead><tr><th>Company</th><th>Contact</th><th>Stage</th><th>Submitted</th><th>Last update</th>{rate !== null && <th className="num">Commission</th>}</tr></thead>
            <tbody>{leads.map((l) => {
              const c = l.items ? commission(rate, totals({ items: l.items, tax_pct: 0 }).sub) : null;
              const stage = PARTNER_STAGE[l.status] ?? 'Received';
              return (
                <tr key={l.id}>
                  <td>{l.company ?? '-'}</td><td>{l.name}</td>
                  <td><span className={`badge ${stage === 'Won' ? 'green' : stage === 'Not proceeding' ? 'red' : ''}`}>{stage}</span></td>
                  <td className="nowrap">{fmtDate(l.created_at)}</td><td className="nowrap">{fmtDate(l.updated_at)}</td>
                  {rate !== null && <td className="num">{c === null ? '-' : <>{money(c)} <span className={`badge ${l.commission_paid_at ? 'green' : 'amber'}`}>{l.commission_paid_at ? 'paid' : 'unpaid'}</span></>}</td>}
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
