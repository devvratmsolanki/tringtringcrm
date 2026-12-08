import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import { loginAction } from '../actions';
import { Notice } from '@/components/ui';
import { PasswordInput } from '@/components/client';
import { ThemeToggle } from '@/components/client';

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await currentUser()) redirect('/');
  return (
    <div className="split">
      <div className="brand"><img src="/logo.jpg" alt="Tring Tring. High Fidelity Conversations. Powered by AI." width={1717} height={548} /></div>
      <div className="pane">
        <div className="corner"><ThemeToggle /></div>
        <form action={loginAction} style={{ width: 'min(360px, 100%)' }}>
          <h1>Sign in</h1>
          <p className="muted">Lead handling and client onboarding.</p>
          <Notice sp={await searchParams} />
          <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="username" required autoFocus /></div>
          <div className="field"><label htmlFor="password">Password</label><PasswordInput id="password" name="password" autoComplete="current-password" required /></div>
          <button className="btn primary block">Sign in</button>
        </form>
      </div>
    </div>
  );
}
