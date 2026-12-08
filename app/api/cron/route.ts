import { apiKeyOk, ipOf, limited } from '@/lib/auth';
import { runDueJobs } from '@/lib/engine';

/** Runs due follow-ups, retries and reminders. Point a 5-minute cron at this in production. */
export async function POST(req: Request) {
  if (limited('api:' + ipOf(req.headers), 120)) return Response.json({ error: 'Too many requests' }, { status: 429, headers: { 'retry-after': '60' } });
  if (!apiKeyOk(req)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  return Response.json({ ran: await runDueJobs() });
}
