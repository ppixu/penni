// Suoraan ladattavan macOS-julkaisun viimeistely (`pnpm paketoi:julkaisu`, ks. macos/README.md):
// Developer ID -allekirjoitus, notarisointi ja .dmg. Puhdas lueJulkaisuAsetukset testataan
// src/macJulkaisu.test.ts:ssä; viimeisteleJulkaisu ajaa codesignin, notarytoolin ja hdiutilin.

import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { POISTETTAVAT_INFO_AVAIMET } from './macAppStore.mjs';

const OIKEUDET = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'macos',
  'entitlements.julkaisu.plist',
);
const VERSIO = /^\d+\.\d+\.\d+$/;
/** codesignin ad hoc -identiteetti: paketin rakenteen kokeiluun, ei jaettavaksi. */
const AD_HOC = '-';

/**
 * Julkaisun asetukset ympäristöstä. Notarisoinnin tunnukset eivät kulje ympäristössä: ne
 * tallennetaan kerran avainnippuun (`xcrun notarytool store-credentials`), ja tänne annetaan vain
 * profiilin nimi.
 */
export function lueJulkaisuAsetukset(env, pakettiVersio) {
  const versio = env.PENNI_VERSIO ?? pakettiVersio;
  if (!versio || !VERSIO.test(versio) || versio === '0.0.0')
    throw new Error(`PENNI_VERSIO puuttuu tai ei kelpaa (esim. 0.9.0): ${versio}`);

  const identiteetti = env.PENNI_DEVID_IDENTITEETTI || undefined;
  const adHoc = identiteetti === AD_HOC;
  const notarointiprofiili = env.PENNI_NOTAROINTIPROFIILI || undefined;
  if (adHoc && notarointiprofiili)
    throw new Error('Ad hoc -allekirjoitettua koontia ei voi notarisoida.');
  if (!adHoc && !notarointiprofiili)
    throw new Error(
      'PENNI_NOTAROINTIPROFIILI puuttuu: tallenna tunnukset avainnippuun komennolla `xcrun notarytool store-credentials` ja anna profiilin nimi. Rakennetta voi kokeilla ilman tunnuksia: PENNI_DEVID_IDENTITEETTI=-',
    );
  return { versio, identiteetti, adHoc, notarointiprofiili };
}

function aja(komento, argumentit) {
  execFileSync(komento, argumentit, { stdio: 'inherit' });
}

/** Lähetä Applelle ja liitä hyväksyntä tiedostoon. notarytool palaa virheellä, jos hylättiin. */
function notarisoi(lahetettava, liitettava, profiili) {
  aja('xcrun', ['notarytool', 'submit', lahetettava, '--keychain-profile', profiili, '--wait']);
  aja('xcrun', ['stapler', 'staple', liitettava]);
}

/**
 * Allekirjoita ja notarisoi Penni.app ja tee siitä .dmg. Sekä sovellus että levykuva saavat oman
 * hyväksyntänsä, jotta asennettu sovellus avautuu myös ilman verkkoyhteyttä.
 */
export async function viimeisteleJulkaisu(sovellusKansio, asetukset, arch) {
  const { versio, identiteetti, adHoc, notarointiprofiili } = asetukset;
  const app = join(sovellusKansio, 'Penni.app');
  const infoPlist = join(app, 'Contents', 'Info.plist');
  for (const avain of POISTETTAVAT_INFO_AVAIMET) {
    execFileSync('plutil', ['-remove', avain, infoPlist], { stdio: 'ignore' });
  }

  const { signAsync } = await import('@electron/osx-sign');
  await signAsync({
    app,
    platform: 'darwin',
    type: 'distribution',
    identity: identiteetti,
    identityValidation: !adHoc,
    preAutoEntitlements: false,
    preEmbedProvisioningProfile: false,
    // Ad hoc -allekirjoituksella ei ole tiimiä, joten hardened runtimen kirjastotarkistus estäisi
    // sovellusta lataamasta omaa Electron-kehystään.
    optionsForFile: () => ({ hardenedRuntime: !adHoc, entitlements: OIKEUDET }),
  });
  aja('codesign', ['--verify', '--deep', '--strict', app]);

  const valiaikainen = mkdtempSync(join(tmpdir(), 'penni-julkaisu-'));
  try {
    if (notarointiprofiili) {
      const zip = join(valiaikainen, 'Penni.zip');
      aja('ditto', ['-c', '-k', '--keepParent', app, zip]);
      notarisoi(zip, app, notarointiprofiili);
    }

    const sisalto = join(valiaikainen, 'dmg');
    cpSync(app, join(sisalto, 'Penni.app'), { recursive: true, verbatimSymlinks: true });
    symlinkSync('/Applications', join(sisalto, 'Applications'));
    const dmg = join(sovellusKansio, `Penni-${versio}-${arch}.dmg`);
    rmSync(dmg, { force: true });
    aja('hdiutil', ['create', '-volname', 'Penni', '-srcfolder', sisalto, '-format', 'ULFO', dmg]);
    if (notarointiprofiili) {
      aja('codesign', ['--sign', identiteetti ?? 'Developer ID Application', '--timestamp', dmg]);
      notarisoi(dmg, dmg, notarointiprofiili);
      aja('spctl', ['--assess', '--type', 'open', '--context', 'context:primary-signature', dmg]);
    }
    return { app, dmg };
  } finally {
    rmSync(valiaikainen, { recursive: true, force: true });
  }
}
