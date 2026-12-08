'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';

/** Quiet one-line banner, dismissible per browser. Shown whenever storage can't be read. */
export function Banner({ id, children }: { id: string; children: React.ReactNode }) {
  const key = 'banner:' + id;
  const stored = useSyncExternalStore(
    (cb) => { addEventListener('storage', cb); return () => removeEventListener('storage', cb); },
    () => { try { return localStorage.getItem(key) === '1'; } catch { return false; } },
    () => true, // server: render nothing, so a dismissed banner never flashes
  );
  const [gone, setGone] = useState(false);
  if (stored || gone) return null;
  const dismiss = () => { setGone(true); try { localStorage.setItem(key, '1'); } catch { /* hidden for this visit only */ } };
  return <div className="banner" role="status"><span>{children}</span><button type="button" onClick={dismiss} aria-label="Dismiss this notice" title="Dismiss">×</button></div>;
}
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function ThemeToggle() {
  const flip = () => {
    const el = document.documentElement;
    const dark = el.dataset.theme ? el.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    el.dataset.theme = dark ? 'light' : 'dark';
    document.cookie = `theme=${el.dataset.theme}; path=/; max-age=31536000; samesite=lax`;
  };
  // Both icons are rendered; CSS shows the sun in dark mode and the moon in light mode, so there is no flash on load.
  return (
    <button type="button" className="btn sm theme-toggle" onClick={flip} aria-label="Switch between light and dark mode" title="Switch theme">
      <svg className="sun" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
      <svg className="moon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" /></svg>
    </button>
  );
}

export const PrintButton = ({ primary = true }: { primary?: boolean }) => <button type="button" className={`btn noprint${primary ? ' primary' : ''}`} onClick={() => print()}>Print or save as PDF</button>;

/** Status change with the SOP's rules: extra fields per status, and a confirmation before Closed. */
export function StatusForm({ action, id, current, statuses, reasons, contact }: { action: (fd: FormData) => void; id: number; current: string; statuses: string[]; reasons: string[]; contact: string }) {
  const [s, setS] = useState(current);
  return (
    <form action={action} onSubmit={(e) => { if (s === 'Closed' && !confirm(`This will email ${contact} with the onboarding form. It cannot be unsent. Confirm?`)) e.preventDefault(); }}>
      <input type="hidden" name="id" value={id} />
      <div className="field">
        <label htmlFor="status-select">Status</label>
        <select id="status-select" name="status" value={s} onChange={(e) => setS(e.target.value)}>{statuses.map((x) => <option key={x}>{x}</option>)}</select>
      </div>
      {s === 'Lost' && <div className="field"><label htmlFor="lost_reason">Loss reason</label><select id="lost_reason" name="lost_reason" required defaultValue=""><option value="" disabled>Choose a reason</option>{reasons.map((x) => <option key={x}>{x}</option>)}</select></div>}
      {s === 'Nurture' && <div className="field"><label htmlFor="nurture_date">Follow up on</label><input id="nurture_date" type="date" name="nurture_date" required /></div>}
      {s === 'Demo scheduled' && <div className="field"><label htmlFor="demo_at">Demo date and time</label><input id="demo_at" type="datetime-local" name="demo_at" required /></div>}
      <div className="field"><label htmlFor="note">Note (required when moving backwards)</label><input id="note" name="note" /></div>
      <button className="btn primary" disabled={s === current && s !== 'Demo scheduled'}>Save status</button>
    </form>
  );
}

/** Main nav links that mark the current section (aria-current), so the shell always says where you are. */
export function NavLinks({ links }: { links: [string, string][] }) {
  const path = usePathname();
  return <>{links.map(([href, label]) => {
    const on = href === '/' ? path === '/' : path.startsWith(href);
    return <Link key={href} href={href} aria-current={on ? 'page' : undefined}>{label}</Link>;
  })}</>;
}

/** A password field with a show/hide eye. The button sits beside the field, clear of the browser's own key icon. */
export function PasswordInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (
    <span className="pw" style={{ display: 'flex', flexWrap: 'nowrap', ...props.style }}>
      <input {...props} style={undefined} type={show ? 'text' : 'password'} />
      <button type="button" className="btn ghost" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} title={show ? 'Hide password' : 'Show password'}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />{show && <path d="M3 3l18 18" />}
        </svg>
      </button>
    </span>
  );
}

/**
 * Live refresh for every page: when anyone changes anything, this tab re-reads its own data from the server.
 * What you have typed into a form stays as it is. A hidden tab disconnects (browsers allow only six connections
 * per site) and catches up the moment it is shown again.
 */
export function LiveRefresh() {
  const router = useRouter();
  useEffect(() => {
    let es: EventSource | null = null;
    const open = () => { es ??= new EventSource('/api/live'); es.onmessage = () => router.refresh(); };
    const sync = () => { if (document.hidden) { es?.close(); es = null; } else { if (!es) router.refresh(); open(); } };
    if (!document.hidden) open();
    document.addEventListener('visibilitychange', sync);
    return () => { document.removeEventListener('visibilitychange', sync); es?.close(); };
  }, [router]);
  return null;
}
