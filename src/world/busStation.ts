import { medianStop, type Furnishing } from './furniture';

/** The bus station in the middle of the road; `ground`: the height of the median. */
export function busStation(ground: number): Furnishing {
  return medianStop(-258, -200, ground);
}
