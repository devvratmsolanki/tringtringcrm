import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth';
import { all, get } from '@/lib/db';
import type { Row } from '@/lib/engine';
import { DEV_MOVES, FORM, PROJECT_VIEW_ROLES, STAGES, projectStatus } from '@/lib/sop';
import { fmtDate, fmtTime } from '@/lib/time';
import { addNote, setProjectStatus, toQa } from '../../../actions';
import { Notice } from '@/components/ui';

const show = (v: any) => (Array.isArray(v) ? v.join(', ') : String(v ?? '')) || '-';
const Id = ({ id }: { id: number }) => <input type="hidden" name="id" value={id} />;

/**
 * Everything needed to build, on one page. Read-only apart from the developer's own status moves and notes.
 * Deliberately left out: the sales pipeline, lead status, emails and the quotation's prices (judgement call, easy to reverse).
 */
export default async function Project({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  const u = await requireRole(PROJECT_VIEW_ROLES); // the layout alone is not a guard
  const id = Number((await params).id);
  const c = get<Row>('select * from clients where id=? and stage >= 5', id);
  // Another developer's project looks like it does not exist.
  if (!c || (u.role === 'dev' && c.assignee_id !== u.id)) notFound();
  const l = get<Row>('select company, requirements from leads where id=?', c.lead_id)!;
  const form = JSON.parse(c.form), scope = JSON.parse(c.scope);
  const files = all<Row>("select id, question, filename from uploads where client_id=? and question like 'q%' order by id", id);
  const acts = all<Row>("select a.*, u.name who from activities a left join users u on u.id=a.user_id where a.lead_id=? and a.type in ('onboarding','project') order by a.id desc limit 80", c.lead_id);
  const sendBacks = acts.filter((a) => /^(QA failed|Vetting sent the build back)/.test(a.body));
  const ps = projectStatus(c), can = (to: string) => DEV_MOVES[to].stage === c.stage && DEV_MOVES[to].from.includes(ps);
  const back = `/projects/${id}`;

  return (
    <>
      <div className="head">
        <div>
          <p className="small muted"><Link href="/projects">{u.role === 'dev' ? 'My projects' : 'Projects'}</Link> / {l.company}</p>
          <h1>{l.company}</h1>
          <p className="muted">Stage {c.stage}, {STAGES[c.stage]} · due {c.due_date ?? '-'}{c.jira_key && <> · <a href={c.jira_url}>{c.jira_key}</a></>}</p>
        </div>
        {ps && <span className={`badge ${ps === 'Blocked' || ps === 'Fixing' ? 'red' : ps === 'Live' || ps === 'Delivered' ? 'green' : ''}`}>{ps}</span>}
      </div>
      <Notice sp={await searchParams} />
      <nav className="jump" aria-label="On this page">
        <a href="#now">Status</a><a href="#requirements">Requirements</a><a href="#files">Files{files.length > 0 && <span>{files.length}</span>}</a><a href="#scope">Scope</a><a href="#ticket">Ticket</a><a href="#activity">Activity</a>
      </nav>

      {ps === 'Fixing' && sendBacks[0] && <div className="notice error" role="alert"><b>Sent back. Fix this first:</b><div className="pre">{sendBacks[0].body}</div></div>}
      {ps === 'Blocked' && c.blocked_reason && <div className="notice error">{c.blocked_reason}</div>}

      <div className="card now" id="now">
        <h2>Project status: {ps || STAGES[c.stage]}</h2>
        {c.stage === 5 && <p className="muted">Scope is being written. Development starts when the ticket is created.</p>}
        {c.stage === 6 && <>
          <div className="row">
            {can('In development') && <form action={setProjectStatus}><Id id={id} /><button className="btn primary" name="status" value="In development">{ps === 'Blocked' ? 'Unblocked: back in development' : 'Start development'}</button></form>}
            {['In development', 'Fixing'].includes(ps) && <form action={toQa} className="row"><Id id={id} /><input name="note" placeholder="Test number and notes for QA" aria-label="Test number and notes for QA" style={{ minWidth: 220 }} /><button className="btn primary">Ready for QA</button></form>}
          </div>
          {can('Blocked') && <details style={{ marginTop: 12 }}><summary>Blocked?</summary>
            <form action={setProjectStatus}>
              <Id id={id} /><input type="hidden" name="status" value="Blocked" />
              <fieldset className="field" style={{ border: 0, padding: 0 }}><legend>Waiting on</legend>
                <label className="opt"><input type="radio" name="waiting_on" value="client" required />The client</label>
                <label className="opt"><input type="radio" name="waiting_on" value="internal" />Us (internal)</label>
              </fieldset>
              <div className="field"><label htmlFor="reason">What is blocking it</label><input id="reason" name="reason" required maxLength={1000} /></div>
              <button className="btn">Mark blocked</button>
            </form>
          </details>}
        </>}
        {c.stage === 7 && <p className="muted">In QA. You will see the failed checks here if it comes back.</p>}
        {c.stage === 8 && <p className="muted">In vetting.</p>}
        {c.stage === 9 && <>
          {can('Deploying') && <form action={setProjectStatus}><Id id={id} /><button className="btn primary" name="status" value="Deploying">Start deploying</button></form>}
          {can('Live') && <form action={setProjectStatus}>
            <Id id={id} /><input type="hidden" name="status" value="Live" />
            <div className="field"><label htmlFor="live_details">Production details the client will use (live phone number, agent link)</label><textarea id="live_details" name="live_details" required maxLength={2000} /></div>
            <button className="btn primary">Mark Live</button>
          </form>}
          {ps === 'Live' && <p><b>Live:</b> <span className="pre">{c.live_details}</span><br /><span className="muted">Delivery marks it delivered.</span></p>}
        </>}
        {c.stage === 10 && <p>Delivered on {fmtDate(c.delivered_at)}.{c.live_details && <> Live details: <span className="pre">{c.live_details}</span></>}</p>}
      </div>

      <div className="cols">
        <div>
          <div className="card" id="requirements">
            <h2>Requirements {c.form_submitted_at && <span className="small muted">submitted {fmtDate(c.form_submitted_at)}</span>}</h2>
            <div className="scroll"><table><tbody>{FORM.filter((q) => q.type !== 'file').map((q, i) => <tr key={q.id}><th style={{ width: '40%' }}>{i + 1}. {q.label}</th><td className="pre">{show(form[q.id])}</td></tr>)}</tbody></table></div>
            <h3>Requirements call summary</h3><p className="pre">{l.requirements || <span className="muted">None recorded.</span>}</p>
          </div>
          <div className="card" id="scope">
            <h2>Scope note</h2>
            <div className="scroll"><table><tbody>
              <tr><th>In scope</th><td className="pre">{show(scope.in)}</td></tr><tr><th>Out of scope</th><td className="pre">{show(scope.out)}</td></tr>
              <tr><th>Assumptions</th><td className="pre">{show(scope.assumptions)}</td></tr><tr><th>Client still to provide</th><td className="pre">{show(scope.client)}</td></tr>
              <tr><th>Acceptance criteria</th><td className="pre">{show(scope.criteria)}</td></tr>
            </tbody></table></div>
          </div>
          <details className="card" id="ticket" open={c.stage === 6}><summary>Ticket {c.jira_key ? <a href={c.jira_url}>{c.jira_key}</a> : '(text)'}</summary><div className="pre small">{c.ticket || 'Not created yet.'}</div></details>
        </div>
        <div>
          <div className="card" id="files">
            <h2>Files from the client</h2>
            {files.length === 0 ? <p className="muted">None uploaded.</p> : <ul>{files.map((f) => <li key={f.id}><a href={`/api/files/${f.id}`}>{f.filename}</a> <span className="small muted">({FORM.find((q) => q.id === f.question)?.label})</span></li>)}</ul>}
          </div>
          <div className="card">
            <h2>QA and vetting send-backs ({sendBacks.length})</h2>
            {sendBacks.length === 0 ? <p className="muted">None.</p> : <ul className="timeline">{sendBacks.map((a) => <li key={a.id}><div className="small muted">{fmtTime(a.created_at)} · {a.who ?? 'System'}</div><div className="pre">{a.body}</div></li>)}</ul>}
          </div>
          <div className="card" id="activity">
            <h2>Activity</h2>
            <form action={addNote} className="row" style={{ marginBottom: 12 }}>
              <input type="hidden" name="id" value={c.lead_id} /><input type="hidden" name="back" value={back} /><input type="hidden" name="type" value="project" />
              <input name="body" placeholder="Add a note" aria-label="Note" style={{ flex: 1, minWidth: 160 }} required maxLength={5000} />
              <button className="btn">Add</button>
            </form>
            <ul className="timeline">{acts.map((a) => <li key={a.id}><div className="small muted"><span className="badge">{a.type}</span> {fmtTime(a.created_at)} · {a.who ?? 'System'}</div><div className="pre">{a.body}</div></li>)}</ul>
          </div>
        </div>
      </div>
    </>
  );
}
