import { renderWithProviders } from '@/test/renderWithProviders';
import type { KpClient } from '@penni/asiakas';
import { ResourceError, TositeTila, TositeTyyppi } from '@penni/engine';
import type { ListattuTosite } from '@penni/engine';
import { Euro } from '@penni/euro';
import { act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useKirjaaValitut } from './useKirjaaValitut.js';

const luonnos = (pvm: string, otsikko: string) => ({
  pvm,
  tyyppi: TositeTyyppi.MENO,
  tila: TositeTila.LUONNOS,
  sarja: '',
  otsikko,
  viite: '1232',
  viennit: [7800, 1910].map((tili, i) => ({
    tili,
    debet: Euro.fromCents(i === 0 ? 1000 : 0),
    kredit: Euro.fromCents(i === 0 ? 0 : 1000),
    pvm,
    alvKoodi: 0,
    alvProsentti: 0,
    // Kentät, joita ruudukko ei tunne, eivät saa kadota kirjattaessa.
    ...(i === 1 ? { arkistotunnus: `ark-${otsikko}` } : {}),
  })),
});

async function ajo(otsikot: [string, string][]) {
  let hook: ReturnType<typeof useKirjaaValitut> | undefined;
  function Koe() {
    hook = useKirjaaValitut();
    return null;
  }
  const { client } = await renderWithProviders(<Koe />, {
    seed: async (c: KpClient) => {
      for (const [numero, tyyppi, nimi] of [
        [1910, 'ARP', 'Pankkitili'],
        [7800, 'D', 'Tarvikkeet'],
      ] as const)
        await c.tallennaTili(numero, { numero, tyyppi, nimi: { fi: nimi } });
      await c.tallennaTilikausi('2026-01-01', { alkaa: '2026-01-01', loppuu: '2026-12-31' });
      for (const [pvm, otsikko] of otsikot) await c.luoTosite(luonnos(pvm, otsikko));
    },
  });
  const rivit = await client.listaaTositteet({ bucket: 'luonnos' });
  const kirjaa = async (t: readonly ListattuTosite[]) => {
    let tulos: Awaited<ReturnType<NonNullable<typeof hook>['kirjaa']>> | undefined;
    await act(async () => {
      tulos = await hook?.kirjaa(t);
    });
    return tulos;
  };
  const kirjatut = async () =>
    (await client.listaaTositteet({ bucket: 'kirjanpidossa' }))
      .sort((a, b) => a.tunniste - b.tunniste)
      .map((t) => [t.tunniste, t.otsikko]);
  const nimella = (o: string) => rivit.find((t) => t.otsikko === o) as ListattuTosite;
  return { client, rivit, kirjaa, kirjatut, nimella };
}

describe('useKirjaaValitut', () => {
  it('kirjaa päiväjärjestyksessä aukottomin numeroin ja säilyttää tositteen kentät', async () => {
    const { client, rivit, kirjaa, kirjatut } = await ajo([
      ['2026-03-10', 'C'],
      ['2026-03-01', 'A'],
      ['2026-03-05', 'B'],
    ]);
    expect(await kirjaa(rivit)).toEqual({ kirjattu: 3, virheet: new Map() });
    expect(await kirjatut()).toEqual([
      [1, 'A'],
      [2, 'B'],
      [3, 'C'],
    ]);
    const [a] = await client.listaaTositteet({ bucket: 'kirjanpidossa', pvm: '2026-03-01' });
    expect(a?.viite).toBe('1232');
    expect(a?.viennit[1]?.arkistotunnus).toBe('ark-A');
  });

  it('yhden virhe ei pysäytä muita, ja virhe palautuu rivin tunnuksella', async () => {
    const { client, rivit, kirjaa, kirjatut, nimella } = await ajo([
      ['2026-03-01', 'A'],
      ['2026-03-05', 'B'],
      ['2026-03-10', 'C'],
    ]);
    const paivita = client.paivitaTosite.bind(client);
    vi.spyOn(client, 'paivitaTosite').mockImplementation(async (id, syote) => {
      if (id === nimella('B').id) throw new ResourceError('PVMLUKITTU', 'lukittu');
      return paivita(id, syote);
    });
    expect(await kirjaa(rivit)).toEqual({
      kirjattu: 2,
      virheet: new Map([[nimella('B').id, 'Tosite osuu lukittuun tilikauteen.']]),
    });
    expect(await kirjatut()).toEqual([
      [1, 'A'],
      [2, 'C'],
    ]);
  });

  it('muualla muuttunutta, kirjattua tai poistettua luonnosta ei kirjata', async () => {
    const { client, rivit, kirjaa, kirjatut, nimella } = await ajo([
      ['2026-03-01', 'A'],
      ['2026-03-05', 'B'],
      ['2026-03-10', 'C'],
    ]);
    const { id, tunniste: _t, liitteita: _l, ...a } = nimella('A');
    await client.paivitaTosite(id, { ...a, otsikko: 'A2' });
    await client.poistaTosite(nimella('B').id);
    const { id: cId, tunniste: _ct, liitteita: _cl, ...c } = nimella('C');
    await client.paivitaTosite(cId, { ...c, tila: TositeTila.KIRJANPIDOSSA });

    const tulos = await kirjaa(rivit);
    expect(tulos?.kirjattu).toBe(0);
    expect(tulos?.virheet.get(id)).toBe('Luonnos on muuttunut. Tarkista rivi ja kirjaa uudelleen.');
    expect(tulos?.virheet.get(nimella('B').id)).toBe('Luonnosta ei enää ole.');
    expect(tulos?.virheet.get(cId)).toBe('Tosite on jo kirjattu.');
    expect(await kirjatut()).toEqual([[1, 'C']]);
  });
});
