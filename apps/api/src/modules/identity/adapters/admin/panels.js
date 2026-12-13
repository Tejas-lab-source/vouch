// @ts-check

/**
 * Identity's admin panels. Phase 26: campus change requests. A student picks a campus once;
 * moving later needs a moderator's approval here. Each decision is audited.
 */
export const identityPanels = [
  {
    id: 'identity.campus-requests',
    module: 'identity',
    title: 'Campus change requests',
    roles: ['moderator', 'admin'],
    list: {
      endpoint: 'adminListCampusRequests',
      query: { status: 'pending' },
      columns: [
        { field: 'createdAt', label: 'Asked', kind: 'timestamp' },
        { field: 'userId', label: 'Person' },
        { field: 'college', label: 'College' },
        { field: 'fromCampus', label: 'From' },
        { field: 'toCampus', label: 'To' },
        { field: 'reason', label: 'Reason' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'approve',
        label: 'Approve',
        endpoint: 'adminDecideCampusRequest',
        body: { decision: 'approved' },
        needsNote: false,
        confirm: true,
      },
      {
        id: 'reject',
        label: 'Reject',
        endpoint: 'adminDecideCampusRequest',
        body: { decision: 'rejected' },
        needsNote: true,
        noteField: 'note',
        confirm: true,
      },
    ],
  },
];
