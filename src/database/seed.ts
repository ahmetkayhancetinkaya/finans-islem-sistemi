/**
 * Demo verisi: giriş yapılabilir çalışan ve müşteri hesapları, son 90 güne yayılmış işlem geçmişi.
 *
 * Kullanım:  npm run db:seed          (geliştirme, ts-node)
 *            node dist/database/seed  (Docker imajında; SEED_DEMO_DATA=true ile otomatik)
 *
 * Geçmiş tarihli işlemler servis üzerinden değil doğrudan eklenir: servis her işleme "şimdi"
 * tarihini verir, değişmezlik trigger'ı da tarihlerin sonradan düzeltilmesine izin vermez.
 * Ledger kayıtları ve bakiyeler burada aynı kurallarla hesaplanır; sonunda her hesap için
 * "bakiye = ledger toplamı" mutabakatı kontrol edilir.
 *
 * Tekrar çalıştırılırsa veri eklemez (demo çalışan hesabı varsa çıkar).
 */
import {
  Currency,
  EntryDirection,
  Prisma,
  PrismaClient,
  TransactionStatus,
  TransactionType,
  UserRole,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { hashPassword } from '../auth/password';
import { generateIban } from '../common/utils/iban';
import { generateReferenceNo } from '../transactions/domain/reference-number';

export const DEMO_PASSWORD = 'Demo1234';
export const DEMO_EMPLOYEE_EMAIL = 'calisan@demo.bank';

const DAY_MS = 24 * 60 * 60 * 1000;
const HISTORY_DAYS = 90;
const D = (v: string | number) => new Prisma.Decimal(v);

/** Her çalıştırmada aynı veriyi üreten küçük sözde rastgele sayı üreteci (mulberry32). */
function createRandom(seed: number) {
  let a = seed;
  const next = () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => Math.floor(next() * (max - min + 1)) + min,
    amount: (min: number, max: number) => D((next() * (max - min) + min).toFixed(2)),
    pick: <T>(items: T[]): T => items[Math.floor(next() * items.length)],
  };
}

interface DemoCustomer {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  /** Giriş bilgisi tanımlı mı (şube müşterilerinde yok) */
  login: boolean;
  currencies: Currency[];
  salary?: number;
}

const CUSTOMERS: DemoCustomer[] = [
  {
    firstName: 'Ayşe',
    lastName: 'Yılmaz',
    email: 'ayse.yilmaz@demo.bank',
    phone: '+905551112233',
    login: true,
    currencies: ['TRY', 'USD'],
    salary: 42_000,
  },
  {
    firstName: 'Mehmet',
    lastName: 'Kaya',
    email: 'mehmet.kaya@demo.bank',
    phone: '+905552223344',
    login: true,
    currencies: ['TRY'],
    salary: 36_500,
  },
  {
    firstName: 'Zeynep',
    lastName: 'Demir',
    email: 'zeynep.demir@demo.bank',
    login: true,
    currencies: ['TRY', 'EUR'],
    salary: 51_000,
  },
  {
    firstName: 'Can',
    lastName: 'Öztürk',
    email: 'can.ozturk@demo.bank',
    login: false,
    currencies: ['TRY'],
    salary: 28_000,
  },
  {
    firstName: 'Elif',
    lastName: 'Şahin',
    email: 'elif.sahin@demo.bank',
    login: false,
    currencies: ['TRY', 'USD'],
  },
  {
    firstName: 'Burak',
    lastName: 'Çelik',
    email: 'burak.celik@demo.bank',
    login: false,
    currencies: ['TRY'],
    salary: 33_000,
  },
  {
    firstName: 'Selin',
    lastName: 'Aydın',
    email: 'selin.aydin@demo.bank',
    login: false,
    currencies: ['EUR'],
  },
  {
    firstName: 'Emre',
    lastName: 'Arslan',
    email: 'emre.arslan@demo.bank',
    login: false,
    currencies: ['TRY'],
  },
];

const DESCRIPTIONS = ['Kira', 'Market', 'Fatura', 'Borç ödemesi', 'Hediye', 'Yemek', 'Aidat', null];

interface SeedAccount {
  id: string;
  currency: Currency;
  balance: Prisma.Decimal;
  ownerUserId: string | null;
}

export async function seedDemoData(prisma: PrismaClient, log = console.log): Promise<boolean> {
  if (await prisma.user.findUnique({ where: { email: DEMO_EMPLOYEE_EMAIL } })) {
    log('Demo verisi zaten var, atlanıyor.');
    return false;
  }

  const random = createRandom(20261118);
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const now = Date.now();
  const start = now - HISTORY_DAYS * DAY_MS;

  const employee = await prisma.user.create({
    data: { email: DEMO_EMPLOYEE_EMAIL, passwordHash, role: UserRole.EMPLOYEE },
  });

  // ---- müşteriler ve hesaplar
  const accounts: SeedAccount[] = [];
  const salaryAccounts: { account: SeedAccount; salary: number }[] = [];
  for (const spec of CUSTOMERS) {
    const customer = await prisma.customer.create({
      data: {
        firstName: spec.firstName,
        lastName: spec.lastName,
        email: spec.email,
        phone: spec.phone,
        createdAt: new Date(start - DAY_MS),
      },
    });
    const user = spec.login
      ? await prisma.user.create({
          data: {
            email: spec.email,
            passwordHash,
            role: UserRole.CUSTOMER,
            customerId: customer.id,
          },
        })
      : null;

    for (const currency of spec.currencies) {
      const account = await prisma.account.create({
        data: {
          customerId: customer.id,
          currency,
          accountNumber: generateIban(),
          createdAt: new Date(start - DAY_MS),
        },
      });
      const seedAccount = {
        id: account.id,
        currency,
        balance: D(0),
        ownerUserId: user?.id ?? null,
      };
      accounts.push(seedAccount);
      if (spec.salary && currency === Currency.TRY) {
        salaryAccounts.push({ account: seedAccount, salary: spec.salary });
      }
    }
  }

  // ---- işlem geçmişi (gün gün, kronolojik)
  const transactions: Prisma.TransactionCreateManyInput[] = [];
  const entries: Prisma.LedgerEntryCreateManyInput[] = [];

  const record = (
    at: number,
    type: TransactionType,
    amount: Prisma.Decimal,
    source: SeedAccount | null,
    target: SeedAccount | null,
    initiatedBy: string,
    description: string | null = null,
  ) => {
    const id = randomUUID();
    const createdAt = new Date(at);
    const base = {
      id,
      referenceNo: generateReferenceNo(createdAt),
      type,
      amount,
      currency: (source ?? target)!.currency,
      sourceAccountId: source?.id ?? null,
      targetAccountId: target?.id ?? null,
      description,
      initiatedByUserId: initiatedBy,
      createdAt,
      completedAt: new Date(at + random.int(5, 60)),
    };

    if (source && source.balance.lessThan(amount)) {
      transactions.push({
        ...base,
        status: TransactionStatus.FAILED,
        failureCode: 'INSUFFICIENT_BALANCE',
        failureReason: 'Hesap bakiyesi yetersiz',
      });
      return;
    }

    transactions.push({ ...base, status: TransactionStatus.SUCCESS });
    if (source) {
      source.balance = source.balance.minus(amount);
      entries.push({
        transactionId: id,
        accountId: source.id,
        direction: EntryDirection.DEBIT,
        amount,
        balanceAfter: source.balance,
        createdAt: base.completedAt,
      });
    }
    if (target) {
      target.balance = target.balance.plus(amount);
      entries.push({
        transactionId: id,
        accountId: target.id,
        direction: EntryDirection.CREDIT,
        amount,
        balanceAfter: target.balance,
        createdAt: base.completedAt,
      });
    }
  };

  // Açılış yatırımları
  for (const account of accounts) {
    const opening =
      account.currency === Currency.TRY ? random.amount(5_000, 25_000) : random.amount(500, 4_000);
    record(
      start + random.int(1, 6) * 3_600_000,
      TransactionType.DEPOSIT,
      opening,
      null,
      account,
      employee.id,
      'Hesap açılışı',
    );
  }

  for (let day = 1; day <= HISTORY_DAYS; day++) {
    const dayStart = start + day * DAY_MS;
    const date = new Date(dayStart);
    const at = () => dayStart + random.int(8, 20) * 3_600_000 + random.int(0, 3_599_999);

    // Maaş: ayın 1'i ve 15'i
    if (date.getUTCDate() === 1 || date.getUTCDate() === 15) {
      for (const { account, salary } of salaryAccounts) {
        record(
          at(),
          TransactionType.DEPOSIT,
          D((salary / 2).toFixed(2)),
          null,
          account,
          employee.id,
          'Maaş',
        );
      }
    }

    // Günlük hareketler: transferler, gişe çekimleri, ara sıra yatırımlar
    const operations = random.int(1, 5);
    for (let i = 0; i < operations; i++) {
      const roll = random.next();
      const account = random.pick(accounts);
      if (roll < 0.55) {
        const target = random.pick(
          accounts.filter((a) => a.id !== account.id && a.currency === account.currency),
        );
        if (!target) continue;
        const amount =
          account.currency === Currency.TRY ? random.amount(50, 3_500) : random.amount(10, 400);
        record(
          at(),
          TransactionType.TRANSFER,
          amount,
          account,
          target,
          account.ownerUserId ?? employee.id,
          random.pick(DESCRIPTIONS),
        );
      } else if (roll < 0.85) {
        const amount =
          account.currency === Currency.TRY ? random.amount(100, 6_000) : random.amount(20, 800);
        record(at(), TransactionType.WITHDRAWAL, amount, account, null, employee.id);
      } else {
        const amount =
          account.currency === Currency.TRY ? random.amount(200, 8_000) : random.amount(50, 1_000);
        record(at(), TransactionType.DEPOSIT, amount, null, account, employee.id);
      }
    }
  }

  // ---- yaz: önce işlemler, sonra ledger, en son bakiyeler (tek transaction)
  await prisma.$transaction(
    async (tx) => {
      await tx.transaction.createMany({ data: transactions });
      await tx.ledgerEntry.createMany({ data: entries });
      for (const account of accounts) {
        await tx.account.update({ where: { id: account.id }, data: { balance: account.balance } });
      }
    },
    { timeout: 60_000 },
  );

  // ---- mutabakat: her hesabın bakiyesi ledger toplamına eşit mi?
  for (const account of accounts) {
    const sums = await prisma.ledgerEntry.groupBy({
      by: ['direction'],
      where: { accountId: account.id },
      _sum: { amount: true },
    });
    const net = sums.reduce(
      (acc, s) =>
        s.direction === EntryDirection.CREDIT
          ? acc.plus(s._sum.amount ?? 0)
          : acc.minus(s._sum.amount ?? 0),
      D(0),
    );
    if (!net.equals(account.balance)) throw new Error(`Mutabakat hatası: ${account.id}`);
  }

  const failed = transactions.filter((t) => t.status === TransactionStatus.FAILED).length;
  log(
    `Demo verisi oluşturuldu: ${CUSTOMERS.length} müşteri, ${accounts.length} hesap, ${transactions.length} işlem (${failed} başarısız).`,
  );
  log(`Giriş bilgileri (şifre hepsi için: ${DEMO_PASSWORD}):`);
  log(`  Banka çalışanı : ${DEMO_EMPLOYEE_EMAIL}`);
  for (const c of CUSTOMERS.filter((c) => c.login)) log(`  Müşteri        : ${c.email}`);
  return true;
}

if (require.main === module) {
  const prisma = new PrismaClient();
  seedDemoData(prisma)
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
