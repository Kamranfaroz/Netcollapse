/**
 * Binary min-heap priority queue. Callers provide a strict comparator
 * (for simulation events, break timestamp ties by monotonic sequence id).
 */
export class MinHeap<T> {
  private readonly items: T[] = [];
  private readonly compare: (a: T, b: T) => number;

  constructor(compare: (a: T, b: T) => number) {
    this.compare = compare;
  }

  public get size(): number {
    return this.items.length;
  }

  public peek(): T | undefined {
    return this.items[0];
  }

  public clear(): void {
    this.items.length = 0;
  }

  public push(value: T): void {
    this.items.push(value);
    this.siftUp(this.items.length - 1);
  }

  public pop(): T | undefined {
    const len = this.items.length;
    if (len === 0) return undefined;
    const top = this.items[0];
    const last = this.items.pop();
    if (len > 1 && last !== undefined) {
      this.items[0] = last;
      this.siftDown(0);
    }
    return top;
  }

  private siftUp(index: number): void {
    let i = index;
    while (i > 0) {
      const parent = (i - 1) >>> 1;
      const cur = this.items[i]!;
      const par = this.items[parent]!;
      if (this.compare(cur, par) >= 0) break;
      this.items[i] = par;
      this.items[parent] = cur;
      i = parent;
    }
  }

  private siftDown(index: number): void {
    const len = this.items.length;
    let i = index;
    for (;;) {
      const left = (i << 1) + 1;
      const right = left + 1;
      let smallest = i;

      if (left < len && this.compare(this.items[left]!, this.items[smallest]!) < 0) {
        smallest = left;
      }
      if (right < len && this.compare(this.items[right]!, this.items[smallest]!) < 0) {
        smallest = right;
      }
      if (smallest === i) break;

      const tmp = this.items[i]!;
      this.items[i] = this.items[smallest]!;
      this.items[smallest] = tmp;
      i = smallest;
    }
  }
}
