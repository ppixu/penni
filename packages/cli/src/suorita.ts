import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { InProcessClient } from '@penni/asiakas';
import { createSqliteStorage } from '@penni/storage-sqlite';
import { TyokaluVirhe, haeTyokalu } from '@penni/tyokalut';
import { KOMENNOT, type Komento } from './komennot.js';
import { ohjeJson, tulostaIhmiselle, tulostaOhje } from './tulostus.js';
import { puraVirhe } from './virhe.js';

const GLOBAALIT = {
  kirja: { type: 'string' },
  json: { type: 'boolean', default: false },
  agentti: { type: 'string' },
} as const;

const MCP_KOMENTO = 'mcp';
const MCP_OPTIOT = {
  kansio: { type: 'string', multiple: true },
  'vain-luku': { type: 'boolean' },
  palkat: { type: 'boolean' },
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
  const komento = String(esi.positionals[0] ?? '');

  if (komento === 'ohje' || komento === '') {
    const json = esi.values.json === true;
    if (json) io.stdout(`${JSON.stringify(ohjeJson(), null, 2)}\n`);
    else tulostaOhje(io);
    // Bare `penni` (no command) exits 1 so shell scripts notice a missing command; explicit
    // `penni ohje` exits 0. Same rule applies whether or not --json was given.
    return komento === '' ? 1 : 0;
  }

  // `mcp` käynnistää palvelimen eikä kutsu yhtä työkalua, joten se ei ole KOMENNOT-taulussa.
  const maaritys = komento === MCP_KOMENTO ? { optiot: MCP_OPTIOT } : KOMENNOT[komento];
  if (!maaritys) {
    return esivirhe(
      io,
      esi.values.json === true,
      'KOMENTO',
      `Tuntematon komento: ${komento}\nKäyttö: penni --kirja <polku.penni> <komento> [valinnat] | penni ohje --json`,
    );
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
    return esivirhe(io, esi.values.json === true, 'SYOTE', (virhe as Error).message);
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
    const tulos = await tyokalu.suorita(client, syote, { aika: new Date().toISOString() });
    if (values.json === true) io.stdout(`${JSON.stringify(tulos, null, 2)}\n`);
    else tulostaIhmiselle(tyokalu.nimi, tulos, io);
    return 0;
  } catch (virhe) {
    return raportoiVirhe(virhe, values.json === true, io);
  } finally {
    storage.close();
  }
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
