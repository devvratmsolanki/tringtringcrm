'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { Logo } from '@/components/ui';

// error.message is never shown: in production it is a generic string, and in dev it can leak internals.
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  const digest = error instanceof globalThis.Error ? (error as { digest?: string }).digest : undefined;
  return (
    <main className="oops" role="alert">
      <Logo />
      <h1>Something went wrong</h1>
      <p className="muted">This page didn&rsquo;t load. Please try again in a moment.</p>
      <div className="row">
        <button type="button" className="btn primary" onClick={() => retry()}>Try again</button>
        <Link href="/" className="btn">Go to the home page</Link>
      </div>
      {digest && <p className="small muted oops-ref">If this keeps happening, quote reference code <code>{digest}</code></p>}
    </main>
  );
}
