import { describe, expect, it } from 'vitest';
import { looksLikeApplication } from '@/engine/autostart';
import type { FieldDescriptor } from '@/engine/types';

const f = (label: string, type: FieldDescriptor['type'] = 'text'): FieldDescriptor => ({ id: label, frameId: 0, label, type, required: 'unknown', currentValue: null });

describe('a page worth starting on by itself', () => {
  it('an application: my name or email and a resume upload', () => {
    expect(looksLikeApplication([f('First Name'), f('Email'), f('Resume/CV', 'file')], 'generic')).toBe(true);
  });
  it('a known job site with three of my details', () => {
    expect(looksLikeApplication([f('First Name'), f('Last Name'), f('Email')], 'workday')).toBe(true);
  });
  it.each([
    [[f('Email'), f('Password')], 'generic'],
    [[f('First Name'), f('Last Name'), f('Email'), f('Card number'), f('Street address')], 'generic'], // a checkout
    [[f('Search jobs'), f('Location')], 'greenhouse'],
  ] as const)('not %#', (fields, ats) => expect(looksLikeApplication([...fields], ats)).toBe(false));
});
