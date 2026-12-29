import { describe, expect, it } from 'vitest';
import { BackgroundDoc, relevantExcerpts } from '@/ai/background';

const doc = (title: string, text: string, kind: BackgroundDoc['kind'] = 'paper'): BackgroundDoc => BackgroundDoc.parse({ id: title, title, kind, text, added: '2026-12-29' });

const protein = doc(
  'Protein folding with graph networks',
  'Abstract. We present a graph neural network that predicts protein contact maps. ' +
    'Our model improves contact precision by 12% over the baseline on CASP14 targets.\n\n' +
    'Methods. We train on 40,000 structures from the PDB using a message passing architecture with attention.\n\n' +
    'Discussion. Folding remains hard for membrane proteins; future work will add evolutionary features.',
);
const robots = doc('Low-cost robot arm', 'A 3D printed robot arm with servo control and inverse kinematics for a high school club.', 'poster');
const filler = doc('Notes', 'Lorem ipsum dolor sit amet. '.repeat(200), 'other');

describe('picking background excerpts for one question', () => {
  it('sends only the passages that match the question, cited as facts', () => {
    const out = relevantExcerpts([robots, protein, filler], { question: 'Describe your research experience with graph neural networks or protein structure.' });
    expect(out.length).toBeGreaterThan(0);
    expect(out.length).toBeLessThanOrEqual(3);
    expect(out.every((f) => f.text.includes('Protein folding with graph networks'))).toBe(true);
    expect(out.map((f) => f.id)).toEqual(out.map((_, i) => `B${i + 1}`));
    expect(out.some((f) => f.text.includes('12%'))).toBe(true); // the number is there to cite
  });
  it('the job description helps rank, but the question must share words with the document', () => {
    const out = relevantExcerpts([robots, protein], { question: 'Tell us about a robot you built.', jd: 'Experience with servo control and kinematics is a plus.' });
    expect(out[0]!.text).toContain('Low-cost robot arm');
    // Word matching, not meaning: "hardware project" shares no word with "robot arm".
    expect(relevantExcerpts([robots, protein], { question: 'Tell us about a hardware project.' })).toEqual([]);
  });
  it('sends nothing when nothing is relevant, and nothing from an empty library', () => {
    expect(relevantExcerpts([robots, protein], { question: 'What is your preferred start date?' })).toEqual([]);
    expect(relevantExcerpts([], { question: 'Describe your research.' })).toEqual([]);
  });
  it('keeps the total small however large the documents are', () => {
    const big = doc('Thesis', Array.from({ length: 300 }, (_, i) => `Graph neural networks for protein folding, chapter ${i}. `.repeat(10)).join('\n\n'));
    const out = relevantExcerpts([big], { question: 'graph neural networks protein folding research' });
    expect(out.reduce((n, f) => n + f.text.length, 0)).toBeLessThan(4000);
  });
});

describe('drafting with the library', () => {
  it('adds the matching passages as citable facts, scrubbed like the rest', async () => {
    const { draftFacts } = await import('@/ai/draft');
    const { emptyProfile, emptyResume } = await import('@/profile/schema');
    const withEmail = doc('Protein folding with graph networks', protein.text + '\n\nContact: jordan.rivera@example.com');
    const facts = draftFacts({ question: 'Describe your protein folding research.' }, emptyProfile(), emptyResume(), [withEmail, robots]);
    const b = facts.filter((f) => f.id.startsWith('B'));
    expect(b.length).toBeGreaterThan(0);
    expect(b.every((f) => !f.text.includes('@example.com'))).toBe(true);
    expect(draftFacts({ question: 'Describe your protein folding research.' }, emptyProfile(), emptyResume()).some((f) => f.id.startsWith('B'))).toBe(false);
  });
});
