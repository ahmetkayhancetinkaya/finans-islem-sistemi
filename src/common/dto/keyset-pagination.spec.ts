import { ValidationException } from '../exceptions/business.exception';
import {
  buildKeysetPage,
  decodeCursor,
  encodeCursor,
  KeysetPaginationQueryDto,
  keysetCondition,
} from './keyset-pagination';

const ID = '0b6f9c1d-aaaa-4bbb-8ccc-dddd00001111';

describe('keyset sayfalama', () => {
  it('imleç kodlanır ve aynı değerlere çözülür (tarih ve tutar)', () => {
    const date = new Date('2026-11-18T10:00:00.123Z');
    expect(decodeCursor(encodeCursor(date, ID), 'date')).toEqual({ value: date, id: ID });
    expect(decodeCursor(encodeCursor('150.7500', ID), 'decimal')).toEqual({
      value: '150.7500',
      id: ID,
    });
  });

  it.each([
    ['bozuk base64', 'xyz'],
    ['dizi değil', Buffer.from('{"a":1}').toString('base64url')],
    ['id UUID değil', Buffer.from('["2026-01-01","1; DROP TABLE"]').toString('base64url')],
    ['tarih geçersiz', Buffer.from(`["dün","${ID}"]`).toString('base64url')],
  ])('geçersiz imleç reddedilir: %s', (_label, cursor) => {
    expect(() => decodeCursor(cursor, 'date')).toThrow(ValidationException);
  });

  it('azalan sırada "son satırdan küçük", artan sırada "büyük" koşulu üretir', () => {
    const cursor = { value: '100.0000', id: ID };
    expect(keysetCondition({ field: 'amount', order: 'desc' }, cursor)).toEqual({
      OR: [{ amount: { lt: '100.0000' } }, { amount: '100.0000', id: { lt: ID } }],
    });
    expect(keysetCondition({ field: 'amount', order: 'asc' }, cursor)).toEqual({
      OR: [{ amount: { gt: '100.0000' } }, { amount: '100.0000', id: { gt: ID } }],
    });
  });

  it('limit + 1 satır geldiyse sonraki sayfanın imlecini, gelmediyse boş imleç verir', () => {
    const query = Object.assign(new KeysetPaginationQueryDto(), { limit: 2 });
    const rows = [1, 2, 3].map((n) => ({ id: `${n}`.padStart(1, '0'), v: `${n}.0000` }));

    const first = buildKeysetPage(
      rows,
      query,
      3,
      (r) => r.v,
      (r) => r.id,
    );
    expect(first.data).toEqual(['1', '2']);
    expect(first.meta).toMatchObject({ page: 1, limit: 2, total: 3, totalPages: 2 });
    expect(first.meta.nextCursor).toBe(encodeCursor('2.0000', '2'));

    const last = buildKeysetPage(
      rows.slice(2),
      { ...query, cursor: 'c' },
      null,
      (r) => r.v,
      (r) => r.id,
    );
    expect(last.meta).toMatchObject({
      page: null,
      total: null,
      totalPages: null,
      nextCursor: null,
    });
  });
});
