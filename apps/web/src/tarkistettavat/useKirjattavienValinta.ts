import { useKpClient } from '@/app/KpClientProvider';
import { useInit, useTilitNumeroittain } from '@/app/kysely';
import { type ListattuTosite, muodostaValidointiKonteksti } from '@penni/engine';
import { useMemo, useState } from 'react';
import { type Arvio, arvioiLuonnos } from './arvio.js';
import { lueListanTila, tallennaListanTila } from './listanTila.js';
import { type KirjausAjo, useKirjaaValitut } from './useKirjaaValitut.js';

/** Rivi listalla: luonnos, arvio, valinta ja viimeisen kirjausyrityksen virhe. */
export interface KirjattavaRivi {
  tosite: ListattuTosite;
  arvio: Arvio;
  valittu: boolean;
  virhe: string | undefined;
}

/**
 * Kirjattavien listan valinnat ja kirjaus. Rivi seuraa arviotaan (valmis = valittu), kunnes
 * käyttäjä muuttaa valintaa; estettyä riviä ei voi valita.
 */
export function useKirjattavienValinta(luonnokset: readonly ListattuTosite[]) {
  const client = useKpClient();
  const { data: init } = useInit();
  const tilit = useTilitNumeroittain();
  const { kirjaa: kirjaaRivit, eteneminen } = useKirjaaValitut();
  const [valinnat, setValinnat] = useState(() => lueListanTila(client).valinnat);
  const [tulos, setTulos] = useState<KirjausAjo | null>(null);

  const konteksti = useMemo(
    () =>
      init
        ? {
            ctx: muodostaValidointiKonteksti([...tilit.values()], init.tilikaudet, init.asetukset),
            tilit,
          }
        : null,
    [init, tilit],
  );
  const arviot = useMemo(
    () =>
      konteksti
        ? luonnokset.map((tosite) => ({ tosite, arvio: arvioiLuonnos(tosite, konteksti) }))
        : [],
    [konteksti, luonnokset],
  );
  const rivit = useMemo<KirjattavaRivi[]>(
    () =>
      arviot.map(({ tosite, arvio }) => ({
        tosite,
        arvio,
        valittu: arvio.tila !== 'estetty' && (valinnat.get(tosite.id) ?? arvio.tila === 'valmis'),
        virhe: tulos?.virheet.get(tosite.id),
      })),
    [arviot, valinnat, tulos],
  );
  const valitut = rivit.filter((r) => r.valittu);
  const valittavat = rivit.filter((r) => r.arvio.tila !== 'estetty');

  function aseta(idt: readonly number[], valittu: boolean) {
    const uudet = new Map(valinnat);
    for (const id of idt) uudet.set(id, valittu);
    setValinnat(uudet);
    tallennaListanTila(client, { valinnat: uudet });
  }

  async function kirjaa() {
    if (valitut.length === 0 || eteneminen !== null) return;
    setTulos(null);
    setTulos(await kirjaaRivit(valitut.map((r) => r.tosite)));
  }

  return {
    rivit,
    tilit,
    valittuja: valitut.length,
    valittavia: valittavat.length,
    vaihda: (r: KirjattavaRivi) => {
      if (r.arvio.tila !== 'estetty') aseta([r.tosite.id], !r.valittu);
    },
    valitseKaikki: (valittu: boolean) =>
      aseta(
        valittavat.map((r) => r.tosite.id),
        valittu,
      ),
    kirjaa,
    eteneminen,
    tulos,
  };
}
