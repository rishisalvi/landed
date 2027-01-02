import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { launch, tabIdFor, type chrome as Chrome } from './extension';
import { fakeFile, persona } from './persona';

declare const chrome: typeof Chrome;
const BASE = 'https://boards.greenhouse.io';
const WD = 'https://example.wd5.myworkdayjobs.com/en-US/Careers/job/x/apply';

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
  [`${BASE}/trap/choices`]: 'fixtures/traps/choices.html',
  [`${BASE}/trap/typed`]: 'fixtures/traps/typed.html',
  [`${BASE}/trap/verify-code`]: 'fixtures/traps/verify-code.html',
  ['https://mail.google.com/mail/u/0/']: 'fixtures/mail/gmail-inbox.html',
  [`${BASE}/kitchen-sink`]: 'fixtures/kitchen-sink/index.html',
  [`${BASE}/multi/job`]: 'fixtures/multi-step/job.html',
  [`${BASE}/multi/job-newtab`]: 'fixtures/multi-step/job-newtab.html',
  [`${BASE}/uploads`]: 'fixtures/uploads/index.html',
  [`${BASE}/uploads-async`]: 'fixtures/uploads/async.html',
  [`${BASE}/upload-notice`]: 'fixtures/uploads/notice.html',
  [`${BASE}/hidden-upload`]: 'fixtures/uploads/hidden.html',
  [`${BASE}/btn-upload`]: 'fixtures/uploads/button.html',
  [`${BASE}/menu-upload`]: 'fixtures/uploads/button-menu.html',
  [`${BASE}/wc-upload`]: 'fixtures/uploads/shadow.html',
  [`${BASE}/one-address`]: 'fixtures/multi-step/same-url.html',
  [`${BASE}/attach-upload`]: 'fixtures/uploads/attach-only.html',
  [`${WD}/my-experience`]: 'fixtures/workday/04b-my-experience-empty.html',
  [`${WD}/review`]: 'fixtures/workday/09-review.html',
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

test('after one application reaches review, the next one in the same tab fills too, without reloading Landed', async () => {
  const first = await openAndRun('/multi/step1');
  await expect.poll(async () => (await run(first)).status, { timeout: 45_000 }).toBe('review');
  const firstId = ((await run(first)) as { runId?: string }).runId;
  const second = await openAndRun('/multi/step1'); // the same tab, a new Fill
  expect(second).toBe(first);
  await expect.poll(async () => ((await run(second)) as { runId?: string }).runId, { timeout: 5_000 }).not.toBe(firstId);
  await expect(job).toHaveURL(/\/multi\/review/, { timeout: 45_000 });
  await expect.poll(async () => (await run(second)).status, { timeout: 20_000 }).toBe('review');
  noSubmits();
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

  // I sign in (Workday swaps the page in place); the run carries on without me clicking Resume.
  await job.evaluate(() => {
    document.body.innerHTML = '<h1>My Information</h1><form onsubmit="window.__submitCount++;return false"><label>First name <input id="first" name="first"></label><button type="submit">Submit application</button></form>';
  });
  await expect(job.locator('#first')).toHaveValue('Jordan', { timeout: 15_000 });
  await expect(job.locator('input[type=password]')).toHaveCount(0);
  expect(await job.evaluate(() => (window as unknown as { __submitCount: number }).__submitCount)).toBe(0);
  noSubmits();
});

test('a step waiting on my yes/no answer carries on once I have clicked it; required terms are ticked for me to check', async () => {
  const tabId = await openAndRun('/trap/choices');
  await expect.poll(async () => (await run(tabId)).status, { timeout: 20_000 }).toBe('paused');
  await expect(job.locator('input[name=terms]')).toBeChecked(); // required terms: accepted at my request (2026-12-31)
  await job.waitForTimeout(2000);
  expect(job.url()).toContain('/trap/choices'); // nothing moves until the question is answered
  await job.locator('input[name=fork][value=n]').check();
  await expect(job).toHaveURL(/\/multi\/review/, { timeout: 15_000 });
  await expect.poll(async () => (await run(tabId)).status, { timeout: 15_000 }).toBe('review');
  noSubmits();
});

test('one Fill per application: after I answer a question and click Continue myself, it fills the next steps too', async () => {
  const tabId = await openAndRun('/trap/typed');
  await expect.poll(async () => (await run(tabId)).status, { timeout: 20_000 }).toBe('paused');
  await job.locator('#q').fill('Teal-ish');
  await job.locator('#next').click(); // my click, not the extension's
  await expect(job).toHaveURL(/\/multi\/review/, { timeout: 30_000 }); // step 2 and 3 filled and passed by the run
  await expect.poll(async () => (await run(tabId)).status, { timeout: 15_000 }).toBe('review');
  // …and my answer is remembered for the next application that asks the same question
  const saved = await panel.evaluate(async () => (await chrome.storage.local.get('savedAnswers')).savedAnswers) as { question: string; answer: string; learned?: boolean }[];
  expect(saved).toContainEqual(expect.objectContaining({ question: 'What is your favourite shade of teal?', answer: 'Teal-ish', learned: true }));
  noSubmits();
});

test('Ctrl+Q: off means nothing carries on by itself while I change things; on again carries on', async () => {
  const tabId = await openAndRun('/trap/typed');
  await expect.poll(async () => (await run(tabId)).status, { timeout: 20_000 }).toBe('paused');
  const toggle = () => panel.evaluate((id) => chrome.runtime.sendMessage({ type: 'run/toggle', tabId: id }), tabId);
  await toggle(); // off
  await expect.poll(async () => (await run(tabId)).pause?.reason).toBe('user');
  await job.locator('#q').fill('Teal-ish');
  await job.locator('#next').click();
  await expect(job).toHaveURL(/\/multi\/step2/);
  await job.waitForTimeout(3500);
  expect(job.url()).toContain('/multi/step2'); // off: not carried on
  await toggle(); // on
  await expect(job).toHaveURL(/\/multi\/review/, { timeout: 30_000 });
  await expect.poll(async () => (await run(tabId)).status, { timeout: 15_000 }).toBe('review');
  noSubmits();
});

test('I move to the next step myself while it is still filling: it carries on there, without Resume, and never stops by itself', async () => {
  const tabId = await openAndRun('/multi/step1');
  await job.goto(`${BASE}/multi/step2`); // my own click on Next, mid-fill
  await expect(job).toHaveURL(`${BASE}/multi/review`, { timeout: 45_000 });
  await expect.poll(async () => (await run(tabId)).status, { timeout: 15_000 }).toBe('review');
  noSubmits();
});

test('a verification code: read from my open Gmail tab (this site only, the tab never switched to), typed a digit per box, Verify', async () => {
  const gmail = await context.newPage();
  await gmail.goto('https://mail.google.com/mail/u/0/');
  await job.bringToFront();
  const tabId = await openAndRun('/trap/verify-code');
  await expect(job).toHaveURL(/\/multi\/review/, { timeout: 45_000 }); // 613067 from the site's email, not the bank's 999999
  await expect.poll(async () => (await run(tabId)).status, { timeout: 15_000 }).toBe('review');
  const saved = await panel.evaluate(async () => (await chrome.storage.local.get('savedAnswers')).savedAnswers) as { answer: string }[] | undefined;
  expect((saved ?? []).some((s) => s.answer === '613067')).toBe(false); // a code is never learned
  await gmail.close();
  noSubmits();
});

test('a verification code from Gmail’s unread feed, with no Gmail tab open at all', async () => {
  const at = new Date(Date.now() - 30_000).toISOString();
  await context.serviceWorkers()[0]!.evaluate((feed) => ((globalThis as unknown as { __mockFeed?: string }).__mockFeed = feed),
    `<?xml version="1.0"?><feed version="0.3" xmlns="http://purl.org/atom/ns#"><entry><title>Your sign-in code</title><summary>Your code is 999999</summary><issued>${at}</issued><author><name>Example Bank</name><email>alerts@example-bank.test</email></author></entry><entry><title>Verify your email</title><summary>Your verification code is 613067.</summary><issued>${at}</issued><author><name>Greenhouse</name><email>no-reply@greenhouse.io</email></author></entry></feed>`);
  const tabId = await openAndRun('/trap/verify-code');
  await expect(job).toHaveURL(/\/multi\/review/, { timeout: 30_000 });
  await expect.poll(async () => (await run(tabId)).status, { timeout: 15_000 }).toBe('review');
  await context.serviceWorkers()[0]!.evaluate(() => delete (globalThis as unknown as { __mockFeed?: string }).__mockFeed);
  noSubmits();
});

test('no Gmail tab: the code is left to me', async () => {
  const tabId = await openAndRun('/trap/verify-code');
  await expect.poll(async () => (await run(tabId)).status, { timeout: 20_000 }).toBe('paused');
  expect(job.url()).toContain('/trap/verify-code');
});

test('Workday My Experience: adds a block per job and school on my resume and fills each, then moves on', async () => {
  test.setTimeout(120_000);
  const jobs = [
    { company: 'Northwind Labs', title: 'Software Engineer', start: '2025-06', end: null, current: true, bullets: ['Built mapping tools.'] },
    { company: 'Contoso Research', title: 'Research Intern', start: '2024-06', end: '2024-08', current: false, bullets: ['Trained models.'] },
    { company: 'Fabrikam', title: 'Teaching Assistant', start: '2023-09', end: '2024-05', current: false, bullets: ['Ran sections.'] },
  ];
  const before = await panel.evaluate(async (j) => {
    const { profile } = (await chrome.storage.local.get('profile')) as { profile: { resumes: { resume: { experience: unknown[] } }[] } };
    const old = profile.resumes[0]!.resume.experience;
    profile.resumes[0]!.resume.experience = j;
    await chrome.storage.local.set({ profile });
    return old;
  }, jobs);
  try {
    requests.length = 0;
    await job.goto(`${WD}/my-experience`);
    const tabId = await tabIdFor(panel, `${WD}/my-experience`);
    await panel.goto(`chrome-extension://${extId}/sidepanel.html?tab=${tabId}`);
    await panel.getByRole('button', { name: 'Fill this page' }).click();
    // Slow under a full parallel run (three blocks added one by one): a pause says why instead of timing out.
    await expect.poll(async () => { const r = (await run(tabId)) as { status: string; pause?: { detail?: string } }; return r.status === 'paused' ? `paused: ${r.pause?.detail}` : r.status; }, { timeout: 80_000 }).toBe('review');
    await expect(job).toHaveURL(/\/review$/);
    const filled = (await run(tabId)) as unknown as { rows: { label: string; status: string; value?: string }[] };
    const values = (label: string) => filled.rows.filter((r) => r.label === label && r.status === 'filled').map((r) => r.value);
    expect(values('Job Title')).toEqual(['Software Engineer', 'Research Intern', 'Teaching Assistant']);
    expect(values('Company')).toEqual(['Northwind Labs', 'Contoso Research', 'Fabrikam']);
    expect(values('School or University')).toEqual(['Lakeside University']);
    expect(values('Language')).toEqual(['English']); // one Languages block, from my profile
    expect(values('Reading')).toEqual(['Native or Bilingual']);
    noSubmits();
  } finally {
    await panel.evaluate(async (old) => {
      const { profile } = (await chrome.storage.local.get('profile')) as { profile: { resumes: { resume: { experience: unknown[] } }[] } };
      profile.resumes[0]!.resume.experience = old;
      await chrome.storage.local.set({ profile });
    }, before);
  }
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

test('on a job description page it clicks Apply first, in this tab, then fills every step', async () => {
  const tabId = await openAndRun('/multi/job');
  await expect(panel.getByRole('heading', { name: 'Ready for your review' })).toBeVisible({ timeout: 45_000 });
  expect(job.url()).toBe(`${BASE}/multi/review`);
  expect((await run(tabId)).steps).toHaveLength(4); // 3 steps + review; the job page is not a step
  noSubmits();
});

test('Apply that opens a new tab by script: the application opens in this tab, where the run is, and every step is filled', async () => {
  const pages = context.pages().length;
  const tabId = await openAndRun('/multi/job-newtab');
  await expect(job).toHaveURL(/\/multi\/review/, { timeout: 45_000 });
  await expect.poll(async () => (await run(tabId)).status, { timeout: 15_000 }).toBe('review');
  expect(context.pages()).toHaveLength(pages); // no extra tab
  noSubmits();
});

test('an uploader that clears its box and later says "uploaded" (no file name) counts as uploaded', async () => {
  const tabId = await openAndRun('/uploads-async');
  await expect.poll(async () => (await run(tabId)).status, { timeout: 30_000 }).toMatch(/review|done|paused/);
  const rows = (await panel.evaluate(async (id) => (await chrome.storage.session.get(`run:${id}`))[`run:${id}`], tabId)) as { rows: { field?: string; status: string; reason: string }[] };
  expect(await job.evaluate(() => (window as unknown as { __uploads: Record<string, string> }).__uploads)).toEqual({ resume: 'jordan-rivera.pdf' });
  expect(rows.rows.find((r) => r.field === 'resume_file')).toMatchObject({ status: 'filled' });
});

test('a pop-up that only says my resume was uploaded is answered Yes; one that asks to submit is not', async () => {
  await openAndRun('/upload-notice');
  // Playwright cancels any box that really opens, so the second one answers false.
  await expect.poll(() => job.evaluate(() => (window as unknown as { __answers: unknown[] }).__answers), { timeout: 20_000 }).toEqual([true, false, 'yes']);
  expect(await job.evaluate(() => (window as unknown as { __submitCount: number }).__submitCount)).toBe(0);
  noSubmits();
});

test('a resume box hidden away from its Upload button (careers-site uploaders) still gets the resume', async () => {
  await openAndRun('/hidden-upload');
  await expect.poll(() => job.evaluate(() => (window as unknown as { __uploads: Record<string, string> }).__uploads.resume), { timeout: 20_000 }).toBe('jordan-rivera.pdf');
  noSubmits();
  const stop = panel.getByRole('button', { name: 'Stop' });
  await stop.click({ timeout: 2000 }).catch(() => {}); // done with this application: its watch ends (already greyed out if the run finished)
});

for (const [path, how] of [['/btn-upload', 'an Upload Resume button that opens a picker it makes on the spot'], ['/menu-upload', 'an Upload button with a From-my-device menu']] as const) {
  test(`no file box on the page, only ${how}: the resume goes in, no file window opens`, async () => {
    await openAndRun(path);
    await expect.poll(() => job.evaluate(() => (window as unknown as { __uploads: Record<string, string> }).__uploads.resume), { timeout: 20_000 }).toBe('jordan-rivera.pdf');
    await expect(panel.locator('li', { hasText: /resume/i }).first()).toContainText(/filled|jordan-rivera/i);
    noSubmits();
    const stop = panel.getByRole('button', { name: 'Stop' });
    await stop.click({ timeout: 2000 }).catch(() => {}); // done with this application: its watch ends (already greyed out if the run finished)
  });
}

test('web components with closed shadow roots (like SmartRecruiters): names by their host label, the resume into both its zones', async () => {
  await openAndRun('/wc-upload');
  const page = () => job.evaluate(() => ({ ...(window as unknown as { __uploads: Record<string, string> }).__uploads, ...(window as unknown as { __values: Record<string, string> }).__values }));
  await expect.poll(page, { timeout: 20_000 }).toMatchObject({ resume: 'jordan-rivera.pdf', 'first-name-input': 'Jordan', 'email-input': expect.stringContaining('@') });
  expect((await page()).auto).toBe('jordan-rivera.pdf'); // "apply with resume": the site reads it and adds my jobs and schools
  noSubmits();
  await panel.getByRole('button', { name: 'Stop' }).click({ timeout: 2000 }).catch(() => {});
});

test('one address and heading for every page: after I answer and press Next myself, the next page is filled', async () => {
  const tabId = await openAndRun('/one-address');
  await expect.poll(async () => (await run(tabId)).status, { timeout: 20_000 }).toBe('paused'); // the question only I can answer
  await job.locator('textarea[name=why]').fill('The mission.');
  await job.locator('#next').click(); // me
  await expect.poll(() => job.evaluate(() => (window as unknown as { __page: number }).__page)).toBe(2);
  await expect.poll(() => job.locator('#city').inputValue(), { timeout: 20_000 }).toBe('Seattle');
  await expect(job.locator('#linkedin')).toHaveValue(/linkedin\.com\/in\/jordan-rivera-example/);
  noSubmits();
  await panel.getByRole('button', { name: 'Stop' }).click({ timeout: 2000 }).catch(() => {});
});

test('the only upload on an application, labelled just "Attach": the resume goes in, for me to check', async () => {
  const tabId = await openAndRun('/attach-upload');
  await expect.poll(() => job.evaluate(() => (window as unknown as { __uploads: Record<string, string> }).__uploads.resume), { timeout: 20_000 }).toBe('jordan-rivera.pdf');
  await expect.poll(async () => ((await run(tabId)) as unknown as { rows: { label: string; status: string }[] }).rows.find((r) => r.label === 'Attach')?.status).toBe('review');
  noSubmits();
  await panel.getByRole('button', { name: 'Stop' }).click({ timeout: 2000 }).catch(() => {});
});

test('uploads the resume and the transcript where each is asked for, and skips optional free text', async () => {
  await panel.evaluate(async (f) => chrome.storage.local.set({ 'resumeFile:__transcript': { ...f, name: 'transcript.pdf' } }), fakeFile);
  const tabId = await openAndRun('/uploads');
  await expect.poll(async () => (await run(tabId)).status, { timeout: 30_000 }).toMatch(/review|done|paused/);
  const rows = (await panel.evaluate(async (id) => (await chrome.storage.session.get(`run:${id}`))[`run:${id}`], tabId)) as { rows: { label: string; status: string; reason: string }[] };
  const by = (l: string) => rows.rows.find((r) => r.label === l);
  expect(await job.evaluate(() => (window as unknown as { __uploads: Record<string, string> }).__uploads)).toEqual({ resume: 'jordan-rivera.pdf', transcript: 'transcript.pdf' });
  expect(by('Resume/CV')?.status).toBe('filled');
  expect(by('Unofficial Transcript')?.status).toBe('filled');
  expect(by('Other attachments')).toMatchObject({ status: 'skipped', reason: 'Optional: skipped' }); // nothing uploaded where it wasn't asked for
  expect(rows.rows.filter((r) => r.label === 'Resume/CV' && r.status === 'filled')).toHaveLength(1); // the swapped-in box isn't uploaded to again
  expect(rows.rows.some((r) => r.label === 'Attach')).toBe(false);
  expect(by('Twitter')).toMatchObject({ status: 'skipped', reason: 'Optional: skipped' });
  expect(by('Additional information')).toMatchObject({ status: 'skipped', reason: 'Optional: skipped' });
  expect(await job.evaluate(() => (window as unknown as { __submitCount: number }).__submitCount)).toBe(0);
  await panel.evaluate(() => chrome.storage.local.remove('resumeFile:__transcript'));
});
