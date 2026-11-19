<script setup lang="ts">
import type { AccountLookup, Transaction } from '~/types';

/**
 * Toplu ödeme formu (POST /transactions/batch-transfer): tek hesaptan en fazla 100 alıcıya,
 * ya hep ya hiç. Müşteri kendi hesaplarından birini seçer; çalışan kaynak hesabı IBAN ile bulur.
 * Her satırdaki IBAN, yazıldıktan sonra sorgulanır ve alıcının (maskeli) adı gösterilir.
 */
const props = defineProps<{ mode: 'customer' | 'staff' }>();

interface BatchResult {
  sourceAccountId: string;
  currency: string;
  count: number;
  totalAmount: string;
  sourceBalanceAfter: string;
  transactions: Transaction[];
}

interface Row {
  key: number;
  iban: string;
  amount: string;
  description: string;
  owner: string | null;
  lookupError: string | null;
}

const MAX_ITEMS = 100;
const { t, te, locale } = useI18n();
const api = useApi('components/BatchTransferForm.vue');

// ---- kaynak hesap
const { data: myAccounts, refresh: refreshMyAccounts } =
  props.mode === 'customer' ? await useMyAccounts() : { data: ref(null), refresh: async () => {} };
const activeAccounts = computed(() => (myAccounts.value ?? []).filter((a) => a.status === 'ACTIVE'));
const ownSourceId = ref<string | undefined>(activeAccounts.value[0]?.id);
const staffSource = ref<AccountLookup | null>(null);

const source = computed(() => {
  if (props.mode === 'customer') {
    const a = activeAccounts.value.find((x) => x.id === ownSourceId.value);
    return a ? { id: a.id, currency: a.currency, balance: a.balance as string | null, accountNumber: a.accountNumber } : null;
  }
  const s = staffSource.value;
  return s?.accountId ? { id: s.accountId, currency: s.currency, balance: null, accountNumber: s.accountNumber } : null;
});
const sourceItems = computed(() =>
  activeAccounts.value.map((a) => ({ value: a.id, label: `${accountShortLabel(a)} · ${formatMoney(a.balance, a.currency, locale.value)}` })),
);

// ---- satırlar
let nextKey = 1;
const newRow = (): Row => ({ key: nextKey++, iban: '', amount: '', description: '', owner: null, lookupError: null });
const rows = ref<Row[]>([newRow(), newRow()]);
const failedIndex = ref<number | null>(null);

function addRow() {
  if (rows.value.length < MAX_ITEMS) rows.value.push(newRow());
}
function removeRow(index: number) {
  rows.value.splice(index, 1);
  if (!rows.value.length) rows.value.push(newRow());
}
function onIban(row: Row, value: string | number) {
  row.iban = formatIban(String(value).replace(/\s+/g, '').toUpperCase().slice(0, 26));
  row.owner = null;
  row.lookupError = null;
  if (row.iban.replace(/\s+/g, '').length === 26) void lookup(row);
}
async function lookup(row: Row) {
  try {
    const found = await api<AccountLookup>('/accounts/lookup', { query: { accountNumber: row.iban.replace(/\s+/g, '') } });
    row.owner = found.isOwn ? partyLabel(found.ownerName, true, t('common.you'), found.accountName) : found.ownerName;
    if (source.value && found.currency !== source.value.currency) row.lookupError = t('batch.currencyMismatch', { currency: found.currency });
  } catch (e) {
    row.lookupError = apiErrorMessage(e, t, te);
  }
}

const filled = computed(() => rows.value.filter((r) => r.iban || r.amount));
const total = computed(() => filled.value.reduce((sum, r) => sum + Number(parseAmountInput(r.amount) ?? 0), 0));
const problem = computed(() => {
  if (!source.value || !filled.value.length) return null;
  const bad = filled.value.findIndex((r) => r.iban.replace(/\s+/g, '').length !== 26 || !parseAmountInput(r.amount) || r.lookupError);
  if (bad !== -1) return t('batch.rowInvalid', { row: rows.value.indexOf(filled.value[bad]!) + 1 });
  if (source.value.balance !== null && total.value > Number(source.value.balance)) return t('customer.transfer.insufficientHint');
  return null;
});
const ready = computed(() => !!source.value && filled.value.length > 0 && !problem.value);

// ---- gönderim
const confirmOpen = ref(false);
const sending = ref(false);
const error = ref<string | null>(null);
const result = ref<BatchResult | null>(null);
/** Toplu ödemenin tamamı için tek anahtar: iki kez gönderilse de ödemeler bir kez yapılır */
let idempotencyKey = crypto.randomUUID();

async function submit() {
  if (!ready.value || !source.value) return;
  sending.value = true;
  error.value = null;
  failedIndex.value = null;
  const sent = filled.value;
  try {
    result.value = await api<BatchResult>('/transactions/batch-transfer', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: {
        sourceAccountId: source.value.id,
        items: sent.map((r) => ({
          targetAccountNumber: r.iban.replace(/\s+/g, ''),
          amount: parseAmountInput(r.amount),
          description: r.description.trim() || undefined,
        })),
      },
    });
    resultOwners.value = sent.map((r) => r.owner ?? r.iban);
    await refreshMyAccounts();
  } catch (e) {
    const index = (e as { data?: { details?: { itemIndex?: number } } }).data?.details?.itemIndex;
    error.value = apiErrorMessage(e, t, te);
    if (typeof index === 'number') {
      failedIndex.value = rows.value.indexOf(sent[index]!);
      error.value = `${t('batch.rowPrefix', { row: failedIndex.value + 1 })} ${error.value}`;
    }
    idempotencyKey = crypto.randomUUID();
  } finally {
    sending.value = false;
    confirmOpen.value = false;
  }
}

const resultOwners = ref<string[]>([]);
function reset() {
  result.value = null;
  rows.value = [newRow(), newRow()];
  error.value = null;
  failedIndex.value = null;
  idempotencyKey = crypto.randomUUID();
}
const money = (v: string | number, c?: string) => formatMoney(String(v), c ?? source.value?.currency ?? 'TRY', locale.value);
</script>

<template>
  <div class="mx-auto w-full max-w-4xl space-y-6">
    <UAlert color="info" variant="subtle" icon="i-lucide-info" :description="t('batch.hint', { max: MAX_ITEMS })" />

    <!-- Sonuç -->
    <UCard v-if="result" :ui="{ body: 'space-y-4' }">
      <div class="flex items-center gap-3">
        <div class="grid size-11 place-items-center rounded-full bg-success/10">
          <UIcon name="i-lucide-check" class="size-6 text-success" />
        </div>
        <div>
          <h2 class="text-lg font-semibold text-highlighted">{{ t('batch.success', { count: result.count }) }}</h2>
          <p class="text-sm text-muted">
            {{ t('batch.successDetail', { total: money(result.totalAmount, result.currency), balance: money(result.sourceBalanceAfter, result.currency) }) }}
          </p>
        </div>
      </div>
      <ul class="divide-y divide-default rounded-lg ring-1 ring-default">
        <li v-for="(tx, i) in result.transactions" :key="tx.id" class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
          <div class="min-w-0">
            <p class="truncate font-medium text-highlighted">{{ resultOwners[i] }}</p>
            <p class="tabular font-mono text-xs text-muted">{{ tx.referenceNo }}</p>
          </div>
          <span class="tabular font-semibold text-highlighted">{{ money(tx.amount, tx.currency) }}</span>
        </li>
      </ul>
      <UButton icon="i-lucide-rotate-ccw" :label="t('batch.again')" @click="reset" />
    </UCard>

    <!-- Form -->
    <UCard v-else :ui="{ body: 'space-y-5' }">
      <UFormField v-if="mode === 'customer'" :label="t('customer.transfer.from')">
        <USelect v-model="ownSourceId" :items="sourceItems" class="w-full" />
      </UFormField>
      <IbanLookup v-else v-model="staffSource" :label="t('batch.sourceIban')" />

      <div class="space-y-2">
        <div class="flex items-center justify-between">
          <p class="text-sm font-medium text-highlighted">{{ t('batch.recipients') }}</p>
          <span class="text-xs text-muted">{{ rows.length }} / {{ MAX_ITEMS }}</span>
        </div>
        <div
          v-for="(row, index) in rows"
          :key="row.key"
          class="grid gap-2 rounded-lg p-2 ring-1 sm:grid-cols-[2rem_1fr_9rem_1fr_auto] sm:items-start"
          :class="failedIndex === index ? 'bg-error/5 ring-error' : 'ring-default'"
        >
          <span class="hidden pt-2 text-center text-xs text-muted sm:block">{{ index + 1 }}</span>
          <div class="min-w-0">
            <UInput
              :model-value="row.iban"
              :placeholder="t('fields.ibanPlaceholder')"
              :aria-label="t('batch.iban', { row: index + 1 })"
              class="tabular w-full font-mono"
              @update:model-value="onIban(row, $event)"
            />
            <p v-if="row.owner" class="mt-1 truncate text-xs text-success">{{ row.owner }}</p>
            <p v-else-if="row.lookupError" class="mt-1 truncate text-xs text-error">{{ row.lookupError }}</p>
          </div>
          <UInput v-model="row.amount" inputmode="decimal" placeholder="0,00" :aria-label="t('batch.amount', { row: index + 1 })" class="tabular w-full" />
          <UInput v-model="row.description" maxlength="255" :placeholder="t('batch.descriptionPlaceholder')" :aria-label="t('fields.description')" class="w-full" />
          <UButton color="neutral" variant="ghost" icon="i-lucide-trash-2" :aria-label="t('batch.removeRow')" @click="removeRow(index)" />
        </div>
        <UButton color="neutral" variant="soft" icon="i-lucide-plus" :label="t('batch.addRow')" :disabled="rows.length >= MAX_ITEMS" @click="addRow" />
      </div>

      <div class="flex flex-wrap items-center justify-between gap-3 border-t border-default pt-4">
        <div class="text-sm">
          <p class="text-muted">{{ t('batch.total', { count: filled.length }) }}</p>
          <p class="tabular text-2xl font-semibold text-highlighted">{{ money(total) }}</p>
          <p v-if="source?.balance" class="tabular text-xs text-muted">{{ t('customer.transfer.available') }}: {{ money(source.balance) }}</p>
        </div>
        <UButton size="lg" :disabled="!ready" trailing-icon="i-lucide-arrow-right" :label="t('customer.transfer.review')" @click="confirmOpen = true" />
      </div>

      <UAlert v-if="problem" color="warning" variant="subtle" icon="i-lucide-triangle-alert" :description="problem" />
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :description="error" />
    </UCard>

    <UModal v-model:open="confirmOpen" :title="t('batch.confirmTitle')" :description="t('batch.confirmHint')">
      <template #body>
        <dl v-if="source" class="space-y-3 text-sm">
          <div class="flex justify-between gap-4">
            <dt class="text-muted">{{ t('fields.source') }}</dt>
            <dd class="tabular font-mono text-xs text-highlighted">{{ formatIban(source.accountNumber) }}</dd>
          </div>
          <div class="flex justify-between gap-4">
            <dt class="text-muted">{{ t('batch.recipients') }}</dt>
            <dd class="text-highlighted">{{ filled.length }}</dd>
          </div>
          <div class="flex justify-between gap-4 border-t border-default pt-3">
            <dt class="text-muted">{{ t('batch.grandTotal') }}</dt>
            <dd class="tabular text-xl font-semibold text-highlighted">{{ money(total) }}</dd>
          </div>
        </dl>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="confirmOpen = false" />
          <UButton :loading="sending" icon="i-lucide-send" :label="t('batch.send')" @click="submit" />
        </div>
      </template>
    </UModal>
  </div>
</template>
