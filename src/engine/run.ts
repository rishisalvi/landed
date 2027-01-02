import { isCodeQuestion, learnable, rememberAnswers } from '@/rules/saved';
import { feedAccount, findCode, hintsFor, parseAtom, type Mail } from './otp';
import { looksLikeApplication } from './autostart';
import type { z } from 'zod';
import type { CustomField } from '@/profile/schema';
import { ASKS_MORE, UPLOADED } from '@/engine/notice';
import { DOC_FILES, loadProfile, saveProfile, StoredFile } from '@/profile/store';
import { pickResume } from '@/profile/pick';
import { FIELD_BY_ID, sensitivityOf } from '@/rules/fields';
import { jobCountryOf, match } from '@/rules/match';
import { resolve, resolveForm, ruleKey, websiteLinks, type ResolveCtx } from '@/rules/resolve';
import { loadSavedAnswers } from '@/rules/saved';
import { ClickReply, ErrorsReply, MailReply, StartReply, FillReply, NavReply, PageInfo, ScanReply, type ToContent } from './messages';
import { control, controlKey, framesKey, loadRun, patchRun, saveRun, type Row, type RunState } from './state';
import type { Decision, FieldDescriptor, FieldMatch, PauseReason } from './types';
import { classifyLabels } from '@/ai/classify';
import { aiMayAnswer } from '@/ai/policy';
import { loadAi, loadKey, loadUsage, recordSpend } from '@/ai/settings';

// Worker side of a run (SPEC §4-5): on each step scan every frame, match and resolve, send each frame
// only its values, verify, rescan for revealed fields; then classify navigation and either stop for
// review, pause for me, or click a confirmed Next and wait for the page to change.

type Field = FieldDescriptor & { frameId: number };

const MAX_PASSES = 5;
const MAX_STEPS = 25;
const CHANGE_MS = 15_000;
const MIN_FRAME = 200 * 200; // shortcut: hidden ATS iframes are skipped by size only; opacity tricks would need the parent page's help

// A page that goes away mid-message (my submit, a reload) must not hold the run forever: after 2 minutes it failed.
const send = (tabId: number, frameId: number, msg: ToContent) =>
  Promise.race([browser.tabs.sendMessage(tabId, msg, { frameId }), new Promise<never>((_, no) => setTimeout(() => no(new Error('The page did not answer')), 120_000))]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function frames(tabId: number): Promise<number[]> {
  const k = framesKey(tabId);
  // Embedded boards: only the ATS iframe has our content script, so frame 0 may be absent.
  return [...(((await browser.storage.session.get(k))[k] as number[] | undefined) ?? [])].sort((a, b) => a - b);
}

export async function registerFrame(tabId: number, frameId: number) {
  const k = framesKey(tabId);
  const ids = new Set(((await browser.storage.session.get(k))[k] as number[] | undefined) ?? []);
  ids.add(frameId);
  await browser.storage.session.set({ [k]: [...ids] });
}

async function waitForFrames(tabId: number, ms = 5000): Promise<number[]> {
  // No frame on record: ask every frame in the tab to check in again. Chrome reports in-page
  // navigation (history.pushState) as "loading", which clears the list without reloading the script.
  if (!(await frames(tabId)).length) await browser.tabs.sendMessage(tabId, { type: 'page/announce' }).catch(() => {});
  for (const end = Date.now() + ms; ; await sleep(200)) {
    const ids = await frames(tabId);
    if (ids.length || Date.now() > end) return ids;
  }
}

async function context(state: RunState): Promise<ResolveCtx & { custom: CustomField[] }> {
  const profile = await loadProfile();
  const entry = profile.resumes.find((r) => r.id === state.resumeId);
  if (!entry) throw new Error('Pick a resume first');
  return {
    profile,
    resume: entry.resume,
    saved: (await loadSavedAnswers()).filter((s) => !isCodeQuestion(s.question)), // a code saved before this rule is never typed again
    custom: profile.custom_fields,
    resumeFile: (await fileFor(state))?.name,
    transcriptFile: (await fileFor(state, 'transcript_file'))?.name,
    referencesFile: (await fileFor(state, 'references_file'))?.name,
    ats: state.page?.ats,
    company: state.page?.job.company,
    jobCountry: state.page ? jobCountryOf(state.page.job) : undefined,
    role: state.page?.job.role,
    runRules: state.runRules,
  };
}

function toRow(step: number, f: Field, d: Decision, m: ReturnType<typeof match>): Row {
  const base = {
    key: `${step}|${f.frameId}|${f.id}`,
    step,
    frameId: f.frameId,
    fieldId: f.id,
    type: f.type,
    label: f.label,
    section: f.section,
    required: f.required === 'yes',
    ...(f.maxLength ? { maxLength: f.maxLength } : {}),
    field: m?.field,
    confidence: m?.confidence,
  };
  switch (d.kind) {
    case 'fill': return { ...base, status: d.review ? 'review' : 'filled', reason: d.evidence, value: [d.value].flat().join(', ') };
    case 'ask': return { ...base, status: 'ask', reason: d.reason, suggested: d.suggested };
    case 'skip': return { ...base, status: 'skipped', reason: d.reason, flag: d.flag };
    case 'needs_user': return { ...base, status: 'needs_user', reason: d.reason, pause: d.pause };
  }
}

const markOf = (r: Row): 'filled' | 'review' | 'needs_user' | null =>
  r.status === 'filled' ? 'filled' : r.status === 'review' || r.status === 'ask' ? 'review' : r.status === 'needs_user' || r.status === 'failed' ? 'needs_user' : null;

async function fillFrame(tabId: number, frameId: number, items: { id: string; type: Field['type']; value: string | string[]; file?: StoredFile }[]) {
  if (!items.length) return [];
  return FillReply.parse(await send(tabId, frameId, { type: 'page/fill', items }));
}

async function fileFor(state: RunState, field = 'resume_file') {
  const k = `resumeFile:${DOC_FILES[field] ?? state.resumeId}`;
  const raw = (await browser.storage.local.get(k))[k];
  return raw ? StoredFile.parse(raw) : undefined;
}
const UPLOADS = new Set(['resume_file', ...Object.keys(DOC_FILES)]);

export const OUTLINES = 'showOutlines'; // storage.local; off: no coloured boxes on the page
async function pushMarks(state: RunState, step: number) {
  if ((await browser.storage.local.get(OUTLINES))[OUTLINES] === false) return;
  const rows = state.rows.filter((r) => r.step === step);
  for (const frameId of new Set(rows.map((r) => r.frameId))) {
    const marks = rows.filter((r) => r.frameId === frameId && markOf(r)).map((r) => ({ id: r.fieldId, kind: markOf(r)! }));
    await send(state.tabId, frameId, { type: 'page/marks', marks }).catch(() => {});
  }
}

const sameField = (a: Row, b: Row) => a.label === b.label && a.section === b.section && a.type === b.type;

// Fills one step. Returns false if Stop or Pause was pressed.
async function fillStep(tabId: number, step: number): Promise<boolean> {
  const state = (await loadRun(tabId))!;
  const ctx = await context(state);
  const files: Record<string, StoredFile | undefined> = { resume_file: await fileFor(state), transcript_file: await fileFor(state, 'transcript_file'), references_file: await fileFor(state, 'references_file') };
  const links = new Set(state.links);
  const handled = new Set<string>();
  // Uploaders swap in a fresh input after taking a file; the same box must not get it twice.
  const uploaded = new Set(state.rows.filter((r) => r.step === step && r.type === 'file' && r.status === 'filled').map((r) => r.label));
  const earlier = state.rows.filter((r) => r.step === step); // re-processing this step after Resume
  await patchRun(tabId, (s) => (s.rows = s.rows.filter((r) => r.step !== step)));
  // First visit to this step: add a block for each job and school on my resume, where the page has Add buttons.
  // Not after Resume, so a block I deleted on purpose stays deleted.
  if (!earlier.length) {
    const want = { experience: Math.min(ctx.resume.experience.length, 10), education: Math.min(ctx.resume.education.length, 10), languages: Math.min(ctx.profile.languages.length, 10), websites: websiteLinks(ctx.profile).length };
    for (const frameId of await frames(tabId)) await send(tabId, frameId, { type: 'page/expand', want }).catch(() => null);
  }

  for (let pass = 0; pass < MAX_PASSES; pass++) {
    if (await control(tabId)) return false;
    const fields: Field[] = [];
    const blockers = new Set<string>();
    const ids = await frames(tabId);
    const replies = await Promise.all(ids.map((id) => send(tabId, id, { type: 'page/scan' }).catch(() => null))); // every frame at once
    for (const [i, reply] of replies.entries()) {
      const frameId = ids[i]!;
      if (!reply) continue;
      const scanned = ScanReply.parse(reply);
      const vp = scanned.viewport;
      if (frameId !== 0 && vp && vp.w * vp.h < MIN_FRAME) continue; // a hidden frame is not part of what I see
      scanned.blockers.forEach((b) => blockers.add(b));
      fields.push(...scanned.fields.map((f) => ({ ...f, frameId })));
    }
    // Sign-in and account creation are mine entirely: don't fill part of them (hard rule 5).
    if (blockers.has('sign_in') || blockers.has('account')) {
      await patchRun(tabId, (s) => (s.blockers = [...blockers]));
      return true;
    }
    const fresh = fields.filter((f) => !handled.has(`${f.frameId}|${f.id}`));
    if (!fresh.length) {
      await patchRun(tabId, (s) => (s.blockers = [...blockers]));
      break;
    }
    const matches = fresh.map((f) => match(f, { adapter: f.hint, custom: ctx.custom, saved: ctx.saved }));
    // A one-time code: from my open Gmail tab, read in place (never switched to), only for this site.
    if (!ctx.otp && matches.some((m) => m?.field === 'otp_code')) ctx.otp = (await codeFromMail(tabId, state)) ?? undefined;
    await classifyUnmatched(fresh, matches);
    const decisions = resolveForm(fresh.map((f, i) => ({ field: f, match: matches[i]! })), ctx, links);
    const rows = fresh.map((f, i) => {
      handled.add(`${f.frameId}|${f.id}`);
      let d = decisions[i]!;
      // Only the resume field takes a file; nothing else can be typed into an upload.
      if (f.type === 'file' && d.kind === 'fill' && !UPLOADS.has(matches[i]?.field ?? '')) d = decisions[i] = { kind: 'needs_user', reason: 'File upload' };
      if (f.type === 'file' && d.kind === 'fill' && uploaded.has(f.label)) d = decisions[i] = { kind: 'skip', reason: 'Already uploaded' };
      const row = toRow(step, f, d, matches[i]!);
      // After Resume, a field I filled before now "already has a value": keep what it was.
      const before = row.reason === 'Already has a value' && earlier.find((e) => sameField(e, row) && (e.status === 'filled' || e.status === 'review'));
      return before ? { ...row, status: before.status, reason: before.reason, value: before.value } : row;
    });
    await patchRun(tabId, (s) => ((s.rows = [...s.rows, ...rows]), (s.links = [...links]), (s.blockers = [...blockers])));

    for (const frameId of new Set(fresh.map((f) => f.frameId))) {
      if (await control(tabId)) return false;
      const items = fresh
        .map((f, i) => ({ f, d: decisions[i]!, m: matches[i] }))
        .filter(({ f, d }) => f.frameId === frameId && d.kind === 'fill')
        .map(({ f, d, m }) => {
          const file = f.type === 'file' ? files[m?.field && m.field in DOC_FILES ? m.field : 'resume_file'] : undefined;
          const fd = d as Extract<Decision, { kind: 'fill' }>;
          const heard = m?.field === 'how_did_you_hear' && !f.options?.length ? { heard: state.page?.job.company ?? '' } : {};
          return { id: f.id, type: f.type, value: fd.value, ...(fd.alternatives ? { alternatives: fd.alternatives } : {}), ...heard, ...(file ? { file } : {}) };
        });
      // An upload button with no file box: hand my file to the picker it opens (one use, a few seconds).
      const viaButton = items.find((it) => it.type === 'file' && it.file && fresh.find((f) => f.id === it.id && f.frameId === frameId)?.viaButton);
      if (viaButton?.file) await catchPicker(tabId, frameId, viaButton.file);
      if (items.some((it) => it.file)) await okUploadNotice(tabId, frameId);
      const outcomes = await fillFrame(tabId, frameId, items);
      await patchRun(tabId, (s) => {
        for (const o of outcomes) {
          const row = s.rows.find((r) => r.step === step && r.frameId === frameId && r.fieldId === o.id);
          if (row && o.status !== 'filled') Object.assign(row, { status: o.status, reason: o.reason ?? o.status, value: undefined });
          if (row?.type === 'file' && o.status === 'filled') {
            uploaded.add(row.label);
            const sent = items.find((it) => it.id === o.id)?.file;
            if (sent) row.value = sent.name; // the file exactly as I saved it, name unchanged
          }
        }
      });
    }
    await pushMarks((await loadRun(tabId))!, step);
  }
  return true;
}

// Opt-in setting only (hard rule 3): Claude suggests fields for labels nothing matched. Labels and
// options are sent, never values; suggestions come back below 0.9, so they are always highlighted.
async function classifyUnmatched(fields: Field[], matches: (FieldMatch | null)[]) {
  const settings = await loadAi();
  if (!settings.classifyLabels) return;
  const key = await loadKey();
  const todo = fields.map((f, i) => ({ f, i })).filter(({ f, i }) => !matches[i] && f.type !== 'file' && aiMayAnswer(f.label));
  if (!key || !todo.length) return;
  const r = await classifyLabels(todo.map(({ f }) => ({ label: f.label, options: f.options })), {
    key, model: settings.classifyModel, capUsd: settings.monthlyCapUsd, spent: async () => (await loadUsage()).usd, record: recordSpend,
  });
  if (r.ok) todo.forEach(({ i }, k) => (matches[i] = r.matches[k] ?? null));
}

const PAUSE_TEXT: Record<PauseReason, string> = {
  missing_required: 'A required question needs your answer.',
  ask_rule: 'A rule says to ask you about a field.',
  validation: 'The page did not accept this step. Fix the errors shown, then Resume.',
  sign_in: 'Sign in on the page. I carry on by myself once you are in (or click Resume).',
  account: 'Create the account or set the password yourself. I carry on by myself once you are past it (or click Resume).',
  captcha: 'Complete the CAPTCHA yourself, then Resume.',
  signature: 'Sign this step yourself, then Resume.',
  attestation: 'Read and accept the attestation yourself, then Resume.',
  sensitive_id: 'Enter the ID number yourself, then Resume.',
  unknown_nav: 'I could not tell whether the button advances or submits. Click it yourself if it is safe, then Resume.',
  stalled: 'The page did not change after Next.',
  user: 'Off. Change anything you like; press Resume or Ctrl+Q to carry on.',
  interrupted: 'The run was interrupted (the browser restarted the extension). Resume to continue.',
  too_many_steps: 'Stopped after 25 steps to avoid a loop.',
  check_step: 'Check this step, then click Next on the page yourself. I carry on filling at the next step.',
};

async function pause(tabId: number, reason: PauseReason, detail?: string) {
  await patchRun(tabId, (s) => ((s.status = 'paused'), (s.pause = { reason, detail: detail ?? PAUSE_TEXT[reason] })));
  if (reason !== 'user' && reason !== 'too_many_steps') void followSteps(tabId);
}

// One run per application: when I move on to the next step myself (after answering what was left to me),
// filling carries on there without another click on Fill. A new step means a new address, heading or step
// number; a question that appears when I answer another is the same step.
const place = (fingerprint: string) => fingerprint.split('#').slice(0, 3).join('#');
// The same step: same place, and mostly the same questions. Many applications keep one address and heading for
// every page (Workday, SmartRecruiters), so only the questions show I moved on; a question that appears when I
// answer another leaves most of them in common.
export function sameStep(a: string, b: string): boolean {
  if (place(a) !== place(b)) return false;
  const qs = (f: string) => new Set((f.split('#')[3] ?? '').split('~').filter(Boolean));
  const [x, y] = [qs(a), qs(b)];
  if (!x.size || !y.size) return x.size === y.size;
  let common = 0;
  for (const q of x) if (y.has(q)) common++;
  return common / Math.max(x.size, y.size) >= 0.5;
}
const following = new Set<number>();
export async function followSteps(tabId: number) {
  if (following.has(tabId)) return;
  following.add(tabId);
  try {
    for (const end = Date.now() + 3 * 3600_000; Date.now() < end; await sleep(WATCH_POLL)) {
      const s = await loadRun(tabId);
      // Not Stop or Ctrl+Q off: those are mine. Everything else carries on when I move to a new step.
      const waiting = s?.status === 'done' || s?.status === 'review' || s?.status === 'error' || (s?.status === 'paused' && s.pause?.reason !== 'user' && s.pause?.reason !== 'too_many_steps');
      if (!s || !waiting || (await control(tabId)) === 'stop') return;
      const [top] = await frames(tabId);
      if (top === undefined) continue; // loading
      const now = await nav(tabId, top).catch(() => null);
      if (!now) continue;
      if (s.steps.some((x) => sameStep(x.fingerprint, now.fingerprint))) continue;
      const scan = await send(tabId, top, { type: 'page/scan' }).then((r) => ScanReply.parse(r)).catch(() => null);
      if (!scan) continue;
      // Another site in this tab carries on only if it is clearly an application (an ATS handoff, a sign-in domain).
      const host = (() => { try { return new URL(scan.url).host; } catch { return ''; } })();
      if (host !== s.startHost && !looksLikeApplication(scan.fields, scan.ats)) continue;
      if (s.status === 'review' && !scan.fields.length) continue; // the confirmation page after I submit
      // After the final screen or an error, only a later step of the same application (same address) carries on;
      // another job opened in this tab is a new application.
      const page = (u: string) => u.split(/[?#]/)[0];
      if ((s.status === 'review' || s.status === 'error') && page(scan.url) !== page(s.steps.at(-1)?.fingerprint.split('#')[0] ?? s.startUrl ?? '')) continue;
      await learnMine(tabId);
      await browser.storage.session.remove(controlKey(tabId));
      await patchRun(tabId, (x) => ((x.status = 'running'), (x.pause = undefined), (x.lastClick = undefined)));
      return void drive(tabId);
    }
  } finally {
    following.delete(tabId);
  }
}

function blocking(state: RunState, step: number): { reason: PauseReason; detail?: string } | null {
  // A CAPTCHA blocks Next; on the final screen it is just part of my review.
  if (state.blockers.includes('captcha')) return { reason: 'captcha' };
  const rows = state.rows.filter((r) => r.step === step);
  const p = rows.find((r) => r.pause && r.pause !== 'missing_required');
  if (p) return { reason: p.pause!, detail: `${p.label}: ${PAUSE_TEXT[p.pause!]}` };
  const req = rows.find((r) => r.required && (r.status === 'needs_user' || r.status === 'failed'));
  if (req) return { reason: 'missing_required', detail: `“${req.label}” is required: ${req.reason}` };
  const ask = rows.find((r) => r.status === 'ask');
  if (ask) return { reason: 'ask_rule', detail: `“${ask.label}”: ${ask.reason}` };
  return null;
}

async function nav(tabId: number, frameId: number) {
  return NavReply.parse(await send(tabId, frameId, { type: 'page/nav' }));
}

// After Next: true once the step's fingerprint changes (SPA re-render or a full page load).
async function waitForChange(tabId: number, before: string): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < CHANGE_MS) {
    if (await control(tabId)) return true; // let the loop notice Stop/Pause
    await sleep(150);
    const [top] = await frames(tabId);
    if (top === undefined) continue; // navigating
    const now = await nav(tabId, top).catch(() => null);
    if (now && now.fingerprint !== before) return true;
    // Validation errors and no change for 2 s: no point waiting the full 15.
    if (now && Date.now() - start > 2000) {
      const errs = ErrorsReply.parse(await send(tabId, top, { type: 'page/errors' }).catch(() => []));
      if (errs.length) return false;
    }
  }
  return false;
}

// Apply buttons that open the application with window.open: Chrome blocks that popup (the click isn't mine),
// and the run lives in this tab anyway. For a few seconds, window.open loads the address here instead.
// In the page itself (not our isolated script): the next file picker it opens, by input.click(), showPicker() or
// showOpenFilePicker(), gets my file instead of a window. Restored after one use or 8 s.
async function catchPicker(tabId: number, frameId: number, file: { name: string; mime: string; dataB64: string }) {
  await browser.scripting.executeScript({
    target: { tabId, frameIds: [frameId] },
    world: 'MAIN',
    args: [file.dataB64, file.name, file.mime],
    func: (b64: string, name: string, mime: string) => {
      const make = () => new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name, { type: mime });
      const proto = HTMLInputElement.prototype;
      const click = proto.click;
      const showPicker = proto.showPicker;
      const w = window as unknown as { showOpenFilePicker?: unknown };
      const openPicker = w.showOpenFilePicker;
      let used = false;
      const restore = () => { proto.click = click; if (showPicker) proto.showPicker = showPicker; if (openPicker) w.showOpenFilePicker = openPicker; };
      const give = (input: HTMLInputElement) => {
        used = true;
        restore();
        const dt = new DataTransfer();
        dt.items.add(make());
        input.files = dt.files;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      };
      proto.click = function (this: HTMLInputElement) { if (this.type === 'file' && !used) return give(this); return click.call(this); };
      if (showPicker) proto.showPicker = function (this: HTMLInputElement) { if (this.type === 'file' && !used) return give(this); return showPicker.call(this); };
      if (openPicker) w.showOpenFilePicker = async () => { used = true; restore(); return [{ kind: 'file', name, getFile: async () => make() }]; };
      setTimeout(restore, 8000);
    },
  }).catch(() => {});
}

// Some sites report an upload in the browser's own box ("site says: Resume uploaded"), which only the page's script
// can answer: for a minute after an upload, that one is answered OK. Every other message still shows.
async function okUploadNotice(tabId: number, frameId: number) {
  await browser.scripting.executeScript({
    target: { tabId, frameIds: [frameId] },
    world: 'MAIN',
    args: [UPLOADED.source, UPLOADED.flags, ASKS_MORE.source, ASKS_MORE.flags],
    func: (yes: string, yf: string, no: string, nf: string) => {
      const notice = (m: unknown) => String(m).length <= 300 && new RegExp(yes, yf).test(String(m)) && !new RegExp(no, nf).test(String(m));
      const { confirm, alert } = window;
      const c = (window.confirm = (m) => notice(m) || confirm.call(window, m));
      const a = (window.alert = (m) => { if (!notice(m)) alert.call(window, m); });
      setTimeout(() => { if (window.confirm === c) window.confirm = confirm; if (window.alert === a) window.alert = alert; }, 60_000);
    },
  }).catch(() => {});
}

async function sameTabOpens(tabId: number, frameIds: number[]) {
  // Only frames that have our script (a frame that never finishes loading would hold this up), and never long.
  const done = browser.scripting
    .executeScript({
      target: { tabId, frameIds },
      world: 'MAIN',
      func: () => {
        const open = window.open;
        window.open = (url?: string | URL) => (url && location.assign(String(url)), window);
        setTimeout(() => (window.open = open), 4000);
      },
    })
    .catch(() => {});
  await Promise.race([done, sleep(1000)]);
}

// What I answered myself on the page while the run waited on me, for the questions it left to me: learned so
// the same question is filled next time (learnable() keeps out sensitive, per-job and long answers).
export async function noteAnswer(tabId: number, label: string, type: string, value: string) {
  const s = await loadRun(tabId);
  if (!s || (s.status !== 'paused' && s.status !== 'done')) return;
  await patchRun(tabId, (x) => (x.mine = [...(x.mine ?? []).filter((m) => m.label !== label), { label, type, value }].slice(-50)));
}
async function learnMine(tabId: number) {
  const s = await loadRun(tabId);
  if (!s?.mine?.length) return;
  const step = s.steps.length;
  const waiting = s.rows.filter((r) => r.step === step && (r.status === 'needs_user' || r.status === 'failed' || r.status === 'ask' || (r.status === 'skipped' && r.reason === 'No saved value')));
  const learned = waiting.flatMap((r) => {
    const m = s.mine!.find((x) => x.label === r.label && x.type === r.type);
    return m && learnable(r, m.value) ? [{ question: r.label, answer: m.value }] : [];
  });
  await patchRun(tabId, (x) => (x.mine = []));
  await rememberAnswers(learned).catch(() => {});
}

// Gmail's unread feed for my first three signed-in accounts: no tab needed, nothing shown. null: not signed in.
async function gmailXml(): Promise<string[]> {
  const xmls = await Promise.all([0, 1, 2].map((n) =>
    fetch(`https://mail.google.com/mail/u/${n}/feed/atom`, { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(8000) })
      .then((r) => (r.ok ? r.text() : '')).catch(() => '')));
  return xmls.filter((x) => /<feed\b/.test(x));
}
async function gmailFeeds(): Promise<Mail[][] | null> {
  const feeds = (await gmailXml()).map(parseAtom);
  return feeds.length ? feeds : null;
}

// For the panel's Connections list: how a code could be read right now, and which accounts. No mail is read out.
export async function gmailStatus(): Promise<{ gmail: 'feed' | 'tab' | 'none'; accounts: string[] }> {
  const xml = await gmailXml();
  if (xml.length) return { gmail: 'feed', accounts: [...new Set(xml.map(feedAccount).filter((a): a is string => !!a))] };
  return { gmail: (await browser.tabs.query({ url: 'https://mail.google.com/*' }).catch(() => [])).length ? 'tab' : 'none', accounts: [] };
}

// One look in my Gmail for this site's code: the unread feeds, then any open Gmail tab's inbox list.
async function mailCode(hints: string[]): Promise<{ code: string | null; reachable: boolean }> {
  const feeds = await gmailFeeds();
  for (const mails of feeds ?? []) {
    const code = findCode(mails, hints);
    if (code) return { code, reachable: true };
  }
  const tabs = await browser.tabs.query({ url: 'https://mail.google.com/*' }).catch(() => []);
  for (const t of tabs) {
    const mails = await browser.tabs.sendMessage(t.id!, { type: 'mail/read' }, { frameId: 0 }).then((r) => MailReply.parse(r)).catch(() => []);
    const code = findCode(mails, hints);
    if (code) return { code, reachable: true };
  }
  return { code: null, reachable: !!feeds || tabs.length > 0 };
}

// The code hotkey: the newest code for the site in this tab (waiting up to a minute for the email), typed into the
// code box I'm in or the page's code box. Same rules as during a run: an email naming this site, from the last
// 10 minutes, never saved. Progress shows on the page's card and the toolbar badge.
export async function fetchCode(tabId: number) {
  const say = (state: 'running' | 'paused' | 'review', text: string) =>
    frames(tabId).then((ids) => ids[0] !== undefined && send(tabId, ids[0], { type: 'page/status', status: { state, text } })).catch(() => {});
  const badge = (text: string) => browser.action.setBadgeText({ tabId, text }).catch(() => {});
  const ids = await waitForFrames(tabId, 2000);
  if (!ids.length) return;
  const info = await send(tabId, ids[0]!, { type: 'page/info' }).then((r) => PageInfo.parse(r)).catch(() => null);
  if (!info) return;
  const s = await loadRun(tabId);
  const host = (() => { try { return new URL(info.url).host; } catch { return ''; } })();
  const hints = hintsFor({ host, company: info.job.company ?? s?.page?.job.company, ats: info.ats });
  await badge('…');
  await say('running', 'Looking in your Gmail for this site’s code…');
  for (const end = Date.now() + 60_000; Date.now() < end; await sleep(2500)) {
    const { code, reachable } = await mailCode(hints);
    if (!reachable) {
      await badge('');
      return say('paused', 'Not signed in to Gmail in Chrome (and no Gmail tab open): type the code yourself.');
    }
    if (!code) continue;
    for (const id of await frames(tabId)) {
      const r = await send(tabId, id, { type: 'page/code', code }).catch(() => null);
      if ((r as { filled?: boolean } | null)?.filled) {
        await badge('✓');
        setTimeout(() => void badge(''), 4000);
        return say('review', 'Code entered from your Gmail. Check it, then continue yourself.');
      }
    }
    await badge('');
    return say('paused', 'Found the code, but no code box on this page. Click into the box and press the key again.');
  }
  await badge('');
  return say('paused', 'No code from this site in your Gmail in the last 10 minutes. Press the key again once it arrives.');
}

// Up to 90 s for the email to arrive. No Gmail tab, Stop, or Pause: no code (the field is then left to me).
async function codeFromMail(tabId: number, state: RunState): Promise<string | null> {
  const hints = hintsFor({ host: state.startHost, company: state.page?.job.company, ats: state.page?.ats });
  for (const end = Date.now() + 90_000; Date.now() < end; await sleep(2500)) {
    if (await control(tabId)) return null;
    const { code, reachable } = await mailCode(hints);
    if (code) return code;
    if (!reachable) return null; // not signed in to Gmail and no Gmail tab: nothing to wait for
  }
  return null;
}

// One loop per run, not per tab: a loop stuck from an earlier application in this tab never blocks the next one.
const driving = new Set<string>();
async function drive(tabId: number) {
  const runId = (await loadRun(tabId))?.runId ?? '';
  const key = `${tabId}|${runId}`;
  if (driving.has(key)) return; // a watcher and Resume at once: one loop
  driving.add(key);
  try {
    // The page went away under us (I clicked Next myself, or it reloaded): pick up on the page that loads.
    let again = await driveLoop(tabId, runId);
    for (let tries = 0; again === 'retry' && tries < 3; tries++) {
      await waitForFrames(tabId, 8000);
      again = await driveLoop(tabId, runId);
    }
    if (again === 'retry' && (await loadRun(tabId))?.runId === runId) await pause(tabId, 'interrupted', 'The page changed while I was filling it. I carry on at the next step, or press Resume.');
  } finally {
    driving.delete(key);
  }
}

async function driveLoop(tabId: number, runId = ''): Promise<void | 'retry'> {
  let saves = 0; // "Save education entry" rounds: each opens or closes a form, so a few at most
  let starts = 0; // Apply, then Workday's Apply Manually; more means something is looping
  try {
    for (;;) {
      let s = await loadRun(tabId);
      if ((s?.runId ?? '') !== runId) return; // a new Fill replaced this run
      if (!s || s.status !== 'running') return;
      const ctl = await control(tabId);
      if (ctl === 'pause') return pause(tabId, 'user');
      if (ctl === 'stop') return;

      const ids = await waitForFrames(tabId);
      if (!ids.length) throw new Error('No application form found in this tab. Reload the page and try again.');
      const top = ids[0]!;
      const info = PageInfo.parse(await send(tabId, top, { type: 'page/info' }));
      if (new URL(info.url).host !== s.startHost) {
        // "Apply" on a company page often opens the ATS on its own site: fine before any step is filled.
        if (!(starts && !s.steps.length)) throw new Error('This tab moved to a different site. Start a new run.');
        s = (await patchRun(tabId, (x) => ((x.startHost = new URL(info.url).host), (x.page = info))))!;
      }
      const here = await nav(tabId, top);
      // A job description page: open the application first (never once a step has been filled).
      if (!s.steps.length && starts < 2) {
        // The page first, then any frame (a careers widget embedded in the company site).
        let st = { clicked: false, evidence: '' };
        await sameTabOpens(tabId, ids);
        for (const id of ids) {
          st = StartReply.parse(await send(tabId, id, { type: 'page/start' }).catch(() => ({ clicked: false, evidence: '' })));
          if (st.clicked) break;
        }
        if (st.clicked) {
          starts++;
          await waitForChange(tabId, here.fingerprint);
          continue;
        }
      }
      const last = s.steps.at(-1);
      const step = last?.fingerprint === here.fingerprint ? s.steps.length : s.steps.length + 1;
      if (step > MAX_STEPS) return pause(tabId, 'too_many_steps');
      if (step > s.steps.length) s = (await patchRun(tabId, (x) => ((x.page = info), x.steps.push({ title: here.title, fingerprint: here.fingerprint }))))!;

      if (!(await fillStep(tabId, step))) {
        if ((await control(tabId)) === 'pause') await pause(tabId, 'user');
        return;
      }
      // Entry forms I just filled are saved, then the same step is filled again (the saved entry may show more).
      if (saves < 5) {
        const saved = (await Promise.all(ids.map((id) => send(tabId, id, { type: 'page/saveEntries' }).catch(() => null)))).flatMap((r) => (r as { saved?: string[] } | null)?.saved ?? []);
        if (saved.length) {
          saves++;
          await sleep(1000);
          const now = await nav(tabId, top);
          await patchRun(tabId, (x) => (x.steps[step - 1] = { title: now.title, fingerprint: now.fingerprint })); // still this step
          continue;
        }
      }
      s = (await loadRun(tabId))!;
      const after = await nav(tabId, top);
      await patchRun(tabId, (x) => (x.steps[step - 1] = { title: after.title, fingerprint: after.fingerprint }));

      const gate = s.blockers.find((b) => b === 'sign_in' || b === 'account');
      if (gate) {
        await pause(tabId, gate as PauseReason);
        return void watchGate(tabId, gate as PauseReason);
      }
      if (after.step.isReview || after.action === 'final') {
        await patchRun(tabId, (x) => (x.status = 'review'));
        return;
      }
      if (after.action === 'none') {
        await patchRun(tabId, (x) => (x.status = 'done'));
        return void followSteps(tabId);
      }
      const block = blocking(s, step);
      if (block) {
        await pause(tabId, block.reason, block.detail);
        return void watchChoices(tabId, step, block.reason);
      }
      if (after.action === 'unknown' || !after.id) return pause(tabId, 'unknown_nav', `${PAUSE_TEXT.unknown_nav} (${after.evidence})`);
      // Something here is mine to type or check, or I review every step (Settings → Rules): stop before Next.
      const mine = s.rows.filter((r) => r.step === step && (r.status === 'needs_user' || r.status === 'failed' || r.status === 'review' || r.flag));
      if (s.reviewed !== step && !(await loadProfile()).rules.auto_next) return pause(tabId, 'check_step');
      if (s.reviewed !== step && mine.length) return pause(tabId, 'check_step', `${mine.length} field${mine.length > 1 ? 's' : ''} to fill or check (${mine.slice(0, 3).map((r) => `“${r.label}”`).join(', ')}${mine.length > 3 ? ', …' : ''}). ${PAUSE_TEXT.check_step}`);
      if (s.lastClick === after.fingerprint) return pause(tabId, 'validation'); // never click Next twice on an unchanged step

      if (await control(tabId)) continue; // checked before every click
      await patchRun(tabId, (x) => (x.lastClick = after.fingerprint));
      const clicked = ClickReply.parse(await send(tabId, top, { type: 'page/next', id: after.id }));
      if (clicked.kind !== 'next') return pause(tabId, 'unknown_nav', `The button changed before I clicked it (${clicked.evidence}).`);
      if (!(await waitForChange(tabId, after.fingerprint))) {
        const errs = ErrorsReply.parse(await send(tabId, top, { type: 'page/errors' }).catch(() => []));
        return pause(tabId, errs.length ? 'validation' : 'stalled', errs.length ? `${PAUSE_TEXT.validation} ${errs.slice(0, 3).join(' · ')}` : undefined);
      }
    }
  } catch (e) {
    const msg = (e as Error).message ?? '';
    if (/receiving end|message channel|port closed|frame|no tab|could not establish|context invalidated/i.test(msg)) return 'retry';
    // Anything else: pause (never end the run), so moving on to the next step still carries on.
    await pause(tabId, 'interrupted', `Something went wrong on this step (${msg.slice(0, 120)}). Fix it or move on: I carry on at the next step, or press Resume.`);
  }
}

// While paused for something I do on the page myself, watch it and carry on as if I had clicked Resume once
// it's done. Any other pause, Stop or a new run ends the watch.
const WATCH_POLL = 800; // how soon it carries on after I answer what it left me
const WATCH_MAX = 15 * 60_000;
async function watchPage(tabId: number, reason: PauseReason, done: (scans: z.infer<typeof ScanReply>[]) => boolean) {
  for (const end = Date.now() + WATCH_MAX; Date.now() < end; ) {
    await sleep(WATCH_POLL);
    const s = await loadRun(tabId);
    if (s?.status !== 'paused' || s.pause?.reason !== reason) return;
    const ids = await waitForFrames(tabId, 1000);
    const scans = (await Promise.all(ids.map((id) => send(tabId, id, { type: 'page/scan' }).then((r) => ScanReply.parse(r)).catch(() => null)))).filter((r) => !!r);
    if (scans.length && done(scans)) return resumeRun(tabId);
  }
}

// Sign-in or account creation (hard rule 5): done once the page no longer asks for a password.
const watchGate = (tabId: number, reason: PauseReason) =>
  watchPage(tabId, reason, (scans) => !scans.some((r) => r.blockers.includes('sign_in') || r.blockers.includes('account')));

// Questions left to me that are picked, not typed (yes/no, a terms box, a dropdown): done once every one has
// an answer. A typed answer still needs Resume, so a half-written one is never carried past.
const PICKED = new Set(['radio', 'checkbox', 'select', 'combobox', 'typeahead', 'multiselect']);
const WATCHABLE = new Set<PauseReason>(['missing_required', 'ask_rule', 'attestation']);
async function watchChoices(tabId: number, step: number, reason: PauseReason) {
  const s = await loadRun(tabId);
  const waiting = (s?.rows ?? []).filter((r) => r.step === step && ((r.pause && r.pause !== 'missing_required') || (r.required && (r.status === 'needs_user' || r.status === 'failed'))));
  if (!WATCHABLE.has(reason) || !waiting.length || !waiting.every((r) => PICKED.has(r.type))) return;
  await watchPage(tabId, reason, (scans) => {
    const fields = scans.flatMap((r) => r.fields);
    return waiting.every((w) => fields.some((f) => f.label === w.label && f.type === w.type && [f.currentValue ?? []].flat().some(Boolean)));
  });
}

// resumeId '' (the on-page card): the resume that best fits this job, as the side panel would pick.
export async function startRun(tabId: number, resumeId: string) {
  let ids = await waitForFrames(tabId, 2000);
  if (!ids.length) {
    // A tab opened before the extension was (re)loaded has no script yet: add it where we have access.
    await browser.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['/content-scripts/content.js'] }).catch(() => {});
    ids = await waitForFrames(tabId, 3000);
  }
  const info = ids.length ? await send(tabId, ids[0]!, { type: 'page/info' }).then((r) => PageInfo.parse(r)).catch(() => null) : null;
  if (!resumeId) resumeId = pickResume((await loadProfile()).resumes, info);
  await browser.storage.session.remove(controlKey(tabId));
  await saveRun({
    tabId, runId: crypto.randomUUID(), status: 'running', resumeId, startHost: info ? new URL(info.url).host : '', startUrl: info?.url, page: info ?? undefined,
    steps: [], rows: [], links: [], runRules: {}, blockers: [],
  });
  if (!info) return void (await patchRun(tabId, (x) => ((x.status = 'error'), (x.error = 'No application form found in this tab. Reload the page and try again.'))));
  void drive(tabId);
}

// Ctrl+Q. Off: stop filling at once and stay off (no carrying on by itself) while I change things by hand.
// On: carry on where it was; with nothing to carry on, start filling this page with my first resume.
export async function toggleRun(tabId: number) {
  const s = await loadRun(tabId);
  if (s?.status === 'running' || s?.status === 'done' || (s?.status === 'paused' && s.pause?.reason !== 'user')) {
    await pauseRun(tabId);
    await patchRun(tabId, (x) => ((x.status = 'paused'), (x.pause = { reason: 'user', detail: PAUSE_TEXT.user })));
    await browser.action.setBadgeText({ tabId, text: 'OFF' }).catch(() => {});
    return;
  }
  await browser.action.setBadgeText({ tabId, text: '' }).catch(() => {});
  if (s?.status === 'paused') return resumeRun(tabId);
  if (s?.status === 'review') return; // already at the end: nothing to turn on
  const resume = (await loadProfile()).resumes[0];
  if (resume) await startRun(tabId, resume.id);
}

// Outlines turned back on: draw them for the step on screen.
export async function showMarks(tabId: number) {
  const s = await loadRun(tabId);
  const step = s?.rows.at(-1)?.step;
  if (s && step !== undefined) await pushMarks(s, step);
}

export async function stopRun(tabId: number) {
  await browser.storage.session.set({ [controlKey(tabId)]: 'stop' });
  await patchRun(tabId, (s) => (s.status = 'stopped'));
  for (const frameId of await frames(tabId)) await send(tabId, frameId, { type: 'page/stop' }).catch(() => {});
}

export async function pauseRun(tabId: number) {
  await browser.storage.session.set({ [controlKey(tabId)]: 'pause' });
  for (const frameId of await frames(tabId)) await send(tabId, frameId, { type: 'page/stop' }).catch(() => {});
}

export async function resumeRun(tabId: number) {
  const s = await loadRun(tabId);
  if (!s || s.status !== 'paused') return;
  await learnMine(tabId);
  await browser.action.setBadgeText({ tabId, text: '' }).catch(() => {});
  await browser.storage.session.remove(controlKey(tabId));
  // Any Resume on a step (mine, or my answers picked on the page) means I have been through it: Next goes ahead.
  await patchRun(tabId, (x) => ((x.reviewed = x.steps.length), (x.status = 'running'), (x.pause = undefined), (x.lastClick = undefined)));
  void drive(tabId);
}

// A page finished loading in a tab with a run waiting on me: watch for the next step (the worker may have
// restarted since the pause, losing its watchers).
// My auto-start setting: a frame just loaded; if it is an application and nothing is running here, start.
const checking = new Set<number>();
export async function maybeAutoStart(tabId: number, frameId: number) {
  if (checking.has(tabId)) return;
  const profile = await loadProfile();
  const resume = profile.resumes[0];
  if (!profile.rules.auto_start || !resume) return;
  checking.add(tabId);
  try {
    // Forms often render after load: look a few times.
    for (const wait of [300, 1200, 2500, 4000]) {
      await sleep(wait);
      const s = await loadRun(tabId);
      const ended = !s || ['review', 'stopped', 'error'].includes(s.status);
      if (!ended) return; // running, or paused (Ctrl+Q off included): leave it
      const scan = await send(tabId, frameId, { type: 'page/scan' }).then((r) => ScanReply.parse(r)).catch(() => null);
      if (!scan) return;
      const place = (u: string) => { try { const x = new URL(u); return x.origin + x.pathname; } catch { return u; } };
      if (s && s.startUrl && place(s.startUrl) === place(scan.url)) return; // the application I already did here
      if (looksLikeApplication(scan.fields, scan.ats)) return void (await startRun(tabId, resume.id));
    }
  } finally {
    checking.delete(tabId);
  }
}

export async function onTopFrameReady(tabId: number) {
  const s = await loadRun(tabId);
  if (s && (['done', 'review', 'error'].includes(s.status) || (s.status === 'paused' && s.pause?.reason !== 'user'))) void followSteps(tabId);
}

// A new worker has no run loop, so any run still marked running was cut off.
export async function recoverRuns() {
  const all = await browser.storage.session.get(null);
  for (const [k, v] of Object.entries(all)) {
    if (!k.startsWith('run:')) continue;
    const r = v as RunState;
    if (r.status === 'running') await pause(r.tabId, 'interrupted');
    else void onTopFrameReady(r.tabId); // a new worker has no watchers: start them again
  }
}

// I approved a value in the side panel ("ask" or "needs you"): fill just that field.
export async function fillOne(tabId: number, key: string, value: string, ai = false) {
  const s = await loadRun(tabId);
  const row = s?.rows.find((r) => r.key === key);
  if (!s || !row) return;
  // Hard rule 5: signatures, attestations, passwords and IDs are typed by me on the page, never relayed.
  if (row.field && sensitivityOf(row.field) === 'left_to_you') return;
  const file = row.type === 'file' ? await fileFor(s, row.field) : undefined;
  const [o] = await fillFrame(tabId, row.frameId, [{ id: row.fieldId, type: row.type, value, ...(file ? { file } : {}) }]);
  const done = await patchRun(tabId, (x) => {
    const r = x.rows.find((y) => y.key === key);
    if (r) Object.assign(r, o?.status === 'filled' ? { status: 'filled', reason: ai ? 'Written by Claude, inserted by you' : 'Filled by you', value, pause: undefined, ai } : { status: o?.status ?? 'failed', reason: o?.reason ?? 'Not filled' });
  });
  if (done) await pushMarks(done, row.step);
  if (o?.status === 'filled' && !ai && typeof value === 'string' && learnable(row, value)) await rememberAnswers([{ question: row.label, answer: value }]).catch(() => {});
}

// Quick menu: "always fill this", "never fill this", "only this time".
export async function quickRule(tabId: number, key: string, action: 'always' | 'never' | 'once') {
  const s = await loadRun(tabId);
  const row = s?.rows.find((r) => r.key === key);
  if (!s || !row?.field || (!FIELD_BY_ID.has(row.field) && !row.field.includes(':'))) return;
  const rk = ruleKey(row.field);
  if (action === 'once') await patchRun(tabId, (x) => (x.runRules[rk] = { policy: 'always' }));
  else {
    const profile = await loadProfile();
    profile.rules.fields[rk] = { ...profile.rules.fields[rk], policy: action };
    await saveProfile(profile);
  }
  if (action === 'never') return;
  // Re-resolve this one field under the new rule and fill it if it now resolves to a value.
  const ctx = await context((await loadRun(tabId))!);
  const reply = ScanReply.parse(await send(tabId, row.frameId, { type: 'page/scan' }));
  const f = reply.fields.map((x) => ({ ...x, frameId: row.frameId })).find((x) => x.id === row.fieldId);
  if (!f) return;
  const m = match(f, { adapter: f.hint, custom: ctx.custom, saved: ctx.saved });
  const d = resolve(f, m, ctx);
  await patchRun(tabId, (x) => {
    const r = x.rows.find((y) => y.key === key);
    if (r) Object.assign(r, toRow(row.step, f, d, m));
  });
  if (d.kind === 'fill') await fillOne(tabId, key, [d.value].flat().join(', '));
}

// One line for the on-page card.
export function cardStatus(s: RunState | undefined): { state: 'idle' | 'running' | 'paused' | 'off' | 'review' | 'stopped'; text: string } {
  if (!s) return { state: 'idle', text: 'Fill this application from your profile.' };
  const left = s.rows.filter((r) => r.status === 'needs_user' || r.status === 'failed').length;
  switch (s.status) {
    case 'running': return { state: 'running', text: `Filling step ${Math.max(s.steps.length, 1)}… you can keep typing.` };
    case 'paused':
      if (s.pause?.reason === 'user') return { state: 'off', text: 'Off in this tab. Change anything, then turn it back on.' };
      return { state: 'paused', text: (s.pause?.detail ?? 'Paused.').slice(0, 200) + (left ? ` ${left} left for you.` : '') };
    case 'review': return { state: 'review', text: `Ready for your review${left ? ` (${left} left for you)` : ''}. Check it, then submit yourself.` };
    // No Next or Submit button it could see: say what it did, not that the application is finished.
    case 'done': return { state: 'paused', text: `Filled this page${left ? ` (${left} left for you)` : ''}. No Next button found: press the page’s own, and it carries on.` };
    case 'stopped': return { state: 'stopped', text: 'Stopped.' };
    default: return { state: 'paused', text: 'Something went wrong here. It carries on at the next step.' };
  }
}
