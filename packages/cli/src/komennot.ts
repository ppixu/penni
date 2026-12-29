import type { ParseArgsConfig } from 'node:util';
import { RIVIT_ESIMERKKI, TyokaluVirhe } from '@penni/tyokalut';
import { liiteSyote, tilioteSyote } from './tiedostot.js';

type Optiot = NonNullable<ParseArgsConfig['options']>;

export interface Komento {
  /** Registry tool name (@penni/tyokalut). */
  tyokalu: string;
  /** One line for the command list (`penni ohje`). */
  tiivis: string;
  /** Extra lines for `penni ohje <komento>`: options and examples of this command line. */
  lisaohje?: readonly string[];
  /** The help of this command lists the VAT codes. */
  alvKoodit?: true;
  /** Usage line shown by `ohje` — the CLI arguments, which differ from the tool's input schema
   *  where the CLI reads a file (liite, tiliote) or stdin (luonnos). */
  kaytto: string;
  /** Montako argumenttia komentosanan jälkeen saa olla; oletus 0. */
  argumentteja?: number;
  /** Command-specific flags for parseArgs, merged with the CLI's global flags. */
  optiot: Optiot;
  /**
   * Build the tool's raw input from parsed flags + positionals after the command word. May be
   * async: commands that take a file read it HERE (the CLI layer) and hand the tool the bytes —
   * registry tools never receive a filesystem path (they are also callable by the in-app LLM).
   */
  syote(values: Record<string, unknown>, positionals: string[]): unknown | Promise<unknown>;
  /** When true, the tool's input is a JSON object read from stdin; `syote` adds the fields given
   *  on the command line (e.g. the voucher id) on top of it. */
  stdin?: true;
}

const TILIOTE_ARGUMENTIT =
  '<tiliote.pdf|.xml|.csv|.txt> [--tili <numero>] [--kuitit <kansio>] [--luonnokset ' +
  '[--rivit <1,3,7 | JSON>] [--tallenna-tiliote]]';

export const KOMENNOT: Record<string, Komento> = {
  perustiedot: {
    tyokalu: 'perustiedot',
    tiivis: 'Yrityksen nimi, alv-velvollisuus, tilikausi ja tämä päivä; aja tämä ensin',
    kaytto: 'penni perustiedot',
    optiot: {},
    syote: () => ({}),
  },
  tilikaudet: {
    tyokalu: 'tilikaudet',
    tiivis: 'Kirjan tilikaudet',
    kaytto: 'penni tilikaudet',
    optiot: {},
    syote: () => ({}),
  },
  tilit: {
    tyokalu: 'tilit_haku',
    tiivis: 'Hae tilejä nimellä, numeron alulla tai tyypillä',
    kaytto: 'penni tilit [--haku <teksti | numeron alku>] [--tyyppi meno|tulo|varat|velat]',
    lisaohje: [
      'penni tilit --tyyppi meno     kaikki kulutilit',
      'penni tilit --haku 73         tilit, joiden numero alkaa 73:lla',
      'penni tilit --haku ohjelmisto tilit, joiden nimessä on "ohjelmisto"',
    ],
    optiot: { haku: { type: 'string' }, tyyppi: { type: 'string' } },
    syote: (v) => ({
      ...(v.haku !== undefined ? { haku: v.haku } : {}),
      ...(v.tyyppi !== undefined ? { tyyppi: v.tyyppi } : {}),
    }),
  },
  saldot: {
    tyokalu: 'saldot',
    tiivis: 'Tilien saldot',
    kaytto:
      'penni saldot [--pvm <YYYY-MM-DD>] [--alkupvm <YYYY-MM-DD>] [--tili <numero> ...] [--haku <teksti>]',
    optiot: {
      pvm: { type: 'string' },
      alkupvm: { type: 'string' },
      tili: { type: 'string', multiple: true },
      haku: { type: 'string' },
    },
    syote: (v) => ({
      ...(v.pvm !== undefined ? { pvm: v.pvm } : {}),
      ...(v.alkupvm !== undefined ? { alkupvm: v.alkupvm } : {}),
      ...(Array.isArray(v.tili) ? { tilit: v.tili.map(Number) } : {}),
      ...(v.haku !== undefined ? { haku: v.haku } : {}),
    }),
  },
  raportti: {
    tyokalu: 'raportti',
    tiivis: 'Tuloslaskelma, tase ja muut raportit',
    kaytto: 'penni raportti <muoto> --pvm <YYYY-MM-DD> [--alkupvm <YYYY-MM-DD>]',
    argumentteja: 1,
    optiot: { pvm: { type: 'string' }, alkupvm: { type: 'string' } },
    syote: (v, pos) => ({
      muoto: pos[0] ?? '',
      ...(v.pvm !== undefined ? { pvm: v.pvm } : {}),
      ...(v.alkupvm !== undefined ? { alkupvm: v.alkupvm } : {}),
    }),
  },
  tositteet: {
    tyokalu: 'tositteet_haku',
    tiivis: 'Etsi tositteita',
    kaytto:
      'penni tositteet [--alkaen <pvm>] [--loppuen <pvm>] [--teksti <...>] [--sarja <...>] [--bucket kirjanpidossa|luonnos|saapuneet|malli|poistetut] [--raja <n>]',
    optiot: {
      alkaen: { type: 'string' },
      loppuen: { type: 'string' },
      teksti: { type: 'string' },
      sarja: { type: 'string' },
      bucket: { type: 'string' },
      raja: { type: 'string' },
    },
    // raja: CLI:n oletus on työkalun kova katto (100) — komentoriviltä halutaan koko lista,
    // työkalun matala oletus (20) palvelee mallia, jolle lukumaara-kenttä riittää.
    syote: (v) => ({
      ...(v.alkaen !== undefined ? { alkaen: v.alkaen } : {}),
      ...(v.loppuen !== undefined ? { loppuen: v.loppuen } : {}),
      ...(v.teksti !== undefined ? { teksti: v.teksti } : {}),
      ...(v.sarja !== undefined ? { sarja: v.sarja } : {}),
      ...(v.bucket !== undefined ? { bucket: v.bucket } : {}),
      raja: v.raja !== undefined ? Number(v.raja) : 100,
    }),
  },
  tosite: {
    tyokalu: 'tosite',
    tiivis: 'Yhden tositteen viennit ja liitteet',
    kaytto: 'penni tosite <id>',
    argumentteja: 1,
    optiot: {},
    syote: (_v, pos) => ({ id: Number(pos[0]) }),
  },
  viennit: {
    tyokalu: 'viennit_haku',
    tiivis: 'Kirjatut viennit tileittäin',
    kaytto:
      'penni viennit [--tili <numero>] [--alkaen <pvm>] [--loppuen <pvm>] [--alvprosentti <n>] [--raja <n>]',
    optiot: {
      tili: { type: 'string' },
      alkaen: { type: 'string' },
      loppuen: { type: 'string' },
      alvprosentti: { type: 'string' },
      raja: { type: 'string' },
    },
    syote: (v) => ({
      ...(v.tili !== undefined ? { tili: Number(v.tili) } : {}),
      ...(v.alkaen !== undefined ? { alkaen: v.alkaen } : {}),
      ...(v.loppuen !== undefined ? { loppuen: v.loppuen } : {}),
      ...(v.alvprosentti !== undefined ? { alvProsentti: Number(v.alvprosentti) } : {}),
      raja: v.raja !== undefined ? Number(v.raja) : 200,
    }),
  },
  alv: {
    tyokalu: 'alv_tilanne',
    tiivis: 'Kauden alv-laskelma',
    kaytto: 'penni alv [--alkupvm <YYYY-MM-DD>] [--loppupvm <YYYY-MM-DD>]',
    optiot: { alkupvm: { type: 'string' }, loppupvm: { type: 'string' } },
    syote: (v) => ({
      ...(v.alkupvm !== undefined ? { alkupvm: v.alkupvm } : {}),
      ...(v.loppupvm !== undefined ? { loppupvm: v.loppupvm } : {}),
    }),
  },
  luonnos: {
    tyokalu: 'tosite_luonnos',
    tiivis: 'Luo luonnos vienteineen (JSON syötteenä)',
    kaytto: 'penni luonnos < luonnos.json',
    alvKoodit: true,
    optiot: {},
    stdin: true,
    syote: () => ({}),
  },
  muokkaa: {
    tyokalu: 'luonnos_muokkaus',
    tiivis: 'Korjaa luonnosta (JSON syötteenä)',
    kaytto: 'penni muokkaa <tositeId> < muutokset.json',
    argumentteja: 1,
    alvKoodit: true,
    optiot: {},
    stdin: true,
    syote: (_v, pos) => ({ id: Number(pos[0]) }),
  },
  'poista-luonnos': {
    tyokalu: 'luonnos_poisto',
    tiivis: 'Poista luonnos',
    kaytto: 'penni poista-luonnos <tositeId>',
    argumentteja: 1,
    optiot: {},
    syote: (_v, pos) => ({ id: Number(pos[0]) }),
  },
  liitteet: {
    tyokalu: 'liitteet',
    tiivis: 'Tositteen liitteet',
    kaytto: 'penni liitteet <tositeId>',
    argumentteja: 1,
    optiot: {},
    syote: (_v, pos) => ({ tosite: Number(pos[0]) }),
  },
  'puuttuvat-kuitit': {
    tyokalu: 'puuttuvat_kuitit',
    tiivis: 'Menot, joilta kuitti puuttuu',
    kaytto: 'penni puuttuvat-kuitit [--alkaen <YYYY-MM-DD>] [--loppuen <YYYY-MM-DD>] [--raja <n>]',
    optiot: {
      alkaen: { type: 'string' },
      loppuen: { type: 'string' },
      raja: { type: 'string' },
    },
    syote: (v) => ({
      ...(v.alkaen !== undefined ? { alkaen: v.alkaen } : {}),
      ...(v.loppuen !== undefined ? { loppuen: v.loppuen } : {}),
      ...(v.raja !== undefined ? { raja: Number(v.raja) } : {}),
    }),
  },
  liite: {
    tyokalu: 'liite_lisays',
    tiivis: 'Liitä kuitti tositteelle',
    kaytto: 'penni liite <tositeId> <tiedosto.pdf|.jpg|.png|.eml> [--nimi <nimi>]',
    argumentteja: 2,
    optiot: { nimi: { type: 'string' } },
    syote: async (v, pos) => {
      const polku = pos[1];
      if (pos[0] === undefined || polku === undefined)
        throw new TyokaluVirhe(
          'SYOTE',
          'Käyttö: penni liite <tositeId> <tiedosto> [--nimi <nimi>]',
        );
      return liiteSyote(Number(pos[0]), polku, typeof v.nimi === 'string' ? v.nimi : undefined);
    },
  },
  tiliote: {
    tyokalu: 'tiliote',
    tiivis: 'Täsmäytä tiliote ja kuitit, ja luo riveistä luonnokset',
    kaytto: `penni tiliote ${TILIOTE_ARGUMENTIT}`,
    argumentteja: 1,
    alvKoodit: true,
    lisaohje: [
      '--tili <numero>       pankkitili, jos se ei ole kirjan oletus (ei kulutili)',
      '--kuitit <kansio>     kuitit, jotka täsmäytetään riveihin',
      '--luonnokset          luo luonnokset; ilman tätä mitään ei tallenneta',
      '--rivit 1,3,7         luonnos vain näistä riveistä',
      `--rivit '${RIVIT_ESIMERKKI}'`,
      '                      sama, ja korjaa tili ja alv. Rivi 1: tili ja kotimaan osto 25,5 %.',
      '                      Rivi 2: vain tili, alv tulee kuitilta. Rivi 5: ei alv:tä.',
      '--tallenna-tiliote    tallenna myös tiliote luonnokseksi',
    ],
    optiot: {
      tili: { type: 'string' },
      luonnokset: { type: 'boolean' },
      rivit: { type: 'string' },
      kuitit: { type: 'string' },
      'tallenna-tiliote': { type: 'boolean' },
    },
    syote: async (v, pos) => {
      const polku = pos[0];
      if (polku === undefined)
        throw new TyokaluVirhe('SYOTE', `Käyttö: penni tiliote ${TILIOTE_ARGUMENTIT}`);
      return tilioteSyote({
        polku,
        ...(v.tili !== undefined ? { tili: Number(v.tili) } : {}),
        ...(typeof v.rivit === 'string' ? { rivit: jasennaRivit(v.rivit) } : {}),
        ...(typeof v.kuitit === 'string' ? { kuittikansio: v.kuitit } : {}),
        luonnokset: v.luonnokset === true,
        tallennaTiliote: v['tallenna-tiliote'] === true,
      });
    },
  },
};

/** `--rivit 1,3,7` tai JSON-lista `[{"nro":7,"tili":7661,"otsikko":"..."}]` ehdotusten korjaamiseen. */
function jasennaRivit(arvo: string): unknown {
  if (/^\s*\d+(\s*,\s*\d+)*\s*$/.test(arvo))
    return arvo.split(',').map((n) => ({ nro: Number(n) }));
  try {
    return JSON.parse(arvo);
  } catch {
    throw new TyokaluVirhe(
      'SYOTE',
      '--rivit on rivinumerolista (1,3,7) tai JSON-lista ([{"nro":7,"tili":4000}]).',
    );
  }
}

/** Reverse of KOMENNOT: registry tool name (@penni/tyokalut) -> CLI command name. Some tool
 * names differ from the word a human types (e.g. `tilit_haku` is invoked as `penni tilit`); this
 * map lets `ohje` show the invocable command instead of the raw registry name, without teaching
 * @penni/tyokalut anything about the CLI. */
export const TYOKALU_KOMENNOT: Record<string, string> = Object.fromEntries(
  Object.entries(KOMENNOT).map(([komento, maaritys]) => [maaritys.tyokalu, komento]),
);
