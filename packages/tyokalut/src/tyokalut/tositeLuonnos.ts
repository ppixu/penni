import type { KpClient } from '@penni/asiakas';
import {
  type Tosite,
  TositeTila,
  type TositeVienti,
  type ValidationContext,
  type Violation,
  type VirheKoodi,
  lataaKartta,
  muodostaValidointiKonteksti,
  tarkasta,
} from '@penni/engine';
import { type Cents, muotoileEuro } from '@penni/euro';
import { z } from 'zod/v4';
import {
  ALV_KOODIT_TEKSTI,
  VIENTIEN_ALV,
  puuttuvaVerovienti,
  tarkistaVientienAlv,
} from '../alvValinta.js';
import { TyokaluVirhe, maaritaTyokalu, pvmSchema } from '../tyokalu.js';

/** Tuntematon kenttä (esim. `alv`) hylätään, jottei ilmoitettu alv katoa hiljaa. */
export const vientiSchema = z.strictObject({
  tili: z.number().int(),
  debet: z.number().int().nonnegative(), // sentteinä
  kredit: z.number().int().nonnegative(), // sentteinä
  pvm: pvmSchema.optional(),
  selite: z.string().optional(),
  alvKoodi: z.number().int().optional(),
  alvProsentti: z.number().optional(),
});

/**
 * Tarkastuskoodit, joilla luonnostakaan ei tallenneta. Tilikarttaan kuulumaton tili ja
 * kalenterissa olematon päivä ovat aina kirjoitusvirheitä, eikä ihminen voi viimeistellä
 * tällaista luonnosta muuttamatta sitä — siksi agentti saa ne heti virheenä. (PVMLUKITTU
 * hylätään jo moottorissa kaikilla tiloilla.) Muut havainnot, esim. täsmäämätön debet/kredit,
 * ovat sallittuja keskeneräisessä luonnoksessa ja palautetaan varoituksina.
 */
const LUONNOKSEN_ESTAVAT: ReadonlySet<VirheKoodi> = new Set(['TILIPUUTTUU', 'PVMPUUTTUU']);

export interface LuonnosVaroitus {
  /** Moottorin tarkastuskoodi, tai VEROVIENTIPUUTTUU: verollisella viennillä ei ole verovientiä. */
  koodi: VirheKoodi | 'VEROVIENTIPUUTTUU';
  viesti: string;
  /** Tosi, kun havainto estää luonnoksen kirjaamisen (tila >= 100) sellaisenaan. */
  estaaKirjauksen: boolean;
}

function puuttuvatTilit(t: Tosite, ctx: ValidationContext): number[] {
  const tilit = t.viennit
    .filter((v) => (v.debet !== 0 || v.kredit !== 0) && !ctx.chart.some((a) => a.numero === v.tili))
    .map((v) => v.tili);
  return [...new Set(tilit)];
}

/** Ihmis- ja agenttiluettava selitys yhdelle tarkasta-havainnolle. */
function viesti(koodi: VirheKoodi, t: Tosite, ctx: ValidationContext): string {
  switch (koodi) {
    case 'EITASMAA': {
      const debet = t.viennit.reduce((s, v) => s + v.debet, 0) as Cents;
      const kredit = t.viennit.reduce((s, v) => s + v.kredit, 0) as Cents;
      return (
        `Debet ${muotoileEuro(debet)} ja kredit ${muotoileEuro(kredit)} eivät täsmää ` +
        `(erotus ${muotoileEuro((debet - kredit) as Cents)}).`
      );
    }
    case 'SUMMAVIRHE':
      return 'Viennin summa ei ole kelvollinen: summat ovat kokonaisia senttejä, eikä summa saa olla liian suuri.';
    case 'TILIPUUTTUU':
      return `Tiliä ${puuttuvatTilit(t, ctx).join(', ')} ei ole tilikartassa — tarkista tilinumero tilikartasta.`;
    case 'PVMPUUTTUU':
      return 'Tositteen tai viennin päivämäärä ei ole kelvollinen kalenteripäivä.';
    case 'EIAVOINTAKUTTA':
      return `Päivä ei osu millekään kirjanpidon tilikaudelle (${ctx.kausiAlkaa}–${ctx.kausiLoppuu}); luonnosta ei voi kirjata ennen kuin tilikausi on olemassa.`;
    case 'PVMLUKITTU':
      return 'Päivä osuu lukittuun tilikauteen.';
    case 'PVMALV':
      return 'Alv-koodillinen vienti osuu jo ilmoitetulle alv-kaudelle.';
    case 'EITASMAAPVM':
      return 'Debet ja kredit eivät täsmää kaikilla vientipäivillä erikseen.';
    case 'ALVITON_ALVKIRJAUS':
      return 'Vientiin on merkitty alv, vaikka kirjanpito ei ole alv-velvollinen viennin päivänä.';
    case 'ERA_ILMAN_ERITTELYA':
      return 'Viennillä on tase-erä tilillä, jonka eriä ei eritellä.';
  }
}

function varoitukset(
  rikkeet: readonly Violation[],
  t: Tosite,
  ctx: ValidationContext,
): LuonnosVaroitus[] {
  return rikkeet.map((r) => ({
    koodi: r.code,
    viesti: viesti(r.code, t, ctx),
    estaaKirjauksen: r.severity === 'block',
  }));
}

/**
 * Työkalun vientisyöte moottorin vienneiksi; päivä oletuksena tositteen päivä, alv koodi 0.
 * Puolikas alv-tieto (vain kanta tai vain koodi) hylätään.
 */
export function vienneiksi(
  viennit: readonly z.output<typeof vientiSchema>[],
  pvm: string,
): TositeVienti[] {
  tarkistaVientienAlv(viennit);
  return viennit.map((v) => ({
    tili: v.tili,
    debet: v.debet as Cents,
    kredit: v.kredit as Cents,
    pvm: v.pvm ?? pvm,
    alvKoodi: v.alvKoodi ?? 0,
    alvProsentti: v.alvProsentti ?? 0,
    ...(v.selite !== undefined ? { selite: v.selite } : {}),
  }));
}

/**
 * Tarkastaa luonnoksen samalla säännöstöllä ja kontekstilla kuin kirjattaessa
 * (muutaTositteenTila -> tarkasta). Aina virheelliset luonnokset (LUONNOKSEN_ESTAVAT) hylätään,
 * muut havainnot palautetaan varoituksina.
 */
export async function tarkastaLuonnos(
  client: KpClient,
  luonnos: Tosite,
): Promise<LuonnosVaroitus[]> {
  const init = await client.haeInit();
  const ctx = muodostaValidointiKonteksti(lataaKartta(init.tilit), init.tilikaudet, init.asetukset);
  const rikkeet = tarkasta(luonnos, ctx);
  const estava = rikkeet.find((r) => LUONNOKSEN_ESTAVAT.has(r.code));
  if (estava) throw new TyokaluVirhe(estava.code, viesti(estava.code, luonnos, ctx));
  const havainnot = varoitukset(rikkeet, luonnos, ctx);
  const puuttuva = puuttuvaVerovienti(luonnos.viennit);
  if (puuttuva !== undefined)
    havainnot.push({
      koodi: 'VEROVIENTIPUUTTUU',
      viesti: `Vero puuttuu: verollisen viennin rinnalle tarvitaan vienti alv-koodilla ${puuttuva}. ${VIENTIEN_ALV}`,
      estaaKirjauksen: false,
    });
  return havainnot;
}

export const tositeLuonnos = maaritaTyokalu({
  nimi: 'tosite_luonnos',
  kuvaus: `Luo LUONNOS-tilainen tosite (tila 50). Rahamäärät ovat kokonaislukusenttejä. Ei koskaan kirjaa kirjanpitoon asti — ihminen viimeistelee luonnoksen sovelluksessa. Luonnos tarkastetaan samoin kuin kirjattaessa: havainnot palautetaan varoitukset-listassa ({koodi, viesti, estaaKirjauksen}), esim. EITASMAA kun debet ja kredit eivät täsmää — korjaa ne heti. Tilikarttaan kuulumaton tili (TILIPUUTTUU) tai kelvoton päivä (PVMPUUTTUU) hylkää luonnoksen kokonaan. tyyppi: 100 meno, 200 tulo, 300 siirto, 700 muistio. ALV: viennit tallennetaan sellaisinaan, eikä veroa lasketa puolestasi. ${VIENTIEN_ALV} Esim. 63,20 € sis. alv 25,5 %: {"tili":7300,"debet":5036,"kredit":0,"alvKoodi":21,"alvProsentti":25.5}, {"tili":<alv-saamistili>,"debet":1284,"kredit":0,"alvKoodi":221,"alvProsentti":25.5}, {"tili":<pankkitili>,"debet":0,"kredit":6320}. alvProsentti ilman alvKoodia (tai verollinen alvKoodi ilman alvProsenttia) hylätään. Koodit: ${ALV_KOODIT_TEKSTI}. Tiliotteen rivistä luonnos syntyy helpommin tiliote-työkalulla, joka laskee veron.`,
  kirjoittava: true,
  syote: z.object({
    pvm: pvmSchema,
    tyyppi: z.number().int(),
    sarja: z.string().optional(),
    otsikko: z.string().optional(),
    tila: z.number().int().optional(),
    viennit: z.array(vientiSchema).min(2),
  }),
  async suorita(client, syote) {
    if (syote.tila !== undefined && syote.tila !== TositeTila.LUONNOS) {
      throw new TyokaluVirhe(
        'LUONNOSVAIN',
        `Agentti saa luoda vain LUONNOS-tilaisia (${TositeTila.LUONNOS}) tositteita.`,
      );
    }
    const luonnos: Tosite = {
      pvm: syote.pvm,
      tyyppi: syote.tyyppi,
      tila: TositeTila.LUONNOS,
      tunniste: 0,
      sarja: syote.sarja ?? '',
      ...(syote.otsikko !== undefined ? { otsikko: syote.otsikko } : {}),
      viennit: vienneiksi(syote.viennit, syote.pvm),
    };
    const havainnot = await tarkastaLuonnos(client, luonnos);

    const { tila: _tila, tunniste: _tunniste, ...syoteMoottorille } = luonnos;
    const tosite = await client.luoTosite({ ...syoteMoottorille, tila: TositeTila.LUONNOS });
    return {
      id: tosite.id,
      tila: tosite.tila,
      tunniste: tosite.tunniste,
      pvm: tosite.pvm,
      varoitukset: havainnot,
    };
  },
});
