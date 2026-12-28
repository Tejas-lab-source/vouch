// @ts-check
import {
  makeOnUserBanned,
  makeOnUserUnbanned,
  makeOnFacePassed,
  makeOnStudentConfirmed,
  makeOnVerificationDecided,
} from '../../application/ban.js';
import { createIdentityStores } from '../pg/stores.js';

/**
 * Consumer of `user.banned.v1`. Runs in the inbox transaction, as `vouch_identity`.
 * @param {{ clock: { now: () => Date }, revocations?: import('../../ports.js').Revocations }} deps
 * @returns {import('../../../../platform/events/consume.js').EventHandler}
 */
export function onUserBanned(deps) {
  const handle = makeOnUserBanned(deps);
  return async (payload, { tx }) => handle(/** @type {any} */ (payload), createIdentityStores(tx));
}

/** Consumer of `user.unbanned.v1`. @returns {import('../../../../platform/events/consume.js').EventHandler} */
export function onUserUnbanned() {
  const handle = makeOnUserUnbanned();
  return async (payload, { tx }) => handle(/** @type {any} */ (payload), createIdentityStores(tx));
}

/** Consumer of `verification.decided.v1`. @returns {import('../../../../platform/events/consume.js').EventHandler} */
export function onVerificationDecided() {
  const handle = makeOnVerificationDecided();
  return async (payload, { tx }) => handle(/** @type {any} */ (payload), createIdentityStores(tx));
}

/** Consumer of `verification.face_passed.v1` (Phase 30). @returns {import('../../../../platform/events/consume.js').EventHandler} */
export function onFacePassed() {
  const handle = makeOnFacePassed();
  return async (payload, { tx }) => handle(/** @type {any} */ (payload), createIdentityStores(tx));
}

/** Consumer of `verification.student_confirmed.v1` (Phase 30). @returns {import('../../../../platform/events/consume.js').EventHandler} */
export function onStudentConfirmed() {
  const handle = makeOnStudentConfirmed();
  return async (payload, { tx }) => handle(/** @type {any} */ (payload), createIdentityStores(tx));
}
