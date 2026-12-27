import { laskeSha } from '@/liitteet/laskeSha';
import {
  PALKAT_ASETUKSET,
  TYONTEKIJA_A,
  TYONTEKIJA_B,
  luonnosA,
  palkkaSiemen,
} from '@/test/palkkaFikstuuri';
import { InProcessClient } from '@penni/asiakas';
import { type StoredTosite, TositeTila, TositeTyyppi } from '@penni/engine';
import type { Cents } from '@penni/euro';
import { deliveryId, sha256Hex } from '@penni/palkat';
import { createMemoryStorage } from '@penni/storage-memory';
import { describe, expect, it, vi } from 'vitest';
import { maksuViennit } from './kuukausiyhteenveto';
import { PalkkaAjoVirhe, palkkaAjotTositteista, vuodenAlusta } from './palkkaAjoTiedot';
import { palkkalaskelmat, palkkatietoilmoitus } from './palkkaAjonTiedostot';
import {
  laskeAjo,
  merkitseLahetetyksi,
  peruLahetysmerkinta,
  poistaPalkkaAjo,
  tallennaPalkkaAjo,
} from './tallennaPalkkaAjo';

const NYT = '2026-11-01T08:00:00.000Z';
const NYT2 = '2026-11-02T09:30:00.000Z';
const c = (n: number) => n as Cents;

function kirja(asetukset: Record<string, string> = {}) {
  const storage = createMemoryStorage(palkkaSiemen(asetukset));
  const client = new InProcessClient(storage, () => '2026-11-01T00:00:00.000Z');
  return { storage, client };
}

const summa = (t: StoredTosite, puoli: 'debet' | 'kredit') =>
  t.viennit.reduce((a, v) => a + v[puoli], 0);

describe('tallennaPalkkaAjo', () => {
  it('tapaus A: yksi kirjattu Palkka-tosite, OmaVero-erä EP- ja SB-riveillä', async () => {
    const { storage, client } = kirja();
    const t = await tallennaPalkkaAjo(client, luonnosA(), undefined, () => NYT);

    expect(t.tila).toBeGreaterThanOrEqual(100);
    expect(t.tyyppi).toBe(TositeTyyppi.PALKKA);
    expect(t.sarja).toBe('P');
    expect(t.tunniste).toBe(1);
    expect(t.pvm).toBe('2026-10-31');
    expect(t.otsikko).toBe('Palkat 10/2026');
    expect(summa(t, 'debet')).toBe(summa(t, 'kredit'));

    const omaVero = t.viennit.filter((v) => v.tili === 2920);
    expect(omaVero.map((v) => v.kredit).sort()).toEqual([5768, 60_400]);
    expect(omaVero.every((v) => v.era === t.id)).toBe(true);
    expect(t.viennit.filter((v) => v.tili !== 2920).every((v) => v.era === undefined)).toBe(true);

    const erat = await storage.queryErat({});
    expect(erat.get(t.id)).toBe(-(60_400 + 5768));

    expect(t.palkka?.laskettu).toBe(NYT);
    expect(t.palkka?.henkilot[0]?.tulos.nettopalkka).toBe(220_366);
    expect(JSON.stringify(t)).not.toContain(TYONTEKIJA_A.hetu);
    expect(JSON.stringify(t)).not.toContain(TYONTEKIJA_A.iban);
    expect(await client.haeLiitteet(t.id)).toHaveLength(0);
  });

  it('muokkaus pitää saman tositteen, numeron ja erän ja päivittää laskenta-ajan', async () => {
    const { storage, client } = kirja();
    const eka = await tallennaPalkkaAjo(client, luonnosA(), undefined, () => NYT);
    const l = luonnosA();
    l.syotteet[0]?.rivit.push({ laji: 'lisa', selite: 'Kertaluonteinen lisä', summa: c(10_000) });
    const toka = await tallennaPalkkaAjo(client, l, eka.id, () => NYT2);

    expect(toka.id).toBe(eka.id);
    expect(toka.tunniste).toBe(eka.tunniste);
    expect(toka.palkka?.laskettu).toBe(NYT2);
    expect(toka.palkka?.henkilot[0]?.tulos.rahapalkka).toBe(310_000);
    expect(toka.viennit.filter((v) => v.tili === 2920).every((v) => v.era === eka.id)).toBe(true);
    // 3 120,00 × 20 % = 624,00 ja sava 3 120,00 × 1,91 % = 59,592 -> 59,59
    expect((await storage.queryErat({})).get(eka.id)).toBe(-(62_400 + 5959));
    expect(await client.listaaTositteet({})).toHaveLength(1);
  });

  it('muokkaus säilyttää tositteen muut kentät', async () => {
    const { client } = kirja();
    const eka = await tallennaPalkkaAjo(client, luonnosA(), undefined, () => NYT);
    const { id: _id, tunniste: _tunniste, ...kentat } = eka;
    await client.paivitaTosite(eka.id, { ...kentat, info: 'Tarkistettu', viite: '1232' });
    const toka = await tallennaPalkkaAjo(client, luonnosA(), eka.id, () => NYT2);
    expect(toka).toMatchObject({ info: 'Tarkistettu', viite: '1232', tunniste: eka.tunniste });
    expect(toka.palkka?.laskettu).toBe(NYT2);
  });

  it('merkitse lähetetyksi: tiiviste ladatusta XML:stä, palkkalaskelmat liitteiksi, sen jälkeen vain luku', async () => {
    const { client } = kirja();
    const l = luonnosA();
    l.syotteet.push({
      tyontekijaId: TYONTEKIJA_B.id,
      rivit: [{ laji: 'kuukausipalkka', selite: 'Palkka 10/2026', summa: c(200_000) }],
    });
    const t = await tallennaPalkkaAjo(client, l, undefined, () => NYT);
    const { nimi, xml } = await palkkatietoilmoitus(client, t);
    expect(nimi).toBe('palkkatietoilmoitus-2026-10-31.xml');

    await merkitseLahetetyksi(client, t.id, await sha256Hex(xml), () => NYT2);
    const merkitty = await client.haeTosite(t.id);
    expect(merkitty?.palkka?.ilmoitus).toEqual({
      lahetetty: '2026-11-02',
      deliveryId: deliveryId(t.id, NYT),
      sha256: await sha256Hex(xml),
    });
    // Muu sisältö ennallaan
    expect(merkitty?.viennit).toEqual(t.viennit);
    expect(merkitty?.palkka?.laskettu).toBe(NYT);

    const liitteet = await client.haeLiitteet(t.id);
    expect(liitteet.map((x) => x.nimi).sort()).toEqual([
      'palkkalaskelma-kokeilija-2026-10-31.pdf',
      'palkkalaskelma-testinen-2026-10-31.pdf',
    ]);
    expect(liitteet.every((x) => x.tyyppi === 'application/pdf')).toBe(true);
    // Liitteet ovat samat tavut kuin ladattavat palkkalaskelmat
    const pdft = await palkkalaskelmat(client, t);
    const shat = await Promise.all(pdft.map((p) => laskeSha(p.pdf)));
    expect(liitteet.map((x) => x.sha).sort()).toEqual([...shat].sort());
    // XML:ää ei tallenneta liitteeksi
    expect(liitteet.some((x) => x.nimi.endsWith('.xml'))).toBe(false);

    await expect(tallennaPalkkaAjo(client, luonnosA(), t.id, () => NYT2)).rejects.toMatchObject({
      koodi: 'LAHETETTY',
    });
    await expect(
      merkitseLahetetyksi(client, t.id, await sha256Hex(xml), () => NYT2),
    ).rejects.toBeInstanceOf(PalkkaAjoVirhe);
  });

  it('merkintä hylätään, jos XML on muuttunut ladatusta: ei liitteitä eikä ilmoitusta', async () => {
    const { client } = kirja();
    const t = await tallennaPalkkaAjo(client, luonnosA(), undefined, () => NYT);
    const ladattu = await sha256Hex((await palkkatietoilmoitus(client, t)).xml);
    // Yhteyshenkilön puhelinnumero muuttuu latauksen jälkeen -> XML eroaa ladatusta
    await client.paivitaAsetukset({
      PalkatAsetukset: JSON.stringify({
        ...PALKAT_ASETUKSET,
        yhteyshenkilo: { nimi: 'Testi Teuvo', puhelin: '0409999999' },
      }),
    });
    await expect(merkitseLahetetyksi(client, t.id, ladattu, () => NYT2)).rejects.toMatchObject({
      koodi: 'XML_MUUTTUNUT',
      message: expect.stringContaining('Lataa XML uudelleen'),
    });
    expect((await client.haeTosite(t.id))?.palkka?.ilmoitus).toBeUndefined();
    expect(await client.haeLiitteet(t.id)).toHaveLength(0);
  });

  it('jos erän tallennus epäonnistuu luonnin jälkeen, virhe kertoo luodun tositteen', async () => {
    const { client } = kirja();
    client.paivitaTosite = async () => {
      throw new Error('yhteys katkesi');
    };
    const virhe = await tallennaPalkkaAjo(client, luonnosA(), undefined, () => NYT).catch(
      (e: unknown) => e,
    );
    expect(virhe).toBeInstanceOf(PalkkaAjoVirhe);
    expect(virhe).toMatchObject({ koodi: 'KESKEN', tositeId: 1 });
    expect((virhe as Error).message).toContain('tositteeksi P 1');
    expect((virhe as Error).message).toContain('Älä tallenna lomaketta uudelleen');
    expect(await client.listaaTositteet({})).toHaveLength(1);
  });

  it('toinen palkka-ajo samalla verokortilla laskee ensimmäisen tulokertymään', async () => {
    const { client } = kirja();
    const eka = await tallennaPalkkaAjo(client, luonnosA(), undefined, () => NYT);
    const toka = await laskeAjo(client, luonnosA('2026-11-30'));
    // 3 020,00 aiemmin + 3 020,00 nyt
    expect(toka.henkilot[0]?.tulos.kertymaJalkeen).toBe(604_000);
    // Muokattava ajo ei laske itseään
    const sama = await laskeAjo(client, luonnosA(), eka.id);
    expect(sama.henkilot[0]?.tulos.kertymaJalkeen).toBe(302_000);
  });

  it('kortin aiemmin maksettu ja tulorajan ylitys: lisäprosentti ylittävälle osalle', async () => {
    const kortti = { ...TYONTEKIJA_A.verokortit[0], aiemminMaksettu: c(2_850_000) };
    const { client } = kirja({
      PalkatTyontekijat: JSON.stringify([{ ...TYONTEKIJA_A, verokortit: [kortti] }]),
    });
    const ajo = await laskeAjo(client, luonnosA());
    // tilaa 1 500,00 perusprosentilla, loput 1 520,00 lisäprosentilla
    expect(ajo.henkilot[0]?.tulos.pidatysOsat).toEqual([
      { bp: 2000, peruste: 150_000 },
      { bp: 4000, peruste: 152_000 },
    ]);
  });

  it('negatiivista nettopalkkaa ei tallenneta', async () => {
    const { client } = kirja();
    const l = luonnosA();
    l.syotteet = [
      { tyontekijaId: TYONTEKIJA_A.id, rivit: [{ laji: 'puhelinetu', selite: 'Puhelinetu' }] },
    ];
    await expect(tallennaPalkkaAjo(client, l, undefined, () => NYT)).rejects.toMatchObject({
      koodi: 'NEGATIIVINEN',
    });
    expect(await client.listaaTositteet({})).toHaveLength(0);
  });

  it('ilman nettopalkkojen maksutiliä ei tallenneta', async () => {
    const { client } = kirja({ LaskuMaksutili: '' });
    await expect(tallennaPalkkaAjo(client, luonnosA(), undefined, () => NYT)).rejects.toMatchObject(
      { koodi: 'PALKKATILIT' },
    );
    expect(await client.listaaTositteet({})).toHaveLength(0);
  });

  it('kauden alku ei saa olla lopun jälkeen', async () => {
    const { client } = kirja();
    const l = { ...luonnosA(), kausiAlkaa: '2026-11-01' };
    await expect(tallennaPalkkaAjo(client, l, undefined, () => NYT)).rejects.toMatchObject({
      koodi: 'SYOTE',
    });
  });
});

/** Kirjattu ja lähetetyksi merkitty ajo. */
async function lahetettyAjo(client: InProcessClient) {
  const t = await tallennaPalkkaAjo(client, luonnosA(), undefined, () => NYT);
  const sha = await sha256Hex((await palkkatietoilmoitus(client, t)).xml);
  await merkitseLahetetyksi(client, t.id, sha, () => NYT2);
  return t;
}

describe('peruLahetysmerkinta', () => {
  it('ajo on taas muokattavissa; viennit ja liitteet säilyvät, loki pitää vanhan merkinnän', async () => {
    const { storage, client } = kirja();
    const t = await lahetettyAjo(client);
    await peruLahetysmerkinta(client, t.id);

    const peruttu = await client.haeTosite(t.id);
    expect(peruttu?.palkka).toEqual(t.palkka);
    expect(peruttu?.viennit).toEqual(t.viennit);
    expect(peruttu?.tunniste).toBe(t.tunniste);
    expect(await client.haeLiitteet(t.id)).toHaveLength(1);
    expect(JSON.stringify(await storage.getLoki(t.id))).toContain('deliveryId');
    await expect(tallennaPalkkaAjo(client, luonnosA(), t.id, () => NYT2)).resolves.toMatchObject({
      id: t.id,
    });
  });

  it('lukitulla kaudella merkintää ei voi perua', async () => {
    const { client } = kirja();
    const t = await lahetettyAjo(client);
    await client.paivitaAsetukset({ TilitPaatetty: '2026-12-31' });
    await expect(peruLahetysmerkinta(client, t.id)).rejects.toMatchObject({ code: 'PVMLUKITTU' });
    expect((await client.haeTosite(t.id))?.palkka?.ilmoitus).toBeDefined();
  });
});

describe('poistaPalkkaAjo', () => {
  it('lähetetyksi merkittyä ajoa ei poisteta eikä vahvistusta kysytä', async () => {
    const { client } = kirja();
    const t = await lahetettyAjo(client);
    const vahvista = vi.fn(() => true);
    await expect(poistaPalkkaAjo(client, t.id, vahvista)).rejects.toMatchObject({
      koodi: 'LAHETETTY',
    });
    expect(vahvista).not.toHaveBeenCalled();
    expect(await client.listaaTositteet({})).toHaveLength(1);
  });

  it('vahvistus kertoo kirjatun maksun ja lähetetyn erillisilmoituksen; peruutus ei poista', async () => {
    const { client } = kirja({
      PalkatErillisilmoitukset: '{"2026-10":{"pvm":"2026-11-02","sava":5768}}',
    });
    const t = await tallennaPalkkaAjo(client, luonnosA(), undefined, () => NYT);
    await client.luoTosite({
      pvm: '2026-11-12',
      tyyppi: TositeTyyppi.SIIRTO,
      sarja: '',
      viennit: maksuViennit({
        pvm: '2026-11-12',
        pankkitili: 1910,
        summa: c(66_168),
        erat: [{ era: t.id, avoin: c(66_168) }],
        omaVeroTili: 2920,
      }),
    });
    const vahvista = vi.fn((_kysymys: string) => false);
    expect(await poistaPalkkaAjo(client, t.id, vahvista)).toBe(false);
    const kysymys = vahvista.mock.calls[0]?.[0] ?? '';
    expect(kysymys).toContain('Poistetaanko palkka-ajo P 1?');
    expect(kysymys).toContain('12.11.2026');
    expect(kysymys).toContain('Kuukauden 10/2026 erillisilmoitus on merkitty lähetetyksi');
    expect(await client.listaaTositteet({})).toHaveLength(2);

    expect(await poistaPalkkaAjo(client, t.id, () => true)).toBe(true);
    expect((await client.haeTosite(t.id))?.tila).toBe(TositeTila.POISTETTU);
  });

  it('ilman maksua ja ilmoitusta vahvistus on lyhyt', async () => {
    const { client } = kirja();
    const t = await tallennaPalkkaAjo(client, luonnosA(), undefined, () => NYT);
    const vahvista = vi.fn((_kysymys: string) => true);
    await poistaPalkkaAjo(client, t.id, vahvista);
    expect(vahvista.mock.calls[0]?.[0]).not.toMatch(/OmaVero|erillisilmoitus/);
  });
});

describe('palkkaAjonTiedostot', () => {
  it('XML vaatii Y-tunnuksen ja yhteyshenkilön', async () => {
    const ilmanY = kirja({ Ytunnus: '' });
    const t = await tallennaPalkkaAjo(ilmanY.client, luonnosA(), undefined, () => NYT);
    await expect(palkkatietoilmoitus(ilmanY.client, t)).rejects.toMatchObject({
      koodi: 'YTUNNUS',
    });

    const { yhteyshenkilo: _pois, ...ilmanYhteyshenkiloa } = PALKAT_ASETUKSET;
    const ilmanH = kirja({ PalkatAsetukset: JSON.stringify(ilmanYhteyshenkiloa) });
    const t2 = await tallennaPalkkaAjo(ilmanH.client, luonnosA(), undefined, () => NYT);
    await expect(palkkatietoilmoitus(ilmanH.client, t2)).rejects.toMatchObject({
      koodi: 'YHTEYSHENKILO',
    });
  });

  it('XML on deterministinen ja sisältää henkilötunnuksen vain tiedostossa', async () => {
    const { client } = kirja();
    const t = await tallennaPalkkaAjo(client, luonnosA(), undefined, () => NYT);
    const a = await palkkatietoilmoitus(client, t);
    const b = await palkkatietoilmoitus(client, t);
    expect(a.xml).toBe(b.xml);
    expect(a.xml).toContain(TYONTEKIJA_A.hetu);
    expect(a.xml).toContain(`<DeliveryId>${deliveryId(t.id, NYT)}</DeliveryId>`);
  });

  it('palkkalaskelmat: yksi PDF per henkilö', async () => {
    const { client } = kirja();
    const t = await tallennaPalkkaAjo(client, luonnosA(), undefined, () => NYT);
    const pdft = await palkkalaskelmat(client, t);
    expect(pdft.map((p) => p.nimi)).toEqual(['palkkalaskelma-testinen-2026-10-31.pdf']);
    expect(new TextDecoder().decode(pdft[0]?.pdf.slice(0, 5))).toBe('%PDF-');
  });
});

describe('vuodenAlusta', () => {
  it('kalenterivuoden aiemmat ajot maksupäivään asti + tämä maksu', async () => {
    const { client } = kirja();
    await tallennaPalkkaAjo(client, luonnosA(), undefined, () => NYT);
    const marras = await tallennaPalkkaAjo(client, luonnosA('2026-11-30'), undefined, () => NYT);
    await tallennaPalkkaAjo(client, luonnosA('2026-12-31'), undefined, () => NYT);
    const kaikki = palkkaAjotTositteista(
      await client.listaaTositteet({ tyyppi: TositeTyyppi.PALKKA }),
    );
    expect(kaikki).toHaveLength(3);
    // Edellisen vuoden ajo ei kuulu kertymään
    const viime = { ...(kaikki[0] as (typeof kaikki)[number]), id: 999, pvm: '2025-12-31' };
    const h = marras.palkka?.henkilot[0];
    if (!h) throw new Error('henkilö puuttuu');
    const tulos = vuodenAlusta(marras, h, [...kaikki, viime]);
    // brutto 2 × 3 020,00; pidätys 2 × 604,00; netto 2 × 2 203,66 (joulukuu ei mukana)
    expect(tulos).toEqual({ brutto: 604_000, ennakonpidatys: 120_800, netto: 440_732 });
  });
});
