import { maskName } from './account-lookup.dto';

describe('maskName', () => {
  it('her kelimenin ilk iki harfini gösterir, gerisini gizler', () => {
    expect(maskName('Mehmet Kaya')).toBe('Me**** Ka**');
  });

  it('Türkçe karakterleri tek harf sayar', () => {
    expect(maskName('Şükrü Öztürk')).toBe('Şü*** Öz****');
  });

  it('kısa isimleri de en az bir yıldızla gizler, fazla boşlukları yok sayar', () => {
    expect(maskName('  Al   Ece ')).toBe('Al* Ec*');
  });
});
