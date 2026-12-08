import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validLocal } from './time.ts';

test('validLocal accepts only real date-input values', () => {
  for (const s of ['2026-11-20', '2026-11-20T15:00', '2028-02-29']) assert.equal(validLocal(s), true, s);
  for (const s of ['', 'hello 5', 'Nov 20', '12/31/2026', '2026-13-01', '2026-02-31', '2026-11-40T10:00', '2026-11-20T25:00']) assert.equal(validLocal(s), false, s);
});
