import { type Cents, Euro } from '@penni/euro';
import { Luonne, onko } from '../accounts/luonne.js';
import { type Tili, eritellaankoTase } from '../accounts/tili.js';
import { EIALV, TositeTyyppi } from '../vouchers/enums.js';
import { type IsoDate, type Tosite, onkoPvmValidi } from '../vouchers/types.js';

export type Severity = 'block' | 'warn' | 'confirm';

export type VirheKoodi =
  | 'PVMPUUTTUU'
  | 'PVMLUKITTU'
  | 'PVMALV'
  | 'SUMMAVIRHE'
  | 'EITASMAA'
  | 'TILIPUUTTUU'
  | 'EIAVOINTAKUTTA'
  | 'EITASMAAPVM'
  | 'ALVITON_ALVKIRJAUS'
  | 'ERA_ILMAN_ERITTELYA';

export interface Violation {
  code: VirheKoodi;
  severity: Severity;
}

export interface ValidationContext {
  kausiAlkaa: IsoDate;
  kausiLoppuu: IsoDate;
  tilitPaatetty: IsoDate | null;
  chart: readonly Tili[];
  /** Tier-0: () => false. Tier-1 wires real reported-VAT-period data. */
  onkoAlvIlmoitettu: (pvm: IsoDate) => boolean;
  /** Tier-0: static settings flag. */
  onkoAlvVelvollinen: (pvm: IsoDate) => boolean;
}

const SEVERITY: Record<VirheKoodi, Severity> = {
  PVMPUUTTUU: 'block',
  PVMLUKITTU: 'block',
  PVMALV: 'block',
  SUMMAVIRHE: 'block',
  EITASMAA: 'block',
  TILIPUUTTUU: 'block',
  EIAVOINTAKUTTA: 'block',
  EITASMAAPVM: 'warn',
  ALVITON_ALVKIRJAUS: 'confirm',
  ERA_ILMAN_ERITTELYA: 'confirm',
};

// Deterministic emission order.
const ORDER: VirheKoodi[] = [
  'PVMPUUTTUU',
  'EIAVOINTAKUTTA',
  'PVMLUKITTU',
  'TILIPUUTTUU',
  'PVMALV',
  'SUMMAVIRHE',
  'EITASMAA',
  'EITASMAAPVM',
  'ALVITON_ALVKIRJAUS',
  'ERA_ILMAN_ERITTELYA',
];

/** Päivämäärän tarkastukset: kelvollisuus, tilikauden rajat ja lukitus. */
function tarkastaPaiva(pvm: IsoDate, ctx: ValidationContext, loydetyt: Set<VirheKoodi>): void {
  if (!onkoPvmValidi(pvm)) loydetyt.add('PVMPUUTTUU');
  // Rajatarkastus tehdään myös virheelliselle päivälle (merkkijonovertailu).
  if (pvm < ctx.kausiAlkaa || pvm > ctx.kausiLoppuu) {
    loydetyt.add('EIAVOINTAKUTTA');
  } else if (ctx.tilitPaatetty !== null && pvm <= ctx.tilitPaatetty) {
    loydetyt.add('PVMLUKITTU');
  }
}

/** Erä saa olla vain eriteltävällä tilillä tai kohdentamattoman ALV:n tilillä. */
function eraIlmanErittelya(era: number | undefined, tili: Tili | undefined): boolean {
  if (!era || tili === undefined) return false;
  if (eritellaankoTase(tili)) return false;
  return (
    !onko(tili.luonne, Luonne.KOHDENTAMATONALVVELKA) &&
    !onko(tili.luonne, Luonne.KOHDENTAMATONALVSAATAVA)
  );
}

/**
 * Tarkastaa tositteen ja palauttaa yhden rikkeen kutakin löytynyttä koodia kohden,
 * ORDER-taulukon järjestyksessä. Ks. docs/design/spec/vaihe4.md T8.
 */
export function tarkasta(t: Tosite, ctx: ValidationContext): Violation[] {
  const loydetyt = new Set<VirheKoodi>();
  const tilit = new Map<number, Tili>();
  for (const tili of ctx.chart) {
    if (!tilit.has(tili.numero)) tilit.set(tili.numero, tili); // ensimmäinen samannumeroinen
  }

  tarkastaPaiva(t.pvm, ctx, loydetyt);

  let debetYht = 0 as Cents;
  let kreditYht = 0 as Cents;
  const erotusPaivittain = new Map<IsoDate, Cents>();

  for (const v of t.viennit) {
    tarkastaPaiva(v.pvm, ctx, loydetyt);
    const tili = tilit.get(v.tili);

    if ((v.debet !== 0 || v.kredit !== 0) && tili === undefined) loydetyt.add('TILIPUUTTUU');

    if (v.alvKoodi !== 0 && t.tyyppi !== TositeTyyppi.ALVLASKELMA && ctx.onkoAlvIlmoitettu(v.pvm)) {
      loydetyt.add('PVMALV');
    }

    if (!ctx.onkoAlvVelvollinen(v.pvm) && (v.alvKoodi !== EIALV || v.alvProsentti > 0)) {
      loydetyt.add('ALVITON_ALVKIRJAUS');
    }

    if (eraIlmanErittelya(v.era, tili)) loydetyt.add('ERA_ILMAN_ERITTELYA');

    // Rahan on oltava tarkkoja kokonaisia senttejä: Infinity täsmäisi Infinityyn, ja yli 2^53:n
    // summissa eri luvut ovat samoja. Negatiivinen summa on sallittu.
    if (!Number.isSafeInteger(v.debet) || !Number.isSafeInteger(v.kredit))
      loydetyt.add('SUMMAVIRHE');

    debetYht = Euro.add(debetYht, v.debet);
    kreditYht = Euro.add(kreditYht, v.kredit);
    const aiempi = erotusPaivittain.get(v.pvm) ?? (0 as Cents);
    erotusPaivittain.set(v.pvm, Euro.sub(Euro.add(aiempi, v.debet), v.kredit));
  }

  if (!Number.isSafeInteger(debetYht) || !Number.isSafeInteger(kreditYht))
    loydetyt.add('SUMMAVIRHE');
  if (debetYht !== kreditYht && t.tyyppi !== TositeTyyppi.TILINAVAUS) loydetyt.add('EITASMAA');
  for (const erotus of erotusPaivittain.values()) {
    if (erotus !== 0) {
      loydetyt.add('EITASMAAPVM');
      break;
    }
  }

  return ORDER.filter((koodi) => loydetyt.has(koodi)).map((code) => ({
    code,
    severity: SEVERITY[code],
  }));
}

/**
 * Saako tosite siirtyä kirjanpitoon (tila >= KIRJANPIDOSSA): kyllä, jos yksikään rike ei ole
 * estävä. EITASMAAPVM (varoitus) sallitaan; vahvistettavat rikkeet ratkaisee käyttöliittymä
 * tai resurssikerros kysymällä käyttäjältä.
 */
export function voiValmistua(violations: readonly Violation[]): boolean {
  return !violations.some((v) => v.severity === 'block');
}
