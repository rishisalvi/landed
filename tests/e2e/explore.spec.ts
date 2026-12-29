import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { launch, tabIdFor, type chrome as Chrome } from './extension';
import { fakeFile, persona } from './persona';

declare const chrome: typeof Chrome;
// Exploration only (EXPLORE=1): dumps what the engine makes of each capture.
const PAGES: Record<string, string> = {
  'https://job-boards.greenhouse.io/example/jobs/100': 'fixtures/greenhouse/hosted.html',
  'https://jobs.ashbyhq.com/example/abc/application': 'fixtures/ashby/application.html',
  'https://example.wd5.myworkdayjobs.com/en-US/Careers/job/x/apply/applyManually': 'fixtures/workday/03-personal-info.html',
  'https://example.wd5.myworkdayjobs.com/exp': 'fixtures/workday/04-my-experience-after-parse.html',
  'https://example.wd5.myworkdayjobs.com/q1': 'fixtures/workday/06-application-questions-1-of-2.html',
  'https://example.wd5.myworkdayjobs.com/vd': 'fixtures/workday/07-voluntary-disclosures.html',
  'https://example.wd5.myworkdayjobs.com/review': 'fixtures/workday/09-review.html',
};
test.skip(!process.env.EXPLORE, 'exploration only');
test('explore', async () => {
  test.setTimeout(300_000);
  const { context, extId } = await launch(PAGES);
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extId}/options.html`);
  await panel.evaluate(async ([p, f]) => (await chrome.storage.local.clear(), await chrome.storage.local.set({ profile: p, 'resumeFile:main': f })), [persona, fakeFile] as const);
  const out: Record<string, unknown> = {};
  for (const url of Object.keys(PAGES)) {
    const job = await context.newPage();
    await job.goto(url);
    const tabId = await tabIdFor(panel, url);
    const info = await panel.evaluate((id) => chrome.tabs.sendMessage(id, { type: 'page/info' }, { frameId: 0 }), tabId);
    const nav = await panel.evaluate((id) => chrome.tabs.sendMessage(id, { type: 'page/nav' }, { frameId: 0 }), tabId);
    await panel.goto(`chrome-extension://${extId}/sidepanel.html?tab=${tabId}`);
    await panel.getByRole('button', { name: 'Fill this page' }).click();
    await expect.poll(async () => ((await panel.evaluate(async (id) => (await chrome.storage.session.get(`run:${id}`))[`run:${id}`], tabId)) as { status: string })?.status, { timeout: 60_000 }).not.toBe('running');
    const run = (await panel.evaluate(async (id) => (await chrome.storage.session.get(`run:${id}`))[`run:${id}`], tabId)) as { status: string; pause?: unknown; rows: { label: string; type: string; status: string; value?: string; reason?: string; field?: string }[] };
    out[url] = { info, nav, status: run.status, pause: run.pause, submits: await job.evaluate(() => (window as unknown as { __submitCount: number }).__submitCount), rows: run.rows.map((r) => `${r.status.padEnd(10)} ${r.type.padEnd(9)} ${(r.field ?? '-').padEnd(18)} ${r.label.slice(0, 60)} => ${r.value ?? ''} (${r.reason ?? ''})`) };
    await job.close();
  }
  writeFileSync('test-results/explore.json', JSON.stringify(out, null, 1));
  await context.close();
});
