import Link from 'next/link';
import { requireRole } from '@/lib/auth';
import { all } from '@/lib/db';
import type { Row } from '@/lib/engine';
import { PRIORITIES, SUPPORT_ROLES, TICKET_KINDS } from '@/lib/sop';
import { fmtTime } from '@/lib/time';
import { createTicket, doneTask } from '../../actions';
import { Notice } from '@/components/ui';

const tone: Record<string, string> = { Urgent: 'red', High: 'amber' };
const age = (iso: string) => { const d = Math.floor((Date.now() - Date.parse(iso)) / 86400000); return d < 1 ? 'today' : `${d} day${d === 1 ? '' : 's'}`; };

/** Support home: open tickets by priority then age, tickets waiting on the client, and check-in calls. */
export default async function Support({ searchParams }: { searchParams: Promise<{ client?: string; error?: string; ok?: string }> }) {
  await requireRole(SUPPORT_ROLES); // the layout alone is not a guard
  const sp = await searchParams;
  const order = `case t.priority ${PRIORITIES.map((p, i) => `when '${p}' then ${i}`).join(' ')} end, t.created_at`;
  const q = (where: string) => all<Row>(`select t.*, l.company, a.name assignee from tickets t join clients c on c.id=t.client_id join leads l on l.id=c.lead_id left join users a on a.id=t.assignee_id where ${where} order by ${order}`);
  const open = q("t.status in ('Open','In progress')"), waiting = q("t.status='Waiting on client'");
  const checkins = all<Row>("select t.id, t.title, t.due_at, c.id client_id, l.company from tasks t join leads l on l.id=t.lead_id join clients c on c.lead_id=l.id where t.done_at is null and t.role='team' order by coalesce(t.due_at, t.created_at)");
  const delivered = all<Row>('select c.id, l.company from clients c join leads l on l.id=c.lead_id where c.stage=10 order by l.company');
  const list = (rows: Row[]) => rows.length === 0 ? <p className="muted">None.</p> : (
    <div className="scroll"><table className="flow"><thead><tr><th>Ticket</th><th>Client</th><th>Priority</th><th>Age</th><th>Assignee</th></tr></thead>
      <tbody>{rows.map((t) => <tr key={t.id}><td className="lead"><Link href={`/support/${t.id}`}>#{t.id} {t.title}</Link>{t.kind === 'new requirement' && <span className="badge" style={{ marginLeft: 6 }}>new requirement</span>}</td><td><Link href={`/projects/${t.client_id}`}>{t.company}</Link></td><td><span className={`badge ${tone[t.priority] ?? ''}`}>{t.priority}</span></td><td className="nowrap" data-label="Age">{age(t.created_at)}</td><td data-label="Assignee">{t.assignee ?? <span className="muted">-</span>}</td></tr>)}</tbody></table></div>
  );
  return (
    <>
      <div className="head"><div><h1>Support</h1><p className="muted">Tickets for delivered clients. A new requirement is quoted separately, so marking a ticket as one creates a task for sales.</p></div></div>
      <Notice sp={sp} />
      <div className="card now" id="open"><h2>Open tickets ({open.length})</h2>{list(open)}</div>
      <div className="card" id="tasks">
        <h2>Check-ins and client requests ({checkins.length})</h2>
        {checkins.length === 0 ? <p className="muted">Nothing waiting.</p> : checkins.map((t) => (
          <form action={doneTask} key={t.id} className="spread" style={{ marginBottom: 8 }}>
            <input type="hidden" name="id" value={t.id} /><input type="hidden" name="back" value="/support#tasks" />
            <span><Link href={`/projects/${t.client_id}`}>{t.company}</Link>: {t.title}{t.due_at && <span className="muted small"> · due {fmtTime(t.due_at)}</span>}</span><button className="btn sm">Done</button>
          </form>
        ))}
      </div>
      <div className="card" id="waiting"><h2>Waiting on the client ({waiting.length})</h2>{list(waiting)}</div>
      <details className="card" id="new" open={!!sp.client}>
        <summary>Open a ticket</summary>
        {delivered.length === 0 ? <p className="muted">No delivered clients yet.</p> : <form action={createTicket}>
          <div className="fields">
            <div className="field"><label htmlFor="cid">Client</label><select id="cid" name="id" defaultValue={sp.client ?? ''} required><option value="" disabled>Choose</option>{delivered.map((c) => <option key={c.id} value={c.id}>{c.company}</option>)}</select></div>
            <div className="field"><label htmlFor="priority">Priority</label><select id="priority" name="priority" defaultValue="Normal">{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</select></div>
            <div className="field"><label htmlFor="kind">Type</label><select id="kind" name="kind" defaultValue="in scope">{TICKET_KINDS.map((k) => <option key={k}>{k}</option>)}</select></div>
          </div>
          <div className="field"><label htmlFor="title">Title</label><input id="title" name="title" required maxLength={200} /></div>
          <div className="field"><label htmlFor="description">Description</label><textarea id="description" name="description" required maxLength={5000} /></div>
          <button className="btn primary">Open ticket</button>
        </form>}
      </details>
    </>
  );
}
