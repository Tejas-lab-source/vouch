// @ts-check
import { userSignedIn } from '@vouch/contracts';
import { startSession } from './sessions.js';

/**
 * @typedef {object} SignInDevice
 * @property {'ios' | 'android' | 'web'} platform
 * @property {string} [appVersion]
 * @property {string} [installId]  A random id the client keeps per installation (ADR 0031).
 */

/**
 * @typedef {object} SignedIn
 * @property {string} sessionId
 * @property {string} familyId
 * @property {string} refreshToken
 * @property {Date} refreshTokenExpiresAt
 * @property {string[]} revokedFamilies  Sign-ins ended by this one (single login).
 * @property {{ token: string } | null} alert  Set when a login alert must be sent after commit.
 */

/**
 * The sign-in step shared by login and sign-up, inside the caller's transaction (ADR 0031):
 * finds or registers the device, starts a session, ends the user's older sign-ins beyond
 * `SESSIONS_MAX`, emits `user.signed_in.v1`, and for a returning user on a new device creates
 * the single-use "this wasn't me" link. Side effects (revocation markers, socket kicks, the
 * email) happen after commit: see `afterSignIn`.
 * @param {import('../ports.js').IdentityStores} stores
 * @param {(event: any, payload: any) => Promise<unknown>} emit
 * @param {import('../ports.js').IdentityDeps} deps
 * @param {{ userId: string, device: SignInDevice, newUser: boolean }} input
 * @returns {Promise<SignedIn>}
 */
export async function signIn(stores, emit, deps, { userId, device, newUser }) {
  const { crypto, clock, newId, sessionsMax, loginAlerts } = deps;
  const now = clock.now();
  const installHash = device.installId ? crypto.hmacInstall(userId, device.installId) : null;
  const known = installHash ? await stores.devices.findByInstall(userId, installHash) : null;
  // A device is new unless this installation signed in before. The first device of a brand
  // new account is not "new" (there is nobody to warn).
  const hadDevices = newUser ? false : await stores.devices.hasAny(userId);
  const newDevice = !known && hadDevices;
  let deviceId;
  if (known) {
    deviceId = known.id;
    await stores.devices.touch(known.id, now);
  } else {
    deviceId = newId();
    await stores.devices.insert({
      id: deviceId,
      userId,
      platform: device.platform,
      appVersion: device.appVersion ?? null,
      at: now,
      installHash,
    });
  }
  const session = await startSession(stores, deps, { userId, deviceId });
  const revokedFamilies = await stores.sessions.revokeOlderFamilies(
    userId,
    session.familyId,
    sessionsMax,
    now,
    'signed_in_elsewhere',
  );
  await emit(userSignedIn, {
    userId,
    deviceId,
    platform: device.platform,
    appVersion: device.appVersion ?? null,
    newDevice,
    revokedSessions: revokedFamilies.length,
    signedInAt: now.toISOString(),
  });
  let alert = null;
  if (newDevice && loginAlerts.enabled) {
    const token = crypto.randomToken();
    await stores.securityActions.insert({
      id: newId(),
      userId,
      kind: 'not_me',
      tokenHash: crypto.hashToken(token),
      deviceId,
      at: now,
      expiresAt: new Date(now.getTime() + loginAlerts.linkTtlMs),
    });
    alert = { token };
  }
  return { ...session, revokedFamilies, alert };
}

/**
 * After the sign-in commits: tells other processes and the old sockets, then emails the alert.
 * Neither step can fail the sign-in (both are logged).
 * @param {import('../ports.js').IdentityDeps} deps
 * @param {SignedIn} signedIn
 * @param {{ address: string, emailHmac: Buffer, platform: string }} alertTo
 */
export async function afterSignIn(deps, signedIn, { address, emailHmac, platform }) {
  await deps.revocations.announce(signedIn.revokedFamilies, 'signed_in_elsewhere');
  if (!signedIn.alert || !deps.email.sendLoginAlert) return;
  const notMeUrl = new URL('/security/not-me', deps.loginAlerts.webAppUrl);
  notMeUrl.hash = `token=${signedIn.alert.token}`;
  try {
    await deps.email.sendLoginAlert({
      to: address,
      emailHmac,
      platform,
      at: deps.clock.now(),
      notMeUrl: notMeUrl.toString(),
    });
  } catch (err) {
    deps.logger?.warn({ err }, 'login alert email not sent');
  }
}
