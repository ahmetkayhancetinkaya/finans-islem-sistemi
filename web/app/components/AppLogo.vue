<script setup lang="ts">
defineProps<{ collapsed?: boolean; inverted?: boolean }>();
const { t } = useI18n();
</script>

<template>
  <NuxtLink to="/" class="flex items-center gap-2.5 font-semibold">
    <span
      class="grid size-8 shrink-0 place-items-center rounded-lg"
      :class="inverted ? 'bg-white/15 text-white ring-1 ring-white/25' : 'bg-primary text-inverted'"
    >
      <UIcon name="i-lucide-landmark" class="size-4.5" />
    </span>
    <span v-if="!collapsed" class="truncate" :class="inverted ? 'text-white' : 'text-highlighted'">
      {{ t('app.name') }}
    </span>
  </NuxtLink>
</template>
