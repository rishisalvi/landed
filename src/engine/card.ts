import { spriteSvg } from '@/assets/sprite';
// A small Landed tab on the edge of an application page (like Simplify's) that opens into a card: Autofill,
// live status, pause/carry on, open the panel. Lives in a closed shadow root, so the page, our scan and the navigation
// classifier never see its buttons; only real clicks count.

export type CardAction = 'fill' | 'toggle' | 'panel';
export type CardStatus = { state: 'idle' | 'running' | 'paused' | 'off' | 'review' | 'stopped'; text: string };

let host: HTMLElement | null = null;
let ui: { root: ShadowRoot; status: HTMLElement; main: HTMLButtonElement; dot: HTMLElement; tab: HTMLElement; card: HTMLElement } | null = null;
let dismissed = false;
let last: CardStatus = { state: 'idle', text: 'Fill this application from your profile.' };

const MAIN: Record<CardStatus['state'], string> = {
  idle: 'Autofill', running: 'Pause', paused: 'Carry on', off: 'Turn on', review: 'Fill again', stopped: 'Autofill',
};

export function showCard(onAction: (a: CardAction) => void) {
  if (host || dismissed) return;
  host = document.createElement('autoapply-card');
  const root = host.attachShadow({ mode: 'closed' });
  // Folded by default: a small sprite tab tucked into the right edge, with a status dot. Click to open.
  root.innerHTML = `<style>
    :host { all: initial; }
    * { box-sizing: border-box; }
    .tab { position: fixed; right: -6px; bottom: 24px; z-index: 2147483647; width: 38px; height: 34px; padding: 0 0 0 4px; cursor: pointer;
      background: #1d1a24; border: 2px solid #0e0c13; box-shadow: -2px 2px 0 #0e0c13; display: grid; place-items: center start; opacity: .85; transition: right .12s, opacity .12s; }
    .tab:hover, .tab:focus-visible { right: 0; opacity: 1; }
    .tab svg { display: block; }
    .dot { position: absolute; top: 2px; left: 2px; width: 6px; height: 6px; background: #6e6680; }
    .dot.running { background: #8cc7c1; animation: blink .8s steps(2, start) infinite; }
    .dot.paused, .dot.off { background: #e3cf8f; }
    .dot.review { background: #d78fb4; }
    @keyframes blink { to { visibility: hidden; } }
    @media (prefers-reduced-motion: reduce) { .dot.running { animation: none; } }
    .card { position: fixed; right: 8px; bottom: 8px; z-index: 2147483647; width: 220px; padding: 8px;
      background: #1d1a24; color: #e9e4ef; border: 2px solid #0e0c13; box-shadow: 3px 3px 0 #0e0c13;
      font: 12px/18px -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif; }
    .head { height: 22px; display: flex; align-items: center; gap: 6px; font-weight: 700; }
    .icon { border: 0; background: none; color: #a39bb0; font: 14px/1 inherit; cursor: pointer; padding: 0; width: 20px; height: 20px; }
    .icon:hover, .link:hover { color: #8cc7c1; }
    .min { margin-left: auto; }
    .status { height: 18px; margin: 4px 0 6px; color: #a39bb0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .row { height: 28px; display: flex; gap: 8px; align-items: center; }
    .main { flex: 1; height: 28px; border: 2px solid #0e0c13; padding: 0 8px; background: #d78fb4; color: #1d1a24; font: inherit; font-weight: 700; cursor: pointer;
      box-shadow: 2px 2px 0 #0e0c13, inset -2px -2px 0 rgba(0,0,0,.15), inset 2px 2px 0 rgba(255,255,255,.2); }
    .main:hover { background: #8cc7c1; }
    .main:active { transform: translate(2px, 2px); box-shadow: none; }
    .link { border: 0; background: none; color: #a39bb0; font: inherit; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; padding: 0; }
    button:focus-visible { outline: 2px solid #8cc7c1; outline-offset: 2px; }
    [hidden] { display: none !important; }
  </style>
  <button class="tab" title="Landed" aria-label="Open Landed" aria-expanded="false"><span class="dot"></span>${spriteSvg(22)}</button>
  <div class="card" role="region" aria-label="Landed" hidden>
    <div class="head">${spriteSvg(18)}Landed<button class="icon min" title="Fold away" aria-label="Fold Landed away">–</button><button class="icon x" title="Hide on this page" aria-label="Hide Landed on this page">×</button></div>
    <div class="status" role="status" aria-live="polite"></div>
    <div class="row"><button class="main"></button><button class="link">Details</button></div>
  </div>`;
  const $ = <T extends Element>(s: string) => root.querySelector(s) as T;
  ui = { root, status: $('.status'), main: $('.main'), dot: $('.dot'), tab: $('.tab'), card: $('.card') };
  const real = (f: () => void) => (e: Event) => e.isTrusted && f(); // the page can't press our buttons
  const open = (yes: boolean) => { ui!.card.hidden = !yes; ui!.tab.hidden = yes; ui!.tab.setAttribute('aria-expanded', String(yes)); };
  ui.tab.addEventListener('click', real(() => open(true)));
  $('.min').addEventListener('click', real(() => open(false)));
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
  ui.status.title = last.text;
  ui.main.textContent = MAIN[last.state];
  ui.dot.className = `dot ${last.state}`;
  ui.tab.title = `Landed: ${last.text}`;
}

export function hideCard() {
  host?.remove();
  host = null;
  ui = null;
}
