/** Strip everything that is not A-Z or 0-9 (legacy Iban ctor removeNonvalidPattern). */
function normalisoi(iban: string): string {
  return iban.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * ISO 7064 MOD 97-10 remainder (IBAN, ISO 13616; RF reference, ISO 11649): the first four
 * characters move to the end, letters become 10..35, and the decimal number is reduced mod 97
 * one digit at a time, so arbitrarily long inputs stay exact. Empty input -> 0; an unmappable
 * character -> -1 (unreachable after normalisation, kept for the contract).
 */
export function ibanModulo(iban: string): number {
  const s = normalisoi(iban);
  const jarjestetty = s.slice(4) + s.slice(0, 4);
  let jaannos = 0;
  for (const merkki of jarjestetty) {
    const koodi = merkki.charCodeAt(0);
    if (koodi >= 48 && koodi <= 57) {
      jaannos = (jaannos * 10 + (koodi - 48)) % 97;
    } else if (koodi >= 65 && koodi <= 90) {
      jaannos = (jaannos * 100 + (koodi - 55)) % 97;
    } else {
      return -1;
    }
  }
  return jaannos;
}

/** Validate an IBAN (isValid rules from iban.cpp:115-127 + mod-97 == 1). */
export function tarkistaIban(iban: string): boolean {
  const s = normalisoi(iban);
  if (s.startsWith('FI') && s.length !== 18) return false;
  if (s.length < 10 || s.length > 32) return false;
  if (!/^[A-Z]{2}\d{2}/.test(s)) return false;
  return ibanModulo(s) === 1;
}

/** Group into 4s (lisaaValit, iban.cpp:129-141), trailing space trimmed for display. */
export function muotoileIban(iban: string): string {
  const s = normalisoi(iban);
  let out = '';
  for (let i = 0; i < s.length; i++) {
    out += s[i];
    if (i % 4 === 3) out += ' ';
  }
  return out.trimEnd();
}

/**
 * Finnish financial institution identifiers (rahalaitostunnus) and their BICs.
 * Source: Finanssiala, "Suomalaiset rahalaitostunnukset ja BIC-koodit", 16.3.2026,
 * https://www.finanssiala.fi/aiheet/suomalaiset-rahalaitostunnukset-ja-bic-koodit/
 * Each row lists single identifiers or inclusive [from, to] ranges.
 */
const TUNNUKSET: ReadonlyArray<
  readonly [string, ReadonlyArray<string | readonly [string, string]>]
> = [
  ['HELSFIHH', ['405', '497']],
  ['EVSEFIHH', ['714']],
  ['BIGKFIH1', ['717']],
  ['CITIFIHX', ['713']],
  ['DABAFIHH', ['8', '34']],
  ['DNBAFIHX', ['37']],
  ['HOLVFIHH', ['799']],
  ['IVPYFIH2', ['792']],
  ['NARYFIH2', ['796']],
  ['NDEAFIHH', ['1', '2']],
  ['OKOYFIHH', ['5']],
  ['PASXFIH2', ['794']],
  ['POPFFI22', [['470', '479']]],
  ['UASNFIH2', ['718']],
  ['NOLFFIH2', ['719']],
  ['ESSEFIHX', ['33']],
  ['SBANFIHH', ['36', '39']],
  [
    'ITELFIHH',
    [
      '715',
      '400',
      '402',
      '403',
      ['406', '408'],
      ['410', '412'],
      ['414', '421'],
      ['423', '432'],
      ['435', '452'],
      ['454', '464'],
      ['483', '493'],
      ['495', '496'],
    ],
  ],
  ['TRYEFIH3', ['793']],
  ['TRYEFIH2', ['797']],
  ['WAMOFIH2', ['795']],
  ['AABAFI22', ['6']],
];

/** rahalaitostunnus -> BIC, expanded from TUNNUKSET. */
const BIC_TUNNUKSESTA: ReadonlyMap<string, string> = (() => {
  const kartta = new Map<string, string>();
  for (const [koodi, tunnukset] of TUNNUKSET) {
    for (const t of tunnukset) {
      if (typeof t === 'string') {
        kartta.set(t, koodi);
      } else {
        const [alku, loppu] = t;
        for (let n = Number(alku); n <= Number(loppu); n++) kartta.set(String(n), koodi);
      }
    }
  }
  return kartta;
})();

/**
 * Identifier length from its leading digits (same source): 3-prefixed -> 2 digits; 4-, 71- and
 * 79-prefixed -> 3; 72..78 -> 4; everything else -> 1.
 */
function tunnuksenPituus(tilinosa: string): number {
  const eka = tilinosa[0];
  if (eka === '3') return 2;
  if (eka === '4') return 3;
  if (eka === '7') {
    const toka = tilinosa[1];
    if (toka === '1' || toka === '9') return 3;
    if (toka !== undefined && toka >= '2' && toka <= '8') return 4;
  }
  return 1;
}

/** BIC of a Finnish IBAN from its rahalaitostunnus; '' for non-FI or an unlisted identifier. */
export function bic(iban: string): string {
  const s = normalisoi(iban);
  if (!/^FI\d{16}$/.test(s)) return '';
  const tilinosa = s.slice(4);
  return BIC_TUNNUKSESTA.get(tilinosa.slice(0, tunnuksenPituus(tilinosa))) ?? '';
}

/** Short display name per BIC, as a user sees it on a bank statement. */
const PANKIT: Record<string, string> = {
  HELSFIHH: 'Aktia',
  EVSEFIHH: 'Alisa Pankki',
  BIGKFIH1: 'Bigbank',
  CITIFIHX: 'Citibank',
  DABAFIHH: 'Danske Bank',
  DNBAFIHX: 'DNB',
  HOLVFIHH: 'Holvi',
  IVPYFIH2: 'Ivy Pay',
  NARYFIH2: 'Narvi Payments',
  NDEAFIHH: 'Nordea',
  OKOYFIHH: 'OP',
  PASXFIH2: 'PaySaxas Oy',
  POPFFI22: 'POP Pankki',
  UASNFIH2: 'Saldo Bank UAB Suomen sivuliike',
  NOLFFIH2: 'Northmill Bank AB',
  ESSEFIHX: 'SEB',
  SBANFIHH: 'S-Pankki',
  ITELFIHH: 'Säästöpankki',
  TRYEFIH3: 'TrueLayer (Ireland) Ltd, Suomen sivuliike',
  TRYEFIH2: 'TrueLayer (Ireland) Ltd, Suomen sivuliike',
  WAMOFIH2: 'Wamo Solutions Oy',
  AABAFI22: 'Ålandsbanken',
};

/** Finnish bank name for an IBAN (via bic). '' if unknown/non-FI. */
export function pankki(iban: string): string {
  return PANKIT[bic(iban)] ?? '';
}
