import { Component, StrictMode } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { cloudConfig } from './lib/cloud/config';
import { startSession } from './lib/cloud/session';
import { getState, initStore } from './lib/store';
import { watchForUpdates } from './lib/updates';
import { downloadBackup } from './ui/downloads';
import './styles.css';

// The router restores scroll positions itself (see router.ts).
history.scrollRestoration = 'manual';

/**
 * What is left when the app can't be drawn. An app opened from the Home Screen
 * has no reload button of its own, and whatever broke it, the data is worth
 * getting out first.
 */
function Crashed() {
  return (
    <div className="empty" role="alert">
      <h1>Something went wrong</h1>
      <p>The app ran into a problem it couldn't get past. Reload to try again; if it keeps happening, download a backup first, so there is a copy of what you logged.</p>
      <button className="btn btn-primary btn-inline" onClick={() => window.location.reload()}>Reload</button>
      <button className="btn btn-tinted btn-inline" onClick={() => downloadBackup(getState())}>Download Backup</button>
    </div>
  );
}

/** Without one of these, React answers an error in any screen by removing the whole page. */
class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? <Crashed /> : this.props.children;
  }
}

const root = createRoot(document.getElementById('root')!);

async function start(): Promise<void> {
  // A copy with accounts (see cloud/README.md) opens a person's own database
  // once they are signed in; the Gate stands in front of the app until then.
  // The condition is spelled out so that a build without accounts leaves the
  // whole of it out, Firebase's code included.
  if (import.meta.env.VITE_FIREBASE_PROJECT_ID && cloudConfig) {
    const [{ connect }, { Gate }] = await Promise.all([import('./lib/cloud/firebase'), import('./screens/cloud/Gate')]);
    startSession(connect(cloudConfig));
    root.render(
      <StrictMode>
        <ErrorBoundary>
          <Gate><App /></Gate>
        </ErrorBoundary>
      </StrictMode>,
    );
    return;
  }
  await initStore();
  root.render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>,
  );
}

void start().catch(() => root.render(<Crashed />));

// Keeps a copy of the app in the browser so it opens without a connection.
// Browsers only allow this on https and on localhost.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const registration = new Promise<ServiceWorkerRegistration>((resolve, reject) => {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').then(resolve, reject));
  });
  registration.catch(() => undefined);
  watchForUpdates(registration, { workers: navigator.serviceWorker, page: document, now: Date.now });
}
