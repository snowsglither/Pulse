import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import './styles.css';
import { StoreProvider } from './state/store';
import { App } from './ui/App';
import { Gate } from './ui/Gate';

createRoot(document.getElementById('root')!).render(<StrictMode><StoreProvider><Gate><App /></Gate></StoreProvider></StrictMode>);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(console.error));
}
