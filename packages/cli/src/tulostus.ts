import { selkokielella } from './selkokieli.js';
import type { Io } from './suorita.js';

function onRahaOlio(arvo: unknown): arvo is { sentit: number; eur: string } {
  return (
    typeof arvo === 'object' &&
    arvo !== null &&
    typeof (arvo as Record<string, unknown>).eur === 'string' &&
    typeof (arvo as Record<string, unknown>).sentit === 'number'
  );
}

/** Dumb value→text: money objects flatten to their euro string, arrays to a comma list, other
 *  objects to `avain=arvo` pairs (empty values skipped), everything else to plain text. */
function arvoTekstina(arvo: unknown): string {
  if (arvo === null || arvo === undefined) return '';
  if (onRahaOlio(arvo)) return arvo.eur;
  if (Array.isArray(arvo))
    return arvo.length === 0 ? '(ei rivejä)' : arvo.map(arvoTekstina).join(', ');
  if (typeof arvo === 'object')
    return Object.entries(arvo as Record<string, unknown>)
      .filter(([, v]) => !onTyhja(v))
      .map(([k, v]) => `${k}=${arvoTekstina(v)}`)
      .join(', ');
  return String(arvo);
}

/** Non-empty array of objects. An empty array is not a table: it prints as an
 *  `avain: (ei rivejä)` line, so e.g. `luonnos`'s empty `varoitukset` doesn't open the output
 *  with a bare "(ei rivejä)" before the voucher id. */
function onRivit(arvo: unknown): arvo is Record<string, unknown>[] {
  return (
    Array.isArray(arvo) &&
    arvo.length > 0 &&
    arvo.every((r) => typeof r === 'object' && r !== null && !Array.isArray(r))
  );
}

/** Numeric columns and the 'eur'/'sentit' money columns are right-aligned; everything else left. */
function onOikeaSarake(rivit: Record<string, unknown>[], avain: string): boolean {
  if (avain === 'eur' || avain === 'sentit') return true;
  return rivit.every((r) => typeof r[avain] === 'number');
}

function tulostaTaulukko(rivit: Record<string, unknown>[], io: Io): void {
  if (rivit.length === 0) {
    io.stdout('(ei rivejä)\n');
    return;
  }
  const sarakkeet = Object.keys(rivit[0] as Record<string, unknown>);
  const solut = rivit.map((rivi) => sarakkeet.map((s) => arvoTekstina(rivi[s])));
  const leveydet = sarakkeet.map((s, i) =>
    Math.max(s.length, ...solut.map((rivi) => (rivi[i] ?? '').length)),
  );
  const oikeat = sarakkeet.map((s) => onOikeaSarake(rivit, s));

  const muotoileRivi = (solut: string[]): string =>
    solut
      .map((s, i) => {
        const leveys = leveydet[i] ?? 0;
        return oikeat[i] ? s.padStart(leveys) : s.padEnd(leveys);
      })
      .join('  ')
      .trimEnd();

  io.stdout(`${muotoileRivi(sarakkeet)}\n`);
  for (const rivi of solut) io.stdout(`${muotoileRivi(rivi)}\n`);
}

/** Tyhjä arvo (null, puuttuva tai tyhjä merkkijono) jätetään tekstitulosteesta pois: tyhjä
 *  `alkupvm:`-rivi näyttää lukijasta virheeltä eikä kerro mitään. JSON-tuloste pitää kentät. */
function onTyhja(arvo: unknown): boolean {
  return arvo === null || arvo === undefined || arvo === '';
}

function tulostaAvainArvo(olio: Record<string, unknown>, io: Io): void {
  for (const [avain, arvo] of Object.entries(olio)) {
    if (onTyhja(arvo)) continue;
    io.stdout(`${avain}: ${arvoTekstina(arvo)}\n`);
  }
}

const OTSIKOITAVAT = new Set(['tosite', 'tiliote']);

/**
 * Generic human rendering for a tool's JSON result: whenever exactly one property's value is an
 * array of objects, that array renders as an aligned column table and any remaining scalar
 * properties print as trailing `avain: arvo` lines (e.g. `tilit_haku`'s `{ tilit, rajattu }`).
 * With several such array properties (e.g. `tosite`'s `viennit` + `liitteet`) the scalar
 * properties print first as `avain: arvo` lines, then each array as its own table under an
 * `avain:` heading. With none, everything renders as `avain: arvo` lines. `{sentit, eur}` money
 * objects flatten to their euro string; empty values (null, undefined, '') are omitted from
 * `avain: arvo` lines. No table library and deliberately dumb: what a tool's codes mean in plain
 * Finnish is resolved before this, in selkokieli.ts. `OTSIKOITAVAT` always get headings, so the
 * rows of a voucher or statement are never mistaken for something else.
 */
export function tulostaIhmiselle(nimi: string, raaka: unknown, io: Io): void {
  const tulos = selkokielella(nimi, raaka);
  if (tulos !== null && typeof tulos === 'object' && !Array.isArray(tulos)) {
    const olio = tulos as Record<string, unknown>;
    const avaimet = Object.keys(olio);
    const taulukkoAvaimet = avaimet.filter((a) => onRivit(olio[a]));
    if (taulukkoAvaimet.length === 1 && !OTSIKOITAVAT.has(nimi)) {
      const taulukkoAvain = taulukkoAvaimet[0] as string;
      tulostaTaulukko(olio[taulukkoAvain] as Record<string, unknown>[], io);
      const loput = avaimet.filter((a) => a !== taulukkoAvain);
      if (loput.length > 0) {
        tulostaAvainArvo(Object.fromEntries(loput.map((a) => [a, olio[a]])), io);
      }
      return;
    }
    if (taulukkoAvaimet.length > 0) {
      const skalaarit = avaimet.filter((a) => !taulukkoAvaimet.includes(a));
      tulostaAvainArvo(Object.fromEntries(skalaarit.map((a) => [a, olio[a]])), io);
      for (const avain of taulukkoAvaimet) {
        io.stdout(`\n${avain}:\n`);
        tulostaTaulukko(olio[avain] as Record<string, unknown>[], io);
      }
      return;
    }
    tulostaAvainArvo(olio, io);
    return;
  }
  io.stdout(`${JSON.stringify(tulos)}\n`);
}
