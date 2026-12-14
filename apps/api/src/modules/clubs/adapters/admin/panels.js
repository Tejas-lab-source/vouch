// @ts-check
import { CURRENT_CLUB_CATEGORIES } from '@vouch/contracts';
import { CLAIM_NO_LINK } from '../../application/access.js';

const CLUB_CATEGORY_OPTIONS = CURRENT_CLUB_CATEGORIES.map((value) => ({
  value,
  label: value.charAt(0).toUpperCase() + value.slice(1).replaceAll('_', ' '),
}));

/**
 * The clubs module's admin panels (Phase 15B, ADR 0043). Rendered generically by the admin app;
 * every action is audited in the same transaction as the change (ADR 0025), with the reason
 * kept on the row, never in audit details.
 */
/** Phase 26 (stage E): a campus, read from the staff campus list. */
const CAMPUS_FIELD = {
  name: 'campusId',
  label: 'Campus',
  type: 'select',
  optionsFrom: { endpoint: 'adminListClubCampuses', valueField: 'id', labelField: 'name' },
};

/** An unclaimed club page; a student of its campus can then claim it. */
const CREATE_CLUB_FORM = {
  id: 'create_club',
  label: 'Create an unclaimed club',
  endpoint: 'adminCreateClub',
  idField: 'clubId',
  fields: [
    { name: 'name', label: 'Name', maxLength: 80 },
    {
      name: 'category',
      label: 'Category',
      type: 'select',
      options: CLUB_CATEGORY_OPTIONS,
    },
    { name: 'about', label: 'About', required: false, maxLength: 500 },
    CAMPUS_FIELD,
  ],
};

const ASSIGN_CAMPUS_FORM = {
  id: 'assign_campus',
  label: 'Assign campus',
  endpoint: 'adminAssignClubCampus',
  target: 'row',
  fields: [CAMPUS_FIELD, { name: 'note', label: 'Why (kept on the audit trail)', maxLength: 500 }],
};

export const clubsPanels = [
  {
    id: 'clubs.club-requests',
    module: 'clubs',
    title: 'Club access requests',
    roles: ['moderator', 'admin'],
    list: {
      endpoint: 'adminListClubRequests',
      columns: [
        { field: 'createdAt', label: 'Asked', kind: 'timestamp' },
        { field: 'kind', label: 'Kind', kind: 'status' },
        { field: 'collegeName', label: 'College' },
        { field: 'club.name', label: 'Club' },
        { field: 'proposed', label: 'New club', kind: 'json' },
        { field: 'roleInClub', label: 'Role' },
        {
          field: 'clubLink.url',
          label: 'Club link',
          kind: 'link',
          // A claim's link is never clickable; one without a link shows the placeholder's meaning.
          plainWhen: [
            { field: 'clubLink.url', equals: CLAIM_NO_LINK, text: 'Claim — no link' },
            { field: 'kind', equals: 'claim' },
          ],
        },
        { field: 'note', label: 'Note (claims)' },
        { field: 'userId', label: 'Requester', kind: 'user' },
        { field: 'hasProof', label: 'Proof', kind: 'status' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'approve',
        label: 'Approve',
        endpoint: 'adminDecideClubRequest',
        body: { decision: 'approve' },
        needsNote: true,
        noteField: 'reason',
        confirm: true,
      },
      {
        id: 'reject',
        label: 'Reject',
        endpoint: 'adminDecideClubRequest',
        body: { decision: 'reject' },
        needsNote: true,
        noteField: 'reason',
        confirm: true,
        danger: true,
      },
    ],
  },
  {
    id: 'clubs.clubs',
    module: 'clubs',
    title: 'Clubs',
    roles: ['admin'],
    list: {
      endpoint: 'adminListClubs',
      columns: [
        { field: 'logo', label: 'Logo', kind: 'clubLogo' },
        { field: 'name', label: 'Club' },
        { field: 'collegeName', label: 'College' },
        { field: 'campusName', label: 'Campus' },
        { field: 'category', label: 'Category', kind: 'status' },
        { field: 'activePosters', label: 'Members' },
        { field: 'faculty', label: 'Faculty coordinator', kind: 'json' },
        { field: 'status', label: 'Status', kind: 'status' },
        { field: 'disabled', label: 'Disabled by a report', kind: 'status' },
        { field: 'createdAt', label: 'Created', kind: 'timestamp' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'hide',
        label: 'Hide club',
        endpoint: 'adminHideClub',
        body: { hidden: true },
        needsNote: true,
        confirm: true,
        danger: true,
      },
      {
        id: 'show',
        label: 'Show club again',
        endpoint: 'adminHideClub',
        body: { hidden: false },
        needsNote: true,
        confirm: true,
      },
      // Phase 26 (stage E): the faculty coordinator named on the page, checked by staff.
      {
        id: 'verify_faculty',
        label: 'Faculty coordinator checked',
        endpoint: 'adminVerifyClubFaculty',
        body: { verified: true },
        needsNote: true,
        confirm: true,
      },
      {
        id: 'unverify_faculty',
        label: 'Remove faculty check',
        endpoint: 'adminVerifyClubFaculty',
        body: { verified: false },
        needsNote: true,
        confirm: true,
      },
    ],
    forms: [CREATE_CLUB_FORM, ASSIGN_CAMPUS_FORM],
  },
  // Phase 26 (stage E, owner): clubs with no campus yet. Clubs of single-campus colleges got
  // their campus in 26C, so this is the multi-campus colleges (JIIT); the list endpoint also
  // takes `collegeId` for one college.
  {
    id: 'clubs.clubs-no-campus',
    module: 'clubs',
    title: 'Clubs without a campus',
    roles: ['admin'],
    list: {
      endpoint: 'adminListClubs',
      query: { status: 'active', noCampus: 'true' },
      columns: [
        { field: 'name', label: 'Club' },
        { field: 'collegeName', label: 'College' },
        { field: 'activePosters', label: 'Members' },
        { field: 'createdAt', label: 'Created', kind: 'timestamp' },
      ],
    },
    detail: null,
    actions: [],
    forms: [ASSIGN_CAMPUS_FORM],
  },
  {
    id: 'clubs.club-handovers',
    module: 'clubs',
    title: 'Club handovers',
    roles: ['moderator', 'admin'],
    list: {
      endpoint: 'adminListClubHandovers',
      query: { status: 'pending' },
      columns: [
        { field: 'createdAt', label: 'Asked', kind: 'timestamp' },
        { field: 'club.name', label: 'Club' },
        { field: 'fromUserId', label: 'Current admin', kind: 'user' },
        { field: 'toUserId', label: 'Successor (an editor)', kind: 'user' },
        { field: 'outgoing', label: 'Current admin then', kind: 'status' },
        { field: 'status', label: 'Status', kind: 'status' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'approve',
        label: 'Approve handover',
        endpoint: 'adminDecideClubHandover',
        body: { decision: 'approve' },
        needsNote: true,
        noteField: 'reason',
        confirm: true,
      },
      {
        id: 'reject',
        label: 'Reject',
        endpoint: 'adminDecideClubHandover',
        body: { decision: 'reject' },
        needsNote: true,
        noteField: 'reason',
        confirm: true,
        danger: true,
      },
    ],
  },
  {
    id: 'clubs.club-posters',
    module: 'clubs',
    title: 'Club posters',
    roles: ['admin'],
    list: {
      endpoint: 'adminListClubPosters',
      columns: [
        { field: 'clubName', label: 'Club' },
        { field: 'userId', label: 'Poster (staff only)', kind: 'user' },
        { field: 'startsAt', label: 'Since', kind: 'timestamp' },
        { field: 'expiresAt', label: 'Ends', kind: 'timestamp' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'revoke',
        label: 'Revoke club access',
        endpoint: 'adminRevokeClubGrant',
        needsNote: true,
        confirm: true,
        danger: true,
      },
    ],
  },
  // Stage 4 (ADR 0044, 0045): post review, all posts (hide, remove, pin) and Post as Vouch.
  {
    id: 'clubs.post-reviews',
    module: 'clubs',
    title: 'Club posts to review',
    roles: ['moderator', 'admin'],
    list: {
      endpoint: 'adminListPostReviews',
      columns: [
        { field: 'createdAt', label: 'Posted', kind: 'timestamp' },
        { field: 'club.name', label: 'Club' },
        { field: 'club.collegeName', label: 'College' },
        { field: 'kind', label: 'Kind', kind: 'status' },
        { field: 'reviewReasons', label: 'Why', kind: 'json' },
        { field: 'event', label: 'Event', kind: 'json' },
        { field: 'body', label: 'Text' },
        { field: 'links', label: 'Links', kind: 'json' },
        { field: 'images', label: 'Photos', kind: 'json' },
        { field: 'imagesPending', label: 'Photos still checked' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'approve',
        label: 'Approve',
        endpoint: 'adminDecidePost',
        body: { decision: 'approve' },
        needsNote: true,
        noteField: 'reason',
        confirm: true,
      },
      {
        id: 'hold',
        label: 'Hold (tell the poster why)',
        endpoint: 'adminDecidePost',
        body: { decision: 'hold' },
        needsNote: true,
        noteField: 'reason',
        confirm: true,
      },
      {
        id: 'reject',
        label: 'Reject',
        endpoint: 'adminDecidePost',
        body: { decision: 'reject' },
        needsNote: true,
        noteField: 'reason',
        confirm: true,
        danger: true,
      },
    ],
  },
  {
    id: 'clubs.posts',
    module: 'clubs',
    title: 'Club posts',
    roles: ['moderator', 'admin'],
    list: {
      endpoint: 'adminListPosts',
      columns: [
        { field: 'createdAt', label: 'Posted', kind: 'timestamp' },
        { field: 'club.name', label: 'Club' },
        { field: 'status', label: 'Status', kind: 'status' },
        { field: 'official', label: 'By staff', kind: 'status' },
        { field: 'pinned', label: 'Pinned', kind: 'status' },
        { field: 'hidden', label: 'Hidden', kind: 'status' },
        { field: 'disabled', label: 'Disabled by a report', kind: 'status' },
        { field: 'event.title', label: 'Event' },
        { field: 'body', label: 'Text' },
        { field: 'interestCount', label: 'Interested' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'hide',
        label: 'Hide',
        endpoint: 'adminHidePost',
        body: { hidden: true },
        needsNote: true,
        confirm: true,
        showWhen: { field: 'hidden', equals: false },
      },
      {
        id: 'show',
        label: 'Show again',
        endpoint: 'adminHidePost',
        body: { hidden: false },
        needsNote: true,
        confirm: true,
        showWhen: { field: 'hidden', equals: true },
      },
      {
        id: 'pin_all',
        label: 'Pin for everyone',
        endpoint: 'adminPinPost',
        body: { scope: 'all' },
        confirm: true,
      },
      {
        id: 'pin_college',
        label: 'Pin for its college',
        endpoint: 'adminPinPost',
        body: { scope: 'college' },
        confirm: true,
      },
      { id: 'unpin', label: 'Unpin', endpoint: 'adminUnpinPost', confirm: true },
      {
        id: 'remove',
        label: 'Remove (admin)',
        endpoint: 'adminRemovePost',
        needsNote: true,
        noteField: 'reason',
        confirm: true,
        danger: true,
      },
    ],
  },
];
