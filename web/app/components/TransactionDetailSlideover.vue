<script setup lang="ts">
import type { AccountParty, Transaction } from '~/types';

/** İşlem detayı yan paneli: durum, tutar, taraflar ve hesaplara etkisi (ledger kayıtları). */
const props = defineProps<{
  transactionId: string | null;
  /** Listeden gelen taraf bilgisi (detay endpoint'i sadece hesap ID'lerini döner) */
  source?: Pick<AccountParty, 'accountNumber' | 'ownerName'> | null;
  target?: Pick<AccountParty, 'accountNumber' | 'ownerName'> | null;
}>();
const open = defineModel<boolean>('open', { default: false });

const { t, te, locale } = useI18n();
const api = useApi('components/TransactionDetailSlideover.vue');
const toast = useToast();

const { data: tx, status, error } = useAsyncData(
  () => `tx-${props.transactionId}`,
  () => (props.transactionId ? api<Transaction>(`/transactions/${props.transactionId}`) : Promise.resolve(null)),
  { watch: [() => props.transactionId] },
);

async function copyRef(ref: string) {
  await navigator.clipboard.writeText(ref);
  toast.add({ title: t('common.copied'), icon: 'i-lucide-check', color: 'success' });
}

const parties = computed(() =>
  [
    { label: t('fields.source'), party: props.source, id: tx.value?.sourceAccountId },
    { label: t('fields.target'), party: props.target, id: tx.value?.targetAccountId },
  ].filter((p) => p.id),
);
</script>

<template>
  <USlideover v-model:open="open" :title="t('tx.detailTitle')" :ui="{ body: 'space-y-6' }">
    <template #body>
      <USkeleton v-if="status === 'pending'" class="h-40" />
      <UAlert v-else-if="error" color="error" variant="subtle" :description="apiErrorMessage(error, t, te)" />

      <template v-else-if="tx">
        <div class="space-y-2 text-center">
          <TxStatusBadge :status="tx.status" />
          <p class="tabular text-3xl font-semibold text-highlighted">{{ formatMoney(tx.amount, tx.currency, locale) }}</p>
          <TxTypeBadge :type="tx.type" class="justify-center text-muted" />
        </div>

        <UAlert
          v-if="tx.status === 'FAILED'"
          color="error"
          variant="subtle"
          icon="i-lucide-circle-x"
          :title="t('tx.failure')"
          :description="tx.failureCode && te(`errors.${tx.failureCode}`) ? t(`errors.${tx.failureCode}`) : (tx.failureReason ?? '')"
        />

        <dl class="divide-y divide-default rounded-lg ring-1 ring-default">
          <div class="flex items-center justify-between gap-4 px-4 py-3 text-sm">
            <dt class="text-muted">{{ t('fields.reference') }}</dt>
            <dd class="flex items-center gap-1 font-mono text-highlighted">
              {{ tx.referenceNo }}
              <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-copy" :aria-label="t('common.copy')" @click="copyRef(tx.referenceNo)" />
            </dd>
          </div>
          <div v-for="p in parties" :key="p.label" class="flex items-start justify-between gap-4 px-4 py-3 text-sm">
            <dt class="text-muted">{{ p.label }}</dt>
            <dd class="text-right">
              <p v-if="p.party" class="font-medium text-highlighted">{{ p.party.ownerName }}</p>
              <p v-if="p.party" class="tabular font-mono text-xs text-muted">{{ formatIban(p.party.accountNumber) }}</p>
              <p v-else class="font-mono text-xs text-muted">{{ p.id }}</p>
            </dd>
          </div>
          <div v-if="tx.description" class="flex justify-between gap-4 px-4 py-3 text-sm">
            <dt class="text-muted">{{ t('fields.description') }}</dt>
            <dd class="text-right text-highlighted">{{ tx.description }}</dd>
          </div>
          <div class="flex justify-between gap-4 px-4 py-3 text-sm">
            <dt class="text-muted">{{ t('fields.date') }}</dt>
            <dd class="text-highlighted">{{ formatDate(tx.createdAt, locale) }}</dd>
          </div>
        </dl>

        <div v-if="tx.entries.length" class="space-y-2">
          <h3 class="text-sm font-medium text-highlighted">{{ t('tx.entries') }}</h3>
          <ul class="divide-y divide-default rounded-lg ring-1 ring-default">
            <li v-for="e in tx.entries" :key="e.accountId + e.direction" class="flex items-center justify-between gap-4 px-4 py-3 text-sm">
              <div>
                <p :class="e.direction === 'CREDIT' ? 'text-success' : 'text-error'" class="font-medium">
                  {{ e.direction === 'CREDIT' ? t('tx.credit') : t('tx.debit') }}
                </p>
                <p class="font-mono text-xs text-muted">{{ e.accountId.slice(0, 8) }}…</p>
              </div>
              <div class="text-right">
                <p class="tabular font-medium text-highlighted">
                  {{ e.direction === 'CREDIT' ? '+' : '−' }}{{ formatMoney(e.amount, tx.currency, locale) }}
                </p>
                <p class="tabular text-xs text-muted">{{ t('fields.balanceAfter') }}: {{ formatMoney(e.balanceAfter, tx.currency, locale) }}</p>
              </div>
            </li>
          </ul>
        </div>
      </template>
    </template>
  </USlideover>
</template>
