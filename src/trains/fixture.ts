import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { StreamMessage } from '../contracts/types';
import { parseStreamMessage } from '../source/streamMessage';

/** Test helper: a recording as parsed messages. */
export function readFixture(name = 'bhi-weekday-am-peak'): StreamMessage[] {
  const text = readFileSync(resolve(process.cwd(), `public/mock/${name}.ndjson`), 'utf8');
  return text
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => {
      const m = parseStreamMessage(l);
      if (!m) throw new Error('bad fixture line');
      return m;
    });
}
