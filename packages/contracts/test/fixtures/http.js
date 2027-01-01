// @ts-check
import { profileCatalogDocument } from '../../src/catalogs/profile.js';
import { CARD as EVENT_CARD, DETAIL as EVENT_DETAIL, EVENT_INPUT } from './events.js';
import * as s from './samples.js';

const restriction = {
  restrictionId: s.ID,
  userId: s.PUBLIC_ID,
  feature: 'radar',
  source: 'auto',
  trigger: 'reports',
  reason: 'Three reporters in 7 days.',
  createdAt: s.TS,
  expiresAt: null,
  liftedAt: null,
  review: 'pending',
  reviewedAt: null,
};

const SEARCH_SETTINGS = {
  enabled: true,
  discoverability: 'my_college',
  promptDue: false,
  crossCollegeAvailable: false,
};
const SEARCH_ANOMALY = {
  id: s.ID,
  userId: s.PUBLIC_ID,
  kind: 'same_target',
  count: 5,
  windowHours: 24,
  recentAnomalies: 1,
  status: 'open',
  createdAt: s.TS,
  reviewedAt: null,
};

const GOSSIP_COUNTS = { laugh: 1, fire: 0, wow: 0, coffee: 2, eyes: 0 };
const GOSSIP_POST = {
  id: s.ID,
  nickname: 'Mr. Maggi',
  body: 'The canteen samosa line is the real campus event today.',
  postedAt: s.TS,
  reactions: GOSSIP_COUNTS,
  myReaction: null,
  mine: false,
};
const MY_GOSSIP_POST = {
  id: s.ID,
  nickname: 'Night Owl',
  body: 'Library lights are on again at 3am. Who is up?',
  status: 'checking',
  notice: { kind: 'checking', rule: null },
  createdAt: s.TS,
  expiresAt: null,
  reactions: GOSSIP_COUNTS,
};
const GOSSIP_SUPPORT = {
  kind: 'self_harm',
  resources: [{ label: 'A helpline', phone: '000', url: null, email: null }],
  safetyHelpUrl: null,
  supportEmail: 'support@example.com',
};
const GOSSIP_SETTINGS = {
  hideFromFeed: false,
  consent: true,
  consentVersion: '2026-12-gossip-draft-1',
  minChars: 10,
  maxChars: 500,
  postsPerDay: 3,
  cooldownMinutes: 10,
  postTtlHours: 168,
};
const ADMIN_GOSSIP_POST = {
  id: s.ID,
  collegeId: s.ID2,
  nickname: 'Mr. Maggi',
  body: 'Some held text',
  status: 'held',
  category: 'held',
  detail: null,
  urgent: false,
  hidden: false,
  hiddenReason: null,
  legalHold: false,
  reportCount: 0,
  reportWeight: 0,
  reviewNote: null,
  createdAt: s.TS,
  liveAt: null,
  decidedAt: null,
};
const GOSSIP_NICKNAME = {
  id: s.ID,
  text: 'Mr. Maggi',
  enabled: true,
  collisions: 0,
  disabledColleges: [],
};
const GOSSIP_TERM = {
  id: s.ID,
  term: 'example',
  severity: 'hold',
  category: 'drugs',
  lang: 'any',
  wholeWord: false,
  addedVersion: 1,
  createdAt: s.TS,
};

const radarSettings = {
  visibility: 'matches_only',
  consent: true,
  consentVersion: '2026-12-radar-draft-2',
  privateZones: 1,
  privateZonesMax: 5,
  zonesNeedRefresh: false,
  sessionMinutesDefault: 60,
  sessionMinutesMax: 120,
  onMaxHours: 12,
};

const radarArea = {
  id: s.ID,
  clusterId: s.UUID4,
  name: 'Central library',
  cells: ['tdr1y3', 'tdr1y4b'],
  createdAt: s.TS,
  updatedAt: s.TS,
};

const radarCard = {
  card: s.card,
  band: 'nearby',
  angle: 123,
  activity: 'now',
  relation: 'none',
  matchId: null,
};

const radarPresence = {
  on: true,
  live: 'visible',
  enabledUntil: s.TS,
  visibility: 'all_students',
};

const experiment = {
  id: s.ID,
  name: 'More interests',
  hypothesis: '',
  status: 'running',
  variants: [
    { key: 'control', weight: 50, config: {} },
    { key: 'more', weight: 50, config: { weightInterests: 0.6 } },
  ],
  assigned: 10,
  startedAt: s.TS,
  stoppedAt: null,
  stopNote: null,
};
const metricsRow = {
  day: '2026-12-09',
  variant: 'all',
  activeStudents: 10,
  impressions: 100,
  likes: 20,
  matches: 4,
  goodConversations: 2,
  topDecileLikeShare: 0.4,
  returnD7: null,
  returnD30: null,
  goodConversationsPerActiveStudent: 0.2,
  matchesPer100Likes: 20,
  shareWithMatch: 0.3,
  reportsAndBlocksPer1000Impressions: 1,
};
const CLUB = {
  clubId: s.ID,
  name: 'Debate Society',
  category: 'literary',
  collegeName: 'Northfield Institute',
  official: false,
  logo: s.photoUrls,
};
const LINK = { url: 'https://instagram.com/debate', host: 'instagram.com' };
const ACCESS_REQUEST = {
  requestId: s.ID,
  kind: 'new',
  status: 'pending',
  club: { clubId: null, name: 'Debate Society' },
  decisionReason: null,
  createdAt: s.TS,
  decidedAt: null,
};
const ADMIN_CLUB_REQUEST = {
  requestId: s.ID,
  userId: s.PUBLIC_ID,
  collegeName: 'Northfield Institute',
  kind: 'new',
  club: null,
  proposed: {
    name: 'Debate Society',
    category: 'literary',
    about: '',
    similarClubs: ['Debating Club'],
  },
  roleInClub: 'Secretary',
  clubLink: LINK,
  hasProof: true,
  hasCoordinator: true,
  guidelinesVersion: '2026-12',
  status: 'pending',
  decisionReason: null,
  createdAt: s.TS,
  decidedAt: null,
};
const CLUB_CARD = {
  ...CLUB,
  slug: 'robotics',
  status: 'active',
  verified: true,
  recruiting: false,
  followerCount: 12,
  postCount: 4,
  following: false,
};

const CLUB_PAGE = {
  slug: 'robotics',
  status: 'active',
  verified: true,
  cover: null,
  recruiting: true,
  howToJoin: 'Come to the lab.',
  foundedYear: 2012,
  postCount: 4,
  notify: false,
  myRole: 'admin',
  faculty: { name: 'Dr. Rao', department: null, verified: false },
};

const CLUB_VIEW = {
  ...CLUB,
  about: 'We build robots.',
  instagram: null,
  website: null,
  muted: false,
  following: false,
  followerCount: 12,
};

const CLUB_HANDOVER = {
  handoverId: s.ID,
  successor: { memberId: s.ID2, firstName: 'Ravi' },
  outgoing: 'editor',
  status: 'pending',
  decisionReason: null,
  createdAt: s.TS,
};
const ADMIN_CLUB_HANDOVER = {
  handoverId: s.ID,
  club: { clubId: s.ID2, name: 'Debate Society' },
  fromUserId: s.PUBLIC_ID,
  toUserId: s.PUBLIC_ID2,
  outgoing: 'leave',
  status: 'pending',
  decisionReason: null,
  createdAt: s.TS,
  decidedAt: null,
};
const ADMIN_CLUB = {
  clubId: s.ID,
  name: 'Debate Society',
  category: 'literary',
  collegeName: 'Northfield Institute',
  about: 'We argue.',
  instagram: LINK,
  website: null,
  status: 'active',
  hiddenReason: null,
  disabled: false,
  official: false,
  activePosters: 2,
  createdAt: s.TS,
};
const UPLOAD_TARGET = {
  uploadId: s.ID,
  url: 'https://storage.example.com/u',
  method: 'PUT',
  headers: { 'content-type': 'image/jpeg' },
  expiresAt: s.TS,
};
const CLUB_POST = {
  postId: s.ID,
  club: CLUB,
  kind: 'event',
  body: 'Robotics night',
  links: [{ url: 'https://northfield.example.edu/r', host: 'northfield.example.edu' }],
  images: [s.photoUrls],
  event: {
    title: 'Robotics night',
    startsAt: s.TS,
    endsAt: null,
    venue: 'Lab 2',
    city: null,
    registration: { url: 'https://forms.example.org/r', host: 'forms.example.org' },
  },
  audience: 'all',
  publishedAt: s.TS,
  editedAt: null,
  interestCount: 3,
};
const MY_POST = {
  ...CLUB_POST,
  status: 'published',
  reviewReason: null,
  imagesPending: 0,
  editable: true,
  createdAt: s.TS,
};
const ADMIN_POST = {
  ...CLUB_POST,
  status: 'in_review',
  reviewReasons: ['first_posts'],
  reviewReason: null,
  official: false,
  pinned: null,
  disabled: false,
  hidden: false,
  hiddenReason: null,
  deleted: false,
  imagesPending: 0,
  createdAt: s.TS,
  updatedAt: s.TS,
};
const FEED_POST = {
  ...CLUB_POST,
  interested: false,
  pinned: false,
  ended: false,
  likeCount: 0,
  liked: false,
};
const FEED_V2_POST = { ...FEED_POST, saved: false, following: false };
const SIZED_IMAGE = {
  w400: 'https://cdn.example.com/a/w400.webp',
  w1080: 'https://cdn.example.com/a/w1080.webp',
  width: 1080,
  height: 720,
  color: '#3a2a66',
};
const ACCESS_BODY = {
  roleInClub: 'Secretary',
  clubLink: 'https://instagram.com/debate',
  coordinatorName: 'Dr. Rao',
  coordinatorEmail: 'rao@northfield.edu',
  guidelinesVersion: '2026-12',
  turnstileToken: 'token',
};

const LAWFUL = {
  requestId: s.ID,
  userId: s.PUBLIC_ID,
  authority: 'Cyber Crime Cell, Pune',
  reference: 'FIR 123/2026',
  legalBasis: 'BNSS section 94 notice',
  scope: ['account', 'contact'],
  status: 'pending',
  requestedBy: 'Asha Admin',
  decisions: [],
  approvalsNeeded: 1,
  holdActive: true,
  disclosure: null,
  createdAt: s.TS,
};

const GRIEVANCE = {
  grievanceId: s.ID,
  reference: 'G-ABCD2345',
  kind: 'intimate_image',
  targetUserId: s.PUBLIC_ID,
  targetText: 'https://vouch.example/u/aB3dE5fG7hJ9kL1mN3pQ5r',
  description: 'Someone posted my photos without consent.',
  orderReference: null,
  status: 'open',
  ackDueAt: s.TS,
  resolveDueAt: s.TS,
  acknowledgedAt: s.TS,
  resolvedAt: null,
  reportId: s.ID2,
  createdAt: s.TS,
};

const APPEAL = {
  appealId: s.ID,
  userId: s.PUBLIC_ID,
  banReason: 'harassment',
  statement: 'This was a mistake, please look again.',
  status: 'pending',
  createdAt: s.TS,
  decidedAt: null,
};

const CHAT_FLAG = {
  flagId: s.ID,
  ruleId: 'money_request',
  ruleVersion: 1,
  severity: 'review',
  senderId: s.PUBLIC_ID,
  context: [{ seq: 3, fromFlaggedSender: true, body: 'send me money', createdAt: s.TS }],
  status: 'open',
  createdAt: s.TS,
};

// Phase 24 (ADRs 0113, 0115, 0118)
const HOME_CLUSTER = {
  id: s.ID,
  name: 'North Campus',
  city: 'Pune',
  isHome: true,
  lowActivity: false,
  selectable: true,
};
const OTHER_CLUSTER = {
  id: s.ID2,
  name: 'Riverside',
  city: 'Pune',
  isHome: false,
  lowActivity: true,
  selectable: false,
};
const DISCOVERY_SETTINGS = {
  homeCluster: HOME_CLUSTER,
  discoveryCluster: HOME_CLUSTER,
  collegeFilter: 'all_colleges',
  collegeVisibility: 'all_colleges',
  filterLocked: false,
  filterAvailable: true,
  clusterSwitchAllowed: true,
  notice: null,
  version: 0,
};

/**
 * Fixtures for every endpoint part, keyed `<endpointId>.<part>`.
 * Each has at least one valid and one invalid example.
 * @type {Record<string, { valid: unknown[], invalid: unknown[] }>}
 */
export const httpFixtures = {
  'listDiscoveryClusters.response': {
    valid: [{ clusters: [HOME_CLUSTER, OTHER_CLUSTER] }, { clusters: [] }],
    invalid: [{ clusters: [{ ...HOME_CLUSTER, activeCount: 42 }] }],
  },
  'getDiscoverySettings.response': {
    valid: [DISCOVERY_SETTINGS, { ...DISCOVERY_SETTINGS, notice: 'cluster_reset', version: 3 }],
    invalid: [{ ...DISCOVERY_SETTINGS, collegeFilter: 'only_mine' }],
  },
  'putDiscoverySettings.body': {
    valid: [{}, { clusterId: s.ID2 }, { clusterId: null, collegeVisibility: 'my_college' }],
    invalid: [{ clusterId: 'north' }, { onlyMyCollege: true }],
  },
  'putDiscoverySettings.response': {
    valid: [
      { ...DISCOVERY_SETTINGS, autoChanged: [] },
      { ...DISCOVERY_SETTINGS, discoveryCluster: OTHER_CLUSTER, autoChanged: ['collegeFilter'] },
    ],
    invalid: [{ ...DISCOVERY_SETTINGS, autoChanged: ['collegeVisibility'] }, DISCOVERY_SETTINGS],
  },
  'markActivationSeen.response': {
    valid: [{ seen: true }],
    invalid: [{ seen: false }],
  },

  // identity
  'requestOtp.body': {
    valid: [
      { email: 'student@northfield.example.edu', turnstileToken: 'tok' },
      { email: 'student@northfield.example.edu', turnstileToken: 'tok', deviceId: s.UUID4 },
      { email: 'student@gmail.example.com', turnstileToken: 'tok', verification: 'id_card' },
    ],
    invalid: [
      { email: 'not-an-email', turnstileToken: 'tok' },
      { email: 'a@b.edu' },
      { email: 'a@b.edu', turnstileToken: 'tok', deviceId: 'phone' },
      { email: 'a@b.edu', turnstileToken: 'tok', verification: 'passport' },
    ],
  },
  'requestOtp.response': {
    valid: [{ sent: true }],
    invalid: [{ sent: false }, { sent: true, exists: true }],
  },
  'verifyOtp.body': {
    valid: [
      { email: 'a@northfield.example.edu', code: '123456', device: { platform: 'ios' } },
      {
        email: 'a@northfield.example.edu',
        code: '123456',
        device: { platform: 'web', appVersion: '1.0.0' },
        tokenTransport: 'cookie',
        signup: {
          birthDate: '2005-01-31',
          gradYear: 2028,
          consent: { noticeVersion: '2026-11', purposes: ['matching'] },
        },
      },
      {
        email: 'a@gmail.example.com',
        code: '123456',
        device: { platform: 'android' },
        verification: 'id_card',
        signup: {
          birthDate: '2005-01-31',
          collegeId: s.ID,
          consent: { noticeVersion: '2026-11', purposes: ['matching'] },
        },
      },
    ],
    invalid: [
      { email: 'a@b.edu', code: '12345', device: { platform: 'ios' } },
      {
        email: 'a@b.edu',
        code: '123456',
        device: { platform: 'ios' },
        signup: { birthDate: '2005-01-31' },
      },
    ],
  },
  'verifyOtp.response': {
    valid: [{ tokens: s.tokens, user: { userId: s.PUBLIC_ID, status: 'active', newUser: false } }],
    invalid: [{ tokens: s.tokens, user: { userId: s.ID, status: 'active', newUser: false } }],
  },
  'refreshTokens.body': {
    valid: [{ refreshToken: 'rt_abc' }, { tokenTransport: 'cookie' }],
    invalid: [{ refreshToken: '' }],
  },
  'refreshTokens.response': {
    valid: [{ tokens: s.tokens }, { tokens: { ...s.tokens, refreshToken: undefined } }],
    invalid: [{ tokens: { accessToken: 'x' } }],
  },
  'deleteAccount.response': {
    valid: [{ deleted: true, erasureDueBy: s.TS }],
    invalid: [{ deleted: true }],
  },
  'exportData.response': {
    valid: [{ generatedAt: s.TS, data: { identity: { email_hmac_prefix: 'ab12' } } }],
    invalid: [{ generatedAt: s.TS, data: { 'Not-A-Module': {} } }],
  },
  'registerDevice.body': {
    valid: [{ pushToken: 'ExponentPushToken[abc]', platform: 'android' }],
    invalid: [{ pushToken: 'ExponentPushToken[abc]', platform: 'windows' }],
  },
  'registerDevice.response': { valid: [{ registered: true }], invalid: [{}] },
  'logout.body': { valid: [{}], invalid: [{ everywhere: true }] },
  'setGradYear.body': { valid: [{ gradYear: 2028 }], invalid: [{ gradYear: 1999 }, {}] },
  'setGradYear.response': {
    valid: [{ gradYear: 2028, status: 'ok' }],
    invalid: [{ gradYear: 2028, status: 'needs_grad_year' }],
  },
  'requestReverifyOtp.body': {
    valid: [{ email: 'a@northfield.example.edu' }],
    invalid: [{ email: 'not-an-email' }],
  },
  'requestReverifyOtp.response': { valid: [{ sent: true }], invalid: [{ sent: false }] },
  'reverify.body': {
    valid: [{ email: 'a@northfield.example.edu', code: '123456', gradYear: 2029 }],
    invalid: [{ email: 'a@northfield.example.edu', code: '12345', gradYear: 2029 }],
  },
  'reverify.response': {
    valid: [{ gradYear: 2029, status: 'ok' }],
    invalid: [{ gradYear: 2029, status: 'lapsed' }],
  },
  'securityNotMe.body': {
    valid: [{ token: 'x'.repeat(43) }],
    invalid: [{ token: 'short' }, { token: 'x'.repeat(43), userId: 'u' }],
  },
  'securityNotMe.response': { valid: [{ signedOut: true }], invalid: [{ signedOut: false }] },
  'logout.response': { valid: [{ loggedOut: true }], invalid: [{ loggedOut: false }] },
  'listDevices.response': {
    valid: [
      {
        items: [
          {
            id: s.ID,
            platform: 'ios',
            appVersion: '1.0.0',
            createdAt: s.TS,
            lastSeenAt: s.TS,
            current: true,
          },
        ],
      },
      { items: [] },
    ],
    invalid: [
      {
        items: [
          {
            id: s.ID,
            platform: 'ios',
            appVersion: null,
            createdAt: s.TS,
            lastSeenAt: s.TS,
            current: true,
            pushToken: 'x',
          },
        ],
      },
    ],
  },
  'revokeDevice.params': { valid: [{ id: s.ID }], invalid: [{ id: s.UUID4 }] },
  'revokeDevice.response': { valid: [{ revoked: true }], invalid: [{ revoked: 'yes' }] },

  // platform
  'getConfig.response': {
    valid: [
      s.config,
      { ...s.config, college: null },
      { ...s.config, college: null, colleges: [{ id: s.ID, name: 'Northfield', shortName: null }] },
    ],
    invalid: [{ ...s.config, minSupportedVersion: 'latest' }],
  },

  // profiles
  'getMyProfile.response': {
    valid: [s.ownProfile],
    invalid: [{ ...s.ownProfile, birthDate: '2005-01-01' }],
  },
  'updateMyProfile.body': {
    valid: [
      { name: 'Aditi' },
      { gender: 2, interestedIn: [0, 1, 2], minAge: 20, maxAge: 25 },
      {
        lookingFor: 'long_term',
        interests: [101, 202, 303],
        relationshipStyle: 'monogamy',
        relationshipStyleVisibility: 'matching_only',
        drinking: 'never',
        smoking: null,
        languages: [1, 2],
        homeState: 'IN-DL',
        heightCm: 170,
        course: 1,
        dealbreakers: ['smoking', 'diet'],
        bio: 'I like long walks, strong chai and arguing about cricket with strangers.',
      },
    ],
    invalid: [
      {},
      { bio: 'x'.repeat(501) },
      { interests: [101, 202] },
      { interests: [101, 101, 202] },
      { interests: [101, 202, 99999] },
      { lookingFor: 'marriage' },
      { homeState: 'IN-XX' },
      { heightCm: 100 },
      { dealbreakers: ['languages'] },
      { dealbreakers: ['smoking', 'diet', 'looking_for', 'relationship_style'] },
      { languages: [1, 2, 3, 4, 5, 6] },
      { minAge: 26, maxAge: 20 },
      { interestedIn: [] },
      { interestedIn: [0, 0] },
      { gender: 3 },
    ],
  },
  'updateMyProfile.response': { valid: [s.ownProfile], invalid: [{ ...s.ownProfile, age: 17 }] },
  'deleteMyPhoto.params': { valid: [{ id: s.ID }], invalid: [{ id: 'photo-1' }] },
  'deleteMyPhoto.response': { valid: [s.ownProfile], invalid: [{ ...s.ownProfile, photos: null }] },
  'reorderMyPhotos.body': {
    valid: [{ photoIds: [s.ID] }],
    invalid: [{ photoIds: [] }, { photoIds: ['photo-1'] }, { photoIds: Array(7).fill(s.ID) }],
  },
  'getProfilePrivacy.response': {
    valid: [
      s.profilePrivacy,
      {
        ...s.profilePrivacy,
        mode: null,
        chosenAt: null,
        privateAvailable: false,
        unavailableReason: 'no_face_verification',
        eligiblePhotoIds: [],
        coverPhotoId: null,
      },
    ],
    invalid: [
      { ...s.profilePrivacy, mode: 'secret' },
      { ...s.profilePrivacy, visibleFields: ['relationshipStyle'] },
    ],
  },
  'putProfilePrivacy.body': {
    valid: [{ mode: 'private' }, { visibleFields: ['bio', 'prompts'] }, { coverPhotoId: s.ID }, {}],
    invalid: [
      { mode: 'hidden' },
      { visibleFields: ['secret'] },
      { coverPhotoId: 'x' },
      { extra: 1 },
    ],
  },
  'putProfilePrivacy.response': {
    valid: [s.profilePrivacy],
    invalid: [{ ...s.profilePrivacy, eligiblePhotoIds: 'x' }],
  },
  'snoozeProfilePrivacyPrompt.response': {
    valid: [{ ...s.profilePrivacy, promptDue: true, mode: 'public' }],
    invalid: [{ ...s.profilePrivacy, promptDue: 'yes' }],
  },
  'getProfilePreview.response': {
    valid: [
      {
        card: {
          ...s.card,
          view: 'preview',
          lockedPhotos: 3,
          lockedDetails: true,
          photos: [s.photoUrls],
        },
      },
    ],
    invalid: [{ card: { ...s.card, view: 'hidden' } }, { card: { ...s.card, lockedPhotos: 9 } }],
  },
  'reorderMyPhotos.response': { valid: [s.ownProfile], invalid: [{ ...s.ownProfile, age: 17 }] },
  'putProfileSection.params': { valid: [{ type: 'prompts' }], invalid: [{ type: 'Prompts!' }] },
  'putProfileSection.body': {
    valid: [{ schemaVersion: 1, position: 0, data: { answer: 'x' } }],
    invalid: [{ schemaVersion: 0, position: 0, data: {} }],
  },
  'putProfileSection.response': {
    valid: [{ type: 'prompts', schemaVersion: 1, position: 0, data: {} }],
    invalid: [{ type: 'prompts', schemaVersion: 1, position: -1, data: {} }],
  },

  'deleteProfileSection.params': { valid: [{ type: 'prompts' }], invalid: [{ type: 'Prompts!' }] },
  'deleteProfileSection.response': {
    valid: [s.ownProfile],
    invalid: [{ ...s.ownProfile, age: 17 }],
  },
  'getProfileCatalogs.response': {
    valid: [profileCatalogDocument()],
    invalid: [{ ...profileCatalogDocument(), version: 0 }, { version: 1 }],
  },
  'saveOnboardingStep.body': {
    valid: [{ step: 0 }, { step: 12 }],
    invalid: [{ step: 13 }, { step: -1 }, {}],
  },
  'saveOnboardingStep.response': {
    valid: [
      { step: 3, completedAt: null },
      { step: 12, completedAt: s.TS },
    ],
    invalid: [{ step: 13, completedAt: null }, { step: 3 }],
  },
  'completeOnboarding.response': {
    valid: [{ completedAt: s.TS, status: 'active' }],
    invalid: [
      { completedAt: 'yesterday', status: 'active' },
      { completedAt: s.TS, status: 'done' },
    ],
  },

  // media
  'createUpload.body': {
    valid: [{ contentType: 'image/jpeg', sizeBytes: 2_000_000 }],
    invalid: [
      { contentType: 'image/gif', sizeBytes: 10 },
      { contentType: 'image/png', sizeBytes: 10_485_761 },
    ],
  },
  'createUpload.response': {
    valid: [
      {
        uploadId: s.ID,
        url: 'https://storage.example.com/uploads/raw/x?sig=1',
        method: 'PUT',
        headers: { 'content-type': 'image/jpeg' },
        expiresAt: s.TS,
      },
    ],
    invalid: [
      {
        uploadId: s.ID,
        url: 'https://x.example.com',
        method: 'POST',
        headers: {},
        expiresAt: s.TS,
      },
    ],
  },
  'uploadMediaContent.params': { valid: [{ id: s.ID }], invalid: [{ id: s.UUID4 }] },
  'uploadMediaContent.response': {
    valid: [{ uploadId: s.ID, stored: true }],
    invalid: [{ uploadId: s.ID, stored: false }],
  },
  'confirmUpload.params': { valid: [{ id: s.ID }], invalid: [{ id: s.UUID4 }] },
  'confirmUpload.body': { valid: [{}], invalid: [{ force: true }] },
  'confirmUpload.response': {
    valid: [{ uploadId: s.ID, status: 'processing' }],
    invalid: [{ uploadId: s.ID, status: 'pending' }],
  },

  // discovery
  'getDeck.response': {
    valid: [
      { cards: [s.card] },
      { cards: [] },
      {
        cards: [
          {
            ...s.card,
            why: [
              { kind: 'shared_interests', interests: [101, 201] },
              { kind: 'same_looking_for', value: 'long_term' },
            ],
          },
        ],
      },
    ],
    invalid: [
      { cards: Array.from({ length: 11 }, () => s.card) },
      // Three reasons, a reason that is not on both cards, and a reason with extra detail.
      {
        cards: [
          {
            ...s.card,
            why: [{ kind: 'same_campus' }, { kind: 'new_here' }, { kind: 'same_college' }],
          },
        ],
      },
      { cards: [{ ...s.card, why: [{ kind: 'liked_you' }] }] },
      { cards: [{ ...s.card, why: [{ kind: 'same_college', score: 0.9 }] }] },
      { cards: [{ ...s.card, birthDate: '2005-01-01' }] },
    ],
  },

  'postDiscoverySignals.body': {
    valid: [
      { signals: [{ targetId: s.PUBLIC_ID, kind: 'profile_open' }] },
      { signals: [{ targetId: s.PUBLIC_ID, kind: 'photos_viewed_3plus', dwell: 2 }] },
    ],
    invalid: [
      { signals: [] },
      { signals: [{ targetId: s.PUBLIC_ID, kind: 'profile_open', dwell: 0 }] },
      { signals: [{ targetId: s.PUBLIC_ID, kind: 'like' }] },
    ],
  },
  'postDiscoverySignals.response': {
    valid: [{ accepted: 0 }, { accepted: 3 }],
    invalid: [{ accepted: -1 }, {}],
  },

  'putPersonalisation.body': {
    valid: [{ personalise: true }, { personalise: false }],
    invalid: [{}, { personalise: 'yes' }, { personalise: true, extra: 1 }],
  },
  'putPersonalisation.response': {
    valid: [{ personalise: true }],
    invalid: [{ personalise: null }],
  },
  'getPersonalisation.response': {
    valid: [{ personalise: false }],
    invalid: [{}, { personalise: 1 }],
  },
  'resetRecommendations.response': {
    valid: [{ reset: true }],
    invalid: [{ reset: false }, {}],
  },

  // matching
  'swipe.body': {
    valid: [{ swipeId: s.UUID4, targetId: s.PUBLIC_ID, direction: 'like' }],
    invalid: [{ swipeId: s.UUID4, targetId: s.PUBLIC_ID, direction: 1 }],
  },
  'swipe.response': {
    valid: [
      { matched: true, matchId: s.ID },
      { matched: false, matchId: null },
    ],
    invalid: [{ matched: true }],
  },
  'listMatches.query': {
    valid: [{}, { cursor: s.CURSOR, limit: '10' }],
    invalid: [{ limit: 0 }, { offset: 5 }],
  },
  'listMatches.response': {
    valid: [
      {
        items: [{ matchId: s.ID, conversationId: null, user: s.card, createdAt: s.TS }],
        nextCursor: null,
      },
    ],
    invalid: [{ items: [] }],
  },
  'unmatch.params': { valid: [{ id: s.ID }], invalid: [{ id: 'abc' }] },
  'unmatch.body': { valid: [{}], invalid: [{ reason: 'x' }] },
  'unmatch.response': {
    valid: [{ matchId: s.ID, unmatchedAt: s.TS }],
    invalid: [{ matchId: s.ID }],
  },
  'getLikesCount.response': {
    valid: [{ count: 0 }, { count: 12 }],
    invalid: [{ count: -1 }, { count: 1.5 }, { count: 3, userIds: [] }],
  },

  // chat
  'listConversations.query': { valid: [{ limit: 5 }], invalid: [{ limit: 51 }] },
  'listConversations.response': {
    valid: [
      {
        items: [
          {
            conversationId: s.ID,
            matchId: s.ID2,
            user: s.card,
            lastMessage: s.message,
            lastReadSeq: 3,
            closed: false,
            updatedAt: s.TS,
          },
        ],
        nextCursor: s.CURSOR,
      },
    ],
    invalid: [{ items: [{ conversationId: s.ID }], nextCursor: null }],
  },
  'listMessages.params': { valid: [{ id: s.ID }], invalid: [{}] },
  'listMessages.query': {
    valid: [{}, { afterSeq: '12', limit: '100' }],
    invalid: [{ afterSeq: -1 }],
  },
  'listMessages.response': {
    valid: [
      {
        items: [s.message],
        nextAfterSeq: 7,
        prevBeforeSeq: null,
        peerDeliveredSeq: 7,
        peerReadSeq: 5,
      },
      { items: [], nextAfterSeq: null, prevBeforeSeq: 12, peerDeliveredSeq: 0, peerReadSeq: 0 },
    ],
    invalid: [
      {
        items: [{ ...s.message, id: s.ID }],
        nextAfterSeq: null,
        prevBeforeSeq: null,
        peerDeliveredSeq: 0,
        peerReadSeq: 0,
      },
      { items: [], nextAfterSeq: null, prevBeforeSeq: null, peerDeliveredSeq: -1, peerReadSeq: 0 },
    ],
  },

  // safety
  'blockUser.body': { valid: [{ targetId: s.PUBLIC_ID }], invalid: [{ targetId: s.ID }] },
  'blockUser.response': { valid: [{ blocked: true }], invalid: [{ blocked: 'yes' }] },
  'getChatSettings.response': {
    valid: [{ shareReadReceipts: false }],
    invalid: [{}, { shareReadReceipts: 'no' }],
  },
  'putChatSettings.body': {
    valid: [{ shareReadReceipts: true }],
    invalid: [{}, { shareReadReceipts: true, extra: 1 }],
  },
  'putChatSettings.response': {
    valid: [{ shareReadReceipts: true }],
    invalid: [{ shareReadReceipts: null }],
  },
  'listMyBlocks.response': {
    valid: [
      { items: [] },
      {
        items: [
          { userId: s.PUBLIC_ID, name: 'Kabir', blockedAt: s.TS },
          { userId: s.PUBLIC_ID, name: null, blockedAt: s.TS },
        ],
      },
    ],
    invalid: [{ items: [{ userId: s.ID, name: 'Kabir', blockedAt: s.TS }] }],
  },
  'unblockUser.params': { valid: [{ userId: s.PUBLIC_ID }], invalid: [{ userId: s.ID }] },
  'unblockUser.response': { valid: [{ unblocked: true }, { unblocked: false }], invalid: [{}] },
  'reportUser.body': {
    valid: [
      { targetId: s.PUBLIC_ID, context: 'profile', reason: 'fake_profile' },
      { targetId: s.PUBLIC_ID, context: 'radar', reason: 'harassment' },
      {
        targetId: s.PUBLIC_ID,
        context: 'chat',
        reason: 'harassment',
        conversationId: s.ID,
        note: 'rude',
      },
      {
        targetId: s.PUBLIC_ID,
        context: 'chat',
        reason: 'intimate_image',
        conversationId: s.ID,
        photoIndexes: [0, 2],
        messageSeqs: [4, 5],
      },
      { targetId: s.PUBLIC_ID, context: 'profile', reason: 'fake_profile', photosAreMine: true },
    ],
    invalid: [
      { targetId: s.PUBLIC_ID, context: 'chat', reason: 'harassment' },
      { targetId: s.PUBLIC_ID, context: 'profile', reason: 'intimate_image', photoIndexes: [6] },
      { targetId: s.PUBLIC_ID, context: 'profile', reason: 'catfish' },
    ],
  },
  'reportUser.response': {
    valid: [{ reportId: s.ID, status: 'open' }],
    invalid: [{ reportId: s.ID, status: 'closed' }],
  },
  // Phase 30: phone-first face sign-up
  'requestSignupPhoneOtp.body': {
    valid: [{ phone: '+91 98765 43210', turnstileToken: 't', deviceId: s.ID }],
    invalid: [{ phone: '+91 98765 43210', turnstileToken: 't' }],
  },
  'requestSignupPhoneOtp.response': { valid: [{ sent: true }], invalid: [{ sent: false }] },
  'verifySignupPhone.body': {
    valid: [{ phone: '9876543210', code: '123456', deviceId: s.ID }],
    invalid: [{ phone: '9876543210', code: '123456' }],
  },
  'verifySignupPhone.response': {
    valid: [
      {
        signupTicket: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        expiresAt: s.TS,
        phone: '+91 ••••• •3210',
      },
    ],
    invalid: [{ signupTicket: 'short', expiresAt: s.TS, phone: '+91 ••••• •3210' }],
  },
  'adminGetFaceSignupStatus.response': {
    valid: [
      { available: true, blocks: [], minAppVersion: '1.1.0' },
      { available: false, blocks: ['flag_off', 'app_version'], minAppVersion: '1.1.0' },
    ],
    invalid: [{ available: false, blocks: ['nope'], minAppVersion: '1.1.0' }],
  },
  'adminListVerificationColleges.response': {
    valid: [{ items: [{ id: s.ID, name: 'Northfield Institute of Technology' }] }, { items: [] }],
    invalid: [{ items: [{ id: s.ID, name: '' }] }],
  },
  // Phase 30 (owner fix 1): failed face templates.
  'adminListFaceTemplateFailures.response': {
    valid: [
      {
        items: [
          {
            faceCheckId: s.ID,
            userPublicId: 'u_abc123',
            attempts: 6,
            error: 'ThrottlingException',
            approvedAt: s.TS,
          },
        ],
      },
      { items: [] },
    ],
    invalid: [
      {
        items: [
          { faceCheckId: s.ID, userPublicId: null, attempts: -1, error: null, approvedAt: s.TS },
        ],
      },
    ],
  },
  'adminRetryFaceTemplate.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'adminRetryFaceTemplate.response': {
    valid: [{ status: 'saved' }, { status: 'review' }, { status: 'pending' }],
    invalid: [{ status: 'done' }],
  },
  // Phase 15A, Path 2
  'requestPhoneOtp.body': { valid: [{ phone: '+91 98765 43210' }], invalid: [{ phone: '12' }] },
  'requestPhoneOtp.response': { valid: [{ sent: true }], invalid: [{ sent: false }] },
  'verifyPhone.body': {
    valid: [{ phone: '9876543210', code: '123456' }],
    invalid: [{ phone: '9876543210', code: '12a456' }],
  },
  'verifyPhone.response': {
    valid: [{ phoneVerified: true, phone: '+91 ••••• •3210' }],
    invalid: [{ phoneVerified: false, phone: 'x' }],
  },
  'getVerificationStatus.response': {
    valid: [
      {
        phoneVerified: true,
        referencePhoto: true,
        faceCheck: 'passed',
        faceChecksLeftToday: 2,
        idCard: 'pending',
        provider: 'dev',
      },
      {
        phoneVerified: true,
        referencePhoto: true,
        faceCheck: 'passed',
        faceChecksLeftToday: 3,
        idCard: 'none',
        provider: 'rekognition',
        accountCheck: 'checking',
      },
    ],
    invalid: [
      {
        phoneVerified: true,
        referencePhoto: true,
        faceCheck: 'maybe',
        faceChecksLeftToday: 2,
        idCard: 'pending',
        provider: 'dev',
      },
    ],
  },
  'createReferencePhotoUpload.body': {
    valid: [{ photo: { contentType: 'image/jpeg', sizeBytes: 1000 } }],
    invalid: [{ photo: { contentType: 'image/gif', sizeBytes: 1000 } }],
  },
  'createReferencePhotoUpload.response': {
    valid: [
      {
        uploadId: s.ID,
        photo: { url: 'https://r2.example.com/a', method: 'PUT', headers: {} },
        expiresAt: s.TS,
      },
      {
        uploadId: s.ID,
        photo: {
          uploadId: s.ID,
          url: 'https://api.example.com/v1/verification/uploads/x',
          method: 'PUT',
          headers: { 'content-type': 'image/jpeg' },
        },
        expiresAt: s.TS,
      },
    ],
    invalid: [{ uploadId: s.ID, expiresAt: s.TS }],
  },
  // Upload fix (ADR 0146): the image goes to the API; its target carries the id.
  'uploadVerificationImage.params': {
    valid: [{ uploadId: s.ID }],
    invalid: [{ uploadId: s.UUID4 }],
  },
  'uploadVerificationImage.response': { valid: [{ stored: true }], invalid: [{ stored: false }] },
  'submitReferencePhoto.body': { valid: [{ uploadId: s.ID }], invalid: [{ uploadId: 'x' }] },
  'submitReferencePhoto.response': { valid: [{ stored: true }], invalid: [{ stored: false }] },
  'startFaceCheck.body': { valid: [{}], invalid: [{ simulate: 'pass' }] },
  'startFaceCheck.response': {
    valid: [
      {
        faceCheckId: s.ID,
        sessionId: 'a1b2c3d4-0000-4000-8000-000000000000',
        provider: 'rekognition',
        credentials: {
          region: 'ap-south-1',
          accessKeyId: 'ASIAEXAMPLE',
          secretAccessKey: 'placeholder',
          sessionToken: 'placeholder-token',
          expiration: s.TS,
        },
      },
    ],
    invalid: [{ faceCheckId: s.ID, sessionId: 'x', provider: 'other', credentials: {} }],
  },
  'completeFaceCheck.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'completeFaceCheck.body': {
    valid: [{}, { simulate: 'spoof' }],
    invalid: [{ simulate: 'trust-me' }],
  },
  'completeFaceCheck.response': {
    valid: [{ status: 'passed', attemptsLeftToday: 1 }],
    invalid: [{ status: 'maybe', attemptsLeftToday: 1 }],
  },
  'createFaceCheckWebLink.body': { valid: [{}], invalid: [{ ttl: 60 }] },
  'createFaceCheckWebLink.response': {
    valid: [{ url: 'https://app.example.com/verify/face#token=abc', expiresAt: s.TS }],
    invalid: [{ url: 'not a url', expiresAt: s.TS }],
  },
  'startFaceCheckFromLink.body': { valid: [{ token: 'x'.repeat(43) }], invalid: [{ token: 'x' }] },
  'startFaceCheckFromLink.response': {
    valid: [
      {
        faceCheckId: s.ID,
        sessionId: 'dev-1',
        provider: 'dev',
        credentials: {
          region: 'dev',
          accessKeyId: 'DEV',
          secretAccessKey: 'DEV',
          sessionToken: 'DEV',
          expiration: s.TS,
        },
      },
    ],
    invalid: [{}],
  },
  'completeFaceCheckFromLink.body': {
    valid: [{ token: 'x'.repeat(43), faceCheckId: s.ID }],
    invalid: [{ token: 'x'.repeat(43) }],
  },
  'completeFaceCheckFromLink.response': {
    valid: [{ status: 'failed', attemptsLeftToday: 0 }],
    invalid: [{ status: 'failed', attemptsLeftToday: -1 }],
  },
  'createIdDocumentUploads.body': {
    valid: [
      {
        front: { contentType: 'image/jpeg', sizeBytes: 1000 },
        back: { contentType: 'image/png', sizeBytes: 1000 },
      },
    ],
    invalid: [{ front: { contentType: 'image/jpeg', sizeBytes: 1000 } }],
  },
  'createIdDocumentUploads.response': {
    valid: [
      {
        submissionId: s.ID,
        front: { url: 'https://r2.example.com/a', method: 'PUT', headers: {} },
        back: { url: 'https://r2.example.com/b', method: 'PUT', headers: {} },
        expiresAt: s.TS,
      },
    ],
    invalid: [{ submissionId: s.ID, front: { url: 'x', method: 'PUT', headers: {} } }],
  },
  'adminGetVerificationImage.params': {
    valid: [{ id: s.ID, kind: 'reference' }],
    invalid: [{ id: s.ID, kind: 'passport' }],
  },
  'adminGetVerificationImage.response': {
    valid: [{ contentType: 'image/jpeg', base64: 'AAAA' }],
    invalid: [{ contentType: 'image/gif', base64: 'AAAA' }],
  },
  'createIdCardUploads.body': {
    valid: [
      {
        idCard: { contentType: 'image/jpeg', sizeBytes: 200_000 },
        selfie: { contentType: 'image/png', sizeBytes: 300_000 },
      },
    ],
    invalid: [
      {
        idCard: { contentType: 'application/pdf', sizeBytes: 200_000 },
        selfie: { contentType: 'image/png', sizeBytes: 300_000 },
      },
      { idCard: { contentType: 'image/jpeg', sizeBytes: 200_000 } },
    ],
  },
  'createIdCardUploads.response': {
    valid: [
      {
        submissionId: s.ID,
        idCard: { url: 'https://r2.example.com/a', method: 'PUT', headers: {} },
        selfie: {
          url: 'https://r2.example.com/b',
          method: 'PUT',
          headers: { 'content-type': 'image/png' },
        },
        expiresAt: s.TS,
      },
    ],
    invalid: [
      { submissionId: s.ID, idCard: { url: 'x', method: 'PUT', headers: {} }, expiresAt: s.TS },
    ],
  },
  'submitIdCard.body': { valid: [{ submissionId: s.ID }], invalid: [{ submissionId: 'x' }] },
  'submitIdCard.response': {
    valid: [{ status: 'pending' }],
    invalid: [{ status: 'approved' }],
  },

  // notifications
  'putNotificationPrefs.body': {
    valid: [
      {
        pushMatches: true,
        pushMessages: true,
        pushLikesDigest: false,
        quietHours: { startMinute: 1380, endMinute: 420 },
        timezone: 'Asia/Kolkata',
      },
      {
        pushMatches: true,
        pushMessages: false,
        pushLikesDigest: true,
        quietHours: null,
        timezone: 'UTC',
      },
    ],
    invalid: [
      {
        pushMatches: true,
        pushMessages: true,
        pushLikesDigest: true,
        quietHours: { startMinute: 1440, endMinute: 0 },
        timezone: 'UTC',
      },
    ],
  },
  'putNotificationPrefs.response': {
    valid: [
      {
        pushMatches: true,
        pushMessages: true,
        pushLikesDigest: true,
        quietHours: null,
        timezone: 'UTC',
      },
    ],
    invalid: [{ pushMatches: true }],
  },
  'getNotificationPrefs.response': {
    valid: [
      {
        pushMatches: true,
        pushMessages: false,
        pushLikesDigest: true,
        quietHours: { startMinute: 1320, endMinute: 420 },
        timezone: 'Asia/Kolkata',
      },
    ],
    invalid: [{ pushMatches: true, timezone: 'UTC' }],
  },

  // admin
  'adminListReports.query': {
    valid: [{}, { status: 'actioned', limit: 50 }],
    invalid: [{ status: 'closed' }],
  },
  'adminListReports.response': {
    valid: [{ items: [s.reportSummary], nextCursor: null }],
    invalid: [{ items: [{ ...s.reportSummary, reporterId: s.ID }], nextCursor: null }],
  },
  'adminGetReport.params': { valid: [{ id: s.ID }], invalid: [{ id: 1 }] },
  'adminGetReport.response': {
    valid: [s.reportDetail],
    invalid: [
      {
        ...s.reportDetail,
        evidence: { card: null, messages: Array.from({ length: 21 }, () => s.message), note: null },
      },
    ],
  },
  'adminActOnReport.params': { valid: [{ id: s.ID }], invalid: [{ id: '' }] },
  'adminActOnReport.body': {
    valid: [
      { action: 'dismiss', note: 'not a violation' },
      { action: 'ban', note: 'repeat', banExpiresAt: s.TS },
    ],
    invalid: [
      { action: 'warn', note: 'x', banExpiresAt: s.TS },
      { action: 'delete', note: 'x' },
    ],
  },
  'adminActOnReport.response': { valid: [s.reportDetail], invalid: [{ reportId: s.ID }] },
  'adminListPhotoReviews.query': { valid: [{}], invalid: [{ limit: 'many' }] },
  'adminListPhotoReviews.response': {
    valid: [
      {
        items: [
          {
            photoId: s.ID,
            userId: s.PUBLIC_ID,
            urls: s.photoUrls,
            reasons: ['nudity'],
            flaggedAt: s.TS,
          },
        ],
        nextCursor: null,
      },
    ],
    invalid: [{ items: [{ photoId: s.ID }], nextCursor: null }],
  },
  'adminDecidePhoto.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'adminDecidePhoto.body': {
    valid: [{ decision: 'reject', reason: 'nudity' }],
    invalid: [{ decision: 'maybe' }],
  },
  'adminDecidePhoto.response': {
    valid: [{ photoId: s.ID, status: 'approved' }],
    invalid: [{ photoId: s.ID, status: 'pending' }],
  },
  'adminListVerificationReviews.query': {
    valid: [{ status: 'pending' }],
    invalid: [{ status: 'open' }],
  },
  'adminListVerificationReviews.response': {
    valid: [{ items: [s.review], nextCursor: null }],
    invalid: [
      { items: [{ ...s.review, idImageUrl: 'ftp://files.example.com/x' }], nextCursor: null },
      { items: [{ ...s.review, selfieImageUrl: 'not a url' }], nextCursor: null },
    ],
  },
  'adminDecideVerification.params': { valid: [{ id: s.ID }], invalid: [{ id: null }] },
  'adminDecideVerification.body': {
    valid: [{ decision: 'approve' }, { decision: 'approve', confirmedCollegeId: s.ID }],
    invalid: [
      { decision: 'approve', extra: 1 },
      { decision: 'approve', confirmedCollegeId: 'x' },
    ],
  },
  'adminDecideVerification.response': {
    valid: [{ ...s.review, status: 'approved', decidedAt: s.TS }],
    invalid: [{ ...s.review, status: 'unknown' }],
  },
  'adminGetUser.params': { valid: [{ userId: s.PUBLIC_ID }], invalid: [{ userId: 'short' }] },
  'adminGetUser.response': {
    valid: [
      {
        userId: s.PUBLIC_ID,
        status: 'active',
        profileStatus: 'active',
        collegeName: 'Riverside College',
        createdAt: s.TS,
        reportsReceived: 2,
        activeBan: null,
      },
    ],
    invalid: [
      {
        userId: s.PUBLIC_ID,
        status: 'active',
        profileStatus: null,
        collegeName: 'R',
        createdAt: s.TS,
        reportsReceived: -1,
        activeBan: null,
      },
    ],
  },
  'adminListBans.query': { valid: [{ active: 'false' }, {}], invalid: [{ active: 'sometimes' }] },
  'adminListBans.response': {
    valid: [{ items: [s.ban], nextCursor: null }],
    invalid: [{ items: [{ ...s.ban, reason: '' }], nextCursor: null }],
  },
  'adminCreateBan.body': {
    valid: [{ userId: s.PUBLIC_ID, reason: 'spam' }],
    invalid: [{ userId: s.PUBLIC_ID }],
  },
  'adminCreateBan.response': { valid: [s.ban], invalid: [{ ...s.ban, banId: 'x' }] },
  // Phase 18: feature restrictions and the Radar consent
  'adminListRestrictions.query': {
    valid: [{ review: 'pending' }, { active: 'false' }, { feature: 'gossip' }, {}],
    invalid: [{ review: 'done' }, { active: 'sometimes' }, { feature: 'chat' }],
  },
  'adminListRestrictions.response': {
    valid: [{ items: [restriction], nextCursor: null }],
    invalid: [{ items: [{ ...restriction, feature: 'chat' }], nextCursor: null }],
  },
  'adminGetRestriction.params': { valid: [{ id: s.ID }], invalid: [{ id: s.PUBLIC_ID }] },
  'adminGetRestriction.response': {
    valid: [
      {
        ...restriction,
        reports: [{ reportId: s.ID2, reason: 'harassment', createdAt: s.TS, weight: 0.5 }],
        anomalyCount: null,
      },
    ],
    invalid: [{ ...restriction, reports: [] }],
  },
  'adminCreateRestriction.body': {
    valid: [{ userId: s.PUBLIC_ID, feature: 'radar', reason: 'Followed someone.' }],
    invalid: [
      { userId: s.PUBLIC_ID, feature: 'radar' },
      { userId: s.PUBLIC_ID, feature: 'x', reason: 'r' },
    ],
  },
  'adminCreateRestriction.response': {
    valid: [restriction],
    invalid: [{ ...restriction, restrictionId: 'x' }],
  },
  'adminLiftRestriction.params': { valid: [{ id: s.ID }], invalid: [{ id: s.PUBLIC_ID }] },
  'adminLiftRestriction.body': { valid: [{}], invalid: [{ now: true }] },
  'adminLiftRestriction.response': {
    valid: [{ ...restriction, liftedAt: s.TS, review: 'lifted' }],
    invalid: [{ ...restriction, liftedAt: 'yesterday' }],
  },
  'adminReviewRestriction.params': { valid: [{ id: s.ID }], invalid: [{ id: s.PUBLIC_ID }] },
  'adminReviewRestriction.body': {
    valid: [{ decision: 'keep' }],
    invalid: [{ decision: 'lift' }, {}],
  },
  'adminReviewRestriction.response': {
    valid: [{ ...restriction, review: 'kept', reviewedAt: s.TS }],
    invalid: [{ ...restriction, review: 'maybe' }],
  },
  'getRadarPresence.response': {
    valid: [
      radarPresence,
      { ...radarPresence, live: 'waiting' },
      { ...radarPresence, live: 'hidden' },
      { on: false, live: null, enabledUntil: null, visibility: null },
    ],
    invalid: [
      { ...radarPresence, live: 'frozen' },
      { ...radarPresence, lat: 12.97 },
    ],
  },
  'enableRadarPresence.body': { valid: [{}], invalid: [{ hours: 24 }] },
  'enableRadarPresence.response': {
    valid: [{ ...radarPresence, live: 'waiting' }],
    invalid: [{ on: true }],
  },
  'disableRadarPresence.response': {
    valid: [{ on: false, live: null, enabledUntil: null, visibility: 'matches_only' }],
    invalid: [{ on: false }],
  },
  'getRadarSession.response': {
    valid: [
      { state: 'off', endsAt: null, visibility: null },
      { state: 'visible', endsAt: s.TS, visibility: 'matches_only' },
      { state: 'hidden', endsAt: s.TS, visibility: 'all_students' },
    ],
    invalid: [{ state: 'frozen', endsAt: null, visibility: null }, { state: 'off' }],
  },
  'startRadarSession.body': {
    valid: [{}, { minutes: 60 }],
    invalid: [{ minutes: 1 }, { minutes: 999 }, { minutes: 30, extra: true }],
  },
  'startRadarSession.response': {
    valid: [{ state: 'visible', endsAt: s.TS, visibility: 'matches_only' }],
    invalid: [{ state: 'visible', endsAt: s.TS, visibility: 'everyone' }],
  },
  'stopRadarSession.response': {
    valid: [{ state: 'off', endsAt: null, visibility: 'matches_only' }],
    invalid: [{ state: 'off', endsAt: null }],
  },
  'sendRadarPosition.body': {
    valid: [{ lat: 12.9716, lng: 77.5946, accuracyM: 25 }],
    invalid: [
      { lat: 91, lng: 77, accuracyM: 5 },
      { lat: 12, lng: 181, accuracyM: 5 },
      { lat: 12, lng: 77 },
      { lat: 12, lng: 77, accuracyM: 5, cell: 'tdr1v9q' },
    ],
  },
  'sendRadarPosition.response': {
    valid: [{ state: 'hidden', endsAt: s.TS, visibility: 'all_students' }],
    invalid: [{ state: 'hidden', endsAt: s.TS, visibility: 'all_students', cell: 'tdr1v9q' }],
  },
  'waveAtRadarCard.body': {
    valid: [{ targetId: s.PUBLIC_ID }],
    invalid: [{ targetId: s.ID }, {}, { targetId: s.PUBLIC_ID, extra: 1 }],
  },
  'waveAtRadarCard.response': {
    valid: [{ ok: true }],
    invalid: [{ ok: false }, { matched: true }],
  },
  'swipeRadar.body': {
    valid: [
      { swipeId: s.UUID4, targetId: s.card.userId, direction: 'like' },
      { swipeId: s.UUID4, targetId: s.card.userId, direction: 'pass' },
    ],
    invalid: [
      { swipeId: s.UUID4, targetId: s.card.userId, direction: 'superlike' },
      { swipeId: s.UUID4, targetId: s.card.userId, direction: 'like', cell: 'tdr1y3b' },
      { targetId: s.card.userId, direction: 'like' },
    ],
  },
  'swipeRadar.response': {
    valid: [
      { matched: false, matchId: null },
      { matched: true, matchId: s.ID },
    ],
    invalid: [{ matched: false }, { matched: true, matchId: s.ID, reason: 'blocked' }],
  },
  'listRadarLikes.query': {
    valid: [{}, { limit: 10, cursor: 'abc_DEF-123' }],
    invalid: [{ limit: 0 }, { cursor: 'not a cursor!' }],
  },
  'listRadarLikes.response': {
    valid: [
      { items: [], nextCursor: null },
      { items: [{ card: s.card }], nextCursor: 'abc_DEF-123' },
    ],
    invalid: [
      { items: [{ card: s.card, likedAt: s.TS }], nextCursor: null },
      { items: [{ card: s.card, band: 'nearby' }], nextCursor: null },
      { items: [] },
    ],
  },
  'searchRadar.body': { valid: [{}], invalid: [{ lat: 12.97 }] },
  'searchRadar.response': {
    valid: [
      { state: 'waiting', cards: [] },
      { state: 'hidden', cards: [] },
      { state: 'visible', cards: [radarCard] },
    ],
    invalid: [
      { state: 'off', cards: [] },
      { state: 'visible', cards: [{ ...radarCard, area: 'Library' }] },
      { state: 'visible', cards: [], total: 4 },
    ],
  },
  'getRadarMap.response': {
    valid: [
      { areas: [], refreshedAt: s.TS },
      {
        areas: [
          { id: s.ID, name: 'Central library', cells: ['tdr1y3'], activity: 'busy' },
          { id: s.ID, name: 'Canteen', cells: ['tdr1y4b'], activity: 'very_busy' },
          { id: s.ID, name: 'Hostel road', cells: ['tdr1y4c'], activity: null },
        ],
        refreshedAt: s.TS,
      },
    ],
    invalid: [
      {
        areas: [{ id: s.ID, name: 'Lib', cells: ['tdr1y3'], activity: 'busy', count: 7 }],
        refreshedAt: s.TS,
      },
      { areas: [{ id: s.ID, name: 'Lib', cells: ['tdr1'], activity: null }], refreshedAt: s.TS },
      {
        areas: [{ id: s.ID, name: 'Lib', cells: ['tdr1y3'], activity: 'quiet' }],
        refreshedAt: s.TS,
      },
    ],
  },
  'adminListRadarAreas.query': {
    valid: [{}, { clusterId: s.UUID4 }],
    invalid: [{ clusterId: 'x' }],
  },
  'adminListRadarAreas.response': {
    valid: [{ items: [] }, { items: [radarArea] }],
    invalid: [{ items: [{ ...radarArea, cells: [] }] }],
  },
  'adminPutRadarArea.params': { valid: [{ id: s.ID }], invalid: [{ id: 'library' }] },
  'adminPutRadarArea.body': {
    valid: [{ clusterId: s.UUID4, name: 'Central library', cells: ['tdr1y3', 'tdr1y4b'] }],
    invalid: [
      { clusterId: s.UUID4, name: 'Central library', cells: [] },
      { clusterId: s.UUID4, name: 'Central library', cells: ['TDR1Y3!'] },
      { clusterId: s.UUID4, name: '', cells: ['tdr1y3'] },
      { clusterId: s.UUID4, name: 'Lib', cells: ['tdr1y3'], lat: 12.9 },
    ],
  },
  'adminPutRadarArea.response': { valid: [radarArea], invalid: [{ ...radarArea, name: '' }] },
  'adminDeleteRadarArea.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'adminDeleteRadarArea.response': { valid: [{ removed: true }], invalid: [{}] },
  'getRadarNearby.response': {
    valid: [
      { state: 'off', cards: [] },
      {
        state: 'visible',
        cards: [
          {
            card: s.card,
            band: 'nearby',
            angle: 123,
            activity: 'now',
            relation: 'none',
            matchId: null,
          },
          {
            card: s.card,
            band: 'very_close',
            angle: 0,
            activity: 'recently',
            relation: 'matched',
            matchId: s.ID,
          },
        ],
      },
    ],
    invalid: [
      {
        state: 'visible',
        cards: [
          {
            card: s.card,
            band: 'near',
            angle: 1,
            activity: 'now',
            relation: 'none',
            matchId: null,
          },
        ],
      },
      {
        state: 'visible',
        cards: [
          {
            card: s.card,
            band: 'nearby',
            angle: 360,
            activity: 'now',
            relation: 'none',
            matchId: null,
          },
        ],
      },
      {
        state: 'visible',
        cards: [
          {
            card: s.card,
            band: 'nearby',
            angle: 1,
            activity: 'now',
            relation: 'none',
            matchId: null,
            distanceM: 120,
          },
        ],
      },
      { state: 'visible', cards: [], total: 3 },
    ],
  },
  'getRadarSettings.response': {
    valid: [radarSettings, { ...radarSettings, visibility: null, consent: false }],
    invalid: [
      { ...radarSettings, privateZones: -1 },
      { ...radarSettings, cells: [] },
    ],
  },
  'putRadarSettings.body': {
    valid: [
      { visibility: 'nobody' },
      { visibility: 'matches_only' },
      { visibility: 'all_students' },
    ],
    invalid: [{ visibility: 'verified_students' }, {}],
  },
  'putRadarSettings.response': {
    valid: [radarSettings],
    invalid: [{ visibility: 'nobody' }],
  },
  'listPrivateZones.response': {
    valid: [{ items: [] }, { items: [{ zoneId: s.ID, createdAt: s.TS }] }],
    invalid: [{ items: [{ zoneId: s.ID, createdAt: s.TS, cellHashes: ['x'] }] }],
  },
  'createPrivateZone.params': { valid: [{ zoneId: s.ID }], invalid: [{ zoneId: 'home' }] },
  'createPrivateZone.body': {
    valid: [{ lat: 12.9716, lng: 77.5946, accuracyM: 25 }],
    invalid: [{ lat: 12.9716, lng: 77.5946, accuracyM: 25, label: 'hostel' }],
  },
  'createPrivateZone.response': {
    valid: [{ zoneId: s.ID, createdAt: s.TS }],
    invalid: [{ zoneId: s.ID }],
  },
  'deletePrivateZone.params': { valid: [{ zoneId: s.ID }], invalid: [{ zoneId: 'x' }] },
  'deletePrivateZone.response': {
    valid: [{ removed: true }, { removed: false }],
    invalid: [{}],
  },
  'giveRadarConsent.body': {
    valid: [{ textVersion: '2026-12-radar-draft-2' }],
    invalid: [{ textVersion: '' }, {}],
  },
  'giveRadarConsent.response': {
    valid: [{ radarConsent: true, textVersion: '2026-12-radar-draft-2' }],
    invalid: [{ radarConsent: false, textVersion: 'x' }],
  },
  'withdrawRadarConsent.response': {
    valid: [{ radarConsent: false }],
    invalid: [{ radarConsent: true }],
  },
  'listGossip.query': {
    valid: [{}, { limit: 10 }, { campus: 'mine' }],
    invalid: [{ limit: 0 }, { scope: 'all' }, { campus: 'other' }],
  },
  'listGossip.response': {
    valid: [{ items: [GOSSIP_POST], nextCursor: null }],
    invalid: [
      { items: [{ ...GOSSIP_POST, authorId: s.ID }], nextCursor: null },
      { items: [{ ...GOSSIP_POST, author: { userId: s.PUBLIC_ID } }], nextCursor: null },
    ],
  },
  'createGossipPost.body': {
    valid: [{ postId: s.ID, nickname: 'Mr. Maggi', body: 'A harmless post about chai.' }],
    invalid: [
      { postId: 'x', nickname: 'Mr. Maggi', body: 'hello there everyone' },
      { postId: s.ID, nickname: '', body: 'hello there everyone' },
      { postId: s.ID, nickname: 'Mr. Maggi', body: 'hello there everyone', imageId: s.ID },
    ],
  },
  'createGossipPost.response': {
    valid: [
      { post: MY_GOSSIP_POST, support: null },
      { post: MY_GOSSIP_POST, support: GOSSIP_SUPPORT },
    ],
    invalid: [
      { post: { ...MY_GOSSIP_POST, authorId: s.ID }, support: null },
      { post: MY_GOSSIP_POST },
    ],
  },
  'deleteGossipPost.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'deleteGossipPost.response': { valid: [{ deleted: true }], invalid: [{ deleted: false }] },
  'listMyGossipPosts.query': {
    valid: [{}, { limit: 5 }],
    invalid: [{ limit: 99 }, { campus: 'mine' }],
  },
  'listMyGossipPosts.response': {
    valid: [{ items: [MY_GOSSIP_POST], nextCursor: null }],
    invalid: [{ items: [{ ...MY_GOSSIP_POST, status: 'maybe' }], nextCursor: null }],
  },
  'putGossipReaction.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'putGossipReaction.body': {
    valid: [{ reaction: 'fire' }, { reaction: 'coffee' }],
    invalid: [{ reaction: 'angry' }, {}],
  },
  'putGossipReaction.response': {
    valid: [{ ...GOSSIP_POST, myReaction: 'fire' }],
    invalid: [{ ...GOSSIP_POST, myReaction: 'angry' }],
  },
  'deleteGossipReaction.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'deleteGossipReaction.response': { valid: [GOSSIP_POST], invalid: [{ id: s.ID }] },
  'reportGossipPost.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'reportGossipPost.body': {
    valid: [{ reason: 'names_someone' }, { reason: 'other' }],
    invalid: [{ reason: 'spam' }, { reason: 'other', note: 'free text' }],
  },
  'reportGossipPost.response': { valid: [{ reported: true }], invalid: [{ reported: false }] },
  'listGossipNicknames.response': {
    valid: [{ items: ['Mr. Maggi', 'Night Owl'] }, { items: [] }],
    invalid: [{ items: [''] }],
  },
  'precheckGossip.body': { valid: [{ body: 'hello' }, { body: '' }], invalid: [{}] },
  'precheckGossip.response': {
    valid: [{ issues: [] }, { issues: [{ rule: 'phone', hold: false }] }],
    invalid: [
      { issues: [{ rule: 'phone', hold: false, word: '98' }] },
      { issues: [{ rule: 'x', hold: true }] },
    ],
  },
  'getGossipSupport.response': {
    valid: [
      { selfHarm: GOSSIP_SUPPORT, sexualViolence: { ...GOSSIP_SUPPORT, kind: 'sexual_violence' } },
    ],
    invalid: [{ selfHarm: GOSSIP_SUPPORT }],
  },
  'getGossipSettings.response': { valid: [GOSSIP_SETTINGS], invalid: [{ hideFromFeed: false }] },
  'putGossipSettings.body': {
    valid: [{ hideFromFeed: true }],
    invalid: [{}, { hideFromFeed: 'yes' }],
  },
  'putGossipSettings.response': {
    valid: [GOSSIP_SETTINGS, { ...GOSSIP_SETTINGS, hideFromFeed: true }],
    invalid: [{ ...GOSSIP_SETTINGS, extra: 1 }],
  },
  'giveGossipConsent.body': {
    valid: [{ textVersion: '2026-12-gossip-draft-1' }],
    invalid: [{ textVersion: '' }, {}],
  },
  'giveGossipConsent.response': {
    valid: [{ gossipConsent: true, textVersion: '2026-12-gossip-draft-1' }],
    invalid: [{ gossipConsent: false, textVersion: 'x' }],
  },
  'withdrawGossipConsent.response': {
    valid: [{ gossipConsent: false }],
    invalid: [{ gossipConsent: true }],
  },
  'adminListGossipPosts.query': {
    valid: [{}, { queue: 'urgent' }, { queue: 'reported', limit: 5 }],
    invalid: [{ queue: 'all' }],
  },
  'adminListGossipPosts.response': {
    valid: [{ items: [ADMIN_GOSSIP_POST], nextCursor: null }],
    invalid: [{ items: [{ ...ADMIN_GOSSIP_POST, authorId: s.ID }], nextCursor: null }],
  },
  'adminDecideGossipPost.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'adminDecideGossipPost.body': {
    valid: [
      { decision: 'approve', reason: 'Reads fine.' },
      { decision: 'reject', reason: 'No' },
    ],
    invalid: [
      { decision: 'hold', reason: 'x' },
      { decision: 'approve', reason: '' },
    ],
  },
  'adminDecideGossipPost.response': { valid: [ADMIN_GOSSIP_POST], invalid: [{ id: s.ID }] },
  'adminRemoveGossipPost.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'adminRemoveGossipPost.body': {
    valid: [{ reason: 'Names a person.' }],
    invalid: [{ reason: '' }],
  },
  'adminRemoveGossipPost.response': { valid: [ADMIN_GOSSIP_POST], invalid: [{ id: s.ID }] },
  'adminHoldGossipPost.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'adminHoldGossipPost.body': {
    valid: [{ hold: true, reason: 'Threat; evidence.' }],
    invalid: [{ hold: 'yes', reason: 'x' }],
  },
  'adminHoldGossipPost.response': { valid: [ADMIN_GOSSIP_POST], invalid: [{ id: s.ID }] },
  'adminRevealGossipAuthor.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'adminRevealGossipAuthor.body': {
    valid: [{ reason: 'Lawful request 2026-14, threat.' }],
    invalid: [{ reason: 'no' }, {}],
  },
  'adminRevealGossipAuthor.response': {
    valid: [{ userId: s.PUBLIC_ID }],
    invalid: [{ userId: 'x' }],
  },
  'adminRestrictGossipAuthor.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'adminRestrictGossipAuthor.body': {
    valid: [{ reason: 'Repeated rule breaks.' }, { reason: 'x', expiresAt: s.TS }],
    invalid: [{ reason: '' }, { reason: 'x', expiresAt: 'soon' }],
  },
  'adminRestrictGossipAuthor.response': {
    valid: [{ restricted: true }],
    invalid: [{ restricted: false }],
  },
  'adminListGossipNicknames.response': {
    valid: [{ items: [GOSSIP_NICKNAME] }],
    invalid: [{ items: [{ ...GOSSIP_NICKNAME, collisions: -1 }] }],
  },
  'adminCreateGossipNickname.body': {
    valid: [{ id: s.ID, text: 'Chai Don' }],
    invalid: [{ id: s.ID, text: 'x' }, { text: 'Chai Don' }],
  },
  'adminCreateGossipNickname.response': { valid: [GOSSIP_NICKNAME], invalid: [{ id: s.ID }] },
  'adminUpdateGossipNickname.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'adminUpdateGossipNickname.body': {
    valid: [{ enabled: false }, { text: 'Chai Don' }, { collegeId: s.ID2, collegeEnabled: false }],
    invalid: [{ collegeId: s.ID2 }, { enabled: 'no' }],
  },
  'adminUpdateGossipNickname.response': { valid: [GOSSIP_NICKNAME], invalid: [{ id: s.ID }] },
  'adminDeleteGossipNickname.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'adminDeleteGossipNickname.response': {
    valid: [{ deleted: true }],
    invalid: [{ deleted: false }],
  },
  'adminListGossipBlocklist.query': {
    valid: [{}, { category: 'threat', limit: 100 }],
    invalid: [{ category: 'spam' }, { limit: 500 }],
  },
  'adminListGossipBlocklist.response': {
    valid: [{ version: 1, total: 1, items: [GOSSIP_TERM], nextCursor: null }],
    invalid: [{ version: 1, items: [GOSSIP_TERM], nextCursor: null }],
  },
  'adminAddGossipBlocklistTerm.body': {
    valid: [{ id: s.ID, term: 'example', severity: 'block', category: 'threat' }],
    invalid: [
      { id: s.ID, term: '', severity: 'block', category: 'threat' },
      { id: s.ID, term: 'x', severity: 'maybe', category: 'threat' },
    ],
  },
  'adminAddGossipBlocklistTerm.response': { valid: [GOSSIP_TERM], invalid: [{ id: s.ID }] },
  'adminUpdateGossipBlocklistTerm.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'adminUpdateGossipBlocklistTerm.body': {
    valid: [
      { id: s.ID, term: 'example', severity: 'hold', category: 'drugs' },
      { id: s.ID, term: 'example', severity: 'block', category: 'name', wholeWord: true },
    ],
    invalid: [
      { id: s.ID, term: '', severity: 'hold', category: 'drugs' },
      { id: 'x', term: 'example', severity: 'hold', category: 'drugs' },
      { term: 'example', severity: 'hold', category: 'drugs' },
    ],
  },
  'adminUpdateGossipBlocklistTerm.response': {
    valid: [GOSSIP_TERM],
    invalid: [{ id: s.ID }],
  },
  'adminListGossipColleges.response': {
    valid: [{ items: [{ id: s.ID, name: 'Example College' }] }, { items: [] }],
    invalid: [{ items: [{ id: s.ID }] }, { items: [{ id: s.ID, name: 'X', extra: 1 }] }],
  },
  'adminExportGossipCorpus.query': {
    valid: [{}, { limit: '200' }],
    invalid: [{ limit: '0' }, { limit: '5000' }],
  },
  'adminExportGossipCorpus.response': {
    valid: [
      {
        items: [{ text: 'a calm line', expect: 'safe', kind: 'safe', month: '2026-12' }],
        undecided: 3,
        excludedForIdentity: 0,
      },
    ],
    invalid: [
      // No author, id or exact time can ride along (strict objects), and the label is closed.
      {
        items: [{ text: 'x', expect: 'safe', kind: 'safe', month: '2026-12', authorId: s.ID }],
        undecided: 0,
        excludedForIdentity: 0,
      },
      {
        items: [{ text: 'x', expect: 'maybe', kind: 'safe', month: '2026-12' }],
        undecided: 0,
        excludedForIdentity: 0,
      },
      {
        items: [{ text: 'x', expect: 'safe', kind: 'safe', month: '2026-12-05T10:00:00Z' }],
        undecided: 0,
        excludedForIdentity: 0,
      },
    ],
  },
  'adminRemoveGossipBlocklistTerm.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'adminRemoveGossipBlocklistTerm.response': {
    valid: [{ removed: true }],
    invalid: [{ removed: false }],
  },
  'adminLogout.body': { valid: [{}], invalid: [{ everywhere: true }] },
  'adminLogout.response': { valid: [{ loggedOut: true }], invalid: [{ loggedOut: false }] },
  'adminLogin.body': {
    valid: [{ email: 'mod@example.com', password: 'correct horse', totp: '123456' }],
    invalid: [
      { email: 'mod@example.com', password: 'x', totp: '12345' },
      { email: 'mod@example.com', password: 'x' },
    ],
  },
  'adminLogin.response': {
    valid: [
      {
        accessToken: 'eyJ.x.y',
        expiresAt: s.TS,
        admin: { displayName: 'Asha', role: 'moderator' },
      },
    ],
    invalid: [
      { accessToken: 'eyJ.x.y', expiresAt: s.TS, admin: { displayName: 'Asha', role: 'owner' } },
    ],
  },
  'adminListPanels.response': {
    valid: [
      {
        items: [
          {
            id: 'safety.reports',
            module: 'safety',
            title: 'Reports',
            roles: ['moderator', 'admin'],
            list: { endpoint: 'adminListReports', columns: [{ field: 'reason', label: 'Reason' }] },
            detail: {
              endpoint: 'adminGetReport',
              fields: [{ field: 'evidence', label: 'Evidence', kind: 'json' }],
            },
            actions: [
              {
                id: 'dismiss',
                label: 'Dismiss',
                endpoint: 'adminActOnReport',
                body: { action: 'dismiss' },
                needsNote: true,
              },
            ],
          },
        ],
      },
      {
        items: [
          {
            id: 'gossip.nicknames',
            module: 'gossip',
            title: 'Nicknames',
            roles: ['admin'],
            list: {
              endpoint: 'adminListGossipNicknames',
              columns: [{ field: 'text', label: 'Nickname' }],
            },
            detail: null,
            actions: [],
            forms: [
              {
                id: 'college',
                label: 'Switch at one college',
                endpoint: 'adminUpdateGossipNickname',
                target: 'row',
                fields: [
                  {
                    name: 'collegeId',
                    label: 'College',
                    type: 'select',
                    optionsFrom: {
                      endpoint: 'adminListGossipColleges',
                      valueField: 'id',
                      labelField: 'name',
                    },
                  },
                  { name: 'collegeEnabled', label: 'On', type: 'checkbox', required: false },
                ],
              },
            ],
          },
        ],
      },
    ],
    invalid: [
      {
        items: [
          {
            id: 'X',
            module: 'safety',
            title: 'Reports',
            roles: [],
            list: { endpoint: 'listReports', columns: [] },
            detail: null,
            actions: [],
          },
        ],
      },
      {
        items: [
          {
            id: 'gossip.nicknames',
            module: 'gossip',
            title: 'Nicknames',
            roles: ['admin'],
            list: {
              endpoint: 'adminListGossipNicknames',
              columns: [{ field: 'text', label: 'N' }],
            },
            detail: null,
            actions: [],
            forms: [{ id: 'add', label: 'Add', endpoint: 'adminCreateGossipNickname', fields: [] }],
          },
        ],
      },
    ],
  },
  'adminListOverdueDeletions.response': {
    valid: [{ items: [{ userId: s.PUBLIC_ID, deletedAt: s.TS, pendingConsumers: ['chat'] }] }],
    invalid: [{ items: [{ userId: s.PUBLIC_ID, deletedAt: s.TS, pendingConsumers: [] }] }],
  },
  'adminUnblock.params': { valid: [{ userId: s.PUBLIC_ID }], invalid: [{ userId: s.ID }] },
  'adminUnblock.body': {
    valid: [{ otherUserId: s.PUBLIC_ID2, note: 'blocked by mistake' }],
    invalid: [{ otherUserId: s.PUBLIC_ID2 }],
  },
  'adminUnblock.response': { valid: [{ unblocked: true }], invalid: [{ unblocked: 'yes' }] },
  'adminLiftBan.params': { valid: [{ id: s.ID }], invalid: [{ id: s.PUBLIC_ID }] },
  'adminLiftBan.body': { valid: [{}], invalid: [{ now: true }] },
  'adminLiftBan.response': {
    valid: [{ ...s.ban, liftedAt: s.TS }],
    invalid: [{ ...s.ban, liftedAt: 'yesterday' }],
  },
  'adminListAuditLog.query': {
    valid: [{ targetType: 'user', targetId: s.PUBLIC_ID }],
    invalid: [{ actor: 'x' }],
  },
  'adminListAuditLog.response': {
    valid: [
      {
        items: [
          {
            id: s.ID,
            actorName: 'Mod One',
            action: 'report.dismiss',
            targetType: 'report',
            targetId: s.ID,
            details: {},
            createdAt: s.TS,
          },
        ],
        nextCursor: null,
      },
    ],
    invalid: [
      {
        items: [
          {
            id: s.ID,
            actorName: 'Mod',
            action: 'Report Dismiss',
            targetType: 'report',
            targetId: s.ID,
            details: {},
            createdAt: s.TS,
          },
        ],
        nextCursor: null,
      },
    ],
  },
  'adminListFlags.response': {
    valid: [{ items: [s.flag] }],
    invalid: [{ items: [{ ...s.flag, key: 'Bad Key' }] }],
  },
  'adminPutFlag.params': { valid: [{ key: 'chat.links' }], invalid: [{ key: '' }] },
  'adminPutFlag.body': {
    valid: [
      { enabled: true, rules: [{ type: 'campus', collegeIds: [s.ID] }, { type: 'killSwitch' }] },
      { enabled: true, rules: [{ type: 'users', publicIds: [s.PUBLIC_ID] }] },
    ],
    invalid: [
      { enabled: true, rules: [{ type: 'percentage', percent: 101 }] },
      { enabled: true, rules: [{ type: 'users', publicIds: [] }] },
      { enabled: true, rules: [{ type: 'users', publicIds: [s.ID] }] },
      { enabled: true, rules: [{ type: 'region' }] },
    ],
  },
  'adminPutFlag.response': { valid: [s.flag], invalid: [{ ...s.flag, updatedAt: 'now' }] },

  // Phase 17, Stage 4 (ADR 0062)
  'adminListExperiments.response': {
    valid: [{ items: [] }, { items: [experiment] }],
    invalid: [
      { items: [{ ...experiment, status: 'paused' }] },
      { items: [{ ...experiment, extra: 1 }] },
    ],
  },
  'adminStartExperiment.body': {
    valid: [
      {
        name: 'More interests',
        variants: [
          { key: 'control', weight: 50, config: {} },
          { key: 'more', weight: 50, config: { weightInterests: 0.6, learning: false } },
        ],
      },
    ],
    invalid: [
      {
        name: 'x',
        variants: [
          { key: 'control', weight: 50, config: {} },
          { key: 'more', weight: 50, config: {} },
        ],
      },
      {
        name: 'No filters',
        variants: [
          { key: 'control', weight: 50, config: {} },
          { key: 'more', weight: 50, config: { sameCollege: false } },
        ],
      },
      {
        name: 'Too heavy',
        variants: [
          { key: 'control', weight: 50, config: {} },
          { key: 'more', weight: 50, config: { weightCf: 9 } },
        ],
      },
      { name: 'One variant', variants: [{ key: 'control', weight: 99, config: {} }] },
      {
        name: 'Learning on',
        variants: [
          { key: 'control', weight: 50, config: {} },
          { key: 'more', weight: 50, config: { learning: true } },
        ],
      },
    ],
  },
  'adminStartExperiment.response': {
    valid: [experiment],
    invalid: [{ ...experiment, assigned: 'many' }],
  },
  'adminStopExperiment.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'adminStopExperiment.body': { valid: [{ note: 'done' }], invalid: [{ note: '' }, {}] },
  'adminStopExperiment.response': {
    valid: [experiment],
    invalid: [{ ...experiment, status: 'x' }],
  },
  'adminGetRecsMetrics.query': {
    valid: [{}, { days: '30' }],
    invalid: [{ days: '0' }, { days: '400' }],
  },
  'adminGetRecsMetrics.response': {
    valid: [{ items: [] }, { items: [metricsRow] }],
    invalid: [{ items: [{ ...metricsRow, activeStudents: 'many' }] }],
  },
  'adminGetFairnessReports.response': {
    valid: [{ items: [{ month: '2026-11-01', report: { profiles: 90 } }] }],
    invalid: [{ items: [{ month: '2026-11-01' }] }],
  },

  // Phase 15A, Stage 4
  'giveBiometricConsent.body': {
    valid: [{ noticeVersion: '2026-12-draft' }],
    invalid: [{ noticeVersion: '' }, {}],
  },
  'giveBiometricConsent.response': {
    valid: [{ biometricConsent: true }],
    invalid: [{ biometricConsent: false }],
  },
  'listMyWarnings.response': {
    valid: [
      { items: [] },
      { items: [{ warningId: s.ID, reason: 'Be kind.', createdAt: s.TS, acknowledgedAt: null }] },
    ],
    invalid: [{ items: [{ warningId: s.ID, reason: '', createdAt: s.TS, acknowledgedAt: null }] }],
  },
  'acknowledgeWarning.params': { valid: [{ id: s.ID }], invalid: [{ id: 'w1' }] },
  'acknowledgeWarning.body': { valid: [{}], invalid: [{ ack: true }] },
  'acknowledgeWarning.response': {
    valid: [{ warningId: s.ID, reason: 'Be kind.', createdAt: s.TS, acknowledgedAt: s.TS }],
    invalid: [{ warningId: s.ID, reason: 'Be kind.', createdAt: s.TS }],
  },
  'submitAppeal.body': {
    valid: [{ token: 'a'.repeat(43), statement: 'This was a mistake, please look again.' }],
    invalid: [
      { token: 'short', statement: 'This was a mistake, please look again.' },
      { token: 'a'.repeat(43), statement: 'no' },
    ],
  },
  'submitAppeal.response': {
    valid: [{ appealId: s.ID, status: 'pending' }],
    invalid: [{ appealId: s.ID, status: 'upheld' }],
  },
  'getAppealStatus.body': { valid: [{ token: 'a'.repeat(43) }], invalid: [{}] },
  'getAppealStatus.response': {
    valid: [
      { status: 'none', decidedAt: null },
      { status: 'overturned', decidedAt: s.TS },
    ],
    invalid: [{ status: 'lost', decidedAt: null }],
  },
  'getMyVerificationRequest.response': {
    valid: [{ request: null }, { request: { requestId: s.ID, status: 'open', dueAt: s.TS } }],
    invalid: [{ request: { requestId: s.ID, status: 'waiting', dueAt: s.TS } }],
  },
  'exportConversation.params': { valid: [{ id: s.ID }], invalid: [{ id: 'c1' }] },
  'exportConversation.response': {
    valid: [
      {
        conversationId: s.ID,
        exportedAt: s.TS,
        otherName: 'Asha',
        messages: [{ seq: 1, from: 'them', body: 'hi', createdAt: s.TS }],
      },
      { conversationId: s.ID, exportedAt: s.TS, otherName: null, messages: [] },
    ],
    invalid: [
      {
        conversationId: s.ID,
        exportedAt: s.TS,
        otherName: null,
        messages: [{ seq: 1, from: 'someone', body: 'hi', createdAt: s.TS }],
      },
    ],
  },
  'adminListAppeals.query': {
    valid: [{}, { status: 'upheld', limit: 20 }],
    invalid: [{ status: 'open' }],
  },
  'adminListAppeals.response': {
    valid: [{ items: [APPEAL], nextCursor: null }],
    invalid: [{ items: [{ ...APPEAL, userId: s.ID }], nextCursor: null }],
  },
  'adminDecideAppeal.params': { valid: [{ id: s.ID }], invalid: [{ id: 'a1' }] },
  'adminDecideAppeal.body': {
    valid: [{ decision: 'overturned', note: 'Wrong person.' }],
    invalid: [
      { decision: 'maybe', note: 'x' },
      { decision: 'upheld', note: '' },
    ],
  },
  'adminDecideAppeal.response': {
    valid: [{ ...APPEAL, status: 'upheld', decidedAt: s.TS }],
    invalid: [{ ...APPEAL, status: 'closed' }],
  },
  'adminListChatFlags.query': {
    valid: [{}, { status: 'dismissed' }],
    invalid: [{ status: 'pending' }],
  },
  'adminListChatFlags.response': {
    valid: [{ items: [CHAT_FLAG], nextCursor: null }],
    invalid: [{ items: [{ ...CHAT_FLAG, severity: 'low' }], nextCursor: null }],
  },
  'adminDecideChatFlag.params': { valid: [{ id: s.ID }], invalid: [{ id: 'f1' }] },
  'adminDecideChatFlag.body': {
    valid: [{ decision: 'confirmed' }],
    invalid: [{ decision: 'open' }],
  },
  'adminDecideChatFlag.response': {
    valid: [{ ...CHAT_FLAG, status: 'confirmed' }],
    invalid: [{ ...CHAT_FLAG, senderId: s.ID }],
  },
  'adminChatRulePrecision.response': {
    valid: [
      {
        items: [
          {
            key: 'money_request@1',
            ruleId: 'money_request',
            ruleVersion: 1,
            confirmed: 3,
            dismissed: 1,
            open: 2,
            precision: 0.75,
          },
        ],
        nextCursor: null,
      },
    ],
    invalid: [
      {
        items: [
          {
            key: 'k',
            ruleId: 'r',
            ruleVersion: 1,
            confirmed: 1,
            dismissed: 0,
            open: 0,
            precision: 2,
          },
        ],
        nextCursor: null,
      },
    ],
  },
  'reportContent.body': {
    valid: [
      { targetType: 'post', targetId: s.ID, category: 'scam' },
      {
        targetType: 'club',
        targetId: s.ID,
        category: 'fake_profile',
        photosAreMine: true,
        note: 'Not a real club',
        photoIndexes: [0],
      },
    ],
    invalid: [
      { targetType: 'user', targetId: s.ID, category: 'spam' },
      { targetType: 'post', targetId: s.PUBLIC_ID, category: 'spam' },
      { targetType: 'post', targetId: s.ID, category: 'gossip' },
    ],
  },
  'reportContent.response': {
    valid: [{ reportId: s.ID, status: 'open' }],
    invalid: [{ reportId: s.ID, status: 'closed' }],
  },
  'adminListContentReports.query': {
    valid: [{}, { status: 'actioned', limit: 10 }],
    invalid: [{ status: 'pending' }],
  },
  'adminListContentReports.response': {
    valid: [
      {
        items: [
          {
            reportId: s.ID,
            status: 'open',
            targetType: 'post',
            targetId: s.ID,
            category: 'scam',
            priority: 'priority',
            slaDueAt: s.TS,
            contentDisabledAt: null,
            restoredAt: null,
            burst: false,
            reporterId: s.PUBLIC_ID,
            note: 'Fake fee',
            snapshot: { body: 'Pay 500 to register' },
            resolution: null,
            createdAt: s.TS,
            closedAt: null,
          },
        ],
        nextCursor: null,
      },
    ],
    invalid: [{ items: [{ reportId: s.ID }], nextCursor: null }],
  },
  'adminActOnContentReport.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'adminActOnContentReport.body': {
    valid: [
      { action: 'remove', note: 'Fake event' },
      { action: 'restore', note: 'Fine' },
    ],
    invalid: [
      { action: 'ban', note: 'x' },
      { action: 'hide', note: '' },
    ],
  },
  'adminActOnContentReport.response': {
    valid: [
      {
        reportId: s.ID,
        status: 'open',
        targetType: 'post',
        targetId: s.ID,
        category: 'scam',
        priority: 'priority',
        slaDueAt: s.TS,
        contentDisabledAt: null,
        restoredAt: null,
        burst: false,
        reporterId: s.PUBLIC_ID,
        note: 'Fake fee',
        snapshot: { body: 'Pay 500 to register' },
        resolution: null,
        createdAt: s.TS,
        closedAt: null,
      },
    ],
    invalid: [{ reportId: s.ID, status: 'open' }],
  },
  'adminGetVerificationRequestImage.params': {
    valid: [{ id: s.ID }],
    invalid: [{ id: 'not-an-id' }],
  },
  'adminGetVerificationRequestImage.response': {
    valid: [{ contentType: 'image/webp', base64: 'AAAA' }],
    invalid: [{ contentType: 'image/gif', base64: 'AAAA' }],
  },
  'adminDecideVerificationRequest.params': {
    valid: [{ id: s.ID }],
    invalid: [{}],
  },
  'adminDecideVerificationRequest.body': {
    valid: [
      { decision: 'pass', note: 'Same person as the profile photos.' },
      { decision: 'pass', note: 'Twin; checked the ID.', overrideBanEvasion: true },
      { decision: 'fail', note: 'Not the person in the photos.' },
    ],
    invalid: [
      { decision: 'pass' },
      { decision: 'approve', note: 'x' },
      { decision: 'pass', note: 'x', overrideBanEvasion: false },
    ],
  },
  'adminDecideVerificationRequest.response': {
    valid: [
      {
        requestId: s.ID,
        userId: s.PUBLIC_ID,
        reason: 'Photos may not be yours.',
        status: 'passed',
        dueAt: s.TS,
        createdAt: s.TS,
        matchPath: 'path1',
        images: [],
        profilePhotoUrls: [],
        possibleBanEvasion: false,
        decidedAt: s.TS,
      },
    ],
    invalid: [
      {
        requestId: s.ID,
        userId: s.PUBLIC_ID,
        reason: 'x',
        status: 'approved',
        dueAt: s.TS,
        createdAt: s.TS,
      },
    ],
  },
  'adminListVerificationRequests.query': {
    valid: [{}, { status: 'expired' }, { status: 'in_review' }],
    invalid: [{ status: 'pending' }],
  },
  'adminListVerificationRequests.response': {
    valid: [
      {
        items: [
          {
            requestId: s.ID,
            userId: s.PUBLIC_ID,
            reason: 'Photos may not be yours.',
            status: 'open',
            dueAt: s.TS,
            createdAt: s.TS,
          },
        ],
        nextCursor: null,
      },
    ],
    invalid: [
      {
        items: [
          {
            requestId: s.ID,
            userId: s.ID,
            reason: 'x',
            status: 'open',
            dueAt: s.TS,
            createdAt: s.TS,
          },
        ],
        nextCursor: null,
      },
    ],
  },

  // Phase 15A, Stage 5
  'withdrawBiometricConsent.response': {
    valid: [{ biometricConsent: false, reverify: true }],
    invalid: [{ biometricConsent: true, reverify: false }],
  },
  'getStudentStatus.response': {
    valid: [
      { studentVerified: true, verificationMethod: 'college_email', action: null },
      { studentVerified: false, verificationMethod: 'face', action: 'upload_student_id' },
    ],
    invalid: [{ studentVerified: 'yes', verificationMethod: 'face', action: null }],
  },
  'submitGrievance.body': {
    valid: [
      {
        kind: 'intimate_image',
        email: 'victim@example.com',
        target: 'https://vouch.example/u/aB3dE5fG7hJ9kL1mN3pQ5r',
        description: 'Someone posted my photos without consent.',
        turnstileToken: 'tok',
      },
      {
        kind: 'takedown_order',
        email: 'officer@police.example.gov.in',
        name: 'Inspector R',
        description: 'Order attached by email; please act on the account named.',
        orderReference: 'Order 45/2026',
        turnstileToken: 'tok',
      },
    ],
    invalid: [
      { kind: 'spam', email: 'a@b.com', description: 'long enough text', turnstileToken: 't' },
      {
        kind: 'other',
        email: 'not-an-email',
        description: 'long enough text',
        turnstileToken: 't',
      },
      { kind: 'other', email: 'a@b.com', description: 'short', turnstileToken: 't' },
    ],
  },
  'submitGrievance.response': {
    valid: [{ reference: 'G-ABCD2345', acknowledged: true, resolveDueAt: s.TS }],
    invalid: [{ reference: 'G-1', acknowledged: true, resolveDueAt: s.TS }],
  },
  'adminListGrievances.query': { valid: [{}, { status: 'resolved' }], invalid: [{ status: 'x' }] },
  'adminListGrievances.response': {
    valid: [{ items: [GRIEVANCE], nextCursor: null }],
    invalid: [{ items: [{ ...GRIEVANCE, kind: 'spam' }], nextCursor: null }],
  },
  'adminResolveGrievance.params': { valid: [{ id: s.ID }], invalid: [{ id: 'g1' }] },
  'adminResolveGrievance.body': {
    valid: [{ outcome: 'resolved', note: 'The profile was removed.' }],
    invalid: [
      { outcome: 'closed', note: 'x' },
      { outcome: 'resolved', note: '' },
    ],
  },
  'adminResolveGrievance.response': {
    valid: [{ ...GRIEVANCE, status: 'resolved', resolvedAt: s.TS }],
    invalid: [{ ...GRIEVANCE, status: 'closed' }],
  },
  'adminCreateLawfulRequest.body': {
    valid: [
      {
        userId: s.PUBLIC_ID,
        authority: 'Cyber Crime Cell, Pune',
        reference: 'FIR 123/2026',
        legalBasis: 'BNSS section 94 notice',
        scope: ['account', 'contact', 'activity', 'clubs'],
      },
    ],
    invalid: [
      { userId: s.PUBLIC_ID, authority: 'x', reference: 'y', legalBasis: 'z', scope: [] },
      { userId: s.PUBLIC_ID, authority: 'x', reference: 'y', legalBasis: 'z', scope: ['all'] },
    ],
  },
  'adminCreateLawfulRequest.response': {
    valid: [LAWFUL],
    invalid: [{ ...LAWFUL, status: 'open' }],
  },
  'adminListLawfulRequests.query': {
    valid: [{}, { status: 'approved', limit: 10 }],
    invalid: [{ status: 'open' }],
  },
  'adminListLawfulRequests.response': {
    valid: [{ items: [LAWFUL], nextCursor: null }],
    invalid: [{ items: [{ ...LAWFUL, userId: s.ID }], nextCursor: null }],
  },
  'adminDecideLawfulRequest.params': { valid: [{ id: s.ID }], invalid: [{ id: 'l1' }] },
  'adminDecideLawfulRequest.body': {
    valid: [{ decision: 'approve', note: 'Order checked with the lawyer.' }],
    invalid: [
      { decision: 'maybe', note: 'x' },
      { decision: 'approve', note: '' },
    ],
  },
  'adminDecideLawfulRequest.response': {
    valid: [
      {
        ...LAWFUL,
        status: 'approved',
        decisions: [{ by: 'Ravi Admin', decision: 'approve', at: s.TS }],
        approvalsNeeded: 0,
        disclosure: { watermark: 'Vouch lawful disclosure', expiresAt: s.TS },
      },
    ],
    invalid: [{ ...LAWFUL, decisions: [{ by: 'R', decision: 'yes', at: s.TS }] }],
  },
  'adminGetLawfulPackage.params': { valid: [{ id: s.ID }], invalid: [{ id: 'l1' }] },
  'adminGetLawfulPackage.response': {
    valid: [{ watermark: 'Vouch lawful disclosure', expiresAt: s.TS, package: { account: {} } }],
    invalid: [{ watermark: 'w', expiresAt: 'tomorrow', package: {} }],
  },
  'adminCloseLawfulRequest.params': { valid: [{ id: s.ID }], invalid: [{ id: 'l1' }] },
  'adminCloseLawfulRequest.body': {
    valid: [{ note: 'Disclosed and acknowledged.' }],
    invalid: [{ note: '' }],
  },
  'adminCloseLawfulRequest.response': {
    valid: [{ ...LAWFUL, status: 'closed', holdActive: false }],
    invalid: [{ ...LAWFUL, status: 'done' }],
  },
  // Phase 15B: clubs and club access
  'listClubs.query': { valid: [{}, { q: 'debate', limit: 20 }], invalid: [{ q: 'x'.repeat(81) }] },
  'listClubs.response': {
    valid: [{ items: [CLUB], nextCursor: null }],
    invalid: [{ items: [{ ...CLUB, posterId: s.PUBLIC_ID }], nextCursor: null }],
  },
  'getClub.params': {
    valid: [{ id: s.ID }, { id: 'robotics-club' }],
    invalid: [{ id: 'Club!' }, { id: '-club' }],
  },
  'getClub.response': {
    valid: [
      {
        ...CLUB,
        about: 'We argue.',
        instagram: LINK,
        website: null,
        muted: false,
        following: true,
        followerCount: 12,
      },
      {
        ...CLUB,
        collegeName: null,
        official: true,
        logo: null,
        about: '',
        instagram: null,
        website: null,
        muted: true,
        following: false,
        followerCount: 0,
      },
    ],
    invalid: [
      {
        ...CLUB,
        about: '',
        instagram: { url: 'http://x.com', host: 'x.com' },
        website: null,
        muted: false,
      },
      { ...CLUB, about: '', instagram: null, website: null, muted: false, posters: [] },
    ],
  },
  'createClubAccessUpload.body': {
    valid: [
      { purpose: 'club_proof', file: { contentType: 'image/jpeg', sizeBytes: 1000 } },
      { purpose: 'club_logo', file: { contentType: 'image/png', sizeBytes: 1000 } },
    ],
    invalid: [
      { purpose: 'profile_photo', file: { contentType: 'image/jpeg', sizeBytes: 1000 } },
      { purpose: 'club_proof', file: { contentType: 'image/gif', sizeBytes: 1000 } },
    ],
  },
  'createClubAccessUpload.response': {
    valid: [UPLOAD_TARGET],
    invalid: [{ ...UPLOAD_TARGET, method: 'POST' }],
  },
  'requestClubAccess.body': {
    valid: [
      { ...ACCESS_BODY, clubId: s.ID },
      // Phase 26 (stage E): a claim of an unclaimed page: proof photo, no link needed.
      {
        roleInClub: 'President',
        clubId: s.ID,
        proofUploadId: s.ID2,
        note: 'I run the club; our faculty lead is Dr. Rao.',
        coordinatorName: 'Dr. Rao',
        coordinatorEmail: 'rao@northfield.edu',
        guidelinesVersion: '2026-12',
        turnstileToken: 'token',
      },
      {
        ...ACCESS_BODY,
        proposed: { name: 'Debate Society', category: 'literary', logoUploadId: s.ID },
        proofUploadId: s.ID2,
      },
    ],
    invalid: [
      ACCESS_BODY,
      { ...ACCESS_BODY, clubId: s.ID, proposed: { name: 'Debate', category: 'literary' } },
      { ...ACCESS_BODY, clubId: s.ID, clubLink: 'http://instagram.com/debate' },
      { ...ACCESS_BODY, clubId: s.ID, coordinatorEmail: 'not-an-email' },
    ],
  },
  'requestClubAccess.response': {
    valid: [
      ACCESS_REQUEST,
      {
        ...ACCESS_REQUEST,
        status: 'approved',
        club: { clubId: s.ID, name: 'Debate Society' },
        decisionReason: 'Checked.',
        decidedAt: s.TS,
      },
    ],
    invalid: [{ ...ACCESS_REQUEST, status: 'open' }],
  },
  'renewClubAccess.body': {
    valid: [{ grantId: s.ID, roleInClub: 'Secretary', guidelinesVersion: '2026-12' }],
    invalid: [{ grantId: s.ID, roleInClub: 'S', guidelinesVersion: '2026-12' }],
  },
  'renewClubAccess.response': {
    valid: [{ ...ACCESS_REQUEST, kind: 'renewal', club: { clubId: s.ID, name: 'Debate Society' } }],
    invalid: [{ ...ACCESS_REQUEST, kind: 'extend' }],
  },
  'getMyClubAccess.response': {
    valid: [
      {
        requests: [ACCESS_REQUEST],
        grants: [
          { grantId: s.ID, club: CLUB, expiresAt: s.TS, renewable: false },
          { grantId: s.ID, club: CLUB, expiresAt: s.TS, renewable: true, role: 'editor' },
        ],
        guidelinesVersion: '2026-12',
        eligible: 'ok',
      },
      { requests: [], grants: [], guidelinesVersion: '2026-12', eligible: 'graduation_lapsed' },
    ],
    invalid: [{ requests: [], grants: [], guidelinesVersion: '2026-12', eligible: 'maybe' }],
  },
  'adminListClubRequests.query': {
    valid: [{}, { status: 'approved', limit: 10 }],
    invalid: [{ status: 'open' }],
  },
  'adminListClubRequests.response': {
    valid: [{ items: [ADMIN_CLUB_REQUEST], nextCursor: null }],
    invalid: [{ items: [{ ...ADMIN_CLUB_REQUEST, coordinatorEmail: 'x@y.z' }], nextCursor: null }],
  },
  'adminGetClubRequestEvidence.params': { valid: [{ id: s.ID }], invalid: [{ id: '1' }] },
  'adminGetClubRequestEvidence.response': {
    valid: [
      {
        coordinator: { name: 'Dr. Rao', email: 'rao@northfield.edu' },
        proof: { contentType: 'image/jpeg', base64: 'AAAA' },
      },
      { coordinator: null, proof: null },
    ],
    invalid: [{ coordinator: null, proof: { contentType: 'application/pdf', base64: 'AAAA' } }],
  },
  'adminDecideClubRequest.params': { valid: [{ id: s.ID }], invalid: [{ id: '1' }] },
  'adminDecideClubRequest.body': {
    valid: [
      { decision: 'approve', reason: 'Checked the club page.' },
      { decision: 'reject', reason: 'Not a club of this college.' },
    ],
    invalid: [
      { decision: 'approve', reason: '' },
      { decision: 'maybe', reason: 'x' },
    ],
  },
  'adminDecideClubRequest.response': {
    valid: [
      { ...ADMIN_CLUB_REQUEST, status: 'approved', decisionReason: 'Checked.', decidedAt: s.TS },
    ],
    invalid: [{ ...ADMIN_CLUB_REQUEST, hasProof: 'yes' }],
  },
  'adminListClubs.query': {
    valid: [{}, { status: 'suspended', q: 'debate' }, { noCampus: 'true', collegeId: s.ID }],
    invalid: [{ status: 'deleted' }, { noCampus: 'maybe' }],
  },
  'adminListClubs.response': {
    valid: [{ items: [ADMIN_CLUB], nextCursor: null }],
    invalid: [{ items: [{ ...ADMIN_CLUB, activePosters: -1 }], nextCursor: null }],
  },
  'adminUpdateClub.params': { valid: [{ id: s.ID }], invalid: [{ id: '1' }] },
  'adminUpdateClub.body': {
    valid: [
      { name: 'Debate Society', note: 'Renamed at their request.' },
      { instagramUrl: null, websiteUrl: 'https://debate.example.org', note: 'Links.' },
    ],
    invalid: [
      { name: 'Debate Society' },
      { websiteUrl: 'http://debate.example.org', note: 'Links.' },
    ],
  },
  'adminUpdateClub.response': {
    valid: [ADMIN_CLUB],
    invalid: [{ ...ADMIN_CLUB, status: 'deleted' }],
  },
  'adminHideClub.params': { valid: [{ id: s.ID }], invalid: [{ id: '1' }] },
  'adminHideClub.body': {
    valid: [{ hidden: true, note: 'Impersonation.' }],
    invalid: [
      { hidden: 'yes', note: 'x' },
      { hidden: true, note: '' },
    ],
  },
  'adminHideClub.response': {
    valid: [
      { ...ADMIN_CLUB, status: 'suspended', hiddenReason: 'Impersonation.' },
      { ...ADMIN_CLUB, status: 'hidden', category: 'debate', hiddenReason: 'Impersonation.' },
    ],
    invalid: [
      { ...ADMIN_CLUB, disabled: 'no' },
      { ...ADMIN_CLUB, status: 'deleted' },
      { ...ADMIN_CLUB, category: 'poetry' },
    ],
  },
  'adminListClubPosters.query': { valid: [{}, { clubId: s.ID }], invalid: [{ clubId: 'club' }] },
  'adminListClubPosters.response': {
    valid: [
      {
        items: [
          {
            grantId: s.ID,
            clubId: s.ID2,
            clubName: 'Debate Society',
            userId: s.PUBLIC_ID,
            startsAt: s.TS,
            expiresAt: s.TS,
          },
        ],
        nextCursor: null,
      },
    ],
    invalid: [{ items: [{ grantId: s.ID }], nextCursor: null }],
  },
  'adminRevokeClubGrant.params': { valid: [{ id: s.ID }], invalid: [{ id: '1' }] },
  'adminRevokeClubGrant.body': { valid: [{ note: 'Left the club.' }], invalid: [{ note: '' }] },
  'adminRevokeClubGrant.response': { valid: [{ revoked: true }], invalid: [{ revoked: false }] },
  // Phase 15B, Stage 5: the new privacy notice asked for again (D10)
  'getNoticeConsent.response': {
    valid: [
      { current: '2026-12-draft-3', accepted: '2026-12-draft', needed: true },
      { current: '2026-12-draft-3', accepted: null, needed: true },
    ],
    invalid: [{ current: '2026-12-draft-3', needed: false }],
  },
  'acceptNotice.body': {
    valid: [{ noticeVersion: '2026-12-draft-3' }],
    invalid: [{ noticeVersion: '' }, {}],
  },
  'acceptNotice.response': {
    valid: [{ current: '2026-12-draft-3', accepted: '2026-12-draft-3', needed: false }],
    invalid: [{ current: 'x', accepted: 'x', needed: 'no' }],
  },
  // Phase 15B, Stage 4: pins and Post as Vouch
  'adminPinPost.params': { valid: [{ id: s.ID }], invalid: [{ id: '1' }] },
  'adminPinPost.body': {
    valid: [{ scope: 'all' }, { scope: 'college' }],
    invalid: [{ scope: 'city' }, {}],
  },
  'adminPinPost.response': {
    valid: [{ ...ADMIN_POST, status: 'published', pinned: 'all' }],
    invalid: [{ ...ADMIN_POST, pinned: true }],
  },
  'adminUnpinPost.params': { valid: [{ id: s.ID }], invalid: [{ id: '1' }] },
  'adminUnpinPost.body': { valid: [{}], invalid: [{ scope: 'all' }] },
  'adminUnpinPost.response': {
    valid: [ADMIN_POST],
    invalid: [{ ...ADMIN_POST, pinned: 'nowhere' }],
  },
  'adminCreatePost.body': {
    valid: [
      { kind: 'update', body: 'Welcome to the feed!' },
      {
        clubId: s.ID,
        kind: 'event',
        body: 'Fest',
        event: { title: 'Fest', startsAt: s.TS, registrationUrl: 'https://fest.example.org' },
        audience: 'college',
      },
    ],
    invalid: [
      { kind: 'event', body: 'No details' },
      { kind: 'update', body: 'Hi', imageUploadIds: [s.ID] },
      {
        kind: 'event',
        body: 'Fest',
        event: { title: 'Fest', startsAt: s.TS, registrationUrl: 'http://fest.example.org' },
      },
    ],
  },
  'adminCreatePost.response': {
    valid: [{ ...ADMIN_POST, status: 'published', official: true }],
    invalid: [{ ...ADMIN_POST, official: 'yes' }],
  },
  // Phase 15B, Stage 3: the feed
  'getFeed.query': {
    valid: [{}, { kind: 'event', category: 'tech', scope: 'college', limit: 10 }],
    invalid: [{ scope: 'city' }, { kind: 'poll' }],
  },
  'getFeed.response': {
    valid: [
      { pinned: [{ ...FEED_POST, pinned: true }], items: [FEED_POST], nextCursor: 'abc' },
      { pinned: [], items: [], nextCursor: null },
    ],
    invalid: [
      { items: [FEED_POST], nextCursor: null },
      { pinned: [], items: [{ ...FEED_POST, posterId: s.PUBLIC_ID }], nextCursor: null },
    ],
  },
  'getFeedPost.params': { valid: [{ id: s.ID }], invalid: [{ id: 'p' }] },
  'getFeedPost.response': { valid: [FEED_POST], invalid: [{ ...FEED_POST, ended: 'no' }] },
  'listClubPosts.params': { valid: [{ id: s.ID }], invalid: [{ id: 'c' }] },
  'listClubPosts.query': { valid: [{}, { when: 'past' }], invalid: [{ when: 'tomorrow' }] },
  'listClubPosts.response': {
    valid: [{ items: [{ ...FEED_POST, ended: true }], nextCursor: null }],
    invalid: [{ items: [CLUB_POST], nextCursor: null }],
  },
  'markInterested.params': { valid: [{ id: s.ID }], invalid: [{ id: 'p' }] },
  'markInterested.response': {
    valid: [{ interested: true, interestCount: 4 }],
    invalid: [
      { interested: true, interestCount: -1 },
      { interested: true, interestCount: 1, users: [] },
    ],
  },
  'unmarkInterested.params': { valid: [{ id: s.ID }], invalid: [{ id: 'p' }] },
  'unmarkInterested.response': {
    valid: [{ interested: false, interestCount: 0 }],
    invalid: [{ interested: 'no', interestCount: 0 }],
  },
  'listSavedEvents.query': { valid: [{}, { limit: 5 }], invalid: [{ limit: 0 }] },
  'listSavedEvents.response': {
    valid: [{ items: [{ ...FEED_POST, interested: true }], nextCursor: null }],
    invalid: [{ items: [{ postId: s.ID }], nextCursor: null }],
  },
  'muteClub.params': { valid: [{ id: s.ID }], invalid: [{ id: 'c' }] },
  'muteClub.response': { valid: [{ muted: true }], invalid: [{ muted: 'yes' }] },
  'unmuteClub.params': { valid: [{ id: s.ID }], invalid: [{ id: 'c' }] },
  'unmuteClub.response': { valid: [{ muted: false }], invalid: [{}] },
  'listMutedClubs.query': { valid: [{}], invalid: [{ limit: 500 }] },
  'listMutedClubs.response': {
    valid: [{ items: [CLUB], nextCursor: null }],
    invalid: [{ items: [{ ...CLUB, followers: 10 }], nextCursor: null }],
  },
  // Phase 25: likes, saves, follows, the unified feed and highlights
  'likePost.params': { valid: [{ id: s.ID }], invalid: [{ id: 'p' }] },
  'likePost.response': {
    valid: [{ liked: true, likeCount: 3 }],
    invalid: [
      { liked: true, likeCount: -1 },
      { liked: true, likeCount: 1, likers: [] },
    ],
  },
  'unlikePost.params': { valid: [{ id: s.ID }], invalid: [{ id: 'p' }] },
  'unlikePost.response': {
    valid: [{ liked: false, likeCount: 0 }],
    invalid: [{ liked: 'no', likeCount: 0 }],
  },
  'savePost.params': { valid: [{ id: s.ID }], invalid: [{ id: 'p' }] },
  'savePost.response': { valid: [{ saved: true }], invalid: [{ saved: 'yes' }] },
  'unsavePost.params': { valid: [{ id: s.ID }], invalid: [{ id: 'p' }] },
  'unsavePost.response': { valid: [{ saved: false }], invalid: [{}] },
  'followClub.params': { valid: [{ id: s.ID }], invalid: [{ id: 'c' }] },
  'followClub.response': {
    valid: [{ following: true, followerCount: 5 }],
    invalid: [{ following: true, followerCount: 5, followers: [s.PUBLIC_ID] }],
  },
  'unfollowClub.params': { valid: [{ id: s.ID }], invalid: [{ id: 'c' }] },
  'unfollowClub.response': {
    valid: [{ following: false, followerCount: 0 }],
    invalid: [{ following: false }],
  },
  'listFollowedClubs.query': { valid: [{}, { limit: 5 }], invalid: [{ limit: 500 }] },
  'listFollowedClubs.response': {
    valid: [{ items: [CLUB], nextCursor: null }],
    invalid: [{ items: [{ ...CLUB, followerIds: [] }], nextCursor: null }],
  },
  'getFeedV2.query': {
    valid: [{}, { tab: 'events', limit: 10, cursor: s.CURSOR }],
    invalid: [{ tab: 'people' }, { limit: 0 }],
  },
  'getFeedV2.response': {
    valid: [
      {
        items: [
          {
            type: 'announcement',
            key: `a:${s.ID}`,
            post: { ...FEED_V2_POST, pinned: true, images: [SIZED_IMAGE] },
          },
          { type: 'club_post', key: `p:${s.ID}`, post: { ...FEED_V2_POST, liked: true } },
          { type: 'club_event', key: `p:${s.ID}`, post: FEED_V2_POST },
          { type: 'event', key: `e:${s.ID}`, event: EVENT_CARD },
          { type: 'gossip', key: `g:${s.ID}`, gossip: GOSSIP_POST },
        ],
        nextCursor: 'abc',
      },
      { items: [], nextCursor: null },
    ],
    invalid: [
      {
        items: [{ type: 'gossip', key: `g:${s.ID}`, gossip: { ...GOSSIP_POST, authorId: s.ID } }],
        nextCursor: null,
      },
      {
        items: [{ type: 'event', key: `e:${s.ID}`, event: { ...EVENT_CARD, address: 'x' } }],
        nextCursor: null,
      },
      {
        items: [
          { type: 'club_post', key: `p:${s.ID}`, post: { ...FEED_V2_POST, posterId: s.PUBLIC_ID } },
        ],
        nextCursor: null,
      },
      { items: [{ type: 'story', key: `s:${s.ID}` }], nextCursor: null },
    ],
  },
  'getFeedHighlights.response': {
    valid: [
      {
        stories: [
          {
            id: 'today',
            kind: 'today',
            club: null,
            latestAt: s.TS,
            items: [{ type: 'event', key: `e:${s.ID}`, event: EVENT_CARD }],
          },
          {
            id: `club-${s.ID}`,
            kind: 'club',
            club: CLUB,
            latestAt: s.TS,
            items: [{ type: 'club_post', key: `p:${s.ID}`, post: FEED_V2_POST }],
          },
        ],
        happeningToday: [{ type: 'club_event', key: `p:${s.ID}`, post: FEED_V2_POST }],
        clubsToFollow: [{ ...CLUB, followerCount: 4 }],
        trendingTea: [GOSSIP_POST],
      },
      { stories: [], happeningToday: [], clubsToFollow: [], trendingTea: [] },
    ],
    invalid: [
      {
        stories: [],
        happeningToday: [],
        clubsToFollow: [],
        trendingTea: [{ ...GOSSIP_POST, authorId: s.ID }],
      },
      {
        stories: [{ id: 'today', kind: 'today', club: null, latestAt: s.TS, items: [] }],
        happeningToday: [],
        clubsToFollow: [],
        trendingTea: [],
      },
      {
        stories: [],
        happeningToday: [],
        clubsToFollow: [{ ...CLUB, followerCount: 1, followers: [] }],
        trendingTea: [],
      },
    ],
  },
  // Phase 15B, Stage 2: posts
  'createClubPostUpload.params': { valid: [{ id: s.ID }], invalid: [{ id: 'club' }] },
  'createClubPostUpload.body': {
    valid: [{ file: { contentType: 'image/webp', sizeBytes: 1000 } }],
    invalid: [{ purpose: 'post_image', file: { contentType: 'image/webp', sizeBytes: 1000 } }],
  },
  'createClubPostUpload.response': { valid: [UPLOAD_TARGET], invalid: [{ uploadId: s.ID }] },
  'createClubPost.params': { valid: [{ id: s.ID }], invalid: [{ id: 'club' }] },
  'createClubPost.body': {
    valid: [
      { kind: 'update', body: 'Hello' },
      {
        kind: 'event',
        body: 'Robotics night',
        imageUploadIds: [s.ID, s.ID2],
        event: {
          title: 'Robotics night',
          startsAt: s.TS,
          registrationUrl: 'https://x.example.org',
        },
        audience: 'college',
      },
    ],
    invalid: [
      { kind: 'event', body: 'No details' },
      { kind: 'update', body: 'Hi', event: { title: 'Party', startsAt: s.TS } },
      { kind: 'update', body: 'x'.repeat(2001) },
      { kind: 'update', body: 'Hi', imageUploadIds: [s.ID, s.ID, s.ID, s.ID, s.ID, s.ID, s.ID] },
      {
        kind: 'event',
        body: 'Late',
        event: { title: 'Late', startsAt: s.TS, endsAt: '2020-01-01T00:00:00Z' },
      },
      { kind: 'update', body: 'Hi', authorId: s.PUBLIC_ID },
    ],
  },
  'createClubPost.response': {
    valid: [MY_POST, { ...MY_POST, kind: 'update', event: null, status: 'processing' }],
    invalid: [
      { ...MY_POST, posterId: s.PUBLIC_ID },
      { ...MY_POST, status: 'deleted' },
    ],
  },
  'updateClubPost.params': {
    valid: [{ id: s.ID, postId: s.ID2 }],
    invalid: [{ id: s.ID }],
  },
  'updateClubPost.body': {
    valid: [{ body: 'Edited' }, { imageUploadIds: [] }],
    invalid: [{}, { kind: 'update' }],
  },
  'updateClubPost.response': { valid: [MY_POST], invalid: [{ ...MY_POST, editable: 'yes' }] },
  'deleteClubPost.params': { valid: [{ id: s.ID, postId: s.ID2 }], invalid: [{ id: s.ID }] },
  'deleteClubPost.response': { valid: [{ deleted: true }], invalid: [{ deleted: false }] },
  'listMyClubPosts.query': { valid: [{}, { clubId: s.ID }], invalid: [{ clubId: 'x' }] },
  'listMyClubPosts.response': {
    valid: [{ items: [MY_POST], nextCursor: null }],
    invalid: [{ items: [{ ...MY_POST, authorUserId: s.ID }], nextCursor: null }],
  },
  'adminListPostReviews.query': { valid: [{}, { limit: 10 }], invalid: [{ status: 'open' }] },
  'adminListPostReviews.response': {
    valid: [{ items: [ADMIN_POST], nextCursor: null }],
    invalid: [{ items: [{ ...ADMIN_POST, authorUserId: s.ID }], nextCursor: null }],
  },
  'adminDecidePost.params': { valid: [{ id: s.ID }], invalid: [{ id: '1' }] },
  'adminDecidePost.body': {
    valid: [
      { decision: 'approve', reason: 'Fine.' },
      { decision: 'hold', reason: 'Remove the alcohol.' },
    ],
    invalid: [
      { decision: 'publish', reason: 'x' },
      { decision: 'reject', reason: '' },
    ],
  },
  'adminDecidePost.response': {
    valid: [{ ...ADMIN_POST, status: 'published' }],
    invalid: [{ ...ADMIN_POST, status: 'hidden' }],
  },
  'adminListPosts.query': {
    valid: [{}, { clubId: s.ID, status: 'held', deleted: 'true' }],
    invalid: [{ status: 'deleted' }],
  },
  'adminListPosts.response': {
    valid: [{ items: [ADMIN_POST], nextCursor: null }],
    invalid: [{ items: [{ ...ADMIN_POST, deleted: 'no' }], nextCursor: null }],
  },
  'adminHidePost.params': { valid: [{ id: s.ID }], invalid: [{ id: '1' }] },
  'adminHidePost.body': {
    valid: [{ hidden: true, note: 'Off topic.' }],
    invalid: [{ hidden: true }, { hidden: 'yes', note: 'x' }],
  },
  'adminHidePost.response': {
    valid: [{ ...ADMIN_POST, hidden: true, hiddenReason: 'Off topic.' }],
    invalid: [{ ...ADMIN_POST, hidden: 1 }],
  },
  'adminRemovePost.params': { valid: [{ id: s.ID }], invalid: [{ id: '1' }] },
  'adminRemovePost.body': { valid: [{ reason: 'Scam.' }], invalid: [{ reason: '' }] },
  'adminRemovePost.response': {
    valid: [{ ...ADMIN_POST, deleted: true }],
    invalid: [{ ...ADMIN_POST, deleted: null }],
  },
  'adminGetPostHistory.params': { valid: [{ id: s.ID }], invalid: [{ id: '1' }] },
  'adminGetPostHistory.response': {
    valid: [
      {
        author: { type: 'user', userId: s.PUBLIC_ID },
        versions: [
          { at: s.TS, editor: { type: 'user', userId: s.PUBLIC_ID }, snapshot: { body: 'Hi' } },
          { at: s.TS, editor: { type: 'staff', staffId: s.ID }, snapshot: { body: 'Hi!' } },
        ],
      },
      { author: { type: 'user', userId: null }, versions: [] },
    ],
    invalid: [{ author: { type: 'club' }, versions: [] }],
  },

  // Phase 21: People Search.
  'getSearchSettings.response': {
    valid: [SEARCH_SETTINGS, { ...SEARCH_SETTINGS, discoverability: null, promptDue: true }],
    invalid: [{ ...SEARCH_SETTINGS, discoverability: 'everyone' }, { enabled: true }],
  },
  'putSearchSettings.body': {
    valid: [
      { discoverability: 'nobody' },
      { discoverability: 'my_college' },
      { discoverability: 'all_colleges' },
      { snoozePrompt: true },
    ],
    invalid: [{}, { discoverability: 'friends' }, { snoozePrompt: false }, { extra: 1 }],
  },
  'putSearchSettings.response': {
    valid: [SEARCH_SETTINGS],
    invalid: [{ discoverability: 'nobody' }],
  },
  'getSearchFilters.response': {
    valid: [
      {
        colleges: [{ id: s.ID, name: 'IIT Delhi', shortName: 'IITD' }],
        years: [2026, 2027],
        crossCollege: false,
        limits: { nameMinLetters: 3, minOtherFilters: 2, pageSize: 20, maxPages: 2 },
      },
    ],
    invalid: [{ colleges: [], years: [], crossCollege: false }],
  },
  'searchPeople.query': {
    valid: [
      { name: 'Sneha' },
      { collegeId: s.ID, gradYear: '2027' },
      {
        course: '3',
        ageMin: '19',
        ageMax: '24',
        interests: '101,205',
        homeState: 'IN-MH',
        page: '2',
      },
    ],
    invalid: [
      { page: '3' },
      { interests: '1,2,3,4,5,6' },
      { interests: 'a,b' },
      { name: '' },
      { homeState: 'Maharashtra' },
      { extra: 'x' },
    ],
  },
  'searchPeople.response': {
    valid: [
      { results: [], hasMore: false },
      {
        results: [
          { card: s.card, relation: 'none', matchId: null },
          { card: s.card, relation: 'matched', matchId: s.ID, gradYear: 2027 },
        ],
        hasMore: true,
      },
    ],
    invalid: [
      { results: [] },
      { results: [], hasMore: false, total: 3 },
      { results: [{ card: s.card, relation: 'blocked', matchId: null }], hasMore: false },
    ],
  },
  'likeFromSearch.params': { valid: [{ targetId: s.PUBLIC_ID }], invalid: [{ targetId: s.ID }] },
  'likeFromSearch.body': { valid: [{}], invalid: [{ extra: 1 }] },
  'likeFromSearch.response': {
    valid: [{ ok: true }],
    invalid: [{ ok: false }, { ok: true, matched: true }],
  },
  'adminListSearchAnomalies.query': {
    valid: [{}, { status: 'reviewed', limit: 10 }],
    invalid: [{ status: 'all' }],
  },
  'adminListSearchAnomalies.response': {
    valid: [{ items: [SEARCH_ANOMALY], nextCursor: null }],
    invalid: [{ items: [{ ...SEARCH_ANOMALY, query: 'sneha' }], nextCursor: null }],
  },
  'adminGetSearchAnomaly.params': { valid: [{ id: s.ID }], invalid: [{ id: '1' }] },
  'adminGetSearchAnomaly.response': {
    valid: [
      {
        anomaly: SEARCH_ANOMALY,
        activity: [{ at: s.TS, filterCount: 2, hasName: true, resolvedTo: [s.PUBLIC_ID] }],
      },
      { anomaly: SEARCH_ANOMALY, activity: [] },
    ],
    invalid: [
      {
        anomaly: SEARCH_ANOMALY,
        activity: [{ at: s.TS, filterCount: 2, hasName: true, resolvedTo: [], query: 'x' }],
      },
    ],
  },
  'adminReviewSearchAnomaly.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'adminReviewSearchAnomaly.body': { valid: [{ note: 'Checked.' }], invalid: [{ note: '' }, {}] },
  'adminReviewSearchAnomaly.response': {
    valid: [{ ...SEARCH_ANOMALY, status: 'reviewed', reviewedAt: s.TS }],
    invalid: [{ ...SEARCH_ANOMALY, status: 'closed' }],
  },
  // Phase 26D: directory, team, notify, club pins, page details, members, invites.
  'listClubDirectory.query': {
    valid: [
      {},
      { q: 'robo', category: 'tech', sort: 'new', recruiting: 'true', campus: 'all', limit: 20 },
    ],
    invalid: [{ sort: 'random' }, { campus: 'north' }, { category: 'poetry' }],
  },
  'listClubDirectory.response': {
    valid: [{ items: [CLUB_CARD], nextCursor: null }],
    invalid: [{ items: [{ ...CLUB_CARD, status: 'suspended' }], nextCursor: null }],
  },
  'getClubTeam.params': {
    valid: [{ id: s.ID }, { id: 'robotics' }],
    invalid: [{ id: 'Robo Club' }],
  },
  'getClubTeam.response': {
    valid: [
      {
        heads: [{ firstName: 'Asha', title: 'President', role: 'admin', verified: true }],
        editors: [{ firstName: 'Ravi', title: null, role: 'editor', verified: true }],
        faculty: { name: 'Dr. Rao', department: 'CSE', verified: true },
      },
      { heads: [], editors: [], faculty: null },
    ],
    invalid: [
      {
        heads: [{ firstName: 'Asha', title: null, role: 'admin', verified: true, userId: s.ID }],
        editors: [],
        faculty: null,
      },
    ],
  },
  'setClubNotify.params': { valid: [{ id: s.ID }], invalid: [{ id: 'robotics' }] },
  'setClubNotify.body': { valid: [{ notify: true }], invalid: [{}, { notify: 'yes' }] },
  'setClubNotify.response': {
    valid: [{ following: true, notify: false, followerCount: 3 }],
    invalid: [{ following: false, notify: false, followerCount: 3 }],
  },
  'pinClubPost.params': { valid: [{ id: s.ID, postId: s.ID }], invalid: [{ id: s.ID }] },
  'pinClubPost.response': { valid: [{ pinned: true }], invalid: [{ pinned: false }] },
  'unpinClubPost.params': { valid: [{ id: s.ID, postId: s.ID }], invalid: [{ postId: s.ID }] },
  'unpinClubPost.response': { valid: [{ pinned: false }], invalid: [{ pinned: true }] },
  'updateClubPage.params': { valid: [{ id: s.ID }], invalid: [{ id: 'robotics' }] },
  'updateClubPage.body': {
    valid: [
      {},
      {
        about: 'We build robots.',
        recruiting: true,
        howToJoin: 'Come to the lab on Fridays.',
        foundedYear: 2012,
        instagramUrl: 'https://instagram.com/robo',
        websiteUrl: null,
        facultyName: 'Dr. Rao',
        facultyDepartment: 'CSE',
      },
      { logoUploadId: s.ID, coverUploadId: null },
    ],
    invalid: [
      { foundedYear: 1200 },
      { instagramUrl: 'http://x.example' },
      { name: 'New name' },
      { coverUploadId: 'cover.png' },
    ],
  },
  'updateClubPage.response': {
    valid: [
      { ...CLUB_VIEW, page: CLUB_PAGE },
      { ...CLUB_VIEW, page: { ...CLUB_PAGE, pendingImages: { logo: false, cover: true } } },
    ],
    invalid: [{ ...CLUB }, { ...CLUB_VIEW, page: { ...CLUB_PAGE, pendingImages: { cover: 1 } } }],
  },
  // Phase 26 follow-up: the club logo and cover (club admins).
  'createClubPageUpload.params': { valid: [{ id: s.ID }], invalid: [{ id: 'robotics' }] },
  'createClubPageUpload.body': {
    valid: [
      { purpose: 'club_cover', file: { contentType: 'image/jpeg', sizeBytes: 1000 } },
      { purpose: 'club_logo', file: { contentType: 'image/png', sizeBytes: 1000 } },
    ],
    invalid: [
      { purpose: 'post_image', file: { contentType: 'image/webp', sizeBytes: 1000 } },
      { purpose: 'club_cover', file: { contentType: 'image/gif', sizeBytes: 1000 } },
      { file: { contentType: 'image/jpeg', sizeBytes: 1000 } },
    ],
  },
  'createClubPageUpload.response': { valid: [UPLOAD_TARGET], invalid: [{ uploadId: s.ID }] },
  'listClubMembers.params': { valid: [{ id: s.ID }], invalid: [{}] },
  'listClubMembers.response': {
    valid: [
      {
        members: [
          {
            memberId: s.ID,
            firstName: 'Asha',
            role: 'admin',
            title: 'President',
            expiresAt: s.TS,
            me: true,
          },
        ],
        invites: [{ inviteId: s.ID, title: 'Design lead', expiresAt: s.TS }],
        maxMembers: 3,
      },
    ],
    invalid: [
      {
        members: [
          {
            memberId: s.ID,
            firstName: 'Asha',
            role: 'owner',
            title: null,
            expiresAt: s.TS,
            me: true,
          },
        ],
        invites: [],
        maxMembers: 3,
      },
    ],
  },
  'createClubInvite.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'createClubInvite.body': { valid: [{}, { title: 'Design lead' }], invalid: [{ title: '' }] },
  'createClubInvite.response': {
    valid: [{ inviteId: s.ID, code: 'ABCD-EF23', expiresAt: s.TS }],
    invalid: [{ inviteId: s.ID, code: 'abcd-ef23', expiresAt: s.TS }],
  },
  'revokeClubInvite.params': { valid: [{ id: s.ID, inviteId: s.ID }], invalid: [{ id: s.ID }] },
  'revokeClubInvite.response': { valid: [{ revoked: true }], invalid: [{ revoked: false }] },
  'redeemClubInvite.body': {
    valid: [{ code: 'ABCD-EF23' }, { code: 'abcdef23' }],
    invalid: [{ code: 'ABCD-EF01' }, {}],
  },
  'redeemClubInvite.response': {
    valid: [{ grantId: s.ID, club: CLUB, expiresAt: s.TS, renewable: false, role: 'editor' }],
    invalid: [{ grantId: s.ID, club: CLUB, expiresAt: s.TS, renewable: false, role: 'owner' }],
  },
  'removeClubMember.params': { valid: [{ id: s.ID, memberId: s.ID }], invalid: [{ id: s.ID }] },
  'removeClubMember.response': { valid: [{ removed: true }], invalid: [{ removed: false }] },
  'renewClubMember.params': { valid: [{ id: s.ID, memberId: s.ID }], invalid: [{ id: s.ID }] },
  'renewClubMember.response': {
    valid: [
      {
        memberId: s.ID,
        firstName: 'Ravi',
        role: 'editor',
        title: null,
        expiresAt: s.TS,
        me: false,
      },
    ],
    invalid: [{ memberId: s.ID, firstName: 'Ravi', role: 'editor', title: null, me: false }],
  },
  // Phase 26 (stage E): claims, handover, club events, staff club tools.
  'nominateClubSuccessor.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'nominateClubSuccessor.body': {
    valid: [
      { memberId: s.ID, outgoing: 'editor' },
      { memberId: s.ID, outgoing: 'leave' },
    ],
    invalid: [{ memberId: s.ID, outgoing: 'stay' }, { outgoing: 'leave' }],
  },
  'nominateClubSuccessor.response': {
    valid: [CLUB_HANDOVER],
    invalid: [
      { ...CLUB_HANDOVER, status: 'open' },
      { ...CLUB_HANDOVER, userId: s.ID },
    ],
  },
  'cancelClubHandover.params': { valid: [{ id: s.ID }], invalid: [{}] },
  'cancelClubHandover.response': { valid: [{ cancelled: true }], invalid: [{ cancelled: false }] },
  'listClubEvents.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'listClubEvents.query': {
    valid: [{}, { when: 'past', limit: '10' }],
    invalid: [{ when: 'soon' }],
  },
  'listClubEvents.response': {
    valid: [{ items: [{ ...EVENT_CARD, clubId: s.ID }], nextCursor: null }],
    invalid: [{ items: [{ ...EVENT_CARD, clubId: 'x' }], nextCursor: null }],
  },
  'createClubEvent.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'createClubEvent.body': {
    valid: [{ eventId: s.ID, event: EVENT_INPUT }],
    invalid: [{ event: EVENT_INPUT }, { eventId: s.ID, event: { ...EVENT_INPUT, capacity: -1 } }],
  },
  'createClubEvent.response': {
    valid: [{ ...EVENT_DETAIL, clubId: s.ID, host: null }, EVENT_DETAIL],
    invalid: [{ ...EVENT_DETAIL, host: { userId: s.PUBLIC_ID } }],
  },
  'adminCreateClub.body': {
    valid: [
      { clubId: s.ID, name: 'Robotics Club', category: 'tech', campusId: s.UUID4 },
      { clubId: s.ID, name: 'Robotics Club', category: 'tech', about: 'Bots.', collegeId: s.ID2 },
    ],
    invalid: [
      { clubId: s.ID, name: 'Robotics Club', category: 'tech' },
      { clubId: s.ID, name: 'R', category: 'tech', campusId: s.UUID4 },
      { clubId: s.ID, name: 'Robotics Club', category: 'poetry', campusId: s.UUID4 },
    ],
  },
  'adminCreateClub.response': {
    valid: [
      {
        ...ADMIN_CLUB,
        status: 'unclaimed',
        category: 'tech',
        campusName: 'Sector 62',
        slug: 'robotics-club',
        faculty: null,
      },
    ],
    invalid: [{ ...ADMIN_CLUB, campusName: 7 }],
  },
  'adminAssignClubCampus.params': { valid: [{ id: s.ID }], invalid: [{ id: '1' }] },
  'adminAssignClubCampus.body': {
    valid: [{ campusId: s.UUID4, note: 'Sector 62 club.' }],
    invalid: [{ campusId: s.UUID4, note: '' }, { note: 'x' }],
  },
  'adminAssignClubCampus.response': {
    valid: [{ ...ADMIN_CLUB, campusName: 'Sector 128' }],
    invalid: [{ ...ADMIN_CLUB, status: 'deleted' }],
  },
  'adminVerifyClubFaculty.params': { valid: [{ id: s.ID }], invalid: [{ id: '1' }] },
  'adminVerifyClubFaculty.body': {
    valid: [{ verified: true, note: 'Called the department.' }],
    invalid: [{ verified: 'yes', note: 'x' }, { verified: true }],
  },
  'adminVerifyClubFaculty.response': {
    valid: [{ ...ADMIN_CLUB, faculty: { name: 'Dr. Rao', department: 'CSE', verified: true } }],
    invalid: [{ ...ADMIN_CLUB, faculty: { name: 'Dr. Rao' } }],
  },
  'adminListClubCampuses.response': {
    valid: [{ items: [{ id: s.UUID4, name: 'JIIT Noida · Sector 62' }] }],
    invalid: [{ items: [{ id: 'x', name: 'JIIT' }] }],
  },
  'adminListClubHandovers.query': {
    valid: [{}, { status: 'approved' }],
    invalid: [{ status: 'open' }],
  },
  'adminListClubHandovers.response': {
    valid: [{ items: [ADMIN_CLUB_HANDOVER], nextCursor: null }],
    invalid: [{ items: [{ ...ADMIN_CLUB_HANDOVER, fromUserId: 'x' }], nextCursor: null }],
  },
  'adminDecideClubHandover.params': { valid: [{ id: s.ID }], invalid: [{ id: '1' }] },
  'adminDecideClubHandover.body': {
    valid: [{ decision: 'approve', reason: 'Both confirmed.' }],
    invalid: [
      { decision: 'maybe', reason: 'x' },
      { decision: 'reject', reason: '' },
    ],
  },
  'adminDecideClubHandover.response': {
    valid: [{ ...ADMIN_CLUB_HANDOVER, status: 'approved', decisionReason: 'Ok.', decidedAt: s.TS }],
    invalid: [{ ...ADMIN_CLUB_HANDOVER, status: 'done' }],
  },

  // Phase 33: undo a pass, the waitlist, college opening dates
  'undoPass.body': {
    valid: [{ targetId: s.PUBLIC_ID }],
    invalid: [{}, { targetId: s.PUBLIC_ID, direction: 'like' }],
  },
  'undoPass.response': {
    valid: [{ undone: true }, { undone: false }],
    invalid: [{ undone: 'yes' }],
  },
  'joinWaitlist.body': {
    valid: [
      { email: 'someone@other-college.example.org', turnstileToken: 'tok', consent: true },
      {
        email: 'someone@other-college.example.org',
        turnstileToken: 'tok',
        consent: true,
        marketing: true,
      },
    ],
    invalid: [
      { email: 'someone@other-college.example.org', turnstileToken: 'tok', consent: false },
      { email: 'not-an-email', turnstileToken: 'tok', consent: true },
    ],
  },
  'joinWaitlist.response': {
    valid: [{ joined: true, removeCode: 'abcdefghijklmnop1234' }],
    invalid: [{ joined: false, removeCode: 'abcdefghijklmnop1234' }, { joined: true }],
  },
  'leaveWaitlist.body': {
    valid: [{ email: 'someone@other-college.example.org', removeCode: 'abcdefghijklmnop1234' }],
    invalid: [{ email: 'someone@other-college.example.org', removeCode: 'short' }],
  },
  'leaveWaitlist.response': {
    valid: [{ removed: true }],
    invalid: [{ removed: false }],
  },
  'adminListCollegeOpenings.response': {
    valid: [
      { items: [{ id: s.ID, name: 'Northfield College', opensAt: s.TS, members: 12 }] },
      { items: [] },
    ],
    invalid: [{ items: [{ id: s.ID, name: 'Northfield College', opensAt: s.TS, members: -1 }] }],
  },
  'adminPutCollegeOpening.params': {
    valid: [{ id: s.ID }],
    invalid: [{ id: 'northfield' }],
  },
  'adminPutCollegeOpening.body': {
    valid: [{ opensAt: s.TS }, { opensAt: null }],
    invalid: [{}, { opensAt: 'next week' }],
  },
  'adminPutCollegeOpening.response': {
    valid: [{ id: s.ID, name: 'Northfield College', opensAt: null, members: 0 }],
    invalid: [{ id: s.ID, name: '', opensAt: null, members: 0 }],
  },
};
