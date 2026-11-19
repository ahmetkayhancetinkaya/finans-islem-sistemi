import { Logger } from '@nestjs/common';

const logger = new Logger('Security');

/** Güvenlik açısından önemli olaylar: log toplama aracında "context=Security" ile süzülür. */
export type SecurityEvent =
  | 'login_succeeded'
  | 'login_failed'
  | 'login_blocked'
  | 'login_disabled_account'
  | 'login_role_mismatch'
  | 'logout'
  | 'session_revoked'
  | 'customer_registered'
  | 'employee_registered'
  | 'invite_code_rejected'
  | 'customer_login_created';

const WARN_EVENTS = new Set<SecurityEvent>([
  'login_failed',
  'login_blocked',
  'login_disabled_account',
  'login_role_mismatch',
  'session_revoked',
  'invite_code_rejected',
]);

/**
 * Güvenlik olayını yapılandırılmış log satırı olarak yazar. Başarısız/şüpheli olaylar warn,
 * olağan olaylar info seviyesindedir. Şifre, davet kodu gibi değerler asla loga verilmez;
 * e-posta maskelenir (kişisel veri).
 */
export function securityEvent(event: SecurityEvent, fields: Record<string, unknown> = {}): void {
  const entry = { msg: 'security_event', event, ...fields };
  if (WARN_EVENTS.has(event)) logger.warn(entry);
  else logger.log(entry);
}

/** "ayse.yilmaz@demo.bank" -> "ay***@demo.bank" */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  return `${local.slice(0, 2)}***@${domain}`;
}
