import { Prisma, TransactionStatus, TransactionType } from '@prisma/client';
import { TransactionListQueryDto } from './transaction-list.dto';
import { buildTransactionListWhere } from './transaction-list-filters';

const q = (overrides: Partial<TransactionListQueryDto> = {}) =>
  Object.assign(new TransactionListQueryDto(), overrides);

const parts = (where: Prisma.TransactionWhereInput) => where.AND as Prisma.TransactionWhereInput[];

describe('buildTransactionListWhere', () => {
  it('filtre yoksa tüm işlemler', () => {
    expect(parts(buildTransactionListWhere(q()))).toEqual([]);
  });

  it('"TRX" ile başlayan arama işlem numarasında yapılır', () => {
    expect(parts(buildTransactionListWhere(q({ search: 'TRX-20261118' })))).toEqual([
      { referenceNo: { contains: 'TRX-20261118', mode: 'insensitive' } },
    ]);
  });

  it('IBAN araması kaynak veya hedef hesapta yapılır', () => {
    expect(parts(buildTransactionListWhere(q({ search: 'TR339999' })))).toEqual([
      {
        OR: [
          { sourceAccount: { accountNumber: { contains: 'TR339999' } } },
          { targetAccount: { accountNumber: { contains: 'TR339999' } } },
        ],
      },
    ]);
  });

  it('tarih, tutar, tür, durum ve para birimini AND ile birleştirir', () => {
    const where = buildTransactionListWhere(
      q({
        startDate: '2026-11-01',
        minAmount: '10',
        type: [TransactionType.TRANSFER],
        status: [TransactionStatus.FAILED],
        currency: 'USD',
      }),
    );
    expect(parts(where)).toHaveLength(5);
    expect(parts(where)).toContainEqual({ currency: 'USD' });
  });
});
