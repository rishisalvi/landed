import { ContentHello, ToWorker, type WorkerReply } from '@/engine/messages';
import { fillOne, quickRule, registerFrame, startRun, stopRun } from '@/engine/run';
import { framesKey } from '@/engine/state';

export default defineBackground(() => {
  // Not persisted by Chrome, so set on every worker start, before anything else.
  void browser.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  void browser.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  void browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

  // A navigated tab has new frames; forget the old ones.
  browser.tabs.onUpdated.addListener((tabId, info) => {
    if (info.status === 'loading') void browser.storage.session.remove(framesKey(tabId));
  });
  browser.tabs.onRemoved.addListener((tabId) => void browser.storage.session.remove([framesKey(tabId), `run:${tabId}`]));

  browser.runtime.onMessage.addListener((raw, sender, sendResponse) => {
    if (sender.id !== browser.runtime.id) return;
    const msg = ToWorker.safeParse(raw);
    if (!msg.success) {
      sendResponse({ ok: false, error: 'bad message' } satisfies WorkerReply);
      return;
    }
    // Content scripts may only announce themselves; everything else must come from extension pages.
    const fromPage = !sender.url?.startsWith(browser.runtime.getURL('/')); // extension pages can be tabs too
    if (fromPage !== (msg.data.type === 'content/ready')) {
      sendResponse({ ok: false, error: 'not allowed' } satisfies WorkerReply);
      return;
    }
    handle(msg.data, sender).then(sendResponse, (e: Error) => sendResponse({ ok: false, error: e.message } satisfies WorkerReply));
    return true;
  });
});

async function handle(msg: ToWorker, sender: Browser.runtime.MessageSender): Promise<WorkerReply> {
  switch (msg.type) {
    case 'hello':
      return { ok: true, from: 'worker' };
    case 'hello/tab':
      try {
        const reply = ContentHello.parse(await browser.tabs.sendMessage(msg.tabId, { type: 'hello' }, { frameId: 0 }));
        return { ok: true, content: reply };
      } catch {
        return { ok: false, error: 'no content script in this tab' };
      }
    case 'content/ready':
      await registerFrame(sender.tab!.id!, sender.frameId ?? 0);
      return { ok: true };
    case 'run/start':
      void startRun(msg.tabId, msg.resumeId); // progress goes to storage.session; the panel watches it
      return { ok: true };
    case 'run/stop':
      await stopRun(msg.tabId);
      return { ok: true };
    case 'run/fillOne':
      await fillOne(msg.tabId, msg.key, msg.value);
      return { ok: true };
    case 'run/rule':
      await quickRule(msg.tabId, msg.key, msg.action);
      return { ok: true };
  }
}
