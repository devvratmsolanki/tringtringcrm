import { Logo } from '@/components/ui';

const LABEL: Record<string, string> = { company: 'legal name, in Settings', company_address: 'address, in Settings', company_tax_id: 'GSTIN, in Settings', client_address: "client's billing address, on an invoice" };
/** Text with {name} filled in. A missing value and a [[decision]] both print highlighted, so a gap is never silent. */
function Line({ text, vars }: { text: string; vars: Record<string, string> }) {
  const parts = text.split(/(\{[a-z_]+\}|\[\[[^\]]*\]\])/g);
  return <>{parts.map((p, i) => {
    if (p.startsWith('[[')) return <mark key={i} className="gap">{p.slice(2, -2)}</mark>;
    const m = /^\{([a-z_]+)\}$/.exec(p);
    if (!m) return p;
    const v = (vars[m[1]] ?? '').trim();
    return v ? <span key={i} className="pre">{v}</span> : <mark key={i} className="gap">{LABEL[m[1]] ?? m[1].replaceAll('_', ' ')}</mark>;
  })}</>;
}

/** Template text to elements: "# " heading, "## " sub-heading, "- " bullets, blank line between paragraphs. */
export function DocBody({ body, vars }: { body: string; vars: Record<string, string> }) {
  const out: React.ReactNode[] = [];
  let list: string[] = [];
  const flush = () => { if (list.length) { const items = list; out.push(<ul key={out.length}>{items.map((t, i) => <li key={i}><Line text={t} vars={vars} /></li>)}</ul>); list = []; } };
  for (const raw of body.split('\n')) {
    const t = raw.trim();
    if (t.startsWith('- ')) { list.push(t.slice(2)); continue; }
    flush();
    if (!t) continue;
    if (t.startsWith('## ')) out.push(<h4 key={out.length}><Line text={t.slice(3)} vars={vars} /></h4>);
    else if (t.startsWith('# ')) out.push(<h3 key={out.length}><Line text={t.slice(2)} vars={vars} /></h3>);
    else out.push(<p key={out.length}><Line text={t} vars={vars} /></p>);
  }
  flush();
  return <>{out}</>;
}

/** One printable document on the company's letterhead, with signature blocks when it is one the client signs. */
export function DocSheet({ title, body, vars, sign, refNo, children }: { title: string; body: string; vars: Record<string, string>; sign: boolean; refNo: string; children?: React.ReactNode }) {
  return (
    <article className="card doc sheet">
      <header className="sheet-head">
        <div><Logo focusable={false} /></div>
        <div className="sheet-co">
          <strong><Line text="{company}" vars={vars} /></strong>
          <div><Line text="{company_address}" vars={vars} /></div>
          {vars.company_tax_id && <div>GSTIN: {vars.company_tax_id}</div>}
        </div>
      </header>
      <h2 className="sheet-title">{title}</h2>
      <p className="sheet-meta">{vars.client_company} · {vars.date} · Ref {refNo}</p>
      <div className="sheet-body"><DocBody body={body} vars={vars} />{children}</div>
      {sign && <section className="sheet-sign">
        {[[vars.company || 'the company', vars.signatory_name, vars.signatory_title], [vars.client_company, '', '']].map(([org, name, role], i) => (
          <div key={i}>
            <div>For {org}</div>
            <div className="line" />
            <dl><dt>Name</dt><dd>{name}</dd><dt>Designation</dt><dd>{role}</dd><dt>Date</dt><dd /></dl>
          </div>
        ))}
      </section>}
    </article>
  );
}
