import { requireUser } from '@/lib/auth';
import { logoutAction } from '../actions';
import { Logo } from '@/components/ui';
import { NavLinks, ThemeToggle } from '@/components/client';
import { INTAKE_ROLES, ONBOARDING_ROLES } from '@/lib/sop';

type L = [string, string];
/** Navigation per role. Hiding a link is convenience only: every page and action checks the role again. */
function nav(role: string): L[] {
  if (role === 'dev') return [['/projects', 'My projects'], ['/users', 'Account']];
  return [['/', 'Home'], ['/leads', 'Leads'], ['/calls', 'AI calls'], ['/clients', 'Onboarding'], ['/projects', 'Projects'], ['/finance', 'Finance'], ['/support', 'Support'], ['/templates', 'Email templates'],
    ['/users', role === 'admin' ? 'Users and settings' : 'Account']];
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to content</a>
      <aside className="side">
        <Logo focusable={false} />
        {[...INTAKE_ROLES, ...ONBOARDING_ROLES].includes(u.role) && <form action="/leads" role="search" className="find">
          <input type="search" name="q" placeholder="Find a lead…" aria-label="Find a lead or client by name, company, phone or email" />
        </form>}
        <nav aria-label="Main">
          <NavLinks links={nav(u.role)} />
        </nav>
        <div className="who">
          <div className="small"><strong>{u.name}</strong><br /><span className="muted">{u.role}</span></div>
          <div className="row"><ThemeToggle /><form action={logoutAction}><button className="btn sm">Sign out</button></form></div>
        </div>
      </aside>
      <main className="main" id="main" tabIndex={-1}>{children}</main>
    </div>
  );
}
