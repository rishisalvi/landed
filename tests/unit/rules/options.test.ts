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
    ['Seattle, WA', ['Seattle, Washington', 'Seattle, Washington, United States'], 'Seattle, Washington'], // the same place twice
    ['Springfield, IL', ['Springfield, Missouri', 'Springfield, Massachusetts'], null],
    ['Lakeside University', ['Lakeside Univ. Online'], null],
    // An address lookup: the same street in another town is never picked.
    ['1 Main St, Springfield', ['1 Main St, Riverton, CA, USA'], null],
    ['1 Main St, Springfield', ['1 Main St, Riverton, CA', '1 Main St, Springfield, IL, USA'], '1 Main St, Springfield, IL, USA'],
  ])('%j in %j → %j', (value, options, expected) => {
    expect(pickTypeahead(value, options)).toBe(expected);
  });
});

describe('my city in every wording a location list uses', () => {
  it.each([
    'Cupertino', 'Cupertino, CA', 'Cupertino, California', 'Cupertino, CA, USA', 'Cupertino, CA, US', 'Cupertino, CA 95014, USA', 'Cupertino, California, United States',
    'Cupertino, California, United States of America', 'Cupertino, Santa Clara County, California, United States', 'Cupertino CA', 'Cupertino (CA)', 'Cupertino - California',
    'CupertinoCA, USA', 'CupertinoCalifornia, United States', 'US-CA-Cupertino', 'USA - CA - Cupertino', 'United States, California, Cupertino', 'California - Cupertino', 'Cupertino, United States',
  ])('%s', (option) => {
    for (const mine of ['Cupertino, California', 'Cupertino, CA', 'Cupertino, California, United States'])
      expect(pickTypeahead(mine, ['Cupertino, Texas, United States', 'San Jose, California, United States', option])).toBe(option);
  });
  it('never another place', () => {
    for (const o of ['Cupertino, Texas, United States', 'Cupertino, CA, Canada', 'South Cupertino, CA', 'Cupertino Hills, California', 'California, United States'])
      expect(pickTypeahead('Cupertino, California', [o])).toBeNull();
    expect(pickTypeahead('California', ['California, Maryland, United States'])).toBeNull();
    expect(pickTypeahead('California', ['California, Maryland, United States', 'California, United States'])).toBe('California, United States');
  });
});

describe('real-site wording (Greenhouse, Ashby, Workday)', () => {
  it('CA is California in a US location, not Canada', () => {
    expect(pickTypeahead('Cupertino, CA', ['Cupertino, California, United States', 'Cupertino, Texas, United States'])).toBe('Cupertino, California, United States');
    expect(pickTypeahead('Cupertino, CA', ['Cupertino, CA, USA'])).toBe('Cupertino, CA, USA');
  });
  it('a saved Yes/No string still picks a long Yes/No option', () => {
    expect(matchOption('Yes', ['Yes, I am authorized to work in the US', 'No, I am not authorized'])).toBe('Yes, I am authorized to work in the US');
    expect(matchOption('No', ['Yes, I will require sponsorship', 'No, I will not require sponsorship'])).toBe('No, I will not require sponsorship');
  });
  it('a country with a phone code: one option only, never another +1 country', () => {
    const opts = ['United States +1', 'American Samoa +1', 'Canada +1', 'United Kingdom +44'];
    expect(matchOption('United States +1', opts)).toBe('United States +1');
    expect(matchOption('United States', ['United States (+1)', 'Canada (+1)'])).toBe('United States (+1)');
    expect(matchOption('United States +1', ['+1', '+44'])).toBe('+1');
    expect(matchOption('+1', opts)).toBeNull(); // 3 countries share +1
  });
  it('degrees: B.S. picks Bachelor of Science or a lone Bachelor option, never B.A.', () => {
    expect(matchOption('B.S.', ['Bachelor of Arts', 'Bachelor of Science', 'Master of Science'])).toBe('Bachelor of Science');
    expect(matchOption('B.S.', ["Associate's Degree", "Bachelor's Degree", "Master's Degree"])).toBe("Bachelor's Degree");
    expect(matchOption('Bachelor of Science', ['Bachelors', 'Masters', 'PhD'])).toBe('Bachelors');
    expect(matchOption('B.S.', ['Bachelor of Arts', 'Master of Science'])).toBeNull();
  });
  it('a degree level with anything after it, but never another field or level', () => {
    for (const o of ["Bachelor's (BA/BS)", "Bachelor's degree (in progress)", 'BS/BA', 'Undergraduate', "Bachelor's"]) expect(matchOption('B.S.', [o, "Master's (MS)", 'PhD'])).toBe(o);
    expect(matchOption('B.S.', ["Bachelor's of Arts (BA)", "Master's (MS)"])).toBeNull();
    expect(matchOption('B.S.', ['Undergraduate Certificate', 'Graduate'])).toBeNull();
  });
  it('majors and schools written differently', () => {
    expect(matchOption('Electrical Engineering & Computer Sciences', ['Electrical Engineering and Computer Science', 'Computer Science'])).toBe('Electrical Engineering and Computer Science');
    expect(matchOption('UC Davis', ['University of California, Davis', 'University of California, Los Angeles'])).toBe('University of California, Davis');
    expect(pickTypeahead('UC Davis', ['University of California, Davis', 'Davis College'])).toBe('University of California, Davis');
  });
});

describe('phone type', () => {
  it('"Mobile" picks the mobile entry however the site words it', () => {
    expect(matchOption('Mobile', ['Home', 'Home Cellular', 'Work'])).toBe('Home Cellular');
    expect(matchOption('Mobile', ['Landline', 'Mobile Phone', 'Fax'])).toBe('Mobile Phone');
    expect(matchOption('Mobile', ['Cell', 'Home', 'Business'])).toBe('Cell');
    expect(matchOption('Mobile', ['Home', 'Work'])).toBeNull();
  });
});
