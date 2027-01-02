// @ts-check

/**
 * Phase 33, Stage 7: "quiet" time, when nobody has used the app for a while.
 *
 * Every API request (not /health, /ready or the metrics scrape) and every connected socket marks
 * the app as in use for `quietAfterMs` with one shared Redis key, so all processes agree. While
 * nobody is using it, background work that no one is waiting for is skipped: the worker's
 * database-pressure probe (otherwise a `SELECT 1` every 250 ms) and scheduled jobs marked
 * `quiet: 'skip'` in a module manifest. Messages, safety work (report deadlines, automatic
 * disables, face templates while face sign-up is on), notifications and the outbox relay never
 * wait for this. It only ever skips work; it never changes what an account can do.
 *
 * Failure is safe: if Redis cannot be read the app counts as in use, so nothing is skipped.
 * `quietAfterMs = 0` switches it off (never quiet), as before this stage.
 */

export const QUIET_KEY = 'platform:in-use';
/** A process writes the key at most this often (requests are many; one write is enough). */
const TOUCH_EVERY_MS = 30_000;
/** How often a process re-reads the shared key. Redis only: no database work. */
const REFRESH_EVERY_MS = 5_000;

/**
 * @param {{
 *   redis: Pick<import('ioredis').Redis, 'set' | 'exists'>,
 *   quietAfterMs: number,
 *   logger?: Pick<import('pino').Logger, 'warn'>,
 *   now?: () => number,
 * }} deps
 */
export function createQuiet({ redis, quietAfterMs, logger, now = Date.now }) {
  const enabled = quietAfterMs > 0;
  let lastTouch = -Infinity;
  let lastRefresh = -Infinity;
  /** Starts "in use", so a fresh process skips nothing until it has read the key. */
  let quiet = false;
  /** @type {Set<() => void>} */
  const onActive = new Set();
  /** @type {ReturnType<typeof setInterval> | null} */
  let timer = null;

  const becameActive = () => {
    if (!quiet) return;
    quiet = false;
    for (const fn of onActive) fn();
  };

  const refresh = async () => {
    if (!enabled) return false;
    lastRefresh = now();
    try {
      const inUse = (await redis.exists(QUIET_KEY)) > 0;
      if (inUse) becameActive();
      else quiet = true;
    } catch (err) {
      logger?.warn({ err }, 'quiet check failed; counting the app as in use');
      becameActive();
    }
    return quiet;
  };

  return {
    enabled,
    /** Marks the app as in use (cheap: at most one Redis write per process every 30 s). */
    touch() {
      if (!enabled) return;
      becameActive();
      const at = now();
      if (at - lastTouch < TOUCH_EVERY_MS) return;
      lastTouch = at;
      redis
        .set(QUIET_KEY, '1', 'PX', quietAfterMs)
        .catch((/** @type {unknown} */ err) => logger?.warn({ err }, 'quiet touch failed'));
    },
    /** The last known answer, without waiting (for hot paths such as the pressure probe). */
    isQuietNow: () => enabled && quiet,
    /** A fresh answer (re-reads Redis when the last read is older than 5 s). */
    async isQuiet() {
      if (!enabled) return false;
      if (now() - lastRefresh < REFRESH_EVERY_MS) return quiet;
      return refresh();
    },
    /** @param {() => void} fn called when quiet time ends. */
    onActive(fn) {
      onActive.add(fn);
    },
    /** Keeps the local answer fresh (worker roles). */
    start() {
      if (!enabled || timer) return;
      timer = setInterval(() => void refresh(), REFRESH_EVERY_MS);
      timer.unref?.();
      void refresh();
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}

/** @typedef {ReturnType<typeof createQuiet>} Quiet */
