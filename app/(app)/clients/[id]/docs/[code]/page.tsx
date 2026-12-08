import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth';
import { get } from '@/lib/db';
import type { Row } from '@/lib/engine';
import { doc, docVars } from '@/lib/docs';
import { ONBOARDING_ROLES, STAGES } from '@/lib/sop';
import { PrintButton } from '@/components/client';
import { DocSheet } from '@/components/doc';

type P = { params: Promise<{ id: string; code: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> {
  await requireRole(ONBOARDING_ROLES);
  const { id, code } = await params;
  const l = get<Row>('select l.company from clients c join leads l on l.id=c.lead_id where c.id=?', Number(id));
  return { title: `${doc(code)?.title ?? 'Document'} - ${l?.company ?? ''}` };
}

/** One document for one client, filled in and ready to print or save as PDF. Not for developers: the agreement carries prices. */
export default async function ClientDoc({ params }: P) {
  await requireRole(ONBOARDING_ROLES); // the layout alone is not a guard
  const { id, code } = await params;
  const c = get<Row>('select * from clients where id=?', Number(id)), d = doc(code);
  if (!c || !d) notFound();
  const l = get<Row>('select * from leads where id=?', c.lead_id)!;
  return (
    <>
      <div className="spread noprint" style={{ marginBottom: 12 }}><Link href={`/clients/${c.id}#documents`}>Back to the client</Link><div className="row"><Link className="btn" href={`/templates#d-${d.code}`}>Edit the template</Link><PrintButton /></div></div>
      <p className="notice noprint" role="note">Highlighted text is a gap: fill company details in Users and settings, and wording decisions on the Templates page. Have your lawyer review legal documents before they go out. The client sees this document on their link from stage {d.from} ({STAGES[d.from]}).</p>
      <DocSheet title={d.title} body={d.body} vars={docVars(c, l)} sign={d.sign} refNo={`${d.code.toUpperCase()}-${c.id}`} />
    </>
  );
}
