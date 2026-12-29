import {
  type ListattuTosite,
  Luonne,
  type Tili,
  TositeTila,
  lataaKartta,
  merkitsevatSanat,
  odottaaKuittia,
  onko,
  siirraPaivia,
} from '@penni/engine';
import { type Cents, muotoileEuro } from '@penni/euro';
import { z } from 'zod/v4';
import { maaritaTyokalu, pvmSchema, pvmTanaan, raha } from '../tyokalu.js';

const RAJA = 200;
const OLETUS_RAJA = 100;

/** Hakuikkuna tositteen päivästä: kuitti tulee yleensä ennen veloitusta, joskus päiviä sen jälkeen. */
const PAIVIA_ENNEN = 10;
const PAIVIA_JALKEEN = 5;
const SANOJA = 4;

/** Kirjaajan ja pankin yleissanat: niillä sähköpostista löytyisi mikä tahansa kuitti. */
const TURHAT_SANAT = new Set(
  'kuitti kuitit lasku ostolasku osto ostot korttiosto kortti maksu tilaus www http https'.split(
    ' ',
  ),
);

/** Myyjää kuvaavat sanat alkuperäisessä kirjoitusasussa (sähköpostihaku voi erottaa ä:n ja a:n). */
function hakusanat(...tekstit: (string | null)[]): string[] {
  const loydetyt = new Map<string, string>();
  for (const sana of tekstit.flatMap((t) => (t ?? '').split(/[^\p{L}\p{N}]+/u))) {
    const avain = sana.toLowerCase();
    if (merkitsevatSanat(sana).length === 0 || /^\d/.test(sana) || TURHAT_SANAT.has(avain))
      continue;
    if (!loydetyt.has(avain)) loydetyt.set(avain, sana);
  }
  return [...loydetyt.values()].slice(0, SANOJA);
}

/** Maksettu summa: vastatilien kredit ilman alv-tilejä, joten käännetyn alv:n vero ei ole mukana. */
function maksettu(t: ListattuTosite, tilit: ReadonlyMap<number, Tili>): Cents {
  const kredit = t.viennit
    .filter((v) => !onko(tilit.get(v.tili)?.luonne ?? 0, Luonne.ALVVELKA))
    .reduce((s, v) => s + v.kredit, 0);
  return (kredit || t.viennit.reduce((s, v) => s + v.debet, 0)) as Cents;
}

export const puuttuvatKuitit = maaritaTyokalu({
  nimi: 'puuttuvat_kuitit',
  kuvaus:
    'Listaa menotositteet, joilta puuttuu kuitti tai lasku: luonnokset ja kirjatut, joihin ' +
    'kuuluu kuitti mutta joilla ei ole yhtään liitettä. Mukana eivät ole myynnit, palkat, ' +
    'siirrot, verot eivätkä pankin omat palvelumaksut. Syötteet: alkaen ja loppuen (tositteen ' +
    'päivä YYYY-MM-DD, oletus kuluva tilikausi) ja raja (valinnainen, oletus 100). Palauttaa ' +
    'lukumaara-kentässä kokonaismäärän ja tositteet vanhin ensin: id, pvm, otsikko, kumppani, ' +
    'summa (maksettu määrä), tila (luonnos tai kirjattu) ja haku eli valmiit hakuehdot ' +
    'sähköpostista etsimiseen: sanat (myyjä tai otsikko), summa kahdella kirjoitustavalla ja ' +
    'päiväväli alkaen–loppuen.',
  kirjoittava: false,
  syote: z.object({
    alkaen: pvmSchema.optional(),
    loppuen: pvmSchema.optional(),
    raja: z.number().int().min(1).max(RAJA).optional(),
  }),
  async suorita(client, syote, env) {
    const [init, kumppanit] = await Promise.all([client.haeInit(), client.haeKumppanit()]);
    const tanaan = pvmTanaan(env);
    const kausi = init.tilikaudet.find((k) => k.alkaa <= tanaan && tanaan <= k.loppuu);
    const alkaen = syote.alkaen ?? kausi?.alkaa;
    const loppuen = syote.loppuen ?? kausi?.loppuu;
    const vali = {
      ...(alkaen !== undefined ? { alkupvm: alkaen } : {}),
      ...(loppuen !== undefined ? { loppupvm: loppuen } : {}),
    };
    const tositteet = (
      await Promise.all([
        client.listaaTositteet({ ...vali, bucket: 'kirjanpidossa' }),
        client.listaaTositteet({ ...vali, bucket: 'luonnos' }),
      ])
    ).flat();

    const tilit = new Map(lataaKartta(init.tilit).map((t) => [t.numero, t]));
    const nimet = new Map(kumppanit.map((k) => [k.id, k.nimi]));
    const puuttuvat = tositteet
      .filter((t) => t.liitteita === 0 && odottaaKuittia(t, tilit))
      .sort((a, b) => a.pvm.localeCompare(b.pvm) || a.id - b.id);

    const raja = syote.raja ?? OLETUS_RAJA;
    return {
      alkaen: alkaen ?? null,
      loppuen: loppuen ?? null,
      lukumaara: puuttuvat.length,
      tositteet: puuttuvat.slice(0, raja).map((t) => {
        const kumppaniId = t.kumppani ?? t.viennit.find((v) => v.kumppani !== undefined)?.kumppani;
        const kumppani = (kumppaniId !== undefined && nimet.get(kumppaniId)) || null;
        const otsikko = t.otsikko ?? null;
        const summa = maksettu(t, tilit);
        const pilkulla = muotoileEuro(summa).replace(/[^\d,]/g, '');
        return {
          id: t.id,
          pvm: t.pvm,
          otsikko,
          kumppani,
          summa: raha(summa),
          tila: t.tila >= TositeTila.KIRJANPIDOSSA ? 'kirjattu' : 'luonnos',
          haku: {
            sanat: hakusanat(kumppani, otsikko),
            summa: [pilkulla, pilkulla.replace(',', '.')],
            alkaen: siirraPaivia(t.pvm, -PAIVIA_ENNEN),
            loppuen: siirraPaivia(t.pvm, PAIVIA_JALKEEN),
          },
        };
      }),
      rajattu: puuttuvat.length > raja,
    };
  },
});
