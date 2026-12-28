import type { KpClient } from '@penni/asiakas';
import { type StoredTosite, TositeTila, type TositeVienti } from '@penni/engine';
import { z } from 'zod/v4';
import { VIENTIEN_ALV } from '../alvValinta.js';
import { TyokaluVirhe, maaritaTyokalu, pvmSchema } from '../tyokalu.js';
import { tarkastaLuonnos, vienneiksi, vientiSchema } from './tositeLuonnos.js';

/**
 * Hakee luonnoksen agentin muutettavaksi. Vain tila 50 kelpaa: kirjattua tositetta, mallipohjaa
 * tai valmista laskua agentti ei muuta. Laskut, palkka-ajot ja maksumuistutukset rakentuvat
 * omista riveistään, joista viennit johdetaan — niitä muutetaan vain sovelluksessa.
 */
async function haeLuonnos(client: KpClient, id: number): Promise<StoredTosite> {
  const t = await client.haeTosite(id);
  if (t === null) throw new TyokaluVirhe('EITOSITETTA', `Tositetta ${id} ei ole.`);
  if (t.tila !== TositeTila.LUONNOS)
    throw new TyokaluVirhe(
      'LUONNOSVAIN',
      `Tosite ${id} ei ole luonnos (tila ${t.tila}); agentti muuttaa vain luonnoksia.`,
    );
  if (t.rivit !== undefined || t.palkka !== undefined || t.muistutus !== undefined)
    throw new TyokaluVirhe(
      'LUONNOS_EI_SALLITTU',
      `Tosite ${id} on lasku-, palkka- tai muistutusluonnos; muuta sitä Pennissä.`,
    );
  return t;
}

/**
 * Muuttumattoman viennin (sama tili ja määrä) muut tiedot säilyvät: pankkiviennin selitteestä
 * kirjaushistoria oppii vastapuolen, ja arkistotunnus yksilöi pankkitapahtuman.
 */
function sailytaPankkitiedot(
  uudet: readonly TositeVienti[],
  vanhat: readonly TositeVienti[],
): TositeVienti[] {
  const jaljella = [...vanhat];
  return uudet.map((v) => {
    const i = jaljella.findIndex(
      (o) => o.tili === v.tili && o.debet === v.debet && o.kredit === v.kredit,
    );
    const [vanha] = i >= 0 ? jaljella.splice(i, 1) : [];
    return vanha ? { ...vanha, ...v } : v;
  });
}

export const luonnosMuokkaus = maaritaTyokalu({
  nimi: 'luonnos_muokkaus',
  kuvaus: `Korjaa olemassa olevaa LUONNOSTA (tila 50). Syötteet: id ja muutettavat kentät pvm, otsikko, tyyppi tai viennit; muut kentät ja liitteet säilyvät. Annettu viennit-lista korvaa kaikki viennit (rahamäärät kokonaislukusentteinä), joten hae ensin nykyiset viennit tosite-työkalulla. ALV: anna viennille sekä alvKoodi että alvProsentti. ${VIENTIEN_ALV} Pelkkä toinen hylätään. Kirjattua tositetta ei voi muuttaa (LUONNOSVAIN). Palauttaa samat varoitukset kuin tosite_luonnos.`,
  kirjoittava: true,
  syote: z.object({
    id: z.number().int(),
    pvm: pvmSchema.optional(),
    tyyppi: z.number().int().optional(),
    otsikko: z.string().optional(),
    viennit: z.array(vientiSchema).min(2).optional(),
  }),
  async suorita(client, syote) {
    const vanha = await haeLuonnos(client, syote.id);
    const pvm = syote.pvm ?? vanha.pvm;
    const uusi: StoredTosite = {
      ...vanha,
      pvm,
      ...(syote.tyyppi !== undefined ? { tyyppi: syote.tyyppi } : {}),
      ...(syote.otsikko !== undefined ? { otsikko: syote.otsikko } : {}),
      viennit:
        syote.viennit !== undefined
          ? sailytaPankkitiedot(vienneiksi(syote.viennit, pvm), vanha.viennit)
          : // Päivän siirto siirtää myös viennit, jotka olivat tositteen vanhalla päivällä.
            vanha.viennit.map((v) => (v.pvm === vanha.pvm ? { ...v, pvm } : v)),
    };
    const varoitukset = await tarkastaLuonnos(client, uusi);
    const tosite = await client.paivitaTosite(syote.id, { ...uusi, tila: TositeTila.LUONNOS });
    return {
      id: tosite.id,
      tila: tosite.tila,
      pvm: tosite.pvm,
      otsikko: tosite.otsikko ?? null,
      varoitukset,
    };
  },
});

export const luonnosPoisto = maaritaTyokalu({
  nimi: 'luonnos_poisto',
  kuvaus:
    'Poistaa LUONNOKSEN (tila 50), esimerkiksi väärin luodun tai kaksinkertaisen. Syöte: id. ' +
    'Tosite siirtyy poistettuihin ja poisto jää lokiin; numerointiin ei synny aukkoa, koska ' +
    'luonnoksella ei ole numeroa. Kirjattua tositetta ei voi poistaa (LUONNOSVAIN). Poista ' +
    'ihmisen tekemä luonnos vain, kun käyttäjä pyytää sitä.',
  kirjoittava: true,
  syote: z.object({ id: z.number().int() }),
  async suorita(client, syote) {
    const vanha = await haeLuonnos(client, syote.id);
    await client.poistaTosite(syote.id);
    return { id: syote.id, poistettu: true, otsikko: vanha.otsikko ?? null };
  },
});
