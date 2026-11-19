<script setup lang="ts">
import type { PeriodicReport } from '~/types';

/**
 * Dönemsel işlem hacmi grafiği (GET /reports/periodic). Her dönem için yatırma, çekme ve
 * transfer hacmi; boş dönemler backend'den sıfırla gelir, grafikte boşluk oluşmaz.
 */
const props = withDefaults(
  defineProps<{
    period?: 'daily' | 'weekly' | 'monthly';
    currency?: string;
    startDate?: string;
    endDate?: string;
    height?: string;
  }>(),
  { period: 'daily', currency: 'TRY', height: '300px' },
);

const { t, locale } = useI18n();
const api = useApi('components/PeriodicChart.vue');
const colorMode = useColorMode();

const { data, status } = useAsyncData(
  () => `periodic-${props.period}-${props.currency}-${props.startDate}-${props.endDate}`,
  () =>
    api<PeriodicReport>('/reports/periodic', {
      query: {
        period: props.period,
        currency: props.currency,
        startDate: props.startDate || undefined,
        endDate: props.endDate || undefined,
      },
    }),
  { watch: [() => props.period, () => props.currency, () => props.startDate, () => props.endDate] },
);

const option = computed(() => {
  const buckets = data.value?.series.find((s) => s.currency === props.currency)?.buckets ?? [];
  const dark = colorMode.value === 'dark';
  const muted = dark ? '#a1a1aa' : '#71717a';
  const grid = dark ? '#27272a' : '#e4e4e7';
  const dateFmt = new Intl.DateTimeFormat(locale.value === 'tr' ? 'tr-TR' : 'en-US', {
    day: props.period === 'monthly' ? undefined : 'numeric',
    month: 'short',
    year: props.period === 'monthly' ? '2-digit' : undefined,
  });
  const money = (v: number) => formatMoney(v, props.currency, locale.value);

  return {
    color: ['#10b981', '#f43f5e', '#6366f1'],
    grid: { left: 8, right: 8, top: 36, bottom: 8, containLabel: true },
    legend: { top: 0, left: 0, textStyle: { color: muted }, icon: 'roundRect', itemWidth: 10, itemHeight: 10 },
    tooltip: {
      trigger: 'axis',
      valueFormatter: (v: number) => money(v),
      backgroundColor: dark ? '#18181b' : '#fff',
      borderColor: grid,
      textStyle: { color: dark ? '#fafafa' : '#18181b' },
    },
    xAxis: {
      type: 'category',
      data: buckets.map((b) => dateFmt.format(new Date(b.periodStart))),
      axisLabel: { color: muted, hideOverlap: true },
      axisLine: { lineStyle: { color: grid } },
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value',
      axisLabel: {
        color: muted,
        formatter: (v: number) => new Intl.NumberFormat(locale.value, { notation: 'compact' }).format(v),
      },
      splitLine: { lineStyle: { color: grid } },
    },
    series: [
      { name: t('chart.deposit'), type: 'bar', barMaxWidth: 14, data: buckets.map((b) => Number(b.deposit.total)) },
      { name: t('chart.withdrawal'), type: 'bar', barMaxWidth: 14, data: buckets.map((b) => Number(b.withdrawal.total)) },
      { name: t('chart.transfer'), type: 'line', smooth: true, symbol: 'none', data: buckets.map((b) => Number(b.transfer.total)) },
    ],
  };
});
</script>

<template>
  <div :style="{ height }" class="relative">
    <USkeleton v-if="status === 'pending' && !data" class="absolute inset-0" />
    <ClientOnly>
      <VChart v-if="data" :option="option" autoresize class="size-full" />
    </ClientOnly>
  </div>
</template>
