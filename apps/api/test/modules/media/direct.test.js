// @ts-check
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { createSharpProcessor } from '../../../src/modules/media/adapters/image/sharp.js';
import {
  checkImageBytes,
  createImageSlots,
  makeDirectUploads,
  VERIFICATION_MAX_EDGE,
} from '../../../src/modules/media/application/direct.js';
import { otherPhotoFormat } from '../../../src/modules/media/domain/upload.js';
import { hasGpsIfd, jpegWithGps, png } from './images.js';

const MAX = 10 * 1024 * 1024;
/** The first bytes of an iPhone HEIC photo (an ISO-BMFF `ftyp` box with brand `heic`). */
const heic = Buffer.concat([
  Buffer.from([0, 0, 0, 0x18]),
  Buffer.from('ftypheic'),
  Buffer.from([0, 0, 0, 0]),
  Buffer.from('mif1heic'),
  Buffer.alloc(64),
]);

/** Upload fix (ADR 0146): images sent to the API are checked and cleaned in memory. */
describe('direct uploads: the checks', () => {
  it('reads the real type from the bytes, not from what the client says', async () => {
    expect(checkImageBytes(await jpegWithGps({ width: 40, height: 30 }), MAX).type).toBe(
      'image/jpeg',
    );
    expect(checkImageBytes(await png(10, 10), MAX).type).toBe('image/png');
    for (const bytes of [Buffer.from('<svg/>'), Buffer.from('GIF89a....'), Buffer.alloc(0)]) {
      expect(() => checkImageBytes(bytes, MAX)).toThrow(
        expect.objectContaining({ code: 'UNSUPPORTED_MEDIA_TYPE' }),
      );
    }
    expect(() => checkImageBytes('not a buffer', MAX)).toThrow(
      expect.objectContaining({ code: 'UNSUPPORTED_MEDIA_TYPE' }),
    );
  });

  it('names HEIC (iPhone) photos so the app can say so', () => {
    expect(otherPhotoFormat(heic)).toBe('heic');
    expect(() => checkImageBytes(heic, MAX)).toThrow(
      expect.objectContaining({ code: 'UNSUPPORTED_MEDIA_TYPE', details: { format: 'heic' } }),
    );
  });

  it('refuses more than the size limit', async () => {
    const big = Buffer.concat([await jpegWithGps({ width: 20, height: 20 }), Buffer.alloc(MAX)]);
    expect(() => checkImageBytes(big, MAX)).toThrow(
      expect.objectContaining({ code: 'FILE_TOO_LARGE' }),
    );
  });
});

describe('direct uploads: verification images', () => {
  const images = createSharpProcessor({ maxPixels: 40_000_000, quality: 82 });
  const deps = (/** @type {any} */ extra = {}) =>
    /** @type {any} */ ({
      useCase: (/** @type {string} */ _n, /** @type {any} */ fn) => fn,
      read: async () => null,
      storage: { write: vi.fn(async () => {}) },
      images,
      settings: { uploadMaxBytes: MAX },
      logger: { warn: vi.fn() },
      ...extra,
    });

  it('shrinks to 2048 px, turns it upright and drops every bit of metadata (GPS)', async () => {
    const sent = await jpegWithGps({ width: 4000, height: 3000 }); // EXIF orientation 6
    const { prepareVerificationImage } = makeDirectUploads(deps());
    const out = await prepareVerificationImage(sent);
    const meta = await sharp(out).metadata();
    expect(meta).toMatchObject({ format: 'jpeg', width: 1536, height: VERIFICATION_MAX_EDGE });
    expect(meta.exif).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect(hasGpsIfd(meta.exif)).toBe(false);
    expect(out.includes(Buffer.from('VouchTestCam'))).toBe(false);
  });

  it('a small photo is never enlarged', async () => {
    const { prepareVerificationImage } = makeDirectUploads(deps());
    const meta = await sharp(
      await prepareVerificationImage(await jpegWithGps({ width: 640, height: 480 })),
    ).metadata();
    expect([meta.width, meta.height]).toEqual([480, 640]);
  });

  it('refuses a picture with too many pixels before decoding it (memory)', async () => {
    const tiny = createSharpProcessor({ maxPixels: 1000, quality: 82 });
    const { prepareVerificationImage } = makeDirectUploads(deps({ images: tiny }));
    await expect(prepareVerificationImage(await png(100, 100))).rejects.toMatchObject({
      code: 'FILE_TOO_LARGE',
    });
  });

  it('a file that only looks like a JPEG is refused as unreadable', async () => {
    const { prepareVerificationImage } = makeDirectUploads(deps());
    const fake = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
    await expect(prepareVerificationImage(fake)).rejects.toMatchObject({
      code: 'UNSUPPORTED_MEDIA_TYPE',
    });
  });
});

describe('direct uploads: profile, club and event images', () => {
  const pending = {
    id: 'u1',
    status: 'pending',
    contentType: 'image/jpeg',
    maxBytes: MAX,
    rawKey: 'uploads/raw/u1',
  };
  const deps = (/** @type {any} */ extra = {}) =>
    /** @type {any} */ ({
      useCase: (/** @type {string} */ _n, /** @type {any} */ fn) => fn,
      read: async (/** @type {any} */ fn) =>
        fn({ uploads: { findForUser: async () => extra.upload ?? pending } }),
      storage: extra.storage ?? { write: vi.fn(async () => {}) },
      images: createSharpProcessor({ maxPixels: 40_000_000, quality: 82 }),
      settings: { uploadMaxBytes: MAX },
      logger: extra.logger ?? { warn: vi.fn() },
    });
  const ctx = /** @type {any} */ ({ actor: { kind: 'user', userId: 'me' } });

  it('stores the bytes under the upload, typed as sniffed', async () => {
    const d = deps();
    const bytes = await jpegWithGps({ width: 40, height: 30 });
    await expect(makeDirectUploads(d).uploadContent({ id: 'u1', bytes }, ctx)).resolves.toEqual({
      uploadId: 'u1',
      stored: true,
    });
    expect(d.storage.write).toHaveBeenCalledWith('uploads/raw/u1', bytes, {
      contentType: 'image/jpeg',
    });
  });

  it('a type other than the one declared, or a finished upload, is refused', async () => {
    const png10 = await png(10, 10);
    await expect(
      makeDirectUploads(deps()).uploadContent({ id: 'u1', bytes: png10 }, ctx),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_MEDIA_TYPE' });
    const done = deps({ upload: { ...pending, status: 'processing' } });
    await expect(
      makeDirectUploads(done).uploadContent({ id: 'u1', bytes: png10 }, ctx),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('storage being down is STORAGE_UNAVAILABLE, logged with the code and no personal data', async () => {
    const logger = { warn: vi.fn() };
    const failing = { write: vi.fn(async () => Promise.reject(new TypeError('fetch failed'))) };
    const d = deps({ storage: failing, logger });
    const bytes = await jpegWithGps({ width: 40, height: 30 });
    await expect(
      makeDirectUploads(d).uploadContent({ id: 'u1', bytes }, ctx),
    ).rejects.toMatchObject({ code: 'STORAGE_UNAVAILABLE' });
    expect(logger.warn).toHaveBeenCalledOnce();
    const [fields] = /** @type {any} */ (logger.warn.mock.calls[0]);
    expect(fields).toEqual({
      code: 'STORAGE_UNAVAILABLE',
      where: expect.any(String),
      error: 'TypeError',
    });
  });
});

describe('direct uploads: memory on a 512 MB instance', () => {
  it('runs at most 2 image jobs at once and queues at most 8 more', async () => {
    const slots = createImageSlots(2, 8);
    let running = 0;
    let peak = 0;
    /** @type {() => void} */
    let open = () => {};
    const gate = new Promise((resolve) => {
      open = () => resolve(undefined);
    });
    const job = () =>
      slots(async () => {
        running += 1;
        peak = Math.max(peak, running);
        await gate;
        running -= 1;
      });
    const jobs = Array.from({ length: 10 }, job); // 2 running, 8 waiting
    await expect(job()).rejects.toMatchObject({ code: 'TEMPORARILY_UNAVAILABLE' });
    open();
    await Promise.all(jobs);
    expect(peak).toBe(2);
    await expect(job()).resolves.toBeUndefined(); // the slots are free again
  });
});
