import type { Rule } from '@/profile/schema';
import type { ControlType, PauseReason } from './types';
import type { PageInfo } from './messages';

// Run state lives in storage.session (trusted contexts only, memory only), keyed by tab. It survives
// page loads and worker restarts; the side panel renders it live.

export type RowStatus = 'filled' | 'review' | 'ask' | 'needs_user' | 'skipped' | 'failed';

export interface Row {
  key: string; // step + frame + field id
  step: number;
  frameId: number;
  fieldId: string; // stable per element within one page load
  type: ControlType;
  label: string;
  section?: string;
  required: boolean;
  field?: string; // canonical id, custom:<key> or saved:<id>
  confidence?: number;
  status: RowStatus;
  reason: string;
  value?: string; // what was filled (shown in my own side panel only)
  suggested?: string;
  flag?: boolean;
  pause?: PauseReason;
  ai?: boolean; // written by Claude, inserted only after I clicked Insert
  maxLength?: number;
}

export type RunStatus = 'running' | 'paused' | 'review' | 'done' | 'stopped' | 'error';

export interface RunState {
  runId?: string; // one per Fill: a loop left over from an earlier run in this tab sees it changed and stops
  tabId: number;
  status: RunStatus;
  mine?: { label: string; type: string; value: string }[]; // what I answered myself on the page while the run waited
  pause?: { reason: PauseReason; detail: string };
  resumeId: string;
  startHost: string;
  startUrl?: string; // the job's address, for the tracker
  appliedId?: string; // set once this run is in the application log
  page?: PageInfo;
  steps: { title: string; fingerprint: string }[];
  lastClick?: string; // fingerprint of the step where Next was last clicked
  reviewed?: number; // the step I checked and resumed: Next may be clicked there without stopping again
  rows: Row[];
  links: string[]; // links already given in this application (one per form)
  runRules: Record<string, Rule>;
  blockers: string[];
  error?: string;
}

export const runKey = (tabId: number) => `run:${tabId}`;
export const framesKey = (tabId: number) => `frames:${tabId}`;
export const controlKey = (tabId: number) => `ctl:${tabId}`; // 'stop' | 'pause', written only by Stop/Pause

export async function loadRun(tabId: number): Promise<RunState | null> {
  return ((await browser.storage.session.get(runKey(tabId)))[runKey(tabId)] as RunState | undefined) ?? null;
}
export const saveRun = (s: RunState) => browser.storage.session.set({ [runKey(s.tabId)]: s });

// Writes are serialized per tab, and nothing but a new run un-stops a stopped run.
const locks = new Map<number, Promise<unknown>>();
export function patchRun(tabId: number, edit: (s: RunState) => void): Promise<RunState | null> {
  const next = (locks.get(tabId) ?? Promise.resolve()).then(async () => {
    const s = await loadRun(tabId);
    if (!s) return null;
    const wasStopped = s.status === 'stopped';
    edit(s);
    if (wasStopped) s.status = 'stopped';
    await saveRun(s);
    return s;
  });
  locks.set(tabId, next.catch(() => {}));
  return next;
}

export async function control(tabId: number): Promise<'stop' | 'pause' | null> {
  const k = controlKey(tabId);
  return ((await browser.storage.session.get(k))[k] as 'stop' | 'pause' | undefined) ?? null;
}
