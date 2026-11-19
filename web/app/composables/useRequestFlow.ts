/**
 * İstek akışı kaydedicisi (frontend tarafı).
 *
 * Kullanıcı bir düğmeye bastığında bir "etkileşim" açılır; ardından başlayan API istekleri bu
 * etkileşime bağlanır. Her istek için hangi dosyanın isteği başlattığı, gönderilen gövde, cevap
 * ve backend'in döndürdüğü trace kimliği (X-Trace-Id) tutulur. Backend akışı bu kimlikle ayrıca
 * sorgulanır ve panelde frontend + backend adımları tek zaman çizelgesinde gösterilir.
 */

import type { SourceSnippet } from '~/utils/frontendSource';

export type StepLayer =
  | 'http'
  | 'redis'
  | 'guard'
  | 'validation'
  | 'controller'
  | 'service'
  | 'orm'
  | 'db'
  | 'filter';

export interface BackendStep {
  id: string;
  parentId: string | null;
  depth: number;
  name: string;
  layer: StepLayer;
  startMs: number;
  durationMs: number;
  status: 'ok' | 'error';
  error?: string;
  attributes: Record<string, string | number | boolean>;
  sql?: string;
  sqlOperation?: string;
  tables?: { table: string; columns: string[] }[];
  /** Bu adımda çalışan backend kodu (dosya, satır, kaynak) */
  code?: SourceSnippet;
}

export interface BackendTrace {
  traceId: string;
  method: string;
  path: string;
  status: number | null;
  durationMs: number;
  steps: BackendStep[];
}

export interface FlowRequest {
  id: number;
  caller: string;
  method: string;
  url: string;
  query?: Record<string, unknown>;
  requestBody?: unknown;
  requestHeaders: Record<string, string>;
  startedAt: number;
  durationMs?: number;
  status?: number;
  responseSize?: number;
  responsePreview?: unknown;
  traceId?: string;
  trace?: BackendTrace | null;
  traceState: 'pending' | 'loading' | 'ready' | 'missing';
  networkError?: string;
  /** İsteği başlatan frontend satırları (dosya ham metin olarak sonradan yüklenir) */
  frontendCode?: SourceSnippet | null;
}

export interface FlowInteraction {
  id: number;
  kind: 'click' | 'navigation';
  label: string;
  page: string;
  at: number;
  requests: FlowRequest[];
}

const MAX_INTERACTIONS = 30;
/** Tıklamadan sonra bu süre içinde başlayan istekler o tıklamaya bağlanır */
const CLICK_WINDOW_MS = 2_500;
const SENSITIVE_KEYS = /password|inviteCode|secret|token/i;

let nextId = 1;

export function useRequestFlow() {
  const interactions = useState<FlowInteraction[]>('flow:interactions', () => []);
  const enabled = useState('flow:enabled', () => false);
  const open = useState('flow:open', () => true);

  function startInteraction(kind: FlowInteraction['kind'], label: string, page: string): FlowInteraction {
    const interaction: FlowInteraction = { id: nextId++, kind, label, page, at: Date.now(), requests: [] };
    interactions.value = [interaction, ...interactions.value].slice(0, MAX_INTERACTIONS);
    return interaction;
  }

  /** Yeni istek: son tıklamaya (yakın zamandaysa) veya sayfa yüklemesine bağlanır */
  function startRequest(input: Omit<FlowRequest, 'id' | 'startedAt' | 'traceState'>, page: string): FlowRequest {
    const now = Date.now();
    let target = interactions.value[0];
    const recentClick = target?.kind === 'click' && now - target.at < CLICK_WINDOW_MS;
    const sameNavigation = target?.kind === 'navigation' && target.page === page && now - target.at < CLICK_WINDOW_MS;
    if (!target || (!recentClick && !sameNavigation)) {
      startInteraction('navigation', page, page);
      // Ham nesne değil, useState içindeki reaktif kopya kullanılmalı (yoksa güncellemeler ekrana yansımaz)
      target = interactions.value[0]!;
    }

    const request: FlowRequest = {
      ...input,
      requestBody: redact(input.requestBody),
      id: nextId++,
      startedAt: now,
      traceState: 'pending',
    };
    target.requests.push(request);
    // Diziden geri okunan kopya reaktiftir: cevap geldiğinde yapılan güncellemeler paneli yeniler
    return target.requests[target.requests.length - 1]!;
  }

  function clear() {
    interactions.value = [];
  }

  return { interactions, enabled, open, startInteraction, startRequest, clear };
}

/** Şifre gibi alanlar panele hiç yazılmaz */
export function redact(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(redact);
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SENSITIVE_KEYS.test(k) ? '••••••' : redact(v)]),
  );
}
