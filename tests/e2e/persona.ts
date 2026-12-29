// Made-up persona for e2e runs. Never real data in tests.
export const persona = {
  contact: {
    first_name: 'Jordan', last_name: 'Rivera', preferred_name: 'Jordie', email: 'jordan.rivera@example.com', phone: '+1 555 010 0199',
    address: { city: 'Seattle', state: 'WA', postal_code: '98101', country: 'United States' },
  },
  links: { linkedin: 'https://www.linkedin.com/in/jordan-rivera-example', website: 'https://jordanrivera.example.com' },
  resumes: [{
    id: 'main', label: 'Main', file_name: 'jordan-rivera.pdf',
    resume: {
      education: [{ school: 'Lakeside University', degree: 'B.S.', majors: ['Computer Science'], end: '2025-05', gpa: '3.8' }],
      experience: [{ company: 'Northwind Labs', title: 'Software Engineer', start: '2025-06', end: null, current: true, bullets: ['Built mapping tools.'] }],
    },
  }],
  education_extras: { graduation_date: '2025-05', coursework: ['Algorithms', 'Data Structures'] },
  eligibility: [{ country: 'US', authorized_to_work: true, needs_sponsorship_now: false, needs_sponsorship_future: false }],
  availability: { earliest_start: '2025-07-01', willing_to_relocate: true },
  rules: { default: 'always' },
};
export const fakeFile = { name: 'jordan-rivera.pdf', mime: 'application/pdf', dataB64: btoa('%PDF-1.4 fake') };
