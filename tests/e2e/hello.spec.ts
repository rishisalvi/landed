import { expect, test, type BrowserContext } from '@playwright/test';
import { launch, tabIdFor, workerFetches, type chrome as Chrome } from './extension';

declare const chrome: typeof Chrome;
const JOB_URL = 'https://boards.greenhouse.io/test';

let context: BrowserContext;
let extId: string;

test.beforeAll(async () => {
  ({ context, extId } = await launch({ [JOB_URL]: 'fixtures/hello.html' }));
});

test.afterAll(() => context.close());

test('side panel, options, worker and content script say hello', async () => {
  const job = await context.newPage();
  await job.goto(JOB_URL);

  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extId}/sidepanel.html`);
  await panel.getByText('Connections').click();
  await expect(panel.locator('.checks li.ok', { hasText: 'Landed' })).toContainText('Running');
  await expect(panel.locator('.checks li', { hasText: 'Gmail codes' })).toBeVisible();

  // The panel is a tab here, so pick the job tab explicitly instead of "active tab".
  const tabId = await tabIdFor(panel, JOB_URL);
  const reply = () => panel.evaluate((id) => chrome.runtime.sendMessage({ type: 'hello/tab', tabId: id }), tabId);
  await expect.poll(reply).toMatchObject({ ok: true, content: { from: 'content', url: JOB_URL, canReadLocal: false } });

  const options = await context.newPage();
  await options.goto(`chrome-extension://${extId}/options.html`);
  expect(await options.evaluate(() => chrome.runtime.sendMessage({ type: 'hello', from: 'options' }))).toEqual({ ok: true, from: 'worker' });

  expect(await job.evaluate(() => (window as unknown as { __submitCount: number }).__submitCount)).toBe(0);
});

test('the worker fetch spy sees requests (so zero-request assertions mean something)', async () => {
  await context.serviceWorkers()[0]!.evaluate(() => fetch('https://spy-check.invalid/').catch(() => {}));
  expect(await workerFetches(context)).toContain('https://spy-check.invalid/');
});
