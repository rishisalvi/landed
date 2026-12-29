import type { ControlType, FieldDescriptor, FieldMatch, PauseReason } from '@/engine/types';
import type { FillItem, FillOutcome } from '@/engine/fill';

export type NavKind = 'next' | 'submit' | 'other' | 'unknown';
export type FillStrategy = (el: Element, item: FillItem) => Promise<FillOutcome | null>;

export interface JobInfo {
  company?: string;
  role?: string;
  description?: string;
  location?: string;
}

// From the ats-adapter skill. Site-specific selectors live only in adapters.
export interface Adapter {
  id: string;
  matches(url: URL, doc: Document): boolean;
  jobInfo(doc: Document): JobInfo;
  scan?(root: ParentNode): FieldDescriptor[];
  mapField?(f: FieldDescriptor): FieldMatch | null;
  // Per field, with its element: return null to drop a control the site uses for itself, or a
  // descriptor with a hint or date format. Runs after the generic scan.
  refine?(f: FieldDescriptor, el: Element): FieldDescriptor | null;
  fillStrategies?: Partial<Record<ControlType, FillStrategy>>;
  classifyNav?(el: HTMLElement, doc: Document): NavKind;
  step?(doc: Document): { index: number; total?: number; isReview: boolean };
  pauseReason?(doc: Document): PauseReason | null;
}
