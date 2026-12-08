// Calling window from the SOP (proposed): 10:00 to 19:00, Monday to Saturday.
// ponytail: one fixed time zone for every lead (default IST, +330 min). Per-lead zones when leads come from other countries.
const OFFSET_MIN = Number(process.env.TZ_OFFSET_MINUTES ?? 330);
const OPEN = 10, CLOSE = 19;

/** The earliest moment at or after `d` that falls inside the calling window. */
export function nextCallTime(d: Date, offsetMin = OFFSET_MIN): Date {
  // Work in "local" time by shifting, then read UTC fields.
  const l = new Date(d.getTime() + offsetMin * 60000);
  if (l.getUTCHours() >= CLOSE) { l.setUTCDate(l.getUTCDate() + 1); l.setUTCHours(OPEN, 0, 0, 0); }
  else if (l.getUTCHours() < OPEN) l.setUTCHours(OPEN, 0, 0, 0);
  if (l.getUTCDay() === 0) { l.setUTCDate(l.getUTCDate() + 1); l.setUTCHours(OPEN, 0, 0, 0); }
  return new Date(l.getTime() - offsetMin * 60000);
}

/** When to retry after failed attempt number `attempt` (1 or 2). */
export function retryTime(attempt: number, now: Date, offsetMin = OFFSET_MIN): Date {
  if (attempt === 1) return nextCallTime(new Date(now.getTime() + 4 * 3600000), offsetMin);
  // Third attempt: next working day, at a different time of day from this one.
  const l = new Date(now.getTime() + offsetMin * 60000);
  const hour = l.getUTCHours() >= 14 ? 11 : 16;
  l.setUTCDate(l.getUTCDate() + 1); l.setUTCHours(hour, 0, 0, 0);
  return nextCallTime(new Date(l.getTime() - offsetMin * 60000), offsetMin);
}
