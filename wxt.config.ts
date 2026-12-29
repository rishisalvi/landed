import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'AutoApply',
    description: 'Fills job applications from your local profile and stops before submit.',
    permissions: ['storage', 'sidePanel', 'scripting'],
    // Every site, granted at install, so no site asks first (SPEC §7). The page script stays idle until I
    // click Fill; nothing leaves the browser either way. `tabs` stays optional: it isn't needed any more.
    host_permissions: ['https://*/*', 'http://*/*'],
    optional_permissions: ['tabs'],
    action: { default_title: 'AutoApply' },
  },
});
