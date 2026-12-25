# Phase 4 specs: engine clean-room rewrites

**Date:** 2026-11-29

Each section describes *what* a piece does, never *how*. The implementer works from this document, Penni's public interfaces (types, callers, helpers in other files) and the existing behaviour tests. The implementer must not read:
- `kitsas-source/**` (here or in any other checkout);
- the replaced code in git history (`git log -p`, `git show`, `git blame`, `git diff` against earlier commits on these files);
- the old implementation in any other checkout of the repository (`~/git/penni`, `~/git/penni-mas`, …).

The old implementations have been removed from the working tree and replaced with stubs that throw `KITSAS-IRROTUS`. Exported names, signatures and the exported types stay; write your own internal helpers, structure and comments. Comments must not cite Kitsas files or line numbers.

Existing tests are the acceptance suite. If a test only pins an incidental detail of the old implementation and contradicts this spec, follow the spec and change the test, and say so in your report. Add tests for spec points the suite does not cover.

Common conventions:
- Money is integer cents (`Cents` from `@penni/euro`). "Round" means to the nearest cent with halves away from zero (`roundHalfAway`).
- A *posting* is a `TositeVienti`. "On the debit side" means `debet` holds the amount and `kredit` is 0, and the other way round. Amounts may be negative (credit notes); a negative amount stays on the side named, unless a section says otherwise.
- VAT codes: `AlvKoodi` and `veroTyyppi()` in `alv/koodit.ts`. A VAT-leg code is the base code plus an offset (`ALVKIRJAUS` 100 = output VAT, `ALVVAHENNYS` 200 = deductible VAT, `MAKSUPERUSTEINEN_KOHDENTAMATON` 400 = cash-basis holding).
- Posting types: `VientiTyyppi` in `vouchers/enums.ts`. A purchase-side posting type is `OSTO` + kind, a sales-side one `MYYNTI` + kind.
- Singleton system accounts are resolved with `tiliTyypilla(chart, Luonne.X)`.

---

## T6 Report-layout evaluator (`packages/engine/src/resources/raporttiKaava.ts`, `raportti.ts`)

A report layout (`RaporttiMaaritys`) is a list of row definitions. Each row definition may have:
- `L`: the formula (string, may be missing or empty);
- `S`: indent (number, default 0);
- `V`: number of blank lines before the row (number, default 0);
- `M`: style string; the row is bold when it contains `bold`;
- a label per language code (`fi`, `sv`, …; missing = empty string).

Non-string / non-number values count as missing.

### `jasennaKaava(kaava)`

Parses a formula into `KaavaTiedot`:
- **Ranges** (`alueet`): every run of 1–8 digits, optionally followed by `..` and an upper bound of 0–8 digits. `A..B` is the range A–B. `A` alone, or `A..` with an empty upper bound, is the range A–A. Ranges appear in formula order.
- `otsikko`: the formula contains `h` or `H` (heading row: shows no amount, never adds to the running total).
- `naytaTyhja`: the formula contains `S` or `H` (shown even when empty).
- `laskeSummaan`: the formula does **not** contain `==`.
- `lisaaValisumma`: the formula contains `=` and does not contain `==` (running-subtotal row).
- `naytaErittelyt`: contains `*`.
- `vainTulot`: contains `+`. `vainMenot`: contains `-`.

### `tilitAlueille(alueet, tilit)`

`tilit` are account numbers as strings. An account falls in a range when its first *n* characters, compared as strings, are ≥ the lower bound (n = length of the lower bound) **and** its first *m* characters are ≤ the upper bound (m = length of the upper bound). Example: `3..9` covers 3000–9999; `30..34` covers 3000–3499; `4` covers every account starting with 4.

Returns the matching accounts as numbers, each once, in the order of `tilit`.

### `tulkitseRaportti(maaritys, saldot, chart, kieli = 'fi', valinnat = {})`

`saldot` maps account number to its already sign-normalised balance (income positive, expenses negative; never flip signs). The *candidate accounts* are the keys of `saldot`, considered in ascending **string** order of the number. Leaf accounts are chart entries with `otsikkotaso === 0`.

Rows are produced in layout order. For layout row *i* (`kaavarivi` = *i*, 0-based):

1. **Blank lines.** Emit `V` spacer rows `{ teksti: '', sisennys: 0, lihava: false, arvo: null, tyhja: true }` (no `kaavarivi`), but never two spacer rows in a row in the output: a spacer is not added when the last output row is already a spacer. Spacers are emitted even if the row itself is then left out.
2. **Title row** (empty formula): emit `{ teksti, sisennys, lihava, arvo: null, kaavarivi }`. A title row does not change the "previous row was a subtotal" state (step 3).
3. **Repeated subtotal.** Outside `kaikkiRivit` mode, a subtotal row (`lisaaValisumma`) is left out entirely when the previous *emitted formula row* was also a subtotal. Title rows are transparent for this; rows left out as empty (step 6) and left-out subtotals do not change the state.
4. **Row sum.** The row's accounts are the candidate accounts in its ranges. The row sum adds their balances, except that with `+` only accounts whose leaf chart entry has the `Luonne.TULO` nature (`onko`), and with `-` only `Luonne.MENO` accounts, are added; an account with no leaf entry is then not added.
5. **Running total and subtotals.** Unless the formula has `==` or is a heading, the row sum is added to the running total (which starts at 0 for the report). A subtotal row's amount is its row sum plus the running total *after* that addition. Any other row's amount is its row sum.
6. **Empty rows.** A row that is not a subtotal, has no accounts in its ranges (step 4 filtering does not count) and is not `naytaTyhja` is left out.
7. **Output.** Emit `{ teksti, sisennys, lihava, arvo, kaavarivi }` where `arvo` is `null` for heading rows, else the amount.
8. **Details.** When `valinnat.erittelyt` is on and the formula has `*`, follow the emitted row with one row per account of the row that has a leaf chart entry, passes the `+`/`-` filter and has a non-zero balance, in candidate order: `{ teksti: '<numero> <nimi>', sisennys: S + 1, lihava: false, arvo: balance, tili: numero, kaavarivi: i }`. The name is the leaf entry's `nimi[kieli]`, else `nimi.fi`, else empty.

**`kaikkiRivit` mode.** No row is left out by steps 3 or 6. Instead:
- title rows carry `kaavaLaji: 'otsikko'`;
- subtotal rows carry `kaavaLaji: 'valisumma'`;
- rows step 6 would leave out carry `kaavaLaji: 'ohitettava'` (with their amount, which is 0 or a heading `null`);
- other rows carry no `kaavaLaji`.

Outside this mode no row has `kaavaLaji`. Spacer and detail rows never have it.

`laadiRaportti` and `haeRaporttiMaaritys` are not part of this task; leave them as they are.

---

## T7 VAT legs of taxable rows: `generoiVeroviennit(rivit, chart, maksuperusteinen = false)` (`packages/engine/src/alv/generoiVeroviennit.ts`)

Expands each `VerollinenRivi` into its base posting and VAT postings. Pure; integer cents. Output: for each input row in order, that row's postings in the order below.

**Every posting** has `tili`, `debet`/`kredit` (amount on one side, other side 0), `pvm` = the row's date, `alvKoodi`, `alvProsentti`, `tyyppi`. It also gets:
- `kohdennus` when the row's `kohdennus` is defined (0 included);
- `merkkaukset` when `normalisoiMerkkaukset(row.merkkaukset)` returns a list;
- `selite` when the row's `selite` is a non-empty string.

The *base side* is the row's `puoli`. The *kind base* is `VientiTyyppi.OSTO` when `puoli` is `debet` and `VientiTyyppi.MYYNTI` when it is `kredit`. Types below are kind base + `KIRJAUS` / `ALVKIRJAUS` / `VAHENNYSKELVOTON`.

**Code classes** come from `veroTyyppi(alvKoodi)`:
- *reverse charge*: its `kaanteinen`;
- *zero class*: its `nollalaji`. A code `veroTyyppi` doesn't know is in the zero class only when it is `EIALV`;
- *margin scheme*: its `marginaali`.

The deduction right (`alvVahennys`) defaults to true.

1. **Margin scheme:** one posting of the entered amount on the base side, entered code and rate, type `KIRJAUS`. Nothing else for this row.
2. **Rate:** the effective rate is 0 in the zero class, else the entered `alvProsentti`.
3. **Cash basis:** applies when `maksuperusteinen` is true **and** the code is `OSTOT_NETTO` (21), and never for any other code (reverse charge included).
4. **Amounts** at the effective rate:
   - gross entry: gross = entered, net = `nettoBrutosta(entered, rate)`, VAT = gross − net;
   - net entry: net = entered, gross = `bruttoNetosta(entered, rate)`, VAT = gross − net.
5. **Base posting** on the base side, type `KIRJAUS`, effective rate.
   - Amount: the net for `MYYNNIT_NETTO`, `OSTOT_NETTO` and reverse-charge codes, otherwise the gross.
   - Code: `MAKSUPERUSTEINEN_OSTO` (28) under cash basis, otherwise the entered code.
6. Zero-class codes and the gross codes `MYYNNIT_BRUTTO`/`OSTOT_BRUTTO` get nothing more.
7. **Deductible leg** for `OSTOT_NETTO` or reverse-charge codes with the deduction right: the VAT on the base side, type `ALVKIRJAUS`, effective rate.
   - Under cash basis: the `KOHDENTAMATONALVSAATAVA` account, code `MAKSUPERUSTEINEN_OSTO + MAKSUPERUSTEINEN_KOHDENTAMATON` (428). Missing account → `ResourceError('EIKOHDENTAMATONTILIA', 'Maksuperusteisen alv:n kohdentamaton saatavatili puuttuu tilikartasta')`.
   - Otherwise: the `ALVSAATAVA` account, code = entered + `ALVVAHENNYS`. Missing account → `ResourceError('EIALVTILIA', 'ALV-tiliä (saatava) ei löydy tilikartasta')`.
8. **Output leg** for `MYYNNIT_NETTO` or reverse-charge codes: the VAT to the `ALVVELKA` account, code = entered + `ALVKIRJAUS`, type `ALVKIRJAUS`, effective rate.
   - Side: for `MYYNNIT_NETTO` the base side; for reverse charge the opposite of the base side.
   - Missing account → `ResourceError('EIALVTILIA', 'ALV-tiliä (velka) ei löydy tilikartasta')`.
9. **Non-deductible reverse charge** (reverse charge without the deduction right): the VAT to the row's own account on the base side, code `VAHENNYSKELVOTON` (932), type `VAHENNYSKELVOTON`, effective rate.

`OSTOT_NETTO` without the deduction right therefore produces only the base posting. Legs are emitted even when the VAT is 0. A missing system account is an error only when a leg needs it.

---

## T8 Voucher validation: `tarkasta(tosite, ctx)` (`packages/engine/src/validation/tarkasta.ts`)

Pure. Returns one `Violation` per distinct code found. The order and severity follow the existing `ORDER` and `SEVERITY` tables in the file; keep them, and keep `voiValmistua`. Dates are ISO strings compared as strings.

The **date checks** apply to the voucher date and to every posting date:
- not a valid date (`onkoPvmValidi`) → `PVMPUUTTUU`;
- before `kausiAlkaa` or after `kausiLoppuu` → `EIAVOINTAKUTTA`;
- otherwise, when `tilitPaatetty` is set and the date is on or before it → `PVMLUKITTU`.

The range check runs even for an invalid date.

Per posting:
- `TILIPUUTTUU`: non-zero `debet` or `kredit`, and the chart has no entry with that number.
- `PVMALV`: `alvKoodi` non-zero and `ctx.onkoAlvIlmoitettu(posting date)`, unless the voucher type is `TositeTyyppi.ALVLASKELMA`.
- `ALVITON_ALVKIRJAUS`: `ctx.onkoAlvVelvollinen(posting date)` is false, and the posting has a code other than `EIALV` or a rate above 0.
- `ERA_ILMAN_ERITTELYA`: all of the following hold:
  - the posting has a non-zero `era`;
  - its account is in the chart (first entry with that number);
  - the account is not itemised (`eritellaankoTase` false);
  - its nature includes neither `KOHDENTAMATONALVVELKA` nor `KOHDENTAMATONALVSAATAVA` (`onko`).

Whole voucher:
- `EITASMAA`: total debit ≠ total credit, except for vouchers of type `TositeTyyppi.TILINAVAUS`.
- `EITASMAAPVM`: grouping the postings by posting date, some date's debit − credit is not 0. No type is exempt.

---

## T9 Gross-entry adjustment (`packages/engine/src/resources/alvLaskelma.ts`: `laskeBruttoOikaisut`, `bruttoOikaisuViennit`)

Gross recording (codes `MYYNNIT_BRUTTO` 12 and `OSTOT_BRUTTO` 22) books the whole taxable amount on the income or expense account with no VAT leg. The VAT inside it is separated when the VAT return is filed, once per (code, rate, account) group.

### `laskeBruttoOikaisut(viennit)` (exported, returns `BruttoOikaisu[]`)

- Consider postings with code 12 or 22 whose `tyyppi` is not `VientiTyyppi.BRUTTOOIKAISU` (earlier adjustments are not adjusted again).
- Group by (code, rate key, account). The rate key is `round(alvProsentti × 100)` (25.5 % → 2550). It is the `kanta` field.
- A group's `brutto` is the sum over its postings of the natural side: for codes read from the debit side (`debetistaKoodilla`) debit − credit, else credit − debit. So for 12 it is credit − debit, and for 22 debit − credit.
- `netto` = brutto × 10000 / (10000 + kanta), rounded once for the group sum (not per posting).
- `vero` = brutto − netto.
- Every group is returned, a zero one included.
- Order: by code, then `kanta`, then account, all ascending.

### `bruttoOikaisuViennit(oikaisut, chart, pvm, tilit)` (module-internal)

For each adjustment in order, skipping those with `vero` 0, emit two postings. Both have:
- `pvm`;
- rate `kanta / 100`;
- type `VientiTyyppi.BRUTTOOIKAISU`;
- `selite` = `bruttoOikaisuSelite(o, chart)`.

The VAT account is `tilit.alvVelka` for sales (12) and `tilit.alvSaatava` for purchases (22). When it is `undefined` → `ResourceError('EIALVTILIA', 'ALV-tili puuttuu tilikartasta')`.

1. **The VAT moves off the income/expense account,** code 12/22. For sales a positive VAT goes on the debit side, for purchases on the credit side.
2. **The VAT goes to the VAT account,** code `oikaisunVerokoodi(o)` (112 / 222). For sales a positive VAT goes on the credit side, for purchases on the debit side.

A negative VAT goes, as its absolute value, on the opposite side in both postings. Nothing else in the file is part of this task.

---

## T10 Sales-invoice postings: `generoiLaskunViennit(syote)` (`packages/engine/src/laskutus/generoiLaskunViennit.ts`)

Turns invoice rows into a balanced voucher: one counter posting, then revenue postings, then VAT postings. Keep `LaskuTilit` and `LaskunViennitSyote`.

**Rows:**
- A row's net is `nettoYhteensaCents(row)`. Rows with net 0 are ignored.
- *Advance invoice* = `maksutapa === Maksutapa.ENNAKKOLASKU`. A *deduction row* is a row with `ennakkoTosite` set (not null/undefined) on an invoice that is not an advance invoice: it deducts an advance billed earlier.
- **Revenue account:**
  - advance invoice: `tilit.ennakkotili` for every row;
  - deduction row: the row's `tili`, else `tilit.ennakkotili`;
  - otherwise: the row's `tili`, else `tilit.oletusMyynti`.
- **Cost centre and tags:** a deduction row has none. Other rows have `kohdennus` (missing = 0) and `normalisoiMerkkaukset(merkkaukset)`.

**Groups:**
- *Revenue groups* collect rows with the same (account, cost centre, `alvKoodi`, `alvProsentti`, normalised tag list), keeping deduction rows apart from the other rows. A group's net is the sum of its rows' net. Groups keep the order in which they first appear.
- *VAT groups* collect **all** counted rows, deduction rows included, by (`alvKoodi`, `alvProsentti`), with the same net sum and order rule.

**Postings.** Each one has `pvm` and, when `otsikko` is non-empty, `selite = otsikko`.

1. **Counter posting** (first):
   - account by payment method: `KATEINEN` → `tilit.kateinen`, `KORTTIMAKSU` → `tilit.kortti`, advance invoice → `tilit.ennakkosaatavat`, otherwise `tilit.saatava`;
   - `debet` = total net of all revenue groups (deduction groups included) + total VAT of the VAT postings; `kredit` 0. It may be negative;
   - `alvKoodi` 0, `alvProsentti` 0, type `MYYNTI + VASTAKIRJAUS`;
   - no `era` (the resource layer sets it).
2. **Revenue postings,** one per non-deduction group in order:
   - `kredit` = group net, `debet` 0, rate = group rate, type `MYYNTI + KIRJAUS`;
   - code: a group with `MYYNNIT_NETTO` posts `ENNAKKOLASKU_MYYNTI` (51) on an advance invoice, else `MAKSUPERUSTEINEN_MYYNTI` (18) when `maksuperusteinen`, else 11. Other codes are posted as they are;
   - `kohdennus` only when non-zero; `merkkaukset` (a copy) when the group has tags;
   - `jaksoalkaa`/`jaksoloppuu` from `jakso` when given, except on an advance invoice.
3. **Deduction postings,** one per deduction group in order:
   - `debet` = −(group net), `kredit` 0. A deduction row's negative net becomes a positive debit;
   - the group's code and rate, type `MYYNTI + KIRJAUS`;
   - no cost centre, tags or period.
4. **VAT postings,** one per VAT group with code `MYYNNIT_NETTO`, in order:
   - VAT = round(group net × rate / 100); a group whose VAT is 0 gets no posting;
   - `kredit` = VAT, `debet` 0, type `MYYNTI + ALVKIRJAUS`, group rate;
   - account and code: advance invoice → `tilit.ennakkoAlv`, code 451 (`ENNAKKOLASKU_MYYNTI + MAKSUPERUSTEINEN_KOHDENTAMATON`); else `maksuperusteinen` → `tilit.kohdentamatonAlvVelka`, code 418; else `tilit.alvVelka`, code 111.

   Groups with any other code get no VAT posting.
