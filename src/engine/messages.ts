import { z } from 'zod';

// Every message crossing a context boundary is parsed with these schemas.
export const ToWorker = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), from: z.enum(['sidepanel', 'options']) }),
  z.object({ type: z.literal('hello/tab'), tabId: z.number().int() }),
]);
export type ToWorker = z.infer<typeof ToWorker>;

export const ToContent = z.discriminatedUnion('type', [z.object({ type: z.literal('hello') })]);
export type ToContent = z.infer<typeof ToContent>;

export const ContentHello = z.object({
  from: z.literal('content'),
  url: z.string(),
  // Self-check for hard rule 8: must be false once the worker has locked storage.local.
  canReadLocal: z.boolean(),
});
export type ContentHello = z.infer<typeof ContentHello>;

export type WorkerReply =
  | { ok: true; from: 'worker' }
  | { ok: true; content: ContentHello }
  | { ok: false; error: string };

export const ask = (msg: ToWorker) => browser.runtime.sendMessage(msg) as Promise<WorkerReply>;

export const describeReply = (r: WorkerReply) =>
  !r.ok ? r.error : 'from' in r ? 'Worker says hello' : `Page says hello from ${r.content.url}`;
