import { describe, expect, it } from 'vitest';
import { PERUSTILIT, oletusAsetukset, oletusTilit, pienyrittajanPiilotilit } from './index.js';

const lehdet = new Set(
  oletusTilit.filter((t) => !String(t.tyyppi).startsWith('H')).map((t) => Number(t.numero)),
);

describe('pienyrittäjän perustilit', () => {
  it('kaikki kartan roolitilit, joita pienyrittäjä tarvitsee, pysyvät näkyvissä', () => {
    for (const avain of [
      'OletusMyyntitili',
      'OletusMenotili',
      'LaskuSaatavatili',
      'LaskuKateistili',
      'Ostovelkatili',
      'AlvVelkatili',
      'Tuloveroennakkotili',
    ]) {
      expect(PERUSTILIT.pienyrittaja, avain).toContain(Number(oletusAsetukset[avain]));
    }
  });

  it('piilottaa kaikki muut lehtitilit, ei otsikoita', () => {
    const piilossa = pienyrittajanPiilotilit(oletusTilit).split(',').map(Number);
    expect(piilossa.length + PERUSTILIT.pienyrittaja.length).toBe(lehdet.size);
    for (const n of PERUSTILIT.pienyrittaja) expect(piilossa).not.toContain(n);
    for (const n of piilossa) expect(lehdet.has(n), `tili ${n}`).toBe(true);
    expect(piilossa).toEqual([...piilossa].sort((a, b) => a - b));
  });
});

describe('oletusAsetusRivit', () => {
  it('tallentaa monimutkaiset arvot JSONina ja raporttipohjat omille avaimilleen', async () => {
    const { oletusAsetusRivit, oletusRaportit } = await import('./index.js');
    const rivit = oletusAsetusRivit();
    expect(JSON.parse(rivit.muodot ?? '')).toEqual(oletusAsetukset.muodot);
    expect(rivit.OletusMyyntitili).toBe(oletusAsetukset.OletusMyyntitili);
    for (const avain of Object.keys(oletusRaportit)) {
      expect(JSON.parse(rivit[avain] ?? '')).toEqual(oletusRaportit[avain]);
    }
  });
});
