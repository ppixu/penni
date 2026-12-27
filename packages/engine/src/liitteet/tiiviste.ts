// Web Crypto on kaikissa ajoympäristöissä (Node 22, workerd, selain), mutta moottori ei tuo
// DOM/node-tyyppejä; kuvataan vain tarvittava pinta (moduulikohtainen, ei tuotettua koodia).
declare const crypto:
  | { subtle?: { digest(algoritmi: string, data: Uint8Array): Promise<ArrayBuffer> } }
  | undefined;

/** Hex-SHA-256. Heittää, jos Web Cryptoa ei ole (selain ilman suojattua yhteyttä). */
export async function sha256Heksa(data: Uint8Array): Promise<string> {
  const subtle = typeof crypto === 'undefined' ? undefined : crypto.subtle;
  if (!subtle) throw new Error('Web Crypto puuttuu: SHA-256:ta ei voi laskea');
  const tiiviste = new Uint8Array(await subtle.digest('SHA-256', data));
  let s = '';
  for (const b of tiiviste) s += b.toString(16).padStart(2, '0');
  return s;
}

/**
 * Liitteen tarkiste tavuista. Kutsujan ilmoittamaan arvoon ei luoteta: ellei tarkistetta voi
 * laskea, se puuttuu (undefined) eikä vahvistamatonta arvoa tallenneta eikä kirjata lokiin.
 */
export async function liitteenTarkiste(data: Uint8Array): Promise<string | undefined> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return undefined;
  return sha256Heksa(data);
}
