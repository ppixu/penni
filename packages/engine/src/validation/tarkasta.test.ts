import type { Cents } from '@penni/euro';
import { describe, expect, it } from 'vitest';
import { type Tili, lataaKartta } from '../accounts/tili.js';
import { TositeTyyppi } from '../vouchers/enums.js';
import type { Tosite, TositeVienti } from '../vouchers/types.js';
import { type ValidationContext, tarkasta, voiValmistua } from './tarkasta.js';

const c = (n: number): Cents => n as Cents;
const chart: Tili[] = lataaKartta([
  { numero: 1900, tyyppi: 'ARP', nimi: { fi: 'Pankkitili' } },
  { numero: 3000, tyyppi: 'CL', nimi: { fi: 'Myynti' } },
  { numero: 1700, tyyppi: 'AO', nimi: { fi: 'Myyntisaamiset' }, erittely: 1 },
]);

function ctx(over: Partial<ValidationContext> = {}): ValidationContext {
  return {
    kausiAlkaa: '2026-01-01',
    kausiLoppuu: '2026-12-31',
    tilitPaatetty: null,
    chart,
    onkoAlvIlmoitettu: () => false,
    onkoAlvVelvollinen: () => true,
    ...over,
  };
}

function vienti(over: Partial<TositeVienti>): TositeVienti {
  return {
    tili: 1900,
    debet: c(0),
    kredit: c(0),
    pvm: '2026-06-01',
    alvKoodi: 0,
    alvProsentti: 0,
    ...over,
  };
}

function tosite(over: Partial<Tosite>): Tosite {
  return {
    pvm: '2026-06-01',
    tyyppi: TositeTyyppi.MUU,
    tila: 50,
    tunniste: 0,
    sarja: '',
    viennit: [],
    ...over,
  };
}

const codes = (t: Tosite, x = ctx()): string[] => tarkasta(t, x).map((v) => v.code);

describe('tarkasta', () => {
  it('a balanced voucher within the period has no violations', () => {
    const t = tosite({
      viennit: [vienti({ tili: 1900, debet: c(10000) }), vienti({ tili: 3000, kredit: c(10000) })],
    });
    expect(tarkasta(t, ctx())).toEqual([]);
    expect(voiValmistua(tarkasta(t, ctx()))).toBe(true);
  });

  it('EITASMAA (block) when debet != kredit', () => {
    const t = tosite({
      viennit: [vienti({ tili: 1900, debet: c(10000) }), vienti({ tili: 3000, kredit: c(9000) })],
    });
    expect(codes(t)).toContain('EITASMAA');
    expect(voiValmistua(tarkasta(t, ctx()))).toBe(false);
  });

  it('EITASMAA is exempted for TILINAVAUS', () => {
    const t = tosite({
      tyyppi: TositeTyyppi.TILINAVAUS,
      viennit: [vienti({ tili: 1900, debet: c(10000) })],
    });
    expect(codes(t)).not.toContain('EITASMAA');
  });

  it('EITASMAAPVM (warn only) when a single posting date is unbalanced but the voucher nets to zero', () => {
    const t = tosite({
      viennit: [
        vienti({ tili: 1900, debet: c(10000), pvm: '2026-06-01' }),
        vienti({ tili: 3000, kredit: c(10000), pvm: '2026-06-02' }),
      ],
    });
    const v = tarkasta(t, ctx());
    expect(v.map((x) => x.code)).toEqual(['EITASMAAPVM']);
    expect(v[0]?.severity).toBe('warn');
    expect(voiValmistua(v)).toBe(true); // EITASMAAPVM does not block finalize
  });

  it('EIAVOINTAKUTTA (block) when pvm is outside the fiscal year', () => {
    expect(codes(tosite({ pvm: '2025-12-31', viennit: [vienti({ debet: c(100) })] }))).toContain(
      'EIAVOINTAKUTTA',
    );
  });

  it('PVMLUKITTU (block) when pvm <= tilitPaatetty', () => {
    const x = ctx({ tilitPaatetty: '2026-06-30' });
    expect(codes(tosite({ pvm: '2026-06-15', viennit: [vienti({ debet: c(100) })] }), x)).toContain(
      'PVMLUKITTU',
    );
  });

  it('PVMPUUTTUU (block) when the voucher date is invalid', () => {
    expect(codes(tosite({ pvm: '', viennit: [vienti({ debet: c(100) })] }))).toContain(
      'PVMPUUTTUU',
    );
  });

  it('TILIPUUTTUU (block) when an amount sits on an unknown account', () => {
    const t = tosite({
      viennit: [vienti({ tili: 9999, debet: c(100) }), vienti({ tili: 3000, kredit: c(100) })],
    });
    expect(codes(t)).toContain('TILIPUUTTUU');
  });

  it('ALVITON_ALVKIRJAUS (confirm) when a non-VAT book carries a VAT entry', () => {
    const x = ctx({ onkoAlvVelvollinen: () => false });
    const t = tosite({
      viennit: [
        vienti({ tili: 1900, debet: c(10000) }),
        vienti({ tili: 3000, kredit: c(10000), alvProsentti: 24 }),
      ],
    });
    const v = tarkasta(t, x);
    expect(v.map((y) => y.code)).toContain('ALVITON_ALVKIRJAUS');
    expect(v.find((y) => y.code === 'ALVITON_ALVKIRJAUS')?.severity).toBe('confirm');
    expect(voiValmistua(v)).toBe(true); // confirm does not block the finalize rule itself
  });

  it('ERA_ILMAN_ERITTELYA (confirm) when an era sits on a non-erittely account', () => {
    const t = tosite({
      viennit: [
        vienti({ tili: 1900, debet: c(10000), era: 7 }),
        vienti({ tili: 3000, kredit: c(10000) }),
      ],
    });
    expect(codes(t)).toContain('ERA_ILMAN_ERITTELYA');
  });

  it('no ERA_ILMAN_ERITTELYA when the era id is 0 (matches C++ eraId() treating 0 as no era)', () => {
    const t = tosite({
      viennit: [
        vienti({ tili: 1900, debet: c(10000), era: 0 }),
        vienti({ tili: 3000, kredit: c(10000) }),
      ],
    });
    expect(codes(t)).not.toContain('ERA_ILMAN_ERITTELYA');
  });

  it('no ERA_ILMAN_ERITTELYA when the era sits on an erittely account', () => {
    const t = tosite({
      viennit: [
        vienti({ tili: 1700, debet: c(10000), era: 7 }),
        vienti({ tili: 3000, kredit: c(10000) }),
      ],
    });
    expect(codes(t)).not.toContain('ERA_ILMAN_ERITTELYA');
  });

  it('date checks also apply to every posting date', () => {
    const t = tosite({
      viennit: [
        vienti({ tili: 1900, debet: c(100), pvm: '2027-01-01' }),
        vienti({ tili: 3000, kredit: c(100), pvm: '2027-01-01' }),
      ],
    });
    expect(codes(t)).toEqual(['EIAVOINTAKUTTA']);
    const lukittu = tosite({
      viennit: [
        vienti({ tili: 1900, debet: c(100), pvm: '2026-03-01' }),
        vienti({ tili: 3000, kredit: c(100), pvm: '2026-03-01' }),
      ],
    });
    expect(codes(lukittu, ctx({ tilitPaatetty: '2026-03-31' }))).toEqual(['PVMLUKITTU']);
    const virheellinen = tosite({
      viennit: [
        vienti({ tili: 1900, debet: c(100), pvm: '2026-02-30' }),
        vienti({ tili: 3000, kredit: c(100), pvm: '2026-02-30' }),
      ],
    });
    expect(codes(virheellinen)).toEqual(['PVMPUUTTUU']);
  });

  it('the range check runs even for an invalid date', () => {
    // '' sorts before kausiAlkaa, so it is both missing and outside the period.
    expect(codes(tosite({ pvm: '' }))).toEqual(['PVMPUUTTUU', 'EIAVOINTAKUTTA']);
    // An invalid date inside the string range can still hit the lock.
    expect(codes(tosite({ pvm: '2026-02-30' }), ctx({ tilitPaatetty: '2026-06-30' }))).toEqual([
      'PVMPUUTTUU',
      'PVMLUKITTU',
    ]);
  });

  it('PVMLUKITTU is not reported for a date outside the period, and the lock boundary is inclusive', () => {
    const x = ctx({ tilitPaatetty: '2026-06-30' });
    expect(codes(tosite({ pvm: '2025-12-31' }), x)).toEqual(['EIAVOINTAKUTTA']);
    expect(codes(tosite({ pvm: '2026-06-30' }), x)).toEqual(['PVMLUKITTU']);
    expect(codes(tosite({ pvm: '2026-07-01' }), x)).toEqual([]);
  });

  it('TILIPUUTTUU ignores zero-amount postings on unknown accounts', () => {
    const t = tosite({ viennit: [vienti({ tili: 9999 })] });
    expect(codes(t)).toEqual([]);
  });

  it('PVMALV (block) for a VAT-coded posting in a reported period, except on ALVLASKELMA', () => {
    const x = ctx({ onkoAlvIlmoitettu: (pvm) => pvm <= '2026-06-30' });
    const viennit = [
      vienti({ tili: 1900, debet: c(12400) }),
      vienti({ tili: 3000, kredit: c(12400), alvKoodi: 1, alvProsentti: 24 }),
    ];
    const v = tarkasta(tosite({ viennit }), x);
    expect(v.map((y) => y.code)).toEqual(['PVMALV']);
    expect(v[0]?.severity).toBe('block');
    expect(codes(tosite({ tyyppi: TositeTyyppi.ALVLASKELMA, viennit }), x)).toEqual([]);
    // Uses the posting date, not the voucher date.
    const myohemmin = viennit.map((y) => ({ ...y, pvm: '2026-07-01' }));
    expect(codes(tosite({ viennit: myohemmin }), x)).toEqual([]);
  });

  it('ALVITON_ALVKIRJAUS also fires for a VAT code with a zero rate', () => {
    const x = ctx({ onkoAlvVelvollinen: () => false });
    const t = tosite({
      viennit: [
        vienti({ tili: 1900, debet: c(100) }),
        vienti({ tili: 3000, kredit: c(100), alvKoodi: 1 }),
      ],
    });
    expect(codes(t, x)).toEqual(['ALVITON_ALVKIRJAUS']);
    expect(codes(t)).toEqual([]); // VAT-registered book: fine
  });

  it('no ERA_ILMAN_ERITTELYA on cash-basis VAT holding accounts or unknown accounts', () => {
    const kartta = lataaKartta([
      { numero: 1900, tyyppi: 'ARP', nimi: { fi: 'Pankkitili' } },
      { numero: 1764, tyyppi: 'ALM', nimi: { fi: 'Kohdentamaton ostojen alv' } },
      { numero: 2944, tyyppi: 'BLM', nimi: { fi: 'Kohdentamaton myynnin alv' } },
    ]);
    const t = tosite({
      viennit: [
        vienti({ tili: 1764, debet: c(100), era: 3 }),
        vienti({ tili: 2944, kredit: c(100), era: 4 }),
        vienti({ tili: 8888, era: 5 }),
      ],
    });
    expect(codes(t, ctx({ chart: kartta }))).toEqual([]);
  });

  it('ERA_ILMAN_ERITTELYA uses the first chart entry with the posting account number', () => {
    const kartta = lataaKartta([
      { numero: 1800, tyyppi: 'AS', nimi: { fi: 'Ensimmäinen' } },
      { numero: 1800, tyyppi: 'AS', nimi: { fi: 'Toinen' }, erittely: 1 },
      { numero: 3000, tyyppi: 'CL', nimi: { fi: 'Myynti' } },
    ]);
    const t = tosite({
      viennit: [
        vienti({ tili: 1800, debet: c(100), era: 2 }),
        vienti({ tili: 3000, kredit: c(100) }),
      ],
    });
    expect(codes(t, ctx({ chart: kartta }))).toEqual(['ERA_ILMAN_ERITTELYA']);
  });

  it('EITASMAAPVM is not exempted for TILINAVAUS', () => {
    const t = tosite({
      tyyppi: TositeTyyppi.TILINAVAUS,
      viennit: [vienti({ tili: 1900, debet: c(10000) })],
    });
    expect(codes(t)).toEqual(['EITASMAAPVM']);
  });

  it('emits each code once, in the fixed order, with the table severities', () => {
    const x = ctx({ onkoAlvVelvollinen: () => false, tilitPaatetty: '2026-12-31' });
    const t = tosite({
      pvm: '2026-06-01',
      viennit: [
        vienti({ tili: 9999, debet: c(100), era: 1, alvProsentti: 24 }),
        vienti({ tili: 9998, debet: c(100), pvm: '2026-06-02' }),
        vienti({ tili: 1900, kredit: c(50), era: 1, pvm: '2026-06-02' }),
      ],
    });
    expect(tarkasta(t, x)).toEqual([
      { code: 'PVMLUKITTU', severity: 'block' },
      { code: 'TILIPUUTTUU', severity: 'block' },
      { code: 'EITASMAA', severity: 'block' },
      { code: 'EITASMAAPVM', severity: 'warn' },
      { code: 'ALVITON_ALVKIRJAUS', severity: 'confirm' },
      { code: 'ERA_ILMAN_ERITTELYA', severity: 'confirm' },
    ]);
  });
});

describe('SUMMAVIRHE: vain tarkat kokonaiset sentit', () => {
  const pari = (n: number) =>
    tosite({
      viennit: [vienti({ debet: c(n) }), vienti({ tili: 3000, kredit: c(n) })],
    });

  it.each([Number.POSITIVE_INFINITY, Number.NaN, 0.5, 2 ** 53])('%s estää kirjauksen', (n) => {
    const rikkeet = tarkasta(pari(n), ctx());
    expect(rikkeet.map((r) => r.code)).toContain('SUMMAVIRHE');
    expect(voiValmistua(rikkeet)).toBe(false);
  });

  it('epätarkaksi kasvava yhteissumma estää kirjauksen', () => {
    const n = Number.MAX_SAFE_INTEGER;
    const t = pari(n);
    t.viennit.push(...pari(n).viennit);
    expect(tarkasta(t, ctx()).map((r) => r.code)).toContain('SUMMAVIRHE');
  });

  it('negatiivinen vienti ja suurin tarkka summa kelpaavat', () => {
    expect(tarkasta(pari(-100), ctx())).toEqual([]);
    expect(tarkasta(pari(Number.MAX_SAFE_INTEGER), ctx())).toEqual([]);
  });
});
