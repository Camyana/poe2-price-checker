/**
 * When the player is price checking, so background trade work (the sale tracker,
 * unique art lookups) can step aside. The trade site takes over a second to
 * answer each request (Dec 15 2026: 1.2 to 1.7 s per search or fetch), and
 * every background request sent just before or during a check either sits in
 * front of the player's request or takes a slot of the search limit (3 per 5 s per
 * account) that the next check needs.
 *
 * The price check service calls begin() when a check starts and the returned
 * function when it ends. Background work asks idleMs() and waits.
 */
export class UserActivity {
  private running = 0;
  private lastEnd = Number.NEGATIVE_INFINITY;

  constructor(private readonly now: () => number = Date.now) {}

  /** Marks a check as running; call the returned function once it ends. */
  begin(): () => void {
    this.running++;
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      this.running--;
      this.lastEnd = this.now();
    };
  }

  /** Whether a check is running right now. */
  get busy(): boolean {
    return this.running > 0;
  }

  /** How long since the last check ended: 0 while one runs, Infinity if none ran. */
  idleMs(): number {
    if (this.running > 0) return 0;
    return this.now() - this.lastEnd;
  }

  /**
   * How long background work should wait before its next request: while a
   * check runs, a short poll; after one, what is left of `quietMs`.
   */
  holdMs(quietMs: number): number {
    if (this.running > 0) return Math.max(250, Math.min(quietMs, 1_000));
    return Math.max(0, quietMs - this.idleMs());
  }
}

/** The app's one tracker: the overlay's checks mark it, background work reads it. */
export const userActivity = new UserActivity();
