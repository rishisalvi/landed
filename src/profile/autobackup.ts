import { makeBackup } from './backup';

// Chrome deletes an extension's storage when it is removed, so a reinstall starts empty. This keeps a copy of
// everything (the API key too, at my request, 2026-12-31) in Downloads/Landed, rewritten by the background worker a few
// seconds after any change, including tracker entries and answers learned during a run. It stays on this computer: nothing is sent anywhere.
export const AUTO_BACKUP_FILE = 'Landed/landed-backup.json';
const WATCHED = /^(profile|savedAnswers|applications|ai|aiKey|background|resumeFile:)/;

type Downloads = typeof browser.downloads & { setUiOptions?: (o: { enabled: boolean }) => Promise<void> };
const dl = () => browser.downloads as Downloads;

// The file's contents: everything, or (after "Delete everything") an empty backup, so a deleted profile can't come back.
export async function backupText(empty = false): Promise<string | null> {
  if (empty) return JSON.stringify({ format: 'autoapply-backup', version: 1, created: new Date().toISOString() });
  const { profile } = await browser.storage.local.get('profile');
  if (!profile) return null; // a fresh, empty install never overwrites the backup it could be restored from
  return JSON.stringify(await makeBackup({ withKey: true }));
}

export async function writeBackup(empty = false): Promise<boolean> {
  const text = await backupText(empty);
  if (text === null || !browser.downloads) return false;
  // A data URL, because the service worker has no URL.createObjectURL.
  const url = 'data:application/json;charset=utf-8,' + encodeURIComponent(text);
  await dl().setUiOptions?.({ enabled: false }).catch(() => {}); // no download bubble for a background copy
  try {
    const id = await dl().download({ url, filename: AUTO_BACKUP_FILE, conflictAction: 'overwrite', saveAs: false });
    await new Promise<void>((done) => {
      const end = setTimeout(stop, 30_000);
      function stop() { clearTimeout(end); dl().onChanged.removeListener(on); done(); }
      function on(d: { id: number; state?: { current?: string } }) { if (d.id === id && d.state?.current && d.state.current !== 'in_progress') stop(); }
      dl().onChanged.addListener(on);
    });
    await dl().erase({ id }).catch(() => {}); // out of the downloads list; the file stays
    return true;
  } finally {
    await dl().setUiOptions?.({ enabled: true }).catch(() => {});
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
export function startAutoBackup(delay = 3000) {
  browser.storage.local.onChanged.addListener((changes) => {
    if (!Object.keys(changes).some((k) => WATCHED.test(k))) return;
    clearTimeout(timer);
    timer = setTimeout(() => void writeBackup().catch(() => {}), delay);
  });
}
