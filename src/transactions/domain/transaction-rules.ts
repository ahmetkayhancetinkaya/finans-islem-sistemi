import { AccountStatus, Currency, Prisma } from '@prisma/client';
import { BusinessException } from '../../common/exceptions/business.exception';
import { ErrorCode } from '../../common/exceptions/error-codes';

/** Kilitlenmiş (SELECT ... FOR NO KEY UPDATE) hesabın iş kuralları için gereken alanları. */
export interface LockedAccount {
  id: string;
  balance: Prisma.Decimal;
  status: AccountStatus;
  currency: Currency;
}

export type AccountRole = 'source' | 'target';

/*
 * Finansal işlem kuralları saf fonksiyonlar olarak tutulur: veritabanı veya NestJS'e
 * bağımlı değiller, bu yüzden tek başlarına kolayca test edilebilirler.
 * Kural ihlalinde BusinessException fırlatılır; işlem FAILED olarak kaydedilir.
 */

export function assertAccountActive(account: LockedAccount, role: AccountRole): void {
  if (account.status !== AccountStatus.ACTIVE) {
    throw new BusinessException(
      ErrorCode.ACCOUNT_INACTIVE,
      role === 'source' ? 'Kaynak hesap pasif durumda' : 'Hedef hesap pasif durumda',
      undefined,
      { accountId: account.id },
    );
  }
}

export function assertSameCurrency(source: LockedAccount, target: LockedAccount): void {
  if (source.currency !== target.currency) {
    throw new BusinessException(
      ErrorCode.CURRENCY_MISMATCH,
      `Farklı para birimli hesaplar arasında transfer yapılamaz (${source.currency} -> ${target.currency})`,
    );
  }
}

export function assertSufficientBalance(account: LockedAccount, amount: Prisma.Decimal): void {
  if (account.balance.lessThan(amount)) {
    throw new BusinessException(
      ErrorCode.INSUFFICIENT_BALANCE,
      'Hesap bakiyesi yetersiz',
      undefined,
      {
        accountId: account.id,
      },
    );
  }
}
