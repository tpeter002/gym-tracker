import { backupFilename, exportBackup, noteBackup } from '../lib/backup';
import { getState, update } from '../lib/store';
import { exportStrongCSV, strongFilename } from '../lib/strong';
import type { AppState } from '../lib/types';

/** Hands the browser a file to save. */
function download(text: string, filename: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** A backup file of everything in `state`. */
export function downloadBackup(state: AppState): void {
  download(exportBackup(state), backupFilename(), 'application/json');
}

/**
 * A backup of what the app holds now, noted as this browser's latest. Whether
 * the file was really kept is beyond a page's knowledge: asking for it counts.
 */
export function saveBackup(): void {
  downloadBackup(getState());
  update((draft) => noteBackup(draft));
}

/** The finished workouts as a spreadsheet in Strong's layout, for other apps to read. */
export function downloadStrongCSV(state: AppState): void {
  download(exportStrongCSV(state), strongFilename(), 'text/csv');
}
