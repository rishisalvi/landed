import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { launch, tabIdFor, type chrome as Chrome } from './extension';
import { fakeFile, persona } from './persona';

declare const chrome: typeof Chrome;
const BASE = 'https://boards.greenhouse.io';

// Adapter accuracy across fixtures. Each fixture has a hand-written expected file: label -> the value it
// should get, or "you" when it must be left to me. A wrong fill fails the test (treated as a bug).
const FIXTURES = [
  { name: 'kitchen-sink', start: '/kitchen-sink', end: /Ready for your review|Done\./, serve: { '/kitchen-sink': 'fixtures/kitchen-sink/index.html' } },
  {
    name: 'multi-step', start: '/multi/step1', end: /Ready for your review/,
    serve: { '/multi/step1': 'fixtures/multi-step/step1.html', '/multi/step2': 'fixtures/multi-step/step2.html', '/multi/step3': 'fixtures/multi-step/step3.html', '/multi/review': 'fixtures/multi-step/review.html' },
  },
];

type Row = { label: string; status: string; value?: string };
let context: BrowserContext;
let extId: string;
let job: Page;
let panel: Page;
const report: string[] = ['| Adapter | Fixture | Filled correctly | Filled wrongly | Left to you |', '| :- | :- | -: | -: | -: |'];

test.beforeAll(async () => {
  const serve = Object.fromEntries(FIXTURES.flatMap((f) => Object.entries(f.serve).map(([p, file]) => [`${BASE}${p}`, file])));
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
  test(`generic adapter on ${fx.name}: no wrong fills`, async () => {
    job = await context.newPage(); // a fresh tab: no earlier run state
    await job.goto(`${BASE}${fx.start}`);
    const tabId = await tabIdFor(panel, `${BASE}${fx.start}`);
    await panel.goto(`chrome-extension://${extId}/sidepanel.html?tab=${tabId}`);
    await panel.getByRole('button', { name: 'Fill this page' }).click();
    await expect(panel.getByText(fx.end).first()).toBeVisible({ timeout: 45_000 });
    const run = (await panel.evaluate(async (id) => (await chrome.storage.session.get(`run:${id}`))[`run:${id}`], tabId)) as { rows: Row[] };
    if (process.env.DUMP) writeFileSync(`test-results/${fx.name}-rows.json`, JSON.stringify(run.rows.map((r) => [r.label, r.status, r.value ?? null]), null, 1));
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
    report.push(`| generic | ${fx.name} | ${right} | ${wrong.length} | ${left} |`);
    expect(wrong).toEqual([]);
  });
}
