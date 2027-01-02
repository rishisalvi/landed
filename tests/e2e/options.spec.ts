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
    await page.getByLabel('Add resume (PDF or DOCX)').setInputFiles(`fixtures/resumes/${file}`);

    // Correction screen, parsed in the browser (pdfjs worker under the extension CSP).
    await expect(page.getByLabel('Company').first()).toHaveValue('Northwind Analytics');
    // "Parse with Claude" shows exactly what would be sent, contact details removed, and sends nothing yet.
    await page.getByRole('button', { name: 'Parse with Claude' }).click();
    const preview = page.getByRole('region', { name: 'What will be sent to Claude' });
    await expect(preview).toContainText('Northwind Analytics');
    await expect(preview).not.toContainText('jordan.rivera@example.com');
    await expect(preview).not.toContainText('Rivera');
    await preview.getByRole('button', { name: 'Cancel' }).click();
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

test('adds, keeps and removes a references file', async () => {
  await page.getByRole('tab', { name: 'Resumes' }).click();
  const chooser = page.waitForEvent('filechooser', { timeout: 5000 });
  await page.getByText('Add references file (PDF)').click();
  await (await chooser).setFiles('fixtures/resumes/b-two-column.pdf');
  await expect(page.getByText('Saved: b-two-column.pdf')).toBeVisible();
  await page.reload();
  await page.getByRole('tab', { name: 'Resumes' }).click();
  await expect(page.getByText('Saved: b-two-column.pdf')).toBeVisible();
  // A scanned file well past Chrome's default 10 MB limit.
  await page.getByLabel('Replace references file').setInputFiles({ name: 'scan.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(15.5e6) });
  await expect(page.getByText('Saved: scan.pdf')).toBeVisible();
  // A save that fails says so, and keeps the file already saved.
  await page.evaluate(() => void (chrome.storage.local.set = () => Promise.reject(new Error('disk full'))));
  await page.getByLabel('Replace references file').setInputFiles('fixtures/resumes/b-two-column.pdf');
  await expect(page.getByRole('alert')).toContainText('Could not save b-two-column.pdf: disk full');
  await expect(page.getByText('Saved: scan.pdf')).toBeVisible();
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('No references file saved.')).toBeVisible();
});

test('imports profile.example.yaml through the diff, then exports it', async () => {
  await page.getByRole('tab', { name: 'Import / export' }).click();
  await page.locator('label', { hasText: 'Import profile.yaml' }).locator('input[type=file]').setInputFiles('profile.example.yaml');
  await page.getByRole('button', { name: 'Select all' }).click();
  await page.getByRole('button', { name: /Apply \d+ selected/ }).click();
  await expect.poll(async () => (await stored()).profile?.rules?.fields?.gpa?.policy).toBe('always');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export YAML' }).click();
  expect((await download).suggestedFilename()).toBe('autoapply-profile.yaml');
});

test('rejects a YAML file with a typo and imports nothing', async () => {
  await page.getByRole('tab', { name: 'Import / export' }).click();
  await page.locator('label', { hasText: 'Import profile.yaml' }).locator('input[type=file]').setInputFiles('fixtures/bad-profile.yaml');
  await expect(page.getByRole('alert')).toContainText('contact');
  expect((await stored()).profile).toBeUndefined();
});

test('profile edits save and survive a reload', async () => {
  await page.getByLabel('Phone', { exact: true }).fill('+1 555 010 0199');
  await page.getByRole('button', { name: 'Add custom field' }).click();
  await page.getByLabel('Question label').fill('Highest degree earned so far');
  await page.getByLabel('Answer', { exact: true }).fill('High school diploma');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await page.reload();
  await expect(page.getByLabel('Phone', { exact: true })).toHaveValue('+1 555 010 0199');
  expect((await stored()).profile!.custom_fields[0]).toMatchObject({ key: 'highest_degree_earned_so_far', value: 'High school diploma' });
});

test('rules table: search, set GPA always and pronouns never, company rule, survive reload', async () => {
  await page.getByRole('tab', { name: 'Rules' }).click();
  await page.getByLabel('Search fields').fill('gpa');
  await expect(page.getByLabel('Policy for Pronouns')).toHaveCount(0); // filtered out
  await page.getByLabel('Policy for GPA', { exact: true }).selectOption('always');
  await page.getByLabel('Search fields').fill('pronoun');
  await page.getByLabel('Policy for Pronouns').selectOption('never');
  await page.getByLabel('Search fields').fill('');
  await expect(page.getByText('Always left to you').first()).toBeVisible(); // signature etc. are locked

  await page.getByLabel('New company name').fill('Acme Corp');
  await page.getByRole('button', { name: 'Add company' }).click();
  await page.getByLabel('Policy for Desired salary').selectOption('never');
  await page.getByRole('button', { name: 'Save rules' }).click();

  await page.reload();
  await page.getByRole('tab', { name: 'Rules' }).click();
  await expect(page.getByLabel('Policy for GPA', { exact: true })).toHaveValue('always');
  await expect(page.getByLabel('Policy for Pronouns')).toHaveValue('never');
  const rules = (await stored()).profile!.rules;
  expect(rules.companies['Acme Corp']).toEqual({ salary: { policy: 'never' } });
});

test('saved answers persist', async () => {
  await page.getByRole('tab', { name: 'Saved answers' }).click();
  await page.getByRole('button', { name: 'Add saved answer' }).click();
  await page.getByLabel('Question').fill('Why {{company}}?');
  await page.getByLabel('Answer').fill('Because {{company}} ships maps.');
  await page.getByRole('button', { name: 'Save answers' }).click();
  await expect.poll(async () => (await stored()).savedAnswers).toMatchObject([{ question: 'Why {{company}}?' }]);
});

test('a rule saved from the side panel is not lost when the open options page saves (audit finding 11)', async () => {
  await page.getByLabel('Phone', { exact: true }).fill('+1 555 010 0199');
  await page.getByRole('button', { name: 'Save profile' }).click();
  // Another context (the worker's quick menu) writes a rule while options is open.
  const other = await context.newPage();
  await other.goto(`chrome-extension://${extId}/options.html`);
  await other.evaluate(async () => {
    const { profile } = (await chrome.storage.local.get('profile')) as { profile: Profile };
    profile.rules.fields.gpa = { policy: 'always' };
    await chrome.storage.local.set({ profile });
  });
  await other.close();
  await page.getByLabel('Phone', { exact: true }).fill('+1 555 010 0100');
  await page.getByRole('button', { name: 'Save profile' }).click();
  const p = (await stored()).profile!;
  expect(p.contact.phone).toBe('+1 555 010 0100');
  expect(p.rules.fields.gpa).toEqual({ policy: 'always' });
});

test('Background library: paste an abstract and it is kept', async () => {
  await page.getByRole('tab', { name: 'Background' }).click();
  await page.getByLabel('Title').fill('Graph networks for protein contacts');
  await page.getByLabel('Text').fill('We present a graph neural network that predicts protein contact maps, improving precision by 12%.');
  await page.getByRole('button', { name: 'Add to library' }).click();
  await expect(page.locator('.doc', { hasText: 'Graph networks for protein contacts' })).toBeVisible();
  await page.reload();
  await page.getByRole('tab', { name: 'Background' }).click();
  await expect(page.locator('.doc', { hasText: 'Graph networks for protein contacts' })).toBeVisible();
  const stored = (await page.evaluate(() => chrome.storage.local.get('background'))) as { background: { title: string }[] };
  expect(stored.background[0]!.title).toBe('Graph networks for protein contacts');
});
