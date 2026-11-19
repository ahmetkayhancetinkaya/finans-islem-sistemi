export default defineAppConfig({
  ui: {
    colors: {
      primary: 'emerald',
      neutral: 'zinc',
    },
    // Panel gövdesi sabit yükseklikli bir flex kolondur; kartlar ve tablolar içerik taşınca
    // küçülmesin (grafikler kesilmesin), bunun yerine gövdenin tamamı kaysın.
    card: { slots: { root: 'shrink-0' } },
    table: { slots: { root: 'shrink-0' } },
  },
});
