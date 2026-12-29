import { describe, expect, it } from 'vitest';
import { ToContent, ToWorker } from '@/engine/messages';

describe('message schemas', () => {
  it.each([
    [{ type: 'hello', from: 'sidepanel' }, true],
    [{ type: 'hello/tab', tabId: 3 }, true],
    [{ type: 'hello/tab', tabId: '3' }, false],
    [{ type: 'hello', from: 'page' }, false],
    [{ type: 'run/start' }, false],
    ['hello', false],
  ])('ToWorker %j → %s', (msg, ok) => {
    expect(ToWorker.safeParse(msg).success).toBe(ok);
  });

  it('ToContent rejects unknown types', () => {
    expect(ToContent.safeParse({ type: 'fill' }).success).toBe(false);
  });
});
