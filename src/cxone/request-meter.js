/**
 * Counts requests to Checkmarx One over a rolling window and, with a cap, holds each new one back until it fits.
 *
 * Value Map hands one to the connection for everything it reads (src/routes/value-map.js): each attempt the
 * connection sends, a retry included, takes a place first (CxClient#request's `meter`). With a cap of 5,000 per 5
 * minutes, the 5,001st waits until the oldest of the 5,000 is more than 5 minutes old. A cap of 0 counts without
 * holding anything back. The cap is read at each request, so a change takes effect at once, waiting requests too.
 */
export const METER_WINDOW_MS = 5 * 60_000;
/** Never more places kept than this (the count is then a floor): far above any pace seen. */
const MAX_KEPT = 200_000;
/** A waiting request looks again this often at most (the cap may have changed). */
const RECHECK_MS = 1_000;

export class RequestMeter {
  #times = []; // when each request in the window was sent, oldest first
  #head = 0; // the first of #times still in the window
  #waiting = 0;
  #waitingSince = null;
  #held = 0; // requests held back since the meter was made
  #heldMs = 0;

  /**
   * @param {object} [options]
   * @param {() => number} [options.cap]  the cap now (0: none)
   * @param {number} [options.windowMs]
   * @param {() => number} [options.now]
   * @param {(ms: number) => Promise<void>} [options.sleep]
   */
  constructor({ cap = () => 0, windowMs = METER_WINDOW_MS, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms).unref?.()) } = {}) {
    this.cap = cap;
    this.windowMs = windowMs;
    this.now = now;
    this.sleep = sleep;
  }

  #prune(now) {
    const times = this.#times;
    while (this.#head < times.length && now - times[this.#head] >= this.windowMs) this.#head += 1;
    if (this.#head > 4096 && this.#head * 2 > times.length) {
      times.splice(0, this.#head);
      this.#head = 0;
    }
  }

  /** Requests sent in the window now. */
  count(now = this.now()) {
    this.#prune(now);
    return this.#times.length - this.#head;
  }

  /** How long the next request would wait now (0: it goes at once). */
  waitFor(now = this.now()) {
    const cap = Math.max(0, Math.floor(Number(this.cap()) || 0));
    if (!cap) return 0;
    const n = this.count(now);
    if (n < cap) return 0;
    // The (n - cap + 1)th oldest leaving the window makes room for one.
    return Math.max(1, this.#times[this.#head + n - cap] + this.windowMs - now);
  }

  /** Take a place for one request, waiting first if the cap is reached. */
  async take() {
    let waitedFrom = null;
    for (;;) {
      const now = this.now();
      const wait = this.waitFor(now);
      if (!wait) {
        // Checked and taken with no await in between: requests made together never go over the cap.
        this.#times.push(now);
        if (this.#times.length - this.#head > MAX_KEPT) this.#head += 1;
        if (waitedFrom !== null) {
          this.#waiting -= 1;
          if (!this.#waiting) this.#waitingSince = null;
          this.#heldMs += now - waitedFrom;
        }
        return;
      }
      if (waitedFrom === null) {
        waitedFrom = now;
        this.#held += 1;
        this.#waiting += 1;
        this.#waitingSince ??= new Date(now).toISOString();
      }
      await this.sleep(Math.min(wait, RECHECK_MS));
    }
  }

  /** For the reading bar: the count, the cap, and whether requests are being held back now. */
  state(now = this.now()) {
    const cap = Math.max(0, Math.floor(Number(this.cap()) || 0));
    return { count: this.count(now), cap, windowMinutes: this.windowMs / 60_000, waiting: this.#waiting, waitingSince: this.#waitingSince, held: this.#held, heldSeconds: Math.round(this.#heldMs / 1000) };
  }
}
