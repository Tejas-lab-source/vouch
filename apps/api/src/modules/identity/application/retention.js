// @ts-check

/** How long identity keeps expired, revoked and deleted records (docs/data-model.md). */
export const IDENTITY_RETENTION_MS = Object.freeze({
  sessions: 30 * 24 * 3600 * 1000,
  devices: 30 * 24 * 3600 * 1000,
  deletedUsers: 30 * 24 * 3600 * 1000,
});

/**
 * Runs one retention task inside the caller's transaction.
 * @param {{ purgeSessions: (d: Date) => Promise<number>, purgeDevices: (d: Date) => Promise<number>, purgeDeletedUsers: (d: Date) => Promise<number>, purgeExpiredBannedEmails?: (d: Date) => Promise<number>, purgeSecurityActions?: (d: Date) => Promise<number>, purgeRetainedContacts?: () => Promise<number>, purgeWaitlist?: () => Promise<number> }} retention
 * @param {'sessions' | 'devices' | 'deletedUsers'} task
 * @param {Date} olderThan
 * @returns {Promise<number>} Rows deleted.
 */
export async function runRetention(retention, task, olderThan) {
  if (task === 'sessions') {
    // Expired "this wasn't me" links go with the sessions pass (Phase 15A).
    const links = (await retention.purgeSecurityActions?.(olderThan)) ?? 0;
    return links + (await retention.purgeSessions(olderThan));
  }
  if (task === 'devices') return retention.purgeDevices(olderThan);
  // Ban records of expired bans go with the erasure pass (they already no longer match).
  const emails = (await retention.purgeExpiredBannedEmails?.(olderThan)) ?? 0;
  // Phase 15A: contact data kept after deletion goes after LEGAL_RETENTION_DAYS (not if held).
  const contacts = (await retention.purgeRetainedContacts?.()) ?? 0;
  // Phase 33: waitlist entries after 365 days or once the address has an account.
  const waitlist = (await retention.purgeWaitlist?.()) ?? 0;
  return emails + contacts + waitlist + (await retention.purgeDeletedUsers(olderThan));
}
