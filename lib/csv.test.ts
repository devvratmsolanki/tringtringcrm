import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvLine, parseCsv } from './csv.ts';

test('parseCsv handles quotes, commas, newlines, CRLF, BOM and blank lines', () => {
  assert.deepEqual(parseCsv('﻿name,phone\r\n"Rao, A","+91 1"\r\n\r\n"say ""hi""\nthere",2\n'), [['name', 'phone'], ['Rao, A', '+91 1'], ['say "hi"\nthere', '2']]);
  assert.deepEqual(parseCsv('a,b'), [['a', 'b']]);
  assert.deepEqual(parseCsv(''), []);
  assert.throws(() => parseCsv('name,phone\n"open,1\nnext,2\n'), /never closed/); // must not swallow the rest silently
});

test('csvLine quotes and neutralises formulas, and round-trips', () => {
  assert.equal(csvLine(['=1+1', '+91 99', 'a,b', null, 'x"y']), `'=1+1,'+91 99,"a,b",,"x""y"`);
  assert.deepEqual(parseCsv(csvLine(['a,b', 'c"d', 'e\nf'])), [['a,b', 'c"d', 'e\nf']]);
});
