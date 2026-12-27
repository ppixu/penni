import { TUNNISTE_OTSAKE } from '@penni/server';
import type { WebRequest } from 'electron';
import { API_ETULIITE } from './kirjaIstunto.js';

/** Se osa Electronin onBeforeSendHeaders-tiedoista, jota lisäys tarvitsee. */
interface PyynnonTiedot {
  url: string;
  requestHeaders: Record<string, string>;
  webContentsId?: number;
  frame?: { readonly origin: string } | null;
}

type Kuuntelija = (
  tiedot: PyynnonTiedot,
  vastaa: (vastaus: { requestHeaders: Record<string, string> }) => void,
) => void;

/**
 * Lisää kirjan API-pyyntöihin istunnon tunnisteen. Lisäys tehdään pääprosessissa vasta pyynnön
 * lähtiessä, joten sivun skripti (tai sivulla näytetty liite) ei pääse lukemaan tunnistetta.
 * Tunnisteen saavat vain pääikkunan omasta alkuperästä tehdyt pyynnöt oman istunnon osoitteeseen.
 */
export function apiTunnisteenLisays(
  tunnisteOsoitteelle: (alkupera: string) => string | null,
  ikkunanId: () => number | undefined,
): Kuuntelija {
  return (tiedot, vastaa) => {
    const { origin, pathname } = new URL(tiedot.url);
    const omaIkkuna = tiedot.webContentsId !== undefined && tiedot.webContentsId === ikkunanId();
    const omaKehys = !tiedot.frame || tiedot.frame.origin === origin;
    const tunniste =
      omaIkkuna && omaKehys && pathname.startsWith(`${API_ETULIITE}/`)
        ? tunnisteOsoitteelle(origin)
        : null;
    vastaa({
      requestHeaders:
        tunniste === null
          ? tiedot.requestHeaders
          : { ...tiedot.requestHeaders, [TUNNISTE_OTSAKE]: tunniste },
    });
  };
}

/** Kytkee lisäyksen Electronin istuntoon. Portti vaihtuu kirjan mukana, joten sitä ei rajata tässä. */
export function rekisteroiApiTunniste(
  webRequest: WebRequest,
  tunnisteOsoitteelle: (alkupera: string) => string | null,
  ikkunanId: () => number | undefined,
): void {
  webRequest.onBeforeSendHeaders(
    { urls: ['http://127.0.0.1/*'] },
    apiTunnisteenLisays(tunnisteOsoitteelle, ikkunanId),
  );
}
