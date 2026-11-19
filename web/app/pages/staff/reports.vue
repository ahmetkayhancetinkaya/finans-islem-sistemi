<script setup lang="ts">
import type { SummaryReport, TransactionStats } from '~/types';

definePageMeta({ layout: 'dashboard' });

const { t, te, locale } = useI18n();
const api = useApi('pages/staff/reports.vue');

useHead({ title: () => t('staff.reports.title') });

const today = new Date().toISOString().slice(0, 10);
const filters = reactive({
  period: 'daily' as 'daily' | 'weekly' | 'monthly',
  currency: 'TRY',
  startDate: new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10),
  endDate: today,
});

// Dönem değişince makul bir varsayılan aralık: günlük 30 gün, haftalık 12 hafta, aylık 12 ay
watch(
  () => filters.period,
  (p) => {
    const days = p === 'daily' ? 29 : p === 'weekly' ? 83 : 364;
    filters.startDate = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
    filters.endDate = today;
  },
);

const periods = computed(() => [
  { label: t('staff.reports.daily'), value: 'daily' },
  { label: t('staff.reports.weekly'), value: 'weekly' },
  { label: t('staff.reports.monthly'), value: 'monthly' },
]);

const rangeQuery = computed(() => ({ startDate: filters.startDate || undefined, endDate: filters.endDate || undefined }));

const { data, status } = useAsyncData(
  () => `reports-${JSON.stringify(rangeQuery.value)}`,
  async () => {
    const [summary, stats] = await Promise.all([
      api<SummaryReport>('/reports/summary', { query: rangeQuery.value }),
      api<TransactionStats>('/reports/transaction-stats', { query: rangeQuery.value }),
    ]);
    return { summary, stats };
  },
  { watch: [rangeQuery] },
);

const typeRows = computed(() => data.value?.stats.byType ?? []);
const maxFailures = computed(() => Math.max(1, ...(data.value?.stats.failureReasons.map((f) => f.count) ?? [1])));
</script>

<template>
  <UDashboardPanel id="staff-reports">
    <template #header>
      <PageNavbar :title="t('staff.reports.title')" />
      <UDashboardToolbar>
        <div class="flex flex-wrap items-end gap-3">
          <UTabs v-model="filters.period" :items="periods" :content="false" size="sm" />
          <USelect v-model="filters.currency" :items="['TRY', 'USD', 'EUR']" class="w-24" />
          <UInput v-model="filters.startDate" type="date" />
          <UInput v-model="filters.endDate" type="date" />
        </div>
      </UDashboardToolbar>
    </template>

    <template #body>
      <UCard>
        <template #header>
          <h3 class="font-medium text-highlighted">{{ t('staff.reports.periodic') }} ({{ filters.currency }})</h3>
        </template>
        <PeriodicChart
          :period="filters.period"
          :currency="filters.currency"
          :start-date="filters.startDate"
          :end-date="filters.endDate"
          height="340px"
        />
      </UCard>

      <div class="grid gap-4 xl:grid-cols-2">
        <!-- Para birimi bazında özet -->
        <UCard :ui="{ body: 'p-0 sm:p-0' }">
          <template #header>
            <h3 class="font-medium text-highlighted">{{ t('staff.reports.summary') }}</h3>
          </template>
          <USkeleton v-if="status === 'pending'" class="m-4 h-24" />
          <table v-else class="w-full text-sm">
            <thead class="text-left text-xs text-muted">
              <tr class="border-b border-default">
                <th class="px-4 py-2 font-medium">{{ t('fields.currency') }}</th>
                <th class="px-4 py-2 text-right font-medium">{{ t('staff.reports.inflow') }}</th>
                <th class="px-4 py-2 text-right font-medium">{{ t('staff.reports.outflow') }}</th>
                <th class="px-4 py-2 text-right font-medium">{{ t('staff.reports.net') }}</th>
                <th class="px-4 py-2 text-right font-medium">{{ t('staff.reports.transfers') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-default">
              <tr v-for="row in data?.summary.byCurrency" :key="row.currency" class="tabular">
                <td class="px-4 py-3"><UBadge :label="row.currency" variant="subtle" /></td>
                <td class="px-4 py-3 text-right text-success">{{ formatMoney(row.totalInflow, row.currency, locale) }}</td>
                <td class="px-4 py-3 text-right text-error">{{ formatMoney(row.totalOutflow, row.currency, locale) }}</td>
                <td class="px-4 py-3 text-right font-medium text-highlighted">{{ formatMoney(row.netFlow, row.currency, locale) }}</td>
                <td class="px-4 py-3 text-right text-muted">{{ formatMoney(row.transfer.total, row.currency, locale) }}</td>
              </tr>
            </tbody>
          </table>
        </UCard>

        <!-- Başarı istatistikleri -->
        <UCard>
          <template #header>
            <div class="flex items-center justify-between">
              <h3 class="font-medium text-highlighted">{{ t('staff.reports.stats') }}</h3>
              <span v-if="data?.stats.successRate" class="tabular text-sm text-muted">
                {{ t('staff.reports.successRate') }}:
                <strong class="text-highlighted">{{ formatPercent(data.stats.successRate, locale) }}</strong>
              </span>
            </div>
          </template>
          <div class="space-y-4">
            <div v-for="row in typeRows" :key="row.type" class="space-y-1.5">
              <div class="flex items-center justify-between text-sm">
                <TxTypeBadge :type="row.type" />
                <span class="tabular text-muted">
                  {{ row.success }} / {{ row.total }}
                  <span v-if="row.successRate" class="ms-1 text-highlighted">({{ formatPercent(row.successRate, locale) }})</span>
                </span>
              </div>
              <UProgress :model-value="row.successRate ? Number(row.successRate) : 0" :max="100" size="sm" />
            </div>

            <div class="border-t border-default pt-4">
              <h4 class="mb-3 text-sm font-medium text-highlighted">{{ t('staff.reports.failureReasons') }}</h4>
              <p v-if="!data?.stats.failureReasons.length" class="text-sm text-muted">{{ t('staff.reports.noFailures') }}</p>
              <ul v-else class="space-y-2">
                <li v-for="f in data.stats.failureReasons" :key="f.code" class="space-y-1">
                  <div class="flex justify-between text-sm">
                    <span>{{ te(`errors.${f.code}`) ? t(`errors.${f.code}`) : f.code }}</span>
                    <span class="tabular text-muted">{{ f.count }}</span>
                  </div>
                  <div class="h-1.5 rounded-full bg-elevated">
                    <div class="h-full rounded-full bg-error" :style="{ width: `${(f.count / maxFailures) * 100}%` }" />
                  </div>
                </li>
              </ul>
            </div>
          </div>
        </UCard>
      </div>
    </template>
  </UDashboardPanel>
</template>
