import { Logger } from '@nestjs/common';
import { maskEmail, securityEvent } from './security-events';

describe('güvenlik olayları', () => {
  afterEach(() => jest.restoreAllMocks());

  it('başarısız/şüpheli olayları warn, olağanları info seviyesinde yazar', () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();

    securityEvent('login_failed', { email: 'ay***@demo.bank', attempts: 2 });
    securityEvent('login_succeeded', { userId: 'u-1' });

    expect(warn).toHaveBeenCalledWith({
      msg: 'security_event',
      event: 'login_failed',
      email: 'ay***@demo.bank',
      attempts: 2,
    });
    expect(log).toHaveBeenCalledWith({
      msg: 'security_event',
      event: 'login_succeeded',
      userId: 'u-1',
    });
  });

  it.each([
    ['ayse.yilmaz@demo.bank', 'ay***@demo.bank'],
    ['a@b.co', 'a***@b.co'],
    ['gecersiz', '***'],
  ])('e-postayı maskeler: %s', (input, expected) => {
    expect(maskEmail(input)).toBe(expected);
  });
});
