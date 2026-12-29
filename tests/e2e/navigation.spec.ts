import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { launch, tabIdFor, type chrome as Chrome } from './extension';
import { fakeFile, persona } from './persona';

declare const chrome: typeof Chrome;
const BASE = 'https://boards.greenhouse.io';

let context: BrowserContext;
let extId: string;
let requests: string[];
let job: Page;
let panel: Page;

const serve = {
  [`${BASE}/multi/step1`]: 'fixtures/multi-step/step1.html',
  [`${BASE}/multi/step2`]: 'fixtures/multi-step/step2.html',
  [`${BASE}/multi/step3`]: 'fixtures/multi-step/step3.html',
  [`${BASE}/multi/review`]: 'fixtures/multi-step/review.html',
  [`${BASE}/trap/continue`]: 'fixtures/traps/continue-submits.html',
  [`${BASE}/trap/flip`]: 'fixtures/traps/label-flip.html',
  [`${BASE}/trap/validation`]: 'fixtures/traps/validation.html',
  [`${BASE}/trap/sign-in`]: 'fixtures/traps/sign-in.html',
  [`${BASE}/kitchen-sink`]: 'fixtures/kitchen-sink/index.html',
};

test.beforeAll(async () => {
  ({ context, extId, requests } = await launch(serve));
  job = await context.newPage();
  panel = await context.newPage();
  await panel.goto(`chrome-extension://${extId}/options.html`);
  await panel.evaluate(async ([p, f]) => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set({ profile: p, 'resumeFile:main': f });
  }, [persona, fakeFile] as const);
});
test.afterAll(() => context.close());

async function openAndRun(path: string) {
  requests.length = 0;
  await job.goto(`${BASE}${path}`);
  const tabId = await tabIdFor(panel, `${BASE}${path}`);
  await panel.goto(`chrome-extension://${extId}/sidepanel.html?tab=${tabId}`);
  await panel.getByRole('button', { name: 'Fill this page' }).click();
  return tabId;
}
const run = (tabId: number) => panel.evaluate(async (id) => (await chrome.storage.session.get(`run:${id}`))[`run:${id}`], tabId) as Promise<{ status: string; pause?: { reason: string }; steps: unknown[] }>;
const noSubmits = () => expect(requests.filter((u) => u.includes('/submitted'))).toEqual([]);

test('three steps plus review: ends on the review page and never submits', async () => {
  const tabId = await openAndRun('/multi/step1');
  await expect(panel.getByRole('heading', { name: 'Ready for your review' })).toBeVisible({ timeout: 45_000 });
  expect(job.url()).toBe(`${BASE}/multi/review`);
  expect((await run(tabId)).steps).toHaveLength(4);
  expect(await job.evaluate(() => (window as unknown as { __submitCount: number }).__submitCount)).toBe(0);
  noSubmits();
  await panel.getByText('All values by step').click();
  await expect(panel.getByRole('heading', { name: /Step 1: Your information/ })).toBeVisible();
  await expect(panel.getByRole('heading', { name: /Step 3: Application questions/ })).toBeVisible();
});

test('"Continue" that submits is not clicked', async () => {
  const tabId = await openAndRun('/trap/continue');
  await expect.poll(async () => (await run(tabId)).status, { timeout: 20_000 }).toBe('paused');
  expect((await run(tabId)).pause?.reason).toBe('unknown_nav');
  await expect(job.locator('input[name=email]')).toHaveValue('jordan.rivera@example.com'); // still filled
  noSubmits();
});

test('a Next that turns into Submit after a render is not clicked', async () => {
  const tabId = await openAndRun('/trap/flip');
  await expect.poll(async () => (await run(tabId)).status, { timeout: 20_000 }).toMatch(/paused|review/);
  expect(await job.evaluate(() => (window as unknown as { __submitCount: number }).__submitCount)).toBe(0);
  noSubmits();
});

test('a validation error pauses after one click and never clicks twice', async () => {
  const tabId = await openAndRun('/trap/validation');
  await expect.poll(async () => (await run(tabId)).status, { timeout: 25_000 }).toBe('paused');
  expect((await run(tabId)).pause?.reason).toBe('validation');
  await expect(panel.getByRole('alert')).toContainText('GitHub profile is required');
  expect(await job.evaluate(() => (window as unknown as { __nextClicks: number }).__nextClicks)).toBe(1);
  noSubmits();
});

test('a sign-in page pauses and leaves the password to me', async () => {
  const tabId = await openAndRun('/trap/sign-in');
  await expect.poll(async () => (await run(tabId)).status, { timeout: 20_000 }).toBe('paused');
  expect((await run(tabId)).pause?.reason).toBe('sign_in');
  await expect(job.locator('input[name=pw]')).toHaveValue('');
  noSubmits();
});

test('Stop mid-fill halts at once and stays stopped', async () => {
  const tabId = await openAndRun('/kitchen-sink');
  await expect(job.locator('#first')).toHaveValue('Jordan');
  await panel.getByRole('button', { name: 'Stop' }).click();
  await expect.poll(async () => (await run(tabId)).status).toBe('stopped');
  const snapshot = () => job.evaluate(() => [...document.querySelectorAll('input, select')].map((e) => (e as HTMLInputElement).value).join('|'));
  const before = await snapshot();
  await job.waitForTimeout(4000);
  expect(await snapshot()).toBe(before); // nothing filled after Stop
  expect((await run(tabId)).status).toBe('stopped'); // and nothing un-stopped it (audit finding 2)
  expect(await job.locator('#gpa').inputValue()).toBe(''); // the revealed field was never reached
});

test('a run cut off by a worker restart is paused as interrupted, then resumes', async () => {
  requests.length = 0;
  await job.goto(`${BASE}/multi/step2`);
  const tabId = await tabIdFor(panel, `${BASE}/multi/step2`);
  // A run the old worker was driving when it died: marked running, with no loop alive.
  await panel.evaluate(async (id) => {
    await chrome.storage.session.set({ [`run:${id}`]: {
      tabId: id, status: 'running', resumeId: 'main', startHost: 'boards.greenhouse.io',
      steps: [{ title: 'Your information', fingerprint: 'step1' }], rows: [], links: [], runRules: {}, blockers: [],
    } });
  }, tabId);
  const cdp = await context.newCDPSession(panel);
  await cdp.send('ServiceWorker.enable');
  await cdp.send('ServiceWorker.stopAllWorkers');
  await panel.goto(`chrome-extension://${extId}/sidepanel.html?tab=${tabId}`); // wakes a fresh worker
  await expect.poll(async () => (await run(tabId)).pause?.reason, { timeout: 20_000 }).toBe('interrupted');
  await expect(panel.getByRole('alert')).toContainText('interrupted');
  await panel.getByRole('button', { name: 'Resume' }).click();
  await expect(panel.getByRole('heading', { name: 'Ready for your review' })).toBeVisible({ timeout: 45_000 });
  expect(job.url()).toBe(`${BASE}/multi/review`);
  noSubmits();
});

test('a single-page app that changed its address without reloading still runs (Ashby "Application" tab)', async () => {
  await job.goto(`${BASE}/multi/step2`);
  const tabId = await tabIdFor(panel, `${BASE}/multi/step2`);
  await job.evaluate(() => history.pushState({}, '', '/multi/step2?tab=application'));
  await panel.evaluate((id) => chrome.storage.session.remove(`frames:${id}`), tabId); // what Chrome's "loading" event does
  await panel.goto(`chrome-extension://${extId}/sidepanel.html?tab=${tabId}`);
  await panel.getByRole('button', { name: 'Fill this page' }).click();
  await expect(panel.getByRole('heading', { name: 'Ready for your review' })).toBeVisible({ timeout: 45_000 });
  noSubmits();
});
