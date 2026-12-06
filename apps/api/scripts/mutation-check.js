// @ts-check
/**
 * Phase 15A, Stage 6: a mutation check on the security-critical domain code. Each mutant is a
 * small, plausible bug (a flipped comparison, a dropped condition). The script applies it,
 * runs the unit tests that guard that code, and expects them to FAIL; it then restores the
 * file. A mutant the tests do not catch ("survived") fails the check.
 *
 * Usage: node scripts/mutation-check.js   (from apps/api; about a minute)
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

/** @type {{ file: string, from: string, to: string, tests: string[], why: string }[]} */
const MUTANTS = [
  {
    file: 'src/modules/safety/domain/reports.js',
    from: "if (category === 'intimate_image' || category === 'impersonation') return 'ncii';",
    to: "if (category === 'intimate_image') return 'ncii';",
    tests: ['test/modules/phase15a/safety-rules.test.js'],
    why: 'impersonation must be on the 2-hour NCII track',
  },
  {
    file: 'src/modules/safety/domain/reports.js',
    from: "if (reason === 'fake_profile' && photosAreMine) return 'impersonation';",
    to: "if (reason === 'fake_profile' || photosAreMine) return 'impersonation';",
    tests: ['test/modules/phase15a/safety-rules.test.js'],
    why: '"photos are mine" maps only a fake profile to impersonation',
  },
  {
    file: 'src/modules/safety/domain/reports.js',
    from: 'pending && ageHours >= rules.nciiAlertHours',
    to: 'pending && ageHours > rules.nciiAlertHours',
    tests: ['test/modules/phase15a/safety-rules.test.js'],
    why: 'the NCII alert fires at 1 hour, not after it',
  },
  {
    file: 'src/modules/safety/domain/reports.js',
    from: '&& !sent.has(rules.nciiAlertHours)',
    to: '',
    tests: ['test/modules/phase15a/safety-rules.test.js'],
    why: 'the NCII alert is sent once',
  },
  {
    file: 'src/modules/safety/domain/reports.js',
    from: "if (wrongfulReports >= limitAfter) return 'limit';",
    to: "if (wrongfulReports > limitAfter) return 'limit';",
    tests: ['test/modules/phase15a/safety-rules.test.js'],
    why: 'the rate limit starts at the 3rd wrongful report',
  },
  {
    file: '../../packages/domain/src/text-safety.js',
    from: '(?:kill|hurt|beat|find|ruin|destroy)',
    to: '(?:kill|hurt|beat|ruin|destroy)',
    tests: ['test/modules/phase15a/safety-rules.test.js'],
    why: 'the threat rule covers "I\'ll find you"',
  },
  {
    file: 'src/modules/safety/application/grievances.js',
    from: '? s.takedownHours * HOUR_MS',
    to: '? s.urgentHours * HOUR_MS',
    tests: ['test/modules/phase15a/safety-rules.test.js'],
    why: 'a takedown order has 3 hours',
  },
  {
    file: 'src/modules/identity/domain/graduation.js',
    from: 'return graduationDueAt(gradYear, rules.date).getTime() > now.getTime();',
    to: 'return graduationDueAt(gradYear, rules.date).getTime() >= 0;',
    tests: ['test/modules/identity/graduation.test.js'],
    why: 'a graduation year already past is refused at sign-up',
  },
  {
    file: 'src/modules/identity/domain/otp.js',
    from: 'attemptsAfter >= OTP_MAX_ATTEMPTS',
    to: 'attemptsAfter > OTP_MAX_ATTEMPTS',
    tests: ['test/modules/identity/domain.test.js'],
    why: 'the 5th wrong code burns the code',
  },
  {
    file: 'src/modules/identity/domain/session.js',
    from: "    case 'reuse_detected':\n      return 'security';",
    to: "    case 'reuse_detected':\n      return 'signed_out';",
    tests: ['test/modules/identity/domain.test.js', 'test/platform/session-liveness.test.js'],
    why: 'a reused refresh token is shown as a security sign-out',
  },
  // Phase 15B, Stage 5: the club feed rules.
  {
    file: 'src/modules/clubs/domain/rules.js',
    from: 'facts.priorPublished < rules.premodPosts',
    to: 'facts.priorPublished < rules.premodPosts - 1',
    tests: ['test/modules/phase15b/club-rules.test.js'],
    why: "a poster's first 3 posts are reviewed",
  },
  {
    file: 'src/modules/clubs/domain/rules.js',
    from: "if (facts.textReview || facts.imagesInReview) return 'in_review';",
    to: "if (facts.textReview) return 'in_review';",
    tests: ['test/modules/phase15b/club-rules.test.js'],
    why: 'an image held for review holds the post',
  },
  {
    file: 'src/modules/clubs/domain/rules.js',
    from: "if (graduation?.status === 'lapsed') return 'graduation_lapsed';",
    to: '',
    tests: ['test/modules/phase15b/club-rules.test.js'],
    why: 'a lapsed graduation cannot ask for club access',
  },
  {
    file: 'src/modules/clubs/domain/rules.js',
    from: 'return (post.endsAt ?? post.startsAt).getTime() < now.getTime();',
    to: 'return post.startsAt.getTime() < now.getTime();',
    tests: ['test/modules/phase15b/club-rules.test.js'],
    why: 'an event stays in the feed until it ends',
  },
  {
    file: '../../packages/domain/src/text-safety.js',
    from: 'if (hostIn(host, SHORTENER_HOSTS) || hostIn(host, shorteners)) {',
    to: 'if (hostIn(host, shorteners)) {',
    tests: ['test/modules/phase15b/club-rules.test.js'],
    why: 'configured shorteners add to the built-in list',
  },
  {
    file: 'src/modules/profiles/domain/profile.js',
    from: "if ((profile.bio ?? '').trim().length < MIN_BIO_LENGTH) missing.push('bio');",
    to: "if ((profile.bio ?? '').trim().length < 1) missing.push('bio');",
    tests: ['test/modules/profiles/domain.test.js'],
    why: 'a bio under 30 characters does not complete a profile',
  },
  {
    file: 'src/modules/profiles/domain/profile.js',
    from: "if (promptCount < MIN_PROMPTS) missing.push('prompts');",
    to: '',
    tests: ['test/modules/profiles/domain.test.js'],
    why: 'a profile without a prompt answer is not complete',
  },
  {
    file: 'src/modules/profiles/application/views.js',
    from: "profile.relationshipStyleVisibility === 'profile'",
    to: "profile.relationshipStyleVisibility !== 'hidden'",
    tests: ['test/modules/profiles/views.test.js'],
    why: 'a matching-only relationship style never reaches a card',
  },
  {
    file: 'src/modules/profiles/domain/profile.js',
    from: "relationship_style: p.relationshipStyleVisibility === 'hidden' ? null : p.relationshipStyle,",
    to: 'relationship_style: p.relationshipStyle,',
    tests: ['test/modules/profiles/domain.test.js'],
    why: 'a hidden relationship style cannot be a dealbreaker',
  },
  {
    file: 'src/modules/discovery/application/interactions.js',
    from: 'if (end <= cutoff) {',
    to: 'if (start <= cutoff) {',
    tests: ['test/db/interactions.test.js'],
    why: 'a partition is dropped only when all of it is past retention',
  },
  // Phase 17, Stage 5: ranking, learning, collaborative filtering, experiments and fairness.
  {
    file: 'src/modules/discovery/domain/compat.js',
    from: 'failedDealbreaker(a, b) !== null || failedDealbreaker(b, a) !== null',
    to: 'failedDealbreaker(a, b) !== null',
    tests: ['test/modules/discovery/stage1.test.js'],
    why: 'a dealbreaker rules a pair out in both directions',
  },
  {
    file: 'src/modules/discovery/domain/compat.js',
    from: "if (a && b && a !== b) return field;\n    } else if (field === 'diet') {",
    to: "if (a !== b) return field;\n    } else if (field === 'diet') {",
    tests: ['test/modules/discovery/stage1.test.js'],
    why: 'an unanswered smoking value never excludes anyone',
  },
  {
    file: 'src/modules/discovery/domain/ranking.js',
    from: 'if (gate === 0) return [];',
    to: '',
    tests: ['test/modules/discovery/ranking.test.js', 'test/modules/discovery/stage1.test.js'],
    why: 'a gated-out candidate (exposure cap) is dropped from the deck',
  },
  {
    file: 'src/modules/discovery/domain/ranking.js',
    from: 'if (applies === false || replaced?.includes(id)) continue;',
    to: 'if (replaced?.includes(id)) continue;',
    tests: ['test/modules/phase17/taste.test.js', 'test/modules/discovery/stage1.test.js'],
    why: 'a scorer that does not apply adds nothing to the total',
  },
  {
    file: 'src/modules/discovery/domain/taste.js',
    from: 'if (swipesInWindow < SELECTIVITY_MIN || likeRate <= threshold) return SCALE;',
    to: 'if (likeRate <= threshold) return SCALE;',
    tests: ['test/modules/phase17/taste.test.js'],
    why: 'under 20 swipes a like always counts in full',
  },
  {
    file: 'src/modules/discovery/domain/taste.js',
    from: 'viewer.n < minSwipes || candidate.n < minSwipes',
    to: 'viewer.n < minSwipes && candidate.n < minSwipes',
    tests: ['test/modules/phase17/taste.test.js'],
    why: 'learned relevance needs enough swipes from both people',
  },
  {
    file: 'src/modules/discovery/domain/taste.js',
    from: 'relevance: Math.sqrt(taste * reciprocity)',
    to: 'relevance: taste',
    tests: ['test/modules/phase17/taste.test.js'],
    why: 'relevance includes the chance they like back',
  },
  {
    file: 'src/modules/discovery/domain/taste.js',
    from: "if (value && value !== 'prefer_not') out.push(`ls:${field}:${value}`);",
    to: 'if (value) out.push(`ls:${field}:${value}`);',
    tests: ['test/modules/phase17/taste.test.js'],
    why: '"prefer not to say" is never a learned feature',
  },
  {
    file: 'src/modules/discovery/domain/cf.js',
    from: 'if (!model.usable) return',
    to: 'if (false) return',
    tests: ['test/modules/phase17/cf.integration.test.js'],
    why: 'a model the trainer did not approve is never used',
  },
  {
    file: 'src/modules/discovery/domain/cf.js',
    from: 'age > gates.maxAgeDays * DAY_MS',
    to: 'age > gates.maxAgeDays * DAY_MS * 100',
    tests: ['test/modules/phase17/cf.integration.test.js'],
    why: 'an old model switches collaborative filtering off',
  },
  {
    file: 'src/modules/discovery/domain/cf.js',
    from: 'lift < gates.minLift',
    to: 'lift < 0',
    tests: ['test/modules/phase17/cf.integration.test.js'],
    why: 'a model that does not beat R4 offline is never used',
  },
  {
    file: 'src/modules/discovery/domain/experiments.js',
    from: 'if (!CONFIG_KEYS.has(key)) return `${key} cannot be changed by an experiment`;',
    to: '',
    tests: ['test/modules/phase17/experiments.test.js'],
    why: 'an experiment cannot change a filter or a safety rule',
  },
  {
    file: 'src/modules/discovery/domain/experiments.js',
    from: "return total === 100 ? null : 'variant weights must add up to 100';",
    to: 'return null;',
    tests: ['test/modules/phase17/experiments.test.js'],
    why: 'variant percentages add up to 100',
  },
  {
    file: 'src/modules/discovery/domain/experiments.js',
    from: 'if (bucket < upTo) return v;',
    to: 'if (bucket <= upTo) return v;',
    tests: ['test/modules/phase17/experiments.test.js'],
    why: 'the split follows the weights',
  },
  {
    file: 'src/modules/discovery/domain/metrics.js',
    from: 'const k = Math.max(1, Math.ceil(profiles / 10));',
    to: 'const k = Math.max(1, Math.ceil(profiles / 5));',
    tests: ['test/modules/phase17/experiments.test.js'],
    why: 'the top-10% share is the best tenth of profiles',
  },
  {
    file: 'src/modules/discovery/domain/metrics.js',
    from: 'const shown = group.length >= MIN_GROUP;',
    to: 'const shown = true;',
    tests: ['test/modules/phase17/experiments.test.js'],
    why: 'small gender groups are never shown in the fairness report',
  },
  {
    file: 'src/modules/discovery/application/next-cards.js',
    from: '!blocked.has(id) && !banned.has(id)',
    to: '!blocked.has(id)',
    tests: ['test/modules/phase17/hardening.test.js'],
    why: 'a banned person is never served, whatever their score',
  },
];

let survived = 0;
for (const m of MUTANTS) {
  const path = `${root}${m.file}`;
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed list above
  const original = readFileSync(path, 'utf8');
  if (!original.includes(m.from)) {
    process.stderr.write(`MISSING  ${m.file}: the code to mutate was not found (${m.why})\n`);
    survived += 1;
    continue;
  }
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed list above
    writeFileSync(path, original.replace(m.from, m.to));
    const run = spawnSync('npx', ['vitest', 'run', ...m.tests], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, CI: '1' },
    });
    if (run.status === 0) {
      survived += 1;
      process.stderr.write(`SURVIVED ${m.file}: ${m.why}\n`);
    } else {
      process.stdout.write(`killed   ${m.file}: ${m.why}\n`);
    }
  } finally {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed list above
    writeFileSync(path, original);
  }
}
process.stdout.write(`${MUTANTS.length - survived}/${MUTANTS.length} mutants killed\n`);
process.exitCode = survived === 0 ? 0 : 1;
