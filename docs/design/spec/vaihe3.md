# Phase 3 specs: small clean-room rewrites

**Date:** 2026-11-28

Each section describes *what* a piece does, never *how*. The implementer works from this document, Penni's public interfaces (types, callers) and the existing behaviour tests. The implementer must not read:
- `kitsas-source/**`;
- the replaced code in git history (`git log -p`, `git show`, `git blame` on these files);
- the removed test blocks.

The old implementations have been removed from the working tree and replaced with stubs that throw `KITSAS-IRROTUS`.

Existing tests in the same area are the acceptance suite. If a test only pins an incidental detail of the old implementation and contradicts this spec, follow the spec and change the test. Note each such change in your report.

---

## T1 `ibanModulo(iban)` (`packages/validator/src/iban.ts`)

Returns the ISO 7064 MOD 97-10 remainder used by IBAN (ISO 13616) and by RF creditor references (ISO 11649):

1. Normalise the input like the rest of the file (`normalisoi`: upper-case, drop everything except A–Z and 0–9).
2. Move the first four characters to the end.
3. Replace each letter with its two-digit value (A = 10 … Z = 35).
4. Return the resulting decimal number modulo 97, as an integer 0–96.

**Callers:**
- `tarkistaIban` accepts when the result is 1.
- `viite.ts` computes RF check digits as `98 − ibanModulo(...)`, so the exact remainder matters, not just "valid or not".

**Edge cases:**
- The number can be far longer than 2⁵³. Compute without precision loss, either digit by digit or in chunks.
- An empty string after normalisation returns 0.
- A character that cannot be mapped returns −1. This cannot happen after normalisation, but keep the contract for callers that pass raw strings.

## T2 `debetistaKoodilla(koodi)` (`packages/engine/src/alv/koodit.ts`)

This answers whether the period total for a VAT code is read from the debit side (true) or the credit side (false) when the VAT return is built.

**Code layout:**
- A base code is 0–99 (see `AlvKoodi`). The 10s are sales types, the 20s purchase types, 0 is tax-free, and 51 is an advance invoice for sales.
- An offset is added to the base code for a VAT leg:
  - +100: output VAT (`ALVKIRJAUS`);
  - +200: deductible VAT (`ALVVAHENNYS`);
  - +400: cash-basis unallocated VAT (`MAKSUPERUSTEINEN_KOHDENTAMATON`).
- 932 is non-deductible VAT (`VAHENNYSKELVOTON`).

**Rules:**
- **0–99:** debit when the tens digit of the code is even (0–9, 20–29, 40–49, …), credit when it is odd (10–19, 50–59, …). In practice, purchases and tax-free entries are debit-side and sales are credit-side.
- **400–499:** the same rule, applied to the code minus 400.
- **200–299:** always debit.
- **932:** debit.
- **Every other code** (100–199, 300–399, 500 and up, except 932): credit.

Write it as explicit, readable rules. The existing tests in `packages/engine/src/alv/*.test.ts` and `resources/alvLaskelma.test.ts` are the acceptance suite.

## T3 `laskeJaksotus(kausiLoppuu, vientiPvm, jaksoalkaa, jaksoloppuu, euroSnt)` (`packages/engine/src/resources/jaksotukset.ts`)

**Accrual (jaksotus):** an entry carries an accrual interval saying which days it economically belongs to. At year-end close, the part that belongs to the other period is moved with a pair of postings. This function returns the signed amount, in cents, that the closing posting moves for one entry.

**Inputs:**
- `kausiLoppuu`: last day of the closing fiscal period.
- `vientiPvm`: the entry's booking date.
- `jaksoalkaa`: first day of the accrual interval.
- `jaksoloppuu`: last day of the interval. Optional; when absent the interval is the single day `jaksoalkaa`.
- `euroSnt`: the entry's signed amount (debit positive).

All dates are ISO `YYYY-MM-DD`. Count days as whole UTC calendar days, inclusive of both ends.

**Day counts:** let `ennen` be the days of the interval on or before `kausiLoppuu` (from `jaksoalkaa` to `kausiLoppuu`), and `jalkeen` the days after it (from the day after `kausiLoppuu` to `jaksoloppuu`).

**Entry booked after the period** (`vientiPvm > kausiLoppuu`): return the positive share belonging to the closing period.
- 0 if the whole interval is after the period (`jaksoalkaa > kausiLoppuu`).
- The full amount if the interval ends within the period, or has no end and starts within it.
- Otherwise `round(euroSnt × ennen / (ennen + jalkeen))`.

**Entry booked within the period:** return the negative share belonging to the next period, which is moved away.
- 0 if the interval ends within the period, or has no end and starts within it.
- `−euroSnt` if the whole interval is after the period.
- Otherwise `−round(euroSnt × jalkeen / (ennen + jalkeen))`.

**Rounding:** `round` is `roundHalfAway` from `@penni/euro`. Multiply before dividing, so there is one rounding step on the exact quotient. The caller mirrors the returned amount on a counter-entry, so the voucher always balances.

## T4 CSV sniffing (`packages/engine/src/tiliote/tiedosto/csv.ts`)

Two private or exported functions, each replaced by a stub. Everything else in `csv.ts` stays as it is and can be used: `erotinMaarat`, `jaaRivit`, `otsikonIndeksi`, `jaa`, and so on.

### `haistaErotin(rivit)`

Chooses the field separator, `;`, `,` or tab, for a bank CSV, given its lines (already split, not yet into cells).

1. Look at the first 20 non-blank lines. Some files start with intro lines, such as `Tili FI.., Testi Oy`, and one stray comma there must not decide the result.
2. For each candidate, count its occurrences outside double quotes on each line (`erotinMaarat`).
3. Find each candidate's most common non-zero count, the one shared by the most lines. If two counts are shared by equally many lines, take the larger count. Record how many lines share it.
4. The separator that splits the largest number of lines into the same number of fields wins.
5. On a tie in line count, prefer the larger per-line count. If that ties too, prefer `;`, then tab, then `,`.
6. With no separator at all, return `,`.

### `onkoCsv(teksti)`

Decides whether decoded text is plausibly a delimited bank statement. Detection uses it to tell CSV from other formats.

1. **Binary check.** In the first 1024 characters, count characters with code < 10 other than tab. Line breaks don't count: `\n` is 10 and `\r` is 13. If there are more than a third of that window's length, return false.
2. **Rows.** Split the first 4096 characters into rows with the file's existing helpers, and skip the intro lines before the header (`otsikonIndeksi`). From the header on there must be at least two rows, and the header must have at least two cells.
3. **Consistent column count.** Compare each row with its neighbours, from the second row up to the second-to-last, which must have the same number of cells as the row before it.
   - **Trailing separator:** some banks (OP) end the header or a row with a trailing separator, producing one extra empty cell. A difference of exactly one is allowed when the longer row ends with an empty cell.
   - **Ignored:** the last row in the window, which may be cut off.
   - **Too few cells:** any row checked with fewer than two cells makes it not a CSV.
4. Otherwise return true.

The tests in `csv.test.ts`, `csvPankit.test.ts`, `tunnista.test.ts` and `pariteetti.test.ts` are the acceptance suite. Real bank samples (OP, Nordea, S-Pankki, Danske, …) live there.

## T5 `ehdotaCsvSarakkeet(taulukko)` (`packages/engine/src/tiliote/tiedosto/csvArvaus.ts`)

Suggests a column mapping (`CsvSarakkeet`, see `csv.ts`) for an unknown bank CSV from its header texts and cell values. The user then corrects it in the UI. Use the helpers exported by `csv.ts`: `PVM_MUODOT`, `lueCsvPvm`, `lueCsvSumma`. From `@penni/validator` use `tarkistaIban`, `tarkistaViite` and `tarkistaRfViite`.

**Cell types:**
- **empty:** only whitespace.
- **date:** one of `PVM_MUODOT`; remember which.
- **IBAN:** the whitespace-stripped value passes `tarkistaIban` and doesn't start with "RF".
- **payment reference:** Finnish or RF.
- **money:** `lueCsvSumma` accepts it.
- **text:** anything else.

Check in that priority order, since a value can look like several.

**Column type:** the common type of all non-empty cells in the column.
- A money/reference mix counts as money, because small amounts can look like reference numbers.
- Any other mix counts as text.
- A column with no non-empty cells is empty.

**Role assignment.** Headers are compared case-insensitively. Each column gets at most one role, the first that applies in this priority order. Roles marked "first" are taken by the first matching column only.
1. **Date (first):** `pvm` and its `pvmMuoto`.
2. **Balance (first):** a money column whose header contains "saldo" becomes `saldo`.
3. **Debit/credit pair:** if the file has a money column whose header contains "debet" and another containing "kredit", those become `debet` and `kredit`, and `maara` stays unset.
4. **Amount (first):** otherwise, the first money column becomes `maara`.
5. **IBAN (first):** the first IBAN column becomes `iban`.
6. **Reference (first):** the first column of reference type, or whose header contains "viite", becomes `viite`.
7. **Archive ID (first):** a header containing "arkisto" becomes `arkistotunnus`.
8. **Currency (first):** a header containing "valuutta" or "currency" becomes `valuutta`.
9. **Names (all matches):** headers containing "saaja", "maksaja" or "vastapuoli" but not "tili" are all added to `nimi`, in order.
10. **Messages (all matches):** headers containing "selite", "viesti" or "kuvaus" are all added to `viesti`, in order.

**Defaults:** with no date column, `pvm` is 0 and `pvmMuoto` is `'d.m.yyyy'`. `nimi` and `viesti` are arrays, possibly empty.

The acceptance suite is `csvArvaus.test.ts` and the CSV tests above.

---

## D1 Finnish bank BICs and names (`packages/validator/src/iban.ts`: `bic`, `PANKIT`, `pankki`)

Rebuild from Finance Finland's official list "Suomalaiset rahalaitostunnukset ja BIC-koodit", dated 16.3.2026 (<https://www.finanssiala.fi/aiheet/suomalaiset-rahalaitostunnukset-ja-bic-koodit/>). These are public identifier facts. Cite the source and its date in a comment.

**The list:**

| Rahalaitostunnus | BIC | Rahalaitos |
|---|---|---|
| 405, 497 | HELSFIHH | Aktia Pankki |
| 714 | EVSEFIHH | Alisa Pankki |
| 717 | BIGKFIH1 | Bigbank |
| 713 | CITIFIHX | Citibank |
| 8, 34 | DABAFIHH | Danske Bank A/S, Suomen sivuliike |
| 37 | DNBAFIHX | DNB Bank ASA, Finland Branch |
| 799 | HOLVFIHH | Holvi |
| 792 | IVPYFIH2 | Ivy Pay |
| 796 | NARYFIH2 | Narvi Payments |
| 1, 2 | NDEAFIHH | Nordea Pankki (Nordea) |
| 5 | OKOYFIHH | OP Ryhmä |
| 794 | PASXFIH2 | PaySaxas Oy |
| 470–479 | POPFFI22 | POP Pankit (POP) ja Bonum Pankki |
| 718 | UASNFIH2 | Saldo Bank UAB Suomen sivuliike |
| 719 | NOLFFIH2 | Northmill Bank AB |
| 33 | ESSEFIHX | Skandinaviska Enskilda Banken (SEB) |
| 36, 39 | SBANFIHH | S-Pankki |
| 715, 400, 402, 403, 406–408, 410–412, 414–421, 423–432, 435–452, 454–464, 483–493, 495–496 | ITELFIHH | Säästöpankkien Keskuspankki, Säästöpankit (Sp) ja Oma Säästöpankki |
| 793 | TRYEFIH3 | TrueLayer (Ireland) Ltd, Suomen sivuliike |
| 797 | TRYEFIH2 | TrueLayer (Ireland) Ltd, Suomen sivuliike |
| 795 | WAMOFIH2 | Wamo Solutions Oy |
| 6 | AABAFI22 | Ålandsbanken (ÅAB) |

**Identifier length** (from the same document), counted from the start of the account part, after `FI` and the two check digits:
- 3-prefixed identifiers are two digits.
- 4-, 71- and 79-prefixed identifiers are three digits.
- 72–78 are four digits (none are allocated yet).
- All others are one digit.

**Behaviour:**
- `bic(iban)` returns the BIC for a valid-looking `FI` IBAN whose identifier is in the list, else `''`. Non-FI returns `''`.
- `pankki(iban)` returns a short display name for the BIC, `''` if unknown. Use names a user recognises on a bank statement: "Aktia", "Nordea", "OP", "Danske Bank", "S-Pankki", "Säästöpankki", "POP Pankki", "Ålandsbanken", "Holvi", "SEB", "DNB", "Bigbank", "Citibank", "Alisa Pankki", and the official names for the payment institutions.
- Represent the table as data (prefix → BIC), not as an if-chain, and derive the lookup from the length rule.
- Handelsbanken, Swedbank and Viva Payment are no longer in the official list. Their old prefixes now return `''`; update tests that expected them.

## D2 Label and text rewrites

Rewrite these user-visible strings in Penni's own words. Codes, keys, values and behaviour stay exactly as they are. Only the human-readable text changes.

**Allowed sources and rules:**
- You may use statutory terms and official field names as they are, for example the names of OmaVero periodic tax return fields (Vero.fi) or terms defined in the VAT Act (AVL) such as "yhteisömyynti" or "käännetty verovelvollisuus". A label that *is* the legal term may stay that term.
- Everything else must be new wording: plain Finnish, consistent with Penni's UI tone (calm, short, sentence case).
- Don't paraphrase word for word. Decide what the user needs to know and write that.

**Where the strings are:**
- **Account-type descriptions:** `packages/engine/src/accounts/luonne.ts`, `TYYPIT` → `kuvaus`.
- **VAT-type labels:** `packages/engine/src/alv/koodit.ts`, `VEROTYYPIT` → `selite`, together with any other label tables in that file.
- **VAT breakdown headings:** `packages/engine/src/resources/alvErittely.ts`, `LISANIMET` and the group headings near it.
- **Gross-entry adjustment posting texts:** `packages/engine/src/resources/alvLaskelma.ts`, around lines 92–102. Only the strings; the logic is phase 4.
- **OmaVero line labels:** `apps/web/src/alv/alvKoodit.ts` (`KOODINIMET`, fields 301–320). Use Vero's current form field names (2026 rates 25.5 %, 13.5 % and 10 %). Drop any outdated rate in a label, such as "14" or "24".
- **Delete confirmation:** `apps/web/src/alv/IlmoitusHistoria.tsx`.
- **Income-tax accrual voucher title:** `packages/engine/src/resources/tulovero.ts` line ~190.
- **Generated TITO reference-payment summary text:** `packages/engine/src/tiliote/tiedosto/tito.ts` line ~156.
- **Dashboard tips:** `apps/web/src/kojelauta/huomiot.ts`, titles and body texts. Keep the conditions and links.
- **E-archive integrity page paragraph:** `apps/web/src/arkisto/ArkistoEtusivu.tsx`, `varmenneHtml`, ~lines 115–153.

Update every test that asserts an old string, including `apps/web/src/routes/alv.test.tsx`.

## X1 Gross-entry VAT tests (`packages/engine/src/resources/alvLaskelma.test.ts`)

The three ported "golden" cases have been removed; the marker comment `KITSAS-IRROTUS` shows where. Write your own cases with your own amounts at 2026 rates, using the helpers already in that file (`seed`, `brutto`, `tallennaTosite`, `haeAlvLaskelma`, `tallennaAlvTilitys`, `saldot`, `tasapainossa`). Cover:
- **Gross sale** (code 12) at 25.5 %: the VAT return shows the output VAT on the right field, and the payable amount equals it. After `tallennaAlvTilitys`, the sales account holds the net amount, the VAT liability account is cleared, and the tax liability holds the VAT.
- **Gross purchase** (code 22) at a reduced rate (13.5 % or 10 %): deductible VAT, negative payable. After the settlement, the purchase account holds the net amount and the tax account is in debit.
- **A large gross sale** where rounding matters, with the VAT computed by hand as `round(gross × rate / (100 + rate))` to the cent.

Compute every expected value yourself from the VAT rule. Don't reuse removed numbers.

## X2 Euro tests (`packages/euro/src/euro.test.ts`)

The ported block at the end of the file has been removed; see the marker comment. Using your own values, write tests for `Euro` (read `packages/euro/src/euro.ts` for the contract):
- dot-decimal parsing, including negatives and one-decimal input;
- amounts under one euro;
- formatting cents to a string, including a negative amount under one euro;
- addition;
- equality;
- thousands-spaced comma-decimal strings with a leading sign.
