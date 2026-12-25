/**
 * Keeps the transcript in signing order. Signs are predicted concurrently, so a
 * short second sign can come back before the first: each sign reserves a slot
 * when it finishes, and words are released only once every earlier slot is
 * settled (a word, or nothing for "not sure" / rejected / failed).
 */
export class TranscriptQueue<T> {
  private next = 0;
  private slots = new Map<number, { settled: boolean; value: T | null }>();
  private head = 0;

  reserve(): number {
    const id = this.next++;
    this.slots.set(id, { settled: false, value: null });
    return id;
  }

  /** Settle a slot; returns the values that are now released, in order. */
  settle(id: number, value: T | null): T[] {
    const slot = this.slots.get(id);
    if (!slot || slot.settled) return [];
    slot.settled = true;
    slot.value = value;
    const released: T[] = [];
    for (let s = this.slots.get(this.head); s?.settled; s = this.slots.get(this.head)) {
      if (s.value !== null) released.push(s.value);
      this.slots.delete(this.head);
      this.head += 1;
    }
    return released;
  }

  get pending(): number {
    return this.slots.size;
  }

  clear() {
    this.slots.clear();
    this.head = this.next;
  }
}
