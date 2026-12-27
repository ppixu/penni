import { describe, expect, it } from 'vitest';
import { seuraavaVapaaLaskunumero } from './seuraavaLaskunumero.js';

const numero = (seuraava: string | undefined, alkaa?: string, kaytetyt: unknown[] = []) =>
  seuraavaVapaaLaskunumero(
    {
      ...(seuraava !== undefined ? { LaskuSeuraavaId: seuraava } : {}),
      ...(alkaa !== undefined ? { LaskuNumerointialkaa: alkaa } : {}),
    },
    kaytetyt,
  );

describe('seuraavaVapaaLaskunumero', () => {
  it('on suurempi laskurista ja numeroinnin alusta', () => {
    expect(numero(undefined)).toBe(1);
    expect(numero('7')).toBe(7);
    expect(numero('7', '1000')).toBe(1000);
    expect(numero('1200', '1000')).toBe(1200);
  });

  it.each(['Infinity', '1.5', '1e30', '-3', '0', 'NaN', '', 'abc', '9007199254740993'])(
    'kelvoton laskuri %j tulkitaan puuttuvaksi',
    (arvo) => {
      expect(numero(arvo)).toBe(1);
      expect(numero('5', arvo)).toBe(5);
    },
  );

  it('ohittaa käytetyt numerot, tallennettiin ne tekstinä tai lukuna', () => {
    expect(numero('1', undefined, ['1', 2, '0003', '5', null, undefined, '2026-1'])).toBe(4);
  });
});
