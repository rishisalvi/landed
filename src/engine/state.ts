import type { Rule } from '@/profile/schema';
import type { ControlType } from './types';
import type { PageInfo } from './messages';

// Run state lives in storage.session (trusted contexts only), keyed by tab. The side panel renders it live.

export type RowStatus = 'filled' | 'review' | 'ask' | 'needs_user' | 'skipped' | 'failed';

export interface Row {
  key: string; // frame + field id
  frameId: number;
  fieldId: string; // stable per element within the frame
  type: ControlType;
  label: string;
  section?: string;
  field?: string; // canonical id, custom:<key> or saved:<id>
  confidence?: number;
  status: RowStatus;
  reason: string;
  value?: string; // what was filled (shown in my own side panel only)
  suggested?: string;
  flag?: boolean;
}

export interface RunState {
  tabId: number;
  status: 'running' | 'done' | 'stopped' | 'error';
  resumeId: string;
  page?: PageInfo;
  rows: Row[];
  runRules: Record<string, Rule>;
  error?: string;
}

export const runKey = (tabId: number) => `run:${tabId}`;
export const framesKey = (tabId: number) => `frames:${tabId}`;

export async function loadRun(tabId: number): Promise<RunState | null> {
  return ((await browser.storage.session.get(runKey(tabId)))[runKey(tabId)] as RunState | undefined) ?? null;
}
export const saveRun = (s: RunState) => browser.storage.session.set({ [runKey(s.tabId)]: s });
