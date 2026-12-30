import { chromium, type BrowserContext } from '@playwright/test';

// Page-context code in evaluate() runs where `chrome` exists.
export declare const chrome: typeof browser;

const EXT = new URL('../../.output/chrome-mv3', import.meta.url).pathname;

// Bundled Chromium (branded Chrome ignores --load-extension). Every http(s) request is aborted unless `serve` handles it.
export async function launch(serve: Record<string, string> = {}): Promise<{ context: BrowserContext; extId: string; requests: string[] }> {
  const requests: string[] = []; // every http(s) request seen, served or aborted
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  await context.route(/^https?:/, (route) => {
    requests.push(route.request().url());
    const hit = Object.entries(serve).find(([url]) => route.request().url().startsWith(url));
    return hit ? route.fulfill({ path: hit[1] }) : route.abort();
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await spyOnFetch(worker);
  return { context, extId: new URL(worker.url()).host, requests };
}

// Records every fetch the service worker makes (the only context allowed to call the network).
export async function spyOnFetch(worker: import('@playwright/test').Worker) {
  await worker.evaluate(() => {
    const g = globalThis as unknown as { __fetches?: string[]; fetch: typeof fetch };
    if (g.__fetches) return;
    g.__fetches = [];
    const real = g.fetch.bind(globalThis);
    g.fetch = (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      g.__fetches!.push(url);
      // Tests never reach the real API (hard rule 9): a canned reply stands in for api.anthropic.com.
      const mock = (globalThis as unknown as { __mockApi?: object }).__mockApi;
      // Gmail's feed is never really fetched in tests: a canned feed if the test set one, else signed out.
      if (url.startsWith('https://mail.google.com/')) {
        const feed = (globalThis as unknown as { __mockFeed?: string }).__mockFeed;
        return Promise.resolve(new Response(feed && url.includes('/u/0/') ? feed : '<html>Sign in</html>', { status: 200 }));
      }
      if (url.startsWith('https://api.anthropic.com/')) {
        return Promise.resolve(mock ? new Response(JSON.stringify(mock), { status: 200, headers: { 'content-type': 'application/json' } }) : new Response('{"type":"error","error":{"type":"api_error","message":"no mock"}}', { status: 500 }));
      }
      return real(input, init);
    };
  });
}
export const workerFetches = async (context: BrowserContext) =>
  ((await context.serviceWorkers()[0]?.evaluate(() => (globalThis as unknown as { __fetches?: string[] }).__fetches)) ?? null) as string[] | null;

// The extension has no host permissions, so tabs' URLs are hidden from it: find a job tab by asking each
// tab's content script where it is. Runs in an extension page.
export const tabIdFor = (extPage: import('@playwright/test').Page, url: string) =>
  extPage.evaluate(async (want) => {
    for (let i = 0; i < 50; i++) {
      for (const t of await chrome.tabs.query({})) {
        const r = (await chrome.runtime.sendMessage({ type: 'hello/tab', tabId: t.id })) as { content?: { url: string } };
        if (r.content?.url.startsWith(want)) return t.id!;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`no tab at ${want}`);
  }, url);
