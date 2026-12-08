import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth';
import { all, get } from '@/lib/db';
import type { Row } from '@/lib/engine';
import { invoiceTotals, invoices, sellerMissing, setting } from '@/lib/finance';
import { inWords, taxLines } from '@/lib/money';
import { money } from '@/components/quote';
import { FINANCE_ROLES } from '@/lib/sop';
import { fmtDate, todayLocal } from '@/lib/time';
import { addPayment, saveInvoice, sendInvoice } from '../../../../actions';
import { Logo, Notice } from '@/components/ui';
import { PrintButton } from '@/components/client';

/** The browser names a saved PDF after the page title: "Invoice INV-2026-0010 - GV.pdf", not "Tring Tring CRM.pdf". */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  await requireRole(FINANCE_ROLES);
  const inv = invoices('where i.id=?', Number((await params).id))[0];
  return { title: inv ? `Invoice ${inv.number} - ${inv.company}` : 'Invoice' };
}

/** One invoice: printable in the same style as the quotation and delivery pack, with its draft editor and payments. */
export default async function Invoice({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  await requireRole(FINANCE_ROLES); // the layout alone is not a guard
  const inv = invoices('where i.id=?', Number((await params).id))[0];
  if (!inv) notFound();
  const items: Row[] = JSON.parse(inv.items), t = invoiceTotals(items as any, inv.tax_pct);
  const pays = all<Row>('select * from payments where invoice_id=? order by paid_on, id', inv.id);
  const missing = sellerMissing(), draft = inv.status === 'Draft';
  const rows = draft ? [...items, {}, {}] : items;
  const buyer = get<Row>('select l.phone from clients c join leads l on l.id=c.lead_id where c.id=?', inv.client_id);
  const quote = get<Row>("select version, payment_terms from quotations where client_id=? and status='accepted' order by version desc limit 1", inv.client_id);
  const sac = setting('invoice_sac').trim(), terms = setting('invoice_terms').trim(), contact = setting('seller_contact').trim();
  const taxes = taxLines(t.tax, inv.tax_pct, setting('seller_state'), inv.place_of_supply);
  const taxed = inv.tax_pct > 0, cols = sac ? 6 : 5;
  const unset = (label: string) => <span className="muted noprint">({label} not set)</span>;
  return (
    <>
      <div className="head noprint">
        <div><p className="small muted"><Link href="/finance">Finance</Link> / {inv.number}</p><h1>Invoice {inv.number} <span className={`badge ${inv.state === 'Paid' ? 'green' : inv.state === 'Overdue' ? 'red' : inv.state === 'Draft' ? '' : 'amber'}`}>{inv.state}</span></h1></div>
        <div className="row"><Link className="btn" href={`/clients/${inv.client_id}#invoices`}>Client</Link><PrintButton primary={!draft} /></div>
      </div>
      <div className="noprint"><Notice sp={await searchParams} /></div>
      {draft && missing.length > 0 && <div className="notice error noprint">This invoice cannot be sent until an admin fills in the seller details in Users and settings: {missing.join(', ')}.</div>}

      {draft && <div className="card noprint">
        <h2>Edit draft</h2>
        <form action={saveInvoice}>
          <input type="hidden" name="id" value={inv.id} />
          <div className="scroll"><table className="lines">
            <thead><tr><th>Item</th><th>Qty</th><th>Unit price</th></tr></thead>
            <tbody>{rows.map((it, i) => (
              <tr key={i}>
                <td><input name="desc" defaultValue={it.desc ?? ''} aria-label={`Item ${i + 1} description`} maxLength={500} /></td>
                <td><input name="qty" type="number" min="0" step="any" defaultValue={it.qty ?? 1} aria-label={`Item ${i + 1} quantity`} /></td>
                <td><input name="price" type="number" min="0" step="any" defaultValue={it.price ?? ''} aria-label={`Item ${i + 1} unit price`} /></td>
              </tr>
            ))}</tbody>
          </table></div>
          <div className="fields" style={{ marginTop: 12 }}>
            <div className="field"><label htmlFor="tax_pct">Tax %</label><input id="tax_pct" name="tax_pct" type="number" min="0" max="100" step="any" defaultValue={inv.tax_pct} /></div>
            <div className="field"><label htmlFor="due_date">Due date (needed to send)</label><input id="due_date" name="due_date" type="date" defaultValue={inv.due_date ?? ''} /></div>
          </div>
          <h3>Bill to</h3>
          <p className="small muted">Printed under the client's name. These carry over to this client's next invoice.</p>
          <div className="field"><label htmlFor="bill_address">Billing address</label><textarea id="bill_address" name="bill_address" rows={2} maxLength={500} defaultValue={inv.bill_address ?? ''} /></div>
          <div className="fields">
            <div className="field"><label htmlFor="bill_tax_id">Client's tax registration no. (GSTIN)</label><input id="bill_tax_id" name="bill_tax_id" maxLength={40} defaultValue={inv.bill_tax_id ?? ''} /></div>
            <div className="field"><label htmlFor="place_of_supply">Place of supply (state)</label><input id="place_of_supply" name="place_of_supply" maxLength={60} defaultValue={inv.place_of_supply ?? ''} /></div>
          </div>
          <div className="row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <button className="btn">Save draft</button>
            {/* Same form: sending saves the items, tax and due date on screen first. */}
            <button className="btn primary" formAction={sendInvoice} disabled={missing.length > 0}>Mark as sent</button>
            <span className="small muted">Then print or save as PDF and email it to the client.</span>
          </div>
        </form>
      </div>}

      <article className="card doc invoice">
        {draft && <div className="stamp draft" aria-hidden="true">Draft</div>}
        {inv.state === 'Paid' && <div className="stamp paid" aria-hidden="true">Paid</div>}
        <header className="inv-head">
          <div>
            <Logo focusable={false} />
            <div className="inv-seller">
              <strong>{setting('seller_name') || unset('legal name')}</strong>
              <div className="pre">{setting('seller_address') || unset('address')}</div>
              {contact && <div className="pre">{contact}</div>}
              <div>{setting('seller_tax_id') ? <>Tax registration no.: {setting('seller_tax_id')}</> : unset('tax registration number')}</div>
            </div>
          </div>
          <div className="inv-title">
            <h2>{taxed ? 'Tax invoice' : 'Invoice'}</h2>
            <dl>
              <dt>Invoice no.</dt><dd>{inv.number}</dd>
              <dt>Invoice date</dt><dd>{inv.sent_at ? fmtDate(inv.sent_at) : 'Not issued'}</dd>
              <dt>Due date</dt><dd>{inv.due_date ? fmtDate(inv.due_date) : '-'}</dd>
              {quote?.payment_terms && <><dt>Payment terms</dt><dd>{quote.payment_terms}</dd></>}
              {quote && <><dt>Reference</dt><dd>Quotation Q-{inv.client_id}-v{quote.version}</dd></>}
              {inv.place_of_supply && <><dt>Place of supply</dt><dd>{inv.place_of_supply}</dd></>}
            </dl>
          </div>
        </header>

        <section className="inv-parties">
          <div>
            <h3>Bill to</h3>
            <strong>{inv.company}</strong>
            {inv.bill_address && <div className="pre">{inv.bill_address}</div>}
            <div>Attn: {inv.contact}</div>
            <div>{[inv.email, buyer?.phone].filter(Boolean).join(' · ')}</div>
            {inv.bill_tax_id && <div>Tax registration no.: {inv.bill_tax_id}</div>}
          </div>
          <div className="inv-due">
            <h3>{inv.state === 'Paid' ? 'Paid in full' : 'Amount due'}</h3>
            <div className="amount">₹ {money(inv.balance)}</div>
            {inv.state !== 'Paid' && inv.due_date && <div className="small">by {fmtDate(inv.due_date)}</div>}
          </div>
        </section>

        <table className="inv-lines">
          <thead><tr><th className="num">#</th><th>Description</th>{sac && <th>HSN/SAC</th>}<th className="num">Qty</th><th className="num">Rate (₹)</th><th className="num">Amount (₹)</th></tr></thead>
          <tbody>
            {items.map((i, k) => <tr key={k}><td className="num">{k + 1}</td><td>{i.desc}</td>{sac && <td>{sac}</td>}<td className="num">{i.qty}</td><td className="num">{money(i.price)}</td><td className="num">{money(i.qty * i.price)}</td></tr>)}
          </tbody>
          <tfoot>
            <tr><td colSpan={cols - 1} className="num">{taxed ? 'Taxable value' : 'Subtotal'}</td><td className="num">{money(t.sub)}</td></tr>
            {taxed && taxes.map(([label, amt]) => <tr key={label}><td colSpan={cols - 1} className="num">{label}</td><td className="num">{money(amt)}</td></tr>)}
            <tr className="total"><td colSpan={cols - 1} className="num">Total (₹)</td><td className="num">{money(t.total)}</td></tr>
            {inv.paid > 0 && <>
              <tr><td colSpan={cols - 1} className="num">Less: payments received</td><td className="num">{money(inv.paid)}</td></tr>
              <tr className="total"><td colSpan={cols - 1} className="num">Balance due (₹)</td><td className="num">{money(inv.balance)}</td></tr>
            </>}
          </tfoot>
        </table>
        <p className="inv-words"><span className="muted">Total in words:</span> {inWords(t.total)}</p>

        {pays.length > 0 && <section className="inv-block">
          <h3>Payments received</h3>
          <table className="inv-pays"><tbody>{pays.map((p) => <tr key={p.id}><td>{fmtDate(p.paid_on)}</td><td>{p.method}{p.reference && ` · ${p.reference}`}</td><td className="num">{money(p.amount)}</td></tr>)}</tbody></table>
        </section>}

        <section className="inv-foot">
          <div className="inv-block">
            <h3>Payment details</h3>
            <div className="pre">{setting('seller_bank') || unset('bank details')}</div>
            <div className="small muted" style={{ marginTop: 6 }}>Please quote {draft ? 'the invoice number' : inv.number} with your payment.</div>
          </div>
          <div className="inv-sign">
            <div>For {setting('seller_name') || 'the seller'}</div>
            <div className="line" />
            <div className="small muted">Authorised signatory</div>
          </div>
        </section>
        {terms && <section className="inv-block"><h3>Terms and notes</h3><div className="pre small">{terms}</div></section>}
        <p className="inv-note small muted">This is a computer-generated invoice.</p>
      </article>

      <div className="card noprint" id="payments">
        <h2>Payments ({pays.length})</h2>
        {pays.length > 0 && <table><tbody>{pays.map((p) => <tr key={p.id}><td className="nowrap">{p.paid_on}</td><td>{p.method}{p.reference && <span className="muted small"> · {p.reference}</span>}</td><td className="num">{money(p.amount)}</td></tr>)}</tbody></table>}
        {!draft && inv.balance > 0 && <form action={addPayment} style={{ marginTop: 12 }}>
          <input type="hidden" name="id" value={inv.id} />
          <div className="fields">
            <div className="field"><label htmlFor="paid_on">Date received</label><input id="paid_on" name="paid_on" type="date" required max={todayLocal()} /></div>
            <div className="field"><label htmlFor="amount">Amount (balance {money(inv.balance)})</label><input id="amount" name="amount" type="number" min="0.01" step="0.01" max={inv.balance} required /></div>
            <div className="field"><label htmlFor="method">Method</label><input id="method" name="method" required maxLength={60} placeholder="Bank transfer, UPI, cheque..." /></div>
            <div className="field"><label htmlFor="reference">Reference</label><input id="reference" name="reference" maxLength={200} /></div>
          </div>
          <button className="btn primary">Record payment</button>
        </form>}
        {draft && <p className="muted">Payments are recorded once the invoice is sent.</p>}
      </div>
    </>
  );
}
