/**
 * A normalised snapshot of a SQLite schema, for the Drizzle equivalence proof.
 *
 * The same function runs on both sides of U4:
 *
 *  - on the reference, under Node 22 with `better-sqlite3`, against the database
 *    the S4 proof tree boots into a throwaway home (the capture);
 *  - on the Drizzle baseline, under Bun with `bun:sqlite`, against a fresh file
 *    the migration set created (`schema-equivalence.test.ts`).
 *
 * Both drivers expose `prepare(sql).all()` / `.get()`, so this module takes the
 * narrow shape instead of either driver's type.
 *
 * What is compared: every `sqlite_master` object (type, name, table, SQL text —
 * which is what carries a partial index's predicate, a trigger's body and an
 * FTS5 table's columns), the column list of every table, the index list with
 * each index's columns, and the foreign keys with their actions.
 *
 * Column order, index order and `sqlite_master` order are part of the snapshot:
 * a Drizzle table that declares the same columns in a different order is a
 * different table.
 */

type Reader = {
  prepare(sql: string): { all(): unknown[]; get(): unknown };
};

type Row = Record<string, unknown>;

export type SchemaSnapshot = {
  objects: { type: string; name: string; tbl_name: string; sql: string | null }[];
  tables: Record<string, {
    columns: { name: string; type: string; notnull: number; dflt_value: unknown; pk: number }[];
    indexes: { name: string; unique: number; origin: string; partial: number; columns: string[]; sql: string | null }[];
    foreignKeys: { id: number; seq: number; table: string; from: string; to: string; on_update: string; on_delete: string; match: string }[];
  }>;
};

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

export function snapshotSchema(db: Reader): SchemaSnapshot {
  const objects = (db.prepare(
    'SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name',
  ).all() as Row[]).map((row) => ({
    type: String(row.type),
    name: String(row.name),
    tbl_name: String(row.tbl_name),
    sql: row.sql === null ? null : String(row.sql),
  }));

  const indexSql = new Map(objects.filter((o) => o.type === 'index').map((o) => [o.name, o.sql]));

  const tables: SchemaSnapshot['tables'] = {};
  const tableNames = objects.filter((o) => o.type === 'table').map((o) => o.name);
  for (const name of tableNames) {
    const columns = (db.prepare(`PRAGMA table_info(${quote(name)})`).all() as Row[]).map((row) => ({
      name: String(row.name),
      type: String(row.type),
      notnull: Number(row.notnull),
      dflt_value: row.dflt_value === null ? null : row.dflt_value,
      pk: Number(row.pk),
    }));

    const indexes = (db.prepare(`PRAGMA index_list(${quote(name)})`).all() as Row[])
      .map((row) => {
        const indexName = String(row.name);
        const indexColumns = (db.prepare(`PRAGMA index_info(${quote(indexName)})`).all() as Row[])
          .sort((a, b) => Number(a.seqno) - Number(b.seqno))
          .map((c) => String(c.name));
        return {
          name: indexName,
          unique: Number(row.unique),
          origin: String(row.origin),
          partial: Number(row.partial ?? 0),
          columns: indexColumns,
          sql: indexSql.get(indexName) ?? null,
        };
      })
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    const foreignKeys = (db.prepare(`PRAGMA foreign_key_list(${quote(name)})`).all() as Row[])
      .sort((a, b) => Number(a.id) - Number(b.id) || Number(a.seq) - Number(b.seq))
      .map((row) => ({
        id: Number(row.id),
        seq: Number(row.seq),
        table: String(row.table),
        from: String(row.from),
        to: String(row.to),
        on_update: String(row.on_update),
        on_delete: String(row.on_delete),
        match: String(row.match),
      }));

    tables[name] = { columns, indexes, foreignKeys };
  }

  return { objects, tables };
}
