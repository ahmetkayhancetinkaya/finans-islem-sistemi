import { ReadableSpan } from '@opentelemetry/sdk-trace-base';
import { TraceStore } from './trace-store';

const span = (traceId: string, name = 'HTTP GET /x') =>
  ({
    name,
    spanContext: () => ({ traceId, spanId: '1', traceFlags: 1 }),
  }) as unknown as ReadableSpan;

describe('TraceStore', () => {
  it("trace'i sadece sahibi olan oturuma verir", () => {
    const store = new TraceStore();
    store.onEnd(span('t1'));
    store.setOwner('t1', 'session-a');

    expect(store.get('t1', 'session-a')).toHaveLength(1);
    expect(store.get('t1', 'session-b')).toBeNull();
    expect(store.get('t1', undefined)).toBeNull();
  });

  it('sahibi atanmamış (oturumsuz) trace hiç kimseye verilmez', () => {
    const store = new TraceStore();
    store.onEnd(span('t2'));
    expect(store.get('t2', 'session-a')).toBeNull();
  });

  it("aynı trace'in tüm span'lerini birlikte saklar (ata zinciri kopmasın)", () => {
    const store = new TraceStore();
    store.onEnd(span('t3', 'prisma:engine:query'));
    store.onEnd(span('t3', 'prisma:engine:db_query'));
    store.setOwner('t3', 's');
    expect(store.get('t3', 's')).toHaveLength(2);
  });

  it('en fazla 300 trace tutar, en eskiyi siler', () => {
    const store = new TraceStore();
    for (let i = 0; i < 305; i++) store.onEnd(span(`t${i}`));
    expect(store.size).toBe(300);
    store.setOwner('t0', 's');
    expect(store.get('t0', 's')).toEqual([]);
  });

  it("10 dakikadan eski trace'leri siler", () => {
    jest.useFakeTimers();
    try {
      const store = new TraceStore();
      store.onEnd(span('old'));
      store.setOwner('old', 's');
      jest.advanceTimersByTime(11 * 60 * 1000);
      expect(store.get('old', 's')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });
});
