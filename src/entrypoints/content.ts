import { adapterFor } from '@/adapters';
import { isGmail, readGmailList } from '@/adapters/gmail';
import { fillOne, type FillOutcome } from '@/engine/fill';
import { ToContent, type ContentHello, type NavReply, type PageInfo } from '@/engine/messages';
import { clickNext, clickStart, confirmUpload, expandSections, findNav, findStart, saveEntries, stepInfo } from '@/engine/navigation';
import { clearMarks, mark, pulse } from '@/engine/outline';
import { setCardStatus, showCard, type CardAction, type CardStatus } from '@/engine/card';
import { looksLikeApplication } from '@/engine/autostart';
import { digitBoxes, idOf, labelOf, parsesResume, scan, shadowOf, visible } from '@/engine/scan';
import { match } from '@/rules/match';
import { isConfirmation } from '@/tracker/log';

// SPEC §6: skip drafting when the page says AI-written answers are not allowed.
const AI_BANNED = /\b(do not|don't|must not|may not|should not|cannot|can't|not (?:permitted|allowed) to|prohibit\w*(?: from)?|refrain from) (?:use|using|submit\w*)\b[^.]{0,60}\b(ai|a\.i\.|chatgpt|gpt|generative|artificial intelligence|llms?|large language models?)\b|\b(ai|chatgpt)[- ](?:generated|written|assisted) (?:answers|responses|content|applications)\b[^.]{0,40}\b(not (?:be )?(?:permitted|allowed|accepted)|prohibited|disqualif\w*)/i;

// For a bug report: the page's markup with sealed components opened (as a <#shadow> child) and nothing I typed:
// input values, scripts, styles and images are left out. Only copied to my clipboard by me.
function structure(root: Element): string {
  const SKIP = new Set(['SCRIPT', 'STYLE', 'SVG', 'IMG', 'NOSCRIPT', 'IFRAME', 'LINK', 'META', 'AUTOAPPLY-CARD', 'AUTOAPPLY-OVERLAY']);
  const out: string[] = [];
  const walk = (n: Node, depth: number) => {
    if (out.length > 20000) return;
    if (n.nodeType === Node.TEXT_NODE) {
      const t = (n.textContent ?? '').trim();
      if (t && !(n.parentElement instanceof HTMLTextAreaElement)) out.push(`${' '.repeat(depth)}${t.slice(0, 200)}`);
      return;
    }
    if (!(n instanceof Element) || SKIP.has(n.tagName.toUpperCase())) return;
    const attrs = [...n.attributes].filter((a) => !/^(value|style|src|srcset|href|d|data-value|definition|configuration)$/i.test(a.name) && !a.name.startsWith('_ng'))
      .map((a) => `${a.name}="${a.value.slice(0, 120).replace(/"/g, "'")}"`).join(' ');
    out.push(`${' '.repeat(depth)}<${n.tagName.toLowerCase()}${attrs ? ' ' + attrs : ''}>`);
    const sr = shadowOf(n);
    if (sr) { out.push(`${' '.repeat(depth + 1)}<#shadow>`); sr.childNodes.forEach((c) => walk(c, depth + 2)); }
    n.childNodes.forEach((c) => walk(c, depth + 1));
  };
  walk(root, 0);
  return out.join('\n');
}

export default defineContentScript({
  matches: ['https://*/*', 'http://*/*'], // every site: job applications live anywhere
  allFrames: true, // embedded Greenhouse boards live in iframes
  main() {
    // Injected on click and also registered for granted sites: never run twice in one frame.
    // A copy left over from before Landed was reloaded is cut off from it: take over from that one.
    const g = globalThis as { __autoapplyAlive?: () => boolean };
    if (g.__autoapplyAlive?.()) return;
    g.__autoapplyAlive = () => { try { return !!browser.runtime.id; } catch { return false; } };
    let els = new Map<string, Element>();
    const navEls = new Map<string, HTMLElement>();
    let stopped = false;
    // Fields I have typed in or am in now (real key presses and edits, not ours).
    const touched = new WeakSet<Element>();
    for (const ev of ['keydown', 'input', 'paste']) document.addEventListener(ev, (e) => { if (e.isTrusted && e.composedPath()[0] instanceof Element) touched.add(e.composedPath()[0] as Element); }, true);
    const mine = (el: Element) => {
      const active = document.hasFocus() ? document.activeElement : null;
      const inside = (x: Element | null) => !!x && (x === el || el.contains(x));
      return (inside(active) && active !== document.body) || [el, ...el.querySelectorAll('input, textarea, select, [contenteditable]')].some((x) => touched.has(x));
    };
    // After an upload: answer a "your resume has been uploaded" pop-up, if one shows within 20 seconds.
    let uploadWatch: ReturnType<typeof setInterval> | undefined;
    const watchUpload = () => {
      clearInterval(uploadWatch);
      let tries = 0;
      uploadWatch = setInterval(() => (stopped || confirmUpload(document, visible) || ++tries >= 40) && clearInterval(uploadWatch), 500);
    };
    const adapter = () => adapterFor(new URL(location.href), document);

    const info = (): PageInfo => {
      const a = adapter();
      return { url: location.href, ats: a.id, job: a.jobInfo(document), viewport: { w: innerWidth, h: innerHeight }, aiBanned: AI_BANNED.test(document.body?.textContent ?? ''), confirmed: isConfirmation((document.querySelector('main, [role=main]') ?? document.body)?.textContent?.slice(0, 5000) ?? '') };
    };

    // A company page that only embeds the application (a Greenhouse or Lever board in an iframe) steps aside,
    // so the run and the panel talk to the board's frame, as they did before every site had this script.
    const BOARD = /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|icims\.com|smartrecruiters\.com|workable\.com|jobvite\.com|bamboohr\.com|recruitee\.com|teamtailor\.com)$/;
    const isBoard = (f: HTMLIFrameElement) => URL.canParse(f.src) && BOARD.test(new URL(f.src).hostname);
    const boardUrl = () => [...document.querySelectorAll('iframe')].find(isBoard)?.src ?? '';
    // The page's own boxes (a newsletter, a search) don't make it the application: only a real form does.
    const hostsBoard = () => {
      if (window !== window.top || !boardUrl() || looksLikeApplication(scan(document).fields, adapter().id)) return false;
      // Databricks: the board's frame is lazy, so its form isn't there until I scroll to it. Load it now.
      for (const f of document.querySelectorAll<HTMLIFrameElement>('iframe[loading=lazy]')) if (isBoard(f)) f.loading = 'eager';
      return true;
    };

    const title = () => (document.querySelector('h1, h2, [role=heading]')?.textContent ?? document.title).trim().slice(0, 300);
    // What identifies a step: where we are, its heading, its step number and the questions on it.
    const fingerprint = () => {
      const s = scan(document);
      const step = stepInfo(document, adapter());
      return [location.origin + location.pathname, title(), step.index ?? '', s.fields.map((f) => `${f.section}|${f.label}`).sort().join('~')].join('#').slice(0, 5000);
    };

    async function handle(msg: ToContent): Promise<unknown> {
      switch (msg.type) {
        case 'hello': {
          const locked = await browser.storage.local.get(null).then(() => false, () => true);
          return { from: 'content', url: location.href, canReadLocal: !locked } satisfies ContentHello;
        }
        case 'mail/read':
          return isGmail(location) ? readGmailList(document) : [];
        case 'page/info':
          return info();
        case 'page/embed':
          return window === window.top ? boardUrl() : '';
        case 'page/structure':
          return structure(document.body);
        case 'page/scan': {
          stopped = false;
          const a = adapter();
          const s = scan(document);
          els = s.els;
          const fields = s.fields
            .map((f) => (a.refine ? a.refine(f, s.els.get(f.id)!) : f))
            .filter((f): f is NonNullable<typeof f> => !!f)
            .map((f) => (a.mapField ? { ...f, hint: f.hint ?? a.mapField(f) ?? undefined } : f));
          return { ...info(), fields, blockers: s.blockers };
        }
        case 'page/fill': {
          const out: FillOutcome[] = [];
          const strategies = adapter().fillStrategies ?? {};
          for (const item of msg.items) {
            if (stopped) break; // Stop is checked before every fill
            const el = els.get(item.id);
            if (!el?.isConnected) {
              out.push({ id: item.id, status: 'failed', reason: 'Field is gone' });
              continue;
            }
            // A field I'm typing in, or have typed in, is mine: leave it.
            if (mine(el)) {
              out.push({ id: item.id, status: 'needs_user', reason: 'You were typing here: left as you have it' });
              continue;
            }
            // Filling moves focus; put my cursor back where it was so I can keep typing.
            const me = document.hasFocus() && document.activeElement !== document.body ? (document.activeElement as HTMLElement | null) : null;
            const caret = me instanceof HTMLInputElement || me instanceof HTMLTextAreaElement ? { start: me.selectionStart, end: me.selectionEnd } : null;
            const custom = strategies[item.type];
            out.push((custom && (await custom(el, item))) || (await fillOne(el, item)));
            if (item.type === 'file' && out.at(-1)!.status === 'filled') watchUpload();
            if (me?.isConnected && document.activeElement !== me) {
              me.focus({ preventScroll: true });
              if (caret?.start != null) try { (me as HTMLInputElement).setSelectionRange(caret.start, caret.end ?? caret.start); } catch { /* not a text type */ }
            }
          }
          return out;
        }
        case 'page/nav': {
          const a = adapter();
          const n = findNav(document, visible, a);
          const el = 'el' in n ? n.el : undefined;
          if (el) navEls.set(idOf(el), el);
          return {
            action: n.action, id: el ? idOf(el) : undefined, evidence: n.evidence.slice(0, 500),
            step: stepInfo(document, a), title: title(), fingerprint: fingerprint(),
          } satisfies NavReply;
        }
        case 'page/expand': {
          // One block per job and school on my resume (Workday's My Experience); existing blocks are kept.
          if (stopped) return { added: 0 };
          // The page reads my resume and adds my jobs and schools itself (SmartRecruiters): no empty blocks from me.
          if (parsesResume(document)) return { added: 0 };
          return { added: await expandSections(document, visible, msg.want) };
        }
        case 'page/saveEntries':
          return { saved: stopped ? [] : saveEntries(document, visible) };
        case 'page/start': {
          // Only a page with no form on it: a job description, or Workday's Apply Manually choice.
          // A search box, a job-alert email or a cookie toggle on a job page isn't the application.
          const formish = scan(document).fields.filter((f) => f.type !== 'checkbox' && !/\b(search|keywords?|alerts?|newsletter|subscribe|talent (community|network)|cookies?)\b/i.test(`${f.label} ${f.section ?? ''}`));
          if (formish.length >= 3 || formish.some((f) => f.type === 'file')) return { clicked: false, evidence: 'The page already has a form' };
          const s = findStart(document, visible);
          if (!s || stopped) return { clicked: false, evidence: 'No start button' };
          return { clicked: clickStart(s.el, document), evidence: s.evidence };
        }
        case 'page/next': {
          const el = navEls.get(msg.id);
          if (!el || stopped) return { kind: 'unknown', evidence: stopped ? 'Stopped' : 'The button is gone' };
          return clickNext(el, document, adapter());
        }
        case 'page/errors': {
          const found = [...document.querySelectorAll('[role=alert], [aria-live=assertive], [aria-invalid="true"], .error, .field-error, [class*="error-message"]')]
            .filter((e) => visible(e) || e.getAttribute('aria-invalid') === 'true')
            .map((e) => (e.getAttribute('aria-invalid') === 'true' ? `${labelOf(e)}: invalid` : (e.textContent ?? '').trim()))
            .filter(Boolean);
          return [...new Set(found)].slice(0, 50).map((t) => t.slice(0, 300));
        }
        case 'page/marks':
          for (const m of msg.marks) {
            const el = els.get(m.id);
            if (el) mark(m.id, el, m.kind);
          }
          return true;
        case 'page/focus': {
          const el = els.get(msg.id);
          if (!el) return false;
          el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
          pulse(msg.id);
          return true;
        }
        case 'page/stop':
          stopped = true;
          return true;
        case 'page/clear':
          clearMarks();
          return true;
        case 'page/status':
          setCardStatus(msg.status);
          return true;
        case 'page/code': {
          // The code box I'm in, if it is one; else the page's own code box. Never any other box.
          const s = scan(document);
          const isCode = (el: Element) => {
            const f = s.fields.find((x) => s.els.get(x.id) === el || digitBoxes(s.els.get(x.id)!).includes(el as HTMLInputElement));
            return !!f && match(f, { adapter: f.hint })?.field === 'otp_code';
          };
          let at: Element | null = document.activeElement;
          while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
          const field = s.fields.find((f) => match(f, { adapter: f.hint })?.field === 'otp_code');
          const target = at && isCode(at) ? at : field ? s.els.get(field.id) : undefined;
          if (!target) return { filled: false };
          const out = await fillOne(target, { id: 'code', type: 'text', value: msg.code });
          return { filled: out.status === 'filled' };
        }
        case 'page/announce': // the worker lost track of frames (single-page apps navigate without reloading)
          if (!hostsBoard()) await browser.runtime.sendMessage({ type: 'content/ready' }).catch(() => {});
          return true;
      }
    }

    browser.runtime.onMessage.addListener((raw, sender, sendResponse) => {
      // Only our worker and pages talk to us; other frames' content scripts are page-controlled.
      if (sender.id !== browser.runtime.id || !sender.url?.startsWith(browser.runtime.getURL('/'))) return;
      const msg = ToContent.safeParse(raw);
      if (!msg.success) return;
      if (msg.data.type !== 'hello' && msg.data.type !== 'page/announce' && msg.data.type !== 'page/status' && msg.data.type !== 'page/embed' && hostsBoard()) return; // the board's frame answers
      handle(msg.data).then(sendResponse, (e: Error) => sendResponse({ error: e.message }));
      return true;
    });
    if (!hostsBoard()) void browser.runtime.sendMessage({ type: 'content/ready' }).catch(() => {});
    // The corner card on an application page (top of the tab only; an embedded board's page shows it for its frame).
    if (window === window.top) {
      const act = (action: CardAction) => void browser.runtime.sendMessage({ type: 'content/card', action }).catch(() => {});
      const check = async () => {
        if (!document.querySelector('input, select, textarea, [role="combobox"], [contenteditable="true"]')) return false; // no form yet: skip the scan
        if (!hostsBoard() && !looksLikeApplication(scan(document).fields, adapter().id)) return false;
        const r = (await browser.runtime.sendMessage({ type: 'content/card', action: 'hello' }).catch(() => null)) as { show?: boolean; status?: CardStatus } | null;
        if (!r?.show) return true;
        showCard(act);
        if (r.status) setCardStatus(r.status);
        return true;
      };
      // Forms often render after load, and single-page sites change pages without reloading: look again for a while.
      let tries = 0, done = false;
      const tick = () => void (!done && !document.hidden && check().then((found) => (found || ++tries > 20) && stop()));
      const timer = setInterval(tick, 1500);
      const stop = () => ((done = true), clearInterval(timer), document.removeEventListener('visibilitychange', tick));
      document.addEventListener('visibilitychange', tick);
      tick();
    }
    // My own answers (real changes, not ours) on a page a run has read: the worker keeps the ones to questions it
    // left to me, to fill them next time. Never sent from pages no run has scanned.
    document.addEventListener('change', (e) => {
      if (!e.isTrusted || !els.size) return;
      const s = scan(document);
      const hit = s.fields.find((f) => s.els.get(f.id) === e.target || s.els.get(f.id)?.contains(e.target as Node));
      const v = hit?.currentValue;
      if (hit && typeof v === 'string' && v.trim()) void browser.runtime.sendMessage({ type: 'content/answered', label: hit.label.slice(0, 300), fieldType: hit.type, value: v.slice(0, 500) }).catch(() => {});
    }, true);
  },
});
