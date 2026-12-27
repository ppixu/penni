import { describe, expect, it } from 'vitest';
import {
  WireAsetuksetPatchSchema,
  WireInitSchema,
  WireMyyntilaskuSyoteSchema,
  WireOstolaskuSyoteSchema,
  WireSaldotSchema,
  WireTiliSchema,
  WireTilikausiSchema,
  WireTositeSchema,
  WireTositeSyoteSchema,
  WireVientiSchema,
} from './wire.js';

describe('WireVientiSchema', () => {
  it('accepts a money-string vienti with nested era and extra keys', () => {
    const r = WireVientiSchema.safeParse({
      tili: 4000,
      pvm: '2026-03-15',
      debet: '100.00',
      alvkoodi: 9,
      alvprosentti: '25.50',
      era: { id: 42 },
      aalv: '+-', // unknown legacy key -> passthrough
    });
    expect(r.success).toBe(true);
  });
  it('accepts raw-number money too', () => {
    expect(
      WireVientiSchema.safeParse({ tili: 1900, pvm: '2026-03-15', kredit: 125.5 }).success,
    ).toBe(true);
  });
  it('rejects a vienti with no account', () => {
    expect(WireVientiSchema.safeParse({ pvm: '2026-03-15', debet: '1.00' }).success).toBe(false);
  });
});

describe('WireTositeSchema', () => {
  it('requires pvm + viennit array', () => {
    expect(
      WireTositeSchema.safeParse({
        pvm: '2026-03-15',
        tila: 100,
        viennit: [{ tili: 1900, pvm: '2026-03-15', debet: '1.00' }],
      }).success,
    ).toBe(true);
    expect(WireTositeSchema.safeParse({ tila: 100 }).success).toBe(false);
  });
});

describe('WireTositeSyoteSchema (write body)', () => {
  it('accepts a create body that omits tila', () => {
    expect(
      WireTositeSyoteSchema.safeParse({
        pvm: '2026-03-15',
        viennit: [{ tili: 1900, pvm: '2026-03-15', debet: '1.00' }],
      }).success,
    ).toBe(true);
  });
  it('still accepts a body with tila present', () => {
    expect(
      WireTositeSyoteSchema.safeParse({ pvm: '2026-03-15', tila: 100, viennit: [] }).success,
    ).toBe(true);
  });
});

describe('WireTiliSchema', () => {
  it('accepts a heading body without tyyppi (nimi only)', () => {
    expect(
      WireTiliSchema.safeParse({ numero: 100, nimi: { fi: 'PYSYVÄT VASTAAVAT' } }).success,
    ).toBe(true);
  });
  it('still accepts a full account body', () => {
    expect(
      WireTiliSchema.safeParse({ numero: 1900, tyyppi: 'ARP', nimi: { fi: 'Pankki' } }).success,
    ).toBe(true);
  });
});

describe('WireSaldotSchema', () => {
  it('is a record of account -> string|number', () => {
    expect(WireSaldotSchema.safeParse({ '1900': '1500.00', '3999': 3450 }).success).toBe(true);
  });
});

describe('WireAsetuksetPatchSchema', () => {
  it('allows null values (delete) and string values', () => {
    expect(WireAsetuksetPatchSchema.safeParse({ Nimi: 'Oy', Vanha: null }).success).toBe(true);
  });
});

describe('WireInitSchema / WireTilikausiSchema', () => {
  it('validate the init bundle and a fiscal year', () => {
    expect(
      WireTilikausiSchema.safeParse({ alkaa: '2025-01-01', loppuu: '2025-12-31' }).success,
    ).toBe(true);
    expect(
      WireInitSchema.safeParse({
        asetukset: { Nimi: 'Oy' },
        tilit: [{ numero: 1900, tyyppi: 'ARP', nimi: { fi: 'Pankki' } }],
        tilikaudet: [{ alkaa: '2025-01-01', loppuu: '2025-12-31' }],
        tositesarjat: [''],
        kohdennukset: [],
        kierrot: [],
      }).success,
    ).toBe(true);
  });
});

describe('pyyntöjen rajat', () => {
  const vienti = { tili: 1900, pvm: '2026-03-15' };
  const tosite = (v: object) => ({ pvm: '2026-03-15', viennit: [{ ...vienti, ...v }] });
  const rivi = { myyntikpl: 1, ahinta: 10 };
  const lasku = (r: object) => ({ pvm: '2026-03-15', rivit: [{ ...rivi, ...r }] });

  it.each([
    { debet: '-12.50' },
    { debet: '', alvprosentti: '25.50' },
    { kredit: 125.5, alvprosentti: 0 },
    { debet: '90071992547409.91' },
  ])('viennin syöte %j kelpaa', (v) => {
    expect(WireTositeSyoteSchema.safeParse(tosite(v)).success).toBe(true);
  });

  it.each([
    { debet: 'Infinity' },
    { debet: '9'.repeat(400) },
    { kredit: 1e308 },
    { debet: 'abc' },
    { alvprosentti: 1e300 },
    { alvprosentti: '-50' },
    { alvprosentti: 'NaN' },
  ])('viennin syöte %j hylätään, mutta vastauksessa se saa olla', (v) => {
    expect(WireTositeSyoteSchema.safeParse(tosite(v)).success).toBe(false);
    expect(WireVientiSchema.safeParse({ ...vienti, ...v }).success).toBe(true);
  });

  it.each([{ myyntikpl: -2 }, { ahinta: -10 }, { aleprosentti: 100, alvprosentti: 25.5 }])(
    'laskurivi %j kelpaa',
    (r) => {
      expect(WireMyyntilaskuSyoteSchema.safeParse(lasku(r)).success).toBe(true);
    },
  );

  it.each([
    { myyntikpl: 1e308 },
    { ahinta: 1e308 },
    { aleprosentti: 200 },
    { euroalennus: 1e12 },
    { alvprosentti: 1e300 },
    { alvprosentti: -50 },
  ])('laskurivi %j hylätään', (r) => {
    expect(WireMyyntilaskuSyoteSchema.safeParse(lasku(r)).success).toBe(false);
    expect(WireOstolaskuSyoteSchema.safeParse(lasku(r)).success).toBe(false);
  });

  it('tiliotteen saldot ja muistutuksen summat rajataan pyynnössä, vastauksessa ei', () => {
    const tiliote = { tili: 1900, alkupvm: '2026-03-01', loppupvm: '2026-03-31' };
    const muistutus = { korkoalkaa: '2026-03-01', korkoloppuu: '2026-03-31', viivkorko: 8 };
    const kelpaa = (lisa: object) =>
      WireTositeSyoteSchema.safeParse({ ...tosite({}), ...lisa }).success;

    expect(kelpaa({ tiliote: { ...tiliote, alkusaldo: '-10.00', loppusaldo: '5.00' } })).toBe(true);
    expect(kelpaa({ muistutus: { ...muistutus, maksu: '5.00', korko: '0.45' } })).toBe(true);
    const liikaa = '9'.repeat(30);
    for (const lisa of [
      { tiliote: { ...tiliote, alkusaldo: liikaa } },
      { tiliote: { ...tiliote, loppusaldo: liikaa } },
      { muistutus: { ...muistutus, maksu: liikaa } },
      { muistutus: { ...muistutus, korko: liikaa } },
      { muistutus: { ...muistutus, aiempiSaldo: 1e300 } },
    ]) {
      expect(kelpaa(lisa), JSON.stringify(lisa)).toBe(false);
      expect(WireTositeSchema.safeParse({ ...tosite({}), tila: 100, ...lisa }).success).toBe(true);
    }
  });

  it('tila ja maksutapa ovat kokonaislukuja', () => {
    expect(WireTositeSyoteSchema.safeParse({ ...tosite({}), tila: 100.5 }).success).toBe(false);
    expect(WireMyyntilaskuSyoteSchema.safeParse({ ...lasku({}), maksutapa: 99 }).success).toBe(
      false,
    );
  });
});
