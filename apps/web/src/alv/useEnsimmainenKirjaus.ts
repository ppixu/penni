import { useTositteet } from '@/app/kysely';
import { TositeTyyppi } from '@penni/engine';

/**
 * Kirjan ensimmäisen kirjatun tositteen päivä (`seuraavaAlvKausi`); tilinavaus ei ole tapahtuma.
 * Haetaan vain, kun mitään alv-kautta ei ole vielä ilmoitettu. `valmis` = haku ei ole kesken.
 */
export function useEnsimmainenKirjaus(tarvitaan: boolean): {
  pvm: string | undefined;
  valmis: boolean;
} {
  const { data } = useTositteet({ bucket: 'kirjanpidossa' }, tarvitaan);
  const paivat = (data ?? []).filter((t) => t.tyyppi !== TositeTyyppi.TILINAVAUS).map((t) => t.pvm);
  return {
    pvm: paivat.length > 0 ? paivat.reduce((a, b) => (a < b ? a : b)) : undefined,
    valmis: !tarvitaan || data !== undefined,
  };
}
