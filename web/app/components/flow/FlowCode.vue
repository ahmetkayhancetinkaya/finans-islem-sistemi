<script setup lang="ts">
/** Panel içinde kod/JSON/SQL gösterimi (kaydırılabilir, kopyalanabilir). */
const props = defineProps<{ value: unknown; language?: 'json' | 'sql' }>();

const text = computed(() => {
  if (props.language === 'sql') return formatSql(String(props.value ?? ''));
  if (typeof props.value === 'string') return props.value;
  const json = JSON.stringify(props.value, null, 2) ?? '';
  return json.length > 4000 ? `${json.slice(0, 4000)}\n… (${json.length} karakter)` : json;
});

/** Okunabilirlik için anahtar kelimelerden önce satır başı */
function formatSql(sql: string): string {
  return sql
    .replace(/\s*\/\*\s*traceparent=[^*]*\*\//g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s+(FROM|WHERE|LEFT JOIN|INNER JOIN|ORDER BY|GROUP BY|LIMIT|OFFSET|VALUES|RETURNING|SET|FOR (?:NO KEY )?UPDATE)\b/g, '\n$1')
    .replace(/"public"\./g, '');
}
</script>

<template>
  <pre
    class="max-h-56 overflow-auto rounded-md bg-elevated/70 p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all text-default ring-1 ring-default"
  >{{ text }}</pre>
</template>
