import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { Asetusvarasto, Kansiolupa } from './asetusvarasto.js';

/** Se osa Electronin dialog-moduulista, jota kansioluvan kysyminen tarvitsee. */
export interface KansioDialogi {
  showOpenDialog(asetukset: {
    title: string;
    message: string;
    buttonLabel: string;
    defaultPath: string;
    properties: 'openDirectory'[];
    securityScopedBookmarks: boolean;
  }): Promise<{ canceled: boolean; filePaths: string[]; bookmarks?: string[] }>;
}

export interface KansiolupaRiippuvuudet {
  varasto: Pick<Asetusvarasto, 'kansioluvat' | 'lisaaKansiolupa'>;
  dialogi: KansioDialogi;
  /**
   * `app.startAccessingSecurityScopedResource`: aloittaa pääsyn kirjanmerkin kansioon ja palauttaa
   * funktion, joka lopettaa sen.
   */
  aloitaPaasy: (kirjanmerkki: string) => () => void;
  /**
   * Kansiot, joihin hiekkalaatikko antaa aina pääsyn ilman kansiolupaa; paa.ts antaa sovelluksen
   * oman säiliön userData-kansion. Väliaikaiskansio annetaan erikseen kentässä `valiaikainen`.
   */
  vapaat: string[];
  /** Väliaikaiskopioiden juurikansio (`app.getPath('temp')`). */
  valiaikainen: string;
}

/** Käyttäjä ei antanut lupaa kirjan kansioon; toiminto peruttiin ennen kuin mitään kirjoitettiin. */
export class KansiolupaPeruttu extends Error {}

/** Onko `polku` kansio `kansio` itse tai sen sisällä (ei pelkkä merkkijonoetuliite). */
function sisalla(kansio: string, polku: string): boolean {
  const ero = relative(resolve(kansio), resolve(polku));
  return ero === '' || (ero !== '..' && !ero.startsWith(`..${sep}`) && !isAbsolute(ero));
}

/**
 * Mac App Storen hiekkalaatikko antaa pääsyn vain käyttäjän valitsemaan tiedostoon, mutta Penni
 * kirjoittaa kirjan viereen (SQLite-WAL, päivittäiset varmuuskopiot, `.osittainen`-väliaikaiset).
 * Siksi MAS-koonnissa Penni toimii käyttäjän myöntämissä kansioissa: lupa kattaa kansion ja sen
 * alikansiot, ja se säilyy uudelleenkäynnistysten yli app-scope security-scoped bookmarkina.
 *
 * Puhdasta Nodea; Electronin dialogi ja `app` injektoidaan, jotta tätä voi testata suoraan.
 */
export class Kansioluvat {
  private readonly lopetukset: (() => void)[] = [];
  /**
   * Kirjanmerkit, joiden pääsyn aloitus epäonnistui tässä istunnossa (vanhentunut tai rikkinäinen,
   * esim. kansio siirretty). Ne eivät kata kansiotaan, joten kansio kysytään uudelleen ja uusi
   * kirjanmerkki korvaa kuolleen rivin.
   */
  private readonly kuolleet = new Set<string>();

  constructor(private readonly r: KansiolupaRiippuvuudet) {}

  /** Pisin luvallinen yläkansio polulle (tai polku itse), tai null jos lupaa ei ole. */
  lupa(polku: string): Kansiolupa | null {
    let paras: Kansiolupa | null = null;
    for (const lupa of this.r.varasto.kansioluvat()) {
      if (this.kuolleet.has(lupa.kirjanmerkki) || !sisalla(lupa.kansio, polku)) continue;
      if (paras === null || resolve(lupa.kansio).length > resolve(paras.kansio).length)
        paras = lupa;
    }
    return paras;
  }

  /** Onko tiedoston kansioon pääsy: säiliön sisällä tai myönnetyn luvan alla. */
  kattaa(tiedosto: string): boolean {
    const kansio = dirname(resolve(tiedosto));
    return this.r.vapaat.some((vapaa) => sisalla(vapaa, kansio)) || this.lupa(kansio) !== null;
  }

  /**
   * Varmistaa pääsyn tiedoston kansioon ennen kuin mitään kirjoitetaan. Ellei lupaa ole, kysyy
   * kansiota dialogilla (oletuksena tiedoston oma kansio). Kelpaa tiedoston kansio tai mikä
   * tahansa sen yläkansio. Peruutus, väärä kansio tai puuttuva kirjanmerkki heittää
   * {@link KansiolupaPeruttu}-virheen eikä tallenna mitään.
   */
  async varmista(tiedosto: string): Promise<void> {
    if (this.kattaa(tiedosto)) return;
    const kansio = dirname(resolve(tiedosto));
    const valinta = await this.r.dialogi.showOpenDialog({
      title: 'Salli pääsy kirjanpidon kansioon',
      message:
        'Penni tarvitsee luvan kansioon, jossa kirjanpito on: kirjan lokitiedostot ja ' +
        'varmuuskopiot tallentuvat kirjan viereen. Valitse tämä kansio tai jokin sen yläkansioista.',
      buttonLabel: 'Salli pääsy',
      defaultPath: kansio,
      properties: ['openDirectory'],
      securityScopedBookmarks: true,
    });
    const valittu = valinta.filePaths[0];
    if (valinta.canceled || !valittu) {
      throw new KansiolupaPeruttu(
        `Penni ei saanut lupaa kansioon ${kansio}, joten toiminto peruttiin.`,
      );
    }
    if (!sisalla(valittu, kansio)) {
      throw new KansiolupaPeruttu(
        `Valittu kansio ${valittu} ei sisällä tiedostoa ${tiedosto}, joten toiminto peruttiin. Valitse tiedoston oma kansio tai jokin sen yläkansioista.`,
      );
    }
    const kirjanmerkki = valinta.bookmarks?.[0];
    if (!kirjanmerkki) {
      throw new KansiolupaPeruttu(
        `Kansion ${valittu} lupaa ei voitu tallentaa, joten toiminto peruttiin.`,
      );
    }
    this.r.varasto.lisaaKansiolupa({ kansio: valittu, kirjanmerkki });
    this.aloita(kirjanmerkki);
  }

  /** Käynnistyksessä: aloittaa pääsyn jokaiseen tallennettuun lupaan. */
  aloitaKaikki(): void {
    for (const { kirjanmerkki } of this.r.varasto.kansioluvat()) {
      try {
        this.aloita(kirjanmerkki);
      } catch {
        // Vanhentunut tai rikkinäinen kirjanmerkki: lupa ei enää kata kansiotaan, joten kansio
        // kysytään uudelleen, kun sitä tarvitaan.
        this.kuolleet.add(kirjanmerkki);
      }
    }
  }

  /** Lopetuksessa: lopettaa kaiken tässä istunnossa aloitetun pääsyn. */
  lopetaKaikki(): void {
    for (const lopeta of this.lopetukset.splice(0)) lopeta();
  }

  /**
   * Lukee tiedoston, jonka käyttäjä valitsi dialogilla mutta jonka kansioon ei ole lupaa (Kitsas-
   * tuonnin lähde): hiekkalaatikko antaa pääsyn vain tiedostoon, ei sen viereen (SQLite-`-shm`),
   * joten luetaan kopio säiliön väliaikaiskansiosta. Kopio poistetaan aina lopuksi. Luvallisen
   * kansion tiedosto luetaan suoraan.
   */
  async lue<T>(tiedosto: string, lue: (luettava: string) => T | Promise<T>): Promise<T> {
    if (this.kattaa(tiedosto)) return lue(tiedosto);
    const kansio = await mkdtemp(join(this.r.valiaikainen, 'penni-kopio-'));
    try {
      const kopio = join(kansio, basename(tiedosto));
      await copyFile(tiedosto, kopio);
      return await lue(kopio);
    } finally {
      await rm(kansio, { recursive: true, force: true });
    }
  }

  private aloita(kirjanmerkki: string): void {
    this.lopetukset.push(this.r.aloitaPaasy(kirjanmerkki));
  }
}
