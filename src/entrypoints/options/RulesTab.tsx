import { useState } from 'react';
import { Policy, type Profile, type Rule, type Rules } from '@/profile/schema';
import { FIELDS, NEVER_ANSWER, type Sensitivity } from '@/rules/fields';
import { Icon } from './icons';
import { openShortcuts, ShortcutKeys, useShortcut } from './ui';

type Props = { profile: Profile; onSave: (p: Profile) => Promise<void> };

const ATS = ['greenhouse', 'lever', 'ashby', 'workday'];

interface Row {
  key: string;
  label: string;
  sensitivity: Sensitivity;
  locked?: string;
  note?: string;
}

const SENS_LABEL: Record<Sensitivity, string> = {
  none: '',
  demographic: 'Demographic',
  eligibility: 'Eligibility',
  legal: 'Legal',
  compensation: 'Compensation',
  left_to_you: 'Left to you',
};

// Plain words for each policy; the stored values stay the same.
const POLICY_LABEL: Record<Policy, string> = { always: 'Always fill', required_only: 'Only if required', ask: 'Ask me first', never: 'Never fill' };

function rowsFor(p: Profile): Row[] {
  const rows: Row[] = FIELDS.map((d) => ({
    key: d.id,
    label: d.label,
    sensitivity: d.sensitivity,
    locked: d.sensitivity === 'left_to_you' ? 'Always left to you' : NEVER_ANSWER.has(d.id) ? 'Never answered automatically' : undefined,
    note: d.sensitivity === 'demographic' ? 'Only a rule naming this field can fill a real value.' : undefined,
  }));
  rows.push({ key: 'demographics', label: 'All demographic questions', sensitivity: 'demographic', note: 'Can only decline or skip, never fill a real value.' });
  rows.push({ key: 'saved_answers', label: 'Saved answers (exact match)', sensitivity: 'none' });
  for (const c of p.custom_fields) rows.push({ key: c.key, label: `${c.label} (custom)`, sensitivity: 'none' });
  return rows;
}

type Scope = { kind: 'fields' } | { kind: 'ats'; name: string } | { kind: 'company'; name: string };

const getMap = (r: Rules, s: Scope): Record<string, Rule> =>
  s.kind === 'fields' ? r.fields : s.kind === 'ats' ? (r.ats[s.name] ?? {}) : (r.companies[s.name] ?? {});

function setMap(r: Rules, s: Scope, map: Record<string, Rule>): Rules {
  if (s.kind === 'fields') return { ...r, fields: map };
  const bucket = s.kind === 'ats' ? 'ats' : 'companies';
  return { ...r, [bucket]: { ...r[bucket], [s.name]: map } };
}

export function RulesTab({ profile, onSave }: Props) {
  const [rules, setRules] = useState(profile.rules);
  const [scope, setScope] = useState<Scope>({ kind: 'fields' });
  const [query, setQuery] = useState('');
  const [newCompany, setNewCompany] = useState('');
  const [onlySet, setOnlySet] = useState(false);
  const map = getMap(rules, scope);
  const dirty = JSON.stringify(rules) !== JSON.stringify(profile.rules);

  const update = (key: string, rule: Rule | null) => {
    const next = { ...map };
    if (rule) next[key] = rule;
    else delete next[key];
    setRules(setMap(rules, scope, next));
  };

  const shortcut = useShortcut();
  const q = query.trim().toLowerCase();
  const rows = rowsFor(profile).filter((r) => (!onlySet || map[r.key]) && (!q || `${r.key} ${r.label} ${SENS_LABEL[r.sensitivity]}`.toLowerCase().includes(q)));
  const setCount = Object.keys(map).length;
  // What "Default" means on this level: the level below it, down to the global default.
  const fallback = (key: string) => POLICY_LABEL[(scope.kind === 'fields' ? undefined : rules.fields[key]?.policy) ?? rules.default];
  const scopeValue = scope.kind === 'fields' ? 'fields' : `${scope.kind}:${scope.name}`;

  return (
    <>
      <fieldset>
        <legend>Keyboard shortcut</legend>
        <p>
          On/off in the current tab: <ShortcutKeys value={shortcut ?? ''} />
        </p>
        <p className="note">
          Off pauses the run so you can change things by hand; on again carries on (or starts filling, if nothing is running).
          Chrome keeps extension shortcuts on its own page: click Change, find Landed, and type the new key.
        </p>
        <button type="button" onClick={openShortcuts}>Change on Chrome’s shortcuts page</button>
      </fieldset>
      <fieldset>
        <legend>On application pages</legend>
        <label className="toggle">
          <input type="checkbox" checked={rules.show_card} onChange={(e) => setRules({ ...rules, show_card: e.target.checked })} />
          <span>
            <b>Show the Landed card on application pages</b>
            <small className="block">On by default. A small card in the bottom-right corner with Autofill, what it&apos;s doing, and Pause. The × hides it on that page.</small>
          </span>
        </label>
        <label className="toggle">
          <input type="checkbox" checked={rules.auto_next} onChange={(e) => setRules({ ...rules, auto_next: e.target.checked })} />
          <span>
            <b>Go to the next step by itself</b>
            <small className="block">On: once a step is complete, Landed clicks Next. It still stops first when something on the step needs you or is worth checking. Off: it stops on every step so you can review, and you click Next yourself; filling carries on at the next step.</small>
          </span>
        </label>
        <label className="toggle">
          <input type="checkbox" checked={rules.auto_start} onChange={(e) => setRules({ ...rules, auto_start: e.target.checked })} />
          <span>
            <b>Start filling by itself when I open an application</b>
            <small className="block">Off by default. Only on pages with a resume upload and your name or email, or a known job site&apos;s form; never on sign-in pages. It still never submits; the on/off key above turns it off in a tab.</small>
          </span>
        </label>
      </fieldset>
      <fieldset>
        <legend>Fill rules</legend>
        <p className="note">
          Each kind of question follows its rule. “Default” passes the choice down a level: a company’s rule beats a job site’s,
          which beats All sites, which falls back to “For everything else”. A choice made in the side panel beats them all for that application.
        </p>
        <div className="row">
          <label>
            For everything else{' '}
            <select value={rules.default} onChange={(e) => setRules({ ...rules, default: Policy.parse(e.target.value) })}>
              {Policy.options.map((p) => <option key={p} value={p}>{POLICY_LABEL[p]}</option>)}
            </select>
          </label>
          <label>
            Editing rules for{' '}
            <select
              value={scopeValue}
              onChange={(e) => {
                const [kind, ...name] = e.target.value.split(':');
                setScope(kind === 'fields' ? { kind: 'fields' } : { kind: kind as 'ats' | 'company', name: name.join(':') });
              }}
            >
              <option value="fields">All sites (field rules)</option>
              <optgroup label="Job site">
                {ATS.map((a) => <option key={a} value={`ats:${a}`}>{a}</option>)}
              </optgroup>
              <optgroup label="Company">
                {Object.keys(rules.companies).map((c) => <option key={c} value={`company:${c}`}>{c}</option>)}
              </optgroup>
            </select>
          </label>
          <input aria-label="New company name" placeholder="Company name" value={newCompany} onChange={(e) => setNewCompany(e.target.value)} />
          <button
            type="button"
            disabled={!newCompany.trim()}
            onClick={() => {
              const name = newCompany.trim();
              setRules({ ...rules, companies: { ...rules.companies, [name]: rules.companies[name] ?? {} } });
              setScope({ kind: 'company', name });
              setNewCompany('');
            }}
          >
            Add company
          </button>
        </div>
        <div className="row">
          <input type="search" aria-label="Search fields" placeholder="Search fields…" value={query} onChange={(e) => setQuery(e.target.value)} className="search" />
          <label className="toggle-inline">
            <input type="checkbox" checked={onlySet} onChange={(e) => setOnlySet(e.target.checked)} /> Only rules I’ve set ({setCount})
          </label>
        </div>
      </fieldset>

      <table className="rules">
        <thead>
          <tr>
            <th scope="col">Question</th>
            <th scope="col">Fill it?</th>
            <th scope="col" title="Used instead of your profile value">Use this answer</th>
            <th scope="col" title="Replace a value the page already has">Replace existing</th>
            <th scope="col">Only when</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const rule = map[r.key];
            return (
              <tr key={r.key}>
                <th scope="row">
                  <span title={r.key}>{r.label}</span>
                  {r.sensitivity !== 'none' && <span className="badge">{SENS_LABEL[r.sensitivity]}</span>}
                  {r.note && <small className="block">{r.note}</small>}
                </th>
                {r.locked ? (
                  <td colSpan={4}><Icon name="lock" size={14} /> {r.locked}</td>
                ) : (
                  <>
                    <td>
                      <select
                        aria-label={`Policy for ${r.label}`}
                        value={rule?.policy ?? ''}
                        onChange={(e) => update(r.key, e.target.value ? { ...rule, policy: Policy.parse(e.target.value) } : null)}
                      >
                        <option value="">Default ({fallback(r.key)})</option>
                        {Policy.options.map((p) => <option key={p} value={p}>{POLICY_LABEL[p]}</option>)}
                      </select>
                    </td>
                    <td>
                      {r.key !== 'demographics' && (
                        <input
                          aria-label={`Value override for ${r.label}`}
                          disabled={!rule}
                          placeholder={rule ? 'Your profile value' : ''}
                          value={rule?.value ?? ''}
                          onChange={(e) => rule && update(r.key, { ...rule, value: e.target.value || undefined })}
                        />
                      )}
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Overwrite existing value for ${r.label}`}
                        disabled={!rule}
                        checked={!!rule?.overwrite}
                        onChange={(e) => rule && update(r.key, { ...rule, overwrite: e.target.checked || undefined })}
                      />
                    </td>
                    <td>
                      {r.key === 'gpa' ? (
                        <label>
                          GPA at least{' '}
                          <input
                            type="number"
                            step="0.1"
                            className="narrow"
                            disabled={!rule}
                            value={rule?.when?.gpa_at_least ?? ''}
                            onChange={(e) =>
                              rule &&
                              update(r.key, {
                                ...rule,
                                when: e.target.value === '' ? undefined : { ...rule.when, gpa_at_least: Number(e.target.value) },
                              })
                            }
                          />
                        </label>
                      ) : (
                        rule?.when && <small>{JSON.stringify(rule.when)}</small>
                      )}
                    </td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length === 0 && <p className="note">{onlySet && !q ? 'No rules set here yet: everything uses its default.' : `No fields match “${query}”.`}</p>}

      <div className="row sticky">
        <button type="button" className="primary" disabled={!dirty} onClick={() => void onSave({ ...profile, rules })}>Save rules</button>
        <button type="button" disabled={!dirty} onClick={() => setRules(profile.rules)}>Discard changes</button>
        {dirty && <span>Unsaved changes</span>}
      </div>
    </>
  );
}
