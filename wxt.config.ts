import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'AutoApply',
    description: 'Fills job applications from your local profile and stops before submit.',
    permissions: ['storage', 'sidePanel', 'scripting'],
    // Other sites, one origin at a time, only when I click "Allow on this site" (SPEC §7).
    // `tabs` is only to read that tab's address so the request names the right site.
    optional_permissions: ['tabs'],
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    action: { default_title: 'AutoApply' },
  },
});
