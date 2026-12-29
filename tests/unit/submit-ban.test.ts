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
  ])('flags %s', async (code) => {
    const [result] = await eslint.lintText(code, { filePath: 'src/engine/x.ts' });
    expect(result!.messages.map((m) => m.message)).toContainEqual(expect.stringContaining('hard rule 1'));
  });

  it('allows ordinary code', async () => {
    const [result] = await eslint.lintText('export const x = 1;\n', { filePath: 'src/engine/x.ts' });
    expect(result!.messages).toEqual([]);
  });
});
