<script setup lang="ts">
import { z } from 'zod';
import type { Role } from '~/types';

definePageMeta({ layout: 'auth' });

const { t, te } = useI18n();
const route = useRoute();
const router = useRouter();
const auth = useAuth();

useHead({ title: () => t('auth.register.title') });

const role = ref<Role>(route.query.as === 'staff' ? 'EMPLOYEE' : 'CUSTOMER');
/** Form en az bir kez gönderilmeye çalışıldı mı (öncesinde alan hataları gösterilmez) */
const attempted = ref(false);
watch(role, (r) => {
  error.value = null;
  attempted.value = false;
  router.replace({ query: { as: r === 'EMPLOYEE' ? 'staff' : undefined } });
});

/** Backend'deki kuralın aynısı: 8-128 karakter, en az bir harf ve bir rakam */
const PASSWORD_RULE = /^(?=.*\p{L})(?=.*\d).{8,128}$/u;

const schema = computed(() => {
  const password = z.string().regex(PASSWORD_RULE, t('validation.password'));
  const required = (max: number) =>
    z.string().trim().min(1, t('validation.required')).max(max, t('validation.max', { max }));
  const emailRule = z.string().trim().min(1, t('validation.required')).pipe(z.email(t('validation.email')));
  const confirm = <T extends { password: string; passwordConfirm: string }>(s: T) =>
    s.password === s.passwordConfirm;

  if (role.value === 'EMPLOYEE') {
    return z
      .object({
        email: emailRule,
        password,
        passwordConfirm: z.string(),
        inviteCode: required(128),
      })
      .refine(confirm, { message: t('validation.passwordMatch'), path: ['passwordConfirm'] });
  }
  return z
    .object({
      firstName: required(100),
      lastName: required(100),
      email: emailRule,
      phone: z
        .string()
        .regex(/^\+?[0-9]{10,15}$/, t('validation.phone'))
        .or(z.literal('')),
      password,
      passwordConfirm: z.string(),
    })
    .refine(confirm, { message: t('validation.passwordMatch'), path: ['passwordConfirm'] });
});

const state = reactive({
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  password: '',
  passwordConfirm: '',
  inviteCode: '',
});
const loading = ref(false);
const error = ref<string | null>(null);

async function onSubmit() {
  loading.value = true;
  error.value = null;
  try {
    if (role.value === 'EMPLOYEE') {
      await auth.registerEmployee({
        email: state.email,
        password: state.password,
        inviteCode: state.inviteCode,
      });
    } else {
      await auth.registerCustomer({
        firstName: state.firstName,
        lastName: state.lastName,
        email: state.email,
        phone: state.phone || undefined,
        password: state.password,
      });
    }
    await navigateTo(auth.homePath.value);
  } catch (e) {
    error.value = apiErrorMessage(e, t, te);
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div class="space-y-6">
    <div class="space-y-1.5">
      <h1 class="text-2xl font-semibold text-highlighted">{{ t('auth.register.title') }}</h1>
      <p class="text-sm text-muted">
        {{ role === 'EMPLOYEE' ? t('auth.register.employeeSubtitle') : t('auth.register.customerSubtitle') }}
      </p>
    </div>

    <PortalSwitch v-model="role" />

    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :description="error" />

    <!-- Giriş ekranıyla aynı kural: ilk gönderime kadar hata yok, sonra yazarken yeniden doğrulanır -->
    <UForm
      :key="role"
      :schema="schema"
      :state="state"
      :validate-on="attempted ? ['input', 'change'] : []"
      novalidate
      class="space-y-4"
      @submit="onSubmit"
      @error="attempted = true"
    >
      <div v-if="role === 'CUSTOMER'" class="grid gap-4 sm:grid-cols-2">
        <UFormField :label="t('auth.fields.firstName')" name="firstName">
          <UInput v-model="state.firstName" autocomplete="given-name" class="w-full" />
        </UFormField>
        <UFormField :label="t('auth.fields.lastName')" name="lastName">
          <UInput v-model="state.lastName" autocomplete="family-name" class="w-full" />
        </UFormField>
      </div>

      <UFormField :label="t('auth.fields.email')" name="email">
        <UInput v-model="state.email" type="email" icon="i-lucide-mail" autocomplete="email" class="w-full" />
      </UFormField>

      <UFormField v-if="role === 'CUSTOMER'" :label="t('auth.fields.phoneOptional')" name="phone">
        <UInput v-model="state.phone" type="tel" icon="i-lucide-phone" autocomplete="tel" placeholder="+905551112233" class="w-full" />
      </UFormField>

      <UFormField :label="t('auth.fields.password')" name="password" :hint="t('auth.hints.password')">
        <PasswordInput v-model="state.password" autocomplete="new-password" />
      </UFormField>

      <UFormField :label="t('auth.fields.passwordConfirm')" name="passwordConfirm">
        <PasswordInput v-model="state.passwordConfirm" autocomplete="new-password" />
      </UFormField>

      <UFormField
        v-if="role === 'EMPLOYEE'"
        :label="t('auth.fields.inviteCode')"
        name="inviteCode"
        :help="t('auth.hints.inviteCode')"
      >
        <UInput v-model="state.inviteCode" icon="i-lucide-key-round" autocomplete="off" class="w-full" />
      </UFormField>

      <UButton type="submit" block size="lg" :loading="loading" :label="t('auth.register.submit')" />
    </UForm>

    <p class="text-center text-sm text-muted">
      {{ t('auth.register.hasAccount') }}
      <ULink :to="{ path: '/login', query: role === 'EMPLOYEE' ? { as: 'staff' } : {} }" class="font-medium text-primary">
        {{ t('auth.register.toLogin') }}
      </ULink>
    </p>
  </div>
</template>
