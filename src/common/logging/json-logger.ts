import { LoggerService, LogLevel } from '@nestjs/common';
import { trace } from '@opentelemetry/api';
import { currentRequestContext } from './request-context';

type Level = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'verbose';

/** Nest log seviyeleri en önemliden en ayrıntılıya */
const ORDER: LogLevel[] = ['fatal', 'error', 'warn', 'log', 'debug', 'verbose'];

/** Hassas olabilecek alanlar log'a hiç yazılmaz */
const SENSITIVE = /password|token|secret|cookie|authorization|invite/i;

/**
 * Yapılandırılmış (JSON) logger: her satır tek bir JSON nesnesidir; Loki, ELK, CloudWatch gibi
 * araçlar alanlara göre arama yapabilir. Her satıra o anki isteğin kimliği (requestId) ve
 * tracing açıksa trace kimliği eklenir; böylece bir isteğe ait tüm satırlar bulunabilir.
 *
 *   {"time":"…","level":"info","context":"HTTP","msg":"http_request","requestId":"…","status":200,…}
 */
export class JsonLogger implements LoggerService {
  private readonly enabled: Set<LogLevel>;

  constructor(
    minLevel: LogLevel = 'log',
    private readonly write: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
  ) {
    this.enabled = new Set(ORDER.slice(0, ORDER.indexOf(minLevel) + 1));
  }

  log(message: unknown, ...rest: unknown[]): void {
    this.print('log', 'info', message, rest);
  }
  error(message: unknown, ...rest: unknown[]): void {
    this.print('error', 'error', message, rest);
  }
  warn(message: unknown, ...rest: unknown[]): void {
    this.print('warn', 'warn', message, rest);
  }
  debug(message: unknown, ...rest: unknown[]): void {
    this.print('debug', 'debug', message, rest);
  }
  verbose(message: unknown, ...rest: unknown[]): void {
    this.print('verbose', 'verbose', message, rest);
  }
  fatal(message: unknown, ...rest: unknown[]): void {
    this.print('fatal', 'fatal', message, rest);
  }

  private print(nestLevel: LogLevel, level: Level, message: unknown, rest: unknown[]): void {
    if (!this.enabled.has(nestLevel)) return;

    // Nest çağrı biçimleri: log(msg, context) · error(msg, stack, context) · error(msg, context)
    const params = [...rest];
    const context =
      typeof params[params.length - 1] === 'string' ? (params.pop() as string) : undefined;
    const stack =
      level === 'error' || level === 'fatal'
        ? params.find((p) => typeof p === 'string')
        : undefined;

    const entry: Record<string, unknown> = { time: new Date().toISOString(), level };
    if (context) entry.context = context;

    if (message && typeof message === 'object' && !(message instanceof Error)) {
      Object.assign(entry, redact(message as Record<string, unknown>));
    } else if (message instanceof Error) {
      entry.msg = message.message;
      entry.stack = message.stack;
    } else {
      entry.msg = String(message);
    }
    if (stack) entry.stack = stack;

    const requestId = currentRequestContext()?.requestId;
    if (requestId) entry.requestId = requestId;
    const traceId = trace.getActiveSpan()?.spanContext().traceId;
    if (traceId) entry.traceId = traceId;

    this.write(JSON.stringify(entry));
  }
}

function redact(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(fields).map(([k, v]) => [k, SENSITIVE.test(k) ? '[gizli]' : v]),
  );
}
