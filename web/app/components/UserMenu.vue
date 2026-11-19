<script setup lang="ts">
defineProps<{ collapsed?: boolean }>();

const { t } = useI18n();
const { user, logout } = useAuth();

const displayName = computed(() => {
  const c = user.value?.customer;
  return c ? `${c.firstName} ${c.lastName}` : (user.value?.email ?? '');
});
const initials = computed(() =>
  displayName.value
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toLocaleUpperCase('tr'))
    .join(''),
);

const items = computed(() => [
  [
    {
      type: 'label' as const,
      label: user.value?.email,
      description: user.value ? t(`roles.${user.value.role}`) : undefined,
    },
  ],
  [{ label: t('common.logout'), icon: 'i-lucide-log-out', color: 'error' as const, onSelect: logout }],
]);
</script>

<template>
  <UDropdownMenu :items="items" :content="{ align: 'center', collisionPadding: 12 }" class="w-full">
    <UButton
      color="neutral"
      variant="ghost"
      block
      :square="collapsed"
      :label="collapsed ? undefined : displayName"
      :avatar="{ text: initials, size: 'sm' }"
      trailing-icon="i-lucide-chevrons-up-down"
      class="data-[state=open]:bg-elevated"
      :ui="{ trailingIcon: 'text-dimmed', label: 'truncate' }"
    />
  </UDropdownMenu>
</template>
