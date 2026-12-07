// @ts-check
import { BLOCKLIST_SEED } from '../domain/blocklist-seed.js';
import { compileBlocklist, matchBlocklist, worstHit } from '../domain/blocklist.js';
import {
  buildNameIndex,
  checkIdentity,
  compileRoll,
  nameWords,
} from '../domain/identity-filter.js';
import { normaliseTerm } from '../domain/normalise.js';

/**
 * Layers 1 and 1b of Gossip moderation (ADR 0073, 0074): the identity filter against the real
 * names at the college (read from the published view, cached for a short time, never stored) and
 * the versioned blocklist. FAIL CLOSED: when the names or the blocklist cannot be loaded, the
 * result says `unavailable` and the caller holds the post.
 * @param {import('../ports.js').GossipDeps} deps
 */
export function makeLayer1(deps) {
  const { uow, read, clock, newId, settings, logger } = deps;

  /** @type {Map<string, { at: number, data: { names: ReturnType<typeof buildNameIndex>, roll: RegExp | null } }>} */
  const namesCache = new Map();
  /** @type {{ version: number, compiled: ReturnType<typeof compileBlocklist> } | null} */
  let listCache = null;

  /** The names of a college and its roll pattern. Throws when the view cannot be read. @param {string} collegeId */
  async function nameData(collegeId) {
    const cached = namesCache.get(collegeId);
    const now = clock.now().getTime();
    if (cached && now - cached.at < settings.namesCacheSeconds * 1000) return cached.data;
    const [names, rollSource] = await read(async (stores) =>
      Promise.all([stores.colleges.names(collegeId), stores.colleges.rollRegex(collegeId)]),
    );
    const data = {
      names: buildNameIndex(nameWords(names)),
      roll: compileRoll(rollSource ?? settings.rollRegex),
    };
    namesCache.set(collegeId, { at: now, data });
    return data;
  }

  /** Seeds the starting list the first time it is empty (once, under the list lock). */
  async function seedIfEmpty() {
    await uow.run(async ({ stores }) => {
      await stores.blocklist.lock();
      if ((await stores.blocklist.total()) > 0) return;
      const at = clock.now();
      const version = await stores.blocklist.bump(at);
      for (const [term, category, severity, lang] of BLOCKLIST_SEED) {
        await stores.blocklist.insert({
          id: newId(),
          term,
          norm: normaliseTerm(term),
          severity,
          category,
          lang,
          wholeWord: false,
          version,
          by: null,
          at,
        });
      }
    });
  }

  /** The compiled blocklist at its current version. Throws when empty or unreadable. */
  async function blocklist() {
    let version = await read((stores) => stores.blocklist.version());
    if (version === 0) {
      await seedIfEmpty();
      version = await read((stores) => stores.blocklist.version());
    }
    if (listCache && listCache.version === version) return listCache;
    const terms = await read((stores) => stores.blocklist.activeTerms());
    // An empty list is a failure to load, not "nothing is banned".
    if (terms.length === 0) throw new Error('blocklist is empty');
    listCache = { version, compiled: compileBlocklist(/** @type {any} */ (terms)) };
    return listCache;
  }

  /**
   * The instant identity checks only (live hints and precheck).
   * @param {string} collegeId @param {string} text
   */
  async function identityIssues(collegeId, text) {
    const data = await nameData(collegeId);
    return checkIdentity(text, data);
  }

  /**
   * Layers 1 and 1b for a post.
   * @param {string} collegeId @param {string} text
   * @returns {Promise<{ unavailable: true } | { unavailable: false, version: number, identity: import('../domain/identity-filter.js').IdentityIssue[], hit: import('../domain/blocklist.js').BlockHit | null }>}
   */
  async function check(collegeId, text) {
    try {
      const [data, list] = await Promise.all([nameData(collegeId), blocklist()]);
      return {
        unavailable: false,
        version: list.version,
        identity: checkIdentity(text, data),
        hit: worstHit(matchBlocklist(text, list.compiled)),
      };
    } catch (error) {
      // Names or blocklist could not be loaded: the caller holds the post. Only the error class
      // is logged, never the text.
      logger.error({ err: /** @type {any} */ (error)?.name }, 'gossip layer 1 data unavailable');
      return { unavailable: true };
    }
  }

  /** Forgets the cached list and names (after an admin change). */
  function reset() {
    listCache = null;
    namesCache.clear();
  }

  return { check, identityIssues, blocklist, nameData, reset, seedIfEmpty };
}
