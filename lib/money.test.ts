import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commission, invoiceStatus, invoiceTotals, paymentError } from './money.ts';

test('invoice totals round to cents', () => {
  assert.deepEqual(invoiceTotals([{ desc: 'a', qty: 3, price: 0.1 }, { desc: 'b', qty: 1, price: 100 }], 18), { sub: 100.3, tax: 18.05, total: 118.35 });
});

test('invoice status is derived from due date and balance', () => {
  const sent = { status: 'Sent', due_date: '2026-11-30' };
  assert.equal(invoiceStatus({ status: 'Draft' }, 100, 0), 'Draft');
  assert.equal(invoiceStatus(sent, 100, 0, '2026-11-20'), 'Sent');
  assert.equal(invoiceStatus(sent, 100, 40, '2026-11-20'), 'Partly paid');
  assert.equal(invoiceStatus(sent, 100, 40, '2026-12-01'), 'Overdue');
  assert.equal(invoiceStatus(sent, 100, 100, '2026-12-01'), 'Paid');
  assert.equal(invoiceStatus(sent, 0.3, 0.1 + 0.2, '2026-12-01'), 'Paid'); // float noise must not leave 0.0000001 owing
});

test('payments must be positive and within the balance', () => {
  assert.equal(paymentError(50, 100), null);
  assert.equal(paymentError(100, 100), null);
  assert.match(paymentError(100.01, 100)!, /more than the balance/);
  for (const bad of [0, -5, NaN, Infinity]) assert.ok(paymentError(bad, 100));
});

test('no commission without a rate', () => {
  assert.equal(commission(null, 1000), null);
  assert.equal(commission(undefined, 1000), null);
  assert.equal(commission(0, 1000), 0);
  assert.equal(commission(7.5, 1000), 75);
});

test('amount in words uses the Indian system; GST splits by state and always adds up', async () => {
  const { inWords, taxLines } = await import('./money.ts');
  assert.equal(inWords(78057), 'Rupees Seventy-Eight Thousand Fifty-Seven Only');
  assert.equal(inWords(0), 'Rupees Zero Only');
  assert.equal(inWords(1250000.5), 'Rupees Twelve Lakh Fifty Thousand and Fifty Paise Only');
  assert.equal(inWords(123456789), 'Rupees Twelve Crore Thirty-Four Lakh Fifty-Six Thousand Seven Hundred Eighty-Nine Only');
  assert.equal(inWords(100000), 'Rupees One Lakh Only');
  assert.deepEqual(taxLines(11907, 18), [['Tax (18%)', 11907]]);
  assert.deepEqual(taxLines(11907, 18, 'Gujarat', ' gujarat '), [['CGST (9%)', 5953.5], ['SGST (9%)', 5953.5]]);
  assert.deepEqual(taxLines(11907, 18, 'Gujarat', 'Maharashtra'), [['IGST (18%)', 11907]]);
  const odd = taxLines(0.03, 18, 'A', 'a'); assert.equal(Math.round((odd[0][1] + odd[1][1]) * 100), 3);
});
