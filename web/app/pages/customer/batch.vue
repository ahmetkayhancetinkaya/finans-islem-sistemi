<script setup lang="ts">
/** Müşteri: kendi hesabından birden fazla alıcıya toplu ödeme. */
definePageMeta({ layout: 'dashboard' });
const { t } = useI18n();
useHead({ title: () => t('batch.title') });
</script>

<template>
  <UDashboardPanel id="customer-batch">
    <template #header>
      <PageNavbar :title="t('batch.title')" />
    </template>
    <template #body>
      <BatchTransferForm mode="customer" />
    </template>
  </UDashboardPanel>
</template>
