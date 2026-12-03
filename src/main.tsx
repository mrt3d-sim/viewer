import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource-variable/public-sans';
import './styles/tokens.css';
import './styles/app.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { logError } from './errors/logError';

const root = document.getElementById('root');
if (!root) throw new Error('root element missing');

createRoot(root, {
  onCaughtError: (error) => logError('render', error),
  onUncaughtError: (error) => logError('render', error),
}).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
