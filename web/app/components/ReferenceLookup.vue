<script setup lang="ts">
import type { Transaction } from '~/types';

/**
 * İşlem numarasıyla doğrudan sorgulama (GET /transactions/reference/{no}), ör. müşterinin
 * telefonda verdiği "TRX-20261118-8F3K2Q9ZLM". Bulunan işlem detay panelinde açılır.
 * Müşteri sadece kendisini ilgilendiren işlemleri bulabilir (diğerleri 404).
 */
const { t, te } = useI18n();
const api = useApi('components/ReferenceLookup.vue');

const value = ref('');
const loading = ref(false);
const error = ref<string | null>(null);
const foundId = ref<string | null>(null);
const open = ref(false);

async function lookup() {
  const ref = value.value.trim().toUpperCase();
  if (!ref) return;
  loading.value = true;
  error.value = null;
  try {
    const tx = await api<Transaction>(`/transactions/reference/${encodeURIComponent(ref)}`);
    foundId.value = tx.id;
    open.value = true;
  } catch (e) {
    error.value = apiErrorMessage(e, t, te);
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div>
    <form class="flex gap-2" @submit.prevent="lookup">
      <UInput
        v-model="value"
        icon="i-lucide-hash"
        :placeholder="t('reference.placeholder')"
        :aria-label="t('reference.label')"
        class="tabular w-64 font-mono"
        @update:model-value="error = null"
      />
      <UButton type="submit" color="neutral" variant="soft" :loading="loading" :label="t('reference.find')" />
    </form>
    <p v-if="error" class="mt-1 text-xs text-error">{{ error }}</p>
    <TransactionDetailSlideover v-model:open="open" :transaction-id="foundId" />
  </div>
</template>
