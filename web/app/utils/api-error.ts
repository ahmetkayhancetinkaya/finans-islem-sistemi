import type { ApiErrorBody } from '~/types';

type Translate = (key: string, params?: Record<string, unknown>) => string;
type HasTranslation = (key: string) => boolean;

/**
 * Backend hatasını kullanıcının dilinde bir mesaja çevirir. Backend'in makine tarafından
 * okunabilir `code` alanı kullanılır (mesaj metnine güvenilmez); çevirisi olmayan kodlarda
 * backend'in kendi mesajı gösterilir.
 */
export function apiErrorMessage(error: unknown, t: Translate, te: HasTranslation): string {
  const body = (error as { data?: ApiErrorBody })?.data;
  if (!body?.code) return t('errors.NETWORK');

  if (body.code === 'ROLE_MISMATCH') {
    const actual = (body.details as { actualRole?: string } | undefined)?.actualRole;
    return t(actual === 'EMPLOYEE' ? 'errors.ROLE_MISMATCH_EMPLOYEE' : 'errors.ROLE_MISMATCH_CUSTOMER');
  }

  if (body.code === 'TOO_MANY_LOGIN_ATTEMPTS') {
    const seconds = Number((body.details as { retryAfterSeconds?: number })?.retryAfterSeconds ?? 900);
    return t('errors.TOO_MANY_LOGIN_ATTEMPTS', { minutes: Math.max(1, Math.ceil(seconds / 60)) });
  }

  const key = `errors.${body.code}`;
  return te(key) ? t(key) : body.message;
}

/** Hata, oturum rolü uyuşmazlığıysa doğru rolü döner (giriş ekranında sekmeyi değiştirmek için). */
export function roleMismatchTarget(error: unknown): 'CUSTOMER' | 'EMPLOYEE' | null {
  const body = (error as { data?: ApiErrorBody })?.data;
  if (body?.code !== 'ROLE_MISMATCH') return null;
  return ((body.details as { actualRole?: 'CUSTOMER' | 'EMPLOYEE' })?.actualRole ?? null);
}
