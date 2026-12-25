// Mac App Store -koonnin asetukset ja viimeistely (`pnpm paketoi:mas`, ks. macos/README.md).
//
// Tavallinen `pnpm paketoi` (suoraan ladattava darwin-koonti) ei käytä tätä tiedostoa lainkaan.
// Puhtaat funktiot (lueMasAsetukset, masInfoLisaykset, oikeudetTiimille) testataan
// src/macAppStore.test.ts:ssä; viimeisteleMas ajaa plutilin, codesignin ja productbuildin.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const macosKansio = join(dirname(fileURLToPath(import.meta.url)), '..', 'macos');

// MAS-koonnin tunniste vastaa domainia penni.pro. Suoraan ladattava koonti pitää toistaiseksi
// vanhan fi.penni.desktopin (paketoi.mjs), joten molemmat voivat olla asennettuina rinnakkain.
export const BUNDLE_ID = 'pro.penni.desktop';
export const OIKEUDET_PAA = join(macosKansio, 'entitlements.mas.plist');
export const OIKEUDET_PERIYTYVA = join(macosKansio, 'entitlements.mas.inherit.plist');
export const OIKEUDET_KIRJAUTUMISAPURI = join(macosKansio, 'entitlements.mas.loginhelper.plist');

/** Oikeustiedosto paketin tiedostolle: pääsovellus, kirjautumisapuri tai periytyvä. */
export function oikeudetTiedostolle(polku, app, paaOikeudet) {
  if (polku === app) return paaOikeudet;
  if (polku.startsWith(`${app}/Contents/Library/LoginItems/`)) return OIKEUDET_KIRJAUTUMISAPURI;
  return OIKEUDET_PERIYTYVA;
}

const TIIMI = /^[A-Z0-9]{10}$/;
const VERSIO = /^\d+\.\d+(\.\d+)?$/;
const KOONTI = /^\d+(\.\d+){0,2}$/;
const ARKKITEHTUURIT = ['arm64', 'x64', 'universal'];

/** Allekirjoitukseen tarvittavat ympäristömuuttujat; joko kaikki tai ei yhtään. */
export const ALLEKIRJOITUS_MUUTTUJAT = [
  'PENNI_TEAM_ID',
  'PENNI_MAS_IDENTITEETTI',
  'PENNI_MAS_ASENNIN_IDENTITEETTI',
  'PENNI_MAS_PROFIILI',
];

/**
 * Electronin oletus-Info.plist julistaa kameran, mikrofonin ja Bluetoothin käyttötarkoitukset
 * geneerisillä englanninkielisillä teksteillä. Penni ei käytä niitä (eikä MAS-hiekkalaatikko
 * edes salli niitä ilman device-oikeuksia), ja App Review kyselee käyttämättömistä ja
 * epämääräisistä käyttötarkoitusteksteistä — poistetaan ne MAS-koonnista.
 */
export const POISTETTAVAT_INFO_AVAIMET = [
  'NSCameraUsageDescription',
  'NSMicrophoneUsageDescription',
  'NSBluetoothAlwaysUsageDescription',
  'NSBluetoothPeripheralUsageDescription',
];

/**
 * Lue MAS-koonnin asetukset ympäristöstä. Heittää selkeän virheen puutteellisista tai
 * kelvottomista arvoista; allekirjoittamaton koonti (ei yhtään allekirjoitusmuuttujaa) on
 * sallittu paketin rakenteen ja Info.plistin tarkasteluun.
 */
export function lueMasAsetukset(env, pakettiVersio) {
  const arch = env.PENNI_MAS_ARCH ?? 'arm64';
  if (!ARKKITEHTUURIT.includes(arch))
    throw new Error(`PENNI_MAS_ARCH=${arch} ei kelpaa (${ARKKITEHTUURIT.join(', ')}).`);

  const annetut = ALLEKIRJOITUS_MUUTTUJAT.filter((nimi) => env[nimi]);
  if (annetut.length > 0 && annetut.length < ALLEKIRJOITUS_MUUTTUJAT.length) {
    const puuttuvat = ALLEKIRJOITUS_MUUTTUJAT.filter((nimi) => !env[nimi]);
    throw new Error(`MAS-allekirjoituksesta puuttuu: ${puuttuvat.join(', ')}.`);
  }
  const allekirjoitus =
    annetut.length === 0
      ? null
      : {
          teamId: env.PENNI_TEAM_ID,
          identiteetti: env.PENNI_MAS_IDENTITEETTI,
          asenninIdentiteetti: env.PENNI_MAS_ASENNIN_IDENTITEETTI,
          profiili: env.PENNI_MAS_PROFIILI,
        };
  if (allekirjoitus && !TIIMI.test(allekirjoitus.teamId))
    throw new Error(`PENNI_TEAM_ID=${allekirjoitus.teamId} ei ole 10-merkkinen Team ID.`);

  // App Store Connect hylkää 0.0.0:n ja vaatii jokaiselle lähetykselle kasvavan koontinumeron.
  // Versio tulee oletuksena package.jsonista (PENNI_VERSIO ohittaa); koontinumero vaaditaan
  // allekirjoitetulle koonnille aina erikseen.
  const versio = env.PENNI_VERSIO ?? pakettiVersio;
  const koonti = env.PENNI_KOONTI ?? (allekirjoitus ? undefined : versio);
  if (!versio || !VERSIO.test(versio) || (allekirjoitus && versio === '0.0.0'))
    throw new Error(`PENNI_VERSIO puuttuu tai ei kelpaa (esim. 1.0.0): ${versio}`);
  if (!koonti || !KOONTI.test(koonti))
    throw new Error(`PENNI_KOONTI puuttuu tai ei kelpaa (kasvava luku, esim. 1): ${koonti}`);

  return { arch, versio, koonti, allekirjoitus };
}

/** MAS-koonnin lisäykset @electron/packagerin extendInfoon (tavallisen koonnin avainten päälle). */
export function masInfoLisaykset(teamId) {
  return {
    LSApplicationCategoryType: 'public.app-category.finance',
    // Vain käyttöjärjestelmän HTTPS (mallin lataus); ei omaa salausta → vientivalvonnasta vapaa.
    ITSAppUsesNonExemptEncryption: false,
    NSHumanReadableCopyright: '© 2026 Olli Pikkarainen. AGPL-3.0-or-later.',
    // Electronin oletus sallii ATS:n ohi kaiken; Penni tarvitsee vain silmukkaosoitteen.
    NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
    ...(teamId ? { ElectronTeamID: teamId } : {}),
  };
}

/** Pääsovelluksen oikeustiedoston sisältö Team ID:llä täydennettynä. */
export function oikeudetTiimille(pohja, teamId) {
  if (!pohja.includes('__TEAM_ID__')) throw new Error('Oikeuspohjasta puuttuu __TEAM_ID__.');
  return pohja.replaceAll('__TEAM_ID__', teamId);
}

/**
 * Poista käyttämättömät käyttötarkoitustekstit, allekirjoita (Apple Distribution +
 * provisiointiprofiili) ja paketoi App Store Connectiin ladattavaksi .pkg:ksi (Mac Installer
 * Distribution). Ilman allekirjoitusasetuksia vain Info.plist siistitään.
 */
export async function viimeisteleMas(sovellusKansio, asetukset) {
  const app = join(sovellusKansio, 'Penni.app');
  const infoPlist = join(app, 'Contents', 'Info.plist');
  for (const avain of POISTETTAVAT_INFO_AVAIMET) {
    execFileSync('plutil', ['-remove', avain, infoPlist], { stdio: 'ignore' });
  }
  const { allekirjoitus } = asetukset;
  if (!allekirjoitus) {
    console.warn(
      `MAS-koonti jäi allekirjoittamatta (${ALLEKIRJOITUS_MUUTTUJAT.join(', ')} puuttuvat): ${app}
Allekirjoittamaton MAS-koonti on vain tarkasteltavaksi; se ei kelpaa App Store Connectiin.`,
    );
    return { app, pkg: null };
  }
  if (!existsSync(allekirjoitus.profiili))
    throw new Error(`Provisiointiprofiilia ei löydy: ${allekirjoitus.profiili}`);

  const valiaikainen = mkdtempSync(join(tmpdir(), 'penni-mas-oikeudet-'));
  const paaOikeudet = join(valiaikainen, 'entitlements.mas.plist');
  writeFileSync(
    paaOikeudet,
    oikeudetTiimille(readFileSync(OIKEUDET_PAA, 'utf8'), allekirjoitus.teamId),
  );

  // @electron/osx-sign on kiinnitetty samaan versioon, jota @electron/packager itse käyttää.
  // Ladataan vasta tarvittaessa: allekirjoittamaton tarkastelukoonti ei tarvitse sitä.
  const { signAsync, flatAsync } = await import('@electron/osx-sign');
  await signAsync({
    app,
    platform: 'mas',
    type: 'distribution',
    identity: allekirjoitus.identiteetti,
    provisioningProfile: allekirjoitus.profiili,
    optionsForFile: (polku) => ({
      // MAS ei vaadi hardened runtimea; ilman sitä V8:n JIT ei tarvitse allow-jit-poikkeusta.
      hardenedRuntime: false,
      entitlements: oikeudetTiedostolle(polku, app, paaOikeudet),
    }),
  });
  const pkg = join(sovellusKansio, `Penni-${asetukset.versio}-${asetukset.koonti}.pkg`);
  await flatAsync({
    app,
    platform: 'mas',
    identity: allekirjoitus.asenninIdentiteetti,
    install: '/Applications',
    pkg,
  });
  return { app, pkg };
}
