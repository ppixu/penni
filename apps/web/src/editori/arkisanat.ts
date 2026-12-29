/**
 * Arkisanat, joita tilien nimissä ei ole, ja nimen osa, jolla oikea tili löytyy. Haku vain näyttää
 * tilin; käyttäjä valitsee sen itse. Vero-ohjeita (esim. mikä lounas on edustusta) ei päätellä.
 */
const ARKISANAT: readonly (readonly [tilinNimessa: string, sanat: string])[] = [
  ['polttoaine', 'bensa bensiini diesel tankkaus'],
  ['matkaliput', 'juna bussi lento taksi metro ratikka laiva lippu'],
  ['majoitus', 'hotelli yöpyminen'],
  ['pysäköinti', 'parkki parkkeeraus tietulli'],
  ['edustus', 'lounas ravintola kahvi kahvila illallinen asiakaslahja'],
  ['henkilöstön virkistys', 'kahvi pikkujoulut'],
  ['käteis', 'kassa käteinen'],
  ['toimistotarvikkeet', 'paperi kynä muste tulostin kansio'],
  ['it-laitteet', 'tietokone läppäri näyttö näppäimistö hiiri kamera tulostin'],
  ['ohjelmisto', 'sovellus lisenssi domain verkkotunnus webhotelli tekoäly'],
  ['internet', 'netti laajakaista kännykkä liittymä'],
  ['posti', 'paketti postimerkki'],
  ['mainonta', 'mainos markkinointi käyntikortti'],
  ['koulutus', 'kurssi seminaari'],
  ['lakiasiain', 'juristi lakimies asianajaja konsultti'],
  ['tilitoimisto', 'kirjanpitäjä'],
  ['kortti- ja maksupalvelu', 'korttimaksu provisio'],
  ['yel', 'eläke'],
  ['sakot', 'sakko parkkisakko'],
  ['ammattikirjallisuus', 'kirja opas'],
  ['toimitilavuokr', 'toimisto työtila työhuone'],
  ['maksetut kulut', 'oma omat omalla omilla omista raha rahat rahalla rahoilla itse'],
  ['velat osakkaille', 'oma omat omalla omilla omista raha rahat rahalla rahoilla itse'],
];

/** Löytyykö tili arkisanoilla: "bensa" (jo "ben") → Polttoaineet ja lataus, "omat rahat" → velat. */
export function osuuArkisanaan(tilinNimi: string, haku: string): boolean {
  const q = haku.trim().toLowerCase();
  if (q.length < 3) return false;
  const nimi = tilinNimi.toLowerCase();
  return ARKISANAT.some(
    ([osa, sanat]) =>
      nimi.includes(osa) &&
      q.split(/\s+/).every((alku) => sanat.split(' ').some((sana) => sana.startsWith(alku))),
  );
}
