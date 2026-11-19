<script setup lang="ts">
import type { Transaction } from '~/types';

/**
 * Müşteri para yatırma / çekme: kendi hesabına para yatırır veya kendi hesabından çeker.
 * Backend'de sahiplik kontrolü yapılır (başkasının hesabı 404); bakiye, aktiflik ve kilitleme
 * kuralları transfer ile aynıdır.
 */
definePageMeta({ layout: 'dashboard' });

const { t, te, locale } = useI18n();
const api = useApi('pages/customer/cash.vue');
const route = useRoute();

useHead({ title: () => t('customer.cash.title') });

type Operation = 'deposit' | 'withdraw';
const operation = ref<Operation>(route.query.op === 'withdraw' ? 'withdraw' : 'deposit');
const tabs = computed(() => [
  { label: t('customer.cash.deposit'), value: 'deposit', icon: 'i-lucide-arrow-down-to-line' },
  { label: t('customer.cash.withdraw'), value: 'withdraw', icon: 'i-lucide-arrow-up-from-line' },
]);

const { data: accounts, refresh: refreshAccounts } = await useMyAccounts();
const activeAccounts = computed(() => (accounts.value ?? []).filter((a) => a.status === 'ACTIVE'));

const accountId = ref<string | undefined>(
  activeAccounts.value.find((a) => a.id === route.query.account)?.id ?? activeAccounts.value[0]?.id,
);
const account = computed(() => activeAccounts.value.find((a) => a.id === accountId.value));
const accountItems = computed(() =>
  activeAccounts.value.map((a) => ({
    value: a.id,
    label: `${accountShortLabel(a)} · ${formatMoney(a.balance, a.currency, locale.value)}`,
  })),
);

const amountInput = ref('');
const description = ref('');
const amount = computed(() => parseAmountInput(amountInput.value));
/** İstemci tarafı ön kontrol; asıl kontrol backend'de (kilitli bakiye üzerinden) */
const problem = computed(() =>
  operation.value === 'withdraw' && account.value && amount.value && Number(amount.value) > Number(account.value.balance)
    ? t('customer.transfer.insufficientHint')
    : null,
);
const ready = computed(() => !!account.value && !!amount.value && !problem.value);

const confirmOpen = ref(false);
const sending = ref(false);
const error = ref<string | null>(null);
const result = ref<Transaction | null>(null);
/** Her yeni işlem için yeni anahtar: "Onayla"ya iki kez basılsa da işlem bir kez yapılır */
let idempotencyKey = crypto.randomUUID();

watch(operation, () => reset());

async function submit() {
  if (!ready.value) return;
  sending.value = true;
  error.value = null;
  try {
    result.value = await api<Transaction>(`/transactions/${operation.value}`, {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: { accountId: account.value!.id, amount: amount.value, description: description.value.trim() || undefined },
    });
    await refreshAccounts();
  } catch (e) {
    const ref = (e as { data?: { details?: { referenceNo?: string } } }).data?.details?.referenceNo;
    error.value = apiErrorMessage(e, t, te) + (ref ? ` ${t('customer.cash.failedRecorded', { ref })}` : '');
    idempotencyKey = crypto.randomUUID();
  } finally {
    sending.value = false;
    confirmOpen.value = false;
  }
}

function reset() {
  result.value = null;
  amountInput.value = '';
  description.value = '';
  error.value = null;
  idempotencyKey = crypto.randomUUID();
}

const newBalance = computed(() => {
  const entry = result.value?.entries[0];
  return entry ? formatMoney(entry.balanceAfter, result.value!.currency, locale.value) : '';
});
</script>

<template>
  <UDashboardPanel id="customer-cash">
    <template #header>
      <PageNavbar :title="t('customer.cash.title')" />
    </template>

    <template #body>
      <div class="mx-auto w-full max-w-xl space-y-6">
        <UEmpty v-if="!activeAccounts.length" icon="i-lucide-wallet" :title="t('customer.cash.noActiveAccount')" />

        <template v-else>
          <UTabs v-model="operation" :items="tabs" :content="false" class="w-full" :ui="{ list: 'w-full', trigger: 'flex-1' }" />

          <!-- Sonuç -->
          <UCard v-if="result" :ui="{ body: 'space-y-4 text-center' }">
            <div class="mx-auto grid size-14 place-items-center rounded-full bg-success/10">
              <UIcon name="i-lucide-check" class="size-7 text-success" />
            </div>
            <div class="space-y-1">
              <h2 class="text-lg font-semibold text-highlighted">
                {{ t(result.type === 'DEPOSIT' ? 'customer.cash.depositSuccess' : 'customer.cash.withdrawSuccess') }}
              </h2>
              <p class="tabular text-3xl font-semibold text-highlighted">{{ formatMoney(result.amount, result.currency, locale) }}</p>
            </div>
            <p class="text-sm text-muted">{{ t('customer.transfer.successDetail', { ref: result.referenceNo, balance: newBalance }) }}</p>
            <div class="flex flex-wrap justify-center gap-2">
              <UButton icon="i-lucide-rotate-ccw" :label="t('customer.cash.again')" @click="reset" />
              <UButton
                color="neutral"
                variant="outline"
                icon="i-lucide-receipt-text"
                :to="`/customer/accounts/${result.targetAccountId ?? result.sourceAccountId}`"
                :label="t('customer.transfer.viewStatement')"
              />
            </div>
          </UCard>

          <!-- Form -->
          <UCard v-else :ui="{ body: 'space-y-5' }">
            <UFormField :label="t(operation === 'deposit' ? 'customer.cash.toAccount' : 'customer.cash.fromAccount')">
              <USelect v-model="accountId" :items="accountItems" class="w-full" />
              <template #help>
                <span v-if="account" class="tabular">
                  {{ t('fields.balance') }}: <strong class="text-highlighted">{{ formatMoney(account.balance, account.currency, locale) }}</strong>
                </span>
              </template>
            </UFormField>

            <div class="grid gap-4 sm:grid-cols-[1fr_auto]">
              <UFormField :label="t('fields.amount')" :error="amountInput && !amount ? t('validation.amount') : undefined">
                <UInput v-model="amountInput" inputmode="decimal" placeholder="0,00" size="xl" class="tabular w-full" :ui="{ base: 'text-lg font-semibold' }" />
              </UFormField>
              <UFormField :label="t('fields.currency')">
                <UInput :model-value="account?.currency" disabled size="xl" class="w-24" />
              </UFormField>
            </div>

            <UFormField :label="t('customer.cash.description')">
              <UInput v-model="description" maxlength="255" class="w-full" />
            </UFormField>

            <UAlert v-if="problem" color="warning" variant="subtle" icon="i-lucide-triangle-alert" :description="problem" />
            <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :description="error" />

            <UButton block size="lg" :disabled="!ready" trailing-icon="i-lucide-arrow-right" :label="t('customer.transfer.review')" @click="confirmOpen = true" />
          </UCard>
        </template>
      </div>

      <UModal v-model:open="confirmOpen" :title="t(operation === 'deposit' ? 'customer.cash.confirmDeposit' : 'customer.cash.confirmWithdraw')">
        <template #body>
          <dl v-if="account && amount" class="space-y-3 text-sm">
            <div class="flex justify-between gap-4">
              <dt class="text-muted">{{ t('fields.account') }}</dt>
              <dd class="tabular text-right font-mono text-xs text-highlighted">{{ formatIban(account.accountNumber) }}</dd>
            </div>
            <div v-if="description.trim()" class="flex justify-between gap-4">
              <dt class="text-muted">{{ t('fields.description') }}</dt>
              <dd class="text-right text-highlighted">{{ description.trim() }}</dd>
            </div>
            <div class="flex justify-between gap-4 border-t border-default pt-3">
              <dt class="text-muted">{{ t('fields.amount') }}</dt>
              <dd class="tabular text-xl font-semibold text-highlighted">{{ formatMoney(amount, account.currency, locale) }}</dd>
            </div>
          </dl>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="confirmOpen = false" />
            <UButton :loading="sending" icon="i-lucide-check" :label="t('common.confirm')" @click="submit" />
          </div>
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>
