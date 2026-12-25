import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ALLEKIRJOITUS_MUUTTUJAT,
  OIKEUDET_KIRJAUTUMISAPURI,
  OIKEUDET_PAA,
  OIKEUDET_PERIYTYVA,
  lueMasAsetukset,
  masInfoLisaykset,
  oikeudetTiedostolle,
  oikeudetTiimille,
} from '../scripts/macAppStore.mjs';

const ALLEKIRJOITUS = {
  PENNI_TEAM_ID: 'ABCDE12345',
  PENNI_MAS_IDENTITEETTI: 'Apple Distribution: Testi (ABCDE12345)',
  PENNI_MAS_ASENNIN_IDENTITEETTI: '3rd Party Mac Developer Installer: Testi (ABCDE12345)',
  PENNI_MAS_PROFIILI: '/ei/olemassa.provisionprofile',
};

/** Oikeustiedosto JSONina plutilin kautta: sama jäsennin kuin codesignilla. */
function oikeudet(sisalto: string): Record<string, unknown> {
  return JSON.parse(
    execFileSync('plutil', ['-convert', 'json', '-o', '-', '-'], { input: sisalto }).toString(),
  ) as Record<string, unknown>;
}

describe.runIf(process.platform === 'darwin')('MAS-oikeustiedostot', () => {
  it('pääsovellus: hiekkalaatikko ja vain Pennin tarvitsemat oikeudet', () => {
    const paa = oikeudet(oikeudetTiimille(readFileSync(OIKEUDET_PAA, 'utf8'), 'ABCDE12345'));
    expect(paa).toEqual({
      'com.apple.security.app-sandbox': true,
      'com.apple.security.application-groups': ['ABCDE12345.pro.penni.desktop'],
      'com.apple.security.network.client': true,
      'com.apple.security.network.server': true,
      'com.apple.security.files.user-selected.read-write': true,
      'com.apple.security.files.bookmarks.app-scope': true,
      'com.apple.security.print': true,
    });
  });

  it('kirjautumisapuri: hiekkalaatikko ilman periytymistä', () => {
    expect(oikeudet(readFileSync(OIKEUDET_KIRJAUTUMISAPURI, 'utf8'))).toEqual({
      'com.apple.security.app-sandbox': true,
    });
  });

  it('apuprosessit perivät hiekkalaatikon', () => {
    expect(oikeudet(readFileSync(OIKEUDET_PERIYTYVA, 'utf8'))).toEqual({
      'com.apple.security.app-sandbox': true,
      'com.apple.security.inherit': true,
    });
  });
});

describe('oikeudetTiedostolle', () => {
  const app = '/out/Penni-mas-arm64/Penni.app';
  it('pääsovellus, kirjautumisapuri ja muut erikseen', () => {
    expect(oikeudetTiedostolle(app, app, '/tmp/paa.plist')).toBe('/tmp/paa.plist');
    const apuri = `${app}/Contents/Library/LoginItems/Penni Login Helper.app`;
    expect(oikeudetTiedostolle(apuri, app, '/tmp/paa.plist')).toBe(OIKEUDET_KIRJAUTUMISAPURI);
    expect(
      oikeudetTiedostolle(`${apuri}/Contents/MacOS/Penni Login Helper`, app, '/tmp/paa.plist'),
    ).toBe(OIKEUDET_KIRJAUTUMISAPURI);
    expect(
      oikeudetTiedostolle(
        `${app}/Contents/Frameworks/Penni Helper (Renderer).app`,
        app,
        '/tmp/paa.plist',
      ),
    ).toBe(OIKEUDET_PERIYTYVA);
  });
});

describe('oikeudetTiimille', () => {
  it('heittää, jos pohjassa ei ole paikkamerkkiä', () => {
    expect(() => oikeudetTiimille('<plist/>', 'ABCDE12345')).toThrow('__TEAM_ID__');
  });
});

describe('lueMasAsetukset', () => {
  it('allekirjoittamaton tarkastelukoonti: arm64 ja package.jsonin versio', () => {
    expect(lueMasAsetukset({}, '0.0.0')).toEqual({
      arch: 'arm64',
      versio: '0.0.0',
      koonti: '0.0.0',
      allekirjoitus: null,
    });
  });

  it('versio tulee package.jsonista, ja PENNI_VERSIO ohittaa sen', () => {
    expect(lueMasAsetukset({}, '1.0.0').versio).toBe('1.0.0');
    expect(lueMasAsetukset({ PENNI_VERSIO: '1.2.3' }, '1.0.0').versio).toBe('1.2.3');
    expect(lueMasAsetukset({ ...ALLEKIRJOITUS, PENNI_KOONTI: '1' }, '1.0.0')).toMatchObject({
      versio: '1.0.0',
      koonti: '1',
    });
  });

  it('allekirjoitettu koonti ilman PENNI_KOONTIa hylätään', () => {
    expect(() => lueMasAsetukset(ALLEKIRJOITUS, '1.0.0')).toThrow('PENNI_KOONTI');
  });

  it('osittainen allekirjoitus nimeää puuttuvat muuttujat', () => {
    expect(() => lueMasAsetukset({ PENNI_TEAM_ID: 'ABCDE12345' }, '0.0.0')).toThrow(
      ALLEKIRJOITUS_MUUTTUJAT.slice(1).join(', '),
    );
  });

  it('allekirjoitettu koonti vaatii oikean version ja koontinumeron', () => {
    expect(() => lueMasAsetukset(ALLEKIRJOITUS, '0.0.0')).toThrow('PENNI_VERSIO');
    expect(() => lueMasAsetukset({ ...ALLEKIRJOITUS, PENNI_VERSIO: '0.0.0' }, '0.0.0')).toThrow(
      'PENNI_VERSIO',
    );
    expect(() => lueMasAsetukset({ ...ALLEKIRJOITUS, PENNI_VERSIO: '1.0.0' }, '0.0.0')).toThrow(
      'PENNI_KOONTI',
    );
    expect(
      lueMasAsetukset(
        { ...ALLEKIRJOITUS, PENNI_VERSIO: '1.0.0', PENNI_KOONTI: '7', PENNI_MAS_ARCH: 'universal' },
        '0.0.0',
      ),
    ).toEqual({
      arch: 'universal',
      versio: '1.0.0',
      koonti: '7',
      allekirjoitus: {
        teamId: 'ABCDE12345',
        identiteetti: ALLEKIRJOITUS.PENNI_MAS_IDENTITEETTI,
        asenninIdentiteetti: ALLEKIRJOITUS.PENNI_MAS_ASENNIN_IDENTITEETTI,
        profiili: ALLEKIRJOITUS.PENNI_MAS_PROFIILI,
      },
    });
  });

  it('hylkää kelvottoman Team ID:n ja arkkitehtuurin', () => {
    expect(() =>
      lueMasAsetukset(
        { ...ALLEKIRJOITUS, PENNI_TEAM_ID: 'lyhyt', PENNI_VERSIO: '1.0.0', PENNI_KOONTI: '1' },
        '0.0.0',
      ),
    ).toThrow('Team ID');
    expect(() => lueMasAsetukset({ PENNI_MAS_ARCH: 'ia32' }, '0.0.0')).toThrow('PENNI_MAS_ARCH');
  });
});

describe('masInfoLisaykset', () => {
  it('rahoitus-kategoria, vientivalvonta ja ElectronTeamID vain Team ID:n kanssa', () => {
    const ilman = masInfoLisaykset(undefined);
    expect(ilman).toMatchObject({
      LSApplicationCategoryType: 'public.app-category.finance',
      ITSAppUsesNonExemptEncryption: false,
    });
    expect(ilman).not.toHaveProperty('ElectronTeamID');
    expect(masInfoLisaykset('ABCDE12345')).toMatchObject({ ElectronTeamID: 'ABCDE12345' });
  });
});
