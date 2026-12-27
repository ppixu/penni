import { isIPv4 } from 'node:net';

export interface Kuuntelu {
  host: string;
  port: number;
  /** Lokiin kirjoitettava varoitus, kun palvelin näkyy muille koneille; muuten null. */
  varoitus: string | null;
}

function onSilmukka(host: string): boolean {
  return host === 'localhost' || host === '::1' || (isIPv4(host) && host.startsWith('127.'));
}

/**
 * Itse ylläpidetyn palvelimen kuunteluosoite ympäristömuuttujista HOST ja PORT. Palvelimella ei
 * ole kirjautumista, joten oletus on vain tämä kone; muu osoite on annettava HOSTissa erikseen.
 */
export function lueKuuntelu(env: { HOST?: string; PORT?: string }): Kuuntelu {
  const host = env.HOST?.trim() || '127.0.0.1';
  return {
    host,
    port: Number(env.PORT ?? 3000),
    varoitus: onSilmukka(host)
      ? null
      : `Palvelin kuuntelee osoitetta ${host} ilman kirjautumista: jokainen, joka saa siihen yhteyden, voi lukea ja muuttaa koko kirjanpitoa. Rajaa pääsy palomuurilla tai kirjautumisen vaativalla välityspalvelimella, tai jätä HOST pois.`,
  };
}
