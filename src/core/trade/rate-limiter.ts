/**
 * Client-side limiter for the official trade API.
 *
 * Every response carries headers like:
 *   X-Rate-Limit-Policy: trade-search-request-limit
 *   X-Rate-Limit-Rules: Ip,Account
 *   X-Rate-Limit-Ip: 8:10:60,15:60:120        (max hits : window s : penalty s)
 *   X-Rate-Limit-Ip-State: 1:10:0,1:60:0       (hits : window s : active penalty s)
 *
 * We learn the rules from those headers, keep our own timestamps of requests
 * sent under each policy, and delay a request until it fits every window.
 * A 429 or a non-zero penalty blocks the whole policy until it expires.
 */

export interface RateRule {
  maxHits: number;
  periodSec: number;
  penaltySec: number;
}

export interface HeaderSource {
  get(name: string): string | null;
}

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** Parses "8:10:60,15:60:120" into rules. Invalid triples are skipped. */
export function parseRuleList(value: string | null): RateRule[] {
  if (!value) return [];
  return value
    .split(',')
    .map((part) => part.trim().split(':').map(Number))
    .filter((n) => n.length === 3 && n.every((x) => Number.isFinite(x)))
    .map(([maxHits, periodSec, penaltySec]) => ({
      maxHits: maxHits!,
      periodSec: periodSec!,
      penaltySec: penaltySec!,
    }));
}

class PolicyState {
  rules: RateRule[] = [];
  /** Timestamps (ms) of requests sent under this policy, oldest first. */
  history: number[] = [];
  blockedUntil = 0;

  /**
   * Milliseconds to wait before another request may be sent. `reserve`
   * (0 to 1) keeps that share of every window free on top of the usual
   * headroom: background work (the sale tracker) waits for room so a price
   * check the player asks for never queues behind it. `longReserve` is the share
   * kept on windows longer than LONG_WINDOW_SEC (the 6-hour one), where it
   * defaults to `reserve`.
   */
  waitTime(now: number, reserve = 0, longReserve = reserve): number {
    let wait = Math.max(0, this.blockedUntil - now);
    for (const rule of this.rules) {
      const windowMs = rule.periodSec * 1000;
      const inWindow = this.history.filter((t) => t > now - windowMs);
      // Keep one hit of headroom on larger limits: other tools (or the
      // trade site in a browser) may share the same IP budget.
      const usual = rule.maxHits > 2 ? rule.maxHits - 1 : rule.maxHits;
      const keep = rule.periodSec > LONG_WINDOW_SEC ? longReserve : reserve;
      const budget = keep > 0 ? Math.max(1, Math.min(usual, Math.floor(rule.maxHits * (1 - Math.min(keep, 0.9))))) : usual;
      if (inWindow.length >= budget) {
        const oldestThatMustExpire = inWindow[inWindow.length - budget]!;
        wait = Math.max(wait, oldestThatMustExpire + windowMs - now + 50);
      }
    }
    return wait;
  }

  /**
   * Milliseconds between requests that use the windows up evenly with
   * `reserve` of each left free, instead of all at once and then a wait. The
   * longest window is left out: it is there for a day's use, not for pace.
   */
  pace(reserve: number): number {
    const short = this.rules.filter((r) => r.periodSec <= LONG_WINDOW_SEC && r.maxHits > 0);
    return Math.max(0, ...short.map((r) => (r.periodSec * 1000) / Math.max(1, r.maxHits * (1 - Math.min(reserve, 0.9)))));
  }

  record(now: number): void {
    this.history.push(now);
    const longest = Math.max(60, ...this.rules.map((r) => r.periodSec)) * 1000;
    this.history = this.history.filter((t) => t > now - longest);
  }

  sync(headers: HeaderSource, now: number): void {
    const ruleNames = (headers.get('x-rate-limit-rules') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (ruleNames.length === 0) return;

    const rules: RateRule[] = [];
    for (const name of ruleNames) {
      const limits = parseRuleList(headers.get(`x-rate-limit-${name}`));
      const states = parseRuleList(headers.get(`x-rate-limit-${name}-state`));
      rules.push(...limits);
      const paired = limits
        .map((limit, i) => ({ limit, state: states.find((s) => s.periodSec === limit.periodSec) ?? states[i] }))
        .sort((a, b) => a.limit.periodSec - b.limit.periodSec);
      let shorterWindowMs = 0;
      for (const { limit, state } of paired) {
        const windowMs = limit.periodSec * 1000;
        if (state) {
          if (state.penaltySec > 0) {
            this.blockedUntil = Math.max(this.blockedUntil, now + state.penaltySec * 1000);
          }
          // If the server counted more hits than we did, pad our history. The
          // extra hits can't be inside the next-shorter window (its count was
          // already synced), so date them just before it. Dating them "now"
          // made e.g. 38 hits in the 6-hour window look like 38 hits in the
          // last 10 seconds, blocking every search for 5 minutes.
          const padAt = now - shorterWindowMs - 1;
          const local = this.history.filter((t) => t > now - windowMs).length;
          for (let k = local; k < state.maxHits; k++) this.history.push(padAt);
          // The server counting fewer means some of ours have aged out there:
          // hits padded in as just-old stay here for the whole window, and
          // over hours the 6-hour count drifted far above the server's
          // (2026-12-15: 318 of 600 on the site, the sale tracker waiting as
          // if past its 390). Drop the oldest outside the shorter window.
          let excess = local - state.maxHits;
          if (excess > 0) {
            this.history.sort((a, b) => a - b);
            this.history = this.history.filter((t) => {
              if (excess > 0 && t > now - windowMs && t <= now - shorterWindowMs) {
                excess--;
                return false;
              }
              return true;
            });
          }
        }
        shorterWindowMs = windowMs;
      }
    }
    this.rules = rules;
    this.history.sort((a, b) => a - b);
  }
}

/** Windows longer than this (the 6-hour one) can be given their own reserve. */
export const LONG_WINDOW_SEC = 600;

/** Thrown instead of waiting when the limiter would block for too long. */
export class RateLimitWaitError extends Error {
  override name = 'RateLimitWaitError';
  constructor(readonly waitMs: number) {
    super(`Trade API rate limit reached. Try again in ${Math.ceil(waitMs / 1000)}s.`);
  }
}

export class RateLimiter {
  private readonly policies = new Map<string, PolicyState>();
  /** Which server policy each local bucket ("search", "fetch") maps onto. */
  private readonly bucketPolicy = new Map<string, string>();
  private readonly queues = new Map<string, Promise<unknown>>();

  /**
   * @param maxWaitMs Longest the limiter will wait before a request. Beyond
   *   this it throws RateLimitWaitError so the UI can say so instead of
   *   sitting on "Checking prices..." for minutes.
   */
  constructor(
    private readonly clock: Clock = realClock,
    private readonly maxWaitMs = 20_000,
  ) {}

  private policyFor(bucket: string): PolicyState {
    const key = this.bucketPolicy.get(bucket) ?? `bucket:${bucket}`;
    let state = this.policies.get(key);
    if (!state) {
      state = new PolicyState();
      this.policies.set(key, state);
    }
    return state;
  }

  /**
   * How long a request in this bucket would have to wait right now; with a
   * `reserve`, until that share of every window would still be free.
   */
  waitTime(bucket: string, reserve = 0, longReserve = reserve): number {
    return this.policyFor(bucket).waitTime(this.clock.now(), reserve, longReserve);
  }

  /** How far apart to space a long run of requests in this bucket, by the rules seen so far (0 before the first answer). */
  pace(bucket: string, reserve = 0): number {
    return this.policyFor(bucket).pace(reserve);
  }

  /**
   * Runs `send` once the bucket has budget. Requests in a bucket run one at a
   * time, in order. `send` must return the response headers and status so the
   * limiter can learn from them.
   */
  schedule<T extends { status: number; headers: HeaderSource }>(
    bucket: string,
    send: () => Promise<T>,
  ): Promise<T> {
    const previous = this.queues.get(bucket) ?? Promise.resolve();
    const run = previous
      .catch(() => undefined)
      .then(async () => {
        let wait: number;
        while ((wait = this.waitTime(bucket)) > 0) {
          if (wait > this.maxWaitMs) throw new RateLimitWaitError(wait);
          await this.clock.sleep(wait);
        }
        this.policyFor(bucket).record(this.clock.now());
        const response = await send();
        this.observe(bucket, response.status, response.headers);
        return response;
      });
    this.queues.set(bucket, run);
    return run;
  }

  /** Feeds a response's headers back into the limiter. */
  observe(bucket: string, status: number, headers: HeaderSource): void {
    const now = this.clock.now();
    const policyName = headers.get('x-rate-limit-policy');
    if (policyName) {
      const previous = this.policyFor(bucket);
      this.bucketPolicy.set(bucket, policyName);
      const current = this.policyFor(bucket);
      if (previous !== current) {
        current.history.push(...previous.history);
        current.blockedUntil = Math.max(current.blockedUntil, previous.blockedUntil);
      }
    }
    const state = this.policyFor(bucket);
    state.sync(headers, now);
    if (status === 429) {
      const retryAfter = Number(headers.get('retry-after'));
      const seconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 60;
      state.blockedUntil = Math.max(state.blockedUntil, now + seconds * 1000);
    }
  }
}
