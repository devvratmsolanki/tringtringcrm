import { requireRole } from '@/lib/auth';
import Link from 'next/link';
import { all } from '@/lib/db';
import type { Row } from '@/lib/engine';
import { CLIENT_VIEW_ROLES, STAGES, projectStatus } from '@/lib/sop';
import { fmtDate } from '@/lib/time';

export default async function Clients({ searchParams }: { searchParams: Promise<{ stage?: string }> }) {
  await requireRole(CLIENT_VIEW_ROLES); // the layout alone is not a guard: RSC requests can skip it
  const all_ = all<Row>('select c.*, l.name, l.company, u.name assignee from clients c join leads l on l.id=c.lead_id left join users u on u.id=c.assignee_id order by c.stage, c.id desc');
  const stage = Number((await searchParams).stage) || 0;
  const cs = stage ? all_.filter((c) => c.stage === stage) : all_;
  return (
    <>
      <div className="head"><div><h1>Onboarding</h1><p className="muted">Every Closed client, from the onboarding email to delivery.</p></div></div>
      {all_.length > 0 && <nav className="chips" aria-label="Filter by stage">
        <Link href="/clients" aria-current={!stage ? 'page' : undefined}>All <span>{all_.length}</span></Link>
        {STAGES.slice(1).map((s, i) => {
          const n = all_.filter((c) => c.stage === i + 1).length;
          return <Link key={s} href={`/clients?stage=${i + 1}`} aria-current={stage === i + 1 ? 'page' : undefined} className={n ? '' : 'empty'}>{i + 1 <= 9 ? `${i + 1}. ` : ''}{s} <span>{n}</span></Link>;
        })}
      </nav>}
      <div className="card">
        {all_.length === 0 ? <p className="muted">No clients yet. Saving a lead as Closed starts onboarding.</p> : cs.length === 0 ? <p className="muted">No clients at this stage. <Link href="/clients">Show all</Link></p> : (
          <div className="scroll"><table className="flow">
            <thead><tr><th>Client</th><th>Stage and next step</th><th>Contact</th><th>Due</th><th>Developer</th><th>Closed on</th></tr></thead>
            <tbody>{cs.map((c) => (
              <tr key={c.id}>
                <td className="nowrap lead"><Link href={`/clients/${c.id}`}>{c.company}</Link></td>
                <td className="wide">
                  <Link className="chip-link" href={`/clients?stage=${c.stage}`} aria-label={`Show all clients at ${STAGES[c.stage]}`}><span className={`badge ${c.stage === 10 ? 'green' : ''}`}>{c.stage <= 9 ? `${c.stage}. ` : ''}{STAGES[c.stage]}</span></Link>
                  {projectStatus(c) && c.stage < 10 && <span className={`badge ${projectStatus(c) === 'Blocked' ? 'red' : projectStatus(c) === 'Live' ? 'green' : 'amber'}`} style={{ marginLeft: 6 }}>{projectStatus(c)}</span>}
                  {c.stage < 10 && <div><Link className="next" href={c.stage === 9 ? `/clients/${c.id}/pack` : `/clients/${c.id}#now`}>{c.stage === 9 ? 'Open delivery pack' : 'Go to this step'}</Link></div>}
                </td>
                <td>{c.name}</td>
                <td data-label="Due">{c.due_date ?? <span className="muted">-</span>}</td>
                <td data-label="Developer">{c.assignee ?? <span className="muted">-</span>}</td>
                <td className="muted" data-label="Closed">{fmtDate(c.created_at)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
