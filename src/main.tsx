import './styles/tokens.css';
import './styles/a11y.css';
import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/sometype-mono';
import './styles/app.css';
import './station'; // Before React and three: it sends the first requests.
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
