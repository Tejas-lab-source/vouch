// @ts-check

/**
 * Signed URLs for the owner's own privately stored photos (the owner always sees their photos).
 * Returns a synchronous lookup for the view builders, so the views stay pure.
 * @param {Pick<import('../ports.js').MediaApi, 'signedPhotoUrl'>} media
 * @param {readonly import('../ports.js').PhotoRecord[]} photos
 * @param {import('../ports.js').ProfilesDeps['metrics']} [metrics]
 * @returns {Promise<(key: string) => string>}
 */
export async function signedLookup(media, photos, metrics) {
  const keys = photos
    .filter((p) => p.status === 'approved' && p.location === 'private')
    .flatMap((p) => [p.key400, p.key1080])
    .filter((k) => typeof k === 'string');
  const sign = media.signedPhotoUrl;
  if (!sign || keys.length === 0) return () => '';
  metrics?.count(
    'vouch_profile_privacy_signed_urls_total',
    'Presigned GET URLs issued for private photos.',
    {},
    keys.length,
  );
  const urls = new Map(
    await Promise.all(keys.map(async (k) => /** @type {[string, string]} */ ([k, await sign(k)]))),
  );
  return (key) => urls.get(key) ?? '';
}
