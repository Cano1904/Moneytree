import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { DialogProvider, ToastProvider } from './components/ui.jsx';
import './styles.css';
import './portal/portal.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <DialogProvider><App /></DialogProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);

// Service Worker nur in sicherem Kontext (HTTPS oder localhost) – die App funktioniert auch ohne
if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
