<script setup lang="ts">
import type { Account, AccountReport, Customer } from '~/types';

definePageMeta({ layout: 'dashboard' });

const { t, te, locale } = useI18n();
const api = useApi('pages/staff/accounts/[id].vue');
const toast = useToast();
const route = useRoute();
const id = route.params.id as string;

useHead({ title: () => t('staff.account.title') });

const { data, status, error, refresh } = await useAsyncData(`account-${id}`, async () => {
  const [account, report] = await Promise.all([
    api<Account>(`/accounts/${id}`),
    api<AccountReport>(`/reports/accounts/${id}`),
  ]);
  const customer = await api<Customer>(`/customers/${account.customerId}`);
  return { account, report, customer };
});

const confirmOpen = ref(false);
const changing = ref(false);
async function setStatus(next: 'ACTIVE' | 'PASSIVE') {
  changing.value = true;
  try {
    await api(`/accounts/${id}/status`, { method: 'PATCH', body: { status: next } });
    toast.add({ title: t('staff.account.statusChanged'), icon: 'i-lucide-check', color: 'success' });
    confirmOpen.value = false;
    await refresh();
  } catch (e) {
    toast.add({ title: apiErrorMessage(e, t, te), color: 'error' });
  } finally {
    changing.value = false;
  }
}

const summary = computed(() => {
  const r = data.value?.report;
  const c = data.value?.account.currency ?? 'TRY';
  if (!r) return [];
  return [
    { label: t('staff.account.totalIn'), value: formatMoney(r.totalIn, c, locale.value), tone: 'text-success' },
    { label: t('staff.account.totalOut'), value: formatMoney(r.totalOut, c, locale.value), tone: 'text-error' },
    { label: t('staff.account.closing'), value: formatMoney(r.closingBalance, c, locale.value), tone: 'text-highlighted' },
  ];
});
</script>

<template>
  <UDashboardPanel id="staff-account">
    <template #header>
      <PageNavbar :title="t('staff.account.title')" />
    </template>

    <template #body>
      <USkeleton v-if="status === 'pending'" class="h-40" />
      <UAlert v-else-if="error" color="error" variant="subtle" :description="apiErrorMessage(error, t, te)" />

      <template v-else-if="data">
        <UButton
          :to="`/staff/customers/${data.customer.id}`"
          color="neutral"
          variant="link"
          icon="i-lucide-arrow-left"
          :label="`${data.customer.firstName} ${data.customer.lastName}`"
          class="-ms-2.5 self-start"
        />

        <div class="grid gap-4 lg:grid-cols-3">
          <UCard class="lg:col-span-1">
            <div class="flex items-center justify-between">
              <UBadge :label="data.account.currency" variant="subtle" />
              <UBadge :label="t(`account.status.${data.account.status}`)" :color="data.account.status === 'ACTIVE' ? 'success' : 'warning'" variant="subtle" />
            </div>
            <p class="mt-4 text-sm text-muted">{{ t('fields.balance') }}</p>
            <LiveBalance :account-id="data.account.id" :balance="data.account.balance" :currency="data.account.currency" />
            <p class="tabular mt-3 font-mono text-sm text-muted">{{ formatIban(data.account.accountNumber) }}</p>
            <div class="mt-5">
              <UButton
                v-if="data.account.status === 'ACTIVE'"
                color="warning"
                variant="soft"
                icon="i-lucide-pause"
                :label="t('staff.account.deactivate')"
                @click="confirmOpen = true"
              />
              <UButton v-else color="success" variant="soft" icon="i-lucide-play" :loading="changing" :label="t('staff.account.activate')" @click="setStatus('ACTIVE')" />
            </div>
          </UCard>

          <UCard class="lg:col-span-2">
            <template #header>
              <h3 class="font-medium text-highlighted">{{ t('staff.account.report') }}</h3>
            </template>
            <div class="grid gap-4 sm:grid-cols-3">
              <div v-for="item in summary" :key="item.label">
                <p class="text-sm text-muted">{{ item.label }}</p>
                <p class="tabular text-xl font-semibold" :class="item.tone">{{ item.value }}</p>
              </div>
            </div>
            <div class="mt-4 flex items-center gap-2 text-sm" :class="data.report.reconciled ? 'text-success' : 'text-error'">
              <UIcon :name="data.report.reconciled ? 'i-lucide-shield-check' : 'i-lucide-shield-alert'" class="size-4" />
              {{ data.report.reconciled ? t('staff.account.reconciled') : t('staff.account.notReconciled') }}
            </div>
            <p class="mt-1 text-xs text-dimmed">
              {{ t('staff.reports.success') }} {{ data.report.transactionCounts.success }} ·
              {{ t('staff.reports.failed') }} {{ data.report.transactionCounts.failed }}
            </p>
          </UCard>
        </div>

        <UCard>
          <template #header>
            <h3 class="font-medium text-highlighted">{{ t('staff.account.history') }}</h3>
          </template>
          <AccountHistory :account-id="id" />
        </UCard>

        <UModal v-model:open="confirmOpen" :title="t('staff.account.deactivate')" :description="t('staff.account.deactivateConfirm')">
          <template #footer>
            <div class="flex w-full justify-end gap-2">
              <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="confirmOpen = false" />
              <UButton color="warning" :loading="changing" :label="t('staff.account.deactivate')" @click="setStatus('PASSIVE')" />
            </div>
          </template>
        </UModal>
      </template>
    </template>
  </UDashboardPanel>
</template>
