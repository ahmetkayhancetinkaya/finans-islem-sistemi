<script setup lang="ts">
/**
 * Akıştaki tek bir adım: katman rozeti, ad, süre ve şelale çubuğu. Tıklanınca ayrıntılar açılır.
 */
export type FlowLayer =
  | 'frontend'
  | 'network'
  | 'http'
  | 'redis'
  | 'guard'
  | 'validation'
  | 'controller'
  | 'service'
  | 'orm'
  | 'db'
  | 'filter'
  | 'response';

const props = defineProps<{
  layer: FlowLayer;
  title: string;
  subtitle?: string;
  depth?: number;
  durationMs?: number;
  /** Şelale çubuğu: toplam süreye göre yüzde olarak başlangıç ve genişlik */
  bar?: { left: number; width: number };
  status?: 'ok' | 'error';
  expandable?: boolean;
  /** Açılınca en üstte gösterilen "ne oluyor?" açıklaması */
  description?: string;
}>();

const { t } = useI18n();
const open = ref(false);

const LAYER_STYLE: Record<FlowLayer, { icon: string; dot: string; bar: string }> = {
  frontend: { icon: 'i-lucide-monitor', dot: 'bg-sky-500', bar: 'bg-sky-500/70' },
  network: { icon: 'i-lucide-network', dot: 'bg-zinc-400', bar: 'bg-zinc-400/70' },
  http: { icon: 'i-lucide-globe', dot: 'bg-violet-500', bar: 'bg-violet-500/60' },
  redis: { icon: 'i-lucide-database-zap', dot: 'bg-rose-500', bar: 'bg-rose-500/70' },
  guard: { icon: 'i-lucide-shield-check', dot: 'bg-amber-500', bar: 'bg-amber-500/70' },
  validation: { icon: 'i-lucide-list-checks', dot: 'bg-orange-500', bar: 'bg-orange-500/70' },
  controller: { icon: 'i-lucide-route', dot: 'bg-indigo-500', bar: 'bg-indigo-500/70' },
  service: { icon: 'i-lucide-cog', dot: 'bg-blue-500', bar: 'bg-blue-500/70' },
  orm: { icon: 'i-lucide-layers', dot: 'bg-teal-500', bar: 'bg-teal-500/70' },
  db: { icon: 'i-lucide-database', dot: 'bg-emerald-500', bar: 'bg-emerald-500/80' },
  filter: { icon: 'i-lucide-octagon-alert', dot: 'bg-red-500', bar: 'bg-red-500/70' },
  response: { icon: 'i-lucide-corner-down-left', dot: 'bg-lime-500', bar: 'bg-lime-500/70' },
};
const style = computed(() => LAYER_STYLE[props.layer]);
</script>

<template>
  <div class="group" :style="{ paddingInlineStart: `${(depth ?? 0) * 12}px` }">
    <button
      type="button"
      class="flex w-full items-start gap-2 rounded-md px-1.5 py-1 text-left transition"
      :class="expandable ? 'hover:bg-elevated/70' : 'cursor-default'"
      :aria-expanded="expandable ? open : undefined"
      @click="expandable && (open = !open)"
    >
      <span class="relative mt-1 flex size-4 shrink-0 items-center justify-center">
        <span class="absolute size-2 rounded-full" :class="status === 'error' ? 'bg-error' : style.dot" />
      </span>
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-1.5">
          <span class="shrink-0 rounded px-1 py-px text-[10px] font-semibold uppercase tracking-wide text-muted ring-1 ring-default">
            {{ t(`flow.layers.${layer}`) }}
          </span>
          <span class="truncate text-xs font-medium" :class="status === 'error' ? 'text-error' : 'text-highlighted'">
            {{ title }}
          </span>
          <span v-if="durationMs !== undefined" class="tabular ms-auto shrink-0 text-[11px] text-muted">
            {{ durationMs < 10 ? durationMs.toFixed(1) : Math.round(durationMs) }} ms
          </span>
          <UIcon v-if="expandable" name="i-lucide-chevron-down" class="size-3.5 shrink-0 text-dimmed transition" :class="open ? 'rotate-180' : ''" />
        </div>
        <p v-if="subtitle" class="truncate text-[11px] text-muted">{{ subtitle }}</p>
        <div v-if="bar" class="relative mt-1 h-1 rounded-full bg-elevated">
          <div
            class="absolute h-full rounded-full"
            :class="status === 'error' ? 'bg-error/70' : style.bar"
            :style="{ left: `${bar.left}%`, width: `${bar.width}%` }"
          />
        </div>
      </div>
    </button>
    <div v-if="open" class="mb-2 ms-7 mt-1 space-y-2 text-[11px]">
      <div v-if="description" class="flex gap-1.5 rounded-md bg-primary/5 p-2 text-default ring-1 ring-primary/15">
        <UIcon name="i-lucide-info" class="mt-px size-3.5 shrink-0 text-primary" />
        <p class="leading-relaxed">{{ description }}</p>
      </div>
      <slot />
    </div>
  </div>
</template>
