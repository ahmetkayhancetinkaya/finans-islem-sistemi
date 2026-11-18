import { UserRole } from '@prisma/client';

/**
 * Oturumdaki kullanıcı. Bilerek küçük tutulur: şifre hash'i veya kişisel veri oturuma
 * yazılmaz, sadece yetki kararları için gereken alanlar.
 */
export interface SessionUser {
  id: string;
  role: UserRole;
  /** Müşteri kullanıcısıysa bağlı müşteri kaydı; çalışanlarda null */
  customerId: string | null;
}

declare module 'express-session' {
  interface SessionData {
    user?: SessionUser;
  }
}

declare module 'express-serve-static-core' {
  interface Request {
    /** AuthGuard'ın veritabanından doğruladığı güncel kullanıcı (oturumdaki kopyaya değil buna güvenilir) */
    user?: SessionUser;
  }
}
