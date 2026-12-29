import { z } from 'zod';

// Every message crossing a context boundary is parsed with these schemas.

const tabId = z.number().int();

export const ToWorker = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), from: z.enum(['sidepanel', 'options']) }),
  z.object({ type: z.literal('hello/tab'), tabId }),
  z.object({ type: z.literal('content/ready') }),
  z.object({ type: z.literal('run/start'), tabId, resumeId: z.string() }),
  z.object({ type: z.literal('run/stop'), tabId }),
  z.object({ type: z.literal('run/pause'), tabId }),
  z.object({ type: z.literal('run/resume'), tabId }),
  z.object({ type: z.literal('run/fillOne'), tabId, key: z.string(), value: z.string() }),
  z.object({ type: z.literal('run/rule'), tabId, key: z.string(), action: z.enum(['always', 'never', 'once']) }),
]);
export type ToWorker = z.infer<typeof ToWorker>;

const ControlType = z.enum(['text', 'textarea', 'number', 'select', 'radio', 'checkbox', 'combobox', 'typeahead', 'multiselect', 'date', 'date_split', 'phone', 'file', 'richtext']);
const Value = z.union([z.string(), z.array(z.string())]);
export const FillItemSchema = z.object({
  id: z.string(),
  type: ControlType,
  value: Value,
  file: z.object({ name: z.string(), mime: z.string(), dataB64: z.string() }).optional(),
});
export const MarkKind = z.enum(['filled', 'review', 'needs_user']);

export const ToContent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello') }),
  z.object({ type: z.literal('page/info') }),
  z.object({ type: z.literal('page/scan') }),
  z.object({ type: z.literal('page/fill'), items: z.array(FillItemSchema) }),
  z.object({ type: z.literal('page/marks'), marks: z.array(z.object({ id: z.string(), kind: MarkKind })) }),
  z.object({ type: z.literal('page/focus'), id: z.string() }),
  z.object({ type: z.literal('page/stop') }),
  z.object({ type: z.literal('page/nav') }),
  z.object({ type: z.literal('page/next'), id: z.string() }),
  z.object({ type: z.literal('page/errors') }),
  z.object({ type: z.literal('page/clear') }),
]);
export type ToContent = z.infer<typeof ToContent>;

// Content → worker replies are untrusted page-derived data: validated before use.
const Match = z.object({
  field: z.string(),
  confidence: z.number(),
  source: z.enum(['adapter', 'autocomplete', 'synonym', 'saved', 'fuzzy', 'ai']),
  evidence: z.string(),
  negated: z.boolean().optional(),
  country: z.string().optional(),
});
export const Descriptor = z.object({
  id: z.string(),
  frameId: z.number(),
  label: z.string().max(2000),
  help: z.string().optional(),
  section: z.string().max(500).optional(),
  type: ControlType,
  options: z.array(z.string()).max(1000).optional(),
  required: z.enum(['yes', 'no', 'unknown']),
  currentValue: Value.nullable(),
  autocomplete: z.string().optional(),
  repeatIndex: z.number().optional(),
  hint: Match.optional(),
});
export const JobInfo = z.object({ company: z.string().optional(), role: z.string().optional(), description: z.string().optional(), location: z.string().optional() });
export const PageInfo = z.object({ url: z.string(), ats: z.string(), job: JobInfo, viewport: z.object({ w: z.number(), h: z.number() }).optional() });
export type PageInfo = z.infer<typeof PageInfo>;
export const ScanReply = PageInfo.extend({ fields: z.array(Descriptor), blockers: z.array(z.enum(['captcha', 'account', 'sign_in'])).default([]) });
export const NavReply = z.object({
  action: z.enum(['next', 'final', 'unknown', 'none']),
  id: z.string().optional(),
  evidence: z.string().max(500),
  step: z.object({ index: z.number().optional(), total: z.number().optional(), isReview: z.boolean() }),
  title: z.string().max(300),
  fingerprint: z.string().max(5000),
});
export type NavReply = z.infer<typeof NavReply>;
export const ClickReply = z.object({ kind: z.enum(['next', 'submit', 'other', 'unknown']), evidence: z.string().max(500) });
export const ErrorsReply = z.array(z.string().max(300)).max(50);
export const FillReply = z.array(z.object({ id: z.string(), status: z.enum(['filled', 'failed', 'needs_user']), reason: z.string().optional() }));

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
  | { ok: true }
  | { ok: false; error: string };

export const ask = (msg: ToWorker) => browser.runtime.sendMessage(msg) as Promise<WorkerReply>;

export const describeReply = (r: WorkerReply) =>
  !r.ok ? r.error : 'from' in r ? 'Worker says hello' : 'content' in r ? `Page says hello from ${r.content.url}` : 'OK';
