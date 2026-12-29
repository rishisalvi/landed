import { chromium, expect, test, type BrowserContext } from '@playwright/test';

// Page-context code in evaluate() runs where `chrome` exists.
declare const chrome: typeof browser;

const EXT = new URL('../../.output/chrome-mv3', import.meta.url).pathname;
const JOB_URL = 'https://boards.greenhouse.io/test';

let context: BrowserContext;
let extId: string;

test.beforeAll(async () => {
  // Bundled Chromium: branded Chrome ignores --load-extension.
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  // Serve the fixture at a real ATS URL so the production manifest applies; nothing else leaves the machine.
  await context.route(/^https?:/, (route) =>
    route.request().url().startsWith(JOB_URL)
      ? route.fulfill({ path: 'fixtures/hello.html' })
      : route.abort(),
  );
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  extId = new URL(worker.url()).host;
});

test.afterAll(() => context.close());

test('side panel, options, worker and content script say hello', async () => {
  const job = await context.newPage();
  await job.goto(JOB_URL);

  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extId}/sidepanel.html`);
  await expect(panel.getByText('Worker says hello')).toBeVisible();

  // The panel is a tab here, so pick the job tab explicitly instead of "active tab".
  const reply = () =>
    panel.evaluate(async (url) => {
      const [tab] = await chrome.tabs.query({ url: `${url}*` });
      return chrome.runtime.sendMessage({ type: 'hello/tab', tabId: tab!.id });
    }, JOB_URL);
  await expect.poll(reply).toMatchObject({ ok: true, content: { from: 'content', url: JOB_URL, canReadLocal: false } });

  const options = await context.newPage();
  await options.goto(`chrome-extension://${extId}/options.html`);
  await expect(options.getByText('Worker says hello')).toBeVisible();

  expect(await job.evaluate(() => (window as unknown as { __submitCount: number }).__submitCount)).toBe(0);
});
