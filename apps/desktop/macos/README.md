# Mac App Store -koonti

Penni-työpöytäsovelluksella on kaksi macOS-koontia:

| Komento | Koonti | Tila |
|---|---|---|
| `pnpm paketoi` | `out/Penni-darwin-arm64/` — suoraan ladattava | ad hoc -allekirjoitus, ei notarisointia, ei päivittäjää |
| `pnpm paketoi:mas` | `out/Penni-mas-<arch>/` — Mac App Store | hiekkalaatikko, Apple Distribution -allekirjoitus, `.pkg` |

`paketoi:mas` ajaa saman `scripts/paketoi.mjs`:n `--mas`-lipulla. Ilman lippua koonti ei muutu.
MAS-osuus on `scripts/macAppStore.mjs`:ssä ja sen testit `src/macAppStore.test.ts`:ssä.

> **Tila:** pohjatyö. MAS-koonti rakentuu ja allekirjoittuu, mutta sovellus ei vielä toimi
> hiekkalaatikossa (ks. *Tunnetut esteet* alla). Älä lähetä sitä App Store Connectiin ennen kuin
> ne on korjattu.

## Ympäristömuuttujat

| Muuttuja | Pakollinen | Merkitys |
|---|---|---|
| `PENNI_MAS_ARCH` | ei | `arm64` (oletus), `x64` tai `universal` |
| `PENNI_VERSIO` | allekirjoitetulle | `CFBundleShortVersionString`, esim. `1.0.0` (ei `0.0.0`) |
| `PENNI_KOONTI` | allekirjoitetulle | `CFBundleVersion`; kasvaa joka lähetyksellä |
| `PENNI_TEAM_ID` | allekirjoitukseen | Apple Developer -tiimin 10-merkkinen Team ID |
| `PENNI_MAS_IDENTITEETTI` | allekirjoitukseen | `Apple Distribution: <nimi> (<Team ID>)` |
| `PENNI_MAS_ASENNIN_IDENTITEETTI` | allekirjoitukseen | `3rd Party Mac Developer Installer: <nimi> (<Team ID>)` |
| `PENNI_MAS_PROFIILI` | allekirjoitukseen | polku Mac App Store -provisiointiprofiiliin (`.provisionprofile`) |

Allekirjoitusmuuttujat annetaan joko kaikki tai ei yhtään. Ilman niitä syntyy allekirjoittamaton
koonti, jonka rakennetta ja `Info.plist`iä voi tarkastella. Sertifikaatit ja profiili eivät kuulu
repoon; pidä ne avainnipussa ja repon ulkopuolella.

```bash
PENNI_VERSIO=1.0.0 PENNI_KOONTI=1 PENNI_TEAM_ID=… PENNI_MAS_IDENTITEETTI='Apple Distribution: …' \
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
| `network.client` | Kysyn Ollama (`localhost:11434`), kuitinlukumallin lataus (huggingface.co), renderöijän yhteys kirjan palvelimeen |
| `network.server` | kirja tarjoillaan Fastifylta osoitteessa `127.0.0.1:<portti>` (`src/kirjaIstunto.ts`) |
| `files.user-selected.read-write` | kirjojen avaus, tallennus, varmuuskopiot ja tuonnit dialogeilla |
| `files.bookmarks.app-scope` | viimeisimmät kirjat ja käynnistyksessä avattava kirja |
| `print` | ALV-laskelman ja tilinpäätöksen tulostus |

`entitlements.mas.inherit.plist` (apuprosessit, kehykset, natiivimoduulit): `app-sandbox` + `inherit`.

`entitlements.mas.loginhelper.plist` (`Contents/Library/LoginItems/Penni Login Helper.app`):
pelkkä `app-sandbox`. launchd käynnistää apurin itsenäisesti, joten `inherit` kaataisi sen.

## Tunnetut esteet hiekkalaatikossa

Hiekkalaatikko antaa käyttäjän valitsemaan **tiedostoon** pääsyn, ei sen kansioon. Nämä koodipolut
kirjoittavat valitun tiedoston viereen ja epäonnistuvat siksi MAS-koonnissa:

- SQLite-WAL: `packages/storage-sqlite/src/ajuri-better.ts` (`journal_mode = WAL`) luo
  `<kirja>.penni-wal`- ja `-shm`-tiedostot kirjan viereen.
- Päivittäiset varmuuskopiot: `src/varmuuskopiot.ts` kirjoittaa `<kirjan kansio>/varmuuskopiot/`-kansioon.
- Käsin otettu varmuuskopio: `packages/storage-sqlite/src/sqlite.ts` kirjoittaa ensin
  `<kohde>.osittainen`-tiedoston ja linkittää sen kohteeseen.
- Kitsas-tuonti: `src/tuoKirja.ts` rakentaa kirjan `<kohde>.osittainen`-tiedostoon.
- Viimeisimmät kirjat ja `avoin`: `src/asetusvarasto.ts` tallentaa pelkät polut; hiekkalaatikossa
  ne tarvitsevat security-scoped bookmarkit (`dialog.showOpenDialog({ securityScopedBookmarks: true })`
  ja `app.startAccessingSecurityScopedResource`).
- `naytaVarmuuskopiot` (`src/paa.ts`) avaa kansion `shell.openPath`illa.

Universal-koonti (`PENNI_MAS_ARCH=universal`) on testaamatta: `pdfjs-dist` tuo mukaan
arkkitehtuurikohtaisen `@napi-rs/canvas-darwin-<arch>`-natiivimoduulin, joka asentuu vain
koneen omalle arkkitehtuurille.
