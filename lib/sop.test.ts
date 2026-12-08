import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as sop from './sop.ts';
const { ALL_USE_CASES, SEGMENTS, INDUSTRIES, ROLES, ROLE_INFO, FORMER_TEAM_ROLES } = sop;

test('use-case names are unique across segments (they are checkbox values and React keys)', () => {
  assert.equal(new Set(ALL_USE_CASES).size, ALL_USE_CASES.length);
  assert.ok(Object.values(SEGMENTS).every((u) => u.length > 0));
  assert.equal(new Set(INDUSTRIES).size, INDUSTRIES.length);
});

test('three user types, each described; every role group uses only active roles', () => {
  assert.deepEqual(ROLES, ['admin', 'team', 'dev']);
  for (const r of ROLES) assert.ok(ROLE_INFO[r], `ROLE_INFO.${r}`);
  const groups = Object.entries(sop).filter(([k, v]) => k.endsWith('_ROLES') && k !== 'FORMER_TEAM_ROLES' && Array.isArray(v)) as [string, string[]][];
  assert.ok(groups.length >= 10);
  for (const [k, members] of groups) {
    for (const r of members) assert.ok(ROLES.includes(r), `${k} contains inactive role ${r}`);
    assert.ok(members.includes('admin'), `${k} must include admin`);
  }
  // Old role names and the parked partner type grant nothing.
  for (const old of [...FORMER_TEAM_ROLES, 'partner']) for (const [k, members] of groups) assert.ok(!members.includes(old), `${k} still has ${old}`);
});

test('team covers every office capability; dev only builds', () => {
  const office = ['APPROVER_ROLES', 'SALES_ROLES', 'INTAKE_ROLES', 'ONBOARDING_ROLES', 'ASSIGN_ROLES', 'FINANCE_ROLES', 'CLIENT_VIEW_ROLES', 'SUPPORT_ROLES', 'DEV_ROLES', 'PROJECT_VIEW_ROLES'] as const;
  for (const k of office) assert.ok((sop[k] as string[]).includes('team'), `team missing from ${k}`);
  assert.ok(!sop.ADMIN_ROLES.includes('team'), 'team must not manage users or settings');
  for (const k of office.filter((k) => !['DEV_ROLES', 'PROJECT_VIEW_ROLES'].includes(k))) assert.ok(!(sop[k] as string[]).includes('dev'), `dev must not be in ${k}`);
});

test('use-case picker: every use case appears exactly once for every industry, and the maps only name real use cases', () => {
  for (const u of [...sop.GENERIC_USE_CASES, ...Object.values(sop.INDUSTRY_USE_CASES).flat()]) assert.ok(ALL_USE_CASES.includes(u), `unknown use case ${u}`);
  for (const ind of [...INDUSTRIES, undefined]) {
    const { main, more } = sop.useCaseGroups(ind);
    const all = [...Object.values(main), ...Object.values(more)].flat();
    assert.deepEqual([...all].sort(), [...ALL_USE_CASES].sort(), `industry ${ind}`);
    if (ind && ind !== 'Other') assert.ok(Object.keys(main)[0].includes(ind), `${ind} has no industry group`);
  }
});

test('client form: structured answers are summarised, gaps are named, wrong formats are caught', () => {
  const ok: Record<string, any> = { q13_n: '200', q13_per: 'Per day', q14_days: ['Monday', 'Friday'], q14_from: '09:00', q14_to: '18:00', q14_after: 'Take a message',
    q15_name: 'Asha', q15_phone: '+91 98765 43210', q15_when: 'On request', q18_choice: sop.EXISTING_NUMBER, q18_number: '+91 98765 00000', q8: 'https://example.com', q11: '2030-01-01',
    q21_a_name: 'A', q21_a_email: 'a@example.com', q21_a_phone: '9876543210', q21_t_name: 'T', q21_t_email: 't@example.com', q21_t_phone: '9876543211' };
  assert.deepEqual(sop.formProblems(ok, '2026-11-18'), []);
  const q = (id: string) => sop.FORM.find((x) => x.id === id)!;
  assert.equal(q('q13').sum!(ok), '200 per day');
  assert.match(q('q14').sum!(ok), /^Monday, Friday, 09:00 to 18:00\. Outside these hours: take a message\.$/);
  assert.match(q('q21').sum!(ok), /Approvals: A, a@example.com.*\nTechnical: T/);
  assert.ok(!sop.missingAnswers(ok).some((m) => ['q13', 'q14', 'q15', 'q18', 'q21'].includes(m.id)));
  assert.ok(sop.missingAnswers({ ...ok, q15_phone: '' }).some((m) => m.id === 'q15'));
  const bad = sop.formProblems({ ...ok, q15_phone: 'call me', q21_a_email: 'nope', q14_to: '08:00', q13_n: '-3', q8: 'example', q11: '2020-01-01', q18_number: '' }, '2026-11-18');
  assert.equal(bad.length, 7, bad.join(' | '));
});
