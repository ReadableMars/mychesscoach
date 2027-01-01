import React from 'react';
import ReactDOM from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import './styles/liquid-glass.css';
import './styles/chessground-theme.css';
import App from './App';
import { I18nProvider } from './lib/i18n';

if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
  registerSW({ immediate: true });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </React.StrictMode>,
);
