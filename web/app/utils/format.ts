const LOCALES: Record<string, string> = { tr: 'tr-TR', en: 'en-US' };

/**
 * Tutarı para birimiyle biçimlendirir. Backend tutarı string gönderir ("1250.50"); hesaplama
 * yapılmaz, sadece gösterim için sayıya çevrilir (2 ondalıkta hassasiyet kaybı olmaz).
 */
export function formatMoney(amount: string | number, currency: string, locale = 'tr'): string {
  return new Intl.NumberFormat(LOCALES[locale] ?? locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
  }).format(Number(amount));
}

/** "97.22" -> "%97,22" (tr) / "97.22%" (en): yüzde işaretinin yeri ve ondalık ayırıcı dile göre */
export function formatPercent(value: string | number, locale = 'tr'): string {
  return new Intl.NumberFormat(LOCALES[locale] ?? locale, {
    style: 'percent',
    maximumFractionDigits: 2,
  }).format(Number(value) / 100);
}

/** TR12 3456 7890 ... şeklinde 4'erli gruplar */
export function formatIban(iban: string): string {
  return iban.replace(/(.{4})/g, '$1 ').trim();
}

export function formatDate(value: string | Date, locale = 'tr'): string {
  return new Intl.DateTimeFormat(LOCALES[locale] ?? locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}
