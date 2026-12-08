#!/usr/bin/env node
// Partner isolation self-check. Run it against a local or staging server, NOT production: it creates two partner
// accounts and one lead (all named "ISO-CHECK ..."), which it leaves behind for inspection.
//
//   BASE=http://localhost:3210 ADMIN_EMAIL=... ADMIN_PASSWORD=... node scripts/check-isolation.mjs
//
// It proves, against the running app, that partner A:
//   - does not see partner B's lead on their own page, even after submitting a duplicate of it;
//   - gets no data from any internal page, the file route or the CSV export;
//   - cannot change B's lead by replaying internal server actions.
// While the partner type is parked (not in ROLES in lib/sop.ts) the partner checks are SKIPPED with a clear message;
// the no-cookie check below always runs.
// Exit code 0 = all checks passed (or skipped).
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE || 'http://localhost:3210';
const ROOT = path.resolve(import.meta.dirname, '..');
// The manifest of whichever server ran last (dev writes .next/dev/, a production build writes .next/server/).
// MANIFEST=<path> overrides the guess (needed when a build is newer than the running dev server).
const manifest = process.env.MANIFEST || ['.next/server/server-reference-manifest.json', '.next/dev/server/server-reference-manifest.json'].map((p) => path.join(ROOT, p)).filter((p) => fs.existsSync(p)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
if (!manifest) throw new Error('No server-reference manifest. Build the app or start the dev server and open a page first.');
const ACTION = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(manifest, 'utf8')).node).map(([id, v]) => [v.exportedName, id]));

class Session {
  jar = {};
  cookie = () => Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; ');
  eat(res) { for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); if (/expires=Thu, 01 Jan 1970|Max-Age=0/i.test(c)) delete this.jar[kv.slice(0, i)]; else this.jar[kv.slice(0, i)] = kv.slice(i + 1); } }
  async get(p) { const r = await fetch(BASE + p, { headers: { cookie: this.cookie() }, redirect: 'manual' }); this.eat(r); return { status: r.status, text: await r.text() }; }
  async act(name, fields, at = '/') {
    const fd = new FormData();
    fd.append('$ACTION_ID_' + ACTION[name], '');
    for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
    const r = await fetch(BASE + at, { method: 'POST', body: fd, headers: { cookie: this.cookie(), origin: BASE }, redirect: 'manual' });
    this.eat(r);
    return decodeURIComponent(r.headers.get('location') ?? '');
  }
}
const signIn = async (email, password) => { const s = new Session(); await s.act('loginAction', { email, password }, '/login'); if (!s.jar.sid) throw new Error('Sign-in failed (check the credentials and that the manifest matches the running server).'); return s; };

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };

// No cookie, with the RSC header that once let a request skip the layout's sign-in check: must return no record data.
const tree = encodeURIComponent(JSON.stringify(['', { children: ['(app)', { children: ['leads', { children: ['__PAGE__', {}] }] }] }]));
for (const p of ['/leads', '/clients', '/finance', '/projects']) {
  const body = await (await fetch(BASE + p, { headers: { RSC: '1', 'Next-Router-State-Tree': tree } })).text();
  check(!/\/leads\/\d+|\/clients\/\d+|INV-\d{4}/.test(body), `no-cookie RSC request to ${p} returns no record links`);
}

const admin = await signIn(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD);
const tag = Date.now().toString(36), pw = `Iso-${tag}-password`;
const made = [];
for (const who of ['a', 'b']) made.push(await admin.act('addUser', { name: `ISO-CHECK partner ${who} ${tag}`, email: `iso-${who}-${tag}@example.invalid`, role: 'partner', password: pw }, '/users'));
if (made.some((loc) => /error=/.test(loc))) {
  console.log('\nSKIPPED partner checks: the partner user type is parked (not in ROLES in lib/sop.ts), so an admin cannot create partner accounts.');
  console.log("Add 'partner' back to ROLES to re-enable the portal, then run this script again.");
  console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll remaining checks passed.');
  process.exit(failed ? 1 : 0);
}
const A = await signIn(`iso-a-${tag}@example.invalid`, pw), B = await signIn(`iso-b-${tag}@example.invalid`, pw);

const secret = `ISO-CHECK B lead ${tag}`, phone = `+9198${String(Date.now()).slice(-8)}`;
await B.act('partnerLead', { name: secret, phone, company: `ISO-CHECK B co ${tag}` }, '/partner');
check((await B.get('/partner')).text.includes(secret), "partner B sees their own lead");
const leadId = Number(((await admin.get(`/leads?q=${encodeURIComponent(secret)}`)).text.match(/\/leads\/(\d+)/) ?? [])[1]);
check(leadId > 0, `admin can find B's lead (id ${leadId})`);

check(!(await A.get('/partner')).text.includes(secret), "partner A's page does not show B's lead");
const dupMsg = await A.act('partnerLead', { name: 'ISO-CHECK duplicate', phone }, '/partner');
check(/already known/.test(dupMsg) && !dupMsg.includes(secret), 'a duplicate of B\'s lead only says "already known"');
check(!(await A.get('/partner')).text.includes(secret), "after the duplicate, A still does not see B's lead");

for (const p of ['/', '/leads', `/leads/${leadId}`, '/clients', '/clients/1', '/projects', '/finance', '/support', '/templates', '/users?x=1']) {
  const r = await A.get(p);
  const leaked = r.text.includes(secret) || (p !== '/users?x=1' && /<h1>(Leads|Onboarding|Finance|Support|Email templates|Projects|Dashboard)/.test(r.text));
  check(!leaked, `GET ${p} gives partner A no internal data (${r.status})`);
}
check((await A.get('/api/files/1')).status === 404, 'file download refused');
check((await A.get('/leads/export')).status === 403, 'CSV export refused');

const before = (await admin.get(`/leads/${leadId}`)).text.length;
const marker = `ISO-CHECK replay ${tag}`;
await A.act('addNote', { id: leadId, body: marker });
await A.act('changeStatus', { id: leadId, status: 'Lost', lost_reason: 'other', note: marker });
await A.act('updateLead', { id: leadId, name: marker, phone });
await A.act('toggleDnc', { id: leadId });
await A.act('rateQuality', { id: leadId, quality: 'junk', reason: marker });
const after = await admin.get(`/leads/${leadId}`);
check(!after.text.includes(marker) && !after.text.includes('Do not contact</span>'), `replayed internal actions did not change B's lead (page ${before} -> ${after.text.length} bytes)`);

console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll isolation checks passed.');
process.exit(failed ? 1 : 0);
