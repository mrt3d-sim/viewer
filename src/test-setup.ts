import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// index.html loads it before the app, which writes choices with its window.sharePref.
new Function(readFileSync(resolve(__dirname, '../public/head.js'), 'utf8'))();
