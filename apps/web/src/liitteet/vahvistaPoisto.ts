import type { LiiteMeta } from '@penni/engine';

/** Kysyy varmistuksen ennen liitteen poistoa: tiedosto häviää pysyvästi, lokiin jää merkintä. */
export function vahvistaLiitteenPoisto(
  liitteet: readonly Pick<LiiteMeta, 'id' | 'nimi'>[] | undefined,
  id: number,
): boolean {
  const nimi = liitteet?.find((l) => l.id === id)?.nimi;
  return window.confirm(
    `Poistetaanko liite${nimi ? ` ${nimi}` : ''} pysyvästi? Poisto kirjataan tositelokiin.`,
  );
}
