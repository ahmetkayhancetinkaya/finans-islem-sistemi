import { Account, AccountStatus, Currency, Prisma } from '@prisma/client';
import { ResourceNotFoundException } from '../common/exceptions/business.exception';
import { ErrorCode } from '../common/exceptions/error-codes';
import { isValidIban } from '../common/utils/iban';
import { CustomersService } from '../customers/customers.service';
import { PrismaService } from '../prisma/prisma.service';
import { AccountsService } from './accounts.service';

const CUSTOMER_ID = '6f1c2a3e-1111-4222-8333-944455556666';

const makeAccount = (overrides: Partial<Account> = {}): Account => ({
  id: '0b6f9c1d-aaaa-4bbb-8ccc-dddd00001111',
  accountNumber: 'TR330006100519786457841326',
  customerId: CUSTOMER_ID,
  name: null,
  currency: Currency.TRY,
  balance: new Prisma.Decimal('1250.5'),
  status: AccountStatus.ACTIVE,
  version: 0,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  ...overrides,
});

const uniqueViolation = () =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
    meta: { target: ['account_number'] },
  });

describe('AccountsService', () => {
  let prisma: { account: Record<'create' | 'findMany' | 'findUnique' | 'update', jest.Mock> };
  let customers: { getOrThrow: jest.Mock };
  let service: AccountsService;

  beforeEach(() => {
    prisma = {
      account: {
        create: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
    };
    customers = { getOrThrow: jest.fn().mockResolvedValue({ id: CUSTOMER_ID }) };
    service = new AccountsService(
      prisma as unknown as PrismaService,
      customers as unknown as CustomersService,
    );
  });

  describe('create', () => {
    it('geçerli bir IBAN ile ve istenen para biriminde hesap açar', async () => {
      prisma.account.create.mockImplementation(({ data }) =>
        Promise.resolve(makeAccount({ ...data, balance: new Prisma.Decimal(0) })),
      );

      const result = await service.create(CUSTOMER_ID, { currency: Currency.USD });

      const data = prisma.account.create.mock.calls[0][0].data;
      expect(isValidIban(data.accountNumber)).toBe(true);
      expect(data.currency).toBe(Currency.USD);
      expect(result.balance).toBe('0.00');
    });

    it('müşteri yoksa hesap oluşturmaz', async () => {
      customers.getOrThrow.mockRejectedValue(
        new ResourceNotFoundException(ErrorCode.CUSTOMER_NOT_FOUND, 'Müşteri bulunamadı'),
      );

      await expect(service.create(CUSTOMER_ID, { currency: Currency.TRY })).rejects.toMatchObject({
        code: ErrorCode.CUSTOMER_NOT_FOUND,
      });
      expect(prisma.account.create).not.toHaveBeenCalled();
    });

    it('hesap numarası çakışırsa yeni numarayla tekrar dener', async () => {
      prisma.account.create
        .mockRejectedValueOnce(uniqueViolation())
        .mockResolvedValueOnce(makeAccount());

      await service.create(CUSTOMER_ID, { currency: Currency.TRY });

      expect(prisma.account.create).toHaveBeenCalledTimes(2);
      const [first, second] = prisma.account.create.mock.calls.map((c) => c[0].data.accountNumber);
      expect(first).not.toBe(second);
    });

    it('3 denemede de çakışırsa vazgeçer', async () => {
      prisma.account.create.mockRejectedValue(uniqueViolation());

      await expect(service.create(CUSTOMER_ID, { currency: Currency.TRY })).rejects.toBeInstanceOf(
        Prisma.PrismaClientKnownRequestError,
      );
      expect(prisma.account.create).toHaveBeenCalledTimes(3);
    });
  });

  describe('getBalance', () => {
    it('bakiyeyi 2 ondalıklı string olarak döner', async () => {
      prisma.account.findUnique.mockResolvedValue(makeAccount());

      const result = await service.getBalance('any');

      expect(result.balance).toBe('1250.50');
      expect(result.currency).toBe(Currency.TRY);
    });

    it('hesap yoksa 404 ACCOUNT_NOT_FOUND fırlatır', async () => {
      prisma.account.findUnique.mockResolvedValue(null);

      await expect(service.getBalance('any')).rejects.toMatchObject({
        code: ErrorCode.ACCOUNT_NOT_FOUND,
      });
    });
  });

  describe('updateStatus', () => {
    it('durumu değiştirir ve sürüm numarasını artırır', async () => {
      prisma.account.findUnique.mockResolvedValue(makeAccount());
      prisma.account.update.mockResolvedValue(makeAccount({ status: AccountStatus.PASSIVE }));

      const result = await service.updateStatus('any', { status: AccountStatus.PASSIVE });

      expect(prisma.account.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { status: AccountStatus.PASSIVE, version: { increment: 1 } },
        }),
      );
      expect(result.status).toBe(AccountStatus.PASSIVE);
    });

    it('zaten aynı durumdaysa veritabanına yazmaz (idempotent)', async () => {
      prisma.account.findUnique.mockResolvedValue(makeAccount({ status: AccountStatus.PASSIVE }));

      const result = await service.updateStatus('any', { status: AccountStatus.PASSIVE });

      expect(prisma.account.update).not.toHaveBeenCalled();
      expect(result.status).toBe(AccountStatus.PASSIVE);
    });
  });
});
