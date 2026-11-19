<script setup lang="ts">
// Menüdeki "Hesap hareketleri": ilk hesabın ekstresine yönlendirir (sayfada hesap seçilebilir).
definePageMeta({ layout: 'dashboard' });

const { data: accounts } = await useMyAccounts();
const first = accounts.value?.[0];
await navigateTo(first ? `/customer/accounts/${first.id}` : '/customer', { replace: true });
</script>

<template>
  <div />
</template>
