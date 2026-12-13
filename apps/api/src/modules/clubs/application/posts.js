// @ts-check
import { clubPostModerated, clubPostNotified, ServiceError } from '@vouch/contracts';
import { recordAudit } from '../../../platform/uow.js';
import { memberRights, postStatusAfterChecks, VOUCH_CLUB_ID } from '../domain/rules.js';
import { checkFeedLink, checkFeedText } from '../domain/text.js';

const DAY_MS = 24 * 3600 * 1000;
const HOUR_MS = 3600 * 1000;
const NOTIFY_BATCH = 500;

/** The author or editor of content whose account was deleted (ADR 0044). */
export const ERASED_USER_ID = '00000000-0000-0000-0000-000000000000';

/** @param {{ at: Date, id: string } | null} after */
const cursorOf = (after) =>
  after ? Buffer.from(`${after.at.toISOString()}|${after.id}`).toString('base64url') : null;

/** @param {string | undefined} cursor @returns {{ at: Date, id: string } | null} */
const decode = (cursor) => {
  if (!cursor) return null;
  const [iso, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  const at = new Date(iso ?? '');
  if (Number.isNaN(at.getTime()) || !/^[0-9a-f-]{36}$/.test(id ?? '')) return null;
  return { at, id: /** @type {string} */ (id) };
};

const IMAGE_REJECTED = 'A photo in this post did not pass our checks.';

/**
 * Club posts (Phase 15B, ADR 0044): posting, the automatic checks, pre-moderation, edits with
 * history, deletion with legal retention, staff review, and the report pipelines. Every view
 * describes the club only: whoever posted is never in a user-facing response (owner rule), and
 * co-posters of a club do not see each other either (D7).
 * @param {any} deps
 * @param {ReturnType<typeof import('./common.js').makeCommon>} common
 */
export function makePosts(deps, common) {
  const { uow, read, identity, media, clock, rateLimiter, settings, logger } = deps;
  const useCase = /** @type {import('../../../platform/use-case.js').UseCaseFactory} */ (
    deps.useCase
  );
  const newId = /** @type {() => string} */ (deps.newId);
  const { viewer, collegesOf, clubSummary, shown, visible, staffView } = common;

  // --- views ----------------------------------------------------------------------------------

  /** @param {any} image */
  const shownImage = (image) =>
    image.status === 'approved' && !image.disabledAt && image.key400 && image.key1080
      ? {
          w400: media.photoUrl(image.key400),
          w1080: media.photoUrl(image.key1080),
          // Size and dominant colour for placeholders, new uploads only (ADR 0127).
          ...(image.meta?.width && image.meta?.height
            ? { width: image.meta.width, height: image.meta.height, color: image.meta.color }
            : {}),
        }
      : null;

  /**
   * Builds the views of posts with their clubs and images.
   * @param {readonly any[]} posts
   * @param {any} stores
   * @param {{ clubsV1: boolean }} viewerOf  who sees them (Phase 15B categories while clubs.v1 is off)
   */
  async function context(posts, stores, viewerOf) {
    const [clubs, images, pins] = await Promise.all([
      stores.clubs.byIds([...new Set(posts.map((p) => p.clubId))]),
      stores.postImages.ofPosts(posts.map((p) => p.id)),
      stores.pins.ofPosts(posts.map((p) => p.id)),
    ]);
    const pinOf = new Map(
      pins.map((/** @type {any} */ p) => [p.postId, p.scopeCollegeId ? 'college' : 'all']),
    );
    const colleges = await collegesOf(clubs.map((/** @type {any} */ c) => c.collegeId));
    const clubById = new Map(clubs.map((/** @type {any} */ c) => [c.id, c]));
    /** @type {Map<string, any[]>} */
    const imagesOf = new Map();
    for (const image of images) {
      const list = imagesOf.get(image.postId) ?? [];
      list.push(image);
      imagesOf.set(image.postId, list);
    }
    return { clubById, colleges, imagesOf, pinOf, viewerOf };
  }

  /** The user-facing post: the club, never a person. @param {any} post @param {Awaited<ReturnType<typeof context>>} c */
  function clubPost(post, c) {
    const images = c.imagesOf.get(post.id) ?? [];
    return {
      postId: post.id,
      club: clubSummary(c.clubById.get(post.clubId), c.colleges, c.viewerOf),
      kind: post.kind,
      body: post.body,
      links: (post.links ?? []).slice(0, 2),
      images: images.flatMap((/** @type {any} */ i) => {
        const shownI = shownImage(i);
        return shownI ? [shownI] : [];
      }),
      event:
        post.kind === 'event'
          ? {
              title: post.eventTitle,
              startsAt: post.startsAt.toISOString(),
              endsAt: post.endsAt?.toISOString() ?? null,
              venue: post.venue ?? null,
              city: post.city ?? null,
              registration: shown(post.registrationUrl ?? null),
            }
          : null,
      audience: post.audience,
      publishedAt: post.publishedAt?.toISOString() ?? null,
      editedAt: post.editedAt?.toISOString() ?? null,
      interestCount: post.interestCount ?? 0,
      ...(c.viewerOf.clubsV1 ? { announcement: Boolean(post.announcement) } : {}),
    };
  }

  /** @param {any} post @param {Awaited<ReturnType<typeof context>>} c */
  const pendingImages = (post, c) =>
    (c.imagesOf.get(post.id) ?? []).filter((/** @type {any} */ i) =>
      ['processing', 'in_review'].includes(i.status),
    ).length;

  /** A post of a club I post for. @param {any} post @param {Awaited<ReturnType<typeof context>>} c */
  const myPost = (post, c) => ({
    ...clubPost(post, c),
    status: post.hiddenAt || post.disabledAt ? 'hidden' : post.status,
    reviewReason: post.reviewReason ?? null,
    imagesPending: pendingImages(post, c),
    editable: !post.deletedAt && post.status !== 'rejected' && Boolean(post.authorUserId),
    createdAt: post.createdAt.toISOString(),
  });

  /** The staff view; who wrote it is only in the history (admin). @param {any} post @param {Awaited<ReturnType<typeof context>>} c */
  const adminPost = (post, c) => ({
    ...clubPost(post, c),
    status: post.status,
    reviewReasons: post.reviewReasons ?? [],
    reviewReason: post.reviewReason ?? null,
    official: Boolean(post.authorStaffId),
    pinned: c.pinOf.get(post.id) ?? null,
    disabled: Boolean(post.disabledAt),
    hidden: Boolean(post.hiddenAt),
    hiddenReason: post.hiddenReason ?? null,
    deleted: Boolean(post.deletedAt),
    imagesPending: pendingImages(post, c),
    createdAt: post.createdAt.toISOString(),
    updatedAt: post.updatedAt.toISOString(),
  });

  /** @param {any} post @param {(post: any, c: any) => any} view @param {{ clubsV1: boolean }} viewerOf */
  const viewOne = (post, view, viewerOf) =>
    read(async (/** @type {any} */ stores) => view(post, await context([post], stores, viewerOf)));

  /** @param {readonly any[]} rows @param {number} limit @param {(post: any, c: any) => any} view @param {{ clubsV1: boolean }} viewerOf */
  async function pageOf(rows, limit, view, viewerOf) {
    const items = rows.slice(0, limit);
    const c = await read((/** @type {any} */ stores) => context(items, stores, viewerOf));
    const last = items.at(-1);
    return {
      items: items.map((p) => view(p, c)),
      nextCursor:
        rows.length > limit && last ? cursorOf({ at: last.createdAt, id: last.id }) : null,
    };
  }

  // --- checks ---------------------------------------------------------------------------------

  /**
   * The text and links of a post under the feed profile (ADR 0042). Broken link rules refuse
   * the post; a review rule sends it to a moderator.
   * @param {{ body: string, event?: any }} input
   */
  function checkText(input) {
    const text = [input.body, input.event?.title, input.event?.venue, input.event?.city]
      .filter(Boolean)
      .join('\n');
    const checked = checkFeedText(text, {
      shorteners: settings.shorteners,
      blockedTerms: settings.blockedTerms,
    });
    if (checked.errors.length > 0) {
      throw new ServiceError('LINK_NOT_ALLOWED', {
        message: checked.errors.includes('too_many_links')
          ? 'A post can have at most 2 links.'
          : 'Links must start with https:// and cannot be shortened links.',
      });
    }
    let registrationUrl = null;
    if (input.event?.registrationUrl) {
      const link = checkFeedLink(input.event.registrationUrl, { shorteners: settings.shorteners });
      if (!link.ok) throw new ServiceError('LINK_NOT_ALLOWED');
      registrationUrl = link.url;
    }
    return {
      links: checked.links.filter((l) => l.url !== registrationUrl).slice(0, 2),
      review: checked.review.map((r) => r.id),
      registrationUrl,
    };
  }

  /**
   * The uploads of a post: mine, `post_image`, uploaded, and not used by another post.
   * @param {readonly string[]} uploadIds @param {string} userId
   */
  async function checkUploads(uploadIds, userId) {
    if (new Set(uploadIds).size !== uploadIds.length) {
      throw new ServiceError('CONFLICT', { message: 'The same photo is listed twice.' });
    }
    const uploads = await Promise.all(uploadIds.map((id) => media.uploadOf(id)));
    for (const u of uploads) {
      if (!u || u.userId !== userId || u.purpose !== 'post_image' || u.status === 'pending') {
        throw new ServiceError('UPLOAD_NOT_UPLOADED', { message: 'Upload each photo first.' });
      }
    }
    return uploads.map((u) => ({ uploadId: u.id, mediaStatus: u.status }));
  }

  /**
   * Each image's state, from what media reported (inside the post's transaction, after the
   * upload locks, so the image consumer cannot slip between).
   * @param {readonly { uploadId: string, mediaStatus: string }[]} uploads @param {any} stores
   */
  async function imageStates(uploads, stores) {
    const recorded = new Map(
      (await stores.images.byIds(uploads.map((u) => u.uploadId))).map((/** @type {any} */ r) => [
        r.uploadId,
        r,
      ]),
    );
    return uploads.map((u) => {
      const r = recorded.get(u.uploadId);
      if (r)
        return {
          uploadId: u.uploadId,
          status: r.status,
          key400: r.key400,
          key1080: r.key1080,
          meta: r.meta ?? null,
        };
      const status = u.mediaStatus === 'in_review' ? 'in_review' : 'processing';
      return { uploadId: u.uploadId, status, key400: null, key1080: null, meta: null };
    });
  }

  /** @param {readonly { status: string }[]} images */
  const imageFacts = (images) => ({
    imagesPending: images.some((i) => i.status === 'processing'),
    imagesInReview: images.some((i) => i.status === 'in_review'),
    imagesRejected: images.some((i) => i.status === 'rejected'),
  });

  /**
   * The status after the checks, and why it went to review.
   * @param {{ textReview: string[], images: readonly { status: string }[], priorPublished: number, staff: boolean }} f
   */
  function decideStatus(f) {
    const facts = imageFacts(f.images);
    const status = postStatusAfterChecks(
      {
        ...facts,
        textReview: f.textReview.length > 0,
        priorPublished: f.priorPublished,
        staff: f.staff,
      },
      settings,
    );
    /** @type {string[]} */
    const reasons = [...f.textReview];
    if (facts.imagesInReview) reasons.push('image');
    if (status === 'in_review' && reasons.length === 0) reasons.push('first_posts');
    return { status, reasons };
  }

  /** What the history keeps of each version. @param {any} p */
  const snapshotOf = (p) => ({
    kind: p.kind,
    body: p.body,
    links: p.links,
    event:
      p.kind === 'event'
        ? {
            title: p.eventTitle,
            startsAt: p.startsAt ? new Date(p.startsAt).toISOString() : null,
            endsAt: p.endsAt ? new Date(p.endsAt).toISOString() : null,
            venue: p.venue ?? null,
            city: p.city ?? null,
            registrationUrl: p.registrationUrl ?? null,
          }
        : null,
    audience: p.audience,
    imageUploadIds: p.imageUploadIds ?? [],
  });

  /** @param {any} event */
  const eventColumns = (event) =>
    event
      ? {
          eventTitle: event.title,
          startsAt: new Date(event.startsAt),
          endsAt: event.endsAt ? new Date(event.endsAt) : null,
          venue: event.venue || null,
          city: event.city || null,
        }
      : { eventTitle: null, startsAt: null, endsAt: null, venue: null, city: null };

  /**
   * Tells the poster about a staff or automatic outcome (push and email; ADR 0043).
   * @param {(e: any, p: any) => Promise<unknown>} emit @param {any} post @param {string} clubName
   * @param {'held' | 'removed' | 'rejected'} outcome @param {string} reason @param {Date} at
   */
  async function tellPoster(emit, post, clubName, outcome, reason, at) {
    if (!post.authorUserId || post.authorUserId === ERASED_USER_ID) return;
    await emit(clubPostModerated, {
      postId: post.id,
      clubId: post.clubId,
      posterUserId: post.authorUserId,
      clubName,
      outcome,
      reason,
      at: at.toISOString(),
    });
  }

  /**
   * Phase 26: the first time a post is published, tell the club's followers who turned the
   * bell on (never the author), in batches. The push names the club, never the author.
   * @param {any} stores @param {any} emit @param {any} before @param {any} after
   */
  async function tellFollowers(stores, emit, before, after) {
    if (after.status !== 'published' || before?.publishedAt || after.hiddenAt) return;
    const club = await stores.clubs.find(after.clubId);
    if (!club || club.disabledAt || club.status !== 'active') return;
    const ids = (await stores.follows.notifyIds(club.id)).filter(
      (/** @type {string} */ id) => id !== after.authorUserId,
    );
    for (let i = 0; i < ids.length; i += NOTIFY_BATCH) {
      await emit(clubPostNotified, {
        postId: after.id,
        clubName: club.name,
        userIds: ids.slice(i, i + NOTIFY_BATCH),
      });
    }
  }

  // --- posting --------------------------------------------------------------------------------

  /**
   * I may post for this club: the feature is on, the club is visible and I hold an active
   * grant for it. @param {any} ctx @param {string} clubId
   */
  async function poster(ctx, clubId) {
    const me = await viewer(ctx);
    const [club, grant] = await read(async (/** @type {any} */ stores) => [
      await stores.clubs.find(clubId),
      await stores.grants.activeOf(me.id, clubId),
    ]);
    if (!visible(club) || club.id === VOUCH_CLUB_ID) throw new ServiceError('NOT_FOUND');
    if (!grant) throw new ServiceError('CLUB_ACCESS_REQUIRED');
    return { me, club, grant };
  }

  /** @param {any} ctx */
  const limitWrites = (ctx) =>
    rateLimiter.hit(
      [{ key: `clubs:posts:user:${ctx.actor?.userId}`, max: 30, windowMs: HOUR_MS }],
      { failClosed: true },
    );

  const createClubPostUpload = useCase(
    'clubs.createClubPostUpload',
    /** @param {{ id: string, file: { contentType: 'image/jpeg' | 'image/png' | 'image/webp', sizeBytes: number } }} input */
    async (input, ctx) => {
      await limitWrites(ctx);
      const { me } = await poster(ctx, input.id);
      return media.createUpload({
        userId: me.id,
        purpose: 'post_image',
        contentType: input.file.contentType,
        sizeBytes: input.file.sizeBytes,
      });
    },
  );

  const createClubPost = useCase(
    'clubs.createClubPost',
    /** @param {{ id: string, kind: 'event' | 'update', body: string, imageUploadIds: string[], event?: any, audience: 'all' | 'college', announcement?: boolean }} input */
    async (input, ctx) => {
      await limitWrites(ctx);
      const { me, club } = await poster(ctx, input.id);
      // Phase 26: an announcement-style update (clubs.v1 only).
      const announcement = Boolean(input.announcement) && input.kind === 'update' && me.clubsV1;
      const text = checkText(input);
      const uploads = await checkUploads(input.imageUploadIds, me.id);
      const at = clock.now();
      const id = newId();
      const post = await uow.run(async (/** @type {any} */ { stores, emit }) => {
        // Serialised per club, so the daily limit holds under concurrent posts.
        await stores.clubs.findForUpdate(club.id);
        const today = await stores.posts.createdSince(club.id, new Date(at.getTime() - DAY_MS));
        if (today >= settings.postsPerDay) throw new ServiceError('CLUB_DAILY_LIMIT');
        if ((await stores.postImages.usedElsewhere(input.imageUploadIds, id)).length > 0) {
          throw new ServiceError('CONFLICT', { message: 'A photo is already in another post.' });
        }
        await stores.postImages.lock(input.imageUploadIds);
        const images = await imageStates(uploads, stores);
        const { status, reasons } = decideStatus({
          textReview: text.review,
          images,
          priorPublished: await stores.posts.publishedBy(me.id, club.id),
          staff: false,
        });
        const row = {
          id,
          clubId: club.id,
          collegeId: club.collegeId,
          category: club.category,
          authorUserId: me.id,
          kind: input.kind,
          body: input.body,
          links: text.links,
          ...eventColumns(input.event),
          registrationUrl: text.registrationUrl,
          audience: input.audience,
          announcement,
          status,
          reviewReasons: reasons,
          publishedAt: status === 'published' ? at : null,
          at,
        };
        await stores.posts.insert(row);
        await stores.postImages.replace(id, images);
        await stores.edits.append({
          id: newId(),
          postId: id,
          editorUserId: me.id,
          snapshot: snapshotOf({ ...row, imageUploadIds: input.imageUploadIds }),
          at,
        });
        if (status === 'rejected') {
          const rejected = await stores.posts.update(id, { reviewReason: IMAGE_REJECTED });
          await tellPoster(emit, rejected, club.name, 'rejected', IMAGE_REJECTED, at);
        }
        const created = await stores.posts.find(id);
        await tellFollowers(stores, emit, null, created);
        return created;
      });
      return viewOne(post, myPost, me);
    },
  );

  /** A post of this club that a poster may change. @param {any} input @param {any} ctx */
  async function postOfClub(input, ctx) {
    const { me, club, grant } = await poster(ctx, input.id);
    const post = await read((/** @type {any} */ stores) => stores.posts.find(input.postId));
    if (!post || post.clubId !== club.id || post.deletedAt) throw new ServiceError('NOT_FOUND');
    // Phase 26 (clubs.v1): an editor changes only their own posts; a club admin any of the club's.
    if (me.clubsV1 && !memberRights(grant.role).deleteAnyPost && post.authorUserId !== me.id) {
      throw new ServiceError('FORBIDDEN', { details: { reason: 'not_your_post' } });
    }
    return { me, club, post };
  }

  const updateClubPost = useCase(
    'clubs.updateClubPost',
    /** @param {{ id: string, postId: string, body?: string, imageUploadIds?: string[], event?: any, audience?: 'all' | 'college' }} input */
    async (input, ctx) => {
      await limitWrites(ctx);
      const { me, club, post } = await postOfClub(input, ctx);
      if (!post.authorUserId || post.status === 'rejected') {
        throw new ServiceError('POST_NOT_EDITABLE');
      }
      if (input.event && post.kind !== 'event') {
        throw new ServiceError('POST_NOT_EDITABLE', { message: 'An update has no event details.' });
      }
      const current = await read((/** @type {any} */ stores) =>
        stores.postImages.ofPosts([post.id]),
      );
      const body = input.body ?? post.body;
      const event =
        post.kind === 'event'
          ? (input.event ?? {
              title: post.eventTitle,
              startsAt: post.startsAt.toISOString(),
              endsAt: post.endsAt?.toISOString(),
              venue: post.venue ?? undefined,
              city: post.city ?? undefined,
              registrationUrl: post.registrationUrl ?? undefined,
            })
          : undefined;
      const text = checkText({ body, event });
      const imageUploadIds =
        input.imageUploadIds ?? current.map((/** @type {any} */ i) => i.uploadId);
      const kept = new Set(current.map((/** @type {any} */ i) => i.uploadId));
      const added = imageUploadIds.filter((/** @type {string} */ id) => !kept.has(id));
      await checkUploads(added, me.id);
      const at = clock.now();
      const updated = await uow.run(async (/** @type {any} */ { stores, emit }) => {
        const locked = await stores.posts.findForUpdate(post.id);
        if (!locked || locked.deletedAt || locked.status === 'rejected') {
          throw new ServiceError('POST_NOT_EDITABLE');
        }
        if ((await stores.postImages.usedElsewhere(imageUploadIds, post.id)).length > 0) {
          throw new ServiceError('CONFLICT', { message: 'A photo is already in another post.' });
        }
        await stores.postImages.lock(imageUploadIds);
        const before = new Map(current.map((/** @type {any} */ i) => [i.uploadId, i]));
        const fresh = await imageStates(
          await Promise.all(
            added.map(async (/** @type {string} */ id) => ({
              uploadId: id,
              mediaStatus: (await media.uploadOf(id))?.status ?? 'processing',
            })),
          ),
          stores,
        );
        const freshBy = new Map(fresh.map((i) => [i.uploadId, i]));
        const images = imageUploadIds.map(
          (/** @type {string} */ id) => before.get(id) ?? freshBy.get(id),
        );
        const facts = imageFacts(images);
        /** @type {{ status: string, reasons: string[] }} */
        let next;
        if (text.review.length > 0 || facts.imagesInReview || facts.imagesRejected) {
          // D8: an edit that needs a look is hidden until a moderator approves it.
          next = decideStatus({ textReview: text.review, images, priorPublished: 0, staff: false });
          if (next.status === 'processing') next = { status: 'in_review', reasons: next.reasons };
        } else if (facts.imagesPending) {
          next = { status: 'processing', reasons: [] };
        } else if (locked.status === 'published') {
          next = { status: 'published', reasons: [] };
        } else if (locked.status === 'held') {
          next = { status: 'in_review', reasons: ['edited_after_hold'] };
        } else {
          next = decideStatus({
            textReview: [],
            images,
            priorPublished: await stores.posts.publishedBy(locked.authorUserId, club.id),
            staff: false,
          });
        }
        const fields = {
          body,
          links: text.links,
          ...(post.kind === 'event' ? eventColumns(event) : {}),
          registrationUrl: text.registrationUrl,
          audience: input.audience ?? locked.audience,
          status: next.status,
          reviewReasons: next.reasons,
          reviewReason: next.status === 'rejected' ? IMAGE_REJECTED : null,
          publishedAt:
            next.status === 'published' ? (locked.publishedAt ?? at) : locked.publishedAt,
          editedAt: at,
          updatedAt: at,
        };
        const row = await stores.posts.update(post.id, fields);
        await tellFollowers(stores, emit, locked, row);
        await stores.postImages.replace(post.id, images);
        await stores.edits.append({
          id: newId(),
          postId: post.id,
          editorUserId: me.id,
          snapshot: snapshotOf({ ...row, imageUploadIds }),
          at,
        });
        return row;
      });
      return viewOne(updated, myPost, me);
    },
  );

  const deleteClubPost = useCase(
    'clubs.deleteClubPost',
    /** @param {{ id: string, postId: string }} input */
    async (input, ctx) => {
      const { post } = await postOfClub(input, ctx);
      if (!post.authorUserId) throw new ServiceError('NOT_FOUND');
      const at = clock.now();
      await uow.run((/** @type {any} */ { stores }) =>
        stores.posts.update(post.id, {
          deletedAt: at,
          purgeAfter: new Date(at.getTime() + settings.legalRetentionDays * DAY_MS),
          updatedAt: at,
        }),
      );
      return { deleted: /** @type {const} */ (true) };
    },
  );

  const listMyClubPosts = useCase(
    'clubs.listMyClubPosts',
    /** @param {{ cursor?: string, limit: number, clubId?: string }} input */
    async (input, ctx) => {
      const me = await viewer(ctx);
      const grants = await read((/** @type {any} */ stores) => stores.grants.activeFor(me.id));
      const clubIds = grants
        .map((/** @type {any} */ g) => g.clubId)
        .filter((/** @type {string} */ id) => !input.clubId || id === input.clubId);
      const rows = await read((/** @type {any} */ stores) =>
        stores.posts.ofClubs({ clubIds, after: decode(input.cursor), limit: input.limit + 1 }),
      );
      return pageOf(rows, input.limit, myPost, me);
    },
  );

  // --- images (media events) ------------------------------------------------------------------

  /**
   * A post image was approved or rejected: the post's image is updated, and a post waiting for
   * its images gets its status (in the consumer's transaction).
   * @param {{ stores: any, emit: (e: any, p: any) => Promise<unknown> }} scope
   * @param {{ uploadId: string, purpose: string, status: 'approved' | 'rejected', key400: string | null, key1080: string | null }} image
   */
  async function onImage({ stores, emit }, image) {
    if (image.purpose !== 'post_image') return;
    await stores.postImages.resolve(image.uploadId, image);
    const at = clock.now();
    for (const post of await stores.posts.waitingFor(image.uploadId)) {
      if (post.status !== 'processing' || post.deletedAt) continue;
      const images = await stores.postImages.ofPosts([post.id]);
      const staff = Boolean(post.authorStaffId);
      const { status, reasons } = decideStatus({
        textReview: [],
        images,
        priorPublished: staff ? 0 : await stores.posts.publishedBy(post.authorUserId, post.clubId),
        staff,
      });
      if (status === 'processing') continue;
      const row = await stores.posts.update(post.id, {
        status,
        reviewReasons: reasons,
        reviewReason: status === 'rejected' ? IMAGE_REJECTED : null,
        publishedAt: status === 'published' ? (post.publishedAt ?? at) : post.publishedAt,
        updatedAt: at,
      });
      await tellFollowers(stores, emit, post, row);
      if (status === 'rejected') {
        const club = await stores.clubs.find(post.clubId);
        await tellPoster(emit, row, club?.name ?? 'your club', 'rejected', IMAGE_REJECTED, at);
      }
    }
  }

  // --- staff ----------------------------------------------------------------------------------

  /** @param {{ cursor?: string, limit: number }} q */
  async function listPostReviews(q) {
    const rows = await read((/** @type {any} */ stores) =>
      stores.posts.inReview({ after: decode(q.cursor), limit: q.limit + 1 }),
    );
    return pageOf(rows, q.limit, adminPost, await staffView());
  }

  /** @param {{ cursor?: string, limit: number, clubId?: string, status?: string, deleted: boolean }} q */
  async function listAdminPosts(q) {
    const rows = await read((/** @type {any} */ stores) =>
      stores.posts.list({
        clubId: q.clubId ?? null,
        status: q.status ?? null,
        deleted: Boolean(q.deleted),
        after: decode(q.cursor),
        limit: q.limit + 1,
      }),
    );
    return pageOf(rows, q.limit, adminPost, await staffView());
  }

  /**
   * Approve, hold or reject, with a reason the poster sees (hold and reject).
   * @param {string} id @param {{ decision: 'approve' | 'hold' | 'reject', reason: string }} input
   * @param {string} _staffId @param {any} trail
   */
  async function decidePost(id, input, _staffId, trail = null) {
    const at = clock.now();
    const row = await uow.run(async (/** @type {any} */ { stores, emit }) => {
      const post = await stores.posts.findForUpdate(id);
      if (!post || post.deletedAt) throw new ServiceError('NOT_FOUND');
      if (post.status === 'rejected') throw new ServiceError('CONFLICT');
      const status = { approve: 'published', hold: 'held', reject: 'rejected' }[input.decision];
      const updated = await stores.posts.update(id, {
        status,
        reviewReason: input.decision === 'approve' ? null : input.reason,
        reviewReasons: input.decision === 'approve' ? [] : post.reviewReasons,
        publishedAt: status === 'published' ? (post.publishedAt ?? at) : post.publishedAt,
        updatedAt: at,
      });
      await tellFollowers(stores, emit, post, updated);
      if (input.decision !== 'approve') {
        const club = await stores.clubs.find(post.clubId);
        await tellPoster(
          emit,
          updated,
          club?.name ?? 'your club',
          input.decision === 'hold' ? 'held' : 'rejected',
          input.reason,
          at,
        );
      }
      // The reason is on the post; audit details never hold notes.
      await recordAudit(emit, trail, {
        action: `club.post_${{ approve: 'approved', hold: 'held', reject: 'rejected' }[input.decision]}`,
        targetType: 'club_post',
        targetId: id,
      });
      return updated;
    });
    return viewOne(row, adminPost, await staffView());
  }

  /** @param {string} id @param {{ hidden: boolean, note: string }} input @param {string} _staffId @param {any} trail */
  async function setPostHidden(id, input, _staffId, trail = null) {
    const at = clock.now();
    const row = await uow.run(async (/** @type {any} */ { stores, emit }) => {
      const post = await stores.posts.findForUpdate(id);
      if (!post || post.deletedAt) throw new ServiceError('NOT_FOUND');
      const updated = await stores.posts.update(id, {
        hiddenAt: input.hidden ? (post.hiddenAt ?? at) : null,
        hiddenReason: input.hidden ? input.note : null,
        updatedAt: at,
      });
      await recordAudit(emit, trail, {
        action: input.hidden ? 'club.post_hidden' : 'club.post_shown',
        targetType: 'club_post',
        targetId: id,
      });
      return updated;
    });
    return viewOne(row, adminPost, await staffView());
  }

  /**
   * Removes a post (admin, or a report's "remove"): kept hidden for LEGAL_RETENTION_DAYS.
   * @param {{ stores: any, emit: any }} scope @param {any} post @param {string} reason
   * @param {string | null} staffId @param {Date} at
   */
  async function removeIn({ stores, emit }, post, reason, staffId, at) {
    const updated = await stores.posts.update(post.id, {
      deletedAt: at,
      deletedByStaff: staffId,
      deleteReason: reason,
      purgeAfter: new Date(at.getTime() + settings.legalRetentionDays * DAY_MS),
      updatedAt: at,
    });
    const club = await stores.clubs.find(post.clubId);
    await tellPoster(emit, updated, club?.name ?? 'your club', 'removed', reason, at);
    return updated;
  }

  /** @param {string} id @param {{ reason: string }} input @param {string} staffId @param {any} trail */
  async function removePost(id, input, staffId, trail = null) {
    const at = clock.now();
    const row = await uow.run(async (/** @type {any} */ { stores, emit }) => {
      const post = await stores.posts.findForUpdate(id);
      if (!post) throw new ServiceError('NOT_FOUND');
      if (post.deletedAt) throw new ServiceError('CONFLICT');
      const updated = await removeIn({ stores, emit }, post, input.reason, staffId, at);
      await recordAudit(emit, trail, {
        action: 'club.post_removed',
        targetType: 'club_post',
        targetId: id,
      });
      return updated;
    });
    return viewOne(row, adminPost, await staffView());
  }

  /**
   * Pins a published post for everyone or for its club's college (admin; ADR 0045, D4).
   * @param {string} id @param {{ scope: 'all' | 'college' }} input @param {string} staffId @param {any} trail
   */
  async function pinPost(id, input, staffId, trail = null) {
    const at = clock.now();
    const row = await uow.run(async (/** @type {any} */ { stores, emit }) => {
      const post = await stores.posts.findForUpdate(id);
      if (!post || post.deletedAt) throw new ServiceError('NOT_FOUND');
      if (post.status !== 'published') {
        throw new ServiceError('CONFLICT', { message: 'Only published posts can be pinned.' });
      }
      const collegeId = input.scope === 'college' ? post.collegeId : null;
      if (input.scope === 'college' && !collegeId) {
        throw new ServiceError('CONFLICT', { message: 'Pin Vouch posts for everyone.' });
      }
      const current = await stores.pins.of(id);
      const same = current && (current.scopeCollegeId ?? null) === collegeId;
      if (!same && (await stores.pins.countIn(collegeId)) >= settings.maxPins) {
        throw new ServiceError('CONFLICT', {
          message: `At most ${settings.maxPins} pinned posts here. Unpin one first.`,
        });
      }
      await stores.pins.put({ postId: id, collegeId, by: staffId, at });
      await recordAudit(emit, trail, {
        action: 'club.post_pinned',
        targetType: 'club_post',
        targetId: id,
      });
      return stores.posts.find(id);
    });
    return viewOne(row, adminPost, await staffView());
  }

  /** @param {string} id @param {object} _input @param {string} _staffId @param {any} trail */
  async function unpinPost(id, _input, _staffId, trail = null) {
    const row = await uow.run(async (/** @type {any} */ { stores, emit }) => {
      const post = await stores.posts.find(id);
      if (!post) throw new ServiceError('NOT_FOUND');
      if (await stores.pins.remove(id)) {
        await recordAudit(emit, trail, {
          action: 'club.post_unpinned',
          targetType: 'club_post',
          targetId: id,
        });
      }
      return post;
    });
    return viewOne(row, adminPost, await staffView());
  }

  /**
   * Post as Vouch, or as a club (admin): published at once; the link rules still apply.
   * @param {{ clubId?: string, kind: 'event' | 'update', body: string, event?: any, audience: 'all' | 'college' }} input
   * @param {string} staffId @param {any} trail
   */
  async function createStaffPost(input, staffId, trail = null) {
    const clubId = input.clubId ?? VOUCH_CLUB_ID;
    const club = await read((/** @type {any} */ stores) => stores.clubs.find(clubId));
    if (!club || club.status !== 'active') throw new ServiceError('NOT_FOUND');
    const text = checkText(input);
    const at = clock.now();
    const id = newId();
    const row = await uow.run(async (/** @type {any} */ { stores, emit }) => {
      const post = {
        id,
        clubId,
        collegeId: club.collegeId,
        category: club.category,
        authorStaffId: staffId,
        kind: input.kind,
        body: input.body,
        links: text.links,
        ...eventColumns(input.event),
        registrationUrl: text.registrationUrl,
        audience: club.collegeId ? input.audience : 'all',
        status: 'published',
        reviewReasons: [],
        publishedAt: at,
        at,
      };
      await stores.posts.insert(post);
      await stores.edits.append({
        id: newId(),
        postId: id,
        editorStaffId: staffId,
        snapshot: snapshotOf({ ...post, imageUploadIds: [] }),
        at,
      });
      await recordAudit(emit, trail, {
        action: 'club.post_created_by_staff',
        targetType: 'club_post',
        targetId: id,
      });
      return stores.posts.find(id);
    });
    return viewOne(row, adminPost, await staffView());
  }

  /** @param {string | null} userId @param {string | null} staffId */
  async function personOf(userId, staffId) {
    if (staffId) return { type: /** @type {const} */ ('staff'), staffId };
    if (!userId || userId === ERASED_USER_ID)
      return { type: /** @type {const} */ ('user'), userId: null };
    const user = await identity.getUser(userId);
    return { type: /** @type {const} */ ('user'), userId: user?.publicId ?? null };
  }

  /**
   * Who wrote a post and every version (admin only). The view itself is audited.
   * @param {string} id @param {string} _staffId @param {any} trail
   */
  async function postHistory(id, _staffId, trail = null) {
    const [post, edits] = await read(async (/** @type {any} */ stores) => [
      await stores.posts.find(id),
      await stores.edits.ofPost(id),
    ]);
    if (!post) throw new ServiceError('NOT_FOUND');
    await uow.run((/** @type {any} */ { emit }) =>
      recordAudit(emit, trail, {
        action: 'club.post_history_viewed',
        targetType: 'club_post',
        targetId: id,
      }),
    );
    return {
      author: await personOf(post.authorUserId, post.authorStaffId),
      versions: await Promise.all(
        edits.map(async (/** @type {any} */ e) => ({
          at: e.at.toISOString(),
          editor: await personOf(e.editorUserId, e.editorStaffId),
          snapshot: e.snapshot,
        })),
      ),
    };
  }

  // --- reports (pipelines owned by safety, ADR 0041) ------------------------------------------

  const NOT_OURS = { snapshot: {}, imageIds: [], refuse: /** @type {const} */ ('NOT_FOUND') };

  /** `safety.contentEvidence`: what was reported, as it is now. */
  const contentEvidenceStep = {
    id: 'clubs.contentEvidence',
    order: 10,
    timeoutMs: 2000,
    /** @param {{ targetType: 'post' | 'club', targetRef: string, photoIndexes: number[] }} input */
    run: async (input) =>
      read(async (/** @type {any} */ stores) => {
        if (input.targetType === 'club') {
          const club = await stores.clubs.find(input.targetRef);
          if (!visible(club)) return NOT_OURS;
          return {
            snapshot: {
              name: club.name,
              about: club.about,
              instagram: club.instagramUrl ?? null,
              website: club.websiteUrl ?? null,
            },
            imageIds: [],
            refuse: null,
          };
        }
        const post = await stores.posts.find(input.targetRef);
        if (!post || post.deletedAt || post.status !== 'published') return NOT_OURS;
        const club = await stores.clubs.find(post.clubId);
        if (!visible(club)) return NOT_OURS;
        const images = await stores.postImages.ofPosts([post.id]);
        return {
          snapshot: { club: club.name, ...snapshotOf(post) },
          imageIds: input.photoIndexes.flatMap((i) => {
            const image = images.at(i);
            return image ? [image.uploadId] : [];
          }),
          refuse: null,
        };
      }),
  };

  /** `safety.contentAction`: disable first, restore or remove a post or a club. */
  const contentActionStep = {
    id: 'clubs.contentAction',
    order: 10,
    timeoutMs: 5000,
    /** @param {{ action: 'disable' | 'restore' | 'remove', targetType: 'post' | 'club', targetRef: string, imageIds: string[], reason: string | null }} input */
    run: async (input) => {
      const at = clock.now();
      return uow.run(async (/** @type {any} */ { stores, emit }) => {
        if (input.targetType === 'club') {
          const club = await stores.clubs.findForUpdate(input.targetRef);
          if (!club || club.id === VOUCH_CLUB_ID) return { applied: false };
          if (input.action === 'remove') {
            await stores.clubs.setHidden(club.id, {
              hidden: true,
              reason: input.reason ?? 'Removed after a report.',
              at,
            });
          } else {
            await stores.clubs.setDisabled(club.id, input.action === 'disable' ? at : null);
          }
          return { applied: true };
        }
        const post = await stores.posts.findForUpdate(input.targetRef);
        if (!post) return { applied: false };
        if (input.action === 'remove') {
          if (!post.deletedAt) {
            await removeIn(
              { stores, emit },
              post,
              input.reason ?? 'Removed after a report.',
              null,
              at,
            );
          }
        } else {
          const disabledAt = input.action === 'disable' ? at : null;
          await stores.posts.update(post.id, { disabledAt, updatedAt: at });
          if (input.imageIds.length > 0) {
            await stores.postImages.setDisabled(post.id, input.imageIds, disabledAt);
          }
        }
        return { applied: true };
      });
    },
  };

  // --- retention, erasure and lawful requests -------------------------------------------------

  /**
   * Deleted posts are erased LEGAL_RETENTION_DAYS later, unless their author is under a legal
   * hold (then they wait for the next tick after the hold ends). Images go with them.
   */
  async function purgeTick() {
    const now = clock.now();
    const due = await read((/** @type {any} */ stores) => stores.posts.purgeDue(now, 500));
    let purged = 0;
    let held = 0;
    for (const post of due) {
      const author = post.authorUserId;
      if (author && author !== ERASED_USER_ID) {
        const holds = await identity.activeLegalHolds(author);
        if (holds.length > 0) {
          held += 1;
          continue;
        }
      }
      const images = await read((/** @type {any} */ stores) =>
        stores.postImages.ofPosts([post.id]),
      );
      const keys = images.flatMap((/** @type {any} */ i) =>
        [i.key400, i.key1080].filter((/** @type {any} */ k) => typeof k === 'string'),
      );
      if (keys.length > 0) await media.deleteObjects(keys);
      await uow.run(async (/** @type {any} */ { stores }) => {
        await stores.images.remove(images.map((/** @type {any} */ i) => i.uploadId));
        await stores.posts.remove(post.id);
      });
      purged += 1;
    }
    if (held > 0) logger.info({ held }, 'deleted club posts kept under a legal hold');
    return { postsPurged: purged, postsHeld: held };
  }

  /**
   * `user.deleted.v1`: the posts stay as the club's, without the link to the person; their
   * interests go (ADR 0044). @param {{ stores: any }} scope @param {string} userId
   */
  async function eraseUser({ stores }, userId) {
    await stores.posts.eraseAuthor(userId, ERASED_USER_ID);
    await stores.interests.erase(userId);
    // Phase 25: likes, saves and follows go with the account (counts drop).
    await stores.likes.erase(userId);
    await stores.saves.erase(userId);
    await stores.follows.erase(userId);
    // Phase 26: member invites made or used by the account.
    await stores.invites.erase(userId);
    // Phase 26 (stage E): handovers they nominated or were nominated in.
    await stores.handovers.erase(userId);
  }

  /** Everything a user wrote as a poster, with each version (lawful requests, `clubs` scope). @param {string} userId */
  async function postsBy(userId) {
    return read(async (/** @type {any} */ stores) => {
      const posts = await stores.posts.byAuthor(userId);
      const clubs = await stores.clubs.byIds([
        ...new Set(posts.map((/** @type {any} */ p) => p.clubId)),
      ]);
      const names = new Map(clubs.map((/** @type {any} */ c) => [c.id, c.name]));
      return Promise.all(
        posts.map(async (/** @type {any} */ p) => ({
          postId: p.id,
          club: names.get(p.clubId) ?? null,
          ...snapshotOf(p),
          status: p.status,
          createdAt: p.createdAt.toISOString(),
          deletedAt: p.deletedAt?.toISOString() ?? null,
          deleteReason: p.deleteReason ?? null,
          versions: (await stores.edits.ofPost(p.id)).map((/** @type {any} */ e) => ({
            at: e.at.toISOString(),
            byStaff: Boolean(e.editorStaffId),
            snapshot: e.snapshot,
          })),
        })),
      );
    });
  }

  return {
    createClubPostUpload,
    createClubPost,
    updateClubPost,
    deleteClubPost,
    listMyClubPosts,
    onImage,
    admin: {
      listPostReviews,
      listAdminPosts,
      decidePost,
      setPostHidden,
      removePost,
      postHistory,
      pinPost,
      unpinPost,
      createStaffPost,
    },
    contentEvidenceStep,
    contentActionStep,
    purgeTick,
    eraseUser,
    postsBy,
    views: { context, clubPost, adminPost },
  };
}
