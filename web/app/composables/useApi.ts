import type { Me } from '~/types';
import type { BackendTrace, FlowRequest } from './useRequestFlow';

/**
 * Backend'e istek atan $fetch örneği.
 *
 *  - Tüm istekler aynı origin'deki /api/v1 adresine gider (geliştirmede Nuxt, üretimde nginx
 *    yönlendirir). Böylece oturum çerezi otomatik taşınır, CORS ayarı gerekmez.
 *  - Oturum düşmüşse (401) kullanıcı bilgisi temizlenir ve giriş sayfasına dönülür.
 *  - İstek akışı paneli açıksa her istek kaydedilir: hangi dosya başlattı, ne gönderildi,
 *    ne döndü ve backend'de hangi adımlardan geçti (X-Trace-Id ile).
 *
 * @param caller İsteği başlatan dosya (ör. "pages/staff/customers/index.vue"): panelde gösterilir.
 */
export function useApi(caller = 'bilinmeyen dosya') {
  const nuxtApp = useNuxtApp();
  const flow = useRequestFlow();
  const route = useRoute();
  const records = new WeakMap<object, FlowRequest>();

  return $fetch.create({
    baseURL: '/api/v1',
    credentials: 'include',

    onRequest({ request, options }) {
      if (!flow.enabled.value) return;
      const headers = Object.fromEntries(new Headers(options.headers as HeadersInit).entries());
      const record = flow.startRequest(
        {
          caller,
          method: (options.method ?? 'GET').toUpperCase(),
          url: `/api/v1${typeof request === 'string' ? request : request.url}`,
          query: options.query as Record<string, unknown> | undefined,
          requestBody: options.body,
          requestHeaders: {
            ...headers,
            Cookie: 'fis.sid=•••••• (httpOnly, tarayıcı otomatik ekler)',
          },
        },
        route.fullPath,
      );
      records.set(options, record);
      void findFrontendSnippet(caller, record.url)
        .then((snippet) => (record.frontendCode = snippet))
        .catch(() => (record.frontendCode = null));
    },

    onRequestError({ options, error }) {
      const record = records.get(options);
      if (!record) return;
      record.networkError = error.message;
      record.durationMs = Date.now() - record.startedAt;
      record.traceState = 'missing';
    },

    onResponse({ response, options }) {
      const record = records.get(options);
      if (record) {
        record.status = response.status;
        record.durationMs = Date.now() - record.startedAt;
        record.responsePreview = response._data;
        record.responseSize = Number(response.headers.get('content-length')) || JSON.stringify(response._data ?? '').length;
        record.traceId = response.headers.get('x-trace-id') ?? undefined;
        void loadTrace(record);
      }
    },

    onResponseError({ request, response }) {
      const url = typeof request === 'string' ? request : request.url;
      if (response.status === 401 && !url.includes('/auth/')) {
        void nuxtApp.runWithContext(async () => {
          useState<Me | null>('auth:user').value = null;
          await navigateTo({ path: '/login', query: { expired: '1' } });
        });
      }
    },
  });
}

/** Backend'in bu istek için topladığı adımları getirir (panelin kendi istekleri izlenmez). */
async function loadTrace(record: FlowRequest): Promise<void> {
  if (!record.traceId) {
    record.traceState = 'missing';
    return;
  }
  record.traceState = 'loading';
  try {
    record.trace = await $fetch<BackendTrace>(`/api/v1/dev/traces/${record.traceId}`, { credentials: 'include' });
    record.traceState = 'ready';
  } catch {
    record.traceState = 'missing';
  }
}
