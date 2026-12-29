import { describe, expect, it } from 'vitest';
import { learnable, mergeLearned } from '@/rules/saved';

describe('learning my own answers', () => {
  it('short answers to questions AutoApply had no answer for are learned', () => {
    expect(learnable({ label: 'Are you willing to relocate?', type: 'radio', field: undefined }, 'Yes')).toBe(true);
    expect(learnable({ label: 'Preferred start month', type: 'select', field: undefined }, 'June')).toBe(true);
    expect(learnable({ label: 'Do you have reliable transportation?', type: 'radio', field: 'saved:x' }, 'Yes')).toBe(true); // a fuzzy saved suggestion I confirmed
  });
  it.each([
    [{ label: 'Are you legally authorized to work in the US?', type: 'radio' }, 'Yes', 'eligibility'],
    [{ label: 'Gender', type: 'select' }, 'Male', 'demographic'],
    [{ label: 'Desired salary', type: 'text' }, '50000', 'salary'],
    [{ label: 'I certify the above is true', type: 'checkbox' }, 'checked', 'attestation'],
    [{ label: 'Why do you want to work here?', type: 'textarea' }, 'Because…', 'free text is per job'],
    [{ label: 'Resume', type: 'file' }, 'cv.pdf', 'a file'],
    [{ label: 'Anything else?', type: 'text' }, 'x'.repeat(200), 'too long'],
    [{ label: 'Visa type', type: 'text', field: 'visa_status' }, 'F-1', 'a sensitive profile field'],
    [{ label: 'Relocate?', type: 'radio' }, '', 'empty'],
  ] as [{ label: string; type: string; field?: string }, string, string][])('not learned: %j (%s)', (row, value) => {
    expect(learnable(row, value)).toBe(false);
  });
  it('adds new questions, updates ones it learned before, never touches ones I wrote', () => {
    const mine = { id: 'a', question: 'Are you willing to relocate?', answer: 'No' };
    const old = { id: 'b', question: 'Preferred start month', answer: 'May', learned: true };
    const out = mergeLearned([mine, old], [
      { question: 'Are you willing to relocate?', answer: 'Yes' },
      { question: 'Preferred start month', answer: 'June' },
      { question: 'Do you have reliable transportation?', answer: 'Yes' },
    ]);
    expect(out.find((s) => s.id === 'a')?.answer).toBe('No');
    expect(out.find((s) => s.id === 'b')?.answer).toBe('June');
    expect(out.find((s) => s.question === 'Do you have reliable transportation?')).toMatchObject({ answer: 'Yes', learned: true });
    expect(out).toHaveLength(3);
  });
});
