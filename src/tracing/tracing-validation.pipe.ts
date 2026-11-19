import { ArgumentMetadata, ValidationPipe } from '@nestjs/common';
import { getMetadataStorage } from 'class-validator';
import { isTracingEnabled, withSpan } from './tracer';

/**
 * Global ValidationPipe'ın izlenebilir hali: hangi DTO'nun hangi alanlarının hangi kurallarla
 * doğrulandığını akış paneline yazar. Değerler değil, sadece kurallar kaydedilir.
 */
export class TracingValidationPipe extends ValidationPipe {
  override async transform(value: unknown, metadata: ArgumentMetadata): Promise<unknown> {
    const dto = metadata.metatype;
    if (!isTracingEnabled() || !dto || !hasValidation(dto)) return super.transform(value, metadata);

    return withSpan(
      `ValidationPipe ${dto.name}`,
      'validation',
      {
        'validation.dto': dto.name,
        'validation.source': metadata.type,
        'validation.rules': JSON.stringify(describeRules(dto)),
      },
      () => super.transform(value, metadata),
    );
  }
}

function hasValidation(dto: abstract new (...args: never[]) => unknown): boolean {
  return getMetadataStorage().getTargetValidationMetadatas(dto, '', true, false).length > 0;
}

/** { email: ['isEmail', 'maxLength(255)'], ... } */
export function describeRules(
  dto: abstract new (...args: never[]) => unknown,
): Record<string, string[]> {
  const rules: Record<string, string[]> = {};
  for (const m of getMetadataStorage().getTargetValidationMetadatas(dto, '', true, false)) {
    const meta = m as unknown as {
      propertyName: string;
      name?: string;
      type: string;
      constraints?: unknown[];
      constraintCls?: { name?: string };
    };
    const name = meta.name ?? meta.constraintCls?.name ?? meta.type;
    const args = (meta.constraints ?? [])
      .filter((c) => ['string', 'number'].includes(typeof c) || c instanceof RegExp)
      .map(String);
    (rules[meta.propertyName] ??= []).push(args.length ? `${name}(${args.join(', ')})` : name);
  }
  return rules;
}
