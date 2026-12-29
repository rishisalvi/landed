import { chromium, type BrowserContext } from '@playwright/test';

// Page-context code in evaluate() runs where `chrome` exists.
export declare const chrome: typeof browser;

const EXT = new URL('../../.output/chrome-mv3', import.meta.url).pathname;

// Bundled Chromium (branded Chrome ignores --load-extension). Every http(s) request is aborted unless `serve` handles it.
export async function launch(serve: Record<string, string> = {}): Promise<{ context: BrowserContext; extId: string }> {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  await context.route(/^https?:/, (route) => {
    const hit = Object.entries(serve).find(([url]) => route.request().url().startsWith(url));
    return hit ? route.fulfill({ path: hit[1] }) : route.abort();
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  return { context, extId: new URL(worker.url()).host };
}
