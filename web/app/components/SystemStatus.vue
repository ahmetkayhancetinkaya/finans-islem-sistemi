<script setup lang="ts">
/**
 * Sistem durumu (GET /health): veritabanı ve Redis ayakta mı? 30 saniyede bir yenilenir.
 * Bir bağımlılık çalışmıyorsa API 503 döner; gövdede hangisinin düştüğü yine yazar.
 */
interface HealthReport {
  status: 'ok' | 'error';
  checks: Record<string, 'up' | 'down'>;
  timestamp: string;
}

const { t, locale } = useI18n();
const api = useApi('components/SystemStatus.vue');
const report = ref<HealthReport | null>(null);
const failed = ref(false);

async function check() {
  try {
    report.value = await api<HealthReport>('/health');
    failed.value = false;
  } catch (e) {
    const body = (e as { data?: HealthReport }).data;
    report.value = body?.checks ? body : null;
    failed.value = !body?.checks;
  }
}

let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  void check();
  timer = setInterval(check, 30_000);
});
onBeforeUnmount(() => clearInterval(timer));

const services = computed(() =>
  Object.entries(report.value?.checks ?? {}).map(([name, state]) => ({ name, up: state === 'up' })),
);
const time = computed(() =>
  report.value ? new Date(report.value.timestamp).toLocaleTimeString(locale.value, { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '',
);
</script>

<template>
  <UCard :ui="{ body: 'flex flex-wrap items-center justify-between gap-3' }">
    <div class="flex items-center gap-2">
      <span class="relative flex size-2.5">
        <span class="absolute inline-flex size-full animate-ping rounded-full opacity-60" :class="report?.status === 'ok' ? 'bg-success' : 'bg-error'" />
        <span class="relative inline-flex size-2.5 rounded-full" :class="report?.status === 'ok' ? 'bg-success' : 'bg-error'" />
      </span>
      <span class="text-sm font-medium text-highlighted">
        {{ failed ? t('system.unreachable') : report?.status === 'ok' ? t('system.ok') : report ? t('system.degraded') : t('system.checking') }}
      </span>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <UBadge
        v-for="s in services"
        :key="s.name"
        :label="`${t(`system.services.${s.name}`)}: ${s.up ? t('system.up') : t('system.down')}`"
        :color="s.up ? 'success' : 'error'"
        variant="subtle"
        size="sm"
      />
      <span v-if="time" class="text-xs text-muted">{{ t('system.checkedAt', { time }) }}</span>
      <UButton color="neutral" variant="ghost" size="xs" icon="i-lucide-refresh-cw" :aria-label="t('common.retry')" @click="check" />
    </div>
  </UCard>
</template>
