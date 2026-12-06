/**
 * Seeded Pseudo-Random Number Generator (Mulberry32)
 * Ensures reproducible procedural track generation and fair races.
 */
export class PRNG {
  private s: number;
  public readonly seedString: string;

  constructor(seed?: string | number) {
    if (seed === undefined) {
      this.seedString = 'MM-' + Math.floor(100000 + Math.random() * 900000).toString();
    } else {
      this.seedString = seed.toString();
    }
    this.s = this.hashString(this.seedString);
  }

  private hashString(str: string): number {
    let hash = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) {
      hash = Math.imul(hash ^ str.charCodeAt(i), 3432918353);
      hash = (hash << 13) | (hash >>> 19);
    }
    return hash >>> 0;
  }

  /**
   * Returns a random float between 0 (inclusive) and 1 (exclusive)
   */
  public next(): number {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /**
   * Returns a float in [min, max)
   */
  public range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  /**
   * Returns an integer in [min, max]
   */
  public int(min: number, max: number): number {
    return Math.floor(this.range(min, max + 1));
  }

  /**
   * Picks a random element from an array
   */
  public choice<T>(array: T[]): T {
    return array[this.int(0, array.length - 1)];
  }

  /**
   * Shuffles an array in place using Fisher-Yates
   */
  public shuffle<T>(array: T[]): T[] {
    const copy = [...array];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  /**
   * Returns true with probability p (0 to 1)
   */
  public chance(p: number): boolean {
    return this.next() < p;
  }

  /**
   * Generate a fresh random seed string
   */
  public static generateRandomSeed(): string {
    return 'MM-' + Math.floor(100000 + Math.random() * 900000).toString();
  }
}
