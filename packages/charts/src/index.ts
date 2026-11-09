import asetukset from '../../../charts/penni/asetukset.json' with { type: 'json' };
import perustilit from '../../../charts/penni/perustilit.json' with { type: 'json' };
import raportit from '../../../charts/penni/raportit.json' with { type: 'json' };
import tilit from '../../../charts/penni/tilit.json' with { type: 'json' };

/** One report layout: localized title/variant + the DSL rows. */
export interface RaporttiLayout {
  nimi?: Record<string, string>;
  muoto?: Record<string, string>;
  rivit: Record<string, unknown>[];
}

/** Penni's own chart of accounts (`charts/penni/tilit.json`): accounts and `H<n>` headings in tree order. */
export const oletusTilit = tilit as unknown as Record<string, unknown>[];
/** Report layouts keyed by settings key (`tulos/yleinen`, `tase/yleinen`, …). */
export const oletusRaportit = raportit as unknown as Record<string, RaporttiLayout>;
/** Template settings (nested objects: `muodot`, `laajuudet`, `palkkatilit`, …). */
export const oletusAsetukset = asetukset as unknown as Record<string, unknown>;

/** Curated starter accounts and favourites (`charts/penni/perustilit.json`). */
export const PERUSTILIT = perustilit as {
  pienyrittaja: readonly number[];
  suosikit: {
    yhteiset: readonly number[];
    alv: readonly number[];
    toiminimi: readonly number[];
    yhtio: readonly number[];
  };
};

/**
 * The template settings as a new book stores them: strings as-is, every other value JSON-encoded
 * (like the legacy Asetus table), with the report layouts folded in under their keys because
 * `laadiRaportti` reads `asetukset[muoto]`.
 */
export function oletusAsetusRivit(): Record<string, string> {
  const rivit: Record<string, string> = {};
  for (const [avain, arvo] of Object.entries(oletusAsetukset)) {
    rivit[avain] = typeof arvo === 'string' ? arvo : JSON.stringify(arvo);
  }
  for (const [avain, maaritys] of Object.entries(oletusRaportit)) {
    rivit[avain] = JSON.stringify(maaritys);
  }
  return rivit;
}

export { pienyrittajanPiilotilit } from './pienyrittaja.js';
export { oletusSuosikit } from './suosikit.js';
