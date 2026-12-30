export class RingBuffer {
  private data: Float32Array;
  private next = 0;
  private filled = 0;

  constructor(capacity: number) {
    this.data = new Float32Array(capacity);
  }

  push(samples: Float32Array): void {
    const capacity = this.data.length;
    const tail = samples.length > capacity ? samples.subarray(samples.length - capacity) : samples;
    const first = Math.min(tail.length, capacity - this.next);
    this.data.set(tail.subarray(0, first), this.next);
    this.data.set(tail.subarray(first), 0);
    this.next = (this.next + tail.length) % capacity;
    this.filled = Math.min(capacity, this.filled + tail.length);
  }

  /** Copy of the newest `count` samples, oldest first. */
  last(count: number): Float32Array {
    const capacity = this.data.length;
    const length = Math.min(count, this.filled);
    const out = new Float32Array(length);
    const start = (this.next - length + capacity) % capacity;
    const first = Math.min(length, capacity - start);
    out.set(this.data.subarray(start, start + first));
    out.set(this.data.subarray(0, length - first), first);
    return out;
  }
}
