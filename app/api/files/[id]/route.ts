import fs from 'node:fs';
import path from 'node:path';
import { currentUser } from '@/lib/auth';
import { DATA_DIR, get } from '@/lib/db';
import { DEV_ROLES } from '@/lib/sop';

/** Client uploads are private: admin and team see every file; a developer only the client's form files on projects assigned to them (never the signed NDA or contract). */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await currentUser();
  if (!u) return new Response('Sign in first.', { status: 401 });
  const f = get<{ filename: string; path: string; client_id: number; stage: number; assignee_id: number | null; question: string }>('select f.filename, f.path, f.client_id, f.question, c.stage, c.assignee_id from uploads f join clients c on c.id=f.client_id where f.id=?', Number((await params).id));
  if (!f || !DEV_ROLES.includes(u.role) || (u.role === 'dev' && (f.assignee_id !== u.id || !/^q\d+$/.test(f.question)))) return new Response('Not found', { status: 404 });
  // Rebuilt from DATA_DIR rather than trusting the stored absolute path: always inside uploads/, and a restored data/ folder works anywhere.
  const file = path.join(DATA_DIR, 'uploads', String(f.client_id), path.basename(f.path));
  if (!fs.existsSync(file)) return new Response('Not found', { status: 404 });
  return new Response(fs.readFileSync(file), {
    headers: { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${f.filename.replace(/[^\w.\- ]/g, '_')}"`, 'x-content-type-options': 'nosniff' },
  });
}
