import { beforeEach, describe, expect, it } from 'vitest';
import { classify, clickNext, findNav, stepInfo } from '@/engine/navigation';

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
