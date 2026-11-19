import { JsonLogger } from './json-logger';
import { runWithRequestContext } from './request-context';

describe('JsonLogger', () => {
  const capture = (level?: ConstructorParameters<typeof JsonLogger>[0]) => {
    const lines: Record<string, unknown>[] = [];
    const logger = new JsonLogger(level, (line) => lines.push(JSON.parse(line)));
    return { logger, lines };
  };

  it('her satırı tek bir JSON nesnesi olarak, seviye ve bağlamla yazar', () => {
    const { logger, lines } = capture();
    logger.log('API hazır', 'Bootstrap');
    expect(lines[0]).toMatchObject({ level: 'info', context: 'Bootstrap', msg: 'API hazır' });
    expect(Date.parse(String(lines[0].time))).not.toBeNaN();
  });

  it('nesne mesajlarını alan alan yazar, hassas alanları gizler', () => {
    const { logger, lines } = capture();
    logger.warn({ msg: 'login_failed', email: 'a@b.com', password: 'Gizli123' }, 'Auth');
    expect(lines[0]).toMatchObject({ msg: 'login_failed', email: 'a@b.com', password: '[gizli]' });
  });

  it('istek içinde yazılan satırlara requestId ekler', () => {
    const { logger, lines } = capture();
    runWithRequestContext({ requestId: 'istek-12345678' }, () => logger.log('içeride'));
    logger.log('dışarıda');
    expect(lines[0].requestId).toBe('istek-12345678');
    expect(lines[1]).not.toHaveProperty('requestId');
  });

  it('hatalarda stack bilgisini ayrı alan olarak yazar', () => {
    const { logger, lines } = capture();
    logger.error('beklenmeyen hata', 'Error: x\n    at y', 'Filter');
    expect(lines[0]).toMatchObject({
      level: 'error',
      context: 'Filter',
      stack: 'Error: x\n    at y',
    });
  });

  it('seçilen seviyeden daha ayrıntılı logları yazmaz', () => {
    const { logger, lines } = capture('warn');
    logger.log('yazılmaz');
    logger.debug('yazılmaz');
    logger.warn('yazılır');
    expect(lines.map((l) => l.msg)).toEqual(['yazılır']);
  });
});
