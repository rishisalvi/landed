import { describe, expect, it } from 'vitest';
import { isDecline, matchOption, pickTypeahead } from '@/rules/options';

describe('matchOption', () => {
  it.each<[string | boolean | number, string[], string | null, boolean?]>([
    ['decline', ['Male', 'Female', 'Decline to self-identify'], 'Decline to self-identify'],
    ['decline', ['Yes', 'No', "I don't wish to answer"], "I don't wish to answer"],
    ['decline', ['Yes', 'No', 'Prefer not to say'], 'Prefer not to say'],
    ['decline', ['I am a protected veteran', 'I am not a protected veteran', 'Other'], null], // not declines
    ['decline', ['Yes', 'No'], null],
    [true, ['Yes', 'No'], 'Yes'],
    [false, ['Yes', 'No'], 'No'],
    [false, ['Yes, I am authorized', 'No, I am not authorized'], 'No, I am not authorized'],
    [false, ['I am a veteran', 'I am not a veteran'], 'I am not a veteran'],
    [true, ['I am a veteran', 'I am not a veteran'], 'I am a veteran'],
    [true, ['Select...', 'Yes', 'No'], 'Yes'],
    ['United States', ['Canada', 'USA', 'Mexico'], 'USA'],
    ['WA', ['Oregon', 'Washington', 'Idaho'], 'Washington'],
    ['Washington', ['OR', 'WA', 'ID'], 'WA'],
    ['3 years', ['0-1 years', '2-4 years', '5+ years'], '2-4 years'],
    ['6 years', ['0-1 years', '2-4 years', '5+ years'], '5+ years'],
    ['Remote', ['On-site', 'Hybrid', 'Fully remote'], 'Fully remote'],
    ['Woman', ['Man', 'Woman', 'Other'], 'Woman'],
    ['Nonbinary', ['Man', 'Woman', 'Other'], null, true], // never "Other" for sensitive fields
    ['Purple', ['Red', 'Blue'], null],
  ])('%j in %j → %j', (value, options, expected, sensitive) => {
    expect(matchOption(value, options, { sensitive })).toBe(expected);
  });

  it('a true decline is not "No"', () => {
    expect(isDecline('No')).toBe(false);
    expect(isDecline('I do not wish to self-identify')).toBe(true);
  });
});

describe('pickTypeahead', () => {
  it.each<[string, string[], string | null]>([
    ['Lakeside University', ['Lakeside College', 'Lakeside University'], 'Lakeside University'],
    ['Seattle, WA', ['Seattle, Washington, United States', 'Seattle Heights, Washington', 'Portland, Oregon'], 'Seattle, Washington, United States'],
    ['Seattle, WA', ['Seattle, Washington', 'Seattle, Washington, United States'], null], // two confident readings
    ['Springfield, IL', ['Springfield, Missouri', 'Springfield, Massachusetts'], null],
    ['Lakeside University', ['Lakeside Univ. Online'], null],
  ])('%j in %j → %j', (value, options, expected) => {
    expect(pickTypeahead(value, options)).toBe(expected);
  });
});
