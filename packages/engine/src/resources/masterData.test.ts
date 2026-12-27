import type { Cents } from '@penni/euro';
import { describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../../../storage-memory/src/memory.js';
import {
  haeAsetukset,
  haeInit,
  paivitaAsetukset,
  paivitaInit,
  poistaTili,
  poistaTilikausi,
  putTili,
  putTilikausi,
} from './masterData.js';
import { poistaTosite, tallennaTosite } from './tositeResource.js';

const c = (n: number) => n as Cents;
const env = { aika: '2026-06-01T00:00:00.000Z' };

const seed = {
  tilit: [{ numero: 1900, tyyppi: 'ARP', nimi: { fi: 'Pankki' } }],
  tilikaudet: [{ alkaa: '2026-01-01', loppuu: '2026-12-31' }],
  asetukset: { Nimi: 'Oy' },
};

describe('master-data handlers', () => {
  it('haeInit returns the bundle', async () => {
    const s = createMemoryStorage(seed);
    const init = await haeInit(s);
    expect(init.asetukset.Nimi).toBe('Oy');
    expect(init.tilit).toHaveLength(1);
  });

  it('putTili upserts and is protected from paivitaInit', async () => {
    const s = createMemoryStorage(seed);
    await putTili(s, 1900, { numero: 1900, tyyppi: 'ARP', nimi: { fi: 'Oma pankki' } });
    await paivitaInit(s, { tilit: [{ numero: 1900, tyyppi: 'ARP', nimi: { fi: 'Malli' } }] });
    const init = await haeInit(s);
    expect(
      init.tilit.find((t) => Number((t as { numero: number }).numero) === 1900)?.nimi,
    ).toMatchObject({ fi: 'Oma pankki' });
  });

  it('paivitaAsetukset + haeAsetukset round-trip', async () => {
    const s = createMemoryStorage(seed);
    await paivitaAsetukset(s, { Maa: 'FI' });
    expect((await haeAsetukset(s)).Maa).toBe('FI');
  });

  it('putTilikausi adds a fiscal year; poistaTili removes an account', async () => {
    const s = createMemoryStorage(seed);
    await putTilikausi(s, '2027-01-01', { alkaa: '2027-01-01', loppuu: '2027-12-31' });
    expect((await haeInit(s)).tilikaudet).toHaveLength(2);
    await poistaTili(s, 1900);
    expect((await haeInit(s)).tilit).toHaveLength(0);
  });

  const tosite = (pvm: string, tila: number) => {
    const v = { pvm, tili: 1900, alvKoodi: 0, alvProsentti: 0 };
    return {
      pvm,
      tyyppi: 0,
      sarja: '',
      tila,
      viennit: [
        { ...v, debet: c(100), kredit: c(0) },
        { ...v, debet: c(0), kredit: c(100) },
      ],
    };
  };

  it.each([100, 50])('tiliä, jolla on vientejä (tila %i), ei voi poistaa', async (tila) => {
    const s = createMemoryStorage(seed);
    const t = await tallennaTosite(s, tosite('2026-05-01', tila), env);
    await expect(poistaTili(s, 1900)).rejects.toMatchObject({ code: 'TILILLA_VIENTEJA' });
    expect((await haeInit(s)).tilit).toHaveLength(1);
    // Samannumeroinen otsikko ei kanna vientejä: sen saa poistaa.
    await poistaTili(s, 1900, 2);
    expect((await haeInit(s)).tilit).toHaveLength(1);
    // Poistettu tosite ei estä.
    await poistaTosite(s, t.id, env);
    await poistaTili(s, 1900);
    expect((await haeInit(s)).tilit).toHaveLength(0);
  });

  it.each([100, 50])('tilikautta, jolla on tosite (tila %i), ei voi poistaa', async (tila) => {
    const s = createMemoryStorage(seed);
    await putTilikausi(s, '2027-01-01', { alkaa: '2027-01-01', loppuu: '2027-12-31' });
    await tallennaTosite(s, tosite('2026-05-01', tila), env);
    await expect(poistaTilikausi(s, '2026-01-01')).rejects.toMatchObject({
      code: 'TILIKAUDELLA_TOSITTEITA',
    });
    await poistaTilikausi(s, '2027-01-01'); // tyhjän ja avoimen saa poistaa
    expect((await haeInit(s)).tilikaudet).toHaveLength(1);
  });

  it('lukittua tilikautta ei voi poistaa tyhjänäkään', async () => {
    const s = createMemoryStorage({ ...seed, asetukset: { TilitPaatetty: '2026-12-31' } });
    await expect(poistaTilikausi(s, '2026-01-01')).rejects.toMatchObject({ code: 'PVMLUKITTU' });
    expect((await haeInit(s)).tilikaudet).toHaveLength(1);
  });
});
