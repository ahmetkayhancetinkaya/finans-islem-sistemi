/** Backend'in kabul ettiği biçim: en fazla 15 tam ve 2 ondalık hane, sıfırdan büyük. */
const AMOUNT_RULE = /^\d{1,15}(\.\d{1,2})?$/;

/**
 * Kullanıcının yazdığı tutarı backend biçimine çevirir: "2500,75" -> "2500.75".
 * Türkçe ondalık virgülü kabul edilir. Geçersizse null döner.
 */
export function parseAmountInput(input: string): string | null {
  const normalized = input.trim().replace(',', '.');
  return AMOUNT_RULE.test(normalized) && Number(normalized) > 0 ? normalized : null;
}
