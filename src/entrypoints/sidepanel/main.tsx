import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ask, describeReply as describe } from '@/engine/messages';

async function hello(): Promise<string[]> {
  const worker = describe(await ask({ type: 'hello', from: 'sidepanel' }));
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const page = tab?.id === undefined ? 'No active tab' : describe(await ask({ type: 'hello/tab', tabId: tab.id }));
  return [worker, page];
}

function App() {
  const [lines, setLines] = useState<string[]>([]);
  useEffect(() => void hello().then(setLines), []);

  return (
    <main>
      <h1>AutoApply</h1>
      <ul aria-live="polite">
        {lines.map((l) => <li key={l}>{l}</li>)}
      </ul>
      <button type="button" onClick={() => void hello().then(setLines)}>Say hello</button>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
