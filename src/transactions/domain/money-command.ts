import { Prisma, TransactionType } from '@prisma/client';

/** Tüm para hareketlerinin ortak tarifi: yükleme, çekme ve transfer bunun özel halleri. */
export interface MoneyCommand {
  type: TransactionType;
  amount: Prisma.Decimal;
  /** Para çıkan hesap (yüklemede yok) */
  sourceAccountId: string | null;
  /** Para giren hesap (çekmede yok) */
  targetAccountId: string | null;
  description?: string;
  idempotencyKey?: string;
  /** Denetim izi: işlemi başlatan kullanıcı. Idempotency anahtarları da kullanıcı başınadır. */
  initiatedByUserId?: string;
}
