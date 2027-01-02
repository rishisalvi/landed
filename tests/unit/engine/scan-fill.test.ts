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

  it('a lone phone box gets the number without +1; a code list gets the code and the box the rest', async () => {
    let s = page(`<label>Phone <input type="tel"></label>`);
    let { f, el } = byLabel(s, 'Phone');
    expect(await fillOne(el, { id: f.id, type: 'phone', value: '+1 555 010 0199' })).toMatchObject({ status: 'filled' });
    expect((el as HTMLInputElement).value).toBe('555 010 0199');
    s = page(`<fieldset><legend>Phone</legend><select><option value="">Code</option><option value="us">+1 (US)</option><option value="uk">+44 (UK)</option></select><input type="tel"></fieldset>`);
    ({ f, el } = byLabel(s, 'Phone'));
    expect(await fillOne(el, { id: f.id, type: 'phone', value: '+1 555 010 0199' })).toMatchObject({ status: 'filled' });
    expect([el.querySelector('select')!.value, el.querySelector('input')!.value]).toEqual(['us', '555 010 0199']);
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
  it('a question label naming the group id, choices <id>_yes / <id>_no, no required marks on radios', () => {
    const s = page(`<label for="q1">Will you require sponsorship?</label><input type="radio" id="q1_yes" name="s" value="yes"><label for="q1_yes">Yes</label><input type="radio" id="q1_no" name="s" value="no"><label for="q1_no">No</label>
      <input type="checkbox" id="ack" required><label for="ack">I acknowledge the notice</label>`);
    const f = s.fields.find((x) => x.type === 'radio')!;
    expect(f.label).toBe('Will you require sponsorship?');
    expect(f.required).toBe('unknown'); // the checkbox's mark says nothing about Yes/No questions
  });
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

  it('an invisible reCAPTCHA badge or a hidden challenge is not a CAPTCHA to stop for (Greenhouse, Ashby)', () => {
    // Shape from real captures: the badge parked offscreen bottom-right, the challenge frame hidden until submit.
    const s = page(`
      <div class="grecaptcha-badge" data-style="bottomright"><div class="grecaptcha-logo"><iframe title="reCAPTCHA" src="https://www.recaptcha.net/recaptcha/enterprise/anchor?ar=1&size=invisible"></iframe></div></div>
      <div class="offscreen"><iframe title="recaptcha challenge expires in two minutes" src="https://www.recaptcha.net/recaptcha/enterprise/bframe?hl=en"></iframe></div>
      <label>Email <input></label>`);
    expect(s.blockers).toEqual([]);
    // A challenge that is showing, or a checkbox widget, is.
    expect(page('<iframe title="recaptcha challenge expires in two minutes" src="https://www.recaptcha.net/recaptcha/enterprise/bframe"></iframe>').blockers).toEqual(['captcha']);
    expect(page('<div class="g-recaptcha" data-sitekey="x"><iframe title="reCAPTCHA" src="https://www.google.com/recaptcha/api2/anchor?size=normal"></iframe></div>').blockers).toEqual(['captcha']);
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

describe('real-site shapes (from Workday, Greenhouse and Ashby captures)', () => {
  it('a listbox button is a dropdown labelled by its label, not by its current value; its value input is not a field', () => {
    const s = page(`
      <div><label for="c"><span>Country<abbr>*</abbr></span></label>
        <button aria-haspopup="listbox" type="button" value="v1" aria-label="Country United States of America Required" id="c">United States of America</button><input type="text" value="v1"></div>
      <div><label for="st">State</label><button aria-haspopup="listbox" type="button" id="st">Select One</button><input type="text" value=""></div>`);
    expect(s.fields.map((f) => [f.label, f.type, f.currentValue, f.required])).toEqual([
      ['Country', 'combobox', 'United States of America', 'yes'],
      ['State', 'combobox', null, 'no'],
    ]);
  });

  it('a search box with a selected-items list is a typeahead whose value is the selection', () => {
    const s = page(`<label for="src">How did you hear about us?</label>
      <div><input id="src" placeholder="Search" aria-required="true" value=""><ul role="listbox" aria-label="items selected"><li role="presentation"><div>NVIDIA.COM</div></li></ul></div>`);
    expect(byLabel(s, 'How did you hear about us?').f).toMatchObject({ type: 'typeahead', currentValue: 'NVIDIA.COM' });
  });

  it('same-name checkboxes in separate repeated blocks are separate questions', () => {
    const s = page(`
      <section><h3>Work Experience 1</h3><label for="a">I currently work here</label><input id="a" type="checkbox" name="currentlyWorkHere" checked></section>
      <section><h3>Work Experience 2</h3><label for="b">I currently work here</label><input id="b" type="checkbox" name="currentlyWorkHere"></section>`);
    expect(s.fields.map((f) => [f.label, f.type, f.currentValue])).toEqual([
      ['I currently work here', 'checkbox', 'checked'],
      ['I currently work here', 'checkbox', null],
    ]);
  });

  it('"I currently work here" in a group with other boxes, or repeated per job, stays its own question and gets ticked', async () => {
    const s = page(`<div role="group" aria-label="Work Experience">
      <section><h3>Work Experience 1</h3><label><input type="checkbox"> I currently work here</label><label><input type="checkbox"> Remote</label></section>
      <section><h3>Work Experience 2</h3><label><input type="checkbox"> I currently work here</label></section></div>
      <fieldset><legend>Experience</legend><label><input type="checkbox"> Current role</label><label><input type="checkbox"> Current role</label></fieldset>`);
    const current = s.fields.filter((f) => f.label === 'I currently work here' || f.label === 'Current role');
    expect(current.map((f) => f.type)).toEqual(['checkbox', 'checkbox', 'checkbox', 'checkbox']);
    const el = s.els.get(current[0]!.id) as HTMLInputElement;
    await fillOne(el, { id: current[0]!.id, type: 'checkbox', value: 'checked' });
    expect(el.checked).toBe(true);
  });

  it('nameless checkboxes in one group are one question, labelled by the outer legend', () => {
    const s = page(`<fieldset><legend>What are your areas of interest? *</legend>
      <fieldset aria-required="true"><div role="grid">
        <div><input id="x1" type="checkbox"><label for="x1">Robotics</label></div>
        <div><input id="x2" type="checkbox"><label for="x2">Graphics</label></div>
      </div></fieldset></fieldset>`);
    expect(s.fields.map((f) => [f.label, f.type, f.options, f.required])).toEqual([['What are your areas of interest?', 'checkbox', ['Robotics', 'Graphics'], 'yes']]);
  });

  it('a lone "Year" box takes its fieldset legend', () => {
    const s = page(`<fieldset><legend><label>To (Actual or Expected)</label></legend><div role="group"><input role="spinbutton" aria-label="Year" value="2029"></div></fieldset>`);
    expect(s.fields.map((f) => f.label)).toEqual(['To (Actual or Expected) Year']);
  });

  it('a date box records the format its placeholder asks for', () => {
    const s = page(`<label for="d">Start date</label><input id="d" placeholder="MM/DD/YYYY">`);
    expect(byLabel(s, 'Start date').f.dateFormat).toBe('MM/DD/YYYY');
  });
});

describe('dropdown options must come from the list that opened', () => {
  it('a dropdown with no aria-controls ignores option lists that were already on the page', async () => {
    document.body.innerHTML = `
      <ul role="listbox" aria-label="List of countries"><li role="option">United States</li><li role="option">Canada</li></ul>
      <label for="c">Country</label><button id="c" aria-haspopup="listbox" type="button">Select One</button>`;
    const el = document.getElementById('c')!;
    const out = await fillOne(el, { id: 'c', type: 'combobox', value: 'United States' } as never);
    expect(out.status).toBe('needs_user'); // never clicks the phone-country list
  });
});

describe('Ashby-style choice groups', () => {
  it('a fieldset whose question is a <label> (no legend) uses that label, not the choices', () => {
    const s = page(`<fieldset><label for="q">What is your current US work authorization?</label>
      <div><input type="radio" id="r0" name="g"><label for="r0">US Citizen / Permanent Resident</label></div>
      <div><input type="radio" id="r1" name="g"><label for="r1">Student visa (F-1)</label></div></fieldset>`);
    expect(s.fields.map((f) => [f.label, f.options])).toEqual([['What is your current US work authorization?', ['US Citizen / Permanent Resident', 'Student visa (F-1)']]]);
  });
});

describe('repeated blocks and segmented dates (Workday)', () => {
  it('numbered block headings count as the Nth repeat, not the first job again', () => {
    const s = page(`<div><h3>Work Experience 1</h3><label for="a">Company</label><input id="a"></div>
      <div><h3>Work Experience 2</h3><label for="b">Company</label><input id="b"></div>`);
    expect(s.fields.map((f) => [f.section, f.repeatIndex ?? 0])).toEqual([['Work Experience', 0], ['Work Experience', 1]]);
  });
  it('month and year spin boxes in a labelled fieldset are one date', () => {
    const s = page(`<fieldset><legend><label>From</label></legend><div role="group">
      <input role="spinbutton" aria-label="Month" value=""><input role="spinbutton" aria-label="Year" value=""></div></fieldset>`);
    expect(s.fields.map((f) => [f.label, f.type])).toEqual([['From', 'date_split']]);
  });
  it('a lone year box is marked as a year part', () => {
    const s = page(`<fieldset><legend><label>To (Actual or Expected)</label></legend><div role="group"><input role="spinbutton" aria-label="Year" value=""></div></fieldset>`);
    expect(s.fields[0]).toMatchObject({ label: 'To (Actual or Expected) Year', datePart: 'year' });
  });
  it('a listbox button with no <label> takes its fieldset legend, not "Yes Required"', () => {
    const s = page(`<fieldset><legend><div><p>Are you legally authorized to work here?<abbr title="required">*</abbr></p></div></legend>
      <div><button aria-haspopup="listbox" type="button" aria-label=" Yes Required" id="q1">Yes</button><input type="text" value=""></div></fieldset>`);
    expect(s.fields.map((f) => [f.label, f.currentValue, f.required])).toEqual([['Are you legally authorized to work here?', 'Yes', 'yes']]);
  });
  it('a react-select input hidden behind its chosen value reads that value', () => {
    const s = page(`<label id="l" for="c">Country</label><div class="select__control"><div class="select__single-value">+1</div>
      <div><input id="c" role="combobox" aria-labelledby="l" aria-autocomplete="list" style="opacity: 0"></div></div>`);
    expect(s.fields[0]).toMatchObject({ label: 'Country', currentValue: '+1' });
  });
});

describe('real-site controls', () => {
  it('Ashby Yes/No toggle buttons are one question, read and filled like radios', async () => {
    const s = page(`<div class="fieldEntry"><label>Will you now or in the future require sponsorship?</label>
      <div role="group"><button type="button" aria-pressed="false">Yes</button><button type="button" aria-pressed="false">No</button><input type="checkbox" tabindex="-1" name="q1"></div></div>`);
    expect(s.fields.map((f) => [f.label, f.type, f.options])).toEqual([['Will you now or in the future require sponsorship?', 'radio', ['Yes', 'No']]]);
    const [yes, no] = [...document.querySelectorAll('button')];
    yes!.addEventListener('click', () => yes!.setAttribute('aria-pressed', 'true'));
    no!.addEventListener('click', () => no!.setAttribute('aria-pressed', 'true'));
    const f = s.fields[0]!;
    const r = await fillOne(s.els.get(f.id)!, { id: f.id, type: "radio", value: "No" });
    expect(r).toMatchObject({ status: "filled" });
    expect(no!.getAttribute('aria-pressed')).toBe('true');
  });
  it('a dropdown that opens only on a full pointer sequence (react-select) still opens', async () => {
    document.body.innerHTML = `<label id="l" for="c">Authorized?</label><div class="select__control"><div class="select__single-value"></div><input id="c" role="combobox" aria-labelledby="l"></div><div id="menu"></div>`;
    const input = document.getElementById('c')!;
    let down = false;
    input.closest('.select__control')!.addEventListener('pointerdown', () => (down = true));
    input.closest('.select__control')!.addEventListener('mousedown', () => {
      if (!down) return; // like react-select on Greenhouse: mousedown alone does nothing
      input.setAttribute('aria-controls', 'menu');
      document.getElementById('menu')!.innerHTML = '<div role="option">Yes</div><div role="option">No</div>';
      for (const o of document.querySelectorAll('[role=option]')) o.addEventListener('click', () => (document.querySelector('.select__single-value')!.textContent = o.textContent));
    });
    expect(await fillOne(input, { id: 'c', type: 'combobox', value: 'Yes' })).toMatchObject({ status: 'filled' });
  });
  it('a resume upload whose input the page replaces counts as filled when the file name shows', async () => {
    document.body.innerHTML = `<div id="z"><input id="resume" type="file"></div>`;
    const input = document.getElementById('resume') as HTMLInputElement;
    // jsdom has no DataTransfer or settable FileList; Chrome does.
    (globalThis as { DataTransfer?: unknown }).DataTransfer = class { files = [] as unknown as FileList; items = { add() {} }; };
    Object.defineProperty(input, 'files', { set() {}, get: () => [] });
    input.addEventListener('change', () => (document.getElementById('z')!.innerHTML = '<span>jordan.pdf</span><input id="resume" type="file">'));
    const out = await fillOne(input, { id: 'resume', type: 'file', value: 'jordan.pdf', file: { name: 'jordan.pdf', mime: 'application/pdf', dataB64: btoa('%PDF') } });
    expect(out).toMatchObject({ status: 'filled' });
  });
});

describe('upload boxes', () => {
  it('a box labelled only "Attach" or "Drop files here" takes its name from what is around it', () => {
    const s = page(`
      <div class="upload"><div class="label">Resume/CV *</div><div><button type="button">Attach</button><label for="r">Attach</label><input id="r" type="file"></div><p>Accepted file types: pdf</p></div>
      <div class="upload"><div class="label">Unofficial transcript</div><div><label for="t">Drop files here or Select files</label><input id="t" type="file"></div></div>
      <div class="upload"><div class="label">Cover Letter</div><div><label for="c">Attach</label><input id="c" type="file"></div></div>`);
    expect(s.fields.map((f) => f.label)).toEqual(['Resume/CV', 'Unofficial transcript', 'Cover Letter']);
  });
});

describe('dropdowns are picked from, not typed into', () => {
  // A react-select style list that shows every option when clicked, and filters as you type.
  const reactSelect = (label: string, options: string[]) => {
    document.body.innerHTML = `<label id="l" for="c">${label}</label><div class="select__control"><div class="select__single-value"></div>
      <input id="c" role="combobox" aria-labelledby="l" aria-autocomplete="list"></div><div id="menu"></div>`;
    const input = document.getElementById('c') as HTMLInputElement;
    const typed: string[] = [];
    const show = (q: string) => {
      input.setAttribute('aria-controls', 'menu');
      document.getElementById('menu')!.innerHTML = options.filter((o) => o.toLowerCase().includes(q.toLowerCase())).map((o) => `<div role="option">${o}</div>`).join('');
      for (const o of document.querySelectorAll('[role=option]'))
        o.addEventListener('click', () => ((document.querySelector('.select__single-value')!.textContent = o.textContent), (input.value = ''), (document.getElementById('menu')!.innerHTML = '')));
    };
    input.closest('.select__control')!.addEventListener('mousedown', () => show(''));
    input.addEventListener('input', () => (typed.push(input.value), show(input.value)));
    return { input, typed };
  };

  it('"How did you hear about us?": opens the list and clicks the matching option without typing', async () => {
    const { input, typed } = reactSelect('How did you hear about us?', ['Job board', 'LinkedIn', 'Employee referral', 'Other']);
    const s = scan(document, vis);
    expect(s.fields[0]).toMatchObject({ type: 'typeahead' });
    expect(await fillOne(input, { id: 'c', type: 'typeahead', value: 'Linkedin' })).toMatchObject({ status: 'filled' });
    expect(document.querySelector('.select__single-value')!.textContent).toBe('LinkedIn');
    expect(typed.filter(Boolean)).toEqual([]); // never typed
  });

  it('a location search: waits past "Loading…", and takes an option whose city and state are glued together', async () => {
    document.body.innerHTML = `<label for="c">Location</label><input id="c" role="combobox" aria-autocomplete="list" aria-controls="menu"><div id="menu"></div>`;
    const input = document.getElementById('c') as HTMLInputElement;
    const menu = document.getElementById('menu')!;
    input.addEventListener('input', () => {
      if (!input.value) return void (menu.innerHTML = '');
      menu.innerHTML = '<div role="option">Loading…</div>';
      setTimeout(() => {
        menu.innerHTML = '<div role="option"><span>Cupertino</span><span>CA, USA</span></div>';
        menu.firstElementChild!.addEventListener('click', () => ((input.value = 'Cupertino, CA, USA'), (menu.innerHTML = '')));
      }, 600);
    });
    expect(await fillOne(input, { id: 'c', type: 'typeahead', value: 'Cupertino, California' })).toMatchObject({ status: 'filled' });
    expect(input.value).toBe('Cupertino, CA, USA');
  });

  it('"How did you hear" opened on the page: the company website over LinkedIn, else the company by name, else LinkedIn', async () => {
    for (const [options, want] of [
      [['Job board', 'LinkedIn', 'Company Website', 'Other'], 'Company Website'],
      [['Indeed', 'LinkedIn', 'Acme Careers'], 'Acme Careers'],
      [['Indeed', 'LinkedIn Jobs', 'Other'], 'LinkedIn Jobs'],
    ] as const) {
      const { input } = reactSelect('How did you hear about us?', [...options]);
      expect(await fillOne(input, { id: 'c', type: 'typeahead', value: 'LinkedIn', alternatives: ['LinkedIn Jobs'], heard: 'Acme Inc' })).toMatchObject({ status: 'filled' });
      expect(document.querySelector('.select__single-value')!.textContent).toBe(want);
    }
  });

  it('"How did you hear" in groups (Workday: Job Board › LinkedIn): the group opens, then the answer inside it is picked', async () => {
    document.body.innerHTML = `<label id="l" for="c">How Did You Hear About Us?</label><div class="select__control"><div class="select__single-value"></div><input id="c" role="combobox" aria-controls="menu" aria-autocomplete="list"></div><div id="menu"></div>`;
    const input = document.getElementById('c') as HTMLInputElement;
    const menu = document.getElementById('menu')!;
    const groups: Record<string, string[]> = { 'Job Board': ['Indeed', 'LinkedIn', 'Handshake'], 'Social Media': ['Instagram', 'X'] };
    const list = (items: string[], onPick: (o: string) => void) => {
      menu.innerHTML = items.map((o) => `<div role="option">${o}</div>`).join('');
      menu.querySelectorAll('[role=option]').forEach((o) => o.addEventListener('click', () => onPick(o.textContent!)));
    };
    const top = () => list(Object.keys(groups), (g) => setTimeout(() => list(groups[g]!, (leaf) => ((document.querySelector('.select__single-value')!.textContent = leaf), (menu.innerHTML = ''))), 20));
    input.addEventListener('mousedown', top);
    expect(await fillOne(input, { id: 'c', type: 'typeahead', value: 'LinkedIn', heard: 'Acme Inc' })).toMatchObject({ status: 'filled' });
    expect(document.querySelector('.select__single-value')!.textContent).toBe('LinkedIn');
  });

  it('a required gender list that loads its options when opened: picks the decline option', async () => {
    const { input } = reactSelect('Gender', ['Male', 'Female', 'Non-binary', 'I prefer not to say']);
    expect(await fillOne(input, { id: 'c', type: 'typeahead', value: 'decline' })).toMatchObject({ status: 'filled' });
    expect(document.querySelector('.select__single-value')!.textContent).toBe('I prefer not to say');
  });

  it('falls back in order when the list lacks my first choice (major: EECS, then Computer Science)', async () => {
    const { input } = reactSelect('Field of Study', ['Bioengineering', 'Computer Science', 'Economics']);
    const out = await fillOne(input, { id: 'c', type: 'typeahead', value: 'Electrical Engineering & Computer Sciences', alternatives: ['Computer Science'] });
    expect(out).toMatchObject({ status: 'filled' });
    expect(document.querySelector('.select__single-value')!.textContent).toBe('Computer Science');
  });
  it('the first choice wins when the list has it, in the list’s wording', async () => {
    const { input } = reactSelect('Field of Study', ['Computer Science', 'Electrical Engineering and Computer Science']);
    await fillOne(input, { id: 'c', type: 'typeahead', value: 'Electrical Engineering & Computer Sciences', alternatives: ['Computer Science'] });
    expect(document.querySelector('.select__single-value')!.textContent).toBe('Electrical Engineering and Computer Science');
  });
  it('a long list that only shows matches after typing still works by searching', async () => {
    const countries = Array.from({ length: 30 }, (_, i) => `Country ${i}`).concat('United States');
    const { input } = reactSelect('Country', countries);
    input.closest('.select__control')!.addEventListener('mousedown', () => (document.getElementById('menu')!.innerHTML = '<div role="option">Type to search</div>'));
    expect(await fillOne(input, { id: 'c', type: 'typeahead', value: 'United States' })).toMatchObject({ status: 'filled' });
    expect(document.querySelector('.select__single-value')!.textContent).toBe('United States');
  });

  it('a plain input that opens a list (placeholder "Select…", aria-haspopup, or a datalist) is a dropdown', () => {
    const s = page(`
      <label for="a">Where did you see this role?</label><input id="a" placeholder="Select...">
      <label for="b">Source</label><input id="b" aria-haspopup="listbox">
      <label for="c">Degree</label><input id="c" list="deg"><datalist id="deg"><option value="Bachelor's"><option value="Master's"></datalist>
      <label for="d">City</label><input id="d" placeholder="Seattle">
      <label for="e">Start date</label><input id="e" placeholder="Pick date...">`);
    expect(s.fields.map((f) => [f.label, f.type])).toEqual([
      ['Where did you see this role?', 'typeahead'],
      ['Source', 'typeahead'],
      ['Degree', 'typeahead'],
      ['City', 'text'],
      ['Start date', 'text'],
    ]);
    expect(byLabel(s, 'Degree').f.options).toEqual(["Bachelor's", "Master's"]);
  });

  it('a datalist input gets the exact option text, or nothing', async () => {
    document.body.innerHTML = `<label for="c">Degree</label><input id="c" list="deg"><datalist id="deg"><option value="Bachelor's Degree"><option value="Master's Degree"></datalist>`;
    const input = document.getElementById('c') as HTMLInputElement;
    expect(await fillOne(input, { id: 'c', type: 'typeahead', value: 'Bachelor of Science' })).toMatchObject({ status: 'filled' });
    expect(input.value).toBe("Bachelor's Degree");
    input.value = '';
    expect(await fillOne(input, { id: 'c', type: 'typeahead', value: 'PhD' })).toMatchObject({ status: 'needs_user' });
    expect(input.value).toBe('');
  });

  it('a text box that turns out to show a list when typed in: the option is clicked, raw text is not left', async () => {
    document.body.innerHTML = `<label for="c">Referral source</label><input id="c"><ul id="sugg"></ul>`;
    const input = document.getElementById('c') as HTMLInputElement;
    let chosen = '';
    input.addEventListener('input', () => {
      document.getElementById('sugg')!.innerHTML = input.value ? '<li role="option">LinkedIn</li><li role="option">Glassdoor</li>' : '';
      for (const o of document.querySelectorAll('[role=option]')) o.addEventListener('click', () => ((chosen = o.textContent!), (input.value = o.textContent!)));
    });
    expect(await fillOne(input, { id: 'c', type: 'text', value: 'Linkedin' })).toMatchObject({ status: 'filled' });
    expect(chosen).toBe('LinkedIn');
  });
});

describe('sign-in choices', () => {
  it('a page offering only "Sign in with Google / Apple / email" is a sign-in, left to me', () => {
    const s = page('<h2>Sign In</h2><button>Sign in with Apple</button><button>Sign in with Google</button><button>Sign in with LinkedIn</button><button>Sign in with email</button>');
    expect(s.blockers).toContain('sign_in');
  });
  it('an application form that also offers "Sign in with LinkedIn" is not', () => {
    const s = page('<button>Sign in with LinkedIn</button><label for="a">First name</label><input id="a"><label for="b">Phone</label><input id="b">');
    expect(s.blockers).not.toContain('sign_in');
  });
});

describe('Workday search lists: type, press Enter to search (outside any form), pick', () => {
  const prompt = (inForm: boolean) => {
    document.body.innerHTML = `${inForm ? '<form>' : ''}<label for="s">Field of Study</label><input id="s" data-uxi-widget-type="selectinput" placeholder="Search">
      <ul role="listbox" aria-label="items selected"></ul><div id="pop"></div>${inForm ? '</form>' : ''}`;
    const input = document.getElementById('s') as HTMLInputElement;
    const all = ['Bachelor of Science in Electrical Engineering', 'Electrical & Computer Engineering', 'Electrical Engineering and Computer Sciences', 'Computer Science'];
    let enters = 0;
    const show = (items: string[]) => {
      document.getElementById('pop')!.innerHTML = items.map((o) => `<div role="option">${o}</div>`).join('');
      for (const o of document.querySelectorAll('#pop [role=option]'))
        o.addEventListener('click', () => {
          if (/^(Partial List|All)/.test(o.textContent!)) return;
          document.querySelector('[aria-label="items selected"]')!.innerHTML = `<li>${o.textContent}</li>`;
          document.getElementById('pop')!.innerHTML = '';
        });
    };
    input.addEventListener('input', () => show(['Partial List (First 500 Entries)', 'All'])); // typing alone shows categories
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      enters++;
      const words = input.value.toLowerCase().split(/\s+/);
      setTimeout(() => show(all.filter((o) => words.every((w) => o.toLowerCase().includes(w)))), 30);
    });
    return { input, enters: () => enters };
  };

  it('finds EECS by searching with Enter', async () => {
    const { input, enters } = prompt(false);
    const out = await fillOne(input, { id: 's', type: 'typeahead', value: 'Electrical Engineering & Computer Sciences', alternatives: ['Computer Science'] }, { enterToSearch: true });
    expect(out).toMatchObject({ status: 'filled' });
    expect(document.querySelector('[aria-label="items selected"]')!.textContent).toBe('Electrical Engineering and Computer Sciences');
    expect(enters()).toBeGreaterThan(0);
  });
  it('never presses Enter inside a form', async () => {
    const { input, enters } = prompt(true);
    await fillOne(input, { id: 's', type: 'typeahead', value: 'Electrical Engineering & Computer Sciences' }, { enterToSearch: true });
    expect(enters()).toBe(0);
  });
});

describe('checkboxes and radio choices a site draws itself (role=checkbox / role=radio)', () => {
  it('a lone role=checkbox is found by its words and ticked', async () => {
    document.body.innerHTML = `<div role="checkbox" aria-checked="false" tabindex="0" id="t">I agree to be contacted about other roles</div>`;
    const t = document.getElementById('t')!;
    t.addEventListener('click', () => t.setAttribute('aria-checked', String(t.getAttribute('aria-checked') !== 'true')));
    const s = scan(document, () => true);
    const f = s.fields.find((x) => x.type === 'checkbox')!;
    expect(f.label).toMatch(/agree to be contacted/);
    expect(await fillOne(s.els.get(f.id)!, { id: f.id, type: 'checkbox', value: 'yes' })).toMatchObject({ status: 'filled' });
    expect(t.getAttribute('aria-checked')).toBe('true');
  });
  it('a role=radiogroup: one question with its options, the right one clicked', async () => {
    document.body.innerHTML = `<p id="q">Are you authorized to work in the US?</p><div role="radiogroup" aria-labelledby="q">
      <div role="radio" aria-checked="false" tabindex="0">Yes</div><div role="radio" aria-checked="false" tabindex="-1">No</div></div>`;
    const radios = [...document.querySelectorAll('[role=radio]')];
    radios.forEach((r) => r.addEventListener('click', () => radios.forEach((x) => x.setAttribute('aria-checked', String(x === r)))));
    const s = scan(document, () => true);
    const f = s.fields.find((x) => x.type === 'radio')!;
    expect(f.label).toMatch(/authorized to work/);
    expect(f.options).toEqual(['Yes', 'No']);
    expect(await fillOne(s.els.get(f.id)!, { id: f.id, type: 'radio', value: 'Yes' })).toMatchObject({ status: 'filled' });
    expect(radios[0]!.getAttribute('aria-checked')).toBe('true');
  });
});

describe('the code hotkey never reuses a saved code', () => {
  it('code questions in any wording are recognised and never learned', async () => {
    const { isCodeQuestion, learnable } = await import('@/rules/saved');
    for (const q of ['Verification code', 'Enter the 6-digit code', 'Enter the code we sent to your email', 'Security code'])
      expect(isCodeQuestion(q), q).toBe(true);
    expect(isCodeQuestion('Zip code')).toBe(false);
    expect(learnable({ label: 'Enter the code we sent to your email', type: 'text' }, '1111111')).toBe(false);
  });
});

describe('Jobvite attachment pop-up', () => {
  it('the hidden "File" box in the resume pop-up is the resume; the cover-letter one is not', () => {
    document.body.innerHTML = `<h3 id="h">Add Resume*</h3><button type="button" aria-labelledby="h">Select</button>
      <div role="dialog" aria-label="Attachment Options" style="display:none"><label for="f0">File</label><input id="f0" type="file"><span role="button">Type or Paste Resume</span></div>
      <div role="dialog" aria-label="Attachment Options" style="display:none"><label for="f1">File</label><input id="f1" type="file"><span role="button">Type or Paste Cover Letter</span></div>`;
    const files = scan(document).fields.filter((f) => f.type === 'file');
    expect(files.map((f) => f.label)).toEqual(['Resume/CV']);
  });
});
