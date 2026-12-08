import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCc } from './mail.ts';

test('extra receivers: cleaned, de-duplicated, bad ones refused', () => {
  assert.deepEqual(parseCc(' A@x.com; b@y.co.in,a@x.com\n'), { cc: 'a@x.com, b@y.co.in' });
  assert.deepEqual(parseCc(''), { cc: '' });
  assert.ok('error' in parseCc('a@x.com, not-an-email'));
  assert.ok('error' in parseCc('a@x.com\r\nBcc:<evil@x.com>'));
  assert.ok('error' in parseCc(Array.from({ length: 11 }, (_, i) => `p${i}@x.com`).join(',')));
});
