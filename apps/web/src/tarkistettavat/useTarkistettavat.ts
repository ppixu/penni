import { useInit, useTilitNumeroittain, useTositteet } from '@/app/kysely';
import type { ListattuTosite, Tilikausi } from '@penni/engine';
import { useMemo } from 'react';
import { kuittiPuuttuu } from './arvio.js';

const EI_TOSITTEITA: ListattuTosite[] = [];

/** Tilikausi tai muu aikaväli, esimerkiksi alv-kausi. */
type Vali = Pick<Tilikausi, 'alkaa' | 'loppuu'>;

const rajaus = (kausi: Vali | undefined) =>
  kausi ? { alkupvm: kausi.alkaa, loppupvm: kausi.loppuu } : {};

/** Kauden luonnokset vanhin ensin, eli siinä järjestyksessä, jossa ne kirjataan. */
export function useKirjattavat(kausi: Vali | undefined) {
  const { data: init } = useInit();
  const kysely = useTositteet({ bucket: 'luonnos', ...rajaus(kausi) }, init !== undefined);
  const { data } = kysely;
  const rivit = useMemo(
    () =>
      data
        ? [...data].sort((a, b) => (a.pvm === b.pvm ? a.id - b.id : a.pvm < b.pvm ? -1 : 1))
        : EI_TOSITTEITA,
    [data],
  );
  return { rivit, valmis: data !== undefined, virhe: kysely.isError };
}

/** Kauden ostot, joilta puuttuu kuitti (luonnokset ja kirjatut), uusin ensin. */
export function usePuuttuvatKuitit(kausi: Vali | undefined) {
  const { data: init } = useInit();
  const tilit = useTilitNumeroittain();
  const luonnokset = useTositteet({ bucket: 'luonnos', ...rajaus(kausi) }, init !== undefined);
  const kirjatut = useTositteet({ bucket: 'kirjanpidossa', ...rajaus(kausi) }, init !== undefined);
  const rivit = useMemo(
    () =>
      luonnokset.data && kirjatut.data
        ? [...luonnokset.data, ...kirjatut.data]
            .filter((t) => kuittiPuuttuu(t, tilit))
            .sort((a, b) => (a.pvm === b.pvm ? b.id - a.id : a.pvm < b.pvm ? 1 : -1))
        : EI_TOSITTEITA,
    [luonnokset.data, kirjatut.data, tilit],
  );
  return {
    rivit,
    valmis: luonnokset.data !== undefined && kirjatut.data !== undefined,
    virhe: luonnokset.isError || kirjatut.isError,
  };
}
