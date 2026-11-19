<script setup lang="ts">
import type { SourceSnippet } from '~/utils/frontendSource';

/** Kaynak kod parçası: dosya yolu ve satır numaralarıyla (kaydırılabilir). */
const props = defineProps<{ snippet: SourceSnippet }>();

const lines = computed(() => props.snippet.code.split('\n'));
const width = computed(() => String(props.snippet.startLine + lines.value.length).length);

/** Yorum satırlarını soluk göster: okurken kod öne çıksın */
const isComment = (line: string) => /^\s*(\/\/|\/\*\*?|\*)/.test(line);
</script>

<template>
  <div class="overflow-hidden rounded-md ring-1 ring-default">
    <div class="flex items-center gap-1.5 border-b border-default bg-elevated px-2 py-1 font-mono text-[10.5px] text-muted">
      <UIcon name="i-lucide-file-code-2" class="size-3.5 shrink-0" />
      <span class="truncate">{{ snippet.file }}:{{ snippet.startLine }}</span>
    </div>
    <div class="max-h-72 overflow-auto bg-elevated/40 py-1.5 font-mono text-[11px] leading-relaxed">
      <div v-for="(line, i) in lines" :key="i" class="flex min-w-max">
        <span class="sticky left-0 shrink-0 select-none bg-elevated/90 pe-2 ps-2 text-right text-dimmed" :style="{ width: `${width + 2}ch` }">
          {{ snippet.startLine + i }}
        </span>
        <span class="whitespace-pre pe-3 ps-2" :class="isComment(line) ? 'text-dimmed italic' : 'text-default'">{{ line || ' ' }}</span>
      </div>
    </div>
  </div>
</template>
