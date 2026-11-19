<script setup lang="ts">
import type { Account } from '~/types';

/** Hesap adını değiştirme penceresi (müşteri kendi hesabı için, çalışan herhangi bir hesap için). */
const props = defineProps<{ account: Pick<Account, 'id' | 'name' | 'currency' | 'accountNumber'> | null }>();
const open = defineModel<boolean>('open', { default: false });
const emit = defineEmits<{ saved: [account: Account] }>();

const { t, te } = useI18n();
const api = useApi('components/AccountRenameModal.vue');
const toast = useToast();

const name = ref('');
const saving = ref(false);
watch(open, (v) => {
  if (v) name.value = props.account?.name ?? '';
});

async function save() {
  if (!props.account) return;
  saving.value = true;
  try {
    const updated = await api<Account>(`/accounts/${props.account.id}`, {
      method: 'PATCH',
      body: { name: name.value.trim() || null },
    });
    toast.add({ title: t('account.rename.saved'), icon: 'i-lucide-check', color: 'success' });
    open.value = false;
    emit('saved', updated);
  } catch (e) {
    toast.add({ title: apiErrorMessage(e, t, te), color: 'error', icon: 'i-lucide-circle-alert' });
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="t('account.rename.title')" :description="account ? `${account.currency} · ${formatIban(account.accountNumber)}` : undefined">
    <template #body>
      <form id="account-rename" @submit.prevent="save">
        <UFormField :label="t('account.rename.label')" :help="t('account.rename.help')">
          <UInput v-model="name" maxlength="40" autofocus :placeholder="t('account.rename.placeholder')" class="w-full" />
        </UFormField>
      </form>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
        <UButton type="submit" form="account-rename" :loading="saving" icon="i-lucide-check" :label="t('common.save')" />
      </div>
    </template>
  </UModal>
</template>
