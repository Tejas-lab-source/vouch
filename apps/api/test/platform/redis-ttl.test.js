// @ts-check
/* eslint-disable security/detect-non-literal-fs-filename -- walks the repository's own source tree */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Phase 27, Stage 5 (docs/ops/redis.md): the Key Value instance runs with `noeviction`, so a key
 * written without an expiry stays until someone deletes it. This test flags Redis writes in
 * module adapters and the platform that set no TTL nearby.
 *
 * A write passes when, within the same statement window (6 lines either side) or, for Lua, the
 * same script, there is an EXPIRE / PEXPIRE / `'EX'` / `'PX'` / KEEPTTL, or a comment
 * `redis-ttl: <why>` explaining why the key is permanent or keeps an existing TTL. Add such a
 * comment only for keys listed as permanent in docs/ops/redis.md.
 */
const SRC = fileURLToPath(new URL('../../src', import.meta.url));

/** @param {string} dir @returns {string[]} */
function jsFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return jsFiles(path);
    return path.endsWith('.js') ? [path] : [];
  });
}

const SCANNED = [
  ...readdirSync(join(SRC, 'modules')).flatMap((m) => {
    try {
      return jsFiles(join(SRC, 'modules', m, 'adapters'));
    } catch {
      return [];
    }
  }),
  ...jsFiles(join(SRC, 'platform')),
];

const JS_WRITE =
  /\.(set|setnx|hset|hmset|hsetnx|hincrby|hincrbyfloat|incr|incrby|incrbyfloat|decr|decrby|zadd|zincrby|sadd|lpush|rpush|xadd|geoadd|pfadd|append|setbit)\(/;
const LUA_WRITE = /redis\.call\('(SET|HSET|HINCRBY|INCR|INCRBY|ZADD|SADD|LPUSH|RPUSH|GEOADD)'/;
const TTL = /expire|'EX'|'PX'|KEEPTTL|redis-ttl:/i;
/** A Redis receiver somewhere in the statement (not a JS Map or Set). */
const REDIS_RECEIVER = /\b(redis|r|batch|multi|pipeline|tx)\b[\s\S]*$|\.multi\(\)|\.pipeline\(\)/;

/**
 * @param {string} source
 * @returns {string[]} `line: code` for every write without a TTL
 */
export function writesWithoutTtl(source) {
  const lines = source.split('\n');
  /** @type {string[]} */
  const found = [];
  // Lua scripts: one template literal is one unit.
  for (const m of source.matchAll(/`([^`]*redis\.call[^`]*)`/g)) {
    const script = m[1] ?? '';
    const before = source.slice(Math.max(0, (m.index ?? 0) - 300), m.index ?? 0);
    if (LUA_WRITE.test(script) && !TTL.test(script) && !/redis-ttl:/.test(before)) {
      const line = source.slice(0, m.index ?? 0).split('\n').length;
      found.push(`${line}: Lua script writes without EXPIRE`);
    }
  }
  lines.forEach((line, i) => {
    if (!JS_WRITE.test(line) || line.includes('redis.call(')) return;
    // The statement up to this call: back to the previous line ending a statement or block.
    let start = i;
    while (start > 0 && !/[;{]\s*$/.test(lines[start - 1] ?? '')) start -= 1;
    const statement = lines.slice(start, i + 1).join('\n');
    if (!REDIS_RECEIVER.test(statement)) return;
    const window = lines.slice(Math.max(0, i - 6), i + 7).join('\n');
    if (!TTL.test(window)) found.push(`${i + 1}: ${line.trim()}`);
  });
  return found;
}

describe('Redis writes carry a TTL (Phase 27, Stage 5)', () => {
  it('flags a write with no expiry and accepts one with an expiry or a reason', () => {
    expect(writesWithoutTtl(`await redis.sadd(key, id);`)).toHaveLength(1);
    expect(writesWithoutTtl(`await redis.multi().sadd(key, id).expire(key, 60).exec();`)).toEqual(
      [],
    );
    expect(writesWithoutTtl(`await redis.set(key, '1', 'EX', 60);`)).toEqual([]);
    expect(writesWithoutTtl(`// redis-ttl: work queue, drained\nawait redis.rpush(q, x);`)).toEqual(
      [],
    );
    expect(writesWithoutTtl("const S = `redis.call('SADD', KEYS[1], ARGV[1])`;")).toHaveLength(1);
    expect(
      writesWithoutTtl(
        "const S = `redis.call('SADD', KEYS[1], 'x') redis.call('EXPIRE', KEYS[1], 9)`;",
      ),
    ).toEqual([]);
    // A JS Map is not Redis.
    expect(writesWithoutTtl(`const m = new Map();\nm.set('a', 1);`)).toEqual([]);
  });

  it('every Redis write in module adapters and the platform sets a TTL or says why not', () => {
    const offenders = SCANNED.flatMap((file) =>
      writesWithoutTtl(readFileSync(file, 'utf8')).map((w) => `${relative(SRC, file)}:${w}`),
    );
    expect(SCANNED.length).toBeGreaterThan(30);
    expect(offenders).toEqual([]);
  });
});
