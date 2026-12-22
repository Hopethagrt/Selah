import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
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

createRoot(document.getElementById('root')!).render(<App />);
