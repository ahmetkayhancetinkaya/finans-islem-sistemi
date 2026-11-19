<script setup lang="ts">
const { t } = useI18n();

const features = computed(() => [
  { icon: 'i-lucide-shield-check', text: t('auth.features.secure') },
  { icon: 'i-lucide-arrow-left-right', text: t('auth.features.instant') },
  { icon: 'i-lucide-chart-column', text: t('auth.features.reports') },
]);
</script>

<template>
  <div class="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
    <!-- Sol: marka paneli (geniş ekranlarda) -->
    <aside
      class="relative hidden overflow-hidden bg-gradient-to-br from-emerald-700 via-emerald-800 to-teal-950 p-12 text-white lg:flex lg:flex-col lg:justify-between"
    >
      <div
        aria-hidden="true"
        class="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:linear-gradient(white_1px,transparent_1px),linear-gradient(90deg,white_1px,transparent_1px)] [background-size:40px_40px]"
      />
      <div aria-hidden="true" class="absolute -right-32 -top-32 size-96 rounded-full bg-emerald-400/20 blur-3xl" />

      <AppLogo inverted class="relative" />

      <div class="relative max-w-md space-y-8">
        <h1 class="text-4xl font-semibold leading-tight tracking-tight">{{ t('app.tagline') }}</h1>

        <!-- Dekoratif hesap kartı -->
        <div class="rounded-2xl bg-white/10 p-6 ring-1 ring-white/20 backdrop-blur-sm">
          <div class="flex items-center justify-between text-sm text-white/70">
            <span>{{ t('customer.home.balance') }}</span>
            <UIcon name="i-lucide-wifi" class="size-5 rotate-90" />
          </div>
          <p class="tabular mt-2 text-3xl font-semibold">₺ 48.250,75</p>
          <p class="tabular mt-6 font-mono text-sm tracking-wider text-white/80">TR12 9999 9000 0000 4812 3301 75</p>
        </div>

        <ul class="space-y-4">
          <li v-for="f in features" :key="f.icon" class="flex gap-3 text-sm text-white/85">
            <UIcon :name="f.icon" class="mt-0.5 size-5 shrink-0 text-emerald-300" />
            <span>{{ f.text }}</span>
          </li>
        </ul>
      </div>

      <p class="relative text-xs text-white/60">© {{ new Date().getFullYear() }} {{ t('app.name') }}</p>
    </aside>

    <!-- Sağ: form -->
    <main class="flex flex-col">
      <header class="flex items-center justify-between gap-2 p-4 sm:p-6">
        <AppLogo class="lg:invisible" />
        <div class="flex items-center gap-1">
          <LocaleSwitcher />
          <UColorModeButton />
        </div>
      </header>
      <div class="flex flex-1 items-center justify-center px-4 pb-12 sm:px-6">
        <div class="w-full max-w-md">
          <slot />
        </div>
      </div>
    </main>
  </div>
</template>
