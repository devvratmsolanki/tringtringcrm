import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { all, get } from '@/lib/db';
import { clientIp, limited } from '@/lib/auth';
import type { Row } from '@/lib/engine';
import { FORM, useCaseGroups, type Part, type Question } from '@/lib/sop';
import { todayLocal } from '@/lib/time';
import Link from 'next/link';
import { docs, isClientUpload } from '@/lib/docs';
import { fmtDate } from '@/lib/time';
import { clientQuoteAnswer, clientUpload, raiseIssue, submitForm } from '../../actions';
import { Logo, Notice } from '@/components/ui';
import { ThemeToggle } from '@/components/client';
import { QuoteView } from '@/components/quote';

export const metadata: Metadata = { title: 'Tring Tring onboarding', robots: { index: false, follow: false } };

// "virtual" is underlined wherever an option mentions it.
const opt = (o: string) => o.split('virtual').flatMap((t, i) => (i ? [<u key={i}>virtual</u>, t] : [t]));
const star = <span aria-hidden="true" style={{ color: 'var(--brand)' }}> *</span>;

/** One part of a multi-part question: a labelled input, or a row of options. */
function PartField({ p, form }: { p: Part; form: Record<string, any> }) {
  const v = form[p.id], label = <>{p.label}{p.required && star}</>;
  if (p.type === 'choice' || p.type === 'checks')
    return (
      <fieldset className="part wide"><legend>{label}{p.required && <span className="sr-only"> (required)</span>}</legend>
        <div className="opts">{p.options!.map((o) => <label className="opt" key={o}><input type={p.type === 'choice' ? 'radio' : 'checkbox'} name={p.id} value={o} defaultChecked={p.type === 'choice' ? v === o : (v ?? []).includes(o)} /><span>{opt(o)}</span></label>)}</div>
      </fieldset>
    );
  const a = { id: p.id, name: p.id, defaultValue: v ?? '', placeholder: p.placeholder, 'aria-required': p.required || undefined };
  return (
    <div className={p.type === 'long' || (p.type === 'text' && p.id.endsWith('_line')) ? 'part wide' : 'part'}>
      <label htmlFor={p.id}>{label}</label>
      {p.type === 'long' ? <textarea {...a} rows={2} maxLength={2000} />
        : p.type === 'tel' ? <input {...a} type="tel" inputMode="tel" autoComplete="tel" maxLength={20} pattern={'\\+?[0-9][0-9 \\(\\)\\-]{6,18}'} title="A phone number with 7 to 15 digits, for example +91 98765 43210" />
        : p.type === 'number' ? <input {...a} type="number" inputMode="numeric" min={1} max={9999999} step={1} />
        : <input {...a} type={p.type} maxLength={p.type === 'time' ? undefined : 200} autoComplete={p.type === 'email' ? 'email' : undefined} />}
    </div>
  );
}

function Field({ q, v, n, industry, form }: { q: Question; v: any; n: number; industry?: string; form: Record<string, any> }) {
  const label = <>{n}. {q.label}{q.required && <span aria-hidden="true" style={{ color: 'var(--brand)' }}> *</span>}</>;
  const note = q.note && <div className="small muted" style={{ marginBottom: 6 }}>{q.note}</div>;
  if (q.parts) {
    const groups = [...new Set(q.parts.map((p) => p.group ?? ''))];
    return (
      <fieldset className="field" style={{ border: 0, padding: 0, margin: '0 0 18px' }}>
        <legend style={{ fontWeight: 600, padding: 0, marginBottom: 4 }}>{label}{q.required && <span className="sr-only"> (required)</span>}</legend>{note}
        {groups.map((g) => (
          <div key={g} className={g ? 'opt-group' : undefined}>{g && <div className="opt-group-h">{g}</div>}
            <div className="parts">{q.parts!.filter((p) => (p.group ?? '') === g).map((p) => <PartField key={p.id} p={p} form={form} />)}</div>
          </div>
        ))}
      </fieldset>
    );
  }
  if (q.type === 'choice' || q.type === 'checks')
    return (
      <fieldset className="field" style={{ border: 0, padding: 0, margin: '0 0 18px' }}>
        <legend style={{ fontWeight: 600, padding: 0, marginBottom: 4 }}>{label}{q.required && <span className="sr-only"> (required)</span>}</legend>{note}
        {(() => {
          const group = ([g, opts]: [string, string[]]) => (
            <div key={g} className={g ? 'opt-group' : undefined}>{g && <div className="opt-group-h">{g}</div>}
              <div className={opts.length > 5 || g ? 'opts' : ''}>{opts.map((o) => (
                <label className="opt" key={o}><input type={q.type === 'choice' ? 'radio' : 'checkbox'} name={q.id} value={o} defaultChecked={q.type === 'choice' ? v === o : (v ?? []).includes(o)} />{o}</label>
              ))}</div>
            </div>
          );
          if (q.id !== 'q12') return Object.entries(q.groups ?? { '': q.options! }).map(group);
          // Use cases: the client's industry first, then what any business needs; the rest sits one click away.
          const { main, more } = useCaseGroups(industry);
          const picked = Object.values(more).flat().filter((o) => (v ?? []).includes(o)).length;
          return <>
            {Object.entries(main).map(group)}
            <details className="more-opts" open={picked > 0}><summary>More use cases, by type{picked > 0 && ` (${picked} selected)`}</summary>{Object.entries(more).map(group)}</details>
          </>;
        })()}
      </fieldset>
    );
  // aria-required, not required: drafts are saved with gaps, and the server lists what is missing on submit.
  const p = { id: q.id, name: q.id, defaultValue: v ?? '', 'aria-required': q.required || undefined };
  return (
    <div className="field" style={{ marginBottom: 18 }}>
      <label htmlFor={q.id} style={{ fontSize: 14 }}>{label}</label>{note}
      {q.type === 'long' ? <textarea {...p} maxLength={5000} /> : q.type === 'file' ? <input id={q.id} name={q.id} type="file" multiple /> : <input {...p} type={q.type === 'url' ? 'url' : q.type === 'date' ? 'date' : 'text'} placeholder={q.type === 'url' ? 'https://' : undefined} maxLength={q.type === 'date' ? undefined : 300} min={q.type === 'date' ? todayLocal() : undefined} />}
    </div>
  );
}

export default async function Onboarding({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { token } = await params;
  // Public page: throttle per network before the token lookup, so links cannot be guessed at speed.
  if (limited('page:' + (await clientIp()), 120)) return <div className="wrap" style={{ padding: 24 }}><Logo /><p className="notice error" role="alert">Too many requests. Wait a minute, then reload this page.</p></div>;
  const c = get<Row>('select * from clients where token=?', token);
  if (!c) notFound();
  const l = get<Row>('select * from leads where id=?', c.lead_id)!;
  const form = JSON.parse(c.form);
  const files = all<Row>('select filename, question from uploads where client_id=?', c.id);
  const q = get<Row>("select * from quotations where client_id=? and status in ('sent','accepted') order by version desc limit 1", c.id);
  const tickets = c.stage === 10 ? all<Row>("select id, title, status, created_at, updated_at from tickets where client_id=? and raised_by='client' order by id desc limit 50", c.id) : [];
  const myDocs = docs().filter((d) => d.code !== 'usage' && c.stage >= d.from), sent = all<Row>("select question, filename, created_at from uploads where client_id=? and question like 'client-%' order by id", c.id);
  const steps = [['Form', 3], ['Quotation', 4], ['Contract', 5], ['Build', 9], ['Delivery', 10]] as const;

  return (
    <main className="narrow" id="main">
      <div className="spread" style={{ marginBottom: 24 }}><Logo href={`/onboarding/${token}`} /><ThemeToggle /></div>
      <h1>Welcome, {l.company}</h1>
      <p className="tagline">High Fidelity Conversations. Powered by AI.</p>
      <ol className="steps" aria-label="Your progress" style={{ marginTop: 16 }}>{steps.map(([name, doneAt], i) => {
        const startsAt = i === 0 ? 0 : steps[i - 1][1];
        return <li key={name} className={c.stage >= doneAt ? 'done' : c.stage >= startsAt ? 'now' : ''}>{name}</li>;
      })}</ol>
      <Notice sp={await searchParams} />

      {c.stage === 10 && c.live_details && <div className="card now" id="live">
        <h2>Your agent is live</h2>
        <p className="pre" style={{ fontSize: 16, fontWeight: 600 }}>{c.live_details}</p>
        <p className="small muted">Delivered on {fmtDate(c.delivered_at)}. Everything else is in your <Link href={`/onboarding/${token}/pack`}>delivery and handover pack</Link>.</p>
      </div>}

      {!c.form_submitted_at ? (
        <form action={submitForm} className="card">
          <input type="hidden" name="token" value={token} />
          <p>Tell us how your AI voice agent should sound and work. You can save and come back to this link any time. Questions marked <span style={{ color: 'var(--brand)' }}>*</span> are needed before you submit.</p>
          {FORM.map((x, i) => (
            <div key={x.id}>
              <Field q={x} v={form[x.id]} n={i + 1} industry={l.industry} form={form} />
              {x.type === 'file' && files.filter((f) => f.question === x.id).length > 0 && <p className="small muted" style={{ marginTop: -10 }}>Already uploaded: {files.filter((f) => f.question === x.id).map((f) => f.filename).join(', ')}</p>}
            </div>
          ))}
          <div className="row"><button className="btn" name="intent" value="save">Save and continue later</button><button className="btn primary" name="intent" value="submit">Submit</button></div>
        </form>
      ) : q ? (
        <div className="card">
          <h2>Your quotation</h2>
          <QuoteView q={q} lead={l} />
          <p><Link className="btn" href={`/onboarding/${token}/quote`}>Download quotation (PDF)</Link></p>
          {q.status === 'accepted' ? <p className="notice ok" style={{ marginTop: 12 }}>{c.stage === 10 ? 'Your agent has been delivered.' : c.stage > 4 ? 'You accepted this quotation. Your agent is in progress.' : 'You accepted this quotation. The contract comes next.'}</p> : (
            <>
              <form action={clientQuoteAnswer} style={{ marginTop: 16 }}><input type="hidden" name="token" value={token} /><button className="btn primary" name="answer" value="accepted">Accept this quotation</button></form>
              <form action={clientQuoteAnswer} style={{ marginTop: 16 }}>
                <input type="hidden" name="token" value={token} />
                <div className="field"><label htmlFor="note">Or tell us what you would like changed</label><textarea id="note" name="note" required /></div>
                <button className="btn" name="answer" value="changes">Request changes</button>
              </form>
            </>
          )}
        </div>
      ) : (
        <div className="card"><h2>We have your answers</h2><p>{c.stage === 3 ? 'Your quotation is being prepared. You will get an email when it is ready, and it will appear on this page.' : c.stage === 10 ? 'Your agent has been delivered.' : 'Your agent is in progress. We will be in touch at each step.'}</p></div>
      )}

      <div className="card" id="documents">
        <h2>Your documents</h2>
        <p className="muted small">Open one to read, print or save it as a PDF. More appear here as your project moves on.</p>
        <ul className="plain doclist">
          {c.stage === 10 && <li><Link href={`/onboarding/${token}/pack`}><strong>Delivery and handover pack</strong></Link><span className="small muted"> · what was delivered, the test report, how to use it and how to get help</span></li>}
          {myDocs.map((d) => {
            const done = d.code === 'nda' ? c.nda_signed_at : d.code === 'contract' ? c.contract_signed_at : null, got = sent.some((u) => u.question === 'client-' + d.code);
            return <li key={d.code}><Link href={`/onboarding/${token}/docs/${d.code}`}>{d.title}</Link>
              {d.sign && <span className={`badge ${done ? 'green' : got ? '' : 'amber'}`} style={{ marginLeft: 8 }}>{done ? `signed ${fmtDate(done)}` : got ? 'signed copy received' : 'please sign and upload'}</span>}</li>;
          })}
        </ul>
        {myDocs.some((d) => d.sign) && <form action={clientUpload} style={{ marginTop: 16 }}>
          <input type="hidden" name="token" value={token} />
          <h3>Upload a signed document</h3>
          <div className="fields">
            <div className="field"><label htmlFor="doc">Which document</label><select id="doc" name="doc" required defaultValue="">
              <option value="" disabled>Choose</option>{myDocs.filter((d) => d.sign).map((d) => <option key={d.code} value={d.code}>{d.title}</option>)}<option value="other">Something else</option></select></div>
            <div className="field"><label htmlFor="file">Signed file (PDF, Word or image, up to 25 MB)</label><input id="file" name="file" type="file" required accept=".pdf,.doc,.docx,.png,.jpg,.jpeg" /></div>
          </div>
          <button className="btn primary">Upload</button>
        </form>}
        {sent.length > 0 && <p className="small muted" style={{ marginTop: 12 }}>You have sent us: {sent.map((u) => `${u.filename} (${fmtDate(u.created_at)})`).join(', ')}.</p>}
      </div>

      {c.stage === 10 && <div className="card" id="support">
        <h2>Need help?</h2>
        <p className="muted">Tell us about a problem with your agent. Changes beyond what was delivered are quoted separately.</p>
        <form action={raiseIssue}>
          <input type="hidden" name="token" value={token} />
          <div className="field"><label htmlFor="title">Short title</label><input id="title" name="title" required maxLength={200} /></div>
          <div className="field"><label htmlFor="description">What happened</label><textarea id="description" name="description" required maxLength={5000} /></div>
          <button className="btn primary">Send to support</button>
        </form>
        {tickets.length > 0 && <><h3>Your requests</h3><div className="scroll"><table><tbody>{tickets.map((t) => <tr key={t.id}><td>#{t.id} {t.title}</td><td><span className={`badge ${t.status === 'Resolved' || t.status === 'Closed' ? 'green' : 'amber'}`}>{t.status}</span></td><td className="small muted nowrap">updated {t.updated_at.slice(0, 10)}</td></tr>)}</tbody></table></div></>}
      </div>}
    </main>
  );
}
