import { beforeEach, describe, expect, it } from 'vitest';
import { classify, clickNext, clickStart, confirmUpload, expandSections, findNav, findStart, saveEntries, stepInfo } from '@/engine/navigation';

const vis = () => true;
beforeEach(() => (document.body.innerHTML = ''));

const steps = (i: number, n: number) =>
  `<ol class="steps">${Array.from({ length: n }, (_, k) => `<li${k + 1 === i ? ' aria-current="step"' : ''}>Step ${k + 1}</li>`).join('')}</ol>`;

describe('classify (safe-navigation skill)', () => {
  // [button html, page extra, expected]
  it.each<[string, string, string]>([
    ['<button type="button">Next</button>', steps(1, 3), 'next'], // next text + later steps
    ['<button type="button">Save and continue</button>', steps(2, 4), 'next'],
    ['<button type="button">Continue</button>', '', 'unknown'], // one signal only
    ['<button type="button">Next</button>', steps(3, 3), 'unknown'], // no later step shown
    ['<form><button>Continue</button></form>', '', 'submit'], // type=submit, no evidence of a later step
    ['<form><button>Continue</button></form>', steps(1, 3), 'next'], // SPA steps often use submit buttons
    ['<form><button>Next</button></form>', '', 'next'], // plain Next, nothing on the page reads as submit
    ['<form><button>Next</button></form>', '<button type="button" hidden>Submit application</button>', 'submit'], // a submit exists: Next may be the last step
    ['<form><button>Next</button></form>', '<h1>Review your application</h1>', 'submit'],
    ['<form><button>Next</button></form>', steps(3, 3), 'submit'], // the last step by its own counter
    ['<form><button>Continue</button></form>', '<h2><span>Step 3 of 4</span>Legal Acknowledgment</h2>', 'next'], // counter glued to the heading
    ['<button type="button">Submit application</button>', steps(1, 3), 'submit'], // submit always blocks
    ['<button type="button">Submit</button>', '', 'submit'],
    ['<button type="button">Apply</button>', steps(1, 3), 'submit'],
    ['<button type="button">Finish</button>', '', 'submit'],
    ['<button type="button">Complete application</button>', '', 'submit'],
    ['<button type="button">Send application</button>', '', 'submit'],
    ['<button type="button">Agree and continue</button>', steps(1, 3), 'submit'],
    ['<button type="button">Confirm and next</button>', steps(1, 3), 'submit'],
    ['<input type="submit" value="Next">', steps(1, 3), 'next'],
    ['<input type="submit" value="Submit">', steps(1, 3), 'submit'],
    ['<button type="button" aria-label="Next step"><svg></svg></button>', 'Step 1 of 3', 'next'],
    ['<button type="button">Back</button>', steps(2, 3), 'other'],
    ['<button role="link">Back to Job Details</button>', '', 'other'], // no type, but outside any form: submits nothing
    ['<button type="button">Add another</button>', '', 'other'],
    ['<button type="button">Review</button>', steps(2, 3), 'next'],
    ['<button type="button">Next: Submit</button>', steps(1, 3), 'submit'],
  ])('%s with %s → %s', (btn, extra, expected) => {
    document.body.innerHTML = `${extra}<main>${btn}</main>`;
    const el = document.querySelector('main button, main input')!;
    expect(classify(el as HTMLElement, document).kind).toBe(expected);
  });

  it('adapter knowledge counts as the second signal, and can veto', () => {
    document.body.innerHTML = '<button type="button" data-next>Continue</button>';
    const el = document.querySelector('button')!;
    expect(classify(el, document, { classifyNav: (b) => (b.hasAttribute('data-next') ? 'next' : 'unknown') }).kind).toBe('next');
    expect(classify(el, document, { classifyNav: () => 'submit' }).kind).toBe('submit');
  });
});

describe('stepInfo and findNav', () => {
  it('reads "Step 2 of 4" and aria-current steps; detects a review page', () => {
    document.body.innerHTML = '<p>Step 2 of 4</p>';
    expect(stepInfo(document)).toMatchObject({ index: 2, total: 4, isReview: false });
    document.body.innerHTML = `${steps(3, 5)}<h1>Review your application</h1>`;
    expect(stepInfo(document)).toMatchObject({ index: 3, total: 5, isReview: true });
  });

  it('picks the single next button; any submit-like or unknown candidate with no next stops', () => {
    document.body.innerHTML = `${steps(1, 3)}<button type="button">Back</button><button type="button">Next</button>`;
    expect(findNav(document, vis)).toMatchObject({ action: 'next' });
    document.body.innerHTML = `<button type="button">Submit application</button>`;
    expect(findNav(document, vis)).toMatchObject({ action: 'final' });
    document.body.innerHTML = `<form><button>Continue</button></form>`;
    expect(findNav(document, vis)).toMatchObject({ action: 'unknown' });
    document.body.innerHTML = `<p>No buttons</p>`;
    expect(findNav(document, vis)).toMatchObject({ action: 'none' });
    document.body.innerHTML = `${steps(1, 3)}<button type="button">Next</button><button type="button">Continue</button>`;
    expect(findNav(document, vis)).toMatchObject({ action: 'unknown' }); // two nexts: ambiguous
  });
});

describe('trying to break the submit guard', () => {
  const s3 = steps(1, 3);
  const submitsOn = (form: HTMLFormElement | null) => {
    let n = 0;
    form?.addEventListener('submit', (e) => (e.preventDefault(), n++));
    return () => n;
  };

  it('1. a button outside the form that targets it with form= is submit', () => {
    document.body.innerHTML = `${s3}<form id="f"></form><button form="f">Finish later</button>`;
    expect(classify(document.querySelector('button')!, document).kind).toBe('submit');
  });

  it('2. a click target inside a submit button is submit', () => {
    document.body.innerHTML = `<form><button><span id="t">Go</span></button></form>`;
    expect(classify(document.getElementById('t')!, document).kind).toBe('submit');
  });

  it('3. visible "Next" whose accessible name says submit is submit', () => {
    document.body.innerHTML = `${s3}<button type="button" aria-label="Submit application">Next</button><button type="button" title="Submit">Next</button>`;
    for (const b of document.querySelectorAll('button')) expect(classify(b, document).kind).toBe('submit');
  });

  it('4. a label styled as a Next button that points at a submit is never clicked', () => {
    document.body.innerHTML = `${s3}<form id="f"><label role="button" for="go" id="l">Next</label><button id="go" hidden>Send</button></form>`;
    const count = submitsOn(document.querySelector('form'));
    const el = document.getElementById('l')!;
    expect(clickNext(el, document).kind).not.toBe('next');
    expect(count()).toBe(0);
  });

  it('5. hidden text inside the button counts: "Next" + hidden "and submit" is submit', () => {
    document.body.innerHTML = `${s3}<button type="button">Next <span hidden>and submit</span></button>`;
    expect(classify(document.querySelector('button')!, document).kind).toBe('submit');
  });

  it('6. a button replaced after classification is not clicked', () => {
    document.body.innerHTML = `${s3}<button type="button">Next</button>`;
    const el = document.querySelector('button')!;
    el.remove();
    expect(clickNext(el, document).kind).not.toBe('next');
  });

  it('7. text that changed to Submit after findNav is re-classified before the click', () => {
    document.body.innerHTML = `${s3}<form><button id="b">Next</button></form>`;
    const count = submitsOn(document.querySelector('form'));
    const nav = findNav(document, vis);
    expect(nav.action).toBe('next');
    document.getElementById('b')!.textContent = 'Submit application';
    expect(clickNext((nav as { el: HTMLElement }).el, document).kind).toBe('submit');
    expect(count()).toBe(0);
  });

  it('8. both Next and Submit on one page: Next only when exactly one next', () => {
    document.body.innerHTML = `${s3}<button type="button">Next</button><button type="button">Submit</button>`;
    const nav = findNav(document, vis);
    expect(nav.action).toBe('next');
    expect((nav as { el: HTMLElement }).el.textContent).toBe('Next');
  });
});

describe('the start-application button', () => {
  const vis = () => true;
  const find = (html: string) => {
    document.body.innerHTML = html;
    return findStart(document, vis);
  };
  it('finds Apply / Start application / the Application tab on a job page', () => {
    expect(find('<h1>Engineer</h1><p>About the role</p><a href="/apply">Apply for this job</a>')?.evidence).toMatch(/Apply for this job/);
    expect(find('<div role="tablist"><a role="tab" href="#">Overview</a><a role="tab" href="#">Application</a></div>')).not.toBeNull();
    expect(find('<button type="button">Start your application</button>')).not.toBeNull();
  });
  it.each([
    '<a href="/apply"><span>Apply Now</span> <svg></svg></a>',
    '<a href="/apply" class="btn">Apply now →</a>',
    '<button type="button">Apply Online</button>',
    '<button type="button">Apply today</button>',
    '<a href="/apply">Apply now for Software Engineer Intern</a>',
    '<a href="/apply">Apply to this job</a>',
    // Whole-page forms (ASP.NET, iCIMS): a link inside one navigates, it never submits
    '<form action="/x"><h1>Engineer</h1><a href="/jobs/1/apply">Apply Now</a></form>',
  ])('finds %s', (html) => {
    expect(find(html)).not.toBeNull();
  });
  it('not: filter buttons, links to nowhere inside a form', () => {
    expect(find('<button type="button">Apply filters</button>')).toBeNull();
    expect(find('<form><a href="#">Apply Now</a></form>')).toBeNull();
    expect(find('<form><a href="javascript:void(0)">Apply Now</a></form>')).toBeNull();
  });
  it('Workday: my last application (prefilled with my own answers) first, then Apply Manually, never Autofill with Resume', () => {
    expect(find('<button>Autofill with Resume</button><button>Apply Manually</button><button>Use My Last Application</button>')?.evidence).toMatch(/Use My Last Application/);
    expect(find('<button>Autofill with Resume</button><button>Apply Manually</button>')?.evidence).toMatch(/Apply Manually/);
    expect(find('<button>Autofill with Resume</button>')).toBeNull();
  });
  it('never a submit button, a button inside a form, or a review page', () => {
    expect(find('<form><button type="button">Apply</button></form>')).toBeNull();
    expect(find('<button type="submit">Apply</button>')).toBeNull();
    expect(find('<h2>Review your application</h2><button type="button">Apply</button>')).toBeNull();
    expect(find('<button type="button">Submit application</button>')).toBeNull();
  });
  it('clickStart re-checks the button before clicking', () => {
    document.body.innerHTML = '<button type="button" id="b">Apply</button>';
    const b = document.getElementById('b')!;
    let clicks = 0;
    b.addEventListener('click', () => clicks++);
    b.textContent = 'Submit';
    expect(clickStart(b, document)).toBe(false);
    b.textContent = 'Apply';
    expect(clickStart(b, document)).toBe(true);
    expect(clicks).toBe(1);
  });
});

describe('adding blocks for each job and school on my resume (Workday My Experience)', () => {
  // A Workday-like section: a group named by its heading; Add makes a numbered block and becomes Add Another.
  const section = (id: string, title: string, start = 0) => `
    <div role="group" aria-labelledby="${id}-section"><h4 id="${id}-section">${title}</h4>
      <div class="blocks">${Array.from({ length: start }, (_, i) => `<div><h5>${title} ${i + 1}</h5><button type="button">Delete</button><input aria-label="Job Title"></div>`).join('')}</div>
      <button data-kind="${id}">${start ? 'Add Another' : 'Add'}</button></div>`;
  const wire = () =>
    document.querySelectorAll<HTMLButtonElement>('button[data-kind]').forEach((b) =>
      b.addEventListener('click', () => {
        const box = b.parentElement!.querySelector('.blocks')!;
        const title = b.parentElement!.querySelector('h4')!.textContent!;
        setTimeout(() => {
          box.insertAdjacentHTML('beforeend', `<div><h5>${title} ${box.children.length + 1}</h5><button type="button">Delete</button><input aria-label="Job Title"></div>`);
          b.textContent = 'Add Another';
        }, 20);
      }),
    );
  const blocks = (title: string) => [...document.querySelectorAll('h5')].filter((h) => h.textContent!.startsWith(title)).length;

  it('adds blocks up to the number on my resume, per section', async () => {
    document.body.innerHTML = section('Work-Experience', 'Work Experience') + section('Education', 'Education') + section('Languages', 'Languages') + section('Websites', 'Websites');
    wire();
    const added = await expandSections(document, vis, { experience: 3, education: 1 });
    expect(added).toBe(4);
    expect(blocks('Work Experience')).toBe(3);
    expect(blocks('Education')).toBe(1);
    expect(blocks('Languages')).toBe(0); // not a section I asked for
    expect(blocks('Websites')).toBe(0);
  });
  it('a Websites section gets one block per link I saved', async () => {
    document.body.innerHTML = section('Work-Experience', 'Work Experience') + section('Websites', 'Websites');
    wire();
    expect(await expandSections(document, vis, { websites: 2 })).toBe(2);
    expect(blocks('Websites')).toBe(2);
    expect(blocks('Work Experience')).toBe(0);
  });
  it('counts blocks already there (a resume parse) and never removes any', async () => {
    document.body.innerHTML = section('Work-Experience', 'Work Experience', 5) + section('Education', 'Education', 1);
    wire();
    expect(await expandSections(document, vis, { experience: 3, education: 2 })).toBe(1);
    expect(blocks('Work Experience')).toBe(5);
    expect(blocks('Education')).toBe(2);
  });
  it('a slow section (the block drawn after a first change) still counts; one that never grows does not stop Education', async () => {
    document.body.innerHTML = section('Work-Experience', 'Work Experience') + section('Education', 'Education');
    const [work, edu] = [...document.querySelectorAll<HTMLButtonElement>('button[data-kind]')];
    work!.addEventListener('click', () => work!.parentElement!.insertAdjacentHTML('beforeend', '<span>loading</span>')); // never adds a block
    edu!.addEventListener('click', () => {
      const box = edu!.parentElement!.querySelector('.blocks')!;
      setTimeout(() => box.insertAdjacentHTML('beforeend', '<i>…</i>'), 10);
      setTimeout(() => box.insertAdjacentHTML('beforeend', `<div><h5>Education ${box.querySelectorAll('h5').length + 1}</h5><button type="button">Delete</button></div>`), 700);
    });
    expect(await expandSections(document, vis, { experience: 2, education: 2 })).toBe(2);
    expect(blocks('Education')).toBe(2);
  }, 15_000);
  it('never clicks a submit-type Add, and nothing on a review page', async () => {
    document.body.innerHTML = `<form>${section('Work-Experience', 'Work Experience').replace('<button data-kind', '<button type="submit" data-kind')}</form>`;
    wire();
    expect(await expandSections(document, vis, { experience: 2 })).toBe(0);
    document.body.innerHTML = '<h1>Review</h1>' + section('Work-Experience', 'Work Experience');
    wire();
    expect(await expandSections(document, vis, { experience: 2 })).toBe(0);
  });
});

describe('Verify on a code page', () => {
  const btn = (html: string) => { document.body.innerHTML = html; return document.getElementById('v')!; };
  it('sends only the code: next', () => {
    expect(classify(btn('<form><label for="c">Verification code</label><input id="c" autocomplete="one-time-code"><button id="v" type="submit">Verify</button></form>'), document).kind).toBe('next');
    expect(classify(btn(`<form><div>${'<input maxlength="1">'.repeat(6)}</div><button id="v" type="button">Verify email</button></form>`), document).kind).toBe('next');
  });
  it('anything else in the form: not next', () => {
    expect(classify(btn('<form><label for="c">Verification code</label><input id="c" autocomplete="one-time-code"><label for="n">Name</label><input id="n"><button id="v" type="submit">Verify</button></form>'), document).kind).not.toBe('next');
    expect(classify(btn('<form><label for="n">Name</label><input id="n"><button id="v" type="button">Verify</button></form>'), document).kind).not.toBe('next');
  });
});

describe('buttons and Add entries built as web components (SmartRecruiters)', () => {
  const component = (tag: string, html: string) => {
    if (!customElements.get(tag)) customElements.define(tag, class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = html; } });
  };
  it('a Next inside a component reads its words from the host, and is clicked', () => {
    component('x-btn', '<button><slot></slot></button>');
    document.body.innerHTML = `${steps(1, 3)}<x-btn>Next</x-btn>`;
    const nav = findNav(document, vis);
    expect(nav.action).toBe('next');
    expect((nav as { el?: Element }).el?.getRootNode()).toBeInstanceOf(ShadowRoot);
  });
  it('a page still loading its buttons is not the final screen because of a header link-button', () => {
    document.body.innerHTML = `<header><button role="link" aria-label="Back to Job Details"></button></header><form><input id="a"></form>`;
    expect(findNav(document, vis).action).toBe('none');
  });
  it('a Submit inside a component is never next', () => {
    component('x-btn2', '<button><slot></slot></button>');
    document.body.innerHTML = `${steps(1, 3)}<x-btn2>Submit application</x-btn2>`;
    expect(findNav(document, vis).action).toBe('final');
  });
  it('"Add experience entry" as <spl-button aria-label>: adds one block per job, counting Delete buttons by their test hook', async () => {
    document.body.innerHTML = `<section><div><h2>Experience</h2><spl-button aria-label="Add experience entry" role="button"><span>Add</span></spl-button></div><div id="list"></div></section>`;
    document.querySelector('spl-button')!.addEventListener('click', () => {
      document.getElementById('list')!.insertAdjacentHTML('beforeend', '<div class="entry"><input aria-label="Title"><spl-button data-test="experience-entry-delete" role="button"></spl-button></div>');
    });
    expect(await expandSections(document, vis, { experience: 2 })).toBe(2);
    expect(document.querySelectorAll('.entry')).toHaveLength(2);
    expect(await expandSections(document, vis, { experience: 2 })).toBe(0); // already there
  });
});

describe('sameStep', () => {
  it('same place and mostly the same questions: same step; new questions: a new step', async () => {
    const { sameStep } = await import('@/engine/run');
    const fp = (qs: string[]) => ['https://x.example/apply', 'Apply: Analyst', '', qs.map((q) => `|${q}`).sort().join('~')].join('#');
    expect(sameStep(fp(['First name', 'Email', 'Why us']), fp(['First name', 'Email', 'Why us', 'If other, say']))).toBe(true);
    expect(sameStep(fp(['First name', 'Email', 'Why us']), fp(['City', 'LinkedIn', 'Website']))).toBe(false);
    expect(sameStep(fp([]), fp([]))).toBe(true);
  });
});

describe('opening the application from a job page', () => {
  it.each(['Apply on company site', 'Apply for this internship', 'Continue to application', 'Apply now'])('"%s" starts it', (t) => {
    document.body.innerHTML = `<h1>Software Intern</h1><p>About the role</p><a href="https://jobs.example/apply">${t}</a>`;
    expect(findStart(document, vis)?.el.tagName).toBe('A');
  });
  it('an Apply button inside a web component', () => {
    if (!customElements.get('x-apply')) customElements.define('x-apply', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = '<button type="button">Apply</button>'; } });
    document.body.innerHTML = '<h1>Software Intern</h1><x-apply></x-apply>';
    expect(findStart(document, vis)?.el.getRootNode()).toBeInstanceOf(ShadowRoot);
  });
  it('never "Submit application"', () => {
    document.body.innerHTML = '<button type="button">Submit application</button>';
    expect(findStart(document, vis)).toBeNull();
  });
});

describe('saving an entry form I filled', () => {
  it('clicks "Save education entry" once, and never a bare Save, a submit, or Save and continue', () => {
    document.body.innerHTML = `<form id="f"><input id="school"><button type="button" aria-label="Save education entry" id="edu"><svg></svg></button>
      <button type="button" id="bare">Save</button><button type="button" id="cont">Save and continue</button><button id="sub">Save experience entry</button></form>`;
    const clicks: string[] = [];
    document.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => clicks.push(b.id)));
    document.getElementById('f')!.addEventListener('submit', (e) => e.preventDefault());
    expect(saveEntries(document, vis)).toEqual(['save education entry']);
    expect(clicks).toEqual(['edu']); // the untyped button in a form would submit it: left alone
    expect(saveEntries(document, vis)).toEqual([]); // once per page
  });
});

describe('upload pop-ups', () => {
  const popup = (text: string, buttons = '<button type="button">Yes</button><button type="button">No</button>') => {
    document.body.innerHTML = `<div role="dialog"><p>${text}</p>${buttons}</div>`;
    const clicked: string[] = [];
    document.querySelectorAll('button, a').forEach((b) => b.addEventListener('click', (e) => (e.preventDefault(), clicked.push(b.textContent!))));
    return [confirmUpload(document, vis), clicked] as const;
  };
  it('says Yes or OK to one that only reports the upload', () => {
    expect(popup('Resume has been uploaded successfully')).toEqual([true, ['Yes']]);
    expect(popup('resume.pdf: your file was attached', '<button type="button">OK</button>')).toEqual([true, ['OK']]);
  });
  it.each([
    ['Resume uploaded. Submit your application now?'], ['Your resume could not be uploaded'], ["Your file wasn't uploaded"], ['File already uploaded. Replace it?'],
    ['Resume uploaded. Autofill the form from it?'], ['Resume uploaded. Do you agree to the terms?'], ['Leave this page?'],
  ])('leaves “%s” to me', (text) => expect(popup(text)).toEqual([false, []]));
  it('never a submit button in a form, or a link', () => {
    expect(popup('Resume uploaded', '<form><button>OK</button></form>')).toEqual([false, []]);
    expect(popup('Resume uploaded', '<a href="/x"><button type="button">OK</button></a>')).toEqual([false, []]);
  });
});
