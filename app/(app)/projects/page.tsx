import Link from 'next/link';
import { requireRole } from '@/lib/auth';
import { all } from '@/lib/db';
import type { Row } from '@/lib/engine';
import { PROJECT_VIEW_ROLES, STAGES, projectStatus } from '@/lib/sop';
import { fmtDate, todayLocal } from '@/lib/time';

/** A developer's home: the projects assigned to them, soonest due first. Other build roles see every project. */
export default async function Projects() {
  const u = await requireRole(PROJECT_VIEW_ROLES); // the layout alone is not a guard
  const dev = u.role === 'dev';
  const rows = all<Row>(
    `select c.id, c.stage, c.project_status, c.due_date, l.company, a.name dev from clients c join leads l on l.id=c.lead_id left join users a on a.id=c.assignee_id
     where c.stage >= ? and (?=0 or c.assignee_id=?) order by c.stage=10, c.due_date is null, c.due_date`, 5, dev ? 1 : 0, u.id);
  // Tasks named for this person: for a developer, the build and deploy steps that are theirs to do now.
  const mine = all<Row>('select t.id, t.title, t.due_at, c.id client_id, l.company from tasks t join leads l on l.id=t.lead_id join clients c on c.lead_id=l.id where t.done_at is null and t.user_id=? order by coalesce(t.due_at, t.created_at)', u.id);
  const today = Date.parse(todayLocal());
  const left = (d: string) => Math.round((Date.parse(d) - today) / 86400000);
  return (
    <>
      <div className="head"><div><h1>{dev ? 'My projects' : 'Projects'}</h1><p className="muted">{dev ? 'The builds assigned to you. Open one to see everything the client gave us.' : 'Every build from scope onwards.'}</p></div></div>
      {(dev || mine.length > 0) && <div className="card now" id="tasks">
        <h2>Your tasks ({mine.length})</h2>
        {mine.length === 0 ? <p className="muted">Nothing is waiting on you.</p> : <ul className="plain">{mine.map((t) => (
          <li key={t.id}><Link href={`/projects/${t.client_id}`}><strong>{t.company}</strong></Link>: {t.title}{t.due_at && <span className={`small ${Date.parse(t.due_at) < Date.now() ? 'badge red' : 'muted'}`} style={{ marginLeft: 6 }}>due {fmtDate(t.due_at)}</span>}</li>
        ))}</ul>}
      </div>}
      <div className="card">
        {rows.length === 0 ? <p className="muted">{dev ? 'Nothing is assigned to you yet.' : 'No projects yet.'}</p> : (
          <div className="scroll"><table className="flow">
            <thead><tr><th>Client</th><th>Status</th><th>Due</th><th>Days left</th>{!dev && <th>Developer</th>}</tr></thead>
            <tbody>{rows.map((r) => {
              const ps = projectStatus(r) || STAGES[r.stage], d = r.due_date && r.stage < 10 ? left(r.due_date) : null;
              return (
                <tr key={r.id}>
                  <td className="lead"><Link href={`/projects/${r.id}`}>{r.company}</Link></td>
                  <td><span className={`badge ${ps === 'Blocked' || ps === 'Fixing' ? 'red' : ps === 'Live' || ps === 'Delivered' ? 'green' : ''}`}>{ps}</span></td>
                  <td className="nowrap" data-label="Due">{r.due_date ?? <span className="muted">-</span>}</td>
                  <td className="nowrap">{d === null ? <span className="muted">-</span> : d < 0 ? <span className="badge red">{-d} day{d === -1 ? '' : 's'} overdue</span> : `${d} day${d === 1 ? '' : 's'}`}</td>
                  {!dev && <td data-label="Developer">{r.dev ?? <span className="muted">unassigned</span>}</td>}
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
