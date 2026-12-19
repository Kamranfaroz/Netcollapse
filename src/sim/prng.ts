export class SimConfigError extends Error {
  public readonly field: string;

  constructor(field: string, message: string) {
    super(`Invalid simulation config [${field}]: ${message}`);
    this.name = 'SimConfigError';
    this.field = field;
  }
}

/**
 * Normalizes any numeric or string seed into a non-zero uint32 via FNV-1a
 * so empty strings, negative numbers, and floats stay deterministic and valid.
 */
export function normalizeSeed(input: number | string): number {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) {
      throw new SimConfigError('seed', `Seed must be a finite number, got ${String(input)}`);
    }
    const intVal = Math.trunc(input) >>> 0;
    return intVal === 0 ? 0x9e3779b9 : intVal;
  }

  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const normalized = hash >>> 0;
  return normalized === 0 ? 0x9e3779b9 : normalized;
}

/**
 * Deterministic mulberry32 PRNG — pure, zero Math.random(), zero DOM/Date dependencies.
 */
export class SeededRng {
  private state: number;

  constructor(seed: number | string) {
    this.state = normalizeSeed(seed);
  }

  /** Returns a float uniformly distributed in [0, 1). */
  public next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Returns an Exponential(rate) variate using inverse transform sampling. */
  public exp(rate: number): number {
    if (!Number.isFinite(rate) || rate <= 0) {
      throw new SimConfigError('rate', `Exponential rate must be > 0, got ${String(rate)}`);
    }
    // Clamp away from 0 to prevent -Infinity from Math.log(0).
    const u = Math.max(1e-12, 1 - this.next());
    return -Math.log(u) / rate;
  }

  public uniform(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  public chance(probability: number): boolean {
    if (probability <= 0) return false;
    if (probability >= 1) return true;
    return this.next() < probability;
  }
}
