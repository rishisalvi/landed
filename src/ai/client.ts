import Anthropic from '@anthropic-ai/sdk';

// Only the service worker calls the API (hard rule 8). Direct browser access is acceptable only because
// the key is mine and the extension is unpublished; publishing would need a backend (SPEC §6).

export type AiError =
  | 'no_key' | 'bad_key' | 'rate_limit' | 'overloaded' | 'timeout' | 'cancelled' | 'network'
  | 'refusal' | 'truncated' | 'schema' | 'cap' | 'sensitive' | 'ai_banned' | 'need_reason' | 'other';

export const AI_ERROR_TEXT: Record<AiError, string> = {
  no_key: 'Add your Claude API key in Options → Claude.',
  bad_key: 'Claude rejected the API key. Check it in Options → Claude.',
  rate_limit: 'Rate limited by the Claude API. Try again in a minute.',
  overloaded: 'Claude is overloaded right now. Try again shortly.',
  timeout: 'The request timed out. Try again.',
  cancelled: 'Cancelled.',
  network: 'Could not reach the Claude API.',
  refusal: 'Claude declined to answer this one. Write it yourself.',
  truncated: 'The answer was cut off. Try again or ask for a shorter one.',
  schema: 'Claude returned an unusable answer. Try again.',
  cap: 'This would go over your monthly Claude spending cap.',
  sensitive: 'Claude never answers this kind of question. Use a saved answer or fill it yourself.',
  ai_banned: 'This page says AI-written answers are not allowed, so drafting is off here.',
  need_reason: 'Give me one real reason you want this job first, in your own words.',
  other: 'Something went wrong talking to Claude.',
};

export interface ClientOpts {
  key: string;
  fetch?: typeof fetch; // injected by tests; never a network call in automated tests (hard rule 9)
  maxRetries?: number;
}

export const makeClient = (o: ClientOpts) =>
  new Anthropic({ apiKey: o.key, dangerouslyAllowBrowser: true, maxRetries: o.maxRetries ?? 2, timeout: 60_000, ...(o.fetch ? { fetch: o.fetch } : {}) });

export function classifyError(e: unknown): AiError {
  if (e instanceof Anthropic.APIUserAbortError) return 'cancelled';
  if (e instanceof Anthropic.APIConnectionTimeoutError) return 'timeout';
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return 'bad_key';
  if (e instanceof Anthropic.RateLimitError) return 'rate_limit';
  if (e instanceof Anthropic.APIConnectionError) return 'network';
  if (e instanceof Anthropic.APIError) return e.status === 529 || (e as { type?: string }).type === 'overloaded_error' ? 'overloaded' : 'other';
  if (e instanceof Error && e.name === 'AbortError') return 'cancelled';
  return 'other';
}

// "Test key": one free models call, which also confirms the drafting model is available to this key.
export async function testKey(o: ClientOpts, model: string): Promise<{ ok: true } | { ok: false; error: AiError }> {
  if (!o.key) return { ok: false, error: 'no_key' };
  try {
    await makeClient(o).models.retrieve(model);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: classifyError(e) };
  }
}
