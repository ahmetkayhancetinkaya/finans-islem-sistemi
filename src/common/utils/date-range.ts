import { Prisma } from '@prisma/client';
import { ValidationException } from '../exceptions/business.exception';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
export const DAY_MS = 24 * 60 * 60 * 1000;

/** [from, to) aralığı: from dahil, to hariç. Her iki uç da opsiyonel. */
export interface DateRange {
  from?: Date;
  to?: Date;
}

/**
 * Kullanıcının verdiği başlangıç/bitiş değerlerini yarı açık [from, to) aralığına çevirir.
 *
 *  - Sadece tarih verilen bitiş ("2026-11-30") o günün tamamını kapsar: to = 1 Aralık 00:00.
 *  - Tarih-saat verilen bitiş o an dahil olacak şekilde kapsanır: to = an + 1 ms.
 *  - Saat dilimi verilmemişse UTC kabul edilir (sunucunun saat diliminden bağımsız sonuç).
 *
 * Tek bir [from, to) gösterimi kullanmak, geçmiş ve raporların aynı sınır davranışını
 * paylaşmasını sağlar: bir işlem iki ardışık aralıkta birden sayılmaz.
 */
export function parseDateRange(start?: string, end?: string): DateRange {
  const from = start ? parseUtc(start) : undefined;

  let to: Date | undefined;
  if (end) {
    const parsed = parseUtc(end);
    to = new Date(parsed.getTime() + (DATE_ONLY.test(end) ? DAY_MS : 1));
  }

  if (from && to && from >= to) {
    throw new ValidationException("startDate, endDate'ten önce olmalı");
  }
  return { from, to };
}

export function toPrismaDateFilter(range: DateRange): Prisma.DateTimeFilter | undefined {
  if (!range.from && !range.to) return undefined;
  return {
    ...(range.from && { gte: range.from }),
    ...(range.to && { lt: range.to }),
  };
}

function parseUtc(value: string): Date {
  if (DATE_ONLY.test(value)) return new Date(`${value}T00:00:00Z`);
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(value);
  return new Date(hasZone ? value : `${value}Z`);
}
