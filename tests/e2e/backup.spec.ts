import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { launch, type chrome as Chrome } from './extension';
import { fakeFile, persona } from './persona';

declare const chrome: typeof Chrome;
let context: BrowserContext;
let extId: string;
let page: Page;
// Tolerates the reload that follows a wipe or restore.
const all = () => (page.evaluate(() => chrome.storage.local.get(null)) as Promise<Record<string, unknown>>).catch(() => ({ reloading: true }));

test.beforeAll(async () => {
  ({ context, extId } = await launch({}));
  page = await context.newPage();
  await page.goto(`chrome-extension://${extId}/options.html`);
  await page.evaluate(async ([p, f]) => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set({
      profile: p, 'resumeFile:main': f, aiKey: 'sk-ant-e2e-fake',
      savedAnswers: [{ id: 's1', question: 'Why us?', answer: 'Because.' }],
      applications: [{ id: 'a1', company: 'Example Co', role: 'Engineer', url: 'https://boards.greenhouse.io/x', date: '2026-12-01' }],
      background: [{ id: 'b1', title: 'A paper', kind: 'paper', text: 'Abstract text.', fileName: '', added: '2026-12-29' }],
    });
    await chrome.storage.session.set({ 'run:1': { status: 'review' } });
  }, [persona, fakeFile] as const);
  await page.reload();
});
test.afterAll(() => context.close());

test('full backup excludes the key; wipe deletes everything; restore brings it back', async () => {
  await page.getByRole('tab', { name: 'Import / export' }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download full backup' }).click()]);
  const path = await dl.path();
  const text = new TextDecoder().decode(readFileSync(path));
  expect(text).not.toContain('sk-ant-e2e-fake');
  expect(JSON.parse(text)).toMatchObject({ format: 'autoapply-backup', resumeFiles: { main: { name: 'jordan-rivera.pdf' } }, applications: [{ id: 'a1' }], background: [{ title: 'A paper' }] });

  const wipe = page.getByRole('button', { name: 'Delete all Landed data' });
  await expect(wipe).toBeDisabled();
  await page.getByLabel('Type DELETE to confirm').fill('DELETE');
  await Promise.all([page.waitForEvent('load'), wipe.click()]); // reloads once the automatic backup is emptied
  await expect.poll(async () => Object.keys(await all())).toEqual([]);
  expect(await page.evaluate(() => chrome.storage.session.get(null))).toEqual({});

  page.once('dialog', (d) => void d.accept());
  // Empty, as after a reinstall: the page offers the backup at the top.
  await page.getByRole('region', { name: 'Restore your data' }).locator('input[type=file]').setInputFiles(path);
  await expect.poll(async () => Object.keys(await all()).sort()).toEqual(['applications', 'background', 'profile', 'resumeFile:main', 'savedAnswers']);
});

test('an invalid backup changes nothing', async () => {
  await page.close(); // the previous test's restore may still be reloading this page
  page = await context.newPage();
  await page.goto(`chrome-extension://${extId}/options.html`);
  await page.getByRole('tab', { name: 'Import / export' }).click();
  const before = await all();
  page.once('dialog', (d) => void d.accept());
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/bad-backup.json', '{"format":"autoapply-backup","version":1,"created":"x","profile":{"nope":1}}');
  await page.locator('label', { hasText: 'Restore from backup' }).locator('input[type=file]').setInputFiles('test-results/bad-backup.json');
  await expect(page.getByText('Nothing was restored')).toBeVisible();
  expect(await all()).toEqual(before);
});

test('an automatic backup, with the key, is written to Downloads/Landed after a change, and cleared from the downloads list', async () => {
  await page.close();
  page = await context.newPage();
  await page.goto(`chrome-extension://${extId}/options.html`);
  const result = await page.evaluate(async () => {
    const seen: { file?: string; state?: string; id?: number } = {};
    const done = new Promise<void>((resolve) => {
      chrome.downloads.onCreated.addListener((d) => void ((seen.id = d.id), (seen.file = d.filename || d.finalUrl)));
      chrome.downloads.onChanged.addListener((d) => {
        if (d.filename?.current) seen.file = d.filename.current;
        if (d.state?.current !== 'complete') return;
        seen.state = 'complete';
        setTimeout(resolve, 500);
      });
    });
    await chrome.storage.local.set({ aiKey: 'sk-ant-e2e-fake2' });
    await Promise.race([done, new Promise((r) => setTimeout(r, 15_000))]);
    const left = seen.id === undefined ? [] : await chrome.downloads.search({ id: seen.id });
    return { ...seen, listed: left.length };
  });
  expect(result.state).toBe('complete');
  // The name (Landed/landed-backup.json) is checked in tests/unit/profile/autobackup.test.ts: Playwright renames downloads.
  expect(result.listed).toBe(0);
});
