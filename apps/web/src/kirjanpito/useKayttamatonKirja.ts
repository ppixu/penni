import { useKpClient } from '@/app/KpClientProvider';
import { useInit } from '@/app/kysely';
import { OLETUS_SYOTE } from '@/client/luoSiemen';
import { DEMO } from '@/demo/tila';
import { useQuery } from '@tanstack/react-query';
import { onkoTositteita } from './onkoTositteita.js';

/**
 * Onko avoin kirja vielä käyttämättä: siinä ei ole tilejä (työpöydän tyhjä oletuskirja), tai se on
 * selaimen automaattisesti siemennetty oletuskirja ilman yhtään tositetta. `undefined` = tositteita
 * vielä haetaan. Ennen perustietojen latautumista ja demossa vastaus on aina `false`.
 */
export function useKayttamatonKirja(): boolean | undefined {
  const client = useKpClient();
  const { data: init } = useInit();
  const oletuskirja =
    !DEMO && init !== undefined && init.tilit.length > 0
      ? init.asetukset.Nimi === OLETUS_SYOTE.nimi
      : false;
  const tositteita = useQuery<boolean>({
    // 'tositteet'-etuliite: tositteen tallennus mitätöi tämänkin.
    queryKey: ['tositteet', 'onkoYhtaan'],
    queryFn: () => onkoTositteita(client),
    enabled: oletuskirja,
  });
  if (DEMO || !init) return false;
  if (init.tilit.length === 0) return true;
  if (!oletuskirja) return false;
  // Epäonnistunut haku ei jätä sivua lataamaan: silloin näytetään kojelauta.
  if (tositteita.isError) return false;
  return tositteita.data === undefined ? undefined : !tositteita.data;
}
