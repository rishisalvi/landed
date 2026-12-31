import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { backupText, writeBackup, AUTO_BACKUP_FILE } from '@/profile/autobackup';
import { restoreBackup } from '@/profile/backup';
import { emptyProfile } from '@/profile/schema';

beforeEach(() => fakeBrowser.reset());

describe('automatic backup (kept across a reinstall)', () => {
  it('a fresh, empty install never overwrites the backup', async () => {
    expect(await backupText()).toBeNull();
  });
  it('holds everything, the API key too', async () => {
    await browser.storage.local.set({ profile: emptyProfile(), aiKey: 'sk-ant-test-key', savedAnswers: [{ id: 's1', question: 'Why us?', answer: 'Because.' }] });
    const b = JSON.parse((await backupText())!);
    expect(b).toMatchObject({ format: 'autoapply-backup', aiKey: 'sk-ant-test-key', savedAnswers: [{ id: 's1' }] });
  });
  it('after Delete everything it is emptied, so deleted data cannot come back', async () => {
    const b = JSON.parse((await backupText(true))!);
    expect(b.profile).toBeUndefined();
    expect(b.aiKey).toBeUndefined();
  });
  it('restoring on a new install brings the key back; a key already saved is kept', async () => {
    const file = JSON.stringify({ format: 'autoapply-backup', version: 1, created: 'x', profile: emptyProfile(), aiKey: 'sk-ant-from-file' });
    expect(await restoreBackup(file)).toEqual({ ok: true });
    expect((await browser.storage.local.get('aiKey')).aiKey).toBe('sk-ant-from-file');
    await browser.storage.local.set({ aiKey: 'sk-ant-newer' });
    await restoreBackup(file);
    expect((await browser.storage.local.get('aiKey')).aiKey).toBe('sk-ant-newer');
  });
  it('writes one file in Downloads/Landed, overwriting the last, with no download bubble, then clears it from the list', async () => {
    await browser.storage.local.set({ profile: emptyProfile() });
    const listeners: ((d: unknown) => void)[] = [];
    const downloads = {
      download: vi.fn(async () => (setTimeout(() => listeners.forEach((l) => l({ id: 7, state: { current: 'complete' } }))), 7)),
      erase: vi.fn(async () => [7]),
      setUiOptions: vi.fn(async () => {}),
      onChanged: { addListener: (l: (d: unknown) => void) => listeners.push(l), removeListener: () => {} },
    };
    Object.defineProperty(browser, 'downloads', { value: downloads, configurable: true });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    expect(await writeBackup()).toBe(true);
    expect(downloads.download).toHaveBeenCalledWith(expect.objectContaining({ filename: AUTO_BACKUP_FILE, conflictAction: 'overwrite', saveAs: false }));
    expect(downloads.erase).toHaveBeenCalledWith({ id: 7 });
    expect(downloads.setUiOptions.mock.calls).toEqual([[{ enabled: false }], [{ enabled: true }]]);
  });
});
