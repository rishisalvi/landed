import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

// Hard rule 1: no code path may submit a form. Navigation clicks go through src/engine/navigation.ts.
export const submitBan = [
  { selector: "CallExpression[callee.property.name='submit']", message: 'Never submit (hard rule 1).' },
  { selector: "CallExpression[callee.property.name='requestSubmit']", message: 'Never submit (hard rule 1).' },
  { selector: "Literal[value=/^(Numpad)?Enter$/]", message: 'No synthetic Enter (hard rule 1).' },
  { selector: "NewExpression[callee.name='SubmitEvent']", message: 'No synthetic submit (hard rule 1).' },
  { selector: "NewExpression[callee.name='Event'][arguments.0.value='submit']", message: 'No synthetic submit (hard rule 1).' },
];
// Page-side code may click only through safeClick (fill.ts) or the navigation module.
const clickBan = [
  { selector: "CallExpression[callee.property.name='click']", message: 'Click page elements only via safeClick or navigation.ts (hard rule 1).' },
  { selector: "NewExpression[callee.name=/^(Mouse|Pointer)Event$/][arguments.0.value='click']", message: 'Click page elements only via safeClick or navigation.ts (hard rule 1).' },
];

export default tseslint.config(
  { ignores: ['.output/', '.wxt/', 'node_modules/', 'playwright-report/', 'test-results/'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  reactHooks.configs.flat.recommended,
  { files: ['src/**'], rules: { 'no-restricted-syntax': ['error', ...submitBan] } },
  {
    files: ['src/engine/**', 'src/adapters/**', 'src/entrypoints/content.ts'],
    ignores: ['src/engine/fill.ts', 'src/engine/navigation.ts'],
    rules: { 'no-restricted-syntax': ['error', ...submitBan, ...clickBan] },
  },
  { files: ['scripts/**'], languageOptions: { globals: { URL: 'readonly', console: 'readonly', process: 'readonly' } } },
);
