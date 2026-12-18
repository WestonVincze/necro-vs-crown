import type { VariantMode } from "./types";

/** Chooses which of a sound's files plays next, to keep repeated sounds from feeling mechanical. */
export class VariantPicker {
  private bag: number[] = [];
  private last = -1;
  private nextInOrder = 0;

  constructor(
    private readonly count: number,
    private readonly mode: VariantMode = "shuffle",
    private readonly random: () => number = Math.random,
  ) {}

  next(): number {
    if (this.count <= 1) return 0;

    switch (this.mode) {
      case "random":
        this.last = Math.floor(this.random() * this.count);
        return this.last;

      case "cycle":
        this.last = this.nextInOrder;
        this.nextInOrder = (this.nextInOrder + 1) % this.count;
        return this.last;

      case "shuffle":
      default:
        if (this.bag.length === 0) this.refill();
        this.last = this.bag.pop() as number;
        return this.last;
    }
  }

  private refill() {
    const bag = Array.from({ length: this.count }, (_, i) => i);
    // Fisher-Yates
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    // no back-to-back repeat across rounds (the bag is drawn from the end)
    if (bag[bag.length - 1] === this.last) {
      [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
    }
    this.bag = bag;
  }
}
