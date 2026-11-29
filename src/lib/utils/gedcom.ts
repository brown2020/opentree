export { exportToGedcom, type GedcomExportOptions } from '@/lib/gedcom/export';

/**
 * Download a GEDCOM file in the browser.
 */
export function downloadGedcom(
  content: string,
  filename: string
): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.ged') ? filename : `${filename}.ged`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
