import { toast } from 'sonner';
import { toCsv } from '../../../lib/csv';

export function copyToClipboard(value: string, copiedLabel: string, errorLabel: string): void {
  void navigator.clipboard.writeText(value).then(
    () => toast.success(copiedLabel),
    () => toast.error(errorLabel),
  );
}

export function downloadCsv(filename: string, rows: unknown[][]): void {
  const blob = new Blob([`\uFEFF${toCsv(rows)}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
