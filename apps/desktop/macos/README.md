# macOS-koonnit

Penni-työpöytäsovelluksella on kolme macOS-koontia:

| Komento | Koonti | Tila |
|---|---|---|
| `pnpm paketoi` | `out/Penni-darwin-arm64/` — suoraan ladattava | ad hoc -allekirjoitus, ei notarisointia, ei päivittäjää |
| `pnpm paketoi:julkaisu` | `out/Penni-darwin-arm64/Penni-<versio>-arm64.dmg` — suoraan ladattava julkaisu | Developer ID -allekirjoitus, hardened runtime, notarisointi, ei päivittäjää |
| `pnpm paketoi:mas` | `out/Penni-mas-<arch>/` — Mac App Store | hiekkalaatikko, Apple Distribution -allekirjoitus, `.pkg` |

`paketoi:mas` ajaa saman `scripts/paketoi.mjs`:n `--mas`-lipulla. Ilman lippua koonti ei muutu.
MAS-osuus on `scripts/macAppStore.mjs`:ssä ja sen testit `src/macAppStore.test.ts`:ssä.

> **Tila:** pohjatyö. MAS-koonti rakentuu ja allekirjoittuu, ja kirjojen tiedostopääsy hoidetaan
> hiekkalaatikossa kansioluvilla (ks. *Tiedostopääsy hiekkalaatikossa* alla). Ad hoc
> -allekirjoitettu koonti on savutestattu hiekkalaatikossa (ks. *Mac App Store: savutesti ilman jakeluvarmenteita*);
> dialogeja vaativat polut ja oikealla Team ID:llä allekirjoitettu koonti ovat yhä kokeilematta.

## Suoraan ladattava julkaisu

`paketoi:julkaisu` allekirjoittaa sovelluksen avainnipun Developer ID Application -varmenteella,
notarisoi sen, tekee `.dmg`:n ja notarisoi senkin (`scripts/macJulkaisu.mjs`). Notarisoinnin
tunnukset tallennetaan kerran avainnippuun; ne eivät kulje ympäristömuuttujissa:

```bash
xcrun notarytool store-credentials penni
PENNI_NOTAROINTIPROFIILI=penni pnpm --filter @penni/desktop paketoi:julkaisu
```

| Muuttuja | Merkitys |
|---|---|
| `PENNI_NOTAROINTIPROFIILI` | avainnippuprofiilin nimi (pakollinen) |
| `PENNI_DEVID_IDENTITEETTI` | varmenteen nimi, jos Developer ID Application -varmenteita on useita |
| `PENNI_VERSIO` | ohittaa `package.json`in version |

Rakenteen voi kokeilla ilman varmennetta ja tunnuksia: `PENNI_DEVID_IDENTITEETTI=-` tekee ad hoc
-allekirjoitetun `.dmg`:n, joka ei kelpaa jaettavaksi.

## Mac App Store: savutesti ilman jakeluvarmenteita

Hiekkalaatikon voi kokeilla paikallisesti ilman Apple Distribution -varmennetta tai profiilia:
rakenna allekirjoittamaton koonti (`pnpm paketoi:mas` ilman allekirjoitusmuuttujia), lisää
`Info.plist`iin `ElectronTeamID` ja allekirjoita ad hoc (`codesign --force -s - --entitlements …`)
sisältä ulospäin samalla jaolla kuin `oikeudetTiedostolle`: `.node`-moduulit, kehys ja
`Penni Helper*.app` periytyvillä oikeuksilla, `LoginItems` kirjautumisapurin oikeuksilla ja lopuksi
`Penni.app` pääoikeuksilla (`__TEAM_ID__` täydennettynä). Älä käytä `--deep`iä pääsovellukselle:
se antaisi pääoikeudet myös apuprosesseille. Käynnistä `open -n Penni.app --args
--remote-debugging-port=9333`; säiliö syntyy `~/Library/Containers/pro.penni.desktop/`, ja
hylkäykset näkyvät `/usr/bin/log stream --predicate 'sender == "Sandbox"'`illa (zsh:ssa pelkkä
`log` on sisäänrakennettu komento). Aiemman asennuksen tuontia tarjotaan vain, kun
`~/Library/Application Support/Penni/oletus.penni` on olemassa eikä säiliön oletuskirjaa vielä
ole; kysymys on arkki pääikkunassa ennen kuin kirja avautuu.

Odotetut, harmittomat hylkäykset (Chromium/macOS, eivät Pennin koodista): `mach-lookup
com.apple.CoreLocation.agent`, `iokit-open-user-client AppleNVMeEANUC` ja verkkopalveluprosessin
`system-info net.link.addr`.

## Ympäristömuuttujat

| Muuttuja | Pakollinen | Merkitys |
|---|---|---|
| `PENNI_MAS_ARCH` | ei | `arm64` (oletus), `x64` tai `universal` |
| `PENNI_VERSIO` | ei | `CFBundleShortVersionString`; oletuksena `apps/desktop/package.json`in `version` (nyt `1.0.0`), ei `0.0.0` allekirjoitetulle |
| `PENNI_KOONTI` | allekirjoitetulle | `CFBundleVersion`; kasvaa joka lähetyksellä |
| `PENNI_TEAM_ID` | allekirjoitukseen | Apple Developer -tiimin 10-merkkinen Team ID |
| `PENNI_MAS_IDENTITEETTI` | allekirjoitukseen | `Apple Distribution: <nimi> (<Team ID>)` |
| `PENNI_MAS_ASENNIN_IDENTITEETTI` | allekirjoitukseen | `3rd Party Mac Developer Installer: <nimi> (<Team ID>)` |
| `PENNI_MAS_PROFIILI` | allekirjoitukseen | polku Mac App Store -provisiointiprofiiliin (`.provisionprofile`) |

Allekirjoitusmuuttujat annetaan joko kaikki tai ei yhtään. Ilman niitä syntyy allekirjoittamaton
koonti, jonka rakennetta ja `Info.plist`iä voi tarkastella. Sertifikaatit ja profiili eivät kuulu
repoon; pidä ne avainnipussa ja repon ulkopuolella.

```bash
PENNI_KOONTI=1 PENNI_TEAM_ID=… PENNI_MAS_IDENTITEETTI='Apple Distribution: …' \
PENNI_MAS_ASENNIN_IDENTITEETTI='3rd Party Mac Developer Installer: …' \
PENNI_MAS_PROFIILI=/polku/Penni_MAS.provisionprofile pnpm --filter @penni/desktop paketoi:mas
```

Tuloksena on `out/Penni-mas-<arch>/Penni-<versio>-<koonti>.pkg`, jonka voi ladata Transporterilla
tai `xcrun altool --upload-app`illa App Store Connectiin (ja sieltä TestFlightiin).

## Mitä `--mas` muuttaa

- Bundle id `pro.penni.desktop` (suoraan ladattava koonti: `fi.penni.desktop`).
- Electronin MAS-jakelu (`platform: 'mas'`): ei yksityisiä rajapintoja eikä Squirrel-päivittäjää.
- `Info.plist`: `LSApplicationCategoryType = public.app-category.finance`,
  `ITSAppUsesNonExemptEncryption = false`, `ElectronTeamID`, ATS vain silmukkaosoitteelle,
  Electronin käyttämättömät kamera-, mikrofoni- ja Bluetooth-tekstit poistettu.
- Allekirjoitus `@electron/osx-sign`illa ilman hardened runtimea (MAS ei vaadi sitä).

## Oikeudet

`entitlements.mas.plist` (pääsovellus, `__TEAM_ID__` täydennetään allekirjoitettaessa):

| Oikeus | Miksi |
|---|---|
| `app-sandbox` | MAS vaatii |
| `application-groups` `<Team ID>.pro.penni.desktop` | Electronin MAS-koonnin prosessien väliset resurssit |
| `network.client` | kuitinlukumallin lataus (huggingface.co) ja renderöijän yhteys kirjan palvelimeen loopback-osoitteessa `127.0.0.1:<portti>` |
| `network.server` | kirja tarjoillaan Fastifylta osoitteessa `127.0.0.1:<portti>` (`src/kirjaIstunto.ts`) |
| `files.user-selected.read-write` | kirjojen avaus, tallennus, varmuuskopiot ja tuonnit dialogeilla |
| `files.bookmarks.app-scope` | kansioluvat säilyvät uudelleenkäynnistysten yli (viimeisimmät kirjat, käynnistyksessä avattava kirja) |
| `print` | ALV-laskelman ja tilinpäätöksen tulostus |

`entitlements.mas.inherit.plist` (apuprosessit, kehykset, natiivimoduulit): `app-sandbox` + `inherit`.

`entitlements.mas.loginhelper.plist` (`Contents/Library/LoginItems/Penni Login Helper.app`):
pelkkä `app-sandbox`. launchd käynnistää apurin itsenäisesti, joten `inherit` kaataisi sen.

## Tiedostopääsy hiekkalaatikossa: kansioluvat

Hiekkalaatikko antaa käyttäjän valitsemaan **tiedostoon** pääsyn, ei sen kansioon. Penni kirjoittaa
kuitenkin kirjan viereen: SQLite-WAL (`<kirja>.penni-wal`, `-shm`), päivittäiset varmuuskopiot
(`<kirjan kansio>/varmuuskopiot/`), käsin otetun varmuuskopion ja Kitsas-tuonnin väliaikainen
`<kohde>.osittainen`. Siksi MAS-koonnissa (`process.mas`) Penni toimii **käyttäjän myöntämissä
kansioissa** (`src/kansioluvat.ts`):

- Kun kirja avataan, luodaan, tuodaan tai varmuuskopioidaan kansioon, jolle ei vielä ole lupaa,
  Penni kysyy kansiota (`openDirectory`, oletuksena tiedoston oma kansio,
  `securityScopedBookmarks: true`) ja tallentaa app-scope-kirjanmerkin `asetukset.json`in
  `kansioluvat`-kenttään. Lupa kattaa kansion ja kaikki sen alikansiot; kelpaa siis myös
  yläkansio, esim. koko `Kirjanpidot`-kansio kerralla.
- Kaikki kirjan avaukset kulkevat `paa.ts`:n `avaaKirja`n kautta: avausdialogi, uusi kirja,
  viimeisimmät (valikko ja sivun kirjanvaihto), Finderin `open-file` ja tuodun kirjan avaus.
  Käsin otetun varmuuskopion ja Kitsas-tuonnin kohde tarkistetaan ennen kirjoitusta.
- Peruutus tai kansio, joka ei sisällä tiedostoa, peruu toiminnon suomenkielisellä viestillä
  ennen kuin mitään kirjoitetaan.
- Käynnistyksessä Penni kutsuu `app.startAccessingSecurityScopedResource`a jokaiselle
  tallennetulle luvalle ja lopettaa pääsyn sovelluksen sulkeutuessa, kun kirjat on suljettu.
  Viimeksi avoinna ollutta kirjaa, jonka kansioon ei ole lupaa, ei avata käynnistyksessä (eikä
  lupaa kysytä); auki tulee oletuskirja, ja kirja on yhä viimeisimmissä.
- Kitsas-tuonnin **lähde** luetaan vain lukien. Ellei sen kansioon ole lupaa, Penni kopioi
  tiedoston säiliön väliaikaiskansioon (`app.getPath('temp')`), lukee kopion ja poistaa sen.
  Kitsas tyhjentää WAL-tiedostonsa sulkiessaan kirjan, joten pelkkä `.kitsas` riittää.
- Oletuskirja (`userData/oletus.penni`) on säiliön sisällä eikä tarvitse lupaa.
- *Näytä varmuuskopiot* toimii ennallaan: `varmuuskopiot/` on kirjan kansiossa, siis luvan alla.

Suoraan ladattava koonti ei käytä kansiolupia lainkaan.

## Tunnetut esteet hiekkalaatikossa

Universal-koonti (`PENNI_MAS_ARCH=universal`) on testaamatta: `pdfjs-dist` tuo mukaan
arkkitehtuurikohtaisen `@napi-rs/canvas-darwin-<arch>`-natiivimoduulin, joka asentuu vain
koneen omalle arkkitehtuurille. Samoin `scripts/paketoi.mjs` jättää `better-sqlite3`:sta mukaan
vain kunkin arkkitehtuurin oman binäärin.
