import { handleAi } from '@/ai/worker';
import { enableSite, pruneSites } from '@/engine/sites';
import { onPageLoad, recordApplication } from '@/tracker/record';
import { ContentHello, ToWorker, type WorkerReply } from '@/engine/messages';
import { fillOne, noteAnswer, toggleRun, maybeAutoStart, showMarks, onTopFrameReady, pauseRun, quickRule, recoverRuns, registerFrame, resumeRun, startRun, stopRun } from '@/engine/run';
import { controlKey, framesKey, runKey } from '@/engine/state';

export default defineBackground(() => {
  // Not persisted by Chrome, so set on every worker start, before anything else.
  void browser.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  void browser.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  void browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  void recoverRuns();
  void pruneSites();
  // Wakes the worker at browser start so the storage lock is applied before job tabs load.
  browser.runtime.onStartup.addListener(() => {});

  // A navigated tab has new frames; forget the old ones.
  browser.tabs.onUpdated.addListener((tabId, info) => {
    if (info.status === 'loading') void browser.storage.session.remove(framesKey(tabId));
  });
  browser.tabs.onRemoved.addListener((tabId) => void browser.storage.session.remove([framesKey(tabId), runKey(tabId), controlKey(tabId)]));

  // Ctrl+Q: off and on again, in the tab I'm looking at.
  browser.commands.onCommand.addListener((command, tab) => {
    if (command !== 'toggle-autoapply') return;
    void (async () => {
      const id = tab?.id ?? (await browser.tabs.query({ active: true, currentWindow: true }))[0]?.id;
      if (id !== undefined) await toggleRun(id);
    })();
  });
  browser.runtime.onMessage.addListener((raw, sender, sendResponse) => {
    if (sender.id !== browser.runtime.id) return;
    const msg = ToWorker.safeParse(raw);
    if (!msg.success) {
      sendResponse({ ok: false, error: 'bad message' } satisfies WorkerReply);
      return;
    }
    // Content scripts may only announce themselves and report my own answers; everything else must come from extension pages.
    const fromPage = !sender.url?.startsWith(browser.runtime.getURL('/')); // extension pages can be tabs too
    if (fromPage !== (msg.data.type === 'content/ready' || msg.data.type === 'content/answered')) {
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
      // The page itself first, then any frame: embedded application forms run only inside their iframe.
      for (const opts of [{ frameId: 0 }, {}]) {
        try {
          return { ok: true, content: ContentHello.parse(await browser.tabs.sendMessage(msg.tabId, { type: 'hello' }, opts)) };
        } catch {
          /* try the next */
        }
      }
      return { ok: false, error: 'no content script in this tab' };
    case 'content/answered':
      await noteAnswer(sender.tab!.id!, msg.label, msg.fieldType, msg.value);
      return { ok: true };
    case 'content/ready':
      await registerFrame(sender.tab!.id!, sender.frameId ?? 0);
      void maybeAutoStart(sender.tab!.id!, sender.frameId ?? 0).catch(() => {});
      if (!sender.frameId) void onPageLoad(sender.tab!.id!).catch(() => {}).then(() => onTopFrameReady(sender.tab!.id!));
      return { ok: true };
    case 'tracker/mark':
      return (await recordApplication(msg.tabId, false)) ? { ok: true } : { ok: false, error: 'No run in this tab to record' };
    case 'run/start':
      await startRun(msg.tabId, msg.resumeId); // returns once started; progress goes to storage.session
      return { ok: true };
    case 'run/stop':
      await stopRun(msg.tabId);
      return { ok: true };
    case 'run/toggle':
      await toggleRun(msg.tabId);
      return { ok: true };
    case 'run/marks':
      await showMarks(msg.tabId);
      return { ok: true };
    case 'run/pause':
      await pauseRun(msg.tabId);
      return { ok: true };
    case 'run/resume':
      void resumeRun(msg.tabId);
      return { ok: true };
    case 'run/fillOne':
      await fillOne(msg.tabId, msg.key, msg.value, msg.ai);
      return { ok: true };
    case 'site/enable':
      return enableSite(msg.tabId, msg.origin);
    case 'ai/test':
    case 'ai/estimate':
    case 'ai/draft':
    case 'ai/cancel':
    case 'ai/parseResume':
      return (await handleAi(msg)) as WorkerReply;
    case 'run/rule':
      await quickRule(msg.tabId, msg.key, msg.action);
      return { ok: true };
  }
}
