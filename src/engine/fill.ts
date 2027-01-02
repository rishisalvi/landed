import { normalize } from '@/rules/normalize';
import { matchOption, pickHeard, pickTypeahead } from '@/rules/options';
import { ariaChoices, ariaText, checkboxGroup, deepText, digitBoxes, isAriaChoice, readValue, toggleButtons, visible } from './scan';
import type { ControlType } from './types';

// Sets controls the way a page's framework will accept, then verifies. A value on screen is not proof:
// success means the page still holds it after settling, with no validation error.

export interface FillFile {
  name: string;
  mime: string;
  dataB64: string;
}
export interface FillItem {
  id: string;
  type: ControlType;
  value: string | string[];
  alternatives?: string[]; // tried in order when the list lacks value
  heard?: string; // a how-did-you-hear list: the company's name; options are chosen by pickHeard
  file?: FillFile;
}
export type FillStatus = 'filled' | 'failed' | 'needs_user';
export interface FillOutcome {
  id: string;
  status: FillStatus;
  reason?: string;
}

// Resolves once the DOM has been quiet for `quiet` ms, or after `max` ms. No fixed sleeps.
export function settle(root: Node, quiet = 60, max = 700): Promise<void> {
  return new Promise((resolve) => {
    let t: ReturnType<typeof setTimeout>;
    const done = () => (obs.disconnect(), clearTimeout(t), clearTimeout(cap), resolve());
    const obs = new MutationObserver(() => (clearTimeout(t), (t = setTimeout(done, quiet))));
    obs.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
    t = setTimeout(done, quiet);
    const cap = setTimeout(done, max);
  });
}

// Resolves with the first truthy result of `find`, re-checked on every DOM change, or null after `max` ms.
export function waitFor<T>(root: Node, find: () => T | null | undefined, max = 2000): Promise<T | null> {
  const now = find();
  if (now) return Promise.resolve(now);
  return new Promise((resolve) => {
    const finish = (v: T | null) => (obs.disconnect(), clearTimeout(cap), resolve(v));
    const obs = new MutationObserver(() => {
      const v = find();
      if (v) finish(v);
    });
    obs.observe(root, { subtree: true, childList: true, attributes: true });
    const cap = setTimeout(() => finish(null), max);
  });
}

// Hard rule 1 backstop: no fill strategy may click anything that could submit or navigate.
export function isSubmitLike(el: Element): boolean {
  const b = el.closest('button, input[type=submit], input[type=image], a[href]');
  if (!b) return false;
  if (b instanceof HTMLButtonElement) return b.type === 'submit'; // a <button> with no type inside a form is a submit
  return true;
}

export function safeClick(el: Element, mousedown = false): void {
  // A label click activates its control, which may be a submit button elsewhere in the form.
  const label = el.closest('label');
  if (isSubmitLike(el) || (label?.control && isSubmitLike(label.control))) throw new Error('Refused to click a control that could submit or navigate');
  if (mousedown) {
    // React dropdowns (react-select on Greenhouse) open only on the full sequence a real click makes.
    const Pointer = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
      const init = { bubbles: true, cancelable: true, composed: true, button: 0, buttons: t.endsWith('down') ? 1 : 0, pointerType: 'mouse', isPrimary: true };
      const make = (view: Window | null) => (t.startsWith('pointer') ? new Pointer(t, { ...init, view }) : new MouseEvent(t, { ...init, view }));
      let ev: MouseEvent;
      try {
        ev = make(el.ownerDocument.defaultView);
      } catch {
        ev = make(null); // test DOMs refuse the window from another realm
      }
      el.dispatchEvent(ev);
    }
  }
  (el as HTMLElement).click();
}

// While I click in the side panel, the page itself isn't focused, so focus() and blur() fire no
// events, and pages that open menus or save values on focus/blur never notice. Send them ourselves.
function focusOn(el: Element) {
  (el as HTMLElement).focus({ preventScroll: true }); // don't jump the page while I'm reading or typing
  if (el.ownerDocument.hasFocus()) return;
  el.dispatchEvent(new FocusEvent('focus'));
  el.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }));
}
function blurOff(el: Element) {
  const had = el.ownerDocument.activeElement === el;
  (el as HTMLElement).blur();
  if (!had || el.ownerDocument.hasFocus()) return;
  el.dispatchEvent(new FocusEvent('blur'));
  el.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }));
}

// Wait on the field's own surroundings, not the whole page: busy pages never go quiet.
const near = (el: Element): Node => {
  let n: Element = el;
  for (let i = 0; i < 4 && n.parentElement && n.parentElement !== n.ownerDocument.body; i++) n = n.parentElement;
  return n;
};

const fire = (el: Element, ...types: string[]) => types.forEach((t) => el.dispatchEvent(new Event(t, { bubbles: true, composed: true })));

// React and similar frameworks ignore el.value = x; the prototype setter goes around their tracker.
export function setNative(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
}

function typeText(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  focusOn(el);
  setNative(el, value);
  fire(el, 'input', 'change');
}

const rootOf = (el: Element) => el.getRootNode() as Document | ShadowRoot;
const one = (v: string | string[]) => (Array.isArray(v) ? v.join(', ') : v);

// The same members the scanner grouped: repeated blocks reuse names, so never the whole page.
function choices(el: HTMLInputElement): HTMLInputElement[] {
  const same = el.name ? [...rootOf(el).querySelectorAll<HTMLInputElement>(`input[type=${el.type}][name="${CSS.escape(el.name)}"]`)] : [el];
  return el.type === 'checkbox' ? checkboxGroup(el, same) : same;
}
function choiceText(input: HTMLInputElement): string {
  const l = input.id ? rootOf(input).querySelector(`label[for="${CSS.escape(input.id)}"]`) : null;
  return normalize((l ?? input.closest('label') ?? input.parentElement!).textContent ?? input.value);
}
function setChecked(input: HTMLInputElement, on: boolean) {
  if (input.checked === on) return;
  const label = input.labels?.[0];
  // Only a label whose own control is this input; anything else could activate another control.
  safeClick(input.offsetParent === null && label?.control === input ? label : input);
}

// Options of the list this control opened. Without aria-controls, only options that were not on the
// page before opening count: other lists (a phone-country picker) are always in the page.
const before = new WeakMap<Element, Set<Element>>();
const allOptions = (scope: ParentNode) => [...scope.querySelectorAll<HTMLElement>('[role=option]')].filter((o) => !o.closest('[hidden]'));
function remember(trigger: Element) {
  before.set(trigger, new Set(allOptions(trigger.ownerDocument)));
}
// My answer, then its fallbacks in order (major: EECS, then Computer Science).
const candidates = (item: FillItem) => [one(item.value), ...(item.alternatives ?? [])];
// The option to click from what a list shows: pickHeard's order for how-did-you-hear, else my answer and fallbacks.
// Lists grouped by kind of source (Workday): the group my answer sits in, then the answer inside it (see drill).
const HEARD_GROUPS = [/\b(company |corporate |career )?web ?sites?\b|\bcareers? (site|page)s?\b/i, /\bjob (boards?|sites?|postings?)\b|\bonline\b|\binternet\b/i, /\bsocial (media|networks?)\b/i];
const heardGroup = (texts: string[]) => HEARD_GROUPS.map((re) => texts.filter((t) => re.test(t))).find((hits) => hits.length === 1)?.[0] ?? null;
const choose = (item: FillItem, texts: string[], pick: (c: string, t: string[]) => string | null) =>
  one(item.value) === 'decline' ? matchOption('decline', texts) : item.heard !== undefined ? pickHeard(texts, item.heard, candidates(item)) ?? heardGroup(texts) : (candidates(item).map((c) => pick(c, texts)).find(Boolean) ?? null);
// What to type to search such a list: the words decline options use; for how-did-you-hear its website, then the
// company, then LinkedIn; otherwise my answer and its fallbacks.
const queries = (item: FillItem): string[] =>
  one(item.value) === 'decline' ? ['Decline', 'Prefer not', 'Not wish', 'Choose not', 'Not to']
    : item.heard !== undefined ? [...new Set(['Website', 'Careers', ...(item.heard ? [item.heard] : []), ...candidates(item)])]
      : candidates(item);

// A pick that opens a second list (Workday's "Job Board" › "LinkedIn") isn't an answer yet: choose again inside it.
// A list that closes, stays the same, or still shows what I picked means the pick took.
async function drill(doc: Document, input: Element, item: FillItem, picked: string, seen: string[]): Promise<string | null> {
  for (let depth = 0; depth < 2; depth++) {
    const text = (o: HTMLElement) => (o.textContent ?? '').trim();
    const inner = await waitFor(doc, () => {
      const o = optionsOf(input);
      const t = o.map(text);
      return o.length && t.join('|') !== seen.join('|') && !t.includes(picked) ? o : null;
    }, 800);
    if (!inner) return picked;
    const texts = inner.map(text);
    const next = choose(item, texts, pickTypeahead);
    if (!next) return null;
    safeClick(inner[texts.indexOf(next)]!, true);
    [picked, seen] = [next, texts];
  }
  return picked;
}

function optionsOf(trigger: Element): HTMLElement[] {
  const listId = trigger.getAttribute('aria-controls') ?? trigger.getAttribute('aria-owns');
  const list = listId ? (rootOf(trigger).getElementById?.(listId) ?? trigger.ownerDocument.getElementById(listId)) : null;
  if (list) return allOptions(list);
  const old = before.get(trigger) ?? new Set();
  return allOptions(trigger.ownerDocument).filter((o) => !old.has(o));
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

function setPart(ctl: Element, want: string, monthIndex?: number) {
  if (ctl instanceof HTMLSelectElement) {
    const o = [...ctl.options].find((o) => {
      const t = normalize(o.text);
      return t === normalize(want) || o.value === want || (monthIndex !== undefined && (t.startsWith(MONTHS[monthIndex]!.slice(0, 3)) || Number(o.value) === monthIndex + 1));
    });
    if (!o) return false;
    setNative(ctl, o.value);
    fire(ctl, 'input', 'change');
    return true;
  }
  typeText(ctl as HTMLInputElement, want);
  blurOff(ctl);
  return true;
}

const DATE = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/;
function dateParts(group: Element) {
  const ctls = [...group.querySelectorAll('input:not([type=hidden]), select')];
  const part = (re: RegExp) => ctls.find((c) => re.test(normalize(c.closest('label')?.textContent ?? c.getAttribute('aria-label') ?? (c as HTMLInputElement).placeholder ?? '')));
  return { year: part(/^(year|yyyy|yy)/), month: part(/^(month|mm)/), day: part(/^(day|dd)/) };
}
// Does a date part hold this number? Selects may show "May", "05" or "5".
function partHolds(ctl: Element | undefined, n: string | undefined, monthIndex?: number) {
  if (!ctl || !n) return !ctl;
  const v = (ctl as HTMLInputElement | HTMLSelectElement).value;
  if (ctl instanceof HTMLSelectElement && monthIndex !== undefined) {
    const t = normalize(ctl.selectedOptions[0]?.text ?? '');
    return Number(v) === monthIndex + 1 || t.startsWith(MONTHS[monthIndex]!.slice(0, 3));
  }
  return Number(v) === Number(n);
}

// What to type into a search box, best first: "United States +1" → itself, then "United States";
// "Cupertino, CA" → "Cupertino"; "UC Davis" → also "Davis" (the list says "University of California, Davis").
export function searches(v: string): string[] {
  const head = v.split(',')[0]!.trim();
  const noCode = head.replace(/\(?\+\s?\d{1,4}\)?/g, '').trim();
  // Last, the whole answer: some lists only narrow down to my town with its state.
  const longest = noCode.split(/\s+/).filter((w) => !/^(uc|of|the|and|&|university|college)$/i.test(w)).sort((a, b) => b.length - a.length)[0] ?? '';
  return [...new Set([/\+\d/.test(v) ? v.trim() : head, noCode, longest, v.trim()].filter((q) => q.length >= 2))];
}

// Returns an early outcome, the exact text the page should now show (pickers), or null.
// Per-site behaviour an adapter can turn on. enterToSearch: the list only searches when Enter is pressed (Workday).
export interface FillOpts {
  enterToSearch?: boolean;
}

async function apply(el: Element, item: FillItem, opts: FillOpts = {}): Promise<FillOutcome | string | null> {
  const value = item.value;
  const doc = el.ownerDocument;
  switch (item.type) {
    case 'text':
    case 'textarea':
    case 'number': {
      const boxes = digitBoxes(el);
      if (boxes.length && one(value).length === boxes.length) {
        // A code typed a character per box, as a person would.
        [...one(value)].forEach((ch, i) => typeText(boxes[i]!, ch));
        blurOff(boxes.at(-1)!);
        return null;
      }
      if (item.type === 'text') remember(el); // to notice a list that appears as I type (fillOne)
      typeText(el as HTMLInputElement, one(value));
      blurOff(el);
      return null;
    }
    case 'date': {
      const input = el as HTMLInputElement;
      const v = one(value);
      const ok = input.type === 'month' ? /^\d{4}-\d{2}$/.test(v) : /^\d{4}-\d{2}-\d{2}$/.test(v);
      if (!ok) return { id: item.id, status: 'needs_user', reason: 'This date needs a format or day you have not saved' };
      typeText(input, v);
      blurOff(input);
      return null;
    }
    case 'select': {
      const s = el as HTMLSelectElement;
      const o = [...s.options].find((o) => normalize(o.text) === normalize(one(value)));
      if (!o) return { id: item.id, status: 'needs_user', reason: 'Option not found on the page' };
      focusOn(s);
      setNative(s, o.value);
      fire(s, 'input', 'change');
      blurOff(s);
      return null;
    }
    case 'multiselect': {
      const s = el as HTMLSelectElement;
      const want = new Set((Array.isArray(value) ? value : [value]).map(normalize));
      for (const o of s.options) o.selected = want.has(normalize(o.text));
      fire(s, 'input', 'change');
      return null;
    }
    case 'radio': {
      if (isAriaChoice(el)) {
        const members = ariaChoices(el);
        const texts = members.map(ariaText);
        const pick = matchOption(one(value), texts);
        const target = pick ? members[texts.indexOf(pick)] : undefined;
        if (!target) return { id: item.id, status: 'needs_user', reason: 'Choice not found on the page' };
        if (target.getAttribute('aria-checked') !== 'true') safeClick(target, true);
        return null;
      }
      if (el instanceof HTMLButtonElement) {
        const btns = toggleButtons(el);
        const pick = matchOption(one(value), btns.map((b) => (b.textContent ?? '').trim()));
        const target = btns.find((b) => (b.textContent ?? '').trim() === pick);
        if (!target) return { id: item.id, status: 'needs_user', reason: 'Choice not found on the page' };
        if (target.getAttribute('aria-pressed') !== 'true') safeClick(target, true);
        return null;
      }
      const radios = choices(el as HTMLInputElement);
      const pick = matchOption(one(value), radios.map((r) => choiceText(r)));
      const target = radios.find((r) => choiceText(r) === normalize(one(value))) ?? radios.find((r) => choiceText(r) === pick);
      if (!target) return { id: item.id, status: 'needs_user', reason: 'Choice not found on the page' };
      setChecked(target, true);
      return null;
    }
    case 'checkbox': {
      if (isAriaChoice(el)) {
        const members = ariaChoices(el);
        const want = members.length > 1 ? new Set((Array.isArray(value) ? value : [value]).map(normalize)) : null;
        for (const c of members) {
          const on = want ? want.has(normalize(ariaText(c))) : /^(checked|yes|true)$/i.test(one(value));
          if ((c.getAttribute('aria-checked') === 'true') !== on) safeClick(c, true);
        }
        return null;
      }
      const members = choices(el as HTMLInputElement);
      if (members.length > 1) {
        const want = new Set((Array.isArray(value) ? value : [value]).map(normalize));
        for (const c of members) setChecked(c, want.has(choiceText(c)));
      } else setChecked(el as HTMLInputElement, /^(checked|yes|true)$/i.test(one(value)));
      return null;
    }
    case 'combobox': {
      remember(el);
      focusOn(el);
      safeClick(el, true);
      let opts = await waitFor(doc, () => optionsOf(el).length && optionsOf(el));
      if (!opts) {
        safeClick(el);
        opts = await waitFor(doc, () => optionsOf(el).length && optionsOf(el));
      }
      const texts = (opts || []).map((o) => (o.textContent ?? '').trim());
      const pick = choose(item, texts, matchOption);
      const target = opts && pick ? opts[texts.indexOf(pick)] : undefined;
      if (!target) {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return { id: item.id, status: 'needs_user', reason: 'No matching option in the list' };
      }
      safeClick(target, true);
      return pick;
    }
    case 'typeahead': {
      const input = el as HTMLInputElement;
      const v = one(value);
      // A datalist suggests values: only one of its exact values goes in, never my own wording.
      if (input.list) {
        const pick = pickTypeahead(v, [...input.list.options].map((o) => o.value).filter(Boolean));
        if (!pick) return { id: item.id, status: 'needs_user', reason: 'No matching option in the list' };
        typeText(input, pick);
        blurOff(input);
        return pick;
      }
      // First open the list and pick from what it shows; type to search only if the answer isn't there.
      remember(input);
      focusOn(input);
      safeClick(input, true);
      const shown = await waitFor(doc, () => optionsOf(input).length && optionsOf(input), 500);
      if (shown) {
        const texts = shown.map((o) => (o.textContent ?? '').trim());
        const pick = choose(item, texts, pickTypeahead);
        if (pick) {
          safeClick(shown[texts.indexOf(pick)]!, true);
          return (await drill(doc, input, item, pick, texts)) ?? { id: item.id, status: 'needs_user', reason: `“${pick}” opened a list with no matching option` };
        }
      }
      const enter = !!opts.enterToSearch && !input.closest('form');
      for (const [i, { c, q }] of queries(item).flatMap((c) => searches(c).map((q) => ({ c, q }))).entries()) {
        remember(input);
        focusOn(input);
        safeClick(input, true); // opens lists that show options on click
        typeText(input, q);
        // Hard rule 1: Enter only runs this list's search, and never inside a form, where it could submit
        // (tested in scan-fill.test.ts). The one allowed synthetic Enter; the lint ban stays everywhere else.
        // eslint-disable-next-line no-restricted-syntax -- Workday search lists, outside any form only
        if (enter) for (const t of ['keydown', 'keyup']) input.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
        // Wait for results (they may come from the network), then for the list to stop changing. A search run by
        // Enter first shows the old list (Workday's categories), so there wait for a match itself.
        const matchIn = () => {
          const found = optionsOf(input);
          const texts = found.map((o) => (o.textContent ?? '').trim());
          const pick = item.heard !== undefined || one(item.value) === 'decline' ? choose(item, texts, pickTypeahead) : pickTypeahead(c, texts);
          return pick ? { el: found[texts.indexOf(pick)]!, pick } : null;
        };
        if (enter) await waitFor(doc, matchIn, 3000);
        else {
          const first = await waitFor(doc, () => optionsOf(input)[0], i ? 1500 : 3000);
          if (first?.parentElement) await settle(first.parentElement, 150, 1500);
        }
        // A "Loading…" row isn't the result yet.
        const loading = !enter && optionsOf(input).some((o) => /^(loading|searching)\b/i.test((o.textContent ?? '').trim()));
        const hit = loading ? await waitFor(doc, matchIn, 3000) : matchIn();
        if (hit) {
          const texts = optionsOf(input).map((o) => (o.textContent ?? '').trim());
          safeClick(hit.el, true);
          return (await drill(doc, input, item, hit.pick, texts)) ?? { id: item.id, status: 'needs_user', reason: `“${hit.pick}” opened a list with no matching option` };
        }
      }
      typeText(input, ''); // never leave raw text behind
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      blurOff(input);
      return { id: item.id, status: 'needs_user', reason: 'No confident match in the suggestions' };
    }
    case 'date_split': {
      const m = one(value).match(DATE);
      const { year, month, day } = dateParts(el);
      if (!m || !year || (month && !m[2]) || (day && !m[3])) return { id: item.id, status: 'needs_user', reason: 'Date parts do not match your saved date' };
      if (month && !setPart(month, m[2]!, Number(m[2]) - 1)) return { id: item.id, status: 'needs_user', reason: 'Month option not found' };
      if (day) setPart(day, m[3]!);
      setPart(year, m[1]!);
      return null;
    }
    case 'phone': {
      const group = el;
      const tel = (group instanceof HTMLInputElement ? group : group.querySelector('input[type=tel]')) as HTMLInputElement;
      const code = group.querySelector('select');
      const full = one(value).trim();
      const cc = full.match(/^\+(\d{1,3})\b/);
      if (code) {
        if (!cc) return { id: item.id, status: 'needs_user', reason: 'Saved phone has no country code' };
        const hits = [...code.options].filter((o) => new RegExp(String.raw`\+${cc[1]}(?!\d)`).test(o.text));
        if (hits.length !== 1) return { id: item.id, status: 'needs_user', reason: 'Country code is ambiguous on this page' };
        setNative(code, hits[0]!.value);
        fire(code, 'input', 'change');
      }
      typeText(tel, cc ? full.slice(cc[0].length).replace(/^[\s.-]+/, '') : full); // never the +1 in the number box
      blurOff(tel);
      return null;
    }
    case 'file': {
      if (!item.file) return { id: item.id, status: 'needs_user', reason: 'No stored file to upload' };
      if (!(el instanceof HTMLInputElement)) {
        // An upload button: the worker has set the page to hand my file to the picker it opens. Press it, and
        // in a menu of sources take this device (never Dropbox, Drive or LinkedIn).
        namesBefore.set(item.id, nameCount(doc, item.file.name));
        press(el);
        await settle(near(el), 150, 2000);
        if (!fileShown(doc, item)) {
          const device = [...doc.querySelectorAll<HTMLElement>('button, [role=menuitem], [role=option], [role=button], a, li')]
            .find((e) => e !== el && visible(e) && DEVICE.test((e.textContent ?? '').trim()));
          if (device) {
            press(device);
            await settle(near(device), 150, 2000);
          }
        }
        return null;
      }
      const input = el as HTMLInputElement;
      const bytes = Uint8Array.from(atob(item.file.dataB64), (c) => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], item.file.name, { type: item.file.mime }));
      namesBefore.set(item.id, nameCount(doc, item.file.name));
      input.files = dt.files;
      fire(input, 'input', 'change');
      await settle(near(input), 100, 1500);
      // Some uploaders only listen for a drop on their zone. One that swapped its input already took the file.
      if (input.isConnected && !fileShown(doc, item)) {
        // The zone around the box, or the component that holds it (a drop listener on <spl-dropzone> itself).
        const host = (input.getRootNode() as ShadowRoot).host;
        const zone = input.closest('label, [class*=drop], [data-dropzone]') ?? (host && !input.parentElement?.closest('[class*=drop]') ? host : input.parentElement!);
        for (const t of ['dragenter', 'dragover', 'drop']) zone.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, composed: true, dataTransfer: dt }));
      }
      return null;
    }
    case 'richtext': {
      const box = el as HTMLElement;
      focusOn(box);
      doc.getSelection()?.selectAllChildren(box);
      // Real input events, not innerHTML, so the editor's model updates.
      doc.execCommand('insertText', false, one(value));
      blurOff(box);
      return null;
    }
  }
}

// How often the file's name shows on the page. Sites shorten long names ("Jordan Rivera - Resu….pdf"), so the
// start of the name counts; and it is compared with before the upload, since "Transcript" may be the label.
const DEVICE = /^(upload |select |choose |attach )?(a )?(file )?(from )?(my |your |this |the )?(device|computer|local (file|files|drive|disk)|desktop|files?|browse( files)?)$/i;
// Upload buttons are sometimes links to "#": those can't navigate, so a plain click is safe; anything else goes through safeClick.
function press(e: Element) {
  if (e instanceof HTMLAnchorElement && /^(#|javascript:)/.test(e.getAttribute('href') ?? '')) e.click();
  else safeClick(e, true);
}

function nameCount(doc: Document, name: string): number {
  const stem = normalize(name.replace(/\.[a-z0-9]+$/i, ''));
  const key = stem.slice(0, 10);
  return key ? normalize(deepText(doc.body)).split(key).length - 1 : 0;
}
const namesBefore = new Map<string, number>();
const fileShown = (doc: Document, item: FillItem) => !!item.file && nameCount(doc, item.file.name) > (namesBefore.get(item.id) ?? 0);

function errorShown(el: Element): string | null {
  if (el.getAttribute('aria-invalid') === 'true') return 'The page marked this field invalid';
  for (const id of `${el.getAttribute('aria-describedby') ?? ''} ${el.getAttribute('aria-errormessage') ?? ''}`.split(/\s+/).filter(Boolean)) {
    const t = rootOf(el).getElementById?.(id)?.textContent ?? '';
    if (/error|invalid|required|must/i.test(t)) return t.trim();
  }
  return null;
}

function holds(el: Element, item: FillItem, shown: string | null): boolean {
  if (item.type === 'file') return !!item.file && (!!(el as HTMLInputElement).files?.length || fileShown(el.ownerDocument, item));
  if (item.type === 'phone') {
    const tel = (el instanceof HTMLInputElement ? el : el.querySelector('input[type=tel]')) as HTMLInputElement;
    return !!tel.value && normalize(one(item.value)).endsWith(normalize(tel.value));
  }
  const boxes = digitBoxes(el);
  if (boxes.length) return boxes.map((b) => b.value).join('') === one(item.value); // a code across its boxes
  const got = readValue(el, item.type);
  if (got === null) return item.type === 'checkbox' && !/^(checked|yes|true)$/i.test(one(item.value));
  if (got === 'checked' && item.type === 'checkbox') return /^(checked|yes|true)$/i.test(one(item.value));
  if (item.type === 'date_split') {
    const m = one(item.value).match(DATE);
    const { year, month, day } = dateParts(el);
    return !!m && partHolds(year, m[1]) && partHolds(month, m[2], Number(m[2]) - 1) && partHolds(day, m[3]);
  }
  // Spaces aside: an option's two lines read as "CupertinoCA, USA" and land in the box as "Cupertino, CA, USA".
  const flat = (s: string) => normalize(s).replace(/ /g, '');
  if (shown !== null) return flat(one(got)) === flat(shown);
  if (Array.isArray(item.value)) return [...item.value].map(normalize).sort().join('|') === [got].flat().map(normalize).sort().join('|');
  return normalize(one(got)) === normalize(item.value);
}

export async function fillOne(el: Element, item: FillItem, opts: FillOpts = {}): Promise<FillOutcome> {
  let r: FillOutcome | string | null;
  try {
    r = await apply(el, item, opts);
  } catch (e) {
    return { id: item.id, status: 'failed', reason: (e as Error).message };
  }
  if (r && typeof r === 'object') return r;
  await settle(near(el));
  if (!el.isConnected) {
    // Uploaders (Greenhouse) swap in a fresh input once they take the file and show its name.
    if (item.type === 'file' && fileShown(el.ownerDocument, item)) return { id: item.id, status: 'filled' };
    return { id: item.id, status: 'failed', reason: 'The field was replaced while filling' };
  }
  // A plain text box that opened a list as I typed is really a dropdown: pick the option, never leave raw text.
  if (item.type === 'text') {
    const opts = optionsOf(el);
    if (opts.length) {
      const texts = opts.map((o) => (o.textContent ?? '').trim());
      const pick = pickTypeahead(one(item.value), texts);
      if (!pick) {
        typeText(el as HTMLInputElement, '');
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        blurOff(el);
        return { id: item.id, status: 'needs_user', reason: 'This box shows a list, and none of its options matches your answer' };
      }
      safeClick(opts[texts.indexOf(pick)]!, true);
      await settle(near(el));
      r = pick;
    }
  }
  const err = errorShown(el);
  if (err) return { id: item.id, status: 'failed', reason: err };
  return holds(el, item, r) ? { id: item.id, status: 'filled' } : { id: item.id, status: 'failed', reason: 'The page did not keep the value' };
}
