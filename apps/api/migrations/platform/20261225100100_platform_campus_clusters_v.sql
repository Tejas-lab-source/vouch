-- Up Migration
-- Phase 24 (ADR 0113): the clusters a student may choose to discover in, published for the
-- profiles module. Only clusters with at least one active college; names and cities only.
CREATE VIEW platform.campus_clusters_v AS
  SELECT k.id, k.name, k.city
  FROM platform.campus_clusters k
  WHERE EXISTS (SELECT 1 FROM platform.colleges c WHERE c.cluster_id = k.id AND c.active);
GRANT SELECT ON platform.campus_clusters_v TO vouch_views;
-- The owning module's role reads its views but never writes through them.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON platform.campus_clusters_v FROM vouch_platform;

-- Down Migration
DROP VIEW platform.campus_clusters_v;
