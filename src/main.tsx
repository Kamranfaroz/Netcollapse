import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root element #root not found');
}

createRoot(container).render(
  <StrictMode>
    <main>
      <h1>NetCollapse</h1>
      <p>Simulation engine phase complete. UI phase pending visual references.</p>
    </main>
  </StrictMode>,
);
