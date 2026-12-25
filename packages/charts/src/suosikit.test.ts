import { describe, expect, it } from 'vitest';
import { PERUSTILIT, oletusAsetukset, oletusSuosikit } from './index.js';

describe('oletusSuosikit', () => {
  it('jokainen suosikki kuuluu pienyrittäjän perustileihin (ei ole piilossa)', () => {
    for (const muoto of ['tmi', 'oy', 'ay'])
      for (const alv of [true, false])
        for (const n of oletusSuosikit(muoto, alv))
          expect(PERUSTILIT.pienyrittaja, `tili ${n}`).toContain(n);
  });

  it('pankki, myynti ja ostot aina; ALV-tilit vain arvonlisäverovelvolliselle', () => {
    const perus = [oletusAsetukset.OletusMyyntitili, oletusAsetukset.OletusMenotili].map(Number);
    for (const muoto of ['tmi', 'oy']) {
      expect(oletusSuosikit(muoto, false)).toEqual(expect.arrayContaining(perus));
      const alv = Number(oletusAsetukset.AlvVelkatili);
      expect(oletusSuosikit(muoto, true)).toContain(alv);
      expect(oletusSuosikit(muoto, false)).not.toContain(alv);
    }
  });

  it('toiminimelle yksityistilit, yhtiölle oma-aloitteisten verojen velka', () => {
    expect(oletusSuosikit('tmi', false)).toEqual(
      expect.arrayContaining([...PERUSTILIT.suosikit.toiminimi]),
    );
    expect(oletusSuosikit('oy', false)).toContain(Number(oletusAsetukset.VeroOmaverotili));
    expect(oletusSuosikit('oy', false)).not.toContain(PERUSTILIT.suosikit.toiminimi[0]);
  });

  it('nousevassa järjestyksessä ilman toistoja', () => {
    const tilit = oletusSuosikit('tmi', true);
    expect(tilit).toEqual([...tilit].sort((a, b) => a - b));
    expect(new Set(tilit).size).toBe(tilit.length);
  });
});
