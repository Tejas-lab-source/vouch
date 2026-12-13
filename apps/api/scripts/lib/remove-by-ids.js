// @ts-check

/**
 * Deletes every row that points at one of `ids`, in any table, in one transaction. Tables are
 * found from the catalogue, so rows the app wrote later (swipes, messages, notifications) go too.
 * Tables that refuse a delete (append-only audit tables) are skipped and listed. Repeats passes
 * so foreign keys without a cascade resolve. Used by the demo and dev-seed scripts.
 * @param {import('postgres').Sql} sql
 * @param {string[]} all
 * @returns {Promise<{ deleted: number, skipped: string[] }>}
 */
export async function removeRowsByIds(sql, all) {
  const columns = await sql`
    SELECT n.nspname AS schema, c.relname AS table, a.attname AS column
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p') AND NOT c.relispartition
      AND a.attnum > 0 AND NOT a.attisdropped AND a.atttypid = 'uuid'::regtype
      AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'public')
      AND n.nspname NOT LIKE 'pg_%'
    ORDER BY n.nspname, c.relname, a.attname`;
  let deleted = 0;
  /** @type {Set<string>} */
  const failed = new Set();
  await sql.begin(async (tx) => {
    for (let pass = 0; pass < 5; pass += 1) {
      let progress = 0;
      failed.clear();
      for (const { schema, table, column } of columns) {
        try {
          const result = await tx.savepoint(
            (sp) =>
              sp`DELETE FROM ${sp(schema)}.${sp(table)} WHERE ${sp(column)} = ANY(${all}::uuid[])`,
          );
          progress += result.count;
        } catch {
          failed.add(`${schema}.${table}.${column}`);
        }
      }
      deleted += progress;
      if (progress === 0) break;
    }
  });
  return { deleted, skipped: [...failed] };
}
