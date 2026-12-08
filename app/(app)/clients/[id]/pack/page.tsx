import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth';
import { get } from '@/lib/db';
import { formLink, type Row } from '@/lib/engine';
import { ONBOARDING_ROLES } from '@/lib/sop';
import { PrintButton } from '@/components/client';
import { Pack } from '@/components/pack';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  await requireRole(ONBOARDING_ROLES);
  const l = get<Row>('select l.company from clients c join leads l on l.id=c.lead_id where c.id=?', Number((await params).id));
  return { title: `Delivery pack - ${l?.company ?? ''}` };
}

/** The one-click delivery pack: built from the client record, printed or saved as PDF from the browser. The client sees the same pack on their link once delivered. */
export default async function PackPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole(ONBOARDING_ROLES); // the layout alone is not a guard: RSC requests can skip it
  const id = Number((await params).id);
  const c = get<Row>('select * from clients where id=?', id);
  if (!c) notFound();
  if (c.stage < 9) return <div className="notice info">The delivery pack is available after vetting approval. <Link href={`/clients/${id}`}>Back to the client</Link></div>;
  const l = get<Row>('select * from leads where id=?', c.lead_id)!;
  return (
    <>
      <div className="spread noprint" style={{ marginBottom: 16 }}>
        <Link href={`/clients/${id}`}>Back to the client</Link>
        <div className="row"><a className="btn" href={`${formLink(c.token)}/pack`} target="_blank" rel="noreferrer">{c.stage === 10 ? "Open the client's copy" : "Client's copy (visible to them once delivered)"}</a><PrintButton /></div>
      </div>
      <Pack c={c} l={l} docHref={(code) => `/clients/${id}/docs/${code}`} />
    </>
  );
}
