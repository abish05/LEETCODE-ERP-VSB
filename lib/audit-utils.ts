/**
 * Safe CSV formatting helpers for audit log exports with formula-injection
 * neutralization (defends Excel/Google Sheets against leading = + - @ \t \r).
 */
export function safeCsvCell(value: unknown): string {
  let str = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildSafeCsv(
  headers: readonly string[],
  rows: readonly (readonly unknown[])[],
): string {
  const headerLine = headers.map(safeCsvCell).join(",");
  const dataLines = rows.map((row) => row.map(safeCsvCell).join(","));
  return [headerLine, ...dataLines].join("\n");
}
