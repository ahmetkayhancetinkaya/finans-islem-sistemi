<script setup lang="ts">
import type { AccountReport } from '~/types';

definePageMeta({ layout: 'dashboard' });

const { t, te, locale } = useI18n();
const api = useApi('pages/customer/accounts/[id].vue');
const route = useRoute();

useHead({ title: () => t('customer.statement.title') });

const { data: accounts, refresh: refreshAccounts } = await useMyAccounts();
const renameOpen = ref(false);
const accountId = computed(() => route.params.id as string);
const account = computed(() => accounts.value?.find((a) => a.id === accountId.value));

/** Hesap seçici: başka bir hesaba geçince adres de değişir */
const accountItems = computed(() =>
  (accounts.value ?? []).map((a) => ({
    value: a.id,
    label: accountShortLabel(a),
  })),
);
const selectedId = computed({
  get: () => accountId.value,
  set: (id: string) => navigateTo(`/customer/accounts/${id}`),
});

const start30 = new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10);
const { data: report, error } = useAsyncData(
  () => `my-report-${accountId.value}`,
  () => api<AccountReport>(`/reports/accounts/${accountId.value}`, { query: { startDate: start30 } }),
  { watch: [accountId] },
);
</script>

<template>
  <UDashboardPanel id="customer-statement">
    <template #header>
      <PageNavbar :title="t('customer.statement.title')" />
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :description="apiErrorMessage(error, t, te)" />

      <div class="flex flex-wrap items-end justify-between gap-4">
        <UFormField :label="t('customer.statement.pickAccount')">
          <USelect v-model="selectedId" :items="accountItems" class="w-64" />
        </UFormField>
        <UButton
          v-if="account?.status === 'ACTIVE'"
          :to="{ path: '/customer/transfer', query: { from: accountId } }"
          icon="i-lucide-send"
          :label="t('customer.home.send')"
        />
      </div>

      <div v-if="account" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <UCard>
          <div class="flex items-center justify-between gap-1">
            <p class="truncate text-sm text-muted">{{ account.name ?? t('fields.balance') }}</p>
            <UButton color="neutral" variant="ghost" size="xs" icon="i-lucide-pencil" :aria-label="t('account.rename.action')" @click="renameOpen = true" />
          </div>
          <LiveBalance :account-id="account.id" :balance="account.balance" :currency="account.currency" @refreshed="refreshAccounts()" />
          <p class="tabular mt-1 truncate font-mono text-xs text-muted">{{ formatIban(account.accountNumber) }}</p>
        </UCard>
        <UCard>
          <p class="text-sm text-muted">{{ t('customer.statement.in') }} · {{ t('customer.statement.period30') }}</p>
          <p class="tabular text-2xl font-semibold text-success">{{ report ? formatMoney(report.totalIn, account.currency, locale) : '—' }}</p>
        </UCard>
        <UCard>
          <p class="text-sm text-muted">{{ t('customer.statement.out') }} · {{ t('customer.statement.period30') }}</p>
          <p class="tabular text-2xl font-semibold text-error">{{ report ? formatMoney(report.totalOut, account.currency, locale) : '—' }}</p>
        </UCard>
        <UCard>
          <p class="text-sm text-muted">{{ t('fields.status') }}</p>
          <UBadge
            class="mt-2"
            :label="t(`account.status.${account.status}`)"
            :color="account.status === 'ACTIVE' ? 'success' : 'warning'"
            variant="subtle"
            size="lg"
          />
        </UCard>
      </div>

      <ReferenceLookup />

      <UCard>
        <AccountHistory :key="accountId" :account-id="accountId" />
      </UCard>

      <AccountRenameModal v-model:open="renameOpen" :account="account ?? null" @saved="refreshAccounts()" />
    </template>
  </UDashboardPanel>
</template>
