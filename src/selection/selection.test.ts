import { describe, expect, it } from 'vitest';
import type { Train } from '../contracts/types';
import { makeSnapshot } from '../state/testMessages';
import { createSelectionStore, findTarget, selectionReducer, targetKey, type SelectionTarget } from './selection';

const train = (id: string): SelectionTarget => ({ kind: 'train', id });
const tr = (id: string): Train => ({
  id,
  state: 'boarding',
  track: 1,
  load: 0.4,
  delay_s: 0,
  position_m: 0,
  scheduled_departure: '07:05:00',
});

describe('targetKey', () => {
  it('keys each target kind', () => {
    expect(targetKey({ kind: 'train', id: 'TS-01' })).toBe('train:TS-01');
    expect(targetKey({ kind: 'platform', track: 1 })).toBe('platform:1');
    expect(targetKey({ kind: 'facility', id: 'ESC-P2' })).toBe('facility:ESC-P2');
  });
});

describe('findTarget', () => {
  const s = makeSnapshot(1, { trains: [tr('TS-01')], facilities: [{ id: 'ESC-P2', status: 'in_service' }] });

  it('finds a facility or a train of the snapshot by its exact id', () => {
    expect(findTarget('ESC-P2', s)).toEqual({ kind: 'facility', id: 'ESC-P2' });
    expect(findTarget('TS-01', s)).toEqual({ kind: 'train', id: 'TS-01' });
  });

  it('is null for an id the snapshot does not hold', () => {
    for (const id of ['TS-02', 'ESC-P9', 'ESC-P', 'constructor']) expect(findTarget(id, s)).toBeNull();
  });
});

describe('selectionReducer', () => {
  it('opens up to two popovers and replaces the oldest with a third', () => {
    let s = selectionReducer([], { type: 'open', target: train('A') });
    s = selectionReducer(s, { type: 'open', target: train('B') });
    s = selectionReducer(s, { type: 'open', target: { kind: 'facility', id: 'ESC-P2' } });
    expect(s.map(targetKey)).toEqual(['train:B', 'facility:ESC-P2']);
  });

  it('a platform takes no popover slot, and one platform replaces the other', () => {
    let s = selectionReducer([train('A'), train('B')], { type: 'open', target: { kind: 'platform', track: 1 } });
    expect(s.map(targetKey)).toEqual(['train:A', 'train:B', 'platform:1']);
    s = selectionReducer(s, { type: 'open', target: { kind: 'platform', track: 2 } });
    expect(s.map(targetKey)).toEqual(['train:A', 'train:B', 'platform:2']);
    s = selectionReducer(s, { type: 'open', target: train('C') });
    expect(s.map(targetKey)).toEqual(['train:B', 'platform:2', 'train:C']);
  });

  it('re-opening an open target is a no-op', () => {
    const s = selectionReducer([train('A'), train('B')], { type: 'open', target: train('A') });
    expect(s.map(targetKey)).toEqual(['train:A', 'train:B']);
  });

  it('closes by key and closes the newest', () => {
    const s = [train('A'), train('B')];
    expect(selectionReducer(s, { type: 'close', key: 'train:A' }).map(targetKey)).toEqual(['train:B']);
    expect(selectionReducer(s, { type: 'closeLast' }).map(targetKey)).toEqual(['train:A']);
    expect(selectionReducer([], { type: 'closeLast' })).toEqual([]);
  });

  it('prunes trains no longer in the snapshot and keeps other targets', () => {
    const s: SelectionTarget[] = [train('A'), { kind: 'platform', track: 2 }];
    const pruned = selectionReducer(s, { type: 'prune', snapshot: makeSnapshot(1, { trains: [tr('B')] }) });
    expect(pruned.map(targetKey)).toEqual(['platform:2']);
  });

  it('returns the same array when nothing changes', () => {
    const s = [train('A')];
    expect(selectionReducer(s, { type: 'prune', snapshot: makeSnapshot(1, { trains: [tr('A')] }) })).toBe(s);
    expect(selectionReducer(s, { type: 'open', target: train('A') })).toBe(s);
  });
});

describe('selection store', () => {
  it('tracks hover and only clears it for the target that ended', () => {
    const store = createSelectionStore();
    let calls = 0;
    store.subscribe(() => (calls += 1));
    store.hover(train('A'));
    store.hover(train('B'));
    store.hoverEnd(train('A'));
    expect(store.getState().hovered).toEqual(train('B'));
    store.hoverEnd(train('B'));
    expect(store.getState().hovered).toBeNull();
    store.dispatch({ type: 'open', target: train('A') });
    expect(store.getState().open).toEqual([train('A')]);
    expect(calls).toBe(4);
  });
});
