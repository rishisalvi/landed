import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod/v4';
import type { Profile, ResumeData } from '@/profile/schema';
import { aiMayAnswer } from './policy';
import { classifyError, makeClient, type AiError } from './client';
import { factsFrom, scrub, type Fact } from './facts';
import { relevantExcerpts, type BackgroundDoc } from './background';
import { ground, overLimit } from './grounding';
import { buildPrompt, type Limit } from './prompt';
import { costOf, estimate } from './pricing';

const Output = z.object({
  answer: z.string(),
  facts_used: z.array(z.string()),
  missing_info: z.array(z.string()),
});

export { aiMayAnswer } from './policy';
export { WHY_US } from './policy';
import { WHY_US } from './policy';

export interface DraftReq {
  question: string;
  field?: string | null;
  limit?: Limit;
  jd?: string;
  company?: string;
  role?: string;
  instruction?: string;
  answers?: string[];
  reason?: string;
  previous?: string;
  mode: 'new' | 'shorter' | 'specific';
  aiBanned?: boolean;
}
export interface DraftDeps {
  profile: Profile;
  resume: ResumeData;
  background?: BackgroundDoc[];
  key: string;
  model: string;
  capUsd: number | null;
  spentThisMonth: () => Promise<number>;
  record: (usd: number) => Promise<void>;
  fetch?: typeof fetch;
  maxRetries?: number;
  signal?: AbortSignal;
}
export type DraftResult =
  | { ok: true; answer: string; factsUsed: string[]; missingInfo: string[]; warnings: string[]; cost: number; model: string }
  | { ok: false; error: AiError; cost: number };

async function once(req: DraftReq, deps: DraftDeps, facts: Fact[]) {
  const { system, user } = buildPrompt({
    ...req,
    facts,
    tone: deps.profile.writing_style.tone,
    avoid: deps.profile.writing_style.avoid,
    jd: req.jd && scrub(req.jd).slice(0, 12_000), // shortcut: long descriptions are cut at 12k chars, raise if drafts miss late details
  });
  if (deps.capUsd !== null && (await deps.spentThisMonth()) + estimate(deps.model, system.length + user.length) > deps.capUsd) return { error: 'cap' as const, cost: 0 };
  const client = makeClient({ key: deps.key, fetch: deps.fetch, maxRetries: deps.maxRetries });
  const res = await client.beta.messages.create(
    {
      model: deps.model,
      max_tokens: 4000,
      system,
      messages: [{ role: 'user', content: user }],
      output_config: { effort: 'medium', format: betaZodOutputFormat(Output) },
      // On a refusal the API retries on a fallback model it picks by category, inside the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    },
    { signal: deps.signal },
  );
  const cost = costOf(res.model, res.usage);
  await deps.record(cost);
  const stop = res.stop_reason as string;
  if (stop === 'refusal') return { error: 'refusal' as const, cost };
  if (stop === 'max_tokens') return { error: 'truncated' as const, cost };
  if (stop === 'schema_enforcement_failed') return { error: 'schema' as const, cost };
  // Stop reason first, then validate: a refused or cut-off reply is never parsed.
  const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { error: 'schema' as const, cost };
  }
  const out = Output.safeParse(json);
  return out.success ? { out: out.data, cost, model: res.model } : { error: 'schema' as const, cost };
}

// Resume and profile facts, plus the few background passages that fit this question (picked locally).
export function draftFacts(req: Pick<DraftReq, 'question' | 'jd' | 'role'>, profile: Profile, resume: ResumeData, background: BackgroundDoc[] = []): Fact[] {
  const extra = relevantExcerpts(background, { question: req.question, jd: req.jd, role: req.role }).map((f) => ({ ...f, text: scrub(f.text, profile) }));
  return [...factsFrom(profile, resume), ...extra];
}

export async function draft(req: DraftReq, deps: DraftDeps): Promise<DraftResult> {
  if (!aiMayAnswer(req.question, req.field)) return { ok: false, error: 'sensitive', cost: 0 };
  if (req.aiBanned) return { ok: false, error: 'ai_banned', cost: 0 };
  if (!deps.key) return { ok: false, error: 'no_key', cost: 0 };
  if (WHY_US.test(req.question) && !req.reason?.trim()) return { ok: false, error: 'need_reason', cost: 0 };

  const facts = draftFacts(req, deps.profile, deps.resume, deps.background);
  let spent = 0;
  try {
    let r = await once(req, deps, facts);
    spent += r.cost;
    if ('error' in r) return { ok: false, error: r.error!, cost: spent };
    // Over the limit: ask once for a shorter version, then show it with a warning. Never cut it in code.
    if (overLimit(r.out.answer, req.limit)) {
      const again = await once({ ...req, mode: 'shorter', previous: r.out.answer }, deps, facts);
      spent += again.cost;
      if (!('error' in again)) r = again;
    }
    const { answer, facts_used, missing_info } = r.out;
    const ids = new Set(facts.map((f) => f.id));
    const warnings: string[] = [];
    const unknown = facts_used.filter((id) => !ids.has(id));
    if (unknown.length) warnings.push(`Cites facts that do not exist: ${unknown.join(', ')}`);
    // Citing a bullet (E1.2) also grounds the job it belongs to (E1).
    const cited = new Set(facts_used.flatMap((id) => [id, id.split('.')[0]!]));
    const used = facts.filter((f) => cited.has(f.id)).map((f) => f.text);
    const trusted = [...(req.answers ?? []), req.reason ?? '', req.instruction ?? '', req.question];
    // Grounded only by facts it cites, my own notes and the question; never by the job description.
    const loose = ground(answer, used.length ? used : facts.map((f) => f.text), trusted);
    if (loose.length) warnings.push(`Not found in your facts, check these: ${loose.join(', ')}`);
    const over = overLimit(answer, req.limit);
    if (over) warnings.push(`Still ${over}. Edit it down before inserting.`);
    return { ok: true, answer, factsUsed: facts_used, missingInfo: missing_info, warnings, cost: spent, model: r.model };
  } catch (e) {
    return { ok: false, error: classifyError(e), cost: spent };
  }
}
