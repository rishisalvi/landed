// A small AutoApply card in the corner of an application page (like Simplify's): Autofill, live status,
// pause/carry on, open the panel. Lives in a closed shadow root, so the page, our scan and the navigation
// classifier never see its buttons; only real clicks count.

export type CardAction = 'fill' | 'toggle' | 'panel';
export type CardStatus = { state: 'idle' | 'running' | 'paused' | 'off' | 'review' | 'stopped'; text: string };

let host: HTMLElement | null = null;
let ui: { root: ShadowRoot; status: HTMLElement; main: HTMLButtonElement } | null = null;
let dismissed = false;
let last: CardStatus = { state: 'idle', text: 'Fill this application from your profile.' };

const MAIN: Record<CardStatus['state'], string> = {
  idle: 'Autofill', running: 'Pause', paused: 'Carry on', off: 'Turn on', review: 'Fill again', stopped: 'Autofill',
};

export function showCard(onAction: (a: CardAction) => void) {
  if (host || dismissed) return;
  host = document.createElement('autoapply-card');
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
    :host { all: initial; }
    .card { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; width: 264px; box-sizing: border-box;
      background: #fff; color: #1f2328; border: 1px solid #d0d7de; border-radius: 12px; padding: 12px 12px 10px;
      box-shadow: 0 8px 24px rgba(31,35,40,.16); font: 13px/1.4 system-ui, -apple-system, sans-serif; }
    .head { display: flex; align-items: center; gap: 8px; font-weight: 600; }
    .logo { width: 20px; height: 20px; border-radius: 6px; background: #4f46e5; color: #fff; display: grid; place-items: center; font-size: 12px; }
    .x { margin-left: auto; border: 0; background: none; color: #656d76; font-size: 16px; cursor: pointer; padding: 2px 4px; border-radius: 4px; }
    .x:hover, .link:hover { color: #1f2328; }
    .status { margin: 6px 0 10px; color: #424a53; }
    .row { display: flex; gap: 8px; align-items: center; }
    .main { flex: 1; border: 0; border-radius: 8px; padding: 7px 10px; background: #4f46e5; color: #fff; font: inherit; font-weight: 600; cursor: pointer; }
    .main:hover { background: #4338ca; }
    .link { border: 0; background: none; color: #656d76; font: inherit; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }
    button:focus-visible { outline: 2px solid #4f46e5; outline-offset: 2px; }
  </style>
  <div class="card" role="region" aria-label="AutoApply">
    <div class="head"><span class="logo" aria-hidden="true">A</span>AutoApply<button class="x" title="Hide on this page" aria-label="Hide AutoApply on this page">×</button></div>
    <div class="status" role="status" aria-live="polite"></div>
    <div class="row"><button class="main"></button><button class="link">Details</button></div>
  </div>`;
  const $ = <T extends Element>(s: string) => root.querySelector(s) as T;
  ui = { root, status: $('.status'), main: $('.main') };
  const real = (f: () => void) => (e: Event) => e.isTrusted && f(); // the page can't press our buttons
  $('.x').addEventListener('click', real(() => { dismissed = true; hideCard(); }));
  $('.link').addEventListener('click', real(() => onAction('panel')));
  ui.main.addEventListener('click', real(() => onAction(last.state === 'idle' || last.state === 'stopped' || last.state === 'review' ? 'fill' : 'toggle')));
  document.documentElement.appendChild(host);
  render();
}

export function setCardStatus(s: CardStatus) {
  last = s;
  render();
}

function render() {
  if (!ui) return;
  ui.status.textContent = last.text;
  ui.main.textContent = MAIN[last.state];
}

export function hideCard() {
  host?.remove();
  host = null;
  ui = null;
}
