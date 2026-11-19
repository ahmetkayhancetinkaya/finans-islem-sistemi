import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { ValidationException } from '../exceptions/business.exception';
import { PaginationQueryDto } from './pagination.dto';

/**
 * Keyset (cursor) sayfalama.
 *
 * OFFSET ile sayfalamada veritabanı atlanan satırları yine de okur: 10.000. sayfa, 1. sayfadan
 * çok daha yavaştır ve her sayfada ayrıca COUNT(*) çalışır. Keyset sayfalamada bir sonraki sayfa
 * "son görülen satırdan sonrası" diye sorulur:
 *
 *   ORDER BY created_at DESC, id DESC
 *   WHERE (created_at < :son_tarih) OR (created_at = :son_tarih AND id < :son_id)
 *
 * Bu koşul (hesap, created_at) indeksini kullanır; hangi sayfada olunursa olunsun aynı hızdadır
 * ve sayfalar arasında yeni kayıt eklense de satır atlanmaz/tekrarlanmaz. İmleç (cursor), son
 * satırın sıralama değeri ve id'sinden oluşan opak bir metindir.
 *
 * Sayfa numarası (page) da desteklenmeye devam eder (arayüzdeki sayfa numaraları için).
 */
export class KeysetPaginationQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description:
      'Keyset sayfalama: önceki yanıttaki meta.nextCursor. Verilirse page yok sayılır ve toplam ' +
      'kayıt sayılmaz (büyük veride sabit hız).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(256)
  cursor?: string;
}

export class KeysetPageMetaDto {
  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    example: 1,
    description: 'Cursor ile istenince boş',
  })
  page: number | null;

  @ApiProperty({ example: 20 })
  limit: number;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    example: 57,
    description: 'Toplam kayıt; cursor ile istenince sayılmaz (boş)',
  })
  total: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 3 })
  totalPages: number | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Sonraki sayfa için ?cursor= değeri; son sayfadaysa boş',
  })
  nextCursor: string | null;
}

export interface KeysetPage<T> {
  data: T[];
  meta: KeysetPageMetaDto;
}

/** Sıralama alanı ve yönü; id her zaman ikinci sıralama alanıdır (eşit değerlerde kararlılık) */
export interface KeysetSort<F extends string> {
  field: F;
  order: 'asc' | 'desc';
}

export type CursorValue = Date | string;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function encodeCursor(value: CursorValue, id: string): string {
  const v = value instanceof Date ? value.toISOString() : String(value);
  return Buffer.from(JSON.stringify([v, id])).toString('base64url');
}

/** Bozuk veya elle değiştirilmiş imleç 400 VALIDATION_ERROR döner. */
export function decodeCursor(
  cursor: string,
  kind: 'date' | 'decimal',
): { value: CursorValue; id: string } {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === 'string' &&
      UUID.test(String(parsed[1]))
    ) {
      const [raw, id] = parsed as [string, string];
      if (kind === 'date' && !Number.isNaN(Date.parse(raw))) return { value: new Date(raw), id };
      if (kind === 'decimal' && /^\d{1,15}(\.\d{1,4})?$/.test(raw)) return { value: raw, id };
    }
  } catch {
    /* aşağıda tek tip hata */
  }
  throw new ValidationException('Geçersiz sayfalama imleci (cursor)');
}

/**
 * "Son satırdan sonrası" koşulu: (alan, id) çifti, sıralama yönüne göre imleçten küçük/büyük.
 * Prisma where nesnesi olarak döner; diğer filtrelerle AND'lenir.
 */
export function keysetCondition<F extends string>(
  sort: KeysetSort<F>,
  cursor: { value: CursorValue; id: string },
): Record<string, unknown> {
  const op = sort.order === 'desc' ? 'lt' : 'gt';
  return {
    OR: [
      { [sort.field]: { [op]: cursor.value } },
      { [sort.field]: cursor.value, id: { [op]: cursor.id } },
    ],
  };
}

/**
 * Sayfayı oluşturur. Satırlar limit + 1 adet çekilir: fazladan satır varsa bir sonraki sayfa var
 * demektir (ayrıca COUNT gerekmez).
 */
export function buildKeysetPage<R extends { id: string }, T>(
  rows: R[],
  query: KeysetPaginationQueryDto,
  total: number | null,
  sortValue: (row: R) => CursorValue,
  map: (row: R) => T,
): KeysetPage<T> {
  const hasMore = rows.length > query.limit;
  const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
  const last = pageRows[pageRows.length - 1];
  return {
    data: pageRows.map(map),
    meta: {
      page: query.cursor ? null : query.page,
      limit: query.limit,
      total,
      totalPages: total === null ? null : Math.ceil(total / query.limit),
      nextCursor: hasMore && last ? encodeCursor(sortValue(last), last.id) : null,
    },
  };
}
