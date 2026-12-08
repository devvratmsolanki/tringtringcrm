import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { clientIp, limited } from '@/lib/auth';
import { get } from '@/lib/db';
import type { Row } from '@/lib/engine';
import { PrintButton } from '@/components/client';
import { Pack } from '@/components/pack';

export const metadata: Metadata = { title: 'Your delivery pack', robots: { index: false, follow: false } };

/** The client's copy of the delivery pack, on their private link, once the agent is delivered. */
export default async function PublicPack({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (limited('page:' + (await clientIp()), 120)) return <p className="notice error" role="alert" style={{ margin: 24 }}>Too many requests. Wait a minute, then reload this page.</p>;
  const c = get<Row>('select * from clients where token=?', token);
  if (!c || c.stage < 10) notFound();
  const l = get<Row>('select * from leads where id=?', c.lead_id)!;
  return (
    <main className="narrow wide-doc" id="main">
      <div className="spread noprint" style={{ marginBottom: 12 }}><Link href={`/onboarding/${token}#documents`}>Back to your page</Link><PrintButton /></div>
      <Pack c={c} l={l} docHref={(code) => `/onboarding/${token}/docs/${code}`} />
    </main>
  );
}
