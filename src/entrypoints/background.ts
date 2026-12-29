import { ContentHello, ToWorker, type WorkerReply } from '@/engine/messages';

export default defineBackground(() => {
  // Not persisted by Chrome, so set on every worker start, before anything else.
  void browser.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  void browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

  browser.runtime.onMessage.addListener((raw, sender, sendResponse) => {
    if (sender.id !== browser.runtime.id) return;
    const msg = ToWorker.safeParse(raw);
    if (!msg.success) {
      sendResponse({ ok: false, error: 'bad message' } satisfies WorkerReply);
      return;
    }
    handle(msg.data).then(sendResponse);
    return true;
  });
});

async function handle(msg: ToWorker): Promise<WorkerReply> {
  switch (msg.type) {
    case 'hello':
      return { ok: true, from: 'worker' };
    case 'hello/tab':
      try {
        const reply = ContentHello.parse(await browser.tabs.sendMessage(msg.tabId, { type: 'hello' }));
        return { ok: true, content: reply };
      } catch {
        return { ok: false, error: 'no content script in this tab' };
      }
  }
}
