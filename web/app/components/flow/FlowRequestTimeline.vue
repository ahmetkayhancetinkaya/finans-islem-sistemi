<script setup lang="ts">
import type { BackendStep, FlowRequest } from '~/composables/useRequestFlow';

/**
 * Tek bir isteğin uçtan uca zaman çizelgesi:
 * frontend kodu → ağ → backend adımları (HTTP, Redis, yetki, doğrulama, controller, servis,
 * Prisma, SQL) → yanıt → ekranın güncellenmesi.
 * Her adım açılır/kapanır; açılınca "ne oluyor?" açıklaması ve o adımda çalışan kod görünür.
 */
const props = defineProps<{ request: FlowRequest }>();
const { t, locale } = useI18n();

const proxy = computed(() => (import.meta.dev ? t('flow.proxyDev') : t('flow.proxyProd')));
const backendTotal = computed(() => props.request.trace?.durationMs ?? 0);

/** Kök HTTP adımı ayrıca gösterildiği için backend adımları onun altından başlar */
const backendSteps = computed(() => (props.request.trace?.steps ?? []).filter((s) => s.layer !== 'http'));
const rootStep = computed(() => props.request.trace?.steps.find((s) => s.layer === 'http'));

function bar(step: BackendStep) {
  const total = backendTotal.value || 1;
  const left = Math.min(98, (step.startMs / total) * 100);
  return { left, width: Math.max(1.5, Math.min(100 - left, (step.durationMs / total) * 100)) };
}

function subtitle(step: BackendStep): string | undefined {
  const a = step.attributes;
  if (step.layer === 'db') return step.tables?.map((tb) => `${tb.table}(${tb.columns.length})`).join(', ') || step.sqlOperation;
  if (step.layer === 'guard') return `${a['auth.required_roles'] ?? ''}${a['auth.user_role'] ? ` · ${a['auth.user_role']}` : ''}`;
  if (step.layer === 'validation') return `${a['validation.source']} · ${a['validation.dto']}`;
  if (step.layer === 'controller') {
    const items = a['response.items'] !== undefined ? ` · ${t('flow.items', { count: Number(a['response.items']) })}` : '';
    return `${a['http.route'] ?? ''}${items}`;
  }
  if (step.error) return step.error;
  return undefined;
}

/** Adımın Türkçe/İngilizce açıklaması: katmana, SQL türüne veya bilinen metoda göre */
function explain(step: BackendStep): string {
  const a = step.attributes;
  const tables = step.tables?.map((tb) => tb.table).join(', ') ?? '';
  switch (step.layer) {
    case 'redis':
      return t(`flow.explain.redis${String(a['db.operation'] ?? 'GET')}`);
    case 'guard':
      return t('flow.explain.guard');
    case 'validation':
      return t('flow.explain.validation', { source: a['validation.source'], dto: a['validation.dto'] });
    case 'controller':
      return explainMethod(step.name, locale.value) ?? t('flow.explain.controller');
    case 'service':
      return explainMethod(step.name, locale.value) ?? t('flow.explain.service');
    case 'orm':
      return t('flow.explain.orm', { call: step.name.replace(/^Prisma /, '') });
    case 'filter':
      return t('flow.explain.filter');
    case 'db': {
      const sql = (step.sql ?? '').toUpperCase();
      if (/FOR (NO KEY )?UPDATE/.test(sql)) return t('flow.explain.dbLOCK');
      if (tables === 'ledger_entries' && step.sqlOperation === 'INSERT') return t('flow.explain.dbLEDGER');
      if (/UPDATE\s+"?ACCOUNTS"?/.test(sql) && /BALANCE/.test(sql)) return t('flow.explain.dbBALANCE');
      if (/SELECT\s+COUNT\(/.test(sql)) return t('flow.explain.dbCOUNT');
      const op = step.sqlOperation ?? '';
      if (['SELECT', 'INSERT', 'UPDATE', 'BEGIN', 'COMMIT', 'ROLLBACK'].includes(op)) {
        return t(`flow.explain.db${op}`, { tables: tables || '—' });
      }
      return t('flow.explain.dbOTHER');
    }
    default:
      return step.error ?? '';
  }
}

function rules(step: BackendStep): Record<string, string[]> | null {
  try {
    return JSON.parse(String(step.attributes['validation.rules'] ?? 'null'));
  } catch {
    return null;
  }
}

const shownAttributes = (step: BackendStep) =>
  Object.entries(step.attributes).filter(([k]) => k !== 'validation.rules' && k !== 'db.query.text');

const statusColor = computed(() => {
  const s = props.request.status ?? 0;
  return s >= 500 ? 'error' : s >= 400 ? 'warning' : 'success';
});
const hasQuery = computed(() => props.request.query && Object.values(props.request.query).some((v) => v !== undefined));
</script>

<template>
  <div class="space-y-0.5">
    <!-- 1) Frontend kodu -->
    <FlowStepRow
      layer="frontend"
      :title="t('flow.frontendCode')"
      :subtitle="t('flow.frontendCodeDetail', { caller: request.caller })"
      :description="t('flow.explain.frontend', { caller: request.caller })"
      expandable
    >
      <template v-if="request.frontendCode">
        <p class="font-medium text-muted">{{ t('flow.explain.code') }}</p>
        <FlowSource :snippet="request.frontendCode" />
      </template>
      <p class="font-mono text-highlighted">{{ request.method }} {{ request.url }}</p>
      <template v-if="hasQuery">
        <p class="font-medium text-muted">{{ t('flow.queryParams') }}</p>
        <FlowCode :value="request.query" />
      </template>
      <template v-if="request.requestBody !== undefined">
        <p class="font-medium text-muted">{{ t('flow.requestBody') }}</p>
        <FlowCode :value="request.requestBody" />
      </template>
    </FlowStepRow>

    <!-- 2) Ağ -->
    <FlowStepRow
      layer="network"
      :title="t('flow.network', { proxy })"
      :subtitle="`${request.method} ${request.url}`"
      :description="t('flow.explain.network', { proxy })"
      expandable
    >
      <p class="font-medium text-muted">{{ t('flow.headers') }}</p>
      <FlowCode :value="request.requestHeaders" />
    </FlowStepRow>

    <!-- 3) Backend -->
    <p v-if="request.traceState === 'loading' || request.traceState === 'pending'" class="px-7 py-1 text-[11px] text-muted">
      {{ t('flow.loadingTrace') }}
    </p>
    <p v-else-if="request.traceState === 'missing' && !request.networkError" class="px-7 py-1 text-[11px] text-muted">
      {{ t('flow.noTrace') }}
    </p>

    <template v-if="request.trace">
      <FlowStepRow
        v-if="rootStep"
        layer="http"
        :title="rootStep.name"
        :subtitle="`${t('flow.backendTotal')} · trace ${request.trace.traceId.slice(0, 8)}…`"
        :duration-ms="rootStep.durationMs"
        :bar="{ left: 0, width: 100 }"
        :status="rootStep.status"
        :description="t('flow.explain.http')"
        expandable
      >
        <template v-if="rootStep.code">
          <p class="font-medium text-muted">{{ t('flow.explain.code') }}</p>
          <FlowSource :snippet="rootStep.code" />
        </template>
      </FlowStepRow>
      <FlowStepRow
        v-for="step in backendSteps"
        :key="step.id"
        :layer="step.layer"
        :title="step.name"
        :subtitle="subtitle(step)"
        :depth="Math.max(0, step.depth - 1)"
        :duration-ms="step.durationMs"
        :bar="bar(step)"
        :status="step.status"
        :description="explain(step)"
        expandable
      >
        <template v-if="step.sql">
          <p class="font-medium text-muted">{{ t('flow.sql') }}</p>
          <FlowCode :value="step.sql" language="sql" />
        </template>
        <template v-if="step.tables?.length">
          <p class="font-medium text-muted">{{ t('flow.tablesColumns') }}</p>
          <div v-for="tbl in step.tables" :key="tbl.table" class="flex flex-wrap items-center gap-1">
            <UBadge :label="tbl.table" color="primary" variant="subtle" size="sm" icon="i-lucide-table" />
            <UBadge v-for="col in tbl.columns" :key="col" :label="col" color="neutral" variant="outline" size="sm" />
          </div>
        </template>
        <template v-if="rules(step)">
          <p class="font-medium text-muted">{{ t('flow.rules') }}</p>
          <ul class="space-y-0.5">
            <li v-for="(list, field) in rules(step)!" :key="field" class="font-mono">
              <span class="text-highlighted">{{ field }}</span>: <span class="text-muted">{{ list.join(', ') }}</span>
            </li>
          </ul>
        </template>
        <template v-if="step.code">
          <p class="font-medium text-muted">{{ t('flow.explain.code') }}</p>
          <FlowSource :snippet="step.code" />
        </template>
        <template v-if="shownAttributes(step).length">
          <p class="font-medium text-muted">{{ t('flow.attributes') }}</p>
          <dl class="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 font-mono">
            <template v-for="[k, v] in shownAttributes(step)" :key="k">
              <dt class="text-dimmed">{{ k }}</dt>
              <dd class="break-all text-default">{{ v }}</dd>
            </template>
          </dl>
        </template>
        <p v-if="step.error" class="font-mono text-error">{{ step.error }}</p>
      </FlowStepRow>
    </template>

    <!-- 4) Yanıt -->
    <FlowStepRow
      v-if="request.status !== undefined || request.networkError"
      layer="response"
      :title="request.networkError ? t('flow.networkError', { error: request.networkError }) : t('flow.response')"
      :subtitle="request.status ? `${t('flow.totalTime')} · ${t('flow.size')} ${request.responseSize ?? 0} B` : undefined"
      :duration-ms="request.durationMs"
      :status="request.networkError || (request.status ?? 0) >= 400 ? 'error' : 'ok'"
      :description="t('flow.explain.response', { proxy })"
      expandable
    >
      <div class="flex items-center gap-2">
        <UBadge :label="String(request.status ?? '—')" :color="statusColor" variant="subtle" size="sm" />
        <span class="text-muted">{{ request.durationMs }} ms</span>
      </div>
      <p class="font-medium text-muted">{{ t('flow.responseBody') }}</p>
      <FlowCode :value="request.responsePreview" />
    </FlowStepRow>

    <!-- 5) Ekran -->
    <FlowStepRow
      v-if="request.status && request.status < 400"
      layer="frontend"
      :title="t('flow.rendered', { caller: request.caller })"
      :description="t('flow.explain.rendered', { caller: request.caller })"
      expandable
    >
      <template v-if="request.frontendCode">
        <p class="font-medium text-muted">{{ t('flow.explain.code') }}</p>
        <FlowSource :snippet="request.frontendCode" />
      </template>
    </FlowStepRow>
  </div>
</template>
