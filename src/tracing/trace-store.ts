import { Context } from '@opentelemetry/api';
import { ReadableSpan, Span, SpanProcessor } from '@opentelemetry/sdk-trace-base';

const MAX_TRACES = 300;
const TTL_MS = 10 * 60 * 1000;

interface StoredTrace {
  spans: ReadableSpan[];
  /** Trace'i görebilecek oturum (sadece isteği yapan kullanıcı görür) */
  ownerSessionId?: string;
  createdAt: number;
}

/**
 * Bellekte tutulan son trace'ler (OpenTelemetry SpanProcessor). Sadece son 300 trace,
 * en fazla 10 dakika saklanır; dışarıya hiçbir yere gönderilmez.
 */
export class TraceStore implements SpanProcessor {
  private readonly traces = new Map<string, StoredTrace>();

  onStart(_span: Span, _context: Context): void {}

  /**
   * Tüm span'ler saklanır (Prisma'nın iç span'leri dahil): SQL span'inin ebeveyni bir ara span'dir
   * ve ata zinciri kopmasın diye gereklidir. Gürültü olanlar görünüm üretilirken gizlenir.
   */
  onEnd(span: ReadableSpan): void {
    const traceId = span.spanContext().traceId;
    const entry = this.traces.get(traceId) ?? this.create(traceId);
    entry.spans.push(span);
  }

  setOwner(traceId: string, sessionId: string): void {
    const entry = this.traces.get(traceId) ?? this.create(traceId);
    entry.ownerSessionId = sessionId;
  }

  /** Trace sadece sahibi olan oturuma verilir; başkası için yokmuş gibi davranılır. */
  get(traceId: string, sessionId: string | undefined): ReadableSpan[] | null {
    this.evictExpired();
    const entry = this.traces.get(traceId);
    if (!entry || !sessionId || entry.ownerSessionId !== sessionId) return null;
    return entry.spans;
  }

  forceFlush(): Promise<void> {
    return Promise.resolve();
  }

  shutdown(): Promise<void> {
    this.traces.clear();
    return Promise.resolve();
  }

  get size(): number {
    return this.traces.size;
  }

  private create(traceId: string): StoredTrace {
    const entry: StoredTrace = { spans: [], createdAt: Date.now() };
    this.traces.set(traceId, entry);
    // Map ekleme sırasını korur: en eski trace ilk sıradadır
    while (this.traces.size > MAX_TRACES) {
      this.traces.delete(this.traces.keys().next().value as string);
    }
    return entry;
  }

  private evictExpired(): void {
    const limit = Date.now() - TTL_MS;
    for (const [id, entry] of this.traces) {
      if (entry.createdAt >= limit) break;
      this.traces.delete(id);
    }
  }
}

export const traceStore = new TraceStore();
