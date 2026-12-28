import type { KpClient } from '@penni/asiakas';
import {
  AlvKoodi,
  type Kuitti,
  TositeTila,
  lataaKartta,
  odottaaKuittia,
  onkoAlvVelvollinen,
  summaTasmaa,
  taydennaKuitinAlv,
} from '@penni/engine';
import { z } from 'zod/v4';
import { prosenttina } from './alvValinta.js';
import { type TyokaluEnv, pvmSchema } from './tyokalu.js';

const sentit = z.number().int();

/** Luettu kuitti (`@penni/luku` pdfTekstiLukija -> engine Kuitti), rahat sentteinä. */
export const kuittiSchema = z.object({
  myyja: z.string().optional(),
  ytunnus: z.string().optional(),
  pvm: pvmSchema.optional(),
  erapvm: pvmSchema.optional(),
  valuutta: z.string(),
  bruttoSumma: sentit.optional(),
  veloitettuEur: sentit.optional(),
  alv: z.array(
    z.object({
      kanta: z.number(),
      netto: sentit.optional(),
      vero: sentit.optional(),
      brutto: sentit.optional(),
    }),
  ),
  kaanteinenAlv: z.boolean().optional(),
  alue: z.enum(['EU', 'MUU']).optional(),
  luottamus: z.number().optional(),
});

/** Mitä jälkikäteen liitetyn kuitin alv:lle tehtiin. */
export interface AlvTaydennys {
  /** Kannat, joiden alv täytettiin luonnokseen; tyhjä = viennit eivät muuttuneet. */
  taytetty: number[];
  /** Tarkistettavaa; ei summia, koska tosite voi olla agentilta piilotettu. */
  huomautus: string | null;
}

/**
 * Täyttää kuitittomana tehdyn luonnoksen alv:n siihen liitetystä kuitista, kuten sovelluksen
 * Kuitti puuttuu -lista. Kirjatun tositteen ja jo alv:llisen luonnoksen viennit eivät muutu.
 */
export async function taydennaLuonnoksenAlv(
  client: KpClient,
  id: number,
  kuitti: Kuitti | undefined,
  env: TyokaluEnv,
): Promise<AlvTaydennys> {
  const ei = (huomautus: string | null = null): AlvTaydennys => ({ taytetty: [], huomautus });
  const tosite = kuitti && (await client.haeTosite(id));
  if (!tosite || env.onPiilotettu?.(tosite)) return ei();
  const init = await client.haeInit();
  const chart = lataaKartta(init.tilit);
  const tilit = new Map(chart.map((t) => [t.numero, t]));
  // Vain ostot: myyntilaskun, siirron tai palkkalaskelman liite ei muuta mitään.
  if (!odottaaKuittia(tosite, tilit)) return ei();
  const menot = tosite.viennit.filter((v) => v.debet > 0);
  const summa = menot.reduce((s, v) => s + v.debet, 0);
  if (kuitti.valuutta === 'EUR' && kuitti.bruttoSumma !== undefined && !summaTasmaa(kuitti, summa))
    return ei('Kuitin summa ei ole sama kuin tositteen: varmista, että kuitti on oikea.');

  // Muun valuutan kuitissa ei ole Suomen alv:tä (`luoTositeMatchista`).
  const erat = kuitti.valuutta === 'EUR' ? kuitti.alv : [];
  const kannat = [...new Set(erat.map((e) => e.kanta))].filter((k) => k > 0);
  if (
    (kannat.length === 0 && !kuitti.kaanteinenAlv) ||
    !onkoAlvVelvollinen(init.asetukset, tosite.pvm) ||
    tosite.viennit.some((v) => v.alvKoodi !== AlvKoodi.EIALV)
  )
    return ei();
  if (menot.length > 0 && menot.every((v) => tilit.get(v.tili)?.tyyppiKoodi === 'DH'))
    return ei('Edustuskulun alv:tä ei vähennetä.');

  const kuitilla = kannat.length > 0 ? ` (${kannat.map(prosenttina).join(', ')})` : '';
  if (tosite.tila !== TositeTila.LUONNOS)
    return ei(
      `Kuitissa on alv${kuitilla}, jota ei ole kirjattu. Kirjattua tositetta ei muutettu: kerro käyttäjälle.`,
    );
  // Kuitti on jo tallessa, joten virhe (lukittu kausi, puuttuva alv-tili) on huomautus: muuten
  // kutsuja yrittäisi uudelleen ja liittäisi saman kuitin toistamiseen.
  try {
    const viennit = tosite.rivit?.length ? null : taydennaKuitinAlv(tosite.viennit, kuitti, chart);
    if (!viennit)
      return ei(
        `Kuitissa on alv${kuitilla}, mutta sitä ei voitu täyttää. Korjaa luonnoksen viennit.`,
      );
    const { id: _id, tunniste: _tunniste, ...syote } = tosite;
    await client.paivitaTosite(id, { ...syote, viennit });
  } catch (virhe) {
    const syy = virhe instanceof Error ? virhe.message : String(virhe);
    return ei(`Kuitti on liitetty, mutta alv:tä ei voitu täyttää: ${syy}`);
  }
  return { taytetty: kannat, huomautus: null };
}
