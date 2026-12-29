import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import type { Profile } from '@/profile/schema';
import { launch, type chrome as Chrome } from './extension';

declare const chrome: typeof Chrome;

let context: BrowserContext;
let extId: string;
let page: Page;

test.beforeAll(async () => {
  ({ context, extId } = await launch());
});
test.afterAll(() => context.close());
test.beforeEach(async () => {
  page = await context.newPage();
  await page.goto(`chrome-extension://${extId}/options.html`);
  await page.evaluate(() => chrome.storage.local.clear());
  await page.reload();
});

const stored = () => page.evaluate(() => chrome.storage.local.get(null)) as Promise<{ profile?: Profile } & Record<string, unknown>>;

for (const file of ['b-two-column.pdf', 'c-docx.docx']) {
  test(`adds a resume from ${file}: correct, review diff, apply`, async () => {
    await page.getByRole('tab', { name: 'Resumes' }).click();
    await page.locator('input[type=file]').last().setInputFiles(`fixtures/resumes/${file}`);

    // Correction screen, parsed in the browser (pdfjs worker under the extension CSP).
    await expect(page.getByLabel('Company').first()).toHaveValue('Northwind Analytics');
    await expect(page.getByRole('button', { name: 'Parse with Claude' })).toBeDisabled();
    await expect(page.getByText('jordan.rivera@example.com')).toBeVisible(); // shown under "Not imported"
    await page.getByLabel('Label').fill('Backend');
    await page.getByLabel('Matching keywords').fill('Backend, Go');

    await page.getByRole('button', { name: 'Review changes' }).click();
    await expect(page.getByRole('button', { name: /Apply 0 selected/ })).toBeDisabled(); // nothing pre-accepted
    await page.getByRole('button', { name: 'Select all' }).click();
    await page.getByRole('button', { name: /Apply \d+ selected/ }).click();

    await expect(page.getByText('Backend', { exact: true })).toBeVisible();
    const s = await stored();
    const r = s.profile!.resumes[0]!;
    expect(r.keywords).toEqual(['Backend', 'Go']);
    expect(r.resume.experience.map((j) => j.company)).toEqual(['Northwind Analytics', 'Blue Heron Labs', 'Lakeside University IT']);
    expect(s[`resumeFile:${r.id}`]).toMatchObject({ name: file });
  });
}

test('imports profile.example.yaml through the diff, then exports it', async () => {
  await page.getByRole('tab', { name: 'Import / export' }).click();
  await page.locator('input[type=file]').setInputFiles('profile.example.yaml');
  await page.getByRole('button', { name: 'Select all' }).click();
  await page.getByRole('button', { name: /Apply \d+ selected/ }).click();
  await expect.poll(async () => (await stored()).profile?.rules?.fields?.gpa?.policy).toBe('always');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export YAML' }).click();
  expect((await download).suggestedFilename()).toBe('autoapply-profile.yaml');
});

test('rejects a YAML file with a typo and imports nothing', async () => {
  await page.getByRole('tab', { name: 'Import / export' }).click();
  await page.locator('input[type=file]').setInputFiles('fixtures/bad-profile.yaml');
  await expect(page.getByRole('alert')).toContainText('contact');
  expect((await stored()).profile).toBeUndefined();
});

test('profile edits save and survive a reload', async () => {
  await page.getByLabel('Phone').fill('+1 555 010 0199');
  await page.getByRole('button', { name: 'Add custom field' }).click();
  await page.getByLabel('Question label').fill('Highest degree earned so far');
  await page.getByLabel('Answer', { exact: true }).fill('High school diploma');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await page.reload();
  await expect(page.getByLabel('Phone')).toHaveValue('+1 555 010 0199');
  expect((await stored()).profile!.custom_fields[0]).toMatchObject({ key: 'highest_degree_earned_so_far', value: 'High school diploma' });
});
