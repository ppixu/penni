# Penni's own chart of accounts: clean-room specification

**Status:** spec for implementation · **Date:** 2026-11-09 · **Replaces:** `charts/yritys/` (copied from Kitsas, GPL-3.0)

## Why

`charts/yritys/` (`tilit.json`, `raportit.json`, `asetukset.json`) is copied from Kitsas and stays under Kitsas's GPL-3.0 licence (see `NOTICE.md`). Penni wants a chart it owns outright, so that the `@penni/charts` package and every new book are Penni's own work. That matters especially for distribution on the Mac App Store, whose terms are widely held to conflict with GPL-3.0.

## Clean-room rules (for whoever implements this)

The chart must be an independent work. The implementer:

- **must not read** `charts/yritys/**`, `kitsas-source/**`, the git history of those paths, or any Kitsas chart of accounts found online;
- **must not read** the account-number constants in `packages/charts/src/*.ts`, `packages/palkat/src/viennit.ts` (`PALKKATILIT_OLETUS`), demo data (`apps/web/src/demo/**`) or tests. They encode the old numbering. This document says everything that's needed about roles;
- **may read** this document, `docs/design/lahteet/pma-1753-2015-kaavat.md` (the statute, which is public domain), Finnish law and Vero.fi / Kirjanpitolautakunta guidance, and Penni's parsers listed below (to learn the file *format*);
- writes everything in their own words: account selection, names, numbering, help texts, report rows, setting texts.

Do not reuse names or translations from any other chart. Plain Finnish terms that the statute itself uses ("Myyntisaamiset", "Ostovelat", "Siirtovelat") are fine; they are the law's vocabulary.

## Deliverables

Under `charts/penni/`, in the same file format as the old chart, so the engine and app need no format change:

1. `tilit.json`: the chart (headings and accounts), in tree order.
2. `raportit.json`: report layouts with keys `tulos/yleinen`, `tulos/pienbrutto`, `tulos/mikrobrutto`, `tase/yleinen`, `tase/PMA`.
3. `asetukset.json`: template settings, including every role in §Roles.
4. `charts/penni/LAHTEET.md`: how each part was designed and which public sources it rests on (the provenance record).

`packages/charts` will then export the new chart, and the package licence can become `AGPL-3.0-or-later` once the old data is gone. Wiring is a separate step; don't change app code as part of the chart work.

## Scope and size

The audience is Finnish small businesses: toiminimi (sole trader), osakeyhtiö (limited company), avoin yhtiö, kommandiittiyhtiö and osuuskunta. Associations and housing companies are out of scope for now.

- **Aim for about 150–300 accounts.** That's enough for real small-business bookkeeping, with no account the target users would never touch. Fewer, well-chosen accounts beat completeness.
- **Every statutory line item must be reachable.** Each item in the Annex I income statement and the Annex V balance sheet has at least one account or heading that rolls up into it.
- **Group items stay as headings.** Group-company and associated-company items (konserni / omistusyhteysyritys) can be headings with a single account each, tagged `laajuus: 5`.

## Numbering

Four-digit account numbers. Ranges follow the order of the statutory schemes. This is Penni's own convention, derived from the statute:

| Range | Content (statute item) |
|---|---|
| 1000–1399 | A Pysyvät vastaavat (I aineettomat, II aineelliset, III sijoitukset) |
| 1400–1999 | B Vaihtuvat vastaavat (I vaihto-omaisuus, II saamiset, III rahoitusarvopaperit, IV rahat ja pankkisaamiset) |
| 2000–2399 | Vastattavaa A Oma pääoma (including toiminimi private accounts and equity) |
| 2400–2599 | B Tilinpäätössiirtojen kertymä, C Pakolliset varaukset |
| 2600–2999 | D Vieras pääoma (long-term first, then short-term) |
| 3000–3999 | Income statement 1–4: liikevaihto, varastojen muutos, valmistus omaan käyttöön, liiketoiminnan muut tuotot |
| 4000–4999 | 5 Materiaalit ja palvelut |
| 5000–6499 | 6 Henkilöstökulut |
| 6500–6999 | 7 Poistot ja arvonalentumiset |
| 7000–8999 | 8 Liiketoiminnan muut kulut (premises, vehicles, IT, travel, marketing, administration, …) |
| 9000–9999 | 10 Rahoitustuotot ja -kulut, 12 Tilinpäätössiirrot, 13–14 verot |

Headings use shorter prefixes of the same numbers (e.g. heading `19` covers 19xx). The report formulas match accounts by **prefix**, so headings and ranges must line up with the formulas in `raportit.json`.

## File format

### `tilit.json`

A JSON array in tree order: a heading comes before the accounts under it, and deeper headings follow shallower ones. The format is defined by Penni's reader `packages/engine/src/accounts/tili.ts` and the type table in `packages/engine/src/accounts/luonne.ts`. You may read those for the format, but don't copy any account data. Entries:

- **Heading:** `{ "numero": <prefix number>, "tyyppi": "H1".."H9", "nimi": { "fi": "…", "sv": "…" } }`. The `H` level is nesting depth.
- **Account:** `{ "numero": <4 digits>, "tyyppi": <type code>, "nimi": { "fi", "sv" }, …optional }`.
  - **Type codes** come from the `TYYPIT` table in `luonne.ts`. They drive the engine's behaviour (bank account, sales receivable, VAT receivable, …). Types marked `uniikki` must appear at most once.
  - **`laajuus` (1–6):** a width tag (1 short without inventory … 6 all accounts). Penni stores it but does not filter on it today; visibility comes from the book's `piilotilit` setting, built from `perustilit.json`. Set it sensibly (3 for ordinary accounts, 5 for group-company accounts) for Kitsas-compatible exports.
  - **`alvlaji` + `alvprosentti`:** the default VAT treatment, as codes from `AlvKoodi` in `packages/engine/src/alv/koodit.ts` (e.g. domestic sales net `11`, purchases net `21`, EU goods `14`/`24`, EU services `15`/`25`, construction reverse charge `16`/`26`, no VAT `0`). The percent is the current general rate (25.5) or a reduced rate (13.5 from 1.1.2026; 10 for newspapers and periodicals) where that is the typical use.
  - **`erittely`:** balance-sheet itemisation in the tase-erittely (0 none, 1 per voucher, 2 per open item (erä), 3 per asset/item). Use 2 for receivables and payables, 3 for depreciable assets.
  - **`poistotili`:** for depreciable asset accounts, the depreciation expense account.
  - **`tasaerapoisto`:** straight-line depreciation in months.
  - **`menojaannospoisto`:** reducing-balance depreciation percent (machinery 25 %, buildings 4–7 %; see EVL 30–34 §).
  - **`muodot`:** a list of company-form codes (`tmi`, `oy`, `ay`, `ky`, `osk`) for an account that only applies to those forms, e.g. private-withdrawal accounts only for `tmi`, share capital for `oy`.
  - **`ohje`:** a short help text (a plain Finnish string; the account editor reads a string) for the few accounts where the right use isn't obvious.
- **Names:** Finnish is required. Swedish (`sv`) is welcome but optional; if you add it, write it yourself. A wrong Swedish name is worse than none.

### `raportit.json`

An object keyed by report name. Each value is `{ "nimi": {fi,sv}, "rivit": [ … ] }`. Row syntax (the `L` formula with account-prefix ranges, the `S`/`V`/`M` flags, `*` for itemised rows, and the label keys) is defined by Penni's parser in `packages/engine/src/resources/raporttiKaava.ts` and renderer `packages/engine/src/resources/raportti.ts`. Read them, plus their tests if needed, for the syntax only.

Required layouts:

- `tulos/yleinen`: Annex I expense-type income statement, items 1–15 with the lettered sub-items.
- `tulos/pienbrutto`: same, but items 1–5 combined into one "Bruttotulos" line (allowed for micro companies by chapter 3 § 1).
- `tulos/mikrobrutto`: the shortest micro form (Bruttotulos plus the main items, lettered sub-items left out).
- `tase/yleinen`: Annex V balance sheet in full.
- `tase/PMA`: the micro-company short balance sheet under chapter 3 § 2.

Each layout must account for every account exactly once in its domain (balance or income statement). No account may fall outside all rows or be counted twice; a test will check this.

### `asetukset.json`

An object of template settings. Keys are part of the file format (the app reads them by name). Values are yours.

**Non-account settings** (write your own texts):
- `kielet`, `kieli`, `tpkieli`: languages (fi default).
- `muodot`: company forms `{ tmi, oy, ay, ky, osk }` with Finnish and Swedish names (legal-form names are facts).
- `laajuudet`: the six width labels above.
- `laajuus`: default width (`"3"`).
- `alvlaajuus`, `AlvKausi`: VAT defaults (monthly `1`).
- `Lasku*` presentation defaults: payment term 14 days, reminder period 8 days, numbering start 1, QR and virtual barcode on, logo size, window position on paper. Reuse the existing *key names*; choose values sensibly.
- `Laskuteksti/*`: invoice and reminder cover texts. Write new, short texts.
- `tositesarjat`: voucher series per document type (key = document type code, value = series letter). Keep the keys; choose your own letters.
- `arkistoraportit`: `"tase/yleinen,tulos/yleinen"`.
- `maksutavat+` / `maksutavat-`: payment methods for incoming and outgoing documents (`fi`, `sv`, `TILI`, `KUVA` icon name, optional `ERA: -1` for open items, optional `MUOTO`). Icon names: `lasku`, `kateinen`, `pankki`, `luottokortti`, `poista`, `siirra`, `yksityis`.

### Roles

Each role below is a settings key whose value is an account number. Every role must point to an account of the right kind. Choose the numbers within the ranges above.

| Setting key | Meaning | Account kind (type code) |
|---|---|---|
| `LaskuTilit` | default bank account for invoices | `ARP` |
| `LaskuSaatavatili` | sales receivables | `AO` |
| `LaskuKateistili` | cash | `ARK` |
| `LaskuKorttitili` | card-payment receivables (card acquirer) | `AS` |
| `LaskuEnnakkosaatavat` | receivables for advance invoices | `AS` |
| `LaskuEnnakkotili` | advances received (customer prepayments) | `BS` |
| `LaskuEnnakkoALV` | VAT on advance invoices (5-digit sub-account allowed) | `BS` |
| `LaskuMaksumuistutustili` | reminder fees charged to customers | `C` (financial or other income) |
| `LaskuViivastyskorkotili` | late-payment interest charged | `C` (financial income) |
| `OletusMyyntitili` | default sales account | `CL`, VAT 11 @ 25.5 |
| `OletusMenotili` | default purchases account | `D`, VAT 21 @ 25.5 |
| `Ostovelkatili` | trade payables | `BO` |
| `AlvVelkatili` | VAT payable (the period's net VAT) | `BL` |
| `AlvMaksettava` | VAT to be paid (settlement liability) | `BV` or `BS` |
| `AlvPalautettava` | VAT refund receivable | `AV` or `AS` |
| `AlvHuojennusTili` | VAT relief for small businesses (alarajahuojennus) income | `CZ` |
| `VeroOmaverotili` | self-assessed taxes payable (withholdings, employer contributions) | `BV` |
| `Yleverotili` | Yle tax | `DZ` |
| `Tuloveroennakkotili` | prepaid income tax | `DVE` (or `D`) |
| `Tuloverojaksotustili` | income tax accrual (expense side) | `D` |
| `Tuloverosiirtovelat` | income tax accrued liability | `BJ` |
| `Tuloverosiirtosaamiset` | income tax accrued receivable | `AJ` |
| `PankkiPalvelumaksutili` | bank service charges | `D` |
| `PankkiSaapuvakorko` | interest received | `C` |
| `PankkiMaksettavakorko` | interest paid | `D` |
| `TiliotePankkikorttitili` | debit-card clearing (liability) | `BS` (also `TiliotePankkikorttitiliKaytossa: false`) |
| `Yksityistilit/Peruspaaoma` | toiminimi opening equity (peruspääoma) | `B` with `muodot: ["tmi"]` |
| `palkkatilit` | object of payroll codes → accounts, below | |

Payroll codes inside `palkkatilit`. `MP` (paying bank) is not set here; it is the book's bank account.

| Code | Meaning | Kind |
|---|---|---|
| `PA` | gross wages and salaries | `D` (personnel) |
| `LK` | wage extras (lisät: overtime, bonuses) | `D` (personnel) |
| `LU` | fringe benefits (luontoisedut), income side offset | `D` (personnel) |
| `LV` | fringe-benefit offset (vastatili) | `D` (personnel) |
| `KM` | mileage allowances | `D` |
| `PR` | per diems (päivärahat) | `D` |
| `AT` | other travel compensation | `D` |
| `EP` | tax withholdings payable | `BV` |
| `SB` | source tax payable | `BV` |
| `SV` | employer's health insurance contribution | `D` (personnel side costs) |
| `EL` | TyEL pension contributions | `D` (pension costs) |
| `TV` | unemployment insurance contributions | `D` (other personnel side costs) |
| `TL` | TyEL payable | `BS` |
| `TT` | unemployment insurance payable | `BS` |

Toiminimi specifics: private investments and withdrawals (cash, goods, own use) as `BY` accounts with `muodot: ["tmi"]`, plus YEL contributions as a personnel cost restricted to `tmi`.

### The small-business starter set

Besides the template files, produce `charts/penni/perustilit.json`:

```json
{ "pienyrittaja": [ /* 40–60 account numbers visible by default in a new toiminimi book */ ],
  "suosikit": { "yhteiset": [], "alv": [], "toiminimi": [], "yhtio": [] } }
```

This replaces the hand-maintained lists in `packages/charts/src/pienyrittaja.ts` and `suosikit.ts`.

**`pienyrittaja`:** the accounts a typical toiminimi needs:
- **assets:** bank, cash, receivables, VAT receivable;
- **equity:** opening equity, private accounts;
- **liabilities:** payables, VAT and tax liabilities, accruals;
- **income:** sales at 25.5 %, 14 % and 10 %, EU and non-EU sales, grants;
- **expenses:** purchases, subcontracting, EU service purchases, YEL, depreciation, premises rent, electricity, fuel, software, IT equipment, travel, mileage, per diems, entertainment, marketing, accounting services, phone, bank charges, office supplies, insurance, membership fees;
- **finance:** interest income, prepaid tax.

**`suosikit`:** about 10 common accounts in `yhteiset`, VAT receivable and payable in `alv`, private accounts, YEL, mileage and prepaid tax in `toiminimi`, and the self-assessed taxes account in `yhtio`.

## Acceptance checks

These are implemented as tests in `packages/charts`:

1. All three JSON files parse. Every entry has `numero`, `tyyppi` and `nimi.fi`, and every type code exists in `luonne.ts`.
2. Account numbers are unique. Tree order is valid: each account is under the deepest heading whose prefix matches it.
3. Every role in §Roles points to an existing account of an allowed type code. Every `poistotili` points to a `DP` account.
4. `uniikki` types appear at most once.
5. For each of the five layouts: every balance-sheet account (for `tase/*`) or income-statement account (for `tulos/*`) is matched by exactly one non-sum row. The result row must equal the sum.
6. Every Annex I and Annex V item has a row in `tulos/yleinen` / `tase/yleinen`.
7. All numbers in `perustilit.json` exist and are accounts (not headings).
8. `LAHTEET.md` exists and names the public sources.

## Afterwards (separate steps)

- Point `@penni/charts` and new-book creation (`apps/web/src/client/luoSiemen.ts`, `apps/pilvi/src/siemen.ts`, `UusiKirjanpitoVelho.tsx`) at `charts/penni/`.
- Replace `PALKKATILIT_OLETUS` and the curated lists with `perustilit.json` and the settings.
- Migrate demo data and tests to the new numbers.
- Delete `charts/yritys/` and update `NOTICE.md`.

Existing books are unaffected: each book stores its own copy of the chart.
