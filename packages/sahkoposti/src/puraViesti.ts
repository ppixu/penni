import PostalMime, { type Address, type Attachment, type Email } from 'postal-mime';

/** Sama yläraja kuin muilla liitteillä (LiitteidenLataus, liite_lisays). */
export const LIITE_MAX_TAVUT = 10 * 1024 * 1024;

/** Koko viestin yläraja: palvelut rajaavat viestin noin 25 megatavuun, base64 lisää kolmanneksen. */
export const VIESTI_MAX_TAVUT = 40 * 1024 * 1024;

/** Tätä pienempi kuva on logo tai allekirjoitus, ei kuitti. */
const KUVA_MIN_TAVUT = 20 * 1024;

/** Montako sisäkkäistä välitettyä viestiä avataan. */
const VALITETTYJA_TASOJA = 2;

const NIMI_MAX_TAVUT = 180;

export type ViestiliitteenTyyppi = 'application/pdf' | 'image/jpeg' | 'image/png';

/** Viestistä poimittu liite; nimi on siivottu, viestin sisällä yksilöllinen ja päätteeltään oikea. */
export interface Viestiliite {
  nimi: string;
  tyyppi: ViestiliitteenTyyppi;
  data: Uint8Array;
}

export interface Viesti {
  aihe: string;
  lahettaja: string;
  /** Lähetyspäivä Suomen aikaa (ISO), tai null jos viestissä ei ole kelvollista päivää. */
  pvm: string | null;
  /** Kuitiksi kelpaavat liitteet: ensin PDF:t, sitten kuvat, muuten viestin järjestyksessä. */
  liitteet: Viestiliite[];
  /** Liitteet, jotka jätettiin pois koon takia. */
  liianSuuret: string[];
}

/** Tyypin alkutavut ja sallitut päätteet; ensimmäinen pääte lisätään, jos nimestä puuttuu oikea. */
const TYYPIT: readonly {
  tyyppi: ViestiliitteenTyyppi;
  alku: readonly number[];
  paatteet: readonly string[];
}[] = [
  { tyyppi: 'application/pdf', alku: [0x25, 0x50, 0x44, 0x46, 0x2d], paatteet: ['.pdf'] },
  { tyyppi: 'image/jpeg', alku: [0xff, 0xd8, 0xff], paatteet: ['.jpg', '.jpeg'] },
  {
    tyyppi: 'image/png',
    alku: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    paatteet: ['.png'],
  },
];

/** Onko tiedosto tallennettu sähköpostiviesti (.eml)? */
export function onkoViesti(nimi: string): boolean {
  return /.\.eml$/i.test(nimi);
}

/** Nimi, jota `varatut` (pienaakkosin) ei vielä sisällä; varaa sen. "a.pdf" → "a (2).pdf". */
export function yksilollinenNimi(nimi: string, varatut: Set<string>): string {
  const piste = nimi.lastIndexOf('.');
  const runko = piste > 0 ? nimi.slice(0, piste) : nimi;
  const paate = piste > 0 ? nimi.slice(piste) : '';
  let ehdokas = nimi;
  for (let n = 2; varatut.has(ehdokas.toLowerCase()); n++) ehdokas = `${runko} (${n})${paate}`;
  varatut.add(ehdokas.toLowerCase());
  return ehdokas;
}

/**
 * Lähettäjän antama nimi pelkäksi tiedostonimeksi: ei polkua, ohjaus- tai suunnanvaihtomerkkejä
 * eikä alun pisteitä, ja pituus mahtuu tiedostojärjestelmään.
 */
function siivoaNimi(nimi: string | null, paatteet: readonly string[]): string {
  const perus = (nimi ?? '')
    .replace(/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/gu, '')
    .replace(/^.*[/\\]/s, '')
    .normalize('NFC')
    .replace(/^[.\s]+|\s+$/g, '');
  const oma = paatteet.find((p) => perus.toLowerCase().endsWith(p));
  const paate = oma ? perus.slice(-oma.length) : (paatteet[0] ?? '');
  let runko = [...(oma ? perus.slice(0, -oma.length) : perus)];
  while (tavuja(runko.join('')) > NIMI_MAX_TAVUT) runko = runko.slice(0, -1);
  return `${runko.join('').trim() || 'liite'}${paate}`;
}

/** Merkkijonon pituus UTF-8-tavuina. */
function tavuja(s: string): number {
  let n = 0;
  for (const merkki of s) {
    const koodi = merkki.codePointAt(0) ?? 0;
    n += koodi < 0x80 ? 1 : koodi < 0x800 ? 2 : koodi < 0x10000 ? 3 : 4;
  }
  return n;
}

function samat(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((tavu, i) => tavu === b[i]);
}

/** Onko kuva osa viestin ulkoasua eli viittaako HTML siihen? */
function onkoUpotettu(liite: Attachment, html: string): boolean {
  const id = liite.contentId?.replace(/^<|>$/g, '');
  return liite.related === true || (id !== undefined && id !== '' && html.includes(`cid:${id}`));
}

async function jasenna(data: Uint8Array): Promise<Email> {
  try {
    return await PostalMime.parse(data, { forceRfc822Attachments: true });
  } catch {
    throw new Error('Sähköpostiviestiä ei voitu lukea.');
  }
}

/** Viestin ja siihen liitettyjen viestien liitteet litteänä listana. */
async function kaikkiLiitteet(
  viesti: Email,
  tasoja: number,
): Promise<{ liite: Attachment; data: Uint8Array; upotettu: boolean }[]> {
  const tulos: { liite: Attachment; data: Uint8Array; upotettu: boolean }[] = [];
  for (const liite of viesti.attachments) {
    // Ilman attachmentEncoding-valintaa sisältö on aina tavuja.
    const data = new Uint8Array(liite.content as ArrayBuffer);
    if (liite.mimeType === 'message/rfc822' || onkoViesti(liite.filename ?? '')) {
      if (tasoja > 0) tulos.push(...(await kaikkiLiitteet(await jasenna(data), tasoja - 1)));
    } else {
      tulos.push({ liite, data, upotettu: onkoUpotettu(liite, viesti.html ?? '') });
    }
  }
  return tulos;
}

function osoite(lahettaja: Address | undefined): string {
  if (!lahettaja?.address) return lahettaja?.name ?? '';
  return lahettaja.name ? `${lahettaja.name} <${lahettaja.address}>` : lahettaja.address;
}

function paivaksi(aika: string | undefined): string | null {
  const hetki = new Date(aika ?? '');
  if (Number.isNaN(hetki.getTime())) return null;
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Helsinki' }).format(hetki);
}

/**
 * Poimii .eml-viestistä kuitiksi kelpaavat liitteet (PDF, JPEG, PNG). Tyyppi päätellään sisällön
 * alkutavuista, koska ilmoitettu tyyppi on usein application/octet-stream. Logot, allekirjoitukset
 * ja muut viestin ulkoasuun kuuluvat kuvat jätetään pois. Viestin tekstiä tai HTML:ää ei palauteta:
 * se on vierasta sisältöä, jota ei näytetä eikä suoriteta.
 */
export async function puraViesti(tavut: Uint8Array): Promise<Viesti> {
  if (tavut.length > VIESTI_MAX_TAVUT) throw new Error('Viesti on liian suuri (yli 40 Mt).');
  const viesti = await jasenna(tavut);
  const varatut = new Set<string>();
  const liitteet: Viestiliite[] = [];
  const liianSuuret: string[] = [];
  for (const { liite, data, upotettu } of await kaikkiLiitteet(viesti, VALITETTYJA_TASOJA)) {
    const laji = TYYPIT.find((t) => t.alku.every((tavu, i) => data[i] === tavu));
    if (!laji) continue;
    if (laji.tyyppi !== 'application/pdf' && (upotettu || data.length < KUVA_MIN_TAVUT)) continue;
    if (liitteet.some((l) => samat(l.data, data))) continue;
    const nimi = yksilollinenNimi(siivoaNimi(liite.filename, laji.paatteet), varatut);
    if (data.length > LIITE_MAX_TAVUT) liianSuuret.push(nimi);
    else liitteet.push({ nimi, tyyppi: laji.tyyppi, data });
  }
  const jarjestys = (l: Viestiliite) => (l.tyyppi === 'application/pdf' ? 0 : 1);
  return {
    aihe: viesti.subject ?? '',
    lahettaja: osoite(viesti.from),
    pvm: paivaksi(viesti.date),
    liitteet: liitteet.sort((a, b) => jarjestys(a) - jarjestys(b)),
    liianSuuret,
  };
}

/** Käyttäjälle näytettävä syy, jos viestistä jäi liite saamatta; null, kun kaikki on kunnossa. */
export function viestinOngelma(viesti: Viesti): string | null {
  if (viesti.liianSuuret.length > 0)
    return `Liite on liian suuri (yli 10 Mt): ${viesti.liianSuuret.join(', ')}.`;
  if (viesti.liitteet.length === 0)
    return 'Viestissä ei ole PDF- tai kuvaliitettä. Tulosta viesti PDF:ksi.';
  return null;
}
