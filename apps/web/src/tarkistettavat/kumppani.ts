import { type Kumppani, type ListattuTosite, tositteenKumppani } from '@penni/engine';

/** Tositteen kumppanin nimi. */
export function kumppaninNimi(
  t: ListattuTosite,
  kumppanit: readonly Kumppani[],
): string | undefined {
  const id = tositteenKumppani(t, kumppanit);
  return id === undefined ? undefined : kumppanit.find((k) => k.id === id)?.nimi;
}

/** "Taksi Sininen Oy" ja "Taksi Sininen" ovat rivillä sama nimi. */
const ilmanYhtiomuotoa = (nimi: string) =>
  nimi.replace(/\s+(oyj?|abp?|ky|ay|tmi|ry|osk|ltd|inc|gmbh)\.?$/i, '').trim();

/** Kumppanin nimi rivillä otsikon perään, ellei otsikko jo kerro sitä. */
export function rivinKumppani(
  t: ListattuTosite,
  kumppanit: readonly Kumppani[],
): string | undefined {
  const nimi = kumppaninNimi(t, kumppanit);
  if (!nimi) return undefined;
  const otsikko = (t.otsikko ?? '').toLowerCase();
  return otsikko.includes(ilmanYhtiomuotoa(nimi).toLowerCase()) ? undefined : nimi;
}
