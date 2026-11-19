/**
 * İstek akışı paneli için tarayıcı tarafı kurulum:
 *  - Backend'de tracing açık mı? (GET /dev/tracing) Kapalıysa panel hiç gösterilmez.
 *  - Tıklamaları yakalar: hangi düğmeye basıldığı, sonraki isteklerin başlığı olur.
 *  - Panelin açık/kapalı tercihi tarayıcıda hatırlanır.
 */
export default defineNuxtPlugin(() => {
  const flow = useRequestFlow();
  const router = useRouter();

  try {
    const saved = localStorage.getItem('fis_flow_panel');
    if (saved !== null) flow.open.value = saved === '1';
  } catch {
    /* gizli sekme vb.: varsayılan kullanılır */
  }
  watch(flow.open, (v) => {
    try {
      localStorage.setItem('fis_flow_panel', v ? '1' : '0');
    } catch {
      /* yoksay */
    }
  });

  $fetch<{ enabled: boolean }>('/api/v1/dev/tracing')
    .then((r) => (flow.enabled.value = r.enabled))
    .catch(() => (flow.enabled.value = false));

  const SELECTOR = 'button, a[href], [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="radio"], tbody tr';

  document.addEventListener(
    'click',
    (event) => {
      if (!flow.enabled.value) return;
      const target = (event.target as HTMLElement | null)?.closest(SELECTOR) as HTMLElement | null;
      if (!target || target.closest('[data-flow-panel]')) return;

      // Tablo satırında tüm satır metni yerine ilk hücre (ör. müşteri adı) başlık olur
      const text = target.tagName === 'TR' ? (target.querySelector('td') as HTMLElement | null)?.innerText : target.innerText;
      const label = (target.getAttribute('aria-label') || text || target.getAttribute('title') || target.tagName)
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60);
      flow.startInteraction('click', label, router.currentRoute.value.fullPath);
    },
    true,
  );
});
