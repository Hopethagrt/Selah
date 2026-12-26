import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import { initDesktopApiBase } from './utils/apiBase';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    registerSW({
      immediate: true,
      onOfflineReady() {
        try {
          window.dispatchEvent(new CustomEvent('selahcue:offline-ready'));
        } catch {
          // Ignore
        }
      },
    });
  } else {
    // Remove any previously registered dev service worker that can stall live previews
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => {
        for (const reg of regs) {
          const url = reg.active?.scriptURL || reg.installing?.scriptURL || reg.waiting?.scriptURL || '';
          if (url.includes('dev-sw') || url.includes('/sw.js')) {
            void reg.unregister();
          }
        }
      })
      .catch(() => {
        // Ignore SW cleanup errors in restricted contexts
      });
  }
}

async function bootstrap() {
  // Desktop builds load the UI from the bundled app origin; route /api and /ws
  // calls to the local Rust server before any component starts fetching.
  // Never let a stuck desktop-info call block the first render.
  await Promise.race([
    initDesktopApiBase().catch(() => {}),
    new Promise<void>((resolve) => setTimeout(resolve, 2500)),
  ]);
  createRoot(document.getElementById('root')!).render(<App />);
}

void bootstrap();
