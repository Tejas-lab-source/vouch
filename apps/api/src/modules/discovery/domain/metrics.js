// @ts-check

/**
 * Recommendation metrics and the fairness report (Phase 17, Stage 4, ADR 0062). Pure functions
 * over per-student counts and per-profile counts; the stores supply the rows. Nothing here
 * names a student, and the fairness report never splits by religion, caste, language, home
 * state or diet: the only group it reports is gender, in aggregate.
 */

/**
 * @typedef {object} StudentFacts  One student's facts for one day's window.
 * @property {string} variant
 * @property {number} impressions @property {number} likes @property {number} swipes
 * @property {number} matches @property {number} blocks @property {number} good  Both replied and 10 messages.
 * @property {number} reports
 * @property {boolean} inD7 @property {boolean} returnedD7 @property {boolean} inD30 @property {boolean} returnedD30
 */

/**
 * Top-10% share: the share of all likes that went to the 10% of profiles who got most.
 * @param {readonly number[]} counts  Likes received per profile that got any.
 * @param {number} profiles  Profiles in the pool (zeros included).
 * @returns {number | null}
 */
export function topShare(counts, profiles) {
  const total = counts.reduce((a, b) => a + b, 0);
  if (total === 0 || profiles === 0) return null;
  const k = Math.max(1, Math.ceil(profiles / 10));
  const top = [...counts].sort((a, b) => b - a).slice(0, k);
  return top.reduce((a, b) => a + b, 0) / total;
}

/**
 * The Gini coefficient of a distribution, 0 (equal) to 1 (one profile has everything).
 * @param {readonly number[]} values  Include the zeros.
 * @returns {number | null}
 */
export function gini(values) {
  const n = values.length;
  const sum = values.reduce((a, b) => a + b, 0);
  if (n === 0 || sum === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  let weighted = 0;
  sorted.forEach((v, i) => {
    weighted += (i + 1) * v;
  });
  return Math.max(0, (2 * weighted) / (n * sum) - (n + 1) / n);
}

/**
 * Daily metrics for each variant, from per-student facts and the likes per target and variant.
 * @param {readonly StudentFacts[]} students
 * @param {readonly { variant: string, target: string, likes: number }[]} targetLikes  One row per (variant, target).
 * @param {number} profiles  Profiles in the pool.
 */
export function dailyMetrics(students, targetLikes, profiles) {
  const variants = new Set(['all', ...students.map((s) => s.variant)]);
  return [...variants].map((variant) => {
    const mine = students.filter((s) => variant === 'all' || s.variant === variant);
    const active = mine.filter((s) => s.swipes > 0);
    /** @type {Map<string, number>} */
    const byTarget = new Map();
    for (const t of targetLikes) {
      if (variant === 'all' || t.variant === variant)
        byTarget.set(t.target, (byTarget.get(t.target) ?? 0) + t.likes);
    }
    const likes = [...byTarget.values()];
    const sum = (/** @type {(s: StudentFacts) => number} */ f) =>
      mine.reduce((a, s) => a + f(s), 0);
    return {
      variant,
      activeStudents: active.length,
      impressions: sum((s) => s.impressions),
      likes: sum((s) => s.likes),
      matches: sum((s) => s.matches),
      goodConversations: sum((s) => s.good),
      studentsWithMatch7d: active.filter((s) => s.matches > 0).length,
      topDecileLikeShare: topShare(likes, profiles),
      returnD7Cohort: mine.filter((s) => s.inD7).length,
      returnD7: mine.filter((s) => s.inD7 && s.returnedD7).length,
      returnD30Cohort: mine.filter((s) => s.inD30).length,
      returnD30: mine.filter((s) => s.inD30 && s.returnedD30).length,
      reports: sum((s) => s.reports),
      blocks: sum((s) => s.blocks),
    };
  });
}

/** The ratios the dashboard and the A/B decision rule use. @param {{ activeStudents: number, likes: number, matches: number, goodConversations: number, studentsWithMatch7d: number, impressions: number, reports: number, blocks: number }} row */
export function ratios(row) {
  const per = (/** @type {number} */ a, /** @type {number} */ b) => (b > 0 ? a / b : null);
  return {
    goodConversationsPerActiveStudent: per(row.goodConversations, row.activeStudents),
    matchesPer100Likes: per(row.matches * 100, row.likes),
    shareWithMatch: per(row.studentsWithMatch7d, row.activeStudents),
    reportsAndBlocksPer1000Impressions: per((row.reports + row.blocks) * 1000, row.impressions),
  };
}

/** Groups smaller than this are never shown (the report is aggregate-only). */
export const MIN_GROUP = 20;
const GENDER_NAME = /** @type {Record<number, string>} */ ({
  0: 'women',
  1: 'men',
  2: 'non_binary',
});

/**
 * @typedef {object} ProfileFacts
 * @property {number} gender  Gender code (0, 1, 2).
 * @property {boolean} isNew  Joined within the last 14 days of the month.
 * @property {number} impressions @property {number} likes  Likes received.
 */

/**
 * The monthly fairness report. Groups: all profiles, new profiles versus the rest, and gender
 * (aggregate only, never for a group under MIN_GROUP). No other attribute is ever read.
 * @param {readonly ProfileFacts[]} profiles
 */
export function fairnessReport(profiles) {
  const imp = profiles.map((p) => p.impressions);
  const likes = profiles.map((p) => p.likes);
  const mean = (/** @type {readonly number[]} */ xs) =>
    xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  const share = (/** @type {readonly number[]} */ xs, /** @type {number} */ total) =>
    total > 0 ? xs.reduce((a, b) => a + b, 0) / total : null;
  const totalImp = imp.reduce((a, b) => a + b, 0);
  const totalLikes = likes.reduce((a, b) => a + b, 0);
  const newOnes = profiles.filter((p) => p.isNew);
  const old = profiles.filter((p) => !p.isNew);
  const meanNew = mean(newOnes.map((p) => p.impressions));
  const meanOld = mean(old.map((p) => p.impressions));
  return {
    profiles: profiles.length,
    exposure: {
      gini: gini(imp),
      top10Share: topShare(
        imp.filter((n) => n > 0),
        profiles.length,
      ),
      neverShown: profiles.filter((p) => p.impressions === 0).length,
    },
    likes: {
      gini: gini(likes),
      top10Share: topShare(
        likes.filter((n) => n > 0),
        profiles.length,
      ),
    },
    newProfiles: {
      count: newOnes.length,
      meanImpressions: newOnes.length >= MIN_GROUP ? meanNew : null,
      othersMeanImpressions: meanOld,
      ratio: newOnes.length >= MIN_GROUP && meanOld ? (meanNew ?? 0) / meanOld : null,
    },
    byGender: Object.keys(GENDER_NAME).map((code) => {
      const group = profiles.filter((p) => p.gender === Number(code));
      const shown = group.length >= MIN_GROUP;
      return {
        group: GENDER_NAME[Number(code)],
        profiles: shown ? group.length : null,
        impressionShare: shown
          ? share(
              group.map((p) => p.impressions),
              totalImp,
            )
          : null,
        likeShare: shown
          ? share(
              group.map((p) => p.likes),
              totalLikes,
            )
          : null,
        meanImpressions: shown ? mean(group.map((p) => p.impressions)) : null,
      };
    }),
  };
}
