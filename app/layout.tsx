import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import './globals.css';
import { LiveRefresh } from '@/components/client';

export const metadata: Metadata = { title: 'Tring Tring CRM', description: 'Lead handling and client onboarding for Tring Tring' };

export default async function Root({ children }: { children: React.ReactNode }) {
  const t = (await cookies()).get('theme')?.value;
  return (
    <html lang="en" data-theme={t === 'dark' || t === 'light' ? t : undefined}>
      <body>{children}<LiveRefresh /></body>
    </html>
  );
}
