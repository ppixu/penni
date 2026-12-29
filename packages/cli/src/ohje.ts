import {
  ALV_KOODIT,
  type Tyokalu,
  haeTyokalu,
  kirjoitusTyokalut,
  lueTyokalut,
  muutLueTyokalut,
  tyokalutJsonSchema,
} from '@penni/tyokalut';
import { KOMENNOT, type Komento, TYOKALU_KOMENNOT } from './komennot.js';

/** `mcp` ei ole KOMENNOT-taulussa, koska se käynnistää palvelimen eikä kutsu yhtä työkalua. */
export const MCP_KOMENTO = 'mcp';

const MCP_OHJE = [
  'mcp — MCP-palvelin: samat työkalut esim. Claudelle ja Codexille',
  '',
  'Käyttö: penni mcp --kirja <polku.penni> [--kansio <kuittikansio> ...] [--vain-luku] [--palkat]',
  '',
  '  --kansio <polku>  kansio, josta palvelin saa lukea kuitteja ja tiliotteita',
  '  --vain-luku       vain lukutyökalut',
  '  --palkat          näytä myös yksittäiset palkkatositteet ja yksityishenkilöiden nimet',
];

const KUUKAUSI = [
  'Kuukauden kirjaus:',
  '  1. penni perustiedot',
  '  2. penni tiliote <tiliote.pdf> --kuitit <kansio>    esikatselu, mitään ei muutu',
  '  3. penni tilit --tyyppi meno                        tili riveille, joilta se puuttuu',
  '  4. sama tiliote-komento ja --luonnokset --rivit …   ks. penni ohje tiliote',
  '  5. penni tositteet --bucket luonnos                 luonnokset eivät näy muuten',
  '  Kysy käyttäjältä, kun myyjä on uusi, kuitti puuttuu tai alv on epäselvä.',
];

const YHTEISET = [
  '  --kirja <polku.penni>  kirja (tai ympäristömuuttuja PENNI_KIRJA)',
  '  --json                 tulos JSONina, rahat sentteinä',
  '  --agentti <nimi>       tekijän nimi muutoslokiin',
  '  --palkat               näytä myös yksittäiset palkat ja yksityishenkilöiden nimet',
  '  --help, -h             komennon ohje',
];

/** The command a human types for a tool, e.g. `tilit_haku` -> `tilit`. Every registered tool is
 * reachable through exactly one KOMENNOT entry, so this always resolves; the `?? t.nimi` fallback
 * only guards against a future tool that isn't wired into a command yet. */
function komentoNimi(t: Tyokalu): string {
  return TYOKALU_KOMENNOT[t.nimi] ?? t.nimi;
}

/** Kuvaukset viittaavat toisiinsa rekisterin työkalunimillä (esim. "hae ensin
 * tilit_haku-työkalulla"); ihmisen ohjeessa nimet käännetään CLI-komennoiksi, jotta ohje ei
 * mainitse nimiä joita ei voi kirjoittaa komentoriville. */
function kuvausKomennoin(kuvaus: string): string {
  return Object.entries(TYOKALU_KOMENNOT).reduce(
    (s, [tyokalu, komento]) => s.replaceAll(tyokalu, komento),
    kuvaus,
  );
}

/** `penni ohje`: every command on one line, grouped by read/write. */
export function ohjeTeksti(): string {
  const komennot = [...lueTyokalut, ...muutLueTyokalut, ...kirjoitusTyokalut].map(komentoNimi);
  const leveys = Math.max(...komennot.map((k) => k.length));
  const rivi = (nimi: string, tiivis: string) => `  ${nimi.padEnd(leveys)}  ${tiivis}`;
  const luettelo = (tyokalut: readonly Tyokalu[]) =>
    tyokalut.map((t) => rivi(komentoNimi(t), KOMENNOT[komentoNimi(t)]?.tiivis ?? ''));
  return [
    'Käyttö: penni --kirja <polku.penni> <komento> [valinnat]',
    '',
    'Lukukomennot:',
    ...luettelo([...lueTyokalut, ...muutLueTyokalut]),
    '',
    'Kirjoittavat komennot (vain luonnokset ja liitteet; mikään ei kirjaa kirjanpitoon asti):',
    ...luettelo(kirjoitusTyokalut),
    '',
    'Muut:',
    rivi(MCP_KOMENTO, 'MCP-palvelin: samat työkalut esim. Claudelle'),
    rivi('ohje', 'Tämä luettelo; ohje <komento> kertoo valinnat ja esimerkit'),
    '',
    ...KUUKAUSI,
    '',
    'Valinnat kaikille komennoille:',
    ...YHTEISET,
    '',
    'Komennon ohje: penni ohje <komento> tai penni <komento> --help',
    'Kaikki työkalut skeemoineen koneelle: penni ohje --json',
    '',
  ].join('\n');
}

/** `penni ohje <komento>` ja `penni <komento> --help`. */
export function komennonOhje(komento: string): string {
  if (komento === MCP_KOMENTO) return `${MCP_OHJE.join('\n')}\n`;
  const maaritys = KOMENNOT[komento] as Komento;
  const kuvaus = haeTyokalu(maaritys.tyokalu)?.kuvaus ?? '';
  return [
    `${komento} — ${maaritys.tiivis}`,
    '',
    `Käyttö: ${maaritys.kaytto}`,
    ...(maaritys.lisaohje ? ['', ...maaritys.lisaohje.map((r) => `  ${r}`)] : []),
    ...(maaritys.alvKoodit
      ? [
          '',
          'Alv-koodit (alvKoodi):',
          ...ALV_KOODIT.map((k) => `  ${String(k.koodi).padStart(2)}  ${k.selite}`),
        ]
      : []),
    '',
    'Kuvaus:',
    `  ${kuvausKomennoin(kuvaus)}`,
    '',
    'Valinnat kaikille komennoille:',
    ...YHTEISET,
    '',
  ].join('\n');
}

/** `penni ohje --json`: the registry's own schema dump (@penni/tyokalut, CLI-agnostic), with each
 * tool entry enriched with the `komento` field a human/agent actually types on this CLI and its
 * `kaytto` usage line (`syote` is the tool's input schema, which for file/stdin commands is not
 * the CLI's argument list). With a command, `tyokalut` holds only that command's tool. */
export function ohjeJson(komento?: string): unknown {
  const dump = tyokalutJsonSchema();
  return {
    ...dump,
    alvKoodit: ALV_KOODIT,
    tyokalut: dump.tyokalut
      .map((t) => {
        const nimi = TYOKALU_KOMENNOT[t.nimi] ?? t.nimi;
        return {
          nimi: t.nimi,
          komento: nimi,
          kaytto: KOMENNOT[nimi]?.kaytto ?? null,
          kuvaus: t.kuvaus,
          kirjoittava: t.kirjoittava,
          syote: t.syote,
        };
      })
      .filter((t) => komento === undefined || t.komento === komento),
  };
}
