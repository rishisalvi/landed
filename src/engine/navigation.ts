import type { Adapter, NavKind } from '@/adapters/types';
import { normalize } from '@/rules/normalize';
import { isSubmitLike } from './fill';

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
const CANDIDATES = 'button, input[type=submit], input[type=button], [role=button]';

const textOf = (el: HTMLElement) =>
  normalize((el instanceof HTMLInputElement ? el.value : el.textContent?.trim()) || el.getAttribute('aria-label') || el.title || '');

export function stepInfo(doc: Document, adapter?: Nav): StepInfo {
  const known = adapter?.step?.(doc);
  if (known) return known;
  const heading = [...doc.querySelectorAll('h1, h2, [role=heading]')].map((h) => h.textContent ?? '').join(' | ');
  const isReview = /(^|\| )\s*review\b|review (your|and submit)|summary of your application/i.test(heading);
  const m = doc.body.textContent?.match(/\bstep (\d+) (?:of|\/) (\d+)\b/i);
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
  const nextText = NEXT.test(text);
  const step = stepInfo(doc, adapter);
  const later = step.index !== undefined && step.total !== undefined && step.index < step.total;
  if (nextText) {
    if (said === 'next') return { kind: 'next', evidence: `“${text}”, and the site adapter confirms it` };
    if (later) return { kind: 'next', evidence: `“${text}”, and this is step ${step.index} of ${step.total}` };
    if (isSubmitLike(el)) return { kind: 'submit', evidence: `“${text}” is a submit button with no sign of a later step` };
    return { kind: 'unknown', evidence: `“${text}” but nothing confirms a later step` };
  }
  if (said === 'next') return { kind: 'unknown', evidence: `the adapter says next, but “${text}” does not read as next` };
  if (isSubmitLike(el)) return { kind: 'submit', evidence: `“${text}” is a submit-type control` };
  return { kind: 'other', evidence: `“${text}”` };
}

export function findNav(doc: Document, isVisible: (el: Element) => boolean, adapter?: Nav): NavAction {
  const all = [...doc.querySelectorAll<HTMLElement>(CANDIDATES)].filter(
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
const START = /^(apply|apply now|apply here|apply manually|use my last application|apply for this (job|position|role)|apply to this (job|position|role)|application|start (your |my |an )?application|begin (your |my )?application|start applying|i m interested|im interested)$/;
const startable = (el: HTMLElement, doc: Document) =>
  START.test(textOf(el)) &&
  el.isConnected &&
  !el.closest('form') &&
  !(el instanceof HTMLInputElement) &&
  el.getAttribute('type') !== 'submit' && // marked submit: never, form or not (a button with no type outside a form submits nothing)
  !stepInfo(doc).isReview;

export function findStart(doc: Document, isVisible: (el: Element) => boolean): { el: HTMLElement; evidence: string } | null {
  if (stepInfo(doc).isReview) return null;
  const hits = [...doc.querySelectorAll<HTMLElement>('a[href], button, [role=button], [role=tab]')].filter((el) => isVisible(el) && startable(el, doc));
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
