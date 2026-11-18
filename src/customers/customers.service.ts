import { HttpStatus, Injectable } from '@nestjs/common';
import { Traced } from '../tracing/traced.decorator';
import { Customer, Prisma } from '@prisma/client';
import { buildPage, Paginated, toSkipTake } from '../common/dto/pagination.dto';
import {
  BusinessException,
  ResourceNotFoundException,
} from '../common/exceptions/business.exception';
import { ErrorCode } from '../common/exceptions/error-codes';
import { isPrismaError, PrismaErrorCode } from '../common/utils/prisma-errors';
import { PrismaService } from '../prisma/prisma.service';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { CustomerResponseDto } from './dto/customer-response.dto';
import { ListCustomersQueryDto } from './dto/list-customers-query.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';

/** Müşterinin giriş bilgisi olup olmadığını (hasLogin) hesaplamak için */
const WITH_LOGIN = { user: { select: { id: true } } } as const;

@Traced()
@Injectable()
export class CustomersService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateCustomerDto): Promise<CustomerResponseDto> {
    try {
      const customer = await this.prisma.customer.create({ data: dto });
      return CustomerResponseDto.from(customer);
    } catch (error) {
      throw this.mapWriteError(error, dto.email);
    }
  }

  async findAll(query: ListCustomersQueryDto): Promise<Paginated<CustomerResponseDto>> {
    const where: Prisma.CustomerWhereInput = query.search
      ? {
          OR: [
            { firstName: { contains: query.search, mode: 'insensitive' } },
            { lastName: { contains: query.search, mode: 'insensitive' } },
            { email: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {};

    // Liste ve toplam sayı tek bir veritabanı turunda, tutarlı şekilde alınır.
    const [customers, total] = await this.prisma.$transaction([
      this.prisma.customer.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        include: WITH_LOGIN,
        ...toSkipTake(query),
      }),
      this.prisma.customer.count({ where }),
    ]);

    return buildPage(customers.map(CustomerResponseDto.from), total, query);
  }

  async findOne(id: string): Promise<CustomerResponseDto> {
    await this.getOrThrow(id);
    const customer = await this.prisma.customer.findUniqueOrThrow({
      where: { id },
      include: WITH_LOGIN,
    });
    return CustomerResponseDto.from(customer);
  }

  async update(id: string, dto: UpdateCustomerDto): Promise<CustomerResponseDto> {
    await this.getOrThrow(id);
    try {
      // Müşterinin giriş e-postası da aynı transaction'da güncellenir: ikisi ayrışamaz.
      const customer = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.customer.update({ where: { id }, data: dto, include: WITH_LOGIN });
        if (dto.email) {
          await tx.user.updateMany({ where: { customerId: id }, data: { email: dto.email } });
        }
        return updated;
      });
      return CustomerResponseDto.from(customer);
    } catch (error) {
      throw this.mapWriteError(error, dto.email);
    }
  }

  /** Diğer modüllerin (ör. hesaplar) müşteri varlığını doğrulaması için. */
  async getOrThrow(id: string): Promise<Customer> {
    const customer = await this.prisma.customer.findUnique({ where: { id } });
    if (!customer) {
      throw new ResourceNotFoundException(ErrorCode.CUSTOMER_NOT_FOUND, 'Müşteri bulunamadı');
    }
    return customer;
  }

  private mapWriteError(error: unknown, email?: string): unknown {
    if (isPrismaError(error, PrismaErrorCode.UniqueViolation)) {
      return new BusinessException(
        ErrorCode.CUSTOMER_EMAIL_EXISTS,
        'Bu e-posta adresiyle kayıtlı bir müşteri zaten var',
        HttpStatus.CONFLICT,
        email ? { email } : undefined,
      );
    }
    return error;
  }
}
