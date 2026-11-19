<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui';
import { TxStatusBadge, TxTypeBadge } from '#components';
import type { TransactionListItem } from '~/types';

/** Çalışanın genel işlem listesi tablosu (GET /transactions satırları). */
defineProps<{ rows: TransactionListItem[]; loading?: boolean }>();
const emit = defineEmits<{ select: [row: TransactionListItem] }>();

const { t, locale } = useI18n();

function party(p: TransactionListItem['source']) {
  if (!p) return h('span', { class: 'text-dimmed' }, t('tx.cash'));
  return h('div', { class: 'min-w-0' }, [
    h('p', { class: 'truncate text-highlighted' }, p.accountName ? `${p.ownerName} · ${p.accountName}` : p.ownerName),
    h('p', { class: 'tabular truncate font-mono text-xs text-muted' }, formatIban(p.accountNumber)),
  ]);
}

const columns = computed<TableColumn<TransactionListItem>[]>(() => [
  {
    accessorKey: 'createdAt',
    header: t('fields.date'),
    cell: ({ row }) => h('span', { class: 'whitespace-nowrap text-muted' }, formatDate(row.original.createdAt, locale.value)),
  },
  {
    accessorKey: 'referenceNo',
    header: t('fields.reference'),
    cell: ({ row }) => h('span', { class: 'font-mono text-xs' }, row.original.referenceNo),
  },
  { accessorKey: 'type', header: t('fields.type'), cell: ({ row }) => h(TxTypeBadge, { type: row.original.type }) },
  { id: 'source', header: t('fields.source'), cell: ({ row }) => party(row.original.source) },
  { id: 'target', header: t('fields.target'), cell: ({ row }) => party(row.original.target) },
  {
    accessorKey: 'amount',
    header: () => h('div', { class: 'text-right' }, t('fields.amount')),
    cell: ({ row }) =>
      h(
        'div',
        { class: 'tabular whitespace-nowrap text-right font-medium text-highlighted' },
        formatMoney(row.original.amount, row.original.currency, locale.value),
      ),
  },
  { accessorKey: 'status', header: t('fields.status'), cell: ({ row }) => h(TxStatusBadge, { status: row.original.status }) },
]);
</script>

<template>
  <UTable
    :data="rows"
    :columns="columns"
    :loading="loading"
    :empty="t('common.noData')"
    class="flex-1"
    :ui="{ tr: 'cursor-pointer', td: 'py-2.5' }"
    @select="(_e: Event, row: { original: TransactionListItem }) => emit('select', row.original)"
  />
</template>
