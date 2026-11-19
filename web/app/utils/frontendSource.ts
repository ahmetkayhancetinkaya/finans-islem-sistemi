/**
 * İstek akışı paneli için frontend kaynak kodu: isteği başlatan dosyadaki ilgili satırlar.
 * Dosyalar ham metin olarak ve ihtiyaç anında (ayrı parça halinde) yüklenir; panel açılmadıkça
 * indirilmez.
 */
export interface SourceSnippet {
  file: string;
  startLine: number;
  code: string;
}

const files = import.meta.glob(['../pages/**/*.vue', '../components/**/*.vue', '../composables/**/*.ts'], {
  query: '?raw',
  import: 'default',
});

const cache = new Map<string, Promise<string | null>>();

function load(caller: string): Promise<string | null> {
  if (!cache.has(caller)) {
    const loader = files[`../${caller}`];
    cache.set(caller, loader ? (loader() as Promise<string>) : Promise.resolve(null));
  }
  return cache.get(caller)!;
}

/**
 * Dosyada isteği atan satırı bulur: `api(...)` / `api<T>(...)` çağrıları arasından, string veya
 * template literal içindeki yolu istek adresine en çok benzeyen seçilir.
 */
export async function findFrontendSnippet(caller: string, url: string): Promise<SourceSnippet | null> {
  const text = await load(caller);
  if (!text) return null;
  const lines = text.split(/\r?\n/);
  const path = url.replace(/^\/api\/v1/, '').split('?')[0]!;

  let best = -1;
  let bestScore = -1;
  lines.forEach((line, i) => {
    // İç içe generic'ler de olabilir: api<Paginated<Customer>>(...)
    if (!/\bapi\s*(<.*>)?\s*\(/.test(line)) return;
    const literal = /['"`]([^'"`]*)['"`]/.exec(line.slice(line.search(/\bapi/)))?.[1];
    if (!literal) return;
    const pattern = new RegExp(
      `^${literal.replace(/[.*+?^()|[\]\\]/g, '\\$&').replace(/\$\{[^}]*\}/g, '[^/]+')}$`,
    );
    const score = pattern.test(path) ? 100 + literal.length : path.startsWith(literal.split('${')[0]!) ? literal.length : 0;
    if (score > bestScore) {
      best = i;
      bestScore = score;
    }
  });
  if (best === -1) return null;

  // Çağrının öncesinden birkaç satır (fonksiyon başlığı) ve çağrının tamamı
  let start = best;
  for (let i = best; i >= Math.max(0, best - 12); i--) {
    if (/^\s*(async\s+)?function\b|=>\s*\{?\s*$|^\s*(const|let)\s+\w+\s*=\s*(await\s+)?use/.test(lines[i]!)) {
      start = i;
      break;
    }
  }
  let depth = 0;
  let end = best;
  for (let i = best; i < lines.length && i < best + 25; i++) {
    for (const ch of lines[i]!) {
      if ('({['.includes(ch)) depth++;
      else if (')}]'.includes(ch)) depth--;
    }
    end = i;
    if (depth <= 0 && i >= best) break;
  }
  const slice = lines.slice(start, end + 1);
  const indent = Math.min(...slice.filter((l) => l.trim()).map((l) => /^ */.exec(l)![0].length));
  return { file: `web/app/${caller}`, startLine: start + 1, code: slice.map((l) => l.slice(indent)).join('\n') };
}
