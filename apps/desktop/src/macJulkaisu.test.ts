import { describe, expect, it } from 'vitest';
import { lueJulkaisuAsetukset } from '../scripts/macJulkaisu.mjs';

describe('lueJulkaisuAsetukset', () => {
  it('oletus: Developer ID avainnipusta ja notarisointi profiililla', () => {
    expect(lueJulkaisuAsetukset({ PENNI_NOTAROINTIPROFIILI: 'penni' }, '0.9.0')).toEqual({
      versio: '0.9.0',
      identiteetti: undefined,
      adHoc: false,
      notarointiprofiili: 'penni',
    });
  });

  it('julkaisua ei tehdä vahingossa notarisoimatta', () => {
    expect(() => lueJulkaisuAsetukset({}, '0.9.0')).toThrow('PENNI_NOTAROINTIPROFIILI puuttuu');
  });

  it('ad hoc -kokeilu ei tarvitse profiilia eikä kelpaa notarisoitavaksi', () => {
    const env = { PENNI_DEVID_IDENTITEETTI: '-' };
    expect(lueJulkaisuAsetukset(env, '0.9.0').adHoc).toBe(true);
    expect(() =>
      lueJulkaisuAsetukset({ ...env, PENNI_NOTAROINTIPROFIILI: 'penni' }, '0.9.0'),
    ).toThrow('ei voi notarisoida');
  });

  it('versio: ympäristö ohittaa paketin, kelvoton hylätään', () => {
    const env = { PENNI_NOTAROINTIPROFIILI: 'penni' };
    expect(lueJulkaisuAsetukset({ ...env, PENNI_VERSIO: '0.9.1' }, '0.9.0').versio).toBe('0.9.1');
    for (const versio of ['0.0.0', '1.0', 'beta', undefined])
      expect(() => lueJulkaisuAsetukset(env, versio)).toThrow('PENNI_VERSIO');
  });
});
