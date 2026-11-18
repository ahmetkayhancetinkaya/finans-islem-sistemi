import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { IsMoneyAmount, isMoneyAmount } from './is-money-amount';

class Payload {
  @IsMoneyAmount()
  amount: string;
}

const validate = (amount: unknown) =>
  validateSync(plainToInstance(Payload, { amount })).length === 0;

describe('IsMoneyAmount', () => {
  it.each(['150.75', '1', '0.01', '100.5', '999999999999999.99'])('"%s" geçerli', (value) => {
    expect(isMoneyAmount(value)).toBe(true);
  });

  it.each([
    ['sıfır', '0'],
    ['sıfır (ondalıklı)', '0.00'],
    ['negatif', '-5'],
    ['3 ondalık hane', '1.234'],
    ['harf', 'abc'],
    ['bilimsel gösterim', '1e5'],
    ['16 tam hane', '1000000000000000'],
    ['boş', ''],
    ['virgüllü', '10,50'],
  ])('%s ("%s") geçersiz', (_label, value) => {
    expect(isMoneyAmount(value)).toBe(false);
  });

  it("JSON number gönderilirse string'e çevirip doğrular", () => {
    expect(validate(100)).toBe(true);
    expect(validate(12.5)).toBe(true);
    expect(validate(0)).toBe(false);
    expect(validate(-1)).toBe(false);
    expect(validate(1.005)).toBe(false);
  });

  it('null ve undefined reddedilir', () => {
    expect(validate(null)).toBe(false);
    expect(validate(undefined)).toBe(false);
  });
});
