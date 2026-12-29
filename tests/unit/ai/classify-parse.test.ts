import { describe, expect, it } from 'vitest';
import { classifyLabels } from '@/ai/classify';
import { parseWithClaude, resumePreview } from '@/ai/parse';
import { emptyProfile } from '@/profile/schema';

function api(out: object) {
  const bodies: string[] = [];
  const f = (async (_u: string, init: RequestInit) => {
    bodies.push(String(init.body));
    return new Response(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text: JSON.stringify(out) }], usage: { input_tokens: 10, output_tokens: 10 } }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { bodies, f };
}
const deps = (f: typeof fetch) => ({ key: 'k', model: 'claude-haiku-5-5', capUsd: null, spent: async () => 0, record: async () => {}, fetch: f });

describe('classifyLabels (optional setting)', () => {
  it('sends labels and options only, and never maps to a sensitive field', async () => {
    const { bodies, f } = api({ matches: [{ index: 0, field: 'linkedin' }, { index: 1, field: 'gender' }, { index: 2, field: 'made_up' }] });
    const r = await classifyLabels([{ label: 'Your LI page' }, { label: 'Identify as', options: ['M', 'F'] }, { label: 'Shoe size' }], deps(f));
    expect(r.ok && r.matches.map((m) => m?.field ?? null)).toEqual(['linkedin', null, null]);
    expect(r.ok && r.matches[0]).toMatchObject({ source: 'ai', confidence: 0.7 }); // below 0.9: highlighted for review
    expect(bodies[0]).not.toMatch(/\bgender\b: /); // demographic fields are not on the menu
  });
});

describe('parseWithClaude', () => {
  it('the preview hides contact details; output maps into a resume flagged for review', async () => {
    const p = emptyProfile();
    p.contact.first_name = 'Jordan';
    p.contact.last_name = 'Rivera';
    const preview = resumePreview('Jordan Rivera\njordan@example.com | (555) 010-0199 | linkedin.com/in/x https://x.example\nExperience\nNorthwind Labs, Jordan Rivera team\nhttps://y.example', p);
    expect(preview).not.toMatch(/Jordan|Rivera|jordan@example\.com|555|https:/);
    expect(preview).toMatch(/^Experience\nNorthwind Labs/);
    // An empty profile still loses the header block, where the name and contact line sit.
    expect(resumePreview('Sam Lee\nsam@x.io\nEducation\nLakeside University', emptyProfile())).toBe('Education\nLakeside University');
    const { f } = api({
      experience: [{ company: 'Northwind Labs', title: 'Engineer', location: '', start: '2023-06', end: 'present', bullets: ['Built things.'] }],
      education: [], projects: [], publications: [], awards: [], skills: [{ category: 'Languages', items: ['Go'] }],
    });
    const r = await parseWithClaude(preview, { ...deps(f), model: 'claude-sonnet-5-6' });
    expect(r.ok && r.resume.experience[0]).toMatchObject({ company: 'Northwind Labs', end: null, current: true, bullets: ['Built things.'], needs_review: expect.any(String) });
    expect(r.ok && r.resume.skills).toEqual({ Languages: ['Go'] });
  });
});
