import type { Row } from '@/lib/engine';

export const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function totals(q: Row) {
  const items: { desc: string; qty: number; price: number }[] = JSON.parse(q.items);
  const sub = items.reduce((s, i) => s + i.qty * i.price, 0), tax = (sub * q.tax_pct) / 100;
  return { items, sub, tax, total: sub + tax };
}

/** Read-only quotation, shared by the team view, the client's page and the delivery pack. */
export function QuoteView({ q, lead }: { q: Row; lead: Row }) {
  const t = totals(q);
  return (
    <div>
      <div className="spread"><strong>Quotation Q-{q.client_id}-v{q.version}</strong><span className="muted">Valid until {q.valid_until ?? '-'}</span></div>
      <p className="muted">For {lead.company} · {lead.name}</p>
      <div className="scroll"><table>
        <thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Unit price</th><th className="num">Amount</th></tr></thead>
        <tbody>
          {t.items.map((i, k) => <tr key={k}><td>{i.desc}</td><td className="num">{i.qty}</td><td className="num">{money(i.price)}</td><td className="num">{money(i.qty * i.price)}</td></tr>)}
          <tr><td colSpan={3} className="num">Subtotal</td><td className="num">{money(t.sub)}</td></tr>
          <tr><td colSpan={3} className="num">Tax ({q.tax_pct}%)</td><td className="num">{money(t.tax)}</td></tr>
          <tr><td colSpan={3} className="num"><strong>Total</strong></td><td className="num"><strong>{money(t.total)}</strong></td></tr>
        </tbody>
      </table></div>
      {q.timeline && <p><strong>Delivery timeline:</strong> {q.timeline}</p>}
      {q.payment_terms && <p><strong>Payment terms:</strong> {q.payment_terms}</p>}
      {q.approved_by && <p className="muted small">Approved by {q.approved_by}</p>}
    </div>
  );
}
