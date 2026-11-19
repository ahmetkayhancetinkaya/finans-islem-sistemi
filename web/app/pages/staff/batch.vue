<script setup lang="ts">
/** Çalışan: herhangi bir hesaptan (ör. kurum hesabı) birden fazla alıcıya toplu ödeme (maaş vb.). */
definePageMeta({ layout: 'dashboard' });
const { t } = useI18n();
useHead({ title: () => t('batch.title') });
</script>

<template>
  <UDashboardPanel id="staff-batch">
    <template #header>
      <PageNavbar :title="t('batch.title')" />
    </template>
    <template #body>
      <BatchTransferForm mode="staff" />
    </template>
  </UDashboardPanel>
</template>
