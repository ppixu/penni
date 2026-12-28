import { nurinpain } from '@/editori/nurinpain';
import { SYYT, puuttuvaSisalto } from '@/editori/tallennuskelpoisuus';
import { tositteenSumma } from '@/lib/tosite';
import {
  AlvKoodi,
  type ListattuTosite,
  Luonne,
  type Tili,
  TositeTila,
  TositeTyyppi,
  type TositeVienti,
  type ValidationContext,
  laskuSummat,
  odottaaKuittia,
  onko,
  tarkasta,
  nimi as tilinNimi,
} from '@penni/engine';
import { type Cents, Euro } from '@penni/euro';

/**
 * Voiko luonnoksen kirjata suoraan tarkistettavien listalta?
 * - `valmis`: kyllä, ja se on valittu valmiiksi
 * - `katso`: kyllä, mutta jokin kannattaa katsoa ensin, joten käyttäjä valitsee sen itse
 * - `estetty`: ei; syy kerrotaan rivillä. `lasku`: kirjataan laskun omalla sivulla.
 */
export type Arvio =
  | { tila: 'valmis' }
  | { tila: 'katso'; syyt: string[] }
  | { tila: 'estetty'; syy: string; lasku?: true };

export interface ArvioKonteksti {
  ctx: ValidationContext;
  tilit: ReadonlyMap<number, Tili>;
}

/** Tyypit, jotka tositesivun ruudukko kirjaa. Muilla on oma toimintonsa tai ei luonnoksia. */
const KIRJATTAVAT: ReadonlySet<number> = new Set([
  TositeTyyppi.MUU,
  TositeTyyppi.MENO,
  TositeTyyppi.TULO,
  TositeTyyppi.SIIRTO,
  TositeTyyppi.TILIOTE,
  TositeTyyppi.PALKKA,
  TositeTyyppi.MUISTIO,
]);

const isolla = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Este, joka tulee tositteen lajista. Lasku saa numeronsa, viitteensä ja vientinsä vasta omassa
 * kirjauksessaan ja palkka-ajo erän ja ilmoituksen tietonsa palkanmaksussa: pelkkä tilan vaihto
 * jättäisi ne pois.
 */
function lajinEste(t: ListattuTosite): Arvio | null {
  if (t.tyyppi === TositeTyyppi.MYYNTILASKU || t.tyyppi === TositeTyyppi.MAKSUMUISTUTUS)
    return { tila: 'estetty', syy: 'Kirjataan laskun sivulla', lasku: true };
  if (t.tyyppi === TositeTyyppi.HYVITYSLASKU || (t.rivit?.length ?? 0) > 0)
    return { tila: 'estetty', syy: 'Laskua ei voi kirjata tästä' };
  if (t.palkka) return { tila: 'estetty', syy: 'Kirjataan palkanmaksun sivulla' };
  if (!KIRJATTAVAT.has(t.tyyppi))
    return { tila: 'estetty', syy: 'Tätä tositelajia ei voi kirjata tästä' };
  return null;
}

const onAlvVienti = (v: TositeVienti) => v.alvKoodi >= AlvKoodi.ALVKIRJAUS;

function onRahatili(tili: Tili | undefined): boolean {
  return tili !== undefined && onko(tili.luonne, Luonne.RAHAVARAT);
}

/** Viennit, joista näkee mihin raha meni: ei pankkia eikä alv-vientejä. */
function kirjausviennit(t: ListattuTosite, tilit: ArvioKonteksti['tilit']): TositeVienti[] {
  return t.viennit.filter((v) => !onAlvVienti(v) && !onRahatili(tilit.get(v.tili)));
}

const PUUTTEET = {
  vienti: 'Tili ja summa puuttuvat',
  muistio: 'Selite puuttuu',
  tiliote: 'Tiliotteen tiedot puuttuvat',
};

const onSummia = (t: ListattuTosite) => t.viennit.some((v) => v.debet !== 0 || v.kredit !== 0);

/** Puuttuva sisältö, jota moottori ei huomaa (tyhjä tosite täsmää) tai nimeää epäselvästi. */
function sisallonPuute(t: ListattuTosite, k: ArvioKonteksti): string | null {
  // Sama sääntö kuin tositteen Kirjaa-painikkeella.
  const puute = puuttuvaSisalto({
    tyyppi: t.tyyppi,
    onVienteja: onSummia(t),
    otsikko: t.otsikko,
    liitteita: t.liitteita,
    tiliote: t.tiliote,
  });
  if (puute) return PUUTTEET[puute];
  if (t.tyyppi === TositeTyyppi.TILIOTE) return null;
  const tasmaa = t.viennit.reduce((s, v) => s + v.debet - v.kredit, 0) === 0;
  return !tasmaa && kirjausviennit(t, k.tilit).length === 0 ? 'Tili puuttuu' : null;
}

export function arvioiLuonnos(t: ListattuTosite, k: ArvioKonteksti): Arvio {
  const este = lajinEste(t);
  if (este) return este;

  const rikkeet = tarkasta({ ...t, tila: TositeTila.KIRJANPIDOSSA }, k.ctx);
  const estavat = rikkeet.filter((r) => r.severity === 'block').map((r) => r.code);
  // Lukittua kautta ei korjata tiliä valitsemalla: kerrotaan se ensin.
  if (estavat.includes('PVMLUKITTU')) return { tila: 'estetty', syy: isolla(SYYT.PVMLUKITTU) };
  const puute = sisallonPuute(t, k);
  if (puute) return { tila: 'estetty', syy: puute };
  const [estava] = estavat;
  if (estava) return { tila: 'estetty', syy: isolla(SYYT[estava]) };

  const syyt = rikkeet.map((r) => isolla(SYYT[r.code]));
  if (nurinpain(t.viennit, k.ctx.chart, t.tyyppi).length > 0)
    syyt.push('Debet ja kredit näyttävät olevan väärin päin');
  if (t.tyyppi === TositeTyyppi.PALKKA) syyt.push('Palkka: tarkista summat');
  if (t.tyyppi === TositeTyyppi.MUISTIO && !onSummia(t)) syyt.push('Muistio ilman summia');
  if (kuittiPuuttuu(t, k.tilit)) syyt.push('Kuitti puuttuu');
  return syyt.length > 0 ? { tila: 'katso', syyt } : { tila: 'valmis' };
}

/** Ostolta puuttuu kuitti: luonnos tai kirjattu tosite ilman liitettä, vaikka kuitti kuuluisi olla. */
export function kuittiPuuttuu(t: ListattuTosite, tilit: ArvioKonteksti['tilit']): boolean {
  return t.liitteita === 0 && odottaaKuittia(t, tilit);
}

/** Tilit, joille tosite kirjataan ("7800 Toimistotarvikkeet"); pankkitilit vain, jos muita ei ole
 *  eikä tilin valinta ole kesken. */
export function vastatilit(t: ListattuTosite, tilit: ArvioKonteksti['tilit']): string[] {
  const kirjaus = kirjausviennit(t, tilit);
  const nayta = kirjaus.length > 0 ? kirjaus : t.tyyppi === TositeTyyppi.SIIRTO ? t.viennit : [];
  return [...new Set(nayta.map((v) => v.tili))].map((numero) => {
    const tili = tilit.get(numero);
    return tili ? `${numero} ${tilinNimi(tili)}` : String(numero);
  });
}

/** Alv-kannat ("25,5 %" tai "14 %, 25,5 %"); tyhjä, kun kirjaus on veroton. */
export function alvTeksti(t: ListattuTosite): string {
  const kannat = new Set(
    t.viennit.filter((v) => !onAlvVienti(v) && v.alvProsentti > 0).map((v) => v.alvProsentti),
  );
  return [...kannat]
    .sort((a, b) => a - b)
    .map((p) => `${String(p).replace('.', ',')} %`)
    .join(', ');
}

/**
 * Rivin summa. `suunta`: etumerkki kertoo, tuliko raha vai lähti (pankin tai käteisen muutos,
 * ilman niitä tositelaji). Siirrolla ja tiliotteella suuntaa ei ole.
 */
export function rivinSumma(
  t: ListattuTosite,
  tilit: ArvioKonteksti['tilit'],
): { summa: Cents; suunta: boolean } {
  if (t.tyyppi === TositeTyyppi.MYYNTILASKU && t.viennit.length === 0)
    return { summa: laskuSummat(t.rivit ?? []).brutto, suunta: true };
  if (t.tyyppi === TositeTyyppi.MAKSUMUISTUTUS && t.muistutus)
    return { summa: Euro.add(t.muistutus.maksu, t.muistutus.korko), suunta: true };
  const raha = t.viennit
    .filter((v) => onRahatili(tilit.get(v.tili)))
    .reduce((s, v) => Euro.add(s, Euro.sub(v.debet, v.kredit)), Euro.fromCents(0));
  if (raha !== 0 && t.tyyppi !== TositeTyyppi.TILIOTE) return { summa: raha, suunta: true };
  const summa = tositteenSumma(t);
  if (t.tyyppi === TositeTyyppi.MENO) return { summa: Euro.neg(summa), suunta: true };
  return { summa, suunta: t.tyyppi === TositeTyyppi.TULO };
}
