// Shared by the leads page and its CSV export so both show the same rows.
type P = string | number | null;
const one = (v: unknown) => (Array.isArray(v) ? String(v[0] ?? '') : String(v ?? '')).trim();

export function leadFilter(sp: Record<string, unknown>) {
  const status = one(sp.status), industry = one(sp.industry), q = one(sp.q).slice(0, 200);
  const digits = q.replace(/[^\d+]/g, ''); // "+91 99999 00055" should find the stored "+919999900055"
  const like = `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
  const where = `where (?='' or status=?) and (?='' or industry=?) and (?='' or name like ? escape '\\' or company like ? escape '\\' or email like ? escape '\\' or source like ? escape '\\' or phone like ? escape '\\' or (?<>'' and phone like ?))`;
  const params: P[] = [status, status, industry, industry, q, like, like, like, like, like, digits.length >= 4 ? digits : '', `%${digits}%`];
  return { where, params, status, industry, q };
}
