<script setup lang="ts">
import type { AccountLookup, Transaction } from '~/types';

definePageMeta({ layout: 'dashboard' });

const { t, te, locale } = useI18n();
const api = useApi('pages/customer/transfer.vue');
const route = useRoute();

useHead({ title: () => t('customer.transfer.title') });

const { data: accounts, refresh: refreshAccounts } = await useMyAccounts();
const activeAccounts = computed(() => (accounts.value ?? []).filter((a) => a.status === 'ACTIVE'));

// ---- form
const sourceId = ref<string | undefined>(
  activeAccounts.value.find((a) => a.id === route.query.from)?.id ?? activeAccounts.value[0]?.id,
);
const source = computed(() => activeAccounts.value.find((a) => a.id === sourceId.value));
const target = ref<AccountLookup | null>(null);
const amountInput = ref('');
const description = ref('');
const lookupRef = ref<{ reset: () => void; fill: (iban: string) => Promise<void> }>();

const sourceItems = computed(() =>
  activeAccounts.value.map((a) => ({
    value: a.id,
    label: `${accountShortLabel(a)} · ${formatMoney(a.balance, a.currency, locale.value)}`,
  })),
);

/** Aynı para birimindeki diğer kendi hesaplarım: tek tıkla alıcı olarak seçilebilir */
const ownTargets = computed(() =>
  activeAccounts.value.filter((a) => a.id !== sourceId.value && a.currency === source.value?.currency),
);

const amount = computed(() => parseAmountInput(amountInput.value));

const { user } = useAuth();
const sourceLabel = computed(() => {
  const c = user.value?.customer;
  return c && source.value ? partyLabel(`${c.firstName} ${c.lastName}`, true, t('common.you'), source.value.name) : '';
});

/** Alıcı kendi hesabıysa "Mehmet Kaya (Siz) · Birikim", değilse maskeli ad */
const targetLabel = computed(() =>
  target.value ? partyLabel(target.value.ownerName, target.value.isOwn, t('common.you'), target.value.accountName) : '',
);

/**
 * İstemci tarafı ön kontroller: kullanıcı hatayı göndermeden görsün.
 * Asıl kontrol yine backend'de (bakiye, aktiflik, para birimi, kilitleme).
 */
const problem = computed(() => {
  if (!source.value || !target.value) return null;
  if (target.value.accountNumber === source.value.accountNumber) return t('customer.transfer.sameAccount');
  if (target.value.currency !== source.value.currency) {
    return t('customer.transfer.currencyMismatch', { target: target.value.currency, source: source.value.currency });
  }
  if (amount.value && Number(amount.value) > Number(source.value.balance)) return t('customer.transfer.insufficientHint');
  return null;
});
const ready = computed(() => !!source.value && !!target.value && !!amount.value && !problem.value);

// ---- gönderim
const confirmOpen = ref(false);
const sending = ref(false);
const error = ref<string | null>(null);
const result = ref<Transaction | null>(null);
/** Her yeni transfer için yeni anahtar: "Gönder"e iki kez basılsa da para bir kez gider */
let idempotencyKey = crypto.randomUUID();

async function send() {
  if (!ready.value) return;
  sending.value = true;
  error.value = null;
  try {
    result.value = await api<Transaction>('/transactions/transfer', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: {
        sourceAccountId: source.value!.id,
        targetAccountNumber: target.value!.accountNumber,
        amount: amount.value,
        description: description.value.trim() || undefined,
      },
    });
    await refreshAccounts();
  } catch (e) {
    error.value = apiErrorMessage(e, t, te);
    idempotencyKey = crypto.randomUUID();
  } finally {
    sending.value = false;
    confirmOpen.value = false;
  }
}

function newTransfer() {
  result.value = null;
  target.value = null;
  amountInput.value = '';
  description.value = '';
  error.value = null;
  idempotencyKey = crypto.randomUUID();
  lookupRef.value?.reset();
}

const newBalance = computed(() => {
  const debit = result.value?.entries.find((e) => e.direction === 'DEBIT');
  return debit ? formatMoney(debit.balanceAfter, result.value!.currency, locale.value) : '';
});
</script>

<template>
  <UDashboardPanel id="customer-transfer">
    <template #header>
      <PageNavbar :title="t('customer.transfer.title')" />
    </template>

    <template #body>
      <div class="mx-auto w-full max-w-xl space-y-6">
        <UEmpty v-if="!activeAccounts.length" icon="i-lucide-wallet" :title="t('customer.transfer.noActiveAccount')" />

        <!-- Başarılı transfer -->
        <UCard v-else-if="result" :ui="{ body: 'space-y-4 text-center' }">
          <div class="mx-auto grid size-14 place-items-center rounded-full bg-success/10">
            <UIcon name="i-lucide-check" class="size-7 text-success" />
          </div>
          <div class="space-y-1">
            <h2 class="text-lg font-semibold text-highlighted">{{ t('customer.transfer.success') }}</h2>
            <p class="tabular text-3xl font-semibold text-highlighted">{{ formatMoney(result.amount, result.currency, locale) }}</p>
            <p class="text-sm text-muted">→ {{ targetLabel }}</p>
          </div>
          <p class="text-sm text-muted">{{ t('customer.transfer.successDetail', { ref: result.referenceNo, balance: newBalance }) }}</p>
          <div class="flex flex-wrap justify-center gap-2">
            <UButton icon="i-lucide-send" :label="t('customer.transfer.newTransfer')" @click="newTransfer" />
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-receipt-text"
              :to="`/customer/accounts/${result.sourceAccountId}`"
              :label="t('customer.transfer.viewStatement')"
            />
          </div>
        </UCard>

        <!-- Transfer formu -->
        <UCard v-else :ui="{ body: 'space-y-5' }">
          <UFormField :label="t('customer.transfer.from')">
            <USelect v-model="sourceId" :items="sourceItems" class="w-full" />
            <template #help>
              <span v-if="source" class="tabular">
                {{ t('customer.transfer.available') }}: <strong class="text-highlighted">{{ formatMoney(source.balance, source.currency, locale) }}</strong>
              </span>
            </template>
          </UFormField>

          <div>
            <IbanLookup ref="lookupRef" v-model="target" :label="t('customer.transfer.toIban')" />
            <div v-if="ownTargets.length && !target" class="mt-2 flex flex-wrap items-center gap-2">
              <span class="text-xs text-muted">{{ t('customer.transfer.ownAccounts') }}:</span>
              <UButton
                v-for="a in ownTargets"
                :key="a.id"
                size="xs"
                color="neutral"
                variant="soft"
                icon="i-lucide-wallet"
                :label="accountShortLabel(a)"
                @click="lookupRef?.fill(a.accountNumber)"
              />
            </div>
          </div>

          <div class="grid gap-4 sm:grid-cols-[1fr_auto]">
            <UFormField :label="t('fields.amount')" :error="amountInput && !amount ? t('validation.amount') : undefined">
              <UInput v-model="amountInput" inputmode="decimal" placeholder="0,00" size="xl" class="tabular w-full" :ui="{ base: 'text-lg font-semibold' }" />
            </UFormField>
            <UFormField :label="t('fields.currency')">
              <UInput :model-value="source?.currency" disabled size="xl" class="w-24" />
            </UFormField>
          </div>

          <UFormField :label="t('customer.transfer.description')">
            <UInput v-model="description" maxlength="255" :placeholder="t('customer.transfer.descriptionPlaceholder')" class="w-full" />
          </UFormField>

          <UAlert v-if="problem" color="warning" variant="subtle" icon="i-lucide-triangle-alert" :description="problem" />
          <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :description="error" />

          <UButton block size="lg" :disabled="!ready" trailing-icon="i-lucide-arrow-right" :label="t('customer.transfer.review')" @click="confirmOpen = true" />
        </UCard>
      </div>

      <UModal v-model:open="confirmOpen" :title="t('customer.transfer.confirmTitle')" :description="t('customer.transfer.confirmHint')">
        <template #body>
          <dl v-if="source && target && amount" class="space-y-3 text-sm">
            <div class="flex justify-between gap-4">
              <dt class="text-muted">{{ t('fields.source') }}</dt>
              <dd class="text-right">
                <!-- Kendi hesapları arası transferde gönderen de "(Siz) · hesap adı" ile görünür -->
                <p v-if="target.isOwn" class="font-medium text-highlighted">{{ sourceLabel }}</p>
                <p class="tabular font-mono text-xs" :class="target.isOwn ? 'text-muted' : 'text-highlighted'">{{ formatIban(source.accountNumber) }}</p>
              </dd>
            </div>
            <div class="flex justify-between gap-4">
              <dt class="text-muted">{{ t('fields.target') }}</dt>
              <dd class="text-right">
                <p class="font-medium text-highlighted">{{ targetLabel }}</p>
                <p class="tabular font-mono text-xs text-muted">{{ formatIban(target.accountNumber) }}</p>
              </dd>
            </div>
            <div v-if="description.trim()" class="flex justify-between gap-4">
              <dt class="text-muted">{{ t('fields.description') }}</dt>
              <dd class="text-right text-highlighted">{{ description.trim() }}</dd>
            </div>
            <div class="flex justify-between gap-4 border-t border-default pt-3">
              <dt class="text-muted">{{ t('fields.amount') }}</dt>
              <dd class="tabular text-xl font-semibold text-highlighted">{{ formatMoney(amount, source.currency, locale) }}</dd>
            </div>
          </dl>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="confirmOpen = false" />
            <UButton :loading="sending" icon="i-lucide-send" :label="t('customer.transfer.send')" @click="send" />
          </div>
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>
