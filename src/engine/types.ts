// Core engine types (approved in Phase 0). Pure data: safe to pass between content script and worker.

export type ControlType =
  | 'text' | 'textarea' | 'number' | 'select' | 'radio' | 'checkbox' | 'combobox' | 'typeahead'
  | 'multiselect' | 'date' | 'date_split' | 'phone' | 'file' | 'richtext';

export type Required = 'yes' | 'no' | 'unknown';

export interface FieldDescriptor {
  id: string;
  frameId: number;
  label: string;
  help?: string;
  section?: string;
  type: ControlType;
  options?: string[];
  required: Required;
  currentValue: string | string[] | null;
  autocomplete?: string;
  repeatIndex?: number;
  hint?: FieldMatch; // the adapter's own mapping, when it has one
  maxLength?: number;
  dateFormat?: string; // e.g. MM/DD/YYYY, from the placeholder or the adapter
  datePart?: 'year' | 'month' | 'day'; // a lone box for one part of a date
  viaButton?: boolean; // a resume upload with no file box: a button that opens the site's own picker
}

export type MatchSource = 'adapter' | 'autocomplete' | 'synonym' | 'saved' | 'fuzzy' | 'ai';

export interface FieldMatch {
  field: string; // a canonical field id, `custom:<key>` or `saved:<id>`
  confidence: number;
  source: MatchSource;
  evidence: string;
  negated?: boolean; // "Can you work WITHOUT sponsorship?" flips the stored answer
  country?: string; // eligibility questions that name a country
}

export type PauseReason =
  | 'missing_required' | 'ask_rule' | 'validation' | 'sign_in' | 'account' | 'captcha'
  | 'signature' | 'attestation' | 'unknown_nav' | 'stalled' | 'sensitive_id'
  | 'user' | 'interrupted' | 'too_many_steps' | 'check_step';

export type Decision =
  | { kind: 'fill'; value: string | string[]; review: boolean; evidence: string; alternatives?: string[] } // tried in order if the list lacks value
  | { kind: 'ask'; suggested?: string; reason: string }
  | { kind: 'skip'; reason: string; flag?: boolean } // flag: list it for my review
  | { kind: 'needs_user'; reason: string; pause?: PauseReason };
