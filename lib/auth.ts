import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { get, run, now } from './db';
import { ROLES } from './sop';

// Only active user types can sign in or keep a session. A parked type (partner) or any unknown role string grants nothing.
const ACTIVE = `u.role in (${ROLES.map((r) => `'${r}'`).join(',')})`;

export type User = { id: number; email: string; name: string; role: string };

function verify(pw: string, stored: string) {
  const [salt, hash] = stored.split(':');
  const a = scryptSync(pw, salt, 64), b = Buffer.from(hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

// Lockout, stored in the database so a restart does not reset it. Keyed on email + network, so a stranger guessing
// from elsewhere cannot lock the real user out; a higher ceiling per network stops one network trying many accounts.
const LOCK_MS = 15 * 60000, PER_EMAIL = 5, PER_NETWORK = 50;
type Fail = { n: number; until: string | null; updated_at: string };
const locked = (key: string) => (get<Fail>('select until from login_fails where key=?', key)?.until ?? '') > now();
function fail(key: string, limit: number) {
  const r = get<Fail>('select n, until, updated_at from login_fails where key=?', key);
  const live = r && r.updated_at > new Date(Date.now() - LOCK_MS).toISOString() && !(r.until && r.until <= now()); // old counts and served locks start over
  const n = live ? r.n + 1 : 1;
  run('insert into login_fails(key,n,until,updated_at) values(?,?,?,?) on conflict(key) do update set n=excluded.n, until=excluded.until, updated_at=excluded.updated_at',
    key, n, n >= limit ? new Date(Date.now() + LOCK_MS).toISOString() : null, now());
}

export async function login(email: string, pw: string, ip = 'direct'): Promise<string | null> {
  email = email.trim().toLowerCase().slice(0, 254); // bounded: the lockout key is stored
  ip = ip.slice(0, 64);
  const byEmail = `e:${email}|${ip}`, byNet = `n:${ip}`;
  if (locked(byEmail) || locked(byNet)) return 'Too many attempts. Try again in 15 minutes.';
  const u = get<{ id: number; password_hash: string; role: string }>('select id, password_hash, role from users where email=?', email);
  if (!u || !verify(pw, u.password_hash)) {
    fail(byEmail, PER_EMAIL);
    fail(byNet, PER_NETWORK);
    return 'Wrong email or password.';
  }
  run('delete from login_fails where key=? or updated_at<?', byEmail, new Date(Date.now() - 86400000).toISOString()); // also drops day-old rows
  if (!ROLES.includes(u.role)) return 'This account is not in use. Ask an admin.'; // checked after the password, so it reveals nothing to a guesser
  run('delete from sessions where expires_at<?', now()); // housekeeping: expired sessions are never used again
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + 14 * 86400000);
  run('insert into sessions(token,user_id,expires_at) values(?,?,?)', token, u.id, expires.toISOString());
  (await cookies()).set('sid', token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', expires, path: '/' });
  return null;
}

export async function logout() {
  const c = await cookies();
  const t = c.get('sid')?.value;
  if (t) run('delete from sessions where token=?', t);
  c.delete('sid');
}

export async function currentUser(): Promise<User | null> {
  const t = (await cookies()).get('sid')?.value;
  if (!t) return null;
  return get<User>(`select u.id,u.email,u.name,u.role from sessions s join users u on u.id=s.user_id where s.token=? and s.expires_at>? and ${ACTIVE}`, t, now()) ?? null;
}

export async function requireUser(): Promise<User> {
  const u = await currentUser();
  if (!u) redirect('/login');
  return u;
}

/** For pages: signed in and one of these roles, otherwise back to the user's own start page. */
export async function requireRole(roles: readonly string[]): Promise<User> {
  const u = await requireUser();
  if (!roles.includes(u.role)) redirect(u.role === 'dev' ? '/projects' : '/');
  return u;
}

// ponytail: in-memory fixed-window rate limit, per process. Fine for one server; use Redis or the proxy if there are several.
const hits = new Map<string, { n: number; reset: number }>();
/** True when `key` has made more than `max` requests in the current window. */
export function limited(key: string, max: number, windowMs = 60000) {
  const t = Date.now();
  let h = hits.get(key);
  if (!h || h.reset <= t) {
    if (hits.size > 20000) for (const [k, v] of hits) if (v.reset <= t) hits.delete(k);
    hits.set(key, (h = { n: 0, reset: t + windowMs }));
  }
  return ++h.n > max;
}
/** Client IP. Run behind exactly one reverse proxy that adds X-Forwarded-For (see README); without one every visitor shares "direct". */
// The LAST X-Forwarded-For entry is the one our proxy added (a client can put anything in the earlier ones).
export const ipOf = (h: Headers) => h.get('x-forwarded-for')?.split(',').map((s) => s.trim()).filter(Boolean).at(-1) || h.get('x-real-ip') || 'direct';
export const clientIp = async () => ipOf(await headers());

/** Shared-secret check for the machine endpoints (lead intake, call outcome, cron). */
export function apiKeyOk(req: Request) {
  const want = process.env.API_KEY;
  const got = Buffer.from(req.headers.get('authorization')?.replace(/^Bearer /, '') ?? ''), w = Buffer.from(want ?? '');
  // Compare byte lengths: a multibyte header would otherwise make timingSafeEqual throw (500).
  if (!want || got.length !== w.length) return false;
  return timingSafeEqual(got, w);
}
