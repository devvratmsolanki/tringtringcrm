import { requireRole } from '@/lib/auth';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { all, get } from '@/lib/db';
import type { Row } from '@/lib/engine';
import { INDUSTRIES, INTAKE_ROLES, LOST_REASONS, ONBOARDING_ROLES, PERSONAL_ATTEMPTS, PERSONAL_OUTCOMES, QUALITY, SALES_ROLES, SEGMENTS, STATUSES } from '@/lib/sop';
import { fmtDate, fmtTime } from '@/lib/time';
import { addNote, changeStatus, doneTask, logCallAttempt, missedDemo, rateQuality, toggleDnc, updateLead } from '../../../actions';
import { Notice, StatusBadge } from '@/components/ui';
import { StatusForm } from '@/components/client';

export default async function Lead({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  const u = await requireRole([...new Set([...INTAKE_ROLES, ...ONBOARDING_ROLES])]); // the layout alone is not a guard: RSC requests can skip it
  const sales = SALES_ROLES.includes(u.role), canEdit = INTAKE_ROLES.includes(u.role);
  const id = Number((await params).id);
  const l = get<Row>('select * from leads where id=?', id);
  if (!l) notFound();
  const client = get<Row>('select id from clients where lead_id=?', id);
  // Growth sees the sales history only, not onboarding, finance or support entries.
  const acts = all<Row>('select a.*, u.name who from activities a left join users u on u.id=a.user_id where a.lead_id=? order by a.id desc', id)
    .filter((a) => ONBOARDING_ROLES.includes(u.role) || !['onboarding', 'finance', 'support', 'project'].includes(a.type));
  const tasks = all<Row>('select * from tasks where lead_id=? and done_at is null order by id', id);
  const emails = all<Row>('select * from emails where lead_id=? order by id desc', id);
  const jobs = all<Row>('select kind, due_at from jobs where lead_id=? and done_at is null order by due_at', id);
  const uses = (l.use_cases ?? '').split(', ');
  const back = `/leads/${id}`;

  return (
    <>
      <div className="head">
        <div>
          <p className="small muted"><Link href="/leads">Leads</Link> / {l.name}</p>
          <h1>{l.name} {l.company && <span className="muted">· {l.company}</span>}</h1>
          <div className="row"><StatusBadge s={l.status} />{l.status === 'Lost' && <span className="muted">{l.lost_reason}</span>}{l.status === 'Nurture' && <span className="muted">follow up {fmtDate(l.nurture_date)}</span>}{l.demo_at && l.status === 'Demo scheduled' && <span className="muted">demo {fmtTime(l.demo_at)}</span>}{l.do_not_contact ? <span className="badge red">Do not contact</span> : null}</div>
        </div>
        {client && ONBOARDING_ROLES.includes(u.role) && <Link className="btn" href={`/clients/${client.id}`}>Open onboarding</Link>}
      </div>
      <Notice sp={await searchParams} />
      <nav className="jump" aria-label="On this page">
        <a href="#status">Status</a><a href="#tasks">Tasks{tasks.length > 0 && <span>{tasks.length}</span>}</a><a href="#activity">Activity</a><a href="#emails">Emails{emails.length > 0 && <span>{emails.length}</span>}</a><a href="#details">Details</a><a href="#quality">Quality</a>
        {l.phone && <a className="call" href={`tel:${l.phone}`}>Call {l.phone}</a>}
      </nav>

      <div className="cols">
        <div>
          <div className="card" id="details">
            <h2>Details</h2>
            <form action={updateLead}>
              <input type="hidden" name="id" value={id} />
              <div className="fields">
                <div className="field"><label htmlFor="name">Contact name</label><input id="name" name="name" defaultValue={l.name} required /></div>
                <div className="field"><label htmlFor="phone">Phone</label><input id="phone" name="phone" defaultValue={l.phone} required /></div>
                <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" defaultValue={l.email ?? ''} /></div>
                <div className="field"><label htmlFor="company">Company</label><input id="company" name="company" defaultValue={l.company ?? ''} /></div>
                <div className="field"><label htmlFor="source">Source or campaign</label><input id="source" name="source" defaultValue={l.source ?? ''} /></div>
                <div className="field"><label htmlFor="website">Website</label><input id="website" name="website" defaultValue={l.website ?? ''} /></div>
                <div className="field"><label htmlFor="segment">Segment</label><select id="segment" name="segment" defaultValue={l.segment ?? ''}><option value="">Not known yet</option>{Object.keys(SEGMENTS).map((s) => <option key={s}>{s}</option>)}</select></div>
                <div className="field"><label htmlFor="industry">Industry</label><select id="industry" name="industry" defaultValue={l.industry ?? ''}><option value="">Not known yet</option>{INDUSTRIES.map((s) => <option key={s}>{s}</option>)}</select></div>
                <div className="field"><label htmlFor="demo_slug">Demo slug</label><input id="demo_slug" name="demo_slug" defaultValue={l.demo_slug ?? ''} /></div>
              </div>
              <div className="field"><label htmlFor="interest">How they showed interest</label><input id="interest" name="interest" defaultValue={l.interest ?? ''} /></div>
              <details className="field"><summary>Use cases ({uses.filter(Boolean).length} selected)</summary>
                {Object.entries(SEGMENTS).map(([seg, list]) => (
                  <div className="opt-group" key={seg}><div className="opt-group-h">{seg}</div>
                    <div className="opts">{list.map((x) => <label className="opt" key={x}><input type="checkbox" name="use_cases" value={x} defaultChecked={uses.includes(x)} />{x}</label>)}</div>
                  </div>
                ))}
              </details>
              <div className="field"><label htmlFor="requirements">Requirements summary (from the requirements call)</label><textarea id="requirements" name="requirements" defaultValue={l.requirements ?? ''} /></div>
              {canEdit && <button className="btn primary">Save details</button>}
            </form>
          </div>

          <div className="card" id="activity">
            <h2>Activity</h2>
            <form action={addNote} className="row" style={{ marginBottom: 12, alignItems: 'flex-start' }}>
              <input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} />
              <select name="type" style={{ width: 110 }} aria-label="Entry type"><option value="note">Note</option><option value="call">Call</option></select>
              <input name="body" placeholder="Log a call or add a note" style={{ flex: 1, minWidth: 180 }} aria-label="Note" required />
              <button className="btn">Add</button>
            </form>
            <ul className="timeline">{acts.map((a) => (
              <li key={a.id}><div className="small muted"><span className="badge">{a.type}</span> {fmtTime(a.created_at)} · {a.who ?? 'System'}</div><div className="pre">{a.body}</div></li>
            ))}</ul>
          </div>
        </div>

        <div className="first-sm">
          <div className="card" id="status">
            <h2>Status</h2>
            {!sales ? <p className="muted">Status changes are made by the team.</p> : l.status === 'Closed'
              ? <p className="muted">Closed. This client is now tracked in onboarding.</p>
              : <StatusForm action={changeStatus} id={id} current={l.status} statuses={[...STATUSES]} reasons={LOST_REASONS} contact={`${l.name} at ${l.email ?? '(no email yet)'}`} />}
            {sales && l.status === 'No response' && <div className="sub">
              <h3>Personal calls: {l.manual_attempts} of {PERSONAL_ATTEMPTS}</h3>
              {l.manual_attempts >= PERSONAL_ATTEMPTS
                ? <p className="notice info">No contact after {PERSONAL_ATTEMPTS} personal attempts. Set Lost with reason &quot;unreachable&quot;, or Nurture with a date, above.</p>
                : <form action={logCallAttempt} className="row">
                    <input type="hidden" name="id" value={id} />
                    <select name="outcome" aria-label="How the call went" defaultValue="no answer" style={{ width: 150 }}>{PERSONAL_OUTCOMES.map((o) => <option key={o}>{o}</option>)}</select>
                    <input name="note" placeholder="Note (optional)" aria-label="Call note" maxLength={1000} style={{ flex: 1, minWidth: 140 }} />
                    <button className="btn">Log call attempt</button>
                  </form>}
            </div>}
            {sales && l.status === 'Demo scheduled' && <form action={missedDemo} className="mt"><input type="hidden" name="id" value={id} /><button className="btn">Lead missed the demo</button></form>}
          </div>

          <div className="card" id="tasks">
            <h2>Open tasks</h2>
            {tasks.length === 0 ? <p className="muted">None.</p> : tasks.map((t) => (
              <form action={doneTask} key={t.id} className="spread" style={{ marginBottom: 8 }}>
                <input type="hidden" name="id" value={t.id} /><input type="hidden" name="back" value={back} />
                <span>{t.title}{t.due_at && <span className="muted small"> · due {fmtTime(t.due_at)}</span>}</span><button className="btn sm">Done</button>
              </form>
            ))}
            {jobs.length > 0 && <><h3>Scheduled automation</h3>{jobs.map((j, i) => <div key={i} className="small muted">{j.kind.replace('_', ' ')} · {fmtTime(j.due_at)}</div>)}</>}
          </div>

          <div className="card" id="quality">
            <h2>Lead quality</h2>
            {!sales ? <p>{l.quality ? <><b>{l.quality}</b>. {l.quality_reason}</> : <span className="muted">Not rated yet.</span>}</p> : <form action={rateQuality}>
              <input type="hidden" name="id" value={id} />
              <div className="field"><label htmlFor="quality-select">Rating for the growth team</label><select id="quality-select" name="quality" defaultValue={l.quality ?? ''} required><option value="" disabled>Choose</option>{QUALITY.map((q) => <option key={q}>{q}</option>)}</select></div>
              <div className="field"><label htmlFor="reason">One-line reason</label><input id="reason" name="reason" defaultValue={l.quality_reason ?? ''} required /></div>
              <button className="btn">Save rating</button>
            </form>}
          </div>

          <div className="card" id="emails">
            <h2>Emails ({emails.length})</h2>
            {emails.length === 0 ? <p className="muted">None yet.</p> : emails.map((e) => (
              <details key={e.id} style={{ marginBottom: 8 }}>
                <summary><span className={`badge ${e.status === 'sent' ? 'green' : e.status === 'failed' ? 'red' : 'amber'}`}>{e.status === 'logged' ? 'not sent' : e.status}</span> {e.subject}</summary>
                <div className="small muted">{fmtTime(e.created_at)} · to {e.to_addr}{e.error && ` · ${e.error}`}{e.code && e.code !== 'FORM' && <> · <Link href={`/templates#s${e.code}`}>edit template {e.code}</Link></>}</div>
                <div className="pre small">{e.body}</div>
              </details>
            ))}
          </div>

          {sales && <div className="card">
            <form action={toggleDnc}><input type="hidden" name="id" value={id} /><button className="btn">{l.do_not_contact ? 'Remove Do not contact' : 'Mark Do not contact'}</button></form>
            <p className="small muted" style={{ marginTop: 8 }}>Do not contact stops every call and email to this lead.</p>
          </div>}
        </div>
      </div>
    </>
  );
}
