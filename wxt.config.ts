import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'AutoApply',
    description: 'Fills job applications from your local profile and stops before submit.',
    permissions: ['storage', 'sidePanel'],
    action: { default_title: 'AutoApply' },
  },
});
