import { SpanStatusCode } from '@opentelemetry/api';
import { ReadableSpan } from '@opentelemetry/sdk-trace-base';
import { CodeIndex, CodeSnippet } from './code-index';
import { SqlTableUsage, summarizeSql } from './sql-parser';
import { LAYER_ATTRIBUTE } from './tracer';

export type StepLayer =
  'http' | 'redis' | 'guard' | 'validation' | 'controller' | 'service' | 'orm' | 'db' | 'filter';

export interface TraceStep {
  id: string;
  parentId: string | null;
  depth: number;
  name: string;
  layer: StepLayer;
  /** Kök span'in başlangıcına göre (ms) */
  startMs: number;
  durationMs: number;
  status: 'ok' | 'error';
  error?: string;
  attributes: Record<string, string | number | boolean>;
  sql?: string;
  sqlOperation?: string;
  tables?: SqlTableUsage[];
  /** Bu adımda çalışan kaynak kod (metot, DTO veya Prisma çağrısının yapıldığı satırlar) */
  code?: CodeSnippet;
}

export interface TraceView {
  traceId: string;
  method: string;
  path: string;
  status: number | null;
  durationMs: number;
  steps: TraceStep[];
}

/** Hassas olabilecek öznitelikler panele hiç gönderilmez */
const SENSITIVE = /password|cookie|authorization|secret|token/i;

const toMs = (t: [number, number]) => t[0] * 1000 + t[1] / 1e6;

/** Panelde gösterilen Prisma span'leri; diğerleri (bağlantı, serileştirme vb.) gürültüdür */
const VISIBLE_PRISMA_SPANS = new Set(['prisma:client:operation', 'prisma:engine:db_query']);
const isVisible = (s: ReadableSpan) =>
  !s.name.startsWith('prisma:') || VISIBLE_PRISMA_SPANS.has(s.name);

/**
 * OpenTelemetry span'lerini panelin göstereceği sıralı adım listesine çevirir.
 * Prisma'nın span'leri anlaşılır isimlere dönüştürülür ("Prisma Customer.findMany", "SQL SELECT"),
 * SQL'den tablo/kolon kullanımı çıkarılır. Saf fonksiyon: kolayca test edilir.
 */
export function buildTraceView(
  allSpans: ReadableSpan[],
  codeIndex: CodeIndex = {},
): TraceView | null {
  const root = allSpans.find((s) => s.attributes[LAYER_ATTRIBUTE] === 'http');
  if (!root) return null;

  const rootStart = toMs(root.startTime);
  const byId = new Map(allSpans.map((s) => [s.spanContext().spanId, s]));
  const spans = allSpans.filter(isVisible);
  const kept = new Set(spans.map((s) => s.spanContext().spanId));

  /** Gösterilmeyen bir ara span varsa en yakın gösterilen ataya bağla */
  const parentOf = (s: ReadableSpan): string | null => {
    let parentId = s.parentSpanContext?.spanId;
    while (parentId && !kept.has(parentId)) {
      parentId = byId.get(parentId)?.parentSpanContext?.spanId;
    }
    return parentId ?? null;
  };

  const steps: TraceStep[] = spans.map((s) => {
    const attributes: Record<string, string | number | boolean> = {};
    for (const [k, v] of Object.entries(s.attributes)) {
      if (k === LAYER_ATTRIBUTE || SENSITIVE.test(k) || v === undefined) continue;
      attributes[k] = Array.isArray(v) ? v.join(', ') : (v as string | number | boolean);
    }

    const step: TraceStep = {
      id: s.spanContext().spanId,
      parentId: s === root ? null : parentOf(s),
      depth: 0,
      name: s.name,
      layer: (s.attributes[LAYER_ATTRIBUTE] as StepLayer) ?? 'service',
      startMs: round(toMs(s.startTime) - rootStart),
      durationMs: round(toMs(s.duration)),
      status: s.status.code === SpanStatusCode.ERROR ? 'error' : 'ok',
      attributes,
    };
    if (s.status.message) step.error = s.status.message;

    if (s.name === 'prisma:client:operation') {
      step.layer = 'orm';
      step.name = `Prisma ${s.attributes['model'] ?? ''}.${s.attributes['method'] ?? ''}`.replace(
        /^Prisma \./,
        'Prisma ',
      );
    } else if (s.name === 'prisma:engine:db_query') {
      const sql = String(s.attributes['db.query.text'] ?? s.attributes['db.statement'] ?? '');
      const summary = summarizeSql(sql);
      step.layer = 'db';
      step.name = `SQL ${summary.operation}`;
      step.sql = sql;
      step.sqlOperation = summary.operation;
      step.tables = summary.tables;
    }
    return step;
  });

  // Derinlik ve kronolojik ağaç sırası (ebeveyn, ardından çocukları başlangıç zamanına göre)
  const children = new Map<string | null, TraceStep[]>();
  for (const step of steps) {
    const list = children.get(step.parentId) ?? [];
    list.push(step);
    children.set(step.parentId, list);
  }
  const ordered: TraceStep[] = [];
  const visit = (parentId: string | null, depth: number) => {
    for (const step of (children.get(parentId) ?? []).sort((a, b) => a.startMs - b.startMs)) {
      step.depth = depth;
      ordered.push(step);
      visit(step.id, depth + 1);
    }
  };
  visit(null, 0);
  attachCode(ordered, codeIndex);

  return {
    traceId: root.spanContext().traceId,
    method: String(root.attributes['http.request.method'] ?? ''),
    path: String(root.attributes['url.path'] ?? ''),
    status: (root.attributes['http.response.status_code'] as number | undefined) ?? null,
    durationMs: round(toMs(root.duration)),
    steps: ordered,
  };
}

/** Redis komutu → oturum deposundaki metot */
const REDIS_METHODS: Record<string, string> = {
  GET: 'get',
  SET: 'set',
  DEL: 'destroy',
  EXPIRE: 'touch',
};

/** Adımın hangi koda karşılık geldiği (kod indeksindeki anahtar) */
function codeKey(step: TraceStep): string | undefined {
  switch (step.layer) {
    case 'http':
      return 'traceMiddleware';
    case 'redis':
      return `RedisSessionStore.${REDIS_METHODS[String(step.attributes['db.operation'])] ?? 'get'}`;
    case 'guard':
      return 'AuthGuard.check';
    case 'validation':
      return step.attributes['validation.dto'] as string | undefined;
    case 'filter':
      return 'AllExceptionsFilter.catch';
    case 'controller':
    case 'service':
      return step.name;
    default:
      return undefined;
  }
}

/**
 * Her adıma kaynak kodunu ekler. Prisma adımları için ayrı bir metot yoktur: çağrının yapıldığı
 * servis metodundaki satırlar (ör. `tx.account.update({...})`) gösterilir.
 */
export function attachCode(steps: TraceStep[], index: CodeIndex): void {
  const byId = new Map(steps.map((s) => [s.id, s]));
  for (const step of steps) {
    const key = codeKey(step);
    if (key && index[key]) step.code = index[key];
  }
  // Aynı metotta aynı Prisma çağrısı birden çok kez çalışabilir: kaçıncı çalışma olduğu sayılır
  const calls: { step: TraceStep; parent: TraceStep; key: string }[] = [];
  for (const step of steps) {
    if (step.layer !== 'orm') continue;
    let parent = step.parentId ? byId.get(step.parentId) : undefined;
    while (
      parent &&
      !(parent.code && (parent.layer === 'service' || parent.layer === 'controller'))
    ) {
      parent = parent.parentId ? byId.get(parent.parentId) : undefined;
    }
    if (parent?.code) calls.push({ step, parent, key: `${parent.id}|${step.name}` });
  }
  const totals = new Map<string, number>();
  for (const c of calls) totals.set(c.key, (totals.get(c.key) ?? 0) + 1);
  const seen = new Map<string, number>();
  for (const { step, parent, key } of calls) {
    const nth = seen.get(key) ?? 0;
    seen.set(key, nth + 1);
    const model = step.attributes['model'] ? String(step.attributes['model']) : '';
    const method = String(step.attributes['method'] ?? '');
    step.code =
      findCall(parent.code!, model, method, { index: nth, total: totals.get(key)! }) ?? undefined;
  }
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Metot kodunda Prisma çağrısını bulur ve çağrının tamamını (parantezler kapanana kadar) döner.
 *
 * Aynı çağrı kodda birden fazla yerde olabilir (ör. `if (source)` ve `if (target)` dallarında
 * `tx.account.update`). Çalışma sayısı çağrı yeri sayısına eşitse n. çalışma n. yere eşlenir;
 * değilse (hangi dalın çalıştığı bilinemez) tüm çağrı yerlerini, dal koşullarıyla birlikte kapsayan
 * bölüm gösterilir.
 */
export function findCall(
  code: CodeSnippet,
  model: string,
  method: string,
  occurrence: { index: number; total: number } = { index: 0, total: 1 },
): CodeSnippet | null {
  if (!method) return null;
  const lines = code.code.split('\n');
  const m = escapeRegExp(method);
  const camel = model ? escapeRegExp(model[0].toLowerCase() + model.slice(1)) : '';
  const patterns: RegExp[] = [];
  if (camel) patterns.push(new RegExp(`\\.${camel}\\s*\\.${m}\\b`));
  if (method === 'queryRaw' || method === 'executeRaw') patterns.push(new RegExp(`\\$${m}`));
  patterns.push(new RegExp(`\\.${m}\\(`));

  const callEnd = (start: number) => {
    let depth = 0;
    let end = start;
    for (let i = start; i < lines.length && i < start + 30; i++) {
      for (const ch of lines[i]) {
        if (ch === '(' || ch === '{' || ch === '[') depth++;
        else if (ch === ')' || ch === '}' || ch === ']') depth--;
      }
      end = i;
      if (depth <= 0) break;
    }
    return end;
  };

  for (const pattern of patterns) {
    const matches = lines.flatMap((l, i) => (pattern.test(l) ? [i] : []));
    if (matches.length === 0) continue;

    let start: number;
    let end: number;
    if (matches.length === 1 || matches.length === occurrence.total) {
      start = matches[Math.min(occurrence.index, matches.length - 1)];
      end = callEnd(start);
    } else {
      start = matches[0];
      end = callEnd(matches[matches.length - 1]);
      // İlk çağrının bağlı olduğu `if (...) {` satırı da görünsün
      for (let i = start - 1; i >= Math.max(0, start - 3); i--) {
        if (/^\s*(if|else)\b.*\{\s*$/.test(lines[i])) {
          start = i;
          break;
        }
      }
    }
    const slice = lines.slice(start, end + 1);
    const indent = Math.min(...slice.filter((l) => l.trim()).map((l) => /^ */.exec(l)![0].length));
    return {
      file: code.file,
      startLine: code.startLine + start,
      code: slice.map((l) => l.slice(indent)).join('\n'),
    };
  }
  return null;
}

function round(ms: number): number {
  return Math.round(ms * 100) / 100;
}
