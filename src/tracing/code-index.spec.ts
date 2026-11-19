import { mkdtempSync, mkdirSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { buildCodeIndex } from './code-index';

describe('buildCodeIndex', () => {
  const root = mkdtempSync(join(tmpdir(), 'code-index-'));
  const src = join(root, 'src');
  mkdirSync(join(src, 'demo'), { recursive: true });
  writeFileSync(
    join(src, 'demo', 'demo.service.ts'),
    [
      "import { X } from 'y';",
      '',
      'export class DemoService {',
      '  /** Açıklama da koda dahil */',
      '  async run(id: string) {',
      '    return id;',
      '  }',
      '}',
      '',
      'export function helper() {',
      '  return 1;',
      '}',
    ].join('\n'),
  );
  writeFileSync(join(src, 'demo', 'demo.service.spec.ts'), 'export class Ignored {}');

  const index = buildCodeIndex(src, root);

  it('metotları dosya, satır ve girintisi düzeltilmiş kodla indeksler', () => {
    expect(index['DemoService.run']).toEqual({
      file: 'src/demo/demo.service.ts',
      startLine: 4,
      code: '/** Açıklama da koda dahil */\nasync run(id: string) {\n  return id;\n}',
    });
  });

  it('sınıfları ve üst düzey fonksiyonları da indeksler, test dosyalarını atlar', () => {
    expect(index['DemoService'].startLine).toBe(3);
    expect(index['helper'].code).toContain('return 1;');
    expect(index['Ignored']).toBeUndefined();
  });
});
