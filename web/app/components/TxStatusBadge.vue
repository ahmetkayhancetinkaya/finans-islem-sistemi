<script setup lang="ts">
import type { TransactionStatus } from '~/types';

const props = defineProps<{ status: TransactionStatus }>();
const { t } = useI18n();

const color = computed(() =>
  props.status === 'SUCCESS' ? 'success' : props.status === 'FAILED' ? 'error' : 'warning',
);
</script>

<template>
  <UBadge :label="t(`tx.status.${status}`)" :color="color" variant="subtle" size="sm" />
</template>
