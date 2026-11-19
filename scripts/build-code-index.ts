/**
 * Derleme sonrası çalışır: src'deki sınıf/metot kaynaklarını dist/code-index.json'a yazar.
 * Üretim imajında TypeScript ve kaynak kod bulunmadığı için istek akışı paneli kod parçalarını
 * bu dosyadan okur.
 */
import { mkdirSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import { buildCodeIndex } from '../src/tracing/code-index';

const root = resolve(__dirname, '..');
const index = buildCodeIndex(resolve(root, 'src'), root);
mkdirSync(resolve(root, 'dist'), { recursive: true });
writeFileSync(resolve(root, 'dist', 'code-index.json'), JSON.stringify(index));
console.log(`code-index.json: ${Object.keys(index).length} kayıt`);
