import { initContract } from '@ts-rest/core';
import { z } from 'zod';
import {
  WireAlvErittelySchema,
  WireAlvIlmoitusSchema,
  WireAlvLaskelmaSchema,
  WireAlvTilitysSyoteSchema,
  WireAsetuksetPatchSchema,
  WireAsetuksetSchema,
  WireAvoinEnnakkoSchema,
  WireBudjettiRiviSchema,
  WireBudjettiRiviSyoteSchema,
  WireBudjettivertailuRiviSchema,
  WireErantyneetToistotSchema,
  WireEuMyyntiSchema,
  WireHyvityslaskuSyoteSchema,
  WireInitPatchSchema,
  WireInitSchema,
  WireJaksotuksetSyoteSchema,
  WireJaksotuslaskelmaSchema,
  WireKohdennusOsioSchema,
  WireKohdennusSchema,
  WireKumppaniSchema,
  WireLaskuluonnosRiviSchema,
  WireLiiteMetaSchema,
  WireLiiteSchema,
  WireLiitetiedotSyoteSchema,
  WireLuoToistotSchema,
  WireMaksumuistutusSyoteSchema,
  WireMarginaaliveroSyoteSchema,
  WireMyyntilaskuMuutoksetSchema,
  WireMyyntilaskuRiviSchema,
  WireMyyntilaskuSyoteSchema,
  WireOstolaskuRiviSchema,
  WireOstolaskuSyoteSchema,
  WirePoistolaskelmaSchema,
  WirePoistotSyoteSchema,
  WireRahavirtaRiviSchema,
  WireRaporttiRiviSchema,
  WireRyhmalaskuSyoteSchema,
  WireSaldotSchema,
  WireSuoritusSyoteSchema,
  WireTilaSyoteSchema,
  WireTiliSchema,
  WireTilikausiSchema,
  WireTilinavausSyoteSchema,
  WireTilinpaatosDocSchema,
  WireToistoLaskustaSchema,
  WireToistoSchema,
  WireToistoSyoteSchema,
  WireTositeSchema,
  WireTositeSyoteSchema,
  WireTuloveroSyoteSchema,
  WireTuoteSchema,
  WireTuoteSyoteSchema,
  WireVahvistusSyoteSchema,
  WireVakioviiteSchema,
  WireVakioviiteSyoteSchema,
  WireVanhennusSyoteSchema,
  WireVerolaskelmaSchema,
  WireVientiSchema,
  WireVirheSchema,
  onTarkkaRaha,
} from './schema/wire.js';

const c = initContract();

const TositeListQuery = z.object({
  bucket: z.string().optional(),
  alkupvm: z.string().optional(),
  loppupvm: z.string().optional(),
  pvm: z.string().optional(),
  kumppani: z.string().optional(),
  tyyppi: z.string().optional(),
  viite: z.string().optional(),
});

const MyyntilaskuListQuery = z.object({
  alkupvm: z.string().optional(),
  loppupvm: z.string().optional(),
  eraalkupvm: z.string().optional(),
  eraloppupvm: z.string().optional(),
  avoin: z.string().optional(),
  eraantynyt: z.string().optional(),
  saldopvm: z.string().optional(),
});

const EnnakotQuery = z.object({ kumppani: z.string() });

const RahavirtaListQuery = z.object({
  bucket: z.string().optional(),
  alkupvm: z.string().optional(),
  loppupvm: z.string().optional(),
  kumppani: z.string().optional(),
  avoin: z.string().optional(),
  eraantynyt: z.string().optional(),
  saldopvm: z.string().optional(),
});

const OstolaskuListQuery = z.object({
  alkupvm: z.string().optional(),
  loppupvm: z.string().optional(),
  eraalkupvm: z.string().optional(),
  eraloppupvm: z.string().optional(),
  avoin: z.string().optional(),
  eraantynyt: z.string().optional(),
  saldopvm: z.string().optional(),
});

const ViennitQuery = z.object({
  alkupvm: z.string().optional(),
  loppupvm: z.string().optional(),
  tili: z.string().optional(),
});

const SaldotQuery = z.object({
  pvm: z.string(),
  alkupvm: z.string().optional(),
  tase: z.string().optional(),
  tuloslaskelma: z.string().optional(),
  tili: z.string().optional(),
  kohdennus: z.string().optional(),
  /** Tulosblokin kohdennusjoukko pilkuilla eroteltuna (id:t, 0 = Yleinen); tyhjä merkkijono = tyhjä joukko. */
  kohdennukset: z.string().optional(),
  /** Tulosblokin merkkaussuodatin (merkkauksen id). */
  merkkaus: z.string().optional(),
  alkusaldot: z.string().optional(),
});

const RaporttiQuery = z.object({
  muoto: z.string(),
  pvm: z.string(),
  alkupvm: z.string().optional(),
  erittelyt: z.string().optional(),
  kaikkiRivit: z.string().optional(),
  /** Kohdennuksen id (0 = Yleinen); vain tuloslaskelmalle. */
  kohdennus: z.string().optional(),
});

const KohdennusRaporttiQuery = z.object({
  muoto: z.string(),
  alkupvm: z.string(),
  pvm: z.string(),
  laji: z.enum(['kustannuspaikat', 'projektit']),
  kustannuspaikka: z.string().optional(),
});

const BudjettivertailuQuery = z.object({
  muoto: z.string(),
  tilikausi: z.string(),
  pvm: z.string().optional(),
  kohdennus: z.string().optional(),
});

const AlvLaskelmaQuery = z.object({
  alkupvm: z.string(),
  loppupvm: z.string(),
});

const VerolaskelmaQuery = z.object({
  alkupvm: z.string(),
  loppupvm: z.string(),
  aiempiTappio: z.string().refine(onTarkkaRaha).optional(),
});

const PoistotQuery = z.object({
  loppupvm: z.string(),
});

const JaksotuksetQuery = z.object({ loppupvm: z.string() });

const TilinpaatosQuery = z.object({
  alkaa: z.string(),
  muoto: z.enum(['yleinen', 'pien', 'mikro']).optional(),
});

export const contract = c.router({
  // /init
  haeInit: { method: 'GET', path: '/init', responses: { 200: WireInitSchema } },
  paivitaInit: {
    method: 'PATCH',
    path: '/init',
    body: WireInitPatchSchema,
    responses: { 200: z.null() },
  },

  // /tositteet
  listaaTositteet: {
    method: 'GET',
    path: '/tositteet',
    query: TositeListQuery,
    responses: { 200: z.array(WireTositeSchema) },
  },
  haeTosite: {
    method: 'GET',
    path: '/tositteet/:id',
    responses: { 200: WireTositeSchema, 404: WireVirheSchema },
  },
  luoTosite: {
    method: 'POST',
    path: '/tositteet',
    body: WireTositeSyoteSchema,
    responses: { 200: WireTositeSchema, 201: WireTositeSchema },
  },
  paivitaTosite: {
    method: 'PUT',
    path: '/tositteet/:id',
    body: WireTositeSyoteSchema,
    responses: { 200: WireTositeSchema },
  },
  muutaTila: {
    method: 'PATCH',
    path: '/tositteet/:id',
    body: WireTilaSyoteSchema,
    responses: { 200: z.null() },
  },
  poistaTosite: { method: 'DELETE', path: '/tositteet/:id', responses: { 200: z.null() } },
  luoMyyntilasku: {
    method: 'POST',
    path: '/myyntilaskut',
    body: WireMyyntilaskuSyoteSchema,
    responses: { 200: WireTositeSchema, 201: WireTositeSchema },
  },
  /** Ryhmälasku: yksi luonnos per vastaanottaja samasta pohjasta (spec §6.2). */
  luoRyhmalasku: {
    method: 'POST',
    path: '/ryhmalaskut',
    body: WireRyhmalaskuSyoteSchema,
    responses: { 200: z.array(WireTositeSchema), 201: z.array(WireTositeSchema) },
  },
  listaaMyyntilaskut: {
    method: 'GET',
    path: '/myyntilaskut',
    query: MyyntilaskuListQuery,
    responses: { 200: z.array(WireMyyntilaskuRiviSchema) },
  },
  listaaLaskuluonnokset: {
    method: 'GET',
    path: '/laskuluonnokset',
    responses: { 200: z.array(WireLaskuluonnosRiviSchema) },
  },
  kirjaaLaskuluonnos: {
    method: 'POST',
    path: '/myyntilaskut/:id/kirjaa',
    body: WireMyyntilaskuMuutoksetSchema,
    responses: { 200: WireTositeSchema },
  },
  luoMaksumuistutukset: {
    method: 'POST',
    path: '/maksumuistutukset',
    body: WireMaksumuistutusSyoteSchema,
    responses: { 200: z.array(WireTositeSchema) },
  },
  /** Asiakkaan avoimet ennakot "Hyvitä ennakko" -valintaan (spec §6.1). */
  haeAvoimetEnnakot: {
    method: 'GET',
    path: '/ennakot',
    query: EnnakotQuery,
    responses: { 200: z.array(WireAvoinEnnakkoSchema) },
  },

  // Penni-laajennus (ei Kitsas-vastinetta): kaikki tulot/menot tilin luonteen perusteella.
  listaaTulot: {
    method: 'GET',
    path: '/tulot',
    query: RahavirtaListQuery,
    responses: { 200: z.array(WireRahavirtaRiviSchema) },
  },
  listaaMenot: {
    method: 'GET',
    path: '/menot',
    query: RahavirtaListQuery,
    responses: { 200: z.array(WireRahavirtaRiviSchema) },
  },

  luoSuoritus: {
    method: 'POST',
    path: '/suoritukset',
    body: WireSuoritusSyoteSchema,
    responses: { 200: WireTositeSchema, 201: WireTositeSchema },
  },
  tallennaOstolasku: {
    method: 'POST',
    path: '/ostolaskut',
    body: WireOstolaskuSyoteSchema,
    responses: { 200: WireTositeSchema, 201: WireTositeSchema },
  },
  listaaOstolaskut: {
    method: 'GET',
    path: '/ostolaskut',
    query: OstolaskuListQuery,
    responses: { 200: z.array(WireOstolaskuRiviSchema) },
  },
  tallennaHyvityslasku: {
    method: 'POST',
    path: '/hyvityslaskut',
    body: WireHyvityslaskuSyoteSchema,
    responses: { 200: WireTositeSchema, 201: WireTositeSchema },
  },

  // /alv (Penni-spesifinen: laskelma oli legacy-Kitsaassa asiakaspuolen koodia)
  haeAlvLaskelma: {
    method: 'GET',
    path: '/alv',
    query: AlvLaskelmaQuery,
    responses: { 200: WireAlvLaskelmaSchema },
  },
  haeAlvErittely: {
    method: 'GET',
    path: '/alv/erittely',
    query: AlvLaskelmaQuery,
    responses: { 200: WireAlvErittelySchema },
  },
  tallennaAlvTilitys: {
    method: 'POST',
    path: '/alv/tilitys',
    body: WireAlvTilitysSyoteSchema,
    responses: { 200: WireTositeSchema, 201: WireTositeSchema },
  },
  haeAlvIlmoitus: {
    method: 'GET',
    path: '/alv/ilmoitus',
    query: AlvLaskelmaQuery,
    responses: { 200: WireAlvIlmoitusSchema },
  },
  haeEuMyyntiYhteenveto: {
    method: 'GET',
    path: '/alv/eumyynti',
    query: AlvLaskelmaQuery,
    responses: { 200: WireEuMyyntiSchema },
  },
  haeVerolaskelma: {
    method: 'GET',
    path: '/tulovero',
    query: VerolaskelmaQuery,
    responses: { 200: WireVerolaskelmaSchema },
  },
  tallennaTulovero: {
    method: 'POST',
    path: '/tulovero',
    body: WireTuloveroSyoteSchema,
    responses: { 200: WireTositeSchema, 201: WireTositeSchema },
  },
  haePoistolaskelma: {
    method: 'GET',
    path: '/poistot',
    query: PoistotQuery,
    responses: { 200: WirePoistolaskelmaSchema },
  },
  tallennaPoistot: {
    method: 'POST',
    path: '/poistot',
    body: WirePoistotSyoteSchema,
    responses: { 200: WireTositeSchema, 201: WireTositeSchema },
  },
  haeJaksotukset: {
    method: 'GET',
    path: '/jaksotukset',
    query: JaksotuksetQuery,
    responses: { 200: WireJaksotuslaskelmaSchema },
  },
  tallennaJaksotukset: {
    method: 'POST',
    path: '/jaksotukset',
    body: WireJaksotuksetSyoteSchema,
    responses: { 200: WireTositeSchema, 201: WireTositeSchema },
  },
  tallennaMaksuperusteisenAlvVanhennus: {
    method: 'POST',
    path: '/maksuperusteisen-alv-vanhennus',
    body: WireVanhennusSyoteSchema,
    responses: {
      200: WireTositeSchema.nullable(),
    },
  },
  kirjaaMarginaalivero: {
    method: 'POST',
    path: '/marginaalivero',
    body: WireMarginaaliveroSyoteSchema,
    responses: {
      200: WireTositeSchema.nullable(),
    },
  },

  // /viennit
  listaaViennit: {
    method: 'GET',
    path: '/viennit',
    query: ViennitQuery,
    responses: { 200: z.array(WireVientiSchema) },
  },

  // /saldot
  haeSaldot: {
    method: 'GET',
    path: '/saldot',
    query: SaldotQuery,
    responses: { 200: WireSaldotSchema },
  },

  // /raportit (Penni-specific: reports were client-side in legacy Kitsas)
  laadiRaportti: {
    method: 'GET',
    path: '/raportit',
    query: RaporttiQuery,
    responses: {
      200: z.object({ rivit: z.array(WireRaporttiRiviSchema) }),
      404: WireVirheSchema,
    },
  },

  // /raportti/kohdennukset ja /raportti/budjettivertailu (Penni-specific)
  laadiKohdennusRaportti: {
    method: 'GET',
    path: '/raportti/kohdennukset',
    query: KohdennusRaporttiQuery,
    responses: { 200: z.array(WireKohdennusOsioSchema), 404: WireVirheSchema },
  },
  laadiBudjettivertailu: {
    method: 'GET',
    path: '/raportti/budjettivertailu',
    query: BudjettivertailuQuery,
    responses: { 200: z.array(WireBudjettivertailuRiviSchema), 404: WireVirheSchema },
  },

  // /tilikaudet
  haeTilikaudet: {
    method: 'GET',
    path: '/tilikaudet',
    responses: { 200: z.array(WireTilikausiSchema) },
  },
  tallennaTilikausi: {
    method: 'PUT',
    path: '/tilikaudet/:alkaa',
    body: WireTilikausiSchema,
    responses: { 200: z.null() },
  },
  poistaTilikausi: { method: 'DELETE', path: '/tilikaudet/:alkaa', responses: { 200: z.null() } },
  paataTilikausi: {
    method: 'POST',
    path: '/tilikaudet/:alkaa/lukitus',
    body: z.object({}).passthrough(),
    responses: { 200: z.null() },
  },
  avaaTilikausi: {
    method: 'DELETE',
    path: '/tilikaudet/:alkaa/lukitus',
    responses: { 200: z.null() },
  },
  luoTilinavaus: {
    method: 'POST',
    path: '/tilinavaus',
    body: WireTilinavausSyoteSchema,
    responses: { 200: WireTositeSchema, 201: WireTositeSchema },
  },

  // /tilit
  tallennaTili: {
    method: 'PUT',
    path: '/tilit/:numero',
    body: WireTiliSchema,
    responses: { 200: z.null() },
  },
  tallennaOtsikko: {
    method: 'PUT',
    path: '/tilit/:numero/:taso',
    body: WireTiliSchema,
    responses: { 200: z.null() },
  },
  poistaTili: { method: 'DELETE', path: '/tilit/:numero', responses: { 200: z.null() } },
  poistaOtsikko: { method: 'DELETE', path: '/tilit/:numero/:taso', responses: { 200: z.null() } },

  // /kumppanit
  haeKumppanit: {
    method: 'GET',
    path: '/kumppanit',
    responses: { 200: z.array(WireKumppaniSchema) },
  },
  tallennaKumppani: {
    method: 'POST',
    path: '/kumppanit',
    body: WireKumppaniSchema,
    responses: { 200: WireKumppaniSchema, 201: WireKumppaniSchema },
  },
  poistaKumppani: { method: 'DELETE', path: '/kumppanit/:id', responses: { 200: z.null() } },

  // /kohdennukset
  haeKohdennukset: {
    method: 'GET',
    path: '/kohdennukset',
    responses: { 200: z.array(WireKohdennusSchema) },
  },
  tallennaKohdennus: {
    method: 'POST',
    path: '/kohdennukset',
    body: WireKohdennusSchema,
    responses: { 200: WireKohdennusSchema, 201: WireKohdennusSchema },
  },
  poistaKohdennus: { method: 'DELETE', path: '/kohdennukset/:id', responses: { 200: z.null() } },

  // /budjetti (tilikausi = tilikauden alkupäivä)
  haeBudjetti: {
    method: 'GET',
    path: '/budjetti/:tilikausi',
    responses: { 200: z.array(WireBudjettiRiviSchema) },
  },
  tallennaBudjetti: {
    method: 'PUT',
    path: '/budjetti/:tilikausi',
    body: z.array(WireBudjettiRiviSyoteSchema),
    responses: { 200: z.null() },
  },
  // /tuotteet, /vakioviitteet, /toistot (laskutuksen rekisterit)
  haeTuotteet: { method: 'GET', path: '/tuotteet', responses: { 200: z.array(WireTuoteSchema) } },
  tallennaTuote: {
    method: 'POST',
    path: '/tuotteet',
    body: WireTuoteSyoteSchema,
    responses: { 200: WireTuoteSchema, 201: WireTuoteSchema },
  },
  poistaTuote: { method: 'DELETE', path: '/tuotteet/:id', responses: { 200: z.null() } },
  haeVakioviitteet: {
    method: 'GET',
    path: '/vakioviitteet',
    responses: { 200: z.array(WireVakioviiteSchema) },
  },
  tallennaVakioviite: {
    method: 'POST',
    path: '/vakioviitteet',
    body: WireVakioviiteSyoteSchema,
    responses: { 200: WireVakioviiteSchema, 201: WireVakioviiteSchema },
  },
  poistaVakioviite: {
    method: 'DELETE',
    path: '/vakioviitteet/:viite',
    responses: { 200: z.null() },
  },
  haeToistot: { method: 'GET', path: '/toistot', responses: { 200: z.array(WireToistoSchema) } },
  tallennaToisto: {
    method: 'POST',
    path: '/toistot',
    body: WireToistoSyoteSchema,
    responses: { 200: WireToistoSchema, 201: WireToistoSchema },
  },
  poistaToisto: { method: 'DELETE', path: '/toistot/:id', responses: { 200: z.null() } },
  luoToistoLaskusta: {
    method: 'POST',
    path: '/toistot/laskusta',
    body: WireToistoLaskustaSchema,
    responses: { 200: WireToistoSchema },
  },
  luoErantyneetToistot: {
    method: 'POST',
    path: '/toistot/luo',
    body: WireLuoToistotSchema,
    responses: { 200: WireErantyneetToistotSchema },
  },

  // /liitteet
  haeLiitteet: {
    method: 'GET',
    path: '/tositteet/:tosite/liitteet',
    responses: { 200: z.array(WireLiiteMetaSchema) },
  },
  haeLiite: {
    method: 'GET',
    path: '/liitteet/:id',
    responses: { 200: WireLiiteSchema, 404: z.null() },
  },
  tallennaLiite: {
    method: 'POST',
    path: '/liitteet',
    body: WireLiiteSchema,
    responses: { 200: WireLiiteMetaSchema, 201: WireLiiteMetaSchema },
  },
  /** Agenttipolku: lokiin kirjattu lisäys, lukitun kauden tosite hylätään (engine lisaaLiite). */
  lisaaLiite: {
    method: 'POST',
    path: '/tositteet/:tosite/liitteet',
    body: WireLiiteSchema,
    responses: { 200: WireLiiteMetaSchema },
  },
  poistaLiite: { method: 'DELETE', path: '/liitteet/:id', responses: { 200: z.null() } },

  // /asetukset
  haeAsetukset: { method: 'GET', path: '/asetukset', responses: { 200: WireAsetuksetSchema } },
  paivitaAsetukset: {
    method: 'PATCH',
    path: '/asetukset',
    body: WireAsetuksetPatchSchema,
    responses: { 200: z.null() },
  },

  // /tilinpaatos (Penni-specific: financial statements were client-side in legacy Kitsas)
  haeTilinpaatos: {
    method: 'GET',
    path: '/tilinpaatos',
    query: TilinpaatosQuery,
    responses: { 200: WireTilinpaatosDocSchema },
  },
  tallennaLiitetiedot: {
    method: 'POST',
    path: '/liitetiedot',
    body: WireLiitetiedotSyoteSchema,
    responses: { 200: z.null() },
  },
  vahvistaTilinpaatos: {
    method: 'POST',
    path: '/tilinpaatos/vahvista',
    body: WireVahvistusSyoteSchema,
    responses: { 200: z.null() },
  },
  peruVahvistus: {
    method: 'POST',
    path: '/tilinpaatos/peru',
    body: WireVahvistusSyoteSchema,
    responses: { 200: z.null() },
  },
});
