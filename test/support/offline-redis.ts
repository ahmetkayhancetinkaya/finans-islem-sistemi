/**
 * Redis olmadan koşan testler için sahte istemci. Uygulamanın açılıp kapanabilmesi için
 * gereken kadarını taklit eder; PING cevabı testten ayarlanabilir.
 */
export function createOfflineRedis(options: { pingFails?: boolean } = {}) {
  return {
    isOpen: false,
    ping: jest.fn(() =>
      options.pingFails ? Promise.reject(new Error('Redis kapalı')) : Promise.resolve('PONG'),
    ),
    quit: jest.fn().mockResolvedValue(undefined),
  };
}
