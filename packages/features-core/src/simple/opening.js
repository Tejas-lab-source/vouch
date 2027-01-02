// @ts-check
import { keys } from '@vouch/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useConfig } from '../react.jsx';

/**
 * Phase 33, Stage 6: the time left until a date, split for a countdown. Never negative.
 * @param {Date | string | null | undefined} at @param {number} [now]
 * @returns {{ days: number, hours: number, minutes: number, seconds: number, done: boolean }}
 */
export function timeLeft(at, now = Date.now()) {
  const target = at ? new Date(at).getTime() : Number.NaN;
  const ms = Number.isFinite(target) ? Math.max(0, target - now) : 0;
  const total = Math.floor(ms / 1000);
  return {
    days: Math.floor(total / 86_400),
    hours: Math.floor((total % 86_400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
    done: ms === 0,
  };
}

/**
 * The caller's college opening date while it is still ahead (`GET /v1/config` `opening`), with
 * a countdown that ticks every second. When it reaches zero the config and the deck are fetched
 * again, so Discover opens without a restart.
 * @returns {{ opensAt: Date | null, left: ReturnType<typeof timeLeft> }}
 */
export function useOpening() {
  const config = useConfig();
  const queryClient = useQueryClient();
  const raw = /** @type {any} */ (config.data)?.opening?.opensAt ?? null;
  const [now, setNow] = useState(() => Date.now());
  const upcoming = raw && new Date(raw).getTime() > now ? new Date(raw) : null;
  useEffect(() => {
    if (!raw) return undefined;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [raw]);
  const opened = Boolean(raw) && !upcoming;
  useEffect(() => {
    if (!opened) return;
    void queryClient.invalidateQueries({ queryKey: keys.config() });
    void queryClient.invalidateQueries({ queryKey: keys.deck() });
  }, [opened, queryClient]);
  return { opensAt: upcoming, left: timeLeft(upcoming, now) };
}
