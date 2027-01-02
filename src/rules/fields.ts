// The canonical field list. Patterns run on normalize()d labels. A wrong answer is worse than a blank one,
// so patterns are narrow and confusable pairs are handled in match.ts with explicit code.

export type Sensitivity = 'none' | 'demographic' | 'eligibility' | 'legal' | 'compensation' | 'left_to_you';

// Where a field is allowed to match. 'personal' fields never match under References or Emergency contact.
export type Scope = 'personal' | 'experience' | 'education' | 'languages' | 'any';

export interface FieldDef {
  id: string;
  label: string;
  sensitivity: Sensitivity;
  scope: Scope;
  patterns: RegExp[];
  autocomplete?: string[];
  group?: 'website';
}

const f = (
  id: string,
  label: string,
  patterns: RegExp[],
  extra: Partial<Omit<FieldDef, 'id' | 'label' | 'patterns'>> = {},
): FieldDef => ({ id, label, patterns, sensitivity: 'none', scope: 'personal', ...extra });

// Dates in a job: "Start Date (MM/YYYY)", "Date started", "Employment dates from", "Month started"…; only under work experience.
const FMT = String.raw`(?: (?:mm|month)(?: dd)?(?: (?:yyyy|yy|year))?| yyyy)?`;
const span = (words: string, verbs: string) => [
  new RegExp(String.raw`^(?:employment |job |work |position )?(?:${words})(?: date)?(?: month| year)?(?: of employment)?(?: or expected| expected)?${FMT}$`),
  new RegExp(String.raw`^(?:date|month|year) (?:${verbs})$`),
  new RegExp(String.raw`^(?:employment |dates? of employment |employment dates? )(?:${words})$`),
];
export const FIELDS: FieldDef[] = [
  // Identity
  f('first_name', 'First name', [/^(legal )?first name( legal)?$/, /^given name$/, /^first$/, /^first name as it appears/], { autocomplete: ['given-name'] }),
  f('last_name', 'Last name', [/^(legal )?(last|family) name( legal)?$/, /^surname$/, /^last$/], { autocomplete: ['family-name'] }),
  f('full_name', 'Full name', [/^(your )?(full )?(legal )?(full )?name$/, /^full legal name$/, /^name first and last$/], { autocomplete: ['name'] }),
  f('middle_name', 'Middle name', [/^(legal )?middle name( legal)?$/, /^middle$/], { autocomplete: ['additional-name'] }),
  f('preferred_name', 'Preferred name', [/\bpreferred (first )?name\b/, /\bnickname\b/, /\bname you (prefer|go by)\b/], { autocomplete: ['nickname'] }),
  f('email', 'Email', [/^(confirm |re ?enter |re ?type |retype |verify |repeat )?(your )?e ?mail( address)?( again| confirmation| \(?(confirm|again|repeat)\)?)?$/, /^(please )?(confirm|re ?enter|re ?type|retype|verify|repeat) (your )?e ?mail( address)?\b(?!.*\bcode\b)/, /^(personal |preferred )e ?mail/], { autocomplete: ['email'] }),
  f('phone', 'Phone', [/^(your )?(mobile |cell |primary |home )?(phone|telephone|mobile|cell)( number| no)?$/, /^phone number primary$/], { autocomplete: ['tel', 'tel-national'] }),
  f('phone_type', 'Phone type', [/\bphone (device )?type\b/, /\btype of phone\b/, /^device type$/]),
  f('phone_country_code', 'Phone country code', [/^(phone )?country (calling )?code$/, /^dial code$/], { autocomplete: ['tel-country-code'] }),
  f('street', 'Street address', [/^(street )?address( line 1| 1)?$/, /^street( address)?$/, /^mailing address$/], { autocomplete: ['street-address', 'address-line1'] }),
  f('city', 'City', [/^(current )?city( of residence)?$/, /^town( city)?$/], { autocomplete: ['address-level2'] }),
  f('state', 'State', [/^(state|province|state province|state or province|region)( of residence)?$/, /^(in )?(which|what) (u s |us )?(state|province)\b.*\b(reside|live|located|based)\b.*$/, /\b(state|province) (of|you) (residence|reside|live)\b/], { autocomplete: ['address-level1'] }),
  f('postal_code', 'Postal code', [/^(zip|postal|post)( ?code)?$/, /^zip postal code$/, /^postcode$/], { autocomplete: ['postal-code'] }),
  f('country', 'Country', [/^(what is |whats )?(your )?(current )?country( region| or region)?( of (current |primary |legal )?residence)?$/, /^(current )?country (where )?you (currently )?(live|reside)( in)?$/], { autocomplete: ['country', 'country-name'] }),
  f('location', 'Location (city, state)', [/^(current )?location( city| city state)?$/, /^where are you (currently )?(located|based)$/, /^city and state$/, /^current city and state$/]),

  // Links
  f('linkedin', 'LinkedIn', [/\blinked ?in\b/]),
  f('github', 'GitHub', [/\bgit ?hub\b/]),
  f('portfolio', 'Portfolio', [/\bportfolio\b/], { group: 'website' }),
  f('website', 'Website', [/^(personal )?(web ?site|homepage|home page|blog)( url| link)?$/, /^(your )?personal (site|web ?site)/], { autocomplete: ['url'], group: 'website' }),
  f('other_link', 'Other link', [/^other (link|url|web ?site)/, /^additional (link|url)/, /^(url|link|links)$/], { group: 'website' }),
  f('publications', 'Publications', [/\bpublications?\b/, /\bpublished (papers|work)\b/], { scope: 'any' }),

  // Education (newest entry unless the form gives a repeat index)
  f('school', 'School', [/^(school|university|college|institution)( name)?$/, /^(school|college) or (university|college)( name)?$/, /^name of (school|university|college|institution)$/, /^most recent (school|university|college)$/], { scope: 'education' }),
  f('degree', 'Degree', [/^degree( type| earned| name)?$/, /^type of degree$/, /^(what is your |what s your |whats your )?(current )?(degree( level| type| program)?|level of degree)$/, /^(what|which) (level of )?degree( level| type)? are you (currently )?(pursuing|working towards?|studying for|enrolled in|seeking|earning)$/], { scope: 'education' }),
  f('highest_completed', 'Highest degree completed', [/\bhighest (level of )?(education|degree|qualification)\b/]),
  f('major', 'Major', [/^(major|majors|field of study|area of study|discipline|concentration)$/, /^major field of study$/, /^(what is|what s|whats|what was|what are) your (current |primary |intended |undergraduate |college )?(majors?|(major )?(field|area) of study|discipline|concentration)( (or )?((field|area) of study|concentration|discipline))?$/], { scope: 'education' }),
  f('edu_start', 'Education start', [/^start (date|year|month)$/, /^from$/, /^(date|year) started$/], { scope: 'education' }),
  f('edu_end', 'Education end', [/^end (date|year|month)$/, /^to$/, /^(date|year) (ended|completed)$/], { scope: 'education' }),
  f('gpa', 'GPA', [/\bgpa\b(?! scale)/, /\bgrade point average\b/, /^cumulative gpa/], { scope: 'any' }),
  f('gpa_scale', 'GPA scale', [/\bgpa scale\b/, /^gpa out of$/], { scope: 'any' }),
  f('coursework', 'Coursework', [/\b(relevant )?coursework\b/, /\bcourses (taken|completed)\b/], { scope: 'any' }),
  f('school_location', 'School location', [/\b(school|university|college|campus) (location|city)\b/, /\bwhere is your (school|university|college)( located)?\b/], { scope: 'any' }),
  f('graduation_date', 'Graduation date', [/\b(expected )?graduation (date|year|month)\b/, /\bwhen (do|did|will) you graduate\b/, /\b(are|will) you (be )?graduat(e|ing)\b/], { scope: 'any' }),

  // Experience (repeat group)
  f('exp_company', 'Employer', [/^(company|employer|organization|organisation)( name)?$/], { scope: 'experience' }),
  f('exp_title', 'Job title', [/^(job |position )?title$/, /^(position|role)$/], { scope: 'experience' }),
  f('exp_location', 'Job location', [/^(location|city)$/], { scope: 'experience' }),
  f('exp_start', 'Job start', span('start|started|from|begin|beginning', 'started|from|joined|hired|of hire|began'), { scope: 'experience' }),
  f('exp_end', 'Job end', span('end|ended|to|until|finish|finished', 'ended|left|to|of leaving|finished'), { scope: 'experience' }),
  f('exp_current', 'I currently work here', [/^i currently work here$/, /^current(ly)? (job|role|position|employer)$/, /\bcurrently (work|working|employed)\b/, /\bstill (work|working|employed)\b/, /^(present|to present|current|till now)$/, /\b(this|it) is my current (job|role|position)\b/], { scope: 'experience' }),
  f('exp_description', 'Job description', [/^((role|job|position|work|brief) )?(description|responsibilities|duties|summary)( of ((your|job|work) )?(responsibilities|duties|role|work|position|experience))?$/, /^(key |main |primary |job )?(responsibilities|duties|accomplishments|achievements)( (and|or) (key )?(responsibilities|duties|accomplishments|achievements))?$/, /^(please )?describe your (role|responsibilities|duties|work|job duties|position)( (and|or) (responsibilities|duties|accomplishments|achievements))?$/], { scope: 'experience' }),
  f('current_company', 'Current employer', [/^(current|present|most recent) (company|employer|organization)( name)?$/]),
  f('current_title', 'Current title', [/^(current|present|most recent) (job )?(title|role|position)$/]),

  // Availability
  f('earliest_start', 'Earliest start date', [/\b(earliest|desired|available|availability|preferred) (start|starting) date\b/, /\bwhen (can|could) you start\b/, /\b(can|could) you start (by|in|on|before)\b/, /\bavailable to start\b/, /^start date$/, /\bnotice period\b/]),
  f('relocate', 'Willing to relocate', [/\brelocat(e|ion|ing)\b/]),
  f('local_to', 'Local to the job', [/\b(are you|do you) (currently )?(local to|located in|based in|(currently )?(live|living|reside|residing) (in|near)|(live )?within commuting distance)\b/]),
  f('work_in_office', 'Willing to work in the office', [/\b(able|willing|available) to (work|be|commute|report) (on ?site|in (the |our )?office|in person)\b/, /\b(work|working|be) (on ?site|in person|in (the |our )?office)\b.*\b(duration|internship|weeks|headquarters|hq|days a week|office)\b/, /\bfor the (full |entire |whole )?duration of the (internship|program|co ?op)\b/, /\b(willing|able|open|comfortable|ok|okay)\b.*\b(in (the )?office|on ?site|in person|hybrid)\b/]),
  f('willing_to_travel', 'Willing to travel', [/\b(willing|able|open|comfortable)\b.*\btravel\b/]),
  f('currently_enrolled', 'Currently a student', [/\breturn(ing)? to (school|schooling|university|college|your studies|studies)\b/, /\b(currently )?(enrolled|pursuing)\b.*\b(degree|program|student|university|college|school|bachelor|master|phd)/, /\bcurrently\b.*\b(earning|working (toward|towards|on)|completing|studying for)\b.*\b(degree|bachelor|master|phd|diploma)/, /\b(are you )?(a )?current(ly)? (a )?(full time |part time )?(student|enrolled)\b/]),
  f('returning_program_level', 'Returning to which program', [/\breturning to (an? )?(undergraduate|graduate)\b.*\b(or|\/)\b.*\b(undergraduate|graduate)\b/]),
  f('deemed_export', 'Deemed export rule applies', [/\bdeemed export\b/], { sensitivity: 'eligibility' }),
  f('year_of_study_done', 'A year of study done', [/\b(completed|finished)\b.*\b(one|1|a|first) (full )?(year|academic year) of (study|school|college|university|your)\b/, /\b(completed|finished) (your |the )?first year\b/]),
  f('travel_percent', 'Travel %', [/\b(percent|percentage) (of )?travel\b/, /\btravel (percent|percentage)\b/, /\bhow much travel\b/]),

  // Compensation. current_salary is matched only to refuse it.
  f('salary', 'Desired salary', [/\b(desired|expected|target) (annual |base )?(salary|compensation|pay)\b/, /\b(salary|compensation|pay) (expectations?|requirements?)\b/, /\bexpected (annual |base )?(salary|compensation)\b/], { sensitivity: 'compensation' }),
  f('current_salary', 'Current salary', [/\b(current|present|previous|most recent) (annual |base )?(salary|compensation|pay)\b/, /\bsalary history\b/], { sensitivity: 'compensation' }),

  // Eligibility (classified in match.ts for polarity; patterns here only list them)
  f('authorized_to_work', 'Authorized to work', [], { sensitivity: 'eligibility' }),
  f('sponsorship_now', 'Needs sponsorship now', [], { sensitivity: 'eligibility' }),
  f('sponsorship_now_or_future', 'Needs sponsorship now or in future', [], { sensitivity: 'eligibility' }),
  f('on_opt', 'Currently on OPT', [/\b(currently )?(in|on) (a period of )?(optional practical training|opt)\b/], { sensitivity: 'eligibility' }),
  f('stem_opt_eligible', 'Eligible for the STEM OPT extension', [/\b(stem )?opt extension\b/, /\bstem (opt )?extension\b/], { sensitivity: 'eligibility' }),
  f('citizenship', 'Country of citizenship', [/\b(country|countries) of (your )?(current )?citizenship\b/, /^(what is |whats )?(your )?(current )?(country of )?(citizenship|nationality)( country)?$/, /\bcitizenship country\b/, /\b(which|what) country are you a citizen of\b/, /\bcountry of nationality\b/], { sensitivity: 'eligibility' }),
  f('visa_status', 'Visa status', [/\b(visa|immigration|citizenship) (status|type)\b/, /\bcurrent visa\b/], { sensitivity: 'eligibility' }),
  f('over_18', 'Over 18', [], { sensitivity: 'legal' }),
  f('over_21', 'Over 21', [], { sensitivity: 'legal' }),
  f('date_of_birth', 'Date of birth', [/\bdate of birth\b/, /\bbirth ?date\b/, /\bdob\b/, /\bbirthday\b/], { sensitivity: 'legal', autocomplete: ['bday'] }),

  // Common
  f('how_did_you_hear', 'How did you hear about us', [/\bhow did you (hear|find|learn)\b/, /\bwhere did you (hear|find|learn)\b/, /^(referral |application )?source$/, /\bhow were you referred\b/]),
  f('worked_here_before', 'Worked here before', [/\b(have you )?(ever |previously |formerly )(been )?(worked|employed)\b/, /\b(former|previous|past) employee\b/, /\bcurrent or former employee\b/, /\b(worked|been employed) (here|for us|at this company)\b/, /\bworked (for|at|with) (us|this company|.+) (before|previously)\b/,
    /\b(former|current) ?(\/|or) ?(former|current) (intern|contractor|employee)s?\b/, /\b(former|current|previous) (intern|contractor)s?\b/, /\bcurrent(ly)? (an )?employee\b.*\b(other capacity|contractor|consultant)\b/, /\bcurrently (working|employed) (for|at|with)\b.*\b(contractor|consultant|temporary|temp|agency)\b/]),
  f('meets_qualifications', 'Meets the qualifications', [/\b(meet|satisfy|possess|have)\b.*\b(minimum|basic|required|preferred|listed|stated|job|these|the) (qualifications|requirements)\b/, /\bare you qualified\b/, /\bqualified for (this|the) (role|position|job)\b/]),
  f('internship_experience', 'Internship experience', [/\b(had|completed|held|done|have) (an? |any )?(previous |prior |past )?internships?\b/, /\binternship experience\b/]),
  f('drivers_license', 'Driver’s license', [/\bdrivers? (s )?licen[cs]e\b/]),
  f('background_check', 'Background check / drug test', [/\bbackground (check|screening|investigation)\b/, /\bdrug (test|testing|screen|screening)\b/], { sensitivity: 'legal' }),
  f('security_clearance', 'Security clearance', [/\bsecurity clearance\b/, /\b(active|current) (us |u s )?(government )?clearance\b/], { sensitivity: 'legal' }),
  f('non_compete', 'Non-compete or restrictive agreement', [/\bnon ?compete\b/, /\b(bound by|subject to|party to) (any )?(agreement|restrictive covenant|obligation)s?\b/, /\bagreements? (that )?(would |might |could )?(restrict|prevent|limit)\b/]),
  f('full_time_ok', 'Can work full time', [/\b(work|commit to|available for) (a )?full ?time\b/, /\b40 ?(hours|hrs)\b/]),
  f('thesis_required', 'University thesis or report', [/\b(write|writing|complete|submit|prepare)\b.*\b(thesis|dissertation|report)\b.*\b(university|school|college|degree|studies)\b/, /\b(need|required?) to write a (thesis|dissertation)\b/]),
  f('consider_other_roles', 'Consider me for other roles', [/\bconsider(ed)? (me |you )?for (other|additional|future|similar) (job |career )?(opportunities|openings|positions|roles|jobs)\b/]),
  f('sms_consent', 'Texts about my application', [/\b(sms|text message)s? (message )?consent\b/, /\b(consent|agree|opt in)\b.*\b(receiv\w*|to get|being sent)\b.*\b(text|sms)( messages?)?\b/]),
  f('nights_weekends', 'Nights and weekends', [/\b(nights?|evenings?)\b.*\bweekends?\b|\bweekends?\b.*\b(nights?|evenings?)\b/, /\b(willing|able|available)\b.*\bweekends?\b/]),
  f('needs_accommodation', 'Needs hiring accommodations', [/\b(reasonable )?(adjustments?|accommodations?)\b.*\b(need|require|request)/, /\b(need|require|request)\w*\b.*\b(reasonable )?(adjustments?|accommodations?)\b/]),
  f('needs_cpt_opt', 'Needs CPT or OPT', [], { sensitivity: 'eligibility' }),
  f('gpa_at_least', 'GPA at least', [/\bgpa\b.*\b\d[. ]\d{1,2}\b.*\b(or (higher|above|greater|more|better))\b/, /\b(at least|minimum( of)?|above) (a )?\d[. ]\d{1,2}\b.*\bgpa\b/, /\bgpa\b.*\b(at least|minimum( of)?|above) (a )?\d[. ]\d{1,2}\b/], { scope: 'any' }),
  f('company_relationship', 'Business or funding ties to the company', [/\brecipient of (any )?funding\b/, /\b(business|regulatory|financial) relationship\b/, /\bconflicts? of interest\b/]),
  f('government_employee', 'Government employee', [/\b(current|former|current or former) (federal |state |us |u s )?government (employee|official|worker)\b/]),
  f('marketing_opt_in', 'Job alerts and updates', [/\b(receive|get|sign up for|subscribe to) (job )?(updates|alerts|newsletters?|marketing|communications|emails)\b/, /\btalent (community|network|pool)\b/, /\bjob alerts?\b/]),
  f('skills_select', 'Skills to tick', [/\b(select|choose|check|pick|mark)\b.*\b(skills?|languages?|tools|technologies|frameworks|software)\b/, /\bskills? (that|which) (align|apply|match|you have)\b/, /\bwhich (of the following|of these )?(skills|programming languages|languages|tools|technologies|frameworks)\b/]),
  f('skill_experience', 'Experience with a skill', [/\b(do you have|have you had) (any )?(professional |hands on |prior )?experience (with|using|in)\b/, /\b(are you )?(proficient|experienced|skilled) (in|with)\b/, /\bhave you (worked|built|developed|programmed) (with|using|in)\b/, /\bhave you (ever )?used\b/]),
  f('years_experience', 'Years of experience', [/^(total )?(number of )?years of (relevant |professional |work |industry |full[- ]time )?(work )?experience$/, /^how many years of (relevant |professional |work |industry |full[- ]time )*(work )?experience (do you have)?( related to (this|the) (position|role|job)| for (this|the) (position|role|job))?\??$/]),
  f('terminated_before', 'Ever terminated', [/\b(been )?(terminated|fired|discharged|dismissed|let go)\b.*\b(job|employ|position|termination|resign|company|employer)\w*/, /\bresign(ed)? in lieu of\b/, /\basked to resign\b/]),
  f('employee_id', 'Employee ID', [/\b(employee|worker|staff) (id|number|no)\b/, /^employee id\b/]),
  f('todays_date', "Today's date", [/^(todays?|current) date$/, /^date$/, /^(signature )?date signed$/, /^date of (signature|signing)$/, /^signature date$/]),
  f('ai_screening_consent', 'AI screening consent', [/\b(use|using|uses) (of )?artificial intelligence\b/, /\bopt (in|out)\b.*\b(artificial intelligence|ai)\b/]),
  f('language', 'Language', [/^language$/], { scope: 'languages' }),
  f('language_fluent', 'Fluent in this language', [/\bi am fluent\b/, /\bfluent in this language\b/], { scope: 'languages' }),
  f('language_level', 'Language proficiency', [/^(listening|reading|speaking|writing|comprehension|(overall )?proficiency)( (level|proficiency))?$/], { scope: 'languages' }),
  f('applied_before', 'Applied here before', [/\b(ever |previously )applied\b/, /\bapplied (to|with|at|for) .*(before|previously)\b/]),
  f('relatives_at_company', 'Relatives at the company', [/\brelatives?\b/, /\bfamily members?\b.*\b(work|employ)/, /\brelated to (anyone|an employee|any employee)\b/]),
  f('referred_by', 'Referred by', [/\b(who )?referred (you|by)\b/, /\breferrer\b/, /\bemployee referral\b/, /\breferral name\b/]),

  // Demographic (race vs Hispanic handled in match.ts)
  f('gender', 'Gender', [/\bgender\b(?! identity same)/, /^sex$/], { sensitivity: 'demographic', autocomplete: ['sex'] }),
  f('race_ethnicity', 'Race / ethnicity', [], { sensitivity: 'demographic' }),
  f('hispanic_latino', 'Hispanic or Latino', [], { sensitivity: 'demographic' }),
  f('veteran_status', 'Veteran status', [/\bveterans?\b/, /\bmilitary (service|status)\b/, /\barmed forces\b/], { sensitivity: 'demographic' }),
  f('disability_status', 'Disability status', [/\bdisabilit(y|ies)\b/, /\bhandicap/], { sensitivity: 'demographic' }),
  f('sexual_orientation', 'Sexual orientation', [/\bsexual orientation\b/, /\blgbt/], { sensitivity: 'demographic' }),
  f('transgender', 'Transgender', [/\btransgender\b/, /\btrans experience\b/, /\bgender identity same as\b/], { sensitivity: 'demographic' }),
  f('pronouns', 'Pronouns', [/\bpronouns?\b/], { sensitivity: 'demographic' }),

  // Legal, and things I always do myself (hard rule 5)
  f('criminal_history', 'Criminal history', [/\bconvicted\b/, /\bfelony\b/, /\bcriminal\b/, /\bmisdemeanor\b/], { sensitivity: 'legal' }),
  f('signature', 'Signature', [/\bsignature\b/, /\b(e ?sign|electronic(ally)? sign)/, /^sign (here|your name)/, /\btype your (full )?name to sign\b/], { sensitivity: 'left_to_you', scope: 'any' }),
  f('attestation', 'Attestation', [/\b(acknowledge?ments?|arbitration (agreement|policy|statement))\b/, /^(i )?acknowledge( (and|or) | )?(confirm|agree|accept)?$/, /^i (certify|attest|acknowledge|agree|confirm|understand|have read)\b/, /\bterms (and|of) (conditions|service|use)\b/, /\bprivacy (policy|notice)\b/, /\bconsent\b/], { sensitivity: 'left_to_you', scope: 'any' }),
  f('government_id', 'SSN or government ID', [/\bsocial security\b/, /\bssn\b/, /\bnational (id|insurance)\b/, /\bgovernment (issued )?id\b/, /\bpassport number\b/, /\bdrivers? licen[cs]e number\b/, /\btax id\b/], { sensitivity: 'left_to_you', scope: 'any' }),
  f('password', 'Password', [/^(?!.*\bone time\b).*\bpassword\b/, /^(?!.*\bone time\b).*\bpasscode\b/], { sensitivity: 'left_to_you', scope: 'any' }),
  // A one-time code from my email (the one exception to rule 5, my call 2026-12-29): never learned or saved.
  f('otp_code', 'Verification code', [/\b(verification|security|confirmation|one time|access|login|sign in|email|sms|\d digit) (code|pin|passcode|password)\b/, /^(enter )?(the |your )?(code|otp|one time code)$/, /\botp\b/, /\b(enter|type|paste) (in )?(the |your )?(\d+ (digit|character) )?code\b/, /\bcode (we |that was )?(sent|emailed|texted)\b/, /\bverify\b.*\bcode\b/], { scope: 'any', autocomplete: ['one-time-code'] }),

  // Files and long answers
  f('resume_file', 'Resume', [
    // "Resume or CV", "Resume (PDF only)", "Drop your resume here", "Attach a copy of your resume"; not a headline or gap question
    /^(?!.*\b(headline|cover|transcript|autofill|auto fill|parse|summary|text|paste|link|url|website|gaps?|title)\b)((please )?(upload|attach|drop|add|submit)( a copy of)? )?(your )?(resume|cv)( (or|and) (resume|cv)| (resume|cv))?( \S+){0,6}$/,/^(resume|cv|resume cv|cv resume)( upload| attachment| file)?( (no file chosen|attach|drag and drop|choose file|upload|drop)\b.*)?$/, /\b(upload|attach) (your )?(resume|cv)\b/]),
  f('cover_letter', 'Cover letter', [/\bcover letter\b/]),
  f('transcript_file', 'Transcript', [/\b(unofficial |official |academic )?transcripts?\b/]),
  f('references_file', 'References', [/\b(upload|attach|submit|provide)\b.*\b(file|document|list|pdf)\b.*\breferences?\b/, /\b(upload|attach)\b.*\breferences?\b/, /\breferences? (file|document|list|sheet|page|upload)\b/, /^(professional )?references?( \(?(pdf|file|optional)\)?)?$/]),
];

export const FIELD_BY_ID = new Map(FIELDS.map((d) => [d.id, d]));
export const DEMOGRAPHIC_IDS = FIELDS.filter((d) => d.sensitivity === 'demographic').map((d) => d.id);
// Never answered from the profile: always "needs you".
export const NEVER_ANSWER = new Set(['current_salary', 'applied_before', 'referred_by', 'criminal_history']);

export const sensitivityOf = (field: string): Sensitivity => FIELD_BY_ID.get(field)?.sensitivity ?? 'none';
