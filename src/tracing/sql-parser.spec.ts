import { summarizeSql } from './sql-parser';

const columnsOf = (sql: string, table: string) =>
  summarizeSql(sql).tables.find((t) => t.table === table)?.columns;

describe('summarizeSql', () => {
  it('Prisma SELECT: tam nitelikli kolonları tabloya göre toplar', () => {
    const sql =
      'SELECT "public"."customers"."id", "public"."customers"."email" FROM "public"."customers" ' +
      'WHERE "public"."customers"."email" = $1 LIMIT $2 OFFSET $3';
    const s = summarizeSql(sql);
    expect(s.operation).toBe('SELECT');
    expect(s.tables).toEqual([{ table: 'customers', columns: ['id', 'email'] }]);
  });

  it('JOIN içeren sorguda iki tabloyu da bulur', () => {
    const sql =
      'SELECT "public"."accounts"."account_number", "t1"."first_name" FROM "public"."accounts" ' +
      'LEFT JOIN "public"."customers" AS "t1" ON "t1"."id" = "public"."accounts"."customer_id"';
    const tables = summarizeSql(sql).tables.map((t) => t.table);
    expect(tables).toEqual(expect.arrayContaining(['accounts', 'customers']));
  });

  it('INSERT: kolon listesini çıkarır', () => {
    const sql =
      'INSERT INTO "public"."accounts" ("id","account_number","customer_id","currency") VALUES ($1,$2,$3,$4) RETURNING "public"."accounts"."id"';
    expect(summarizeSql(sql).operation).toBe('INSERT');
    expect(columnsOf(sql, 'accounts')).toEqual(
      expect.arrayContaining(['id', 'account_number', 'customer_id', 'currency']),
    );
  });

  it('UPDATE: SET edilen kolonları çıkarır', () => {
    const sql =
      'UPDATE "public"."accounts" SET "balance" = $1, "version" = ("version" + $2) WHERE "public"."accounts"."id" = $3';
    expect(columnsOf(sql, 'accounts')).toEqual(
      expect.arrayContaining(['balance', 'version', 'id']),
    );
  });

  it('elle yazılmış SELECT ... FOR UPDATE (nitelendirilmemiş isimler)', () => {
    const sql =
      'SELECT id, balance, status::text AS status, currency::text AS currency FROM accounts WHERE id = $1::uuid FOR UPDATE';
    expect(summarizeSql(sql).tables).toEqual([
      { table: 'accounts', columns: ['id', 'balance', 'status', 'currency'] },
    ]);
  });

  it('BEGIN / COMMIT gibi tablo içermeyen sorgular', () => {
    expect(summarizeSql('BEGIN')).toEqual({ operation: 'BEGIN', tables: [] });
    expect(summarizeSql('COMMIT').operation).toBe('COMMIT');
  });
});
