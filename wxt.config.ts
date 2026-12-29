import { defineConfig } from 'wxt';
import { ATS_MATCHES } from './src/adapters/hosts';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'AutoApply',
    description: 'Fills job applications from your local profile and stops before submit.',
    permissions: ['storage', 'sidePanel'],
    host_permissions: ATS_MATCHES,
    action: { default_title: 'AutoApply' },
  },
});
