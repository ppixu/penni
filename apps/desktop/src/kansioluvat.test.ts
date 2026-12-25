import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { Asetusvarasto } from './asetusvarasto.js';
import { type KansioDialogi, KansiolupaPeruttu, Kansioluvat } from './kansioluvat.js';

const hakemisto = mkdtempSync(join(tmpdir(), 'penni-kansioluvat-'));
afterAll(() => rmSync(hakemisto, { recursive: true, force: true }));

const SAILIO = '/sailio/Penni';
const KIRJA = '/a/kirjat/oy.penni';

let tiedostoja = 0;
function uusiVarasto(): Asetusvarasto {
  tiedostoja += 1;
  return new Asetusvarasto(join(hakemisto, `asetukset-${tiedostoja}.json`));
}

/** Dialogi, joka palauttaa annetun valinnan (null = käyttäjä peruu; kirjanmerkki null = ei merkkiä). */
function dialogi(valinta: string | null, kirjanmerkki: string | null = 'merkki'): KansioDialogi {
  return {
    showOpenDialog: vi.fn().mockResolvedValue(
      valinta === null
        ? { canceled: true, filePaths: [] }
        : {
            canceled: false,
            filePaths: [valinta],
            ...(kirjanmerkki === null ? {} : { bookmarks: [kirjanmerkki] }),
          },
    ),
  };
}

function luvat(
  varasto = uusiVarasto(),
  d: KansioDialogi = dialogi(null),
  valiaikainen = join(hakemisto, 'temp'),
) {
  const lopetetut: string[] = [];
  const aloitaPaasy = vi.fn((kirjanmerkki: string) => () => {
    lopetetut.push(kirjanmerkki);
  });
  const k = new Kansioluvat({ varasto, dialogi: d, aloitaPaasy, vapaat: [SAILIO], valiaikainen });
  return { k, varasto, aloitaPaasy, lopetetut, dialogi: d };
}

describe('Kansioluvat: lupien haku', () => {
  it('löytää pisimmän luvallisen yläkansion', () => {
    const varasto = uusiVarasto();
    varasto.lisaaKansiolupa({ kansio: '/a', kirjanmerkki: 'a' });
    varasto.lisaaKansiolupa({ kansio: '/a/kirjat', kirjanmerkki: 'kirjat' });
    const { k } = luvat(varasto);
    expect(k.lupa('/a/kirjat/oy')?.kirjanmerkki).toBe('kirjat');
    expect(k.lupa('/a/kirjat')?.kirjanmerkki).toBe('kirjat');
    expect(k.lupa('/a/muut/oy')?.kirjanmerkki).toBe('a');
    expect(k.lupa('/b/kirjat')).toBeNull();
  });

  it('ei sekoita samalla etuliitteellä alkavaa sisarkansiota luvan kansioon', () => {
    const varasto = uusiVarasto();
    varasto.lisaaKansiolupa({ kansio: '/a/kirjat', kirjanmerkki: 'kirjat' });
    const { k } = luvat(varasto);
    expect(k.lupa('/a/kirjat2')).toBeNull();
    expect(k.lupa('/a/kirjat2/oy.penni')).toBeNull();
    expect(k.kattaa('/a/kirjat2/oy.penni')).toBe(false);
    expect(k.kattaa('/a/kirjat/oy.penni')).toBe(true);
    expect(k.kattaa('/a/kirjat/2025/oy.penni')).toBe(true);
    expect(k.kattaa('/a/oy.penni')).toBe(false);
  });

  it('sovelluksen säiliön tiedostot eivät tarvitse lupaa', async () => {
    const { k, dialogi: d } = luvat();
    expect(k.kattaa(`${SAILIO}/oletus.penni`)).toBe(true);
    await k.varmista(`${SAILIO}/oletus.penni`);
    expect(d.showOpenDialog).not.toHaveBeenCalled();
  });
});

describe('Kansioluvat: luvan pyytäminen', () => {
  it('ei kysy, kun kirjan kansiolle on jo lupa', async () => {
    const varasto = uusiVarasto();
    varasto.lisaaKansiolupa({ kansio: '/a', kirjanmerkki: 'a' });
    const { k, dialogi: d } = luvat(varasto, dialogi('/a/kirjat'));
    await k.varmista(KIRJA);
    expect(d.showOpenDialog).not.toHaveBeenCalled();
  });

  it('kysyy kansion kirjan kansiosta alkaen, tallentaa luvan ja aloittaa pääsyn', async () => {
    const { k, varasto, aloitaPaasy, dialogi: d } = luvat(uusiVarasto(), dialogi('/a/kirjat'));
    await k.varmista(KIRJA);
    expect(d.showOpenDialog).toHaveBeenCalledOnce();
    expect(d.showOpenDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultPath: '/a/kirjat',
        properties: ['openDirectory'],
        securityScopedBookmarks: true,
        message: expect.stringMatching(/varmuuskopio/),
      }),
    );
    expect(varasto.kansioluvat()).toEqual([{ kansio: '/a/kirjat', kirjanmerkki: 'merkki' }]);
    expect(aloitaPaasy).toHaveBeenCalledWith('merkki');
    // Toinen avaus samasta kansiosta ei kysy uudelleen.
    await k.varmista('/a/kirjat/toinen.penni');
    expect(d.showOpenDialog).toHaveBeenCalledOnce();
  });

  it('hyväksyy kirjan kansion yläkansion, joka kattaa myöhemmin muutkin kansiot', async () => {
    const { k, varasto } = luvat(uusiVarasto(), dialogi('/a'));
    await k.varmista(KIRJA);
    expect(varasto.kansioluvat()).toEqual([{ kansio: '/a', kirjanmerkki: 'merkki' }]);
    expect(k.kattaa('/a/muut/kirja.penni')).toBe(true);
  });

  it('peruutettu dialogi peruu toiminnon kirjoittamatta mitään', async () => {
    const { k, varasto, aloitaPaasy } = luvat(uusiVarasto(), dialogi(null));
    const tulos = k.varmista(KIRJA);
    await expect(tulos).rejects.toBeInstanceOf(KansiolupaPeruttu);
    await expect(k.varmista(KIRJA)).rejects.toThrow(/\/a\/kirjat.*peruttiin/s);
    expect(varasto.kansioluvat()).toEqual([]);
    expect(aloitaPaasy).not.toHaveBeenCalled();
  });

  it('väärä kansio (ei sisällä kirjaa) peruu toiminnon kirjoittamatta mitään', async () => {
    for (const vaara of ['/a/kirjat2', '/a/kirjat/alikansio', '/b']) {
      const { k, varasto, aloitaPaasy } = luvat(uusiVarasto(), dialogi(vaara));
      await expect(k.varmista(KIRJA)).rejects.toBeInstanceOf(KansiolupaPeruttu);
      await expect(k.varmista(KIRJA)).rejects.toThrow(/ei sisällä/);
      expect(varasto.kansioluvat()).toEqual([]);
      expect(aloitaPaasy).not.toHaveBeenCalled();
    }
  });

  it('puuttuva kirjanmerkki peruu toiminnon kirjoittamatta mitään', async () => {
    for (const merkki of [null, '']) {
      const { k, varasto } = luvat(uusiVarasto(), dialogi('/a/kirjat', merkki));
      await expect(k.varmista(KIRJA)).rejects.toBeInstanceOf(KansiolupaPeruttu);
      expect(varasto.kansioluvat()).toEqual([]);
    }
  });
});

describe('Kansioluvat: pääsy käynnistyksessä ja lopetuksessa', () => {
  it('säilyttää luvat uudelleenkäynnistyksen yli ja aloittaa pääsyn jokaiseen', async () => {
    const polku = join(hakemisto, 'pysyva.json');
    await luvat(new Asetusvarasto(polku), dialogi('/a/kirjat', 'eka')).k.varmista(KIRJA);
    await luvat(new Asetusvarasto(polku), dialogi('/b', 'toka')).k.varmista('/b/oy.penni');

    // "Uudelleenkäynnistys": uusi varasto ja uusi lupaolio samasta tiedostosta.
    const { k, aloitaPaasy, lopetetut, dialogi: d } = luvat(new Asetusvarasto(polku));
    expect(k.kattaa(KIRJA)).toBe(true);
    expect(k.kattaa('/b/oy.penni')).toBe(true);
    k.aloitaKaikki();
    expect(aloitaPaasy.mock.calls.map(([m]) => m)).toEqual(['eka', 'toka']);
    await k.varmista(KIRJA);
    expect(d.showOpenDialog).not.toHaveBeenCalled();
    k.lopetaKaikki();
    expect(lopetetut.sort()).toEqual(['eka', 'toka']);
    // Toinen lopetus ei lopeta mitään kahdesti.
    k.lopetaKaikki();
    expect(lopetetut).toHaveLength(2);
  });

  it('lopettaa myös istunnon aikana myönnetyn luvan', async () => {
    const { k, lopetetut } = luvat(uusiVarasto(), dialogi('/a/kirjat', 'uusi'));
    await k.varmista(KIRJA);
    k.lopetaKaikki();
    expect(lopetetut).toEqual(['uusi']);
  });

  it('rikkinäinen kirjanmerkki ei estä muita lupia, ja sen kansio kysytään uudelleen', async () => {
    const varasto = uusiVarasto();
    varasto.lisaaKansiolupa({ kansio: '/a', kirjanmerkki: 'rikki' });
    varasto.lisaaKansiolupa({ kansio: '/b', kirjanmerkki: 'ehja' });
    const aloitetut: string[] = [];
    const d = dialogi('/a', 'uusi');
    const k = new Kansioluvat({
      varasto,
      dialogi: d,
      aloitaPaasy: (merkki) => {
        if (merkki === 'rikki') throw new Error('stale');
        aloitetut.push(merkki);
        return () => undefined;
      },
      vapaat: [],
      valiaikainen: hakemisto,
    });
    expect(() => k.aloitaKaikki()).not.toThrow();
    expect(aloitetut).toEqual(['ehja']);
    // Kuollut lupa ei kata kansiotaan: avaus kysyy kansion uudelleen, ja uusi kirjanmerkki
    // korvaa kuolleen rivin.
    expect(k.kattaa('/a/x.penni')).toBe(false);
    expect(k.kattaa('/b/x.penni')).toBe(true);
    await k.varmista('/a/x.penni');
    expect(d.showOpenDialog).toHaveBeenCalledOnce();
    expect(varasto.kansioluvat()).toEqual([
      { kansio: '/b', kirjanmerkki: 'ehja' },
      { kansio: '/a', kirjanmerkki: 'uusi' },
    ]);
    expect(aloitetut).toEqual(['ehja', 'uusi']);
    expect(k.kattaa('/a/x.penni')).toBe(true);
  });
});

describe('Kansioluvat: luku luvattomasta kansiosta', () => {
  const lahdeKansio = join(hakemisto, 'lahteet');
  const temp = join(hakemisto, 'temp-lue');
  const lahde = join(lahdeKansio, 'oy.kitsas');

  function valmistele() {
    for (const kansio of [lahdeKansio, temp]) {
      rmSync(kansio, { recursive: true, force: true });
      mkdirSync(kansio);
    }
    writeFileSync(lahde, 'kitsas-sisalto');
  }

  it('lukee luvallisen kansion tiedoston suoraan', async () => {
    valmistele();
    const varasto = uusiVarasto();
    varasto.lisaaKansiolupa({ kansio: lahdeKansio, kirjanmerkki: 'm' });
    const { k } = luvat(varasto, dialogi(null), temp);
    const luettu = await k.lue(lahde, (polku) => polku);
    expect(luettu).toBe(lahde);
  });

  it('lukee luvattoman kansion tiedostosta väliaikaisen kopion ja poistaa sen', async () => {
    valmistele();
    const { k, dialogi: d } = luvat(uusiVarasto(), dialogi(null), temp);
    let kopio = '';
    const sisalto = await k.lue(lahde, async (polku) => {
      kopio = polku;
      return readFileSync(polku, 'utf8');
    });
    expect(sisalto).toBe('kitsas-sisalto');
    expect(kopio).not.toBe(lahde);
    expect(kopio.startsWith(temp)).toBe(true);
    expect(existsSync(kopio)).toBe(false);
    expect(readdirSync(temp)).toEqual([]);
    expect(d.showOpenDialog).not.toHaveBeenCalled();
  });

  it('poistaa kopion myös, kun luku epäonnistuu', async () => {
    valmistele();
    const { k } = luvat(uusiVarasto(), dialogi(null), temp);
    await expect(
      k.lue(lahde, () => {
        throw new Error('rikki');
      }),
    ).rejects.toThrow('rikki');
    expect(readdirSync(temp)).toEqual([]);
  });
});
