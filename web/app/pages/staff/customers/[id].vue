<script setup lang="ts">
import { z } from 'zod';
import type { Account, Currency, Customer } from '~/types';

definePageMeta({ layout: 'dashboard' });

const { t, te, locale } = useI18n();
const api = useApi('pages/staff/customers/[id].vue');
const toast = useToast();
const route = useRoute();
const id = route.params.id as string;

const { data, status, error, refresh } = await useAsyncData(`customer-${id}`, async () => {
  const [customer, accounts] = await Promise.all([
    api<Customer>(`/customers/${id}`),
    api<Account[]>(`/customers/${id}/accounts`),
  ]);
  return { customer, accounts };
});

useHead({
  title: () => (data.value ? `${data.value.customer.firstName} ${data.value.customer.lastName}` : t('staff.customer.title')),
});

// ---- düzenleme
const editOpen = ref(false);
async function onSaved() {
  toast.add({ title: t('staff.customer.saved'), icon: 'i-lucide-check', color: 'success' });
  await refresh();
}

// ---- hesap açma
const currency = ref<Currency>('TRY');
const opening = ref(false);
async function openAccount() {
  opening.value = true;
  try {
    await api(`/customers/${id}/accounts`, { method: 'POST', body: { currency: currency.value } });
    toast.add({ title: t('staff.customer.accountOpened', { currency: currency.value }), icon: 'i-lucide-check', color: 'success' });
    await refresh();
  } catch (e) {
    toast.add({ title: apiErrorMessage(e, t, te), color: 'error', icon: 'i-lucide-circle-alert' });
  } finally {
    opening.value = false;
  }
}

// ---- giriş bilgisi tanımlama
const loginOpen = ref(false);
const loginState = reactive({ password: '' });
const loginSchema = computed(() =>
  z.object({ password: z.string().regex(/^(?=.*\p{L})(?=.*\d).{8,128}$/u, t('validation.password')) }),
);
const loginLoading = ref(false);
const loginError = ref<string | null>(null);
async function createLogin() {
  loginLoading.value = true;
  loginError.value = null;
  try {
    await api(`/customers/${id}/login`, { method: 'POST', body: loginState });
    loginOpen.value = false;
    loginState.password = '';
    toast.add({ title: t('staff.customer.loginCreated'), icon: 'i-lucide-check', color: 'success' });
    await refresh();
  } catch (e) {
    loginError.value = apiErrorMessage(e, t, te);
  } finally {
    loginLoading.value = false;
  }
}
</script>

<template>
  <UDashboardPanel id="staff-customer">
    <template #header>
      <PageNavbar :title="t('staff.customer.title')" />
    </template>

    <template #body>
      <UButton to="/staff/customers" color="neutral" variant="link" icon="i-lucide-arrow-left" :label="t('staff.customers.title')" class="-ms-2.5 self-start" />

      <USkeleton v-if="status === 'pending'" class="h-40" />
      <UAlert v-else-if="error" color="error" variant="subtle" :description="apiErrorMessage(error, t, te)" />

      <template v-else-if="data">
        <!-- Müşteri bilgileri -->
        <UCard>
          <div class="flex flex-wrap items-start justify-between gap-4">
            <div class="flex items-center gap-4">
              <UAvatar :text="`${data.customer.firstName[0]}${data.customer.lastName[0]}`" size="xl" />
              <div>
                <h2 class="text-xl font-semibold text-highlighted">{{ data.customer.firstName }} {{ data.customer.lastName }}</h2>
                <p class="text-sm text-muted">{{ data.customer.email }} · {{ data.customer.phone ?? '—' }}</p>
                <p class="text-xs text-dimmed">{{ t('fields.createdAt') }}: {{ formatDate(data.customer.createdAt, locale) }}</p>
              </div>
            </div>
            <div class="flex flex-wrap gap-2">
              <UButton color="neutral" variant="outline" icon="i-lucide-pencil" :label="t('staff.customer.edit')" @click="editOpen = true" />
            </div>
          </div>

          <div class="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-elevated/50 px-4 py-3">
            <div class="flex items-center gap-2 text-sm">
              <UIcon
                :name="data.customer.hasLogin ? 'i-lucide-shield-check' : 'i-lucide-shield-off'"
                :class="data.customer.hasLogin ? 'text-success' : 'text-muted'"
                class="size-5"
              />
              <span>{{ data.customer.hasLogin ? t('staff.customer.loginActive') : t('staff.customer.loginMissing') }}</span>
            </div>
            <UButton v-if="!data.customer.hasLogin" size="sm" icon="i-lucide-key-round" :label="t('staff.customer.createLogin')" @click="loginOpen = true" />
          </div>
        </UCard>

        <!-- Hesaplar -->
        <UCard :ui="{ body: 'p-0 sm:p-0' }">
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-3">
              <h3 class="font-medium text-highlighted">{{ t('staff.customer.accounts') }}</h3>
              <div class="flex items-center gap-2">
                <USelect v-model="currency" :items="['TRY', 'USD', 'EUR']" class="w-24" />
                <UButton icon="i-lucide-plus" :loading="opening" :label="t('staff.customer.openAccount')" @click="openAccount" />
              </div>
            </div>
          </template>

          <UEmpty v-if="!data.accounts.length" icon="i-lucide-wallet" :title="t('staff.customer.noAccounts')" class="py-8" />
          <ul v-else class="divide-y divide-default">
            <li v-for="account in data.accounts" :key="account.id">
              <NuxtLink :to="`/staff/accounts/${account.id}`" class="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition hover:bg-elevated/50 sm:px-6">
                <div class="flex items-center gap-3">
                  <UBadge :label="account.currency" variant="subtle" />
                  <div class="min-w-0">
                    <p v-if="account.name" class="truncate text-sm font-medium text-highlighted">{{ account.name }}</p>
                    <p class="tabular font-mono text-sm" :class="account.name ? 'text-xs text-muted' : ''">{{ formatIban(account.accountNumber) }}</p>
                  </div>
                </div>
                <div class="flex items-center gap-3">
                  <UBadge :label="t(`account.status.${account.status}`)" :color="account.status === 'ACTIVE' ? 'success' : 'warning'" variant="subtle" size="sm" />
                  <span class="tabular font-semibold text-highlighted">{{ formatMoney(account.balance, account.currency, locale) }}</span>
                  <UIcon name="i-lucide-chevron-right" class="size-4 text-dimmed" />
                </div>
              </NuxtLink>
            </li>
          </ul>
        </UCard>

        <CustomerFormModal v-model:open="editOpen" :customer="data.customer" @saved="onSaved" />

        <UModal v-model:open="loginOpen" :title="t('staff.customer.createLogin')" :description="t('staff.customer.createLoginHint')">
          <template #body>
            <UForm id="login-form" :schema="loginSchema" :state="loginState" class="space-y-4" @submit="createLogin">
              <UAlert v-if="loginError" color="error" variant="subtle" :description="loginError" />
              <UFormField :label="t('auth.fields.email')">
                <UInput :model-value="data.customer.email" disabled class="w-full" />
              </UFormField>
              <UFormField :label="t('fields.initialPassword')" name="password" :hint="t('auth.hints.password')">
                <PasswordInput v-model="loginState.password" autocomplete="new-password" />
              </UFormField>
            </UForm>
          </template>
          <template #footer>
            <div class="flex w-full justify-end gap-2">
              <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="loginOpen = false" />
              <UButton type="submit" form="login-form" :loading="loginLoading" :label="t('common.create')" />
            </div>
          </template>
        </UModal>
      </template>
    </template>
  </UDashboardPanel>
</template>
