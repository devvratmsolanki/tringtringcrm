import Link from 'next/link';

/** The Tring Tring mark and wordmark, redrawn as SVG and text so they follow light and dark mode. */
/** focusable=false: in the staff shell, where Home is the next link anyway; one less stop before the content. */
export function Logo({ href = '/', focusable = true }: { href?: string; focusable?: boolean }) {
  return (
    <Link href={href} className="logo" aria-label="Tring Tring" tabIndex={focusable ? undefined : -1}>
      <svg viewBox="0 0 40 56" aria-hidden="true">
        <path d="M4 14 14 2v32a8 8 0 0 0 8 8h16v12H20A16 16 0 0 1 4 38Z" fill="currentColor" />
        <path d="M20 13h18L20 31Z" fill="var(--brand)" />
      </svg>
      <span><span className="t1">tring</span><span className="t2">tring</span></span>
    </Link>
  );
}

export function Notice({ sp }: { sp: { error?: string; ok?: string } }) {
  if (sp.error) {
    const [first, ...rest] = sp.error.split('\n'); // extra lines: per-row details, e.g. from a CSV import
    return <div className="notice error" role="alert">{first}{rest.length > 0 && <ul className="import-errors">{rest.map((r, i) => <li key={i}>{r}</li>)}</ul>}</div>;
  }
  if (sp.ok) return <div className="notice ok" role="status">{sp.ok}</div>;
  return null;
}

const tone: Record<string, string> = { Closed: 'green', Qualified: 'green', Connected: 'green', Lost: 'red', Invalid: 'red', 'No response': 'amber', Nurture: 'amber' };
export const StatusBadge = ({ s }: { s: string }) => <span className={`badge ${tone[s] ?? ''}`}>{s}</span>;
