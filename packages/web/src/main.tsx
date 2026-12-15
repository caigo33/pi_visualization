import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
import './workbench.css';

try {
  const root = document.documentElement;
  const theme = localStorage.getItem('pi_webui_ui_theme') || 'light';
  const density = localStorage.getItem('pi_webui_ui_density') || 'comfortable';
  const fontSize = localStorage.getItem('pi_webui_ui_font') || 'default';
  const resolved = theme === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : theme;
  root.dataset.theme = resolved;
  root.dataset.density = density;
  root.dataset.fontSize = fontSize;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', resolved === 'dark' ? '#13161c' : '#ffffff');
} catch {}

createRoot(document.getElementById('root')!).render(<App />);
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js').catch(() => {});
