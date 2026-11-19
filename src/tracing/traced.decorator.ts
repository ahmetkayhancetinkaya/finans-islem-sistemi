import { isTracingEnabled, withSpan } from './tracer';

/**
 * Sınıf dekoratörü: sınıfın tüm metodlarını span ile sarar (ör. "AccountsService.create").
 * Servislerin iç adımları (private metodlar dahil) istek akışı panelinde ayrı ayrı görünür.
 * Tracing kapalıyken orijinal metod doğrudan çağrılır.
 */
export function Traced(): ClassDecorator {
  return (target) => {
    const proto = target.prototype as Record<string, unknown>;
    for (const key of Object.getOwnPropertyNames(proto)) {
      if (key === 'constructor') continue;
      const descriptor = Object.getOwnPropertyDescriptor(proto, key);
      if (!descriptor || typeof descriptor.value !== 'function') continue;

      const original = descriptor.value as (...args: unknown[]) => unknown;
      const spanName = `${target.name}.${key}`;
      descriptor.value = function (this: unknown, ...args: unknown[]) {
        if (!isTracingEnabled()) return original.apply(this, args);
        return withSpan(
          spanName,
          'service',
          { 'code.function': key, 'code.namespace': target.name },
          () => original.apply(this, args),
        );
      };
      Object.defineProperty(proto, key, descriptor);
    }
  };
}
