import { luoKirjanpidonSiemen } from '@/client/luoSiemen';
import { renderRoute } from '@/test/renderRoute';
import { TositeTila, TositeTyyppi } from '@penni/engine';
import { Euro } from '@penni/euro';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { onPalkkaAsetuksia } from './palkatKaytossa.js';

const SIEMEN = luoKirjanpidonSiemen({
  nimi: 'Testi Oy',
  muoto: 'oy',
  alvVelvollinen: false,
  kausiAlkaa: '2026-01-01',
  kausiLoppuu: '2026-12-31',
});

describe('palkanmaksu käytössä', () => {
  it('uuden kirjan pohja-asetukset eivät riitä, työntekijä riittää', () => {
    expect(SIEMEN.asetukset?.palkkatilit).toBeDefined();
    expect(onPalkkaAsetuksia(SIEMEN.asetukset ?? {})).toBe(false);
    expect(onPalkkaAsetuksia({ PalkatTyontekijat: '[]', PalkatTaulukot: '{}' })).toBe(false);
    expect(onPalkkaAsetuksia({ PalkatTyontekijat: '[{"id":"a"}]' })).toBe(true);
  });

  it('sivupalkissa ei ole Palkat-kohtaa uudessa kirjassa', async () => {
    await renderRoute('/tietoja', { seed: SIEMEN });
    await screen.findByText('Testi Oy');
    expect(screen.queryByRole('link', { name: 'Palkat' })).not.toBeInTheDocument();
  });

  it('palkkatosite tuo Palkat-kohdan sivupalkkiin', async () => {
    const vienti = (tili: number, debet: number, kredit: number) => ({
      tili,
      debet: Euro.fromCents(debet),
      kredit: Euro.fromCents(kredit),
      pvm: '2026-03-25',
      alvKoodi: 0,
      alvProsentti: 0,
    });
    await renderRoute('/tietoja', {
      seed: SIEMEN,
      arrange: async (c) => {
        await c.luoTosite({
          pvm: '2026-03-25',
          tyyppi: TositeTyyppi.PALKKA,
          tila: TositeTila.KIRJANPIDOSSA,
          sarja: '',
          viennit: [vienti(5000, 100_00, 0), vienti(1930, 0, 100_00)],
        });
      },
    });
    expect(await screen.findByRole('link', { name: 'Palkat' })).toBeInTheDocument();
  });
});
