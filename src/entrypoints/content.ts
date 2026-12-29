import { ATS_MATCHES } from '@/adapters/hosts';
import { adapterFor } from '@/adapters';
import { fillOne, type FillOutcome } from '@/engine/fill';
import { ToContent, type ContentHello, type PageInfo } from '@/engine/messages';
import { clearMarks, mark, pulse } from '@/engine/outline';
import { scan } from '@/engine/scan';

export default defineContentScript({
  matches: ATS_MATCHES,
  allFrames: true, // embedded Greenhouse boards live in iframes
  main() {
    let els = new Map<string, Element>();
    let stopped = false;
    const adapter = () => adapterFor(new URL(location.href), document);

    const info = (): PageInfo => {
      const a = adapter();
      return { url: location.href, ats: a.id, job: a.jobInfo(document) };
    };

    async function handle(msg: ToContent): Promise<unknown> {
      switch (msg.type) {
        case 'hello': {
          const locked = await browser.storage.local.get(null).then(() => false, () => true);
          return { from: 'content', url: location.href, canReadLocal: !locked } satisfies ContentHello;
        }
        case 'page/info':
          return info();
        case 'page/scan': {
          stopped = false;
          const a = adapter();
          const s = scan(document);
          els = s.els;
          const fields = a.mapField ? s.fields.map((f) => ({ ...f, hint: a.mapField!(f) ?? undefined })) : s.fields;
          return { ...info(), fields };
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
            const custom = strategies[item.type];
            out.push((custom && (await custom(el, item))) || (await fillOne(el, item)));
          }
          return out;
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
      }
    }

    browser.runtime.onMessage.addListener((raw, sender, sendResponse) => {
      // Only our worker and pages talk to us; other frames' content scripts are page-controlled.
      if (sender.id !== browser.runtime.id || !sender.url?.startsWith(browser.runtime.getURL('/'))) return;
      const msg = ToContent.safeParse(raw);
      if (!msg.success) return;
      handle(msg.data).then(sendResponse, (e: Error) => sendResponse({ error: e.message }));
      return true;
    });
    void browser.runtime.sendMessage({ type: 'content/ready' }).catch(() => {});
  },
});
