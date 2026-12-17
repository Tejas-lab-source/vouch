-- Up Migration
-- Phase 27, Stage 4 (docs/ops/database.md): the feed v1 "updates" list and the feed v2 candidate
-- read both walk published posts newest first. The kind-specific partial indexes could not serve
-- them because of the audience OR, so they scanned every post (42 ms and 28 ms at 60k posts,
-- growing with the table). With this index both are an ordered index scan that stops at LIMIT
-- (0.3 ms and 1 ms). Expand-only. The migration runner uses one transaction, so the index is built
-- without CONCURRENTLY; on a large production table pre-create it first with the same statement
-- plus CONCURRENTLY (see the doc) and this becomes a no-op.
CREATE INDEX IF NOT EXISTS posts_published_feed ON clubs.posts (published_at DESC, id DESC)
  WHERE status = 'published' AND disabled_at IS NULL AND hidden_at IS NULL AND deleted_at IS NULL;

-- Down Migration
DROP INDEX IF EXISTS clubs.posts_published_feed;
