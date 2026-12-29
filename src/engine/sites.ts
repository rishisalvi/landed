// Sites outside the known ATS hosts: the content script runs there only after I granted that origin.
const SCRIPT = '/content-scripts/content.js';
const idFor = (origin: string) => `site:${origin}`;

export async function enableSite(tabId: number, origin: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const pattern = `${origin}/*`;
  if (!(await browser.permissions.contains({ origins: [pattern] }))) return { ok: false, error: 'AutoApply has no access to this site yet' };
  const id = idFor(origin);
  const have = await browser.scripting.getRegisteredContentScripts({ ids: [id] });
  // Registered so it loads again after each step's page load.
  if (!have.length) await browser.scripting.registerContentScripts([{ id, matches: [pattern], js: [SCRIPT], allFrames: true, runAt: 'document_idle', persistAcrossSessions: true }]);
  await browser.scripting.executeScript({ target: { tabId, allFrames: true }, files: [SCRIPT] }); // the page already open
  return { ok: true };
}

// Access removed in Chrome's settings: stop loading there too.
export async function pruneSites() {
  const scripts = await browser.scripting.getRegisteredContentScripts();
  for (const s of scripts.filter((s) => s.id.startsWith('site:'))) {
    if (!(await browser.permissions.contains({ origins: s.matches ?? [] }))) await browser.scripting.unregisterContentScripts({ ids: [s.id] });
  }
}
