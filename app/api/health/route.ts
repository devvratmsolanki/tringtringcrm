import { get } from '@/lib/db';

/**
 * For uptime monitors: 200 when the database answers, 503 when it does not. Also reports the automation backlog
 * (jobs already due but not run) and when the job runner last ran, so a stopped runner is visible. No record data.
 */
export async function GET() {
  try {
    const now = new Date().toISOString();
    const due = get<{ n: number }>('select count(*) n from jobs where done_at is null and due_at<=? and (locked_until is null or locked_until<=?)', now, now)!.n;
    const failing = get<{ n: number }>('select count(*) n from jobs where done_at is null and error is not null')!.n;
    const lastRun = get<{ value: string }>("select value from settings where key='jobs_last_run'")?.value ?? null;
    return Response.json({ ok: true, jobs: { due, failing, lastRun } });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
}
