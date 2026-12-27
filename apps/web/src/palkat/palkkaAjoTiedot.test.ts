import { TYONTEKIJA_A, TYONTEKIJA_B, luonnosA, palkkaSiemen } from '@/test/palkkaFikstuuri';
import { InProcessClient } from '@penni/asiakas';
import type { Cents } from '@penni/euro';
import { createMemoryStorage } from '@penni/storage-memory';
import { describe, expect, it } from 'vitest';
import { haePalkkaAjot, paallekkaisetAjot, vanhentuneetPidatykset } from './palkkaAjoTiedot';
import { tallennaPalkkaAjo } from './tallennaPalkkaAjo';

const NYT = '2026-11-01T08:00:00.000Z';
const c = (n: number) => n as Cents;

/** A:n tuloraja 7 000 €: kolmas 3 020 €:n maksu ylittää sen osittain. */
const PIENI_RAJA = {
  ...TYONTEKIJA_A,
  verokortit: TYONTEKIJA_A.verokortit.map((k) => ({ ...k, tuloraja: c(700_000) })),
};

function kirja(tyontekijat = [TYONTEKIJA_A, TYONTEKIJA_B]) {
  const siemen = palkkaSiemen({ PalkatTyontekijat: JSON.stringify(tyontekijat) });
  return new InProcessClient(createMemoryStorage(siemen), () => NYT);
}

describe('paallekkaisetAjot', () => {
  it('sama henkilö ja päällekkäinen kausi; muu kausi, muu henkilö ja oma ajo eivät kuulu', async () => {
    const client = kirja();
    await tallennaPalkkaAjo(client, luonnosA('2026-09-30'), undefined, () => NYT);
    const loka = await tallennaPalkkaAjo(client, luonnosA('2026-10-31'), undefined, () => NYT);
    const ajot = await haePalkkaAjot(client);
    const puolikas = { ...luonnosA('2026-10-15'), maksupaiva: '2026-11-05' };
    expect(paallekkaisetAjot(ajot, puolikas)).toEqual([
      { id: loka.id, pvm: '2026-10-31', nimet: ['Testinen Aino'] },
    ]);
    expect(paallekkaisetAjot(ajot, puolikas, loka.id)).toEqual([]);
    expect(
      paallekkaisetAjot(ajot, {
        ...puolikas,
        syotteet: [{ tyontekijaId: TYONTEKIJA_B.id, rivit: [] }],
      }),
    ).toEqual([]);
  });
});

describe('vanhentuneetPidatykset', () => {
  async function kolmeKuukautta() {
    const client = kirja([PIENI_RAJA]);
    for (const pvm of ['2026-08-31', '2026-09-30', '2026-10-31'])
      await tallennaPalkkaAjo(client, luonnosA(pvm), undefined, () => NYT);
    const vanhat = async () => vanhentuneetPidatykset(await haePalkkaAjot(client), [PIENI_RAJA]);
    return { client, vanhat };
  }

  it('muuttumattomat ajot ovat ajan tasalla', async () => {
    const { vanhat } = await kolmeKuukautta();
    expect(await vanhat()).toEqual([]);
  });

  it('aiemman ajon poisto muuttaa tulorajan ylitystä; uudelleentallennus korjaa', async () => {
    const { client, vanhat } = await kolmeKuukautta();
    await client.poistaTosite(1);
    expect(await vanhat()).toEqual([{ id: 3, pvm: '2026-10-31', nimet: ['Testinen Aino'] }]);
    await tallennaPalkkaAjo(client, luonnosA('2026-10-31'), 3, () => NYT);
    expect(await vanhat()).toEqual([]);
  });

  it('jälkikäteen aiemmalle päivälle lisätty ajo vanhentaa myöhemmät ylittävät', async () => {
    const { client, vanhat } = await kolmeKuukautta();
    await tallennaPalkkaAjo(client, luonnosA('2026-07-31'), undefined, () => NYT);
    expect((await vanhat()).map((a) => a.id)).toEqual([2, 3]);
  });

  it('kertymä muuttuu, mutta tuloraja ei ylity: ei huomautusta', async () => {
    const client = kirja();
    await tallennaPalkkaAjo(client, luonnosA('2026-09-30'), undefined, () => NYT);
    await tallennaPalkkaAjo(client, luonnosA('2026-10-31'), undefined, () => NYT);
    await client.poistaTosite(1);
    expect(vanhentuneetPidatykset(await haePalkkaAjot(client), [TYONTEKIJA_A])).toEqual([]);
  });
});
