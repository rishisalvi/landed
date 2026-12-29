import { beforeEach, describe, expect, it } from 'vitest';
import { fillOne, isSubmitLike, safeClick } from '@/engine/fill';
import { scan } from '@/engine/scan';

// jsdom has no layout, so visibility is stubbed: [hidden] and .offscreen count as invisible.
const vis = (el: Element) => !el.closest('[hidden], .offscreen');
const page = (html: string) => {
  document.body.innerHTML = html;
  return scan(document, vis);
};
const byLabel = (s: ReturnType<typeof scan>, label: string) => {
  const f = s.fields.find((x) => x.label === label);
  if (!f) throw new Error(`no field "${label}" in ${s.fields.map((x) => x.label).join(' | ')}`);
  return { f, el: s.els.get(f.id)! };
};

beforeEach(() => (document.body.innerHTML = ''));

describe('scan', () => {
  it('labels: for=, wrapping label, aria-labelledby, legend for groups; strips the required star', () => {
    const s = page(`
      <h2>Personal</h2>
      <label for="a">First name *</label><input id="a">
      <label>Email <input id="b" type="email"></label>
      <span id="l">Phone number</span><input aria-labelledby="l" type="text">
      <fieldset><legend>Are you authorized to work in the US?</legend>
        <label><input type="radio" name="auth" value="1" required> Yes</label>
        <label><input type="radio" name="auth" value="0"> No</label>
      </fieldset>`);
    expect(s.fields.map((f) => [f.label, f.type, f.required, f.section])).toEqual([
      ['First name', 'text', 'yes', 'Personal'],
      ['Email', 'text', 'no', 'Personal'],
      ['Phone number', 'text', 'no', 'Personal'],
      ['Are you authorized to work in the US?', 'radio', 'yes', 'Personal'],
    ]);
    expect(byLabel(s, 'Are you authorized to work in the US?').f.options).toEqual(['Yes', 'No']);
  });

  it('skips hidden inputs, invisible honeypots and submit buttons; reads current values', () => {
    const s = page(`
      <label>Name <input value="Pre-filled"></label>
      <div class="offscreen"><label>Website <input name="website"></label></div>
      <input type="hidden" name="token" value="x">
      <div hidden><label>GPA <input></label></div>
      <button type="submit">Submit</button>`);
    expect(s.fields.map((f) => [f.label, f.currentValue])).toEqual([['Name', 'Pre-filled']]);
  });

  it('a select label does not include its options; placeholder options are not options', () => {
    const s = page(`<label>Degree <select><option value="">Select...</option><option>B.S.</option><option>M.S.</option></select></label>`);
    expect(s.fields[0]).toMatchObject({ label: 'Degree', type: 'select', options: ['B.S.', 'M.S.'], currentValue: null });
  });

  it('groups split dates and phone-with-country-code into one question each', () => {
    const s = page(`
      <fieldset><legend>Graduation date</legend><label>Month <select><option>May</option></select></label><label>Year <input></label></fieldset>
      <fieldset><legend>Phone</legend><select aria-label="Code"><option>+1 (US)</option><option>+44 (UK)</option></select><input type="tel" aria-label="Number"></fieldset>`);
    expect(s.fields.map((f) => [f.label, f.type])).toEqual([['Graduation date', 'date_split'], ['Phone', 'phone']]);
  });

  it('ids are stable for the same element across scans', () => {
    page(`<label>Name <input></label>`);
    expect(scan(document, vis).fields[0]!.id).toBe(scan(document, vis).fields[0]!.id);
  });

  it('descends into open shadow roots', () => {
    document.body.innerHTML = '<div id="h"></div>';
    document.getElementById('h')!.attachShadow({ mode: 'open' }).innerHTML = '<label for="z">ZIP</label><input id="z">';
    expect(scan(document, vis).fields.map((f) => f.label)).toEqual(['ZIP']);
  });
});

describe('fill', () => {
  it('goes around a React-style value tracker so the framework sees the change', async () => {
    const s = page(`<label>Preferred name <input id="p"></label>`);
    const el = document.getElementById('p') as HTMLInputElement;
    const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;
    let tracker = '';
    let state = '';
    Object.defineProperty(el, 'value', { configurable: true, get: () => proto.get!.call(el), set: (v) => ((tracker = v), proto.set!.call(el, v)) });
    el.addEventListener('input', () => {
      const v = proto.get!.call(el) as string;
      if (v !== tracker) state = tracker = v;
    });
    const { f } = byLabel(s, 'Preferred name');
    expect(await fillOne(el, { id: f.id, type: 'text', value: 'Jordie' })).toMatchObject({ status: 'filled' });
    expect(state).toBe('Jordie');
  });

  it('a field that clears itself on blur is reported failed, not filled', async () => {
    const s = page(`<label>LinkedIn <input id="l"></label>`);
    const el = document.getElementById('l') as HTMLInputElement;
    el.addEventListener('blur', () => (el.value = ''));
    expect(await fillOne(el, { id: byLabel(s, 'LinkedIn').f.id, type: 'text', value: 'https://linkedin.example/in/x' })).toMatchObject({ status: 'failed' });
  });

  it('a validation error after filling is a failure', async () => {
    const s = page(`<label>Email <input id="e" aria-describedby="err"></label><div id="err"></div>`);
    const el = document.getElementById('e') as HTMLInputElement;
    el.addEventListener('change', () => el.setAttribute('aria-invalid', 'true'));
    expect(await fillOne(el, { id: byLabel(s, 'Email').f.id, type: 'text', value: 'x@example.com' })).toMatchObject({ status: 'failed' });
  });

  it('select, radio and multi-select pick by visible text', async () => {
    const s = page(`
      <label>Degree <select id="d"><option value="">Select</option><option value="bs">B.S.</option></select></label>
      <fieldset><legend>Relocate?</legend><label><input type="radio" name="r" value="y"> Yes</label><label><input type="radio" name="r" value="n"> No</label></fieldset>
      <label>Courses <select id="c" multiple><option>Algorithms</option><option>Databases</option><option>Data Structures</option></select></label>`);
    for (const [label, type, value] of [['Degree', 'select', 'B.S.'], ['Relocate?', 'radio', 'No'], ['Courses', 'multiselect', ['Algorithms', 'Data Structures']]] as const) {
      const { f, el } = byLabel(s, label);
      expect(await fillOne(el, { id: f.id, type, value: value as string | string[] }), label).toMatchObject({ status: 'filled' });
    }
    expect((document.getElementById('d') as HTMLSelectElement).value).toBe('bs');
    expect((document.querySelector('input[value=n]') as HTMLInputElement).checked).toBe(true);
  });

  it('a select without the option needs me rather than picking something close', async () => {
    const s = page(`<label>Degree <select><option>B.A.</option><option>M.S.</option></select></label>`);
    const { f, el } = byLabel(s, 'Degree');
    expect(await fillOne(el, { id: f.id, type: 'select', value: 'B.S.' })).toMatchObject({ status: 'needs_user' });
  });

  it('a split phone with an ambiguous country code needs me', async () => {
    const s = page(`<fieldset><legend>Phone</legend><select><option>+1 (US)</option><option>+1 (CA)</option></select><input type="tel"></fieldset>`);
    const { f, el } = byLabel(s, 'Phone');
    expect(await fillOne(el, { id: f.id, type: 'phone', value: '+1 555 010 0199' })).toMatchObject({ status: 'needs_user' });
  });
});

describe('safeClick (hard rule 1)', () => {
  it.each([
    ['<form><button>Submit</button></form>', true], // a type-less button in a form submits
    ['<button type="submit">Next</button>', true],
    ['<input type="submit" value="Go">', true],
    ['<input type="image" src="x.png">', true],
    ['<a href="/apply">Apply</a>', true],
    ['<button type="button">Open</button>', false],
    ['<div role="option">United States</div>', false],
  ])('%s → refused: %s', (html, refused) => {
    document.body.innerHTML = html;
    const el = document.body.firstElementChild!.matches('form') ? document.querySelector('button')! : document.body.firstElementChild!;
    expect(isSubmitLike(el)).toBe(refused);
    let submitted = 0;
    document.addEventListener('submit', (e) => (e.preventDefault(), submitted++), { once: true });
    if (refused) expect(() => safeClick(el)).toThrow();
    else safeClick(el);
    expect(submitted).toBe(0);
  });
});

describe('audit fixes', () => {
  it('a label pointing at a submit button is refused (finding 1)', () => {
    document.body.innerHTML = '<form id="f"><label id="l" for="go"><input type="checkbox" id="c"> I agree</label><button id="go">Submit</button></form>';
    let n = 0;
    document.getElementById('f')!.addEventListener('submit', (e) => (e.preventDefault(), n++));
    expect(() => safeClick(document.getElementById('l')!)).toThrow();
    expect(n).toBe(0);
  });

  it('a styled checkbox is ticked via its own label, but not via a label for something else', async () => {
    document.body.innerHTML = '<form id="f"><label id="l" for="go"><input type="checkbox" id="c" style="display:none"> I agree</label><button id="go">Submit</button></form>';
    let n = 0;
    document.getElementById('f')!.addEventListener('submit', (e) => (e.preventDefault(), n++));
    const s = scan(document, () => true);
    const f = s.fields.find((x) => x.type === 'checkbox')!;
    expect(await fillOne(s.els.get(f.id)!, { id: f.id, type: 'checkbox', value: 'checked' })).toMatchObject({ status: expect.not.stringMatching(/^filled$/) });
    expect(n).toBe(0);
  });

  it('password inputs are always the password field, whatever the label (finding 4)', () => {
    const s = page('<label>Choose a passphrase <input type="password"></label>');
    expect(s.fields[0]).toMatchObject({ hint: { field: 'password' } });
  });

  it('reports CAPTCHAs and account-creation forms (finding 5)', () => {
    const s = page('<div class="g-recaptcha"><iframe title="reCAPTCHA" src="about:blank"></iframe></div><label>Email <input></label><label>Password <input type="password"></label><label>Confirm password <input type="password"></label>');
    expect(s.blockers).toEqual(expect.arrayContaining(['captcha', 'account']));
  });

  it('a split date whose year is cleared on blur is failed (finding 7)', async () => {
    const s = page('<fieldset><legend>Graduation date</legend><label>Month <select><option value="">Month</option><option>May</option></select></label><label>Year <input id="y"></label></fieldset>');
    document.getElementById('y')!.addEventListener('blur', (e) => ((e.target as HTMLInputElement).value = ''));
    const f = s.fields[0]!;
    expect(await fillOne(s.els.get(f.id)!, { id: f.id, type: 'date_split', value: '2025-05' })).toMatchObject({ status: 'failed' });
  });

  it('reading labels does not clone page elements (finding 9)', () => {
    let built = 0;
    customElements.define('x-probe', class extends HTMLElement { constructor() { super(); built++; } });
    page('<label>Name <x-probe>hint</x-probe><input></label>');
    const before = built;
    scan(document, vis);
    expect(built).toBe(before);
    expect(scan(document, vis).fields[0]!.label).toBe('Name hint');
  });
});
