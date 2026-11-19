export interface SqlTableUsage {
  table: string;
  columns: string[];
}

export interface SqlSummary {
  /** SELECT, INSERT, UPDATE, DELETE, BEGIN, COMMIT ... */
  operation: string;
  tables: SqlTableUsage[];
}

/**
 * SQL metninden hangi tablonun hangi kolonlarının kullanıldığını çıkarır.
 *
 * Prisma'nın ürettiği SQL tam nitelikli isimler kullanır ("public"."accounts"."balance");
 * elle yazılmış sorgularda (ör. SELECT ... FOR UPDATE) nitelendirilmemiş isimler de desteklenir.
 * Amaç tam bir SQL ayrıştırıcısı değil; akış panelinde okunabilir bir özet göstermektir.
 */
export function summarizeSql(sql: string): SqlSummary {
  const operation = (sql.trim().match(/^\w+/)?.[0] ?? '').toUpperCase();
  const usage = new Map<string, Set<string>>();
  const add = (table: string, column?: string) => {
    const set = usage.get(table) ?? new Set<string>();
    if (column && column !== '*') set.add(column);
    usage.set(table, set);
  };

  // "public"."tablo"."kolon"
  for (const m of sql.matchAll(/"public"\."(\w+)"\."(\w+)"/g)) add(m[1], m[2]);

  // FROM / JOIN / INTO / UPDATE "public"."tablo"  veya  FROM tablo
  for (const m of sql.matchAll(/\b(?:FROM|JOIN|INTO|UPDATE)\s+(?:"public"\.)?"?(\w+)"?/gi)) {
    if (!['SELECT', 'LATERAL'].includes(m[1].toUpperCase())) add(m[1]);
  }

  // INSERT INTO "public"."tablo" ("a","b",...)
  for (const m of sql.matchAll(/INSERT INTO\s+(?:"public"\.)?"?(\w+)"?\s*\(([^)]*)\)/gi)) {
    for (const col of m[2].matchAll(/"?(\w+)"?/g)) add(m[1], col[1]);
  }

  // UPDATE "public"."tablo" SET "a" = ..., "b" = ...
  for (const m of sql.matchAll(
    /UPDATE\s+(?:"public"\.)?"?(\w+)"?\s+SET\s+(.+?)(?:\s+WHERE\b|$)/gis,
  )) {
    for (const col of m[2].matchAll(/"(\w+)"\s*=/g)) add(m[1], col[1]);
  }

  // Nitelendirilmemiş SELECT listesi: SELECT id, balance, status::text AS status FROM accounts
  const plain = sql.match(/^\s*SELECT\s+(.+?)\s+FROM\s+"?(\w+)"?(?:\s|$)/is);
  if (plain && !plain[1].includes('"public"')) {
    for (const part of plain[1].split(',')) {
      const ident = part.trim().match(/^"?([a-z_]\w*)"?/i)?.[1];
      if (ident && !/^(COUNT|SUM|COALESCE|DATE_TRUNC|CASE)$/i.test(ident)) add(plain[2], ident);
    }
  }

  return {
    operation,
    tables: [...usage.entries()].map(([table, columns]) => ({ table, columns: [...columns] })),
  };
}
