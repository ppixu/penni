import { describe, expect, it } from 'vitest';
import { bic, ibanModulo, muotoileIban, pankki, tarkistaIban } from './iban.js';
import { rfViite, tarkistaRfViite } from './viite.js';

/** Independent BigInt reference for ISO 7064 MOD 97-10 (rearrange, letters -> 10..35). */
function viiteModulo(s: string): number {
  const n = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  return Number(BigInt(n) % 97n);
}

/** Build a check-valid FI IBAN from a 14-digit BBAN. */
function fiIban(bban: string): string {
  const tarkiste = 98 - viiteModulo(`FI00${bban}`);
  return `FI${String(tarkiste).padStart(2, '0')}${bban}`;
}

describe('iban', () => {
  it('tarkistaIban — mod-97 (spaces sallittu), FI-pituus 18', () => {
    expect(tarkistaIban('FI5847000000000012')).toBe(true);
    expect(tarkistaIban('FI58 4700 0000 0000 12')).toBe(true); // spaces stripped
    expect(tarkistaIban('FI5847000000000013')).toBe(false); // bad check
    expect(tarkistaIban('FI584700000000001')).toBe(false); // 17 chars -> FI must be 18
    expect(tarkistaIban('FI2112345600000785')).toBe(true);
  });

  it('ibanModulo — valid iff 1', () => {
    expect(ibanModulo('FI5847000000000012')).toBe(1);
    expect(ibanModulo('FI5847000000000013')).toBe(28);
  });

  it('ibanModulo — exact remainder on long IBANs (beyond 2^53), letters mapped', () => {
    // 32-char Saint Lucia example and 31-char Maltese example, both valid
    expect(ibanModulo('LC55HEMM000100010012001200023015')).toBe(1);
    expect(ibanModulo('MT84 MALT 0110 0001 2345 MTLC AST0 01S')).toBe(1);
    expect(ibanModulo('GB82WEST12345698765432')).toBe(1);
    // non-trivial remainders agree with the BigInt reference
    for (const s of [
      'LC00HEMM000100010012001200023015',
      'MT00MALT011000012345MTLCAST001S',
      'ZZ99ABCDEFGHIJKLMNOPQRSTUVWXYZ12',
    ]) {
      expect(ibanModulo(s)).toBe(viiteModulo(s));
    }
    expect(ibanModulo('LC00HEMM000100010012001200023015')).toBe(98 - 55);
  });

  it('ibanModulo — normalises case and punctuation, empty -> 0', () => {
    expect(ibanModulo('gb82-west 1234.5698 7654 32')).toBe(1);
    expect(ibanModulo('')).toBe(0);
    expect(ibanModulo(' -- ')).toBe(0);
  });

  it('ibanModulo — RF reference remainder drives the check digits', () => {
    expect(ibanModulo('RF00539007547034')).toBe(80); // 98 - 80 = 18
    expect(ibanModulo('RF18539007547034')).toBe(1);
    expect(rfViite('539007547034')).toBe('RF18 5390 0754 7034');
    expect(tarkistaRfViite('RF18 5390 0754 7034')).toBe(true);
    expect(tarkistaRfViite('RF19 5390 0754 7034')).toBe(false);
    // check digits under 10 keep the leading zero
    const r = rfViite('1232');
    expect(tarkistaRfViite(r)).toBe(true);
    expect(r.slice(2, 4)).toBe(String(98 - ibanModulo('RF001232')).padStart(2, '0'));
  });

  it('muotoileIban — space after every 4th char', () => {
    expect(muotoileIban('FI2112345600000785')).toBe('FI21 1234 5600 0007 85');
  });

  it('bic / pankki — identifier length rule', () => {
    expect(bic('FI2112345600000785')).toBe('NDEAFIHH'); // tunnus 1 -> Nordea
    expect(pankki('FI2112345600000785')).toBe('Nordea');
    expect(bic('FI4471300000000019')).toBe('CITIFIHX'); // tunnus 713 -> Citibank
    expect(bic('FI5847000000000012')).toBe('POPFFI22'); // tunnus 470 -> POP
    expect(bic('XX00')).toBe(''); // non-FI -> empty
  });

  it('bic — every row of the Finance Finland list (16.3.2026)', () => {
    const odotetut: Array<[string, string, string]> = [
      ['405', 'HELSFIHH', 'Aktia'],
      ['497', 'HELSFIHH', 'Aktia'],
      ['714', 'EVSEFIHH', 'Alisa Pankki'],
      ['717', 'BIGKFIH1', 'Bigbank'],
      ['713', 'CITIFIHX', 'Citibank'],
      ['8', 'DABAFIHH', 'Danske Bank'],
      ['34', 'DABAFIHH', 'Danske Bank'],
      ['37', 'DNBAFIHX', 'DNB'],
      ['799', 'HOLVFIHH', 'Holvi'],
      ['792', 'IVPYFIH2', 'Ivy Pay'],
      ['796', 'NARYFIH2', 'Narvi Payments'],
      ['1', 'NDEAFIHH', 'Nordea'],
      ['2', 'NDEAFIHH', 'Nordea'],
      ['5', 'OKOYFIHH', 'OP'],
      ['794', 'PASXFIH2', 'PaySaxas Oy'],
      ['470', 'POPFFI22', 'POP Pankki'],
      ['474', 'POPFFI22', 'POP Pankki'],
      ['479', 'POPFFI22', 'POP Pankki'],
      ['718', 'UASNFIH2', 'Saldo Bank UAB Suomen sivuliike'],
      ['719', 'NOLFFIH2', 'Northmill Bank AB'],
      ['33', 'ESSEFIHX', 'SEB'],
      ['36', 'SBANFIHH', 'S-Pankki'],
      ['39', 'SBANFIHH', 'S-Pankki'],
      ['715', 'ITELFIHH', 'Säästöpankki'],
      ['400', 'ITELFIHH', 'Säästöpankki'],
      ['402', 'ITELFIHH', 'Säästöpankki'],
      ['403', 'ITELFIHH', 'Säästöpankki'],
      ['406', 'ITELFIHH', 'Säästöpankki'],
      ['408', 'ITELFIHH', 'Säästöpankki'],
      ['410', 'ITELFIHH', 'Säästöpankki'],
      ['412', 'ITELFIHH', 'Säästöpankki'],
      ['414', 'ITELFIHH', 'Säästöpankki'],
      ['421', 'ITELFIHH', 'Säästöpankki'],
      ['423', 'ITELFIHH', 'Säästöpankki'],
      ['432', 'ITELFIHH', 'Säästöpankki'],
      ['435', 'ITELFIHH', 'Säästöpankki'],
      ['452', 'ITELFIHH', 'Säästöpankki'],
      ['454', 'ITELFIHH', 'Säästöpankki'],
      ['464', 'ITELFIHH', 'Säästöpankki'],
      ['483', 'ITELFIHH', 'Säästöpankki'],
      ['493', 'ITELFIHH', 'Säästöpankki'],
      ['495', 'ITELFIHH', 'Säästöpankki'],
      ['496', 'ITELFIHH', 'Säästöpankki'],
      ['793', 'TRYEFIH3', 'TrueLayer (Ireland) Ltd, Suomen sivuliike'],
      ['797', 'TRYEFIH2', 'TrueLayer (Ireland) Ltd, Suomen sivuliike'],
      ['795', 'WAMOFIH2', 'Wamo Solutions Oy'],
      ['6', 'AABAFI22', 'Ålandsbanken'],
    ];
    for (const [tunnus, koodi, nimi] of odotetut) {
      const iban = fiIban(tunnus.padEnd(14, '0'));
      expect(tarkistaIban(iban)).toBe(true);
      expect([tunnus, bic(iban)]).toEqual([tunnus, koodi]);
      expect([tunnus, pankki(iban)]).toEqual([tunnus, nimi]);
    }
  });

  it('bic — gaps and delisted prefixes return empty', () => {
    // gaps inside the 4xx block, 72..78 (four-digit, unallocated), 0, 9, other 3x/7xx
    for (const tunnus of [
      '401',
      '404',
      '409',
      '413',
      '422',
      '433',
      '453',
      '465',
      '480',
      '494',
      '498',
      '7200',
      '7800',
      '0',
      '9',
      '30',
      '35',
      '700',
      '798',
    ]) {
      const iban = fiIban(tunnus.padEnd(14, '0'));
      expect([tunnus, bic(iban)]).toEqual([tunnus, '']);
      expect([tunnus, pankki(iban)]).toEqual([tunnus, '']);
    }
    // formerly listed prefixes (31, 38) are no longer in the official list
    expect(bic(fiIban('31000000000000'))).toBe('');
    expect(bic(fiIban('38000000000000'))).toBe('');
  });

  it('bic — accepts spaces/lower case; non-FI and malformed FI -> empty', () => {
    expect(bic('fi21 1234 5600 0007 85')).toBe('NDEAFIHH');
    expect(bic('DE89370400440532013000')).toBe('');
    expect(pankki('DE89370400440532013000')).toBe('');
    expect(bic('SE4550000000058398257466')).toBe('');
    expect(bic('FI211234560000078')).toBe(''); // 17 chars
    expect(bic('')).toBe('');
    expect(pankki('')).toBe('');
  });
});
