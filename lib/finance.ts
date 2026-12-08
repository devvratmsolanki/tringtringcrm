// Invoices, payments, settings and partner commission: database helpers. The pure money rules live in money.ts.
import { all, get, run } from './db';
import { invoiceStatus, invoiceTotals, r2 } from './money';
import { todayLocal } from './time';

export * from './money';

// ---- Settings (admin screen) ----
export const SELLER_FIELDS = [['seller_name', 'Legal name'], ['seller_address', 'Address'], ['seller_tax_id', 'Tax registration number'], ['seller_bank', 'Bank details for payment']] as const;
// Printed on invoices when filled in; none of them blocks sending.
export const INVOICE_OPTIONAL = [
  ['seller_contact', 'Contact line on invoices (email, phone, website)'],
  ['seller_state', 'State of registration (with the place of supply, decides CGST + SGST or IGST)'],
  ['invoice_sac', 'HSN/SAC code for the service'],
  ['invoice_terms', 'Terms and notes printed at the foot of every invoice'],
] as const;
// Printed in the document templates (NDA, agreement, policies, delivery pack). Empty ones show as a highlighted gap.
export const COMPANY_OPTIONAL = [
  ['company_short', 'Short name used inside documents (for example Tring Tring)'],
  ['signatory_name', 'Authorised signatory: name'],
  ['signatory_title', 'Authorised signatory: designation'],
  ['jurisdiction', 'City whose courts have jurisdiction'],
  ['support_email', 'Support email'],
  ['support_phone', 'Support phone'],
  ['support_hours', 'Support hours (for example Monday to Saturday, 10:00 to 19:00 IST)'],
  ['grievance_contact', 'Privacy and grievance contact (name and email)'],
] as const;
export const setting = (k: string) => get<{ value: string }>('select value from settings where key=?', k)?.value ?? '';
export const saveSetting = (k: string, v: string) => run('insert into settings(key,value) values(?,?) on conflict(key) do update set value=excluded.value', k, v);
export const sellerMissing = () => SELLER_FIELDS.filter(([k]) => !setting(k).trim()).map(([, label]) => label);
export const advanceRequired = () => setting('advance_required') === '1';

// ---- Invoice reads ----
export type InvoiceRow = Record<string, any> & { total: number; paid: number; balance: number; state: string };
export function invoices(where = '', ...p: (string | number)[]): InvoiceRow[] {
  return all(`select i.*, l.company, l.name contact, l.email, coalesce((select sum(amount) from payments where invoice_id=i.id),0) paid
              from invoices i join clients c on c.id=i.client_id join leads l on l.id=c.lead_id ${where} order by i.id desc`, ...p).map((i) => {
    const { total } = invoiceTotals(JSON.parse(i.items), i.tax_pct);
    return { ...i, number: i.number ?? `Draft ${i.id}`, total, balance: r2(total - i.paid), state: invoiceStatus(i, total, i.paid, todayLocal()) };
  });
}
/** True when the client has at least one payment on any invoice (the advance-payment gate). */
export const hasPayment = (clientId: number) => !!get('select 1 from payments p join invoices i on i.id=p.invoice_id where i.client_id=?', clientId);
