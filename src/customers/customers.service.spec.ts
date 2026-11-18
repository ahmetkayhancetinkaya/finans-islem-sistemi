import { HttpStatus } from '@nestjs/common';
import { Customer, Prisma } from '@prisma/client';
import { BusinessException } from '../common/exceptions/business.exception';
import { ErrorCode } from '../common/exceptions/error-codes';
import { PrismaService } from '../prisma/prisma.service';
import { CustomersService } from './customers.service';

const customer: Customer = {
  id: '6f1c2a3e-1111-4222-8333-944455556666',
  firstName: 'Ayşe',
  lastName: 'Yılmaz',
  email: 'ayse@example.com',
  phone: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
};

const uniqueViolation = () =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
    meta: { target: ['email'] },
  });

describe('CustomersService', () => {
  let prisma: {
    customer: Record<'create' | 'findMany' | 'findUnique' | 'update' | 'count', jest.Mock>;
    user: { updateMany: jest.Mock };
    $transaction: jest.Mock;
  };
  let service: CustomersService;

  beforeEach(() => {
    prisma = {
      customer: {
        create: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        count: jest.fn(),
      },
      user: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      // Hem dizi ($transaction([..])) hem callback ($transaction(async tx => ..)) biçimi
      $transaction: jest.fn((arg: unknown) =>
        typeof arg === 'function' ? arg(prisma) : Promise.all(arg as Promise<unknown>[]),
      ),
    };
    service = new CustomersService(prisma as unknown as PrismaService);
  });

  describe('create', () => {
    it("müşteriyi oluşturup cevap DTO'suna çevirir", async () => {
      prisma.customer.create.mockResolvedValue(customer);

      const result = await service.create({
        firstName: 'Ayşe',
        lastName: 'Yılmaz',
        email: 'ayse@example.com',
      });

      expect(result).toEqual(expect.objectContaining({ id: customer.id, email: customer.email }));
    });

    it('aynı e-posta varsa 409 CUSTOMER_EMAIL_EXISTS fırlatır', async () => {
      prisma.customer.create.mockRejectedValue(uniqueViolation());

      const error = await service
        .create({ firstName: 'A', lastName: 'B', email: 'ayse@example.com' })
        .catch((e) => e);

      expect(error).toBeInstanceOf(BusinessException);
      expect(error.code).toBe(ErrorCode.CUSTOMER_EMAIL_EXISTS);
      expect(error.getStatus()).toBe(HttpStatus.CONFLICT);
    });

    it('bilinmeyen veritabanı hatasını olduğu gibi iletir', async () => {
      const dbDown = new Error('connection refused');
      prisma.customer.create.mockRejectedValue(dbDown);

      await expect(
        service.create({ firstName: 'A', lastName: 'B', email: 'x@example.com' }),
      ).rejects.toBe(dbDown);
    });
  });

  describe('findAll', () => {
    it("sayfalama parametrelerini skip/take'e çevirir ve meta hesaplar", async () => {
      prisma.customer.findMany.mockResolvedValue([customer]);
      prisma.customer.count.mockResolvedValue(45);

      const result = await service.findAll({ page: 2, limit: 20 });

      expect(prisma.customer.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 20, take: 20 }),
      );
      expect(result.meta).toEqual({ page: 2, limit: 20, total: 45, totalPages: 3 });
      expect(result.data).toHaveLength(1);
    });

    it('arama terimiyle ad, soyad ve e-postada arar', async () => {
      prisma.customer.findMany.mockResolvedValue([]);
      prisma.customer.count.mockResolvedValue(0);

      await service.findAll({ page: 1, limit: 20, search: 'ayşe' });

      const where = prisma.customer.findMany.mock.calls[0][0].where;
      expect(where.OR).toHaveLength(3);
      expect(where.OR[0].firstName).toEqual({ contains: 'ayşe', mode: 'insensitive' });
    });
  });

  describe('findOne / update', () => {
    it('müşteri yoksa 404 CUSTOMER_NOT_FOUND fırlatır', async () => {
      prisma.customer.findUnique.mockResolvedValue(null);

      await expect(service.findOne(customer.id)).rejects.toMatchObject({
        code: ErrorCode.CUSTOMER_NOT_FOUND,
      });
    });

    it('olmayan müşteriyi güncellemeye çalışınca update çağrılmaz', async () => {
      prisma.customer.findUnique.mockResolvedValue(null);

      await expect(service.update(customer.id, { firstName: 'X' })).rejects.toMatchObject({
        code: ErrorCode.CUSTOMER_NOT_FOUND,
      });
      expect(prisma.customer.update).not.toHaveBeenCalled();
    });

    it('sadece gönderilen alanları günceller', async () => {
      prisma.customer.findUnique.mockResolvedValue(customer);
      prisma.customer.update.mockResolvedValue({ ...customer, phone: '+905551112233' });

      const result = await service.update(customer.id, { phone: '+905551112233' });

      expect(prisma.customer.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: customer.id }, data: { phone: '+905551112233' } }),
      );
      expect(result.phone).toBe('+905551112233');
    });
  });

  it("e-posta değişirse müşterinin giriş e-postası da aynı transaction'da güncellenir", async () => {
    prisma.customer.findUnique.mockResolvedValue(customer);
    prisma.customer.update.mockResolvedValue({ ...customer, email: 'yeni@example.com' });

    await service.update(customer.id, { email: 'yeni@example.com' });

    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { customerId: customer.id },
      data: { email: 'yeni@example.com' },
    });
  });

  it('e-posta değişmiyorsa kullanıcı tablosuna dokunmaz', async () => {
    prisma.customer.findUnique.mockResolvedValue(customer);
    prisma.customer.update.mockResolvedValue(customer);

    await service.update(customer.id, { phone: '+905551112233' });

    expect(prisma.user.updateMany).not.toHaveBeenCalled();
  });
});
