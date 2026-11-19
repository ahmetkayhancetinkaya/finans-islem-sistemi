/** Giriş yapmadan açılabilen sayfalar */
const PUBLIC_PATHS = ['/login', '/register'];

/** Her alan sadece ilgili role açık: /staff -> çalışan, /customer -> müşteri */
const AREAS: { prefix: string; role: 'EMPLOYEE' | 'CUSTOMER' }[] = [
  { prefix: '/staff', role: 'EMPLOYEE' },
  { prefix: '/customer', role: 'CUSTOMER' },
];

/**
 * Sayfa koruması. Asıl güvenlik backend'dedir (her istek orada kontrol edilir); bu katman
 * sadece kullanıcıyı doğru sayfaya yönlendirir ve yetkisi olmayan ekranları göstermez.
 */
export default defineNuxtRouteMiddleware(async (to) => {
  const auth = useAuth();
  if (!auth.loaded.value) await auth.fetchMe();

  const isPublic = PUBLIC_PATHS.includes(to.path);
  const user = auth.user.value;

  if (!user) {
    if (isPublic) return;
    return navigateTo({
      path: '/login',
      query: to.path === '/' ? undefined : { redirect: to.fullPath },
    });
  }

  if (isPublic || to.path === '/') return navigateTo(auth.homePath.value);

  const area = AREAS.find((a) => to.path.startsWith(a.prefix));
  if (area && area.role !== user.role) return navigateTo(auth.homePath.value);
});
