// @ts-check
import { ApiError } from '@vouch/api-client';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { errorKey, useVerification } from '../src/index.js';
import { fakeApi, wrapper } from './support.jsx';

const ID = (/** @type {number} */ n) => `01936f3e-8a4b-7c2d-9e1f-${String(n).padStart(12, '0')}`;

/** Upload fix (ADR 0146): the photo step prepares on the device and sends through our API. */
describe('verification photo step', () => {
  const photoIo = () => ({
    prepare: vi.fn(async () => ({
      body: new Blob(['jpeg'], { type: 'image/jpeg' }),
      contentType: /** @type {const} */ ('image/jpeg'),
      sizeBytes: 4,
      width: 2048,
      height: 1536,
    })),
  });
  const target = (/** @type {number} */ n) => ({
    uploadId: ID(n),
    url: `http://api/v1/verification/uploads/${ID(n)}`,
    method: 'PUT',
    headers: { 'content-type': 'image/jpeg' },
  });

  it('reference photo: prepare → create (prepared size) → PUT bytes to the API → submit', async () => {
    const api = fakeApi({
      'POST /v1/verification/reference-photo/uploads': () => [
        201,
        { uploadId: ID(1), photo: target(1), expiresAt: '2026-12-31T10:00:00.000Z' },
      ],
      'PUT /v1/verification/uploads/:id': () => [200, { stored: true }],
      'POST /v1/verification/reference-photo': () => [200, { stored: true }],
    });
    const io = photoIo();
    const { Wrapper } = wrapper(api, { photoIo: io });
    const { result } = renderHook(() => useVerification(), { wrapper: Wrapper });
    const file = { name: 'big-camera-photo.jpg', size: 14_000_000, type: 'image/jpeg' };
    await act(async () => {
      await result.current.uploadReference.mutateAsync(file);
    });
    expect(io.prepare).toHaveBeenCalledWith(file);
    const uploads = api.calls.filter((c) => !c.route.startsWith('GET '));
    expect(uploads.map((c) => c.route)).toEqual([
      'POST /v1/verification/reference-photo/uploads',
      'PUT /v1/verification/uploads/:id',
      'POST /v1/verification/reference-photo',
    ]);
    // The create call declares the prepared JPEG, not the 14 MB original.
    expect(uploads[0]?.body).toEqual({ photo: { contentType: 'image/jpeg', sizeBytes: 4 } });
    expect(uploads[1]?.headers['content-type']).toBe('image/jpeg');
    expect(uploads[1]?.headers.authorization).toBe('Bearer token');
    expect(uploads[1]?.body).toBeInstanceOf(Blob);
    expect(uploads[2]?.body).toEqual({ uploadId: ID(1) });
  });

  it('student ID: both sides prepared and sent to the API before the submit', async () => {
    const api = fakeApi({
      'POST /v1/verification/id-documents/uploads': () => [
        201,
        {
          submissionId: ID(9),
          front: target(2),
          back: target(3),
          expiresAt: '2026-12-31T10:00:00.000Z',
        },
      ],
      'PUT /v1/verification/uploads/:id': () => [200, { stored: true }],
      'POST /v1/verification/id-card': () => [201, { status: 'pending' }],
    });
    const io = photoIo();
    const { Wrapper } = wrapper(api, { photoIo: io });
    const { result } = renderHook(() => useVerification(), { wrapper: Wrapper });
    await act(async () => {
      await result.current.uploadId.mutateAsync({ front: {}, back: {} });
    });
    expect(io.prepare).toHaveBeenCalledTimes(2);
    expect(api.count('PUT /v1/verification/uploads/:id')).toBe(2);
  });

  it('each failure has its own message, never the general one', () => {
    /** @param {string} code @param {Record<string, unknown>} [details] */
    const err = (code, details) => new ApiError({ code, message: 'x', status: 400, details });
    expect(errorKey(err('FILE_TOO_LARGE'))).toBe('upload.error.tooLarge');
    expect(errorKey(err('UNSUPPORTED_MEDIA_TYPE'))).toBe('upload.error.type');
    expect(errorKey(err('UNSUPPORTED_MEDIA_TYPE', { format: 'heic' }))).toBe('upload.error.heic');
    expect(errorKey(err('IMAGE_UNREADABLE'))).toBe('upload.error.unreadable');
    expect(errorKey(err('STORAGE_UNAVAILABLE'))).toBe('upload.error.storage');
    expect(errorKey(err('VERIFICATION_STEP_MISSING'))).toBe('upload.error.step');
    expect(errorKey(err('UPLOAD_NOT_UPLOADED'))).toBe('upload.error.again');
    expect(errorKey(err('NETWORK'))).toBe('common.offline');
  });
});
