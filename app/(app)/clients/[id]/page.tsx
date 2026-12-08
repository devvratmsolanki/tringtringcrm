import { requireRole } from '@/lib/auth';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { all, get } from '@/lib/db';
import { docs, isClientUpload } from '@/lib/docs';
import { formLink, type Row } from '@/lib/engine';
import { ASSIGN_ROLES, CLIENT_VIEW_ROLES, DEV_ROLES, FINANCE_ROLES, FORM, ONBOARDING_ROLES, PAYMENT_TERMS, QA_CHECKS, STAGES, TIMELINES, projectStatus } from '@/lib/sop';
import { invoices } from '@/lib/finance';
import { money } from '@/components/quote';
import { fmtDate, fmtTime } from '@/lib/time';
import * as A from '../../../actions';
import { Notice } from '@/components/ui';
import { QuoteView } from '@/components/quote';

const Id = ({ id }: { id: number }) => <input type="hidden" name="id" value={id} />;
/** Extra receivers for the email a Send button sends. Kept on the lead, so the next email offers the same people. */
const Cc = ({ l }: { l: Row }) => (
  <label className="small" style={{ display: 'block', marginBottom: 10, maxWidth: 520 }}>
    Goes to {l.email || 'nobody yet (this client has no email address)'}. Also send to (CC)
    <input name="cc" defaultValue={l.cc ?? ''} placeholder="accounts@client.com, owner@client.com" autoComplete="off" />
    <span className="muted">Optional. Separate addresses with commas. They also get the follow-ups and later emails for this client.</span>
  </label>
);
const show = (v: any) => (Array.isArray(v) ? v.join(', ') : String(v ?? '')) || '-';

/** A pick-list with a free-text escape: a value outside the list shows in "or type your own", which wins when filled. */
function Pick({ id, label, options, value }: { id: string; label: string; options: string[]; value?: string | null }) {
  const custom = value && !options.includes(value) ? value : '';
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} name={id} defaultValue={custom ? '' : value ?? ''}><option value="">Choose…</option>{options.map((o) => <option key={o}>{o}</option>)}</select>
      <input name={`${id}_other`} defaultValue={custom} placeholder="or type your own" aria-label={`${label}: your own wording`} maxLength={200} style={{ marginTop: 6 }} />
    </div>
  );
}

export default async function Client({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  const me = await requireRole(CLIENT_VIEW_ROLES); // the layout alone is not a guard: RSC requests can skip it
  const id = Number((await params).id);
  const c = get<Row>('select * from clients where id=?', id);
  if (!c) notFound();
  const l = get<Row>('select * from leads where id=?', c.lead_id)!;
  const form = JSON.parse(c.form), scope = JSON.parse(c.scope), qaDone: number[] = JSON.parse(c.qa);
  const files = all<Row>('select * from uploads where client_id=? order by id', id);
  const quotes = all<Row>('select * from quotations where client_id=? order by version desc', id);
  const q = quotes[0];
  const users = all<Row>(`select id, name, role from users where role in (${DEV_ROLES.map((r) => `'${r}'`).join(',')}) order by role='dev' desc, name`); // build roles only
  const acts = all<Row>('select a.*, u.name who from activities a left join users u on u.id=a.user_id where a.lead_id=? order by a.id desc limit 60', l.id);
  const allDocs = docs();
  const tasks = all<Row>('select t.*, u.name assignee from tasks t left join users u on u.id=t.user_id where t.lead_id=? and t.done_at is null order by t.id', l.id);
  // Delivery lead: runs SOP 2 for this client. Scope analysis and the ticket are theirs (an admin can step in).
  const owner = c.owner_id ? get<Row>('select id, name from users where id=?', c.owner_id) : null;
  const office = all<Row>("select id, name from users where role in ('admin','team') order by name");
  // Separation of duties: whoever built it (assigned, or handed it to QA) cannot check, vet or deliver it.
  const iBuilt = c.assignee_id === me.id || c.built_by === me.id;
  const builtNote = iBuilt && <p className="notice error" role="note">You {c.built_by === me.id ? 'handed this build to QA' : 'are the developer on this build'}, so this step has to be done by someone else. Sign in as another team member to continue; reassigning the developer does not change this.</p>;
  const scopeMine = me.role === 'admin' || !c.owner_id || c.owner_id === me.id;
  const link = formLink(c.token), back = `/clients/${id}`;
  const ps = projectStatus(c), viewOnly = !ONBOARDING_ROLES.includes(me.role);
  const invs = invoices('where i.client_id=?', id), accepted = quotes.some((x) => x.status === 'accepted');
  const items: Row[] = q ? [...JSON.parse(q.items), {}, {}, {}] : [];

  return (
    <>
      <div className="head">
        <div>
          <p className="small muted"><Link href="/clients">Onboarding</Link> / {l.company}</p>
          <h1>{l.company}</h1>
          <p className="muted">{l.name} · {l.email && <><a href={`mailto:${l.email}`}>{l.email}</a> · </>}<a href={`tel:${l.phone}`}>{l.phone}</a> · <Link href={`/leads/${l.id}`}>lead record</Link> · <Link href={`/leads/${l.id}#emails`}>emails</Link></p>
          {me.role === 'admin' ? (
            <form action={A.setOwner} className="row" style={{ alignItems: 'center', gap: 8, marginTop: 6 }}>
              <Id id={id} /><label htmlFor="owner_id" className="small muted" style={{ margin: 0 }}>Delivery lead</label>
              <select id="owner_id" name="owner_id" defaultValue={c.owner_id ?? ''} style={{ width: 'auto' }}><option value="">Anyone on the team</option>{office.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
              <button className="btn sm">Change</button>
            </form>
          ) : <p className="small muted" style={{ marginTop: 6 }}>Delivery lead: <strong>{owner?.name ?? 'anyone on the team'}</strong></p>}
        </div>
        {c.stage >= 9 && <Link className="btn" href={`/clients/${id}/pack`}>Delivery pack</Link>}
      </div>
      <Notice sp={await searchParams} />
      <ol className="steps" aria-label="Onboarding stages">{STAGES.slice(1, 10).map((s, i) => <li key={s} className={i + 1 < c.stage ? 'done' : i + 1 === c.stage ? 'now' : ''} aria-current={i + 1 === c.stage ? 'step' : undefined}>{i + 1}. {s}</li>)}</ol>
      <nav className="jump" aria-label="On this page">
        <a href="#now">Current step</a><a href="#documents">Documents</a><a href="#tasks">Tasks{tasks.length > 0 && <span>{tasks.length}</span>}</a><a href="#requirements">Requirements</a><a href="#activity">Activity</a><a href="#client-page">Client&apos;s page</a>
        {c.stage >= 9 && <Link href={`/clients/${id}/pack`}>Delivery pack</Link>}
      </nav>

      <div className="cols">
        <div>
          <div className="card now" id="now">
            <h2>{c.stage === 10 ? `Delivered on ${fmtDate(c.delivered_at)}` : `Now: stage ${c.stage}, ${STAGES[c.stage]}`}{ps && c.stage < 10 && <> <span className={`badge ${ps === 'Blocked' ? 'red' : ps === 'Live' ? 'green' : 'amber'}`}>{ps}</span></>}</h2>
            {c.stage >= 6 && c.stage < 10 && <p className="small muted">Developer: {users.find((x) => x.id === c.assignee_id)?.name ?? 'unassigned'} · <Link href={`/projects/${id}`}>developer view</Link> (where the developer sets In development, Blocked, Deploying and Live)</p>}
            {ps === 'Blocked' && c.blocked_reason && <p className="notice error">{c.blocked_reason}</p>}
            {viewOnly ? <p className="muted">Onboarding steps are run by sales and delivery. You can view this client and its invoices.</p> : <>

            {c.stage === 1 && <>
              <p>The onboarding email has not gone out. Send it, or send this link yourself and mark it as sent.</p>
              <p className="pre small"><a href={link} target="_blank" rel="noopener noreferrer">{link}</a></p>
              <div className="row">
                <form action={A.onboardingEmail}><Id id={id} /><Cc l={l} /><button className="btn primary">Send onboarding email</button></form>
                <form action={A.onboardingEmail}><Id id={id} /><input type="hidden" name="manual" value="1" /><button className="btn">I sent it myself</button></form>
              </div>
            </>}

            {c.stage === 2 && <>
              <p>Waiting for the client to submit the requirements form. Reminders go out on day 2 and day 4, and a call task appears on day 6.</p>
              <p className="pre small"><a href={link} target="_blank" rel="noopener noreferrer">{link}</a></p>
              <p className="muted">{Object.keys(form).length ? 'The client has saved a partial draft.' : 'The client has not started yet.'}</p>
            </>}

            {c.stage === 3 && q && <>
              {q.status === 'draft' && <>
                <p>Price the quotation. The system created this draft when the form came in; pricing rules are not automated yet, so line items are entered here.</p>
                <form action={A.saveQuote}>
                  <Id id={id} />
                  <div className="scroll"><table className="lines">
                    <thead><tr><th>Item</th><th>Qty</th><th>Unit price</th></tr></thead>
                    <tbody>{items.map((it, i) => (
                      <tr key={i}>
                        <td><input name="desc" defaultValue={it.desc ?? ''} aria-label={`Item ${i + 1} description`} /></td>
                        <td><input name="qty" type="number" min="0" step="any" defaultValue={it.qty ?? 1} aria-label={`Item ${i + 1} quantity`} /></td>
                        <td><input name="price" type="number" min="0" step="any" defaultValue={it.price ?? ''} aria-label={`Item ${i + 1} unit price`} /></td>
                      </tr>
                    ))}</tbody>
                  </table></div>
                  <div className="fields" style={{ marginTop: 12 }}>
                    <div className="field"><label htmlFor="tax_pct">Tax %</label><input id="tax_pct" name="tax_pct" type="number" min="0" max="100" step="any" defaultValue={q.tax_pct} /></div>
                    <div className="field"><label htmlFor="valid_until">Valid until</label><input id="valid_until" name="valid_until" type="date" defaultValue={q.valid_until ?? ''} /></div>
                    <Pick id="timeline" label="Delivery timeline" options={TIMELINES} value={q.timeline} />
                  </div>
                  <Pick id="payment_terms" label="Payment terms" options={PAYMENT_TERMS} value={q.payment_terms} />
                  <div className="row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <button className="btn">Save draft</button>
                    {/* Same form: approving saves the items, dates and terms on screen first. */}
                    <button className="btn primary" formAction={A.approveQuote}>Approve version {q.version}</button>
                    <span className="small muted">Approving saves what is above first.</span>
                  </div>
                </form>
                <h3>Preview</h3>
                <QuoteView q={q} lead={l} />
              </>}
              {q.status !== 'draft' && <QuoteView q={q} lead={l} />}
              <p style={{ marginTop: 12 }}><Link className="btn" href={`/clients/${id}/quote/${q.version}`}>Download quotation (PDF)</Link></p>
              {q.status === 'approved' && <div className="row" style={{ marginTop: 12 }}>
                <form action={A.sendQuote}><Id id={id} /><Cc l={l} /><button className="btn primary">Send to the client</button></form>
                <form action={A.sendQuote}><Id id={id} /><input type="hidden" name="manual" value="1" /><button className="btn">I sent it myself</button></form>
              </div>}
              {q.status === 'sent' && <form action={A.quoteAnswer} style={{ marginTop: 12 }}>
                <Id id={id} />
                <p>Sent {fmtTime(q.sent_at)}. The client can answer on their own page, or record their answer here.</p>
                <div className="field"><label htmlFor="qnote">Note (what they want changed, or why they declined)</label><input id="qnote" name="note" /></div>
                <div className="row">
                  <button className="btn primary" name="answer" value="accepted">Accepted</button>
                  <button className="btn" name="answer" value="changes">Changes requested</button>
                  <button className="btn" name="answer" value="declined">Declined</button>
                </div>
              </form>}
              {q.status === 'declined' && <form action={A.quoteAnswer} style={{ marginTop: 12 }}>
                <Id id={id} /><input type="hidden" name="answer" value="changes" />
                <p className="notice error">The client declined version {q.version}. Speak to them within one working day.</p>
                <div className="field"><label htmlFor="rnote">What was agreed</label><input id="rnote" name="note" /></div>
                <button className="btn primary">Start a revised version</button>
              </form>}
            </>}

            {c.stage === 4 && <>
              <p>The quotation is accepted. Scope analysis starts by itself, with a task for {owner?.name ?? 'the team'}, as soon as both documents below are signed.</p>
              <ul className="checks">
                {([['NDA', c.nda_signed_at], ['Contract', c.contract_signed_at]] as const).map(([name, at]) => (
                  <li key={name} className={at ? 'ok' : 'wait'}>{name}: {at ? `signed ${fmtDate(at)}` : 'not signed yet'}</li>
                ))}
              </ul>
              {c.nda_signed_at && c.contract_signed_at
                ? <form action={A.startScope}><Id id={id} /><button className="btn primary">Start scope analysis</button></form>
                : <a className="btn primary" href="#documents">Mark or upload the signed {!c.nda_signed_at && !c.contract_signed_at ? 'documents' : !c.nda_signed_at ? 'NDA' : 'contract'}</a>}
            </>}

            {c.stage === 5 && <form action={A.saveScope}>
              <Id id={id} />
              <fieldset disabled={!scopeMine} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
              <p>Write the scope note, then raise the ticket. Check the scope against the accepted quotation first.</p>
              {scopeMine
                ? owner && <p className="small muted">Scope analysis for this client is {owner.id === me.id ? 'yours' : `${owner.name}'s step; you can act as admin`}.</p>
                : <p className="notice" role="note">Scope analysis for this client is {owner!.name}'s step, so this form is read-only for you. An admin can change the delivery lead at the top of this page.</p>}
              <div className="field"><label htmlFor="in">In scope</label><textarea id="in" name="in" defaultValue={scope.in ?? ''} /></div>
              <div className="field"><label htmlFor="out">Out of scope</label><textarea id="out" name="out" defaultValue={scope.out ?? ''} /></div>
              <div className="field"><label htmlFor="assumptions">Assumptions</label><textarea id="assumptions" name="assumptions" defaultValue={scope.assumptions ?? ''} /></div>
              <div className="field"><label htmlFor="client">What the client still has to provide</label><textarea id="client" name="client" defaultValue={scope.client ?? ''} /></div>
              <div className="field"><label htmlFor="criteria">Acceptance criteria (the checks QA will run)</label><textarea id="criteria" name="criteria" defaultValue={scope.criteria ?? ''} /></div>
              <div className="fields">
                <div className="field"><label htmlFor="due_date">Due date</label><input id="due_date" name="due_date" type="date" defaultValue={c.due_date ?? form.q11 ?? ''} /></div>
                <div className="field"><label htmlFor="assignee_id">Developer</label><select id="assignee_id" name="assignee_id" defaultValue={c.assignee_id ?? ''}><option value="">Choose</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.role})</option>)}</select></div>
              </div>
              <div className="row"><button className="btn">Save scope</button><button className="btn primary" name="ticket" value="1">Create the Jira ticket and start development</button></div>
              </fieldset>
            </form>}

            {c.stage === 6 && <form action={A.toQa}>
              <Id id={id} />
              <p>{ps}{c.qa_rounds ? ` (after ${c.qa_rounds} QA round${c.qa_rounds > 1 ? 's' : ''})` : ''}. Hand over when the MVP meets every acceptance criterion and has been tested with real calls.</p>
              <div className="field"><label htmlFor="devnote">Test number and notes for QA</label><input id="devnote" name="note" /></div>
              <button className="btn primary">Hand to QA</button>
            </form>}

            {c.stage >= 7 && c.stage <= 9 && builtNote}
            {c.stage === 7 && <form action={A.qa}>
              <Id id={id} />
              <p>Run every check by making real calls. Round {c.qa_rounds + 1}.</p>
              {!iBuilt && !scopeMine && <p className="notice" role="note">QA for this client is {owner!.name}'s step, so this checklist is read-only for you. An admin can change the delivery lead at the top of this page.</p>}
              <fieldset disabled={iBuilt || !scopeMine} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
              {QA_CHECKS.map((t, i) => <label className="opt" key={i}><input type="checkbox" name="check" value={i} defaultChecked={qaDone.includes(i)} />{t}</label>)}
              <div className="field" style={{ marginTop: 10 }}><label htmlFor="qanote">Note for development (when failing)</label><input id="qanote" name="note" /></div>
              <div className="row">
                <button className="btn">Save checklist</button>
                <button className="btn primary" name="result" value="pass">All pass: send to vetting</button>
                <button className="btn" name="result" value="fail">Fail: back to development</button>
              </div>
              </fieldset>
            </form>}

            {c.stage === 8 && <form action={A.vet}>
              <Id id={id} />
              <p>Call the agent the way the client&apos;s own customer would, and compare it with what was promised in the demo and the quotation.</p>
              <div className="field"><label htmlFor="vetnote">What needs fixing (when sending back)</label><input id="vetnote" name="note" /></div>
              <div className="row"><button className="btn primary" name="result" value="approve">Approve for delivery</button><button className="btn" name="result" value="reject">Send back to development</button></div>
            </form>}

            {c.stage === 9 && <>
              <p>Vetted by {c.vetted_by} on {fmtDate(c.vetted_at)}. The developer deploys the agent and marks it Live with its production details. Then open the delivery pack, run the delivery call, send the pack and mark as delivered.</p>
              {c.live_details ? <p><b>Live:</b> <span className="pre">{c.live_details}</span></p> : <p className="notice info">Waiting for the developer to mark the agent Live ({ps}).</p>}
              <div className="row"><Link className="btn" href={`/clients/${id}/pack`}>Open the delivery pack</Link><form action={A.deliver}><Id id={id} /><Cc l={l} /><button className="btn primary" disabled={ps !== 'Live'}>Mark as delivered</button></form></div>
            </>}

            {c.stage >= 5 && ASSIGN_ROLES.includes(me.role) && <form action={A.reassign} className="row" style={{ marginTop: 14 }}>
              <Id id={id} />
              <label htmlFor="reassign" className="small">Reassign developer</label>
              <select id="reassign" name="assignee_id" defaultValue={c.assignee_id ?? ''} style={{ width: 220 }}><option value="">Choose</option>{users.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.role})</option>)}</select>
              <button className="btn sm">Reassign</button>
            </form>}

            {c.stage === 10 && <p>Check-in calls are scheduled for day 7 and day 30. A new request from this client is new scope and gets its own quotation.</p>}
            </>}
          </div>

          {(FINANCE_ROLES.includes(me.role) || invs.length > 0) && <div className="card" id="invoices">
            <h2>Invoices ({invs.length})</h2>
            {invs.length > 0 && <div className="scroll"><table><tbody>{invs.map((i) => <tr key={i.id}><td>{FINANCE_ROLES.includes(me.role) ? <Link href={`/finance/invoices/${i.id}`}>{i.number}</Link> : i.number}</td><td><span className={`badge ${i.state === 'Paid' ? 'green' : i.state === 'Overdue' ? 'red' : i.state === 'Draft' ? '' : 'amber'}`}>{i.state}</span></td><td className="num">{money(i.total)}</td><td className="num muted">balance {money(i.balance)}</td></tr>)}</tbody></table></div>}
            {FINANCE_ROLES.includes(me.role) && (accepted ? <form action={A.createInvoice} style={{ marginTop: 10 }}><Id id={id} /><button className="btn">Create invoice from the accepted quotation</button></form> : <p className="muted small">An invoice can be created once the client accepts a quotation.</p>)}
          </div>}

          {c.ticket && <details className="card" id="ticket" open={c.stage === 6}><summary>Ticket {c.jira_key ? <a href={c.jira_url}>{c.jira_key}</a> : '(copy into Jira)'}</summary><div className="pre small">{c.ticket}</div></details>}

          <details className="card" id="requirements" open={c.stage === 3 || c.stage === 5}>
            <summary>Requirements {c.form_submitted_at ? `(submitted ${fmtDate(c.form_submitted_at)})` : '(not submitted)'}</summary>
            {l.requirements && <><h3>From the requirements call</h3><p className="pre">{l.requirements}</p></>}
            <table><tbody>{FORM.filter((x) => x.type !== 'file').map((x) => <tr key={x.id}><td style={{ width: '40%' }} className="muted">{x.label}</td><td className="pre">{show(form[x.id])}</td></tr>)}</tbody></table>
            <h3>Files ({files.length})</h3>
            {files.length === 0 ? <p className="muted">None uploaded.</p> : files.map((f) => <div key={f.id}><a href={`/api/files/${f.id}`}>{f.filename}</a> <span className="muted small">· {FORM.find((x) => x.id === f.question)?.label}</span></div>)}
          </details>

          {quotes.length > 1 && <details className="card"><summary>Earlier quotation versions ({quotes.length - 1})</summary>{quotes.slice(1).map((x) => <div key={x.id} style={{ marginBottom: 16 }}><span className="badge">{x.status}</span> <Link className="small" href={`/clients/${id}/quote/${x.version}`}>Download (PDF)</Link><QuoteView q={x} lead={l} /></div>)}</details>}

          <div className="card" id="activity">
            <h2>Activity</h2>
            <form action={A.addNote} className="row" style={{ marginBottom: 12 }}>
              <input type="hidden" name="id" value={l.id} /><input type="hidden" name="back" value={back} />
              <input name="body" placeholder="Add a note" style={{ flex: 1, minWidth: 180 }} aria-label="Note" required /><button className="btn">Add</button>
            </form>
            <ul className="timeline">{acts.map((a) => <li key={a.id}><div className="small muted"><span className="badge">{a.type}</span> {fmtTime(a.created_at)} · {a.who ?? 'System'}</div><div className="pre">{a.body}</div></li>)}</ul>
          </div>
        </div>

        <div>
          <div className="card" id="documents">
            <h2>Documents</h2>
            {([['nda', 'NDA', c.nda_signed_at], ['contract', 'Contract', c.contract_signed_at]] as const).map(([k, name, at]) => (
              <form action={A.toggleDoc} key={k} className="spread" style={{ marginBottom: 8 }}>
                <Id id={id} /><input type="hidden" name="doc" value={k} />
                <span>{name} {at ? <span className="badge green">signed {fmtDate(at)}</span> : <span className="badge amber">not signed</span>}</span>
                <button className="btn sm">{at ? 'Undo' : 'Mark signed'}</button>
              </form>
            ))}
            {files.filter((f) => ['nda', 'contract'].includes(f.question)).map((f) => <div key={f.id} className="small"><a href={`/api/files/${f.id}`}>{f.question === 'nda' ? 'NDA' : 'Contract'}: {f.filename}</a> <span className="muted">· {fmtDate(f.created_at)}</span></div>)}
            {files.some((f) => isClientUpload(f.question)) && <><h3>Sent by the client from their link</h3>{files.filter((f) => isClientUpload(f.question)).map((f) => <div key={f.id} className="small"><a href={`/api/files/${f.id}`}>{allDocs.find((d) => 'client-' + d.code === f.question)?.title ?? 'Other document'}: {f.filename}</a> <span className="muted">· {fmtDate(f.created_at)}</span></div>)}</>}
            {!viewOnly && <form action={A.uploadDoc} className="row" style={{ marginTop: 10 }}>
              <Id id={id} />
              <select name="doc" aria-label="Document" defaultValue="nda" style={{ width: 120 }}><option value="nda">NDA</option><option value="contract">Contract</option></select>
              <input type="file" name="file" aria-label="Signed file" accept=".pdf,.doc,.docx,.png,.jpg,.jpeg" required style={{ flex: 1, minWidth: 180 }} />
              <button className="btn sm">Upload signed copy</button>
            </form>}
            <p className="small muted">Uploading a signed copy here marks it signed. A copy the client uploads from their link is listed above for you to check first.</p>
            <h3>Documents for this client</h3>
            <ul className="plain doclist">{allDocs.filter((d) => d.code !== 'usage').map((d) => (
              <li key={d.code}><Link href={`/clients/${id}/docs/${d.code}`}>{d.title}</Link>
                <span className="small muted"> · {c.stage >= d.from ? 'on the client\'s link' : `on their link from stage ${d.from}`}{d.sign ? ' · for signature' : ''}</span></li>
            ))}
              <li><Link href={`/clients/${id}/pack`}>Delivery and handover pack</Link><span className="small muted"> · {c.stage >= 10 ? 'on the client\'s link' : c.stage >= 9 ? 'ready; on their link once delivered' : 'after vetting'}</span></li>
            </ul>
            <p className="small muted">Open one to print or save it as a PDF, filled in for this client. Edit the wording under <Link href="/templates#documents">Email templates</Link>.</p>
          </div>

          <div className="card" id="tasks">
            <h2>Open tasks</h2>
            {tasks.length === 0 ? <p className="muted">None.</p> : tasks.map((t) => (
              <form action={A.doneTask} key={t.id} className="spread" style={{ marginBottom: 8 }}>
                <input type="hidden" name="id" value={t.id} /><input type="hidden" name="back" value={back} />
                <span>{t.title}{t.assignee && <span className="badge" style={{ marginLeft: 6 }}>{t.assignee}</span>}{t.due_at && <span className="muted small"> · due {fmtTime(t.due_at)}</span>}</span><button className="btn sm">Done</button>
              </form>
            ))}
          </div>

          <div className="card" id="client-page">
            <h2>Client&apos;s page</h2>
            <p className="pre small"><a href={link} target="_blank" rel="noopener noreferrer">{link}</a></p>
            <p className="small muted">The client fills the form here, then sees and answers the quotation on the same link. After delivery they raise support issues on it, so it does not expire.</p>
            {!viewOnly && <form action={A.regenerateLink}><Id id={id} /><button className="btn sm">Regenerate link</button> <span className="small muted">The old link stops working at once.</span></form>}
          </div>
        </div>
      </div>
    </>
  );
}
