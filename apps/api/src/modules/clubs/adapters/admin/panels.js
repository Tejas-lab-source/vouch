// @ts-check

/**
 * The clubs module's admin panels (Phase 15B, ADR 0043). Rendered generically by the admin app;
 * every action is audited in the same transaction as the change (ADR 0025), with the reason
 * kept on the row, never in audit details.
 */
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
        { field: 'clubLink.url', label: 'Club link' },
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
        { field: 'name', label: 'Club' },
        { field: 'collegeName', label: 'College' },
        { field: 'category', label: 'Category', kind: 'status' },
        { field: 'activePosters', label: 'Posters' },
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
];
