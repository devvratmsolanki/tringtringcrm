import nodemailer from 'nodemailer';

export type MailResult = { status: 'sent' | 'logged' | 'failed'; error?: string };

/** Sends through SMTP_URL. With no SMTP_URL the email is only recorded in the outbox ("logged"), never sent. */
/** Extra receivers typed as "a@x.com, b@y.com" (commas, semicolons or spaces). Returns the cleaned list, or an error. */
export function parseCc(raw: string): { cc: string } | { error: string } {
  const list = [...new Set(raw.toLowerCase().split(/[\s,;]+/).filter(Boolean))];
  const bad = list.find((e) => e.length > 254 || !/^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]{2,}$/.test(e));
  if (bad) return { error: `"${bad.slice(0, 80)}" is not an email address.` };
  if (list.length > 10) return { error: 'Add at most 10 extra receivers.' };
  return { cc: list.join(', ') };
}

export async function sendMail(to: string, subject: string, text: string, cc?: string | null): Promise<MailResult> {
  if (!process.env.SMTP_URL) return { status: 'logged' };
  if (!process.env.MAIL_FROM) return { status: 'failed', error: 'MAIL_FROM is not set' };
  try {
    // Timeouts: a hung SMTP server must fail fast, not freeze the request (defaults are minutes).
    await nodemailer.createTransport({ url: process.env.SMTP_URL, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000 }).sendMail({ from: process.env.MAIL_FROM, to, cc: cc || undefined, subject, text });
    return { status: 'sent' };
  } catch (e) {
    return { status: 'failed', error: e instanceof Error ? e.message : String(e) };
  }
}
