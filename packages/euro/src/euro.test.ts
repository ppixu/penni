import { describe, expect, it } from 'vitest';
import { Euro, EuroParseError, roundHalfAway } from './euro.js';
import type { Cents } from './euro.js';

describe('@penni/euro', () => {
  it('compiles and imports', () => {
    const c: Cents = 0 as Cents;
    expect(c).toBe(0);
  });
});

describe('roundHalfAway', () => {
  it('rounds halves away from zero', () => {
    expect(roundHalfAway(2.5)).toBe(3);
    expect(roundHalfAway(-2.5)).toBe(-3);
    expect(roundHalfAway(2.4)).toBe(2);
    expect(roundHalfAway(-2.4)).toBe(-2);
    expect(roundHalfAway(0)).toBe(0);
    expect(roundHalfAway(-0)).toBe(0);
    expect(roundHalfAway(1755.5)).toBe(1756);
  });
});

describe('Euro.toString', () => {
  it('formats as "N.NN" with two cent digits and explicit sign', () => {
    expect(Euro.toString(Euro.fromCents(0))).toBe('0.00');
    expect(Euro.toString(Euro.fromCents(5))).toBe('0.05');
    expect(Euro.toString(Euro.fromCents(50))).toBe('0.50');
    expect(Euro.toString(Euro.fromCents(2413050))).toBe('24130.50');
    expect(Euro.toString(Euro.fromCents(-8640))).toBe('-86.40');
    expect(Euro.toString(Euro.fromCents(-5))).toBe('-0.05');
  });
});

describe('Euro.fromCents', () => {
  it('truncates toward zero', () => {
    expect(Euro.fromCents(10.9)).toBe(10);
    expect(Euro.fromCents(-10.9)).toBe(-10);
  });
});

describe('Euro.fromString', () => {
  it('parses dot and comma decimals', () => {
    expect(Euro.fromString('86.40')).toBe(8640);
    expect(Euro.fromString('86,40')).toBe(8640);
    expect(Euro.fromString('0,05')).toBe(5);
    expect(Euro.fromString('24130,50')).toBe(2413050);
  });

  it('handles signs, blanks and partials', () => {
    expect(Euro.fromString('-86,40')).toBe(-8640);
    expect(Euro.fromString('+86,40')).toBe(8640);
    expect(Euro.fromString('')).toBe(0);
    expect(Euro.fromString('   ')).toBe(0);
    expect(Euro.fromString('5')).toBe(500);
    expect(Euro.fromString('5,')).toBe(500);
    expect(Euro.fromString(',5')).toBe(50);
    expect(Euro.fromString('-0,00')).toBe(0);
    expect(Euro.fromString('-0')).toBe(0);
  });

  it('ignores thousands spacing', () => {
    expect(Euro.fromString('1 234,56')).toBe(123456);
  });

  it('rounds more than two decimals half away from zero', () => {
    expect(Euro.fromString('1,005')).toBe(101);
    expect(Euro.fromString('1,004')).toBe(100);
    expect(Euro.fromString('2,345')).toBe(235);
    expect(Euro.fromString('-1,005')).toBe(-101);
    expect(Euro.fromString('0,999')).toBe(100);
  });

  it('throws on garbage', () => {
    expect(() => Euro.fromString('abc')).toThrow(EuroParseError);
    expect(() => Euro.fromString('-')).toThrow(EuroParseError);
    expect(() => Euro.fromString('1.2.3')).toThrow(EuroParseError);
  });
});

describe('Euro arithmetic', () => {
  const a = Euro.fromCents(8640);
  const b = Euro.fromCents(2360);
  it('adds and subtracts in cents', () => {
    expect(Euro.add(a, b)).toBe(11000);
    expect(Euro.sub(a, b)).toBe(6280);
  });
  it('negates and absolutes', () => {
    expect(Euro.neg(a)).toBe(-8640);
    expect(Euro.abs(Euro.fromCents(-8640))).toBe(8640);
  });
  it('compares and tests equality', () => {
    expect(Euro.compare(a, b)).toBe(1);
    expect(Euro.compare(b, a)).toBe(-1);
    expect(Euro.compare(a, a)).toBe(0);
    expect(Euro.equals(a, Euro.fromCents(8640))).toBe(true);
    expect(Euro.equals(a, b)).toBe(false);
  });
});

describe('Euro.mulRate', () => {
  it('multiplies cents by a rate and rounds half away', () => {
    // 86.40 net at quantity 1 stays itself
    expect(Euro.mulRate(Euro.fromCents(8640), 1)).toBe(8640);
    // 1755 cents * 1.001 = 1756.755 -> 1757
    expect(Euro.mulRate(Euro.fromCents(1755), 1.001)).toBe(1757);
    // halving an odd cent count rounds away from zero
    expect(Euro.mulRate(Euro.fromCents(101), 0.5)).toBe(51);
    expect(Euro.mulRate(Euro.fromCents(-101), 0.5)).toBe(-51);
  });
});

describe('golden: parity with Kitsas euro.cpp', () => {
  // Canonical pairs: cents <-> wire string
  const pairs: Array<[number, string]> = [
    [0, '0.00'],
    [5, '0.05'],
    [99, '0.99'],
    [100, '1.00'],
    [-100, '-1.00'],
    [2413050, '24130.50'],
    [-8640, '-86.40'],
  ];

  it('toString matches the canonical wire form', () => {
    for (const [cents, str] of pairs) {
      expect(Euro.toString(Euro.fromCents(cents))).toBe(str);
    }
  });

  it('fromString(toString(c)) round-trips for every canonical value', () => {
    for (const [cents] of pairs) {
      const c = Euro.fromCents(cents);
      expect(Euro.fromString(Euro.toString(c))).toBe(c);
    }
  });

  it('rounding boundaries match half-away-from-zero', () => {
    const cases: Array<[string, number]> = [
      ['0,005', 1],
      ['0,004', 0],
      ['0,015', 2],
      ['-0,005', -1],
      ['2,344', 234],
      ['2,345', 235],
    ];
    for (const [input, cents] of cases) {
      expect(Euro.fromString(input)).toBe(cents);
    }
  });
});

describe('Euro: omat tapaukset', () => {
  it('parses dot decimals, negatives and one-decimal input', () => {
    expect(Euro.fromString('317.25')).toBe(31725);
    expect(Euro.fromString('-317.25')).toBe(-31725);
    expect(Euro.fromString('42.7')).toBe(4270);
    expect(Euro.fromString('-42.7')).toBe(-4270);
    expect(Euro.fromString('9.')).toBe(900);
  });

  it('parses amounts under one euro', () => {
    expect(Euro.fromString('0.01')).toBe(1);
    expect(Euro.fromString('0.6')).toBe(60);
    expect(Euro.fromString('.37')).toBe(37);
    expect(Euro.fromString('-0.83')).toBe(-83);
    expect(Euro.fromString('0,9')).toBe(90);
  });

  it('formats cents as "N.NN", including a negative amount under one euro', () => {
    expect(Euro.toString(Euro.fromCents(1))).toBe('0.01');
    expect(Euro.toString(Euro.fromCents(37))).toBe('0.37');
    expect(Euro.toString(Euro.fromCents(-37))).toBe('-0.37');
    expect(Euro.toString(Euro.fromCents(-1))).toBe('-0.01');
    expect(Euro.toString(Euro.fromCents(100007))).toBe('1000.07');
    expect(Euro.toString(Euro.fromCents(-1234567890))).toBe('-12345678.90');
  });

  it('adds cents exactly, across signs and the euro boundary', () => {
    expect(Euro.add(Euro.fromCents(55), Euro.fromCents(46))).toBe(101);
    expect(Euro.add(Euro.fromCents(-31725), Euro.fromCents(31725))).toBe(0);
    expect(Euro.add(Euro.fromCents(-83), Euro.fromCents(20))).toBe(-63);
    // 0.10 + 0.20 is exact in cents (no float drift)
    expect(Euro.add(Euro.fromString('0.10'), Euro.fromString('0.20'))).toBe(
      Euro.fromString('0.30'),
    );
  });

  it('tests equality by cent value, independent of input notation', () => {
    expect(Euro.equals(Euro.fromString('42.7'), Euro.fromString('42,70'))).toBe(true);
    expect(Euro.equals(Euro.fromString('1 000,00'), Euro.fromCents(100000))).toBe(true);
    expect(Euro.equals(Euro.fromString('0.01'), Euro.fromString('-0.01'))).toBe(false);
    expect(Euro.equals(Euro.fromString('-0'), Euro.fromCents(0))).toBe(true);
  });

  it('parses thousands-spaced comma-decimal strings with a leading sign', () => {
    expect(Euro.fromString('-12 480,15')).toBe(-1248015);
    expect(Euro.fromString('+12 480,15')).toBe(1248015);
    expect(Euro.fromString('-3 600 000,09')).toBe(-360000009);
    expect(Euro.fromString('  -7 005,5  ')).toBe(-700550);
    expect(Euro.fromString('+1 250,00')).toBe(125000);
  });
});

describe('Euro.fromString: tarkkuuden raja', () => {
  it('suurin tarkka summa kelpaa, sen yli heitetään EuroParseError', () => {
    expect(Euro.fromString('90071992547409.91')).toBe(Number.MAX_SAFE_INTEGER);
    expect(Euro.fromString('-90071992547409.91')).toBe(-Number.MAX_SAFE_INTEGER);
    for (const s of ['90071992547409.92', '99999999999999993.00', '-1e', '9'.repeat(400)])
      expect(() => Euro.fromString(s), s).toThrow(EuroParseError);
  });
});
