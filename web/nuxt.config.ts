// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2026-11-01',

  // Yönetim paneli ve internet bankacılığı arama motorunda görünmez: sunucu tarafı render (SSR)
  // gerekmez. Statik dosyalar üretilir, nginx sunar ve /api isteklerini backend'e yönlendirir.
  ssr: false,

  modules: ['@nuxt/ui', '@nuxtjs/i18n'],
  css: ['~/assets/css/main.css'],
  devtools: { enabled: false },

  app: {
    head: {
      meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1' }],
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
    },
  },

  i18n: {
    locales: [
      { code: 'tr', language: 'tr-TR', name: 'Türkçe', file: 'tr.json' },
      { code: 'en', language: 'en-US', name: 'English', file: 'en.json' },
    ],
    defaultLocale: 'tr',
    // Adreslerde dil öneki yok (/tr/login yerine /login); seçim çerezde saklanır
    strategy: 'no_prefix',
    detectBrowserLanguage: {
      useCookie: true,
      cookieKey: 'fis_locale',
      fallbackLocale: 'tr',
    },
  },

  // Geliştirmede /api isteklerini NestJS'e yönlendirir (aynı origin: çerezler sorunsuz çalışır).
  // Üretimde bu işi nginx yapar (web/nginx.conf).
  routeRules: {
    '/api/**': { proxy: `${process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:3000'}/api/**` },
  },
});
