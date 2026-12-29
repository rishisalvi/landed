// US$ per million tokens, from the Claude API docs (pricing as of 2026-12). Fallback models are listed
// because a refused request may be served by one. shortcut: prices are a fixed table, update when they change.
export const PRICES: Record<string, { input: number; output: number }> = {
  'claude-sonnet-5-6': { input: 2, output: 10 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-sonnet-5': { input: 2, output: 10 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 }, // prompts up to 100K tokens
  'claude-opus-5-6': { input: 4, output: 20 },
  'claude-opus-4-8': { input: 5, output: 25 },
};
export const MODELS = { draft: ['claude-sonnet-5-6', 'claude-opus-5-6'], classify: ['claude-haiku-5-5', 'claude-sonnet-5-6'] } as const;

export function costOf(model: string, usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }): number {
  const p = PRICES[model] ?? PRICES['claude-opus-5-6']!; // unknown model: price at the top of the table, never under-count
  const input = usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) * 1.25 + (usage.cache_read_input_tokens ?? 0) * 0.1;
  return (input * p.input + usage.output_tokens * p.output) / 1e6;
}

// Before a request: about 4 characters per token in, and a typical short answer (thinking included) out.
export const estimate = (model: string, promptChars: number, outTokens = 1200) => costOf(model, { input_tokens: Math.ceil(promptChars / 4), output_tokens: outTokens });
