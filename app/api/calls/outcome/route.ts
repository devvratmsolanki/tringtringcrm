import { apiKeyOk, ipOf, limited } from '@/lib/auth';
import { callOutcome } from '@/lib/engine';

/**
 * The calling API reports how an AI call ended. POST JSON:
 * { lead_id, outcome: interested | callback | not_interested | no_answer | wrong_number | do_not_contact,
 *   summary?, recording_url?, transcript?, callback_at?, reason? }
 */
export async function POST(req: Request) {
  if (limited('api:' + ipOf(req.headers), 120)) return Response.json({ error: 'Too many requests' }, { status: 429, headers: { 'retry-after': '60' } });
  if (!apiKeyOk(req)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await req.json().catch(() => null);
  if (!b || !Number.isInteger(b.lead_id) || typeof b.outcome !== 'string') return Response.json({ error: 'lead_id and outcome are required.' }, { status: 400 });
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);
  const err = await callOutcome(b.lead_id, b.outcome, { summary: str(b.summary, 4000), recording_url: str(b.recording_url, 1000), transcript: str(b.transcript, 50000), callback_at: str(b.callback_at, 40), reason: str(b.reason, 40) });
  return err ? Response.json({ error: err }, { status: 400 }) : Response.json({ ok: true });
}
