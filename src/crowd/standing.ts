import type { Track } from '../scene/layout';
import { CROWD_MAX } from './crowdMath';

/**
 * The places of a platform (`crowdSlots`) in the order in which they are taken. While `many` is a number people come and go on foot (`platforms.ts`), and so many of the first
 * places are taken in this very frame; else `Crowd.tsx` goes by the messages, and people come and go softly where they stand. Whoever changes something puts a new one here.
 */
export interface Standing {
  order: readonly number[];
  many: number | null;
  /** So many of the next places are taken by those who have come with a train (`walking.ts` draws them). */
  others?: number;
}
export const IN_ROW: Standing = { order: Array.from({ length: CROWD_MAX }, (_, place) => place), many: null };
export const standing: Record<Track, Standing> = { 1: IN_ROW, 2: IN_ROW };
