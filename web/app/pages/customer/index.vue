<script setup lang="ts">
import type { Currency } from '~/types';

definePageMeta({ layout: 'dashboard' });

const { t, te, locale } = useI18n();
const api = useApi('pages/customer/index.vue');
const toast = useToast();
const { user } = useAuth();

useHead({ title: () => t('customer.home.title') });

const { data: accounts, status, refresh } = await useMyAccounts();

/** Para birimi bazında toplam bakiye (farklı para birimleri toplanmaz) */
const totals = computed(() => {
  const sums = new Map<string, number>();
  for (const a of accounts.value ?? []) sums.set(a.currency, (sums.get(a.currency) ?? 0) + Number(a.balance));
  return [...sums.entries()].map(([currency, total]) => ({ currency, total }));
});

async function copyIban(iban: string) {
  await navigator.clipboard.writeText(iban);
  toast.add({ title: t('customer.home.copied'), icon: 'i-lucide-check', color: 'success' });
}

// ---- yeni hesap
const openModal = ref(false);
const currency = ref<Currency>('TRY');
const newName = ref('');
const opening = ref(false);
async function openAccount() {
  opening.value = true;
  try {
    await api(`/customers/${user.value!.customer!.id}/accounts`, { method: 'POST', body: { currency: currency.value, name: newName.value.trim() || undefined } });
    newName.value = '';
    toast.add({ title: t('customer.home.accountOpened', { currency: currency.value }), icon: 'i-lucide-check', color: 'success' });
    openModal.value = false;
    await refresh();
  } catch (e) {
    toast.add({ title: apiErrorMessage(e, t, te), color: 'error', icon: 'i-lucide-circle-alert' });
  } finally {
    opening.value = false;
  }
}

// ---- hesap adı
const renameOpen = ref(false);
const renaming = ref<NonNullable<typeof accounts.value>[number] | null>(null);
function rename(account: NonNullable<typeof accounts.value>[number]) {
  renaming.value = account;
  renameOpen.value = true;
}

const currencyItems = [
  { value: 'TRY', label: 'TRY · Türk lirası', icon: 'i-lucide-banknote' },
  { value: 'USD', label: 'USD · US dollar', icon: 'i-lucide-dollar-sign' },
  { value: 'EUR', label: 'EUR · Euro', icon: 'i-lucide-euro' },
];
</script>

<template>
  <UDashboardPanel id="customer-home">
    <template #header>
      <PageNavbar :title="t('customer.home.title')" />
    </template>

    <template #body>
      <div class="flex flex-wrap items-end justify-between gap-4">
        <h2 class="text-xl font-semibold text-highlighted">
          {{ t('customer.home.greeting', { name: user?.customer?.firstName }) }}
        </h2>
        <div class="flex flex-wrap gap-6">
          <div v-for="item in totals" :key="item.currency" class="text-right">
            <p class="text-xs text-muted">{{ t('customer.home.totalIn', { currency: item.currency }) }}</p>
            <p class="tabular text-lg font-semibold text-highlighted">
              {{ formatMoney(item.total, item.currency, locale) }}
            </p>
          </div>
        </div>
      </div>

      <div class="flex flex-wrap gap-2">
        <UButton to="/customer/transfer" icon="i-lucide-send" :label="t('customer.home.send')" />
        <UButton to="/customer/cash" color="neutral" variant="outline" icon="i-lucide-banknote" :label="t('customer.home.cash')" />
        <UButton color="neutral" variant="outline" icon="i-lucide-plus" :label="t('customer.home.openAccount')" @click="openModal = true" />
      </div>

      <div v-if="status === 'pending'" class="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <USkeleton v-for="i in 2" :key="i" class="h-48 rounded-xl" />
      </div>

      <UEmpty v-else-if="!accounts?.length" icon="i-lucide-wallet" :title="t('customer.home.noAccounts')" />

      <div v-else class="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <article
          v-for="(account, i) in accounts"
          :key="account.id"
          class="relative flex flex-col overflow-hidden rounded-xl p-5 ring-1"
          :class="i === 0 ? 'bg-gradient-to-br from-emerald-600 to-teal-800 text-white ring-emerald-500/30' : 'bg-elevated/50 ring-default'"
        >
          <div class="flex items-center justify-between">
            <UBadge :label="account.currency" :color="i === 0 ? 'neutral' : 'primary'" variant="subtle" />
            <UBadge
              :label="t(`account.status.${account.status}`)"
              :color="account.status === 'ACTIVE' ? 'success' : 'warning'"
              variant="subtle"
              size="sm"
            />
          </div>
          <div class="mt-4 flex items-center gap-1">
            <h3 class="truncate text-base font-semibold" :class="i === 0 ? '' : account.name ? 'text-highlighted' : 'text-muted'">
              {{ account.name ?? t('customer.home.unnamed', { currency: account.currency }) }}
            </h3>
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-lucide-pencil"
              :class="i === 0 ? 'text-white/80 hover:bg-white/10' : ''"
              :aria-label="t('account.rename.action')"
              @click="rename(account)"
            />
          </div>
          <p class="mt-2 text-sm" :class="i === 0 ? 'text-white/70' : 'text-muted'">{{ t('customer.home.balance') }}</p>
          <p class="tabular text-3xl font-semibold" :class="i === 0 ? '' : 'text-highlighted'">
            {{ formatMoney(account.balance, account.currency, locale) }}
          </p>
          <div class="mt-4 flex items-center justify-between gap-2">
            <p class="tabular truncate font-mono text-sm" :class="i === 0 ? 'text-white/80' : 'text-muted'">
              {{ formatIban(account.accountNumber) }}
            </p>
            <UButton
              color="neutral"
              variant="ghost"
              size="sm"
              icon="i-lucide-copy"
              :class="i === 0 ? 'text-white hover:bg-white/10' : ''"
              :aria-label="t('customer.home.copyIban')"
              @click="copyIban(account.accountNumber)"
            />
          </div>
          <p v-if="account.status !== 'ACTIVE'" class="mt-2 text-xs" :class="i === 0 ? 'text-white/80' : 'text-warning'">
            {{ t('customer.home.inactive') }}
          </p>
          <div class="mt-4 flex gap-2 border-t pt-4" :class="i === 0 ? 'border-white/20' : 'border-default'">
            <UButton
              :to="`/customer/accounts/${account.id}`"
              size="sm"
              :color="i === 0 ? 'neutral' : 'neutral'"
              :variant="i === 0 ? 'solid' : 'soft'"
              icon="i-lucide-receipt-text"
              :label="t('customer.home.statement')"
            />
            <UButton
              v-if="account.status === 'ACTIVE'"
              :to="{ path: '/customer/transfer', query: { from: account.id } }"
              size="sm"
              color="neutral"
              variant="ghost"
              icon="i-lucide-send"
              :class="i === 0 ? 'text-white hover:bg-white/10' : ''"
              :label="t('customer.home.send')"
            />
          </div>
        </article>
      </div>

      <UModal v-model:open="openModal" :title="t('customer.home.openAccount')" :description="t('customer.home.openAccountHint')">
        <template #body>
          <div class="space-y-4">
            <URadioGroup v-model="currency" :items="currencyItems" variant="card" />
            <UFormField :label="t('customer.home.accountName')">
              <UInput v-model="newName" maxlength="40" :placeholder="t('customer.home.accountNamePlaceholder')" class="w-full" />
            </UFormField>
          </div>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="openModal = false" />
            <UButton :loading="opening" :label="t('customer.home.openAccount')" @click="openAccount" />
          </div>
        </template>
      </UModal>

      <AccountRenameModal v-model:open="renameOpen" :account="renaming" @saved="refresh()" />
    </template>
  </UDashboardPanel>
</template>
