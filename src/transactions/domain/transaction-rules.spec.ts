import { AccountStatus, Currency, Prisma } from '@prisma/client';
import { ErrorCode } from '../../common/exceptions/error-codes';
import {
  assertAccountActive,
  assertSameCurrency,
  assertSufficientBalance,
  LockedAccount,
} from './transaction-rules';

const account = (overrides: Partial<LockedAccount> = {}): LockedAccount => ({
  id: 'acc-1',
  balance: new Prisma.Decimal('100.00'),
  status: AccountStatus.ACTIVE,
  currency: Currency.TRY,
  ...overrides,
});

const D = (v: string) => new Prisma.Decimal(v);

describe('İşlem kuralları', () => {
  describe('assertAccountActive', () => {
    it('aktif hesapta hata vermez', () => {
      expect(() => assertAccountActive(account(), 'source')).not.toThrow();
    });

    it('pasif hesapta ACCOUNT_INACTIVE fırlatır ve rolü mesajda belirtir', () => {
      const passive = account({ status: AccountStatus.PASSIVE });
      expect(() => assertAccountActive(passive, 'source')).toThrow('Kaynak hesap pasif');
      expect(() => assertAccountActive(passive, 'target')).toThrow('Hedef hesap pasif');
      try {
        assertAccountActive(passive, 'target');
      } catch (e) {
        expect((e as { code: string }).code).toBe(ErrorCode.ACCOUNT_INACTIVE);
      }
    });
  });

  describe('assertSufficientBalance', () => {
    it('bakiyenin tamamı çekilebilir (sınır değer)', () => {
      expect(() => assertSufficientBalance(account(), D('100.00'))).not.toThrow();
    });

    it('bakiyeden 1 kuruş fazlası INSUFFICIENT_BALANCE fırlatır', () => {
      expect(() => assertSufficientBalance(account(), D('100.01'))).toThrow(
        expect.objectContaining({ code: ErrorCode.INSUFFICIENT_BALANCE }),
      );
    });

    it('kayan nokta hatası yapmaz (0.1 + 0.2 = 0.3)', () => {
      const acc = account({ balance: D('0.1').plus(D('0.2')) });
      expect(() => assertSufficientBalance(acc, D('0.3'))).not.toThrow();
    });
  });

  describe('assertSameCurrency', () => {
    it('aynı para biriminde hata vermez', () => {
      expect(() => assertSameCurrency(account(), account({ id: 'acc-2' }))).not.toThrow();
    });

    it('farklı para biriminde CURRENCY_MISMATCH fırlatır', () => {
      expect(() =>
        assertSameCurrency(account(), account({ id: 'acc-2', currency: Currency.USD })),
      ).toThrow(expect.objectContaining({ code: ErrorCode.CURRENCY_MISMATCH }));
    });
  });
});
