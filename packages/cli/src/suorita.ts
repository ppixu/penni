import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { InProcessClient } from '@penni/asiakas';
import { createSqliteStorage } from '@penni/storage-sqlite';
import { TyokaluVirhe, haeTyokalu } from '@penni/tyokalut';
import { KOMENNOT, type Komento } from './komennot.js';
import { MCP_KOMENTO, komennonOhje, ohjeJson, ohjeTeksti } from './ohje.js';
import { tulostaIhmiselle } from './tulostus.js';
import { puraVirhe } from './virhe.js';
import { suoritaSuojattuna } from './yksityisyys.js';

const GLOBAALIT = {
  kirja: { type: 'string' },
  json: { type: 'boolean', default: false },
  agentti: { type: 'string' },
  palkat: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
} as const;

const MCP_OPTIOT = {
  kansio: { type: 'string', multiple: true },
  'vain-luku': { type: 'boolean' },
} as const;

/** Onko sana komentorivin komento? Työpöytäsovellus tunnistaa tästä komentorivikäytön. */
export function onkoKomento(sana: string): boolean {
  return sana === 'ohje' || sana === MCP_KOMENTO || Object.hasOwn(KOMENNOT, sana);
}

export interface Io {
  stdout: (s: string) => void;
  stderr: (s: string) => void;
  stdin?: string;
}

export async function suorita(argv: string[], io: Io): Promise<number> {
  // First pass: only find the command word (tolerate unknown/command-specific flags).
  const esi = parseArgs({ args: argv, options: GLOBAALIT, allowPositionals: true, strict: false });
  const sana = String(esi.positionals[0] ?? '');
  const apua = esi.values.help === true;
  const ohjetta = sana === 'ohje' || sana === '' || apua;
  // `penni ohje tiliote` ja `penni tiliote --help` ovat sama asia.
  const komento = sana === 'ohje' ? String(esi.positionals[1] ?? '') : sana;

  if (ohjetta && (komento === '' || komento === 'ohje')) {
    const json = esi.values.json === true;
    io.stdout(json ? `${JSON.stringify(ohjeJson(), null, 2)}\n` : ohjeTeksti());
    // Bare `penni` (no command) exits 1 so shell scripts notice a missing command; explicit
    // `penni ohje` and `penni --help` exit 0. Same rule applies whether or not --json was given.
    return sana === '' && !apua ? 1 : 0;
  }

  const maaritys =
    komento === MCP_KOMENTO
      ? { optiot: MCP_OPTIOT }
      : Object.hasOwn(KOMENNOT, komento)
        ? KOMENNOT[komento]
        : undefined;
  if (!maaritys) {
    return esivirhe(
      io,
      esi.values.json === true,
      'KOMENTO',
      `Tuntematon komento: ${komento}\nKäyttö: penni --kirja <polku.penni> <komento> [valinnat] | penni ohje | penni ohje --json`,
    );
  }
  if (ohjetta) {
    const json = esi.values.json === true;
    io.stdout(json ? `${JSON.stringify(ohjeJson(komento), null, 2)}\n` : komennonOhje(komento));
    return 0;
  }

  // Second pass: strict parse with the command's own flags merged in.
  let values: Record<string, unknown>;
  let positionals: string[];
  try {
    const parsed = parseArgs({
      args: argv,
      options: { ...GLOBAALIT, ...maaritys.optiot },
      allowPositionals: true,
    });
    values = parsed.values as Record<string, unknown>;
    positionals = parsed.positionals.slice(1); // drop the command word
  } catch (virhe) {
    return esivirhe(
      io,
      esi.values.json === true,
      'SYOTE',
      valintavirhe(virhe as Error, komento, Object.keys(maaritys.optiot)),
    );
  }

  const sallittu = 'argumentteja' in maaritys ? (maaritys.argumentteja ?? 0) : 0;
  const ylimaarainen = positionals[sallittu];
  if (ylimaarainen !== undefined) {
    const kaytto = 'kaytto' in maaritys ? ` Käyttö: ${maaritys.kaytto}` : '';
    return esivirhe(
      io,
      values.json === true,
      'SYOTE',
      `Ylimääräinen argumentti: ${ylimaarainen}.${kaytto}`,
    );
  }

  const polku = (values.kirja as string | undefined) ?? process.env.PENNI_KIRJA;
  if (!polku) {
    return esivirhe(
      io,
      values.json === true,
      'KIRJA',
      'Anna kirjanpitotiedosto: --kirja <polku.penni> tai PENNI_KIRJA-ympäristömuuttuja.',
    );
  }
  if (!existsSync(polku)) {
    return esivirhe(io, values.json === true, 'KIRJA', `Tiedostoa ei ole olemassa: ${polku}`);
  }

  if (komento === MCP_KOMENTO) {
    const { palveleMcp } = await import('./mcp.js');
    const kansiot = (values.kansio as string[] | undefined) ?? [];
    await palveleMcp({
      kirja: polku,
      kansiot,
      vainLuku: values['vain-luku'] === true,
      palkat: values.palkat === true,
    });
    return 0;
  }

  const tyokalu = haeTyokalu((maaritys as Komento).tyokalu);
  if (!tyokalu) throw new Error(`rekisteristä puuttuu: ${(maaritys as Komento).tyokalu}`); // programming error

  const { stdin, syote: rakennaSyote } = maaritys as Komento;
  let syote: unknown;
  if (stdin === true) {
    const raaka = io.stdin ?? (await lueStdin());
    try {
      const olio: unknown = JSON.parse(raaka);
      const lisa = (await rakennaSyote(values, positionals)) as object;
      // Muu kuin olio menee sellaisenaan työkalun skeemalle, joka hylkää sen.
      syote = typeof olio === 'object' && olio !== null ? { ...olio, ...lisa } : olio;
    } catch {
      return raportoiVirhe(
        new TyokaluVirhe('SYOTE', 'stdin ei ollut kelvollista JSONia'),
        values.json === true,
        io,
      );
    }
  } else {
    try {
      syote = await rakennaSyote(values, positionals);
    } catch (virhe) {
      return raportoiVirhe(virhe, values.json === true, io);
    }
  }

  const lahde = (values.agentti as string | undefined) ?? 'cli';
  const storage = createSqliteStorage({}, { tiedosto: polku });
  try {
    const client = new InProcessClient(storage, undefined, lahde);
    const env = { aika: new Date().toISOString() };
    // Tekoäly voi ajaa komentoja suoraan, joten palkat ja nimet ovat piilossa kuten MCP:ssä.
    const tulos =
      values.palkat === true
        ? await tyokalu.suorita(client, syote, env)
        : await suoritaSuojattuna(tyokalu, client, syote, env);
    if (values.json === true) io.stdout(`${JSON.stringify(tulos, null, 2)}\n`);
    else tulostaIhmiselle(tyokalu.nimi, tulos, io);
    return 0;
  } catch (virhe) {
    return raportoiVirhe(virhe, values.json === true, io);
  } finally {
    storage.close();
  }
}

/** parseArgsin englanninkielinen virhe suomeksi, ja mitä komennolle voi antaa. */
function valintavirhe(virhe: Error, komento: string, optiot: readonly string[]): string {
  const valinta = /'(?:-\w, )?(-[^\s'=]*)/.exec(virhe.message)?.[1] ?? '';
  const koodi = (virhe as NodeJS.ErrnoException).code;
  const syy =
    koodi === 'ERR_PARSE_ARGS_UNKNOWN_OPTION'
      ? `Tuntematon valinta: ${valinta}`
      : /does not take/.test(virhe.message)
        ? `Valinnalle ${valinta} ei anneta arvoa`
        : /argument/.test(virhe.message)
          ? `Valinnalta ${valinta} puuttuu arvo`
          : `Valintoja ei voitu lukea (${virhe.message})`;
  const omat = optiot.length > 0 ? optiot.map((o) => `--${o}`).join(', ') : 'ei omia valintoja';
  return (
    `${syy}. Komennon ${komento} valinnat: ${omat}; kaikille yhteiset: --kirja, --json, ` +
    `--agentti, --palkat, --help. Ohje: penni ohje ${komento}`
  );
}

/** Pre-dispatch errors (bad command word, missing/bad --kirja, bad flags) — same {virhe, koodi}
 * JSON-on-stderr shape as raportoiVirhe when --json is set, the existing plain text otherwise. */
function esivirhe(io: Io, json: boolean, koodi: string, viesti: string): number {
  if (json) io.stderr(`${JSON.stringify({ virhe: viesti, koodi })}\n`);
  else io.stderr(`${viesti}\n`);
  return 1;
}

async function lueStdin(): Promise<string> {
  const palat: Buffer[] = [];
  for await (const pala of process.stdin) palat.push(pala as Buffer);
  return Buffer.concat(palat).toString('utf8');
}

function raportoiVirhe(virhe: unknown, json: boolean, io: Io): number {
  const { koodi, viesti } = puraVirhe(virhe);
  if (json) io.stderr(`${JSON.stringify({ virhe: viesti, koodi })}\n`);
  else io.stderr(`Virhe (${koodi}): ${viesti}\n`);
  return 1;
}
