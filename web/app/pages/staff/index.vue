<script setup lang="ts">
import type { Paginated, SummaryReport, TransactionListItem, TransactionStats } from '~/types';

definePageMeta({ layout: 'dashboard' });

const { t, locale } = useI18n();
const api = useApi('pages/staff/index.vue');
const { user } = useAuth();

useHead({ title: () => t('staff.dashboard.title') });

const startDate = new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10);

const { data, status, refresh } = await useAsyncData('staff-dashboard', async () => {
  const [summary, stats, recent] = await Promise.all([
    api<SummaryReport>('/reports/summary', { query: { startDate, currency: 'TRY' } }),
    api<TransactionStats>('/reports/transaction-stats', { query: { startDate } }),
    api<Paginated<TransactionListItem>>('/transactions', { query: { limit: 8 } }),
  ]);
  return { summary, stats, recent };
});

const cards = computed(() => {
  const s = data.value?.summary.byCurrency.find((c) => c.currency === 'TRY');
  const stats = data.value?.stats;
  const money = (v?: string) => formatMoney(v ?? '0', 'TRY', locale.value);
  return [
    { label: t('staff.dashboard.inflow'), value: money(s?.totalInflow), icon: 'i-lucide-arrow-down-left', tone: 'text-success', sub: t('staff.dashboard.transactions', { count: s?.deposit.count ?? 0 }) },
    { label: t('staff.dashboard.outflow'), value: money(s?.totalOutflow), icon: 'i-lucide-arrow-up-right', tone: 'text-error', sub: t('staff.dashboard.transactions', { count: s?.withdrawal.count ?? 0 }) },
    { label: t('staff.dashboard.net'), value: money(s?.netFlow), icon: 'i-lucide-scale', tone: 'text-primary', sub: t('staff.dashboard.last30') },
    { label: t('staff.dashboard.successRate'), value: stats?.successRate ? formatPercent(stats.successRate, locale.value) : '—', icon: 'i-lucide-badge-check', tone: 'text-info', sub: t('staff.dashboard.transactions', { count: stats?.total ?? 0 }) },
  ];
});

const selected = ref<TransactionListItem | null>(null);
const detailOpen = ref(false);
function openDetail(row: TransactionListItem) {
  selected.value = row;
  detailOpen.value = true;
}
</script>

<template>
  <UDashboardPanel id="staff-home">
    <template #header>
      <PageNavbar :title="t('staff.dashboard.title')" />
    </template>

    <template #body>
      <div class="space-y-1">
        <p class="text-sm text-muted">{{ t('staff.dashboard.welcome') }}</p>
        <h2 class="text-xl font-semibold text-highlighted">{{ user?.email }}</h2>
      </div>

      <SystemStatus />

      <UAlert v-if="status === 'error'" color="error" variant="subtle" :title="t('errors.INTERNAL_ERROR')" :actions="[{ label: t('common.retry'), onClick: () => refresh() }]" />

      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <UCard v-for="card in cards" :key="card.label" :ui="{ body: 'space-y-3' }">
          <div class="flex items-center justify-between text-sm text-muted">
            <span>{{ card.label }}</span>
            <UIcon :name="card.icon" class="size-5" :class="card.tone" />
          </div>
          <USkeleton v-if="status === 'pending'" class="h-8 w-3/4" />
          <p v-else class="tabular text-2xl font-semibold text-highlighted">{{ card.value }}</p>
          <p class="text-xs text-dimmed">{{ card.sub }}</p>
        </UCard>
      </div>

      <UCard>
        <template #header>
          <h3 class="font-medium text-highlighted">{{ t('staff.dashboard.chartTitle') }}</h3>
        </template>
        <PeriodicChart period="daily" currency="TRY" :start-date="startDate" />
      </UCard>

      <UCard :ui="{ body: 'p-0 sm:p-0' }">
        <template #header>
          <div class="flex items-center justify-between">
            <h3 class="font-medium text-highlighted">{{ t('staff.dashboard.recent') }}</h3>
            <UButton to="/staff/transactions" size="sm" color="neutral" variant="ghost" trailing-icon="i-lucide-arrow-right" :label="t('common.viewAll')" />
          </div>
        </template>
        <TransactionsTable :rows="data?.recent.data ?? []" :loading="status === 'pending'" @select="openDetail" />
      </UCard>

      <TransactionDetailSlideover
        v-model:open="detailOpen"
        :transaction-id="selected?.id ?? null"
        :source="selected?.source"
        :target="selected?.target"
      />
    </template>
  </UDashboardPanel>
</template>
