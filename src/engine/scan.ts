import type { ControlType, FieldDescriptor, Required } from './types';

// Reads the page into FieldDescriptors. Reading never dispatches events: optional demographic
// questions must receive none at all.

export type Blocker = 'captcha' | 'account' | 'sign_in';
export interface Scanned {
  fields: FieldDescriptor[];
  blockers: Blocker[]; // things on the page left to me (hard rule 5)
  els: Map<string, Element>; // id → control (radio/checkbox groups: first member; split dates and phones: their group)
}

type Ctl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const SKIP_INPUT = new Set(['hidden', 'submit', 'button', 'reset', 'image']);
const PLACEHOLDER = /^(select|choose|please select|--)/i;
const PART = /^(month|year|day|mm|yyyy|yy|dd)\b/i;

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

// Text of a node without the form controls inside it (a <select> inside a <label> would add its options).
// Read in place: cloning would run the page's custom-element code and start image loads.
const SKIP_TEXT = 'select, option, input, textarea, [role=listbox], script, style';
function textOf(node: Node): string {
  const doc = node.ownerDocument ?? (node as Document);
  const walk = doc.createTreeWalker(node, NodeFilter.SHOW_TEXT, {
    acceptNode: (t) => (t.parentElement?.closest(SKIP_TEXT) && node.contains(t.parentElement.closest(SKIP_TEXT)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  let out = '';
  for (let t = walk.nextNode(); t; t = walk.nextNode()) out += `${t.textContent} `;
  return clean(out);
}

const rootOf = (el: Element) => el.getRootNode() as Document | ShadowRoot;
const byId = (el: Element, id: string) => rootOf(el).getElementById?.(id) ?? el.ownerDocument.getElementById(id);

// A component's shadow root, closed ones too: Chrome lets extension scripts open those (chrome.dom). Uploaders
// built as web components (SmartRecruiters' spl-dropzone) keep their file box in there.
type DomApi = { openOrClosedShadowRoot?: (el: HTMLElement) => ShadowRoot | null };
const domApi = (globalThis as { chrome?: { dom?: DomApi } }).chrome?.dom;
export function shadowOf(el: Element): ShadowRoot | null {
  if (el.shadowRoot) return el.shadowRoot;
  if (!domApi?.openOrClosedShadowRoot || !el.localName.includes('-')) return null;
  try {
    return domApi.openOrClosedShadowRoot(el as HTMLElement);
  } catch {
    return null;
  }
}

// All elements, descending into shadow roots.
export function deepAll(root: Document | ShadowRoot | Element): Element[] {
  const out: Element[] = [];
  for (const el of root.querySelectorAll('*')) {
    out.push(el);
    const sr = shadowOf(el);
    if (sr) out.push(...deepAll(sr));
  }
  return out;
}
// The page's text including what components keep in their shadow roots (an uploader's file name).
export function deepText(root: Document | ShadowRoot | Element): string {
  let t = root.textContent ?? '';
  for (const el of root.querySelectorAll('*')) {
    const sr = shadowOf(el);
    if (sr) t += ' ' + deepText(sr);
  }
  return t;
}
// The next element up, stepping out of a shadow root to its host.
const up = (n: Element): Element | null => n.parentElement ?? ((n.getRootNode() as ShadowRoot).host ?? null);

export function visible(el: Element): boolean {
  const h = el as HTMLElement;
  if (h.closest('[aria-hidden="true"], [hidden], [inert]')) return false;
  // Choices and file inputs are often styled invisible on purpose (their label is shown); text-like
  // controls that are transparent or 1px clipped are honeypots.
  // react-select also hides its input (opacity 0) behind the chosen value.
  const styled = h instanceof HTMLInputElement && (/^(radio|checkbox|file)$/.test(h.type) || h.getAttribute('role') === 'combobox');
  if (typeof h.checkVisibility === 'function' && !h.checkVisibility({ opacityProperty: !styled, visibilityProperty: true })) return false;
  // Typeahead inputs shrink to their text (react-select): judge them by their box instead.
  const r = (h.getAttribute('role') === 'combobox' && h instanceof HTMLInputElement ? h.parentElement ?? h : h).getBoundingClientRect();
  if (styled ? r.width < 1 || r.height < 1 : r.width <= 2 || r.height <= 2) return false;
  // Offscreen tricks are a common honeypot.
  return r.right > 0 && r.bottom > -h.ownerDocument.documentElement.scrollHeight && r.left < (h.ownerDocument.defaultView?.innerWidth ?? 1e6) + 1;
}

// Label order from the form-filling skill.
export function labelOf(el: Element, group?: Element): string {
  const target = group ?? el;
  // A box inside a component labelled on the outside (<spl-input label="First name">).
  const host = (el.getRootNode() as ShadowRoot).host;
  const hostLabel = !group && host?.localName.includes('-') ? clean(host.getAttribute('label') ?? host.getAttribute('aria-label')) : '';
  if (hostLabel && !el.getAttribute('aria-labelledby') && !(el.id && rootOf(el).querySelector(`label[for="${CSS.escape(el.id)}"]`))) return hostLabel;
  const lb = target.getAttribute('aria-labelledby');
  if (lb) {
    const t = clean(lb.split(/\s+/).map((id) => byId(target, id)).filter(Boolean).map((n) => textOf(n!)).join(' '));
    if (t) return t;
  }
  // A listbox button's aria-label repeats its current value ("Country United States Required").
  if (!group && el.getAttribute('aria-haspopup') === 'listbox') {
    const forLabel = el.id ? rootOf(el).querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
    if (forLabel && textOf(forLabel)) return textOf(forLabel);
    const legend = el.closest('fieldset')?.querySelector(':scope > legend');
    if (legend && textOf(legend)) return textOf(legend);
    const own = clean(el.textContent);
    const rest = clean((el.getAttribute('aria-label') ?? '').replace(own, '').replace(/\brequired\b/i, ''));
    if (rest) return rest;
  }
  const al = clean(target.getAttribute('aria-label'));
  // A bare part ("Year") inside a labelled fieldset: "To (Actual or Expected) Year".
  if (al && PART.test(al) && al.split(/\s+/).length === 1) {
    const legend = target.closest('fieldset')?.querySelector(':scope > legend');
    if (legend && textOf(legend)) return `${textOf(legend)} ${al}`;
  }
  if (al) return al;
  // The question's <label for> names the group's id, and each choice is <id>_yes / <id>_no.
  if (group && el.id) {
    const base = el.id.replace(/[_-][^_-]+$/, '');
    const q = base !== el.id ? rootOf(el).querySelector(`label[for="${CSS.escape(base)}"]`) : null;
    if (q && textOf(q)) return textOf(q);
  }
  if (group?.tagName === 'FIELDSET') {
    const legend = group.querySelector(':scope > legend');
    if (legend) return textOf(legend);
    // No legend: a leading <label> that names no choice is the question.
    const lead = group.querySelector(':scope > label');
    const own = lead?.getAttribute('for');
    if (lead && textOf(lead) && !(own && group.querySelector(`#${CSS.escape(own)}[type=radio], #${CSS.escape(own)}[type=checkbox]`))) return textOf(lead);
  }
  if (group && group.tagName !== 'FIELDSET') {
    // Choice groups without a legend: the question is the text just before the choices.
    for (let p = group.previousElementSibling; p; p = p.previousElementSibling) if (textOf(p)) return textOf(p);
    const rest = group.parentElement && clean(textOf(group.parentElement).replace(textOf(group), ''));
    if (rest) return rest;
  }
  if (!group && el.id) {
    const forLabel = rootOf(el).querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (forLabel && textOf(forLabel)) return textOf(forLabel);
  }
  if (!group) {
    const wrap = el.closest('label');
    if (wrap && textOf(wrap)) return textOf(wrap);
  }
  const fs = target.closest('fieldset');
  const legend = fs?.querySelector(':scope > legend');
  if (legend && (group || fs!.querySelectorAll('input, select, textarea').length === 1)) return textOf(legend);
  // Nearest small question container.
  let n: Element | null = target.parentElement;
  for (let i = 0; n && i < 3; i++, n = n.parentElement) {
    const t = textOf(n);
    if (t && t.length <= 200) return t;
  }
  return clean((el as HTMLInputElement).placeholder);
}

function sectionOf(el: Element, own?: Element): string | undefined {
  for (let n: Element | null = own ?? el; n; n = n.parentElement ?? ((n.getRootNode() as ShadowRoot).host ?? null)) {
    if (n.tagName === 'FIELDSET' && n !== own) {
      const legend = n.querySelector(':scope > legend');
      if (legend) return textOf(legend);
    }
    for (let s = n.previousElementSibling; s; s = s.previousElementSibling) {
      if (/^H[1-6]$/.test(s.tagName) || s.getAttribute('role') === 'heading') return textOf(s);
      const inner = s.querySelectorAll('h1, h2, h3, h4, h5, h6, [role=heading]');
      if (inner.length) return textOf(inner[inner.length - 1]!);
    }
  }
  return undefined;
}

const marked = (raw: string) => /\*|\(required\)/i.test(raw);
// Required as the page marks it: the control, or its question's label styled required (Ashby: class "_required_x").
const REQ_CLASS = /(^|[\s_-])required([\s_-]|$)/i;
const isReq = (el: Element) => {
  if ((el as Ctl).required === true || el.getAttribute('aria-required') === 'true') return true;
  const entry = el.closest('fieldset, [class*=fieldEntry], [class*=field-entry], [data-field-path]');
  const q = entry?.querySelector(':scope > label, :scope > legend, :scope > div > label, :scope > fieldset > label');
  return !!q && REQ_CLASS.test(q.className);
};

const optionText = (o: HTMLOptionElement) => clean(o.textContent);

function choiceLabel(input: HTMLInputElement): string {
  const forLabel = input.id ? rootOf(input).querySelector(`label[for="${CSS.escape(input.id)}"]`) : null;
  return textOf(forLabel ?? input.closest('label') ?? input.parentElement!) || input.value;
}

export function readValue(el: Element, type: ControlType): string | string[] | null {
  if (isAriaChoice(el) && (type === 'radio' || type === 'checkbox')) {
    const members = ariaChoices(el);
    if (type === 'radio' || members.length > 1) {
      const on = members.filter(ariaOn).map(ariaText);
      return type === 'radio' ? (on[0] ?? null) : on;
    }
    return ariaOn(el) ? 'checked' : null;
  }
  switch (type) {
    case 'radio': {
      if (el instanceof HTMLButtonElement) return clean(toggleButtons(el).find((b) => b.getAttribute('aria-pressed') === 'true')?.textContent) || null;
      const name = (el as HTMLInputElement).name;
      const checked = [...rootOf(el).querySelectorAll<HTMLInputElement>(`input[type=radio][name="${CSS.escape(name)}"]`)].find((r) => r.checked);
      return checked ? choiceLabel(checked) : null;
    }
    case 'checkbox': {
      const input = el as HTMLInputElement;
      const group = checkboxGroup(input, input.name ? [...rootOf(el).querySelectorAll<HTMLInputElement>(`input[type=checkbox][name="${CSS.escape(input.name)}"]`)] : [input]);
      if (group.length > 1) return group.filter((c) => c.checked).map(choiceLabel);
      return input.checked ? 'checked' : null;
    }
    case 'select':
    case 'multiselect': {
      const s = el as HTMLSelectElement;
      const picked = [...s.selectedOptions].filter((o) => o.value !== '' || !PLACEHOLDER.test(optionText(o))).map(optionText);
      return type === 'multiselect' ? picked : (picked[0] ?? null);
    }
    case 'combobox': {
      const t = el instanceof HTMLInputElement ? el.value || chosenValue(el) : clean(el.textContent);
      return t && !PLACEHOLDER.test(t) ? t : null;
    }
    case 'typeahead': {
      const chosen = selectedList(el);
      if (chosen) return chosen.length ? chosen.join(', ') : null;
      return (el as HTMLInputElement).value || chosenValue(el) || null;
    }
    case 'richtext':
      return clean(el.textContent) || null;
    case 'file':
      return (el as HTMLInputElement).files?.[0]?.name ?? null;
    case 'date_split': {
      const parts = [...el.querySelectorAll('input, select')].map((c) => (c as Ctl).value).filter(Boolean);
      return parts.length ? parts.join(' ') : null;
    }
    default:
      return (el as Ctl).value || null;
  }
}

// react-select shows the chosen option in a "single-value" element and leaves its input empty.
function chosenValue(el: Element): string {
  for (let n = el.parentElement, i = 0; n && i < 4; n = n.parentElement, i++) {
    const v = n.querySelector('[class*="single-value" i], [class*="singleValue"]');
    if (v) return clean(v.textContent);
  }
  return '';
}

// A search box that keeps the chosen items in a list beside it (multi-select pickers).
function selectedList(el: Element): string[] | null {
  for (let n = el.parentElement, i = 0; n && i < 3; n = n.parentElement, i++) {
    const list = n.querySelector('[role=listbox][aria-label*="selected" i]');
    if (list) {
      const items = list.querySelectorAll('[role=option]').length ? list.querySelectorAll('[role=option]') : list.querySelectorAll(':scope > li');
      return [...new Set([...items].map((li) => clean(li.textContent)).filter(Boolean))];
    }
  }
  return null;
}

const DATE_FORMAT = /\b(MM|DD)[/.-](DD|MM)[/.-](YYYY|YY)\b|\bYYYY[/.-]MM[/.-]DD\b/i;

// "Select…", "Choose an option"; not "Pick date…" (a date box takes typed text).
const PICKER = /^\s*(select|choose|pick|start typing)\b(?!.*\b(date|day|time|month|year)s?\b)/i;

// Checkboxes and radio choices a site draws itself (<div role="checkbox" aria-checked>): their group and words.
export const isAriaChoice = (el: Element) => !(el instanceof HTMLInputElement) && /^(radio|checkbox|switch)$/.test(el.getAttribute('role') ?? '');
export function ariaChoices(el: Element): HTMLElement[] {
  const role = el.getAttribute('role') === 'radio' ? 'radio' : 'checkbox';
  const group = el.closest(role === 'radio' ? '[role=radiogroup], [role=group], fieldset' : '[role=group], fieldset') ?? (role === 'radio' ? el.parentElement?.parentElement : null);
  const members = group ? [...group.querySelectorAll<HTMLElement>(`[role=${role}]${role === 'checkbox' ? ', [role=switch]' : ''}`)].filter((m) => !(m instanceof HTMLInputElement)) : [];
  return members.length > 1 ? members : [el as HTMLElement];
}
export function ariaText(el: Element): string {
  const by = el.getAttribute('aria-labelledby');
  const named = by ? clean(by.split(/\s+/).map((id) => byId(el, id)?.textContent ?? '').join(' ')) : '';
  const forLabel = el.id ? rootOf(el).querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
  return named || clean(el.getAttribute('aria-label')) || clean(el.textContent) || (forLabel ? textOf(forLabel) : '') || clean(el.nextElementSibling?.textContent);
}
const ariaOn = (el: Element) => el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-pressed') === 'true';

function controlType(el: Element): ControlType | null {
  const role = el.getAttribute('role');
  if (el instanceof HTMLButtonElement) return el.getAttribute('aria-haspopup') === 'listbox' ? 'combobox' : null;
  if (el instanceof HTMLInputElement) {
    if (SKIP_INPUT.has(el.type)) return null;
    if (role === 'combobox') return /list|both/.test(el.getAttribute('aria-autocomplete') ?? '') ? 'typeahead' : 'combobox';
    // The value box a listbox button keeps beside itself (Workday) is part of that button.
    const prev = el.previousElementSibling;
    if (prev?.getAttribute('aria-haspopup') === 'listbox' && (el.value === '' || el.value === prev.getAttribute('value'))) return null;
    if (role !== 'spinbutton' && el.type !== 'tel' && selectedList(el)) return 'typeahead';
    // Inputs that open a list of choices: pick from it, don't type free text.
    if (/^(text|search|)$/.test(el.getAttribute('type') ?? '') && (el.list || /^(listbox|true|grid|tree)$/.test(el.getAttribute('aria-haspopup') ?? '') || PICKER.test(el.placeholder))) return 'typeahead';
    return ({ radio: 'radio', checkbox: 'checkbox', file: 'file', number: 'number', date: 'date', month: 'date', tel: 'phone' } as Record<string, ControlType>)[el.type] ?? 'text';
  }
  if (el instanceof HTMLSelectElement) return el.multiple ? 'multiselect' : 'select';
  if (el instanceof HTMLTextAreaElement) return 'textarea';
  if (role === 'combobox') return 'combobox';
  const editable = (n: Element | null) => !!n && ['', 'true', 'plaintext-only'].includes(n.getAttribute('contenteditable') ?? 'x');
  if (editable(el) && !editable(el.parentElement?.closest('[contenteditable]') ?? null)) return 'richtext';
  return null;
}

// Yes/No as pressable buttons in one group (Ashby): the buttons of the group this one is in.
export function toggleButtons(el: Element): HTMLButtonElement[] {
  const group = el.closest('[role=group], [role=radiogroup]') ?? el.parentElement;
  return group ? [...group.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')] : [];
}

// Upload boxes are often labelled only "Attach" or "Drop files here": the question is the text around them.
const RESUME_WORD = /\b(resume|résumé|cv)\b/i;
const NOT_DEVICE = /dropbox|google drive|onedrive|one drive|linkedin|indeed|autofill|auto-fill|parse|cover letter|transcript|references?|photo/i;
// "resume" in the box's own or its wrappers' ids, names, classes and test hooks (id="resume", data-test="resume-upload",
// SmartRecruiters' "apply-with-resume-container", whose parse adds my jobs and schools to the form).
const RESUME_MARK = /resume|(^|[-_\s])cv([-_\s]|$)|curriculum/i;
const NOT_RESUME_MARK = /cover|transcript|reference|photo|avatar/i;
// An upload that reads the resume and fills the form from it (adds the job and school entries itself).
export const PARSES_RESUME = /apply-with-resume|autofill|auto-fill|parse-?resume|resume-?parse/i;
export function parsesResume(doc: Document): boolean {
  return deepAll(doc).some((e) => PARSES_RESUME.test(`${e.getAttribute('data-test') ?? ''} ${e.getAttribute('data-testid') ?? ''} ${e.id} ${e.getAttribute('class') ?? ''}`) && deepAll(e).some((x) => x.matches('input[type=file]')) );
}
function resumeMarked(el: Element): boolean {
  for (let n: Element | null = el, i = 0; n && i < 7; n = up(n), i++) {
    const attrs = ['id', 'name', 'class', 'data-test', 'data-testid', 'data-qa', 'data-automation-id', 'aria-label', 'label', 'accept']
      .map((a) => n!.getAttribute(a) ?? '').join(' ');
    if (NOT_RESUME_MARK.test(attrs)) return false;
    if (RESUME_MARK.test(attrs)) return true;
  }
  return false;
}
const GENERIC_UPLOAD = /^(attach|upload|browse|add file|choose files?|select files?|upload (a )?file|(drag and )?drop files? here.*|drag (and|&) drop.*)$/i;
function uploadLabel(el: Element): string | null {
  for (let n = up(el), i = 0; n && i < 5; n = up(n), i++) {
    const inside = deepAll(n);
    if (inside.filter((e) => e.matches('input[type=file]')).length > 1) break; // that far up, it's another box's text too
    if (inside.some((e) => e.matches('input:not([type=file]):not([type=hidden]), select, textarea'))) break; // and other questions' text
    const c = n.cloneNode(true) as Element;
    c.querySelectorAll('button, label, input, p, small, script, style, [aria-hidden=true]').forEach((x) => x.remove());
    // Drop a file name the uploader shows after taking a file ("jordan-river….pdf").
    const t = clean(c.textContent).replace(/\S*(…|\.(pdf|docx?|txt|rtf|png|jpe?g))(?=\s|$)/gi, ' ').replace(/\s*\*\s*/g, ' ').replace(/\s+/g, ' ').trim();
    if (t && !GENERIC_UPLOAD.test(t)) return t.slice(0, 120);
  }
  return null;
}

let counter = 0;
// Stable per element across rescans, so a label that changes after filling ("Resume/CV file.pdf") is the same field.
const ids = new WeakMap<Element, string>();
export const idOf = (el: Element) => ids.get(el) ?? (ids.set(el, `f${++counter}`), ids.get(el)!);

// Same-name checkboxes count as one question only inside one block; repeated sections reuse names.
// Nameless ones are one question when they share a fieldset or group.
// A box that answers for its own block ("I currently work here", "Current role") is never one choice of many,
// even when each job's box sits in one group or shares a name with the others.
const STANDALONE = /\b(currently (work|working|employed|enrolled|attending)|current (role|job|position|employer)|still (work|working)|i work here|to present)\b/i;
export function checkboxGroup(input: HTMLInputElement, sameName: HTMLInputElement[]): HTMLInputElement[] {
  if (STANDALONE.test(choiceLabel(input))) return [input];
  const group = groupOf(input, sameName).filter((m) => m === input || !STANDALONE.test(choiceLabel(m)));
  // The same label twice is a repeated block's own box, not a list of choices.
  const labels = group.map(choiceLabel);
  return group.length > 1 && new Set(labels).size === labels.length ? group : [input];
}
function groupOf(input: HTMLInputElement, sameName: HTMLInputElement[]): HTMLInputElement[] {
  if (input.name) {
    for (let n = input.parentElement, i = 0; n && i < 4; n = n.parentElement, i++) {
      const inside = sameName.filter((m) => n!.contains(m));
      if (inside.length > 1) return inside;
      if (/^(SECTION|FIELDSET|FORM)$/.test(n.tagName)) break;
    }
    return [input];
  }
  const box = input.closest('fieldset, [role=group], [role=grid]');
  const all = box ? [...box.querySelectorAll<HTMLInputElement>('input[type=checkbox]:not([name])')] : [];
  return all.length > 1 ? all : [input];
}

// A code typed one character per box (4 to 8 boxes of maxlength 1): the boxes, in order, or [] for any other input.
export function digitBoxes(el: Element): HTMLInputElement[] {
  const one = (e: Element): e is HTMLInputElement => e instanceof HTMLInputElement && e.maxLength === 1 && /^(text|tel|number|password)$/.test(e.type);
  if (!one(el)) return [];
  let box: Element | null = el.parentElement;
  for (let up = 0; box && up < 3; up++, box = box.parentElement) {
    const boxes = [...box.querySelectorAll('input')].filter(one);
    if (boxes.length >= 4 && boxes.length <= 8) return boxes;
  }
  return [];
}

export function scan(doc: Document, isVisible: (el: Element) => boolean = visible): Scanned {
  const all = deepAll(doc);
  const consumed = new Set<Element>();
  const fields: FieldDescriptor[] = [];
  const els = new Map<string, Element>();
  const seenGroups = new Set<string>();
  const sectionCount = new Map<string, number>();

  const push = (el: Element, type: ControlType, group: Element | undefined, extra: Partial<FieldDescriptor> = {}) => {
    const rawLabel = labelOf(el, group);
    const label = rawLabel.replace(/\s*\*\s*/g, ' ').replace(/\(required\)/i, '').trim();
    const rawSection = sectionOf(el, group);
    // "Work Experience 2" is the second repeat of "Work Experience", whatever came before it.
    const numbered = rawSection?.match(/^(.*\S)\s+(\d{1,2})$/);
    const section = numbered ? numbered[1] : rawSection;
    const key = `${rawSection}|${label}`;
    const counted = sectionCount.get(key) ?? 0; // "Company" in the 2nd experience block
    sectionCount.set(key, counted + 1);
    const repeat = numbered ? Number(numbered[2]) - 1 + counted : counted;
    // A lone box for one part of a date: "Month" by its aria-label, or a label ending in it ("Start date year").
    const part = (el.getAttribute('aria-label') ?? '').trim().toLowerCase().match(/^(year|month|day)$/)?.[1] ?? label.toLowerCase().match(/\b(year|month|day)\s*\*?$/)?.[1] ?? '';
    const required: Required = /\(optional\)/i.test(rawLabel) ? 'no' : marked(rawLabel) || isReq(group ?? el) ? 'yes' : 'unknown';
    const id = idOf(group ?? el);
    els.set(id, group && (type === 'date_split' || type === 'phone') ? group : el);
    fields.push({
      id,
      frameId: 0, // set by the worker from the sender
      label,
      section,
      type,
      required,
      currentValue: readValue(group && type === 'date_split' ? group : el, type),
      autocomplete: el.getAttribute('autocomplete') ?? undefined,
      ...(repeat ? { repeatIndex: repeat } : {}),
      ...(type !== 'date_split' && /^(year|month|day)$/.test(part) ? { datePart: part as 'year' | 'month' | 'day' } : {}),
      ...((el as HTMLInputElement).maxLength > 0 ? { maxLength: (el as HTMLInputElement).maxLength } : {}),
      ...(DATE_FORMAT.test((el as HTMLInputElement).placeholder ?? '') ? { dateFormat: (el as HTMLInputElement).placeholder.match(DATE_FORMAT)![0].toUpperCase() } : {}),
      // Hard rule 5 by control type, not label: any password input is left to me.
      ...(el instanceof HTMLInputElement && el.type === 'password' ? { hint: { field: 'password', confidence: 1, source: 'adapter' as const, evidence: 'password input' } } : {}),
      ...extra,
    });
  };

  // A group of 2+ pressable buttons is one single-choice question; its hidden checkbox is Ashby's own state.
  for (const g of all.filter((e) => e.matches('[role=group], [role=radiogroup]'))) {
    const btns = [...g.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')];
    if (btns.length < 2 || btns.some((b) => b.type === 'submit') || !btns.some(isVisible)) continue;
    g.querySelectorAll('input').forEach((i) => consumed.add(i));
    push(btns[0]!, 'radio', g, { options: btns.map((b) => clean(b.textContent)) });
  }

  // Split dates and phones-with-country-code are one question each.
  for (const g of all.filter((e) => e.matches('fieldset, [role=group]'))) {
    const ctls = [...g.querySelectorAll('input:not([type=hidden]), select')].filter((c) => !consumed.has(c));
    if (ctls.length < 2 || !ctls.some(isVisible)) continue;
    if (ctls.every((c) => PART.test(c.getAttribute('aria-label') ?? '') || PART.test(labelOf(c)))) {
      ctls.forEach((c) => consumed.add(c));
      // Workday labels the group "current value is 9/2026"; the question is the fieldset's legend.
      const legend = g.tagName !== 'FIELDSET' ? g.closest('fieldset')?.querySelector(':scope > legend') : null;
      push(ctls[0]!, 'date_split', g, legend && textOf(legend) ? { label: textOf(legend).replace(/\s*\*\s*/g, ' ').trim() } : {});
    } else {
      const tel = ctls.find((c) => c instanceof HTMLInputElement && c.type === 'tel');
      const code = ctls.find((c) => c instanceof HTMLSelectElement && [...c.options].filter((o) => /\+\d/.test(o.text)).length >= 2);
      if (tel && code && ctls.length === 2) {
        ctls.forEach((c) => consumed.add(c));
        push(tel, 'phone', g);
      }
    }
  }

  // Code boxes, one character each: one question, labelled by the group or the text around it.
  for (const el of all) {
    const boxes = consumed.has(el) ? [] : digitBoxes(el);
    if (boxes[0] !== el || !boxes.some(isVisible)) continue;
    boxes.forEach((b) => consumed.add(b));
    const holder = boxes[0].closest('[role=group], fieldset') ?? boxes[0].parentElement?.parentElement ?? undefined;
    const own = holder ? labelOf(boxes[0], holder) : '';
    const near = (holder?.previousElementSibling?.textContent ?? '').trim();
    push(boxes[0], 'text', undefined, { label: own && !/digit|character|^\W*\d*\W*$/i.test(own) ? own : /code|otp|verif/i.test(near) ? near.slice(0, 200) : 'Verification code' });
  }

  for (const el of all) {
    if (consumed.has(el)) continue;
    if (isAriaChoice(el)) {
      if (!isVisible(el) || el.getAttribute('aria-disabled') === 'true') continue;
      const members = ariaChoices(el);
      members.forEach((m) => consumed.add(m));
      const type: ControlType = el.getAttribute('role') === 'radio' ? 'radio' : 'checkbox';
      if (members.length > 1 || type === 'radio') {
        const group = el.closest('[role=radiogroup], [role=group], fieldset') ?? members[0]!.parentElement?.parentElement ?? undefined;
        push(members[0]!, type, group ?? undefined, { options: members.map(ariaText) });
      } else push(el, 'checkbox', undefined, ariaText(el) ? { label: ariaText(el) } : {});
      continue;
    }
    const type = controlType(el);
    if (!type) continue;
    const input = el as HTMLInputElement;
    if (type === 'radio' || type === 'checkbox') {
      let members = input.name ? [...rootOf(el).querySelectorAll<HTMLInputElement>(`input[type=${type}][name="${CSS.escape(input.name)}"]`)] : [input];
      if (type === 'checkbox') members = checkboxGroup(input, members);
      const visibleChoice = (c: HTMLInputElement) => isVisible(c) || isVisible(c.closest('label') ?? c);
      if (!members.some(visibleChoice)) continue;
      if (members.length > 1 || type === 'radio') {
        const gkey = `${type}:${input.name || idOf(members[0]!)}`;
        if (seenGroups.has(gkey)) continue;
        seenGroups.add(gkey);
        // The question is the group's label, not the first choice's.
        members.forEach((m) => m !== el && consumed.add(m));
        let group: Element | null = el.closest('fieldset, [role=radiogroup], [role=group]');
        // A nameless inner fieldset (a grid of choices) takes the question from the fieldset around it.
        while (group?.tagName === 'FIELDSET' && !group.querySelector(':scope > legend') && group.parentElement?.closest('fieldset')) group = group.parentElement.closest('fieldset');
        if (!group) for (group = el.parentElement; group && !members.every((m) => group!.contains(m)); group = group.parentElement);
        const required = members.some(isReq);
        push(el, type, group ?? undefined, {
          options: members.map(choiceLabel),
          ...(required ? { required: 'yes' as Required } : {}),
        });
        continue;
      }
      push(el, type, undefined);
      continue;
    }
    if (type === 'file') {
      // Uploaders hide their file box, sometimes inside a hidden wrapper away from the visible button.
      const shownNear = () => { for (let n = el.parentElement, i = 0; n && i < 5; n = n.parentElement, i++) if (isVisible(n)) return true; return false; };
      // Jobvite: the file box sits in a hidden "Attachment Options" pop-up (labelled "File") opened by "Select".
      const menu = el.closest('[role=dialog]');
      if (menu && /attach|upload/i.test(menu.getAttribute('aria-label') ?? '') && RESUME_WORD.test(menu.textContent ?? '') && !/cover letter|transcript|references/i.test(menu.textContent ?? '')) {
        push(el, type, undefined, { label: 'Resume/CV' });
        continue;
      }
      if (!isVisible(el) && !isVisible(el.closest('label') ?? el.parentElement ?? el) && !shownNear()) continue;
      const own = labelOf(el, undefined);
      const near = !own || GENERIC_UPLOAD.test(own) ? uploadLabel(el) : null;
      const said = near ?? own;
      // Labelled only "Drag & drop or browse", but built as the resume box.
      if (!RESUME_WORD.test(said) && !/cover|transcript|reference/i.test(said) && resumeMarked(el)) {
        push(el, type, undefined, { label: 'Resume/CV' });
        continue;
      }
      if (near) {
        push(el, type, undefined, { label: near });
        continue;
      }
    } else if (!isVisible(el)) continue;
    const options =
      el instanceof HTMLSelectElement
        ? [...el.options].map(optionText).filter((t) => t && !PLACEHOLDER.test(t))
        : el instanceof HTMLInputElement && el.list
          ? [...el.list.options].map((o) => o.value).filter(Boolean)
        : type === 'combobox'
          ? [...(byId(el, el.getAttribute('aria-controls') ?? '')?.querySelectorAll('[role=option]') ?? [])].map((o) => clean(o.textContent))
          : undefined;
    push(el, type, undefined, options && options.length ? { options } : {});
  }

  // No file box for the resume, only a button that makes one when clicked ("Upload Resume", or "Upload" under a
  // Resume heading): the button stands in for it, and the worker catches the picker it opens (like Simplify).
  if (!fields.some((f) => f.type === 'file' && RESUME_WORD.test(f.label))) {
    for (const b of all) {
      if (!b.matches('button, [role=button], a[href^="#"], a[href^="javascript:"]') || !isVisible(b)) continue;
      const text = clean(b.textContent);
      if (text.length > 60 || !/\b(upload|attach|add|select|choose|browse)\b/i.test(text) || NOT_DEVICE.test(text)) continue;
      if (b instanceof HTMLButtonElement && b.type === 'submit') continue;
      if (b.parentElement?.parentElement?.querySelector('input[type=file]')) continue; // its own box was handled above
      const label = RESUME_WORD.test(text) ? text : uploadLabel(b);
      if (!label || !RESUME_WORD.test(label)) continue;
      push(b, 'file', undefined, { label: RESUME_WORD.test(text) ? text : `Resume ${text}`.trim(), viaButton: true });
      break;
    }
  }

  // The only upload on the page, labelled by nothing but "Attach" or "Drop files here", next to fields of an
  // application: almost always the resume. Filled for me to check, never silently.
  const uploads = fields.filter((f) => f.type === 'file');
  if (uploads.length === 1 && !uploads[0]!.hint && !RESUME_WORD.test(uploads[0]!.label) && !/cover|transcript|reference|photo|portfolio|writing|sample|letter|certificate|id\b/i.test(`${uploads[0]!.label} ${uploads[0]!.section ?? ''}`) && fields.some((f) => /\b(e-?mail|first name|last name|full name|name)\b/i.test(f.label)))
    uploads[0]!.hint = RESUME_WORD.test(uploads[0]!.section ?? '')
      ? { field: 'resume_file', confidence: 0.95, source: 'adapter', evidence: `the upload under “${uploads[0]!.section}”` }
      : { field: 'resume_file', confidence: 0.8, source: 'adapter', evidence: 'the only upload on this application page' };

  // A form that marks some fields of a kind required means unmarked ones of that kind are optional; otherwise we
  // can't tell (some sites mark their checkboxes but none of their Yes/No questions, which they still require).
  const markedTypes = new Set(fields.filter((f) => f.required === 'yes').map((f) => f.type));
  for (const f of fields) if (f.required === 'unknown' && markedTypes.has(f.type)) f.required = 'no';
  const found = blockers(all, isVisible);
  // "Sign in with Google / Apple / email" and nothing to fill but an email: a sign-in page, left to me.
  const social = all.some((e) => e.matches('button, [role=button], a') && isVisible(e) && /^\s*sign in with (email|google|apple|linkedin|facebook|microsoft)\b/i.test(e.textContent ?? ''));
  if (social && !found.includes('sign_in') && !fields.some((f) => !/\b(e-?mail|password)\b/i.test(f.label))) found.push('sign_in');
  return { fields, els, blockers: found };
}

const CAPTCHA = 'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], iframe[src*="challenges.cloudflare"], iframe[title*="captcha" i], .g-recaptcha, .h-captcha, .cf-turnstile, [data-sitekey]';
function blockers(all: Element[], isVisible: (el: Element) => boolean): Blocker[] {
  const out: Blocker[] = [];
  // Only a CAPTCHA I can see stops the run: invisible reCAPTCHA (a parked badge, a hidden challenge) loads on
  // every Greenhouse and Ashby form and only matters at submit, which is mine anyway.
  const passive = (e: Element) => !!e.closest('.grecaptcha-badge') || /[?&]size=invisible\b/.test(e.getAttribute('src') ?? '');
  if (all.some((e) => e.matches(CAPTCHA) && !passive(e) && isVisible(e))) out.push('captcha');
  const pw = all.filter((e) => e instanceof HTMLInputElement && e.type === 'password' && isVisible(e));
  if (pw.length >= 2 || pw.some((e) => /create|confirm|re-?enter|verify/i.test(labelOf(e)))) out.push('account');
  else if (pw.length && all.some((e) => e.matches('button, input[type=submit], [role=button], a') && /^\s*(sign|log) ?in\b/i.test((e as HTMLInputElement).value || e.textContent || ''))) out.push('sign_in');
  return out;
}
