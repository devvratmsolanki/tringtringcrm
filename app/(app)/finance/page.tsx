import Link from 'next/link';
import { requireRole } from '@/lib/auth';
import { all } from '@/lib/db';
import type { Row } from '@/lib/engine';
import { invoices, r2 } from '@/lib/finance';
import { money } from '@/components/quote';
import { FINANCE_ROLES } from '@/lib/sop';
import { todayLocal } from '@/lib/time';
import { Notice } from '@/components/ui';

/** Finance home: what is owed, what is late and what came in this month. */
export default async function Finance({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  await requireRole(FINANCE_ROLES); // the layout alone is not a guard
  const inv = invoices();
  const open = inv.filter((i) => ['Sent', 'Partly paid', 'Overdue'].includes(i.state));
  const overdue = open.filter((i) => i.state === 'Overdue').sort((a, b) => (a.due_date < b.due_date ? -1 : 1));
  const month = todayLocal().slice(0, 7);
  const paid = all<Row>("select p.*, i.number, i.id inv_id, l.company from payments p join invoices i on i.id=p.invoice_id join clients c on c.id=i.client_id join leads l on l.id=c.lead_id where substr(p.paid_on,1,7)=? order by p.paid_on desc", month);
  const ready = all<Row>("select c.id, l.company, (select count(*) from invoices where client_id=c.id) n from clients c join leads l on l.id=c.lead_id where exists (select 1 from quotations where client_id=c.id and status='accepted') order by l.company");
  return (
    <>
      <div className="head"><div><h1>Finance</h1><p className="muted">Invoices are drafted from the accepted quotation. Status is worked out from the due date and payments.</p></div></div>
      <Notice sp={await searchParams} />
      <div className="grid g4">
        <div className="card tile"><div className="muted small">Outstanding</div><div className="stat">{money(r2(open.reduce((s, i) => s + i.balance, 0)))}</div></div>
        <a className="card tile" href="#overdue"><div className="muted small">Overdue invoices</div><div className="stat">{overdue.length}</div></a>
        <a className="card tile" href="#received"><div className="muted small">Received this month</div><div className="stat">{money(r2(paid.reduce((s, p) => s + p.amount, 0)))}</div></a>
        <a className="card tile" href="#invoices"><div className="muted small">Invoices</div><div className="stat">{inv.length}</div></a>
      </div>

      <div className="card" id="overdue">
        <h2>Overdue, oldest first ({overdue.length})</h2>
        {overdue.length === 0 ? <p className="muted">Nothing overdue.</p> : <div className="scroll"><table><thead><tr><th>Invoice</th><th>Client</th><th>Due</th><th className="num">Balance</th></tr></thead>
          <tbody>{overdue.map((i) => <tr key={i.id}><td><Link href={`/finance/invoices/${i.id}`}>{i.number}</Link></td><td>{i.company}</td><td><span className="badge red">{i.due_date}</span></td><td className="num">{money(i.balance)}</td></tr>)}</tbody></table></div>}
      </div>

      <div className="card" id="received">
        <h2>Payments received in {month} ({paid.length})</h2>
        {paid.length === 0 ? <p className="muted">None yet this month.</p> : <div className="scroll"><table><thead><tr><th>Date</th><th>Client</th><th>Invoice</th><th>Method</th><th className="num">Amount</th></tr></thead>
          <tbody>{paid.map((p) => <tr key={p.id}><td className="nowrap">{p.paid_on}</td><td>{p.company}</td><td><Link href={`/finance/invoices/${p.inv_id}`}>{p.number}</Link></td><td>{p.method}{p.reference && <span className="muted small"> · {p.reference}</span>}</td><td className="num">{money(p.amount)}</td></tr>)}</tbody></table></div>}
      </div>

      <div className="card" id="invoices">
        <h2>All invoices</h2>
        {inv.length === 0 ? <p className="muted">No invoices yet. Create one from a client below.</p> : <div className="scroll"><table><thead><tr><th>Invoice</th><th>Client</th><th>Status</th><th>Due</th><th className="num">Total</th><th className="num">Balance</th></tr></thead>
          <tbody>{inv.map((i) => <tr key={i.id}><td><Link href={`/finance/invoices/${i.id}`}>{i.number}</Link></td><td>{i.company}</td><td><span className={`badge ${i.state === 'Paid' ? 'green' : i.state === 'Overdue' ? 'red' : i.state === 'Draft' ? '' : 'amber'}`}>{i.state}</span></td><td className="nowrap">{i.due_date ?? '-'}</td><td className="num">{money(i.total)}</td><td className="num">{money(i.balance)}</td></tr>)}</tbody></table></div>}
        <h3>Clients with an accepted quotation</h3>
        {ready.length === 0 ? <p className="muted">None yet.</p> : <ul>{ready.map((c) => <li key={c.id}><Link href={`/clients/${c.id}#invoices`}>{c.company}</Link> <span className="small muted">· {c.n} invoice{c.n === 1 ? '' : 's'}</span></li>)}</ul>}
      </div>

    </>
  );
}
