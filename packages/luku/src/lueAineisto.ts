import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Kuittilahde, TiliotetiedostonValinnat } from '@penni/engine';
import { onkoViesti, viestinOngelma } from '@penni/sahkoposti';
import { lueTiliotetiedosto } from './lueTiliote.js';
import {
  type KuittiLukija,
  type LukemattaJaanyt,
  type LukuEdistyminen,
  LukuVirhe,
  type TasmaysAineisto,
} from './tyypit.js';
import { lueViesti, viestiliitteenPolku } from './viesti.js';

/** Piilotiedostot ja macOS:n roskat eivät ole kuitteja. */
function onkoKuittitiedosto(nimi: string): boolean {
  return !nimi.startsWith('.');
}

/**
 * Lukee tiliotteen (PDF tai rakenteinen tiedosto; `valinnat` on CSV:n sarakejako) ja kuittikansion yhdeksi täsmäytysaineistoksi. Yksittäisen kuitin
 * epäonnistuminen ei kaada ajoa: se kirjautuu `lukematta`-listaan ja sen pankkirivi
 * käsitellään kuittina joka puuttuu. Sähköpostiviestin (.eml) jokainen liite on oma kuittinsa,
 * jonka `tiedosto` on `viestiliitteenPolku`. Ilman kansiota (`null`) luetaan pelkkä tiliote; valittu
 * mutta tyhjä kansio on sen sijaan virhe, koska se on lähes aina väärä valinta.
 */
export async function lueAineisto(
  tiliote: string,
  kansio: string | null,
  lukija: KuittiLukija,
  edistyminen?: (e: LukuEdistyminen) => void,
  valinnat?: TiliotetiedostonValinnat,
): Promise<TasmaysAineisto> {
  edistyminen?.({ vaihe: 'tiliote', valmiina: 0, yhteensa: 1, tiedosto: tiliote });
  const luettu = await lueTiliotetiedosto(new Uint8Array(await readFile(tiliote)), valinnat);
  edistyminen?.({ vaihe: 'tiliote', valmiina: 1, yhteensa: 1, tiedosto: tiliote });
  if (kansio === null)
    return { tiliote: { ...luettu, tiedosto: tiliote }, kuitit: [], lukematta: [] };

  const nimet = (await readdir(kansio)).filter(onkoKuittitiedosto).sort();
  if (nimet.length === 0)
    throw new LukuVirhe('EI_TIEDOSTOJA', `Kansiossa ei ole kuitteja: ${kansio}`);

  const kuitit: Kuittilahde[] = [];
  const lukematta: LukemattaJaanyt[] = [];
  /** Ajaa luvun; heitetty virhe on tiedoston syy jäädä lukematta. */
  const kirjaaVirhe = async (tiedosto: string, lue: () => Promise<void>) => {
    try {
      await lue();
    } catch (virhe) {
      lukematta.push({ tiedosto, syy: virhe instanceof Error ? virhe.message : String(virhe) });
    }
  };
  const lueKuitti = (tiedosto: string, sisalto?: Uint8Array) =>
    kirjaaVirhe(tiedosto, async () => {
      const tulos = await lukija.lue(tiedosto, sisalto);
      if (tulos.ok) kuitit.push({ tiedosto, kuitti: tulos.kuitti });
      else lukematta.push({ tiedosto, syy: tulos.virhe, ...(tulos.kuva ? { kuva: true } : {}) });
    });
  const lueViestinKuitit = (tiedosto: string) =>
    kirjaaVirhe(tiedosto, async () => {
      const viesti = await lueViesti(tiedosto);
      for (const l of viesti.liitteet)
        await lueKuitti(viestiliitteenPolku(tiedosto, l.nimi), l.data);
      const ongelma = viestinOngelma(viesti);
      if (ongelma !== null) lukematta.push({ tiedosto, syy: ongelma });
    });

  for (const [i, nimi] of nimet.entries()) {
    const polku = join(kansio, nimi);
    await (onkoViesti(nimi) ? lueViestinKuitit(polku) : lueKuitti(polku));
    edistyminen?.({ vaihe: 'kuitit', valmiina: i + 1, yhteensa: nimet.length, tiedosto: polku });
  }

  return { tiliote: { ...luettu, tiedosto: tiliote }, kuitit, lukematta };
}
