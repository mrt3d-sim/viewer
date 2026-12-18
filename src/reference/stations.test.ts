import { describe, expect, it } from 'vitest';
import data from '../data/stations.json';
import { LINE, LIVE_STATION, parseLine } from './stations';

describe('stations.json', () => {
  it('lists the 13 North–South stations south to north, only Bundaran HI live', () => {
    expect(LINE.stations).toHaveLength(13);
    expect(LINE.stations[0]).toEqual({ id: 'lebak-bulus', name: 'Lebak Bulus', status: 'not_simulated' });
    expect(LINE.stations.at(-1)).toEqual({ id: 'bundaran-hi', name: 'Bundaran HI Bank Jakarta', status: 'live' });
    expect(LINE.stations.filter((s) => s.status === 'live').map((s) => s.id)).toEqual(['bundaran-hi']);
    expect(LIVE_STATION.id).toBe('bundaran-hi');
    expect(LINE.name).toEqual({ id: 'Lin Utara–Selatan', en: 'North–South line' });
  });

  it('rejects a broken file', () => {
    const station = (s: object) => ({ ...data, stations: [{ id: 'bundaran-hi', name: 'Bundaran HI', status: 'live' }, s] });
    expect(() => parseLine(station({ id: 'x', name: 'X', status: 'open' }))).toThrow(/station 1/);
    expect(() => parseLine(station({ id: 'x', status: 'not_simulated' }))).toThrow(/station 1/);
    expect(() => parseLine(station({ id: 'bundaran-hi', name: 'Again', status: 'not_simulated' }))).toThrow(/duplicate/);
    expect(() => parseLine({ ...data, stations: [] })).toThrow(/no stations/);
    expect(() => parseLine({ ...data, stations: [{ id: 'a', name: 'A', status: 'not_simulated' }] })).toThrow(/no live/);
    expect(() => parseLine({ ...data, line: { name: { id: 'Lin' } } })).toThrow(/line.name/);
  });
});
