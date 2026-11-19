<script setup lang="ts">
const model = defineModel<string>({ default: '' });
defineProps<{ autocomplete?: string }>();
const { t } = useI18n();
const visible = ref(false);
</script>

<template>
  <UInput
    v-model="model"
    :type="visible ? 'text' : 'password'"
    icon="i-lucide-lock"
    :autocomplete="autocomplete ?? 'current-password'"
    class="w-full"
    :ui="{ trailing: 'pe-1' }"
  >
    <template #trailing>
      <UButton
        color="neutral"
        variant="link"
        size="sm"
        :icon="visible ? 'i-lucide-eye-off' : 'i-lucide-eye'"
        :aria-label="visible ? t('auth.fields.hidePassword') : t('auth.fields.showPassword')"
        :aria-pressed="visible"
        @click="visible = !visible"
      />
    </template>
  </UInput>
</template>
