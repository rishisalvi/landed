import { PageInfo } from '@/engine/messages';
import { loadRun, patchRun } from '@/engine/state';
import { loadProfile } from '@/profile/store';
import { findDuplicate, loadApplications, saveApplications, type Application } from './log';

// Worker-only. Adds the run's application to the log once; marking again updates the same entry.
export async function recordApplication(tabId: number, confirmed: boolean): Promise<Application | null> {
  const run = await loadRun(tabId);
  if (!run) return null;
  const apps = await loadApplications();
  const profile = await loadProfile().catch(() => null);
  const job = run.page?.job ?? {};
  const answers = run.rows
    .filter((r) => (r.status === 'filled' || r.status === 'review') && r.value && r.field !== 'password')
    .map((r) => ({ label: r.label, value: r.value! }));
  const prev = run.appliedId ? apps.find((a) => a.id === run.appliedId) : undefined;
  const entry: Application = {
    id: prev?.id ?? crypto.randomUUID(),
    company: job.company ?? '',
    role: job.role ?? '',
    url: run.startUrl ?? run.page?.url ?? '',
    date: prev?.date ?? new Date().toISOString().slice(0, 10),
    ats: run.page?.ats ?? '',
    resumeId: run.resumeId,
    resumeLabel: profile?.resumes.find((r) => r.id === run.resumeId)?.label ?? '',
    answers,
    status: prev?.status ?? 'applied',
    notes: prev?.notes ?? '',
    confirmed: confirmed || !!prev?.confirmed,
  };
  await saveApplications(prev ? apps.map((a) => (a.id === prev.id ? entry : a)) : [entry, ...apps]);
  await patchRun(tabId, (s) => ((s.appliedId = entry.id), s.status === 'review' && (s.status = 'done')));
  return entry;
}

// A page finished loading in a tab: record a confirmation after my submit, and warn on jobs I applied to.
export async function onPageLoad(tabId: number) {
  let info: PageInfo;
  try {
    info = PageInfo.parse(await browser.tabs.sendMessage(tabId, { type: 'page/info' }, { frameId: 0 }));
  } catch {
    return;
  }
  const run = await loadRun(tabId);
  if (info.confirmed && run && !run.appliedId && (run.status === 'review' || run.status === 'done')) await recordApplication(tabId, true);
  const dup = !run?.appliedId && findDuplicate(await loadApplications(), { url: info.url, company: info.job.company, role: info.job.role });
  await browser.action.setBadgeText({ tabId, text: dup ? '!' : '' });
  await browser.action.setTitle({ tabId, title: dup ? `AutoApply: you applied to this job on ${dup.date}` : 'AutoApply' });
}
