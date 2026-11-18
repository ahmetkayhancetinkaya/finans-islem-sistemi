import { BANK_CODE, generateIban, isValidIban } from './iban';

describe('IBAN', () => {
  it("bilinen geçerli bir TR IBAN'ı doğrular", () => {
    expect(isValidIban('TR330006100519786457841326')).toBe(true);
    expect(isValidIban('TR33 0006 1005 1978 6457 8413 26')).toBe(true);
  });

  it("tek hanesi değiştirilmiş IBAN'ı reddeder", () => {
    expect(isValidIban('TR330006100519786457841327')).toBe(false);
  });

  it('yanlış uzunluk veya ülke kodunu reddeder', () => {
    expect(isValidIban('TR3300061005197864578413')).toBe(false);
    expect(isValidIban('DE89370400440532013000')).toBe(false);
  });

  it('ürettiği her numara 26 karakter, kendi banka kodlu ve geçerli', () => {
    for (let i = 0; i < 200; i++) {
      const iban = generateIban();
      expect(iban).toHaveLength(26);
      expect(iban.slice(4, 9)).toBe(BANK_CODE);
      expect(isValidIban(iban)).toBe(true);
    }
  });
});
