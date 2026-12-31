import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { launch, tabIdFor, type chrome as Chrome } from './extension';
import { fakeFile, persona } from './persona';

declare const chrome: typeof Chrome;
const BASE = 'https://boards.greenhouse.io';
let context: BrowserContext;
let extId: string;
let panel: Page;

test.beforeAll(async () => {
  ({ context, extId } = await launch({
    [`${BASE}/multi/step1`]: 'fixtures/multi-step/step1.html',
    [`${BASE}/multi/step2`]: 'fixtures/multi-step/step2.html',
    [`${BASE}/multi/step3`]: 'fixtures/multi-step/step3.html',
    [`${BASE}/multi/review`]: 'fixtures/multi-step/review.html',
    [`${BASE}/multi/thanks`]: 'fixtures/multi-step/confirmation.html',
    [`${BASE}/kitchen-sink`]: 'fixtures/kitchen-sink/index.html',
  }));
  panel = await context.newPage();
  await panel.goto(`chrome-extension://${extId}/options.html`);
  await panel.evaluate(async ([p, f]) => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set({ profile: p, 'resumeFile:main': f });
  }, [persona, fakeFile] as const);
});
test.afterAll(() => context.close());

const apps = () => panel.evaluate(async () => (await chrome.storage.local.get('applications')).applications ?? []) as Promise<{ url: string; confirmed: boolean; answers: { label: string }[]; resumeLabel: string }[]>;

async function runTo(path: string) {
  const job = await context.newPage();
  await job.goto(`${BASE}${path}`);
  const tabId = await tabIdFor(panel, `${BASE}${path}`);
  await panel.goto(`chrome-extension://${extId}/sidepanel.html?tab=${tabId}`);
  await panel.getByRole('button', { name: 'Fill this page' }).click();
  await expect(panel.getByRole('heading', { name: 'Ready for your review' })).toBeVisible({ timeout: 45_000 });
  return job;
}

test('a confirmation page after I submit is recorded once, with the answers and resume used', async () => {
  const job = await runTo('/multi/step1');
  expect(await apps()).toEqual([]); // reaching review records nothing
  await job.goto(`${BASE}/multi/thanks`); // stands in for my own submit
  await expect.poll(async () => (await apps()).length, { timeout: 10_000 }).toBe(1);
  const [a] = await apps();
  expect(a).toMatchObject({ url: `${BASE}/multi/step1`, confirmed: true, resumeLabel: 'Main' });
  expect(a!.answers.map((x) => x.label)).toContain('Current company');
  await job.reload();
  await job.waitForTimeout(1000);
  expect(await apps()).toHaveLength(1);
});

test('opening that job again warns me; Mark as applied works where no confirmation is shown', async () => {
  const again = await context.newPage();
  await again.goto(`${BASE}/multi/step1?utm_source=x`);
  const tabId = await tabIdFor(panel, `${BASE}/multi/step1?utm_source=x`);
  await panel.goto(`chrome-extension://${extId}/sidepanel.html?tab=${tabId}`);
  await expect(panel.getByRole('alert').filter({ hasText: 'You already applied' })).toBeVisible();
  await expect.poll(() => panel.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tabId)).toBe('!');

  await runTo('/kitchen-sink');
  await panel.getByRole('button', { name: 'Mark as applied' }).click();
  await expect(panel.getByText('Recorded as applied')).toBeVisible();
  expect((await apps()).map((a) => a.confirmed)).toEqual([false, true]);
});

test('Options tracker: search, edit status, export CSV', async () => {
  await panel.goto(`chrome-extension://${extId}/options.html`);
  await panel.getByRole('tab', { name: 'Tracker' }).click();
  await expect(panel.getByText('Applications (2)')).toBeVisible();
  await panel.getByLabel('Search').fill('kitchen');
  await expect(panel.locator('details.card')).toHaveCount(1);
  await panel.locator('details.card summary').first().click();
  await panel.getByLabel('Status').selectOption('interviewing');
  await expect.poll(async () => ((await panel.evaluate(async () => (await chrome.storage.local.get('applications')).applications)) as { status: string }[]).map((a) => a.status)).toContain('interviewing');
  const [download] = await Promise.all([panel.waitForEvent('download'), panel.getByRole('button', { name: 'Export CSV' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^applications-\d{4}-\d{2}-\d{2}\.csv$/);

  await panel.getByLabel('Search').fill('');
  await panel.getByRole('button', { name: /^Interviewing 1$/ }).click();
  await expect(panel.locator('details.card')).toHaveCount(1);
  // One applied to without Landed: added open, and typed text is saved when the box loses focus.
  await panel.getByRole('button', { name: 'Add one I applied to elsewhere' }).click();
  await expect(panel.locator('details.card')).toHaveCount(3);
  await panel.locator('details.card[open]').first().getByLabel('Company').fill('Example Co');
  await panel.getByLabel('Search').focus();
  const stored = () => panel.evaluate(async () => (await chrome.storage.local.get('applications')).applications as { company: string }[]);
  await expect.poll(async () => (await stored()).map((a) => a.company)).toContain('Example Co');
});
