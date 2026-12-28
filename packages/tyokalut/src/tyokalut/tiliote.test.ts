import { TositeTila, TositeTyyppi } from '@penni/engine';
import { describe, expect, it } from 'vitest';
import { lueTyokalut } from '../rekisteri.js';
import { c, env, luoTestikirja } from '../testi/kirja.js';
import { tiliote } from './tiliote.js';

/** Testikirja + tammikuun kirjattu pilvipalvelulasku (historia ehdotuksille) ja omistajan nimi. */
async function kirja(lahde?: string) {
  const testikirja = await luoTestikirja(lahde);
  const { client } = testikirja;
  await client.paivitaAsetukset({ TasmaysOmistajanNimet: '["meikäläinen matti"]' });
  const t = await client.luoTosite({
    pvm: '2026-01-10',
    tyyppi: TositeTyyppi.MENO,
    sarja: '',
    otsikko: 'Pilvipalvelu tammikuu 2026',
    viennit: [
      { tili: 4000, debet: c(2000), kredit: c(0), pvm: '2026-01-10', alvKoodi: 0, alvProsentti: 0 },
      {
        tili: 1900,
        debet: c(0),
        kredit: c(2000),
        pvm: '2026-01-10',
        alvKoodi: 0,
        alvProsentti: 0,
        selite: 'PILVIPALVELU',
      },
    ],
  });
  expect(t.tila).toBe(TositeTila.KIRJANPIDOSSA);
  return testikirja;
}

// Kuvitteellinen helmikuun tiliote; testikirjassa myynti 100,00 € on kirjattu 1.2.
const TILIOTE = {
  muoto: 'kuukausitiliote' as const,
  kausi: { alkaa: '2026-02-01', loppuu: '2026-02-28' },
  alkusaldo: -2000,
  loppusaldo: -24000,
  tapahtumat: [
    { pvm: '2026-02-02', nimi: 'ASIAKAS OY', maara: 10000, viite: '1232' },
    { pvm: '2026-02-10', nimi: 'PILVIPALVELU', maara: -2000 },
    { pvm: '2026-02-20', nimi: 'MEIKÄLÄINEN MATTI', maara: -30000 },
  ],
};

interface Tulos {
  pankkitili: { numero: number; nimi: string | null };
  saldot: { tasmaa: boolean; erotus: { sentit: number } } | null;
  kirjanpito: { pvm: string; saldo: { sentit: number }; tasmaa: boolean } | null;
  lukumaarat: Record<string, number>;
  rivit: {
    nro: number;
    tila: string;
    kirjattu: boolean;
    kirjattuTunniste: string | null;
    ehdotus: { tili: number; otsikko: string | null; alvKoodi: number } | null;
    luonnos: number | null;
  }[];
  luonnokset: number[] | null;
}

describe('tiliote', () => {
  it('checks both balances and classifies every transaction without writing anything', async () => {
    const { client } = await kirja();
    const tulos = (await tiliote.suorita(client, { tiliote: TILIOTE }, env)) as Tulos;
    expect(tulos.pankkitili).toEqual({ numero: 1900, nimi: 'Pankkitili' });
    expect(tulos.saldot).toMatchObject({ tasmaa: true, erotus: { sentit: 0 } });
    expect(tulos.kirjanpito).toMatchObject({
      pvm: '2026-01-31',
      saldo: { sentit: -2000 },
      tasmaa: true,
    });
    const [asiakas, pilvi, omistaja] = tulos.rivit;
    expect(asiakas).toMatchObject({ nro: 1, tila: 'joKirjattu', kirjattu: true });
    expect(asiakas?.kirjattuTunniste).toMatch(/^2026-\d+$/);
    expect(pilvi).toMatchObject({ tila: 'kuittiPuuttuu', kirjattu: false, luonnos: null });
    expect(pilvi?.ehdotus).toMatchObject({ tili: 4000, otsikko: 'Pilvipalvelu helmikuu 2026' });
    expect(omistaja).toMatchObject({ tila: 'omaPaaoma', kirjattu: false });
    expect(tulos.lukumaarat).toMatchObject({ joKirjattu: 1, kuittiPuuttuu: 1, omaPaaoma: 1 });
    expect(tulos.luonnokset).toBeNull();
    const luonnokset = await client.listaaTositteet({ bucket: 'luonnos' });
    expect(luonnokset.map((t) => t.otsikko)).toEqual(['Puhelinlasku']); // fixture draft only
  });

  it('reports a statement that does not add up and an opening balance that differs', async () => {
    const { client } = await kirja();
    const tulos = (await tiliote.suorita(
      client,
      { tiliote: { ...TILIOTE, alkusaldo: 0, loppusaldo: -20000 } },
      env,
    )) as Tulos;
    expect(tulos.saldot).toMatchObject({ tasmaa: false, erotus: { sentit: 2000 } });
    expect(tulos.kirjanpito).toMatchObject({
      tasmaa: false,
      selitys: expect.stringMatching(
        /^Tiliotteen mukaan tilillä oli 31\.1\.2026 0,00\s€, mutta kirjanpidossa .20,00\s€: .*tilinavaus.*\.$/,
      ),
    });
  });

  it('--luonnokset drafts the unbooked rows like the desktop view and logs the agent', async () => {
    const { client, storage } = await kirja('agentti:testi');
    const tulos = (await tiliote.suorita(
      client,
      { tiliote: TILIOTE, luonnokset: true },
      env,
    )) as Tulos;
    // only the cloud bill: the booked sale is skipped, the owner's withdrawal is never auto-drafted
    expect(tulos.luonnokset).toHaveLength(1);
    const id = tulos.rivit[1]?.luonnos as number;
    expect(tulos.luonnokset).toEqual([id]);
    expect(tulos.rivit[0]?.luonnos).toBeNull();
    expect(tulos.rivit[2]?.luonnos).toBeNull();

    const luonnos = await client.haeTosite(id);
    expect(luonnos).toMatchObject({ tila: TositeTila.LUONNOS, tunniste: 0, pvm: '2026-02-10' });
    expect(luonnos?.otsikko).toBe('Pilvipalvelu helmikuu 2026');
    expect(luonnos?.viennit.find((v) => v.tili === 4000)?.debet).toBe(2000);
    expect(luonnos?.viennit.find((v) => v.tili === 1900)?.kredit).toBe(2000);
    expect((await storage.getLoki(id)).at(-1)?.lahde).toBe('agentti:testi');

    // a second run sees the draft, does not call it booked, and creates nothing new
    const toinen = (await tiliote.suorita(
      client,
      { tiliote: TILIOTE, luonnokset: true },
      env,
    )) as Tulos;
    expect(toinen.rivit[1]).toMatchObject({
      tila: 'luonnosOlemassa',
      kirjattu: false,
      kirjattuTunniste: null,
      tosite: id,
    });
    expect(toinen.lukumaarat).toMatchObject({ joKirjattu: 1, luonnosOlemassa: 1 });
    expect(toinen.luonnokset).toEqual([]);
  });

  it('keeps the archive id and counterparty IBAN of a file statement on the draft', async () => {
    const { client } = await kirja();
    const tapahtumat = TILIOTE.tapahtumat.map((t, i) =>
      i === 1 ? { ...t, arkistotunnus: '202602100001', iban: 'FI1522220000045675' } : t,
    );
    const syote = { tiliote: { ...TILIOTE, tapahtumat }, luonnokset: true };
    const jasennetty = tiliote.syote.parse(syote) as { tiliote: { tapahtumat: object[] } };
    expect(jasennetty.tiliote.tapahtumat[1]).toMatchObject({
      arkistotunnus: '202602100001',
      iban: 'FI1522220000045675',
    });
    const tulos = (await tiliote.suorita(client, syote, env)) as Tulos;
    const luonnos = await client.haeTosite(tulos.rivit[1]?.luonnos as number);
    expect(luonnos?.viennit.find((v) => v.tili === 1900)?.arkistotunnus).toBe('202602100001');
  });

  it('honours an explicit bank account and refuses one missing from the chart', async () => {
    const { client } = await kirja();
    const tulos = (await tiliote.suorita(client, { tiliote: TILIOTE, tili: 3000 }, env)) as Tulos;
    expect(tulos.pankkitili.numero).toBe(3000);
    expect(tulos.rivit.every((r) => !r.kirjattu)).toBe(true);
    await expect(
      tiliote.suorita(client, { tiliote: TILIOTE, tili: 1999 }, env),
    ).rejects.toMatchObject({ koodi: 'TILIPUUTTUU' });
  });

  it('handles a Tapahtumat export without period or balances', async () => {
    const { client } = await kirja();
    const tulos = (await tiliote.suorita(
      client,
      { tiliote: { muoto: 'tapahtumat', tapahtumat: TILIOTE.tapahtumat } },
      env,
    )) as Tulos;
    expect(tulos.saldot).toBeNull();
    expect(tulos.kirjanpito).toBeNull();
    expect(tulos.rivit).toHaveLength(3);
  });

  const PDF = Buffer.from('%PDF-1.4 kuitti').toString('base64');
  /** Pilvipalvelun kuitti, jonka summa ja päivä täsmäävät tiliotteen riviin 2. */
  const KUITTI = {
    nimi: 'pilvi.pdf',
    tyyppi: 'application/pdf' as const,
    data: PDF,
    kuitti: {
      myyja: 'Pilvipalvelu',
      pvm: '2026-02-09',
      valuutta: 'EUR',
      bruttoSumma: 2000,
      alv: [],
    },
  };

  it('matches receipts, attaches them to the new drafts and lists what is still missing', async () => {
    const { client } = await kirja();
    const ylimaarainen = {
      ...KUITTI,
      nimi: 'muu.pdf',
      kuitti: { ...KUITTI.kuitti, myyja: 'Muu Oy', bruttoSumma: 999 },
    };
    const kuva = {
      nimi: 'kuva.png',
      tyyppi: 'image/png' as const,
      data: PDF,
      lukuvirhe: 'ei tekstiä',
    };
    const syote = { tiliote: TILIOTE, kuitit: [KUITTI, ylimaarainen, kuva] };
    // biome-ignore lint/suspicious/noExplicitAny: työkalun tulos on tyypittämätön
    const esikatselu = (await tiliote.suorita(client, syote, env)) as any;
    expect(esikatselu.rivit[1]).toMatchObject({
      kuitti: { nimi: 'pilvi.pdf', tasmays: 'summa' },
      kuittiLiitetty: false,
      luonnos: null,
    });
    // the booked sale has no attachment either; the owner's withdrawal needs no receipt
    expect(esikatselu.ilmanKuittia).toEqual([1]);
    expect(esikatselu.kuititIlmanTapahtumaa).toEqual([
      expect.objectContaining({ nimi: 'muu.pdf', summaSentit: 999, syy: 'eiTapahtumaa' }),
      expect.objectContaining({ nimi: 'kuva.png', syy: 'ei tekstiä' }),
    ]);

    // biome-ignore lint/suspicious/noExplicitAny: työkalun tulos on tyypittämätön
    const ajo = (await tiliote.suorita(client, { ...syote, luonnokset: true }, env)) as any;
    expect(ajo.rivit[1].kuittiLiitetty).toBe(true);
    expect((await client.haeLiitteet(ajo.rivit[1].luonnos)).map((l) => l.nimi)).toEqual([
      'pilvi.pdf',
    ]);
  });

  it('matches an invoice paid on its due date, outside the window of its own date', async () => {
    const { client } = await kirja();
    const maksettu = TILIOTE.tapahtumat[1]?.pvm;
    const vanha = { ...KUITTI, kuitti: { ...KUITTI.kuitti, pvm: '2025-12-01' } };
    const lasku = { ...vanha, kuitti: { ...vanha.kuitti, erapvm: maksettu } };
    const ilmanSyote = { tiliote: TILIOTE, kuitit: [vanha] };
    // biome-ignore lint/suspicious/noExplicitAny: työkalun tulos on tyypittämätön
    const ilman = (await tiliote.suorita(client, ilmanSyote, env)) as any;
    expect(ilman.rivit[1].kuitti).toBeNull();
    const tulosSyote = { tiliote: TILIOTE, kuitit: [lasku] };
    // biome-ignore lint/suspicious/noExplicitAny: työkalun tulos on tyypittämätön
    const tulos = (await tiliote.suorita(client, tulosSyote, env)) as any;
    expect(tulos.rivit[1].kuitti).toEqual({ nimi: 'pilvi.pdf', tasmays: 'summa' });
  });

  it('matches a dollar receipt by the euros charged to the card', async () => {
    const { client } = await kirja();
    const kuitti = {
      ...KUITTI.kuitti,
      myyja: 'Muu, Inc.',
      valuutta: 'USD',
      bruttoSumma: 2240,
      veloitettuEur: 2000,
    };
    const syote = { tiliote: TILIOTE, kuitit: [{ ...KUITTI, kuitti }] };
    // biome-ignore lint/suspicious/noExplicitAny: työkalun tulos on tyypittämätön
    const tulos = (await tiliote.suorita(client, syote, env)) as any;
    expect(tulos.rivit[1].kuitti).toEqual({ nimi: 'pilvi.pdf', tasmays: 'summa' });
  });

  it('attaches a receipt found later to the draft that exists, once', async () => {
    const { client } = await kirja();
    const eka = (await tiliote.suorita(
      client,
      { tiliote: TILIOTE, luonnokset: true },
      env,
    )) as Tulos;
    const id = eka.rivit[1]?.luonnos as number;
    const syote = { tiliote: TILIOTE, luonnokset: true, kuitit: [KUITTI] };
    // biome-ignore lint/suspicious/noExplicitAny: työkalun tulos on tyypittämätön
    const toka = (await tiliote.suorita(client, syote, env)) as any;
    expect(toka.luonnokset).toEqual([]);
    expect(toka.rivit[1]).toMatchObject({ tosite: id, liitteita: 0, kuittiLiitetty: true });
    // biome-ignore lint/suspicious/noExplicitAny: työkalun tulos on tyypittämätön
    const kolmas = (await tiliote.suorita(client, syote, env)) as any;
    expect(kolmas.rivit[1]).toMatchObject({ liitteita: 1, kuittiLiitetty: false, virhe: null });
    expect(await client.haeLiitteet(id)).toHaveLength(1);
  });

  it('rivit limits the drafts to chosen rows, including the owner, and overrides suggestions', async () => {
    const { client } = await kirja();
    const rivit = [
      { nro: 2, tili: 3000, otsikko: 'Oma otsikko' },
      { nro: 3, tili: 4000 },
    ];
    const tulos = (await tiliote.suorita(
      client,
      { tiliote: TILIOTE, luonnokset: true, rivit },
      env,
    )) as Tulos;
    expect(tulos.luonnokset).toHaveLength(2);
    const luonnos = await client.haeTosite(tulos.rivit[1]?.luonnos as number);
    expect(luonnos).toMatchObject({ otsikko: 'Oma otsikko', tila: TositeTila.LUONNOS });
    expect(luonnos?.viennit.map((v) => v.tili).sort()).toEqual([1900, 3000]);
    const oma = await client.haeTosite(tulos.rivit[2]?.luonnos as number);
    expect(oma?.viennit.find((v) => v.tili === 4000)?.debet).toBe(30000);
    // the owner's row needs no receipt after it has been drafted either
    const uusi = await tiliote.suorita(client, { tiliote: TILIOTE }, env);
    expect((uusi as { ilmanKuittia: number[] }).ilmanKuittia).toEqual([1, 2]);
  });

  it('reports a bad row choice on its row and refuses choices without drafts', async () => {
    const { client } = await kirja();
    const tulos = (await tiliote.suorita(
      client,
      { tiliote: TILIOTE, luonnokset: true, rivit: [{ nro: 1 }, { nro: 2, tili: 1234 }] },
      env,
      // biome-ignore lint/suspicious/noExplicitAny: työkalun tulos on tyypittämätön
    )) as any;
    expect(tulos.luonnokset).toEqual([]);
    expect(tulos.rivit[0].virhe).toContain('jo kirjattu');
    expect(tulos.rivit[1].virhe).toContain('1234');
    await expect(
      tiliote.suorita(client, { tiliote: TILIOTE, rivit: [{ nro: 2 }] }, env),
    ).rejects.toMatchObject({ koodi: 'SYOTE' });
    await expect(
      tiliote.suorita(client, { tiliote: TILIOTE, luonnokset: true, rivit: [{ nro: 9 }] }, env),
    ).rejects.toMatchObject({ koodi: 'SYOTE' });
  });

  it('stores the statement as a draft voucher once per account and period', async () => {
    const { client } = await kirja();
    const syote = {
      tiliote: TILIOTE,
      luonnokset: true,
      tallennaTiliote: { nimi: 'helmikuu.pdf', tyyppi: 'application/pdf', data: PDF },
    };
    // biome-ignore lint/suspicious/noExplicitAny: työkalun tulos on tyypittämätön
    const eka = (await tiliote.suorita(client, syote, env)) as any;
    expect(eka.tilioteTosite.uusi).toBe(true);
    const tosite = await client.haeTosite(eka.tilioteTosite.tosite);
    expect(tosite).toMatchObject({
      tyyppi: TositeTyyppi.TILIOTE,
      tila: TositeTila.LUONNOS,
      otsikko: 'Tiliote 2/2026',
      tiliote: { tili: 1900, alkusaldo: -2000, loppusaldo: -24000 },
    });
    // biome-ignore lint/suspicious/noExplicitAny: työkalun tulos on tyypittämätön
    const toka = (await tiliote.suorita(client, syote, env)) as any;
    expect(toka.tilioteTosite).toEqual({ tosite: tosite?.id, uusi: false });
  });

  it('is a writing tool, kept out of the assistant tool list', () => {
    expect(tiliote.kirjoittava).toBe(true);
    expect(lueTyokalut).not.toContain(tiliote);
  });
});
