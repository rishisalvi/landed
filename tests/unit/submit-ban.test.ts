import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

// Guards the guard: the lint rule behind hard rule 1 must keep catching these.
const eslint = new ESLint();

describe('submit ban lint rule', () => {
  it.each([
    'form.submit();',
    'form.requestSubmit();',
    "el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));",
    "el.dispatchEvent(new KeyboardEvent('keydown', { code: 'NumpadEnter' }));",
    "form.dispatchEvent(new Event('submit', { bubbles: true }));",
    "form.dispatchEvent(new SubmitEvent('submit'));",
  ])('flags %s', async (code) => {
    const [result] = await eslint.lintText(code, { filePath: 'src/engine/x.ts' });
    expect(result!.messages.map((m) => m.message)).toContainEqual(expect.stringContaining('hard rule 1'));
  });

  it.each(['src/engine/scan.ts', 'src/adapters/x/index.ts', 'src/entrypoints/content.ts'])('page-side clicks outside the guards are flagged in %s', async (filePath) => {
    for (const code of ['el.click();', "el.dispatchEvent(new MouseEvent('click'));"]) {
      const [result] = await eslint.lintText(code, { filePath });
      expect(result!.messages.map((m) => m.message), code).toContainEqual(expect.stringContaining('safeClick'));
    }
  });

  it.each(['src/engine/fill.ts', 'src/engine/navigation.ts'])('the click guards themselves may click (%s)', async (filePath) => {
    const [result] = await eslint.lintText('export const go = (el: HTMLElement) => el.click();\n', { filePath });
    expect(result!.messages).toEqual([]);
  });

  it('allows ordinary code', async () => {
    const [result] = await eslint.lintText('export const x = 1;\n', { filePath: 'src/engine/x.ts' });
    expect(result!.messages).toEqual([]);
  });
});
