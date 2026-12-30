import { BufferGeometry, Group, Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import id from '../i18n/id.json';
import { makeT } from '../i18n/message';
import { createDisplays, displayText, doorSide } from './doorDisplay';
import { leadingEnd } from './lamps';

describe('what the screens of a train say (decision 135)', () => {
  const tId = makeT(id);
  const tEn = makeT(en);

  it('track 1 (west of the island) opens right, track 2 left, facing north into the terminus', () => {
    expect(doorSide(1)).toBe('right');
    expect(doorSide(2)).toBe('left');
  });

  it('arriving and at the platform: Bundaran HI and the door side; departing: Dukuh Atas toward Lebak Bulus', () => {
    expect(displayText('arriving', 1, tId)).toEqual({ caption: 'Segera tiba di', name: 'Bundaran HI', note: 'Pintu kanan dibuka', to: 'Bundaran HI' });
    expect(displayText('boarding', 2, tEn)).toEqual({ caption: 'This station', name: 'Bundaran HI', note: 'Doors open on the left', to: 'Lebak Bulus' });
    expect(displayText('departing', 2, tEn)).toEqual({ caption: 'Next station', name: 'Dukuh Atas', note: 'To Lebak Bulus', to: 'Lebak Bulus' });
    expect(displayText('doors_closed', 1, tId)).toEqual({ caption: 'Stasiun berikutnya', name: 'Dukuh Atas', note: 'Tujuan Lebak Bulus', to: 'Lebak Bulus' });
  });

  it('the ends name the way back from when people get on, as the lamps do', () => {
    const states = ['approaching', 'arriving', 'doors_open', 'boarding', 'doors_closed', 'departing', 'departed'] as const;
    for (const state of states) for (const track of [1, 2] as const) {
      expect(displayText(state, track, tId).to === 'Bundaran HI', state).toBe(leadingEnd(state, track) === (track === 1 ? 1 : -1));
    }
  });

  it('throw no shadow: that of the wall they lie on is there', () => {
    const [nose, side, door, wall] = ['destination', 'destination', 'door-indicator', undefined].map((display) => Object.assign(new Mesh(new BufferGeometry()), { castShadow: true, userData: { display } }));
    createDisplays([new Group().add(nose!, side!, door!), new Group().add(wall!)]);
    expect([nose, side, door, wall].map((mesh) => mesh!.castShadow)).toEqual([false, false, false, true]);
  });
});
