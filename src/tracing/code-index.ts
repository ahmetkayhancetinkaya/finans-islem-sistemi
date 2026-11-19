import { existsSync, readdirSync, readFileSync } from 'fs';
import { join, relative, sep } from 'path';
import type * as TS from 'typescript';

/** Kaynak koddan bir parça: istek akışı panelinde adımın altında gösterilir. */
export interface CodeSnippet {
  /** Proje köküne göre dosya yolu (ör. src/customers/customers.service.ts) */
  file: string;
  /** Parçanın dosyadaki ilk satırı (1'den başlar) */
  startLine: number;
  code: string;
}

/** Anahtar: "Sınıf.metot", "Sınıf" (ör. DTO'lar) veya üst düzey fonksiyon adı */
export type CodeIndex = Record<string, CodeSnippet>;

const MAX_LINES = 90;

/**
 * src altındaki TypeScript dosyalarını TypeScript derleyici API'siyle okuyup sınıf, metot ve
 * fonksiyonların kaynak kodunu çıkarır. Üretim imajında TypeScript bulunmadığı için bu indeks
 * derleme sırasında dist/code-index.json olarak üretilir (scripts/build-code-index.ts);
 * geliştirmede ve testlerde ilk ihtiyaçta src'den oluşturulur.
 */
export function buildCodeIndex(srcDir: string, projectRoot = join(srcDir, '..')): CodeIndex {
  // Sadece derleme/geliştirme sırasında yüklenir; üretimde hazır JSON kullanılır
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ts = require('typescript') as typeof TS;
  const index: CodeIndex = {};

  for (const path of listSourceFiles(srcDir)) {
    // Windows'ta CRLF ile kaydedilmiş dosyalarda satır sonu karakterleri koda karışmasın
    const text = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
    const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    const file = relative(projectRoot, path).split(sep).join('/');

    const snippet = (node: TS.Node): CodeSnippet => {
      const start = node.getStart(sf, true);
      return {
        file,
        startLine: sf.getLineAndCharacterOfPosition(start).line + 1,
        code: truncate(dedent(text.slice(start, node.getEnd()))),
      };
    };

    for (const statement of sf.statements) {
      if (ts.isClassDeclaration(statement) && statement.name) {
        const className = statement.name.text;
        index[className] = snippet(statement);
        for (const member of statement.members) {
          if (ts.isMethodDeclaration(member) && member.name && ts.isIdentifier(member.name)) {
            index[`${className}.${member.name.text}`] = snippet(member);
          }
        }
      } else if (ts.isFunctionDeclaration(statement) && statement.name) {
        index[statement.name.text] = snippet(statement);
      }
    }
  }
  return index;
}

let cached: CodeIndex | undefined;

/** Hazır indeks (dist/code-index.json) varsa onu, yoksa src'den üretilmiş indeksi döner. */
export function getCodeIndex(): CodeIndex {
  if (cached) return cached;
  const prebuilt = join(__dirname, '..', 'code-index.json');
  const srcDir = join(process.cwd(), 'src');
  try {
    if (existsSync(prebuilt)) cached = JSON.parse(readFileSync(prebuilt, 'utf8')) as CodeIndex;
    else cached = existsSync(srcDir) ? buildCodeIndex(srcDir, process.cwd()) : {};
  } catch {
    cached = {};
  }
  return cached;
}

function listSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listSourceFiles(path));
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')) files.push(path);
  }
  return files;
}

/** Sınıf içindeki metotların ortak girintisini kaldırır (ilk satır zaten girintisizdir). */
function dedent(code: string): string {
  const lines = code.split('\n');
  const indents = lines
    .slice(1)
    .filter((l) => l.trim())
    .map((l) => l.match(/^ */)![0].length);
  const shift = indents.length ? Math.min(...indents) : 0;
  const rest = lines.slice(1).map((l) => l.slice(Math.min(shift, l.length - l.trimStart().length)));
  return [lines[0], ...rest].join('\n');
}

function truncate(code: string): string {
  const lines = code.split('\n');
  if (lines.length <= MAX_LINES) return code;
  return [...lines.slice(0, MAX_LINES), `// … (${lines.length - MAX_LINES} satır daha)`].join('\n');
}
