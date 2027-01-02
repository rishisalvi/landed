import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  // The service worker is one file by necessity (MV3 workers can't load chunks later) and holds the
  // Claude SDK, about 700 kB. It loads from disk, so the web-page 500 kB warning doesn't apply.
  vite: () => ({ build: { chunkSizeWarningLimit: 800 } }),
  manifest: {
    name: 'Landed',
    description: 'Fills job applications from your local profile and stops before submit.',
    // downloads: the automatic backup file in Downloads/Landed (src/profile/autobackup.ts); .ui hides its bubble.
    // unlimitedStorage: scanned references and transcripts can pass storage.local's 10 MB limit.
    permissions: ['storage', 'unlimitedStorage', 'sidePanel', 'scripting', 'downloads', 'downloads.ui'],
    // Every site, granted at install, so no site asks first (SPEC §7). The page script stays idle until I
    // click Fill; nothing leaves the browser either way. `tabs` stays optional: it isn't needed any more.
    host_permissions: ['https://*/*', 'http://*/*'],
    optional_permissions: ['tabs'],
    action: { default_title: 'Landed' },
    // Turn Landed off in this tab to change things by hand, and on again. Control, not Cmd, on a Mac
    // (Cmd+Q quits Chrome). Changeable at chrome://extensions/shortcuts.
    commands: {
      'toggle-autoapply': { suggested_key: { default: 'Ctrl+Q', mac: 'MacCtrl+Q' }, description: 'Turn Landed off or on in this tab' },
      // The newest code for this site from my Gmail, into the code box (hard rule 5's exception: same rules).
      'fetch-code': { suggested_key: { default: 'Ctrl+Shift+K', mac: 'MacCtrl+Shift+K' }, description: 'Fetch the verification code from Gmail into this page' },
    },
  },
});
