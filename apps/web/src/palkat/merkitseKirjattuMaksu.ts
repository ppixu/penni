import type { KpClient } from '@penni/asiakas';
import { kirjatutMaksut, kohdistetutMaksut, poistaErat } from './kuukausiyhteenveto';
import { PalkkaAjoVirhe } from './palkkaAjoTiedot';

/**
 * "Maksu on jo kirjattu": merkitsee kuukauden avoimet erät jo kirjatulle maksutositteelle. Kirja
 * luetaan tuoreena, ja tosite tallennetaan tavallista päivityspolkua (tilikauden lukitus,
 * tarkastukset ja tositeloki). Tilien saldot ja tositteen summat eivät muutu.
 */
export async function merkitseKirjattuMaksu(
  client: KpClient,
  kuukausi: string,
  tositeId: number,
): Promise<void> {
  const tositteet = await client.listaaTositteet({});
  const luonnokset = await client.listaaTositteet({ bucket: 'luonnos' });
  const tosite = await client.haeTosite(tositeId);
  const maksu = kirjatutMaksut(
    tositteet.flatMap((t) => (t.id !== tositeId ? [t] : tosite ? [tosite] : [])),
    kuukausi,
    luonnokset,
  ).find((m) => m.tosite.id === tositeId);
  if (!tosite || !maksu?.kohdistettu) {
    throw new PalkkaAjoVirhe(
      'SYOTE',
      'Kuukauden avoin summa tai maksutosite on muuttunut. Tarkista tilanne ennen merkitsemistä.',
    );
  }
  const { id: _id, tunniste: _tunniste, ...kentat } = tosite;
  await client.paivitaTosite(tositeId, { ...kentat, viennit: maksu.kohdistettu });
}

/**
 * Peruu maksun kohdistuksen kuukauden palkkoihin: erät poistetaan tositteelta tavallista
 * päivityspolkua (lukitus ja tositeloki). Kohdistuksessa jaettu vienti jää kahdeksi vienniksi,
 * joten tilien saldot eivät muutu.
 */
export async function peruMaksumerkinta(
  client: KpClient,
  kuukausi: string,
  tositeId: number,
): Promise<void> {
  const tositteet = await client.listaaTositteet({});
  const tosite = await client.haeTosite(tositeId);
  if (!tosite || kohdistetutMaksut([tosite], kuukausi, tositteet).length === 0) {
    throw new PalkkaAjoVirhe(
      'SYOTE',
      'Maksutosite on muuttunut, eikä se ole enää merkitty tämän kuukauden maksuksi.',
    );
  }
  const { id: _id, tunniste: _tunniste, ...kentat } = tosite;
  await client.paivitaTosite(tositeId, {
    ...kentat,
    viennit: poistaErat(tosite.viennit, tositteet, kuukausi),
  });
}
