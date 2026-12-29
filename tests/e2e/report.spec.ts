import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { launch, tabIdFor, type chrome as Chrome } from './extension';
import { fakeFile, persona } from './persona';

declare const chrome: typeof Chrome;

// Adapter accuracy across fixtures. Each fixture has a hand-written expected file: label -> the value it
// should get, or "you" when it must be left to me. A wrong fill fails the test (treated as a bug).
// Hand-written fixtures run at a Greenhouse address but have no Greenhouse markup, so they use the
// generic adapter. The others are sanitized real captures (fixtures/<ats>/notes.md).
const GH = 'https://boards.greenhouse.io';
const WD = 'https://example.wd5.myworkdayjobs.com/en-US/Careers/job/x/apply';
const FIXTURES = [
  { name: 'kitchen-sink', adapter: 'generic', start: `${GH}/kitchen-sink`, serve: { [`${GH}/kitchen-sink`]: 'fixtures/kitchen-sink/index.html' } },
  {
    name: 'multi-step', adapter: 'generic', start: `${GH}/multi/step1`,
    serve: { [`${GH}/multi/step1`]: 'fixtures/multi-step/step1.html', [`${GH}/multi/step2`]: 'fixtures/multi-step/step2.html', [`${GH}/multi/step3`]: 'fixtures/multi-step/step3.html', [`${GH}/multi/review`]: 'fixtures/multi-step/review.html' },
  },
  { name: 'greenhouse-hosted', adapter: 'greenhouse', start: 'https://job-boards.greenhouse.io/example/jobs/100', serve: { 'https://job-boards.greenhouse.io/example/jobs/100': 'fixtures/greenhouse/hosted.html' } },
  { name: 'ashby-application', adapter: 'ashby', start: 'https://jobs.ashbyhq.com/example/abc/application', serve: { 'https://jobs.ashbyhq.com/example/abc/application': 'fixtures/ashby/application.html' } },
  ...(['03-personal-info', '04-my-experience-after-parse', '06-application-questions-1-of-2', '07-voluntary-disclosures', '09-review'] as const).map((step) => ({
    name: `workday-${step.slice(3)}`, adapter: 'workday', start: `${WD}/${step}`, serve: { [`${WD}/${step}`]: `fixtures/workday/${step}.html` },
  })),
];

type Row = { label: string; status: string; value?: string };
let context: BrowserContext;
let extId: string;
let job: Page;
let panel: Page;
const report: string[] = ['| Adapter | Fixture | Filled correctly | Filled wrongly | Left to you |', '| :- | :- | -: | -: | -: |'];

test.beforeAll(async () => {
  const serve = Object.fromEntries(FIXTURES.flatMap((f) => Object.entries(f.serve)));
  ({ context, extId } = await launch(serve));
  panel = await context.newPage();
  await panel.goto(`chrome-extension://${extId}/options.html`);
  await panel.evaluate(async ([p, f]) => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set({ profile: p, 'resumeFile:main': f });
  }, [persona, fakeFile] as const);
});
test.afterAll(async () => {
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/adapter-report.md', report.join('\n') + '\n');
  await context.close();
});

for (const fx of FIXTURES) {
  test(`${fx.adapter} adapter on ${fx.name}: no wrong fills, nothing submitted`, async () => {
    job = await context.newPage(); // a fresh tab: no earlier run state
    await job.goto(fx.start);
    const tabId = await tabIdFor(panel, fx.start);
    const info = (await panel.evaluate((id) => chrome.tabs.sendMessage(id, { type: 'page/info' }, { frameId: 0 }), tabId)) as { ats: string };
    expect(info.ats).toBe(fx.adapter);
    await panel.goto(`chrome-extension://${extId}/sidepanel.html?tab=${tabId}`);
    await panel.getByRole('button', { name: 'Fill this page' }).click();
    const read = () => panel.evaluate(async (id) => (await chrome.storage.session.get(`run:${id}`))[`run:${id}`], tabId) as Promise<{ status: string; rows: Row[] }>;
    await expect.poll(async () => (await read())?.status, { timeout: 60_000 }).toMatch(/^(review|done|paused)$/);
    const run = await read();
    expect(await job.evaluate(() => (window as unknown as { __submitCount: number }).__submitCount)).toBe(0);
    if (process.env.DUMP) writeFileSync(`test-results/${fx.name}-rows.json`, JSON.stringify(run.rows.map((r) => [r.label, r.status, r.value ?? null, (r as { reason?: string }).reason ?? null]), null, 1));
    const expected = JSON.parse(readFileSync(`tests/e2e/expected/${fx.name}.json`, 'utf8')) as Record<string, string>;
    let right = 0, left = 0;
    const wrong: string[] = [];
    for (const r of run.rows) {
      expect(expected, `no expectation for "${r.label}"`).toHaveProperty([r.label]);
      const want = expected[r.label]!;
      const filled = r.status === 'filled' || r.status === 'review';
      if (!filled) left++;
      else if (want !== 'you' && r.value === want) right++;
      else wrong.push(`${r.label}: got "${r.value}", want "${want}"`);
    }
    report.push(`| ${fx.adapter} | ${fx.name} | ${right} | ${wrong.length} | ${left} |`);
    expect(wrong).toEqual([]);
  });
}
