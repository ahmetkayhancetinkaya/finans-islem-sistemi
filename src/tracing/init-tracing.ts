import { registerInstrumentations } from '@opentelemetry/instrumentation';
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node';
import { PrismaInstrumentation } from '@prisma/instrumentation';
import { traceStore } from './trace-store';
import { isTracingEnabled, setTracingEnabled } from './tracer';

/**
 * OpenTelemetry'yi başlatır: span'ler bellekteki TraceStore'a yazılır, Prisma'nın çalıştırdığı
 * her SQL sorgusu otomatik olarak span olur (PrismaInstrumentation). Bağlam (context) Node.js
 * AsyncLocalStorage ile taşındığı için sorgular, onları başlatan isteğin trace'ine bağlanır.
 */
export function initTracing(): void {
  if (isTracingEnabled()) return;
  const provider = new NodeTracerProvider({ spanProcessors: [traceStore] });
  provider.register();
  registerInstrumentations({ instrumentations: [new PrismaInstrumentation()] });
  setTracingEnabled(true);
}
