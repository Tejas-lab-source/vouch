// @ts-check
import { z } from 'zod';
import { ProfileCard } from '../common/entities.js';
import { Discoverability, SEARCH_LIMITS, SearchRelation } from '../common/search.js';
import { CollegeId, MatchId, PublicUserId, Timestamp, Uuidv7 } from '../common/ids.js';
import { HomeState } from '../catalogs/profile.js';
import { page, PageQuery } from '../common/pagination.js';
import { defineEndpoint } from './endpoint.js';

/**
 * Phase 21: People Search (ADRs 0087 to 0094). The routes under `/v1/search/*`, `/v1/me/search-*`
 * and `/v1/admin/search/*` log no request line, no query string, no body and no validation
 * value (the whole route is sensitive, like Radar and Gossip). No response anywhere carries a
 * count of people.
 */

export const SearchSettings = z.strictObject({
  enabled: z.boolean().describe('False while `search.v1` is off for you.'),
  discoverability: Discoverability.nullable().describe('Null until you have chosen.'),
  promptDue: z
    .boolean()
    .describe('Show the one-time prompt (existing people who have not chosen, not snoozed).'),
  crossCollegeAvailable: z
    .boolean()
    .describe('Whether `all_colleges` currently reaches other colleges (`search.cross_college`).'),
});

export const getSearchSettings = defineEndpoint({
  id: 'getSearchSettings',
  module: 'search',
  method: 'GET',
  path: '/v1/me/search-settings',
  auth: 'user',
  summary: 'Phase 21: who can find you in Search.',
  response: { status: 200, schema: SearchSettings },
});

export const putSearchSettings = defineEndpoint({
  id: 'putSearchSettings',
  module: 'search',
  method: 'PUT',
  path: '/v1/me/search-settings',
  auth: 'user',
  summary: 'Phase 21: choose who can find you in Search (takes effect at once).',
  description:
    'Send `discoverability` to choose, or `snoozePrompt: true` to be asked again later. ' +
    'Idempotent. Refused with `FEATURE_DISABLED` while `search.v1` is off.',
  body: z
    .strictObject({
      discoverability: Discoverability.optional(),
      snoozePrompt: z.literal(true).optional(),
    })
    .refine((b) => b.discoverability !== undefined || b.snoozePrompt === true, {
      message: 'Send discoverability or snoozePrompt.',
    }),
  response: { status: 200, schema: SearchSettings },
  errors: ['FEATURE_DISABLED'],
});

export const SearchFilters = z.strictObject({
  colleges: z
    .array(
      z.strictObject({
        id: CollegeId,
        name: z.string().min(1).max(200),
        shortName: z.string().min(1).max(40).nullable(),
      }),
    )
    .max(2000)
    .describe('Your own college only while `search.cross_college` is off.'),
  years: z.array(z.int().min(2000).max(2100)).max(12),
  crossCollege: z.boolean(),
  limits: z.strictObject({
    nameMinLetters: z.int(),
    minOtherFilters: z.int(),
    pageSize: z.int(),
    maxPages: z.int(),
  }),
});

export const getSearchFilters = defineEndpoint({
  id: 'getSearchFilters',
  module: 'search',
  method: 'GET',
  path: '/v1/search/filters',
  auth: 'user',
  summary: 'Phase 21: what the filter panel offers (colleges, graduation years, limits).',
  description:
    'Courses, interests and states are the Profile v2 catalogs (`GET /v1/catalogs/profile`).',
  response: { status: 200, schema: SearchFilters },
  errors: ['FEATURE_DISABLED', 'FEATURE_RESTRICTED'],
});

const intText = (/** @type {number} */ max) => z.coerce.number().int().min(0).max(max);

export const SearchPeopleQuery = z.strictObject({
  name: z.string().trim().min(1).max(50).optional().describe('At least 3 letters.'),
  collegeId: CollegeId.optional(),
  gradYear: intText(2100).optional(),
  course: intText(10_000).optional().describe('A course id of the Profile v2 catalog.'),
  ageMin: intText(99).optional(),
  ageMax: intText(99).optional(),
  interests: z
    .string()
    .max(35)
    .refine(
      (value) => {
        const parts = value.split(',');
        return (
          parts.length <= SEARCH_LIMITS.interestsMax && parts.every((p) => /^\d{1,5}$/.test(p))
        );
      },
      { message: 'interests must be comma-separated ids' },
    )
    .optional()
    .describe(`Up to ${SEARCH_LIMITS.interestsMax} interest ids, comma-separated.`),
  homeState: HomeState.optional(),
  page: z.coerce.number().int().min(1).max(SEARCH_LIMITS.maxPages).default(1),
});

export const SearchResult = z.strictObject({
  card: ProfileCard.describe(
    'The card the Phase 20 access rule allows you: `view: preview` for a private profile.',
  ),
  relation: SearchRelation,
  matchId: MatchId.nullable().describe('Set when `relation` is `matched` (open the chat).'),
  gradYear: z
    .int()
    .min(2000)
    .max(2100)
    .optional()
    .describe('Shown only for public profiles ("Batch of 2027").'),
});

export const SearchPeopleResponse = z.strictObject({
  results: z.array(SearchResult).max(SEARCH_LIMITS.pageSize),
  hasMore: z.boolean().describe('Whether a second page may exist. Never a count; false on page 2.'),
});

export const searchPeople = defineEndpoint({
  id: 'searchPeople',
  module: 'search',
  method: 'GET',
  path: '/v1/search/people',
  auth: 'user',
  summary: 'Phase 21: find a person by first name and/or filters.',
  description:
    'A search needs a name of at least 3 letters, or at least 2 other filters (the age bounds ' +
    'count as one): otherwise `VALIDATION_FAILED` with a hint. At most 20 results a page and 2 ' +
    'pages. Only people who opted in, who pass every eligibility rule and whose matching fields ' +
    'are visible to you are returned. "No results" looks the same whatever the reason. Ranked by ' +
    'how many filters match, ties in a stable pseudo-random order. 30 searches a day and a ' +
    'per-minute limit: `RATE_LIMITED`. Nothing about the query is stored in readable form.',
  query: SearchPeopleQuery,
  response: { status: 200, schema: SearchPeopleResponse },
  errors: ['FEATURE_DISABLED', 'FEATURE_RESTRICTED', 'RATE_LIMITED', 'VALIDATION_FAILED'],
});

export const likeFromSearch = defineEndpoint({
  id: 'likeFromSearch',
  module: 'search',
  method: 'POST',
  path: '/v1/search/like/{targetId}',
  auth: 'user',
  summary: 'Phase 21: like someone you found in Search.',
  description:
    'Always the same answer, whoever the target is and whatever happens: the like counts only ' +
    'when the person is eligible for your search right now, you are within your like limits and ' +
    'you have not liked them from Search this week; anything else is dropped silently. A like is ' +
    'never announced. When both of you like, it becomes a normal match (chat).',
  idempotency: 'path',
  idempotencyField: 'targetId',
  params: z.strictObject({ targetId: PublicUserId }),
  body: z.strictObject({}),
  response: { status: 200, schema: z.strictObject({ ok: z.literal(true) }) },
  errors: ['FEATURE_DISABLED', 'FEATURE_RESTRICTED', 'RATE_LIMITED'],
});

// --- admin (module `admin`; the anomaly queue) ----------------------------------------------

export const SearchAnomalyKind = z.enum([
  'same_target',
  'blocked_or_passed',
  'variant_burst',
  'limit_hits',
]);

export const SearchAnomalyRow = z.strictObject({
  id: Uuidv7,
  userId: PublicUserId,
  kind: SearchAnomalyKind,
  count: z.int().min(1),
  windowHours: z.int().min(1),
  recentAnomalies: z.int().min(1),
  status: z.enum(['open', 'reviewed']),
  createdAt: Timestamp,
  reviewedAt: Timestamp.nullable(),
});

export const listAdminSearchAnomalies = defineEndpoint({
  id: 'adminListSearchAnomalies',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/search/anomalies',
  auth: 'admin',
  summary: 'Phase 21: searchers whose pattern looked like stalking or scraping (summary only).',
  description:
    'Counts and kinds only. No query, filter or target is shown here; the audited detail view is ' +
    '`GET /v1/admin/search/anomalies/{id}`.',
  query: z.strictObject({
    ...PageQuery.shape,
    status: z.enum(['open', 'reviewed']).default('open'),
  }),
  response: { status: 200, schema: page(SearchAnomalyRow) },
});

export const getAdminSearchAnomaly = defineEndpoint({
  id: 'adminGetSearchAnomaly',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/search/anomalies/{id}',
  auth: 'admin',
  summary: 'Phase 21: the audited detail of one anomaly (admin only).',
  description:
    'Shows the recent search activity of the searcher that is still kept: when, how many filters ' +
    'each time, and which people it narrowed to (public ids). The raw filters are not stored. ' +
    'Opening it is written to the audit log and the personal-data access log.',
  params: z.strictObject({ id: Uuidv7 }),
  response: {
    status: 200,
    schema: z.strictObject({
      anomaly: SearchAnomalyRow,
      activity: z
        .array(
          z.strictObject({
            at: Timestamp,
            filterCount: z.int().min(0).max(8),
            hasName: z.boolean(),
            resolvedTo: z.array(PublicUserId).max(3),
          }),
        )
        .max(200),
    }),
  },
  errors: ['NOT_FOUND'],
});

export const reviewAdminSearchAnomaly = defineEndpoint({
  id: 'adminReviewSearchAnomaly',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/search/anomalies/{id}/review',
  auth: 'admin',
  summary:
    'Phase 21: mark an anomaly reviewed (restrict or lift Search in the restrictions panel).',
  params: z.strictObject({ id: Uuidv7 }),
  idempotency: 'path',
  idempotencyField: 'id',
  body: z.strictObject({ note: z.string().trim().min(1).max(500) }),
  response: { status: 200, schema: SearchAnomalyRow },
  errors: ['NOT_FOUND'],
});

export const searchEndpoints = [
  searchPeople,
  likeFromSearch,
  getSearchFilters,
  getSearchSettings,
  putSearchSettings,
  listAdminSearchAnomalies,
  getAdminSearchAnomaly,
  reviewAdminSearchAnomaly,
];
