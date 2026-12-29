import { describe, expect, it } from 'vitest';
import { profileFromYaml, profileToYaml } from '@/profile/yaml';
import example from '../../../profile.example.yaml?raw';

describe('profile YAML', () => {
  it('parses profile.example.yaml and moves `resume:` into resumes[default]', () => {
    const r = profileFromYaml(example);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    expect(r.profile.resumes).toHaveLength(1);
    expect(r.profile.resumes[0]!.id).toBe('default');
    expect(r.profile.rules.fields.gpa?.policy).toBe('always');
    expect(r.profile.extra_facts).toEqual([]); // blank placeholder dropped
  });

  it('round-trips through export', () => {
    const r = profileFromYaml(example);
    if (!r.ok) throw new Error();
    const again = profileFromYaml(profileToYaml(r.profile));
    expect(again).toEqual(r);
  });

  it('reports typos and bad values by path without echoing values', () => {
    const r = profileFromYaml('contact:\n  emial: secret@example.com\nrules:\n  default: sometimes\n');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.join('\n')).toMatch(/contact/);
    expect(r.errors.join('\n')).toMatch(/rules\.default/);
    expect(r.errors.join('\n')).not.toContain('secret@example.com');
  });

  it.each([
    ['contact: [1, 2', /YAML syntax/],
    ['- a\n- b', /mapping/],
    ['resume: {}\nresumes: []', /either/],
    ['resumes:\n  - { id: a, label: A, resume: { experience: [{ company: X, start: "Jan 2020" }] } }', /YYYY-MM/],
    ['custom_fields:\n  - { key: "Highest Degree", label: x }', /lowercase/],
  ])('rejects %j', (text, msg) => {
    const r = profileFromYaml(text);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join('\n')).toMatch(msg);
  });

  it('accepts needs_review as a flag or a note', () => {
    const r = profileFromYaml('resumes:\n  - id: a\n    label: A\n    resume:\n      experience:\n        - { company: X, needs_review: true }\n        - { company: Y, needs_review: Confirm the end month. }\n');
    if (!r.ok) throw new Error(r.errors.join());
    expect(r.profile.resumes[0]!.resume.experience.map((e) => e.needs_review)).toEqual([true, 'Confirm the end month.']);
  });

  it('accepts custom fields', () => {
    const r = profileFromYaml(
      'custom_fields:\n  - key: highest_degree\n    label: Highest degree earned\n    synonyms: [highest level of education]\n    value: High school diploma\n',
    );
    expect(r.ok && r.profile.custom_fields[0]?.value).toBe('High school diploma');
  });
});
