import { readFile, stat } from 'node:fs/promises';
import { VIESTI_MAX_TAVUT, type Viesti, puraViesti } from '@penni/sahkoposti';

/**
 * Viestin liitteen osoite on muotoa `/kuitit/viesti.eml/kuitti.pdf`: viesti on kuin kansio, jonka
 * tiedosto liite on. Tavallinen tiedosto ei voi olla toisen tiedoston alla, joten osoite ei osu
 * oikeaan tiedostoon, ja sen viimeinen osa on liitteen nimi kuten muillakin kuiteilla.
 */
export function viestiliitteenPolku(viesti: string, nimi: string): string {
  return `${viesti}/${nimi}`;
}

/** Viesti ja liitteen nimi osoitteesta; null, jos polku ei ole viestin liite. */
export function jaaViestiliite(polku: string): { viesti: string; nimi: string } | null {
  const osat = /^(.*[^/\\]\.eml)\/([^/\\]+)$/is.exec(polku);
  return osat ? { viesti: osat[1] as string, nimi: osat[2] as string } : null;
}

/** Lukee levyltä .eml-viestin ja purkaa sen liitteet. */
export async function lueViesti(polku: string): Promise<Viesti> {
  if ((await stat(polku)).size > VIESTI_MAX_TAVUT)
    throw new Error('Viesti on liian suuri (yli 40 Mt).');
  return puraViesti(new Uint8Array(await readFile(polku)));
}

/** Viestin yhden liitteen sisältö; nimi on se, jonka `lueAineisto` antoi osoitteessa. */
export async function lueViestiliite(viesti: string, nimi: string): Promise<Uint8Array> {
  const liite = (await lueViesti(viesti)).liitteet.find((l) => l.nimi === nimi);
  if (!liite) throw new Error(`Viestissä ei ole enää liitettä ${nimi}.`);
  return liite.data;
}
