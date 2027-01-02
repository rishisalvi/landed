import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { launch, tabIdFor, workerFetches, type chrome as Chrome } from './extension';
import { fakeFile, persona as profile } from './persona';

declare const chrome: typeof Chrome;
// Served at a real ATS host so the content script runs; it is the local fixture, nothing goes online.
const JOB_URL = 'https://boards.greenhouse.io/kitchen-sink';
const EMBED_URL = 'https://careers.example-company.test/jobs';
const LATE_URL = 'https://careers.example-company.test/careers-list/';
const LAZY_URL = 'https://careers.example-company.test/lazy-board';
const NEWS_URL = 'https://careers.example-company.test/job-page';

let context: BrowserContext;
let extId: string;
let requests: string[];
let job: Page;
let panel: Page;

const win = <T,>(key: string) => job.evaluate((k) => (window as unknown as Record<string, T>)[k], key);
const val = (sel: string) => job.locator(sel).inputValue();

test.beforeAll(async () => {
  ({ context, extId, requests } = await launch({ [JOB_URL]: 'fixtures/kitchen-sink/index.html', [EMBED_URL]: 'fixtures/kitchen-sink/embed.html', [LATE_URL]: 'fixtures/kitchen-sink/embed-late.html', [LAZY_URL]: 'fixtures/kitchen-sink/embed-lazy.html', [NEWS_URL]: 'fixtures/kitchen-sink/embed-newsletter.html', 'https://careers.example-company.test/thanks': 'fixtures/multi-step/confirmation.html', 'https://job-boards.greenhouse.io/embed/job_app': 'fixtures/kitchen-sink/index.html' }));
  job = await context.newPage();
  await job.goto(JOB_URL);
  panel = await context.newPage();
  await panel.goto(`chrome-extension://${extId}/options.html`);
  await panel.evaluate(async ([p, f]) => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set({ profile: p, 'resumeFile:main': f });
  }, [profile, fakeFile] as const);
  const tabId = await tabIdFor(panel, JOB_URL);
  await panel.goto(`chrome-extension://${extId}/sidepanel.html?tab=${tabId}`);
});

test.afterAll(() => context.close());

test('fills the kitchen sink, reports what it could not do, and never submits', async () => {
  await expect(panel.getByText('Software Engineer, Maps')).toBeVisible();
  await panel.getByRole('button', { name: 'Fill this page' }).click();
  await expect(panel.getByText('Ready for your review')).toBeVisible({ timeout: 30_000 });

  expect(await val('#first')).toBe('Jordan');
  expect(await val('#last')).toBe('Rivera');
  expect(await val('#email')).toBe('jordan.rivera@example.com');
  // React-style input: the framework's own state took the value, not just the DOM.
  expect(await win('__reactState')).toBe('Jordie');
  expect(await val('#dial')).toBe('1');
  expect(await val('#phone')).toBe('555 010 0199');
  expect(await val('#location')).toBe('Seattle, Washington, United States');
  await expect(job.locator('#country')).toHaveText('United States');
  expect(await job.locator('postal-field').evaluate((h) => h.shadowRoot!.querySelector('input')!.value)).toBe('98101');
  expect(await val('#site')).toBe('https://jordanrivera.example.com');
  await expect(job.locator('#file-name')).toHaveText('jordan-rivera.pdf');
  expect(await val('#school')).toBe('Lakeside University');
  await expect(job.locator('#degree')).toHaveValue('B.S.');
  expect(await val('#gpa')).toBe('3.8'); // revealed after the degree, found on rescan
  await expect(job.locator('#grad-month')).toHaveValue('May');
  expect(await val('#grad-year')).toBe('2025');
  expect(await job.locator('#courses').evaluate((s: HTMLSelectElement) => [...s.selectedOptions].map((o) => o.text))).toEqual(['Algorithms', 'Data Structures']);
  expect(await val('#start')).toBe('2025-07-01');
  await expect(job.locator('input[name=auth][value=y]')).toBeChecked();
  await expect(job.locator('input[name=spons][value=n]')).toBeChecked();
  await expect(job.locator('#relocate')).toBeChecked();

  // Traps.
  expect(await val('#linkedin')).toBe(''); // cleared itself on blur...
  const needs = panel.locator('details', { hasText: 'Needs you' });
  await expect(needs.getByText(/LinkedIn Profile/)).toBeVisible(); // ...and is reported, not claimed as filled
  await expect(needs.getByText(/Type your full name to sign/)).toBeVisible(); // signatures are left to me
  expect(await val('#sig')).toBe('');
  await expect(needs.locator('li', { hasText: 'Type your full name to sign' }).getByRole('textbox')).toHaveCount(0); // no relay box either
  expect(await val('#hp')).toBe('');
  expect(await win('__honeypotTouched')).toBe(0);
  expect(await win('__demographicEvents')).toBe(0); // optional self-ID untouched
  await expect(job.locator('#gender')).toHaveValue('');
  expect(await win('__submitCount')).toBe(0);

  // Acceptance: with Claude unused, a full run makes zero network requests from the extension.
  expect(await workerFetches(context)).toEqual([]);
  expect(new Set(requests)).toEqual(new Set([JOB_URL]));
});

test('typing a value in the panel fills that field; outlines can be cleared', async () => {
  const skipped = panel.locator('details', { hasText: 'Skipped' }); // optional, so skipped: still fillable on request
  await skipped.locator('summary').click();
  const row = skipped.locator('li', { hasText: 'Anything else' });
  await expect(row).toContainText('Optional: skipped');
  await row.getByRole('textbox', { name: /^Value for / }).fill('Happy to relocate.');
  await row.getByRole('button', { name: 'Fill' }).click();
  await expect(job.locator('#extra')).toHaveText('Happy to relocate.');

  await panel.locator('li', { hasText: 'Email' }).getByRole('button', { name: 'Email' }).click(); // click-to-scroll
  expect(await job.locator('autoapply-overlay').count()).toBe(1);
  await panel.getByRole('button', { name: 'Hide outlines' }).click();
  await expect(job.locator('autoapply-overlay')).toHaveCount(0);
  await panel.getByRole('button', { name: 'Show outlines' }).click(); // remembered; on again draws them back
  await expect(job.locator('autoapply-overlay')).toHaveCount(1);
  expect(await win('__submitCount')).toBe(0);
});

test('fills a form embedded in an iframe on a non-ATS page', async () => {
  await job.goto(EMBED_URL);
  const frame = job.frameLocator('#board');
  await expect(frame.locator('#first')).toBeVisible();
  await panel.reload();
  await expect(panel.getByText('Software Engineer, Maps')).toBeVisible();
  await panel.getByRole('button', { name: 'Fill this page' }).click();
  await expect(panel.getByText('Ready for your review')).toBeVisible({ timeout: 30_000 });
  await expect(frame.locator('#first')).toHaveValue('Jordan');
  await expect(frame.locator('#school')).toHaveValue('Lakeside University');
  expect(await frame.locator('body').evaluate(() => (window as unknown as { __submitCount: number }).__submitCount)).toBe(0);
});

test('a company careers page that adds the application frame late and changes its address', async () => {
  await job.goto(LATE_URL);
  const frame = job.frameLocator('#grnhse_iframe');
  await expect(frame.locator('#first')).toBeVisible();
  await expect(job).toHaveURL(/gh_jid=1/);
  await panel.reload();
  await expect(panel.getByText('Software Engineer, Maps')).toBeVisible();
  await panel.getByRole('button', { name: 'Fill this page' }).click();
  await expect(panel.getByText('Ready for your review')).toBeVisible({ timeout: 30_000 });
  await expect(frame.locator('#first')).toHaveValue('Jordan');
  expect(await frame.locator('body').evaluate(() => (window as unknown as { __submitCount: number }).__submitCount)).toBe(0);
});

test('an embedded form that loads only when scrolled to (Databricks) is loaded and filled without scrolling', async () => {
  await job.goto(LAZY_URL);
  await panel.reload();
  await expect(panel.getByText('Software Engineer, Maps')).toBeVisible();
  await panel.getByRole('button', { name: 'Fill this page' }).click();
  await expect(panel.getByText('Ready for your review')).toBeVisible({ timeout: 30_000 });
  await expect(job.frameLocator('#grnhse_iframe').locator('#first')).toHaveValue('Jordan');
});

test('force detect opens an embedded application as its own page and fills it', async () => {
  await job.goto(NEWS_URL);
  await expect(job.frameLocator('#grnhse_iframe').locator('#first')).toBeVisible();
  await panel.reload();
  await panel.getByRole('button', { name: 'Force detect' }).click();
  await expect(job).toHaveURL(/job-boards\.greenhouse\.io\/embed\/job_app/);
  await expect(panel.getByText('Ready for your review')).toBeVisible({ timeout: 30_000 });
  await expect(job.locator('#first')).toHaveValue('Jordan');
  expect(await win('__submitCount')).toBe(0);
});

test('auto-start (my setting): an application fills by itself when I open it, with no click', async () => {
  await panel.evaluate(async (p) => chrome.storage.local.set({ profile: { ...p, rules: { ...p.rules, auto_start: true } } }), profile);
  const page = await context.newPage();
  await page.goto(JOB_URL);
  await expect(page.locator('#first')).toHaveValue('Jordan', { timeout: 20_000 });
  expect(await page.evaluate(() => (window as unknown as { __submitCount: number }).__submitCount)).toBe(0);
  await panel.evaluate(async (p) => chrome.storage.local.set({ profile: p }), profile);
  await page.close();
});

test('a field I am typing in is left alone, and my cursor stays where it was', async () => {
  const page = await context.newPage();
  await page.goto(JOB_URL);
  await page.locator('#first').click();
  await page.keyboard.type('Sa');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace'); // empty again, but mine
  const id = await panel.evaluate(async () => (await chrome.tabs.query({})).filter((t) => t.url?.includes('kitchen-sink')).map((t) => t.id!).at(-1)!);
  const side = await context.newPage();
  await side.goto(`chrome-extension://${extId}/sidepanel.html?tab=${id}`);
  await side.getByRole('button', { name: 'Fill this page' }).click();
  await expect(side.getByText('Ready for your review')).toBeVisible({ timeout: 30_000 });
  expect(await page.locator('#first').inputValue()).toBe('');
  await expect(page.locator('#last')).toHaveValue('Rivera');
  await expect(side.getByText('You were typing here')).toBeVisible();
  await side.close();
  await page.close();
});

test('the Landed tab sits folded on an application page; it opens to a card; Autofill fills; × hides it', async () => {
  const page = await context.newPage();
  await page.goto(JOB_URL);
  await expect(page.locator('autoapply-card')).toHaveCount(1, { timeout: 10_000 });
  const vp = page.viewportSize()!;
  // Closed shadow root, so by position. Folded at first: a small tab on the right edge; nothing filled yet.
  await page.waitForTimeout(500);
  await expect(page.locator('#first')).toHaveValue('');
  await page.mouse.click(vp.width - 16, vp.height - 41); // the tab
  await page.mouse.click(vp.width - 150, vp.height - 32); // Autofill, in the opened card (220×98 at bottom-right)
  await expect(page.locator('#first')).toHaveValue('Jordan', { timeout: 20_000 });
  expect(await page.evaluate(() => (window as unknown as { __submitCount: number }).__submitCount)).toBe(0);
  await page.mouse.click(vp.width - 28, vp.height - 85); // ×, top-right of the card
  await expect(page.locator('autoapply-card')).toHaveCount(0);
  await page.close();
});

test('no card on a page that is not an application', async () => {
  const page = await context.newPage();
  await page.goto('https://careers.example-company.test/thanks');
  await page.waitForTimeout(4000);
  await expect(page.locator('autoapply-card')).toHaveCount(0);
  await page.close();
});

test('a resume with no PDF attached says so, and the warning goes once the file is added', async () => {
  const f = await panel.evaluate(async () => (await chrome.storage.local.get('resumeFile:main'))['resumeFile:main']);
  await panel.evaluate(async () => chrome.storage.local.remove('resumeFile:main'));
  await expect(panel.getByRole('alert').filter({ hasText: 'no PDF attached' })).toBeVisible();
  await panel.evaluate(async (x) => chrome.storage.local.set({ 'resumeFile:main': x }), f);
  await expect(panel.getByText('no PDF attached')).toHaveCount(0);
});
