import type { Furnishing } from './furniture';
import { Solid } from './solid';

/** What stands over the stairs and lifts that the station model leaves open to the sky. */
export function entranceHouses(): Furnishing {
  return { solid: new Solid(), glass: new Solid(), lamps: [] };
}
