import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { clientIp, limited } from '@/lib/auth';
import { get } from '@/lib/db';
import type { Row } from '@/lib/engine';
import { doc, docVars } from '@/lib/docs';
import { PrintButton } from '@/components/client';
import { DocSheet } from '@/components/doc';

type P = { params: Promise<{ token: string; code: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> {
  return { title: doc((await params).code)?.title ?? 'Document', robots: { index: false, follow: false } };
}

/** The client's copy of one document, on their private link. Only documents released for their stage. */
export default async function PublicDoc({ params }: P) {
  const { token, code } = await params;
  if (limited('page:' + (await clientIp()), 120)) return <p className="notice error" role="alert" style={{ margin: 24 }}>Too many requests. Wait a minute, then reload this page.</p>;
  const c = get<Row>('select * from clients where token=?', token), d = doc(code);
  if (!c || !d || c.stage < d.from) notFound();
  const l = get<Row>('select * from leads where id=?', c.lead_id)!;
  return (
    <main className="narrow wide-doc" id="main">
      <div className="spread noprint" style={{ marginBottom: 12 }}><Link href={`/onboarding/${token}#documents`}>Back to your page</Link><PrintButton /></div>
      {d.sign && <p className="notice noprint" role="note">Print or save this as a PDF, sign it, and upload the signed copy on your page.</p>}
      <DocSheet title={d.title} body={d.body} vars={docVars(c, l)} sign={d.sign} refNo={`${d.code.toUpperCase()}-${c.id}`} />
    </main>
  );
}
