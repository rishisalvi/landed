import { useEffect, useState } from 'react';
import { ask } from '@/engine/messages';
import { MODELS, PRICES } from '@/ai/pricing';
import { AiSettings, loadAi, loadKey, loadUsage, maskKey, saveAi, saveKey, type Usage } from '@/ai/settings';

// Key storage, test key, models, monthly cap and spend. The key stays in storage.local, which content
// scripts cannot read; only the service worker sends it, and only after a click (hard rules 3 and 8).
export function ClaudeTab() {
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [key, setKey] = useState('');
  const [draftKey, setDraftKey] = useState('');
  const [usage, setUsage] = useState<Usage | null>(null);
  const [status, setStatus] = useState('');

  useEffect(() => {
    void Promise.all([loadAi(), loadKey(), loadUsage()]).then(([s, k, u]) => (setSettings(s), setKey(k), setUsage(u)));
  }, []);
  if (!settings || !usage) return <p role="status">Loading…</p>;

  const update = async (s: AiSettings) => {
    setSettings(s);
    await saveAi(s);
    setStatus('Saved');
  };
  const price = (m: string) => (PRICES[m] ? ` ($${PRICES[m].input} in / $${PRICES[m].output} out per million tokens)` : '');

  return (
    <>
      <fieldset>
        <legend>API key</legend>
        <p className="note">
          Create a key in the Claude Console (platform.claude.com, API keys). It is stored only in this browser profile and sent only to
          api.anthropic.com, by the extension&apos;s service worker, when you click a Claude button. With no key, everything except Claude features works.
        </p>
        <p>Current key: {key ? <code>{maskKey(key)}</code> : 'none'}</p>
        <label className="wide">
          New key <input type="password" autoComplete="off" value={draftKey} onChange={(e) => setDraftKey(e.target.value)} />
        </label>
        <div className="row">
          <button type="button" disabled={!draftKey.trim()} onClick={() => void saveKey(draftKey).then(() => (setKey(draftKey.trim()), setDraftKey(''), setStatus('Key saved')))}>
            Save key
          </button>
          <button type="button" disabled={!key} onClick={() => void ask({ type: 'ai/test' }).then((r) => setStatus(r.ok ? 'The key works.' : `Key test failed: ${r.error}`))}>
            Test key
          </button>
          <button type="button" disabled={!key} onClick={() => void saveKey('').then(() => (setKey(''), setStatus('Key removed')))}>Remove key</button>
        </div>
      </fieldset>

      <fieldset>
        <legend>Models</legend>
        <label>
          Drafting and resume parsing{' '}
          <select value={settings.draftModel} onChange={(e) => void update({ ...settings, draftModel: e.target.value })}>
            {MODELS.draft.map((m) => <option key={m} value={m}>{m}{price(m)}</option>)}
          </select>
        </label>
        <label>
          Label classification{' '}
          <select value={settings.classifyModel} onChange={(e) => void update({ ...settings, classifyModel: e.target.value })}>
            {MODELS.classify.map((m) => <option key={m} value={m}>{m}{price(m)}</option>)}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={settings.classifyLabels} onChange={(e) => void update({ ...settings, classifyLabels: e.target.checked })} /> Use Claude to
          classify labels nothing else matched, during a run. Off by default. Sends labels and options only, never your values; suggestions are always highlighted for review.
        </label>
      </fieldset>

      <fieldset>
        <legend>Spending</legend>
        <p>
          This month ({usage.month}): <strong>${usage.usd.toFixed(4)}</strong> over {usage.calls} request{usage.calls === 1 ? '' : 's'}. Estimated from token
          counts the API reports; your Console bill is the real figure.
        </p>
        <label>
          Monthly cap in US$ (empty for none){' '}
          <input
            type="number"
            min="0"
            step="0.5"
            value={settings.monthlyCapUsd ?? ''}
            onChange={(e) => {
              const v = e.target.value === '' ? null : Number(e.target.value);
              void update({ ...settings, monthlyCapUsd: v && v > 0 ? v : null });
            }}
          />
        </label>
        <p className="note">At the cap, Claude buttons stop sending requests until next month.</p>
      </fieldset>
      <p aria-live="polite">{status}</p>
    </>
  );
}
