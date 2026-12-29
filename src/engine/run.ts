import { FIELD_BY_ID, sensitivityOf } from '@/rules/fields';
import { match } from '@/rules/match';
import { resolveForm, resolve, ruleKey, type ResolveCtx } from '@/rules/resolve';
import { loadSavedAnswers } from '@/rules/saved';
import type { CustomField } from '@/profile/schema';
import { loadProfile, saveProfile, StoredFile } from '@/profile/store';
import { FillReply, PageInfo, ScanReply, type ToContent } from './messages';
import { framesKey, loadRun, saveRun, type Row, type RunState } from './state';
import type { Decision, FieldDescriptor } from './types';

// Worker side of a fill run: scan every frame, match and resolve, send each frame only its values,
// verify, rescan for revealed fields. Single page only; advancing is Phase 4.

type Field = FieldDescriptor & { frameId: number };

const MAX_PASSES = 5;
const rowKey = (f: Field) => `${f.frameId}|${f.id}`; // scan ids are stable per element

async function frames(tabId: number): Promise<number[]> {
  const k = framesKey(tabId);
  // Embedded boards: only the ATS iframe has our content script, so frame 0 may be absent.
  return [...(((await browser.storage.session.get(k))[k] as number[] | undefined) ?? [])].sort((a, b) => a - b);
}

export async function registerFrame(tabId: number, frameId: number) {
  const k = framesKey(tabId);
  const ids = new Set(((await browser.storage.session.get(k))[k] as number[] | undefined) ?? []);
  ids.add(frameId);
  await browser.storage.session.set({ [k]: [...ids] });
}

const send = (tabId: number, frameId: number, msg: ToContent) => browser.tabs.sendMessage(tabId, msg, { frameId });

async function context(state: RunState): Promise<ResolveCtx & { custom: CustomField[] }> {
  const profile = await loadProfile();
  const saved = await loadSavedAnswers();
  const entry = profile.resumes.find((r) => r.id === state.resumeId);
  if (!entry) throw new Error('Pick a resume first');
  return {
    profile,
    resume: entry.resume,
    saved,
    custom: profile.custom_fields,
    resumeFile: entry.file_name || undefined,
    ats: state.page?.ats,
    company: state.page?.job.company,
    role: state.page?.job.role,
    runRules: state.runRules,
  };
}

function toRow(f: Field, d: Decision, m: ReturnType<typeof match>): Row {
  const base = { key: rowKey(f), frameId: f.frameId, fieldId: f.id, type: f.type, label: f.label, section: f.section, field: m?.field, confidence: m?.confidence };
  switch (d.kind) {
    case 'fill': return { ...base, status: d.review ? 'review' : 'filled', reason: d.evidence, value: [d.value].flat().join(', ') };
    case 'ask': return { ...base, status: 'ask', reason: d.reason, suggested: d.suggested };
    case 'skip': return { ...base, status: 'skipped', reason: d.reason, flag: d.flag };
    case 'needs_user': return { ...base, status: 'needs_user', reason: d.reason };
  }
}

const markOf = (r: Row): 'filled' | 'review' | 'needs_user' | null =>
  r.status === 'filled' ? 'filled' : r.status === 'review' || r.status === 'ask' ? 'review' : r.status === 'needs_user' || r.status === 'failed' ? 'needs_user' : null;

async function stopped(tabId: number) {
  return (await loadRun(tabId))?.status === 'stopped';
}

async function fillFrame(tabId: number, frameId: number, items: { id: string; type: Field['type']; value: string | string[]; file?: StoredFile }[]) {
  if (!items.length) return [];
  return FillReply.parse(await send(tabId, frameId, { type: 'page/fill', items }));
}

async function fileFor(state: RunState) {
  const k = `resumeFile:${state.resumeId}`;
  const raw = (await browser.storage.local.get(k))[k];
  return raw ? StoredFile.parse(raw) : undefined;
}

async function pushMarks(state: RunState) {
  for (const frameId of new Set(state.rows.map((r) => r.frameId))) {
    const marks = state.rows.filter((r) => r.frameId === frameId && markOf(r)).map((r) => ({ id: r.fieldId, kind: markOf(r)! }));
    await send(state.tabId, frameId, { type: 'page/marks', marks }).catch(() => {});
  }
}

function applyOutcomes(rows: Row[], frameId: number, outcomes: ReturnType<typeof FillReply.parse>) {
  for (const o of outcomes) {
    const row = rows.find((r) => r.frameId === frameId && r.fieldId === o.id);
    if (!row) continue;
    if (o.status !== 'filled') Object.assign(row, { status: o.status, reason: o.reason ?? o.status, value: undefined });
  }
}

export async function startRun(tabId: number, resumeId: string) {
  const state: RunState = { tabId, status: 'running', resumeId, rows: [], runRules: {} };
  await saveRun(state);
  try {
    const frameIds = await frames(tabId);
    if (!frameIds.length) throw new Error('No application form found in this tab. Reload the page and try again.');
    state.page = PageInfo.parse(await send(tabId, frameIds[0]!, { type: 'page/info' }));
    const ctx = await context(state);
    const file = await fileFor(state);
    const handled = new Set<string>();
    const links = new Set<string>();

    for (let pass = 0; pass < MAX_PASSES; pass++) {
      if (await stopped(tabId)) return;
      const fields: Field[] = [];
      for (const frameId of frameIds) {
        const reply = await send(tabId, frameId, { type: 'page/scan' }).catch(() => null);
        if (!reply) continue;
        fields.push(...ScanReply.parse(reply).fields.map((f) => ({ ...f, frameId })));
      }
      const fresh = fields.filter((f) => !handled.has(rowKey(f)));
      if (!fresh.length) break;
      const matches = fresh.map((f) => match(f, { adapter: f.hint, custom: ctx.custom, saved: ctx.saved }));
      const decisions = resolveForm(fresh.map((f, i) => ({ field: f, match: matches[i]! })), ctx, links);
      fresh.forEach((f, i) => {
        handled.add(rowKey(f));
        let d = decisions[i]!;
        // Only the resume field takes a file; nothing else can be typed into an upload.
        if (f.type === 'file' && d.kind === 'fill' && matches[i]?.field !== 'resume_file') d = { kind: 'needs_user', reason: 'File upload' };
        state.rows.push(toRow(f, d, matches[i]!));
      });
      await saveRun(state);

      for (const frameId of frameIds) {
        if (await stopped(tabId)) return;
        const items = state.rows
          .filter((r) => r.frameId === frameId && (r.status === 'filled' || r.status === 'review') && fresh.some((f) => f.id === r.fieldId))
          .map((r) => {
            const d = decisions[fresh.findIndex((f) => f.id === r.fieldId)] as Extract<Decision, { kind: 'fill' }>;
            return { id: r.fieldId, type: r.type, value: d.value, ...(r.type === 'file' ? { file } : {}) };
          });
        applyOutcomes(state.rows, frameId, await fillFrame(tabId, frameId, items));
      }
      await saveRun(state);
      await pushMarks(state);
    }
    if (!(await stopped(tabId))) await saveRun({ ...state, status: 'done' });
  } catch (e) {
    await saveRun({ ...state, status: 'error', error: (e as Error).message });
  }
}

export async function stopRun(tabId: number) {
  const s = await loadRun(tabId);
  if (s) await saveRun({ ...s, status: 'stopped' });
  for (const frameId of await frames(tabId)) await send(tabId, frameId, { type: 'page/stop' }).catch(() => {});
}

// I approved a value in the side panel ("ask" or "needs you"): fill just that field.
export async function fillOne(tabId: number, key: string, value: string) {
  const s = await loadRun(tabId);
  const row = s?.rows.find((r) => r.key === key);
  if (!s || !row) return;
  // Hard rule 5: signatures, attestations, passwords and IDs are typed by me on the page, never relayed.
  if (row.field && sensitivityOf(row.field) === 'left_to_you') return;
  const file = row.type === 'file' ? await fileFor(s) : undefined;
  const [o] = await fillFrame(tabId, row.frameId, [{ id: row.fieldId, type: row.type, value, ...(file ? { file } : {}) }]);
  Object.assign(row, o?.status === 'filled' ? { status: 'filled', reason: 'Filled by you', value } : { status: o?.status ?? 'failed', reason: o?.reason ?? 'Not filled' });
  await saveRun(s);
  await pushMarks(s);
}

// Quick menu: "always fill this", "never fill this", "only this time".
export async function quickRule(tabId: number, key: string, action: 'always' | 'never' | 'once') {
  const s = await loadRun(tabId);
  const row = s?.rows.find((r) => r.key === key);
  if (!s || !row?.field || !FIELD_BY_ID.has(row.field) && !row.field.includes(':')) return;
  const rk = ruleKey(row.field);
  if (action === 'once') s.runRules[rk] = { policy: 'always' };
  else {
    const profile = await loadProfile();
    profile.rules.fields[rk] = { ...profile.rules.fields[rk], policy: action };
    await saveProfile(profile);
  }
  await saveRun(s);
  if (action === 'never') return;
  // Re-resolve this one field under the new rule and fill it if it now resolves to a value.
  const ctx = await context(s);
  const reply = ScanReply.parse(await send(tabId, row.frameId, { type: 'page/scan' }));
  const f = reply.fields.map((x) => ({ ...x, frameId: row.frameId })).find((x) => rowKey(x) === key);
  if (!f) return;
  const m = match(f, { adapter: f.hint, custom: ctx.custom, saved: ctx.saved });
  const d = resolve(f, m, ctx);
  Object.assign(row, toRow(f, d, m));
  await saveRun(s);
  if (d.kind === 'fill') await fillOne(tabId, key, [d.value].flat().join(', '));
  else await pushMarks(s);
}
