// @ts-check
import { z } from 'zod';
import { ImageContentType, MAX_UPLOAD_BYTES } from '../common/codes.js';
import { PhotoUrls, SizedPhotoUrls } from '../common/entities.js';
import { Timestamp, Uuidv7 } from '../common/ids.js';
import { page, PageQuery } from '../common/pagination.js';
import { defineEndpoint } from './endpoint.js';
import { EventCard, EventDetailV2, EventId, EventInput as Phase23EventInput } from './events.js';
import { GossipPost } from './gossip.js';

/**
 * Phase 15B — the club feed (ADRs 0043–0046). Club and post responses describe the club only:
 * they never contain a user id, public id, name, photo or profile of whoever posted
 * (owner rule: posters are anonymous to users, known to Vouch).
 */

/** Phase 26 (owner decision O8): the current club categories (shown while `clubs.v1` is on). */
export const CURRENT_CLUB_CATEGORIES = Object.freeze([
  'tech',
  'cultural',
  'dance_music',
  'sports',
  'literary',
  'entrepreneurship',
  'social_service',
  'other',
]);
/** The Phase 15B categories: what clients see while `clubs.v1` is off. */
export const LEGACY_CLUB_CATEGORIES = Object.freeze([
  'debate',
  'dance',
  'music',
  'drama',
  'tech',
  'sports',
  'cultural',
  'literary',
  'social_service',
  'other',
]);

/**
 * A club category: a current one, or a Phase 15B one (responses use 15B values while `clubs.v1`
 * is off; requests may send either, and a 15B value is mapped).
 */
export const ClubCategory = z.enum([
  ...CURRENT_CLUB_CATEGORIES,
  'debate',
  'dance',
  'music',
  'drama',
]);

/** An https link with its domain, which clients always show next to it. */
export const ShownLink = z.strictObject({
  url: z.url({ protocol: /^https$/ }).max(300),
  host: z.string().min(1).max(253),
});

/** How a club appears to users: the club, never a person. */
export const ClubSummary = z.strictObject({
  clubId: Uuidv7,
  name: z.string().min(1).max(80),
  category: ClubCategory,
  collegeName: z.string().max(200).nullable().describe('Null for the official Vouch club.'),
  official: z.boolean().describe('The official Vouch club (staff).'),
  logo: PhotoUrls.nullable(),
});

/** Phase 26: a club's slug (unique per campus). */
export const ClubSlug = z
  .string()
  .min(1)
  .max(60)
  // eslint-disable-next-line security/detect-unsafe-regex -- each group starts with a literal '-', so matching is linear; input is capped at 60
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

export const ClubRole = z.enum(['admin', 'editor']);

/** Phase 26: the club page details (with `clubs.v1` on). Never names a member. */
export const ClubPage = z.strictObject({
  slug: ClubSlug,
  status: z.enum(['unclaimed', 'active']).describe('Unclaimed: shown with "Claim this page".'),
  verified: z.boolean().describe('An active (claimed) club page.'),
  cover: PhotoUrls.nullable(),
  recruiting: z.boolean(),
  howToJoin: z.string().max(1000).nullable(),
  foundedYear: z.int().min(1800).max(2100).nullable(),
  postCount: z.int().min(0),
  notify: z.boolean().describe('I follow it with notifications on.'),
  myRole: ClubRole.nullable().describe('My role when I am a member.'),
  pendingImages: z
    .strictObject({ logo: z.boolean(), cover: z.boolean() })
    .optional()
    .describe(
      'Phase 26 follow-up, club admins only: a new logo or cover is waiting for the photo check.',
    ),
  faculty: z
    .strictObject({
      name: z.string().max(120),
      department: z.string().max(120).nullable(),
      verified: z.boolean(),
    })
    .nullable(),
});

export const ClubView = z.strictObject({
  ...ClubSummary.shape,
  page: ClubPage.optional().describe('Phase 26: set while `clubs.v1` is on.'),
  about: z.string().max(1000),
  instagram: ShownLink.nullable(),
  website: ShownLink.nullable(),
  muted: z.boolean().describe('Whether I chose "Hide this club".'),
  following: z.boolean().describe('Phase 25: whether I follow the club.'),
  followerCount: z.int().min(0).describe('Phase 25: how many follow it (never who).'),
});

const UploadTarget = z.strictObject({
  uploadId: Uuidv7,
  url: z.url({ protocol: /^https?$/ }),
  method: z.literal('PUT'),
  headers: z.record(z.string(), z.string()),
  expiresAt: Timestamp,
});

const ImageFile = z.strictObject({
  contentType: ImageContentType,
  sizeBytes: z.int().min(1).max(MAX_UPLOAD_BYTES),
});

const Https = z
  .string()
  .trim()
  .max(300)
  .regex(/^https:\/\/[^\s]+$/, 'must be an https:// link');

export const ClubAccessRequest = z.strictObject({
  requestId: Uuidv7,
  kind: z
    .enum(['new', 'renewal', 'claim'])
    .describe('Phase 26: "claim" is a request for an unclaimed club page.'),
  status: z.enum(['pending', 'approved', 'rejected', 'withdrawn']),
  club: z
    .strictObject({ clubId: Uuidv7.nullable(), name: z.string().max(80) })
    .describe('The club, or the proposed new club (no id until approved).'),
  decisionReason: z.string().max(500).nullable().describe('Shown to the requester.'),
  createdAt: Timestamp,
  decidedAt: Timestamp.nullable(),
});

export const ClubGrant = z.strictObject({
  grantId: Uuidv7,
  club: ClubSummary,
  expiresAt: Timestamp,
  renewable: z.boolean().describe('Within the renewal window (30 days before expiry).'),
  role: ClubRole.optional().describe('Phase 26: admin or editor (with `clubs.v1` on).'),
});

export const listClubs = defineEndpoint({
  id: 'listClubs',
  module: 'clubs',
  method: 'GET',
  path: '/v1/clubs',
  auth: 'user',
  summary: 'Phase 15B: the active clubs of my college (for the club access request).',
  query: z.strictObject({ ...PageQuery.shape, q: z.string().trim().max(80).optional() }),
  response: { status: 200, schema: page(ClubSummary) },
  errors: ['FEATURE_DISABLED'],
});

export const getClub = defineEndpoint({
  id: 'getClub',
  module: 'clubs',
  method: 'GET',
  path: '/v1/clubs/{id}',
  auth: 'user',
  summary: 'Phase 15B: a club page (the club, never its posters).',
  description:
    'Phase 26: `id` may be the club slug (with `clubs.v1` on); a slug is resolved within my ' +
    'college, my campus first. `page` is set while `clubs.v1` is on. A suspended club is ' +
    'NOT_FOUND (clients show "unavailable").',
  params: z.strictObject({ id: z.union([Uuidv7, ClubSlug]) }),
  response: { status: 200, schema: ClubView },
  errors: ['NOT_FOUND', 'FEATURE_DISABLED'],
});

export const createClubAccessUpload = defineEndpoint({
  id: 'createClubAccessUpload',
  module: 'clubs',
  method: 'POST',
  path: '/v1/club-access/uploads',
  auth: 'user',
  summary: 'Phase 15B: an upload for a club access request: the proof (private) or a new logo.',
  description:
    'A proof is private: never processed or published, stored sealed and deleted 30 days after ' +
    'the decision. Confirm it with `POST /v1/media/uploads/{id}/confirm`.',
  body: z.strictObject({ purpose: z.enum(['club_proof', 'club_logo']), file: ImageFile }),
  response: { status: 201, schema: UploadTarget },
  errors: ['FORBIDDEN', 'PHOTO_LIMIT_REACHED', 'FILE_TOO_LARGE', 'FEATURE_DISABLED'],
});

export const requestClubAccess = defineEndpoint({
  id: 'requestClubAccess',
  module: 'clubs',
  method: 'POST',
  path: '/v1/club-access/requests',
  auth: 'user',
  summary: 'Phase 15B: ask to post for a club of my college (staff decide).',
  description:
    'Phase 26: for an unclaimed club (with `clubs.v1` on) this is a claim: the proof image is ' +
    'required (VALIDATION_FAILED without it), the club link optional, and approval makes me its ' +
    'admin and the page active. For an existing club of my college (`clubId`) or a new one (`proposed`). One open request ' +
    'per person. Only students of the club’s college. The club posting guidelines version must ' +
    'be the current one. The faculty coordinator’s details are sealed and seen only by staff.',
  body: z
    .strictObject({
      clubId: Uuidv7.optional(),
      proposed: z
        .strictObject({
          name: z.string().trim().min(2).max(80),
          category: ClubCategory,
          about: z.string().trim().max(1000).default(''),
          logoUploadId: Uuidv7.optional(),
        })
        .optional(),
      roleInClub: z.string().trim().min(2).max(80),
      clubLink: Https.optional().describe(
        "The club's Instagram or website. Required, except to claim an unclaimed page.",
      ),
      note: z
        .string()
        .trim()
        .max(500)
        .optional()
        .describe(
          'Phase 26: a short text proof for a claim (seen by staff, purged with the proof).',
        ),
      coordinatorName: z.string().trim().min(2).max(100),
      coordinatorEmail: z.email().max(254),
      proofUploadId: Uuidv7.optional(),
      guidelinesVersion: z.string().min(1).max(40),
      turnstileToken: z.string().min(1).max(2048),
    })
    .refine((b) => (b.clubId === undefined) !== (b.proposed === undefined), {
      message: 'give either clubId or proposed',
    })
    .refine((b) => b.clubId !== undefined || b.clubLink !== undefined, {
      message: 'a new club needs its link',
      path: ['clubLink'],
    }),
  response: { status: 201, schema: ClubAccessRequest },
  errors: [
    'CAPTCHA_FAILED',
    'CLUB_REQUEST_OPEN',
    'CLUB_WRONG_COLLEGE',
    'CLUB_POSTERS_FULL',
    'NOT_FOUND',
    'FORBIDDEN',
    'LINK_NOT_ALLOWED',
    'RATE_LIMITED',
    'CONFLICT',
    'VALIDATION_FAILED',
    'FEATURE_DISABLED',
  ],
});

export const renewClubAccess = defineEndpoint({
  id: 'renewClubAccess',
  module: 'clubs',
  method: 'POST',
  path: '/v1/club-access/renewals',
  auth: 'user',
  summary: 'Phase 15B: renew a grant in its last 30 days (a short request; staff decide).',
  body: z.strictObject({
    grantId: Uuidv7,
    roleInClub: z.string().trim().min(2).max(80),
    guidelinesVersion: z.string().min(1).max(40),
  }),
  response: { status: 201, schema: ClubAccessRequest },
  errors: ['NOT_FOUND', 'CLUB_REQUEST_OPEN', 'CONFLICT', 'FORBIDDEN', 'FEATURE_DISABLED'],
});

export const getMyClubAccess = defineEndpoint({
  id: 'getMyClubAccess',
  module: 'clubs',
  method: 'GET',
  path: '/v1/me/club-access',
  auth: 'user',
  summary: 'Phase 15B: my club access requests (with the reasons) and active grants.',
  response: {
    status: 200,
    schema: z.strictObject({
      requests: z.array(ClubAccessRequest).max(50),
      grants: z.array(ClubGrant).max(20),
      guidelinesVersion: z.string().max(40).describe('The version a new request must accept.'),
      eligible: z
        .enum(['ok', 'not_active', 'graduation_lapsed'])
        .describe('Whether I may ask for club access now.'),
    }),
  },
  errors: ['FEATURE_DISABLED'],
});

// --- Stage 2: posts (ADR 0044) ---------------------------------------------------------------

export const PostKind = z.enum(['event', 'update']);
export const PostAudience = z
  .enum(['all', 'college'])
  .describe('Everyone on Vouch, or only students of the club’s college.');

/** An event's details, as shown. */
export const PostEvent = z.strictObject({
  title: z.string().min(2).max(120),
  startsAt: Timestamp,
  endsAt: Timestamp.nullable(),
  venue: z.string().max(160).nullable(),
  city: z.string().max(80).nullable(),
  registration: ShownLink.nullable().describe('An https link; clients show its domain.'),
});

/**
 * A club post as users see it: the club, never whoever posted it (owner rule). Links are
 * https-only and come with their domain.
 */
export const ClubPost = z.strictObject({
  postId: Uuidv7,
  club: ClubSummary,
  kind: PostKind,
  body: z.string().min(1).max(2000),
  links: z.array(ShownLink).max(2),
  images: z.array(SizedPhotoUrls).max(6),
  event: PostEvent.nullable(),
  audience: PostAudience,
  publishedAt: Timestamp.nullable(),
  editedAt: Timestamp.nullable(),
  interestCount: z.int().min(0),
  announcement: z.boolean().optional().describe('Phase 26: an announcement-style update.'),
});

/** A post of a club I post for, with its moderation state (never who wrote it, D7). */
export const MyClubPost = z.strictObject({
  ...ClubPost.shape,
  status: z.enum(['processing', 'in_review', 'published', 'held', 'rejected', 'hidden']),
  reviewReason: z.string().max(500).nullable().describe('Why staff held or rejected it.'),
  imagesPending: z.int().min(0).max(6).describe('Images still being checked.'),
  editable: z.boolean(),
  createdAt: Timestamp,
});

const EventInput = z
  .strictObject({
    title: z.string().trim().min(2).max(120),
    startsAt: Timestamp,
    endsAt: Timestamp.optional(),
    venue: z.string().trim().max(160).optional(),
    city: z.string().trim().max(80).optional(),
    registrationUrl: Https.optional(),
  })
  .refine((e) => !e.endsAt || Date.parse(e.endsAt) >= Date.parse(e.startsAt), {
    message: 'endsAt is before startsAt',
  });

const ClubIdParams = z.strictObject({ id: Uuidv7 });
const PostParams = z.strictObject({ id: Uuidv7, postId: Uuidv7 });

export const createClubPostUpload = defineEndpoint({
  id: 'createClubPostUpload',
  module: 'clubs',
  method: 'POST',
  path: '/v1/clubs/{id}/post-uploads',
  auth: 'user',
  summary: 'Phase 15B: an upload for a post image (club posters only).',
  description:
    'Confirm it with `POST /v1/media/uploads/{id}/confirm`; it is checked like a profile photo ' +
    'and never face-indexed.',
  params: ClubIdParams,
  body: z.strictObject({ file: ImageFile }),
  response: { status: 201, schema: UploadTarget },
  errors: [
    'CLUB_ACCESS_REQUIRED',
    'NOT_FOUND',
    'FILE_TOO_LARGE',
    'PHOTO_LIMIT_REACHED',
    'RATE_LIMITED',
    'FEATURE_DISABLED',
  ],
});

export const createClubPost = defineEndpoint({
  id: 'createClubPost',
  module: 'clubs',
  method: 'POST',
  path: '/v1/clubs/{id}/posts',
  auth: 'user',
  summary: 'Phase 15B: post an event or an update for a club I post for.',
  description:
    'At most CLUB_POSTS_PER_DAY posts per club per day. Text over the feed rules (links) is ' +
    'refused; a text rule match, an image in review or one of my first CLUB_PREMOD_POSTS posts ' +
    'goes to staff review first. The post shows the club, never me.',
  params: ClubIdParams,
  body: z
    .strictObject({
      kind: PostKind,
      body: z.string().trim().min(1).max(2000),
      imageUploadIds: z.array(Uuidv7).max(6).default([]),
      event: EventInput.optional(),
      audience: PostAudience.default('all'),
      announcement: z.boolean().optional().describe('Phase 26 (`clubs.v1`): updates only.'),
    })
    .refine((b) => (b.kind === 'event') === (b.event !== undefined), {
      message: 'an event needs event details, and an update has none',
    }),
  response: { status: 201, schema: MyClubPost },
  errors: [
    'CLUB_ACCESS_REQUIRED',
    'CLUB_DAILY_LIMIT',
    'LINK_NOT_ALLOWED',
    'NOT_FOUND',
    'UPLOAD_NOT_UPLOADED',
    'RATE_LIMITED',
    'FEATURE_DISABLED',
  ],
});

export const updateClubPost = defineEndpoint({
  id: 'updateClubPost',
  module: 'clubs',
  method: 'PATCH',
  path: '/v1/clubs/{id}/posts/{postId}',
  auth: 'user',
  summary: 'Phase 15B: edit a post (every version is kept for staff).',
  description:
    'An edit is checked again; if it needs review the post is hidden until a moderator ' +
    'approves it (owner decision D8). Rejected and removed posts cannot be edited.',
  params: PostParams,
  body: z
    .strictObject({
      body: z.string().trim().min(1).max(2000).optional(),
      imageUploadIds: z.array(Uuidv7).max(6).optional(),
      event: EventInput.optional(),
      audience: PostAudience.optional(),
    })
    .refine((b) => Object.keys(b).length > 0, { message: 'nothing to change' }),
  response: { status: 200, schema: MyClubPost },
  errors: [
    'CLUB_ACCESS_REQUIRED',
    'POST_NOT_EDITABLE',
    'LINK_NOT_ALLOWED',
    'NOT_FOUND',
    'UPLOAD_NOT_UPLOADED',
    'RATE_LIMITED',
    'FEATURE_DISABLED',
  ],
});

export const deleteClubPost = defineEndpoint({
  id: 'deleteClubPost',
  module: 'clubs',
  method: 'DELETE',
  path: '/v1/clubs/{id}/posts/{postId}',
  auth: 'user',
  summary: 'Phase 15B: delete a post (kept hidden for LEGAL_RETENTION_DAYS, then erased).',
  params: PostParams,
  response: { status: 200, schema: z.strictObject({ deleted: z.literal(true) }) },
  errors: ['CLUB_ACCESS_REQUIRED', 'NOT_FOUND', 'FEATURE_DISABLED'],
});

export const listMyClubPosts = defineEndpoint({
  id: 'listMyClubPosts',
  module: 'clubs',
  method: 'GET',
  path: '/v1/me/club-posts',
  auth: 'user',
  summary: 'Phase 15B: the posts of the clubs I post for, newest first, with their status.',
  query: z.strictObject({ ...PageQuery.shape, clubId: Uuidv7.optional() }),
  response: { status: 200, schema: page(MyClubPost) },
  errors: ['FEATURE_DISABLED'],
});

// --- Stage 3: the feed (ADR 0045) ------------------------------------------------------------

/** A post in the feed or on a club page, with my own state. Never names a poster. */
export const FeedPost = z.strictObject({
  ...ClubPost.shape,
  interested: z.boolean().describe('I marked it "Interested" (events) or saved it (updates).'),
  pinned: z.boolean(),
  ended: z.boolean().describe('An event that has ended (club page "Past").'),
  likeCount: z.int().min(0).describe('Phase 25: how many liked it (never who).'),
  liked: z.boolean().describe('Phase 25: I liked it.'),
});

/**
 * Phase 19 (ADR 0077): an approved Gossip post shown in the feed, with a distinct label. It has
 * the fields of a Gossip post and nothing about its author.
 */
export const FeedGossipItem = z.strictObject({ kind: z.literal('gossip'), ...GossipPost.shape });

/**
 * Phase 23 (ADR 0112): an upcoming student event shown in the feed with its own label. It is an
 * event card: area and city only, never an address, and never a private venue's details.
 */
export const FeedEventItem = z.strictObject({ kind: z.literal('event'), ...EventCard.shape });

export const getFeed = defineEndpoint({
  id: 'getFeed',
  module: 'clubs',
  method: 'GET',
  path: '/v1/feed',
  auth: 'user',
  summary: 'Phase 15B: the club feed — pinned, then upcoming events, then updates.',
  description:
    'Pinned posts (at most FEED_MAX_PINS for everyone plus as many for my college) come on the ' +
    'first page only. Events that have ended leave the feed. Clubs I hid are left out.',
  query: z.strictObject({
    ...PageQuery.shape,
    kind: PostKind.optional(),
    category: ClubCategory.optional(),
    scope: z.enum(['all', 'college']).default('all').describe('"college": my college only.'),
  }),
  response: {
    status: 200,
    schema: z.strictObject({
      pinned: z.array(FeedPost).max(6),
      items: z.array(FeedPost).max(100),
      nextCursor: z.string().nullable(),
      gossip: z
        .array(FeedGossipItem)
        .max(10)
        .optional()
        .describe(
          'Phase 19: Gossip posts for the first page, when `gossip.v1` is on and I did not hide ' +
            'them. Clients show them after the first club items with the "Gossip" label.',
        ),
      events: z
        .array(FeedEventItem)
        .max(5)
        .optional()
        .describe(
          'Phase 23: upcoming student events for the first page, when `events.v1` is on and I did ' +
            'not hide them (at most EVENTS_FEED_PER_PAGE). Clients show them with the "Event" label.',
        ),
    }),
  },
  errors: ['FEATURE_DISABLED'],
});

export const getFeedPost = defineEndpoint({
  id: 'getFeedPost',
  module: 'clubs',
  method: 'GET',
  path: '/v1/feed/posts/{id}',
  auth: 'user',
  summary: 'Phase 15B: one post (a shared link).',
  params: z.strictObject({ id: Uuidv7 }),
  response: { status: 200, schema: FeedPost },
  errors: ['NOT_FOUND', 'FEATURE_DISABLED'],
});

export const listClubPosts = defineEndpoint({
  id: 'listClubPosts',
  module: 'clubs',
  method: 'GET',
  path: '/v1/clubs/{id}/posts',
  auth: 'user',
  summary: "Phase 15B: a club page's upcoming events, past events or updates.",
  params: z.strictObject({ id: Uuidv7 }),
  query: z.strictObject({
    ...PageQuery.shape,
    when: z
      .enum(['upcoming', 'past', 'updates', 'posts'])
      .default('upcoming')
      .describe('Phase 26 `posts`: every published post, the club pin first, then newest.'),
  }),
  response: { status: 200, schema: page(FeedPost) },
  errors: ['NOT_FOUND', 'FEATURE_DISABLED'],
});

const Interest = z.strictObject({ interested: z.boolean(), interestCount: z.int().min(0) });

export const markInterested = defineEndpoint({
  id: 'markInterested',
  module: 'clubs',
  method: 'POST',
  path: '/v1/feed/posts/{id}/interest',
  auth: 'user',
  summary: 'Phase 15B: "Interested" in an event, or save an update (only a count is shown).',
  description: 'Phase 25: a pending profile gets PROFILE_INCOMPLETE (ADR 0128).',
  params: z.strictObject({ id: Uuidv7 }),
  response: { status: 200, schema: Interest },
  errors: ['NOT_FOUND', 'RATE_LIMITED', 'PROFILE_INCOMPLETE', 'FEATURE_DISABLED'],
});

export const unmarkInterested = defineEndpoint({
  id: 'unmarkInterested',
  module: 'clubs',
  method: 'DELETE',
  path: '/v1/feed/posts/{id}/interest',
  auth: 'user',
  summary: 'Phase 15B: no longer interested (or unsave).',
  params: z.strictObject({ id: Uuidv7 }),
  response: { status: 200, schema: Interest },
  errors: ['NOT_FOUND', 'RATE_LIMITED', 'FEATURE_DISABLED'],
});

export const listSavedEvents = defineEndpoint({
  id: 'listSavedEvents',
  module: 'clubs',
  method: 'GET',
  path: '/v1/me/saved-events',
  auth: 'user',
  summary: 'Phase 15B: posts I marked "Interested" or saved, newest first.',
  query: PageQuery,
  response: { status: 200, schema: page(FeedPost) },
  errors: ['FEATURE_DISABLED'],
});

const Muted = z.strictObject({ muted: z.boolean() });

export const muteClub = defineEndpoint({
  id: 'muteClub',
  module: 'clubs',
  method: 'POST',
  path: '/v1/clubs/{id}/mute',
  auth: 'user',
  summary: 'Phase 15B: "Hide this club" from my feed. The official club cannot be hidden.',
  params: z.strictObject({ id: Uuidv7 }),
  response: { status: 200, schema: Muted },
  errors: ['NOT_FOUND', 'FORBIDDEN', 'RATE_LIMITED', 'FEATURE_DISABLED'],
});

export const unmuteClub = defineEndpoint({
  id: 'unmuteClub',
  module: 'clubs',
  method: 'DELETE',
  path: '/v1/clubs/{id}/mute',
  auth: 'user',
  summary: 'Phase 15B: show a hidden club again.',
  params: z.strictObject({ id: Uuidv7 }),
  response: { status: 200, schema: Muted },
  errors: ['NOT_FOUND', 'RATE_LIMITED', 'FEATURE_DISABLED'],
});

export const listMutedClubs = defineEndpoint({
  id: 'listMutedClubs',
  module: 'clubs',
  method: 'GET',
  path: '/v1/me/muted-clubs',
  auth: 'user',
  summary: 'Phase 15B: the clubs I hid.',
  query: PageQuery,
  response: { status: 200, schema: page(ClubSummary) },
  errors: ['FEATURE_DISABLED'],
});

// --- Phase 25: likes, saves, follows (ADRs 0123, 0124, 0128) -----------------------------------

const PostIdParams = z.strictObject({ id: Uuidv7 });
const Like = z.strictObject({ liked: z.boolean(), likeCount: z.int().min(0) });
const Saved = z.strictObject({ saved: z.boolean() });
const Follow = z.strictObject({ following: z.boolean(), followerCount: z.int().min(0) });
const TOGGLE_ERRORS = /** @type {const} */ ([
  'NOT_FOUND',
  'RATE_LIMITED',
  'PROFILE_INCOMPLETE',
  'FEATURE_DISABLED',
]);

export const likePost = defineEndpoint({
  id: 'likePost',
  module: 'clubs',
  method: 'POST',
  path: '/v1/feed/posts/{id}/like',
  auth: 'user',
  summary: 'Phase 25: like a club post. Only the count is ever shown, never who liked.',
  params: PostIdParams,
  response: { status: 200, schema: Like },
  errors: [...TOGGLE_ERRORS],
});

export const unlikePost = defineEndpoint({
  id: 'unlikePost',
  module: 'clubs',
  method: 'DELETE',
  path: '/v1/feed/posts/{id}/like',
  auth: 'user',
  summary: 'Phase 25: remove my like.',
  params: PostIdParams,
  response: { status: 200, schema: Like },
  errors: [...TOGGLE_ERRORS],
});

export const savePost = defineEndpoint({
  id: 'savePost',
  module: 'clubs',
  method: 'POST',
  path: '/v1/feed/posts/{id}/save',
  auth: 'user',
  summary: 'Phase 25: save (bookmark) a post; pending profiles may save. Private to me.',
  params: PostIdParams,
  response: { status: 200, schema: Saved },
  errors: ['NOT_FOUND', 'RATE_LIMITED', 'FEATURE_DISABLED'],
});

export const unsavePost = defineEndpoint({
  id: 'unsavePost',
  module: 'clubs',
  method: 'DELETE',
  path: '/v1/feed/posts/{id}/save',
  auth: 'user',
  summary: 'Phase 25: remove a saved post.',
  params: PostIdParams,
  response: { status: 200, schema: Saved },
  errors: ['NOT_FOUND', 'RATE_LIMITED', 'FEATURE_DISABLED'],
});

export const followClub = defineEndpoint({
  id: 'followClub',
  module: 'clubs',
  method: 'POST',
  path: '/v1/clubs/{id}/follow',
  auth: 'user',
  summary: 'Phase 25: follow a club (also shows it again if I hid it). Followers are never listed.',
  params: PostIdParams,
  response: { status: 200, schema: Follow },
  errors: [...TOGGLE_ERRORS],
});

export const unfollowClub = defineEndpoint({
  id: 'unfollowClub',
  module: 'clubs',
  method: 'DELETE',
  path: '/v1/clubs/{id}/follow',
  auth: 'user',
  summary: 'Phase 25: stop following a club.',
  params: PostIdParams,
  response: { status: 200, schema: Follow },
  errors: [...TOGGLE_ERRORS],
});

export const listFollowedClubs = defineEndpoint({
  id: 'listFollowedClubs',
  module: 'clubs',
  method: 'GET',
  path: '/v1/me/followed-clubs',
  auth: 'user',
  summary: 'Phase 25: the clubs I follow, newest first.',
  query: PageQuery,
  response: { status: 200, schema: page(ClubSummary) },
  errors: ['FEATURE_DISABLED'],
});

// --- Phase 25: the unified feed and highlights (ADRs 0122, 0125) -------------------------------

/** A club post in the unified feed, with my own state. Never names a poster. */
export const FeedV2Post = z.strictObject({
  ...FeedPost.shape,
  saved: z.boolean().describe('I saved (bookmarked) it.'),
  following: z.boolean().describe('I follow its club.'),
});

const ItemKey = z
  .string()
  .regex(/^[a-z]{1,8}:[0-9a-f-]{36}$/)
  .describe('Stable across pages: "<type prefix>:<id>". Clients dedupe by it.');

/**
 * One item of the unified feed. Gossip has no author and events have no address, exactly as in
 * their own endpoints.
 */
export const FeedItem = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('club_post'), key: ItemKey, post: FeedV2Post }),
  z.strictObject({ type: z.literal('club_event'), key: ItemKey, post: FeedV2Post }),
  z.strictObject({
    type: z.literal('announcement'),
    key: ItemKey,
    post: FeedV2Post.describe('A pinned update from the official club.'),
  }),
  z.strictObject({ type: z.literal('event'), key: ItemKey, event: EventCard }),
  z.strictObject({ type: z.literal('gossip'), key: ItemKey, gossip: GossipPost }),
]);

export const FeedTab = z.enum(['for_you', 'events', 'clubs', 'gossip']);

export const getFeedV2 = defineEndpoint({
  id: 'getFeedV2',
  module: 'clubs',
  method: 'GET',
  path: '/v1/feed/v2',
  auth: 'user',
  summary: 'Phase 25: the unified feed — one ordered list, mixed on the server, one cursor.',
  description:
    'Flag `feed.v2`. For You: pins first (first page only), then club content ranked once per ' +
    'paging session (own college and followed clubs boosted, events boosted as they near), with ' +
    'student events and gossip interleaved (at most 2 gossip in a row, at most 1 in ' +
    'GOSSIP_FEED_RATIO). Tabs: events (soonest first), clubs, gossip. The old `GET /v1/feed` ' +
    'is unchanged.',
  query: z.strictObject({ ...PageQuery.shape, tab: FeedTab.default('for_you') }),
  response: { status: 200, schema: page(FeedItem) },
  errors: ['VALIDATION_FAILED', 'FEATURE_DISABLED'],
});

export const FeedStory = z.strictObject({
  id: z
    .string()
    .regex(/^[a-z0-9-]{1,60}$/)
    .describe('"today", "weekend", "tea" or "club-<id>"; with latestAt, the local "seen" key.'),
  kind: z.enum(['today', 'weekend', 'club', 'tea']),
  club: ClubSummary.nullable().describe('For a club story.'),
  latestAt: Timestamp,
  items: z.array(FeedItem).min(1).max(10),
});

export const ClubSuggestion = z.strictObject({
  ...ClubSummary.shape,
  followerCount: z.int().min(0),
});

export const getFeedHighlights = defineEndpoint({
  id: 'getFeedHighlights',
  module: 'clubs',
  method: 'GET',
  path: '/v1/feed/highlights',
  auth: 'user',
  summary: 'Phase 25: the stories row and right rail, from existing data only.',
  description:
    'Flag `feed.v2`. Stories: today on campus, this weekend, clubs that posted in the last 24 h ' +
    '(followed first), tea of the day (gossip.v1 on and not hidden). Rail: happening today, ' +
    'clubs to follow (never demo, official, muted or followed clubs), trending tea.',
  response: {
    status: 200,
    schema: z.strictObject({
      stories: z.array(FeedStory).max(20),
      happeningToday: z.array(FeedItem).max(5),
      clubsToFollow: z.array(ClubSuggestion).max(5),
      trendingTea: z.array(GossipPost).max(3),
    }),
  },
  errors: ['FEATURE_DISABLED'],
});

// --- Phase 26 (stage D): directory, team, notify, club pins, page details, members ------------

const CLUBS_V1_ERRORS = /** @type {const} */ (['NOT_FOUND', 'FORBIDDEN', 'FEATURE_DISABLED']);

/** A card in the club directory. Never names a member. */
export const ClubCard = z.strictObject({
  ...ClubSummary.shape,
  slug: ClubSlug,
  status: z.enum(['unclaimed', 'active']),
  verified: z.boolean(),
  recruiting: z.boolean(),
  followerCount: z.int().min(0),
  postCount: z.int().min(0),
  following: z.boolean(),
});

export const ClubDirectorySort = z.enum(['popular', 'active', 'new']);

export const listClubDirectory = defineEndpoint({
  id: 'listClubDirectory',
  module: 'clubs',
  method: 'GET',
  path: '/v1/club-directory',
  auth: 'user',
  summary: 'Phase 26: the clubs of my college (my campus and college-wide by default).',
  description:
    '`popular`: most followers; `active`: most posts; `new`: newest. Unclaimed clubs are ' +
    'listed (the card offers "Claim this page"); suspended clubs never are.',
  query: z.strictObject({
    ...PageQuery.shape,
    q: z.string().trim().max(80).optional(),
    category: ClubCategory.optional(),
    sort: ClubDirectorySort.default('popular'),
    recruiting: z.stringbool().optional(),
    campus: z.enum(['mine', 'all']).default('mine').describe('`all`: every campus of my college.'),
  }),
  response: { status: 200, schema: page(ClubCard) },
  errors: ['FEATURE_DISABLED'],
});

/** A member as the Team tab shows them (owner decision O5): first name, title, badge. */
export const TeamMember = z.strictObject({
  firstName: z.string().max(80),
  title: z.string().max(60).nullable(),
  role: ClubRole,
  verified: z.literal(true).describe('Every member is a verified student.'),
});

export const getClubTeam = defineEndpoint({
  id: 'getClubTeam',
  module: 'clubs',
  method: 'GET',
  path: '/v1/clubs/{id}/team',
  auth: 'user',
  summary: 'Phase 26: the student heads, editors and faculty coordinator of a club.',
  params: z.strictObject({ id: z.union([Uuidv7, ClubSlug]) }),
  response: {
    status: 200,
    schema: z.strictObject({
      heads: z.array(TeamMember).max(20),
      editors: z.array(TeamMember).max(20),
      faculty: ClubPage.shape.faculty,
    }),
  },
  errors: ['NOT_FOUND', 'FEATURE_DISABLED'],
});

export const setClubNotify = defineEndpoint({
  id: 'setClubNotify',
  module: 'clubs',
  method: 'PATCH',
  path: '/v1/clubs/{id}/follow',
  auth: 'user',
  summary: 'Phase 26: notifications for a club I follow, on or off.',
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({ notify: z.boolean() }),
  response: {
    status: 200,
    schema: z.strictObject({
      following: z.literal(true),
      notify: z.boolean(),
      followerCount: z.int().min(0),
    }),
  },
  errors: ['NOT_FOUND', 'CONFLICT', 'FORBIDDEN', 'FEATURE_DISABLED'],
});

const PinParams = z.strictObject({ id: Uuidv7, postId: Uuidv7 });

export const pinClubPost = defineEndpoint({
  id: 'pinClubPost',
  module: 'clubs',
  method: 'POST',
  path: '/v1/clubs/{id}/posts/{postId}/pin',
  auth: 'user',
  summary:
    "Phase 26: pin a published post to the top of the club page (club admins; it replaces the club's pin).",
  params: PinParams,
  response: { status: 200, schema: z.strictObject({ pinned: z.literal(true) }) },
  errors: [...CLUBS_V1_ERRORS, 'CONFLICT'],
});

export const unpinClubPost = defineEndpoint({
  id: 'unpinClubPost',
  module: 'clubs',
  method: 'DELETE',
  path: '/v1/clubs/{id}/posts/{postId}/pin',
  auth: 'user',
  summary: 'Phase 26: unpin a club post (club admins).',
  params: PinParams,
  response: { status: 200, schema: z.strictObject({ pinned: z.literal(false) }) },
  errors: [...CLUBS_V1_ERRORS],
});

const ShortText = z.string().trim().max(120);

export const updateClubPage = defineEndpoint({
  id: 'updateClubPage',
  module: 'clubs',
  method: 'PATCH',
  path: '/v1/clubs/{id}/page',
  auth: 'user',
  summary: 'Phase 26: edit the page details (club admins).',
  description:
    'Links follow the feed link rules. Changing the faculty coordinator clears its "verified" ' +
    'mark until staff check it again.',
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({
    about: z.string().trim().max(1000).optional(),
    recruiting: z.boolean().optional(),
    howToJoin: z.string().trim().max(1000).nullable().optional(),
    foundedYear: z.int().min(1800).max(2100).nullable().optional(),
    instagramUrl: Https.nullable().optional(),
    websiteUrl: Https.nullable().optional(),
    facultyName: ShortText.min(2).nullable().optional(),
    facultyDepartment: ShortText.nullable().optional(),
    logoUploadId: Uuidv7.nullable()
      .optional()
      .describe(
        'Phase 26 follow-up: a confirmed `club_logo` upload (`POST /v1/clubs/{id}/page-uploads`). ' +
          'Shown once the photo check passes; the old logo (or the generated placeholder) stays ' +
          'until then. Null removes the logo.',
      ),
    coverUploadId: Uuidv7.nullable()
      .optional()
      .describe(
        'Phase 26 follow-up: a confirmed `club_cover` upload. A wide banner (2:1 to 4:1, at least ' +
          '900 px wide, at most 5 MB); shown once the photo check passes. Null removes the cover.',
      ),
  }),
  response: { status: 200, schema: ClubView },
  errors: [...CLUBS_V1_ERRORS, 'LINK_NOT_ALLOWED', 'VALIDATION_FAILED', 'UPLOAD_NOT_UPLOADED'],
});

export const createClubPageUpload = defineEndpoint({
  id: 'createClubPageUpload',
  module: 'clubs',
  method: 'POST',
  path: '/v1/clubs/{id}/page-uploads',
  auth: 'user',
  summary: 'Phase 26 follow-up: an upload for the club logo or cover (club admins).',
  description:
    'Confirm it with `POST /v1/media/uploads/{id}/confirm`; it goes through the same photo check ' +
    'as a club logo, then set it with `PATCH /v1/clubs/{id}/page`. A cover is at most 5 MB and ' +
    'must be a wide banner (2:1 to 4:1, at least 900 px wide); one of another shape is refused ' +
    'after the check.',
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({ purpose: z.enum(['club_logo', 'club_cover']), file: ImageFile }),
  response: { status: 201, schema: UploadTarget },
  errors: [...CLUBS_V1_ERRORS, 'FILE_TOO_LARGE', 'PHOTO_LIMIT_REACHED', 'RATE_LIMITED'],
});

/** Phase 26 (stage E): a handover from a club admin to one of the club's editors. */
export const ClubHandover = z.strictObject({
  handoverId: Uuidv7,
  successor: z.strictObject({ memberId: Uuidv7, firstName: z.string().max(80) }),
  outgoing: z.enum(['editor', 'leave']).describe('What the nominating admin becomes.'),
  status: z.enum(['pending', 'approved', 'rejected', 'cancelled']),
  decisionReason: z.string().max(500).nullable(),
  createdAt: Timestamp,
});

/** A member as their club's admins see them (never an account id or contact detail). */
export const ClubMember = z.strictObject({
  memberId: Uuidv7.describe('The membership (grant) id.'),
  firstName: z.string().max(80),
  role: ClubRole,
  title: z.string().max(60).nullable(),
  expiresAt: Timestamp,
  me: z.boolean(),
});

export const listClubMembers = defineEndpoint({
  id: 'listClubMembers',
  module: 'clubs',
  method: 'GET',
  path: '/v1/clubs/{id}/members',
  auth: 'user',
  summary: 'Phase 26: the members of my club and its open invites (club admins).',
  params: z.strictObject({ id: Uuidv7 }),
  response: {
    status: 200,
    schema: z.strictObject({
      members: z.array(ClubMember).max(20),
      invites: z
        .array(
          z.strictObject({
            inviteId: Uuidv7,
            title: z.string().max(60).nullable(),
            expiresAt: Timestamp,
          }),
        )
        .max(20),
      maxMembers: z.int().min(1),
      handover: ClubHandover.nullable()
        .optional()
        .describe('Phase 26 (stage E): the open handover of this club, if any.'),
    }),
  },
  errors: [...CLUBS_V1_ERRORS],
});

export const createClubInvite = defineEndpoint({
  id: 'createClubInvite',
  module: 'clubs',
  method: 'POST',
  path: '/v1/clubs/{id}/invites',
  auth: 'user',
  summary: 'Phase 26: a one-time code that makes its user an editor (club admins).',
  description:
    'The code is shown once and lasts CLUB_INVITE_DAYS. Whoever uses it must be a verified ' +
    'student of the club’s college and campus. Members plus open invites stay within ' +
    'CLUB_MAX_POSTERS.',
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({ title: z.string().trim().min(1).max(60).optional() }),
  response: {
    status: 201,
    schema: z.strictObject({
      inviteId: Uuidv7,
      code: z.string().regex(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/),
      expiresAt: Timestamp,
    }),
  },
  errors: [...CLUBS_V1_ERRORS, 'CLUB_POSTERS_FULL', 'RATE_LIMITED'],
});

export const revokeClubInvite = defineEndpoint({
  id: 'revokeClubInvite',
  module: 'clubs',
  method: 'DELETE',
  path: '/v1/clubs/{id}/invites/{inviteId}',
  auth: 'user',
  summary: 'Phase 26: cancel an unused invite (club admins).',
  params: z.strictObject({ id: Uuidv7, inviteId: Uuidv7 }),
  response: { status: 200, schema: z.strictObject({ revoked: z.literal(true) }) },
  errors: [...CLUBS_V1_ERRORS],
});

export const redeemClubInvite = defineEndpoint({
  id: 'redeemClubInvite',
  module: 'clubs',
  method: 'POST',
  path: '/v1/club-invites/redeem',
  auth: 'user',
  summary: 'Phase 26: use an invite code; I become an editor of its club.',
  description:
    'A wrong, used, cancelled or expired code is NOT_FOUND (all alike). FORBIDDEN with ' +
    '`details.reason` when I may not join (another campus or college, not verified).',
  body: z.strictObject({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z2-9]{4}-?[A-Z2-9]{4}$/),
  }),
  response: { status: 200, schema: ClubGrant },
  errors: [...CLUBS_V1_ERRORS, 'CONFLICT', 'CLUB_POSTERS_FULL', 'RATE_LIMITED'],
});

export const removeClubMember = defineEndpoint({
  id: 'removeClubMember',
  module: 'clubs',
  method: 'DELETE',
  path: '/v1/clubs/{id}/members/{memberId}',
  auth: 'user',
  summary: 'Phase 26: remove a member (club admins), or leave the club (myself).',
  description: 'The last admin cannot leave or be removed (CONFLICT); hand the club over first.',
  params: z.strictObject({ id: Uuidv7, memberId: Uuidv7 }),
  response: { status: 200, schema: z.strictObject({ removed: z.literal(true) }) },
  errors: [...CLUBS_V1_ERRORS, 'CONFLICT'],
});

export const renewClubMember = defineEndpoint({
  id: 'renewClubMember',
  module: 'clubs',
  method: 'POST',
  path: '/v1/clubs/{id}/members/{memberId}/renew',
  auth: 'user',
  summary: "Phase 26: renew an editor's membership for another CLUB_GRANT_MONTHS (club admins).",
  description: 'Admins renew through the club access renewal (proof and staff review).',
  params: z.strictObject({ id: Uuidv7, memberId: Uuidv7 }),
  response: { status: 200, schema: ClubMember },
  errors: [...CLUBS_V1_ERRORS, 'CONFLICT'],
});

export const nominateClubSuccessor = defineEndpoint({
  id: 'nominateClubSuccessor',
  module: 'clubs',
  method: 'POST',
  path: '/v1/clubs/{id}/handover',
  auth: 'user',
  summary: 'Phase 26: hand the club over to one of its editors (club admins; staff decide).',
  description:
    'The successor must be an editor of this club, verified and still at its campus. One open ' +
    'handover per club (CONFLICT). On approval the successor becomes an admin and I become an ' +
    'editor or leave, as chosen here.',
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({ memberId: Uuidv7, outgoing: z.enum(['editor', 'leave']) }),
  response: { status: 201, schema: ClubHandover },
  errors: [...CLUBS_V1_ERRORS, 'CONFLICT', 'RATE_LIMITED'],
});

export const cancelClubHandover = defineEndpoint({
  id: 'cancelClubHandover',
  module: 'clubs',
  method: 'DELETE',
  path: '/v1/clubs/{id}/handover',
  auth: 'user',
  summary: 'Phase 26: withdraw the open handover (club admins).',
  params: z.strictObject({ id: Uuidv7 }),
  response: { status: 200, schema: z.strictObject({ cancelled: z.literal(true) }) },
  errors: [...CLUBS_V1_ERRORS],
});

export const listClubEvents = defineEndpoint({
  id: 'listClubEvents',
  module: 'clubs',
  method: 'GET',
  path: '/v1/clubs/{id}/events',
  auth: 'user',
  summary: "Phase 26: a club's events (Phase 23 events created for it), upcoming or past.",
  description:
    'Each event still follows the Phase 23 visibility rules; the events flag must be on for me.',
  params: z.strictObject({ id: Uuidv7 }),
  query: z.strictObject({
    ...PageQuery.shape,
    when: z.enum(['upcoming', 'past']).default('upcoming'),
  }),
  response: { status: 200, schema: page(EventCard) },
  errors: [...CLUBS_V1_ERRORS],
});

export const createClubEvent = defineEndpoint({
  id: 'createClubEvent',
  module: 'clubs',
  method: 'POST',
  path: '/v1/clubs/{id}/events',
  auth: 'user',
  summary: 'Phase 26: create a Phase 23 event for my club (club admins and editors).',
  description:
    'I must be an approved Phase 23 host; every event rule applies (checks, review, tiers). The ' +
    'event page names the club, never me. The id is the idempotency key.',
  idempotency: 'body',
  idempotencyField: 'eventId',
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({ eventId: EventId, event: Phase23EventInput }),
  response: { status: 200, schema: EventDetailV2 },
  errors: [
    ...CLUBS_V1_ERRORS,
    'EVENT_HOST_REQUIRED',
    'EVENT_TEXT_REJECTED',
    'FEATURE_RESTRICTED',
    'UPLOAD_NOT_UPLOADED',
    'CONFLICT',
  ],
});

export const clubsEndpoints = [
  listClubs,
  getClub,
  createClubAccessUpload,
  requestClubAccess,
  renewClubAccess,
  getMyClubAccess,
  createClubPostUpload,
  createClubPost,
  updateClubPost,
  deleteClubPost,
  listMyClubPosts,
  getFeed,
  getFeedPost,
  listClubPosts,
  markInterested,
  unmarkInterested,
  listSavedEvents,
  muteClub,
  unmuteClub,
  listMutedClubs,
  likePost,
  unlikePost,
  savePost,
  unsavePost,
  followClub,
  unfollowClub,
  listFollowedClubs,
  getFeedV2,
  getFeedHighlights,
  listClubDirectory,
  getClubTeam,
  setClubNotify,
  pinClubPost,
  unpinClubPost,
  updateClubPage,
  createClubPageUpload,
  listClubMembers,
  createClubInvite,
  revokeClubInvite,
  redeemClubInvite,
  removeClubMember,
  renewClubMember,
  nominateClubSuccessor,
  cancelClubHandover,
  listClubEvents,
  createClubEvent,
];
