import { type RefObject, createContext, useContext } from 'react';

/**
 * Sivupalkin tila puhelimen levyisellä näytöllä: palkki on piilossa, ja yläpalkin valikkonappi
 * avaa sen sisällön päälle. Leveämmällä näytöllä palkki on aina näkyvissä eikä tilaa käytetä.
 */
export interface Valikko {
  auki: boolean;
  avaa: () => void;
  /** Yläpalkin valikkonappi, johon kohdistus palaa valikon sulkeutuessa. */
  nappi: RefObject<HTMLButtonElement | null>;
}

export const ValikkoKonteksti = createContext<Valikko | null>(null);

/** `null` sovelluskehyksen ulkopuolella (esim. komponenttitestit): valikkonappia ei näytetä. */
export function useValikko(): Valikko | null {
  return useContext(ValikkoKonteksti);
}
