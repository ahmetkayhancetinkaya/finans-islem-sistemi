<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui';
import type { Customer, Paginated } from '~/types';

definePageMeta({ layout: 'dashboard' });

const { t, locale } = useI18n();
const api = useApi('pages/staff/customers/index.vue');
const toast = useToast();
const UBadge = resolveComponent('UBadge');

useHead({ title: () => t('staff.customers.title') });

// Arama kutusu: her tuşta değil, yazma durduktan 300 ms sonra istek atılır
const search = ref('');
const debounced = ref('');
let timer: ReturnType<typeof setTimeout> | undefined;
watch(search, (v) => {
  clearTimeout(timer);
  timer = setTimeout(() => (debounced.value = v), 300);
});
const page = ref(1);
const limit = 15;
watch(debounced, () => (page.value = 1));

const { data, status } = useAsyncData(
  () => `customers-${debounced.value}-${page.value}`,
  () =>
    api<Paginated<Customer>>('/customers', {
      query: { search: debounced.value || undefined, page: page.value, limit },
    }),
  { watch: [debounced, page] },
);

const columns = computed<TableColumn<Customer>[]>(() => [
  {
    id: 'name',
    header: t('fields.name'),
    cell: ({ row }) =>
      h('div', [
        h('p', { class: 'font-medium text-highlighted' }, `${row.original.firstName} ${row.original.lastName}`),
        h('p', { class: 'text-xs text-muted' }, row.original.email),
      ]),
  },
  { accessorKey: 'phone', header: t('fields.phone'), cell: ({ row }) => row.original.phone ?? '—' },
  {
    accessorKey: 'hasLogin',
    header: t('staff.customers.hasLogin'),
    cell: ({ row }) =>
      h(UBadge, {
        label: row.original.hasLogin ? t('common.yes') : t('common.no'),
        color: row.original.hasLogin ? 'success' : 'neutral',
        variant: 'subtle',
        size: 'sm',
      }),
  },
  {
    accessorKey: 'createdAt',
    header: t('fields.createdAt'),
    cell: ({ row }) => h('span', { class: 'text-muted' }, formatDate(row.original.createdAt, locale.value)),
  },
]);

const createOpen = ref(false);
async function onCreated(customer: Customer) {
  toast.add({ title: t('staff.customers.created'), icon: 'i-lucide-check', color: 'success' });
  await navigateTo(`/staff/customers/${customer.id}`);
}

const range = computed(() => {
  const m = data.value?.meta;
  if (!m || !m.total) return null;
  return { from: (m.page - 1) * m.limit + 1, to: Math.min(m.page * m.limit, m.total), total: m.total };
});
</script>

<template>
  <UDashboardPanel id="staff-customers">
    <template #header>
      <PageNavbar :title="t('staff.customers.title')" />
      <UDashboardToolbar>
        <template #left>
          <UInput
            v-model="search"
            icon="i-lucide-search"
            :placeholder="t('staff.customers.searchPlaceholder')"
            class="w-72 max-w-full"
          />
        </template>
        <template #right>
          <UButton icon="i-lucide-user-plus" :label="t('staff.customers.new')" @click="createOpen = true" />
        </template>
      </UDashboardToolbar>
    </template>

    <template #body>
      <UTable
        :data="data?.data ?? []"
        :columns="columns"
        :loading="status === 'pending'"
        :empty="t('common.noData')"
        :ui="{ tr: 'cursor-pointer' }"
        @select="(_e: Event, row: { original: Customer }) => navigateTo(`/staff/customers/${row.original.id}`)"
      />
      <div v-if="range" class="flex flex-wrap items-center justify-between gap-3">
        <p class="text-sm text-muted">{{ t('common.pageSummary', range) }}</p>
        <UPagination v-model:page="page" :total="data!.meta.total" :items-per-page="limit" />
      </div>
      <CustomerFormModal v-model:open="createOpen" @saved="onCreated" />
    </template>
  </UDashboardPanel>
</template>
