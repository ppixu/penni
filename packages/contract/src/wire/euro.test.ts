import { type Cents, Euro, EuroParseError } from '@penni/euro';
import { describe, expect, it } from 'vitest';
import { centsToWire, prosenttiToWire, tarkkaWireToCents, wireToCents } from './euro.js';

describe('centsToWire', () => {
  it('formats integer cents as canonical "N.NN"', () => {
    expect(centsToWire(Euro.fromCents(0))).toBe('0.00');
    expect(centsToWire(Euro.fromCents(5))).toBe('0.05');
    expect(centsToWire(Euro.fromCents(50))).toBe('0.50');
    expect(centsToWire(Euro.fromCents(100))).toBe('1.00');
    expect(centsToWire(Euro.fromCents(12345))).toBe('123.45');
    expect(centsToWire(Euro.fromCents(-1205))).toBe('-12.05');
  });
});

describe('wireToCents (liberal decode)', () => {
  it('accepts canonical strings', () => {
    expect(wireToCents('123.45')).toBe(12345);
    expect(wireToCents('-12.05')).toBe(-1205);
    expect(wireToCents('1.5')).toBe(150); // one decimal scales x10
  });
  it('accepts comma-decimal strings', () => {
    expect(wireToCents('12,34')).toBe(1234);
  });
  it('accepts raw numbers (legacy double euros), rounding half away', () => {
    expect(wireToCents(12.34)).toBe(1234);
    expect(wireToCents(124)).toBe(12400);
    expect(wireToCents(0.005)).toBe(1); // 0.5 cents rounds to 1
  });
  it('treats empty/absent as zero', () => {
    expect(wireToCents('')).toBe(0);
    expect(wireToCents(null)).toBe(0);
    expect(wireToCents(undefined)).toBe(0);
    expect(wireToCents(0)).toBe(0);
  });
});

describe('prosenttiToWire', () => {
  it('formats a percent as a 2-decimal string', () => {
    expect(prosenttiToWire(25.5)).toBe('25.50');
    expect(prosenttiToWire(24)).toBe('24.00');
    expect(prosenttiToWire(0)).toBe('0.00');
  });
});

describe('tarkkuuden raja', () => {
  const rikki = [Number.POSITIVE_INFINITY, Number.NaN, 1e308, 1e16, '9'.repeat(400), 'abc'];

  it.each(rikki)('pyyntö: %s heittää EuroParseErrorin', (v) => {
    expect(() => tarkkaWireToCents(v)).toThrow(EuroParseError);
  });

  it.each(rikki)('vastaus: %s ei kaada luentaa mutta ei myöskään kelpaa tallennettavaksi', (v) => {
    expect(Number.isSafeInteger(wireToCents(v))).toBe(false);
  });

  it('vastauksen liian suuri summa säilyttää suuruusluokkansa', () => {
    for (const c of [1e18, -1e18, 1e300] as Cents[])
      expect(wireToCents(centsToWire(c)) / c).toBeCloseTo(1, 10);
  });

  it('tarkat summat luetaan molemmilla samoin', () => {
    for (const v of ['90071992547409.91', '-0,05', 12.34, '', null, undefined])
      expect(wireToCents(v)).toBe(tarkkaWireToCents(v));
  });
});
