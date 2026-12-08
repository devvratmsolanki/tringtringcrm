// Pure money rules for invoices, payments and commission (tested in money.test.ts, no database).

export type Item = { desc: string; qty: number; price: number };
export const r2 = (n: number) => Math.round(n * 100) / 100; // money is compared in whole paise/cents
export function invoiceTotals(items: Item[], taxPct: number) {
  const sub = r2(items.reduce((s, i) => s + i.qty * i.price, 0)), tax = r2((sub * taxPct) / 100);
  return { sub, tax, total: r2(sub + tax) };
}

/** Derived, never set by hand: Draft until sent; then Paid, Overdue (past due with a balance), Partly paid or Sent. */
export function invoiceStatus(inv: { status: string; due_date?: string | null }, total: number, paid: number, today = new Date().toISOString().slice(0, 10)) {
  if (inv.status === 'Draft') return 'Draft';
  if (r2(paid) >= r2(total)) return 'Paid';
  if (inv.due_date && inv.due_date < today) return 'Overdue';
  return paid > 0 ? 'Partly paid' : 'Sent';
}

/** Error message for a payment, or null. It must be positive and no more than the balance. */
export function paymentError(amount: number, balance: number) {
  if (!Number.isFinite(amount) || r2(amount) <= 0) return 'The amount must be more than 0.';
  if (r2(amount) > r2(balance)) return `The amount is more than the balance (${r2(balance).toFixed(2)}).`;
  return null;
}

/** Commission on the accepted total before tax. No rate set means no commission, never a default. */
export const commission = (rate: number | null | undefined, subtotal: number) => (rate == null ? null : r2((subtotal * rate) / 100));


const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const below1000 = (n: number): string => [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : '', n % 100 < 20 ? ONES[n % 100] : [TENS[Math.floor((n % 100) / 10)], ONES[n % 10]].filter(Boolean).join('-')].filter(Boolean).join(' ');
const words = (n: number): string => {
  const parts: [number, string][] = [[Math.floor(n / 1e7), 'Crore'], [Math.floor(n / 1e5) % 100, 'Lakh'], [Math.floor(n / 1000) % 100, 'Thousand'], [n % 1000, '']];
  return parts.filter(([v]) => v).map(([v, unit]) => `${v > 999 ? words(v) : below1000(v)}${unit ? ' ' + unit : ''}`).join(' ') || 'Zero';
};
/** An amount spelled out the way Indian invoices print it (lakh, crore): 78057 -> "Rupees Seventy-Eight Thousand Fifty-Seven Only". */
// ponytail: rupees only. Add a currency setting and a second wording when a client is billed in another currency.
export function inWords(amount: number) {
  const paise = Math.round(r2(amount) * 100), rupees = Math.floor(paise / 100), p = paise % 100;
  return `Rupees ${words(rupees)}${p ? ` and ${below1000(p)} Paise` : ''} Only`;
}

/** GST lines for the tax amount: half CGST and half SGST inside the seller's state, IGST across states. One plain "Tax" line when either state is unknown. */
export function taxLines(tax: number, pct: number, sellerState?: string | null, placeOfSupply?: string | null): [label: string, amount: number][] {
  const a = (sellerState ?? '').trim().toLowerCase(), b = (placeOfSupply ?? '').trim().toLowerCase();
  if (!a || !b) return [[`Tax (${pct}%)`, tax]];
  if (a !== b) return [[`IGST (${pct}%)`, tax]];
  const half = r2(tax / 2);
  return [[`CGST (${pct / 2}%)`, half], [`SGST (${pct / 2}%)`, r2(tax - half)]]; // the two halves always add up to the tax
}
