import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';

/** Pyynnön otsake, jossa työpöytäsovellus antaa istuntonsa tunnisteen (pienillä kirjaimilla). */
export const TUNNISTE_OTSAKE = 'x-penni-tunniste';

/** Työpöydän paikallisen palvelimen suojaus: palvelinta saa käyttää vain sovelluksen oma ikkuna. */
export interface PaikallinenSuoja {
  /** Istunnon satunnainen tunniste, joka vaaditaan jokaisessa API-pyynnössä. */
  tunniste: string;
  /** Kaikkiin vastauksiin lisättävät otsakkeet (esim. sisältökäytäntö). */
  otsakkeet?: Readonly<Record<string, string>>;
}

function tiiviste(arvo: string): Buffer {
  return createHash('sha256').update(arvo).digest();
}

/**
 * Lisää koukun, joka tarkistaa jokaisen pyynnön ennen käsittelyä:
 *
 * - Host on täsmälleen `127.0.0.1:<portti, johon yhteys tuli>`. Oman nimensä tähän osoitteeseen
 *   uudelleen ohjaava sivu (DNS rebinding) lähettää oman nimensä.
 * - Origin, jos se on, on sama osoite. Myös `null` (läpinäkymätön alkuperä) hylätään.
 * - API-pyynnössä on istunnon tunniste. Portin löytävä toinen ohjelma tai käyttäjä ei tiedä sitä.
 *
 * API tunnistetaan reitistä eikä pelkästä osoitteesta: reititin purkaa prosenttikoodauksen, joten
 * `/%61pi/init` on sama reitti kuin `/api/init`. Kutsuttava ennen reittien rekisteröintiä.
 */
export function lisaaPaikallinenSuoja(
  app: FastifyInstance,
  suoja: PaikallinenSuoja,
  apiEtuliite: string,
): void {
  if (!suoja.tunniste) throw new Error('paikallinenSuoja vaatii tunnisteen');
  // Tiivisteet ovat samanmittaisia, joten vertailun kesto ei kerro tunnisteesta mitään.
  const odotettu = tiiviste(suoja.tunniste);
  const otsakkeet = suoja.otsakkeet ?? {};
  const onApi = (polku: string) => polku === apiEtuliite || polku.startsWith(`${apiEtuliite}/`);

  app.addHook('onRequest', (pyynto, vastaus, jatka) => {
    void vastaus.headers(otsakkeet);
    const isanta = `127.0.0.1:${pyynto.socket.localPort}`;
    const { host, origin } = pyynto.headers;
    if (host !== isanta || (origin !== undefined && origin !== `http://${isanta}`)) {
      void vastaus.status(403).send({ virhe: 'Pyyntö hylättiin', koodi: 'VAARA_ALKUPERA' });
      return;
    }
    const polku = pyynto.url.split('?')[0] ?? pyynto.url;
    if (onApi(pyynto.routeOptions.url ?? polku) || onApi(polku)) {
      const annettu = pyynto.headers[TUNNISTE_OTSAKE];
      if (typeof annettu !== 'string' || !timingSafeEqual(tiiviste(annettu), odotettu)) {
        void vastaus.status(401).send({
          virhe: 'Kirjanpitoa voi käyttää vain Penni-sovelluksen omasta ikkunasta',
          koodi: 'EI_TUNNISTETTA',
        });
        return;
      }
    }
    jatka();
  });
}
