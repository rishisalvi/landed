import { spriteSvg } from '@/assets/sprite';
// A small Landed card in the corner of an application page (like Simplify's): Autofill, live status,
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
      background: #1d1a24; color: #e9e4ef; border: 2px solid #0e0c13; outline: 2px solid #3d3749; outline-offset: -4px; padding: 12px 12px 10px;
      box-shadow: 5px 5px 0 #0e0c13; font: 13px/1.4 -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif; }
    .head { display: flex; align-items: center; gap: 8px; font-weight: 700; letter-spacing: .02em; text-shadow: 1px 1px 0 #0e0c13; }
    .logo { display: block; width: 24px; height: 24px; filter: drop-shadow(2px 2px 0 #0e0c13); }
    .x { margin-left: auto; border: 0; background: none; color: #a39bb0; font: inherit; font-size: 16px; cursor: pointer; padding: 0 4px; text-shadow: none; }
    .x:hover, .link:hover { color: #8cc7c1; }
    .status { margin: 6px 0 10px; color: #a39bb0; }
    .row { display: flex; gap: 8px; align-items: center; }
    .main { flex: 1; border: 2px solid #0e0c13; padding: 7px 10px; background: #d78fb4; color: #1d1a24; font: inherit; font-weight: 700; cursor: pointer;
      box-shadow: 3px 3px 0 #0e0c13, inset -2px -2px 0 rgba(0,0,0,.18), inset 2px 2px 0 rgba(255,255,255,.22); }
    .main:hover { background: #8cc7c1; }
    .main:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #0e0c13; }
    .link { border: 0; background: none; color: #a39bb0; font: inherit; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }
    button:focus-visible { outline: 2px solid #8cc7c1; outline-offset: 2px; }
  </style>
  <div class="card" role="region" aria-label="Landed">
    <div class="head"><span class="logo">${spriteSvg(24)}</span>Landed<button class="x" title="Hide on this page" aria-label="Hide Landed on this page">×</button></div>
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
