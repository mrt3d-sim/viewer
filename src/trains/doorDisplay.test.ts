import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import id from '../i18n/id.json';
import { makeT } from '../i18n/message';
import { displayText, doorSide } from './doorDisplay';

describe('door indicator text (decision 135)', () => {
  const tId = makeT(id);
  const tEn = makeT(en);

  it('track 1 (west of the island) opens right, track 2 left, facing north into the terminus', () => {
    expect(doorSide(1)).toBe('right');
    expect(doorSide(2)).toBe('left');
  });

  it('arriving and at the platform: Bundaran HI and the door side; departing: Dukuh Atas toward Lebak Bulus', () => {
    expect(displayText('arriving', 1, tId)).toEqual({ caption: 'Segera tiba di', name: 'Bundaran HI Bank Jakarta', note: 'Pintu kanan dibuka' });
    expect(displayText('boarding', 2, tEn)).toEqual({ caption: 'This station', name: 'Bundaran HI Bank Jakarta', note: 'Doors open on the left' });
    expect(displayText('departing', 2, tEn)).toEqual({ caption: 'Next station', name: 'Dukuh Atas', note: 'To Lebak Bulus' });
    expect(displayText('doors_closed', 1, tId)).toEqual({ caption: 'Stasiun berikutnya', name: 'Dukuh Atas', note: 'Tujuan Lebak Bulus' });
  });
});
