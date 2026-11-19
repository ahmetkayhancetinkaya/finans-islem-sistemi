/**
 * Basit yük testi: API'ye eşzamanlı istekler atar, istek/saniye ve gecikme yüzdeliklerini ölçer.
 *
 * Kendi verisini kurar (davet koduyla bir çalışan, müşteriler, hesaplar, bakiye); mevcut veriye
 * dokunmaz ama yazma senaryoları veritabanına işlem ekler. Bu yüzden test veritabanına bağlı bir
 * API'ye karşı çalıştırılmalıdır (bkz. docs/PERFORMANCE.md).
 *
 *   BASE_URL=http://127.0.0.1:3100/api/v1 INVITE_CODE=... npx ts-node scripts/load-test.ts
 *
 * Ortam: BASE_URL, INVITE_CODE, REQUESTS (senaryo başına, varsayılan 1000), CONCURRENCY (50)
 */
import { randomUUID } from 'crypto';

const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:3100/api/v1';
const INVITE_CODE = process.env.INVITE_CODE ?? '';
const REQUESTS = Number(process.env.REQUESTS ?? 1000);
const CONCURRENCY = Number(process.env.CONCURRENCY ?? 50);

interface Result {
  name: string;
  requests: number;
  ok: number;
  errors: Record<string, number>;
  seconds: number;
  latencies: number[];
}

let cookie = '';

async function call(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', cookie, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

async function expectOk(method: string, path: string, body?: unknown) {
  const res = await call(method, path, body);
  if (res.status >= 400)
    throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

/** n isteği, aynı anda en fazla `concurrency` tanesi uçuşta olacak şekilde atar. */
async function run(
  name: string,
  n: number,
  concurrency: number,
  request: (i: number) => Promise<number>,
): Promise<Result> {
  const latencies: number[] = [];
  const errors: Record<string, number> = {};
  let ok = 0;
  let next = 0;
  const started = performance.now();
  await Promise.all(
    Array.from({ length: Math.min(concurrency, n) }, async () => {
      while (next < n) {
        const i = next++;
        const t0 = performance.now();
        try {
          const status = await request(i);
          latencies.push(performance.now() - t0);
          if (status < 400) ok++;
          else errors[status] = (errors[status] ?? 0) + 1;
        } catch (error) {
          errors[(error as Error).message] = (errors[(error as Error).message] ?? 0) + 1;
        }
      }
    }),
  );
  return {
    name,
    requests: n,
    ok,
    errors,
    seconds: (performance.now() - started) / 1000,
    latencies,
  };
}

const pct = (sorted: number[], p: number) =>
  sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0;

function report(r: Result): string {
  const s = [...r.latencies].sort((a, b) => a - b);
  const errs =
    Object.entries(r.errors)
      .map(([k, v]) => `${k}×${v}`)
      .join(', ') || '-';
  return `| ${r.name} | ${r.requests} | ${(r.requests / r.seconds).toFixed(0)} | ${pct(s, 50).toFixed(1)} | ${pct(s, 95).toFixed(1)} | ${pct(s, 99).toFixed(1)} | ${r.ok} | ${errs} |`;
}

async function main(): Promise<void> {
  console.log(
    `Hedef: ${BASE_URL} · senaryo başına ${REQUESTS} istek · eşzamanlılık ${CONCURRENCY}\n`,
  );

  // ---- hazırlık: çalışan, 20 müşteri/hesap, bakiyeler
  await expectOk('POST', '/auth/register/employee', {
    email: `yuk-${randomUUID().slice(0, 8)}@test.local`,
    password: 'YukTesti123',
    inviteCode: INVITE_CODE,
  });
  const accounts: string[] = [];
  for (let i = 0; i < 20; i++) {
    const c = await expectOk('POST', '/customers', {
      firstName: 'Yük',
      lastName: `Testi ${i}`,
      email: `yuk-${randomUUID()}@test.local`,
    });
    const a = await expectOk('POST', `/customers/${c.id}/accounts`, {});
    await expectOk('POST', '/transactions/deposit', { accountId: a.id, amount: '1000000.00' });
    accounts.push(a.id);
  }
  const hot = accounts.slice(0, 2);

  const results: Result[] = [];

  results.push(
    await run(
      'Okuma: hesap geçmişi (sayfa 1)',
      REQUESTS,
      CONCURRENCY,
      async (i) =>
        (await call('GET', `/accounts/${accounts[i % accounts.length]}/transactions?limit=20`))
          .status,
    ),
  );

  results.push(
    await run(
      'Okuma: tüm işlemler, IBAN ile kısmi arama',
      REQUESTS,
      CONCURRENCY,
      async () => (await call('GET', `/transactions?search=TR&limit=20`)).status,
    ),
  );

  results.push(
    await run('Yazma: farklı hesap çiftleri arası transfer', REQUESTS, CONCURRENCY, async (i) => {
      const from = accounts[i % accounts.length];
      const to = accounts[(i + 1 + (i % 7)) % accounts.length];
      if (from === to) return 200;
      return (
        await call(
          'POST',
          '/transactions/transfer',
          { sourceAccountId: from, targetAccountId: to, amount: '1.00' },
          { 'Idempotency-Key': randomUUID() },
        )
      ).status;
    }),
  );

  results.push(
    await run(
      'Yazma: aynı iki hesap arası (en kötü durum, kilit yarışı)',
      REQUESTS,
      CONCURRENCY,
      async (i) =>
        (
          await call(
            'POST',
            '/transactions/transfer',
            { sourceAccountId: hot[i % 2], targetAccountId: hot[(i + 1) % 2], amount: '1.00' },
            { 'Idempotency-Key': randomUUID() },
          )
        ).status,
    ),
  );

  // ---- toplu transfer ile 50 tekil transferin karşılaştırması
  const recipients = accounts.slice(2, 12);
  const items = Array.from({ length: 50 }, (_, i) => ({
    targetAccountId: recipients[i % recipients.length],
    amount: '1.00',
  }));
  const t0 = performance.now();
  for (const item of items) {
    await call('POST', '/transactions/transfer', { sourceAccountId: accounts[12], ...item });
  }
  const singleMs = performance.now() - t0;
  const t1 = performance.now();
  const batch = await call('POST', '/transactions/batch-transfer', {
    sourceAccountId: accounts[13],
    items,
  });
  const batchMs = performance.now() - t1;

  console.log('| Senaryo | İstek | İstek/sn | p50 (ms) | p95 (ms) | p99 (ms) | Başarılı | Hata |');
  console.log('|---|---|---|---|---|---|---|---|');
  results.forEach((r) => console.log(report(r)));
  console.log(
    `\n50 alıcıya ödeme: 50 tekil transfer ${singleMs.toFixed(0)} ms · tek toplu transfer ${batchMs.toFixed(0)} ms (HTTP ${batch.status})`,
  );

  // Tutarlılık: tüm hesapların mutabakatı tutuyor mu?
  const reconciled = await Promise.all(
    accounts.map(async (id) => (await call('GET', `/reports/accounts/${id}`)).body?.reconciled),
  );
  console.log(`Mutabakat: ${reconciled.filter(Boolean).length}/${accounts.length} hesap tutarlı`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
