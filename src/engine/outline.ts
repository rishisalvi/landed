// On-page outlines in an overlay of our own: the page's DOM (and its framework) is never modified,
// and no events reach the fields. Color is always paired with an icon.

export type Mark = 'filled' | 'review' | 'needs_user';

const STYLE: Record<Mark, { color: string; icon: string; label: string }> = {
  filled: { color: '#1a7f37', icon: '✓', label: 'Filled' },
  review: { color: '#9a6700', icon: '!', label: 'Check this' },
  needs_user: { color: '#cf222e', icon: '✕', label: 'Needs you' },
};

let host: HTMLElement | null = null;
let layer: HTMLElement | null = null;
const marks = new Map<string, { el: Element; box: HTMLElement }>();
let frame = 0;

function ensure() {
  if (layer) return layer;
  host = document.createElement('autoapply-overlay');
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
    .box { position: fixed; pointer-events: none; border: 2px solid; border-radius: 4px; box-sizing: border-box; z-index: 2147483646; }
    .tag { position: absolute; top: -10px; right: -10px; width: 18px; height: 18px; border-radius: 9px; color: #fff;
           font: bold 12px/18px system-ui, sans-serif; text-align: center; }
    .pulse { animation: pulse 0.9s ease-out 2; }
    @keyframes pulse { 50% { box-shadow: 0 0 0 6px currentColor; } }
    @media (prefers-reduced-motion: reduce) { .pulse { animation: none; outline: 3px solid currentColor; } }
  </style><div></div>`;
  layer = root.lastElementChild as HTMLElement;
  document.documentElement.appendChild(host);
  addEventListener('scroll', schedule, true);
  addEventListener('resize', schedule);
  return layer;
}

function place() {
  frame = 0;
  for (const { el, box } of marks.values()) {
    const target = el.closest('fieldset') && el instanceof HTMLInputElement && /radio|checkbox/.test(el.type) ? el.closest('fieldset')! : el;
    const r = target.getBoundingClientRect();
    Object.assign(box.style, { left: `${r.left - 3}px`, top: `${r.top - 3}px`, width: `${r.width + 6}px`, height: `${r.height + 6}px`, display: r.width ? '' : 'none' });
  }
}
const schedule = () => (frame ||= requestAnimationFrame(place));

export function mark(id: string, el: Element, kind: Mark) {
  const s = STYLE[kind];
  let m = marks.get(id);
  if (!m) {
    const box = document.createElement('div');
    box.className = 'box';
    box.innerHTML = '<span class="tag"></span>';
    ensure().appendChild(box);
    m = { el, box };
    marks.set(id, m);
  }
  m.el = el;
  m.box.style.borderColor = m.box.style.color = s.color;
  const tag = m.box.firstElementChild as HTMLElement;
  tag.textContent = s.icon;
  tag.title = s.label;
  tag.style.background = s.color;
  schedule();
}

export function pulse(id: string) {
  const box = marks.get(id)?.box;
  if (!box) return;
  box.classList.remove('pulse');
  void box.offsetWidth; // restart the animation
  box.classList.add('pulse');
}

export function clearMarks() {
  marks.clear();
  host?.remove();
  host = layer = null;
  removeEventListener('scroll', schedule, true);
  removeEventListener('resize', schedule);
}
