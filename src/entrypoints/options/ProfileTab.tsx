import type { Profile } from '@/profile/schema';
import { Area, Check, getAt, Lines, List, Num, Section, setAt, Text, YesNo } from './ui';

type Props = { profile: Profile; onChange: (p: Profile) => void };

export function ProfileTab({ profile: p, onChange }: Props) {
  const text = (label: string, path: string, hint?: string) => (
    <Text key={path} label={label} hint={hint} value={getAt(p, path) as string} onChange={(v) => onChange(setAt(p, path, v))} />
  );
  const yesNo = (label: string, path: string) => (
    <YesNo key={path} label={label} value={getAt(p, path) as boolean | null} onChange={(v) => onChange(setAt(p, path, v))} />
  );
  const set = (path: string) => (v: unknown) => onChange(setAt(p, path, v));

  return (
    <>
      <Section title="Contact">
        {text('First name', 'contact.first_name')}
        {text('Middle name', 'contact.middle_name')}
        {text('Last name', 'contact.last_name')}
        {text('Preferred name', 'contact.preferred_name')}
        {text('Pronouns', 'contact.pronouns')}
        {text('Email', 'contact.email')}
        {text('Phone', 'contact.phone', 'Include country code, e.g. +1 555 010 0000')}
        {text('Phone type', 'contact.phone_type', 'Mobile, Home or Work. Picked from the site’s list (Mobile also matches Cell)')}
        {text('Street', 'contact.address.street')}
        {text('City', 'contact.address.city')}
        {text('State', 'contact.address.state')}
        {text('Postal code', 'contact.address.postal_code')}
        {text('Country', 'contact.address.country')}
      </Section>

      <Section title="Links" note="Website and “other link” fields use Website. Portfolio fields use Portfolio, or Website if Portfolio is blank and the page has no Website box. A link never goes in two boxes.">
        {text('LinkedIn', 'links.linkedin')}
        {text('GitHub', 'links.github')}
        {text('Portfolio', 'links.portfolio')}
        {text('Website', 'links.website', 'Never a publication link')}
      </Section>

      <Section title="Education extras" note="Things often missing from a resume.">
        {text('GPA', 'education_extras.gpa')}
        {text('GPA scale', 'education_extras.gpa_scale')}
        {text('Graduation date', 'education_extras.graduation_date', 'YYYY-MM-DD or YYYY-MM')}
        {text('School location', 'education_extras.school_location', 'City, ST')}
        <List label="Coursework" value={p.education_extras.coursework} onChange={set('education_extras.coursework')} />
        {text('Highest degree completed', 'education_extras.highest_completed', 'For “highest level of education completed”: what you hold now, not what you’re studying')}
        <List label="Majors to pick when a list lacks yours (in order)" value={p.education_extras.major_fallbacks} onChange={set('education_extras.major_fallbacks')} />
      </Section>

      <Section title="Work eligibility" note="One block per country you apply in. Not set means the extension asks you.">
        {text('Country of citizenship', 'citizenship', 'e.g. United States. Several: separate with “;”')}
        {p.eligibility.map((e, i) => (
          <div key={`${i}/${p.eligibility.length}`} className="card wide">
            {text('Country', `eligibility.${i}.country`)}
            {yesNo('Authorized to work', `eligibility.${i}.authorized_to_work`)}
            {yesNo('Needs sponsorship now', `eligibility.${i}.needs_sponsorship_now`)}
            {yesNo('Needs sponsorship in future', `eligibility.${i}.needs_sponsorship_future`)}
            {text('Visa status', `eligibility.${i}.visa_status`, 'e.g. US Citizen, Permanent resident, F-1 OPT, H-1B. Picks “current work authorization” lists; blank leaves those to you')}
            {yesNo('Currently on OPT', `eligibility.${i}.on_opt`)}
            {yesNo('Eligible for the STEM OPT extension', `eligibility.${i}.stem_opt_eligible`)}
            <button type="button" onClick={() => onChange({ ...p, eligibility: p.eligibility.filter((_, j) => j !== i) })}>
              Remove {e.country || 'country'}
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() =>
            onChange({
              ...p,
              eligibility: [...p.eligibility, { country: '', authorized_to_work: null, needs_sponsorship_now: null, needs_sponsorship_future: null, visa_status: '', on_opt: null, stem_opt_eligible: null }],
            })
          }
        >
          Add country
        </button>
      </Section>

      <Section title="Languages" note="One block each on Workday. Level is picked from the site’s list (Native or bilingual also matches Native, Bilingual; with neither, Fluent).">
        {p.languages.map((l, i) => (
          <div key={`${i}/${p.languages.length}`} className="card wide">
            {text('Language', `languages.${i}.language`)}
            {yesNo('Fluent', `languages.${i}.fluent`)}
            {text('Level (listening, reading, speaking, writing)', `languages.${i}.level`)}
            <button type="button" onClick={() => onChange({ ...p, languages: p.languages.filter((_, j) => j !== i) })}>Remove {l.language || 'language'}</button>
          </div>
        ))}
        <button type="button" onClick={() => onChange({ ...p, languages: [...p.languages, { language: '', fluent: true, level: 'Native or bilingual' }] })}>Add language</button>
      </Section>

      <Section title="Age">
        {yesNo('Over 18', 'age.over_18')}
        {yesNo('Over 21', 'age.over_21')}
        {text('Date of birth', 'age.date_of_birth', 'Optional; only if a form asks')}
      </Section>

      <Section title="Availability">
        {text('Earliest start', 'availability.earliest_start', 'YYYY-MM-DD or “2 weeks notice”')}
        {yesNo('Willing to relocate', 'availability.willing_to_relocate')}
        <div className="field">
          <span className="label">Work modes</span>
          {(['remote', 'hybrid', 'onsite'] as const).map((m) => (
            <Check
              key={m}
              label={m}
              value={p.availability.work_modes.includes(m)}
              onChange={(on) =>
                set('availability.work_modes')(on ? [...p.availability.work_modes, m] : p.availability.work_modes.filter((x) => x !== m))
              }
            />
          ))}
        </div>
        <Num label="Travel %" value={p.availability.travel_percent} onChange={set('availability.travel_percent')} />
      </Section>

      <Section title="Compensation" note="Claude never answers salary questions. These values are used only by your rules.">
        <Num label="Minimum" value={p.compensation.minimum} onChange={set('compensation.minimum')} />
        <Num label="Target" value={p.compensation.target} onChange={set('compensation.target')} />
        {text('Currency', 'compensation.currency')}
        {text('Text answer', 'compensation.text_answer', 'e.g. “Open, based on the full package”')}
      </Section>

      <Section title="Demographics" note="Used only when a form requires an answer. “decline” picks the page's decline option. A real value is used only if a rule names that exact field.">
        {text('Gender', 'demographics.gender')}
        {text('Race / ethnicity', 'demographics.race_ethnicity')}
        {text('Hispanic or Latino', 'demographics.hispanic_latino')}
        {text('Veteran status', 'demographics.veteran_status')}
        {text('Disability status', 'demographics.disability_status')}
        {text('Disability questions: answer', 'demographics.disability_answer', 'Filled even when optional, in the site’s words (No matches “No, I do not have a disability…”). Blank: use the status above')}
      </Section>

      <Section title="Common answers">
        {text('How did you hear about us (typed)', 'common_answers.how_did_you_hear', 'Typed into text boxes. Blank: LinkedIn. From a list, Landed picks the company’s website, then the company by name, then LinkedIn')}
        <List label="“How did you hear” list answers if none of those are there (in order)" value={p.common_answers.how_did_you_hear_order} onChange={set('common_answers.how_did_you_hear_order')} />
        {yesNo('Worked here before', 'common_answers.worked_here_before')}
        {yesNo('Relatives at the company', 'common_answers.relatives_at_company')}
        {yesNo('Meets the qualifications', 'common_answers.meets_qualifications')}
        {yesNo('Internship experience', 'common_answers.internship_experience')}
        {yesNo('Ever terminated, or resigned in lieu of termination', 'common_answers.terminated_before')}
        {yesNo('Allow AI screening (“may we use AI to match your application?”)', 'common_answers.ai_screening_consent')}
        {yesNo('Valid driver’s license', 'common_answers.drivers_license')}
        {yesNo('Willing to pass a background check and drug test', 'common_answers.background_check')}
        {yesNo('Hold an active security clearance', 'common_answers.security_clearance')}
        {yesNo('Bound by a non-compete or similar agreement', 'common_answers.non_compete')}
        {yesNo('Can work full time (40 hours a week)', 'common_answers.full_time_ok')}
        {yesNo('Open to being considered for other roles at the company', 'common_answers.consider_other_roles')}
        {yesNo('Agree to texts about my application (interviews, reminders)', 'common_answers.sms_consent')}
        {yesNo('Funding, business or regulatory ties to the company (me or family)', 'common_answers.company_relationship')}
        {yesNo('Need adjustments or accommodations in the hiring process', 'common_answers.needs_accommodation')}
        {yesNo('Willing to work nights and weekends', 'common_answers.nights_weekends')}
        {yesNo('Need to write a thesis or report for my university during the internship', 'common_answers.thesis_required')}
        {yesNo('Current or former government employee', 'common_answers.government_employee')}
        {yesNo('Sign up for job alerts and talent communities', 'common_answers.marketing_opt_in')}
        {text('Years of experience', 'common_answers.years_experience', 'A range like 1-3: lists get the option that overlaps it most, number boxes the middle')}
      </Section>

      <CustomFields profile={p} onChange={onChange} />

      <Section title="Extra facts" note="True details Claude may use in drafts.">
        <Lines label="Facts" value={p.extra_facts} onChange={set('extra_facts')} />
      </Section>

      <Section title="Writing style">
        {text('Tone', 'writing_style.tone')}
        <List label="Avoid these words" value={p.writing_style.avoid} onChange={set('writing_style.avoid')} />
        <Area label="Sample paragraph" value={p.writing_style.sample} onChange={set('writing_style.sample')} />
      </Section>
    </>
  );
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'f_$1');

// Fields I add myself, e.g. "Highest degree earned so far" → "High school diploma".
function CustomFields({ profile: p, onChange }: Props) {
  const update = (i: number, patch: Partial<Profile['custom_fields'][number]>) =>
    onChange({ ...p, custom_fields: p.custom_fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  return (
    <Section
      title="Custom fields"
      note="Add any question you want filled that isn't above. The label and synonyms are matched against form questions; set its fill policy on the Rules tab."
    >
      {p.custom_fields.map((f, i) => (
        <div key={`${i}/${p.custom_fields.length}`} className="card wide">
          <Text
            label="Question label"
            value={f.label}
            hint={`Key: ${f.key || '—'}`}
            onChange={(label) => update(i, { label, key: slug(label) })}
          />
          <List label="Other wordings" value={f.synonyms} onChange={(synonyms) => update(i, { synonyms })} hint="e.g. highest level of education, education level" />
          <Text label="Answer" value={f.value} onChange={(value) => update(i, { value })} />
          <button type="button" onClick={() => onChange({ ...p, custom_fields: p.custom_fields.filter((_, j) => j !== i) })}>
            Remove field
          </button>
        </div>
      ))}
      <button type="button" onClick={() => onChange({ ...p, custom_fields: [...p.custom_fields, { key: '', label: '', synonyms: [], value: '' }] })}>
        Add custom field
      </button>
    </Section>
  );
}
