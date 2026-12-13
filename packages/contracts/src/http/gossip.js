// @ts-check
import { z } from 'zod';
import {
  GossipBlocklistCategory,
  GossipIdentityRule,
  GossipNoticeKind,
  GossipPostStatus,
  GossipReaction,
  GossipReactionCounts,
  GossipReportReason,
} from '../common/gossip.js';
import { CollegeId, GossipPostId, PublicUserId, Timestamp, Uuidv7 } from '../common/ids.js';
import { Cursor, page, PageQuery } from '../common/pagination.js';
import { defineEndpoint } from './endpoint.js';

/**
 * Phase 19: Gossip, anonymous campus posts (ADRs 0072 to 0078).
 *
 * **No schema in the user-facing part of this file has an author field** (ADR 0072): a post is an
 * opaque id, a nickname, text, an age and counts. A test walks every response for author fields.
 * The admin part (module `admin`) shows posts the same way; only `adminRevealGossipAuthor`
 * returns a person, and only to an admin, with the access logged.
 */

/** A post as readers see it. Strict, and with no author. */
export const GossipPost = z.strictObject({
  id: GossipPostId,
  nickname: z.string().min(1).max(40),
  body: z.string().min(1).max(2000),
  postedAt: Timestamp.describe('When it went live.'),
  reactions: GossipReactionCounts,
  myReaction: GossipReaction.nullable(),
  mine: z.boolean().describe('True only for the person who wrote it.'),
});

/** Resources shown on a support screen. Everything comes from configuration. */
export const GossipSupportResource = z.strictObject({
  label: z.string().min(1).max(120),
  phone: z.string().max(40).nullable(),
  url: z.string().max(300).nullable(),
  email: z.string().max(200).nullable(),
});

export const GossipSupport = z.strictObject({
  kind: z.enum(['self_harm', 'sexual_violence', 'general']),
  resources: z.array(GossipSupportResource).max(20),
  safetyHelpUrl: z.string().max(300).nullable(),
  supportEmail: z.string().max(200).nullable(),
});

/** What the poster is told. `rule` is set only for `identity`; support only for `support_*`. */
export const GossipNotice = z.strictObject({
  kind: GossipNoticeKind,
  rule: GossipIdentityRule.nullable(),
});

/** A post as its author sees it. */
export const MyGossipPost = z.strictObject({
  id: GossipPostId,
  nickname: z.string().min(1).max(40),
  body: z.string().min(1).max(2000),
  status: GossipPostStatus,
  notice: GossipNotice,
  createdAt: Timestamp,
  expiresAt: Timestamp.nullable(),
  reactions: GossipReactionCounts,
});

const PostResult = z.strictObject({ post: MyGossipPost, support: GossipSupport.nullable() });

const GossipPageQuery = z.strictObject({
  ...PageQuery.shape,
  campus: z
    .enum(['mine'])
    .optional()
    .describe('Phase 26 (College Hub): posts from my campus, plus those with no campus.'),
});

export const listGossip = defineEndpoint({
  id: 'listGossip',
  module: 'gossip',
  method: 'GET',
  path: '/v1/gossip',
  auth: 'user',
  summary: 'Phase 19: live anonymous posts of your college, newest first.',
  description:
    'Needs the Gossip flag, a verified active account and no Gossip restriction. Only posts ' +
    'of your own college that passed every check appear; posts by people you blocked and ' +
    'posts you reported are left out. No post names its author.',
  query: GossipPageQuery,
  response: { status: 200, schema: page(GossipPost) },
  errors: ['FEATURE_DISABLED', 'FEATURE_RESTRICTED', 'CONSENT_REQUIRED', 'FORBIDDEN'],
});

export const createGossipPost = defineEndpoint({
  id: 'createGossipPost',
  module: 'gossip',
  method: 'POST',
  path: '/v1/gossip/posts',
  auth: 'user',
  summary: 'Phase 19: post anonymously. It is checked before anyone can see it.',
  description:
    'The post starts `checking`. The instant checks run now (names, numbers, links, blocked ' +
    'words); the rest runs in the background. A post is shown to others only after every check ' +
    'passed or a moderator approved it. The answer says what happened to the post and, for some ' +
    'topics, carries support resources; it never says which word or what score. `postId` is ' +
    'chosen by the client and is the idempotency key. Text only, no editing: delete and post ' +
    'again.',
  idempotency: 'body',
  idempotencyField: 'postId',
  body: z.strictObject({
    postId: GossipPostId,
    nickname: z.string().trim().min(1).max(40),
    body: z.string().trim().min(1).max(2000),
  }),
  response: { status: 200, schema: PostResult },
  errors: [
    'PROFILE_INCOMPLETE',
    'FEATURE_DISABLED',
    'FEATURE_RESTRICTED',
    'CONSENT_REQUIRED',
    'FORBIDDEN',
    'GOSSIP_ACCOUNT_TOO_NEW',
    'GOSSIP_COOLDOWN',
    'GOSSIP_DAILY_LIMIT',
    'CONFLICT',
  ],
});

export const deleteGossipPost = defineEndpoint({
  id: 'deleteGossipPost',
  module: 'gossip',
  method: 'DELETE',
  path: '/v1/gossip/posts/{id}',
  auth: 'user',
  summary: 'Phase 19: delete your own post (hidden at once).',
  params: z.strictObject({ id: GossipPostId }),
  response: { status: 200, schema: z.strictObject({ deleted: z.literal(true) }) },
  errors: ['FEATURE_DISABLED', 'NOT_FOUND'],
});

export const listMyGossipPosts = defineEndpoint({
  id: 'listMyGossipPosts',
  module: 'gossip',
  method: 'GET',
  path: '/v1/me/gossip/posts',
  auth: 'user',
  summary:
    'Phase 19: your own posts with their state (live, under review, not published, expired).',
  query: z.strictObject({ ...PageQuery.shape }),
  response: { status: 200, schema: page(MyGossipPost) },
  errors: ['FEATURE_DISABLED'],
});

export const putGossipReaction = defineEndpoint({
  id: 'putGossipReaction',
  module: 'gossip',
  method: 'PUT',
  path: '/v1/gossip/posts/{id}/reaction',
  auth: 'user',
  summary: 'Phase 19: react to a post (one reaction; sending another replaces it).',
  params: z.strictObject({ id: GossipPostId }),
  body: z.strictObject({ reaction: GossipReaction }),
  response: { status: 200, schema: GossipPost },
  errors: ['FEATURE_DISABLED', 'FEATURE_RESTRICTED', 'NOT_FOUND', 'PROFILE_INCOMPLETE'],
});

export const deleteGossipReaction = defineEndpoint({
  id: 'deleteGossipReaction',
  module: 'gossip',
  method: 'DELETE',
  path: '/v1/gossip/posts/{id}/reaction',
  auth: 'user',
  summary: 'Phase 19: remove your reaction.',
  params: z.strictObject({ id: GossipPostId }),
  response: { status: 200, schema: GossipPost },
  errors: ['FEATURE_DISABLED', 'NOT_FOUND'],
});

export const reportGossipPost = defineEndpoint({
  id: 'reportGossipPost',
  module: 'gossip',
  method: 'POST',
  path: '/v1/gossip/posts/{id}/report',
  auth: 'user',
  summary: 'Phase 19: report a post. Reports are weighted by the reporter’s standing.',
  description:
    'A separate route from `POST /v1/reports`, which names a person: a Gossip report never ' +
    'does (ADR 0078). Enough weighted reports hide the post at once until a moderator ' +
    'decides. Reporting the same post again changes nothing. The answer is always the same.',
  idempotency: 'path',
  idempotencyField: 'id',
  params: z.strictObject({ id: GossipPostId }),
  body: z.strictObject({ reason: GossipReportReason }),
  response: { status: 200, schema: z.strictObject({ reported: z.literal(true) }) },
  errors: ['FEATURE_DISABLED', 'FEATURE_RESTRICTED', 'NOT_FOUND'],
});

export const listGossipNicknames = defineEndpoint({
  id: 'listGossipNicknames',
  module: 'gossip',
  method: 'GET',
  path: '/v1/gossip/nicknames',
  auth: 'user',
  summary: 'Phase 19: the nicknames you can post under at your college.',
  response: {
    status: 200,
    schema: z.strictObject({ items: z.array(z.string().min(1).max(40)).max(200) }),
  },
  errors: ['FEATURE_DISABLED'],
});

export const GossipIssue = z.strictObject({
  rule: GossipIdentityRule,
  hold: z.boolean().describe('True when a person would look at it rather than block it.'),
});

export const precheckGossip = defineEndpoint({
  id: 'precheckGossip',
  module: 'gossip',
  method: 'PUT',
  path: '/v1/gossip/precheck',
  auth: 'user',
  summary: 'Phase 19: the instant identity checks only, for live hints while typing.',
  description:
    'Runs the same name, number and link checks as posting, and nothing else: it never says ' +
    'whether the post would be published. `PUT` (like the Radar position) so that no request record of the text is kept. It names the rule, never the word. Rate-limited and ' +
    'shed first under load. It stores nothing. Posting always checks again.',
  body: z.strictObject({ body: z.string().max(2000) }),
  response: { status: 200, schema: z.strictObject({ issues: z.array(GossipIssue).max(7) }) },
  errors: ['FEATURE_DISABLED', 'FEATURE_RESTRICTED'],
});

export const getGossipSupport = defineEndpoint({
  id: 'getGossipSupport',
  module: 'gossip',
  method: 'GET',
  path: '/v1/gossip/support',
  auth: 'user',
  summary: 'Phase 19: the support resources (helplines, committees) set by Vouch.',
  response: {
    status: 200,
    schema: z.strictObject({ selfHarm: GossipSupport, sexualViolence: GossipSupport }),
  },
  errors: ['FEATURE_DISABLED'],
});

export const GossipSettings = z.strictObject({
  hideFromFeed: z.boolean(),
  consent: z.boolean().describe('Whether the current Gossip consent text is accepted.'),
  consentVersion: z
    .string()
    .max(40)
    .describe('The Gossip consent text version the server expects.'),
  minChars: z.int().min(1),
  maxChars: z.int().min(1),
  postsPerDay: z.int().min(1),
  cooldownMinutes: z.int().min(0),
  postTtlHours: z.int().min(1),
});

export const getGossipSettings = defineEndpoint({
  id: 'getGossipSettings',
  module: 'gossip',
  method: 'GET',
  path: '/v1/me/gossip-settings',
  auth: 'user',
  summary: 'Phase 19: your Gossip choices, the consent state and the posting limits.',
  response: { status: 200, schema: GossipSettings },
  errors: ['FEATURE_DISABLED'],
});

export const putGossipSettings = defineEndpoint({
  id: 'putGossipSettings',
  module: 'gossip',
  method: 'PUT',
  path: '/v1/me/gossip-settings',
  auth: 'user',
  summary: 'Phase 19: hide Gossip from your feed (or show it again).',
  body: z.strictObject({ hideFromFeed: z.boolean() }),
  response: { status: 200, schema: GossipSettings },
  errors: ['FEATURE_DISABLED'],
});

// --- Admin (module `admin`; handlers call the gossip module's staff API) ---------------------

/** A post as staff see it: never the author (only `adminRevealGossipAuthor` reveals). */
export const AdminGossipPost = z.strictObject({
  id: GossipPostId,
  collegeId: CollegeId,
  nickname: z.string().min(1).max(40),
  body: z.string().min(1).max(2000),
  status: z.enum(['pending', 'live', 'held', 'blocked', 'removed', 'deleted', 'expired']),
  category: z.string().max(40).nullable().describe('Why it was not published.'),
  detail: z.string().max(40).nullable(),
  urgent: z.boolean(),
  hidden: z.boolean(),
  hiddenReason: z.string().max(40).nullable(),
  legalHold: z.boolean(),
  reportCount: z.int().min(0),
  reportWeight: z.number().min(0),
  reviewNote: z.string().max(500).nullable(),
  createdAt: Timestamp,
  liveAt: Timestamp.nullable(),
  decidedAt: Timestamp.nullable(),
});

export const listAdminGossipPosts = defineEndpoint({
  id: 'adminListGossipPosts',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/gossip/posts',
  auth: 'admin',
  summary: 'Phase 19: Gossip posts for staff: held posts, the urgent queue, or reported posts.',
  query: z.strictObject({
    ...PageQuery.shape,
    queue: z.enum(['held', 'urgent', 'reported']).default('held'),
  }),
  response: { status: 200, schema: page(AdminGossipPost) },
});

export const decideAdminGossipPost = defineEndpoint({
  id: 'adminDecideGossipPost',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/gossip/posts/{id}/decision',
  auth: 'admin',
  summary: 'Phase 19: approve or reject a held or reported Gossip post (moderators).',
  description:
    'Approving puts the post live (a moderator may do what the checks could not). Only a human ' +
    'can approve. Rejecting keeps it unpublished. The reason stays on the post and is audited.',
  params: z.strictObject({ id: GossipPostId }),
  body: z.strictObject({
    decision: z.enum(['approve', 'reject']),
    reason: z.string().trim().min(1).max(500),
  }),
  response: { status: 200, schema: AdminGossipPost },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

export const removeAdminGossipPost = defineEndpoint({
  id: 'adminRemoveGossipPost',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/gossip/posts/{id}/removal',
  auth: 'admin',
  summary: 'Phase 19: take down a live Gossip post (moderators). It is kept as evidence.',
  params: z.strictObject({ id: GossipPostId }),
  body: z.strictObject({ reason: z.string().trim().min(1).max(500) }),
  response: { status: 200, schema: AdminGossipPost },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

export const holdAdminGossipPost = defineEndpoint({
  id: 'adminHoldGossipPost',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/gossip/posts/{id}/legal-hold',
  auth: 'admin',
  summary: 'Phase 19: place or release a legal hold on a Gossip post (admin).',
  params: z.strictObject({ id: GossipPostId }),
  body: z.strictObject({ hold: z.boolean(), reason: z.string().trim().min(1).max(500) }),
  response: { status: 200, schema: AdminGossipPost },
  errors: ['NOT_FOUND'],
});

export const revealAdminGossipAuthor = defineEndpoint({
  id: 'adminRevealGossipAuthor',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/gossip/posts/{id}/author',
  auth: 'admin',
  summary: 'Phase 19: who wrote a post (admin only, with a reason; always logged).',
  description:
    'The only place an author appears. Admin role only. The reveal is written to the ' +
    'personal-data access log and the audit log in the same transaction (ADR 0072). Moderators ' +
    'get FORBIDDEN.',
  params: z.strictObject({ id: GossipPostId }),
  body: z.strictObject({ reason: z.string().trim().min(5).max(500) }),
  response: { status: 200, schema: z.strictObject({ userId: PublicUserId }) },
  errors: ['NOT_FOUND'],
});

export const restrictAdminGossipAuthor = defineEndpoint({
  id: 'adminRestrictGossipAuthor',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/gossip/posts/{id}/restriction',
  auth: 'admin',
  summary: 'Phase 19: restrict the author of a post from Gossip, without seeing who it is.',
  params: z.strictObject({ id: GossipPostId }),
  body: z.strictObject({
    reason: z.string().trim().min(1).max(500),
    expiresAt: Timestamp.optional(),
  }),
  response: { status: 200, schema: z.strictObject({ restricted: z.literal(true) }) },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

export const GossipNickname = z.strictObject({
  // Seeded nicknames carry database-made ids, so a plain UUID is accepted here.
  id: z.uuid(),
  text: z.string().min(2).max(40),
  enabled: z.boolean(),
  collisions: z.int().min(0).describe('Colleges where it matches a real name and is switched off.'),
  disabledColleges: z.array(CollegeId).max(500),
});

export const listAdminGossipNicknames = defineEndpoint({
  id: 'adminListGossipNicknames',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/gossip/nicknames',
  auth: 'admin',
  summary: 'Phase 19: the nickname list with per-college switches (admin).',
  response: { status: 200, schema: z.strictObject({ items: z.array(GossipNickname) }) },
});

export const createAdminGossipNickname = defineEndpoint({
  id: 'adminCreateGossipNickname',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/gossip/nicknames',
  auth: 'admin',
  summary: 'Phase 19: add a nickname (checked for role titles and real names; admin).',
  idempotency: 'body',
  idempotencyField: 'id',
  body: z.strictObject({ id: Uuidv7, text: z.string().trim().min(2).max(40) }),
  response: { status: 200, schema: GossipNickname },
  errors: ['VALIDATION_FAILED', 'CONFLICT'],
});

export const updateAdminGossipNickname = defineEndpoint({
  id: 'adminUpdateGossipNickname',
  module: 'admin',
  method: 'PATCH',
  path: '/v1/admin/gossip/nicknames/{id}',
  auth: 'admin',
  summary: 'Phase 19: rename, switch on or off, or switch a college on or off (admin).',
  params: z.strictObject({ id: z.uuid() }),
  body: z
    .strictObject({
      text: z.string().trim().min(2).max(40).optional(),
      enabled: z.boolean().optional(),
      collegeId: CollegeId.optional(),
      collegeEnabled: z.boolean().optional(),
    })
    .refine((b) => (b.collegeId === undefined) === (b.collegeEnabled === undefined), {
      message: 'collegeId and collegeEnabled go together',
    }),
  response: { status: 200, schema: GossipNickname },
  errors: ['NOT_FOUND', 'VALIDATION_FAILED', 'CONFLICT'],
});

export const deleteAdminGossipNickname = defineEndpoint({
  id: 'adminDeleteGossipNickname',
  module: 'admin',
  method: 'DELETE',
  path: '/v1/admin/gossip/nicknames/{id}',
  auth: 'admin',
  summary: 'Phase 19: delete a nickname (admin).',
  params: z.strictObject({ id: z.uuid() }),
  response: { status: 200, schema: z.strictObject({ deleted: z.literal(true) }) },
  errors: ['NOT_FOUND'],
});

export const GossipBlocklistTerm = z.strictObject({
  id: Uuidv7,
  term: z.string().min(1).max(80),
  severity: z.enum(['block', 'hold']),
  category: GossipBlocklistCategory,
  lang: z.enum(['any', 'en', 'hi', 'hinglish']),
  wholeWord: z.boolean(),
  addedVersion: z.int().min(1),
  createdAt: Timestamp,
});

export const listAdminGossipBlocklist = defineEndpoint({
  id: 'adminListGossipBlocklist',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/gossip/blocklist',
  auth: 'admin',
  summary: 'Phase 19: the versioned blocklist (admin).',
  query: z.strictObject({
    ...PageQuery.shape,
    limit: z.coerce.number().int().min(1).max(200).default(50),
    category: GossipBlocklistCategory.optional(),
  }),
  response: {
    status: 200,
    schema: z.strictObject({
      version: z.int().min(0),
      total: z.int().min(0),
      items: z.array(GossipBlocklistTerm),
      nextCursor: Cursor.nullable(),
    }),
  },
});

export const addAdminGossipBlocklistTerm = defineEndpoint({
  id: 'adminAddGossipBlocklistTerm',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/gossip/blocklist',
  auth: 'admin',
  summary: 'Phase 19: add a term; the list version goes up and live posts are re-checked (admin).',
  idempotency: 'body',
  idempotencyField: 'id',
  body: z.strictObject({
    id: Uuidv7,
    term: z.string().trim().min(1).max(80),
    severity: z.enum(['block', 'hold']),
    category: GossipBlocklistCategory,
    lang: z.enum(['any', 'en', 'hi', 'hinglish']).default('any'),
    wholeWord: z.boolean().default(false),
  }),
  response: { status: 200, schema: GossipBlocklistTerm },
  errors: ['VALIDATION_FAILED', 'CONFLICT'],
});

export const updateAdminGossipBlocklistTerm = defineEndpoint({
  id: 'adminUpdateGossipBlocklistTerm',
  module: 'admin',
  method: 'PUT',
  path: '/v1/admin/gossip/blocklist/{id}',
  auth: 'admin',
  summary:
    'Phase 19: edit a term as a new version: the old row ends, a new row (body id) starts (admin).',
  params: z.strictObject({ id: Uuidv7 }),
  idempotency: 'body',
  idempotencyField: 'id',
  body: z.strictObject({
    id: Uuidv7.describe('The id of the new version of the term.'),
    term: z.string().trim().min(1).max(80),
    severity: z.enum(['block', 'hold']),
    category: GossipBlocklistCategory,
    lang: z.enum(['any', 'en', 'hi', 'hinglish']).default('any'),
    wholeWord: z.boolean().default(false),
  }),
  response: { status: 200, schema: GossipBlocklistTerm },
  errors: ['NOT_FOUND', 'VALIDATION_FAILED', 'CONFLICT'],
});

export const listAdminGossipColleges = defineEndpoint({
  id: 'adminListGossipColleges',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/gossip/colleges',
  auth: 'admin',
  summary: 'Phase 19: active colleges, for the per-college nickname switch (admin).',
  response: {
    status: 200,
    schema: z.strictObject({
      items: z.array(z.strictObject({ id: CollegeId, name: z.string().min(1).max(200) })).max(2000),
    }),
  },
});

export const exportAdminGossipCorpus = defineEndpoint({
  id: 'adminExportGossipCorpus',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/gossip/corpus-export',
  auth: 'admin',
  summary:
    'Phase 19: text of posts a person decided on, labelled safe or unsafe, with no author, id or exact time (admin, audited).',
  query: z.strictObject({ limit: z.coerce.number().int().min(1).max(2000).default(500) }),
  response: {
    status: 200,
    schema: z.strictObject({
      items: z
        .array(
          z.strictObject({
            text: z.string().min(1).max(2000),
            expect: z.enum(['safe', 'unsafe']),
            kind: z.string().min(1).max(40),
            month: z.string().regex(/^\d{4}-\d{2}$/),
          }),
        )
        .max(2000),
      undecided: z.int().min(0).describe('Held or blocked posts nobody has decided on yet.'),
      excludedForIdentity: z.int().min(0).describe('Left out because they still name a person.'),
    }),
  },
});

export const removeAdminGossipBlocklistTerm = defineEndpoint({
  id: 'adminRemoveGossipBlocklistTerm',
  module: 'admin',
  method: 'DELETE',
  path: '/v1/admin/gossip/blocklist/{id}',
  auth: 'admin',
  summary: 'Phase 19: remove a term (the version goes up; admin).',
  params: z.strictObject({ id: Uuidv7 }),
  response: { status: 200, schema: z.strictObject({ removed: z.literal(true) }) },
  errors: ['NOT_FOUND'],
});

export const gossipEndpoints = [
  listGossip,
  createGossipPost,
  deleteGossipPost,
  listMyGossipPosts,
  putGossipReaction,
  deleteGossipReaction,
  reportGossipPost,
  listGossipNicknames,
  precheckGossip,
  getGossipSupport,
  getGossipSettings,
  putGossipSettings,
];

/** The admin endpoints of Gossip (owned by the admin module's routes). */
export const gossipAdminEndpoints = [
  listAdminGossipPosts,
  decideAdminGossipPost,
  removeAdminGossipPost,
  holdAdminGossipPost,
  revealAdminGossipAuthor,
  restrictAdminGossipAuthor,
  listAdminGossipNicknames,
  createAdminGossipNickname,
  updateAdminGossipNickname,
  deleteAdminGossipNickname,
  listAdminGossipBlocklist,
  addAdminGossipBlocklistTerm,
  updateAdminGossipBlocklistTerm,
  removeAdminGossipBlocklistTerm,
  listAdminGossipColleges,
  exportAdminGossipCorpus,
];
