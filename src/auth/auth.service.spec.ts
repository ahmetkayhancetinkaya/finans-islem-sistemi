import { Prisma, User, UserRole } from '@prisma/client';
import { ErrorCode } from '../common/exceptions/error-codes';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';
import { LoginThrottleService } from './login-throttle.service';
import * as password from './password';

const user = (overrides: Partial<User> = {}): User => ({
  id: 'u-1',
  email: 'ayse@example.com',
  passwordHash: '$argon2id$stored',
  role: UserRole.CUSTOMER,
  customerId: 'c-1',
  isActive: true,
  lastLoginAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
});

describe('AuthService', () => {
  let prisma: {
    user: { findUnique: jest.Mock; update: jest.Mock; create: jest.Mock };
    customer: { create: jest.Mock };
    $transaction: jest.Mock;
  };
  let throttle: Record<'assertNotLocked' | 'registerFailure' | 'reset', jest.Mock>;
  let service: AuthService;
  let verify: jest.SpyInstance;
  let config: Record<string, string | undefined>;

  beforeEach(() => {
    config = { EMPLOYEE_INVITE_CODE: 'banka-davet-kodu-2026' };
    prisma = {
      user: {
        findUnique: jest.fn(),
        update: jest.fn(({ where, data }) => Promise.resolve(user({ id: where.id, ...data }))),
        create: jest.fn(({ data }) => Promise.resolve(user(data))),
      },
      customer: { create: jest.fn().mockResolvedValue({ id: 'c-new' }) },
      $transaction: jest.fn((fn) => fn(prisma)),
    };
    throttle = {
      assertNotLocked: jest.fn().mockResolvedValue(undefined),
      registerFailure: jest.fn().mockResolvedValue(1),
      reset: jest.fn().mockResolvedValue(undefined),
    };
    verify = jest.spyOn(password, 'verifyPassword');
    jest.spyOn(password, 'getDummyHash').mockResolvedValue('$argon2id$dummy');
    jest.spyOn(password, 'hashPassword').mockResolvedValue('$argon2id$new');
    service = new AuthService(
      prisma as unknown as PrismaService,
      throttle as unknown as LoginThrottleService,
      { get: jest.fn(() => config.EMPLOYEE_INVITE_CODE) } as unknown as ConfigService,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  describe('validateCredentials', () => {
    it('doğru bilgilerle girişte sayacı sıfırlar ve son giriş zamanını yazar', async () => {
      prisma.user.findUnique.mockResolvedValue(user());
      verify.mockResolvedValue(true);

      const result = await service.validateCredentials('ayse@example.com', 'Guvenli123');

      expect(result.lastLoginAt).toBeInstanceOf(Date);
      expect(throttle.reset).toHaveBeenCalledWith('ayse@example.com');
      expect(throttle.registerFailure).not.toHaveBeenCalled();
    });

    it('yanlış şifrede 401 INVALID_CREDENTIALS ve başarısız deneme sayılır', async () => {
      prisma.user.findUnique.mockResolvedValue(user());
      verify.mockResolvedValue(false);

      const error = await service.validateCredentials('ayse@example.com', 'yanlis').catch((e) => e);

      expect(error.code).toBe(ErrorCode.INVALID_CREDENTIALS);
      expect(error.getStatus()).toBe(401);
      expect(throttle.registerFailure).toHaveBeenCalledWith('ayse@example.com');
    });

    it('kayıtlı olmayan e-postada da aynı hata döner ve sahte hash doğrulanır (zamanlama eşitleme)', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      verify.mockResolvedValue(false);

      const error = await service.validateCredentials('yok@example.com', 'x').catch((e) => e);

      expect(error.code).toBe(ErrorCode.INVALID_CREDENTIALS);
      expect(error.message).toBe('E-posta veya şifre hatalı');
      expect(verify).toHaveBeenCalledWith('$argon2id$dummy', 'x');
      expect(throttle.registerFailure).toHaveBeenCalledWith('yok@example.com');
    });

    it('kilitliyse şifreye hiç bakmaz', async () => {
      throttle.assertNotLocked.mockRejectedValue(new Error('kilitli'));

      await expect(service.validateCredentials('a@x.com', 'x')).rejects.toThrow('kilitli');
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
      expect(verify).not.toHaveBeenCalled();
    });

    it('devre dışı kullanıcı doğru şifreyle 403 ACCOUNT_DISABLED alır', async () => {
      prisma.user.findUnique.mockResolvedValue(user({ isActive: false }));
      verify.mockResolvedValue(true);

      const error = await service.validateCredentials('ayse@example.com', 'ok').catch((e) => e);

      expect(error.code).toBe(ErrorCode.ACCOUNT_DISABLED);
      expect(error.getStatus()).toBe(403);
      expect(throttle.reset).not.toHaveBeenCalled();
    });
  });

  describe('register', () => {
    const dto = {
      firstName: 'Ayşe',
      lastName: 'Yılmaz',
      email: 'ayse@example.com',
      password: 'Guvenli123',
    };

    it("müşteri ve kullanıcıyı tek transaction'da oluşturur, şifreyi hash'ler", async () => {
      const created = await service.register(dto);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.customer.create).toHaveBeenCalledWith({
        data: { firstName: 'Ayşe', lastName: 'Yılmaz', email: 'ayse@example.com' },
      });
      expect(prisma.user.create.mock.calls[0][0].data).toMatchObject({
        email: 'ayse@example.com',
        passwordHash: '$argon2id$new',
        role: UserRole.CUSTOMER,
        customerId: 'c-new',
      });
      expect(JSON.stringify(prisma.user.create.mock.calls)).not.toContain('Guvenli123');
      expect(created.role).toBe(UserRole.CUSTOMER);
    });

    it('e-posta kayıtlıysa 409 EMAIL_ALREADY_REGISTERED', async () => {
      prisma.customer.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: 'x' }),
      );

      const error = await service.register(dto).catch((e) => e);

      expect(error.code).toBe(ErrorCode.EMAIL_ALREADY_REGISTERED);
      expect(error.getStatus()).toBe(409);
    });
  });

  describe('findActiveUser', () => {
    it('devre dışı veya silinmiş kullanıcı için null döner', async () => {
      prisma.user.findUnique.mockResolvedValueOnce(user({ isActive: false }));
      expect(await service.findActiveUser('u-1')).toBeNull();

      prisma.user.findUnique.mockResolvedValueOnce(null);
      expect(await service.findActiveUser('u-1')).toBeNull();
    });

    it("şifre hash'ini dışarı vermez", async () => {
      prisma.user.findUnique.mockResolvedValue({
        ...user(),
        customer: { id: 'c-1', firstName: 'Ayşe', lastName: 'Yılmaz' },
      });

      const me = await service.findActiveUser('u-1');

      expect(me).toMatchObject({ id: 'u-1', role: 'CUSTOMER', customer: { firstName: 'Ayşe' } });
      expect(me).not.toHaveProperty('passwordHash');
    });
  });

  describe('giriş ekranındaki rol seçimi', () => {
    it('müşteri hesabıyla çalışan sekmesinden girişte 403 ROLE_MISMATCH', async () => {
      prisma.user.findUnique.mockResolvedValue(user({ role: UserRole.CUSTOMER }));
      verify.mockResolvedValue(true);

      const error = await service
        .validateCredentials('ayse@example.com', 'ok', UserRole.EMPLOYEE)
        .catch((e) => e);

      expect(error.code).toBe(ErrorCode.ROLE_MISMATCH);
      expect(error.getStatus()).toBe(403);
      expect(error.message).toContain('Müşteri');
      expect(throttle.registerFailure).not.toHaveBeenCalled();
    });

    it('rol eşleşirse giriş başarılı', async () => {
      prisma.user.findUnique.mockResolvedValue(user({ role: UserRole.CUSTOMER }));
      verify.mockResolvedValue(true);

      await expect(
        service.validateCredentials('ayse@example.com', 'ok', UserRole.CUSTOMER),
      ).resolves.toMatchObject({ role: UserRole.CUSTOMER });
    });
  });

  describe('registerEmployee', () => {
    const dto = {
      email: 'calisan@banka.com',
      password: 'Guvenli123',
      inviteCode: 'banka-davet-kodu-2026',
    };

    it('doğru davet koduyla EMPLOYEE kullanıcısı oluşturur (müşteri bağlantısı yok)', async () => {
      const created = await service.registerEmployee(dto, '1.2.3.4');

      expect(prisma.user.create.mock.calls[0][0].data).toMatchObject({
        email: 'calisan@banka.com',
        role: UserRole.EMPLOYEE,
      });
      expect(prisma.user.create.mock.calls[0][0].data.customerId).toBeUndefined();
      expect(created.role).toBe(UserRole.EMPLOYEE);
    });

    it('yanlış davet kodunda 403 INVALID_INVITE_CODE ve IP başına deneme sayılır', async () => {
      const error = await service
        .registerEmployee({ ...dto, inviteCode: 'tahmin' }, '1.2.3.4')
        .catch((e) => e);

      expect(error.code).toBe(ErrorCode.INVALID_INVITE_CODE);
      expect(throttle.registerFailure).toHaveBeenCalledWith('1.2.3.4', 'auth:invite');
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it('davet kodu tanımlı değilse çalışan kaydı tamamen kapalı', async () => {
      config.EMPLOYEE_INVITE_CODE = undefined;

      const error = await service.registerEmployee(dto, '1.2.3.4').catch((e) => e);

      expect(error.code).toBe(ErrorCode.EMPLOYEE_SIGNUP_DISABLED);
      expect(prisma.user.create).not.toHaveBeenCalled();
    });
  });
});
