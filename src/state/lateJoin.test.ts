import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseStreamMessage } from '../source/streamMessage';
import { createStationStore } from './store';

const FIXTURE = resolve(process.cwd(), 'public/mock/bhi-weekday-am-peak.ndjson');
const JOIN_AFTER = 1500;

describe('late join (NFR-04)', () => {
  it('a client joining at a later snapshot converges with an always-on client', () => {
    const lines = readFileSync(FIXTURE, 'utf8').split('\n').filter((l) => l.trim() !== '');
    const messages = lines.map((l) => {
      const m = parseStreamMessage(l);
      if (!m) throw new Error('bad fixture line');
      return m;
    });
    const joinIndex = messages.findIndex((m, i) => i >= JOIN_AFTER && m.type === 'snapshot');
    expect(joinIndex).toBeGreaterThan(0);

    const a = createStationStore();
    const b = createStationStore();
    for (let i = 0; i < joinIndex; i++) a.receive(messages[i]!);
    let compared = 0;
    for (let i = joinIndex; i < messages.length; i++) {
      const msg = messages[i]!;
      a.receive(msg);
      b.receive(msg);
      if (msg.type === 'delta') {
        expect(b.getState().station?.snapshot).toEqual(a.getState().station?.snapshot);
        compared += 1;
      }
    }
    expect(compared).toBeGreaterThan(100);
  });
});
