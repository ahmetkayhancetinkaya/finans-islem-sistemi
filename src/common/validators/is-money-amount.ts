import { applyDecorators } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Transform } from 'class-transformer';
import { registerDecorator, ValidationOptions } from 'class-validator';

/** En fazla 15 tam hane ve 2 ondalık hane (veritabanındaki Decimal(19,4) ile uyumlu). */
export const MONEY_AMOUNT_REGEX = /^\d{1,15}(\.\d{1,2})?$/;

export function isMoneyAmount(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    MONEY_AMOUNT_REGEX.test(value) &&
    new Prisma.Decimal(value).greaterThan(0)
  );
}

/**
 * Para tutarı doğrulayıcısı.
 * Tercih edilen format string'dir ("150.75"); JSON number da kabul edilir ve string'e çevrilir.
 * Sıfır, negatif, 2'den fazla ondalık ve bilimsel gösterim ("1e5") reddedilir.
 */
export function IsMoneyAmount(validationOptions?: ValidationOptions): PropertyDecorator {
  return applyDecorators(
    Transform(({ value }) => (typeof value === 'number' ? value.toString() : value)),
    (target: object, propertyName: string | symbol) => {
      registerDecorator({
        name: 'isMoneyAmount',
        target: target.constructor,
        propertyName: propertyName as string,
        options: {
          message: `${String(propertyName)} 0'dan büyük, en fazla 15 tam ve 2 ondalık haneli bir tutar olmalı (ör. "150.75")`,
          ...validationOptions,
        },
        validator: { validate: isMoneyAmount },
      });
    },
  );
}
