import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { StreamMessage } from '../contracts/types';
import { parseStreamMessage } from '../source/streamMessage';

/** Test helper: the synced mock fixture as parsed messages. */
export function readFixture(): StreamMessage[] {
  const text = readFileSync(resolve(process.cwd(), 'public/mock/bhi-weekday-am-peak.ndjson'), 'utf8');
  return text
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => {
      const m = parseStreamMessage(l);
      if (!m) throw new Error('bad fixture line');
      return m;
    });
}
