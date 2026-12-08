import Link from 'next/link';
import { Logo } from '@/components/ui';

// Renders standalone (onboarding links) or inside the staff shell (notFound() under (app)), so a div, not a second <main>.
// Shared by staff URLs and client onboarding links, so the copy never assumes who is reading.
export default function NotFound() {
  return (
    <div className="oops">
      <Logo />
      <p className="oops-code" aria-hidden="true">404</p>
      <h1>This page or link doesn&rsquo;t exist</h1>
      <p className="muted">It may have been moved, or the address has a typo. If someone sent you this link, ask them for a new one.</p>
      <div className="row">
        <Link href="/" className="btn primary">Go to the home page</Link>
      </div>
    </div>
  );
}
