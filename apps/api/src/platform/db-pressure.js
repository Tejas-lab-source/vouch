// @ts-check

/**
 * Database pressure (Phase 17 follow-up, ADR 0063). A tiny probe (`SELECT 1`, every 250 ms)
 * measures how long Postgres takes to answer. When the answer is slow (on the beta plan: the
 * database is held to its CPU quota while students open their decks), the worker holds back
 * consumers that only keep statistics, so deck reads and swipes get Postgres first. Nothing is
 * dropped: a held consumer waits at most `maxDelayMs`, then runs.
 *
 * Hysteresis: pressure starts when either of the last two probes is above `highMs` and ends when
 * both are below `lowMs`.
 * @param {{
 *   probe: () => Promise<unknown>,
 *   now?: () => number,
 *   sleep?: (ms: number) => Promise<void>,
 *   intervalMs?: number,
 *   highMs?: number,
 *   lowMs?: number,
 *   maxDelayMs?: number,
 *   onDelay?: (seconds: number, deferred: boolean) => void,
 * }} options
 */
export function createDbPressureGauge({
  probe,
  now = Date.now,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  intervalMs = 250,
  highMs = 40,
  lowMs = 15,
  maxDelayMs = 5000,
  onDelay = () => {},
}) {
  let under = false;
  let previous = 0;
  let last = 0;
  let maxDelaySeconds = 0;
  let running = false;
  const sample = async () => {
    if (running) return;
    running = true;
    const started = now();
    try {
      await probe();
      previous = last;
      last = now() - started;
    } catch {
      // A failing database is not "slow": readiness and the alerts already report it.
      previous = 0;
      last = 0;
    } finally {
      running = false;
    }
    const worst = Math.max(previous, last);
    if (worst > highMs) under = true;
    else if (worst < lowMs) under = false;
  };
  /** @type {ReturnType<typeof setInterval> | null} */
  let timer = null;
  return {
    start() {
      if (!timer) {
        timer = setInterval(() => void sample(), intervalMs);
        timer.unref();
      }
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
    /** Takes one probe now (tests). */
    sample,
    /** True while Postgres is answering slowly. */
    underPressure: () => under,
    /** The longest any held consumer has waited, in seconds. */
    maxDelaySeconds: () => maxDelaySeconds,
    /**
     * Resolves once Postgres is calm, or after `maxDelayMs` at the latest. Returns how long it
     * waited (ms). Cheap (no await of a timer) when there is no pressure.
     */
    async whenCalm() {
      if (!under) return 0;
      const started = now();
      while (under && now() - started < maxDelayMs) await sleep(50);
      const waited = now() - started;
      maxDelaySeconds = Math.max(maxDelaySeconds, waited / 1000);
      onDelay(waited / 1000, true);
      return waited;
    },
  };
}

/** @typedef {ReturnType<typeof createDbPressureGauge>} DbPressureGauge */
