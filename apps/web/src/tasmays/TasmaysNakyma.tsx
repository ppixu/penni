import { useKpClient } from '@/app/KpClientProvider';
import { useInit, useKohdennukset, usePaivitaAsetukset } from '@/app/kysely';
import { Pudotusalue } from '@/components/Pudotusalue';
import { TopBar } from '@/components/shell/TopBar';
import { Button } from '@/components/ui/button';
import { TiliValitsin } from '@/editori/TiliValitsin';
import type { LadattavaLiite } from '@/liitteet/LiitteidenLataus';
import {
  OLETUSSUODATTIMET,
  lueTositeSuodattimet,
  tallennaTositeSuodattimet,
} from '@/tositteet/suodattimet';
import {
  CSV_SARAKKEET_ASETUS,
  type CsvEsikatselu,
  type CsvSarakkeet as CsvSarakejako,
  type Kuittilahde,
  type Tili,
  type TiliotetiedostonValinnat,
  type TiliotteenLahde,
  type TyolistaRivi,
  asetaTiliSamannimisille,
  csvSarakkeetAsetukseksi,
  haeCsvSarakkeet,
  irrotaKuitti,
  kuittiEhdokkaat,
  lataaKartta,
  liitaKuitti,
  lisaaMenotiliSaanto,
  lueTasmaysSaannot,
  muodostaTyolista,
  paivitaRivi,
  samannimiset,
  siirraPaivia,
  tasmayksenPankkitili,
  tasmaysSaannotAsetuksiksi,
  nimi as tilinNimi,
  tyolistanTositeAsetukset,
} from '@penni/engine';
import { type Cents, muotoileEuro, muotoilePvm } from '@penni/euro';
import type { LukuEdistyminen, TasmaysAineisto, TilioteEsikatselu } from '@penni/luku';
import { Link } from '@tanstack/react-router';
import { useMemo, useRef, useState } from 'react';
import { CsvSarakkeet } from './CsvSarakkeet.js';
import { KasinKirjaus } from './KasinKirjaus.js';
import { KuvienLuku } from './KuvienLuku.js';
import { type OmaLiite, RiviPaneeli } from './RiviPaneeli.js';
import { TiliotteenTallennus } from './TiliotteenTallennus.js';
import { siivoaIpcVirhe } from './ipcVirhe.js';
import {
  LAHTEEN_TEKSTI,
  type NaytettavaRivi,
  RYHMAT,
  type Ryhma,
  naytettavaRivi,
  rivinRyhma,
} from './ryhmat.js';
import { annaTasmaysSilta, onkoTasmaysSilta } from './silta.js';
import { type KirjausTulos, useKirjaaRivit } from './useKirjaaRivit.js';
import { useKuvakuitit } from './useKuvakuitit.js';

const VAIHEEN_NIMI: Record<LukuEdistyminen['vaihe'], string> = {
  tiliote: 'Tiliote',
  kuitit: 'Kuitit',
};

/** Tiliotetiedoston muoto yhteenvetorivillä. */
const LAHTEEN_NIMI: Record<TiliotteenLahde, string> = {
  pdf: 'PDF',
  camt053: 'camt.053',
  camt054: 'camt.054',
  tito: 'TITO',
  csv: 'CSV',
};

/** Viimeksi luetun CSV:n esikatselu ja sillä käytetty sarakejako. */
interface LuettuCsv {
  esikatselu: CsvEsikatselu;
  sarakkeet: CsvSarakejako;
}

/** Sillan heittämä virhe näytettäväksi ilman Electronin IPC-etuliitettä. */
function virheteksti(e: unknown): string {
  return siivoaIpcVirhe(e instanceof Error ? e.message : String(e));
}

/** Ryhmät joita ei voi piilottaa: nimitäsmäys ja puuttuva kuitti vaativat aina huomion. */
const AINA_AUKI: ReadonlySet<Ryhma> = new Set(['nimitasmays', 'kuittiPuuttuu']);

const RYHMAN_OTSIKKO_LUOKKA =
  'text-[11px] font-semibold uppercase tracking-[0.5px] text-[var(--text-subtle)]';

/** Kopio ilman annettuja avaimia (valmiin rivin omat liitteet pois muistista). */
function poistaAvaimet<T>(
  kartta: Record<string, T>,
  avaimet: readonly string[],
): Record<string, T> {
  const uusi = { ...kartta };
  for (const a of avaimet) delete uusi[a];
  return uusi;
}

/** Tiedoston perusnimi polusta näyttöä varten. */
function perusnimi(polku: string): string {
  return polku.split('/').pop() || polku;
}

/**
 * Vain luettava lisätietoryhmä: kuitit joille ei löytynyt pankkitapahtumaa (näin puuttuva
 * tiliotesivu paljastuu) ja kuitit jotka jäivät kokonaan lukematta. Ei valintaa eikä
 * kirjausta — nämä eivät ole työlistan rivejä vaan kertovat aineiston aukoista. Tyhjä
 * ryhmä jätetään renderöimättä, ettei työlistan alle jää kohinaa.
 */
function TietoRyhma({
  otsikko,
  rivit,
}: {
  otsikko: string;
  rivit: readonly string[];
}): React.ReactElement | null {
  const [auki, setAuki] = useState(false);
  if (rivit.length === 0) return null;
  return (
    <div className="mb-5">
      <div className="mb-2 flex items-center gap-2">
        <h3 className={RYHMAN_OTSIKKO_LUOKKA}>
          {otsikko} ({rivit.length})
        </h3>
        <button
          type="button"
          onClick={() => setAuki((edellinen) => !edellinen)}
          className="text-[11px] text-[var(--accent)] underline"
        >
          {auki ? 'Piilota' : 'Näytä'}
        </button>
      </div>
      {auki && (
        <ul className="flex flex-col gap-[2px]">
          {rivit.map((teksti) => (
            <li key={teksti} className="px-2 text-[12.5px] text-[var(--text-muted)]">
              {teksti}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Tyhjä näkymä: samat valinnat kuin yläpalkissa, mutta selityksen vieressä. Näytetään, kunnes
 * tiliote on luettu; sen jälkeen valinnat siirtyvät työlistan yläpuolelle.
 */
function Aloitus({
  tiliote,
  kuitit,
  pankkitili,
  tila,
}: {
  tiliote: React.ReactNode;
  kuitit: React.ReactNode;
  pankkitili: React.ReactNode;
  tila: React.ReactNode;
}): React.ReactElement {
  const kohta = 'grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-3 py-5 puhelin:grid-cols-1';
  const teksti = 'mt-1 text-[13px] text-[var(--text-muted)]';
  return (
    <div className="max-w-[640px]">
      <div className={kohta}>
        <div>
          <h3 className="text-[15px] font-semibold">Tiliote</h3>
          <p className={teksti}>
            Lataa kuukauden tiliote verkkopankista. PDF, camt-XML, TITO ja CSV käyvät.
          </p>
        </div>
        {tiliote}
      </div>
      <div className={`${kohta} border-t border-[var(--border)]`}>
        <div>
          <h3 className="text-[15px] font-semibold">
            Kuitit <span className="font-normal text-[var(--text-subtle)]">(valinnainen)</span>
          </h3>
          <p className={teksti}>
            Kansio, jossa kuukauden kuitit ja tallennetut sähköpostit (.eml) ovat. Penni etsii
            jokaiselle ostolle oman kuitin.
          </p>
        </div>
        {kuitit}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] py-4">
        {pankkitili}
        {tila}
      </div>
      <p className="text-[13px] text-[var(--text-muted)]">
        Penni ehdottaa tilit ja tekee ostoista luonnokset. Kirjanpitoon ne menevät vasta, kun
        hyväksyt ne.
      </p>
    </div>
  );
}

const POLKU = 'text-[12px] text-[var(--text-subtle)]';

function Merkki({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <span className={ok ? 'text-[var(--positive)]' : 'text-[var(--danger)]'}>
      {ok ? '✓' : '✗'} {children}
    </span>
  );
}

/**
 * Luetun tiliotteen yhteenveto: tiedostomuoto (CSV:lle tunnistettu pankki), kausi — tiedoston
 * ilmoittama tai tapahtumista päätelty — ja tapahtumien määrä, kuukausitiliotteelle lisäksi
 * alku- ja loppusaldo sekä kaksi täsmäytystä —
 * tapahtumien summa = loppusaldo − alkusaldo (poiminta on täydellinen) ja tiliotteen
 * alkusaldo = kirjanpidon pankkitilin saldo kautta edeltävänä päivänä (edelliset kaudet
 * on kirjattu). Tapahtumat-viennillä ei ole saldoja, jolloin näytetään vain kausi.
 */
function TilioteYhteenveto({
  tiliote,
  kirjanpidonAlkusaldo,
  pankki,
  onVaihdaSarakkeet,
}: {
  tiliote: TasmaysAineisto['tiliote'];
  kirjanpidonAlkusaldo: Cents | undefined;
  /** CSV:n tunnistettu pankki. */
  pankki?: string | undefined;
  /** CSV:lle: avaa sarakejaon uudelleen. */
  onVaihdaSarakkeet?: (() => void) | undefined;
}): React.ReactElement | null {
  const { kausi, alkusaldo, loppusaldo, tapahtumat, lahde } = tiliote;
  if (!kausi && alkusaldo === undefined && !lahde) return null;
  const summa = tapahtumat.reduce((s, t) => s + t.maara, 0);
  const kuvaus = [
    lahde && LAHTEEN_NIMI[lahde],
    lahde === 'csv' && pankki,
    kausi &&
      `${tiliote.kausiPaatelty ? 'Tapahtumat' : 'Kausi'} ${muotoilePvm(kausi.alkaa)}–${muotoilePvm(kausi.loppuu)}`,
    `${tapahtumat.length} tapahtumaa`,
  ].filter(Boolean);
  return (
    <section
      aria-label="tiliotteen saldot"
      className="flex flex-wrap items-baseline gap-x-5 gap-y-1 border-b border-[var(--border)] px-[22px] py-2 text-[12.5px]"
    >
      <span className="text-[var(--text-muted)]">{kuvaus.join(' · ')}</span>
      {onVaihdaSarakkeet && (
        <button
          type="button"
          onClick={onVaihdaSarakkeet}
          className="text-[11px] text-[var(--accent)] underline"
        >
          Vaihda sarakkeet
        </button>
      )}
      {alkusaldo !== undefined && loppusaldo !== undefined && (
        <>
          <span className="tabular-nums">
            Alkusaldo {muotoileEuro(alkusaldo)} · Loppusaldo {muotoileEuro(loppusaldo)}
          </span>
          <Merkki ok={summa === loppusaldo - alkusaldo}>
            {summa === loppusaldo - alkusaldo
              ? 'tapahtumat täsmäävät saldoihin'
              : `tapahtumat eivät täsmää saldoihin (erotus ${muotoileEuro((loppusaldo - alkusaldo - summa) as Cents)})`}
          </Merkki>
          {kausi && kirjanpidonAlkusaldo !== undefined && (
            <Merkki ok={kirjanpidonAlkusaldo === alkusaldo}>
              {kirjanpidonAlkusaldo === alkusaldo
                ? `kirjanpidon saldo ${muotoilePvm(siirraPaivia(kausi.alkaa, -1))} täsmää`
                : `kirjanpidon saldo ${muotoilePvm(siirraPaivia(kausi.alkaa, -1))} ${muotoileEuro(kirjanpidonAlkusaldo)} (erotus ${muotoileEuro((alkusaldo - kirjanpidonAlkusaldo) as Cents)})`}
            </Merkki>
          )}
        </>
      )}
    </section>
  );
}

/**
 * Julkinen näkymä: pelkkä työpöytäsillan tarkistus, ei yhtään hookia. `TasmaysSisalto`
 * (kaikki hookit — useKpClient, useInit, useState, ...) mountataan vain kun silta on
 * olemassa, joten selaimessa (ei sisältöä) mikään hook ei koskaan yritä lukea puuttuvaa
 * KpClientProvider/QueryClientProvider-kontekstia. Ehto ei myöskään riko Hooks-sääntöä,
 * koska TasmaysNakyma itse ei kutsu yhtään hookia kummallakaan polulla.
 */
export function TasmaysNakyma(): React.ReactElement {
  if (!onkoTasmaysSilta()) {
    return <p>Tiliotteen tuonti on käytettävissä vain työpöytäsovelluksessa.</p>;
  }
  return <TasmaysSisalto />;
}

/** Rivin kirjaustili ja sen lähde; ilman todellista ehdotusta pyyntö valita tili. */
function RivinTili({ rivi, chart }: { rivi: NaytettavaRivi; chart: readonly Tili[] }) {
  if (rivi.tili === undefined)
    return <span className="w-[230px] shrink-0 text-[var(--warning)]">Valitse tili</span>;
  const tili = chart.find((t) => t.numero === rivi.tili);
  const teksti = tili ? `${tili.numero} ${tilinNimi(tili)}` : String(rivi.tili);
  return (
    <span className="flex w-[230px] shrink-0 items-baseline gap-2">
      <span className="truncate" title={teksti}>
        {teksti}
      </span>
      {rivi.tilinLahde && (
        <span className="shrink-0 text-[11px] text-[var(--text-subtle)]">
          {LAHTEEN_TEKSTI[rivi.tilinLahde]}
        </span>
      )}
    </span>
  );
}

function TasmaysSisalto(): React.ReactElement {
  const client = useKpClient();
  const { data: init } = useInit();
  // Meno- ja tulorivit saavat tilinsä oletuskohdennuksen (TositeAsetukset.kohdennukset).
  const { data: kohdennukset } = useKohdennukset();
  const paivitaAsetukset = usePaivitaAsetukset();
  const { kirjaa, kaynnissa } = useKirjaaRivit();

  const [tiliotePolku, setTiliotePolku] = useState<string | null>(null);
  const [kuittikansioPolku, setKuittikansioPolku] = useState<string | null>(null);
  const [pankkitiliValittu, setPankkitiliValittu] = useState<number | undefined>(undefined);
  const [aineisto, setAineisto] = useState<TasmaysAineisto | null>(null);
  const [rivit, setRivit] = useState<TyolistaRivi[]>([]);
  const [kuititIlmanTapahtumaa, setKuititIlmanTapahtumaa] = useState<Kuittilahde[]>([]);
  const [valittuAvain, setValittuAvain] = useState<string | null>(null);
  const [edistyminen, setEdistyminen] = useState<LukuEdistyminen | null>(null);
  const [virhe, setVirhe] = useState<string | null>(null);
  const [tulokset, setTulokset] = useState<KirjausTulos[]>([]);
  /** Viimeksi luotujen luonnosten määrä vahvistusriville; null = ei vielä luotu. */
  const [luotuja, setLuotuja] = useState<number | null>(null);
  const [avoimet, setAvoimet] = useState<ReadonlySet<Ryhma>>(new Set());
  const [lukemassa, setLukemassa] = useState(false);
  const [kirjanpidonAlkusaldo, setKirjanpidonAlkusaldo] = useState<Cents | undefined>(undefined);
  /** Käyttäjän riveille lisäämät tiedostot rivin avaimella (tallennetaan kirjauksessa). */
  const [omatLiitteet, setOmatLiitteet] = useState<Record<string, OmaLiite[]>>({});
  const seuraavaLiiteId = useRef(1);
  /** Käsin editorissa kirjattava rivi; näkymä vaihtuu editoriin ja tila säilyy taustalla. */
  const [kasinAvain, setKasinAvain] = useState<string | null>(null);
  /** Luetun CSV:n sarakejako: kuittikansion uudelleenluku ja "Vaihda sarakkeet" käyttävät sitä. */
  const [luettuCsv, setLuettuCsv] = useState<LuettuCsv | null>(null);
  /** Avoin sarakejako: tiedosto odottaa, että käyttäjä vahvistaa sarakkeiden roolit. */
  const [sarakejako, setSarakejako] = useState<{
    polku: string;
    esikatselu: CsvEsikatselu;
    alku: CsvSarakejako;
  } | null>(null);
  /**
   * Vanhentuneen tuloksen vartijat: `valintaNro` kasvaa jokaisesta tiedoston valinnasta,
   * `lukuNro` jokaisesta luvusta. Hitaan aiemman esikatselun tai luvun tulos hylätään, jos
   * uudempi on jo alkanut — muuten väärän tiliotteen rivit päätyisivät oikean nimen alle.
   */
  const valintaNro = useRef(0);
  const lukuNro = useRef(0);

  const chart = useMemo<Tili[]>(() => (init ? lataaKartta(init.tilit) : []), [init]);
  const saannot = useMemo(
    () =>
      init
        ? lueTasmaysSaannot(init.asetukset)
        : {
            menotiliSaannot: [],
            vendorAliakset: [],
            omistajanNimet: [],
            omistajanNimetTallennettu: false,
          },
    [init],
  );
  const pankkitiliOletus = useMemo(
    () => (init ? tasmayksenPankkitili(init.asetukset, chart) : undefined),
    [init, chart],
  );
  const pankkitili = pankkitiliValittu ?? pankkitiliOletus;

  /**
   * Rivit tileineen: `rivit` pitää käyttäjän valinnat, ja myyjäsäännön tili ratkaistaan
   * tässä, joten se seuraa kuitin liittämistä ja juuri tallennettua sääntöä.
   */
  const naytettavat = useMemo(
    () => rivit.map((r) => naytettavaRivi(r, saannot.menotiliSaannot)),
    [rivit, saannot],
  );

  const kuvat = useKuvakuitit({
    tyolista: { rivit, kuitit: kuititIlmanTapahtumaa },
    asetukset: saannot,
    // Luonnosten luonti ja käsinkirjaus käyttävät riviä sellaisena kuin se oli alkaessaan.
    tauko: kaynnissa || kasinAvain !== null,
    onTaydennetty: (uusi) => {
      setRivit(uusi.rivit);
      setKuititIlmanTapahtumaa(uusi.kuitit);
      avaaTilittomat(uusi.rivit.filter((r) => !rivit.includes(r)));
    },
  });

  const ryhmitellyt = useMemo(() => {
    const kartta = new Map<Ryhma, NaytettavaRivi[]>();
    for (const { ryhma } of RYHMAT) kartta.set(ryhma, []);
    for (const rivi of naytettavat) kartta.get(rivinRyhma(rivi))?.push(rivi);
    for (const lista of kartta.values()) {
      lista.sort((a, b) =>
        a.tapahtuma.pvm < b.tapahtuma.pvm ? -1 : a.tapahtuma.pvm > b.tapahtuma.pvm ? 1 : 0,
      );
    }
    return kartta;
  }, [naytettavat]);

  const valittuRivi = naytettavat.find((r) => r.avain === valittuAvain);
  /** Rivistä on tehty tosite tällä käynnillä: sitä ei voi valita uudelleen. */
  const onTehty = (avain: string) => tulokset.some((t) => t.avain === avain && t.ok);

  /**
   * Rakentaa työlistan luetusta aineistosta moottorin `muodostaTyolista`-polulla (sama kuin
   * CLI:n `tiliote`-komennossa): jo kirjatut rivit (luonnokset mukaan lukien, jottei osittain
   * kirjattua erää ehdoteta kahteen kertaan), kirjaushistorian ehdotukset ja kuukausitiliotteen
   * alkusaldon vertailu kirjanpitoon.
   */
  async function paivitaTyolista(
    a: TasmaysAineisto,
    pankkitiliArvo: number | undefined,
    nro: number,
  ) {
    if (pankkitiliArvo === undefined) {
      setVirhe('Valitse pankkitili ennen täsmäytystä.');
      return;
    }
    const tulos = await muodostaTyolista(client, a.tiliote, a.kuitit, {
      pankkitili: pankkitiliArvo,
      chart,
      saannot,
      asetukset: init?.asetukset ?? {},
    });
    if (nro !== lukuNro.current) return;
    setRivit(tulos.rivit);
    setTulokset([]);
    setLuotuja(null);
    avaaTilittomat(tulos.rivit);
    setKuititIlmanTapahtumaa(tulos.kuititIlmanTapahtumaa);
    setKirjanpidonAlkusaldo(tulos.kirjanpidonAlkusaldo);
  }

  /**
   * Lukee aineiston ja rakentaa työlistan. true vain, kun luku onnistui ja on yhä uusin;
   * vanhentunut luku ei koske tilaan lainkaan.
   */
  async function lueJaTasmaa(
    tiliotePolkuArvo: string,
    kuittikansioArvo: string | null,
    valinnat: TiliotetiedostonValinnat | undefined,
  ): Promise<boolean> {
    const nro = ++lukuNro.current;
    const ajantasainen = () => nro === lukuNro.current;
    setVirhe(null);
    setAineisto(null);
    setRivit([]);
    setKuititIlmanTapahtumaa([]);
    setKirjanpidonAlkusaldo(undefined);
    setTulokset([]);
    setLuotuja(null);
    setValittuAvain(null);
    setOmatLiitteet({});
    kuvat.peru();
    setLukemassa(true);
    try {
      const luettu = await annaTasmaysSilta().lueAineisto(
        tiliotePolkuArvo,
        kuittikansioArvo,
        (e) => {
          if (ajantasainen()) setEdistyminen(e);
        },
        valinnat,
      );
      if (!ajantasainen()) return false;
      setAineisto(luettu);
      await paivitaTyolista(luettu, pankkitili, nro);
      if (ajantasainen()) kuvat.aloita(luettu.lukematta);
      return ajantasainen();
    } catch (e) {
      if (ajantasainen()) setVirhe(virheteksti(e));
      return false;
    } finally {
      if (ajantasainen()) {
        setEdistyminen(null);
        setLukemassa(false);
      }
    }
  }

  /**
   * Lukee valitun tiliotteen heti — kuittikansio on valinnainen, ja kansion valinta täsmää
   * uudelleen. CSV:n sarakejako muistetaan uudelleenlukua ja "Vaihda sarakkeet" -linkkiä varten.
   */
  async function lueTiliote(polku: string, csv?: LuettuCsv): Promise<boolean> {
    setTiliotePolku(polku);
    setLuettuCsv(csv ?? null);
    setSarakejako(null);
    return lueJaTasmaa(polku, kuittikansioPolku, csv ? { csvSarakkeet: csv.sarakkeet } : undefined);
  }

  /**
   * Valitun tiedoston esikatselu ratkaisee, miten se luetaan: CSV:lle kirjaan tallennettu
   * sarakejako, sitten tunnistetun pankin profiili, muuten käyttäjä valitsee sarakkeet.
   * Esikatselun virhe (väärä tiedosto) ei koske aiemmin luettuun työlistaan. `nro` on
   * valinnan järjestysnumero: uudemman valinnan jälkeen valmistuva esikatselu hylätään.
   */
  async function kasittelePolku(polku: string, nro = ++valintaNro.current) {
    setVirhe(null);
    let esikatselu: TilioteEsikatselu;
    try {
      esikatselu = await annaTasmaysSilta().esikatseleTiliote(polku);
    } catch (e) {
      if (nro === valintaNro.current) setVirhe(virheteksti(e));
      return;
    }
    if (nro !== valintaNro.current) return;
    const csv = esikatselu.csv;
    if (esikatselu.lahde !== 'csv' || !csv) {
      await lueTiliote(polku);
      return;
    }
    const tallennettu = init ? haeCsvSarakkeet(init.asetukset, csv.avain) : undefined;
    if (tallennettu) await lueTiliote(polku, { esikatselu: csv, sarakkeet: tallennettu });
    else if (csv.pankki) await lueTiliote(polku, { esikatselu: csv, sarakkeet: csv.ehdotus });
    else setSarakejako({ polku, esikatselu: csv, alku: csv.ehdotus });
  }

  /**
   * Vahvistettu sarakejako luetaan, ja vasta onnistunut luku muistetaan kirjaan otsikkorivin
   * mukaan: rivillä 30 kaatuva jako ei saa korvata toimivaa tallennettua jakoa.
   */
  async function vahvistaSarakkeet(sarakkeet: CsvSarakejako) {
    if (!sarakejako) return;
    const { polku, esikatselu } = sarakejako;
    const asetukset = init?.asetukset;
    const onnistui = await lueTiliote(polku, { esikatselu, sarakkeet });
    if (onnistui && asetukset)
      await paivitaAsetukset.tallenna({
        [CSV_SARAKKEET_ASETUS]: csvSarakkeetAsetukseksi(asetukset, esikatselu.avain, sarakkeet),
      });
  }

  /** Avaa sarakejaon uudelleen viimeksi luetulle (tai luettavaksi yritetylle) CSV:lle. */
  const avaaSarakejako =
    luettuCsv && tiliotePolku !== null
      ? () =>
          setSarakejako({
            polku: tiliotePolku,
            esikatselu: luettuCsv.esikatselu,
            alku: luettuCsv.sarakkeet,
          })
      : undefined;

  /** Kirjan asetukset (tallennetut sarakejaot) ja pankkitili tarvitaan ennen ensimmäistä lukua. */
  function kirjaLadattu(): boolean {
    if (init) return true;
    setVirhe('Kirjanpito latautuu vielä. Valitse tiliote hetken kuluttua uudelleen.');
    return false;
  }

  /** Vanhan työpöytäversion natiivi tiedostodialogi. */
  async function valitseTiliotePolku() {
    setVirhe(null);
    try {
      const polku = await annaTasmaysSilta().valitseTiliote();
      if (polku === null || !kirjaLadattu()) return;
      await kasittelePolku(polku);
    } catch (e) {
      setVirhe(virheteksti(e));
    }
  }

  /** Pudotettu tai valittu tiedosto: pääprosessi antaa sen polun (ja sallii sen lukemisen). */
  async function valitseTiliotetiedosto(tiedostot: readonly File[]) {
    const [tiedosto] = tiedostot;
    const silta = annaTasmaysSilta();
    if (!tiedosto || !silta.tiliotePolku || !kirjaLadattu()) return;
    setVirhe(null);
    const nro = ++valintaNro.current;
    try {
      const polku = await silta.tiliotePolku(tiedosto);
      if (nro === valintaNro.current) await kasittelePolku(polku, nro);
    } catch (e) {
      if (nro === valintaNro.current) setVirhe(virheteksti(e));
    }
  }

  async function valitseKuittikansioPolku() {
    setVirhe(null);
    try {
      const polku = await annaTasmaysSilta().valitseKuittikansio();
      if (polku === null) return;
      setKuittikansioPolku(polku);
      // Avoin sarakejako lukee tiedoston vahvistettaessa, jolloin kansio on jo mukana.
      if (tiliotePolku !== null && !sarakejako)
        await lueJaTasmaa(
          tiliotePolku,
          polku,
          luettuCsv ? { csvSarakkeet: luettuCsv.sarakkeet } : undefined,
        );
    } catch (e) {
      setVirhe(virheteksti(e));
    }
  }

  function valitsePankkitili(numero: number) {
    setPankkitiliValittu(numero);
    if (aineisto) void paivitaTyolista(aineisto, numero, lukuNro.current);
  }

  function togglaaRyhma(ryhma: Ryhma) {
    setAvoimet((edelliset) => {
      const uudet = new Set(edelliset);
      if (uudet.has(ryhma)) uudet.delete(ryhma);
      else uudet.add(ryhma);
      return uudet;
    });
  }

  function avaaRyhmat(ryhmat: readonly Ryhma[]) {
    setAvoimet((edelliset) => new Set([...edelliset, ...ryhmat]));
  }

  /** Valmiit ovat oletuksena kasassa, mutta tilin valintaa odottava rivi ei saa jäädä piiloon. */
  function avaaTilittomat(tarkistettavat: readonly TyolistaRivi[]) {
    if (
      tarkistettavat.some(
        (r) => r.tila === 'valmis' && naytettavaRivi(r, saannot.menotiliSaannot).tili === undefined,
      )
    )
      avaaRyhmat(['valmis']);
  }

  /**
   * Tallentaa myyjäkohtaisen menotilisäännön. Palauttaa onnistumisen paneelille, joka peruu
   * valintaruudun jos tallennus kaatui — hookin `virheviesti` näytetään lisäksi ylhäällä,
   * ettei käyttäjä jää luulemaan sääntöä tallennetuksi.
   */
  async function tallennaSaanto(hae: string, tili: number): Promise<boolean> {
    return paivitaAsetukset.tallenna(
      tasmaysSaannotAsetuksiksi(lisaaMenotiliSaanto(saannot, hae, tili)),
    );
  }

  /** Tekee valituista riveistä luonnokset täsmälleen riveillä näkyville tileille. */
  async function luoLuonnokset() {
    const valitut = naytettavat.filter((r) => r.valittu);
    if (valitut.length === 0) return;
    const tositeAsetukset = {
      ...tyolistanTositeAsetukset(pankkitili, saannot),
      ...(kohdennukset ? { kohdennukset } : {}),
    };
    setLuotuja(null);
    const tulos = await kirjaa(valitut, chart, tositeAsetukset, omatLiitteet);
    const kasitellyt = new Set(tulos.map((t) => t.avain));
    const luodut = tulos.filter((t) => t.ok);
    // Aiempien erien tulokset säilyvät: niiden rivejä ei saa voida valita uudelleen.
    setTulokset((nyt) => [...nyt.filter((t) => !kasitellyt.has(t.avain)), ...tulos]);
    setRivit((nyt) =>
      luodut.reduce(
        (rivitNyt, t) =>
          paivitaRivi(rivitNyt, t.avain, {
            tila: 'joKirjattu',
            valittu: false,
            kirjattuLuonnos: true,
            ...(t.tositeId !== undefined ? { kirjattuTosite: t.tositeId } : {}),
          }),
        nyt,
      ),
    );
    setOmatLiitteet((omat) =>
      poistaAvaimet(
        omat,
        luodut.map((t) => t.avain),
      ),
    );
    setLuotuja(luodut.length);
    // Virhe tai varoitus näkyy rivillä, joten sen ryhmä avataan.
    avaaRyhmat(
      tulos.flatMap((t) => {
        if (t.ok) return t.varoitus ? ['luonnos' as const] : [];
        const rivi = valitut.find((r) => r.avain === t.avain);
        return rivi ? [rivinRyhma(rivi)] : [];
      }),
    );
  }

  /**
   * Tilin valinta riville. Rivi, jolta tili puuttui, tulee samalla valituksi; muuten valinta
   * pysyy. Jo kirjattuun täsmäävää riviä ei valita automaattisesti, ettei synny kaksoiskappaletta.
   */
  function valitseTili(rivi: NaytettavaRivi, tili: number) {
    const valitaan = rivi.tili === undefined && rivi.tila !== 'joKirjattu';
    setRivit((nyt) =>
      paivitaRivi(nyt, rivi.avain, { tili, ...(valitaan ? { valittu: true } : {}) }),
    );
  }

  /** Kopioi rivin näytetyn tilin samannimisille; muut rivit (ja lähderivi) säilyvät. */
  function samaTiliSamannimisille(avain: string) {
    const kohteet = new Set(samannimiset(naytettavat, avain).map((r) => r.avain));
    const uudet = new Map(
      asetaTiliSamannimisille(naytettavat, avain)
        .filter((r) => kohteet.has(r.avain))
        .map((r) => [r.avain, r]),
    );
    setRivit((nyt) => nyt.map((r) => uudet.get(r.avain) ?? r));
  }

  /** Liittää tapahtumaan liittämättömän kuitin riville (kuitti siirtyy pois liittämättömistä). */
  function liitaRivilleKuitti(avain: string, tiedosto: string) {
    const tulos = liitaKuitti(rivit, kuititIlmanTapahtumaa, avain, tiedosto);
    setRivit(tulos.rivit);
    setKuititIlmanTapahtumaa(tulos.kuitit);
  }

  /** Irrottaa rivin kuitin; omien tiedostojen kanssa rivi pysyy valmiina. */
  function irrotaRiviltaKuitti(avain: string) {
    const tulos = irrotaKuitti(rivit, kuititIlmanTapahtumaa, avain);
    setRivit(
      (omatLiitteet[avain]?.length ?? 0) > 0
        ? paivitaRivi(tulos.rivit, avain, { tila: 'valmis' })
        : tulos.rivit,
    );
    setKuititIlmanTapahtumaa(tulos.kuitit);
  }

  /** Koneelta lisätty tiedosto korvaa puuttuvan kuitin: rivi siirtyy valmiiksi. */
  async function lisaaOmaLiite(avain: string, liite: LadattavaLiite) {
    const id = seuraavaLiiteId.current++;
    setOmatLiitteet((omat) => ({ ...omat, [avain]: [...(omat[avain] ?? []), { ...liite, id }] }));
    setRivit((nyt) =>
      paivitaRivi(
        nyt,
        avain,
        nyt.find((r) => r.avain === avain)?.tila === 'kuittiPuuttuu'
          ? { tila: 'valmis', valittu: true }
          : {},
      ),
    );
  }

  /** Viimeisen oman tiedoston poisto palauttaa kuitittoman rivin "kuitti puuttuu" -tilaan. */
  function poistaOmaLiite(avain: string, id: number) {
    const jaljella = (omatLiitteet[avain] ?? []).filter((l) => l.id !== id);
    setOmatLiitteet((omat) => ({ ...omat, [avain]: jaljella }));
    const rivi = rivit.find((r) => r.avain === avain);
    if (jaljella.length === 0 && rivi && !rivi.kuitti && rivi.tila === 'valmis')
      setRivit(paivitaRivi(rivit, avain, { tila: 'kuittiPuuttuu' }));
  }

  const valitutMaara = naytettavat.filter((r) => r.valittu).length;
  // Omistajan siirrot eivät kuulu määrään: niistä ei tehdä luonnoksia ilman eri valintaa.
  const ilmanTilia = naytettavat.filter(
    (r) => r.tili === undefined && r.tila !== 'joKirjattu' && r.tila !== 'omaPaaoma',
  ).length;
  const kasinRivi = naytettavat.find((r) => r.avain === kasinAvain);

  if (kasinRivi)
    return (
      <KasinKirjaus
        rivi={kasinRivi}
        chart={chart}
        asetukset={{
          ...tyolistanTositeAsetukset(pankkitili, saannot),
          ...(kohdennukset ? { kohdennukset } : {}),
        }}
        pankkitili={pankkitili}
        omatLiitteet={omatLiitteet[kasinRivi.avain] ?? []}
        onTakaisin={() => setKasinAvain(null)}
        onKirjattu={(tallennettu, varoitus) => {
          setRivit((nyt) =>
            paivitaRivi(nyt, kasinRivi.avain, {
              tila: 'joKirjattu',
              valittu: false,
              kirjattuTosite: tallennettu.id,
              kirjattuLuonnos: false,
            }),
          );
          setOmatLiitteet((omat) => poistaAvaimet(omat, [kasinRivi.avain]));
          setTulokset((nyt) => [
            ...nyt.filter((t) => t.avain !== kasinRivi.avain),
            {
              avain: kasinRivi.avain,
              ok: true,
              tositeId: tallennettu.id,
              ...(varoitus ? { varoitus } : {}),
            },
          ]);
          setKasinAvain(null);
        }}
      />
    );

  // Ennen ensimmäistä luettua tiliotetta näkyvät vain valinnat selityksineen.
  const alussa = !aineisto && !sarakejako && rivit.length === 0;
  const tiliotevalinta =
    typeof annaTasmaysSilta().tiliotePolku === 'function' ? (
      <Pudotusalue
        otsikko="Tiliote"
        ohje="PDF, camt.053/054 (XML), TITO tai CSV. Pudota tiedosto tähän tai valitse."
        monta={false}
        onValitse={(tiedostot) => void valitseTiliotetiedosto(tiedostot)}
        className="max-w-[340px]"
      />
    ) : (
      <Button
        variant={alussa ? undefined : 'sec'}
        type="button"
        onClick={() => void valitseTiliotePolku()}
      >
        Valitse tiliote
      </Button>
    );
  const kuittivalinta = (
    <Button variant="sec" type="button" onClick={() => void valitseKuittikansioPolku()}>
      Valitse kuittikansio
    </Button>
  );
  const pankkitilivalinta = (
    <div className="flex items-center gap-2 text-[12px] text-[var(--text-muted)]">
      Pankkitili
      <TiliValitsin
        tilit={chart}
        arvo={pankkitili}
        ariaLabel="Pankkitili"
        onValitse={valitsePankkitili}
      />
    </div>
  );
  const luvunTila = edistyminen ? (
    <output className={POLKU}>
      {VAIHEEN_NIMI[edistyminen.vaihe]}: {edistyminen.valmiina} / {edistyminen.yhteensa}
    </output>
  ) : lukemassa ? (
    <output className={POLKU}>Luetaan…</output>
  ) : null;

  return (
    <>
      <TopBar otsikko="Tuo tiliote" alaotsikko={init?.asetukset.Nimi} />
      <section aria-label="tasmays-sivu" className="flex flex-1 flex-col overflow-hidden">
        {!alussa && (
          <div className="flex flex-wrap items-center gap-3 border-b border-[var(--border)] px-[22px] py-4">
            {tiliotevalinta}
            {tiliotePolku && <span className={POLKU}>{tiliotePolku}</span>}
            {kuittivalinta}
            {kuittikansioPolku && <span className={POLKU}>{kuittikansioPolku}</span>}
            {pankkitilivalinta}
            {luvunTila}
          </div>
        )}

        {(virhe ?? paivitaAsetukset.virheviesti) && (
          <div className="flex items-baseline gap-3 px-[22px] py-2">
            <p role="alert" className="text-[12.5px] text-[var(--danger)]">
              {virhe ?? paivitaAsetukset.virheviesti}
            </p>
            {/* Kaatunut CSV-luku: ilman aineistoa yhteenvedon linkkiä ei ole, joten sarakejaon
                korjaus tarjotaan virheen vierestä. */}
            {virhe && !aineisto && !sarakejako && !lukemassa && avaaSarakejako && (
              <button
                type="button"
                onClick={avaaSarakejako}
                className="text-[11px] text-[var(--accent)] underline"
              >
                Vaihda sarakkeet
              </button>
            )}
          </div>
        )}

        {aineisto && !sarakejako && (
          <TilioteYhteenveto
            tiliote={aineisto.tiliote}
            kirjanpidonAlkusaldo={kirjanpidonAlkusaldo}
            pankki={luettuCsv?.esikatselu.pankki}
            onVaihdaSarakkeet={avaaSarakejako}
          />
        )}
        {/* Vain tiedoston ilmoittama kausi: tapahtumista päätelty kausi (CSV, camt.054) ei
            saa tehdä Tiliote-tositetta, joka myöhemmin peittäisi oikean kuukausitiliotteen. */}
        {aineisto?.tiliote.kausi &&
          !aineisto.tiliote.kausiPaatelty &&
          !sarakejako &&
          pankkitili !== undefined && (
            <TiliotteenTallennus tiliote={aineisto.tiliote} pankkitili={pankkitili} />
          )}

        {!sarakejako && <KuvienLuku tila={kuvat.tila} onJatka={kuvat.jatka} />}

        {rivit.length > 0 && !sarakejako && (
          <div className="flex flex-wrap gap-[6px] px-[22px] py-2">
            {RYHMAT.map((r) => (
              <span
                key={r.ryhma}
                className="rounded-full bg-[var(--track)] px-2 py-[2px] text-[11px] text-[var(--text-muted)]"
              >
                {r.otsikko}: {(ryhmitellyt.get(r.ryhma) ?? []).length}
              </span>
            ))}
          </div>
        )}

        <div className="flex flex-1 overflow-hidden puhelin:flex-col puhelin:overflow-auto">
          <section
            aria-label="työlista"
            className="flex-1 overflow-auto px-[22px] py-4 puhelin:flex-none puhelin:overflow-visible"
          >
            {sarakejako && (
              <CsvSarakkeet
                key={sarakejako.polku}
                esikatselu={sarakejako.esikatselu}
                alku={sarakejako.alku}
                onVahvista={(s) => void vahvistaSarakkeet(s)}
                onPeru={() => setSarakejako(null)}
              />
            )}
            {alussa && (
              <Aloitus
                tiliote={
                  <div className="flex flex-col items-end gap-1 puhelin:items-start">
                    {tiliotevalinta}
                    {tiliotePolku && <span className={POLKU}>{perusnimi(tiliotePolku)}</span>}
                  </div>
                }
                kuitit={
                  <div className="flex flex-col items-end gap-1 puhelin:items-start">
                    {kuittivalinta}
                    {kuittikansioPolku && (
                      <span className={POLKU}>{perusnimi(kuittikansioPolku)}</span>
                    )}
                  </div>
                }
                pankkitili={pankkitilivalinta}
                tila={luvunTila}
              />
            )}
            {!sarakejako &&
              rivit.length > 0 &&
              RYHMAT.map(({ ryhma, otsikko }) => {
                const ryhmanRivit = ryhmitellyt.get(ryhma) ?? [];
                const pakkoAuki = AINA_AUKI.has(ryhma);
                const auki = pakkoAuki || avoimet.has(ryhma);
                return (
                  <div key={ryhma} className="mb-5">
                    <div className="mb-2 flex items-center gap-2">
                      <h3 className={RYHMAN_OTSIKKO_LUOKKA}>
                        {otsikko} ({ryhmanRivit.length})
                      </h3>
                      {!pakkoAuki && ryhmanRivit.length > 0 && (
                        <button
                          type="button"
                          onClick={() => togglaaRyhma(ryhma)}
                          className="text-[11px] text-[var(--accent)] underline"
                        >
                          {auki ? 'Piilota' : 'Näytä'}
                        </button>
                      )}
                    </div>
                    {auki &&
                      ryhmanRivit.map((rivi) => {
                        const tulos = tulokset.find((t) => t.avain === rivi.avain);
                        const tehty = onTehty(rivi.avain);
                        // Virhe = luonnos jäi syntymättä, varoitus = luonnos syntyi mutta liite ei.
                        const huomio = tulos?.ok === false ? tulos.virhe : tulos?.varoitus;
                        return (
                          <div
                            key={rivi.avain}
                            className={`flex items-center gap-3 rounded-[6px] px-2 py-[7px] text-[12.5px] ${
                              rivi.avain === valittuAvain ? 'bg-[var(--accent-soft)]' : ''
                            }`}
                          >
                            <input
                              type="checkbox"
                              aria-label={`Valitse ${rivi.tapahtuma.nimi}`}
                              checked={rivi.valittu}
                              disabled={tehty || rivi.tili === undefined}
                              title={
                                !tehty && rivi.tili === undefined ? 'Valitse ensin tili' : undefined
                              }
                              onChange={(e) =>
                                setRivit(
                                  paivitaRivi(rivit, rivi.avain, { valittu: e.target.checked }),
                                )
                              }
                            />
                            <button
                              type="button"
                              onClick={() => setValittuAvain(rivi.avain)}
                              className="flex flex-1 items-center gap-3 text-left hover:bg-[var(--bg-subtle)]"
                            >
                              <span className="w-[78px] tabular-nums text-[var(--text-subtle)]">
                                {muotoilePvm(rivi.tapahtuma.pvm)}
                              </span>
                              <span className="flex-1 truncate">{rivi.tapahtuma.nimi}</span>
                              {!tehty &&
                                (rivi.tila !== 'joKirjattu' || rivi.tili !== undefined) && (
                                  <RivinTili rivi={rivi} chart={chart} />
                                )}
                              <span className="tabular-nums">
                                {muotoileEuro(rivi.tapahtuma.maara)}
                              </span>
                            </button>
                            {rivi.tila === 'joKirjattu' && rivi.kirjattuTosite !== undefined && (
                              <Link
                                to="/tositteet/$id"
                                params={{ id: String(rivi.kirjattuTosite) }}
                                aria-label={`${rivi.kirjattuLuonnos ? 'Avaa luonnos' : 'Avaa tosite'}: ${rivi.tapahtuma.nimi}`}
                                className="shrink-0 text-[var(--accent)] hover:underline"
                              >
                                {rivi.kirjattuLuonnos ? 'Avaa luonnos' : 'Avaa tosite'}
                              </Link>
                            )}
                            {huomio && (
                              <span
                                className={
                                  tulos?.ok === false
                                    ? 'text-[var(--danger)]'
                                    : 'text-[var(--warning)]'
                                }
                              >
                                {huomio}
                              </span>
                            )}
                          </div>
                        );
                      })}
                  </div>
                );
              })}
            {!sarakejako && (
              <>
                <TietoRyhma
                  otsikko="Kuitit ilman tapahtumaa"
                  rivit={kuititIlmanTapahtumaa.map((k) => perusnimi(k.tiedosto))}
                />
                <TietoRyhma
                  otsikko="Lukematta jääneet kuitit"
                  rivit={kuvat
                    .lukematta(aineisto?.lukematta ?? [])
                    .map((l) => `${perusnimi(l.tiedosto)} — ${l.syy}`)}
                />
              </>
            )}
          </section>

          <section
            aria-label="rivin tiedot"
            hidden={alussa}
            className="w-[320px] shrink-0 overflow-auto border-l border-[var(--border)] px-[18px] py-4 puhelin:w-full puhelin:overflow-visible puhelin:border-t puhelin:border-l-0 puhelin:px-[22px]"
          >
            {valittuRivi && !sarakejako ? (
              <RiviPaneeli
                key={valittuRivi.avain}
                rivi={valittuRivi}
                tehty={onTehty(valittuRivi.avain)}
                chart={chart}
                onTili={(tili) => valitseTili(valittuRivi, tili)}
                samannimisia={samannimiset(naytettavat, valittuRivi.avain).length}
                onSamaTiliKaikille={() => samaTiliSamannimisille(valittuRivi.avain)}
                onSaanto={tallennaSaanto}
                ehdokkaat={kuittiEhdokkaat(valittuRivi, kuititIlmanTapahtumaa)}
                onLiitaKuitti={(tiedosto) => liitaRivilleKuitti(valittuRivi.avain, tiedosto)}
                onIrrotaKuitti={() => irrotaRiviltaKuitti(valittuRivi.avain)}
                omatLiitteet={omatLiitteet[valittuRivi.avain] ?? []}
                onLisaaLiite={(l) => lisaaOmaLiite(valittuRivi.avain, l)}
                onPoistaLiite={(id) => poistaOmaLiite(valittuRivi.avain, id)}
                onKirjaaKasin={() => setKasinAvain(valittuRivi.avain)}
              />
            ) : (
              <p className="text-[13px] text-[var(--text-muted)]">Valitse rivi listalta.</p>
            )}
          </section>
        </div>

        <div
          className={`flex-wrap items-center justify-end gap-3 border-t border-[var(--border)] px-[22px] py-3 ${alussa ? 'hidden' : 'flex'}`}
        >
          {luotuja !== null && luotuja > 0 && (
            <output className="mr-auto text-[12.5px] text-[var(--positive)]">
              {luotuja === 1
                ? '1 luonnos luotu. Se näkyy raporteissa vasta kirjattuna.'
                : `${luotuja} luonnosta luotu. Ne näkyvät raporteissa vasta kirjattuina.`}{' '}
              <Link
                to="/tositteet"
                // Luonnokset-välilehti ilman muita rajauksia, jotta juuri luodut näkyvät.
                onClick={() =>
                  tallennaTositeSuodattimet({
                    ...lueTositeSuodattimet(),
                    ...OLETUSSUODATTIMET,
                    bucket: 'luonnos',
                  })
                }
                className="font-medium text-[var(--accent)] hover:underline"
              >
                Näytä luonnokset
              </Link>
            </output>
          )}
          {ilmanTilia > 0 && !sarakejako && (
            <span className="text-[12.5px] text-[var(--warning)]">
              Tili puuttuu {ilmanTilia} riviltä
            </span>
          )}
          <Button
            type="button"
            // Avoin sarakejako piilottaa työlistan: piilossa olevista riveistä ei tehdä luonnoksia.
            disabled={kaynnissa || valitutMaara === 0 || sarakejako !== null}
            onClick={() => void luoLuonnokset()}
          >
            Luo luonnokset ({valitutMaara})
          </Button>
        </div>
      </section>
    </>
  );
}
