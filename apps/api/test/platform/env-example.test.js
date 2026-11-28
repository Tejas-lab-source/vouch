// @ts-check
import { readFile } from 'node:fs/promises';
import { EnvSchema } from '@vouch/contracts';
import { describe, expect, it } from 'vitest';

/**
 * Docker Compose's `env_file` keeps everything after `=` as the value, including a trailing
 * `# comment`. A commented value (for example `SESSIONS_MAX=1   # …`) then fails the env
 * contract and the container refuses to boot (CI, Phase 15A). Comments go on their own line.
 */
// eslint-disable-next-line security/detect-non-literal-fs-filename -- the repository's .env.example
const read = () => readFile(new URL('../../../../.env.example', import.meta.url), 'utf8');

describe('.env.example', () => {
  it('parses against the env contract exactly as Docker Compose reads it', async () => {
    /** @type {Record<string, string>} */
    const env = {};
    for (const line of (await read()).split('\n')) {
      const match = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
      if (match) env[String(match[1])] = String(match[2]);
    }
    const result = EnvSchema.safeParse({ ...env, JWT_SIGNING_KEYS: env.JWT_SIGNING_KEYS || '[]' });
    expect(result.error?.issues ?? []).toEqual([]);
  });

  it('has no inline comment after a value that is set', async () => {
    const text = await read();
    const offenders = text
      .split('\n')
      .filter((line) => /^[A-Z][A-Z0-9_]*=/.test(line) && /\s#/.test(line));
    expect(offenders).toEqual([]);
  });
});
