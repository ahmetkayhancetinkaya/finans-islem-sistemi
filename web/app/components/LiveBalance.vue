<script setup lang="ts">
/**
 * Hesabın güncel bakiyesi (GET /accounts/{id}/balance). Sayfadaki bakiye sayfa açıldığı andaki
 * değerdir; "Yenile" ile o anki bakiye ve okunduğu zaman (asOf) gösterilir.
 */
interface Balance {
  accountId: string;
  balance: string;
  currency: string;
  asOf: string;
}

const props = defineProps<{ accountId: string; balance: string; currency: string }>();
const emit = defineEmits<{ refreshed: [balance: string] }>();

const { t, te, locale } = useI18n();
const api = useApi('components/LiveBalance.vue');
const toast = useToast();

const current = ref<Balance | null>(null);
const loading = ref(false);
watch(() => props.accountId, () => (current.value = null));

async function refresh() {
  loading.value = true;
  try {
    current.value = await api<Balance>(`/accounts/${props.accountId}/balance`);
    emit('refreshed', current.value.balance);
  } catch (e) {
    toast.add({ title: apiErrorMessage(e, t, te), color: 'error', icon: 'i-lucide-circle-alert' });
  } finally {
    loading.value = false;
  }
}

const shown = computed(() => current.value?.balance ?? props.balance);
const asOf = computed(() =>
  current.value ? new Date(current.value.asOf).toLocaleTimeString(locale.value, { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : null,
);
</script>

<template>
  <div>
    <div class="flex items-center gap-1">
      <p class="tabular text-2xl font-semibold text-highlighted">{{ formatMoney(shown, currency, locale) }}</p>
      <UButton
        color="neutral"
        variant="ghost"
        size="xs"
        icon="i-lucide-refresh-cw"
        :loading="loading"
        :aria-label="t('balance.refresh')"
        @click="refresh"
      />
    </div>
    <p v-if="asOf" class="text-xs text-muted">{{ t('balance.asOf', { time: asOf }) }}</p>
  </div>
</template>
