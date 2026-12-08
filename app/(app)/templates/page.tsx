import { requireRole } from '@/lib/auth';
import { STAFF_ROLES } from '@/lib/sop';
import { all } from '@/lib/db';
import type { Row } from '@/lib/engine';
import { fmtDate } from '@/lib/time';
import { docs } from '@/lib/docs';
import { STAGES } from '@/lib/sop';
import { saveDocTemplate, saveTemplate } from '../../actions';
import { Notice } from '@/components/ui';

export default async function Templates({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  await requireRole(STAFF_ROLES.filter((r) => r !== 'dev')); // the layout alone is not a guard: RSC requests can skip it
  const ts = all<Row>('select * from email_templates order by length(code), code');
  const ds = docs(), prev = new Map(all<Row>('select code, prev_body from doc_templates').map((r) => [r.code, r.prev_body]));
  return (
    <>
      <div className="head"><div><h1>Email templates</h1><p className="muted">One per status. Fields in braces are filled from the lead: {'{first_name} {company} {phone} {demo_time} {form_link} {owner_name}'}.</p></div></div>
      <Notice sp={await searchParams} />
      <nav className="jump" aria-label="Templates">{ts.map((t) => <a key={t.code} href={`#s${t.code}`} title={t.name}>{t.code}</a>)}</nav>
      {ts.map((t) => (
        <details className="card" key={t.code} id={`t${t.code}`}>
          <summary><span className="badge red">{t.code}</span> {t.name} <span className="muted small">· follow-ups: {t.followups ? `day ${t.followups.replaceAll(',', ', day ')}` : 'none'} · edited {fmtDate(t.updated_at)}</span></summary>
          <form action={saveTemplate}>
            <input type="hidden" name="code" value={t.code} />
            <div className="field"><label htmlFor={`s${t.code}`}>Subject</label><input id={`s${t.code}`} name="subject" defaultValue={t.subject} required /></div>
            <div className="field"><label htmlFor={`b${t.code}`}>Body</label><textarea id={`b${t.code}`} name="body" defaultValue={t.body} style={{ minHeight: 220 }} required /></div>
            <div className="field" style={{ maxWidth: 260 }}><label htmlFor={`f${t.code}`}>Follow-up days if no reply (for example 3,7)</label><input id={`f${t.code}`} name="followups" defaultValue={t.followups} /></div>
            <button className="btn primary">Save {t.code}</button>
          </form>
          {t.prev_body && <details style={{ marginTop: 12 }}><summary className="small">Previous version</summary><p className="small"><strong>{t.prev_subject}</strong></p><div className="pre small">{t.prev_body}</div></details>}
        </details>
      ))}
      <div className="head" id="documents" style={{ marginTop: 32 }}><div><h1>Document templates</h1><p className="muted">The documents a client receives, in process order. Fields in braces are filled from the client record and Settings. Text inside {'[[double brackets]]'} is a decision for you to replace; it prints highlighted until you do. Start a line with "# " for a heading and "- " for a bullet.</p></div></div>
      {ds.map((d) => (
        <details className="card" key={d.code} id={`d-${d.code}`}>
          <summary>{d.title} <span className="muted small">· client sees it from stage {d.from} ({STAGES[d.from]}){d.sign ? ' · signed by the client' : ''}{(d.body.match(/\[\[/g) ?? []).length > 0 && <> · <span className="badge amber">{(d.body.match(/\[\[/g) ?? []).length} to decide</span></>}{d.updated_at && ` · edited ${fmtDate(d.updated_at)}`}</span></summary>
          <form action={saveDocTemplate}>
            <input type="hidden" name="code" value={d.code} />
            <div className="field"><label htmlFor={`dt-${d.code}`}>Title</label><input id={`dt-${d.code}`} name="title" defaultValue={d.title} required maxLength={120} /></div>
            <div className="field"><label htmlFor={`db-${d.code}`}>Text</label><textarea id={`db-${d.code}`} name="body" defaultValue={d.body} style={{ minHeight: 360, fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 13 }} required /></div>
            <button className="btn primary">Save</button>
          </form>
          {prev.get(d.code) && <details style={{ marginTop: 12 }}><summary className="small">Previous version</summary><div className="pre small">{prev.get(d.code)}</div></details>}
        </details>
      ))}
    </>
  );
}
