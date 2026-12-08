// Minimal RFC 4180 CSV: quoted fields, doubled quotes, commas and newlines inside quotes, CRLF, a UTF-8 BOM.

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (quoted) throw new Error('A quoted field is never closed, so the rest of the file cannot be read. Check for a stray " character.');
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

/** One CSV line. Cells starting with = + - @ (or a tab/CR) are prefixed with ' so a spreadsheet never runs them as formulas. */
export const csvLine = (cells: unknown[]) =>
  cells.map((v) => {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',');
