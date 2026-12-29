import { ATS_MATCHES } from '@/adapters/hosts';
import { ToContent, type ContentHello } from '@/engine/messages';

export default defineContentScript({
  matches: ATS_MATCHES,
  allFrames: true, // embedded Greenhouse boards live in iframes
  main() {
    browser.runtime.onMessage.addListener((raw, sender, sendResponse) => {
      if (sender.id !== browser.runtime.id || !ToContent.safeParse(raw).success) return;
      browser.storage.local.get(null).then(
        () => false,
        () => true,
      ).then((locked) => {
        sendResponse({ from: 'content', url: location.href, canReadLocal: !locked } satisfies ContentHello);
      });
      return true;
    });
  },
});
