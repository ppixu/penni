import { type IsoDate, siirraPaivia } from '@penni/engine';

/**
 * Hakusanat, joilla oston kuitti löytyy käyttäjän sähköpostista. Penni ei lue postia: se vain
 * avaa haun Gmailiin tai antaa sanat kopioitavaksi. Tiliotteen otsikossa myyjän ympärillä on
 * pankin kohinaa (päivä, kortin numero, "Korttiosto"), ja jokainen turha sana rajaisi oikean
 * viestin pois, joten sanoja jätetään vain muutama.
 */

const KUUKAUDET =
  /^(tammi|helmi|maalis|huhti|touko|kesä|heinä|elo|syys|loka|marras|joulu)kuu(n|ssa|lta)?$/;

/** Pankin ja kirjaajan sanat, jotka eivät ole myyjän nimeä. */
const KOHINA = new Set(
  (
    'maksu maksettu osto ostot korttiosto korttimaksu kortti verkkomaksu verkkopankki tilisiirto ' +
    'lasku laskun kuitti tilaus viite viitemaksu visa debit credit electron mastercard paypal ' +
    'klarna sepa eur usd gbp sek ja sekä www com fi net org io'
  ).split(' '),
);

const YHTIOMUODOT = new Set(
  'oy oyj ab abp ky ay tmi ry rf osk oü as aps ltd limited inc llc corp gmbh bv sarl plc'.split(
    ' ',
  ),
);

/** Tavalliset paikat korttioston lopussa. Jäävät hakuun vain, jos muuta sanaa ei ole. */
const PAIKAT = new Set(
  (
    'helsinki espoo vantaa tampere turku oulu jyväskylä lahti kuopio pori joensuu lappeenranta ' +
    'vaasa rovaniemi hämeenlinna kotka porvoo suomi finland fin stockholm tukholma dublin ireland ' +
    'irl ie luxembourg lux lu amsterdam nl london gb us'
  ).split(' '),
);

const KUMPPANIN_SANOJA = 3;
/** Otsikossa on usein myös tuote tai paikka, joten siitä riittää vähemmän. */
const OTSIKON_SANOJA = 2;

/** Hyödylliset sanat pienellä; mukana vain kirjaimia, numeroita sekä & ja -. */
function poimi(teksti: string): string[] {
  return teksti
    .toLowerCase()
    .split(/[^\p{L}\p{N}&-]+/u)
    .map((s) => s.replace(/^[&-]+|[&-]+$/g, ''))
    .filter(
      (s) =>
        s.length > 1 &&
        /\p{L}/u.test(s) &&
        !/\d{4}/.test(s) && // kortin, viitteen tai laskun numero
        s !== 'or' &&
        s !== 'and' &&
        !KOHINA.has(s) &&
        !YHTIOMUODOT.has(s) &&
        !KUUKAUDET.test(s),
    );
}

/** Enintään `enintaan` sanaa; paikat pois, ellei muuta jää. */
function rajaa(sanat: readonly string[], enintaan: number): string {
  const ilmanPaikkoja = sanat.filter((s) => !PAIKAT.has(s));
  const valitut = ilmanPaikkoja.length > 0 ? ilmanPaikkoja : sanat;
  return [...new Set(valitut)].slice(0, enintaan).join(' ');
}

/** Myyjän hakusanat: kumppanin nimi, muuten otsikon ensimmäinen pilkuilla erotettu osa. */
export function hakusanat(t: {
  otsikko?: string | undefined;
  kumppani?: string | undefined;
}): string {
  const nimesta = rajaa(poimi(t.kumppani ?? ''), KUMPPANIN_SANOJA);
  if (nimesta) return nimesta;
  for (const osa of (t.otsikko ?? '').split(/[,;](?!\d)/)) {
    const sanat = rajaa(poimi(osa), OTSIKON_SANOJA);
    if (sanat) return sanat;
  }
  return '';
}

const PAIVIA_ENNEN = 10;
const PAIVIA_JALKEEN = 5;
/** Kun myyjää ei tunnisteta: kaikki aikavälin kuitit ja laskut. */
const YLEISHAKU = '(kuitti OR lasku OR receipt OR invoice)';

const gmailPaiva = (pvm: IsoDate) => pvm.replaceAll('-', '/');

/** Gmailin haku selaimeen: sanat ja aikaväli ostopäivän ympärillä. */
export function gmailOsoite(sanat: string, pvm: IsoDate): string {
  const alkaen = gmailPaiva(siirraPaivia(pvm, -PAIVIA_ENNEN));
  const ennen = gmailPaiva(siirraPaivia(pvm, PAIVIA_JALKEEN + 1)); // before: ei sisällä päivää
  const haku = `${sanat || YLEISHAKU} after:${alkaen} before:${ennen}`;
  return `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(haku)}`;
}
