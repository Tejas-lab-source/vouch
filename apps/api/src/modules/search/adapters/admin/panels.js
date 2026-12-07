// @ts-check

/**
 * Search's admin panel (Phase 21, ADR 0092). Summary only: who, what kind of pattern, how many
 * times. No query, filter or target is shown in the list; the audited detail is admin only and
 * shows which people a narrow search resolved to. Restricting or lifting Search is done in the
 * restrictions panel (feature `search`), the same as Radar and Gossip.
 */
export const searchPanels = [
  {
    id: 'search.anomalies',
    module: 'search',
    title: 'Search: patterns to review',
    roles: ['moderator', 'admin'],
    list: {
      endpoint: 'adminListSearchAnomalies',
      query: { status: 'open' },
      columns: [
        { field: 'createdAt', label: 'Flagged', kind: 'timestamp' },
        { field: 'userId', label: 'Person' },
        { field: 'kind', label: 'Pattern', kind: 'status' },
        { field: 'count', label: 'Times' },
        { field: 'windowHours', label: 'Window (h)' },
        { field: 'recentAnomalies', label: 'Flags this week' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'reviewed',
        label: 'Mark reviewed (restrict or lift in Restrictions)',
        endpoint: 'adminReviewSearchAnomaly',
        needsNote: true,
        noteField: 'note',
        confirm: true,
      },
    ],
  },
];
