import '@fontsource/newsreader/latin-400.css';
import '@fontsource/newsreader/latin-600.css';
import '@fontsource/newsreader/latin-400-italic.css';
import './styles/index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { bootstrapAccessibility } from './lib/device/accessibility';
import { env } from './lib/device/env';
import { bootstrapPreferences } from './lib/device/preferences';

/**
 * Starts the MSW mock backend in development only. `import.meta.env.DEV` is statically
 * false in production builds, so this branch and the mocks chunk are removed from dist.
 */
async function startMockBackendInDev(): Promise<void> {
  if (!import.meta.env.DEV || !env.useMocks) return;
  try {
    const { startMockWorker } = await import('./mocks/browser');
    await startMockWorker();
  } catch (error) {
    console.error('The mock backend could not start.', error);
  }
}

async function start(): Promise<void> {
  bootstrapAccessibility();
  await Promise.all([bootstrapPreferences(), startMockBackendInDev()]);

  const container = document.getElementById('root');
  if (!container) {
    throw new Error('Root element #root was not found.');
  }

  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void start();
