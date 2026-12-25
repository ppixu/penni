import {
  AlvKoodi,
  Luonne,
  type LuonneArvo,
  type Tili,
  TositeTyyppi,
  type TositeVienti,
  onko,
} from '@penni/engine';

/** Tili, jonka nettosumma on tositteen tyyppiin nähden väärällä puolella. */
export interface NurinTili {
  tili: Tili;
  /** Puoli, jolla tili nyt on. */
  puoli: 'debet' | 'kredit';
}

/** Tilit, joiden puoli tiedetään tositetyypistä: +1 = kuuluu debetiin, −1 = kreditiin. */
const SUUNNAT: Record<number, readonly { luonne: LuonneArvo; suunta: 1 | -1 }[]> = {
  [TositeTyyppi.MENO]: [
    { luonne: Luonne.MENO, suunta: 1 },
    { luonne: Luonne.RAHAVARAT, suunta: -1 },
  ],
  [TositeTyyppi.TULO]: [
    { luonne: Luonne.TULO, suunta: -1 },
    { luonne: Luonne.RAHAVARAT, suunta: 1 },
  ],
};

/**
 * Onko tosite todennäköisesti kirjattu nurinpäin: menossa kulutili on kreditissä tai pankki
 * (tai käteinen) debetissä, tulossa päinvastoin. Palauttaa väärällä puolella olevat tilit, tai
 * tyhjän, kun kirjaus näyttää oikealta.
 *
 * Summat lasketaan tileittäin netto, ja väärin päin olevien on oltava euroissa enemmistö:
 * yksittäinen korjausrivi tai siirto kahden kulu- tai pankkitilin välillä ei laukaise, eikä
 * puolten vaihto korjaisikaan niitä. Alv-viennit (koodi ≥ 100) eivät ole mukana.
 */
export function nurinpain(
  viennit: readonly TositeVienti[],
  chart: readonly Tili[],
  tyyppi: number,
): NurinTili[] {
  const suunnat = SUUNNAT[tyyppi];
  if (!suunnat) return [];
  const netot = new Map<number, number>(); // debet − kredit, senttejä
  for (const v of viennit) {
    if (v.alvKoodi >= AlvKoodi.ALVKIRJAUS) continue;
    netot.set(v.tili, (netot.get(v.tili) ?? 0) + v.debet - v.kredit);
  }
  const nurin: NurinTili[] = [];
  let oikeinPain = 0;
  let vaarinPain = 0;
  for (const [numero, netto] of netot) {
    const tili = chart.find((t) => t.numero === numero);
    const suunta = tili && suunnat.find((s) => onko(tili.luonne, s.luonne))?.suunta;
    if (!tili || !suunta || netto === 0) continue;
    if (Math.sign(netto) === suunta) {
      oikeinPain += Math.abs(netto);
    } else {
      vaarinPain += Math.abs(netto);
      nurin.push({ tili, puoli: netto > 0 ? 'debet' : 'kredit' });
    }
  }
  return vaarinPain > oikeinPain ? nurin : [];
}
