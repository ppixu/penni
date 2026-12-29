import { InProcessClient } from '@penni/asiakas';
import { TositeTila, TositeTyyppi } from '@penni/engine';
import { createMemoryStorage } from '@penni/storage-memory';
import { describe, expect, it } from 'vitest';
import { c, env } from '../testi/kirja.js';
import { liiteLisays } from './liiteLisays.js';
import { tiliote } from './tiliote.js';

/** Uusi kirja ilman historiaa: ehdotuksia ei ole, joten kaikki riippuu kuitista ja valinnasta. */
function uusiKirja(asetukset: Record<string, string> = {}) {
  return new InProcessClient(
    createMemoryStorage({
      tilit: [
        { numero: 1763, tyyppi: 'AL', nimi: { fi: 'Alv-saamiset' } },
        { numero: 1900, tyyppi: 'ARP', nimi: { fi: 'Pankkitili' } },
        { numero: 2939, tyyppi: 'BL', nimi: { fi: 'Alv-velka' } },
        { numero: 3000, tyyppi: 'CL', nimi: { fi: 'Myynti' } },
        { numero: 4000, tyyppi: 'D', nimi: { fi: 'Ostot' } },
        { numero: 7300, tyyppi: 'D', nimi: { fi: 'Ohjelmistot' } },
        { numero: 7310, tyyppi: 'D', nimi: { fi: 'Ohjelmistot EU' }, alvlaji: 25 },
        { numero: 7530, tyyppi: 'DH', nimi: { fi: 'Edustuskulut' } },
      ],
      tilikaudet: [{ alkaa: '2026-01-01', loppuu: '2026-12-31' }],
      asetukset: { Nimi: 'Testi Oy', AlvVelvollinen: 'true', ...asetukset },
    }),
    () => env.aika,
  );
}

// Rivi 1: osto kuitilla, rivi 2: osto ilman kuittia, rivi 3: myynti.
const TILIOTE = {
  tapahtumat: [
    { pvm: '2026-10-03', nimi: 'PILVIKONE OY', maara: -12550 },
    { pvm: '2026-10-27', nimi: 'JUNAMATKAT OY', maara: -11000 },
    { pvm: '2026-10-28', nimi: 'ASIAKAS OY', maara: 25100 },
  ],
};
const KUITTI = {
  nimi: 'pilvi.pdf',
  tyyppi: 'application/pdf' as const,
  data: Buffer.from('%PDF-1.4 kuitti').toString('base64'),
  kuitti: {
    myyja: 'Pilvikone Oy',
    pvm: '2026-10-03',
    valuutta: 'EUR',
    bruttoSumma: 12550,
    alv: [{ kanta: 25.5, netto: 10000, vero: 2550, brutto: 12550 }],
  },
};

async function aja(client: InProcessClient, rivit?: object[], kuitit: object[] = [KUITTI]) {
  const syote = { tiliote: TILIOTE, kuitit, ...(rivit ? { luonnokset: true, rivit } : {}) };
  // biome-ignore lint/suspicious/noExplicitAny: työkalun tulos on tyypittämätön
  const tulos = (await tiliote.suorita(client, syote, env)) as any;
  const luonnos = async (nro: number) => {
    const t = await client.haeTosite(tulos.rivit[nro - 1].luonnos);
    expect(t?.tila).toBe(TositeTila.LUONNOS);
    return t?.viennit.map((v) => [v.tili, v.debet - v.kredit, v.alvKoodi, v.alvProsentti]);
  };
  return { tulos, luonnos };
}

describe('tiliote: rivin alv', () => {
  it('pelkkä verokanta on kotimaan osto tai myynti rivin suunnan mukaan', async () => {
    const { tulos, luonnos } = await aja(uusiKirja(), [
      { nro: 2, tili: 7300, alvProsentti: 10 },
      { nro: 3, tili: 3000, alvProsentti: 25.5 },
    ]);
    expect(await luonnos(2)).toEqual([
      [7300, 10000, 21, 10],
      [1763, 1000, 221, 10],
      [1900, -11000, 0, 0],
    ]);
    expect(await luonnos(3)).toEqual([
      [3000, -20000, 11, 25.5],
      [2939, -5100, 111, 25.5],
      [1900, 25100, 0, 0],
    ]);
    expect(tulos.rivit[1].kirjaus).toEqual({
      tili: 7300,
      tilinNimi: 'Ohjelmistot',
      tilinLahde: 'valittu',
      alv: [{ alvKoodi: 21, alvProsentti: 10 }],
      alvLahde: 'valinta',
    });
  });

  it('tilin vaihto säilyttää kuitin alv:n, ja ilman kuittia alv:tä ei vähennetä', async () => {
    const { tulos, luonnos } = await aja(uusiKirja(), [
      { nro: 1, tili: 7300 },
      { nro: 2, tili: 7300 },
    ]);
    expect(await luonnos(1)).toEqual([
      [7300, 10000, 21, 25.5],
      [1763, 2550, 221, 25.5],
      [1900, -12550, 0, 0],
    ]);
    expect(tulos.rivit[0].kirjaus).toMatchObject({ tilinLahde: 'valittu', alvLahde: 'kuitti' });
    expect(await luonnos(2)).toEqual([
      [7300, 11000, 0, 0],
      [1900, -11000, 0, 0],
    ]);
    expect(tulos.rivit[1].kirjaus.alvLahde).toBeNull();
  });

  it('kutsujan valinta voittaa kuitin, myös 0 ja muu koodi', async () => {
    const nolla = await aja(uusiKirja(), [{ nro: 1, tili: 7300, alvProsentti: 0 }]);
    expect(await nolla.luonnos(1)).toEqual([
      [7300, 12550, 0, 0],
      [1900, -12550, 0, 0],
    ]);
    const eu = await aja(uusiKirja(), [{ nro: 1, tili: 7300, alvKoodi: 25, alvProsentti: 25.5 }]);
    expect((await eu.luonnos(1))?.map((v) => v[2])).toEqual([25, 225, 125, 0]);
    const nollakoodi = await aja(uusiKirja(), [{ nro: 3, tili: 3000, alvKoodi: 15 }]);
    expect((await nollakoodi.luonnos(3))?.[0]).toEqual([3000, -25100, 15, 0]);
  });

  it('edustuskulusta ei vähennetä kuitin alv:tä; nimenomainen valinta toteutuu ja siitä huomautetaan', async () => {
    const oletus = await aja(uusiKirja(), [{ nro: 1, tili: 7530 }]);
    expect(await oletus.luonnos(1)).toEqual([
      [7530, 12550, 0, 0],
      [1900, -12550, 0, 0],
    ]);
    expect(oletus.tulos.rivit[0].huomautus).toContain('ei vähennetä edustuskulusta');
    const valittu = await aja(uusiKirja(), [{ nro: 1, tili: 7530, alvProsentti: 25.5 }]);
    expect((await valittu.luonnos(1))?.[1]).toEqual([1763, 2550, 221, 25.5]);
    expect(valittu.tulos.rivit[0].huomautus).toContain('AVL 114');
  });

  it('huomauttaa, kun pelkkä verokanta ei sovi tiliin', async () => {
    const { tulos } = await aja(uusiKirja(), [
      { nro: 1, tili: 7310, alvProsentti: 25.5 },
      { nro: 3, tili: 4000, alvProsentti: 25.5 },
    ]);
    expect(tulos.rivit[0].huomautus).toContain('tavallinen alv-koodi on 25');
    expect(tulos.rivit[2].huomautus).toContain('anna alvKoodi 21');
  });

  it.each([
    ['olematon verokanta', { alvProsentti: 25 }, 'Verokantaa 25 % ei ole'],
    ['koodi ilman kantaa', { alvKoodi: 21 }, 'tarvitsee verokannan'],
    ['verollinen koodi kannalla 0', { alvKoodi: 21, alvProsentti: 0 }, 'tarvitsee verokannan'],
    ['veroton koodi kannalla 25,5', { alvKoodi: 0, alvProsentti: 25.5 }, 'on veroton'],
    ['verokirjauksen koodi', { alvKoodi: 221, alvProsentti: 25.5 }, 'ei voi antaa riville'],
  ])('hylkää rivin eikä luo luonnosta: %s', async (_nimi, alv, viesti) => {
    const client = uusiKirja();
    const { tulos } = await aja(client, [{ nro: 1, tili: 7300, ...alv }, { nro: 2 }]);
    expect(tulos.rivit[0]).toMatchObject({ luonnos: null, kirjaus: null });
    expect(tulos.rivit[0].virhe).toContain(viesti);
    expect(tulos.luonnokset).toEqual([tulos.rivit[1].luonnos]);
    expect(await client.listaaTositteet({ bucket: 'luonnos' })).toHaveLength(1);
  });

  it('hylkää tuntemattoman kentän, jottei alv katoa kirjoitusvirheeseen', async () => {
    const client = uusiKirja();
    await expect(aja(client, [{ nro: 1, tili: 7300, alv: 25.5 }])).rejects.toThrow(
      'Syöte ei kelpaa. rivit[0]: Tuntematon avain: "alv"',
    );
    expect(await client.listaaTositteet({ bucket: 'luonnos' })).toEqual([]);
  });

  it('alv-velvottoman yrityksen luonnokselle ei tule kuitin alv:tä', async () => {
    const { tulos, luonnos } = await aja(uusiKirja({ AlvVelvollinen: 'false' }), [
      { nro: 1, tili: 7300 },
    ]);
    expect(await luonnos(1)).toEqual([
      [7300, 12550, 0, 0],
      [1900, -12550, 0, 0],
    ]);
    expect(tulos.rivit[0].huomautus).toContain('ei ole alv-velvollinen');
  });

  it('alv-valinta ennen alv-velvollisuuden alkua jää riville virheeksi, ei katoa', async () => {
    const { tulos } = await aja(uusiKirja({ AlvAlkaa: '2026-10-20' }), [
      { nro: 1, tili: 7300, alvProsentti: 25.5 },
      { nro: 2, tili: 7300, alvProsentti: 13.5 },
    ]);
    expect(tulos.rivit[0]).toMatchObject({ luonnos: null });
    expect(tulos.rivit[0].virhe).toContain('ei ole alv-velvollinen');
    expect(tulos.rivit[1]).toMatchObject({ virhe: null, luonnos: expect.any(Number) });
  });

  it('lukittu kausi: kuitti liitetään kerran, ja alv:n puuttumisesta huomautetaan', async () => {
    const client = uusiKirja();
    await aja(client, [{ nro: 1, tili: 7300 }], []);
    await client.paivitaAsetukset({ TilitPaatetty: '2026-10-05' });
    const { tulos } = await aja(client, [{ nro: 1 }, { nro: 2, tili: 7300 }]);
    expect(tulos.rivit[0]).toMatchObject({ kuittiLiitetty: true, virhe: null });
    expect(tulos.rivit[0].huomautus).toContain('alv:tä ei voitu täyttää');
    expect(tulos.rivit[1].luonnos).toEqual(expect.any(Number)); // muut rivit jatkuvat
  });

  it('esikatselu näyttää oletustilin ja alv:n, joilla luonnos tehtäisiin', async () => {
    const client = uusiKirja();
    const { tulos } = await aja(client);
    expect(tulos.rivit[0].kirjaus).toEqual({
      tili: 4000,
      tilinNimi: 'Ostot',
      tilinLahde: 'oletus',
      alv: [{ alvKoodi: 21, alvProsentti: 25.5 }],
      alvLahde: 'kuitti',
    });
    expect(tulos.rivit[2].kirjaus).toMatchObject({ tili: 3000, alvLahde: null });
    expect(tulos.ilmanEhdotusta).toEqual([1, 2, 3]);
    expect(await client.listaaTositteet({ bucket: 'luonnos' })).toEqual([]);
    const { tulos: ajo, luonnos } = await aja(client, [{ nro: 1 }]);
    expect(ajo.rivit[0].kirjaus).toEqual(tulos.rivit[0].kirjaus);
    expect((await luonnos(1))?.[0]).toEqual([4000, 10000, 21, 25.5]);
  });

  it('täyttää luonnoksen alv:n myöhemmin liitetystä kuitista', async () => {
    const client = uusiKirja();
    await aja(client, [{ nro: 1, tili: 7300 }], []);
    const { tulos } = await aja(client, [{ nro: 1 }]);
    expect(tulos.rivit[0]).toMatchObject({ tila: 'luonnosOlemassa', kuittiLiitetty: true });
    expect(tulos.rivit[0].huomautus).toBeNull();
    const luonnos = await client.haeTosite(tulos.rivit[0].tosite);
    expect(luonnos?.viennit.map((v) => v.alvKoodi)).toEqual([21, 221, 0]);
    const { tulos: taas } = await aja(client, [{ nro: 1 }]);
    expect(taas.rivit[0].virhe).toContain('on jo luonnos');
  });

  it('liittää luonnoksen olemassa olevaan samannimiseen kumppaniin eikä luo uusia', async () => {
    const client = uusiKirja();
    const pilvi = await client.tallennaKumppani({ nimi: 'Pilvikone Oy' });
    const { tulos } = await aja(client, [
      { nro: 1, tili: 7300, otsikko: 'Palvelin lokakuu' },
      { nro: 2, tili: 7300 },
    ]);
    const kumppani = async (nro: number) =>
      (await client.haeTosite(tulos.rivit[nro - 1].luonnos))?.kumppani;
    expect(await kumppani(1)).toBe(pilvi.id);
    expect(await kumppani(2)).toBeUndefined();
    expect(await client.haeKumppanit()).toHaveLength(1);
  });
});

describe('liite_lisays: kuitin alv', () => {
  /** Tosite 125,50 € ja siihen liitetty kuitti; palauttaa tuloksen ja vientien alv-koodit. */
  async function liita(o: {
    tili?: number;
    tulo?: boolean;
    tila?: number;
    kuitti?: object;
    asetukset?: Record<string, string>;
  }) {
    const client = uusiKirja(o.asetukset);
    const pvm = '2026-10-03';
    const vienti = (tili: number, debet: number, kredit: number) => ({
      tili,
      debet: c(debet),
      kredit: c(kredit),
      pvm,
      alvKoodi: 0,
      alvProsentti: 0,
    });
    const { id } = await client.luoTosite({
      pvm,
      tyyppi: o.tulo ? TositeTyyppi.TULO : TositeTyyppi.MENO,
      sarja: '',
      otsikko: 'Pilvikone Oy',
      tila: o.tila ?? TositeTila.LUONNOS,
      viennit: o.tulo
        ? [vienti(3000, 0, 12550), vienti(1900, 12550, 0)]
        : [vienti(o.tili ?? 7300, 12550, 0), vienti(1900, 0, 12550)],
    });
    const { nimi, tyyppi, data, kuitti } = KUITTI;
    const syote = { tosite: id, nimi, tyyppi, data, kuitti: { ...kuitti, ...o.kuitti } };
    // biome-ignore lint/suspicious/noExplicitAny: työkalun tulos on tyypittämätön
    const tulos = (await liiteLisays.suorita(client, syote, env)) as any;
    expect(await client.haeLiitteet(id)).toHaveLength(1);
    return { tulos, koodit: (await client.haeTosite(id))?.viennit.map((v) => v.alvKoodi) };
  }

  it('täyttää kuitittoman luonnoksen alv:n', async () => {
    const { tulos, koodit } = await liita({});
    expect(tulos).toMatchObject({ alvTaytetty: [25.5], huomautus: null });
    expect(koodit).toEqual([21, 221, 0]);
  });

  it.each([
    ['kirjattu tosite', { tila: 100 }, 'ei muutettu'],
    ['eri summa', { kuitti: { bruttoSumma: 9900 } }, 'varmista, että kuitti on oikea'],
    ['edustus', { tili: 7530 }, 'Edustuskulun'],
    ['myynti', { tulo: true }, null],
    ['ei alv-velvollinen', { asetukset: { AlvVelvollinen: 'false' } }, null],
  ])('ei muuta vientejä: %s', async (_nimi, o, huomautus) => {
    const { tulos, koodit } = await liita(o);
    expect(koodit).toEqual([0, 0]);
    expect(tulos.alvTaytetty).toEqual([]);
    if (huomautus) expect(tulos.huomautus).toContain(huomautus);
    else expect(tulos.huomautus).toBeNull();
  });
});
