<script setup lang="ts">
defineProps<{ title: string }>();
const { t } = useI18n();
const flow = useRequestFlow();
const isDesktop = useIsDesktop();
</script>

<template>
  <UDashboardNavbar :title="title">
    <template #leading>
      <UDashboardSidebarCollapse />
    </template>
    <template #right>
      <UTooltip v-if="isDesktop && flow.enabled.value" :text="t('flow.toggle')">
        <UButton
          color="neutral"
          :variant="flow.open.value ? 'soft' : 'ghost'"
          icon="i-lucide-workflow"
          :aria-label="t('flow.toggle')"
          :aria-pressed="flow.open.value"
          @click="flow.open.value = !flow.open.value"
        />
      </UTooltip>
      <LocaleSwitcher />
      <UColorModeButton />
    </template>
  </UDashboardNavbar>
</template>
