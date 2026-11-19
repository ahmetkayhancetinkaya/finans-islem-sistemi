<script setup lang="ts">
import type { TransactionType } from '~/types';

const props = defineProps<{ type: TransactionType; direction?: 'IN' | 'OUT' }>();
const { t } = useI18n();

const icon = computed(() => {
  if (props.type === 'DEPOSIT') return 'i-lucide-arrow-down-to-line';
  if (props.type === 'WITHDRAWAL') return 'i-lucide-arrow-up-from-line';
  if (props.direction === 'IN') return 'i-lucide-arrow-down-left';
  if (props.direction === 'OUT') return 'i-lucide-arrow-up-right';
  return 'i-lucide-arrow-left-right';
});
</script>

<template>
  <span class="inline-flex items-center gap-1.5 text-sm">
    <UIcon :name="icon" class="size-4 shrink-0 text-muted" />
    {{ t(`tx.type.${type}`) }}
  </span>
</template>
