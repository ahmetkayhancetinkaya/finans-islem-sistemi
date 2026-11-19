<script setup lang="ts">
import type { Paginated, TransactionListItem } from '~/types';

definePageMeta({ layout: 'dashboard' });

const { t } = useI18n();
const api = useApi('pages/staff/transactions.vue');

useHead({ title: () => t('staff.transactions.title') });

const ALL = 'ALL';
const filters = reactive({ search: '', startDate: '', endDate: '', type: ALL, status: ALL, currency: ALL });
const page = ref(1);
const limit = 20;

// Arama yazma durunca uygulanır; diğer filtreler hemen
const search = ref('');
let timer: ReturnType<typeof setTimeout> | undefined;
watch(
  () => filters.search,
  (v) => {
    clearTimeout(timer);
    timer = setTimeout(() => (search.value = v), 300);
  },
);

const query = computed(() => ({
  page: page.value,
  limit,
  search: search.value || undefined,
  startDate: filters.startDate || undefined,
  endDate: filters.endDate || undefined,
  type: filters.type === ALL ? undefined : filters.type,
  status: filters.status === ALL ? undefined : filters.status,
  currency: filters.currency === ALL ? undefined : filters.currency,
}));
watch(
  () => [search.value, filters.startDate, filters.endDate, filters.type, filters.status, filters.currency],
  () => (page.value = 1),
);

const { data, status } = useAsyncData(
  () => `transactions-${JSON.stringify(query.value)}`,
  () => api<Paginated<TransactionListItem>>('/transactions', { query: query.value }),
  { watch: [query] },
);

const options = computed(() => ({
  type: [ALL, 'DEPOSIT', 'WITHDRAWAL', 'TRANSFER'].map((v) => ({ value: v, label: v === ALL ? t('common.all') : t(`tx.type.${v}`) })),
  status: [ALL, 'SUCCESS', 'FAILED', 'PENDING'].map((v) => ({ value: v, label: v === ALL ? t('common.all') : t(`tx.status.${v}`) })),
  currency: [ALL, 'TRY', 'USD', 'EUR'].map((v) => ({ value: v, label: v === ALL ? t('common.all') : v })),
}));

const selected = ref<TransactionListItem | null>(null);
const detailOpen = ref(false);
function openDetail(row: TransactionListItem) {
  selected.value = row;
  detailOpen.value = true;
}

const range = computed(() => {
  const m = data.value?.meta;
  if (!m || !m.total) return null;
  return { from: (m.page - 1) * m.limit + 1, to: Math.min(m.page * m.limit, m.total), total: m.total };
});
</script>

<template>
  <UDashboardPanel id="staff-transactions">
    <template #header>
      <PageNavbar :title="t('staff.transactions.title')" />
    </template>

    <template #body>
      <ReferenceLookup />

      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <UFormField :label="t('common.search')" class="xl:col-span-2">
          <UInput v-model="filters.search" icon="i-lucide-search" :placeholder="t('staff.transactions.searchPlaceholder')" class="w-full" />
        </UFormField>
        <UFormField :label="t('fields.startDate')"><UInput v-model="filters.startDate" type="date" class="w-full" /></UFormField>
        <UFormField :label="t('fields.endDate')"><UInput v-model="filters.endDate" type="date" class="w-full" /></UFormField>
        <UFormField :label="t('fields.type')"><USelect v-model="filters.type" :items="options.type" class="w-full" /></UFormField>
        <div class="grid grid-cols-2 gap-3">
          <UFormField :label="t('fields.status')"><USelect v-model="filters.status" :items="options.status" class="w-full" /></UFormField>
          <UFormField :label="t('fields.currency')"><USelect v-model="filters.currency" :items="options.currency" class="w-full" /></UFormField>
        </div>
      </div>

      <TransactionsTable :rows="data?.data ?? []" :loading="status === 'pending'" @select="openDetail" />

      <div v-if="range" class="flex flex-wrap items-center justify-between gap-3">
        <p class="text-sm text-muted">{{ t('common.pageSummary', range) }}</p>
        <UPagination v-model:page="page" :total="data!.meta.total ?? 0" :items-per-page="limit" />
      </div>

      <TransactionDetailSlideover
        v-model:open="detailOpen"
        :transaction-id="selected?.id ?? null"
        :source="selected?.source"
        :target="selected?.target"
      />
    </template>
  </UDashboardPanel>
</template>
