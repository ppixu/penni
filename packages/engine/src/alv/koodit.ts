/** In-scope VAT codes (verbatim from kitsas.h namespace AlvKoodi) + the offset constants. */
export const AlvKoodi = {
  EIALV: 0,
  ALV0: 19,
  MYYNNIT_NETTO: 11,
  OSTOT_NETTO: 21,
  MYYNNIT_BRUTTO: 12,
  OSTOT_BRUTTO: 22,
  MYYNNIT_MARGINAALI: 13,
  OSTOT_MARGINAALI: 23,
  YHTEISOMYYNTI_TAVARAT: 14,
  YHTEISOHANKINNAT_TAVARAT: 24,
  YHTEISOMYYNTI_PALVELUT: 15,
  YHTEISOHANKINNAT_PALVELUT: 25,
  RAKENNUSPALVELU_MYYNTI: 16,
  RAKENNUSPALVELU_OSTO: 26,
  MAAHANTUONTI_PALVELUT: 29,
  MAKSUPERUSTEINEN_MYYNTI: 18,
  MAKSUPERUSTEINEN_OSTO: 28,
  ENNAKKOLASKU_MYYNTI: 51,
  ALVKIRJAUS: 100,
  ALVVAHENNYS: 200,
  MAKSUPERUSTEINEN_KOHDENTAMATON: 400,
  VAHENNYSKELVOTON: 932,
} as const;

/** base code + offset (e.g. MYYNNIT_NETTO + ALVKIRJAUS = 111). */
export function alvKoodilla(kanta: number, offset: number): number {
  return kanta + offset;
}

/** Kymmenluku parillinen (0–9, 20–29, 40–49, …): ostot ja veroton kirjautuvat debetiin. */
function kymmenluvustaDebet(perus: number): boolean {
  return Math.floor(perus / 10) % 2 === 0;
}

/**
 * Luetaanko alv-koodin kauden summa debet-puolelta (true) vai kredit-puolelta (false).
 * - perus 0–99: kymmenluvun mukaan (ostot ja veroton debet, myynnit kredit);
 * - 400–499 (maksuperusteinen, kohdentamaton): sama sääntö perusosalle (koodi − 400);
 * - 200–299 (vähennettävä vero) ja 932 (vähennyskelvoton vero): aina debet;
 * - kaikki muut (mm. 100–199 suoritettava vero): kredit.
 */
export function debetistaKoodilla(koodi: number): boolean {
  if (koodi === AlvKoodi.VAHENNYSKELVOTON) return true;
  if (koodi >= 0 && koodi < 100) return kymmenluvustaDebet(koodi);
  const kohdentamaton = AlvKoodi.MAKSUPERUSTEINEN_KOHDENTAMATON;
  if (koodi >= kohdentamaton && koodi < kohdentamaton + 100) {
    return kymmenluvustaDebet(koodi - kohdentamaton);
  }
  const vahennys = AlvKoodi.ALVVAHENNYS;
  if (koodi >= vahennys && koodi < vahennys + 100) return true;
  return false;
}

export interface VeroTyyppi {
  koodi: number;
  selite: string;
  puoli: 'myynti' | 'osto';
  /** reverse-charge: buyer self-assesses (output + deductible legs). */
  kaanteinen: boolean;
  /** zero-rated: no separate VAT leg generated. */
  nollalaji: boolean;
  /** margin scheme: booked at full amount, VAT computed at period-end. */
  marginaali?: boolean;
}

/** Valittavat verolajit. `selite` on käyttäjälle näkyvä nimi (Pennin oma sanamuoto). */
export const VEROTYYPIT: readonly VeroTyyppi[] = [
  {
    koodi: AlvKoodi.EIALV,
    selite: 'Ei arvonlisäveroa',
    puoli: 'myynti',
    kaanteinen: false,
    nollalaji: true,
  },
  {
    koodi: AlvKoodi.MYYNNIT_NETTO,
    selite: 'Verollinen myynti, alv erikseen',
    puoli: 'myynti',
    kaanteinen: false,
    nollalaji: false,
  },
  {
    koodi: AlvKoodi.MYYNNIT_BRUTTO,
    selite: 'Verollinen myynti, bruttokirjaus',
    puoli: 'myynti',
    kaanteinen: false,
    nollalaji: false,
  },
  {
    koodi: AlvKoodi.OSTOT_NETTO,
    selite: 'Verollinen osto, alv erikseen',
    puoli: 'osto',
    kaanteinen: false,
    nollalaji: false,
  },
  {
    koodi: AlvKoodi.OSTOT_BRUTTO,
    selite: 'Verollinen osto, bruttokirjaus',
    puoli: 'osto',
    kaanteinen: false,
    nollalaji: false,
  },
  {
    koodi: AlvKoodi.MYYNNIT_MARGINAALI,
    selite: 'Marginaalimyynti (voittomarginaalijärjestelmä)',
    puoli: 'myynti',
    kaanteinen: false,
    nollalaji: false,
    marginaali: true,
  },
  {
    koodi: AlvKoodi.OSTOT_MARGINAALI,
    selite: 'Marginaaliosto (voittomarginaalijärjestelmä)',
    puoli: 'osto',
    kaanteinen: false,
    nollalaji: false,
    marginaali: true,
  },
  {
    koodi: AlvKoodi.ALV0,
    selite: 'Vienti ja muu 0 %:n myynti',
    puoli: 'myynti',
    kaanteinen: false,
    nollalaji: true,
  },
  {
    koodi: AlvKoodi.YHTEISOMYYNTI_TAVARAT,
    selite: 'Yhteisömyynti (tavarat muihin EU-maihin)',
    puoli: 'myynti',
    kaanteinen: false,
    nollalaji: true,
  },
  {
    koodi: AlvKoodi.YHTEISOMYYNTI_PALVELUT,
    selite: 'Palvelumyynti muihin EU-maihin',
    puoli: 'myynti',
    kaanteinen: false,
    nollalaji: true,
  },
  {
    koodi: AlvKoodi.RAKENNUSPALVELU_MYYNTI,
    selite: 'Rakentamispalvelumyynti (käännetty verovelvollisuus)',
    puoli: 'myynti',
    kaanteinen: false,
    nollalaji: true,
  },
  {
    koodi: AlvKoodi.YHTEISOHANKINNAT_TAVARAT,
    selite: 'Yhteisöhankinta (tavarat muista EU-maista)',
    puoli: 'osto',
    kaanteinen: true,
    nollalaji: false,
  },
  {
    koodi: AlvKoodi.YHTEISOHANKINNAT_PALVELUT,
    selite: 'Palveluhankinta muista EU-maista',
    puoli: 'osto',
    kaanteinen: true,
    nollalaji: false,
  },
  {
    koodi: AlvKoodi.RAKENNUSPALVELU_OSTO,
    selite: 'Rakentamispalveluosto (käännetty verovelvollisuus)',
    puoli: 'osto',
    kaanteinen: true,
    nollalaji: false,
  },
  {
    koodi: AlvKoodi.MAAHANTUONTI_PALVELUT,
    selite: 'Palvelutuonti EU:n ulkopuolelta',
    puoli: 'osto',
    kaanteinen: true,
    nollalaji: false,
  },
];

const TYYPPI_KOODILLA = new Map<number, VeroTyyppi>(VEROTYYPIT.map((t) => [t.koodi, t]));

export function veroTyyppi(koodi: number): VeroTyyppi | undefined {
  return TYYPPI_KOODILLA.get(koodi);
}

/** Tilitysvientien alv-koodi, verbatim kitsas.h:49 (AlvKoodi::TILITYS). Jää kaikkien
 *  palautuskoodikaistojen ulkopuolelle, joten kausisummaus ohittaa tilitysviennit. */
export const TILITYS = 901;

/** Kiinteät vientikoodi -> veroilmoituksen koodi -kuvaukset (verokannasta riippumattomat). */
const KIINTEAT_PALAUTUSKOODIT = new Map<number, number>([
  [124, 305], // yhteisöhankinnat tavarat, vero
  [125, 306], // yhteisöhankinnat palvelut, vero
  [126, 318], // rakennuspalveluostot, vero
  [221, 307], // vähennettävä vero (kaikki lajit -> 307)
  [222, 307], // bruttokirjatun oston vähennettävä vero (brutto-oikaisu, alvlaskelma.cpp:1091-1097)
  [224, 307],
  [225, 307],
  [226, 307],
  [228, 307], // maksuperusteinen recognized deduction -> vähennettävä vero
  [229, 307], // palveluostot EU:n ulkopuolelta, vähennettävä vero (kaista 200-299)
  [19, 309], // 0-verokannan myynti
  [14, 311], // tavaroiden yhteisömyynti
  [15, 312], // palveluiden yhteisömyynti
  [24, 313], // tavaroiden yhteisöhankinnat, peruste
  [25, 314], // palveluiden yhteisöhankinnat, peruste
  [16, 319], // rakennuspalvelumyynti, peruste
  [26, 320], // rakennuspalveluostot, peruste
]);

/**
 * Kuvaa tallennetun viennin alv-koodin veroilmoituksen koodiksi. `rateKey` on
 * Math.round(alvProsentti * 100) ja vaikuttaa vain kotimaan myynnin veroon (111).
 * Kuvaamaton koodi -> undefined (ohitetaan summauksessa).
 */
export function palautuskoodi(alvKoodi: number, rateKey: number): number | undefined {
  if (
    alvKoodi === alvKoodilla(AlvKoodi.MYYNNIT_NETTO, AlvKoodi.ALVKIRJAUS) ||
    // Bruttokirjatun myynnin vero (112) kuuluu kotimaan myynnin veroon (alvlaskelma.cpp:467).
    alvKoodi === alvKoodilla(AlvKoodi.MYYNNIT_BRUTTO, AlvKoodi.ALVKIRJAUS) ||
    alvKoodi === alvKoodilla(AlvKoodi.MAKSUPERUSTEINEN_MYYNTI, AlvKoodi.ALVKIRJAUS) ||
    alvKoodi === alvKoodilla(AlvKoodi.MYYNNIT_MARGINAALI, AlvKoodi.ALVKIRJAUS) ||
    // Ennakkolaskun vero (151) kuuluu kotimaan myynnin veroon (alvlaskelma.cpp:471).
    alvKoodi === alvKoodilla(AlvKoodi.ENNAKKOLASKU_MYYNTI, AlvKoodi.ALVKIRJAUS) ||
    // EU:n ulkopuolisen palveluoston suoritettava vero (129) summautuu kotimaan myyntiin
    // (alvlaskelma.cpp:472, kotimaanmyyntivero) -> 301/302/303.
    alvKoodi === alvKoodilla(AlvKoodi.MAAHANTUONTI_PALVELUT, AlvKoodi.ALVKIRJAUS)
  ) {
    if (rateKey === 2550 || rateKey === 2400) return 301;
    if (rateKey === 1400 || rateKey === 1350) return 302;
    if (rateKey === 1000) return 303;
    return undefined;
  }
  return KIINTEAT_PALAUTUSKOODIT.get(alvKoodi);
}
