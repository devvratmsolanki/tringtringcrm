import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { clientIp, limited } from '@/lib/auth';
import { get } from '@/lib/db';
import type { Row } from '@/lib/engine';
import { docVars } from '@/lib/docs';
import { PrintButton } from '@/components/client';
import { DocSheet } from '@/components/doc';
import { QuoteView } from '@/components/quote';

export const metadata: Metadata = { title: 'Quotation', robots: { index: false, follow: false } };

/** The client's copy of their quotation, to print or save as PDF. Same version their page shows: sent or accepted only. */
export default async function PublicQuote({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (limited('page:' + (await clientIp()), 120)) return <p className="notice error" role="alert" style={{ margin: 24 }}>Too many requests. Wait a minute, then reload this page.</p>;
  const c = get<Row>('select * from clients where token=?', token);
  const q = c && get<Row>("select * from quotations where client_id=? and status in ('sent','accepted') order by version desc limit 1", c.id);
  if (!c || !q) notFound();
  const l = get<Row>('select * from leads where id=?', c.lead_id)!;
  return (
    <main className="narrow wide-doc" id="main">
      <div className="spread noprint" style={{ marginBottom: 12 }}><Link href={`/onboarding/${token}`}>Back to your page</Link><PrintButton /></div>
      <DocSheet title="Quotation" body="" vars={docVars(c, l)} sign={false} refNo={`Q-${c.id}-v${q.version}`}><QuoteView q={q} lead={l} /></DocSheet>
    </main>
  );
}
