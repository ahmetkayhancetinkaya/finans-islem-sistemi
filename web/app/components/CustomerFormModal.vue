<script setup lang="ts">
import { z } from 'zod';
import type { Customer } from '~/types';

/** Müşteri oluşturma ve düzenleme formu (çalışan). */
const props = defineProps<{ customer?: Customer | null }>();
const open = defineModel<boolean>('open', { default: false });
const emit = defineEmits<{ saved: [customer: Customer] }>();

const { t, te } = useI18n();
const api = useApi('components/CustomerFormModal.vue');

const schema = computed(() => {
  const required = (max: number) =>
    z.string().trim().min(1, t('validation.required')).max(max, t('validation.max', { max }));
  return z.object({
    firstName: required(100),
    lastName: required(100),
    email: z.email(t('validation.email')),
    phone: z.string().regex(/^\+?[0-9]{10,15}$/, t('validation.phone')).or(z.literal('')),
  });
});

const state = reactive({ firstName: '', lastName: '', email: '', phone: '' });
const loading = ref(false);
const error = ref<string | null>(null);

watch(open, (isOpen) => {
  if (!isOpen) return;
  error.value = null;
  const c = props.customer;
  Object.assign(state, {
    firstName: c?.firstName ?? '',
    lastName: c?.lastName ?? '',
    email: c?.email ?? '',
    phone: c?.phone ?? '',
  });
});

async function onSubmit() {
  loading.value = true;
  error.value = null;
  try {
    const body = { ...state, phone: state.phone || undefined };
    const saved = props.customer
      ? await api<Customer>(`/customers/${props.customer.id}`, { method: 'PATCH', body })
      : await api<Customer>('/customers', { method: 'POST', body });
    emit('saved', saved);
    open.value = false;
  } catch (e) {
    error.value = apiErrorMessage(e, t, te);
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="customer ? t('staff.customer.edit') : t('staff.customers.new')">
    <template #body>
      <UForm id="customer-form" :schema="schema" :state="state" class="space-y-4" @submit="onSubmit">
        <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :description="error" />
        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField :label="t('auth.fields.firstName')" name="firstName">
            <UInput v-model="state.firstName" class="w-full" autofocus />
          </UFormField>
          <UFormField :label="t('auth.fields.lastName')" name="lastName">
            <UInput v-model="state.lastName" class="w-full" />
          </UFormField>
        </div>
        <UFormField :label="t('auth.fields.email')" name="email">
          <UInput v-model="state.email" type="email" icon="i-lucide-mail" class="w-full" />
        </UFormField>
        <UFormField :label="t('auth.fields.phoneOptional')" name="phone">
          <UInput v-model="state.phone" type="tel" icon="i-lucide-phone" placeholder="+905551112233" class="w-full" />
        </UFormField>
      </UForm>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
        <UButton type="submit" form="customer-form" :loading="loading" :label="customer ? t('common.save') : t('common.create')" />
      </div>
    </template>
  </UModal>
</template>
