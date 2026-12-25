import type { TositeEditoriTila } from '@/editori/types';
import type { KpClient } from '@penni/asiakas';
import {
  type Tiliote,
  type TilioteTiedot,
  TositeTyyppi,
  poimiTiliotteet,
  tilioteTiedoiksi,
  tiliotteenOtsikko,
} from '@penni/engine';
import { muotoilePvm } from '@penni/euro';

export { tilioteTiedoiksi, tiliotteenOtsikko };

/** Suomalainen IBAN tiliotteen tekstistä välilyönnit poistettuina (Kitsaksen kartan `iban`). */
export function poimiIban(teksti: string): string | undefined {
  const osuma = /\bFI\d{2}(?: ?\d{4}){3} ?\d{2}\b/.exec(teksti);
  return osuma ? osuma[0].replace(/ /g, '') : undefined;
}

/**
 * Lue pankin kuukausitiliote PDF:n tekstikerroksesta (sama moottorin `poimiTiliotteet` kuin
 * täsmäytyksessä). null, jos tiedosto ei ole kausellinen tiliote — esim. kuitti tai lasku —
 * jolloin kutsuja jatkaa kuitin lukuun.
 */
export async function lueTiliotePdf(
  pdf: Blob,
  pdfTeksti: (pdf: Blob) => Promise<string> = async (b) =>
    (await import('@/kuitit/pdf.js')).luePdfTeksti(b),
): Promise<{ tiliote: Tiliote; iban?: string } | null> {
  const teksti = await pdfTeksti(pdf);
  const tiliote = poimiTiliotteet(teksti);
  if (!tiliote.kausi) return null;
  const iban = poimiIban(teksti);
  return iban ? { tiliote, iban } : { tiliote };
}

/**
 * Lomakkeen täyttö luetusta tiliotteesta: tyyppi Tiliote, päivä kauden viimeinen päivä,
 * selite (jos tyhjä) ja tiliotteen tiedot. Rivit säilyvät.
 */
export function tilioteTaytto(
  tiedot: TilioteTiedot,
  nykyinen: TositeEditoriTila,
): { tila: TositeEditoriTila; kuvaus: string; lahde: string } {
  return {
    tila: {
      ...nykyinen,
      tyyppi: TositeTyyppi.TILIOTE,
      paiva: tiedot.loppupvm,
      selite: nykyinen.selite || tiliotteenOtsikko(tiedot),
      tiliote: tiedot,
    },
    kuvaus: `${muotoilePvm(tiedot.alkupvm)}–${muotoilePvm(tiedot.loppupvm)}`,
    lahde: 'tiliotteesta',
  };
}

/**
 * Lue tositteen ensimmäinen PDF-liite tiliotteena. Palauttaa tiedot pankkitilille `tili` tai
 * käyttäjälle näytettävän syyn, miksi lukeminen ei onnistunut.
 */
export async function lueTositteenTiliote(
  client: Pick<KpClient, 'haeLiitteet' | 'haeLiite'>,
  tositeId: number,
  tili: number | undefined,
): Promise<TilioteTiedot | string> {
  if (tili === undefined) return 'Kirjanpidossa ei ole pankkitiliä.';
  const pdf = (await client.haeLiitteet(tositeId)).find((l) => l.tyyppi === 'application/pdf');
  if (!pdf) return 'Tositteella ei ole PDF-liitettä.';
  const liite = await client.haeLiite(pdf.id);
  if (!liite) return 'Liitettä ei löytynyt.';
  try {
    const luettu = await lueTiliotePdf(
      new Blob([new Uint8Array(liite.data)], { type: 'application/pdf' }),
    );
    const tiedot = luettu && tilioteTiedoiksi(luettu.tiliote, tili, luettu.iban);
    return tiedot ?? 'Liitteestä ei löytynyt tiliotteen kautta ja saldoja.';
  } catch {
    return 'Liitteen lukeminen epäonnistui.';
  }
}
