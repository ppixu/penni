/// <reference lib="dom" />
import type {
  CsvEsikatselu,
  Kuitti,
  Kuittilahde,
  Tiliote,
  TiliotetiedostonValinnat,
  TiliotteenLahde,
} from '@penni/engine';

export type LukuVirheKoodi = 'EI_TEKSTIA' | 'VAARA_MUOTO' | 'EI_TIEDOSTOJA' | 'CSV_SARAKKEET';

/** Luettavan aineiston virhe, jonka käyttöliittymä osaa kääntää ohjeeksi. */
export class LukuVirhe extends Error {
  readonly koodi: LukuVirheKoodi;
  constructor(koodi: LukuVirheKoodi, viesti: string) {
    super(viesti);
    this.name = 'LukuVirhe';
    this.koodi = koodi;
  }
}

/** Yhden kuitin lukija. Maksullinen paikallinen näkömalli on tämän toinen toteutus. */
export interface KuittiLukija {
  /** Lukijan nimi käyttöliittymään ja lokiin, esim. 'PDF-teksti'. */
  readonly nimi: string;
  /** `sisalto` annetaan, kun kuitti ei ole oma tiedostonsa levyllä (sähköpostiviestin liite). */
  lue(
    tiedosto: string,
    sisalto?: Uint8Array,
  ): Promise<{ ok: true; kuitti: Kuitti } | { ok: false; virhe: string; kuva?: true }>;
}

export interface LukemattaJaanyt {
  tiedosto: string;
  syy: string;
  /** Kuva tai skannattu PDF: sivun paikallinen lukumalli voi vielä lukea sen. */
  kuva?: true;
}

export interface LukuEdistyminen {
  vaihe: 'tiliote' | 'kuitit';
  valmiina: number;
  yhteensa: number;
  tiedosto?: string;
}

export interface TasmaysAineisto {
  /** Luettu tiliote: muoto, tapahtumat sekä kuukausitiliotteelta kausi ja alku-/loppusaldo. */
  tiliote: Tiliote & { tiedosto: string };
  kuitit: Kuittilahde[];
  lukematta: LukemattaJaanyt[];
}

/** Tiliotetiedoston esikatselu: lähde ja CSV:lle sarakejaon vahvistamiseen tarvittavat tiedot. */
export interface TilioteEsikatselu {
  lahde: TiliotteenLahde;
  csv?: CsvEsikatselu;
}

/** Työpöytäsilta: natiivivalitsimet + luku. Renderöijä käyttää vain näitä tyyppejä. */
export interface TasmaysSilta {
  valitseTiliote(): Promise<string | null>;
  valitseKuittikansio(): Promise<string | null>;
  /** `kansio` = null: luetaan pelkkä tiliote, jolloin jokainen rivi on kuititon. */
  lueAineisto(
    tiliote: string,
    kansio: string | null,
    edistyminen: (e: LukuEdistyminen) => void,
    valinnat?: TiliotetiedostonValinnat,
  ): Promise<TasmaysAineisto>;
  /** Tiliotetiedoston muoto ja CSV:n sarakejaon esikatselu ennen varsinaista lukua. */
  esikatseleTiliote(polku: string): Promise<TilioteEsikatselu>;
  /**
   * Pudotetun tai `<input>`-valitun tiedoston polku pääprosessin sallittujen listalle.
   * Puuttuu vanhoista työpöytäversioista.
   */
  tiliotePolku?(tiedosto: File): Promise<string>;
  /** Myös viestin liite, jonka `lueAineisto` antoi osoitteena `viesti.eml/kuitti.pdf`. */
  lueTiedosto(polku: string): Promise<Uint8Array>;
}
