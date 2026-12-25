import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BaseWindow } from 'electron';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Asetusvarasto } from './asetusvarasto.js';
import { avaaAlkukirjaTarjoten, beetatuonninKansiot, tuoBeetakirja } from './beetatuonti.js';
import { KansiolupaPeruttu } from './kansioluvat.js';

// Tiedostojärjestelmän virheiden simulointi: hiekkalaatikon EPERM statissa ja kilpatilanteen
// EEXIST sisaruksen kopioinnissa.
const vika = vi.hoisted(() => ({
  stat: new Map<string, string>(),
  kopio: new Map<string, string>(),
}));
vi.mock('node:fs/promises', async (alkuperainen) => {
  const fs = await alkuperainen<typeof import('node:fs/promises')>();
  const virhe = (koodi: string) => Object.assign(new Error(koodi), { code: koodi });
  return {
    ...fs,
    stat: async (polku: string) => {
      const koodi = vika.stat.get(polku);
      if (koodi) throw virhe(koodi);
      return fs.stat(polku);
    },
    copyFile: async (lahde: string, kohde: string, tila?: number) => {
      const koodi = vika.kopio.get(kohde);
      if (koodi) throw virhe(koodi);
      return fs.copyFile(lahde, kohde, tila);
    },
  };
});

const juuri = mkdtempSync(join(tmpdir(), 'penni-beetatuonti-'));
afterAll(() => rmSync(juuri, { recursive: true, force: true }));

let n = 0;
let vanha: string;
let sailio: string;
let oletus: string;
let varasto: Asetusvarasto;

beforeEach(() => {
  vika.stat.clear();
  vika.kopio.clear();
  n += 1;
  const kansio = join(juuri, `t${n}`);
  vanha = join(kansio, 'vanha');
  sailio = join(kansio, 'sailio');
  mkdirSync(vanha, { recursive: true });
  mkdirSync(sailio, { recursive: true });
  writeFileSync(join(vanha, 'oletus.penni'), 'VANHA');
  oletus = join(sailio, 'oletus.penni');
  varasto = new Asetusvarasto(join(sailio, 'asetukset.json'));
});

interface Valinnat {
  tarjous?: number;
  avaus?: string | null;
  tallennus?: string | null;
}

function dialogi(v: Valinnat = {}) {
  const avaus = v.avaus === undefined ? join(vanha, 'oletus.penni') : v.avaus;
  const tallennus = v.tallennus === undefined ? null : v.tallennus;
  return {
    tarjous: vi.fn().mockResolvedValue({ response: v.tarjous ?? 0 }),
    avaus: vi
      .fn()
      .mockResolvedValue(
        avaus === null
          ? { canceled: true, filePaths: [] }
          : { canceled: false, filePaths: [avaus] },
      ),
    tallennus: vi
      .fn()
      .mockResolvedValue(
        tallennus === null
          ? { canceled: true, filePath: '' }
          : { canceled: false, filePath: tallennus },
      ),
  };
}

function riippuvuudet(
  d: ReturnType<typeof dialogi>,
  varmista = vi.fn().mockResolvedValue(undefined),
  avoin: string | null = null,
) {
  return {
    varasto,
    dialogi: {
      showMessageBox: d.tarjous,
      showOpenDialog: d.avaus,
      showSaveDialog: d.tallennus,
    },
    kansioluvat: { varmista },
    avoinKirja: () => avoin,
    oletusKirja: oletus,
    vanhaKansio: vanha,
    kotikansio: sailio,
  };
}

const ikkuna = { nimi: 'pääikkuna' } as unknown as BaseWindow;

/** avaaAlkukirja luo oletuskirjan, jos sitä ei ole — kuten oikea avaaAlkukirja paa.ts:ssä. */
function avaukset(jarjestys: string[] = []) {
  return {
    alkukirja: vi.fn(async () => {
      jarjestys.push('alkukirja');
      if (!existsSync(oletus)) writeFileSync(oletus, 'TYHJÄ');
    }),
    kirja: vi.fn(async (polku: string) => {
      jarjestys.push(`kirja:${polku}`);
    }),
    ilmoita: vi.fn(),
  };
}

describe('avaaAlkukirjaTarjoten', () => {
  it('ilman vanhan asennuksen kirjaa ei tarjota eikä merkitä mitään, ja alkukirja avataan', async () => {
    rmSync(join(vanha, 'oletus.penni'));
    const d = dialogi();
    const a = avaukset();
    await avaaAlkukirjaTarjoten(riippuvuudet(d), ikkuna, a);
    expect(d.tarjous).not.toHaveBeenCalled();
    expect(varasto.beetatuonti()).toBeNull();
    expect(a.alkukirja).toHaveBeenCalledTimes(1);
  });

  it('vanha kirja eikä oletuskirjaa: tarjous ikkunan arkkina ennen avausta, kopio oletukseksi ja se avataan', async () => {
    const jarjestys: string[] = [];
    const d = dialogi();
    d.tarjous.mockImplementation(async () => {
      jarjestys.push('tarjous');
      return { response: 0 };
    });
    const a = avaukset(jarjestys);
    await avaaAlkukirjaTarjoten(riippuvuudet(d), ikkuna, a);
    expect(d.tarjous.mock.calls[0]?.[0]).toBe(ikkuna);
    expect(readFileSync(oletus, 'utf8')).toBe('VANHA');
    expect(jarjestys).toEqual(['tarjous', `kirja:${oletus}`]);
    expect(a.alkukirja).not.toHaveBeenCalled();
    expect(varasto.beetatuonti()).toBe('tarjottu');
    expect(d.tallennus).not.toHaveBeenCalled();
  });

  it('oletuskirjan ollessa jo olemassa ei tarjota (tuonti on valikossa)', async () => {
    writeFileSync(oletus, 'OMA');
    const d = dialogi();
    const a = avaukset();
    await avaaAlkukirjaTarjoten(riippuvuudet(d), ikkuna, a);
    expect(d.tarjous).not.toHaveBeenCalled();
    expect(varasto.beetatuonti()).toBeNull();
    expect(a.alkukirja).toHaveBeenCalledTimes(1);
  });

  it('ei tarjoa uudelleen, kun jo tarjottu', async () => {
    varasto.asetaBeetatuonti('tarjottu');
    const d = dialogi();
    const a = avaukset();
    await avaaAlkukirjaTarjoten(riippuvuudet(d), ikkuna, a);
    expect(d.tarjous).not.toHaveBeenCalled();
    expect(a.alkukirja).toHaveBeenCalledTimes(1);
  });

  it('ei tarjoa, kun käyttäjä on hylännyt pysyvästi', async () => {
    varasto.asetaBeetatuonti('hylatty');
    const d = dialogi();
    await avaaAlkukirjaTarjoten(riippuvuudet(d), ikkuna, avaukset());
    expect(d.tarjous).not.toHaveBeenCalled();
  });

  it('"Ei nyt" merkitsee tarjotuksi, ei kopioi mitään ja avaa alkukirjan vasta vastauksen jälkeen', async () => {
    const jarjestys: string[] = [];
    const d = dialogi({ tarjous: 1 });
    d.tarjous.mockImplementation(async () => {
      jarjestys.push('tarjous');
      return { response: 1 };
    });
    await avaaAlkukirjaTarjoten(riippuvuudet(d), ikkuna, avaukset(jarjestys));
    expect(jarjestys).toEqual(['tarjous', 'alkukirja']);
    expect(varasto.beetatuonti()).toBe('tarjottu');
    expect(d.avaus).not.toHaveBeenCalled();
    expect(readFileSync(oletus, 'utf8')).toBe('TYHJÄ');
  });

  it('"Älä kysy enää" tallentaa hylätyksi ja avaa alkukirjan', async () => {
    const d = dialogi({ tarjous: 2 });
    const a = avaukset();
    await avaaAlkukirjaTarjoten(riippuvuudet(d), ikkuna, a);
    expect(varasto.beetatuonti()).toBe('hylatty');
    expect(d.avaus).not.toHaveBeenCalled();
    expect(a.alkukirja).toHaveBeenCalledTimes(1);
  });

  it('tiedostovalinnan peruutus tarjouksen jälkeen ei kopioi, mutta tarjous on kirjattu', async () => {
    const d = dialogi({ avaus: null });
    const a = avaukset();
    await avaaAlkukirjaTarjoten(riippuvuudet(d), ikkuna, a);
    expect(varasto.beetatuonti()).toBe('tarjottu');
    expect(a.kirja).not.toHaveBeenCalled();
    expect(a.alkukirja).toHaveBeenCalledTimes(1);
    expect(readFileSync(oletus, 'utf8')).toBe('TYHJÄ');
  });

  it('epäonnistunut tuonti ilmoitetaan, ja alkukirja avataan silti', async () => {
    const muu = join(vanha, '..', 'muu');
    mkdirSync(muu);
    const a = avaukset();
    await avaaAlkukirjaTarjoten(riippuvuudet(dialogi({ avaus: muu })), ikkuna, a);
    expect(a.ilmoita).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringMatching(/oletus\.penni/) }),
    );
    expect(a.alkukirja).toHaveBeenCalledTimes(1);
  });

  it('tuodun kirjan avauksen virhe ilmoitetaan, ja palataan alkukirjaan', async () => {
    const a = avaukset();
    const virhe = new Error('ei auennut');
    a.kirja.mockRejectedValue(virhe);
    await avaaAlkukirjaTarjoten(riippuvuudet(dialogi()), ikkuna, a);
    expect(a.ilmoita).toHaveBeenCalledWith(virhe);
    expect(a.alkukirja).toHaveBeenCalledTimes(1);
  });

  it('tarjous neuvoo sulkemaan vanhan Pennin ja avaamaan muiden kansioiden kirjat eikä tuomaan', async () => {
    const d = dialogi({ tarjous: 1 });
    await avaaAlkukirjaTarjoten(riippuvuudet(d), ikkuna, avaukset());
    const { detail } = d.tarjous.mock.calls[0]?.[1] as { detail: string };
    expect(detail).toMatch(/Sulje/);
    expect(detail).toMatch(/Tiedosto > Avaa…/);
  });
});

describe('tuoBeetakirja', () => {
  it('kopioi vanhan kirjan oletuspaikkaan ja -wal/-shm-sisarukset mukaan', async () => {
    writeFileSync(join(vanha, 'oletus.penni-wal'), 'WAL');
    writeFileSync(join(vanha, 'oletus.penni-shm'), 'SHM');
    const d = dialogi();
    const varmista = vi.fn();
    expect(await tuoBeetakirja(riippuvuudet(d, varmista))).toBe(oletus);
    expect(readFileSync(`${oletus}-wal`, 'utf8')).toBe('WAL');
    expect(readFileSync(`${oletus}-shm`, 'utf8')).toBe('SHM');
    expect(d.tallennus).not.toHaveBeenCalled();
    expect(varmista).not.toHaveBeenCalled();
  });

  it('puuttuvat sisarukset ohitetaan hiljaa', async () => {
    expect(await tuoBeetakirja(riippuvuudet(dialogi()))).toBe(oletus);
    expect(existsSync(`${oletus}-wal`)).toBe(false);
  });

  it('kansion valinta etsii kansiosta oletus.penni-kirjan', async () => {
    const d = dialogi({ avaus: vanha });
    expect(await tuoBeetakirja(riippuvuudet(d))).toBe(oletus);
    expect(readFileSync(oletus, 'utf8')).toBe('VANHA');
  });

  it('kansio ilman oletuskirjaa heittää eikä kirjoita mitään', async () => {
    rmSync(join(vanha, 'oletus.penni'));
    await expect(tuoBeetakirja(riippuvuudet(dialogi({ avaus: vanha })))).rejects.toThrow(
      /oletus\.penni/,
    );
    expect(existsSync(oletus)).toBe(false);
  });

  it('oletuskirjan ollessa olemassa kysytään kohde ja kulkee kansioluvan kautta', async () => {
    writeFileSync(oletus, 'OMA');
    const kohde = join(sailio, 'tuotu.penni');
    const d = dialogi({ tallennus: kohde });
    const varmista = vi.fn().mockResolvedValue(undefined);
    expect(await tuoBeetakirja(riippuvuudet(d, varmista))).toBe(kohde);
    expect(varmista).toHaveBeenCalledWith(kohde);
    expect(readFileSync(kohde, 'utf8')).toBe('VANHA');
    expect(readFileSync(oletus, 'utf8')).toBe('OMA');
  });

  it('kohteen valinnan peruutus ei kirjoita mitään', async () => {
    writeFileSync(oletus, 'OMA');
    const varmista = vi.fn();
    expect(await tuoBeetakirja(riippuvuudet(dialogi({ tallennus: null }), varmista))).toBeNull();
    expect(varmista).not.toHaveBeenCalled();
    expect(readFileSync(oletus, 'utf8')).toBe('OMA');
  });

  it('kansioluvan peruutus heittää eikä kopioi', async () => {
    writeFileSync(oletus, 'OMA');
    const kohde = join(sailio, 'tuotu.penni');
    const varmista = vi.fn().mockRejectedValue(new KansiolupaPeruttu('peruttu'));
    await expect(
      tuoBeetakirja(riippuvuudet(dialogi({ tallennus: kohde }), varmista)),
    ).rejects.toBeInstanceOf(KansiolupaPeruttu);
    expect(existsSync(kohde)).toBe(false);
  });

  it('lähteen valinnan peruutus ei kirjoita mitään', async () => {
    expect(await tuoBeetakirja(riippuvuudet(dialogi({ avaus: null })))).toBeNull();
    expect(existsSync(oletus)).toBe(false);
  });

  it('ei ylikirjoita oletuskirjaa save-dialogin kautta', async () => {
    writeFileSync(oletus, 'OMA');
    await expect(tuoBeetakirja(riippuvuudet(dialogi({ tallennus: oletus })))).rejects.toThrow();
    expect(readFileSync(oletus, 'utf8')).toBe('OMA');
  });
});

describe('tuoBeetakirja ei korvaa olemassa olevaa kirjaa', () => {
  it('kieltäytyy tallennusdialogissa valitusta olemassa olevasta kirjasta', async () => {
    writeFileSync(oletus, 'OMA');
    const kohde = join(sailio, 'toinen.penni');
    writeFileSync(kohde, 'TOINEN');
    const varmista = vi.fn();
    await expect(
      tuoBeetakirja(riippuvuudet(dialogi({ tallennus: kohde }), varmista)),
    ).rejects.toThrow(/on jo kirja/);
    expect(readFileSync(kohde, 'utf8')).toBe('TOINEN');
    expect(varmista).not.toHaveBeenCalled();
  });

  it('kieltäytyy, kun kohteen vieressä on SQLite-sisarus, eikä kirjoita mitään', async () => {
    writeFileSync(oletus, 'OMA');
    const kohde = join(sailio, 'toinen.penni');
    writeFileSync(`${kohde}-wal`, 'VIERAS-WAL');
    writeFileSync(join(vanha, 'oletus.penni-shm'), 'SHM');
    await expect(tuoBeetakirja(riippuvuudet(dialogi({ tallennus: kohde })))).rejects.toThrow(
      /on jo kirja/,
    );
    expect(existsSync(kohde)).toBe(false);
    expect(existsSync(`${kohde}-shm`)).toBe(false);
    expect(readFileSync(`${kohde}-wal`, 'utf8')).toBe('VIERAS-WAL');
  });

  it('oletuspaikan jäänyt -wal estää tuonnin oletuskirjaksi', async () => {
    writeFileSync(`${oletus}-wal`, 'JÄÄNYT');
    await expect(tuoBeetakirja(riippuvuudet(dialogi()))).rejects.toThrow(/on jo kirja/);
    expect(existsSync(oletus)).toBe(false);
    expect(readFileSync(`${oletus}-wal`, 'utf8')).toBe('JÄÄNYT');
  });

  it('kieltäytyy kirjoittamasta avoimen kirjan päälle', async () => {
    writeFileSync(oletus, 'OMA');
    const kohde = join(sailio, 'auki.penni');
    const varmista = vi.fn();
    await expect(
      tuoBeetakirja(riippuvuudet(dialogi({ tallennus: kohde }), varmista, kohde)),
    ).rejects.toThrow(/parhaillaan auki/);
    expect(existsSync(kohde)).toBe(false);
    expect(varmista).not.toHaveBeenCalled();
  });
});

describe('tuoBeetakirja: kohteen tarkistus ei päästä läpi epävarmaa', () => {
  it('kohteen stat-virhe (hiekkalaatikon EPERM) tulkitaan varatuksi eikä mitään kirjoiteta', async () => {
    writeFileSync(oletus, 'OMA');
    const kohde = join(sailio, 'toinen.penni');
    vika.stat.set(kohde, 'EPERM');
    const varmista = vi.fn();
    await expect(
      tuoBeetakirja(riippuvuudet(dialogi({ tallennus: kohde }), varmista)),
    ).rejects.toThrow(/on jo kirja/);
    expect(existsSync(kohde)).toBe(false);
    expect(varmista).not.toHaveBeenCalled();
  });

  it('sisaruksen stat-virhe (EPERM) estää tuonnin', async () => {
    writeFileSync(oletus, 'OMA');
    const kohde = join(sailio, 'toinen.penni');
    vika.stat.set(`${kohde}-shm`, 'EPERM');
    await expect(tuoBeetakirja(riippuvuudet(dialogi({ tallennus: kohde })))).rejects.toThrow(
      /on jo kirja/,
    );
    expect(existsSync(kohde)).toBe(false);
  });

  it('tarkistus toistetaan kansioluvan jälkeen: luvan myötä näkyvä sisarus estää tuonnin', async () => {
    writeFileSync(oletus, 'OMA');
    const kohde = join(sailio, 'toinen.penni');
    // Ennen lupaa kohde ei näy; luvan jälkeen sen vieressä on vieras -wal.
    const varmista = vi.fn(async () => {
      writeFileSync(`${kohde}-wal`, 'VIERAS-WAL');
    });
    await expect(
      tuoBeetakirja(riippuvuudet(dialogi({ tallennus: kohde }), varmista)),
    ).rejects.toThrow(/on jo kirja/);
    expect(varmista).toHaveBeenCalledWith(kohde);
    expect(existsSync(kohde)).toBe(false);
    expect(readFileSync(`${kohde}-wal`, 'utf8')).toBe('VIERAS-WAL');
  });

  it('sisaruksen kopioinnin epäonnistuessa jo kopioitu päätiedosto poistetaan', async () => {
    writeFileSync(join(vanha, 'oletus.penni-wal'), 'WAL');
    writeFileSync(join(vanha, 'oletus.penni-shm'), 'SHM');
    vika.kopio.set(`${oletus}-shm`, 'EEXIST');
    await expect(tuoBeetakirja(riippuvuudet(dialogi()))).rejects.toThrow();
    expect(existsSync(oletus)).toBe(false);
    expect(existsSync(`${oletus}-wal`)).toBe(false);
  });

  it('avoin kirja tunnistetaan myös symlinkin kautta valitusta polusta', async () => {
    writeFileSync(oletus, 'OMA');
    const avoin = join(sailio, 'auki.penni');
    writeFileSync(avoin, 'AUKI');
    const linkki = join(sailio, '..', 'linkki');
    symlinkSync(sailio, linkki);
    await expect(
      tuoBeetakirja(
        riippuvuudet(dialogi({ tallennus: join(linkki, 'auki.penni') }), vi.fn(), avoin),
      ),
    ).rejects.toThrow(/parhaillaan auki/);
    expect(readFileSync(avoin, 'utf8')).toBe('AUKI');
  });

  it('avoin kirja tunnistetaan, kun sen oma polku kulkee symlinkin kautta', async () => {
    writeFileSync(oletus, 'OMA');
    const linkki = join(sailio, '..', 'linkki');
    symlinkSync(sailio, linkki);
    const kohde = join(sailio, 'uusi.penni');
    await expect(
      tuoBeetakirja(
        riippuvuudet(dialogi({ tallennus: kohde }), vi.fn(), join(linkki, 'uusi.penni')),
      ),
    ).rejects.toThrow(/parhaillaan auki/);
    expect(existsSync(kohde)).toBe(false);
  });
});

describe('beetatuonninKansiot', () => {
  it('käyttää käyttäjän todellista kotikansiota eikä hiekkalaatikon säiliötä', () => {
    // Hiekkalaatikossa HOME, os.homedir() ja app.getPath('appData'/'documents') osoittavat
    // säiliöön (~/Library/Containers/pro.penni.desktop/Data/…), jossa vanhaa kirjaa ei ole.
    expect(beetatuonninKansiot('/Users/testi')).toEqual({
      vanhaKansio: '/Users/testi/Library/Application Support/Penni',
      kotikansio: '/Users/testi/Documents',
    });
  });
});
