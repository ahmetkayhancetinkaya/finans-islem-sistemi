/** Hesap seçimlerinde kısa etiket: "Birikim · TRY · …6809 87" (adı yoksa "TRY · …6809 87"). */
export function accountShortLabel(account: { name?: string | null; currency: string; accountNumber: string }): string {
  const base = `${account.currency} · ${formatIban(account.accountNumber).slice(-9)}`;
  return account.name ? `${account.name} · ${base}` : base;
}

/**
 * Karşı tarafın adı: kendi hesabıysa "(Siz)" eklenir ve hesap adı gösterilir.
 * Örn. "Mehmet Kaya (Siz) · Birikim". Başkasının hesap adı backend'den hiç gelmez.
 */
export function partyLabel(name: string, isOwn: boolean | undefined, you: string, accountName?: string | null): string {
  if (!isOwn) return name;
  return accountName ? `${name} (${you}) · ${accountName}` : `${name} (${you})`;
}
