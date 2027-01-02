// @ts-check

/**
 * A push template. Text never contains a message body, a name or anything personal: a lock
 * screen is public (privacy rule, roadmap Phase 10). `data` holds only ids the client already
 * knows (conversation and match ids), never internal user ids.
 * @typedef {object} PushTemplate
 * @property {string} name
 * @property {'pushMatches' | 'pushMessages' | 'pushLikesDigest' | 'pushUpdates' | null} pref  The preference that turns it off; null for security notices, which cannot be turned off or held for quiet hours (Phase 15A).
 * @property {(params: Record<string, string>) => { title: string, body: string, data: Record<string, string> }} render
 */

/** @type {PushTemplate[]} */
export const V1_TEMPLATES = [
  {
    name: 'match.new',
    pref: 'pushMatches',
    render: (p) => ({
      title: 'It’s a match',
      body: 'Someone you liked likes you too. Say hello.',
      data: { type: 'match.new', matchId: p.matchId ?? '', conversationId: p.matchId ?? '' },
    }),
  },
  {
    // Phase 18 (ADR 0066): the match began with a Radar wave. No location or distance wording.
    name: 'match.radar',
    pref: 'pushMatches',
    render: (p) => ({
      title: 'You matched on Radar',
      body: 'You both waved. Say hello.',
      data: { type: 'match.new', matchId: p.matchId ?? '', conversationId: p.matchId ?? '' },
    }),
  },
  {
    // Phase 29 (ADR 0136, D2a): someone liked you on Radar. No name, place, distance or time;
    // once per liker and target; the likes preference and quiet hours apply.
    name: 'radar.like',
    pref: 'pushLikesDigest',
    render: () => ({
      title: 'Vouch',
      body: 'Someone liked you on Vouch',
      data: { type: 'radar.like' },
    }),
  },
  {
    // Phase 34 (Free now): someone waved at you. No name, activity, place or time on the lock
    // screen. Matches preference (a wave is an invitation to match; the likes digest is off by
    // default since Phase 33, which would silence every wave) and quiet hours apply.
    name: 'free_now.wave',
    pref: 'pushMatches',
    render: () => ({
      title: 'Vouch',
      body: 'Someone waved at you on Vouch',
      data: { type: 'free_now.wave' },
    }),
  },
  {
    // Phase 34 (Free now): your wave was waved back, so a chat is open. No activity or place.
    name: 'match.free_now',
    pref: 'pushMatches',
    render: (p) => ({
      title: 'Vouch',
      body: 'Someone waved back at you on Vouch',
      data: { type: 'match.new', matchId: p.matchId ?? '', conversationId: p.matchId ?? '' },
    }),
  },
  {
    name: 'message.new',
    pref: 'pushMessages',
    render: (p) => ({
      title: 'New message',
      body: 'You have a new message.',
      data: { type: 'message.new', conversationId: p.conversationId ?? '' },
    }),
  },
  {
    // Phase 22 (ADR 0101): one gentle game suggestion, only with nudges on, preferences and quiet hours.
    name: 'game.nudge',
    pref: 'pushMessages',
    render: (p) => ({
      title: 'Up for a quick game?',
      body: 'Break the ice with a game in your chat.',
      data: { type: 'message.new', conversationId: p.conversationId ?? '' },
    }),
  },
  {
    name: 'likes.digest',
    pref: 'pushLikesDigest',
    render: (p) => ({
      title: 'People like you',
      body:
        Number(p.count) === 1
          ? 'Someone liked your profile.'
          : `${Number(p.count) > 99 ? '99+' : Number(p.count)} people liked your profile.`,
      data: { type: 'likes.digest' },
    }),
  },
  {
    // Phase 15A (ADR 0031): a new-device sign-in. No device name, place or time on the lock
    // screen; the email has the "this wasn't me" link.
    name: 'security.new_sign_in',
    pref: null,
    render: () => ({
      title: 'New sign-in',
      body: 'Your account was signed in on another device. If this wasn’t you, check your email.',
      data: { type: 'security.new_sign_in' },
    }),
  },
  {
    // Phase 15A (ADR 0038): graduation re-verification. An account notice, not marketing.
    name: 'graduation.reminder',
    pref: 'pushUpdates', // Phase 33: behind the \"Other updates\" switch (off by default)
    render: (p) => ({
      title: p.status === 'lapsed' ? 'Your profile is paused' : 'Still a student?',
      body:
        p.status === 'lapsed'
          ? 'Confirm with your college email to show your profile again.'
          : 'Confirm with your college email to keep your profile visible after graduation.',
      data: { type: 'graduation.reminder' },
    }),
  },
  {
    // Phase 15A (ADR 0035): a moderator's warning. The reason is shown only in the app.
    name: 'safety.warning',
    pref: null,
    render: () => ({
      title: 'A note from Vouch safety',
      body: 'Open the app to read a message about your account.',
      data: { type: 'safety.warning' },
    }),
  },
  {
    // Phase 20 (ADR 0080): a private profile has no eligible cover photo left. No photo or
    // field names on the lock screen.
    name: 'profile.cover_missing',
    pref: 'pushUpdates', // Phase 33: behind the \"Other updates\" switch (off by default)
    render: () => ({
      title: 'Your profile is hidden',
      body: 'Add a clear face photo to show your profile again.',
      data: { type: 'profile.cover_missing' },
    }),
  },
  {
    // Phase 15A (ADR 0035): a moderator asked for a short live face check.
    name: 'verification.request',
    pref: null,
    render: () => ({
      title: 'Please confirm it’s you',
      body: 'Your profile is paused until you complete a short live face check.',
      data: { type: 'verification.request' },
    }),
  },
  // Phase 15B (ADR 0043): only the student's own club access and post outcomes. The reason
  // is shown in the app and the email, never on the lock screen. No push for new posts.
  {
    name: 'club.access_decided',
    pref: 'pushUpdates', // Phase 33: behind the \"Other updates\" switch (off by default)
    render: (p) => ({
      title: p.decision === 'approved' ? 'Club access approved' : 'Club access request',
      body:
        p.decision === 'approved'
          ? `You can now post for ${String(p.clubName ?? 'your club')}.`
          : 'Your club access request was not approved. Open the app to see why.',
      data: { type: 'club.access_decided', requestId: String(p.requestId ?? '') },
    }),
  },
  {
    name: 'club.grant_expiring',
    pref: 'pushUpdates', // Phase 33: behind the \"Other updates\" switch (off by default)
    render: (p) => ({
      title: 'Club access ends soon',
      body: `Renew to keep posting for ${String(p.clubName ?? 'your club')}.`,
      data: { type: 'club.grant_expiring' },
    }),
  },
  {
    name: 'club.post_moderated',
    pref: null,
    render: (p) => ({
      title: p.outcome === 'held' ? 'Your club post needs a change' : 'Your club post was removed',
      body: 'Open the app to see the reason.',
      data: { type: 'club.post_moderated', postId: String(p.postId ?? '') },
    }),
  },
  // Phase 26: a club handover outcome (both members), and a new post of a club whose bell the
  // follower turned on (opt-in per club, so no app-wide preference).
  {
    name: 'club.handover_decided',
    pref: 'pushUpdates', // Phase 33: behind the \"Other updates\" switch (off by default)
    render: (p) => ({
      title: p.decision === 'approved' ? 'Club handover approved' : 'Club handover not approved',
      body:
        p.decision === 'approved'
          ? `The handover of ${String(p.clubName ?? 'your club')} is done.`
          : 'Open the app to see why.',
      data: { type: 'club.handover_decided', handoverId: String(p.handoverId ?? '') },
    }),
  },
  {
    name: 'club.new_post',
    pref: null,
    render: (p) => ({
      title: String(p.clubName ?? 'A club you follow'),
      body: 'New post. Open the app to see it.',
      data: { type: 'club.new_post', postId: String(p.postId ?? '') },
    }),
  },
  {
    // Phase 23 (ADR 0112): one template for every events notice. Text is fixed per kind; it never
    // carries a title, a name, a time or an address (a lock screen is public). The address-ready
    // notice says only that the address can be opened in the app (ADR 0107).
    name: 'events.notice',
    pref: 'pushMessages',
    render: (p) => {
      const copy = /** @type {Record<string, [string, string]>} */ ({
        join_request: ['New join request', 'Someone asked to join your event.'],
        join_decided: ['Your event request', 'There is an update on your request to join.'],
        address_ready: ['Event details are ready', 'Open the app to see where it is.'],
        event_changed: [
          'An event changed',
          'An event you joined has changed. Open the app to see.',
        ],
        event_cancelled: ['An event was cancelled', 'An event you joined was cancelled.'],
        reminder: ['Event soon', 'An event you are going to starts soon.'],
        rate_host: ['How was it?', 'Rate your host to help keep events safe.'],
        event_decided: ['Your event', 'There is an update on your event. Open the app to see.'],
        host_decided: ['Your host application', 'There is an update on your application.'],
      });
      const [title, body] = copy[String(p.kind)] ?? ['Events', 'You have an update.'];
      return {
        title,
        body,
        data: {
          type: 'events.notice',
          kind: String(p.kind ?? ''),
          eventId: String(p.eventId ?? ''),
        },
      };
    },
  },
];
