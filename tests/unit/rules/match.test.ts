import { describe, expect, it } from 'vitest';
import { match, jobCountryOf } from '@/rules/match';

// label, section, expected field (null = must not match), expected negated
type Row = [string, string | undefined, string | null, boolean?];

const rows: Row[] = [
  // Identity
  ['First Name*', undefined, 'first_name'],
  ['Location (city)', undefined, 'location'],
  ['Resume/CV No file chosen', undefined, 'resume_file'],
  ['Resume/CV Attach, or drag and drop here', undefined, 'resume_file'],
  ['Legal First Name', undefined, 'first_name'],
  ['Given name', undefined, 'first_name'],
  ['Last Name', undefined, 'last_name'],
  ['Family name (required)', undefined, 'last_name'],
  ['Surname', undefined, 'last_name'],
  ['Full name', undefined, 'full_name'],
  ['Name', undefined, 'full_name'],
  ['Legal name', undefined, 'full_name'],
  ['Preferred Name', undefined, 'preferred_name'],
  ['Preferred first name', undefined, 'preferred_name'],
  ['What name do you go by? (nickname)', undefined, 'preferred_name'],
  ['Email', undefined, 'email'],
  ['E-mail address', undefined, 'email'],
  ['Confirm email', undefined, 'email'],
  ['Phone', undefined, 'phone'],
  ['Mobile phone number', undefined, 'phone'],
  ['Phone country code', undefined, 'phone_country_code'],
  ['Address line 1', undefined, 'street'],
  ['City', undefined, 'city'],
  ['State/Province', undefined, 'state'],
  ['ZIP / Postal code', undefined, 'postal_code'],
  ['Country', undefined, 'country'],
  ['Current location', undefined, 'location'],
  ['Where are you currently located?', undefined, 'location'],

  // Section context: not me
  ['Name', 'References', null],
  ['Email', 'Reference 1', null],
  ['Phone number', 'Emergency contact', null],
  ['Full name', 'Referrer information', null],

  // Links
  ['LinkedIn Profile', undefined, 'linkedin'],
  ['LinkedIn URL', undefined, 'linkedin'],
  ['GitHub', undefined, 'github'],
  ['Portfolio URL', undefined, 'portfolio'],
  ['Website', undefined, 'website'],
  ['Personal website', undefined, 'website'],
  ['Other link', undefined, 'other_link'],
  ['URL', undefined, 'other_link'],
  ['Publications', undefined, 'publications'],

  // Education
  ['School', undefined, 'school'],
  ['University', 'Education', 'school'],
  ['Degree', 'Education', 'degree'],
  ['What is your degree level?', '', 'degree'],
  ['What degree are you currently pursuing?', '', 'degree'],
  ['What is your highest degree level?', '', 'highest_completed'],
  ['What is your major?', '', 'major'],
  ['What is your major/field of study?', '', 'major'],
  ['Field of study', 'Education', 'major'],
  ['Major', undefined, 'major'],
  ['Start date', 'Education', 'edu_start'],
  ['End date', 'Education', 'edu_end'],
  ['GPA', undefined, 'gpa'],
  ['Cumulative GPA', 'Education', 'gpa'],
  ['GPA scale', undefined, 'gpa_scale'],
  ['Expected graduation date', undefined, 'graduation_date'],

  // Experience repeat group vs availability
  ['Company', 'Work Experience', 'exp_company'],
  ['Employer name', 'Employment history', 'exp_company'],
  ['Title', 'Work Experience', 'exp_title'],
  ['Start date', 'Work Experience', 'exp_start'],
  ['End date', 'Work Experience', 'exp_end'],
  ['I currently work here', 'Work Experience', 'exp_current'],
  ['Description', 'Work Experience', 'exp_description'],
  ['Job duties', 'Work Experience', 'exp_description'],
  ['Responsibilities and accomplishments', 'Work Experience', 'exp_description'],
  ['Describe your role', 'Work Experience', 'exp_description'],
  ['Description of duties', 'Work Experience', 'exp_description'],
  ['Describe your role', undefined, null],
  ['Start date', undefined, 'earliest_start'],
  ['Earliest start date', undefined, 'earliest_start'],
  ['When can you start?', undefined, 'earliest_start'],
  ['Current company', undefined, 'current_company'],
  ['Current employer', undefined, 'current_company'],
  ['Current job title', undefined, 'current_title'],
  ['Company', undefined, null], // which company? the one I'm applying to is not mine

  // Availability
  ['Are you willing to relocate?', undefined, 'relocate'],
  ['What percentage of travel are you comfortable with?', undefined, 'travel_percent'],

  // Compensation: current is never answered, desired is
  ['Desired salary', undefined, 'salary'],
  ['What are your salary expectations?', undefined, 'salary'],
  ['Expected annual compensation', undefined, 'salary'],
  ['Current salary', undefined, 'current_salary'],
  ['Current base compensation', undefined, 'current_salary'],
  ['Salary history', undefined, 'current_salary'],

  // Eligibility: authorization vs sponsorship, now vs future, polarity
  ['Are you legally authorized to work in the United States?', undefined, 'authorized_to_work'],
  ['Are you eligible to work in the US?', undefined, 'authorized_to_work'],
  ['Do you have the right to work in the United Kingdom?', undefined, 'authorized_to_work'],
  ['Work authorization status', undefined, 'authorized_to_work'],
  ['Will you now or in the future require sponsorship for employment visa status (e.g., H-1B)?', undefined, 'sponsorship_now_or_future'],
  ['Do you require visa sponsorship?', undefined, 'sponsorship_now_or_future'],
  ['Will you require sponsorship in the future?', undefined, 'sponsorship_now_or_future'],
  ['Do you currently require sponsorship to work in the US?', undefined, 'sponsorship_now'],
  ['Are you able to work in the US without sponsorship?', undefined, 'sponsorship_now_or_future', true],
  ['Can you work without requiring visa sponsorship now or in the future?', undefined, 'sponsorship_now_or_future', true],
  ['Are you not authorized to work in the US?', undefined, 'authorized_to_work', true],
  ['Visa status', undefined, 'visa_status'],

  // Age vs date of birth
  ['Are you at least 18 years of age?', undefined, 'over_18'],
  ['Are you 18 years or older?', undefined, 'over_18'],
  ['Are you under 18?', undefined, 'over_18', true],
  ['Are you over 21?', undefined, 'over_21'],
  ['Date of birth', undefined, 'date_of_birth'],
  ['Birthdate', undefined, 'date_of_birth'],

  // Common questions: worked here vs applied here
  ['How did you hear about us?', undefined, 'how_did_you_hear'],
  ['How did you hear about this position?', undefined, 'how_did_you_hear'],
  ['Have you ever been employed by Acme?', undefined, 'worked_here_before'],
  ['Have you previously worked for this company?', undefined, 'worked_here_before'],
  ['Are you a current or former employee?', undefined, 'worked_here_before'],
  ['Have you worked here before?', undefined, 'worked_here_before'],
  ['Are you currently working for Acme as a contractor, consultant, or Agency Temporary?', undefined, 'worked_here_before'],
  ['Have you previously applied to Acme?', undefined, 'applied_before'],
  ['Have you previously applied or worked here?', undefined, null], // two readings: ask me
  ['Do you have any relatives working at the company?', undefined, 'relatives_at_company'],
  ['Who referred you?', undefined, 'referred_by'],

  // Demographic: Hispanic vs race
  ['Gender', undefined, 'gender'],
  ['Are you Hispanic or Latino?', undefined, 'hispanic_latino'],
  ['Ethnicity: Are you Hispanic/Latino?', undefined, 'hispanic_latino'],
  ['Race', undefined, 'race_ethnicity'],
  ['Please identify your race', undefined, 'race_ethnicity'],
  ['Race/Ethnicity', undefined, 'race_ethnicity'],
  ['Veteran status', undefined, 'veteran_status'],
  ['Are you a protected veteran?', undefined, 'veteran_status'],
  ['Disability status', undefined, 'disability_status'],
  ['Voluntary self-identification of disability', undefined, 'disability_status'],
  ['Sexual orientation', undefined, 'sexual_orientation'],
  ['Do you identify as transgender?', undefined, 'transgender'],
  ['Pronouns', undefined, 'pronouns'],

  // Legal and left to me
  ['Have you ever been convicted of a felony?', undefined, 'criminal_history'],
  ['Signature', undefined, 'signature'],
  ['Type your full name to sign', undefined, 'signature'],
  ['I certify that the information provided is true and complete', undefined, 'attestation'],
  ['I agree to the privacy policy', undefined, 'attestation'],
  ['Social Security Number', undefined, 'government_id'],
  ["Driver's license number", undefined, 'government_id'],
  ['Password', undefined, 'password'],

  // Files
  ['Resume/CV', undefined, 'resume_file'],
  ['Upload your resume', undefined, 'resume_file'],
  ['Cover letter', undefined, 'cover_letter'],

  // Near misses that must not match
  ['Why do you want to work at Acme?', undefined, null],
  ['Tell us about a project you are proud of', undefined, null],
  ['Years of experience with Python', undefined, null],
  ['Anything else we should know?', undefined, null],
  ['GitHub or portfolio link', undefined, null], // two link fields in one: ask
];

describe('match', () => {
  it('has at least 80 labels', () => expect(rows.length).toBeGreaterThanOrEqual(80));

  it.each(rows)('%j in %j → %j', (label, section, field, negated) => {
    const m = match({ label, section });
    expect(m?.field ?? null).toBe(field);
    if (field) expect(!!m?.negated).toBe(!!negated);
  });

  it('opposite sponsorship wording flips polarity, same field', () => {
    const a = match({ label: 'Do you require sponsorship to work in the US?' })!;
    const b = match({ label: 'Can you work in the US without sponsorship?' })!;
    expect([a.field, a.negated ?? false]).toEqual(['sponsorship_now_or_future', false]);
    expect([b.field, b.negated]).toEqual(['sponsorship_now_or_future', true]);
    expect(a.country).toBe('United States');
  });

  it('autocomplete wins before labels, but not under References', () => {
    expect(match({ label: 'Your info', autocomplete: 'section-a given-name' })?.field).toBe('first_name');
    expect(match({ label: 'Name', section: 'References', autocomplete: 'name' })).toBeNull();
  });

  it('adapter mapping wins over everything', () => {
    const adapter = { field: 'email', confidence: 1, source: 'adapter' as const, evidence: 'adapter' };
    expect(match({ label: 'Phone' }, { adapter })).toBe(adapter);
  });

  it('custom fields match by label or synonym, and fuzzily below 0.9', () => {
    const custom = [{ key: 'shirt', label: 'T-shirt size for company swag', synonyms: ['Shirt size'], value: 'M' }];
    expect(match({ label: 'Shirt size' }, { custom })).toMatchObject({ field: 'custom:shirt', confidence: 0.95 });
    const fuzzy = match({ label: 'What t-shirt size should we send for company swag?' }, { custom });
    expect(fuzzy?.field).toBe('custom:shirt');
    expect(fuzzy!.confidence).toBeLessThan(0.9);
  });

  it('saved answers: exact, then fuzzy, never fuzzy on sensitive wording', () => {
    const saved = [
      { id: 's1', question: 'Why are you interested in this role?', answer: 'x' },
      { id: 's2', question: 'Are you authorized to work in the US?', answer: 'Yes' },
    ];
    expect(match({ label: 'Why are you interested in this role?' }, { saved })).toMatchObject({ field: 'saved:s1', source: 'saved' });
    expect(match({ label: 'Why are you interested in the role?' }, { saved })).toMatchObject({ field: 'saved:s1', source: 'fuzzy' });
    // A canonical classifier owns this; the saved authorization answer must never answer sponsorship.
    expect(match({ label: 'Do you need sponsorship in the US?' }, { saved })?.field).toBe('sponsorship_now_or_future');
  });
});

describe('wording from real Workday captures', () => {
  it.each([
    ['Will you require employer support to obtain or maintain authorization to work in the country where this position is located?', 'sponsorship_now_or_future'],
    ['Will you now or in the future require immigration support to work in the US?', 'sponsorship_now_or_future'],
    ['Are you legally authorized to work in the country where this position is located?', 'authorized_to_work'],
    ['School or University', 'school'],
    ['Phone Device Type', 'phone_type'],
    ['How many years of relevant professional experience do you have related to this position?', 'years_experience'],
    ['Do you have at least the basic job requirements listed for this position on the posted job description?', 'meets_qualifications'],
    ['Are you currently or have you within the last 12 months ever worked at KLA through a third-party company or agency?', 'worked_here_before'],
    ['Type of phone', 'phone_type'],
  ])('%s → %s', (label, field) => {
    const m = match({ label, type: 'combobox', required: 'yes', id: 'x', frameId: 0, currentValue: null } as never);
    expect(m?.field).toBe(field);
    expect(m?.negated ?? false).toBe(false);
  });
});

describe("the job's country", () => {
  it('from the location or description, only when one country is clear', () => {
    expect(jobCountryOf({ location: 'Cupertino, CA' })).toBe('United States');
    expect(jobCountryOf({ location: 'San Francisco, California, United States' })).toBe('United States');
    expect(jobCountryOf({ location: 'Remote - US' })).toBe('United States');
    expect(jobCountryOf({ location: 'Toronto, ON, Canada' })).toBe('Canada');
    expect(jobCountryOf({ description: 'This role is based in our New York, NY office.' })).toBe('United States');
    expect(jobCountryOf({ description: 'Offices in London, UK and New York, NY.' })).toBeUndefined();
    expect(jobCountryOf({})).toBeUndefined();
  });
});

describe('file fields', () => {
  it('resume and transcript uploads', () => {
    const file = (label: string) => match({ label })?.field;
    expect(file('Resume/CV')).toBe('resume_file');
    expect(file('Unofficial transcript')).toBe('transcript_file');
    expect(file('Academic Transcript (PDF)')).toBe('transcript_file');
  });
  it.each(['Resume or CV', 'Resume (PDF only)', 'Resume / CV (PDF, DOC, DOCX)', 'Your resume', 'Your CV', 'Drop your resume here', 'Résumé', 'Resume file (max 5MB)', 'Please attach your resume', 'Upload CV/Resume', 'Attach a copy of your resume'])('"%s" is the resume', (label) => {
    expect(match({ label })?.field).toBe('resume_file');
  });
  it.each(['Resume headline', 'Cover letter', 'Upload your transcript', 'Autofill from resume'])('"%s" is not the resume upload', (label) => {
    expect(match({ label })?.field).not.toBe('resume_file');
  });
});
