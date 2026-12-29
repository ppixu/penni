/** Yhtiömuodot ja lyhenteet, joiden kirjoitusasu ei ole "Iso alkukirjain". */
const VAKIOASU = new Map([
  ['oy', 'Oy'],
  ['ab', 'Ab'],
  ['oyj', 'Oyj'],
  ['ky', 'Ky'],
  ['ay', 'Ay'],
  ['ry', 'ry'],
  ['tmi', 'Tmi'],
  ['inc', 'Inc'],
  ['ltd', 'Ltd'],
  ['gmbh', 'GmbH'],
  ['ja', 'ja'],
]);

const LYHENTEEN_PITUUS = 3;

/**
 * Kuitin tai pankin KOKONAAN ISOILLA kirjoitettu nimi luettavaan asuun: "KUVAPANKKI LUMO OY" →
 * "Kuvapankki Lumo Oy". Lyhyet sanat (VR, DNA) jäävät ennalleen, ja nimi, jossa on yksikin pieni
 * kirjain, palautuu sellaisenaan.
 */
export function luettavaNimi(nimi: string): string {
  if (/\p{Ll}/u.test(nimi)) return nimi;
  return nimi.replace(/\p{L}+/gu, (sana) => {
    const vakio = VAKIOASU.get(sana.toLowerCase());
    if (vakio !== undefined) return vakio;
    if (sana.length <= LYHENTEEN_PITUUS) return sana;
    return sana.charAt(0) + sana.slice(1).toLowerCase();
  });
}
