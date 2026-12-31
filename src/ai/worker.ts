import { loadProfile } from '@/profile/store';
import { loadRun } from '@/engine/state';
import { PageInfo, type ToWorker } from '@/engine/messages';
import { AI_ERROR_TEXT, testKey } from './client';
import { aiMayAnswer, draft, draftFacts, type DraftReq } from './draft';
import { loadBackground } from './background';
import { buildPrompt, type Limit } from './prompt';
import { estimate } from './pricing';
import { parseWithClaude } from './parse';
import { loadAi, loadKey, loadUsage, recordSpend } from './settings';

// Worker-only. Every function here runs because I clicked something, except classify (an opt-in setting).

const inflight = new Map<string, AbortController>();

// "Max 500 characters", "up to 200 words", "(250 words or less)"; else the field's maxlength.
export function limitOf(label: string, maxLength?: number): Limit | undefined {
  const m = label.match(/(?:max(?:imum)?\.?|up to|no more than|limit(?:ed)? to|under|at most)\s*(\d[\d,]*)\s*(characters|chars?|words)/i) ?? label.match(/(\d[\d,]*)\s*(characters|chars?|words)\s*(?:max|or less|or fewer|limit)/i);
  const n = m ? Number(m[1]!.replace(/,/g, '')) : 0;
  const fromLabel = m ? (/word/i.test(m[2]!) ? { words: n } : { chars: n }) : undefined;
  if (maxLength && maxLength < 100_000) return { ...fromLabel, chars: Math.min(maxLength, fromLabel?.chars ?? Infinity) };
  return fromLabel;
}

// Writing tools in the side panel: drafts to copy, never typed into a page or sent (hard rules 2 and 3 still apply).
export const TOOLS: Record<string, { label: string; ask: (role: string, company: string) => string; limit: Limit }> = {
  cover_letter: { label: 'Cover letter', ask: (r, c) => `Write a cover letter for the ${r} role at ${c}. Use only the facts given; no address block or date.`, limit: { words: 350 } },
  follow_up: { label: 'Follow-up email', ask: (r, c) => `Write a short, polite email to the recruiter at ${c} following up on my application for the ${r} role. Include a subject line.`, limit: { words: 150 } },
  referral: { label: 'Referral request', ask: (r, c) => `Write a short LinkedIn message to someone who works at ${c}, asking whether they would be open to referring me for the ${r} role.`, limit: { chars: 300 } }, // a LinkedIn connection note's limit
};

// The job in the tab, for a writing tool used before any run.
const pageOf = (tabId: number) => browser.tabs.sendMessage(tabId, { type: 'page/info' }).then((r) => PageInfo.parse(r)).catch(() => null);

async function context(tabId: number, key: string) {
  const run = await loadRun(tabId);
  const tool = key.startsWith('tool:') ? TOOLS[key.slice(5)] : undefined;
  const row = run?.rows.find((r) => r.key === key);
  if (!tool && (!run || !row)) throw new Error('That question is no longer on this run');
  const profile = await loadProfile();
  const page = run?.page ?? (await pageOf(tabId));
  const resume = (profile.resumes.find((r) => r.id === run?.resumeId) ?? profile.resumes[0])?.resume;
  if (!resume) throw new Error('Pick a resume first');
  const job = page?.job;
  const req: DraftReq = {
    question: tool ? tool.ask(job?.role || 'open', job?.company || 'this company') : row!.label,
    field: tool ? null : row!.field ?? null,
    limit: tool ? tool.limit : limitOf(row!.label, row!.maxLength),
    jd: job?.description,
    company: job?.company,
    role: job?.role,
    aiBanned: page?.aiBanned,
    mode: 'new',
  };
  return { run, row, profile, resume, req, background: await loadBackground() };
}

export async function handleAi(msg: Extract<ToWorker, { type: `ai/${string}` }>): Promise<Record<string, unknown>> {
  const settings = await loadAi();
  const key = await loadKey();
  const money = {
    capUsd: settings.monthlyCapUsd,
    spentThisMonth: async () => (await loadUsage()).usd,
    spent: async () => (await loadUsage()).usd,
    record: recordSpend,
  };
  switch (msg.type) {
    case 'ai/test': {
      const r = await testKey({ key }, settings.draftModel);
      return r.ok ? { ok: true } : { ok: false, error: AI_ERROR_TEXT[r.error] };
    }
    case 'ai/estimate': {
      // No request: builds the prompt locally to price it.
      const { profile, resume, req, background } = await context(msg.tabId, msg.key);
      const allowed = aiMayAnswer(req.question, req.field);
      const facts = draftFacts(req, profile, resume, background);
      const { system, user } = buildPrompt({ ...req, facts, tone: profile.writing_style.tone, avoid: profile.writing_style.avoid });
      // Which of my documents this draft would draw on, shown before I click.
      const sources = [...new Set(facts.filter((f) => f.id.startsWith('B')).map((f) => f.text.match(/“(.+?)”/)?.[1] ?? ''))].filter(Boolean);
      return { ok: true, allowed, aiBanned: !!req.aiBanned, hasKey: !!key, usd: estimate(settings.draftModel, system.length + user.length), month: (await loadUsage()).usd, cap: settings.monthlyCapUsd, limit: req.limit ?? null, sources };
    }
    case 'ai/draft': {
      const { profile, resume, req, background } = await context(msg.tabId, msg.key);
      const id = `${msg.tabId}|${msg.key}`;
      inflight.get(id)?.abort();
      const ctl = new AbortController();
      inflight.set(id, ctl);
      try {
        const r = await draft(
          { ...req, mode: msg.mode, instruction: msg.instruction, answers: msg.answers, reason: msg.reason, previous: msg.previous },
          { profile, resume, background, key, model: settings.draftModel, ...money, signal: ctl.signal },
        );
        return r.ok ? { ...r, month: (await loadUsage()).usd } : { ok: false, error: AI_ERROR_TEXT[r.error], code: r.error, cost: r.cost };
      } finally {
        if (inflight.get(id) === ctl) inflight.delete(id);
      }
    }
    case 'ai/cancel':
      inflight.get(`${msg.tabId}|${msg.key}`)?.abort();
      return { ok: true };
    case 'ai/parseResume': {
      const r = await parseWithClaude(msg.preview, { key, model: settings.draftModel, ...money });
      return r.ok ? { ok: true, resume: r.resume, cost: r.cost } : { ok: false, error: AI_ERROR_TEXT[r.error] };
    }
  }
  return { ok: false, error: 'unknown request' };
}
