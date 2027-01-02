// @ts-check

/** Admin's own panels: user lookup, overdue deletions, feature flags and the audit log. */
export const adminPanels = [
  {
    id: 'admin.deletions',
    module: 'admin',
    title: 'Overdue deletions',
    roles: ['admin'],
    list: {
      endpoint: 'adminListOverdueDeletions',
      columns: [
        { field: 'userId', label: 'User', kind: 'user' },
        { field: 'deletedAt', label: 'Deleted', kind: 'timestamp' },
        { field: 'pendingConsumers', label: 'Not finished in', kind: 'json' },
      ],
    },
    detail: null,
    actions: [],
  },
  {
    id: 'admin.flags',
    module: 'admin',
    title: 'Feature flags',
    roles: ['admin'],
    list: {
      endpoint: 'adminListFlags',
      columns: [
        { field: 'key', label: 'Flag' },
        { field: 'enabled', label: 'On', kind: 'status' },
        { field: 'rules', label: 'Rules', kind: 'json' },
        { field: 'updatedAt', label: 'Changed', kind: 'timestamp' },
      ],
    },
    detail: null,
    actions: [],
  },
  // Phase 33, Stage 6: a college's opening date. Until then its members can sign up and finish
  // their profile, but not see Discover or swipe. No account is made inactive.
  {
    id: 'admin.college-openings',
    module: 'admin',
    title: 'College opening dates',
    roles: ['admin'],
    list: {
      endpoint: 'adminListCollegeOpenings',
      columns: [
        { field: 'name', label: 'College' },
        { field: 'opensAt', label: 'Opens (empty: open now)', kind: 'timestamp' },
        { field: 'members', label: 'Members who would wait' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'open_now',
        label: 'Open now (clear the date)',
        endpoint: 'adminPutCollegeOpening',
        body: { opensAt: null },
        confirm: true,
      },
    ],
    forms: [
      {
        id: 'set_date',
        label: 'Set opening date',
        endpoint: 'adminPutCollegeOpening',
        target: 'row',
        fields: [
          {
            name: 'opensAt',
            label: 'Opens at, e.g. 2027-01-20T18:00:00+05:30 (members wait until then)',
            type: 'text',
            maxLength: 40,
            from: 'opensAt',
          },
        ],
      },
    ],
  },
  {
    id: 'admin.audit-log',
    module: 'admin',
    title: 'Audit log',
    roles: ['admin'],
    list: {
      endpoint: 'adminListAuditLog',
      columns: [
        { field: 'createdAt', label: 'When', kind: 'timestamp' },
        { field: 'actorName', label: 'Who' },
        { field: 'action', label: 'Action' },
        { field: 'targetType', label: 'Target' },
        { field: 'targetId', label: 'Target id' },
      ],
    },
    detail: null,
    actions: [],
  },
  // Phase 15A, Stage 5 (ADR 0037): grievances and takedowns, earliest deadline first.
  {
    id: 'admin.grievances',
    module: 'admin',
    title: 'Grievances and takedowns',
    roles: ['admin'],
    list: {
      endpoint: 'adminListGrievances',
      columns: [
        { field: 'resolveDueAt', label: 'Due', kind: 'timestamp' },
        { field: 'reference', label: 'Reference' },
        { field: 'kind', label: 'Kind', kind: 'status' },
        { field: 'targetUserId', label: 'Profile', kind: 'user' },
        { field: 'targetText', label: 'As given' },
        { field: 'description', label: 'Complaint' },
        { field: 'orderReference', label: 'Order' },
        { field: 'acknowledgedAt', label: 'Acknowledged', kind: 'timestamp' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'resolve',
        label: 'Resolve (emails the outcome)',
        endpoint: 'adminResolveGrievance',
        body: { outcome: 'resolved' },
        needsNote: true,
      },
      {
        id: 'reject',
        label: 'Reject (emails the reason)',
        endpoint: 'adminResolveGrievance',
        body: { outcome: 'rejected' },
        needsNote: true,
        confirm: true,
      },
    ],
  },
  // Phase 15A, Stage 5 (ADR 0036): lawful requests. Recording one and downloading the
  // package are on the console's Lawful requests page; deciding and closing are here.
  {
    id: 'admin.lawful-requests',
    module: 'admin',
    title: 'Lawful requests',
    roles: ['admin'],
    list: {
      endpoint: 'adminListLawfulRequests',
      columns: [
        { field: 'createdAt', label: 'Recorded', kind: 'timestamp' },
        { field: 'authority', label: 'Authority' },
        { field: 'reference', label: 'Reference' },
        { field: 'userId', label: 'Account', kind: 'user' },
        { field: 'scope', label: 'Scope', kind: 'json' },
        { field: 'requestedBy', label: 'Recorded by' },
        { field: 'approvalsNeeded', label: 'Approvals needed' },
        { field: 'holdActive', label: 'Hold' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'approve',
        label: 'Approve (not the requester)',
        endpoint: 'adminDecideLawfulRequest',
        body: { decision: 'approve' },
        needsNote: true,
        confirm: true,
      },
      {
        id: 'reject',
        label: 'Reject',
        endpoint: 'adminDecideLawfulRequest',
        body: { decision: 'reject' },
        needsNote: true,
        confirm: true,
      },
      {
        id: 'close',
        label: 'Close and release the hold',
        endpoint: 'adminCloseLawfulRequest',
        needsNote: true,
        confirm: true,
        danger: true,
      },
    ],
  },
];
