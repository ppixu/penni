import { useTositteet } from '@/app/kysely';
import { TositeTyyppi } from '@penni/engine';

/**
 * Kirjan ensimmäisen tapahtuman päivä (`seuraavaAlvKausi`); tilinavaus ei ole tapahtuma. Myös
 * luonnos kertoo, mistä kirja alkaa: muuten uutta kirjaa, jossa on vasta luonnoksia, varoitettaisiin
 * tilikauden ensimmäisestä alv-kaudesta. Haetaan vain, kun mitään alv-kautta ei ole vielä
 * ilmoitettu. `valmis` = haku ei ole kesken.
 */
export function useEnsimmainenKirjaus(tarvitaan: boolean): {
  pvm: string | undefined;
  valmis: boolean;
} {
  const { data: kirjatut } = useTositteet({ bucket: 'kirjanpidossa' }, tarvitaan);
  const { data: luonnokset } = useTositteet({ bucket: 'luonnos' }, tarvitaan);
  const paivat = [...(kirjatut ?? []), ...(luonnokset ?? [])]
    .filter((t) => t.pvm && t.tyyppi !== TositeTyyppi.TILINAVAUS)
    .map((t) => t.pvm);
  return {
    pvm: paivat.length > 0 ? paivat.reduce((a, b) => (a < b ? a : b)) : undefined,
    valmis: !tarvitaan || (kirjatut !== undefined && luonnokset !== undefined),
  };
}
