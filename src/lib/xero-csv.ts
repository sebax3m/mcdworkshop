/** Keep numeric columns numeric, while neutralizing spreadsheet formulas in text. */
export function xeroCsvCell(value: string, numeric = false): string {
  const safe = numeric && /^-?\d+(?:\.\d+)?$/.test(value)
    ? value
    : /^[\s\u0000-\u001f]*[=+\-@]/u.test(value) || /^[\t\r\n]/u.test(value)
      ? `'${value}`
      : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildXeroCsv(header: string[], rows: string[][]): string {
  return [
    header.map((cell) => xeroCsvCell(cell)).join(","),
    ...rows.map((row) => row.map((cell, index) => xeroCsvCell(String(cell), index === 5 || index === 6)).join(",")),
  ].join("\n");
}