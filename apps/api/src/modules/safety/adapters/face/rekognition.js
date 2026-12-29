// @ts-check
import {
  CompareFacesCommand,
  CreateCollectionCommand,
  CreateFaceLivenessSessionCommand,
  DeleteFacesCommand,
  DetectFacesCommand,
  GetFaceLivenessSessionResultsCommand,
  IndexFacesCommand,
  RekognitionClient,
  ResourceNotFoundException,
  SearchFacesByImageCommand,
} from '@aws-sdk/client-rekognition';
import { AssumeRoleCommand, STSClient } from '@aws-sdk/client-sts';
import sharp from 'sharp';

/** Rekognition accepts JPEG and PNG only: everything else (WebP photos) becomes JPEG. @param {Buffer} image */
async function asJpeg(image) {
  const png = image[0] === 0x89 && image[1] === 0x50;
  const jpeg = image[0] === 0xff && image[1] === 0xd8;
  return png || jpeg ? image : sharp(image).jpeg({ quality: 92 }).toBuffer();
}

const CONNECT_TIMEOUT_MS = 2_000;
const REQUEST_TIMEOUT_MS = 8_000;
/** The client's liveness stream credentials last 15 minutes (the STS minimum). */
const CLIENT_CREDENTIALS_SECONDS = 900;

/**
 * `FaceVerification` on Amazon Rekognition in `FACE_AWS_REGION` (ap-south-1, Mumbai), ADR 0032:
 * - Face Liveness, with the session's reference image returned as bytes (no S3 bucket, so
 *   AWS keeps no audit images)
 * - `CompareFaces` for the 1:1 match
 * - one collection (`FACE_COLLECTION_ID`) of face vectors for one-face-one-account and banned
 *   faces
 *
 * The key is the dedicated `vouch-face` IAM user (least privilege, this region only). The
 * client never gets it: it gets 15-minute STS credentials from `FACE_LIVENESS_CLIENT_ROLE_ARN`,
 * narrowed by a session policy to `rekognition:StartFaceLivenessSession`.
 * @param {{
 *   region: string,
 *   accessKeyId: string,
 *   secretAccessKey: string,
 *   collectionId: string,
 *   clientRoleArn: string,
 *   endpoint?: string,
 * }} options
 * @returns {import('../../ports.js').FaceVerification}
 */
export function createRekognitionFaceVerification({
  region,
  accessKeyId,
  secretAccessKey,
  collectionId,
  clientRoleArn,
  endpoint,
}) {
  const common = {
    region,
    credentials: { accessKeyId, secretAccessKey },
    maxAttempts: 2,
    requestHandler: { connectionTimeout: CONNECT_TIMEOUT_MS, requestTimeout: REQUEST_TIMEOUT_MS },
  };
  const client = new RekognitionClient({ ...common, ...(endpoint ? { endpoint } : {}) });
  const sts = new STSClient(common);
  let collectionReady = false;

  /** Creates the collection the first time it is missing. @template T @param {() => Promise<T>} fn */
  async function withCollection(fn) {
    try {
      return await fn();
    } catch (err) {
      if (!(err instanceof ResourceNotFoundException) || collectionReady) throw err;
      await client.send(new CreateCollectionCommand({ CollectionId: collectionId })).catch((e) => {
        if (e?.name !== 'ResourceAlreadyExistsException') throw e;
      });
      collectionReady = true;
      return fn();
    }
  }

  return {
    name: 'rekognition',
    async createLivenessSession() {
      const out = await client.send(
        new CreateFaceLivenessSessionCommand({
          Settings: {
            AuditImagesLimit: 0,
            ChallengePreferences: [{ Type: 'FaceMovementAndLightChallenge' }],
          },
        }),
      );
      return { sessionId: String(out.SessionId) };
    },
    async getLivenessResult(sessionId) {
      const out = await client.send(
        new GetFaceLivenessSessionResultsCommand({ SessionId: sessionId }),
      );
      const bytes = out.ReferenceImage?.Bytes;
      return {
        status: /** @type {any} */ (out.Status ?? 'FAILED'),
        confidence: out.Confidence ?? 0,
        referenceImage: bytes ? Buffer.from(bytes) : null,
      };
    },
    // Phase 30 (ADR 0140): needs rekognition:DetectFaces on the IAM policy (owner checklist).
    async detectAge(image) {
      const out = await client.send(
        new DetectFacesCommand({
          Image: { Bytes: await asJpeg(image) },
          Attributes: ['AGE_RANGE'],
        }),
      );
      const faces = out.FaceDetails ?? [];
      const range = faces.length === 1 ? faces[0]?.AgeRange : undefined;
      if (range?.Low === undefined || range?.High === undefined) return null;
      return { ageLow: range.Low, ageHigh: range.High };
    },
    async compareFaces(source, target) {
      const out = await client.send(
        new CompareFacesCommand({
          SourceImage: { Bytes: await asJpeg(source) },
          TargetImage: { Bytes: await asJpeg(target) },
          SimilarityThreshold: 0,
        }),
      );
      const best = Math.max(0, ...(out.FaceMatches ?? []).map((m) => m.Similarity ?? 0));
      return { similarity: best };
    },
    async searchFace(image, threshold) {
      return withCollection(async () => {
        const out = await client
          .send(
            new SearchFacesByImageCommand({
              CollectionId: collectionId,
              Image: { Bytes: await asJpeg(image) },
              FaceMatchThreshold: threshold,
              MaxFaces: 10,
            }),
          )
          .catch((err) => {
            // No face in the image: nothing to match.
            if (err?.name === 'InvalidParameterException') return { FaceMatches: [] };
            throw err;
          });
        return (out.FaceMatches ?? []).map((m) => ({
          faceId: String(m.Face?.FaceId),
          externalId: String(m.Face?.ExternalImageId ?? ''),
          similarity: m.Similarity ?? 0,
        }));
      });
    },
    async indexFace(image, externalId) {
      return withCollection(async () => {
        const out = await client.send(
          new IndexFacesCommand({
            CollectionId: collectionId,
            Image: { Bytes: await asJpeg(image) },
            ExternalImageId: externalId,
            MaxFaces: 1,
            QualityFilter: 'AUTO',
            DetectionAttributes: [],
          }),
        );
        const faceId = out.FaceRecords?.at(0)?.Face?.FaceId;
        if (!faceId) throw new Error('no face indexed');
        return { faceId };
      });
    },
    async deleteFace(faceId) {
      await withCollection(() =>
        client.send(new DeleteFacesCommand({ CollectionId: collectionId, FaceIds: [faceId] })),
      );
    },
    async clientCredentials() {
      const out = await sts.send(
        new AssumeRoleCommand({
          RoleArn: clientRoleArn,
          RoleSessionName: `vouch-liveness-${Date.now()}`,
          DurationSeconds: CLIENT_CREDENTIALS_SECONDS,
          Policy: JSON.stringify({
            Version: '2012-10-17',
            Statement: [
              { Effect: 'Allow', Action: 'rekognition:StartFaceLivenessSession', Resource: '*' },
            ],
          }),
        }),
      );
      const c = out.Credentials;
      if (!c?.AccessKeyId || !c.SecretAccessKey || !c.SessionToken) {
        throw new Error('STS returned no credentials');
      }
      return {
        region,
        accessKeyId: c.AccessKeyId,
        secretAccessKey: c.SecretAccessKey,
        sessionToken: c.SessionToken,
        expiration: (
          c.Expiration ?? new Date(Date.now() + CLIENT_CREDENTIALS_SECONDS * 1000)
        ).toISOString(),
      };
    },
  };
}
