import { z } from 'zod';

// Every stored or imported shape is parsed here. `.strict()` surfaces typos in profile.yaml instead of dropping them.
const str = z.string().default('');
const strs = z.array(z.string()).default([]);
const tri = z.boolean().nullable().default(null); // null = unset, ask me
const ym = z.string().regex(/^(\d{4}(-\d{2})?)?$/, 'use YYYY-MM or YYYY').default('');
const obj = <T extends z.ZodRawShape>(shape: T) => z.strictObject(shape).prefault({} as never); // every field has a default; TS can't see that through T

export const Policy = z.enum(['always', 'required_only', 'ask', 'never']);
export type Policy = z.infer<typeof Policy>;

export const Rule = z.strictObject({
  policy: Policy,
  value: z.string().optional(),
  overwrite: z.boolean().optional(),
  when: z
    .strictObject({
      gpa_at_least: z.number().optional(),
      ats: z.array(z.string()).optional(),
      company: z.array(z.string()).optional(),
    })
    .optional(),
});
export type Rule = z.infer<typeof Rule>;

const RuleMap = z.record(z.string(), Rule).default({});

export const Rules = obj({
  default: Policy.default('required_only'),
  auto_start: z.boolean().default(false),
  auto_next: z.boolean().default(true), // click Next by itself once a step is complete; off: I review every step and click Next
  show_card: z.boolean().default(true), // the Landed card in the corner of application pages // start filling by itself on a page that is clearly an application
  fields: RuleMap,
  companies: z.record(z.string(), RuleMap).default({}),
  ats: z.record(z.string(), RuleMap).default({}),
});
export type Rules = z.infer<typeof Rules>;

// true, or a note saying what to check ("Confirm the end month").
const review = { needs_review: z.union([z.boolean(), z.string()]).optional() };

export const Education = z.strictObject({
  school: str,
  degree: str,
  majors: strs,
  start: ym,
  end: ym,
  expected: z.boolean().default(false),
  gpa: str,
  activities: strs,
  ...review,
});

export const Experience = z.strictObject({
  company: str,
  title: str,
  location: str,
  start: ym,
  end: ym.nullable(),
  current: z.boolean().default(false),
  bullets: strs,
  client: z.string().optional(),
  ...review,
});

// Resume order: latest end date first (an ongoing job is the latest of all), then latest start date.
const endOf = (j: { end: string | null; current: boolean }) => (j.current || j.end === null ? '9999' : j.end);
export const newestFirst = (a: z.infer<typeof Experience>, b: z.infer<typeof Experience>) => endOf(b).localeCompare(endOf(a)) || b.start.localeCompare(a.start);

export const Project = z.strictObject({ name: str, context: str, start: ym, end: ym, bullets: strs, ...review });
export const Publication = z.strictObject({ citation: z.string(), url: str });

export const ResumeData = obj({
  education: z.array(Education).default([]),
  experience: z.array(Experience).default([]).transform((jobs) => [...jobs].sort(newestFirst)), // every load, save and import
  publications: z.array(Publication).default([]),
  projects: z.array(Project).default([]),
  awards: strs,
  skills: z.record(z.string(), z.array(z.string())).default({}),
});
export type ResumeData = z.infer<typeof ResumeData>;
export type Experience = z.infer<typeof Experience>;
export type Education = z.infer<typeof Education>;
export type Project = z.infer<typeof Project>;

// Each resume keeps its own history, so what we fill matches the file the ATS parses.
export const ResumeEntry = z.strictObject({
  id: z.string().min(1),
  label: z.string().min(1),
  keywords: strs,
  file_name: str, // the file itself is stored separately, see store.ts
  resume: ResumeData,
});
export type ResumeEntry = z.infer<typeof ResumeEntry>;

// Fields I define myself, e.g. "Highest degree earned so far". The matcher treats them like built-in fields.
export const CustomField = z.strictObject({
  key: z.string().regex(/^[a-z][a-z0-9_]*$/, 'lowercase letters, digits and _'),
  label: z.string().min(1),
  synonyms: strs,
  value: str,
});
export type CustomField = z.infer<typeof CustomField>;

export const Eligibility = z.strictObject({
  country: z.string().min(1),
  authorized_to_work: tri,
  needs_sponsorship_now: tri,
  needs_sponsorship_future: tri,
  visa_status: str,
  on_opt: z.boolean().nullable().default(false), // "currently in a period of OPT?"
  stem_opt_eligible: z.boolean().nullable().default(false), // "eligible for the 24-month STEM OPT extension?"
});

const ProfileShape = {
  contact: obj({
    first_name: str,
    middle_name: str,
    last_name: str,
    preferred_name: str,
    pronouns: str,
    email: str,
    phone: str,
    phone_type: z.string().default('Mobile'), // Workday's "Phone Device Type"
    address: obj({ street: str, city: str, state: str, postal_code: str, country: str }),
  }),
  links: obj({ linkedin: str, github: str, portfolio: str, website: str }),
  resumes: z.array(ResumeEntry).default([]),
  education_extras: obj({
    gpa: str, gpa_scale: z.string().default('4.0'), coursework: strs,
    graduation_date: z.string().regex(/^(\d{4}(-\d{2}(-\d{2})?)?)?$/, 'use YYYY-MM-DD, YYYY-MM or YYYY').default(''), // a day too, for full-date boxes
    school_location: str, // "City, ST", for "Current school location"
    highest_completed: z.string().default('High school diploma'), // "highest degree completed": what I hold now, not what I'm studying
    major_fallbacks: z.array(z.string()).default(['Computer Science']), // a list without my major: these, in order
  }),
  eligibility: z.array(Eligibility).default([]),
  citizenship: str, // "Country of citizenship": my own saved answer, never inferred (e.g. "United States")
  age: obj({ over_18: tri, over_21: tri, date_of_birth: str }),
  availability: obj({
    earliest_start: str,
    willing_to_relocate: tri,
    work_modes: z.array(z.enum(['remote', 'hybrid', 'onsite'])).default([]),
    travel_percent: z.number().nullable().default(null),
  }),
  compensation: obj({
    minimum: z.number().nullable().default(null),
    target: z.number().nullable().default(null),
    currency: z.string().default('USD'),
    text_answer: str,
  }),
  demographics: obj({
    gender: z.string().default('decline'),
    race_ethnicity: z.string().default('decline'),
    hispanic_latino: z.string().default('decline'),
    veteran_status: z.string().default('decline'),
    disability_status: z.string().default('decline'),
    disability_answer: z.string().default('No'), // my exact answer to disability questions, filled even when optional (blank: the status above)
  }),
  common_answers: obj({
    how_did_you_hear: str, // blank: the order below
    how_did_you_hear_order: z.array(z.string()).default(['LinkedIn', 'Corporate website', 'Company website']), // tried in order against the site's list
    worked_here_before: tri, relatives_at_company: tri,
    meets_qualifications: z.boolean().nullable().default(true),
    internship_experience: z.boolean().nullable().default(true),
    years_experience: z.string().default('1-3'),
    terminated_before: z.boolean().nullable().default(false), // "ever been terminated or resigned in lieu of termination?"
    drivers_license: tri, background_check: tri, security_clearance: tri, non_compete: tri, government_employee: tri,
    full_time_ok: z.boolean().nullable().default(true), // my answer since 2026-12-31: only full-time roles are offered, I take them
    consider_other_roles: z.boolean().nullable().default(true), // "may we consider you for other openings?"
    sms_consent: z.boolean().nullable().default(true), // texts about this application (interviews, reminders); marketing stays marketing_opt_in
    nights_weekends: z.boolean().nullable().default(null), // "willing to work nights and weekends?": unset until I say
    needs_accommodation: z.boolean().nullable().default(false), // "any reasonable adjustments for a medical condition?" (No, my answer 2026-12-31)
    company_relationship: z.boolean().nullable().default(false), // funding, business or regulatory ties to the company (conflict of interest)
    thesis_required: z.boolean().nullable().default(false), // "do you need to write a thesis or report for your university?"
    marketing_opt_in: z.boolean().nullable().default(false), // job alerts, talent community, newsletters
    ai_screening_consent: z.boolean().nullable().default(true), // "may we use AI to match your application?" → opt in // a range: lists get the option that overlaps it most, numbers the middle
  }),
  // Workday's Languages section: one block each.
  languages: z.array(z.strictObject({ language: z.string(), fluent: z.boolean().default(true), level: z.string().default('Native or bilingual') }))
    .default(() => [{ language: 'English', fluent: true, level: 'Native or bilingual' }]),
  custom_fields: z.array(CustomField).default([]),
  extra_facts: z.array(z.string()).default([]).transform((a) => a.filter((s) => s.trim() !== '')),
  writing_style: obj({ tone: str, avoid: strs, sample: str }),
  rules: Rules,
};

export const Profile = z.strictObject(ProfileShape);
export type Profile = z.infer<typeof Profile>;

export const emptyProfile = (): Profile => Profile.parse({});
export const emptyResume = (): ResumeData => ResumeData.parse({});
