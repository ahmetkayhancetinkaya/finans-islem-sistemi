<script setup lang="ts">
/**
 * İstek akışı paneli: sol tarafta, sayfa içeriğiyle aynı düzlemde (üstüne binmez, içeriği iter).
 * Her tıklama/sayfa yüklemesi bir kart; kartın içinde her isteğin uçtan uca akışı.
 */
const { t } = useI18n();
const flow = useRequestFlow();
const openCards = ref(new Set<number>());

/** En yeni etkileşim kendiliğinden açık gelir */
watch(
  () => flow.interactions.value[0]?.id,
  (id) => {
    if (id) openCards.value = new Set([id, ...openCards.value]);
  },
  { immediate: true },
);

function toggle(id: number) {
  const next = new Set(openCards.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  openCards.value = next;
}

/** İstek başlatmayan tıklamalar (ör. bir onay penceresini açan düğme) en yenisi dışında gizlenir */
const visible = computed(() => flow.interactions.value.filter((item, index) => index === 0 || item.requests.length > 0));

const time = (at: number) =>
  new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
</script>

<template>
  <UDashboardPanel
    id="request-flow"
    data-flow-panel
    resizable
    :default-size="26"
    :min-size="20"
    :max-size="45"
    class="border-e border-default bg-elevated/20"
  >
    <template #header>
      <UDashboardNavbar :title="t('flow.title')" icon="i-lucide-workflow" :toggle="false">
        <template #right>
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            icon="i-lucide-trash-2"
            :label="t('flow.clear')"
            :disabled="!flow.interactions.value.length"
            @click="flow.clear()"
          />
          <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="t('flow.close')" @click="flow.open.value = false" />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div v-if="!flow.interactions.value.length" class="flex flex-col items-center gap-3 px-4 py-10 text-center">
        <UIcon name="i-lucide-mouse-pointer-click" class="size-8 text-dimmed" />
        <p class="text-sm text-muted">{{ t('flow.empty') }}</p>
      </div>

      <div v-else class="space-y-2">
        <section
          v-for="item in visible"
          :key="item.id"
          class="rounded-lg ring-1 ring-default"
          :class="openCards.has(item.id) ? 'bg-default' : 'bg-transparent'"
        >
          <button type="button" class="flex w-full items-center gap-2 px-3 py-2 text-left" @click="toggle(item.id)">
            <UIcon
              :name="item.kind === 'click' ? 'i-lucide-mouse-pointer-click' : 'i-lucide-file-text'"
              class="size-4 shrink-0"
              :class="item.kind === 'click' ? 'text-primary' : 'text-muted'"
            />
            <div class="min-w-0 flex-1">
              <p class="truncate text-xs font-medium text-highlighted">
                {{ item.kind === 'click' ? t('flow.click', { label: item.label }) : t('flow.navigation', { page: item.page }) }}
              </p>
              <p class="truncate text-[11px] text-muted">
                {{ time(item.at) }} · {{ item.page }} · {{ t('flow.requests', { count: item.requests.length }) }}
              </p>
            </div>
            <UIcon name="i-lucide-chevron-down" class="size-4 shrink-0 text-dimmed transition" :class="openCards.has(item.id) ? 'rotate-180' : ''" />
          </button>

          <div v-if="openCards.has(item.id)" class="space-y-3 border-t border-default px-1.5 py-2">
            <div v-for="req in item.requests" :key="req.id" class="space-y-1">
              <p class="px-1.5 font-mono text-[11px] font-semibold text-highlighted">
                {{ req.method }} {{ req.url.replace('/api/v1', '') }}
              </p>
              <FlowRequestTimeline :request="req" />
            </div>
          </div>
        </section>
      </div>
    </template>
  </UDashboardPanel>
</template>
