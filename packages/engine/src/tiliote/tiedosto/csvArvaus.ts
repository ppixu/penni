import { tarkistaIban, tarkistaRfViite, tarkistaViite } from '@penni/validator';
import {
  type CsvSarakkeet,
  type CsvTaulukko,
  PVM_MUODOT,
  type PvmMuoto,
  lueCsvPvm,
  lueCsvSumma,
} from './csv.js';

/** Solun tai sarakkeen tyyppi; päivämäärällä myös sen muoto. */
type Tyyppi =
  | { laji: 'tyhja' }
  | { laji: 'pvm'; muoto: PvmMuoto }
  | { laji: 'iban' }
  | { laji: 'viite' }
  | { laji: 'raha' }
  | { laji: 'teksti' };

function onRaha(s: string): boolean {
  try {
    lueCsvSumma(s);
    return true;
  } catch {
    return false;
  }
}

/** Solun tyyppi etusijajärjestyksessä: tyhjä, päivä, IBAN, viite, raha, teksti. */
function solunTyyppi(solu: string): Tyyppi {
  const s = solu.trim();
  if (s === '') return { laji: 'tyhja' };
  const muoto = PVM_MUODOT.find((m) => lueCsvPvm(s, m) !== undefined);
  if (muoto) return { laji: 'pvm', muoto };
  const tiivis = s.replace(/\s/g, '');
  if (!/^RF/i.test(tiivis) && tarkistaIban(tiivis)) return { laji: 'iban' };
  if (tarkistaViite(s) || tarkistaRfViite(s)) return { laji: 'viite' };
  if (onRaha(s)) return { laji: 'raha' };
  return { laji: 'teksti' };
}

const onRahaTaiViite = (t: Tyyppi): boolean => t.laji === 'raha' || t.laji === 'viite';

/**
 * Sarakkeen tyyppi: ei-tyhjien solujen yhteinen tyyppi (päivillä myös sama muoto). Rahan ja
 * viitteen sekoitus on rahaa, koska pienet summat näyttävät viitenumeroilta; muu sekoitus on
 * tekstiä. Ilman ei-tyhjiä soluja sarake on tyhjä.
 */
function sarakkeenTyyppi(solut: readonly string[]): Tyyppi {
  let tulos: Tyyppi = { laji: 'tyhja' };
  for (const solu of solut) {
    const t = solunTyyppi(solu);
    if (t.laji === 'tyhja') continue;
    const sama =
      tulos.laji === t.laji &&
      (tulos.laji !== 'pvm' || t.laji !== 'pvm' || tulos.muoto === t.muoto);
    if (tulos.laji === 'tyhja' || sama) tulos = t;
    else if (onRahaTaiViite(tulos) && onRahaTaiViite(t)) tulos = { laji: 'raha' };
    else return { laji: 'teksti' };
  }
  return tulos;
}

interface Sarake {
  /** Otsikko pienaakkosin. */
  otsikko: string;
  tyyppi: Tyyppi;
}

/**
 * Ehdottaa tuntemattoman CSV:n sarakejakoa otsikoista ja solujen arvoista; käyttäjä korjaa sen
 * käyttöliittymässä. Kukin sarake saa enintään yhden roolin, ensimmäisen sopivan tässä
 * järjestyksessä: päivä, saldo, debet/kredit-pari tai summa, IBAN, viite, arkistotunnus,
 * valuutta, nimet ja viestit. Nimiä ja viestejä voi olla useita, muita rooleja yksi.
 */
export function ehdotaCsvSarakkeet(taulukko: CsvTaulukko): CsvSarakkeet {
  const { otsikot, rivit } = taulukko;
  const leveys = Math.max(otsikot.length, ...rivit.map((r) => r.length));
  const sarakkeet: Sarake[] = Array.from({ length: leveys }, (_, i) => ({
    otsikko: (otsikot[i] ?? '').toLowerCase(),
    tyyppi: sarakkeenTyyppi(rivit.map((r) => r[i] ?? '')),
  }));
  const varattu = new Set<number>();
  const vapaa = (ehto: (s: Sarake) => boolean): number | undefined => {
    const i = sarakkeet.findIndex((s, j) => !varattu.has(j) && ehto(s));
    return i < 0 ? undefined : i;
  };
  /** Ensimmäinen vapaa sarake, joka täyttää ehdon, varattuna. */
  const ensimmainen = (ehto: (s: Sarake) => boolean): number | undefined => {
    const i = vapaa(ehto);
    if (i !== undefined) varattu.add(i);
    return i;
  };
  /** Kaikki vapaat sarakkeet, jotka täyttävät ehdon, järjestyksessä ja varattuina. */
  const kaikki = (ehto: (s: Sarake) => boolean): number[] => {
    const tulos: number[] = [];
    sarakkeet.forEach((s, j) => {
      if (varattu.has(j) || !ehto(s)) return;
      varattu.add(j);
      tulos.push(j);
    });
    return tulos;
  };
  const otsikossa = (s: Sarake, ...sanat: string[]): boolean =>
    sanat.some((sana) => s.otsikko.includes(sana));
  const raha = (s: Sarake): boolean => s.tyyppi.laji === 'raha';

  const tulos: CsvSarakkeet = { pvm: 0, pvmMuoto: 'd.m.yyyy', nimi: [], viesti: [] };

  const pvm = ensimmainen((s) => s.tyyppi.laji === 'pvm');
  const pvmTyyppi = pvm === undefined ? undefined : sarakkeet[pvm]?.tyyppi;
  if (pvm !== undefined && pvmTyyppi?.laji === 'pvm') {
    tulos.pvm = pvm;
    tulos.pvmMuoto = pvmTyyppi.muoto;
  }

  const saldo = ensimmainen((s) => raha(s) && otsikossa(s, 'saldo'));
  if (saldo !== undefined) tulos.saldo = saldo;

  const debet = vapaa((s) => raha(s) && otsikossa(s, 'debet'));
  const kredit = vapaa((s) => raha(s) && otsikossa(s, 'kredit') && sarakkeet.indexOf(s) !== debet);
  if (debet !== undefined && kredit !== undefined) {
    varattu.add(debet).add(kredit);
    tulos.debet = debet;
    tulos.kredit = kredit;
  } else {
    const maara = ensimmainen(raha);
    if (maara !== undefined) tulos.maara = maara;
  }

  const iban = ensimmainen((s) => s.tyyppi.laji === 'iban');
  if (iban !== undefined) tulos.iban = iban;
  const viite = ensimmainen((s) => s.tyyppi.laji === 'viite' || otsikossa(s, 'viite'));
  if (viite !== undefined) tulos.viite = viite;
  const arkistotunnus = ensimmainen((s) => otsikossa(s, 'arkisto'));
  if (arkistotunnus !== undefined) tulos.arkistotunnus = arkistotunnus;
  const valuutta = ensimmainen((s) => otsikossa(s, 'valuutta', 'currency'));
  if (valuutta !== undefined) tulos.valuutta = valuutta;

  tulos.nimi = kaikki(
    (s) => otsikossa(s, 'saaja', 'maksaja', 'vastapuoli') && !otsikossa(s, 'tili'),
  );
  tulos.viesti = kaikki((s) => otsikossa(s, 'selite', 'viesti', 'kuvaus'));
  return tulos;
}
