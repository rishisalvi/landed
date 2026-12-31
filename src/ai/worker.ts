import { loadProfile } from '@/profile/store';
import { loadRun } from '@/engine/state';
import type { ToWorker } from '@/engine/messages';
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

async function context(tabId: number, key: string) {
  const run = await loadRun(tabId);
  const row = run?.rows.find((r) => r.key === key);
  if (!run || !row) throw new Error('That question is no longer on this run');
  const profile = await loadProfile();
  const resume = profile.resumes.find((r) => r.id === run.resumeId)?.resume;
  if (!resume) throw new Error('Pick a resume first');
  const req: DraftReq = {
    question: row.label,
    field: row.field ?? null,
    limit: limitOf(row.label, row.maxLength),
    jd: run.page?.job.description,
    company: run.page?.job.company,
    role: run.page?.job.role,
    aiBanned: run.page?.aiBanned,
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
