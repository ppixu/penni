import type { KpClient } from '@penni/asiakas';
import { base64ToBytes } from '@penni/contract';
import type { Kuitti, LiiteMeta } from '@penni/engine';
import { z } from 'zod/v4';
import { kuittiSchema, taydennaLuonnoksenAlv } from '../kuitinAlv.js';
import { type TyokaluEnv, TyokaluVirhe, maaritaTyokalu } from '../tyokalu.js';

/** Sama yläraja kuin sovelluksen liitelatauksessa (LiitteidenLataus: 10 Mt). */
export const LIITE_MAX_TAVUT = 10 * 1024 * 1024;

/** Sallitut liitetyypit ja niiden tiedostojen alkutavut (tyyppi tarkistetaan sisällöstä). */
const TUNNISTEET: Record<string, readonly number[]> = {
  'application/pdf': [0x25, 0x50, 0x44, 0x46, 0x2d], // %PDF-
  'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  'image/jpeg': [0xff, 0xd8, 0xff],
};

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

function alkaa(tavut: Uint8Array, alku: readonly number[]): boolean {
  return alku.every((b, i) => tavut[i] === b);
}

async function sha256(tavut: Uint8Array): Promise<string> {
  const tiiviste = await crypto.subtle.digest('SHA-256', new Uint8Array(tavut));
  return [...new Uint8Array(tiiviste)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Tiedostonimi ilman hakemistopolkua (työkalut eivät koskaan ota polkua). */
export const tiedostonimiSchema = z
  .string()
  .min(1)
  .max(255)
  .refine((n) => !/[/\\\0]/.test(n), 'nimi on tiedostonimi ilman hakemistopolkua');

/** Tiedosto työkalun syötteessä: nimi, MIME-tyyppi ja sisältö base64-merkkijonona. */
export interface TiedostoSyote {
  nimi: string;
  tyyppi: string;
  data: string;
}

/**
 * Purkaa ja tarkistaa tiedoston sisällön: base64, koko ja alkutavut. `muutTyypit` ovat tyypit,
 * jotka kelpaavat ilman alkutavujen tarkistusta (tekstimuotoiset tiliotteet).
 */
export function puraTiedosto(
  tiedosto: TiedostoSyote,
  muutTyypit: readonly string[] = [],
): Uint8Array {
  const raaka = tiedosto.data.replace(/\s+/g, '');
  if (raaka.length % 4 !== 0 || !BASE64.test(raaka))
    throw new TyokaluVirhe('SYOTE', 'data ei ole kelvollista base64-koodia.');
  const tavut = base64ToBytes(raaka);
  if (tavut.length === 0) throw new TyokaluVirhe('SYOTE', 'Tiedosto on tyhjä.');
  if (tavut.length > LIITE_MAX_TAVUT)
    throw new TyokaluVirhe('LIITE_LIIAN_SUURI', 'Liite on liian suuri (yli 10 Mt).');
  const tunniste = TUNNISTEET[tiedosto.tyyppi];
  if (tunniste ? !alkaa(tavut, tunniste) : !muutTyypit.includes(tiedosto.tyyppi))
    throw new TyokaluVirhe(
      'TIEDOSTOTYYPPI',
      `Tiedoston sisältö ei ole ${tiedosto.tyyppi}. Sallitut: PDF, JPEG ja PNG.`,
    );
  return tavut;
}

/** Liittää puretun tiedoston tositteelle moottorin lokittavaa lisaaLiite-polkua pitkin. */
export async function liitaTavut(
  client: KpClient,
  tosite: number,
  tiedosto: Pick<TiedostoSyote, 'nimi' | 'tyyppi'>,
  tavut: Uint8Array,
  env: TyokaluEnv,
): Promise<{ meta: LiiteMeta; sha: string }> {
  const sha = await sha256(tavut);
  const meta = await client.lisaaLiite({
    tosite,
    nimi: tiedosto.nimi,
    tyyppi: tiedosto.tyyppi,
    sha,
    luotu: env.aika,
    data: tavut,
  });
  return { meta, sha };
}

/**
 * Liitteen lisäys tositteelle. Työkalu ottaa tiedoston SISÄLLÖN (base64), nimen ja MIME-tyypin
 * — ei koskaan tiedostopolkua: rekisterin työkaluja voi kutsua myös sovelluksen kielimalli, eikä
 * mallin syötteen saa antaa lukea levyltä mitä tahansa. Levyltä lukee vain kutsuja (CLI).
 */
export const liiteLisays = maaritaTyokalu({
  nimi: 'liite_lisays',
  kuvaus:
    'Liittää tiedoston (kuitti, lasku: PDF, JPEG tai PNG, enintään 10 Mt) tositteelle. ' +
    'Syötteet: tosite (tositteen id), nimi (tiedostonimi), tyyppi (application/pdf, ' +
    'image/jpeg tai image/png; tarkistetaan tiedoston sisällöstä) ja data (tiedoston sisältö ' +
    'base64-merkkijonona). Sallittu luonnokselle ja kirjatulle tositteelle, jonka päivä ei ole ' +
    'lukitulla kaudella (lukittu kausi: PVMLUKITTU). Lisäys kirjataan tositteen lokiin. ' +
    'Kun kuitin tiedot on luettu (kuitti) ja luonnoksella ei ole alv:tä, alv täytetään kuitista: ' +
    'alvTaytetty kertoo verokannat. Kirjatun tositteen viennit eivät muutu. huomautus kertoo ' +
    'tarkistettavasta, esim. jos kuitin summa ei ole sama kuin tositteen: kerro se käyttäjälle. ' +
    'Palauttaa myös liitteen id:n, nimen, tyypin, koon ja sha256-tarkisteen.',
  kirjoittava: true,
  syote: z.object({
    tosite: z.number().int(),
    nimi: tiedostonimiSchema,
    tyyppi: z.enum(['application/pdf', 'image/jpeg', 'image/png']),
    data: z.string().min(1),
    kuitti: kuittiSchema.optional().describe('Tiedostosta luetut tiedot, rahat sentteinä'),
  }),
  async suorita(client, syote, env) {
    const tavut = puraTiedosto(syote);
    const { meta, sha } = await liitaTavut(client, syote.tosite, syote, tavut, env);
    const alv = await taydennaLuonnoksenAlv(
      client,
      syote.tosite,
      syote.kuitti as Kuitti | undefined,
      env,
    );
    return {
      id: meta.id,
      tosite: meta.tosite,
      nimi: meta.nimi,
      tyyppi: meta.tyyppi,
      koko: tavut.length,
      sha,
      alvTaytetty: alv.taytetty,
      huomautus: alv.huomautus,
    };
  },
});
