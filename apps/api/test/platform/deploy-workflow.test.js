// @ts-check
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed repository file
const workflow = readFileSync(
  new URL('../../../../.github/workflows/deploy.yml', import.meta.url),
  'utf8',
);
/** The text of one job (from its key to the next job or the end). @param {string} name */
const job = (name) => {
  const start = workflow.indexOf(`\n  ${name}:\n`);
  const next = workflow.slice(start + 1).search(/\n {2}[a-z][\w-]*:\n/);
  return next === -1 ? workflow.slice(start) : workflow.slice(start, start + 1 + next);
};

/**
 * Phase 32 (ADR 0145): staging and production skip cleanly when their environment is not set
 * up, and production never deploys by itself when staging was skipped.
 */
describe('deploy workflow (Phase 32)', () => {
  it('production runs only after staging really deployed', () => {
    const production = job('production');
    expect(production).toMatch(/needs: staging\n/);
    expect(production).toMatch(/\n {4}if: needs\.staging\.outputs\.deployed == 'true'\n/);
    expect(job('staging')).toMatch(
      /outputs:\n {6}deployed: \$\{\{ steps\.setup\.outputs\.ready \}\}/,
    );
  });

  it('every named step after the setup check waits for it, in both jobs', () => {
    for (const name of ['staging', 'production']) {
      const text = job(name);
      expect(text, name).toMatch(/- name: Is \w+ set up\?\n {8}id: setup/);
      const steps = text.split('\n      - name: ').slice(1);
      for (const step of steps) {
        if (step.startsWith('Is ')) continue;
        expect(step.split('\n')[1], `${name}: ${step.split('\n')[0]}`).toMatch(
          /^ {8}if: steps\.setup\.outputs\.ready == 'true'/,
        );
      }
    }
  });
});
