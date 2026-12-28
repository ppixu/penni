import { luoKirjanpidonSiemen } from '@/client/luoSiemen';
import { KuitinLukuKonteksti } from '@/kuitit/useKuitinLuku';
import { lueTavut } from '@/liitteet/LiitteidenLataus';
import { asetaTasmaysSilta } from '@/tasmays/silta';
import { kiinnitaPaiva } from '@/test/kiinnitaPaiva';
import { renderRoute } from '@/test/renderRoute';
import { poimiKuittiTekstista } from '@penni/engine';
import { Euro } from '@penni/euro';
import { pdfTeksti } from '@penni/luku';
import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEMO_SYOTE, demonSahkoposti, rakennaDemokirja } from './demoKirja.js';
import { luoDemoTasmaysSilta } from './demoTasmaysSilta.js';
import { demonKuitinLuku } from './kuitinLuku.js';

vi.mock('@/demo/tila', async (orig) => ({
  ...(await orig<typeof import('@/demo/tila')>()),
  DEMO: true,
}));
kiinnitaPaiva('2026-10-31');
afterEach(() => asetaTasmaysSilta(null));

/** Demokirja reitillä; PDF:n teksti luetaan Nodessa samalla pdf.js:llä kuin työpöydällä. */
const avaaDemo = (polku: string) =>
  renderRoute(polku, {
    seed: luoKirjanpidonSiemen(DEMO_SYOTE),
    arrange: async (c) => asetaTasmaysSilta(luoDemoTasmaysSilta(await rakennaDemokirja(c))),
    wrapper: (lapset) => (
      <KuitinLukuKonteksti.Provider
        value={{
          ...demonKuitinLuku,
          pdfTeksti: async (pdf) => pdfTeksti(await lueTavut(pdf as File)),
        }}
      >
        {lapset}
      </KuitinLukuKonteksti.Provider>
    ),
  });

describe('demon sähköpostihaku', () => {
  it('siemenen puuttuva kuitti löytyy keksitystä viestistä eikä Gmailia avata', async () => {
    const { user, client } = await avaaDemo('/tarkistettavat?nayta=kuitit');
    await user.click(
      await screen.findByRole('button', { name: 'Etsi sähköpostista: Verkkokamera ja mikrofoni' }),
    );
    expect(document.querySelector('a[href*="mail.google"]')).toBeNull();
    const viesti = within(await screen.findByRole('region', { name: 'Löytynyt sähköposti' }));
    expect(viesti.getByText('Esimerkki: demossa sähköposti on keksitty.')).toBeInTheDocument();
    expect(viesti.getByText(/kuitti\.pdf · 279,00 € · alv 25,5 %/)).toBeInTheDocument();
    await user.click(viesti.getByRole('button', { name: 'Lisää tämä kuitti' }));
    expect(
      await screen.findByText('Kuitti lisätty: Verkkokamera ja mikrofoni.'),
    ).toBeInTheDocument();
    const kirjatut = await client.listaaTositteet({ bucket: 'kirjanpidossa' });
    expect(kirjatut.find((t) => t.otsikko === 'Verkkokamera ja mikrofoni')?.liitteita).toBe(1);
  });

  it('kaikki tiliotteen tuonnista puuttuvat kuitit löytyvät ja täsmäävät', async () => {
    const { user, client } = await avaaDemo('/tasmays');
    await user.click(await screen.findByRole('button', { name: 'Valitse tiliote' }));
    const tyolista = within(await screen.findByLabelText('työlista'));
    for (const ruutu of tyolista.getAllByRole('checkbox', { name: /Lumo|Pysäköinti|Junamatkat/ }))
      if (!(ruutu as HTMLInputElement).checked) await user.click(ruutu);
    await user.click(await screen.findByRole('button', { name: /^Vie tarkistettaviin/ }));
    await user.click(await screen.findByRole('link', { name: 'Tarkista ja kirjaa' }));
    await user.click(await screen.findByRole('button', { name: /^Kuitti puuttuu/ }));
    for (const [otsikko, tulos] of [
      ['Junamatkat Pohjola Oy', ' Alv 13,5 % täytetty.'],
      ['Pysäköinti Keskusta Oy', ' Alv 25,5 % täytetty.'],
      ['Kuvapankki Lumo Oy', ' Alv 25,5 % täytetty.'],
      ['Verkkokamera ja mikrofoni', ''],
    ]) {
      await user.click(
        await screen.findByRole('button', { name: `Etsi sähköpostista: ${otsikko}` }),
      );
      await user.click(await screen.findByRole('button', { name: 'Lisää tämä kuitti' }));
      expect(await screen.findByText(`Kuitti lisätty: ${otsikko}.${tulos}`)).toBeInTheDocument();
      await waitFor(() =>
        expect(
          screen.queryByRole('button', { name: `Etsi sähköpostista: ${otsikko}` }),
        ).not.toBeInTheDocument(),
      );
    }
    expect(screen.getByText('Kuitteja ei puutu.')).toBeInTheDocument();
    const juna = (await client.listaaTositteet({ bucket: 'luonnos' })).find((t) =>
      t.otsikko?.startsWith('Junamatkat'),
    );
    expect(juna?.viennit.map((v) => [v.tili, v.debet, v.kredit])).toEqual([
      [7200, 4132, 0],
      [1710, 558, 0],
      [1930, 0, 4690],
    ]);
  });

  it('vierailijan oman oston kuitti saa myyjän, päivän ja summan', async () => {
    const { aihe, liite } = demonSahkoposti({
      pvm: '2026-10-30',
      summa: Euro.fromCents(-1234),
      myyja: 'Kahvila Kulma',
    });
    expect(aihe).toBe('Kuitti ostoksestasi');
    const t = poimiKuittiTekstista(await pdfTeksti(liite.data));
    expect(t.ok && t.kuitti).toMatchObject({
      myyja: 'KAHVILA KULMA',
      pvm: '2026-10-30',
      bruttoSumma: 1234,
      alv: [{ kanta: 25.5 }],
    });
  });
});
