/** Geniş ekran mı (Tailwind "lg", 1024px+)? İstek akışı paneli sadece masaüstünde gösterilir. */
export function useIsDesktop() {
  const isDesktop = useState('ui:isDesktop', () => false);

  onMounted(() => {
    const query = window.matchMedia('(min-width: 1024px)');
    isDesktop.value = query.matches;
    const onChange = (e: MediaQueryListEvent) => (isDesktop.value = e.matches);
    query.addEventListener('change', onChange);
    onBeforeUnmount(() => query.removeEventListener('change', onChange));
  });

  return isDesktop;
}
