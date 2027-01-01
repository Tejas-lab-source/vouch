// @ts-check
import { adoptSimpleRules } from './profile.js';

/** Profiles handled per run; the next run carries on (a run is cheap and safe to repeat). */
const BATCH = 200;

/**
 * Phase 33 (Stage 3, `onboarding.simple.v1`): re-checks waiting profiles against the simple
 * rules. A pending profile that finished onboarding (or an older account asked to "update your
 * profile") and is on the flag is moved to the simple rules, and goes live if it now meets
 * them. Safe to repeat: it only picks profiles not on the simple rules yet, each in its own
 * transaction with the row locked, and the rules only ever get easier (never deactivates
 * anyone). With the flag switched off for everyone it does no database work at all.
 * @param {import('../ports.js').ProfilesDeps} deps
 */
export function makeSimpleRecheck(deps) {
  const { uow, read, cards, clock, flags } = deps;
  return async function simpleRecheck() {
    if (!flags?.isSwitchedOn || !(await flags.isSwitchedOn('onboarding.simple.v1'))) {
      return { checked: 0, activated: 0, skipped: 'flag_off' };
    }
    let after = /** @type {string | null} */ (null);
    let checked = 0;
    let activated = 0;
    for (;;) {
      const ids = await read((stores) =>
        stores.profiles.listSimpleCandidates
          ? stores.profiles.listSimpleCandidates(after, BATCH)
          : Promise.resolve([]),
      );
      for (const userId of ids) {
        checked += 1;
        if (!(await flags.isEnabledOr('onboarding.simple.v1', { userId }, false))) continue;
        const live = await uow.run(async (scope) => {
          const profile = await scope.stores.profiles.findForUpdate(userId);
          if (!profile || profile.status !== 'pending') return false;
          const { profile: next } = await adoptSimpleRules(scope, profile, clock.now());
          return next.status === 'active';
        });
        if (live) {
          activated += 1;
          await cards.invalidate(userId);
        }
      }
      if (ids.length < BATCH) break;
      after = ids.at(-1) ?? null;
    }
    return { checked, activated };
  };
}
