import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import packager from '@electron/packager';
import { BUNDLE_ID, lueMasAsetukset, masInfoLisaykset, viimeisteleMas } from './macAppStore.mjs';
import { lueJulkaisuAsetukset, viimeisteleJulkaisu } from './macJulkaisu.mjs';

const juuri = join(dirname(fileURLToPath(import.meta.url)), '..');
const tyotilanJuuri = join(juuri, '..', '..');
const webDist = join(juuri, '..', 'web', 'dist');

// `--mas` (pnpm paketoi:mas): Mac App Store -koonti (platform 'mas', hiekkalaatikko-oikeudet,
// allekirjoitus ja .pkg — ks. macos/README.md). Ilman lippua koonti on täsmälleen sama
// suoraan ladattava darwin-koonti kuin ennenkin.
const { version: pakettiVersio } = JSON.parse(readFileSync(join(juuri, 'package.json'), 'utf8'));
const mas = process.argv.includes('--mas') ? lueMasAsetukset(process.env, pakettiVersio) : null;

// `--julkaisu` (pnpm paketoi:julkaisu): sama suoraan ladattava koonti allekirjoitettuna,
// notarisoituna ja .dmg:ksi pakattuna. Asetukset luetaan ennen rakentamista, jotta puuttuva
// tunnusprofiili ei selviä vasta minuuttien päästä.
const julkaisu = process.argv.includes('--julkaisu')
  ? lueJulkaisuAsetukset(process.env, pakettiVersio)
  : null;
if (mas && julkaisu) throw new Error('Valitse joko --mas tai --julkaisu.');

// Työpöydän pääprosessi ja web-app käyttävät työtilan pakettien käännettyjä dist-kansioita.
// Vanhentunut dist veisi sovellukseen äänettömästi vanhaa koodia, joten ne käännetään ensin
// (turbo ohittaa ajan tasalla olevat).
execFileSync(
  'pnpm',
  ['turbo', 'run', 'build', '--filter=@penni/desktop...', '--filter=@penni/web^...'],
  { cwd: tyotilanJuuri, stdio: 'inherit' },
);

// Siirtotila (VITE_TILA) leivotaan web-buildiin build-ajassa eikä ajossa. Jos apps/web/dist olisi
// rakennettu erillisellä, käsin ajetulla komennolla (tai pelkällä `pnpm build`, joka EI aseta
// VITE_TILA:a), paketoitu sovellus näyttäisi täysin toimivalta mutta renderöijä puhuisi paikallista
// OPFS-tilaa eikä koskaan tämän työpöytäsovelluksen avaamaa kirjaa — täysin äänetön virhe. Siksi
// web-app rakennetaan TÄSSÄ, oikealla tilalla, sen sijaan että luotettaisiin erilliseen komentoon.
execFileSync('pnpm', ['--filter', '@penni/web', 'build'], {
  cwd: tyotilanJuuri,
  stdio: 'inherit',
  env: { ...process.env, VITE_TILA: 'tyopoyta' },
});

// apps/desktop -lähteeseen kopioitu web-buildi otetaan mukaan `pnpm deploy`-valmisteluun alla,
// joten kopio pitää tehdä ennen sitä.
const kohde = join(juuri, 'resources', 'web');
rmSync(kohde, { recursive: true, force: true });
mkdirSync(dirname(kohde), { recursive: true });
cpSync(webDist, kohde, { recursive: true });

// pnpm pitää transitiiviset riippuvuudet työtilan juuren node_modules/.pnpm-varastossa ja
// linkittää ne symlinkeinä pakettien väliin. @electron/packager kopioi (ja aiemmin derefsymlink-
// kasi) vain `dir`-hakemiston, joten pelkkä apps/desktop ei riitä: jonkin riippuvuuden OMAT
// riippuvuudet (esim. @ts-rest/fastify:n tarvitsema @ts-rest/core) eivät päädy mukaan eivätkä
// resolvoidu ajon aikana — sovellus kaatuu käynnistyessään ERR_MODULE_NOT_FOUND-virheeseen.
// `pnpm deploy --prod --config.node-linker=hoisted` tuottaa sen sijaan itsenäisen, tasaisen ja
// symlinkittömän node_modules-puun, jossa jokainen riippuvuus on oikeasti fyysisesti läsnä.
// Pakataan TÄTÄ valmistelualuetta, ei apps/desktop-hakemistoa suoraan.
const valmisteluAlue = join(tmpdir(), 'penni-desktop-paketointi');
rmSync(valmisteluAlue, { recursive: true, force: true }); // puhdas valmistelu joka kerta
execFileSync(
  'pnpm',
  [
    '--filter',
    '@penni/desktop',
    'deploy',
    '--prod',
    '--config.node-linker=hoisted',
    valmisteluAlue,
  ],
  { cwd: tyotilanJuuri, stdio: 'inherit' },
);
// Edellisen paketoinnin out/ on saattanut tulla valmistelun mukana kopioiduksi — se olisi pelkkää
// painolastia uudessa paketissa.
rmSync(join(valmisteluAlue, 'out'), { recursive: true, force: true });

// `pnpm deployn` tiedostonvalintasäännöt eivät ole dokumentoituja eivätkä taatusti pysyviä: tänään
// resources/web tulee mukaan valmistelualueelle siitä huolimatta, että se on .gitignoressa, mutta
// jos tuleva pnpm-versio (tai asetusmuutos) alkaisikin noudattaa .gitignorea deployssa, web-buildi
// katoaisi paketista täysin äänettömästi — ainoa oire olisi tyhjä ikkuna käynnistyksessä (ks.
// task-7-brief.md). Varmistetaan siis eksplisiittisesti, että web-buildi todella selvisi
// valmistelualueelle, ennen kuin paketointia jatketaan.
const webIndeksi = join(valmisteluAlue, 'resources', 'web', 'index.html');
if (!existsSync(webIndeksi)) {
  throw new Error(
    `Web-buildia ei löytynyt valmistelualueelta odotetusta polusta: ${webIndeksi}. \`pnpm deploy\` ei tuonut apps/desktop/resources/web-hakemistoa mukaan valmistelualueelle.`,
  );
}

// Esilataussilta (dist/esilataus.cjs) käännetään erillisellä tsc-ajolla (tsconfig.preload.json),
// joka on helppo unohtaa lisätä `build`-skriptiin tai joka voi hiljaa jäädä ajamatta. Ilman sitä
// preload ei lataudu lainkaan (SyntaxError renderöijässä) eikä window.penni synny — täysin
// äänetön virhe, joka näkyisi vasta käynnistetyssä sovelluksessa. Varmistetaan siis eksplisiittisesti,
// samaan tapaan kuin web-buildin osalta yllä.
const esilatausPolku = join(valmisteluAlue, 'dist', 'esilataus.cjs');
if (!existsSync(esilatausPolku)) {
  throw new Error(
    `Esilataussiltaa ei löytynyt valmistelualueelta odotetusta polusta: ${esilatausPolku}. \`tsc -p tsconfig.preload.json\` ei tuottanut CommonJS-esilatausta ennen paketointia — tarkista että package.json:in build-skripti ajaa sen.`,
  );
}

// --prod pudottaa electron-devDependencyn valmistelualueelta, joten @electron/packager ei voi enää
// päätellä Electron-versiota sieltä. Luetaan versio sen sijaan suoraan työtilan omasta, oikeasti
// asennetusta electron-paketista.
const { version: electronVersion } = JSON.parse(
  readFileSync(join(juuri, 'node_modules', 'electron', 'package.json'), 'utf8'),
);

// Hoisted-tilassakaan pnpm ei välttämättä litistä better-sqlite3:a yhteen paikkaan: se voi
// päätyä useamman valmistelualueella olevan työtilapaketin (storage-sqlite, tuonti,
// server→storage-sqlite, …) omaan node_modules-alipuuhun. Siksi jokainen esiintymä pitää etsiä
// ja karsia erikseen.
function etsiBetterSqlite3Hakemistot(polku, loydetyt = []) {
  let merkinnat;
  try {
    merkinnat = readdirSync(polku, { withFileTypes: true });
  } catch {
    return loydetyt;
  }
  // Vain suoraan jonkin node_modules-hakemiston lapsena oleva "better-sqlite3" kelpaa — muuten
  // myös @types/better-sqlite3 (pelkät tyypit, ei natiivimoduulia) tulkittaisiin virheellisesti.
  const onNodeModules = basename(polku) === 'node_modules';
  for (const merkinta of merkinnat) {
    if (!merkinta.isDirectory()) continue;
    const lapsi = join(polku, merkinta.name);
    if (
      onNodeModules &&
      merkinta.name === 'better-sqlite3' &&
      existsSync(join(lapsi, 'package.json'))
    ) {
      loydetyt.push(lapsi);
      continue; // paketin sisällä ei voi olla toista better-sqlite3-pakettia
    }
    etsiBetterSqlite3Hakemistot(lapsi, loydetyt);
  }
  return loydetyt;
}

const [sovellus] = await packager({
  dir: valmisteluAlue,
  out: join(juuri, 'out'),
  name: 'Penni',
  platform: mas ? 'mas' : 'darwin',
  ...(mas ? { arch: mas.arch, appVersion: mas.versio, buildVersion: mas.koonti } : {}),
  ...(julkaisu ? { appVersion: julkaisu.versio, buildVersion: julkaisu.versio } : {}),
  overwrite: true,
  electronVersion,
  icon: join(juuri, 'assets', 'penni.icns'),
  extraResource: [join(juuri, 'assets', 'penni-icon.png')],
  // `pnpm deploy --prod` on jo karsinut devDependencyt pois valmistelualueen node_modulesista,
  // mutta package.json listaa ne yhä. @electron/packagerin oma karsinta (flora-colossus) yrittäisi
  // silti kävellä koko riippuvuuspuun devDependencyt mukaan lukien ja kaatuisi, kun niitä ei löydy
  // asennettuna. Karsittavaa ei ole enää mitään, joten packagerin oma karsinta ohitetaan.
  prune: false,
  appBundleId: mas ? BUNDLE_ID : 'fi.penni.desktop',
  // .penni-tiedostot Pennin omiksi dokumenteiksi: Finderin tuplaklikkaus ja pudotus Dockin
  // kuvakkeelle avaavat kirjan (paa.ts:n open-file-käsittelijä).
  extendInfo: {
    CFBundleDocumentTypes: [
      {
        CFBundleTypeName: 'Penni-kirjanpito',
        CFBundleTypeExtensions: ['penni'],
        CFBundleTypeRole: 'Editor',
        LSHandlerRank: 'Owner',
      },
    ],
    ...(mas ? masInfoLisaykset(mas.allekirjoitus?.teamId) : {}),
  },
  // better-sqlite3 käyttää Node-APIa, joten sama esikäännetty binääri toimii Nodessa ja kaikissa
  // Electron-versioissa eikä sitä tarvitse vaihtaa. Paketissa ovat kuitenkin kaikkien alustojen
  // binäärit (~14 Mt): mukaan jätetään vain kohdearkkitehtuurin oma, jottei macOS-sovelluksessa
  // kulje (eikä MAS-allekirjoituksessa ole) Windowsin ja Linuxin tiedostoja.
  afterCopy: [
    // HUOM: @electron/packager kääri tämän hookin util.promisifylla, joka päättyy VAIN kun
    // callback kutsutaan — se ei koskaan odota paluuarvoa. Funktio ei siis saa olla async (silloin
    // se AINA palauttaisi Promisen, ja util.promisify jonkin funktion päälle, joka jo palauttaa
    // Promisen, on itsessään virhe — Node varoittaakin tästä DEP0174:llä). Pahempaa: jos tästä
    // heitettäisiin (throw) async-funktiona, virhe päätyisi hylätyn Promisen sisään, jota kukaan ei
    // koskaan odota — se jäisi roikkumaan käsittelemättömänä hylkäyksenä ja koko skripti kaatuisi
    // vasta Noden unhandled-rejection-mekanismin kautta, ilman että packager itse koskaan
    // raportoisi epäonnistumista. Siksi funktio on synkroninen ja jokainen virhepolku kutsuu
    // callback(virhe):tä throwin sijaan.
    (buildPath, _electronVersion, _platform, arch, callback) => {
      const moduulit = etsiBetterSqlite3Hakemistot(join(buildPath, 'node_modules'));
      if (moduulit.length === 0) {
        callback(new Error(`better-sqlite3-moduulia ei löytynyt kopioidusta puusta: ${buildPath}`));
        return;
      }
      const binaari = `darwin-${arch}.node`;
      for (const moduulipolku of moduulit) {
        try {
          const binaarit = readdirSync(join(moduulipolku, 'prebuilds'));
          if (!binaarit.includes(binaari)) {
            throw new Error(`better-sqlite3:sta puuttuu ${binaari} (${moduulipolku}).`);
          }
          for (const nimi of binaarit) {
            if (nimi !== binaari) rmSync(join(moduulipolku, 'prebuilds', nimi));
          }
        } catch (virhe) {
          callback(virhe);
          return;
        }
      }
      callback();
    },
  ],
});

if (mas) {
  const { app, pkg } = await viimeisteleMas(sovellus, mas);
  console.log(`Valmis (Mac App Store): ${pkg ?? app}`);
} else if (julkaisu) {
  const { dmg } = await viimeisteleJulkaisu(sovellus, julkaisu, process.arch);
  console.log(
    `Valmis (${julkaisu.adHoc ? 'ad hoc -kokeilu, ei jaettavaksi' : 'julkaisu'}): ${dmg}`,
  );
} else {
  console.log(`Valmis: ${sovellus}`);
}
