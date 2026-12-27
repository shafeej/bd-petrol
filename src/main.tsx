import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import App from './App.tsx';
import './index.css';

// Register offline service worker for PWA builds only; skip inside native Capacitor
if (!Capacitor.isNativePlatform() && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Non-fatal in environments where SW is unsupported or blocked
    });
  });
}

createRoot(document.getElementById('root')!).render(<App />);
