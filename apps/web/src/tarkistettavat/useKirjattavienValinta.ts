import { useKpClient } from '@/app/KpClientProvider';
import { useInit, useTilitNumeroittain } from '@/app/kysely';
import { type ListattuTosite, muodostaValidointiKonteksti } from '@penni/engine';
import type { Cents } from '@penni/euro';
import { useMemo, useState } from 'react';
import { type Arvio, type ArvioKonteksti, arvioiLuonnos, rivinSumma } from './arvio.js';
import { lueListanTila, tallennaListanTila } from './listanTila.js';
import { type KirjausAjo, useKirjaaValitut } from './useKirjaaValitut.js';

/** Rivi listalla: luonnos, arvio, valinta ja viimeisen kirjausyrityksen virhe. */
export interface KirjattavaRivi {
  tosite: ListattuTosite;
  arvio: Arvio;
  valittu: boolean;
  virhe: string | undefined;
}

/** Erisummaisella kuitilla täydennetty luonnos ei ole valmis, ellei sen summaa ole sittemmin korjattu. */
function arvioiRivi(
  t: ListattuTosite,
  k: ArvioKonteksti,
  eriSumma: ReadonlyMap<number, Cents>,
): Arvio {
  const arvio = arvioiLuonnos(t, k);
  if (arvio.tila === 'estetty' || eriSumma.get(t.id) !== rivinSumma(t, k.tilit).summa) return arvio;
  const syyt = arvio.tila === 'katso' ? arvio.syyt : [];
  return { tila: 'katso', syyt: [...syyt, 'Kuitin summa ei täsmää'] };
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
  const [eriSumma, setEriSumma] = useState(() => lueListanTila(client).eriSumma);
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
        ? luonnokset.map((tosite) => ({ tosite, arvio: arvioiRivi(tosite, konteksti, eriSumma) }))
        : [],
    [konteksti, luonnokset, eriSumma],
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

  /** Kutsutaan vasta kuitin luvun jälkeen, joten pohjana on tuorein tila eikä piirretty. */
  function merkitseEriSumma(t: ListattuTosite) {
    const nyt = lueListanTila(client);
    const summat = new Map(nyt.eriSumma).set(t.id, rivinSumma(t, tilit).summa);
    const uudet = new Map(nyt.valinnat);
    uudet.delete(t.id); // valinta tehtiin ennen kuittia
    tallennaListanTila(client, { eriSumma: summat, valinnat: uudet });
    setEriSumma(summat);
    setValinnat(uudet);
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
    merkitseEriSumma,
    kirjaa,
    eteneminen,
    tulos,
  };
}
