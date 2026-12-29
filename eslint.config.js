import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

// Hard rule 1: no code path may submit a form. Navigation clicks go through src/engine/navigation.ts.
export const submitBan = [
  { selector: "CallExpression[callee.property.name='submit']", message: 'Never submit (hard rule 1).' },
  { selector: "CallExpression[callee.property.name='requestSubmit']", message: 'Never submit (hard rule 1).' },
  { selector: "Literal[value=/^(Numpad)?Enter$/]", message: 'No synthetic Enter (hard rule 1).' },
];

export default tseslint.config(
  { ignores: ['.output/', '.wxt/', 'node_modules/', 'playwright-report/', 'test-results/'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  reactHooks.configs.flat.recommended,
  { files: ['src/**'], rules: { 'no-restricted-syntax': ['error', ...submitBan] } },
  { files: ['scripts/**'], languageOptions: { globals: { URL: 'readonly', console: 'readonly' } } },
);
