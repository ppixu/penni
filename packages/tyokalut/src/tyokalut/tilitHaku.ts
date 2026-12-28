import { Luonne, onko, tyyppiKoodilla } from '@penni/engine';
import { z } from 'zod/v4';
import { hakuMuoto, maaritaTyokalu, nimiTekstina } from '../tyokalu.js';

const RAJA = 50;

/** Tilityypit hakuun. `tyyppi` rajaa tarkoituksella, joten sen lista annetaan kokonaan. */
const TYYPIT = {
  meno: Luonne.MENO,
  tulo: Luonne.TULO,
  varat: Luonne.VASTAAVAA,
  velat: Luonne.VASTATTAVAA,
} as const;

export const tilitHaku = maaritaTyokalu({
  nimi: 'tilit_haku',
  kuvaus:
    'Hae tilikartasta tilejä nimellä (osuma nimen osaan) tai tilinumeron alulla. Käytä kun ' +
    'etsitään tiliä tai kysytään kuinka monta tiliä hakuun osuu — lukumaara-kenttä kertoo ' +
    'osumien kokonaismäärän. tyyppi (meno, tulo, varat tai velat) listaa kaikki sen tyypin ' +
    'tilit, esim. meno = kaikki kulutilit. Ilman hakua palauttaa alun tilikartasta; piilossa ' +
    'kertoo, montako tiliä jäi pois. Tilien rahamäärät haetaan saldot-työkalulla.',
  kirjoittava: false,
  syote: z.object({
    haku: z.string().optional(),
    tyyppi: z.enum(['meno', 'tulo', 'varat', 'velat']).optional(),
  }),
  async suorita(client, syote) {
    const init = await client.haeInit();
    const haku = hakuMuoto(syote.haku ?? '');
    const luonne = syote.tyyppi && TYYPIT[syote.tyyppi];
    const rivit = init.tilit
      .map((t) => ({
        numero: Number((t as Record<string, unknown>).numero),
        nimi: nimiTekstina((t as Record<string, unknown>).nimi),
        tyyppi: String((t as Record<string, unknown>).tyyppi ?? ''),
      }))
      .filter((t) => Number.isFinite(t.numero) && !String(t.tyyppi).startsWith('H'))
      .filter((t) => luonne === undefined || onko(tyyppiKoodilla(t.tyyppi).luonne, luonne))
      .filter(
        (t) => haku === '' || hakuMuoto(t.nimi).includes(haku) || String(t.numero).startsWith(haku),
      );
    const tilit = luonne === undefined ? rivit.slice(0, RAJA) : rivit;
    const piilossa = rivit.length - tilit.length;
    return {
      lukumaara: rivit.length,
      tilit,
      rajattu: piilossa > 0,
      piilossa,
      ...(piilossa > 0
        ? {
            vihje: `Näytetään ${tilit.length} tiliä, ${piilossa} jäi pois. Rajaa: haku 7 = tilit, joiden numero alkaa 7:llä; tyyppi meno = kaikki kulutilit (myös tulo, varat, velat).`,
          }
        : {}),
    };
  },
});
