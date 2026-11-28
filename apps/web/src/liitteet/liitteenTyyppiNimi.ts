const TUNNETUT: Record<string, string> = {
  'application/pdf': 'PDF',
  'image/jpeg': 'JPEG',
  'image/jpg': 'JPEG',
  'image/png': 'PNG',
  'image/webp': 'WebP',
  'image/gif': 'GIF',
  'image/heic': 'HEIC',
  'image/heif': 'HEIF',
  'image/tiff': 'TIFF',
  'image/svg+xml': 'SVG',
  'text/plain': 'Teksti',
  'text/html': 'HTML',
  'text/csv': 'CSV',
  'application/xml': 'XML',
  'text/xml': 'XML',
  'application/zip': 'ZIP',
};

/**
 * Liitteen tyyppi ihmisluettavana: PDF, JPEG, PNG, … MIME-tyypin parametrit ja kirjainkoko
 * ohitetaan. Tunnistamattomalla tyypillä näytetään tiedostopääte isoilla kirjaimilla; jos sitäkään
 * ei ole, palautetaan tyhjä merkkijono (kutsuja jättää tyypin pois).
 */
export function liitteenTyyppiNimi(tyyppi: string, nimi: string): string {
  const mime = tyyppi.split(';')[0]?.trim().toLowerCase() ?? '';
  const tunnettu = TUNNETUT[mime];
  if (tunnettu) return tunnettu;
  const piste = nimi.lastIndexOf('.');
  if (piste <= 0 || piste === nimi.length - 1) return '';
  return nimi.slice(piste + 1).toUpperCase();
}
