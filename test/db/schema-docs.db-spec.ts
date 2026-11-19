import { createTestApp, TestContext } from './helpers';

/**
 * Veritabanı içi dokümantasyon (COMMENT ON) eksiksiz mi?
 * Yeni bir tablo, kolon, kısıt veya trigger eklenip açıklaması yazılmazsa bu test başarısız olur.
 * Açıklamalar: prisma/migrations/20261119000000_schema_comments, anlatım: docs/DATABASE.md
 */
describe('Veritabanı dokümantasyonu', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const missing = (sql: string) =>
    ctx.prisma.$queryRawUnsafe<{ name: string }[]>(sql).then((rows) => rows.map((r) => r.name));

  it('her tablonun ve her kolonun açıklaması var', async () => {
    const tables = await missing(`
      SELECT c.relname AS name FROM pg_class c
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
        AND c.relname <> '_prisma_migrations' AND obj_description(c.oid, 'pg_class') IS NULL`);
    const columns = await missing(`
      SELECT c.relname || '.' || a.attname AS name
      FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
        AND c.relname <> '_prisma_migrations' AND a.attnum > 0 AND NOT a.attisdropped
        AND col_description(c.oid, a.attnum) IS NULL`);
    expect({ tables, columns }).toEqual({ tables: [], columns: [] });
  });

  it('her CHECK kısıtının, trigger’ın ve enum tipinin açıklaması var', async () => {
    const checks = await missing(`
      SELECT conrelid::regclass::text || '.' || conname AS name FROM pg_constraint
      WHERE connamespace = 'public'::regnamespace AND contype = 'c'
        AND obj_description(oid, 'pg_constraint') IS NULL`);
    const triggers = await missing(`
      SELECT tgrelid::regclass::text || '.' || tgname AS name FROM pg_trigger
      WHERE NOT tgisinternal AND obj_description(oid, 'pg_trigger') IS NULL`);
    const enums = await missing(`
      SELECT t.typname AS name FROM pg_type t
      WHERE t.typnamespace = 'public'::regnamespace AND t.typtype = 'e'
        AND obj_description(t.oid, 'pg_type') IS NULL`);
    expect({ checks, triggers, enums }).toEqual({ checks: [], triggers: [], enums: [] });
  });
});
