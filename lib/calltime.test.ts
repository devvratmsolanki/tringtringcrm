import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextCallTime, retryTime } from './calltime.ts';

const ist = (s: string) => new Date(s + '+05:30');
const eq = (a: Date, b: string) => assert.equal(a.toISOString(), ist(b).toISOString());

test('calling window', () => {
  eq(nextCallTime(ist('2026-11-17T12:30:00'), 330), '2026-11-17T12:30:00'); // Tuesday, inside
  eq(nextCallTime(ist('2026-11-17T08:00:00'), 330), '2026-11-17T10:00:00'); // before opening
  eq(nextCallTime(ist('2026-11-17T19:00:00'), 330), '2026-11-18T10:00:00'); // at closing
  eq(nextCallTime(ist('2026-11-21T20:00:00'), 330), '2026-11-23T10:00:00'); // Saturday night skips Sunday
  eq(nextCallTime(ist('2026-11-22T12:00:00'), 330), '2026-11-23T10:00:00'); // Sunday
});

test('retries', () => {
  eq(retryTime(1, ist('2026-11-17T11:00:00'), 330), '2026-11-17T15:00:00'); // +4h
  eq(retryTime(1, ist('2026-11-17T17:00:00'), 330), '2026-11-18T10:00:00'); // +4h lands after closing
  eq(retryTime(2, ist('2026-11-17T15:00:00'), 330), '2026-11-18T11:00:00'); // afternoon -> next morning
  eq(retryTime(2, ist('2026-11-21T11:00:00'), 330), '2026-11-23T10:00:00'); // Saturday -> Sunday -> Monday
});
