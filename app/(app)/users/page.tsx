import { requireUser } from '@/lib/auth';
import { all } from '@/lib/db';
import type { Row } from '@/lib/engine';
import { COMPANY_OPTIONAL, INVOICE_OPTIONAL, SELLER_FIELDS, advanceRequired, setting } from '@/lib/finance';
import { ROLES, ROLE_INFO } from '@/lib/sop';
import { fmtTime } from '@/lib/time';
import { addUser, saveSettings, setPassword, setRole } from '../../actions';
import { PasswordInput } from '@/components/client';
import { Notice } from '@/components/ui';

/** Everyone: change your own password. Admin: users, roles, partner commission rates, settings and the audit log. */
export default async function Users({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const me = await requireUser(); // the layout alone is not a guard
  const sp = await searchParams;
  const own = (
    <div className="card" id="account">
      <h2>Your password</h2>
      <p className="small muted">Signed in as {me.email} ({me.role}). Changing it signs you out everywhere else.</p>
      <form action={setPassword} className="row"><input type="hidden" name="id" value={me.id} /><PasswordInput name="password" minLength={10} autoComplete="new-password" aria-label="New password" style={{ width: 240 }} required /><button className="btn">Change password</button></form>
    </div>
  );
  if (me.role !== 'admin') return <><div className="head"><div><h1>Account</h1></div></div><Notice sp={sp} />{own}</>;

  const us = all<Row>('select id, name, email, role, commission_rate from users order by role, name');
  const log = all<Row>('select a.*, u.name who from audit a left join users u on u.id=a.user_id order by a.id desc limit 50');
  return (
    <>
      <div className="head"><div><h1>Users and settings</h1><p className="muted">Each role sees and does only its own work; the server checks this on every page and action.</p></div></div>
      <Notice sp={sp} />
      <div className="card">
        <h2>Add a user</h2>
        <form action={addUser}>
          <div className="fields">
            <div className="field"><label htmlFor="name">Name</label><input id="name" name="name" required /></div>
            <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" required /></div>
            <div className="field"><label htmlFor="role">Role</label><select id="role" name="role">{ROLES.map((r) => <option key={r} value={r}>{r}: {ROLE_INFO[r]}</option>)}</select></div>
            <div className="field"><label htmlFor="password">Password (10 or more characters)</label><PasswordInput id="password" name="password" minLength={10} autoComplete="new-password" required /></div>
          </div>
          <button className="btn primary">Add user</button>
        </form>
        <details style={{ marginTop: 12 }}><summary>What each role can do</summary><table><tbody>{ROLES.map((r) => <tr key={r}><th style={{ width: 110 }}>{r}</th><td>{ROLE_INFO[r]}</td></tr>)}</tbody></table></details>
      </div>
      <div className="card" id="users"><h2>Users ({us.length})</h2><div className="scroll"><table className="flow">
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>New password</th></tr></thead>
        <tbody>{us.map((u) => (
          <tr key={u.id}><td className="lead">{u.name}</td><td>{u.email}</td><td>{u.id === me.id ? <><span className="badge">{u.role}</span><span className="small muted"> (you)</span></> : (
              <form action={setRole} className="row" style={{ flexWrap: 'nowrap', alignItems: 'center' }}><input type="hidden" name="id" value={u.id} />
                <select name="role" defaultValue={ROLES.includes(u.role) ? u.role : ''} aria-label={`Role for ${u.name}`} style={{ width: 110 }}>{!ROLES.includes(u.role) && <option value="" disabled>{u.role} (not in use)</option>}{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
                <button className="btn sm">Save</button></form>
            )}</td>
            <td className="wide"><form action={setPassword} className="row"><input type="hidden" name="id" value={u.id} /><PasswordInput name="password" minLength={10} autoComplete="new-password" aria-label={`New password for ${u.name}`} style={{ width: 180 }} required /><button className="btn sm">Change</button></form></td>
</tr>
        ))}</tbody>
      </table></div></div>
      <div className="card" id="settings">
        <h2>Settings</h2>
        <form action={saveSettings}>
          <h3>Seller details on invoices</h3>
          <p className="small muted">Printed on every invoice. An invoice cannot be sent while any of these is empty.</p>
          {SELLER_FIELDS.map(([k, label]) => <div className="field" key={k}><label htmlFor={k}>{label}</label><textarea id={k} name={k} defaultValue={setting(k)} rows={k === 'seller_name' || k === 'seller_tax_id' ? 1 : 3} maxLength={1000} /></div>)}
          <h3>More invoice details (optional)</h3>
          <p className="small muted">Each one is printed on invoices once filled in. Check the tax fields with your accountant.</p>
          {INVOICE_OPTIONAL.map(([k, label]) => <div className="field" key={k}><label htmlFor={k}>{label}</label><textarea id={k} name={k} defaultValue={setting(k)} rows={k === 'invoice_terms' ? 3 : 1} maxLength={1000} /></div>)}
          <h3>Company details in documents (optional)</h3>
          <p className="small muted">Used in the NDA, service agreement, policies and delivery pack. An empty one prints as a highlighted gap.</p>
          {COMPANY_OPTIONAL.map(([k, label]) => <div className="field" key={k}><label htmlFor={k}>{label}</label><input id={k} name={k} defaultValue={setting(k)} maxLength={300} /></div>)}
          <h3>Advance payment</h3>
          <label className="opt"><input type="checkbox" name="advance_required" value="1" defaultChecked={advanceRequired()} />Development starts only after the first payment is recorded (off by default; the business rule is still open)</label>
          <h3>Delivery lead</h3>
          <p className="small muted">Runs onboarding for every new client: requirements check, documents, scope analysis, the Jira ticket and the hand-overs. New clients and their onboarding tasks go to this person; it can be changed per client on the client's page.</p>
          <div className="field"><label htmlFor="delivery_lead_id">Delivery lead for new clients</label>
            <select id="delivery_lead_id" name="delivery_lead_id" defaultValue={setting('delivery_lead_id')} style={{ maxWidth: 320 }}><option value="">Anyone on the team</option>{us.filter((x) => ['admin', 'team'].includes(x.role)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
          <button className="btn primary" style={{ marginTop: 12 }}>Save settings</button>
        </form>
      </div>
      {own}
      <div className="card" id="audit">
        <h2>Audit log</h2>
        <p className="small muted">Template edits, user and password changes, settings and imports. Lead and client changes are in each record&apos;s activity history.</p>
        {log.length === 0 ? <p className="muted">Nothing yet.</p> : <div className="scroll"><table><tbody>{log.map((a) => <tr key={a.id}><td className="nowrap small muted">{fmtTime(a.created_at)}</td><td>{a.who ?? 'System'}</td><td><span className="badge">{a.action}</span></td><td>{a.detail}</td></tr>)}</tbody></table></div>}
      </div>
    </>
  );
}
