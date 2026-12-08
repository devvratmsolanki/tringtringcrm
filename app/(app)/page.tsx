import { requireUser } from '@/lib/auth';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { all, get } from '@/lib/db';
import type { Row } from '@/lib/engine';
import { ONBOARDING_ROLES, STATUSES, STAGES, projectStatus } from '@/lib/sop';
import { fmtTime, todayLocal } from '@/lib/time';
import { invoices } from '@/lib/finance';
import { doneTask, runJobs } from '../actions';
import { Notice } from '@/components/ui';
import { Banner } from '@/components/client';

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const u = await requireUser(); // the layout alone is not a guard: RSC requests can skip it
  if (u.role === 'dev') redirect('/projects');
  const n = (sql: string) => (get<{ n: number }>(sql)?.n ?? 0);
  const byStatus = Object.fromEntries(all<Row>('select status, count(*) n from leads group by status').map((r) => [r.status, r.n]));
  const max = Math.max(1, ...Object.values(byStatus).map(Number));
  const byStage = Object.fromEntries(all<Row>('select stage, count(*) n from clients group by stage').map((r) => [r.stage, r.n]));
  const tasks = all<Row>('select t.*, l.name, l.company, c.id client_id, a.name assignee from tasks t join leads l on l.id=t.lead_id left join clients c on c.lead_id=l.id left join users a on a.id=t.user_id where t.done_at is null order by (t.user_id is ?) desc, coalesce(t.due_at, t.created_at) limit 30', u.id); // tasks named for me first
  const quality = all<Row>("select coalesce(source,'(no source)') source, count(*) n, sum(quality='good fit') good, sum(quality='poor fit') poor, sum(quality='junk' or status='Invalid') junk from leads group by 1 order by n desc limit 12");
  const lost = all<Row>("select lost_reason, count(*) n from leads where status='Lost' group by 1 order by n desc");
  const pending = n("select count(*) n from jobs where done_at is null");
  const openTasks = n('select count(*) n from tasks where done_at is null');
  const retrying = n('select count(*) n from jobs where done_at is null and error is not null');
  // "What do I do next" for the office (admin and team): one short list per area, capped, each with a link to the full list.
  type Item = { href: string; who: string; what: string; when?: string }; // who: the lead or client (strong), what: the action
  const groups: { title: string; all: string; items: Item[]; total?: number }[] = [];
  const mineTasks = all<Row>("select t.title, t.due_at, l.id lead_id, l.name, c.id client_id from tasks t join leads l on l.id=t.lead_id left join clients c on c.lead_id=l.id where t.done_at is null and (t.user_id=? or (t.user_id is null and l.owner_id=?)) order by coalesce(t.due_at, t.created_at)", u.id, u.id);
  const demos = all<Row>("select id, name, company, demo_at from leads where status='Demo scheduled' and demo_at>=? order by demo_at", new Date().toISOString());
  groups.push({ title: 'Sales', all: '/leads', total: mineTasks.length + demos.length, items: [
    ...demos.map((l) => ({ href: `/leads/${l.id}#status`, who: l.name, what: `Demo${l.company ? ` with ${l.company}` : ''}`, when: l.demo_at })),
    ...mineTasks.map((t) => ({ href: t.client_id ? `/clients/${t.client_id}#tasks` : `/leads/${t.lead_id}#tasks`, who: t.name, what: t.title, when: t.due_at })),
  ] });
  const approve = [
    ...all<Row>("select c.id, l.company, q.version from quotations q join clients c on c.id=q.client_id join leads l on l.id=c.lead_id where q.status='draft' and q.items<>'[]' and c.stage=3 and q.id=(select max(id) from quotations where client_id=c.id)").map((q) => ({ href: `/clients/${q.id}#now`, who: q.company, what: `Approve quotation v${q.version}` })),
    ...all<Row>('select c.id, l.company from clients c join leads l on l.id=c.lead_id where c.stage=8 and (c.assignee_id is null or c.assignee_id<>?)', u.id).map((c) => ({ href: `/clients/${c.id}#now`, who: c.company, what: 'Vet the build' })),
  ];
  groups.push({ title: 'Approvals', all: '/clients?stage=3', items: approve });
  const want: Record<number, string> = { 1: 'Send the onboarding email', 2: 'Chase the requirements form', 3: 'Price, send and record the answer', 4: 'Get the NDA and contract signed', 5: 'Write the scope and create the ticket', 7: 'Run QA', 9: 'Deliver once Live' };
  groups.push({ title: 'Onboarding', all: '/clients', items: all<Row>("select c.id, c.stage, c.project_status, l.company from clients c join leads l on l.id=c.lead_id where c.stage in (1,2,3,4,5,7,9) or c.project_status='Blocked' order by c.project_status='Blocked' desc, c.stage")
    .map((c) => ({ href: `/clients/${c.id}#now`, who: c.company, what: c.project_status === 'Blocked' ? 'Project is blocked' : want[c.stage] })) });
  const overdue = invoices().filter((i) => i.state === 'Overdue'), drafts = n("select count(*) n from invoices where status='Draft'");
  groups.push({ title: 'Money', all: '/finance', items: [
    ...overdue.map((i) => ({ href: `/finance/invoices/${i.id}`, who: i.company, what: `${i.number} overdue`, when: undefined })),
    ...(drafts ? [{ href: '/finance#invoices', who: `${drafts} draft invoice${drafts === 1 ? '' : 's'}`, what: 'Not sent yet' }] : []),
  ] });
  const tickets = all<Row>("select t.id, t.title, t.priority from tickets t where t.status in ('Open','In progress') order by case t.priority when 'Urgent' then 0 when 'High' then 1 when 'Normal' then 2 else 3 end, t.created_at");
  groups.push({ title: 'Support', all: '/support', items: tickets.map((t) => ({ href: `/support/${t.id}`, who: `#${t.id} ${t.title}`, what: `${t.priority} priority` })) });
  const builds = ONBOARDING_ROLES.includes(u.role) ? all<Row>('select c.id, c.stage, c.project_status, c.due_date, l.company, a.name dev from clients c join leads l on l.id=c.lead_id left join users a on a.id=c.assignee_id where c.stage between 6 and 9 order by c.due_date is null, c.due_date') : [];
  const off = [!process.env.SMTP_URL && 'email sending', !process.env.TRINGTRING_CALL_URL && 'the AI calling API', !['JIRA_BASE_URL', 'JIRA_EMAIL', 'JIRA_API_TOKEN', 'JIRA_PROJECT_KEY'].every((k) => process.env[k]) && 'Jira'].filter(Boolean);

  const tile = (href: string, label: string, value: number) => <Link className="card tile" href={href}><div className="muted small">{label}</div><div className="stat">{value}</div></Link>;

  return (
    <>
      {u.role === 'admin' && off.length > 0 && <Banner id={'off:' + off.join(',')}><strong>Not connected yet:</strong> {off.join(', ')}.<span className="hide-sm"> Emails are recorded but not sent, new leads become call tasks, tickets are text. Add the settings in .env.local.</span></Banner>}
      <div className="head">
        <div><h1>Dashboard</h1><p className="muted">What needs doing, and how the pipeline looks.</p></div>
        <form action={runJobs}><button className="btn">Run due automation ({pending} scheduled)</button></form>
      </div>
      <Notice sp={await searchParams} />
      {retrying > 0 && <div className="notice error" role="alert">{retrying} automation step{retrying === 1 ? '' : 's'} failed and will be retried. After three failed tries each becomes a task below. The lead's activity log has the error.</div>}

      <div className="grid g4">
        {tile('/leads', 'Leads in play', n("select count(*) n from leads where status not in ('Closed','Lost','Invalid')"))}
        {tile('/leads?status=Closed', 'Closed', byStatus.Closed ?? 0)}
        {tile('/clients', 'In onboarding', n('select count(*) n from clients where stage<10'))}
        {tile('/clients?stage=10', 'Delivered', byStage[10] ?? 0)}
      </div>

      <div className="grid today">
        <div className="card now" id="next">
          <h2>Your next actions</h2>
          <div className="grid next-groups">{groups.filter((g) => g.items.length).map((g) => (
            <section key={g.title}>
              <h3>{g.title} <span className="count">{g.total ?? g.items.length}</span><Link className="see-all" href={g.all}>See all<span aria-hidden="true"> →</span><span className="sr-only"> {g.title.toLowerCase()}</span></Link></h3>
              <ul>{g.items.slice(0, 5).map((x, i) => (
                <li key={i}><Link href={x.href} title={`${x.who}: ${x.what}`}>
                  <span><span className="who">{x.who}</span><span className="what">{x.what}</span></span>
                  {x.when && <span className="when">{fmtTime(x.when)}</span>}
                </Link></li>
              ))}</ul>
            </section>
          ))}</div>
          {groups.every((g) => !g.items.length) && <p className="muted">Nothing waiting.</p>}
        </div>

        <div className="card fit" id="tasks">
          <h2>Open tasks ({openTasks}){openTasks > tasks.length && <span className="small muted"> · the {tasks.length} due soonest</span>}</h2>
          {tasks.length === 0 ? <p className="muted">Nothing waiting.</p> : (
            <div className="scroll"><table className="stack">
              <thead><tr><th>Task</th><th>Lead or client</th><th>Due</th><th><span className="sr-only">Mark done</span></th></tr></thead>
              <tbody>{tasks.map((t) => (
                <tr key={t.id}>
                  <td className="task"><Link href={t.client_id ? `/clients/${t.client_id}#now` : `/leads/${t.lead_id}#status`}>{t.title}</Link>{t.assignee && <span className="badge" style={{ marginLeft: 6 }}>{t.assignee}</span>}</td>
                  <td><Link href={t.client_id ? `/clients/${t.client_id}` : `/leads/${t.lead_id}`}>{t.name}</Link>{t.company && <span className="muted company">{t.company}</span>}</td>
                  <td className="nowrap">{t.due_at ? <span className={Date.parse(t.due_at) < Date.now() ? 'badge red' : ''}>{fmtTime(t.due_at)}</span> : <span className="muted">-</span>}</td>
                  <td className="num act"><form action={doneTask}><input type="hidden" name="id" value={t.id} /><button className="btn sm">Done</button></form></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
          {tasks.length > 5 && <a className="see-all-sm" href="#tasks">See all {tasks.length} tasks</a>}
        </div>
      </div>

      <h2 className="eyebrow">Pipeline</h2>
      <div className="grid g3">
        <div className="card">
          <h2>Leads by status</h2>
          <table className="chart"><tbody>{STATUSES.map((s) => (
            <tr key={s}><td><Link href={`/leads?status=${encodeURIComponent(s)}`}>{s}</Link></td><td><div className="bar" style={{ width: `${((byStatus[s] ?? 0) / max) * 100}%` }} /></td><td className={byStatus[s] ? 'num' : 'num muted'}>{byStatus[s] ?? 0}</td></tr>
          ))}</tbody></table>
        </div>
        <div className="card">
          <h2>Clients by onboarding stage</h2>
          <table><tbody>{STAGES.slice(1).map((s, i) => (
            <tr key={s}><td><Link href={`/clients?stage=${i + 1}`}>{i + 1 <= 9 ? `${i + 1}. ` : ''}{s}</Link></td><td className={byStage[i + 1] ? 'num' : 'num muted'}>{byStage[i + 1] ?? 0}</td></tr>
          ))}</tbody></table>
        </div>
        {builds.length > 0 && <div className="card" id="builds">
          <h2>Builds in progress ({builds.length})</h2>
          <div className="scroll"><table>
            <thead><tr><th>Client</th><th>Status</th><th>Developer</th><th>Due</th></tr></thead>
            <tbody>{builds.map((b) => (
              <tr key={b.id}>
                <td><Link href={`/clients/${b.id}#now`}>{b.company}</Link></td>
                <td><span className={`badge ${projectStatus(b) === 'Blocked' ? 'red' : projectStatus(b) === 'Live' ? 'green' : ''}`}>{projectStatus(b)}</span></td>
                <td className="b-dev">{b.dev ?? <span className="muted">unassigned</span>}</td>
                <td className="nowrap b-due">{b.due_date ? <span className={b.due_date < todayLocal() ? 'badge red' : ''}>{b.due_date}</span> : <span className="muted">-</span>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </div>}
      </div>

      <h2 className="eyebrow">Reference</h2>
      <div className="grid ref">
        <div className="card">
          <h2>Lead quality by source</h2>
          {quality.length === 0 ? <p className="muted">No leads yet.</p> : (
            <div className="scroll"><table><thead><tr><th>Source</th><th className="num">Leads</th><th className="num">Good fit</th><th className="num">Poor fit</th><th className="num">Junk or invalid</th></tr></thead>
              <tbody>{quality.map((q) => <tr key={q.source}><td className="clip" title={q.source}>{q.source}</td><td className="num">{q.n}</td><td className="num">{q.good ?? 0}</td><td className="num">{q.poor ?? 0}</td><td className="num">{q.junk ?? 0}</td></tr>)}</tbody></table></div>
          )}
        </div>
        <div className="card">
          <div className="spread"><h2>Loss reasons</h2>{lost.length > 0 && <Link className="small" href="/leads?status=Lost">See lost leads</Link>}</div>
          {lost.length === 0 ? <p className="muted">No lost leads yet.</p> : (
            <table><tbody>{lost.map((r) => <tr key={r.lost_reason}><td className="clip" title={r.lost_reason}>{r.lost_reason}</td><td className="num">{r.n}</td></tr>)}</tbody></table>
          )}
        </div>
      </div>
    </>
  );
}
