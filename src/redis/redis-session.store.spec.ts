import { SessionData } from 'express-session';
import { RedisClient } from './redis.constants';
import { RedisSessionStore } from './redis-session.store';

const session = { cookie: { originalMaxAge: 1000 } } as unknown as SessionData;

/** Callback tabanlı API'yi test etmek için Promise'e çevirir. */
const call = <T>(fn: (cb: (err?: unknown, value?: T) => void) => void) =>
  new Promise<T | undefined>((resolve, reject) =>
    fn((err, value) => (err ? reject(err) : resolve(value))),
  );

describe('RedisSessionStore', () => {
  let client: Record<'get' | 'set' | 'del' | 'expire', jest.Mock>;
  let store: RedisSessionStore;

  beforeEach(() => {
    client = {
      get: jest.fn(),
      set: jest.fn().mockResolvedValue('OK'),
      del: jest.fn().mockResolvedValue(1),
      expire: jest.fn().mockResolvedValue(1),
    };
    store = new RedisSessionStore(client as unknown as RedisClient, 1800);
  });

  it('oturumu önekli anahtara, süre sonu (TTL) ile JSON olarak yazar', async () => {
    await call((cb) => store.set('abc', session, cb));
    expect(client.set).toHaveBeenCalledWith('sess:abc', JSON.stringify(session), { EX: 1800 });
  });

  it('kayıtlı oturumu okur, yoksa null döner', async () => {
    client.get.mockResolvedValueOnce(JSON.stringify(session)).mockResolvedValueOnce(null);

    await expect(call((cb) => store.get('abc', cb))).resolves.toEqual(session);
    await expect(call((cb) => store.get('yok', cb))).resolves.toBeNull();
    expect(client.get).toHaveBeenCalledWith('sess:abc');
  });

  it('çıkışta oturumu siler', async () => {
    await call((cb) => store.destroy('abc', cb));
    expect(client.del).toHaveBeenCalledWith('sess:abc');
  });

  it('touch süresi uzatır, veriyi yeniden yazmaz', async () => {
    await call((cb) => store.touch('abc', session, cb));
    expect(client.expire).toHaveBeenCalledWith('sess:abc', 1800);
    expect(client.set).not.toHaveBeenCalled();
  });

  it('Redis hatasını callback ile iletir (istek asılı kalmaz)', async () => {
    client.get.mockRejectedValue(new Error('bağlantı koptu'));
    await expect(call((cb) => store.get('abc', cb))).rejects.toThrow('bağlantı koptu');
  });
});
