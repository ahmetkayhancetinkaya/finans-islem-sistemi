import { Injectable } from '@nestjs/common';
import { Traced } from '../tracing/traced.decorator';
import { UserRole } from '@prisma/client';
import { ResourceNotFoundException } from '../common/exceptions/business.exception';
import { ErrorCode } from '../common/exceptions/error-codes';
import { PrismaService } from '../prisma/prisma.service';
import { SessionUser } from './session-user';

/**
 * Sahiplik (nesne seviyesinde yetki) kuralları: çalışan her kaydı görür, müşteri sadece
 * kendisine ait kayıtları.
 *
 * Müşteri başkasına ait bir kaydı istediğinde 403 değil 404 döner. 403 "bu kayıt var ama
 * senin değil" demek olurdu; 404 ile müşteri başka hesapların varlığını bile öğrenemez
 * (OWASP API Security: Broken Object Level Authorization).
 */
@Traced()
@Injectable()
export class AccessPolicy {
  constructor(private readonly prisma: PrismaService) {}

  isEmployee(user: SessionUser): boolean {
    return user.role === UserRole.EMPLOYEE;
  }

  assertCustomerAccess(user: SessionUser, customerId: string): void {
    if (this.isEmployee(user) || user.customerId === customerId) return;
    throw new ResourceNotFoundException(ErrorCode.CUSTOMER_NOT_FOUND, 'Müşteri bulunamadı');
  }

  async assertAccountAccess(user: SessionUser, accountId: string): Promise<void> {
    if (this.isEmployee(user)) return;
    const account = await this.prisma.account.findUnique({
      where: { id: accountId },
      select: { customerId: true },
    });
    if (!account || account.customerId !== user.customerId) {
      throw new ResourceNotFoundException(ErrorCode.ACCOUNT_NOT_FOUND, 'Hesap bulunamadı');
    }
  }

  /** Müşteri, kaynak veya hedef hesabı kendisine ait olan işlemleri görebilir. */
  async assertTransactionAccess(
    user: SessionUser,
    tx: { sourceAccountId: string | null; targetAccountId: string | null },
  ): Promise<void> {
    if (this.isEmployee(user)) return;
    const ids = [tx.sourceAccountId, tx.targetAccountId].filter((id): id is string => !!id);
    const owned = await this.prisma.account.count({
      where: { id: { in: ids }, customerId: user.customerId ?? undefined },
    });
    if (!user.customerId || owned === 0) {
      throw new ResourceNotFoundException(ErrorCode.TRANSACTION_NOT_FOUND, 'İşlem bulunamadı');
    }
  }
}
