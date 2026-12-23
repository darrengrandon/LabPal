/**
 * RFC 4180 CSV reader. Pure. Quoted fields may hold commas, quotes ("") and line breaks; CRLF
 * or LF line ends; a UTF-8 byte order mark is ignored; blank lines are skipped. A leading
 * apostrophe that a spreadsheet-safe writer put before = + - @ (as LabPal's exports do) is
 * removed again.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const endField = () => {
    row.push(/^'[=+\-@]/.test(field) ? field.slice(1) : field);
    field = '';
  };
  const endRow = () => {
    endField();
    if (row.length > 1 || row[0] !== '') rows.push(row);
    row = [];
  };
  for (; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') endField();
    else if (c === '\n') endRow();
    else if (c === '\r') {
      if (text[i + 1] === '\n') i++;
      endRow();
    } else field += c;
  }
  if (quoted) throw new Error('A quoted field is not closed');
  if (field !== '' || row.length) endRow();
  return rows;
}
