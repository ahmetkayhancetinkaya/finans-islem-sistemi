import { generateReferenceNo, REFERENCE_NO_REGEX } from './reference-number';

describe('generateReferenceNo', () => {
  it('TRX-YYYYMMDD-XXXXXXXXXX formatında ve UTC tarihli üretir', () => {
    const ref = generateReferenceNo(new Date('2026-11-18T23:30:00Z'));
    expect(ref).toMatch(REFERENCE_NO_REGEX);
    expect(ref.startsWith('TRX-20261118-')).toBe(true);
  });

  it('karıştırılabilecek I, L, O, U harflerini kullanmaz', () => {
    for (let i = 0; i < 500; i++) {
      expect(generateReferenceNo().slice(13)).not.toMatch(/[ILOU]/);
    }
  });

  it('10.000 üretimde tekrar etmez', () => {
    const refs = new Set(Array.from({ length: 10_000 }, () => generateReferenceNo()));
    expect(refs.size).toBe(10_000);
  });
});
