'use client';

// Replaces the root layout, so globals.css and the theme cookie are not available: inline styles, OS colour scheme.
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error instanceof Error ? (error as { digest?: string }).digest : undefined;
  return (
    <html lang="en" style={{ colorScheme: 'light dark' }}>
      <body style={{ margin: 0, minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 16, font: '15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif', background: 'Canvas', color: 'CanvasText' }}>
        <title>Something went wrong</title>
        <main role="alert" style={{ maxWidth: 420 }}>
          <h1 style={{ fontSize: 22, margin: '0 0 8px' }}>Something went wrong</h1>
          <p style={{ margin: '0 0 20px', opacity: 0.75 }}>The app didn&rsquo;t load. Please try again in a moment.</p>
          <button type="button" onClick={() => retry()} style={{ font: 'inherit', fontWeight: 600, padding: '10px 16px', minHeight: 44, borderRadius: 8, border: 0, background: '#c40001', color: '#fff', cursor: 'pointer' }}>Try again</button>
          {digest && <p style={{ fontSize: 13, opacity: 0.75, marginTop: 20 }}>If this keeps happening, quote reference code <code>{digest}</code></p>}
        </main>
      </body>
    </html>
  );
}
