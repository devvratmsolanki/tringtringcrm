// ponytail: the whole app runs in one time zone (default IST). Same ceiling as lib/calltime.ts.
const OFF = Number(process.env.TZ_OFFSET_MINUTES ?? 330) * 60000;
const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { ...o, timeZone: 'UTC' });

/** "2026-11-20T15:00" (datetime-local) or "2026-11-20" (date), read as app-local time, to ISO. */
export const localToIso = (s: string) => new Date(Date.parse((s.length === 10 ? s + 'T00:00' : s) + 'Z') - OFF).toISOString();

export const fmtTime = (iso?: string | null) => (iso ? f({ dateStyle: 'medium', timeStyle: 'short' }).format(new Date(Date.parse(iso) + OFF)) : '');
export const fmtDate = (iso?: string | null) => (iso ? f({ dateStyle: 'medium' }).format(new Date(Date.parse(iso) + OFF)) : '');
/** Strict check for a date-input value ("2026-11-20" or "2026-11-20T15:00"). Date.parse alone accepts "hello 5" and Feb 31. */
export const validLocal = (s: string) => { const t = /^\d{4}-\d\d-\d\d(T\d\d:\d\d)?$/.test(s) ? Date.parse((s.length === 10 ? s + 'T00:00' : s) + 'Z') : NaN; return !isNaN(t) && new Date(t).toISOString().startsWith(s); };
/** Today's date (YYYY-MM-DD) in the app's time zone, not UTC: "today" for payments, due dates and overdue. */
export const todayLocal = () => new Date(Date.now() + OFF).toISOString().slice(0, 10);
export const days = (n: number, from = new Date()) => new Date(from.getTime() + n * 86400000);
