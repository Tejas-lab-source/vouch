// @ts-check
import { z } from 'zod';
import { ImageContentType, MAX_UPLOAD_BYTES } from '../common/codes.js';
import { Timestamp, UploadId } from '../common/ids.js';
import { defineEndpoint, EmptyBody } from './endpoint.js';

export const createUpload = defineEndpoint({
  id: 'createUpload',
  module: 'media',
  method: 'POST',
  path: '/v1/media/uploads',
  auth: 'user',
  summary: 'Start one photo upload; send it with `uploadMediaContent`, then confirm.',
  description:
    'Upload fix (ADR 0146): clients send the bytes to `uploadMediaContent`. The presigned `url` ' +
    'is still returned for older clients (size and content type are fixed in its signature).',
  body: z.strictObject({
    contentType: ImageContentType,
    sizeBytes: z.int().min(1).max(MAX_UPLOAD_BYTES),
    purpose: z
      .literal('profile_photo')
      .optional()
      .describe(
        'Phase 15B (ADR 0040): this route uploads profile photos only (the default). Club images ' +
          'are uploaded through the clubs routes, which check club access.',
      ),
  }),
  response: {
    status: 201,
    schema: z.strictObject({
      uploadId: UploadId,
      url: z.url({ protocol: /^https?$/ }),
      method: z.literal('PUT'),
      headers: z.record(z.string(), z.string()).describe('Headers the upload request must send.'),
      expiresAt: Timestamp,
    }),
  },
  errors: ['UNSUPPORTED_MEDIA_TYPE', 'FILE_TOO_LARGE', 'PHOTO_LIMIT_REACHED'],
});

export const confirmUpload = defineEndpoint({
  id: 'confirmUpload',
  module: 'media',
  method: 'POST',
  path: '/v1/media/uploads/{id}/confirm',
  auth: 'user',
  summary: 'Confirm an upload finished; processing and moderation start.',
  description: 'Idempotent on the upload id: confirming twice returns the same result.',
  idempotency: 'path',
  idempotencyField: 'id',
  params: z.strictObject({ id: UploadId }),
  body: EmptyBody,
  response: {
    status: 202,
    schema: z.strictObject({
      uploadId: UploadId,
      status: z.enum(['processing', 'approved', 'rejected']),
    }),
  },
  errors: ['NOT_FOUND', 'UPLOAD_NOT_UPLOADED'],
});

export const uploadMediaContent = defineEndpoint({
  id: 'uploadMediaContent',
  module: 'media',
  method: 'PUT',
  path: '/v1/media/uploads/{id}/content',
  auth: 'user',
  summary: 'Upload fix (ADR 0146): send the image of an upload through the API, then confirm it.',
  description:
    'The raw image bytes, with `content-type` set to the image type, for an upload created by ' +
    '`createUpload` (or a club or event upload). At most the size given when it was created; the ' +
    'real file type must be JPEG, PNG or WebP. The server stores it where the presigned URL would ' +
    'have, so nothing is sent from the device to storage directly.',
  params: z.strictObject({ id: UploadId }),
  binaryBody: { contentTypes: [...ImageContentType.options], maxBytes: MAX_UPLOAD_BYTES },
  response: {
    status: 200,
    schema: z.strictObject({ uploadId: UploadId, stored: z.literal(true) }),
  },
  errors: [
    'NOT_FOUND',
    'CONFLICT',
    'UNSUPPORTED_MEDIA_TYPE',
    'FILE_TOO_LARGE',
    'STORAGE_UNAVAILABLE',
  ],
});

export const mediaEndpoints = [createUpload, confirmUpload, uploadMediaContent];
