/** Bound the number and lifetime of plaintext keys held by the process between KMS requests. */
type KeyLease = { key: Buffer; until: number };

/** The cache owns one private key copy per entry. A running operation gets an independent buffer. */
export class KeyCache<T extends KeyLease = KeyLease> {
  private readonly entries = new Map<string, { value: T; timer: ReturnType<typeof setTimeout> }>();
  constructor(
    private readonly now: () => number = () => Date.now(),
    private readonly capacity = 1024,
  ) {}

  /** Expired entries can also be encountered before their timer has run. */
  private live(name: string): T | undefined {
    const entry = this.entries.get(name);
    if (!entry || entry.value.until > this.now()) return entry?.value;
    this.delete(name);
    return undefined;
  }

  /** Read metadata without allocating another copy of the key. */
  until(name: string): number {
    return this.live(name)?.until ?? 0;
  }

  /** Return a copy so expiry, eviction or explicit invalidation cannot corrupt a running operation. */
  get(name: string): T | undefined {
    const entry = this.live(name);
    return entry && { ...entry, key: Buffer.from(entry.key) };
  }

  /** Copy into private storage and schedule an unreferenced timer for the original absolute expiry. */
  set(name: string, value: T): void {
    this.delete(name);
    const delay = value.until - this.now();
    if (delay <= 0) return;
    if (this.entries.size >= this.capacity) {
      const oldest = this.entries.keys().next();
      if (!oldest.done) this.delete(oldest.value);
    }
    const timer = setTimeout(() => this.delete(name), delay);
    timer.unref();
    this.entries.set(name, { value: { ...value, key: Buffer.from(value.key) }, timer });
  }

  /** Release the timer and erase only the private bytes owned by this entry. */
  delete(name: string): void {
    const entry = this.entries.get(name);
    if (!entry) return;
    clearTimeout(entry.timer);
    entry.value.key.fill(0);
    this.entries.delete(name);
  }

  /** Immediately forget every cached key after revocation or rotation. */
  clear(): void {
    for (const name of this.entries.keys()) this.delete(name);
  }
}
