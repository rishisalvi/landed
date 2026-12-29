import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ask, describeReply as describe } from '@/engine/messages';

function App() {
  const [status, setStatus] = useState('…');
  useEffect(() => void ask({ type: 'hello', from: 'options' }).then((r) => setStatus(describe(r))), []);
  return (
    <main>
      <h1>AutoApply options</h1>
      <p aria-live="polite">{status}</p>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
