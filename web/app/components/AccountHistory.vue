<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui';
import { TxStatusBadge, TxTypeBadge } from '#components';
import type { AccountTransaction, Paginated } from '~/types';

/**
 * Hesap hareketleri (ekstre): filtreler, sayfalama ve işlem detayı.
 * Hem çalışan panelinde hem müşteri uygulamasında kullanılır (GET /accounts/:id/transactions).
 */
const props = defineProps<{ accountId: string }>();

const { t, te, locale } = useI18n();
const api = useApi('components/AccountHistory.vue');
const { user } = useAuth();

/**
 * Karşı taraf: kendi hesapları arası transferde "Mehmet Kaya (Siz) · Birikim".
 * Çalışan bir müşterinin ekstresine bakarken aynı durum "(aynı müşteri)" olarak görünür.
 */
function counterparty(r: AccountTransaction): string {
  const you = user.value?.role === 'CUSTOMER' ? t('common.you') : t('common.sameCustomer');
  return partyLabel(r.counterpartyName ?? '', r.counterpartyIsOwn, you, r.counterpartyAccountName);
}

const ALL = 'ALL';
const filters = reactive({
  startDate: '',
  endDate: '',
  type: ALL,
  status: ALL,
  direction: ALL,
  minAmount: '',
  maxAmount: '',
});
const page = ref(1);
const limit = 10;

// Filtre değişince ilk sayfaya dön
watch(filters, () => (page.value = 1));

const query = computed(() => ({
  page: page.value,
  limit,
  startDate: filters.startDate || undefined,
  endDate: filters.endDate || undefined,
  type: filters.type === ALL ? undefined : filters.type,
  status: filters.status === ALL ? undefined : filters.status,
  direction: filters.direction === ALL ? undefined : filters.direction,
  minAmount: filters.minAmount || undefined,
  maxAmount: filters.maxAmount || undefined,
}));

const { data, status, error } = useAsyncData(
  () => `history-${props.accountId}-${JSON.stringify(query.value)}`,
  () => api<Paginated<AccountTransaction>>(`/accounts/${props.accountId}/transactions`, { query: query.value }),
  { watch: [query] },
);

function clearFilters() {
  Object.assign(filters, { startDate: '', endDate: '', type: ALL, status: ALL, direction: ALL, minAmount: '', maxAmount: '' });
}
const hasFilters = computed(() =>
  Object.entries(filters).some(([, v]) => v !== '' && v !== ALL),
);

const options = computed(() => ({
  type: [ALL, 'DEPOSIT', 'WITHDRAWAL', 'TRANSFER'].map((v) => ({ value: v, label: v === ALL ? t('common.all') : t(`tx.type.${v}`) })),
  status: [ALL, 'SUCCESS', 'FAILED', 'PENDING'].map((v) => ({ value: v, label: v === ALL ? t('common.all') : t(`tx.status.${v}`) })),
  direction: [ALL, 'IN', 'OUT'].map((v) => ({ value: v, label: v === ALL ? t('common.all') : t(`tx.direction.${v}`) })),
}));

const columns = computed<TableColumn<AccountTransaction>[]>(() => [
  {
    accessorKey: 'createdAt',
    header: t('fields.date'),
    cell: ({ row }) => h('span', { class: 'whitespace-nowrap text-muted' }, formatDate(row.original.createdAt, locale.value)),
  },
  {
    id: 'detail',
    header: t('fields.description'),
    cell: ({ row }) => {
      const r = row.original;
      return h('div', { class: 'min-w-0' }, [
        h(TxTypeBadge, { type: r.type, direction: r.direction }),
        r.counterpartyName
          ? h('p', { class: 'truncate text-xs text-muted' }, `${counterparty(r)} · ${formatIban(r.counterpartyAccountNumber ?? '')}`)
          : null,
        r.description ? h('p', { class: 'truncate text-xs text-dimmed' }, r.description) : null,
      ]);
    },
  },
  { accessorKey: 'status', header: t('fields.status'), cell: ({ row }) => h(TxStatusBadge, { status: row.original.status }) },
  {
    accessorKey: 'amount',
    header: () => h('div', { class: 'text-right' }, t('fields.amount')),
    cell: ({ row }) => {
      const r = row.original;
      const failed = r.status !== 'SUCCESS';
      const sign = r.direction === 'IN' ? '+' : '−';
      const tone = failed ? 'text-dimmed line-through' : r.direction === 'IN' ? 'text-success' : 'text-highlighted';
      return h('div', { class: `tabular whitespace-nowrap text-right font-medium ${tone}` }, `${sign}${formatMoney(r.amount, r.currency, locale.value)}`);
    },
  },
  {
    accessorKey: 'balanceAfter',
    header: () => h('div', { class: 'text-right' }, t('fields.balance')),
    cell: ({ row }) =>
      h(
        'div',
        { class: 'tabular whitespace-nowrap text-right text-muted' },
        row.original.balanceAfter ? formatMoney(row.original.balanceAfter, row.original.currency, locale.value) : '—',
      ),
  },
]);

const selected = ref<AccountTransaction | null>(null);
const detailOpen = ref(false);
function onSelect(row: AccountTransaction) {
  selected.value = row;
  detailOpen.value = true;
}
const parties = computed(() => {
  const r = selected.value;
  if (!r?.counterpartyName || !r.counterpartyAccountNumber) return { source: null, target: null };
  const other = { ownerName: counterparty(r), accountNumber: r.counterpartyAccountNumber };
  return r.direction === 'IN' ? { source: other, target: null } : { source: null, target: other };
});

const range = computed(() => {
  const m = data.value?.meta;
  if (!m || !m.total) return null;
  return { from: (m.page - 1) * m.limit + 1, to: Math.min(m.page * m.limit, m.total), total: m.total };
});
</script>

<template>
  <div class="space-y-4">
    <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
      <UFormField :label="t('fields.startDate')"><UInput v-model="filters.startDate" type="date" class="w-full" /></UFormField>
      <UFormField :label="t('fields.endDate')"><UInput v-model="filters.endDate" type="date" class="w-full" /></UFormField>
      <UFormField :label="t('fields.type')"><USelect v-model="filters.type" :items="options.type" class="w-full" /></UFormField>
      <UFormField :label="t('fields.direction')"><USelect v-model="filters.direction" :items="options.direction" class="w-full" /></UFormField>
      <UFormField :label="t('fields.status')"><USelect v-model="filters.status" :items="options.status" class="w-full" /></UFormField>
      <UFormField :label="t('fields.minAmount')"><UInput v-model="filters.minAmount" inputmode="decimal" placeholder="0.00" class="w-full" /></UFormField>
      <UFormField :label="t('fields.maxAmount')"><UInput v-model="filters.maxAmount" inputmode="decimal" placeholder="0.00" class="w-full" /></UFormField>
    </div>
    <div v-if="hasFilters" class="flex justify-end">
      <UButton size="xs" color="neutral" variant="link" icon="i-lucide-x" :label="t('common.clearFilters')" @click="clearFilters" />
    </div>

    <UAlert v-if="error" color="error" variant="subtle" :description="apiErrorMessage(error, t, te)" />

    <UTable
      :data="data?.data ?? []"
      :columns="columns"
      :loading="status === 'pending'"
      :empty="t('common.noData')"
      :ui="{ tr: 'cursor-pointer', td: 'py-2.5' }"
      @select="(_e: Event, row: { original: AccountTransaction }) => onSelect(row.original)"
    />

    <div v-if="range" class="flex flex-wrap items-center justify-between gap-3">
      <p class="text-sm text-muted">{{ t('common.pageSummary', range) }}</p>
      <UPagination v-model:page="page" :total="data!.meta.total ?? 0" :items-per-page="limit" />
    </div>

    <TransactionDetailSlideover
      v-model:open="detailOpen"
      :transaction-id="selected?.id ?? null"
      :source="parties.source"
      :target="parties.target"
    />
  </div>
</template>
