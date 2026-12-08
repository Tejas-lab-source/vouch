// @ts-check

/**
 * Events' admin panels (Phase 23, ADRs 0105 and 0108). Declarative: the admin app renders them.
 * No panel ever shows a private venue's address; the address-access panel lists who looked at an
 * address and when (a staff read of that list is itself audited).
 */
export const eventsPanels = [
  {
    id: 'events.host-applications',
    module: 'events',
    title: 'Events: host applications',
    roles: ['moderator', 'admin'],
    list: {
      endpoint: 'adminListHostApplications',
      query: { status: 'pending' },
      columns: [
        { field: 'createdAt', label: 'Applied', kind: 'timestamp' },
        { field: 'hostType', label: 'Type', kind: 'status' },
        { field: 'userId', label: 'Applicant', kind: 'user' },
        { field: 'categories', label: 'Wants to host' },
        { field: 'agreementVersion', label: 'Agreement' },
        { field: 'status', label: 'Status', kind: 'status' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'approve',
        label: 'Approve',
        endpoint: 'adminDecideHostApplication',
        body: { decision: 'approve' },
        confirm: true,
      },
      {
        id: 'needs_info',
        label: 'Ask for more information',
        endpoint: 'adminDecideHostApplication',
        body: { decision: 'needs_info' },
        needsNote: true,
        noteField: 'reason',
      },
      {
        id: 'decline',
        label: 'Decline',
        endpoint: 'adminDecideHostApplication',
        body: { decision: 'decline' },
        needsNote: true,
        noteField: 'reason',
        confirm: true,
      },
    ],
  },
  {
    id: 'events.approvals',
    module: 'events',
    title: 'Events: approval queue',
    roles: ['moderator', 'admin'],
    list: {
      endpoint: 'adminListEventApprovals',
      query: {},
      columns: [
        { field: 'createdAt', label: 'Submitted', kind: 'timestamp' },
        { field: 'title', label: 'Title' },
        { field: 'tier', label: 'Risk', kind: 'status' },
        { field: 'category', label: 'Category' },
        { field: 'startsAt', label: 'Starts', kind: 'timestamp' },
        { field: 'host', label: 'Host', kind: 'json' },
        { field: 'area', label: 'Area' },
        { field: 'city', label: 'City' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'approve',
        label: 'Approve',
        endpoint: 'adminDecideEvent',
        body: { decision: 'approve' },
        confirm: true,
      },
      {
        id: 'request_changes',
        label: 'Request changes',
        endpoint: 'adminDecideEvent',
        body: { decision: 'request_changes' },
        needsNote: true,
        noteField: 'reason',
      },
      {
        id: 'reject',
        label: 'Reject',
        endpoint: 'adminDecideEvent',
        body: { decision: 'reject' },
        needsNote: true,
        noteField: 'reason',
        confirm: true,
      },
      {
        id: 'cancel',
        label: 'Cancel event (attendees are told)',
        endpoint: 'adminCancelEvent',
        needsNote: true,
        noteField: 'reason',
        confirm: true,
      },
    ],
  },
  {
    id: 'events.rating-flags',
    module: 'events',
    title: 'Events: "felt unsafe" and rating flags',
    roles: ['moderator', 'admin'],
    list: {
      endpoint: 'adminListEventRatingFlags',
      query: { status: 'open' },
      columns: [
        { field: 'createdAt', label: 'Flagged', kind: 'timestamp' },
        { field: 'kind', label: 'Reason', kind: 'status' },
        { field: 'hostId', label: 'Host', kind: 'user' },
        { field: 'eventId', label: 'Event' },
        { field: 'stars', label: 'Stars' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'resolve',
        label: 'Resolve',
        endpoint: 'adminResolveEventRatingFlag',
        body: { pauseHost: false },
        needsNote: true,
        noteField: 'note',
      },
      {
        id: 'resolve_pause',
        label: 'Resolve and pause the host',
        endpoint: 'adminResolveEventRatingFlag',
        body: { pauseHost: true },
        needsNote: true,
        noteField: 'note',
        confirm: true,
      },
    ],
  },
  {
    id: 'events.categories',
    module: 'events',
    title: 'Events: categories and tiers',
    roles: ['admin'],
    list: {
      endpoint: 'adminListEventCategories',
      query: {},
      columns: [
        { field: 'key', label: 'Category' },
        { field: 'label', label: 'Name' },
        { field: 'tier', label: 'Risk tier', kind: 'status' },
        { field: 'enabled', label: 'Enabled' },
      ],
    },
    detail: null,
    actions: [],
  },
  {
    id: 'events.localities',
    module: 'events',
    title: 'Events: localities',
    roles: ['admin'],
    list: {
      endpoint: 'adminListEventLocalities',
      query: {},
      columns: [
        { field: 'city', label: 'City' },
        { field: 'name', label: 'Locality' },
        { field: 'enabled', label: 'Enabled' },
      ],
    },
    detail: null,
    actions: [],
  },
];
