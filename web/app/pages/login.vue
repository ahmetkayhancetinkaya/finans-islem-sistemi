<script setup lang="ts">
import { z } from 'zod';
import type { Role } from '~/types';

definePageMeta({ layout: 'auth' });

const { t, te } = useI18n();
const route = useRoute();
const router = useRouter();
const auth = useAuth();

useHead({ title: () => t('auth.login.title') });

/** ?as=staff ile çalışan sekmesi açık gelir; kayıt ve giriş arasında geçerken seçim korunur */
const role = ref<Role>(route.query.as === 'staff' ? 'EMPLOYEE' : 'CUSTOMER');
const form = useTemplateRef('form');
/** Form en az bir kez gönderilmeye çalışıldı mı (öncesinde alan hataları gösterilmez) */
const attempted = ref(false);
watch(role, (r) => {
  error.value = null;
  mismatch.value = null;
  // Sekme değişince önceki doğrulama hataları da temizlenir
  attempted.value = false;
  form.value?.clear();
  router.replace({ query: { ...route.query, as: r === 'EMPLOYEE' ? 'staff' : undefined } });
});

const schema = computed(() =>
  z.object({
    // Boş alan "zorunlu", dolu ama hatalı alan "geçerli e-posta girin" uyarısı verir
    email: z.string().trim().min(1, t('validation.required')).pipe(z.email(t('validation.email'))),
    password: z.string().min(1, t('validation.required')),
  }),
);
const state = reactive({ email: '', password: '' });
const loading = ref(false);
const error = ref<string | null>(route.query.expired ? t('errors.UNAUTHENTICATED') : null);
const mismatch = ref<Role | null>(null);

/** Sadece site içi adreslere yönlendir (açık yönlendirme / open redirect açığına karşı) */
function safeRedirect(value: unknown): string | null {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : null;
}

async function onSubmit() {
  loading.value = true;
  error.value = null;
  mismatch.value = null;
  try {
    await auth.login({ ...state, role: role.value });
    await navigateTo(safeRedirect(route.query.redirect) ?? auth.homePath.value);
  } catch (e) {
    error.value = apiErrorMessage(e, t, te);
    mismatch.value = roleMismatchTarget(e);
  } finally {
    loading.value = false;
  }
}

/** Projeyi inceleyenler için demo hesapları (npm run db:seed ile oluşur) */
const DEMO: Record<Role, string> = {
  CUSTOMER: 'ayse.yilmaz@demo.bank',
  EMPLOYEE: 'calisan@demo.bank',
};
function fillDemo() {
  state.email = DEMO[role.value];
  state.password = 'Demo1234';
  // Kodla doldurulan alanlar yeniden doğrulanmaz: eski hatalar ekranda kalmasın
  form.value?.clear();
}
</script>

<template>
  <div class="space-y-6">
    <div class="space-y-1.5">
      <h1 class="text-2xl font-semibold text-highlighted">{{ t('auth.login.title') }}</h1>
      <p class="text-sm text-muted">{{ t('auth.login.subtitle') }}</p>
    </div>

    <PortalSwitch v-model="role" />

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      :description="error"
      :actions="
        mismatch
          ? [{ label: t(mismatch === 'EMPLOYEE' ? 'portal.employee' : 'portal.customer'), color: 'error', variant: 'outline', onClick: () => (role = mismatch!) }]
          : undefined
      "
    />

    <!--
      Odak kaybında (blur) doğrulama yapılmaz: e-posta alanı otomatik odaklı olduğu için
      "Müşteri / Banka çalışanı" sekmesine tıklamak bile boş alan hatası gösteriyordu.
      İlk gönderime kadar hiç hata gösterilmez; hatalı bir gönderimden sonra alanlar yazılırken
      yeniden doğrulanır, düzeltilen alanın hatası kendiliğinden kalkar.
    -->
    <UForm
      ref="form"
      :schema="schema"
      :state="state"
      :validate-on="attempted ? ['input', 'change'] : []"
      novalidate
      class="space-y-4"
      @submit="onSubmit"
      @error="attempted = true"
    >
      <UFormField :label="t('auth.fields.email')" name="email">
        <UInput
          v-model="state.email"
          type="email"
          icon="i-lucide-mail"
          autocomplete="username"
          class="w-full"
          autofocus
        />
      </UFormField>

      <UFormField :label="t('auth.fields.password')" name="password">
        <PasswordInput v-model="state.password" />
      </UFormField>

      <UButton type="submit" block size="lg" :loading="loading" :label="t('auth.login.submit')" />
    </UForm>

    <div class="flex items-center justify-between gap-3 rounded-lg border border-dashed border-default p-3 text-sm">
      <div class="min-w-0">
        <p class="font-medium text-highlighted">{{ t('auth.login.demoTitle') }}</p>
        <p class="truncate text-muted">{{ DEMO[role] }} · Demo1234</p>
      </div>
      <UButton color="neutral" variant="soft" size="sm" icon="i-lucide-wand-sparkles" :label="t('auth.login.demoFill')" @click="fillDemo" />
    </div>

    <p class="text-center text-sm text-muted">
      {{ t('auth.login.noAccount') }}
      <ULink :to="{ path: '/register', query: role === 'EMPLOYEE' ? { as: 'staff' } : {} }" class="font-medium text-primary">
        {{ t('auth.login.toRegister') }}
      </ULink>
    </p>
  </div>
</template>
