import { AsyncLocalStorage } from 'async_hooks';

/** Bir HTTP isteği boyunca her yerden erişilebilen bağlam (log satırlarına eklenir). */
export interface RequestContext {
  requestId: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

/** fn'i verilen istek bağlamında çalıştırır; içeriden başlayan tüm async işler bağlamı görür. */
export function runWithRequestContext<T>(context: RequestContext, fn: () => T): T {
  return storage.run(context, fn);
}

/** Şu anki isteğin bağlamı (istek dışında, ör. uygulama açılışında undefined). */
export function currentRequestContext(): RequestContext | undefined {
  return storage.getStore();
}
