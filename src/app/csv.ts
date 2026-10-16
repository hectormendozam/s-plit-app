/** Text is never allowed to become a spreadsheet formula, even after leading whitespace/control characters. */
export function csvCell(value:unknown):string {
  const text=String(value);const safe=/^[\s\u0000-\u001f]*[=+@-]/.test(text)?"'"+text:text;
  return '"'+safe.replaceAll('"','""')+'"';
}
