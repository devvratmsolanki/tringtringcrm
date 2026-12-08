// Runs due automation (follow-ups, retries, reminders, call watchdogs) every few minutes inside the server process,
// so a single server needs no external cron. POST /api/cron still works for hosts that prefer one.
// ponytail: one timer per server process. With several processes each runs it too; the job lease keeps that safe.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const minutes = Number(process.env.JOB_INTERVAL_MINUTES ?? 5);
  if (!(minutes > 0)) return; // JOB_INTERVAL_MINUTES=0 turns it off (cron only)
  const g = globalThis as { __crmJobTimer?: ReturnType<typeof setInterval> };
  if (g.__crmJobTimer) return; // already running (dev reloads call register again)
  const { runDueJobs } = await import('./lib/engine');
  g.__crmJobTimer = setInterval(() => { runDueJobs().catch((e) => console.error('crm: job runner failed:', e)); }, minutes * 60000);
  g.__crmJobTimer.unref?.(); // never keeps a build or a shutdown waiting
}
