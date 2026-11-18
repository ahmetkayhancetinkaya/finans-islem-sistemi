import { Injectable, Logger } from '@nestjs/common';
import { Traced } from '../tracing/traced.decorator';
import { Account } from '@prisma/client';
import { ResourceNotFoundException } from '../common/exceptions/business.exception';
import { ErrorCode } from '../common/exceptions/error-codes';
import { generateIban } from '../common/utils/iban';
import { formatMoney } from '../common/utils/money';
import { isPrismaError, PrismaErrorCode } from '../common/utils/prisma-errors';
import { CustomersService } from '../customers/customers.service';
import { PrismaService } from '../prisma/prisma.service';
import { AccountResponseDto, BalanceResponseDto } from './dto/account-response.dto';
import { AccountLookupDto, maskName } from './dto/account-lookup.dto';
import { CreateAccountDto } from './dto/create-account.dto';
import { UpdateAccountDto } from './dto/update-account.dto';
import { UpdateAccountStatusDto } from './dto/update-account-status.dto';

/** Rastgele üretilen hesap numarası çakışırsa kaç kez yeniden denenecek. */
const MAX_ACCOUNT_NUMBER_ATTEMPTS = 3;

@Traced()
@Injectable()
export class AccountsService {
  private readonly logger = new Logger(AccountsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly customersService: CustomersService,
  ) {}

  async create(customerId: string, dto: CreateAccountDto): Promise<AccountResponseDto> {
    await this.customersService.getOrThrow(customerId);

    // 10^16 olası numara arasında çakışma çok düşük ihtimal, ama sıfır değil:
    // unique index çakışmayı yakalar, biz de yeni numarayla tekrar deneriz.
    for (let attempt = 1; ; attempt++) {
      try {
        const account = await this.prisma.account.create({
          data: {
            customerId,
            currency: dto.currency,
            name: dto.name ?? null,
            accountNumber: generateIban(),
          },
        });
        return AccountResponseDto.from(account);
      } catch (error) {
        const collided = isPrismaError(error, PrismaErrorCode.UniqueViolation);
        if (!collided || attempt >= MAX_ACCOUNT_NUMBER_ATTEMPTS) throw error;
        this.logger.warn(`Hesap numarası çakıştı, yeniden deneniyor (${attempt})`);
      }
    }
  }

  async findByCustomer(customerId: string): Promise<AccountResponseDto[]> {
    await this.customersService.getOrThrow(customerId);
    const accounts = await this.prisma.account.findMany({
      where: { customerId },
      orderBy: { createdAt: 'asc' },
    });
    return accounts.map(AccountResponseDto.from);
  }

  async findOne(id: string): Promise<AccountResponseDto> {
    return AccountResponseDto.from(await this.getOrThrow(id));
  }

  async getBalance(id: string): Promise<BalanceResponseDto> {
    const account = await this.getOrThrow(id);
    return {
      accountId: account.id,
      accountNumber: account.accountNumber,
      balance: formatMoney(account.balance),
      currency: account.currency,
      status: account.status,
      asOf: new Date(),
    };
  }

  /**
   * Hesabı aktif/pasif yapar. Aynı duruma tekrar çekmek hata değildir (idempotent).
   * Pasif hesaplar para gönderemez ve alamaz (işlemler modülünde kontrol edilir).
   */
  async updateStatus(id: string, dto: UpdateAccountStatusDto): Promise<AccountResponseDto> {
    const account = await this.getOrThrow(id);
    if (account.status === dto.status) return AccountResponseDto.from(account);

    const updated = await this.prisma.account.update({
      where: { id },
      data: { status: dto.status, version: { increment: 1 } },
    });
    return AccountResponseDto.from(updated);
  }

  /** Hesap adını değiştirir (null: adı kaldırır). */
  async updateName(id: string, dto: UpdateAccountDto): Promise<AccountResponseDto> {
    await this.getOrThrow(id);
    const updated = await this.prisma.account.update({ where: { id }, data: { name: dto.name } });
    return AccountResponseDto.from(updated);
  }

  /**
   * IBAN ile hesap ve sahibinin adı (transfer öncesi alıcı doğrulaması).
   * @param full Çalışan: tüm bilgiler
   * @param viewerCustomerId Sorgulayan müşteri: hesap kendisininse tam ad ve hesap adı döner
   */
  async lookupByNumber(
    accountNumber: string,
    full: boolean,
    viewerCustomerId?: string | null,
  ): Promise<AccountLookupDto> {
    const account = await this.prisma.account.findUnique({
      where: { accountNumber },
      include: { customer: { select: { firstName: true, lastName: true } } },
    });
    if (!account) {
      throw new ResourceNotFoundException(ErrorCode.ACCOUNT_NOT_FOUND, 'Hesap bulunamadı');
    }

    const ownerName = `${account.customer.firstName} ${account.customer.lastName}`;
    const isOwn = !!viewerCustomerId && account.customerId === viewerCustomerId;
    if (!full) {
      return {
        accountNumber: account.accountNumber,
        currency: account.currency,
        ownerName: isOwn ? ownerName : maskName(ownerName),
        isOwn,
        ...(isOwn ? { accountName: account.name } : {}),
      };
    }
    return {
      accountNumber: account.accountNumber,
      currency: account.currency,
      ownerName,
      isOwn,
      accountName: account.name,
      accountId: account.id,
      customerId: account.customerId,
      status: account.status,
    };
  }

  async getOrThrow(id: string): Promise<Account> {
    const account = await this.prisma.account.findUnique({ where: { id } });
    if (!account) {
      throw new ResourceNotFoundException(ErrorCode.ACCOUNT_NOT_FOUND, 'Hesap bulunamadı');
    }
    return account;
  }
}
