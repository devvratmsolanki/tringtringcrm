import { currentUser } from '@/lib/auth';
import { all } from '@/lib/db';
import { csvLine } from '@/lib/csv';
import { INTAKE_ROLES } from '@/lib/sop';
import { leadFilter } from '../filter';

const COLS = ['id', 'name', 'phone', 'email', 'company', 'industry', 'source', 'segment', 'use_cases', 'interest', 'status', 'quality', 'do_not_contact', 'created_at', 'updated_at'];

/** CSV of the leads list with the same filters as the page (status, industry, search), without paging. */
export async function GET(req: Request) {
  const u = await currentUser();
  if (!u || !INTAKE_ROLES.includes(u.role)) return new Response('Not allowed.', { status: 403 });
  const { where, params } = leadFilter(Object.fromEntries(new URL(req.url).searchParams));
  const rows = all(`select ${COLS.join(',')} from leads ${where} order by updated_at desc`, ...params);
  const body = [csvLine(COLS), ...rows.map((r) => csvLine(COLS.map((c) => r[c])))].join('\r\n') + '\r\n';
  return new Response(body, {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"`, 'x-content-type-options': 'nosniff' },
  });
}
