#!/usr/bin/env node
// Online backup of the CRM data while the app runs: crm.db through SQLite's backup API (consistent, WAL included)
// plus data/uploads/. Usage: node scripts/backup.mjs [target dir]   (default backups/<UTC timestamp>/)
// Restore: stop the app, point DATA_DIR at the backup folder (or copy its contents over DATA_DIR), start the app.
import { DatabaseSync, backup } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data'); // same rule as lib/db.ts
const out = path.resolve(process.argv[2] || path.join('backups', new Date().toISOString().replace(/[:.]/g, '-')));

try {
  const src = path.join(DATA_DIR, 'crm.db');
  if (!fs.existsSync(src)) throw new Error(`no database at ${src}`);
  fs.mkdirSync(out, { recursive: true });
  const dest = path.join(out, 'crm.db');
  if (fs.existsSync(dest)) throw new Error(`${dest} already exists`);
  const db = new DatabaseSync(src, { readOnly: true, timeout: 5000 });
  const pages = await backup(db, dest);
  db.close();
  console.log(`wrote ${dest} (${pages} pages)`);
  const up = path.join(DATA_DIR, 'uploads');
  if (fs.existsSync(up)) {
    fs.cpSync(up, path.join(out, 'uploads'), { recursive: true, errorOnExist: true, force: false });
    console.log(`wrote ${path.join(out, 'uploads')}/ (${fs.readdirSync(up, { recursive: true }).length} entries)`);
  }
} catch (e) {
  console.error('backup failed:', e instanceof Error ? e.message : e);
  process.exit(1);
}
