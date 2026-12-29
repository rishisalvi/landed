import { useEffect, useState } from 'react';
import { ask } from '@/engine/messages';
import { MODELS, PRICES } from '@/ai/pricing';
import { AiSettings, loadAi, loadKey, loadUsage, maskKey, saveAi, saveKey, type Usage } from '@/ai/settings';
import { Icon } from './icons';

// Key storage, test key, models, monthly cap and spend. The key stays in storage.local, which content
// scripts cannot read; only the service worker sends it, and only after a click (hard rules 3 and 8).
export function ClaudeTab() {
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [key, setKey] = useState('');
  const [draftKey, setDraftKey] = useState('');
  const [usage, setUsage] = useState<Usage | null>(null);
  const [status, setStatus] = useState('');
  const [tested, setTested] = useState<boolean | null>(null);

  useEffect(() => {
    void Promise.all([loadAi(), loadKey(), loadUsage()]).then(([s, k, u]) => (setSettings(s), setKey(k), setUsage(u)));
  }, []);
  if (!settings || !usage) return <p role="status">Loading…</p>;

  const update = async (s: AiSettings) => {
    setSettings(s);
    await saveAi(s);
    setStatus('Saved');
  };
  const test = () => {
    setStatus('Testing the key…');
    void ask({ type: 'ai/test' }).then((r) => (setTested(r.ok), setStatus(r.ok ? 'The key works.' : `Key test failed: ${r.error}`)));
  };
  // Any Anthropic key (sk-ant-api…, sk-ant-usr…) is accepted; Test key is what says whether it works.
  const wrongKind = !!draftKey.trim() && !/^sk-ant-/.test(draftKey.trim());
  const price = (m: string) => (PRICES[m] ? ` ($${PRICES[m].input} in / $${PRICES[m].output} out per million tokens)` : '');

  return (
    <>
      <fieldset>
        <legend>API key</legend>
        {key ? (
          <p>
            Key saved: <code>{maskKey(key)}</code>{' '}
            {tested === true && <span className="ok"><Icon name="checkCircle" /> works</span>}
            {tested === false && <span className="error"><Icon name="xCircle" /> not working</span>}
          </p>
        ) : (
          <ol className="setup-steps">
            <li>
              Open the Claude Console at <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">platform.claude.com → API keys</a> and
              sign in (this is separate from a claude.ai chat subscription, and needs API credits under Billing).
            </li>
            <li>Click <b>Create key</b>, name it “AutoApply”, and copy it. It starts with <code>sk-ant-</code> (for example <code>sk-ant-api…</code> or <code>sk-ant-usr…</code>).</li>
            <li>Paste it below and click <b>Save and test</b>.</li>
          </ol>
        )}
        <label className="wide">
          {key ? 'Replace key' : 'API key'}{' '}
          <input type="password" autoComplete="off" placeholder="sk-ant-…" value={draftKey} onChange={(e) => setDraftKey(e.target.value)} />
        </label>
        {wrongKind && (
          <p className="error" role="alert">
            This doesn’t look like an Anthropic key: those start with <code>sk-ant-</code>.
          </p>
        )}
        <div className="row">
          <button type="button" className="primary" disabled={!draftKey.trim() || wrongKind} onClick={() => void saveKey(draftKey).then(() => (setKey(draftKey.trim()), setDraftKey(''), test()))}>
            Save and test
          </button>
          <button type="button" disabled={!key} onClick={test}>Test key</button>
          <button type="button" disabled={!key} onClick={() => void saveKey('').then(() => (setKey(''), setTested(null), setStatus('Key removed')))}>Remove key</button>
        </div>
        <p className="note">
          The key is stored only in this browser and sent only to api.anthropic.com, by the extension’s background worker, when you click a Claude button.
          Never paste it into a chat or a web page. Everything except Claude features works without it.
        </p>
        <details>
          <summary>How to use Claude once the key works</summary>
          <ul>
            <li><b>Drafting:</b> during a run, open questions (“Why this company?”, “Tell us about a project”) show <b>Draft with Claude</b> under “Needs you”, with the estimated cost. Add an optional one-line angle, click it, edit the draft, then <b>Insert</b>. Drafts use only facts from your resume and profile; anything unsupported is flagged.</li>
            <li><b>Draft all:</b> fills drafts for every open question on the step at once; nothing is inserted until you click Insert on each.</li>
            <li><b>Parse with Claude:</b> Resumes tab → shows exactly what will be sent, then turns a PDF into profile fields for you to review.</li>
            <li><b>Never:</b> Claude doesn’t answer work authorization, sponsorship, demographic, salary or legal questions, and nothing is sent unless you click.</li>
          </ul>
        </details>
      </fieldset>

      <fieldset>
        <legend>Models</legend>
        <div className="grid two">
          <label className="field">
            <span className="label">Drafting and resume parsing</span>
            <select value={settings.draftModel} onChange={(e) => void update({ ...settings, draftModel: e.target.value })}>
              {MODELS.draft.map((m) => <option key={m} value={m}>{m}{price(m)}</option>)}
            </select>
          </label>
          <label className="field">
            <span className="label">Label classification</span>
            <select value={settings.classifyModel} onChange={(e) => void update({ ...settings, classifyModel: e.target.value })}>
              {MODELS.classify.map((m) => <option key={m} value={m}>{m}{price(m)}</option>)}
            </select>
          </label>
        </div>
        <label className="toggle">
          <input type="checkbox" checked={settings.classifyLabels} onChange={(e) => void update({ ...settings, classifyLabels: e.target.checked })} />
          <span>
            <b>Use Claude to classify labels nothing else matched, during a run</b>
            <small className="block">Off by default. Sends labels and options only, never your values; suggestions are always highlighted for review.</small>
          </span>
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
