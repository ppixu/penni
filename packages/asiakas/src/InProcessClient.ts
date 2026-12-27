import {
  type AlvErittely,
  type AlvIlmoitus,
  type AlvLaskelmaParams,
  type AlvLaskelmaTulos,
  type AlvTilitysSyote,
  type Asetukset,
  type AvoinEnnakko,
  type BudjettiRivi,
  type BudjettivertailuParams,
  type BudjettivertailuRivi,
  type ErantyneetToistot,
  type EuMyyntiYhteenveto,
  type HyvityslaskuSyote,
  type InitBundle,
  type InitPatch,
  type IsoDate,
  type JaksotuksetParams,
  type JaksotuksetSyote,
  type Jaksotuslaskelma,
  type Kohdennus,
  type KohdennusKaytolla,
  type KohdennusOsio,
  type KohdennusRaporttiParams,
  type Kumppani,
  type LaskuluonnosRivi,
  type Liite,
  type LiiteMeta,
  type LiitetiedotSyote,
  type ListattuTosite,
  type MaksumuistutusSyote,
  type MarginaaliverolaskelmaParams,
  type MyyntilaskuRivi,
  type MyyntilaskuSuodatin,
  type MyyntilaskuSyote,
  type OstolaskuListQuery,
  type OstolaskuRivi,
  type OstolaskuSyote,
  type Poistolaskelma,
  type PoistolaskelmaParams,
  type PoistotSyote,
  type RahavirtaRivi,
  type RahavirtaSuodatin,
  type RaporttiParams,
  type RaporttiRivi,
  type ResourceEnv,
  type RyhmalaskuSyote,
  type SaldotParams,
  type SaldotTulos,
  type Storage,
  type StoredTosite,
  type SuoritusSyote,
  type TiliData,
  type Tilikausi,
  type TilinavausSyote,
  type TilinpaatosDoc,
  type TilinpaatosParams,
  type Toisto,
  type ToistoLaskustaSyote,
  type TositeFilter,
  type TositeSyote,
  type TositeVienti,
  type TuloveroSyote,
  type Tuote,
  type UusiKohdennus,
  type UusiKumppani,
  type UusiLiite,
  type UusiToisto,
  type UusiTuote,
  type VahvistusSyote,
  type Vakioviite,
  type VakioviiteSyote,
  type VanhennusSyote,
  type Verolaskelma,
  type VerolaskelmaParams,
  avaaTilikausi,
  haeAlvErittely,
  haeAlvIlmoitus,
  haeAlvLaskelma,
  haeAsetukset,
  haeAvoimetEnnakot,
  haeBudjetti,
  haeEuMyyntiYhteenveto,
  haeInit,
  haeJaksotukset,
  haeKohdennukset,
  haeKumppanit,
  haeLiite,
  haeLiitteet,
  haePoistolaskelma,
  haeSaldot,
  haeTilikaudet,
  haeToistot,
  haeTosite,
  haeTuotteet,
  haeVakioviitteet,
  haeVerolaskelma,
  kirjaaLaskuluonnos,
  kirjaaMarginaalivero,
  laadiBudjettivertailu,
  laadiKohdennusRaportti,
  laadiRaportti,
  laadiTilinpaatos,
  lisaaLiite,
  listaaLaskuluonnokset,
  listaaMenot,
  listaaMyyntilaskut,
  listaaOstolaskut,
  listaaTositteet,
  listaaTulot,
  listaaViennit,
  luoErantyneetToistot,
  luoMaksumuistutukset,
  luoTilinavaus,
  luoToistoLaskusta,
  muutaTositteenTila,
  paataTilikausi,
  paivitaAsetukset,
  paivitaInit,
  peruVahvistus,
  poistaKohdennus,
  poistaKumppani,
  poistaLiite,
  poistaTili,
  poistaTilikausi,
  poistaToisto,
  poistaTosite,
  poistaTuote,
  poistaVakioviite,
  putTili,
  putTilikausi,
  tallennaAlvTilitys,
  tallennaBudjetti,
  tallennaHyvityslasku,
  tallennaJaksotukset,
  tallennaKohdennus,
  tallennaKumppani,
  tallennaLiite,
  tallennaLiitetiedot,
  tallennaMyyntilasku,
  tallennaOstolasku,
  tallennaPoistot,
  tallennaRyhmalasku,
  tallennaSuoritus,
  tallennaToisto,
  tallennaTosite,
  tallennaTulovero,
  tallennaTuote,
  tallennaVakioviite,
  vahvistaTilinpaatos,
  vanhennaMaksuperusteinenAlv,
} from '@penni/engine';
import type { AsetuksetPatch, KpClient, ViennitFilter } from './KpClient.js';

/** Wall clock for ResourceEnv.aika. Injectable so tests pin it deterministically. */
export type Kello = () => string;

/**
 * Local-first client: drives the pure engine resource handlers against an injected Storage.
 * Zero wire round-trip; returns rich domain types directly.
 */
export class InProcessClient implements KpClient {
  constructor(
    private readonly storage: Storage,
    private readonly kello: Kello = () => new Date().toISOString(),
    private readonly lahde?: string,
  ) {}

  private env(): ResourceEnv {
    return { aika: this.kello(), ...(this.lahde !== undefined ? { lahde: this.lahde } : {}) };
  }

  haeInit(): Promise<InitBundle> {
    return haeInit(this.storage);
  }
  haeTilikaudet(): Promise<Tilikausi[]> {
    return haeTilikaudet(this.storage);
  }
  haeAsetukset(): Promise<Asetukset> {
    return haeAsetukset(this.storage);
  }

  listaaTositteet(filter: TositeFilter): Promise<ListattuTosite[]> {
    return listaaTositteet(this.storage, filter);
  }
  haeTosite(id: number): Promise<StoredTosite | null> {
    return haeTosite(this.storage, id);
  }
  luoTosite(syote: TositeSyote): Promise<StoredTosite> {
    return tallennaTosite(this.storage, syote, this.env());
  }
  tallennaMyyntilasku(syote: MyyntilaskuSyote): Promise<StoredTosite> {
    return tallennaMyyntilasku(this.storage, syote, this.env());
  }
  tallennaRyhmalasku(syote: RyhmalaskuSyote): Promise<StoredTosite[]> {
    return tallennaRyhmalasku(this.storage, syote, this.env());
  }
  listaaMyyntilaskut(suodatin: MyyntilaskuSuodatin): Promise<MyyntilaskuRivi[]> {
    return listaaMyyntilaskut(this.storage, suodatin);
  }
  listaaLaskuluonnokset(): Promise<LaskuluonnosRivi[]> {
    return listaaLaskuluonnokset(this.storage);
  }
  kirjaaLaskuluonnos(id: number, muutokset?: Partial<MyyntilaskuSyote>): Promise<StoredTosite> {
    return kirjaaLaskuluonnos(this.storage, id, this.env(), muutokset);
  }
  luoMaksumuistutukset(syote: MaksumuistutusSyote): Promise<StoredTosite[]> {
    return luoMaksumuistutukset(this.storage, syote, this.env());
  }
  haeAvoimetEnnakot(kumppani: number): Promise<AvoinEnnakko[]> {
    return haeAvoimetEnnakot(this.storage, kumppani);
  }
  tallennaOstolasku(syote: OstolaskuSyote): Promise<StoredTosite> {
    return tallennaOstolasku(this.storage, syote, this.env());
  }
  listaaOstolaskut(suodatin: OstolaskuListQuery): Promise<OstolaskuRivi[]> {
    return listaaOstolaskut(this.storage, suodatin);
  }
  listaaTulot(suodatin: RahavirtaSuodatin): Promise<RahavirtaRivi[]> {
    return listaaTulot(this.storage, suodatin);
  }
  listaaMenot(suodatin: RahavirtaSuodatin): Promise<RahavirtaRivi[]> {
    return listaaMenot(this.storage, suodatin);
  }
  tallennaHyvityslasku(syote: HyvityslaskuSyote): Promise<StoredTosite> {
    return tallennaHyvityslasku(this.storage, syote, this.env());
  }
  tallennaSuoritus(syote: SuoritusSyote): Promise<StoredTosite> {
    return tallennaSuoritus(this.storage, syote, this.env());
  }
  vanhennaMaksuperusteinenAlv(syote: VanhennusSyote): Promise<StoredTosite | null> {
    return vanhennaMaksuperusteinenAlv(this.storage, syote, this.env());
  }
  kirjaaMarginaalivero(params: MarginaaliverolaskelmaParams): Promise<StoredTosite | null> {
    return kirjaaMarginaalivero(this.storage, params, this.env());
  }
  async paataTilikausi(alkaa: IsoDate): Promise<void> {
    await paataTilikausi(this.storage, alkaa);
  }
  async avaaTilikausi(alkaa: IsoDate): Promise<void> {
    await avaaTilikausi(this.storage, alkaa);
  }
  luoTilinavaus(syote: TilinavausSyote): Promise<StoredTosite> {
    return luoTilinavaus(this.storage, syote, this.env());
  }
  haeTilinpaatos(params: TilinpaatosParams): Promise<TilinpaatosDoc> {
    return laadiTilinpaatos(this.storage, this.env(), params);
  }
  tallennaLiitetiedot(syote: LiitetiedotSyote): Promise<void> {
    return tallennaLiitetiedot(this.storage, syote);
  }
  vahvistaTilinpaatos(syote: VahvistusSyote): Promise<void> {
    return vahvistaTilinpaatos(this.storage, syote, this.env());
  }
  peruVahvistus(syote: VahvistusSyote): Promise<void> {
    return peruVahvistus(this.storage, syote);
  }
  haeAlvLaskelma(params: AlvLaskelmaParams): Promise<AlvLaskelmaTulos> {
    return haeAlvLaskelma(this.storage, params);
  }

  haeAlvErittely(params: AlvLaskelmaParams): Promise<AlvErittely> {
    return haeAlvErittely(this.storage, params);
  }
  tallennaAlvTilitys(syote: AlvTilitysSyote): Promise<StoredTosite> {
    return tallennaAlvTilitys(this.storage, syote, this.env());
  }
  haeAlvIlmoitus(params: AlvLaskelmaParams): Promise<AlvIlmoitus> {
    return haeAlvIlmoitus(this.storage, params);
  }
  haeEuMyyntiYhteenveto(params: AlvLaskelmaParams): Promise<EuMyyntiYhteenveto> {
    return haeEuMyyntiYhteenveto(this.storage, params);
  }
  haeVerolaskelma(params: VerolaskelmaParams): Promise<Verolaskelma> {
    return haeVerolaskelma(this.storage, params);
  }
  tallennaTulovero(syote: TuloveroSyote): Promise<StoredTosite> {
    return tallennaTulovero(this.storage, syote, this.env());
  }
  haePoistolaskelma(params: PoistolaskelmaParams): Promise<Poistolaskelma> {
    return haePoistolaskelma(this.storage, params);
  }
  tallennaPoistot(syote: PoistotSyote): Promise<StoredTosite> {
    return tallennaPoistot(this.storage, syote, this.env());
  }
  haeJaksotukset(params: JaksotuksetParams): Promise<Jaksotuslaskelma> {
    return haeJaksotukset(this.storage, params);
  }
  tallennaJaksotukset(syote: JaksotuksetSyote): Promise<StoredTosite> {
    return tallennaJaksotukset(this.storage, syote, this.env());
  }
  paivitaTosite(id: number, syote: TositeSyote): Promise<StoredTosite> {
    return tallennaTosite(this.storage, { ...syote, id }, this.env());
  }
  async muutaTila(id: number, tila: number): Promise<void> {
    await muutaTositteenTila(this.storage, id, tila, this.env());
  }
  poistaTosite(id: number): Promise<void> {
    return poistaTosite(this.storage, id, this.env());
  }
  listaaViennit(filter: ViennitFilter): Promise<TositeVienti[]> {
    return listaaViennit(this.storage, filter);
  }

  haeSaldot(params: SaldotParams): Promise<SaldotTulos> {
    return haeSaldot(this.storage, this.env(), params);
  }

  laadiRaportti(params: RaporttiParams): Promise<RaporttiRivi[]> {
    return laadiRaportti(this.storage, this.env(), params);
  }
  laadiKohdennusRaportti(p: KohdennusRaporttiParams): Promise<KohdennusOsio[]> {
    return laadiKohdennusRaportti(this.storage, this.env(), p);
  }
  laadiBudjettivertailu(p: BudjettivertailuParams): Promise<BudjettivertailuRivi[]> {
    return laadiBudjettivertailu(this.storage, this.env(), p);
  }

  paivitaInit(patch: InitPatch): Promise<void> {
    return paivitaInit(this.storage, patch);
  }
  tallennaTili(numero: number, data: TiliData): Promise<void> {
    return putTili(this.storage, numero, data);
  }
  poistaTili(numero: number, taso?: number): Promise<void> {
    return poistaTili(this.storage, numero, taso);
  }
  tallennaTilikausi(alkaa: IsoDate, kausi: Tilikausi): Promise<void> {
    return putTilikausi(this.storage, alkaa, kausi);
  }
  poistaTilikausi(alkaa: IsoDate): Promise<void> {
    return poistaTilikausi(this.storage, alkaa);
  }
  // The engine handler types its param as Asetukset (Record<string,string>) but treats a null
  // value as delete-key at runtime — mirror the server binding's documented cast.
  paivitaAsetukset(patch: AsetuksetPatch): Promise<void> {
    return paivitaAsetukset(this.storage, patch as unknown as Asetukset);
  }

  haeKumppanit(): Promise<Kumppani[]> {
    return haeKumppanit(this.storage);
  }
  tallennaKumppani(kumppani: UusiKumppani): Promise<Kumppani> {
    return tallennaKumppani(this.storage, kumppani);
  }
  poistaKumppani(id: number): Promise<void> {
    return poistaKumppani(this.storage, id);
  }

  haeKohdennukset(): Promise<KohdennusKaytolla[]> {
    return haeKohdennukset(this.storage);
  }
  tallennaKohdennus(k: UusiKohdennus): Promise<Kohdennus> {
    return tallennaKohdennus(this.storage, k);
  }
  poistaKohdennus(id: number): Promise<void> {
    return poistaKohdennus(this.storage, id);
  }
  haeBudjetti(tilikausi: IsoDate): Promise<BudjettiRivi[]> {
    return haeBudjetti(this.storage, tilikausi);
  }
  tallennaBudjetti(tilikausi: IsoDate, rivit: BudjettiRivi[]): Promise<void> {
    return tallennaBudjetti(this.storage, tilikausi, rivit);
  }

  haeTuotteet(): Promise<Tuote[]> {
    return haeTuotteet(this.storage);
  }
  tallennaTuote(tuote: UusiTuote): Promise<Tuote> {
    return tallennaTuote(this.storage, tuote);
  }
  poistaTuote(id: number): Promise<void> {
    return poistaTuote(this.storage, id);
  }
  haeVakioviitteet(): Promise<Vakioviite[]> {
    return haeVakioviitteet(this.storage);
  }
  tallennaVakioviite(syote: VakioviiteSyote): Promise<Vakioviite> {
    return tallennaVakioviite(this.storage, syote);
  }
  poistaVakioviite(viite: string): Promise<void> {
    return poistaVakioviite(this.storage, viite);
  }
  haeToistot(): Promise<Toisto[]> {
    return haeToistot(this.storage);
  }
  tallennaToisto(toisto: UusiToisto): Promise<Toisto> {
    return tallennaToisto(this.storage, toisto, this.env());
  }
  poistaToisto(id: number): Promise<void> {
    return poistaToisto(this.storage, id);
  }
  luoToistoLaskusta(syote: ToistoLaskustaSyote): Promise<Toisto> {
    return luoToistoLaskusta(this.storage, syote, this.env());
  }
  luoErantyneetToistot(tanaan: string): Promise<ErantyneetToistot> {
    return luoErantyneetToistot(this.storage, tanaan, this.env());
  }

  haeLiitteet(tosite: number): Promise<LiiteMeta[]> {
    return haeLiitteet(this.storage, tosite);
  }
  haeLiite(id: number): Promise<Liite | null> {
    return haeLiite(this.storage, id);
  }
  tallennaLiite(liite: UusiLiite): Promise<LiiteMeta> {
    return tallennaLiite(this.storage, liite, this.env());
  }
  lisaaLiite(liite: UusiLiite): Promise<LiiteMeta> {
    return lisaaLiite(this.storage, liite, this.env());
  }
  poistaLiite(id: number): Promise<void> {
    return poistaLiite(this.storage, id, this.env());
  }
}
