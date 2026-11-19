<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui';

const { t } = useI18n();
const { user } = useAuth();
const route = useRoute();
const flow = useRequestFlow();
/** İstek akışı paneli sadece masaüstünde (1024px+); mobilde hiç oluşturulmaz */
const isDesktop = useIsDesktop();

/** Menü kullanıcının rolüne göre: çalışan paneli veya müşteri uygulaması */
const items = computed<NavigationMenuItem[]>(() => {
  if (user.value?.role === 'EMPLOYEE') {
    return [
      { label: t('nav.dashboard'), icon: 'i-lucide-layout-dashboard', to: '/staff', exact: true },
      { label: t('nav.customers'), icon: 'i-lucide-users', to: '/staff/customers' },
      { label: t('nav.transactions'), icon: 'i-lucide-arrow-left-right', to: '/staff/transactions' },
      { label: t('nav.batch'), icon: 'i-lucide-list-checks', to: '/staff/batch' },
      { label: t('nav.reports'), icon: 'i-lucide-chart-column', to: '/staff/reports' },
    ];
  }
  return [
    { label: t('nav.myAccounts'), icon: 'i-lucide-wallet', to: '/customer', exact: true },
    { label: t('nav.transfer'), icon: 'i-lucide-send', to: '/customer/transfer' },
    { label: t('nav.batch'), icon: 'i-lucide-list-checks', to: '/customer/batch' },
    { label: t('nav.cash'), icon: 'i-lucide-banknote', to: '/customer/cash' },
    { label: t('nav.history'), icon: 'i-lucide-receipt-text', to: '/customer/history', active: route.path.startsWith('/customer/accounts') },
  ];
});
</script>

<template>
  <UDashboardGroup unit="rem">
    <UDashboardSidebar
      collapsible
      resizable
      class="bg-elevated/25"
      :ui="{ footer: 'lg:border-t lg:border-default' }"
    >
      <template #header="{ collapsed }">
        <AppLogo :collapsed="collapsed" />
      </template>

      <template #default="{ collapsed }">
        <p v-if="!collapsed && user" class="px-2.5 pb-1 text-xs font-medium uppercase text-dimmed">
          {{ t(`roles.${user.role}`) }}
        </p>
        <UNavigationMenu :collapsed="collapsed" :items="items" orientation="vertical" />
      </template>

      <template #footer="{ collapsed }">
        <UserMenu :collapsed="collapsed" />
      </template>
    </UDashboardSidebar>

    <!-- Sayfa ile aynı düzlemde (üstüne binmez): içeriği sağa iter -->
    <FlowRequestFlowPanel v-if="isDesktop && flow.enabled.value && flow.open.value" />

    <slot />
  </UDashboardGroup>
</template>
