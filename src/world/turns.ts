/** Who goes along a line comes in and goes out at its ends alone: whether somebody is there is asked when a new turn begins, or `atOnce`. */
export class Turns {
  private readonly turn: Float64Array;
  private readonly on: Uint8Array;

  constructor(many: number) {
    this.turn = new Float64Array(many).fill(NaN);
    this.on = new Uint8Array(many);
  }

  there(i: number, turn: number, wanted: boolean, atOnce: boolean): boolean {
    if (atOnce || turn !== this.turn[i]) {
      this.turn[i] = turn;
      this.on[i] = wanted ? 1 : 0;
    }
    return this.on[i] === 1;
  }
}
