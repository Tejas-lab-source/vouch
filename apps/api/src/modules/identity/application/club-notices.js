// @ts-check

/**
 * Phase 15B (ADR 0043): the student's own club access and post outcomes by email. Identity owns
 * the address (sealed); it is opened for this one email and the access is logged (purpose
 * `club_notice`). Nobody else is ever emailed about a club post.
 * @param {{ pii: { open: (sealed: Buffer, aad: string) => Buffer }, email: { sendNotice?: (m: { to: string, subject: string, text: string }) => Promise<void> }, clock: { now: () => Date }, logger: import('pino').Logger }} deps
 */
export function makeClubNotices(deps) {
  const { pii, email, clock, logger } = deps;

  /**
   * @param {string} userId @param {string} reference
   * @param {{ subject: string, text: string }} message
   * @param {any} stores  identity stores in the consumer's transaction
   */
  async function send(userId, reference, message, stores) {
    const user = /** @type {any} */ (await stores.users.findById(userId));
    if (!user?.emailEnc || user.status === 'deleted' || !email.sendNotice) return;
    await stores.piiAccess.log({
      subjectId: userId,
      kind: 'email',
      purpose: 'club_notice',
      actorType: 'system',
      actorId: null,
      reference,
      at: clock.now(),
    });
    const to = pii.open(user.emailEnc, `identity.email:${userId}`).toString('utf8');
    await email.sendNotice({ to, ...message }).catch((/** @type {unknown} */ err) => {
      // Best effort: the push and the app show the same outcome.
      logger.warn({ err, reference }, 'club notice email failed');
    });
  }

  return {
    /** @param {any} p @param {any} stores */
    accessDecided: (p, stores) =>
      send(
        p.userId,
        p.requestId,
        p.decision === 'approved'
          ? {
              subject: 'Your Vouch club access was approved',
              text:
                `You can now post for ${p.clubName} on Vouch.\n\n` +
                `Note from the Vouch team: ${p.reason}\n\n` +
                'Posts show the club, never your name. Please follow the club posting guidelines.',
            }
          : {
              subject: 'Your Vouch club access request',
              text:
                `Your request to post for ${p.clubName} was not approved.\n\n` +
                `Reason: ${p.reason}\n\nYou can ask again from Account → Get club access.`,
            },
        stores,
      ),
    /** @param {any} p @param {any} stores */
    grantExpiring: (p, stores) =>
      send(
        p.userId,
        p.grantId,
        {
          subject: 'Your Vouch club access ends soon',
          text:
            `Your access to post for ${p.clubName} ends on ${p.expiresAt.slice(0, 10)}.\n\n` +
            'Renew it from Account → Get club access.',
        },
        stores,
      ),
    /** @param {any} p @param {any} stores */
    postModerated: (p, stores) =>
      send(
        p.posterUserId,
        p.postId,
        {
          subject:
            p.outcome === 'held'
              ? `A ${p.clubName} post needs a change`
              : `A ${p.clubName} post was removed`,
          text:
            `${p.outcome === 'held' ? 'A post you made for' : 'A post you made for'} ${p.clubName} ` +
            `was ${p.outcome === 'held' ? 'held for a change' : 'removed'} by the Vouch team.\n\n` +
            `Reason: ${p.reason}\n\nOpen the app to see the post.`,
        },
        stores,
      ),
  };
}
