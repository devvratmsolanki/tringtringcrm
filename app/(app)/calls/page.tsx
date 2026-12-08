import Link from 'next/link';
import { requireRole } from '@/lib/auth';
import { all } from '@/lib/db';
import type { Row } from '@/lib/engine';
import { SALES_ROLES } from '@/lib/sop';
import { fmtTime } from '@/lib/time';

/** AI call queue: who is waiting to be called, who was called and has no result yet, and what the recent calls did. */
export default async function Calls() {
  await requireRole(SALES_ROLES); // the layout alone is not a guard
  const now = new Date().toISOString();
  const queued = all<Row>("select j.due_at, j.error, l.id, l.name, l.company, l.phone, l.ai_attempts from jobs j join leads l on l.id=j.lead_id where j.kind='ai_call' and j.done_at is null order by j.due_at");
  const waiting = all<Row>("select j.due_at, l.id, l.name, l.company, l.phone, l.ai_attempts from jobs j join leads l on l.id=j.lead_id where j.kind='call_watchdog' and j.done_at is null and l.outcome_for<l.ai_attempts order by j.due_at");
  // ponytail: the last 50 call log lines; add paging if someone needs older ones (each lead's page has its full history).
  const recent = all<Row>("select a.body, a.created_at, l.id, l.name, l.company from activities a join leads l on l.id=a.lead_id where a.type='call' order by a.id desc limit 50");
  const who = (r: Row) => <td className="lead"><Link href={`/leads/${r.id}`}>{r.name}</Link><span className="muted small"> · {r.company || 'no company'}</span></td>;
  return (
    <>
      <div className="head"><div><h1>AI calls</h1><p className="muted">Every new lead is queued for an AI call automatically. Calls go out 10:00 to 19:00, Monday to Saturday.</p></div></div>
      {!process.env.TRINGTRING_CALL_URL && <p className="muted small">The calling API is not connected yet, so a queued call becomes a "call this lead personally" task when its time comes.</p>}
      <div className="card now" id="queued"><h2>Waiting to be called ({queued.length})</h2>
        {queued.length === 0 ? <p className="muted">No calls queued.</p> : (
          <div className="scroll"><table className="flow"><thead><tr><th>Lead</th><th>Phone</th><th>Attempt</th><th>Call at</th><th>State</th></tr></thead>
            <tbody>{queued.map((r, i) => <tr key={i}>{who(r)}<td className="nowrap">{r.phone}</td><td className="nowrap">{r.ai_attempts + 1} of 3</td><td className="nowrap">{fmtTime(r.due_at)}</td>
              <td>{r.error ? <span className="badge red">Retrying after an error</span> : r.due_at <= now ? <span className="badge green">Due now</span> : <span className="badge">Scheduled</span>}</td></tr>)}</tbody></table></div>
        )}
      </div>
      <div className="card" id="waiting"><h2>Called, waiting for the result ({waiting.length})</h2>
        {waiting.length === 0 ? <p className="muted">No calls in progress.</p> : (
          <div className="scroll"><table className="flow"><thead><tr><th>Lead</th><th>Phone</th><th>Attempt</th><th>Counts as no answer at</th></tr></thead>
            <tbody>{waiting.map((r, i) => <tr key={i}>{who(r)}<td className="nowrap">{r.phone}</td><td className="nowrap">{r.ai_attempts} of 3</td><td className="nowrap">{fmtTime(r.due_at)}</td></tr>)}</tbody></table></div>
        )}
      </div>
      <div className="card" id="recent"><h2>Recent calls</h2>
        {recent.length === 0 ? <p className="muted">No calls yet.</p> : (
          <div className="scroll"><table className="flow"><thead><tr><th>Lead</th><th>What happened</th><th>When</th></tr></thead>
            <tbody>{recent.map((r, i) => <tr key={i}>{who(r)}<td>{String(r.body).split('\n')[0]}</td><td className="nowrap">{fmtTime(r.created_at)}</td></tr>)}</tbody></table></div>
        )}
      </div>
    </>
  );
}
