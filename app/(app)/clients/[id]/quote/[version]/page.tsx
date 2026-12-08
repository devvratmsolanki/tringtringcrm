import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth';
import { get } from '@/lib/db';
import type { Row } from '@/lib/engine';
import { docVars } from '@/lib/docs';
import { ONBOARDING_ROLES } from '@/lib/sop';
import { PrintButton } from '@/components/client';
import { DocSheet } from '@/components/doc';
import { QuoteView } from '@/components/quote';

type P = { params: Promise<{ id: string; version: string }> };
const load = async (params: P['params']) => {
  await requireRole(ONBOARDING_ROLES); // not for developers: it carries prices
  const { id, version } = await params;
  const c = get<Row>('select * from clients where id=?', Number(id));
  const q = c && get<Row>('select * from quotations where client_id=? and version=?', c.id, Number(version));
  if (!c || !q) notFound();
  return { c, q, l: get<Row>('select * from leads where id=?', c.lead_id)! };
};
// The page title is the file name the browser suggests for the saved PDF.
export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { c, q, l } = await load(params);
  return { title: `Quotation Q-${c.id}-v${q.version} - ${l.company ?? l.name}` };
}

/** One quotation version on the letterhead, to print or save as PDF. */
export default async function QuotePdf({ params }: P) {
  const { c, q, l } = await load(params);
  return (
    <>
      <div className="spread noprint" style={{ marginBottom: 12 }}><Link href={`/clients/${c.id}`}>Back to the client</Link><PrintButton /></div>
      {q.status === 'draft' && <p className="notice noprint" role="note">This version is still a draft: it is not approved and the client has not seen it.</p>}
      <DocSheet title={q.status === 'draft' ? 'Quotation (draft)' : 'Quotation'} body="" vars={docVars(c, l)} sign={false} refNo={`Q-${c.id}-v${q.version}`}><QuoteView q={q} lead={l} /></DocSheet>
    </>
  );
}
