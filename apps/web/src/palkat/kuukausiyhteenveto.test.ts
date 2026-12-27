import { poistaPalkkaAjo, tallennaPalkkaAjo } from '@/palkat/tallennaPalkkaAjo';
import { TYONTEKIJA_B, luonnosA, palkkaSiemen } from '@/test/palkkaFikstuuri';
import { InProcessClient } from '@penni/asiakas';
import { type StoredTosite, TositeTila, TositeTyyppi, type TositeVienti } from '@penni/engine';
import type { Cents } from '@penni/euro';
import { createMemoryStorage } from '@penni/storage-memory';
import { describe, expect, it } from 'vitest';
import {
  avoimetOmaVeroErat,
  eraSaldot,
  ilmoituksettomatKuukaudet,
  kirjatutMaksut,
  kohdistetutMaksut,
  kuukausiyhteenvedot,
  maksuViennit,
} from './kuukausiyhteenveto';
import { merkitseKirjattuMaksu, peruMaksumerkinta } from './merkitseKirjattuMaksu';
import { lueErillisilmoitukset } from './usePalkatAsetukset';

const c = (n: number) => n as Cents;
const NYT = '2026-04-01T08:00:00.000Z';
const EI_SALDOJA = { tyel: c(0), tvr: c(0) };

const summa = (viennit: readonly TositeVienti[], puoli: 'debet' | 'kredit') =>
  viennit.reduce((a, v) => a + v[puoli], 0);

function kirja(asetukset: Record<string, string> = {}) {
  const storage = createMemoryStorage(palkkaSiemen(asetukset));
  return { storage, client: new InProcessClient(storage, () => NYT) };
}

/** Kaksi ajoa huhtikuulle (A 1.4. ja B 15.4.) ja yksi toukokuulle (A 1.5.). */
async function kolmeAjoa(asetukset: Record<string, string> = {}) {
  const { storage, client } = kirja(asetukset);
  await tallennaPalkkaAjo(client, luonnosA('2026-04-01'), undefined, () => NYT);
  await tallennaPalkkaAjo(
    client,
    {
      maksupaiva: '2026-04-15',
      kausiAlkaa: '2026-04-01',
      kausiLoppuu: '2026-04-15',
      syotteet: [
        {
          tyontekijaId: TYONTEKIJA_B.id,
          rivit: [{ laji: 'kuukausipalkka', selite: 'Palkka 4/2026', summa: c(200_000) }],
        },
      ],
    },
    undefined,
    () => NYT,
  );
  await tallennaPalkkaAjo(client, luonnosA('2026-05-01'), undefined, () => NYT);
  return { storage, client, tositteet: await client.listaaTositteet({}) };
}

describe('maksuViennit', () => {
  const erat = [
    { era: 7, avoin: c(65_000) },
    { era: 9, avoin: c(10_000) },
  ];

  it('debet jokaiselle avoimelle erälle, loput ilman erää, pankista koko summa', () => {
    const viennit = maksuViennit({
      pvm: '2026-05-12',
      pankkitili: 1910,
      summa: c(100_000),
      erat,
      omaVeroTili: 2920,
    });
    const verot = viennit.filter((v) => v.tili === 2920);
    expect(verot.map((v) => [v.era, v.debet, v.kredit])).toEqual([
      [7, 65_000, 0],
      [9, 10_000, 0],
      [undefined, 25_000, 0],
    ]);
    const pankki = viennit.filter((v) => v.tili === 1910);
    expect(pankki.map((v) => [v.era, v.debet, v.kredit])).toEqual([[undefined, 0, 100_000]]);
    expect(viennit).toHaveLength(4);
    expect(summa(viennit, 'debet')).toBe(summa(viennit, 'kredit'));
    expect(viennit.every((v) => v.pvm === '2026-05-12')).toBe(true);
  });

  it('täsmälleen avoin summa: ei erätöntä riviä', () => {
    const viennit = maksuViennit({
      pvm: '2026-05-12',
      pankkitili: 1910,
      summa: c(75_000),
      erat,
      omaVeroTili: 2920,
    });
    expect(viennit.map((v) => v.era)).toEqual([7, 9, undefined]);
    expect(viennit[2]?.tili).toBe(1910);
  });

  it('summa alle avoimien erien: virhe', () => {
    expect(() =>
      maksuViennit({
        pvm: '2026-05-12',
        pankkitili: 1910,
        summa: c(70_000),
        erat,
        omaVeroTili: 2920,
      }),
    ).toThrow(/pienempi/);
  });

  it('erän oma tili voittaa OmaVero-tilin; liikaa maksettu erä kirjataan kreditiin', () => {
    const viennit = maksuViennit({
      pvm: '2026-05-12',
      pankkitili: 1910,
      summa: c(9_000),
      erat: [
        { era: 7, avoin: c(10_000), tili: 2925 },
        { era: 9, avoin: c(-2_000) },
      ],
      omaVeroTili: 2920,
    });
    expect(viennit.map((v) => [v.tili, v.era, v.debet, v.kredit])).toEqual([
      [2925, 7, 10_000, 0],
      [2920, 9, 0, 2_000],
      [2920, undefined, 1_000, 0],
      [1910, undefined, 0, 9_000],
    ]);
    expect(summa(viennit, 'debet')).toBe(summa(viennit, 'kredit'));
  });
});

describe('kuukausiyhteenvedot', () => {
  it('ryhmittelee maksukuukauden mukaan, uusin ensin, ja laskee verot tilannekuvista', async () => {
    const { tositteet } = await kolmeAjoa();
    const kuukaudet = kuukausiyhteenvedot(
      tositteet,
      eraSaldot(tositteet),
      { '2026-04': { pvm: '2026-05-04', sava: c(9_588) } },
      { tyel: c(111), tvr: c(222) },
    );
    expect(kuukaudet.map((k) => k.kuukausi)).toEqual(['2026-05', '2026-04']);
    const huhti = kuukaudet[1];
    // A: 3 020,00 × 20 % = 604,00 ja × 1,91 % = 57,68; B: 2 000,00 × 10 % = 200,00 ja 38,20
    expect(huhti).toMatchObject({
      ennakonpidatys: 80_400,
      sava: 9_588,
      avoinEra: 89_988,
      erillisilmoitusLahetetty: '2026-05-04',
      erillisilmoitusSava: 9_588,
      erillisilmoitusMaarapaiva: '2026-05-05',
      omaVeroEraPaiva: '2026-05-12',
      tyelVelka: 111,
      tvrVelka: 222,
    });
    expect(huhti?.ajot).toEqual([
      { tositeId: 1, maksupaiva: '2026-04-01', maarapaiva: '2026-04-07' },
      { tositeId: 2, maksupaiva: '2026-04-15', maarapaiva: '2026-04-20' },
    ]);
    expect(kuukaudet[0]?.erillisilmoitusLahetetty).toBeUndefined();
    expect(kuukaudet[0]).toMatchObject({ ennakonpidatys: 60_400, sava: 5_768 });
  });

  it('merkitty tai pyydetty kuukausi ilman palkka-ajoja on mukana nollina', () => {
    const kuukaudet = kuukausiyhteenvedot(
      [],
      new Map(),
      { '2026-02': { pvm: '2026-03-02' } },
      EI_SALDOJA,
      ['2026-03'],
    );
    expect(kuukaudet.map((k) => [k.kuukausi, k.ajot, k.sava, k.avoinEra])).toEqual([
      ['2026-03', [], 0, 0],
      ['2026-02', [], 0, 0],
    ]);
  });

  it('poistettu ajo ja tosite ilman tilannekuvaa eivät ole mukana', async () => {
    const { client } = await kolmeAjoa();
    await client.poistaTosite(3);
    await client.luoTosite({
      pvm: '2026-03-10',
      tyyppi: TositeTyyppi.PALKKA,
      sarja: 'P',
      viennit: [
        {
          tili: 5000,
          debet: c(100),
          kredit: c(0),
          pvm: '2026-03-10',
          alvKoodi: 0,
          alvProsentti: 0,
        },
        {
          tili: 1910,
          debet: c(0),
          kredit: c(100),
          pvm: '2026-03-10',
          alvKoodi: 0,
          alvProsentti: 0,
        },
      ],
    });
    const kaikki: StoredTosite[] = [
      ...(await client.listaaTositteet({})),
      ...(await client.listaaTositteet({ bucket: 'poistetut' })),
    ];
    expect(kaikki.some((t) => t.tila === TositeTila.POISTETTU)).toBe(true);
    expect(
      kuukausiyhteenvedot(kaikki, eraSaldot(kaikki), {}, EI_SALDOJA).map((k) => k.kuukausi),
    ).toEqual(['2026-04']);
  });
});

describe('kesken jäänyt tallennus', () => {
  it('ajo ilman erää on avoin, ei maksettu; muokkaus korjaa', async () => {
    const { client } = kirja();
    const paivita = client.paivitaTosite.bind(client);
    client.paivitaTosite = async () => {
      throw new Error('yhteys katkesi');
    };
    await expect(
      tallennaPalkkaAjo(client, luonnosA('2026-04-01'), undefined, () => NYT),
    ).rejects.toMatchObject({ koodi: 'KESKEN' });
    client.paivitaTosite = paivita;

    const huhti = async () => {
      const t = await client.listaaTositteet({});
      return kuukausiyhteenvedot(t, eraSaldot(t), {}, EI_SALDOJA)[0];
    };
    expect(await huhti()).toMatchObject({
      avoinEra: 66_168,
      keskenAjot: [{ tositeId: 1, maksupaiva: '2026-04-01', lahetetty: false }],
    });
    await tallennaPalkkaAjo(client, luonnosA('2026-04-01'), 1, () => NYT);
    expect(await huhti()).toMatchObject({ avoinEra: 66_168, keskenAjot: [] });
  });

  it('pelkkä verovapaa korvaus ei jää kesken', async () => {
    const { client } = kirja();
    const l = luonnosA('2026-04-01');
    l.syotteet[0]?.rivit.splice(0, 2);
    await tallennaPalkkaAjo(client, l, undefined, () => NYT);
    const t = await client.listaaTositteet({});
    expect(kuukausiyhteenvedot(t, eraSaldot(t), {}, EI_SALDOJA)[0]).toMatchObject({
      avoinEra: 0,
      keskenAjot: [],
    });
  });
});

describe('avoimetOmaVeroErat ja eraSaldot', () => {
  it('maksu sulkee kuukauden erät; muiden kuukausien erät jäävät auki', async () => {
    const { client, storage, tositteet } = await kolmeAjoa();
    expect(await storage.queryErat({})).toEqual(eraSaldot(tositteet));
    const erat = avoimetOmaVeroErat(tositteet, '2026-04');
    expect(erat).toEqual([
      { era: 1, avoin: 66_168, tili: 2920 },
      { era: 2, avoin: 23_820, tili: 2920 },
    ]);
    await client.luoTosite({
      pvm: '2026-05-12',
      tyyppi: TositeTyyppi.SIIRTO,
      sarja: '',
      otsikko: 'OmaVero-maksu',
      viennit: maksuViennit({
        pvm: '2026-05-12',
        pankkitili: 1910,
        summa: c(100_000),
        erat,
        omaVeroTili: 2920,
      }),
    });
    const jalkeen = await client.listaaTositteet({});
    expect(avoimetOmaVeroErat(jalkeen, '2026-04')).toEqual([]);
    expect(avoimetOmaVeroErat(jalkeen, '2026-05')).toHaveLength(1);
    const saldot = await storage.queryErat({});
    expect([saldot.get(1), saldot.get(2), saldot.get(3)]).toEqual([0, 0, -66_168]);
  });

  it('eri tilit ennakonpidätykselle ja savalle: erä avataan tileittäin', async () => {
    const { tositteet } = await kolmeAjoa({
      palkkatilit: JSON.stringify({
        EP: 2920,
        SB: 2930,
        TL: 2935,
        TT: 2935,
        KM: 7210,
        LU: 5050,
        LV: 5055,
        SV: 5700,
        EL: 5500,
        TV: 5710,
      }),
    });
    expect(avoimetOmaVeroErat(tositteet, '2026-05')).toEqual([
      { era: 3, avoin: 5_768, tili: 2930 },
      { era: 3, avoin: 60_400, tili: 2920 },
    ]);
  });
});

describe('kirjatutMaksut ja merkitseKirjattuMaksu', () => {
  const v = (tili: number, debet: number, kredit: number, muut: Partial<TositeVienti> = {}) => ({
    tili,
    debet: c(debet),
    kredit: c(kredit),
    pvm: '2026-05-12',
    alvKoodi: 0,
    alvProsentti: 0,
    ...muut,
  });
  /** Tiliotteelta kirjattu maksu ilman erää. */
  const pankista = (client: InProcessClient, viennit: TositeVienti[], tyyppi: number) =>
    client.luoTosite({ pvm: '2026-05-12', tyyppi, sarja: '', otsikko: 'Verohallinto', viennit });

  const tilit = async (client: InProcessClient) => {
    const saldot = new Map<number, number>();
    for (const t of await client.listaaTositteet({}))
      for (const r of t.viennit) saldot.set(r.tili, (saldot.get(r.tili) ?? 0) + r.debet - r.kredit);
    return saldot;
  };

  it('isompi maksu: erät omille riveilleen, loput ilman erää, saldot ja kentät ennallaan', async () => {
    const { client, storage } = await kolmeAjoa();
    const maksu = await pankista(
      client,
      [
        v(2920, 100_000, 0, { selite: 'Verot', kumppani: 7 }),
        v(1910, 0, 100_000, { arkistotunnus: 'ABC1' }),
      ],
      TositeTyyppi.MENO,
    );
    const ennen = await tilit(client);
    const [loytyi, ...muut] = kirjatutMaksut(await client.listaaTositteet({}), '2026-04');
    expect(muut).toEqual([]);
    expect(loytyi).toMatchObject({ pvm: '2026-05-12', summa: 100_000, tosite: { id: maksu.id } });

    await merkitseKirjattuMaksu(client, '2026-04', maksu.id);
    const t = await client.haeTosite(maksu.id);
    expect(t).toMatchObject({ tunniste: maksu.tunniste, tyyppi: TositeTyyppi.MENO });
    expect(t?.viennit).toMatchObject([
      { tili: 2920, debet: 66_168, era: 1, selite: 'Verot', kumppani: 7 },
      { tili: 2920, debet: 23_820, era: 2, selite: 'Verot', kumppani: 7 },
      { tili: 2920, debet: 10_012, selite: 'Verot', kumppani: 7 },
      { tili: 1910, kredit: 100_000, arkistotunnus: 'ABC1' },
    ]);
    expect(t?.viennit[2]?.era).toBeUndefined();
    expect(await tilit(client)).toEqual(ennen);
    expect(avoimetOmaVeroErat(await client.listaaTositteet({}), '2026-04')).toEqual([]);
    // Lokissa on sekä alkuperäinen että muutettu tosite.
    expect(await storage.getLoki(maksu.id)).toHaveLength(2);
    // Jo kohdistettu maksu ei kelpaa toiselle kuukaudelle, ellei loppuosa riitä.
    expect(kirjatutMaksut(await client.listaaTositteet({}), '2026-05')).toEqual([]);
  });

  it('täsmäävä vienti käytetään ennen muita saman tositteen maksuja', async () => {
    const { client } = await kolmeAjoa();
    const maksu = await pankista(
      client,
      [
        v(2920, 120_000, 0, { selite: 'alv' }),
        v(2920, 89_988, 0, { selite: 'palkat' }),
        v(1910, 0, 209_988),
      ],
      TositeTyyppi.TILIOTE,
    );
    await merkitseKirjattuMaksu(client, '2026-04', maksu.id);
    const t = await client.haeTosite(maksu.id);
    expect(t?.viennit.map((r) => [r.selite ?? '', r.debet, r.era ?? null])).toEqual([
      ['alv', 120_000, null],
      ['palkat', 66_168, 1],
      ['palkat', 23_820, 2],
      ['', 0, null],
    ]);
  });

  it('ehdokkaita eivät ole liian pieni, palkkaa edeltävä, luonnos eikä alv-laskelma', async () => {
    const { client } = await kolmeAjoa();
    await pankista(client, [v(2920, 89_987, 0), v(1910, 0, 89_987)], TositeTyyppi.MENO);
    const aiemmin = { pvm: '2026-03-12' };
    await client.luoTosite({
      ...aiemmin,
      tyyppi: TositeTyyppi.MENO,
      sarja: '',
      viennit: [v(2920, 200_000, 0, aiemmin), v(1910, 0, 200_000, aiemmin)],
    });
    await client.luoTosite({
      pvm: '2026-05-12',
      tyyppi: TositeTyyppi.MENO,
      tila: TositeTila.LUONNOS,
      sarja: '',
      viennit: [v(2920, 200_000, 0), v(1910, 0, 200_000)],
    });
    await pankista(client, [v(2920, 200_000, 0), v(8380, 0, 200_000)], TositeTyyppi.ALVLASKELMA);
    expect(
      kirjatutMaksut(
        [
          ...(await client.listaaTositteet({})),
          ...(await client.listaaTositteet({ bucket: 'luonnos' })),
        ],
        '2026-04',
      ),
    ).toEqual([]);
  });

  /** Kaksi samansuuruista kuukautta (661,68 €): palkat 10.4. ja 8.5. */
  async function huhtiJaTouko() {
    const { storage, client } = kirja();
    await tallennaPalkkaAjo(client, luonnosA('2026-04-10'), undefined, () => NYT);
    await tallennaPalkkaAjo(client, luonnosA('2026-05-08'), undefined, () => NYT);
    return { storage, client };
  }
  const maksa = (client: InProcessClient, pvm: string, summa: number, tila?: number) =>
    client.luoTosite({
      pvm,
      tyyppi: TositeTyyppi.MENO,
      sarja: '',
      ...(tila !== undefined ? { tila } : {}),
      viennit: [v(2920, summa, 0, { pvm }), v(1910, 0, summa, { pvm })],
    });
  /** Kuukauden ehdokkaiden id:t tuoreesta kirjasta. */
  const ehdokkaat = async (client: InProcessClient, kuukausi: string) =>
    kirjatutMaksut(
      await client.listaaTositteet({}),
      kuukausi,
      await client.listaaTositteet({ bucket: 'luonnos' }),
    ).map((m) => m.tosite.id);

  it('maksu kuuluu vanhimmalle avoimelle kuukaudelle, jonka se kattaa', async () => {
    const { client } = await huhtiJaTouko();
    const eka = await maksa(client, '2026-05-12', 66_168);
    expect(await ehdokkaat(client, '2026-04')).toEqual([eka.id]);
    expect(await ehdokkaat(client, '2026-05')).toEqual([]);
    await expect(merkitseKirjattuMaksu(client, '2026-05', eka.id)).rejects.toMatchObject({
      koodi: 'SYOTE',
    });
    await merkitseKirjattuMaksu(client, '2026-04', eka.id);
    const toka = await maksa(client, '2026-06-12', 66_168);
    expect(await ehdokkaat(client, '2026-05')).toEqual([toka.id]);
  });

  it('kaksi maksua ja kaksi kuukautta: kummallekin omansa, eikä toukokuuta kirjata kahdesti', async () => {
    const { client } = await huhtiJaTouko();
    const kesa = await maksa(client, '2026-06-12', 66_168);
    const touko = await maksa(client, '2026-05-12', 66_168);
    expect(await ehdokkaat(client, '2026-04')).toEqual([touko.id]);
    expect(await ehdokkaat(client, '2026-05')).toEqual([kesa.id]);
  });

  it('kesken jäänyt vanhempi kuukausi varaa maksunsa, vaikka sitä ei voi vielä kohdistaa', async () => {
    const { client } = await huhtiJaTouko();
    const maksu = await maksa(client, '2026-05-12', 66_168);
    const tositteet = (await client.listaaTositteet({})).map((t) =>
      t.id === 1 ? { ...t, viennit: t.viennit.map(({ era: _era, ...r }) => r) } : t,
    );
    expect(kirjatutMaksut(tositteet, '2026-05')).toEqual([]);
    expect(kirjatutMaksut(tositteet, '2026-04')).toEqual([]);
    expect(maksu.id).toBe(3);
  });

  it('merkinnän voi perua: erä poistuu, saldot säilyvät ja loki pitää vanhan', async () => {
    const { client, storage } = await huhtiJaTouko();
    const maksu = await maksa(client, '2026-05-12', 100_000);
    const ennen = await tilit(client);
    await merkitseKirjattuMaksu(client, '2026-04', maksu.id);
    const maksut = kohdistetutMaksut(await client.listaaTositteet({}), '2026-04');
    expect(maksut).toMatchObject([{ tosite: { id: maksu.id }, pvm: '2026-05-12', summa: 66_168 }]);
    expect(kohdistetutMaksut(await client.listaaTositteet({}), '2026-05')).toEqual([]);

    await peruMaksumerkinta(client, '2026-04', maksu.id);
    const t = await client.haeTosite(maksu.id);
    expect(t?.viennit.some((r) => r.era != null)).toBe(false);
    expect(t).toMatchObject({ tunniste: maksu.tunniste, tyyppi: TositeTyyppi.MENO });
    expect(await tilit(client)).toEqual(ennen);
    expect(await storage.getLoki(maksu.id)).toHaveLength(3);
    // Kahteen vientiin jaettu maksu kelpaa taas samalle kuukaudelle.
    expect(await ehdokkaat(client, '2026-04')).toEqual([maksu.id]);
    await merkitseKirjattuMaksu(client, '2026-04', maksu.id);
    expect(avoimetOmaVeroErat(await client.listaaTositteet({}), '2026-04')).toEqual([]);
  });

  it('peruminen ei koske muiden kuukausien eriä eikä lukittua kautta', async () => {
    const { client } = await huhtiJaTouko();
    const maksu = await maksa(client, '2026-06-12', 132_336);
    await merkitseKirjattuMaksu(client, '2026-04', maksu.id);
    await merkitseKirjattuMaksu(client, '2026-05', maksu.id);
    await peruMaksumerkinta(client, '2026-04', maksu.id);
    const erat = async () =>
      (await client.haeTosite(maksu.id))?.viennit.flatMap((r) => (r.era ? [r.era] : []));
    expect(await erat()).toEqual([2]);
    await client.paivitaAsetukset({ TilitPaatetty: '2026-06-30' });
    await expect(peruMaksumerkinta(client, '2026-05', maksu.id)).rejects.toMatchObject({
      code: 'PVMLUKITTU',
    });
    expect(await erat()).toEqual([2]);
  });

  it('poistetun ajon erä on vapaa: uudelleen tehty ajo löytää maksunsa', async () => {
    const { client } = kirja();
    const eka = await tallennaPalkkaAjo(client, luonnosA('2026-04-10'), undefined, () => NYT);
    const maksu = await maksa(client, '2026-05-12', 100_000);
    await merkitseKirjattuMaksu(client, '2026-04', maksu.id);
    await poistaPalkkaAjo(client, eka.id, () => true);
    const uusi = await tallennaPalkkaAjo(client, luonnosA('2026-04-10'), undefined, () => NYT);
    expect(await ehdokkaat(client, '2026-04')).toEqual([maksu.id]);

    await merkitseKirjattuMaksu(client, '2026-04', maksu.id);
    const t = await client.haeTosite(maksu.id);
    expect(t?.viennit.map((r) => [r.debet, r.era ?? null])).toEqual([
      [66_168, uusi.id],
      [33_832, null],
      [0, null],
    ]);
  });

  it('elävän tositteen erä ei ole vapaa', async () => {
    const { client } = await huhtiJaTouko();
    const maksu = await maksa(client, '2026-05-12', 66_168);
    await merkitseKirjattuMaksu(client, '2026-04', maksu.id);
    expect(await ehdokkaat(client, '2026-05')).toEqual([]);
  });

  it('luonnosmaksu löytyy varoitusta varten, mutta sitä ei voi merkitä', async () => {
    const { client } = await huhtiJaTouko();
    const luonnos = await maksa(client, '2026-05-12', 66_168, TositeTila.LUONNOS);
    const [m] = kirjatutMaksut(
      await client.listaaTositteet({}),
      '2026-04',
      await client.listaaTositteet({ bucket: 'luonnos' }),
    );
    expect(m).toMatchObject({ tosite: { id: luonnos.id }, luonnos: true, kohdistettu: null });
    await expect(merkitseKirjattuMaksu(client, '2026-04', luonnos.id)).rejects.toMatchObject({
      koodi: 'SYOTE',
    });
  });

  it('täsmäävä summa tunnistetaan myös yksittäisestä viennistä', async () => {
    const { client } = await huhtiJaTouko();
    await maksa(client, '2026-05-12', 100_000);
    const tasmaa = async () =>
      kirjatutMaksut(await client.listaaTositteet({}), '2026-04').map((m) => m.tasmaa);
    expect(await tasmaa()).toEqual([false]);
    await pankista(
      client,
      [v(2920, 50_000, 0), v(2920, 66_168, 0), v(1910, 0, 116_168)],
      TositeTyyppi.TILIOTE,
    );
    expect(await tasmaa()).toEqual([true]);
  });

  it('lukitulla kaudella maksutositetta ei muuteta', async () => {
    const { client } = await kolmeAjoa();
    const maksu = await pankista(
      client,
      [v(2920, 89_988, 0), v(1910, 0, 89_988)],
      TositeTyyppi.MENO,
    );
    await client.paivitaAsetukset({ TilitPaatetty: '2026-05-31' });
    await expect(merkitseKirjattuMaksu(client, '2026-04', maksu.id)).rejects.toMatchObject({
      code: 'PVMLUKITTU',
    });
    expect((await client.haeTosite(maksu.id))?.viennit).toEqual(maksu.viennit);
  });
});

describe('lueErillisilmoitukset', () => {
  const lue = (arvo: unknown) =>
    lueErillisilmoitukset({ PalkatErillisilmoitukset: JSON.stringify(arvo) });

  it('lukee uuden ja vanhan muodon', () => {
    expect(
      lue({
        '2026-01': '2026-02-03',
        '2026-02': { pvm: '2026-03-03', sava: null },
        '2026-03': { pvm: '2026-04-03', sava: 5768 },
      }),
    ).toEqual({
      '2026-01': { pvm: '2026-02-03' },
      '2026-02': { pvm: '2026-03-03', sava: null },
      '2026-03': { pvm: '2026-04-03', sava: 5768 },
    });
  });

  it.each([
    { '2026-13': '2026-02-03' },
    { '2026-01': '2026-02-31' },
    { '2026-01': { pvm: '2026-02-03', sava: 57.68 } },
    { '2026-01': { pvm: '2026-02-03', sava: -1 } },
    { '2026-01': { sava: 5768 } },
  ])('virheellinen merkintä hylätään: %j', (arvo) => {
    expect(() => lue(arvo)).toThrow();
  });
});

describe('ilmoituksettomatKuukaudet', () => {
  it('päättyneet kuukaudet ilman palkkatositteita ja merkintää, uusin ensin', async () => {
    const { tositteet } = await kolmeAjoa();
    const kuukaudet = ilmoituksettomatKuukaudet(
      tositteet,
      { '2026-06': { pvm: '2026-07-01', sava: null } },
      '2026-08-10',
    );
    expect(kuukaudet).toHaveLength(9);
    expect(kuukaudet.slice(0, 3)).toEqual(['2026-07', '2026-03', '2026-02']);
    expect(kuukaudet.at(-1)).toBe('2025-08');
  });
});
