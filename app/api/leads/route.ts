import { apiKeyOk, ipOf, limited } from '@/lib/auth';
import { createLead } from '@/lib/engine';

/** Lead intake for the growth team's tools. POST JSON: name, phone, email, company, source, industry, interest, segment, website, notes. */
export async function POST(req: Request) {
  if (limited('api:' + ipOf(req.headers), 120)) return Response.json({ error: 'Too many requests' }, { status: 429, headers: { 'retry-after': '60' } });
  if (!apiKeyOk(req)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return Response.json({ error: 'Send a JSON object.' }, { status: 400 });
  const r = await createLead(body, null, null, true);
  return Response.json(r, { status: r.error ? 400 : r.duplicate ? 200 : 201 });
}
