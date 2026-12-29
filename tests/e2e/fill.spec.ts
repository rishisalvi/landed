import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { launch, type chrome as Chrome } from './extension';

declare const chrome: typeof Chrome;
// Served at a real ATS host so the content script runs; it is the local fixture, nothing goes online.
const JOB_URL = 'https://boards.greenhouse.io/kitchen-sink';
const EMBED_URL = 'https://careers.example-company.test/jobs';

// Made-up persona. Never real data in tests.
const profile = {
  contact: {
    first_name: 'Jordan', last_name: 'Rivera', preferred_name: 'Jordie', email: 'jordan.rivera@example.com', phone: '+1 555 010 0199',
    address: { city: 'Seattle', state: 'WA', postal_code: '98101', country: 'United States' },
  },
  links: { linkedin: 'https://www.linkedin.com/in/jordan-rivera-example', website: 'https://jordanrivera.example.com' },
  resumes: [{ id: 'main', label: 'Main', file_name: 'jordan-rivera.pdf', resume: { education: [{ school: 'Lakeside University', degree: 'B.S.', majors: ['Computer Science'], end: '2025-05', gpa: '3.8' }] } }],
  education_extras: { graduation_date: '2025-05', coursework: ['Algorithms', 'Data Structures'] },
  eligibility: [{ country: 'US', authorized_to_work: true, needs_sponsorship_now: false, needs_sponsorship_future: false }],
  availability: { earliest_start: '2025-07-01', willing_to_relocate: true },
  rules: { default: 'always' },
};

let context: BrowserContext;
let extId: string;
let job: Page;
let panel: Page;

const win = <T,>(key: string) => job.evaluate((k) => (window as unknown as Record<string, T>)[k], key);
const val = (sel: string) => job.locator(sel).inputValue();

test.beforeAll(async () => {
  ({ context, extId } = await launch({ [JOB_URL]: 'fixtures/kitchen-sink/index.html', [EMBED_URL]: 'fixtures/kitchen-sink/embed.html' }));
  job = await context.newPage();
  await job.goto(JOB_URL);
  panel = await context.newPage();
  await panel.goto(`chrome-extension://${extId}/options.html`);
  await panel.evaluate(async (p) => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set({ profile: p, 'resumeFile:main': { name: 'jordan-rivera.pdf', mime: 'application/pdf', dataB64: btoa('%PDF-1.4 fake') } });
  }, profile);
  const tabId = await panel.evaluate(async (url) => (await chrome.tabs.query({ url: `${url}*` }))[0]!.id!, JOB_URL);
  await panel.goto(`chrome-extension://${extId}/sidepanel.html?tab=${tabId}`);
});

test.afterAll(() => context.close());

test('fills the kitchen sink, reports what it could not do, and never submits', async () => {
  await expect(panel.getByText('Software Engineer, Maps')).toBeVisible();
  await panel.getByRole('button', { name: 'Fill this page' }).click();
  await expect(panel.getByText('Done. Review the page')).toBeVisible({ timeout: 30_000 });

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
});

test('typing a value in the panel fills that field; outlines can be cleared', async () => {
  const needs = panel.locator('details', { hasText: 'Needs you' });
  const row = needs.locator('li', { hasText: 'Anything else' });
  await row.getByRole('textbox').fill('Happy to relocate.');
  await row.getByRole('button', { name: 'Fill' }).click();
  await expect(job.locator('#extra')).toHaveText('Happy to relocate.');

  await panel.locator('li', { hasText: 'Email' }).getByRole('button', { name: 'Email' }).click(); // click-to-scroll
  expect(await job.locator('autoapply-overlay').count()).toBe(1);
  await panel.getByRole('button', { name: 'Clear outlines' }).click();
  await expect(job.locator('autoapply-overlay')).toHaveCount(0);
  expect(await win('__submitCount')).toBe(0);
});

test('fills a form embedded in an iframe on a non-ATS page', async () => {
  await job.goto(EMBED_URL);
  const frame = job.frameLocator('#board');
  await expect(frame.locator('#first')).toBeVisible();
  await panel.reload();
  await expect(panel.getByText('Software Engineer, Maps')).toBeVisible();
  await panel.getByRole('button', { name: 'Fill this page' }).click();
  await expect(panel.getByText('Done. Review the page')).toBeVisible({ timeout: 30_000 });
  await expect(frame.locator('#first')).toHaveValue('Jordan');
  await expect(frame.locator('#school')).toHaveValue('Lakeside University');
  expect(await frame.locator('body').evaluate(() => (window as unknown as { __submitCount: number }).__submitCount)).toBe(0);
});
