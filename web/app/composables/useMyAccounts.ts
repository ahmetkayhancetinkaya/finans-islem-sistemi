import type { Account } from '~/types';

/**
 * Müşterinin kendi hesapları. Aynı anahtar ("my-accounts") kullanıldığı için hesaplarım,
 * transfer ve hesap hareketleri sayfaları veriyi paylaşır; bir sayfada yenilenince diğerleri de güncellenir.
 */
export function useMyAccounts() {
  const api = useApi('composables/useMyAccounts.ts');
  const { user } = useAuth();

  return useAsyncData('my-accounts', () =>
    api<Account[]>(`/customers/${user.value!.customer!.id}/accounts`),
  );
}
