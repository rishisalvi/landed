import { z } from 'zod';

// Every message crossing a context boundary is parsed with these schemas.

const tabId = z.number().int();

export const ToWorker = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), from: z.enum(['sidepanel', 'options']) }),
  z.object({ type: z.literal('hello/tab'), tabId }),
  z.object({ type: z.literal('gmail/check') }),
  z.object({ type: z.literal('content/ready') }),
  z.object({ type: z.literal('content/card'), action: z.enum(['hello', 'fill', 'toggle', 'panel']) }), // the on-page card
  z.object({ type: z.literal('content/answered'), label: z.string().max(300), fieldType: z.string().max(20), value: z.string().max(500) }),
  z.object({ type: z.literal('run/start'), tabId, resumeId: z.string() }),
  z.object({ type: z.literal('run/stop'), tabId }),
  z.object({ type: z.literal('run/pause'), tabId }),
  z.object({ type: z.literal('run/resume'), tabId }),
  z.object({ type: z.literal('run/toggle'), tabId }),
  z.object({ type: z.literal('run/marks'), tabId }),
  z.object({ type: z.literal('run/fillOne'), tabId, key: z.string(), value: z.string(), ai: z.boolean().optional() }),
  z.object({ type: z.literal('tracker/mark'), tabId }),
  z.object({ type: z.literal('site/enable'), tabId, origin: z.string().regex(/^https?:\/\/[^/]+$/) }),
  z.object({ type: z.literal('ai/test') }),
  z.object({ type: z.literal('ai/estimate'), tabId, key: z.string() }),
  z.object({
    type: z.literal('ai/draft'), tabId, key: z.string(), mode: z.enum(['new', 'shorter', 'specific']),
    instruction: z.string().max(500).optional(), answers: z.array(z.string().max(1000)).max(20).optional(),
    reason: z.string().max(500).optional(), previous: z.string().max(20_000).optional(),
  }),
  z.object({ type: z.literal('ai/cancel'), tabId, key: z.string() }),
  z.object({ type: z.literal('ai/parseResume'), preview: z.string().max(100_000) }),
  z.object({ type: z.literal('run/rule'), tabId, key: z.string(), action: z.enum(['always', 'never', 'once']) }),
]);
export type ToWorker = z.infer<typeof ToWorker>;

const ControlType = z.enum(['text', 'textarea', 'number', 'select', 'radio', 'checkbox', 'combobox', 'typeahead', 'multiselect', 'date', 'date_split', 'phone', 'file', 'richtext']);
const Value = z.union([z.string(), z.array(z.string())]);
export const FillItemSchema = z.object({
  id: z.string(),
  type: ControlType,
  value: Value,
  alternatives: z.array(z.string()).optional(),
  heard: z.string().max(200).optional(), // a how-did-you-hear list: the company's name, for pickHeard
  file: z.object({ name: z.string(), mime: z.string(), dataB64: z.string() }).optional(),
});
export const MarkKind = z.enum(['filled', 'review', 'needs_user']);

export const ToContent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello') }),
  z.object({ type: z.literal('page/info') }),
  z.object({ type: z.literal('page/embed') }), // the address of an application form embedded in this page, or ''
  z.object({ type: z.literal('page/structure') }), // the page's markup with sealed components opened, values removed
  z.object({ type: z.literal('mail/read') }),
  z.object({ type: z.literal('page/code'), code: z.string().regex(/^[A-Za-z0-9]{3,10}$/) }), // a one-time code from my Gmail, for the code box
  z.object({ type: z.literal('page/status'), status: z.object({ state: z.enum(['idle', 'running', 'paused', 'off', 'review', 'stopped']), text: z.string().max(300) }) }), // my open Gmail tab's inbox list, for a one-time code
  z.object({ type: z.literal('page/scan') }),
  z.object({ type: z.literal('page/fill'), items: z.array(FillItemSchema) }),
  z.object({ type: z.literal('page/marks'), marks: z.array(z.object({ id: z.string(), kind: MarkKind })) }),
  z.object({ type: z.literal('page/focus'), id: z.string() }),
  z.object({ type: z.literal('page/stop') }),
  z.object({ type: z.literal('page/nav') }),
  z.object({ type: z.literal('page/next'), id: z.string() }),
  z.object({ type: z.literal('page/start') }),
  z.object({ type: z.literal('page/saveEntries') }), // click "Save education entry" buttons (src/engine/navigation.ts)
  z.object({ type: z.literal('page/errors') }),
  z.object({ type: z.literal('page/clear') }),
  z.object({ type: z.literal('page/announce') }),
  z.object({ type: z.literal('page/expand'), want: z.object({ experience: z.number().int().min(0).max(10), education: z.number().int().min(0).max(10), languages: z.number().int().min(0).max(10), websites: z.number().int().min(0).max(10).default(0) }) }),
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
  maxLength: z.number().optional(),
  dateFormat: z.string().max(20).optional(),
  datePart: z.enum(['year', 'month', 'day']).optional(),
  viaButton: z.boolean().optional(),
});
export const JobInfo = z.object({ company: z.string().max(300).optional(), role: z.string().max(300).optional(), description: z.string().max(20_000).optional(), location: z.string().max(300).optional() });
export const PageInfo = z.object({ url: z.string(), ats: z.string(), job: JobInfo, viewport: z.object({ w: z.number(), h: z.number() }).optional(), aiBanned: z.boolean().default(false), confirmed: z.boolean().default(false) });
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
export const StartReply = z.object({ clicked: z.boolean(), evidence: z.string().max(500) });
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
  | { ok: true; [k: string]: unknown }
  | { ok: false; error: string; [k: string]: unknown };

export const ask = (msg: ToWorker) => browser.runtime.sendMessage(msg) as Promise<WorkerReply>;

export const MailReply = z.array(z.object({ from: z.string().max(500), subject: z.string().max(1000), snippet: z.string().max(2000), time: z.number().or(z.nan()) })).max(30);
