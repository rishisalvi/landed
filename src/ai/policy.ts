import { FIELD_BY_ID, NEVER_ANSWER, sensitivityOf } from '@/rules/fields';
import { isSensitive, match } from '@/rules/match';

// Hard rule 4: never answered by Claude, whatever the field matcher made of the label.
const NEVER = /authori[sz]|sponsor|visa\b|citizen|immigration|work permit|\brace\b|ethnic|hispanic|latin[oax]|gender|\bsex\b|sexual|orientation|transgender|pronoun|disab|veteran|military|criminal|convict|felony|misdemeanou?r|arrest|background check|\bage\b|how old|date of birth|birth ?date|\b(over|under) (the age of )?1[68]|salary|compensation|\bpay\b|wage|desired rate|certif(y|ication that)|attest|acknowledge|i agree|signature|\bsign\b|religio|marital|pregnan/i;

export function aiMayAnswer(question: string, field?: string | null): boolean {
  if (field && (sensitivityOf(field) !== 'none' || NEVER_ANSWER.has(field))) return false;
  if (field && FIELD_BY_ID.get(field)?.sensitivity === 'left_to_you') return false;
  const m = match({ label: question });
  return !NEVER.test(question) && !(m && (isSensitive(m) || sensitivityOf(m.field) !== 'none'));
}

export const WHY_US = /\bwhy (do you want|are you interested|would you like|this (company|role|team|position)|us\b|join|work (here|at|for))|what (draws|attracts) you/i;
