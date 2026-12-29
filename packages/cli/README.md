# @penni/cli

Agent interface to a local `.penni` bookkeeping database. Build, export, and draft vouchers
via JSON, on the command line or as an MCP server. Designed for LLM agents: structured I/O, no GUIs,
and writes limited to drafts and attachments — nothing an agent does is booked.

## Install & run

```bash
# build the CLI
pnpm --filter @penni/cli build

# invoke directly (needs a book: --kirja or $PENNI_KIRJA, see below)
node packages/cli/dist/index.js --kirja kirja.penni perustiedot

# or put a `penni` binary on PATH: `pnpm --filter @penni/cli link` does NOT work (pnpm's
# `link` rejects --filter). Run link from the package directory instead:
cd packages/cli && pnpm link --global
penni --kirja kirja.penni perustiedot
```

## MCP server

`penni mcp` serves the same tools over the Model Context Protocol (stdio), for Claude Desktop, Claude Code,
Codex and any other local MCP client.

The Mac app contains the server, so nothing needs to be built or installed. The app's **Tekoäly**
page gives the finished command for the open book; it looks like this:

```bash
# Claude Code
claude mcp add --scope user penni -- /Applications/Penni.app/Contents/MacOS/Penni mcp \
  --kirja ~/kirjanpito/kirja.penni --kansio ~/kirjanpito/kuitit
# Codex
codex mcp add penni -- /Applications/Penni.app/Contents/MacOS/Penni mcp \
  --kirja ~/kirjanpito/kirja.penni --kansio ~/kirjanpito/kuitit
```

Claude Desktop (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "penni": {
      "command": "/Applications/Penni.app/Contents/MacOS/Penni",
      "args": [
        "mcp",
        "--kirja", "/Users/me/kirjanpito/kirja.penni",
        "--kansio", "/Users/me/kirjanpito/kuitit"
      ]
    }
  }
}
```

The app binary runs every command below when the command word comes first
(`…/MacOS/Penni perustiedot --kirja kirja.penni --json`). It opens no window and does not touch a
Penni that is already running. The Mac App Store build does not offer this. From a clone, use
`node /path/to/penni/packages/cli/dist/index.js` in place of the app binary.

- `--kirja <path>` (or `$PENNI_KIRJA`) — the one book the server opens. It is opened per call, so the
  desktop app can stay open.
- `--kansio <path>` — a folder the server may read statements and receipts from; repeat for
  several. Without it no file can be read. Symlinks are resolved first, so a link cannot lead
  outside. Relative paths are resolved from the first folder.
- `--vain-luku` — read tools only, and the book is opened for reading only. A book saved by an older
  Penni version must first be opened once in the app: this mode never upgrades it.
- `--palkat` — show individual payroll vouchers and private persons' names. Without it the server
  withholds them (payroll totals stay visible in reports and balances), see below.

### What is withheld by default

Every tool result passes one filter (`src/yksityisyys.ts`). It is best effort, not a guarantee: it
recognises payroll and people from names and account numbers. Without `--palkat`:

- **Payroll vouchers** (type Palkka, or any voucher with an entry on a wage account) keep their id,
  date, number and account numbers. Title, descriptions, amounts and attachment names are withheld,
  and the agent cannot edit or delete such a draft.
- **Employees' names** (the payroll register and payroll runs) are replaced in all text, in either
  name order and with or without ä/ö.
- **Payments to employees**: a voucher that pays from a bank or cash account and has an employee's
  name or surname, or a wage word, in its title, reference, descriptions or attachment names is
  withheld like a payroll voucher, whatever account it uses. Expense reimbursements are included.
- **Private customers' names** are replaced: a customer with no business ID whose name has no company
  form (Oy, Ab, ry, …). A one-word name is replaced only on that customer's own vouchers.
- **Salary rows on a statement** lose their name, reference and amount. A row counts as salary when
  it is matched to payroll, names an employee, or has a wage word (palkka, tilinauha, lomaraha, …) in
  its name, reference, suggested title or matched receipt. On outgoing rows the surname alone is
  enough, so a supplier with the same surname is withheld too. Payslips among the receipts are
  recognised the same way. A statement with such a row returns only whether
  the balances match (`tasmaa`), not the balances, sums or differences.

**Payroll totals stay visible.** Reports and account balances are not filtered, because the job needs
them: an agent sees the wage accounts' totals, and with one employee that total is the salary.

Also not withheld: the owner's name, pension and insurance invoices, private suppliers, and names written in another form
(nicknames, inflected forms, surname alone). The files in `--kansio` are not filtered either if the
agent can read them itself. A result that had something withheld has a `piilotettu` field, and the
server refuses to write a `[… piilotettu]` placeholder back to the book.

The plain commands below pass the same filter and take the same `--palkat`.

### Receipts from email

`puuttuvat_kuitit` lists the purchases that have no receipt, with search words and dates. An agent
that has its own access to the user's mail can look for them, save the PDF to the `--kansio` folder
and attach it with `liite_lisays`. Penni itself never reads mail.

`liite_lisays` and `tiliote` take a file path (`polku`, `kuittikansio`) here instead of file content;
the other tools have the schema shown by `penni ohje --json`. Errors come back as a tool error with
`{virhe, koodi}`. Writes are logged with the source `mcp:<client name>`.

## A month with an agent

```bash
# 1. look: balances, which receipts match, what is missing, and the account and VAT each draft
#    would get (`kirjaus`); rows in `ilmanEhdotusta` need an account from you
penni tiliote tiliote-02.pdf --kuitit kuitit/ --json
penni tilit --tyyppi meno
# 2. draft the rows with the right accounts (VAT comes from the receipts), attach the matching
#    receipts, keep the statement as a voucher. Without --rivit every row is drafted as shown in 1.
penni --agentti claude-code tiliote tiliote-02.pdf --kuitit kuitit/ --luonnokset --tallenna-tiliote \
  --rivit '[{"nro":1,"tili":7300},{"nro":2,"tili":7330}]' --json
# 3. more receipts turned up: run it again — nothing is drafted twice, receipts are attached
#    to the vouchers that have none
penni --agentti claude-code tiliote tiliote-02.pdf --kuitit kuitit/ --luonnokset --json
# 4. fix or remove a draft
echo '{"otsikko": "Adobe Creative Cloud"}' | penni --agentti claude-code muokkaa 42 --json
penni --agentti claude-code poista-luonnos 43 --json
```

A human then checks the drafts in Penni and books them.

## Global flags

- `--kirja <path>` — book path (SQLite `.penni` file). Required: supply via flag or `$PENNI_KIRJA` env var.
- `--json` — output as JSON (default: human text). Errors go to stderr as `{virhe, koodi}`;
  exit code is always 1 on error.
- `--agentti <nimi>` — attribute this CLI call to an agent in the audit log (e.g. `--agentti claude-code`).
  Default: `'cli'`. Visible in the `lahde` field of voucher records.
- `--help`, `-h` — help for the command: `penni tiliote --help` is the same as `penni ohje tiliote`.

## Commands

### `perustiedot`

Book metadata: company name, Y-tunnus, legal form, VAT status, the current fiscal year, and
today's date. Call this first.

```bash
penni perustiedot --json
```

Output:
```json
{
  "nimi": "Testi Oy",
  "ytunnus": null,
  "muoto": null,
  "alvVelvollinen": true,
  "pvm": "2026-08-15",
  "tilikausi": { "alkaa": "2026-01-01", "loppuu": "2026-12-31" },
  "tilitPaatetty": null
}
```

### `tilikaudet`

List all fiscal years defined in the book.

```bash
penni tilikaudet
```

### `tilit [--haku <teksti | numeron alku>] [--tyyppi meno|tulo|varat|velat]`

Search the chart of accounts. `--haku` matches part of the name or the start of the number (`73` =
accounts 73xx). `--tyyppi` lists every account of that class without a cut: expenses, income,
assets or liabilities. Otherwise at most 50 accounts are returned; `piilossa` says how many were
left out and `vihje` how to narrow the search.

```bash
penni tilit --tyyppi meno
penni tilit --haku 73
penni tilit --haku pankkitili --json
```

### `saldot --pvm <YYYY-MM-DD> [--alkupvm <YYYY-MM-DD>] [--tili <numero> ...]`

Account balances. `--pvm` defaults to today. Repeat `--tili` to filter.

```bash
penni saldot --pvm 2026-06-30 --tili 1930 --tili 3000
penni saldot --alkupvm 2026-01-01 --pvm 2026-06-30 --json
```

### `raportti <muoto> --pvm <YYYY-MM-DD> [--alkupvm <YYYY-MM-DD>]`

Render a report layout, e.g. `tulos/yleinen` (income statement) or `tase/yleinen` (balance
sheet) — the format id as stored in the book's report layouts (see `charts/penni/raportit.json`
for the full list). Requires the format id as a positional arg and `--pvm` (period end date);
an unknown `muoto` fails with `koodi: EIRAPORTTIA`, a missing `--pvm` fails validation.

```bash
penni raportti tulos/yleinen --pvm 2026-06-30 --json
penni raportti tase/yleinen --pvm 2026-06-30
```

### `tositteet [--alkaen <YYYY-MM-DD>] [--loppuen <YYYY-MM-DD>] [--teksti <...>] [--sarja <...>] [--bucket kirjanpidossa|luonnos|saapuneet|malli|poistetut]`

Search vouchers. Filters are AND-combined; `--bucket` restricts by voucher state (default: `kirjanpidossa`, finalized and booked).

```bash
penni tositteet --alkaen 2026-02-01 --loppuen 2026-02-28 --json
penni tositteet --bucket luonnos
penni tositteet --teksti "konsultointi" --bucket kirjanpidossa
```

### `tosite <id>`

Fetch a single voucher by ID: header fields, the partner, every ledger entry with its VAT code
and rate, and the attachment list (metadata only — never the file data). Copy `alvKoodi` /
`alvProsentti` from an earlier similar voucher when drafting a new one.

```bash
penni tosite 1 --json
```

Output:
```json
{
  "id": 1,
  "pvm": "2026-02-01",
  "tyyppi": 100,
  "tila": 100,
  "sarja": "",
  "tunniste": 1,
  "otsikko": "Toimistotarvikkeet",
  "kumppani": { "id": 3, "nimi": "Testi Oy" },
  "viennit": [
    {
      "tili": 4010,
      "debet": { "sentit": 10000, "eur": "100,00 €" },
      "kredit": { "sentit": 0, "eur": "0,00 €" },
      "pvm": "2026-02-01",
      "alvKoodi": 26,
      "alvProsentti": 25.5,
      "selite": null
    }
  ],
  "liitteet": [
    {
      "id": 5,
      "nimi": "kuitti.pdf",
      "tyyppi": "application/pdf",
      "koko": 48213,
      "sha": "9f2c…",
      "luotu": "2026-02-01T10:00:00.000Z"
    }
  ]
}
```

`kumppani` is `null` when the voucher has no partner (`nimi` is `null` if the partner id no
longer resolves); `koko` is the file size in bytes. Text mode prints the header fields as
`avain: arvo` lines followed by a `viennit:` table and a `liitteet:` table. It names the codes
(`tyyppi: meno (100)`, `tila: luonnos (50)`) and leaves out the number of a draft; JSON has the raw
values.

### `viennit [--tili <numero>] [--alkaen <YYYY-MM-DD>] [--loppuen <YYYY-MM-DD>] [--alvprosentti <n>] [--raja <n>]`

List posted ledger entries (vouchers with `tila >= 100`), filtered by the entry's own date.
Each row links back to its voucher: `tosite` is the voucher id (pass it to `penni tosite`),
`tunniste` its number and `otsikko` its subject. `alvKoodi` + `alvProsentti` show how VAT was
booked. `--raja` defaults to 200 rows on the CLI; `lukumaara` always carries the full count.

```bash
penni viennit --tili 1930 --alkaen 2026-01-01 --loppuen 2026-06-30 --json
```

Output:
```json
{
  "lukumaara": 1,
  "viennit": [
    {
      "tosite": 1,
      "tunniste": 1,
      "pvm": "2026-02-01",
      "tili": 1930,
      "debet": { "sentit": 10000, "eur": "100,00 €" },
      "kredit": { "sentit": 0, "eur": "0,00 €" },
      "alvKoodi": 0,
      "alvProsentti": 0,
      "selite": null,
      "otsikko": "Konsultointi"
    }
  ],
  "rajattu": false
}
```

### `alv [--alkupvm <YYYY-MM-DD>] [--loppupvm <YYYY-MM-DD>]`

VAT report (sales, purchases, and net liability). `--loppupvm` defaults to today; `--alkupvm`
defaults to the start of the fiscal year that contains today (or the earliest fiscal year's
start if none does).

```bash
penni alv --alkupvm 2026-01-01 --loppupvm 2026-06-30 --json
```

### `luonnos`

Create a draft voucher. Reads a JSON object from stdin; does not consume a voucher number.

```bash
echo '{
  "pvm": "2026-06-01",
  "tyyppi": 100,
  "otsikko": "Puhelinlasku",
  "viennit": [
    {"tili": 4010, "debet": 2550, "kredit": 0},
    {"tili": 1930, "debet": 0, "kredit": 2550}
  ]
}' | penni luonnos --json
```

Draft schema:
- `pvm`: YYYY-MM-DD (required).
- `tyyppi`: int, voucher type (required): 100 expense, 200 income, 300 transfer, 700 memo.
- `otsikko`: string, subject (optional).
- `sarja`: string, series (optional, defaults to empty).
- `viennit`: array of `{tili, debet, kredit, ...}` (required; see below).
- `tila`: omitted or exactly `50` (draft). **Any other value is refused** (`koodi: LUONNOSVAIN`) —
  not just ≥ 100; e.g. `0` or `99` are refused too. Drafts only, no exceptions.

Money in drafts is **integer cents**. No `sentit`/`eur` wrapper:
```json
{"tili": 1930, "debet": 10000, "kredit": 0}  // 100.00 €
```

**VAT is not calculated for you here**: entries are stored as given, so the VAT is an entry of its
own. A domestic purchase of 63.20 € at 25.5 % is
```json
{"tili": 7300, "debet": 5036, "kredit": 0, "alvKoodi": 21, "alvProsentti": 25.5}
{"tili": 1710, "debet": 1284, "kredit": 0, "alvKoodi": 221, "alvProsentti": 25.5}
{"tili": 1930, "debet": 0, "kredit": 6320}
```
Half a VAT statement is refused (`SYOTE`): `alvProsentti` without `alvKoodi`, a taxed `alvKoodi`
without `alvProsentti`, or an unknown field such as `alv`. A taxed entry without its VAT entry is
saved with the warning `VEROVIENTIPUUTTUU`. The codes are listed under [VAT codes](#vat-codes).

**Drafts (tila 50) never consume a gapless voucher number.** When a human finalizes a draft (tila ≥ 100) in the app,
a sequential number is assigned at that moment; the CLI has no numbering authority.

Output (on success, exit 0):
```json
{
  "id": 3,
  "tila": 50,
  "tunniste": 0,
  "pvm": "2026-06-01",
  "varoitukset": []
}
```

**Validation.** Before saving, the draft is checked with the engine's `tarkasta` against the
same validation context the finalize path uses (chart, fiscal years, period lock, VAT
settings). Drafts may be incomplete, so most findings do **not** stop the save — they come
back in `varoitukset` so you can fix the draft right away instead of the human hitting
`EIVALMISTU` at finalize time:

```json
"varoitukset": [
  {
    "koodi": "EITASMAA",
    "viesti": "Debet 25,50 € ja kredit 25,00 € eivät täsmää (erotus 0,50 €).",
    "estaaKirjauksen": true
  }
]
```

- `koodi` — the engine's check code (`EITASMAA`, `EITASMAAPVM`, `EIAVOINTAKUTTA`, `PVMALV`,
  `ALVITON_ALVKIRJAUS`, `ERA_ILMAN_ERITTELYA`), or `VEROVIENTIPUUTTUU` (a taxed entry without its
  VAT entry).
- `estaaKirjauksen: true` — finalizing will fail until this is fixed (block severity);
  `false` — a warning or something the human confirms when finalizing.

Text mode prints the same list as a table followed by the `id`/`tila`/`tunniste`/`pvm` lines
(`varoitukset: (ei rivejä)` when there is nothing to report).

**Refused even as a draft** (exit 1, nothing saved):

| `koodi` | Why |
|---------|-----|
| `TILIPUUTTUU` | A non-zero entry on an account number that is not in the chart. Always a typo; a human could not finalize it without re-keying the entry. The message lists the missing numbers. |
| `PVMPUUTTUU` | The voucher or an entry date is not a real calendar date (e.g. `2026-02-30`). |
| `PVMLUKITTU` | The date falls in a locked period (`TilitPaatetty`) — the engine refuses this for every voucher state. |
| `LUONNOSVAIN` | A `tila` other than 50 was given. |

An unbalanced voucher (`EITASMAA`) or a date outside every fiscal year (`EIAVOINTAKUTTA`) is
still saved: both are legitimate states of an unfinished draft (e.g. a receipt whose second
leg is not known yet, or next year's receipt before that fiscal year is created).

### `muokkaa <tositeId>`

Change a draft. Reads a JSON object from stdin with any of `pvm`, `tyyppi`, `otsikko` and
`viennit`; fields that are left out, and attachments, stay as they are. `viennit` replaces the
whole entry list (integer cents, as in `luonnos`); an entry whose account and amount do not change
keeps its bank description and archive id. A new `pvm` also moves the entries that were on the old
date. Returns the same `varoitukset` as `luonnos`.

```bash
echo '{"otsikko": "Puhelinlasku 6/2026"}' | penni muokkaa 3 --json
```

Refused with `LUONNOSVAIN` for anything but a draft (tila 50), and with `LUONNOS_EI_SALLITTU` for
invoice, payroll and payment-reminder drafts, whose entries are derived from their own rows.

### `poista-luonnos <tositeId>`

Delete a draft (soft delete: it moves to `--bucket poistetut` and the deletion is logged). The same
refusals as `muokkaa`. A draft has no number, so no gap appears in the numbering.

```bash
penni poista-luonnos 3 --json
```

### `liite <tositeId> <tiedosto> [--nimi <nimi>]`

Attach a receipt or invoice file (PDF, JPEG or PNG, at most 10 MB) to a voucher. From a saved
email (`.eml`) the PDF or image inside it is attached under its own name; if the message has
several, nothing is attached and the error lists their names (`MONTA_LIITETTA`; none:
`EI_LIITETTA`). The type is
taken from the extension (`.pdf`, `.jpg`/`.jpeg`, `.png`) and checked against the file's
leading bytes; `--nimi` sets the stored file name (default: the file's base name). The file
is stored with a SHA-256 checksum through the same engine attachment storage the app uses.

```bash
penni --agentti claude-code liite 42 ~/kuitit/2026-03-puhelin.pdf --json
```

Output:
```json
{
  "id": 7,
  "tosite": 42,
  "nimi": "2026-03-puhelin.pdf",
  "tyyppi": "application/pdf",
  "koko": 48213,
  "sha": "9f2c…",
  "alvTaytetty": [25.5],
  "huomautus": null
}
```

Rules:
- If the PDF's text can be read and the voucher is a **draft purchase without VAT**, the VAT is
  filled in from the receipt, as in the app's Kuitti puuttuu list; `alvTaytetty` lists the rates.
  Entries stay as they are when the sums differ, the expense is entertainment (type `DH`), the
  company is not VAT-registered or the voucher is booked. `huomautus` says what to check.
- Allowed for **drafts** (tila 50) and for **booked** vouchers (tila ≥ 100) whose date and
  entry dates are not in a locked period. Attaching evidence never changes a booked voucher.
- A booked voucher in a locked period (`TilitPaatetty`) is refused with `koodi: PVMLUKITTU`;
  deleted/other states with `LIITE_EI_SALLITTU`; a missing voucher with `EITOSITETTA`.
- Always adds a new attachment — it never replaces or deletes an existing one.
- The addition is written to the voucher's audit log (`Tositeloki`) with the `--agentti`
  source, like `luonnos`; the voucher's state and number are unchanged.
- Other errors: `TIEDOSTO` (cannot read the file), `TIEDOSTOTYYPPI` (unsupported extension or
  content that does not match it), `LIITE_LIIAN_SUURI`.

**Security boundary.** Only the CLI reads the file from disk. The registry tool behind this
command (`liite_lisays` in `@penni/tyokalut`) takes the file *content* (base64), a file name
without directories and a MIME type — never a path — because registry tools are also callable
by the in-app assistant. It is a writing tool, so the assistant (Kysy, read-only) refuses it.

### `liitteet <tositeId>`

List a voucher's attachments: `id`, `nimi`, `tyyppi`, `koko` (bytes), `sha`, `luotu`. Never
the file data. (`tosite <id>` includes the same list.)

```bash
penni liitteet 42 --json
```

### `puuttuvat-kuitit [--alkaen <YYYY-MM-DD>] [--loppuen <YYYY-MM-DD>] [--raja <n>]`

Purchases that should have a receipt but have no attachment, drafts and booked, oldest first. The
default range is the current fiscal year. Sales, wages, transfers, taxes and the bank's own fees are
not listed. `haku` holds ready search terms for a mailbox; its dates run from 10 days before the
voucher to 5 days after.

```bash
penni puuttuvat-kuitit --alkaen 2026-02-01 --loppuen 2026-02-28 --json
```

```json
{
  "alkaen": "2026-02-01",
  "loppuen": "2026-02-28",
  "lukumaara": 1,
  "tositteet": [
    {
      "id": 42,
      "pvm": "2026-02-16",
      "otsikko": "Palvelin",
      "kumppani": "Hetzner Online GmbH",
      "summa": { "sentit": 2000, "eur": "20,00 €" },
      "tila": "luonnos",
      "haku": {
        "sanat": ["Hetzner", "Online", "Palvelin"],
        "summa": ["20,00", "20.00"],
        "alkaen": "2026-02-06",
        "loppuen": "2026-02-21"
      }
    }
  ],
  "rajattu": false
}
```

### `tiliote <tiliote.pdf> [--tili <numero>] [--kuitit <kansio>] [--luonnokset [--rivit <...>] [--tallenna-tiliote]]`

Reconcile a bank statement PDF against the book. Supported formats: the bank's monthly
statement (period, opening and closing balance) and the "Tapahtumat" transaction export
(transactions only). The PDF is read with `lueTiliotePdf` (`@penni/luku`); the matching and
the booking suggestions are the engine's `muodostaTyolista` — the **same code path as the
desktop Täsmäytys view**:

- **Bank account**: the book's `TasmaysPankkitili` setting (what the Täsmäytys view uses),
  otherwise the first bank account in the chart; `--tili` overrides.
- **Balance checks** (monthly statement only): `saldot.tasmaa` — the transactions sum to
  closing − opening balance; `kirjanpito.tasmaa` — the statement's opening balance equals the
  book's bank account balance on the day before the period (`kirjanpito.pvm`). When they differ,
  `kirjanpito.selitys` says so in one sentence and what is probably missing (the opening entry or
  earlier months).
- **Already booked** (`kirjattu: true`, `tila: "joKirjattu"`): a posting on the bank account
  with exactly the same amount within ±2 days. Matching is count-based — each booked posting
  matches at most one statement row, nearest date first. `kirjattuTunniste` is
  `<year>-<voucher number>`.
- **Already drafted** (`kirjattu: false`, `tila: "luonnosOlemassa"`): the row has a draft, whose id is
  in `tosite`. It is not in the books yet, but it is never drafted twice.
- **Other states**: `kuittiPuuttuu` (not booked) and `omaPaaoma` (the owner's own money
  movement, by the book's owner names).
- **Suggestion** (`ehdotus`): the history-based booking suggestion — account, VAT code and
  rate, and the title of the earlier similar voucher with the month updated — unless a saved
  vendor expense-account rule applies. A payment to Verohallinto that equals a booked, still unpaid
  VAT filing (`ALVLASKELMA`) is suggested against that filing's tax liability account
  (`peruste: "alvvelka"`) instead of the prepayment account that history would give.
- **What the draft gets** (`kirjaus`), in the dry run too: `tili`, `tilinLahde` (`historia`, `saanto`,
  `valittu`, …), `alv` (code and rate) and `alvLahde` (`valinta` = given in `--rivit`, `kuitti`,
  `ehdotus`, or `null` = no VAT). `tilinLahde: "oletus"` means there was no suggestion and the row
  would go to the chart's first expense or sales account: these rows are listed in
  `ilmanEhdotusta`, and need a `tili`. `huomautus` holds something to check on the row.
- **Receipts** (`--kuitit <kansio>`): the PDF, JPEG and PNG files directly in the folder, and
  the PDF and image attachments of saved emails (`.eml`) in it, are matched
  to the rows by amount, date and vendor (`kuitti: {nimi, tasmays}`; `tasmays` is `summa`, or `nimi`
  when only the vendor matched, e.g. a receipt in another currency — check those). Bank statements in
  the same folder are skipped. `ilmanKuittia` lists the row numbers (`nro`, not a count) with neither a matching receipt
  nor an attachment; `kuititIlmanTapahtumaa` lists receipts without a row (`syy: "eiTapahtumaa"`)
  and files that could not be read, such as photos and emails without an attachment — attach those with `penni liite`.

```bash
penni tiliote ~/pankki/tiliote-2026-02.pdf --json
penni --agentti claude-code tiliote ~/pankki/tiliote-2026-02.pdf --luonnokset --json
```

Output (abridged):
```json
{
  "pankkitili": { "numero": 1930, "nimi": "Pankkitili" },
  "muoto": "kuukausitiliote",
  "kausi": { "alkaa": "2026-02-01", "loppuu": "2026-02-28" },
  "saldot": {
    "alkusaldo": { "sentit": 0, "eur": "0,00 €" },
    "loppusaldo": { "sentit": 8000, "eur": "80,00 €" },
    "tapahtumienSumma": { "sentit": 8000, "eur": "80,00 €" },
    "tasmaa": true,
    "erotus": { "sentit": 0, "eur": "0,00 €" }
  },
  "kirjanpito": { "pvm": "2026-01-31", "saldo": { "sentit": 0, "eur": "0,00 €" }, "tasmaa": true, "erotus": { "sentit": 0, "eur": "0,00 €" }, "selitys": null },
  "lukumaarat": { "joKirjattu": 1, "luonnosOlemassa": 0, "valmis": 0, "nimitasmays": 0, "kuittiPuuttuu": 1, "omaPaaoma": 0 },
  "rivit": [
    { "nro": 1, "pvm": "2026-02-02", "nimi": "ASIAKAS OY", "viite": "1232", "maara": { "sentit": 10000, "eur": "100,00 €" },
      "tila": "joKirjattu", "kirjattu": true, "kirjattuTunniste": "2026-1", "tosite": 1, "ehdotus": null, "kirjaus": null, "luonnos": null, "huomautus": null, "virhe": null },
    { "nro": 2, "pvm": "2026-02-16", "nimi": "PILVIPALVELU", "viite": null, "maara": { "sentit": -2000, "eur": "−20,00 €" },
      "tila": "kuittiPuuttuu", "kirjattu": false, "kirjattuTunniste": null,
      "ehdotus": { "tili": 7300, "tilinNimi": "Ohjelmistot ja pilvipalvelut", "alvKoodi": 0, "alvProsentti": 0, "otsikko": "Pilvipalvelu helmikuu 2026", "peruste": "pankkinimi" },
      "kirjaus": { "tili": 7300, "tilinNimi": "Ohjelmistot ja pilvipalvelut", "tilinLahde": "historia", "alv": [{ "alvKoodi": 0, "alvProsentti": 0 }], "alvLahde": null },
      "luonnos": null, "huomautus": null, "virhe": null }
  ],
  "ilmanEhdotusta": [],
  "ilmanKuittia": [2],
  "luonnokset": null
}
```

`saldot` and `kirjanpito` are `null` for the Tapahtumat export (no balances).

**`--luonnokset`** creates draft vouchers (tila 50, no voucher number) for every row that is
not already booked and not the owner's own money movement, like "Luo luonnokset" in the desktop
view, with the account and VAT shown in `kirjaus`. Unlike the desktop view, which leaves a row
without a suggested account unselected, the command falls back to the engine's default account
rules, so give those rows a `tili`. If the book already has a partner with the seller's name, the
draft is linked to it; new partners are never created. Each created draft's id is on its row (`luonnos`) and in `luonnokset`;
a row that fails (e.g. locked period) gets `virhe` and the others continue. The drafts are
logged with the `--agentti` source. Running the command again reports the new drafts as `luonnosOlemassa`.

With `--luonnokset`:

- `--kuitit` also attaches each matching receipt to its new draft, or to the voucher that is already
  booked for the row if that voucher has no attachment (`kuittiLiitetty`). The voucher of a booked
  row is in `tosite`, its attachment count in `liitteita`.
- `--rivit 1,3,7` drafts only these rows, the owner's own money movements included. To correct a
  suggestion, give a JSON list with `nro` and any of `tili`, `alvProsentti`, `alvKoodi`, `otsikko`:
  `--rivit '[{"nro":1,"tili":7300,"alvProsentti":25.5},{"nro":2,"tili":7330},{"nro":5,"tili":7200,"alvProsentti":0}]'`.
  An unknown field is refused, and so is a row whose VAT cannot be honoured (`virhe`, no draft).
- `--tallenna-tiliote` stores the statement file as a draft statement voucher, once per bank account
  and period (`tilioteTosite: {tosite, uusi}`).

**VAT of a draft**, first match wins:

1. The VAT given in `--rivit`. A rate alone means an ordinary domestic purchase (21) or, on an incoming
   row, sale (11); `0` means no VAT. `alvKoodi` is needed only for the other cases below, and a
   taxed code needs a rate too.
2. The matching receipt's VAT, also when only the account was changed.
3. Without a receipt, the VAT of the history suggestion, if the account is the suggested one.
4. Otherwise no VAT: without a receipt nothing is deducted.

The receipt's VAT is never deducted on entertainment accounts (type `DH`), nor in a book that is not
VAT-registered. VAT given in `--rivit` is followed there too, with a `huomautus`.

#### VAT codes

| `alvKoodi` | Use |
|-----------:|-----|
| 0 | no VAT |
| 21 | purchase in Finland, VAT deducted (VAT entry: 221) |
| 11 | sale in Finland (VAT entry: 111) |
| 24 | goods from another EU country, reverse charge (124 and 224) |
| 25 | services from another EU country, reverse charge (125 and 225) |
| 29 | services from outside the EU, reverse charge (129 and 229) |
| 26 | construction services bought, reverse charge (126 and 226) |
| 14, 15 | goods, services sold to another EU country, 0 % |
| 19 | export outside the EU and other 0 % sales |

`tiliote` makes the VAT entries itself; in `luonnos` and `muokkaa` you write them.

Errors: `TIEDOSTO` (cannot read the file), `EI_TEKSTIA` (scanned PDF without a text layer),
`VAARA_MUOTO` (no supported statement format found), `EIPANKKITILIA`, `TILIPUUTTUU`
(`--tili` not in the chart).

**Security boundary.** Only the CLI reads the PDF from disk and parses it; the registry tool
(`tiliote` in `@penni/tyokalut`) receives the parsed statement (period, balances and
transactions in cents), never a path. It is a writing tool (it can create drafts), so the
in-app assistant (Kysy) does not get it.

### `ohje [<komento>] [--json]`

`penni ohje` lists the commands, one line each. `penni ohje <komento>` explains one: arguments,
examples, the description and, where needed, the VAT codes. `--json` is the complete guide for
agents: the tool registry, field specs and `alvKoodit`; with a command it holds only that tool. JSON includes a `tyokalut` array (registry
tool name, description, schema). Each entry also carries a `komento` field — the actual command
word to type on this CLI, since some registry tool names differ from their command (e.g. tool
`tilit_haku` is invoked as `penni tilit`) — and a `kaytto` usage line with the CLI arguments.
Read `kaytto` for the arguments: `syote` is the tool's input schema, which for `liite` and
`tiliote` takes file *content* (the CLI reads the file you name) and for `luonnos` is the stdin
JSON.

```bash
penni ohje
penni ohje tiliote
penni ohje --json
```

## For agents

Start by calling `penni ohje --json` to discover available tools and their schemas.

**Money** is always an object with two fields:
- `sentit`: integer cents (e.g., `10000` for 100.00 €).
- `eur`: formatted display string (e.g., `"100,00 €"`).

**Dates** are ISO 8601 `YYYY-MM-DD`.

**Draft vouchers** are transient: they do not consume a sequential number, and they
can be edited or discarded without bookkeeping consequences. Finalization (`tila ≥ 100`)
is a human action in the web app — the CLI cannot finalize, unlock, delete, or file
any booked voucher. The only writes are drafts (`luonnos`, `muokkaa`, `poista-luonnos`,
`tiliote --luonnokset`) and new attachments (`liite`, `tiliote --kuitit`).

**Audit trail**: every mutation (via `luonnos`, `liite`, `tiliote --luonnokset` or the app) is
logged with a `lahde` (origin). Use `--agentti` to tag your calls in the audit log for tracing.

## Errors

On error, the CLI writes to stderr and exits with code 1:

```json
{
  "virhe": "virheviesti",
  "koodi": "koodi"
}
```

In text mode (no `--json`), errors are human-readable to the console.
