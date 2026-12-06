// @ts-check

/**
 * @typedef {object} Scored
 * @property {{ userId: string, collegeId?: string, interests?: readonly number[] }} candidate
 * @property {Map<string, { score: number, reason: string, applies?: boolean }>} scores  Scorer id → output.
 */

/**
 * @typedef {object} Ranked
 * @property {string} userId
 * @property {number} total
 * @property {string[]} reasons
 * @property {boolean} isNew
 * @property {string | undefined} collegeId
 * @property {number} [topInterest]  The candidate's first-picked interest (variety rule).
 * @property {0 | 1} [slot]  0 ranked, 1 exploration (Phase 17).
 */

/**
 * @typedef {object} RankingConfig
 * @property {number} base  Added to every candidate's total.
 * @property {Map<string, number>} weights  Scorer id → weight.
 * @property {readonly string[]} gates  Scorer ids that multiply the total (exposure cap).
 * @property {string} newUserScorer  Scorer id whose positive score marks a boosted new user.
 * @property {number} maxNewUsersTop  At most this many boosted new users in the first slots.
 * @property {number} diversifySlots
 * @property {number} size
 * @property {{ every: number, seed: number, goodEnough: number } | null} [exploration]
 *   Phase 17: every `every`-th slot is a good-enough candidate from outside the top ranks, drawn
 *   with a PRNG seeded per build; `goodEnough` is the share of the deck's median total it needs.
 * @property {{ id: string, ids: readonly string[] } | null} [replaces]  Phase 17, Stage 2: when the
 *   scorer `id` reports `applies: true`, it takes the place of the scorers in `ids` for that candidate.
 * @property {number} [maxRun]  Phase 17: no more than this many in a row with the same top interest.
 */

/**
 * Hand-tuned ranking: total = gates × (base + Σ weight × score). Gated-out candidates are
 * dropped. Ties keep the candidate source's order (most recently active first).
 * @param {readonly Scored[]} scored
 * @param {RankingConfig} config
 * @returns {Ranked[]}
 */
export function rank(scored, config) {
  const ranked = scored.flatMap((entry) => {
    let sum = config.base;
    let gate = 1;
    /** @type {string[]} */
    const reasons = [];
    const learned = config.replaces ? entry.scores.get(config.replaces.id) : undefined;
    const replaced = learned?.applies === true ? config.replaces?.ids : undefined;
    for (const [id, { score, reason, applies }] of entry.scores) {
      if (applies === false || replaced?.includes(id)) continue;
      reasons.push(`${id}=${score.toFixed(2)} (${reason})`);
      if (config.gates.includes(id)) gate *= score;
      else sum += (config.weights.get(id) ?? 0) * score;
    }
    if (gate === 0) return [];
    return [
      {
        userId: entry.candidate.userId,
        total: gate * sum,
        reasons,
        isNew: (entry.scores.get(config.newUserScorer)?.score ?? 0) > 0,
        collegeId: entry.candidate.collegeId,
        topInterest: entry.candidate.interests?.[0],
        slot: /** @type {0 | 1} */ (0),
      },
    ];
  });
  ranked.sort((a, b) => b.total - a.total);
  if (!config.exploration && !config.maxRun) return diversify(ranked, config).slice(0, config.size);
  return arrange(ranked, config);
}

/**
 * mulberry32: a small seeded PRNG, so a build's exploration slots can be reproduced.
 * @param {number} seed
 */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Phase 17 arrangement: the main list is diversified (same college, new users, and no more than
 * `maxRun` in a row with the same top interest), then every `every`-th slot is replaced by an
 * exploration candidate.
 * @param {Ranked[]} ranked  Sorted best first.
 * @param {RankingConfig} config
 * @returns {Ranked[]}
 */
function arrange(ranked, config) {
  const { size, exploration } = config;
  const slots = exploration
    ? Array.from({ length: size }, (_, i) => i).filter((i) => (i + 1) % exploration.every === 0)
        .length
    : 0;
  const mainSize = size - slots;
  const window = ranked.slice(0, mainSize + 10);
  const arranged = diversify(window, config, config.maxRun);
  const main = arranged.slice(0, mainSize);
  if (!exploration) return main;
  // Outside the top: what the arrangement left over, and everything ranked below the window.
  const median = main[Math.floor(main.length / 2)]?.total ?? 0;
  const pool = [...arranged.slice(mainSize), ...ranked.slice(mainSize + 10)].filter(
    (r) => r.total >= exploration.goodEnough * median,
  );
  const random = seededRandom(exploration.seed);
  /** @type {Ranked[]} */
  const out = [];
  let next = 0;
  for (let i = 0; i < size; i += 1) {
    const explore = (i + 1) % exploration.every === 0 && pool.length > 0;
    if (explore) {
      const [picked] = pool.splice(Math.floor(random() * pool.length), 1);
      if (picked) {
        out.push({ ...picked, slot: 1 });
        continue;
      }
    }
    // eslint-disable-next-line security/detect-object-injection -- fixed keys
    const take = main[next];
    if (take) {
      out.push(take);
      next += 1;
    } else {
      // Fewer ranked candidates than slots: the rest of the pool, best first.
      const [rest] = pool.splice(0, 1);
      if (rest) out.push(rest);
    }
  }
  return out;
}

/**
 * Reorders the first slots greedily: the best remaining candidate that is not from the same
 * college as the previous card and does not exceed the new-user allowance. When no candidate
 * fits, the best remaining one is taken anyway. Later slots keep their ranked order.
 * @param {readonly Ranked[]} ranked
 * @param {Pick<RankingConfig, 'maxNewUsersTop' | 'diversifySlots'>} config
 * @param {number} [maxRun]  Phase 17: at most this many in a row with the same top interest (0 = off).
 * @returns {Ranked[]}
 */
export function diversify(ranked, { maxNewUsersTop, diversifySlots }, maxRun = 0) {
  const rest = [...ranked];
  /** @type {Ranked[]} */
  const top = [];
  let newUsers = 0;
  // Phase 17: the variety rule runs over the whole list, the Phase 7 rules over the first slots.
  const limit = maxRun > 0 ? rest.length : diversifySlots;
  while (top.length < limit && rest.length > 0) {
    const previous = top.at(-1);
    const early = top.length < diversifySlots;
    const run = top.slice(-maxRun);
    const fits = (/** @type {Ranked} */ r) =>
      (!early || !r.isNew || newUsers < maxNewUsersTop) &&
      (!early ||
        previous === undefined ||
        r.collegeId === undefined ||
        r.collegeId !== previous.collegeId) &&
      !(
        maxRun > 0 &&
        r.topInterest !== undefined &&
        run.length === maxRun &&
        run.every((x) => x.topInterest === r.topInterest)
      );
    const index = Math.max(0, rest.findIndex(fits));
    const [chosen] = rest.splice(index, 1);
    if (!chosen) break;
    if (chosen.isNew) newUsers += 1;
    top.push(chosen);
  }
  return [...top, ...rest];
}
