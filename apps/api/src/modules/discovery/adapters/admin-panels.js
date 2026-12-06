// @ts-check

/**
 * Discovery's admin panels (Phase 17, Stage 4, ADR 0062): ranking tests (starting one is a
 * separate form), the daily metrics per variant and the monthly fairness report. All admin only.
 */
export const discoveryPanels = [
  {
    id: 'discovery.experiments',
    module: 'discovery',
    title: 'Ranking tests',
    roles: ['admin'],
    list: {
      endpoint: 'adminListExperiments',
      columns: [
        { field: 'startedAt', label: 'Started', kind: 'timestamp' },
        { field: 'name', label: 'Test' },
        { field: 'status', label: 'Status', kind: 'status' },
        { field: 'variants', label: 'Variants', kind: 'json' },
        { field: 'assigned', label: 'Students in it' },
        { field: 'stoppedAt', label: 'Stopped', kind: 'timestamp' },
        { field: 'stopNote', label: 'Why stopped' },
      ],
    },
    detail: null,
    actions: [
      {
        id: 'stop',
        label: 'Stop the test (everyone returns to the current settings)',
        endpoint: 'adminStopExperiment',
        needsNote: true,
        confirm: true,
        danger: true,
      },
    ],
  },
  {
    id: 'discovery.metrics',
    module: 'discovery',
    title: 'Recommendation metrics',
    roles: ['admin'],
    list: {
      endpoint: 'adminGetRecsMetrics',
      columns: [
        { field: 'day', label: 'Day' },
        { field: 'variant', label: 'Variant' },
        { field: 'activeStudents', label: 'Active students' },
        {
          field: 'goodConversationsPerActiveStudent',
          label: 'Good conversations per student (7 days)',
        },
        { field: 'matchesPer100Likes', label: 'Matches per 100 likes' },
        { field: 'shareWithMatch', label: 'Share with a match' },
        { field: 'topDecileLikeShare', label: 'Likes to top 10%' },
        { field: 'returnD7', label: 'Back within 7 days' },
        { field: 'returnD30', label: 'Back within 30 days' },
        {
          field: 'reportsAndBlocksPer1000Impressions',
          label: 'Reports and blocks per 1,000 cards',
        },
      ],
    },
    detail: null,
    actions: [],
  },
  {
    id: 'discovery.fairness',
    module: 'discovery',
    title: 'Fairness report',
    roles: ['admin'],
    list: {
      endpoint: 'adminGetFairnessReports',
      columns: [
        { field: 'month', label: 'Month' },
        {
          field: 'report',
          label: 'Exposure, likes, new profiles, gender (aggregate)',
          kind: 'json',
        },
      ],
    },
    detail: null,
    actions: [],
  },
];
