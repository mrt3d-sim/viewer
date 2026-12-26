import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// jsdom has no layout, so no scrollIntoView.
Element.prototype.scrollIntoView = () => {};
// Nor media queries: a wide window, and a device that asks for nothing.
window.matchMedia = (query) => Object.assign(new EventTarget(), { matches: query.includes('min-width') }) as MediaQueryList;

// index.html loads it before the app, which writes choices with its window.sharePref.
new Function(readFileSync(resolve(__dirname, '../public/head.js'), 'utf8'))();
