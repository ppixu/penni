import type { TarkistusLehti } from '@/tositteet/listanJarjestys';

/** Tarkistettavat-sivun osoite: oletusvälilehti (kirjattavat) jää pois hakuparametreista. */
export function tarkistettaviin(lehti: TarkistusLehti = 'kirjattavat') {
  return {
    to: '/tarkistettavat' as const,
    search: lehti === 'kuitit' ? { nayta: 'kuitit' as const } : {},
  };
}
