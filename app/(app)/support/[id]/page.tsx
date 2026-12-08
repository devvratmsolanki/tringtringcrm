import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth';
import { all, get } from '@/lib/db';
import type { Row } from '@/lib/engine';
import { PRIORITIES, SUPPORT_ROLES, TICKET_KINDS, TICKET_STATUSES } from '@/lib/sop';
import { fmtTime } from '@/lib/time';
import { updateTicket } from '../../../actions';
import { Notice } from '@/components/ui';

export default async function Ticket({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  await requireRole(SUPPORT_ROLES); // the layout alone is not a guard
  const t = get<Row>('select t.*, c.lead_id, l.company, l.name contact, l.email, l.phone from tickets t join clients c on c.id=t.client_id join leads l on l.id=c.lead_id where t.id=?', Number((await params).id));
  if (!t) notFound();
  const people = all<Row>("select id, name, role from users where role in ('admin','team','dev') order by role, name");
  const history = all<Row>("select a.*, u.name who from activities a left join users u on u.id=a.user_id where a.lead_id=? and a.type='support' and (a.body like ? or a.body like ?) order by a.id desc", t.lead_id, `Ticket #${t.id} %`, `Ticket #${t.id}:%`);
  return (
    <>
      <div className="head"><div>
        <p className="small muted"><Link href="/support">Support</Link> / #{t.id}</p>
        <h1>#{t.id} {t.title}</h1>
        <p className="muted"><Link href={`/projects/${t.client_id}`}>{t.company}</Link> · {t.contact} · {t.email && <><a href={`mailto:${t.email}`}>{t.email}</a> · </>}<a href={`tel:${t.phone}`}>{t.phone}</a> · raised by {t.raised_by === 'client' ? 'the client' : t.raised_by} {fmtTime(t.created_at)}</p>
      </div></div>
      <Notice sp={await searchParams} />
      <div className="cols">
        <div>
          <div className="card"><h2>Description</h2><p className="pre">{t.description}</p></div>
          <div className="card"><h2>History</h2>{history.length === 0 ? <p className="muted">No updates yet.</p> : <ul className="timeline">{history.map((a) => <li key={a.id}><div className="small muted">{fmtTime(a.created_at)} · {a.who ?? 'System'}</div><div className="pre">{a.body}</div></li>)}</ul>}</div>
        </div>
        <div className="card now">
          <h2>Update</h2>
          <form action={updateTicket}>
            <input type="hidden" name="id" value={t.id} />
            <div className="field"><label htmlFor="status">Status</label><select id="status" name="status" defaultValue={t.status}>{TICKET_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></div>
            <div className="field"><label htmlFor="priority">Priority</label><select id="priority" name="priority" defaultValue={t.priority}>{PRIORITIES.map((s) => <option key={s}>{s}</option>)}</select></div>
            <div className="field"><label htmlFor="kind">Type</label><select id="kind" name="kind" defaultValue={t.kind}>{TICKET_KINDS.map((s) => <option key={s}>{s}</option>)}</select></div>
            <div className="field"><label htmlFor="assignee_id">Assignee</label><select id="assignee_id" name="assignee_id" defaultValue={t.assignee_id ?? ''}><option value="">Nobody</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.role})</option>)}</select></div>
            <div className="field"><label htmlFor="note">Note (shown in the history)</label><textarea id="note" name="note" maxLength={5000} /></div>
            <button className="btn primary">Save</button>
          </form>
        </div>
      </div>
    </>
  );
}
