<script setup lang="ts">
import type { AccountLookup } from '~/types';

/**
 * IBAN yazıp hesabı sorgulayan alan. Bulunan hesabın sahibi ve para birimi gösterilir;
 * böylece kullanıcı parayı doğru kişiye gönderdiğini işlemden önce görür.
 */
const props = defineProps<{ label: string }>();
const account = defineModel<AccountLookup | null>({ default: null });

const { t, te } = useI18n();
const api = useApi('components/IbanLookup.vue');
const iban = ref('');
const loading = ref(false);
const error = ref<string | null>(null);

watch(iban, () => {
  if (account.value) account.value = null;
  error.value = null;
});

async function lookup() {
  const value = iban.value.replace(/\s+/g, '').toUpperCase();
  if (!value) return;
  loading.value = true;
  error.value = null;
  try {
    account.value = await api<AccountLookup>('/accounts/lookup', { query: { accountNumber: value } });
  } catch (e) {
    error.value = apiErrorMessage(e, t, te);
  } finally {
    loading.value = false;
  }
}

/**
 * Hesap sahibi: müşterinin kendi hesabıysa "Mehmet Kaya (Siz) · Birikim"; çalışan hesap adını
 * her zaman görür ("Mehmet Kaya · Birikim"); başkasının hesabında sadece maskeli ad.
 */
const ownerLabel = computed(() => {
  const a = account.value;
  if (!a) return '';
  if (a.isOwn) return partyLabel(a.ownerName, true, t('common.you'), a.accountName);
  return a.accountName ? `${a.ownerName} · ${a.accountName}` : a.ownerName;
});

/** Yazarken 4'erli gruplara ayır (okunabilirlik) */
function onInput(value: string | number) {
  iban.value = formatIban(String(value).replace(/\s+/g, '').toUpperCase().slice(0, 26));
}

/** Dışarıdan IBAN doldurup hemen sorgular (ör. "kendi hesaplarım" kısayolu) */
async function fill(value: string) {
  onInput(value);
  await nextTick();
  await lookup();
}

defineExpose({ reset: () => (iban.value = ''), fill });
</script>

<template>
  <UFormField :label="props.label" :error="error ?? undefined">
    <div class="flex gap-2">
      <UInput
        :model-value="iban"
        :placeholder="t('fields.ibanPlaceholder')"
        icon="i-lucide-landmark"
        class="tabular flex-1 font-mono"
        @update:model-value="onInput"
        @keydown.enter.prevent="lookup"
      />
      <UButton color="neutral" variant="soft" :loading="loading" :label="t('common.lookup')" @click="lookup" />
    </div>
  </UFormField>
  <div
    v-if="account"
    class="mt-2 flex items-center justify-between gap-3 rounded-lg bg-elevated/60 px-3 py-2 text-sm ring-1 ring-default"
  >
    <div class="flex min-w-0 items-center gap-2">
      <UIcon name="i-lucide-circle-check" class="size-4 shrink-0 text-success" />
      <span class="truncate font-medium text-highlighted">{{ ownerLabel }}</span>
    </div>
    <div class="flex shrink-0 items-center gap-1.5">
      <UBadge :label="account.currency" variant="subtle" size="sm" />
      <UBadge
        v-if="account.status"
        :label="t(`account.status.${account.status}`)"
        :color="account.status === 'ACTIVE' ? 'success' : 'warning'"
        variant="subtle"
        size="sm"
      />
    </div>
  </div>
</template>
