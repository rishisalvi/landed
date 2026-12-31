import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { launch, tabIdFor, workerFetches, type chrome as Chrome } from './extension';
import { fakeFile, persona } from './persona';

declare const chrome: typeof Chrome;
const JOB_URL = 'https://boards.greenhouse.io/kitchen-sink';

let context: BrowserContext;
let extId: string;
let job: Page;
let panel: Page;

const answer = 'At Northwind Labs I built mapping tools, and I am glad to relocate.';
const apiReply = {
  id: 'msg_e2e', type: 'message', role: 'assistant', model: 'claude-sonnet-5-6', stop_reason: 'end_turn', stop_sequence: null,
  content: [{ type: 'text', text: JSON.stringify({ answer, facts_used: ['E1', 'E1.1'], missing_info: [] }) }],
  usage: { input_tokens: 900, output_tokens: 200 },
};
const apiCalls = async () => ((await workerFetches(context)) ?? []).filter((u) => u.startsWith('https://api.anthropic.com/'));

test.beforeAll(async () => {
  ({ context, extId } = await launch({ [JOB_URL]: 'fixtures/kitchen-sink/index.html' }));
  await context.serviceWorkers()[0]!.evaluate((m) => void ((globalThis as unknown as { __mockApi: object }).__mockApi = m), apiReply);
  job = await context.newPage();
  await job.goto(JOB_URL);
  panel = await context.newPage();
  await panel.goto(`chrome-extension://${extId}/options.html`);
  await panel.evaluate(async ([p, f]) => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set({ profile: p, 'resumeFile:main': f, aiKey: 'sk-ant-e2e-fake' });
  }, [persona, fakeFile] as const);
});
test.afterAll(() => context.close());

test('with a key saved, no API request happens until I click Draft; Insert is what fills the page', async () => {
  // Browse everything with a key present: options tabs, a full run, the results.
  for (const tab of ['Profile', 'Resumes', 'Rules', 'Saved answers', 'Claude']) await panel.getByRole('tab', { name: tab }).click();
  const tabId = await tabIdFor(panel, JOB_URL);
  await panel.goto(`chrome-extension://${extId}/sidepanel.html?tab=${tabId}`);
  await panel.getByRole('button', { name: 'Fill this page' }).click();
  await expect(panel.getByRole('heading', { name: 'Ready for your review' })).toBeVisible({ timeout: 30_000 });
  await panel.locator('details', { hasText: 'Skipped' }).locator('summary').click(); // optional: skipped, draftable on request
  const row = panel.locator('li', { hasText: 'Anything else you would like us to know?' });
  await expect(row.getByRole('button', { name: /Draft with Claude \(about \$/ })).toBeVisible(); // estimate is local
  await job.waitForTimeout(500);
  expect(await apiCalls()).toEqual([]); // nothing so far

  // No draft button on anything Claude must never answer.
  await expect(panel.locator('li', { hasText: 'Type your full name to sign' }).getByRole('button', { name: /Draft with Claude/ })).toHaveCount(0);

  await row.getByRole('button', { name: /Draft with Claude/ }).click();
  await expect(row.getByRole('textbox', { name: /Claude draft for/ })).toHaveValue(answer);
  expect(await apiCalls()).toEqual(['https://api.anthropic.com/v1/messages']); // exactly one, after the click
  await expect(job.locator('#extra')).toHaveText(''); // not inserted yet

  await row.getByRole('button', { name: 'Insert' }).click();
  await expect(job.locator('#extra')).toHaveText(answer);
  expect(await apiCalls()).toHaveLength(1);
  expect(await job.evaluate(() => (window as unknown as { __submitCount: number }).__submitCount)).toBe(0);
});

test('job tools: a local skill match, and a cover letter drafted only on click, to copy and never insert', async () => {
  const tabId = await tabIdFor(panel, JOB_URL);
  await panel.goto(`chrome-extension://${extId}/sidepanel.html?tab=${tabId}`);
  const tools = panel.locator('details.tools');
  await tools.locator('summary').click();
  const before = (await apiCalls()).length;
  await tools.getByRole('button', { name: 'Cover letter' }).click();
  await expect(tools.getByRole('button', { name: /Draft with Claude/ })).toBeVisible();
  expect(await apiCalls()).toHaveLength(before); // opening it costs nothing
  await tools.getByRole('button', { name: /Draft with Claude/ }).click();
  await expect(tools.getByRole('textbox', { name: 'Claude draft for Cover letter' })).toHaveValue(answer);
  expect(await apiCalls()).toHaveLength(before + 1);
  await expect(tools.getByRole('button', { name: 'Copy' })).toBeVisible();
  await expect(tools.getByRole('button', { name: 'Insert' })).toHaveCount(0);
});
