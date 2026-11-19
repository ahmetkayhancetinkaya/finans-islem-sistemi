<script setup lang="ts">
import type { Role } from '~/types';

/**
 * Giriş ve kayıt ekranlarındaki "Müşteri / Banka çalışanı" seçimi.
 * Tek site, iki taraf: seçim backend'e de gönderilir (girişte rol eşleşmesi kontrol edilir).
 */
const role = defineModel<Role>({ required: true });
const { t } = useI18n();

const items = computed(() => [
  { label: t('portal.customer'), value: 'CUSTOMER', icon: 'i-lucide-user-round' },
  { label: t('portal.employee'), value: 'EMPLOYEE', icon: 'i-lucide-briefcase-business' },
]);
</script>

<template>
  <div class="space-y-2">
    <UTabs
      v-model="role"
      :items="items"
      :content="false"
      color="primary"
      size="md"
      class="w-full"
      :ui="{ list: 'w-full', trigger: 'flex-1' }"
    />
    <p class="text-center text-xs text-muted">
      {{ role === 'EMPLOYEE' ? t('portal.employeeHint') : t('portal.customerHint') }}
    </p>
  </div>
</template>
