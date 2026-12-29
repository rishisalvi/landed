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

// All elements, descending into open shadow roots.
function deepAll(root: Document | ShadowRoot | Element): Element[] {
  const out: Element[] = [];
  for (const el of root.querySelectorAll('*')) {
    out.push(el);
    if (el.shadowRoot) out.push(...deepAll(el.shadowRoot));
  }
  return out;
}

export function visible(el: Element): boolean {
  const h = el as HTMLElement;
  if (h.closest('[aria-hidden="true"], [hidden], [inert]')) return false;
  // Choices and file inputs are often styled invisible on purpose (their label is shown); text-like
  // controls that are transparent or 1px clipped are honeypots.
  const styled = h instanceof HTMLInputElement && /^(radio|checkbox|file)$/.test(h.type);
  if (typeof h.checkVisibility === 'function' && !h.checkVisibility({ opacityProperty: !styled, visibilityProperty: true })) return false;
  const r = h.getBoundingClientRect();
  if (styled ? r.width < 1 || r.height < 1 : r.width <= 2 || r.height <= 2) return false;
  // Offscreen tricks are a common honeypot.
  return r.right > 0 && r.bottom > -h.ownerDocument.documentElement.scrollHeight && r.left < (h.ownerDocument.defaultView?.innerWidth ?? 1e6) + 1;
}

// Label order from the form-filling skill.
export function labelOf(el: Element, group?: Element): string {
  const target = group ?? el;
  const lb = target.getAttribute('aria-labelledby');
  if (lb) {
    const t = clean(lb.split(/\s+/).map((id) => byId(target, id)).filter(Boolean).map((n) => textOf(n!)).join(' '));
    if (t) return t;
  }
  const al = clean(target.getAttribute('aria-label'));
  if (al) return al;
  if (group?.tagName === 'FIELDSET') {
    const legend = group.querySelector(':scope > legend');
    if (legend) return textOf(legend);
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
const isReq = (el: Element) => (el as Ctl).required === true || el.getAttribute('aria-required') === 'true';

const optionText = (o: HTMLOptionElement) => clean(o.textContent);

function choiceLabel(input: HTMLInputElement): string {
  const forLabel = input.id ? rootOf(input).querySelector(`label[for="${CSS.escape(input.id)}"]`) : null;
  return textOf(forLabel ?? input.closest('label') ?? input.parentElement!) || input.value;
}

export function readValue(el: Element, type: ControlType): string | string[] | null {
  switch (type) {
    case 'radio': {
      const name = (el as HTMLInputElement).name;
      const checked = [...rootOf(el).querySelectorAll<HTMLInputElement>(`input[type=radio][name="${CSS.escape(name)}"]`)].find((r) => r.checked);
      return checked ? choiceLabel(checked) : null;
    }
    case 'checkbox': {
      const input = el as HTMLInputElement;
      const group = input.name ? [...rootOf(el).querySelectorAll<HTMLInputElement>(`input[type=checkbox][name="${CSS.escape(input.name)}"]`)] : [input];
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
      const t = el instanceof HTMLInputElement ? el.value : clean(el.textContent);
      return t && !PLACEHOLDER.test(t) ? t : null;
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

function controlType(el: Element): ControlType | null {
  const role = el.getAttribute('role');
  if (el instanceof HTMLInputElement) {
    if (SKIP_INPUT.has(el.type)) return null;
    if (role === 'combobox') return /list|both/.test(el.getAttribute('aria-autocomplete') ?? '') ? 'typeahead' : 'combobox';
    return ({ radio: 'radio', checkbox: 'checkbox', file: 'file', number: 'number', date: 'date', month: 'date', tel: 'phone' } as Record<string, ControlType>)[el.type] ?? 'text';
  }
  if (el instanceof HTMLSelectElement) return el.multiple ? 'multiselect' : 'select';
  if (el instanceof HTMLTextAreaElement) return 'textarea';
  if (role === 'combobox') return 'combobox';
  const editable = (n: Element | null) => !!n && ['', 'true', 'plaintext-only'].includes(n.getAttribute('contenteditable') ?? 'x');
  if (editable(el) && !editable(el.parentElement?.closest('[contenteditable]') ?? null)) return 'richtext';
  return null;
}

let counter = 0;
// Stable per element across rescans, so a label that changes after filling ("Resume/CV file.pdf") is the same field.
const ids = new WeakMap<Element, string>();
export const idOf = (el: Element) => ids.get(el) ?? (ids.set(el, `f${++counter}`), ids.get(el)!);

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
    const section = sectionOf(el, group);
    const key = `${section}|${label}`;
    const repeat = sectionCount.get(key) ?? 0; // "Company" in the 2nd experience block
    sectionCount.set(key, repeat + 1);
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
      ...((el as HTMLInputElement).maxLength > 0 ? { maxLength: (el as HTMLInputElement).maxLength } : {}),
      // Hard rule 5 by control type, not label: any password input is left to me.
      ...(el instanceof HTMLInputElement && el.type === 'password' ? { hint: { field: 'password', confidence: 1, source: 'adapter' as const, evidence: 'password input' } } : {}),
      ...extra,
    });
  };

  // Split dates and phones-with-country-code are one question each.
  for (const g of all.filter((e) => e.matches('fieldset, [role=group]'))) {
    const ctls = [...g.querySelectorAll('input:not([type=hidden]), select')].filter((c) => !consumed.has(c));
    if (ctls.length < 2 || !ctls.some(isVisible)) continue;
    if (ctls.every((c) => PART.test(labelOf(c)))) {
      ctls.forEach((c) => consumed.add(c));
      push(ctls[0]!, 'date_split', g);
    } else {
      const tel = ctls.find((c) => c instanceof HTMLInputElement && c.type === 'tel');
      const code = ctls.find((c) => c instanceof HTMLSelectElement && [...c.options].filter((o) => /\+\d/.test(o.text)).length >= 2);
      if (tel && code && ctls.length === 2) {
        ctls.forEach((c) => consumed.add(c));
        push(tel, 'phone', g);
      }
    }
  }

  for (const el of all) {
    if (consumed.has(el)) continue;
    const type = controlType(el);
    if (!type) continue;
    const input = el as HTMLInputElement;
    if (type === 'radio' || type === 'checkbox') {
      const members = input.name ? [...rootOf(el).querySelectorAll<HTMLInputElement>(`input[type=${type}][name="${CSS.escape(input.name)}"]`)] : [input];
      const visibleChoice = (c: HTMLInputElement) => isVisible(c) || isVisible(c.closest('label') ?? c);
      if (!members.some(visibleChoice)) continue;
      if (members.length > 1 || type === 'radio') {
        const gkey = `${type}:${input.name}`;
        if (seenGroups.has(gkey)) continue;
        seenGroups.add(gkey);
        // The question is the group's label, not the first choice's.
        let group: Element | null = el.closest('fieldset, [role=radiogroup], [role=group]');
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
      if (!isVisible(el) && !isVisible(el.closest('label') ?? el.parentElement ?? el)) continue;
    } else if (!isVisible(el)) continue;
    const options =
      el instanceof HTMLSelectElement
        ? [...el.options].map(optionText).filter((t) => t && !PLACEHOLDER.test(t))
        : type === 'combobox'
          ? [...(byId(el, el.getAttribute('aria-controls') ?? '')?.querySelectorAll('[role=option]') ?? [])].map((o) => clean(o.textContent))
          : undefined;
    push(el, type, undefined, options && options.length ? { options } : {});
  }

  // A form that marks some fields required means unmarked ones are optional; otherwise we can't tell.
  if (fields.some((f) => f.required === 'yes')) for (const f of fields) if (f.required === 'unknown') f.required = 'no';
  return { fields, els, blockers: blockers(all, isVisible) };
}

const CAPTCHA = 'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], iframe[src*="challenges.cloudflare"], iframe[title*="captcha" i], .g-recaptcha, .h-captcha, .cf-turnstile, [data-sitekey]';
function blockers(all: Element[], isVisible: (el: Element) => boolean): Blocker[] {
  const out: Blocker[] = [];
  if (all.some((e) => e.matches(CAPTCHA))) out.push('captcha');
  const pw = all.filter((e) => e instanceof HTMLInputElement && e.type === 'password' && isVisible(e));
  if (pw.length >= 2 || pw.some((e) => /create|confirm|re-?enter|verify/i.test(labelOf(e)))) out.push('account');
  else if (pw.length && all.some((e) => e.matches('button, input[type=submit], [role=button], a') && /^\s*(sign|log) ?in\b/i.test((e as HTMLInputElement).value || e.textContent || ''))) out.push('sign_in');
  return out;
}
