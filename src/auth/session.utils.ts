import { Request } from 'express';
import { SessionUser } from './session-user';

/**
 * Kullanıcı için yeni bir oturum açar.
 *
 * Önce oturum kimliği yenilenir (regenerate): girişten önce saldırganın kurbana verdiği bir
 * oturum kimliği varsa, giriş sonrası artık geçersiz olur (session fixation koruması).
 * Ardından kullanıcı bilgisi yazılır ve oturum Redis'e kaydedilir.
 */
export async function establishSession(req: Request, user: SessionUser): Promise<void> {
  await callback((cb) => req.session.regenerate(cb));
  req.session.user = user;
  await callback((cb) => req.session.save(cb));
}

/** Oturumu sunucu tarafında (Redis) siler; çerez artık hiçbir şeye karşılık gelmez. */
export async function destroySession(req: Request): Promise<void> {
  if (!req.session) return;
  await callback((cb) => req.session.destroy(cb));
}

function callback(fn: (cb: (err?: unknown) => void) => void): Promise<void> {
  return new Promise((resolve, reject) => fn((err) => (err ? reject(err) : resolve())));
}
