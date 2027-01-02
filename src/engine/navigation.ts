import { deepAll, digitBoxes, labelOf } from './scan';
import type { Adapter, NavKind } from '@/adapters/types';
import { normalize } from '@/rules/normalize';
import { isSubmitLike } from './fill';
import { isUploadNotice } from './notice';

// The one place that clicks navigation controls (hard rule 1). Failing to advance is a small
// annoyance; submitting by accident can't be undone, so anything uncertain stops.

type Nav = Pick<Adapter, 'classifyNav' | 'step'>;

export interface Classified {
  kind: NavKind;
  evidence: string;
}
export interface StepInfo {
  index?: number;
  total?: number;
  isReview: boolean;
}
export type NavAction =
  | { action: 'next'; el: HTMLElement; evidence: string }
  | { action: 'final'; evidence: string } // only submit-like controls: this is the last screen
  | { action: 'unknown'; el?: HTMLElement; evidence: string }
  | { action: 'none'; evidence: string };

const SUBMIT = /\b(submit|apply|finish|complete|send|confirm|done)\b|\bagree\b/;
const NEXT = /^(save (and )?)?(next|continue|proceed|review)( step| to next step| to review| to the next step)?$/;
const VERIFY = /^(verify|confirm)( (the )?(code|email|my email))?$|^continue$/; // "Submit" is never this: it reads as submit first
// A one-time code page: the only things this button would send are the code (one field, or its boxes).
function codeOnly(el: HTMLElement): boolean {
  const form = el.closest('form') ?? el.parentElement?.parentElement;
  if (!form) return false;
  const inputs = [...form.querySelectorAll<HTMLInputElement>('input:not([type=hidden]):not([type=submit]):not([type=button]), select, textarea')];
  if (!inputs.length) return false;
  const boxes = digitBoxes(inputs[0]!);
  if (boxes.length && boxes.length === inputs.length) return true;
  const [one] = inputs;
  return inputs.length === 1 && one instanceof HTMLInputElement && one.type !== 'password' && (one.autocomplete === 'one-time-code' || /\b(code|otp|passcode)\b/i.test(labelOf(one)));
}
const CANDIDATES = 'button, input[type=submit], input[type=button], [role=button]';
const LITERAL_NEXT = /^(save (and )?)?next( step| page)?$/;
// Any control anywhere (hidden ones too) whose words read as submit: then "Next" might be the last step's button.
const submitOnPage = (doc: Document) =>
  deepAll(doc).some((e) => e.matches(CANDIDATES) && [textOf(e as HTMLElement), e.getAttribute('aria-label') ?? '', (e as HTMLElement).title, e instanceof HTMLInputElement ? e.value : ''].some((n) => SUBMIT.test(normalize(n))));

// A button inside a component (<spl-button>Next</spl-button>) shows its words through a slot: they live on the host.
const hostOf = (el: Element) => (el.getRootNode() as ShadowRoot).host as HTMLElement | undefined;
const textOf = (el: HTMLElement): string =>
  normalize((el instanceof HTMLInputElement ? el.value : el.textContent?.trim()) || el.getAttribute('aria-label') || el.title || '') ||
  (hostOf(el)?.localName.includes('-') ? textOf(hostOf(el)!) : '');

export function stepInfo(doc: Document, adapter?: Nav): StepInfo {
  const known = adapter?.step?.(doc);
  if (known) return known;
  const heading = [...doc.querySelectorAll('h1, h2, [role=heading]')].map((h) => h.textContent ?? '').join(' | ');
  const isReview = /(^|\| )\s*review\b|review (your|and submit)|summary of your application/i.test(heading);
  const m = doc.body.textContent?.match(/\bstep (\d+) ?(?:of|\/) ?(\d+)(?!\d)/i);
  if (m) return { index: Number(m[1]), total: Number(m[2]), isReview };
  const current = doc.querySelector('[aria-current="step"]');
  if (current?.parentElement) {
    const items = [...current.parentElement.children];
    return { index: items.indexOf(current) + 1, total: items.length, isReview };
  }
  return { isReview };
}

export function classify(el: HTMLElement, doc: Document, adapter?: Nav): Classified {
  const text = textOf(el);
  const said = adapter?.classifyNav?.(el, doc);
  if (said === 'submit') return { kind: 'submit', evidence: 'the site adapter says this submits' };
  // Every name the control has counts: visible "Next" with aria-label "Submit" is a submit.
  const names = [text, el.getAttribute('aria-label'), el.title, el instanceof HTMLInputElement ? el.value : ''].map((n) => normalize(n ?? ''));
  const named = names.find((n) => SUBMIT.test(n));
  if (named !== undefined) return { kind: 'submit', evidence: `“${named}” reads as submit` };
  // A label activates its control, which is what would really be clicked.
  if (el instanceof HTMLLabelElement) return { kind: 'unknown', evidence: `“${text}” is a label for another control` };
  // Verify on a page that only asks for a one-time code sends the code, never the application.
  if (VERIFY.test(text) && codeOnly(el)) return { kind: 'next', evidence: `“${text}” only sends a verification code` };
  const nextText = NEXT.test(text);
  const step = stepInfo(doc, adapter);
  const later = step.index !== undefined && step.total !== undefined && step.index < step.total;
  if (nextText) {
    if (said === 'next') return { kind: 'next', evidence: `“${text}”, and the site adapter confirms it` };
    if (later) return { kind: 'next', evidence: `“${text}”, and this is step ${step.index} of ${step.total}` };
    // A plain "Next" on a page with no step counter, where nothing reads as submit, only moves on.
    if (!step.isReview && step.total === undefined && LITERAL_NEXT.test(text) && !submitOnPage(doc)) return { kind: 'next', evidence: `“${text}”, and nothing on this page reads as submit` };
    if (isSubmitLike(el)) return { kind: 'submit', evidence: `“${text}” is a submit button with no sign of a later step` };
    return { kind: 'unknown', evidence: `“${text}” but nothing confirms a later step` };
  }
  if (said === 'next') return { kind: 'unknown', evidence: `the adapter says next, but “${text}” does not read as next` };
  // A <button> with no type outside any form submits nothing ("Back to Job Details" in a header): not a final screen.
  if (isSubmitLike(el) && !(el instanceof HTMLButtonElement && !el.form)) return { kind: 'submit', evidence: `“${text}” is a submit-type control` };
  return { kind: 'other', evidence: `“${text}”` };
}

export function findNav(doc: Document, isVisible: (el: Element) => boolean, adapter?: Nav): NavAction {
  const all = (deepAll(doc).filter((e) => e.matches(CANDIDATES)) as HTMLElement[]).filter(
    (b) => isVisible(b) && !b.hasAttribute('aria-haspopup') && !b.closest('[role=listbox], [role=combobox], autoapply-overlay'),
  );
  const seen = all.map((el) => ({ el, ...classify(el, doc, adapter), nextText: NEXT.test(textOf(el)) }));
  const nexts = seen.filter((c) => c.kind === 'next');
  if (nexts.length === 1) return { action: 'next', el: nexts[0]!.el, evidence: nexts[0]!.evidence };
  if (nexts.length > 1) return { action: 'unknown', evidence: 'More than one button reads as next' };
  // "Continue" that is really a submit: say so instead of calling this the final screen.
  const unsure = seen.find((c) => c.nextText || c.kind === 'unknown');
  if (unsure) return { action: 'unknown', el: unsure.el, evidence: unsure.evidence };
  const submit = seen.find((c) => c.kind === 'submit');
  if (submit) return { action: 'final', evidence: submit.evidence };
  return { action: 'none', evidence: 'No navigation buttons on this page' };
}

// Re-classifies the live element right before clicking: its text may have changed after a render.
export function clickNext(el: HTMLElement, doc: Document, adapter?: Nav): Classified {
  const now = classify(el, doc, adapter);
  if (now.kind !== 'next' || !el.isConnected) return now.kind === 'next' ? { kind: 'unknown', evidence: 'The button is gone' } : now;
  el.click();
  return now;
}

// On a job description page, the control that opens the application form. Only before any step is
// filled (the caller checks) and only on a page with no form fields: "Apply" can also be a submit.
const START = /^(apply|apply (now|here|online|today)( (for|to) .{1,80})?|apply manually|use my last application|apply for this (job|position|role)|apply to this (job|position|role)|application|start (your |my |an )?application|begin (your |my )?application|start applying|i m interested|im interested|apply on (the )?(company|employer|employers|company s|employer s) (site|website|page)|apply on company site|continue to (the )?application|apply externally|apply for (this )?(job|position|role|internship|opening)|apply to (this )?(job|position|role|internship|opening))$/;
const realLink = (el: HTMLElement) => el instanceof HTMLAnchorElement && /^(https?:|\/|[\w.-]+(\/|$))/i.test(el.getAttribute('href') ?? '') && !/^javascript:/i.test(el.getAttribute('href') ?? '');
const startable = (el: HTMLElement, doc: Document) =>
  START.test(textOf(el)) &&
  el.isConnected &&
  (!el.closest('form') || realLink(el)) && // a real link inside a whole-page form navigates; it never submits
  !(el instanceof HTMLInputElement) &&
  el.getAttribute('type') !== 'submit' && // marked submit: never, form or not (a button with no type outside a form submits nothing)
  !stepInfo(doc).isReview;

export function findStart(doc: Document, isVisible: (el: Element) => boolean): { el: HTMLElement; evidence: string } | null {
  if (stepInfo(doc).isReview) return null;
  // Inside web components too (a careers widget's own Apply button).
  const hits = deepAll(doc).filter((el): el is HTMLElement => el instanceof HTMLElement && el.matches('a[href], button, [role=button], [role=tab], spl-button') && isVisible(el) && startable(el, doc));
  // Workday offers Autofill with Resume / Apply Manually / Use My Last Application. My last application
  // carries my own earlier answers (never overwritten, only checked); otherwise manual is the predictable path.
  const el = hits.find((h) => textOf(h) === 'use my last application') ?? hits.find((h) => textOf(h) === 'apply manually') ?? hits[0];
  return el ? { el, evidence: `“${(el.textContent ?? '').trim()}” starts the application` } : null;
}

export function clickStart(el: HTMLElement, doc: Document): boolean {
  if (!startable(el, doc)) return false;
  if (el instanceof HTMLAnchorElement) el.removeAttribute('target'); // stay in this tab, where the run is
  el.click();
  return true;
}

// Repeated sections (Workday's My Experience): one block per job and school on my resume. Clicking "Add"
// only makes an empty block; it never submits, so it's allowed here under the same checks as Next.
export type Repeatable = 'experience' | 'education' | 'languages' | 'websites';
const ADD = /^\+?\s*add( another| new| more| an?)?( (work )?experience| education| (a )?(job|position|employer|school|degree))?( entry| entries| item)?$/;
// A button's words: its text, else its accessible name (icon buttons, <spl-button aria-label="Add experience entry">).
const words = (el: HTMLElement) => textOf(el) || normalize(el.getAttribute('aria-label') ?? el.getAttribute('splarialabel') ?? el.getAttribute('tooltip') ?? el.getAttribute('title') ?? '');
const BUTTONS = 'button, [role=button], spl-button, [aria-label][class*=button i]';
const KINDS: [Repeatable, RegExp][] = [
  ['experience', /\b(work|employment|professional|job) (experience|history)\b|^experience\b|\bemployment\b/],
  ['education', /\beducation\b/],
  ['languages', /\blanguages?\b/],
  ['websites', /\bweb ?sites?\b/],
];
const kindOf = (text: string) => KINDS.find(([, re]) => re.test(normalize(text)))?.[0] ?? null;
// Never marked submit, never a submit inside a form (an untyped <button> outside one submits nothing), never a link.
const addable = (el: HTMLElement, doc: Document) =>
  ADD.test(words(el)) && !(el.closest('spl-button') && el.closest('spl-button') !== el) && el.isConnected && el.getAttribute('type') !== 'submit' && !el.closest('a[href]') &&
  !(el instanceof HTMLButtonElement && el.type === 'submit' && el.form) && !(el instanceof HTMLInputElement) && !stepInfo(doc).isReview;

// The section an Add button belongs to: the nearest container with a heading, if it holds no other Add.
function sectionFor(btn: HTMLElement, adds: HTMLElement[], doc: Document): { kind: Repeatable; box: Element } | null {
  const own = kindOf(words(btn).replace(/^\+?\s*add( another| new| more| an?)?/, ''));
  for (let n = btn.parentElement, i = 0; n && n !== doc.body && i < 8; n = n.parentElement, i++) {
    if (adds.some((a) => a !== btn && n!.contains(a))) return null;
    const named = n.getAttribute('aria-labelledby')?.split(/\s+/).map((id) => doc.getElementById(id)?.textContent ?? '').join(' ');
    const heading = named || n.querySelector('h1, h2, h3, h4, h5, h6, [role=heading], legend')?.textContent || '';
    const kind = own ?? (heading ? kindOf(heading.replace(/\s+\d{1,2}\s*$/, '')) : null);
    if (kind) {
      // The whole section, not just the header row the button sits in: entries are often listed below it
      // (SmartRecruiters). As far up as no other section's Add button is included.
      let box: Element = n;
      for (let k = 0; k < 3 && box.parentElement && box.parentElement !== doc.body && !adds.some((a) => a !== btn && box.parentElement!.contains(a)); k++) box = box.parentElement;
      return { kind, box };
    }
  }
  return null;
}

// Blocks already in a section: the highest "Work Experience N" heading, or the number of Delete buttons.
function blockCount(box: Element): number {
  let top = 0;
  for (const h of box.querySelectorAll('h1, h2, h3, h4, h5, h6, [role=heading], legend')) {
    const m = (h.textContent ?? '').trim().match(/\s(\d{1,2})$/);
    if (m) top = Math.max(top, Number(m[1]));
  }
  const removes = [...box.querySelectorAll<HTMLElement>(BUTTONS)].filter((b) => /^(delete|remove)\b/.test(words(b)) || /(^|[-_])(delete|remove)$/.test(b.getAttribute('data-test') ?? '')).length;
  return Math.max(top, removes);
}

const changed = (box: Element, ms: number) =>
  new Promise<void>((resolve) => {
    const done = () => (obs.disconnect(), clearTimeout(cap), resolve());
    const obs = new MutationObserver(() => setTimeout(done, 50));
    obs.observe(box, { childList: true, subtree: true });
    const cap = setTimeout(done, ms);
  });

// An entry form I just filled (SmartRecruiters' "Save education entry") is saved, so the entry counts. Only
// buttons that name the kind of entry, never a bare "Save", never a submit; each one once per page.
const SAVE_ENTRY = /^save (work |this )?(experience|education|language|employment|school|position|job)( entry| details)?$/;
const savedOnce = new WeakSet<Element>();
export function saveEntries(doc: Document, isVisible: (el: Element) => boolean): string[] {
  const done: string[] = [];
  for (const el of deepAll(doc)) {
    if (!(el instanceof HTMLElement) || !el.matches(BUTTONS) || savedOnce.has(el) || !isVisible(el)) continue;
    if (el.closest('spl-button') && el.closest('spl-button') !== el) continue; // the host is the button
    const w = words(el);
    if (!SAVE_ENTRY.test(w) || SUBMIT.test(w) || isSubmitLike(el) || el.closest('a[href]')) continue;
    savedOnce.add(el);
    el.click();
    done.push(w);
  }
  return done;
}

export async function expandSections(doc: Document, isVisible: (el: Element) => boolean, want: Partial<Record<Repeatable, number>>): Promise<number> {
  let added = 0;
  const stuck = new Set<Repeatable>();
  for (let round = 0; round < 20; round++) {
    const adds = [...doc.querySelectorAll<HTMLElement>(BUTTONS)].filter((b) => isVisible(b) && addable(b, doc));
    const next = adds
      .map((el) => ({ el, s: sectionFor(el, adds, doc) }))
      .find(({ s }) => s && !stuck.has(s.kind) && blockCount(s.box) < Math.min(want[s.kind] ?? 0, 10));
    if (!next) break;
    const before = blockCount(next.s!.box);
    next.el.click();
    // Workday draws the new block a moment after the first change: wait for the block itself, up to 3 s.
    for (const end = Date.now() + 3000; blockCount(next.s!.box) <= before && Date.now() < end; ) await changed(next.s!.box, 500);
    // The click didn't add a block: don't click it again, but the other sections (Education after Work) still get theirs.
    if (blockCount(next.s!.box) <= before) stuck.add(next.s!.kind);
    else added++;
  }
  return added;
}

// The Yes/OK of a pop-up that only says my file was uploaded. Never a submit, a link, or a pop-up with questions in it.
const POPUP = 'dialog, [role=dialog], [role=alertdialog], [role=alert], [role=status], [aria-modal=true], [class*=modal i], [class*=popup i], [class*=toast i], [class*=snackbar i], [class*=notification i]';
// The pop-up's own words: without its buttons, and with a space between elements ("attached" + "OK" isn't "attachedOK").
function said(box: Element): string {
  const copy = box.cloneNode(true) as Element;
  copy.querySelectorAll(`${BUTTONS}, style, script, svg`).forEach((b) => b.remove());
  return copy.innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}
export function confirmUpload(doc: Document, isVisible: (el: Element) => boolean): boolean {
  for (const box of deepAll(doc)) {
    if (!box.matches(POPUP) || !isVisible(box) || !isUploadNotice(said(box)) || box.querySelector('input, select, textarea')) continue;
    const yes = [...box.querySelectorAll<HTMLElement>(BUTTONS)].filter((b) => isVisible(b) && /^(yes|ok|okay|got it)$/.test(words(b)) && !b.closest('a[href]') && !(b instanceof HTMLButtonElement && b.type === 'submit' && b.form));
    if (yes.length !== 1) continue;
    yes[0]!.click();
    return true;
  }
  return false;
}
