import { AlvKoodi, SALLITUT_KANNAT, veroTyyppi } from '@penni/engine';
import type { Cents } from '@penni/euro';
import { TyokaluVirhe } from './tyokalu.js';

/** Alv-koodit, joita agentti tarvitsee kirjatessaan; samat ohjeessa ja työkalujen kuvauksissa. */
export const ALV_KOODIT: readonly { koodi: number; selite: string }[] = [
  { koodi: AlvKoodi.EIALV, selite: 'ei alv:tä (veroton, tai kuitti puuttuu: ei vähennystä)' },
  { koodi: AlvKoodi.OSTOT_NETTO, selite: 'osto Suomesta, alv vähennetään' },
  { koodi: AlvKoodi.MYYNNIT_NETTO, selite: 'myynti Suomessa' },
  { koodi: AlvKoodi.YHTEISOHANKINNAT_TAVARAT, selite: 'tavaraosto muusta EU-maasta (käännetty)' },
  { koodi: AlvKoodi.YHTEISOHANKINNAT_PALVELUT, selite: 'palveluosto muusta EU-maasta (käännetty)' },
  {
    koodi: AlvKoodi.MAAHANTUONTI_PALVELUT,
    selite: 'palveluosto EU:n ulkopuolelta (käännetty)',
  },
  { koodi: AlvKoodi.RAKENNUSPALVELU_OSTO, selite: 'rakentamispalvelun osto (käännetty)' },
  { koodi: AlvKoodi.YHTEISOMYYNTI_TAVARAT, selite: 'tavaramyynti muuhun EU-maahan, 0 %' },
  { koodi: AlvKoodi.YHTEISOMYYNTI_PALVELUT, selite: 'palvelumyynti muuhun EU-maahan, 0 %' },
  { koodi: AlvKoodi.ALV0, selite: 'vienti EU:n ulkopuolelle ja muu 0 %:n myynti' },
];

/** Koodit yhtenä virkkeenä työkalun kuvaukseen. */
export const ALV_KOODIT_TEKSTI = ALV_KOODIT.map((k) => `${k.koodi} ${k.selite}`).join('; ');

/** `rivit`-kentän esimerkki (tiliote): tili ja verokanta riittävät tavalliseen ostoon. */
export const RIVIT_ESIMERKKI =
  '[{"nro":1,"tili":7300,"alvProsentti":25.5},{"nro":2,"tili":7330},{"nro":5,"tili":7200,"alvProsentti":0}]';

/** Vientien alv-sääntö: vero on oma vientinsä. Sama teksti virheessä ja työkalujen kuvauksissa. */
export const VIENTIEN_ALV =
  'Kotimaan ostossa kulu kirjataan verottomana koodilla 21 ja vähennettävä vero omana vientinään ' +
  'koodilla 221; myynnissä koodit ovat 11 ja 111. Molemmissa on sama alvProsentti.';

/** Verokanta suomalaisittain: 25.5 -> "25,5 %". */
export function prosenttina(kanta: number): string {
  return `${String(kanta).replace('.', ',')} %`;
}

export interface AlvValinta {
  alvKoodi: number;
  alvProsentti: number;
}

/**
 * Kutsujan ilmoittama alv riville, jonka summa on `maara` (negatiivinen = osto). Pelkkä verokanta
 * tarkoittaa kotimaan tavallista ostoa tai myyntiä. `undefined` = kutsuja ei ottanut kantaa.
 * Valinta, jota ei voi toteuttaa sellaisenaan, on virhe: sitä ei koskaan pudoteta hiljaa.
 */
export function valinnanAlv(
  { alvKoodi, alvProsentti }: { alvKoodi?: number | undefined; alvProsentti?: number | undefined },
  maara: Cents,
): AlvValinta | undefined {
  if (alvKoodi === undefined && alvProsentti === undefined) return undefined;
  if (alvProsentti !== undefined && !SALLITUT_KANNAT.includes(alvProsentti))
    throw new TyokaluVirhe(
      'SYOTE',
      `Verokantaa ${prosenttina(alvProsentti)} ei ole. Mahdolliset alvProsentti-arvot: ${SALLITUT_KANNAT.join(', ')}.`,
    );
  if (alvKoodi === undefined) {
    if (!alvProsentti) return { alvKoodi: AlvKoodi.EIALV, alvProsentti: 0 };
    return {
      alvKoodi: maara < 0 ? AlvKoodi.OSTOT_NETTO : AlvKoodi.MYYNNIT_NETTO,
      alvProsentti,
    };
  }
  const laji = veroTyyppi(alvKoodi);
  if (!laji)
    throw new TyokaluVirhe(
      'SYOTE',
      `Alv-koodia ${alvKoodi} ei voi antaa riville. Koodit: ${ALV_KOODIT_TEKSTI}.`,
    );
  if (laji.nollalaji) {
    if (alvProsentti)
      throw new TyokaluVirhe(
        'SYOTE',
        `Alv-koodi ${alvKoodi} on veroton, mutta alvProsentti on ${prosenttina(alvProsentti)}. Jätä alvKoodi pois, niin kotimaan koodi valitaan verokannasta.`,
      );
    return { alvKoodi, alvProsentti: 0 };
  }
  if (!alvProsentti)
    throw new TyokaluVirhe(
      'SYOTE',
      `Alv-koodi ${alvKoodi} tarvitsee verokannan: anna myös alvProsentti (esim. 25.5). Verottomalle riville anna alvKoodi 0.`,
    );
  return { alvKoodi, alvProsentti };
}

/**
 * Vientien alv-tiedot (tosite_luonnos, luonnos_muokkaus). Viennit tallennetaan sellaisinaan, joten
 * puuttuvaa puolta ei täydennetä vaan luonnos hylätään: pelkkä verokanta tallentuisi verottomalla
 * koodilla 0 ja pelkkä koodi kannalla 0 %.
 */
export function tarkistaVientienAlv(
  viennit: readonly {
    tili: number;
    alvKoodi?: number | undefined;
    alvProsentti?: number | undefined;
  }[],
): void {
  for (const [i, { tili, alvKoodi = 0, alvProsentti }] of viennit.entries()) {
    const kohta = `Vienti ${i + 1} (tili ${tili})`;
    if (alvKoodi === AlvKoodi.EIALV && alvProsentti)
      throw new TyokaluVirhe(
        'SYOTE',
        `${kohta}: alvProsentti on ${prosenttina(alvProsentti)}, mutta alvKoodi puuttuu tai on 0. ${VIENTIEN_ALV}`,
      );
    // Tilitys (901) ja muut koodit 500:sta ylöspäin eivät ole verokannan mukaisia.
    if (
      alvKoodi > 0 &&
      alvKoodi < 500 &&
      alvProsentti === undefined &&
      !veroTyyppi(alvKoodi)?.nollalaji
    )
      throw new TyokaluVirhe(
        'SYOTE',
        `${kohta}: alvKoodi ${alvKoodi} tarvitsee myös verokannan (alvProsentti, esim. 25.5).`,
      );
  }
}

/** Käänteisen veron ja kotimaan myynnin suoritettava vero, oston vähennys: puuttuva verovienti. */
export function puuttuvaVerovienti(
  viennit: readonly { alvKoodi: number; alvProsentti: number }[],
): number | undefined {
  const koodit = new Set(viennit.map((v) => v.alvKoodi));
  for (const { alvKoodi, alvProsentti } of viennit) {
    if (alvProsentti === 0) continue;
    const kaanteinen = veroTyyppi(alvKoodi)?.kaanteinen === true;
    const lisa =
      alvKoodi === AlvKoodi.OSTOT_NETTO
        ? AlvKoodi.ALVVAHENNYS
        : alvKoodi === AlvKoodi.MYYNNIT_NETTO || kaanteinen
          ? AlvKoodi.ALVKIRJAUS
          : undefined;
    if (lisa !== undefined && !koodit.has(alvKoodi + lisa)) return alvKoodi + lisa;
  }
  return undefined;
}
