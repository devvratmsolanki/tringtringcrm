import { requireRole } from '@/lib/auth';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { all, get } from '@/lib/db';
import type { Row } from '@/lib/engine';
import { INDUSTRIES, INTAKE_ROLES, ONBOARDING_ROLES, SEGMENTS, STATUSES } from '@/lib/sop';
import { fmtDate } from '@/lib/time';
import { addLead, importLeads } from '../../actions';
import { leadFilter } from './filter';

const PER_PAGE = 50;
import { Notice, StatusBadge } from '@/components/ui';

export default async function Leads({ searchParams }: { searchParams: Promise<{ status?: string; industry?: string; q?: string; page?: string; error?: string; ok?: string }> }) {
  const u = await requireRole([...new Set([...INTAKE_ROLES, ...ONBOARDING_ROLES])]); // the layout alone is not a guard: RSC requests can skip it
  const sp = await searchParams;
  const { where, params, status, industry, q } = leadFilter(sp);
  const total = get<{ n: number }>(`select count(*) n from leads ${where}`, ...params)!.n;
  const pages = Math.max(1, Math.ceil(total / PER_PAGE)), page = Math.min(pages, Math.max(1, Math.floor(Number(sp.page)) || 1));
  const leads = all<Row>(`select * from leads ${where} order by updated_at desc limit ? offset ?`, ...params, PER_PAGE, (page - 1) * PER_PAGE);
  const qs = (p: number) => '?' + new URLSearchParams({ ...(status && { status }), ...(industry && { industry }), ...(q && { q }), page: String(p) });
  const canAdd = INTAKE_ROLES.includes(u.role);
  // Quick-find: exactly one match goes straight to the record (its onboarding page once it is a client).
  if (q && total === 1 && !sp.page) {
    const c = get<Row>('select id from clients where lead_id=?', leads[0].id);
    redirect(c && ONBOARDING_ROLES.includes(u.role) ? `/clients/${c.id}` : `/leads/${leads[0].id}`);
  }
  // Next action per row: the open task due soonest; otherwise the step the status implies.
  const next = new Map<number, string>();
  if (leads.length) for (const t of all<Row>(`select lead_id, title from tasks where done_at is null and lead_id in (${leads.map(() => '?').join(',')}) order by coalesce(due_at, created_at) desc`, ...leads.map((l) => l.id))) next.set(t.lead_id, t.title);
  const implied: Record<string, string> = { New: 'AI call queued', 'Attempting contact': 'Waiting for the AI call', Closed: 'In onboarding', Nurture: 'Follow up on the nurture date' };
  return (
    <>
      <div className="head"><div><h1>Leads</h1><p className="muted">Every new lead gets an AI call first. The rest is yours.</p></div></div>
      <Notice sp={sp} />
      <nav className="chips" aria-label="Filter by status">
        <Link href="/leads" aria-current={!sp.status ? 'page' : undefined}>All</Link>
        {STATUSES.map((s) => <Link key={s} href={`/leads?status=${encodeURIComponent(s)}`} aria-current={sp.status === s ? 'page' : undefined}>{s}</Link>)}
      </nav>
      {canAdd && <details className="card">
        <summary>Add a lead</summary>
        <form action={addLead}>
          <div className="fields">
            <div className="field"><label htmlFor="name">Contact name</label><input id="name" name="name" required /></div>
            <div className="field"><label htmlFor="phone">Phone, with country code</label><input id="phone" name="phone" type="tel" required placeholder="+91..." /></div>
            <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" /></div>
            <div className="field"><label htmlFor="company">Company</label><input id="company" name="company" /></div>
            <div className="field"><label htmlFor="source">Source or campaign</label><input id="source" name="source" /></div>
            <div className="field"><label htmlFor="segment">Segment</label><select id="segment" name="segment" defaultValue=""><option value="">Not known yet</option>{Object.keys(SEGMENTS).map((s) => <option key={s}>{s}</option>)}</select></div>
            <div className="field"><label htmlFor="industry">Industry</label><select id="industry" name="industry" defaultValue=""><option value="">Not known yet</option>{INDUSTRIES.map((s) => <option key={s}>{s}</option>)}</select></div>
          </div>
          <div className="field"><label htmlFor="interest">How they showed interest</label><input id="interest" name="interest" /></div>
          <button className="btn primary">Add lead and queue the AI call</button>
        </form>
      </details>}
      {canAdd && <details className="card">
        <summary>Import leads from a CSV file</summary>
        <form action={importLeads}>
          <p className="small muted">First row: column names. <b>name</b> and <b>phone</b> are required; also read: email, company, source, industry, interest, segment, use_cases, website, notes. Up to 1000 rows and 2 MB. Each row is handled like a lead added by hand: duplicates update the existing lead, short phone numbers are marked Invalid, and new leads get the welcome email and an AI call.</p>
          <div className="field"><label htmlFor="csv">CSV file</label><input id="csv" name="csv" type="file" accept=".csv,text/csv" required /></div>
          <button className="btn primary">Import leads</button>
        </form>
      </details>}
      <div className="card">
        <form className="row" style={{ marginBottom: 12 }}>
          <select name="status" defaultValue={status} style={{ flex: '1 1 160px', width: 'auto', maxWidth: 220 }} aria-label="Filter by status"><option value="">All statuses</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
          <select name="industry" defaultValue={industry} style={{ flex: '1 1 160px', width: 'auto', maxWidth: 220 }} aria-label="Filter by industry"><option value="">All industries</option>{INDUSTRIES.map((s) => <option key={s}>{s}</option>)}</select>
          <input name="q" defaultValue={q} placeholder="Search name, company, phone, email, source" style={{ flex: 1, minWidth: 180 }} aria-label="Search" />
          <button className="btn">Filter</button>
        </form>
        {leads.length === 0 ? <p className="muted">No leads match.</p> : (
          <div className="scroll"><table className="flow">
            <thead><tr><th>Lead</th><th>Company</th><th>Phone</th><th>Status</th><th>Next action</th><th>Source</th><th>Quality</th><th>Updated</th></tr></thead>
            <tbody>{leads.map((l) => (
              <tr key={l.id}>
                <td className="lead"><Link href={`/leads/${l.id}`}>{l.name}</Link>{!l.email && <div className="small muted">no email</div>}</td>
                <td>{l.company ?? <span className="muted">-</span>}</td>
                <td className="nowrap"><a href={`tel:${l.phone}`}>{l.phone}</a></td>
                <td><Link className="chip-link" href={`/leads?status=${encodeURIComponent(l.status)}`} aria-label={`Show all ${l.status} leads`}><StatusBadge s={l.status} /></Link>{l.do_not_contact ? <div className="small muted">do not contact</div> : null}</td>
                <td className="wide">{next.get(l.id) ? <Link className="next" href={`/leads/${l.id}#tasks`}>{next.get(l.id)}</Link> : <span className="muted">{implied[l.status] ?? '-'}</span>}</td>
                <td data-label="Source">{l.source ?? <span className="muted">-</span>}</td>
                <td data-label="Quality">{l.quality ?? <span className="muted">-</span>}</td>
                <td className="muted nowrap" data-label="Updated">{fmtDate(l.updated_at)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <nav className="pager" aria-label="Pages">
          {page > 1 ? <Link href={`/leads${qs(page - 1)}`} rel="prev">Previous</Link> : <span aria-disabled="true">Previous</span>}
          <span>Page {page} of {pages} · {total} lead{total === 1 ? '' : 's'}</span>
          {page < pages ? <Link href={`/leads${qs(page + 1)}`} rel="next">Next</Link> : <span aria-disabled="true">Next</span>}
          {canAdd && total > 0 && <a href={`/leads/export${qs(1).replace(/&?page=1$/, '')}`} download>Export these {total} as CSV</a>}
        </nav>
      </div>
    </>
  );
}
