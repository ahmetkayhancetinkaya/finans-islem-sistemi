<script setup lang="ts">
import * as uiLocales from '@nuxt/ui/locale';

const { locale, t } = useI18n();

// Nuxt UI bileşenlerinin kendi metinleri (tarih seçici, tablo vb.) de seçili dilde olsun
const uiLocale = computed(() => uiLocales[locale.value as 'tr' | 'en']);

useHead({
  htmlAttrs: { lang: locale },
  titleTemplate: (title) => (title ? `${title} · ${t('app.name')}` : t('app.name')),
});
</script>

<template>
  <UApp :locale="uiLocale">
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
  </UApp>
</template>
