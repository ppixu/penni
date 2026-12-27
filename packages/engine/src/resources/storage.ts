import type { Cents } from '@penni/euro';
import type { Tili, TiliData } from '../accounts/tili.js';
import type { Alkupera } from '../alv/alkupera.js';
import type { BudjettiRivi } from '../kohdennukset/budjetti.js';
import type { Kohdennus, UusiKohdennus } from '../kohdennukset/kohdennus.js';
import type { Toisto, UusiToisto } from '../laskutus/toisto.js';
import type { Tuote, UusiTuote } from '../laskutus/tuote.js';
import type { Vakioviite } from '../laskutus/vakioviite.js';
import type { Liite, LiiteMeta, UusiLiite } from '../liitteet/liite.js';
import type { Kumppani, UusiKumppani } from '../partners/kumppani.js';
import type { IsoDate, Tosite, TositeVienti } from '../vouchers/types.js';

export type { TiliData };

/** Opaque ISO timestamp, supplied by the transport (keeps handlers clock-free/pure). */
export type IsoDateTime = string;

/** A persisted voucher: a Tosite plus its storage-assigned id. */
export interface StoredTosite extends Tosite {
  id: number;
}

/** A voucher as the list endpoint returns it: the stored voucher plus its attachment count
 *  (Kitsasin tositelistan `liitteita`, tositeroute.cpp:84-86). Never written back to storage. */
export interface ListattuTosite extends StoredTosite {
  liitteita: number;
  /** Kotimaa / EU / EU:n ulkopuoli (tositteenAlkupera); puuttuu kun sitä ei voi päätellä. */
  alkupera?: Alkupera;
}

/** Which state-bucket a voucher list returns (mirrors the legacy exclusive filter). */
export type TositeBucket = 'kirjanpidossa' | 'luonnos' | 'saapuneet' | 'malli' | 'poistetut';

export interface TositeFilter {
  bucket?: TositeBucket; // default 'kirjanpidossa' (tila >= 100)
  alkupvm?: IsoDate;
  loppupvm?: IsoDate;
  pvm?: IsoDate;
  kumppani?: number;
  tyyppi?: number;
  viite?: string;
}

/** A balance query. Returns raw Σdebet − Σkredit per account (debit-positive), posted only. */
export interface SaldoQuery {
  /** Inclusive lower date bound (period sums); omit = from inception. */
  alkupvm?: IsoDate;
  /** Upper date bound. */
  loppupvm: IsoDate;
  /** true => vienti.pvm < loppupvm (opening balances); default false => <= loppupvm. */
  loppupvmExclusive?: boolean;
  /** Exact single account number. */
  tili?: number;
  /** Lexicographic account-number lower bound, inclusive (String(numero) >= tiliAlkaen). */
  tiliAlkaen?: string;
  /** Lexicographic account-number upper bound, EXCLUSIVE (String(numero) < tiliAsti). */
  tiliAsti?: string;
  /** Cost-centre id filter; 0/undefined = all. */
  kohdennus?: number;
  /** Row's kohdennus (absent = 0) is in this set; 0 = unallocated rows. The engine resolves
   *  rollups (kohdennusSuodatin); adapters only test membership. */
  kohdennukset?: number[];
  /** Row is tagged with this merkkaus id (independent of its kohdennus). */
  merkkaus?: number;
}

/** Audit/clock context for any mutation (the transport injects `aika`/`userId`). */
export interface AuditCtx {
  aika: IsoDateTime;
  userId?: number;
  /** Agent/tool provenance for audit rows (e.g. "cli", "agentti:kysy"). */
  lahde?: string;
}

/** Pyyntö: varaa tositenumero lokerosta (tilikausi, sarja) tallennuksen transaktiossa. */
export interface TunnisteVaraus {
  alkaa: IsoDate;
  loppuu: IsoDate;
  /** null = sarjaton lokero. */
  sarja: string | null;
  /** Tositteen aiempi numero samassa lokerossa: säilytetään, jos se on yhä vapaa. */
  mieluiten?: number;
}

/** Tositteen kentät, joista numerointi ja lukitus riippuvat. */
export type TositteenLokero = Pick<StoredTosite, 'tila' | 'tunniste' | 'pvm' | 'sarja'>;

/**
 * Tila, jonka varassa moottori päätti tallennuksesta (numeron säilyminen, lukituksen tarkistus).
 * Adapteri vertaa sitä kantaan kirjoitustransaktion sisällä; jos toinen kirjoittaja on ehtinyt
 * väliin, mitään ei kirjoiteta (MUUTTUNUT).
 */
export interface OdotettuTila {
  /** Tosite sellaisena kuin se luettiin; null = tositetta ei ollut. */
  tosite: TositteenLokero | null;
  /** TilitPaatetty, jota vasten lukitus tarkistettiin. */
  lukitusraja: IsoDate | null;
}

/**
 * saveTositteen valinnat. Pelkkää dataa (ei takaisinkutsuja), koska OPFS-adapteri välittää
 * kutsun Workerille. Kaikki tapahtuu tallennuksen kanssa samassa transaktiossa.
 */
export interface TallennusValinnat {
  /** Hylkää (MUUTTUNUT), jos tosite tai lukitusraja on muuttunut tarkistusten jälkeen. */
  odotettu?: OdotettuTila;
  /** Varaa tositenumero; tositteen oma `tunniste` ohitetaan. */
  tunniste?: TunnisteVaraus;
  /** Varaa laskunumero yhteisestä sarjasta ja siirrä laskuria; `viite`: laske myös viitenumero. */
  laskunumero?: { viite: boolean };
  /** Hylkää (JOHYVITETTY), jos samalle `alkuperainenTosite`lle on jo kirjattu samantyyppinen tosite. */
  kertaHyvitys?: true;
}

/** One append-only audit-log row (Tositeloki). `data` is a full snapshot, or null on delete. */
export interface AuditEntry {
  tosite: number;
  tila: number;
  aika: IsoDateTime;
  userId?: number;
  /** Agent/tool provenance for audit rows (e.g. "cli", "agentti:kysy"). */
  lahde?: string;
  data: unknown | null;
}

export interface Tilikausi {
  alkaa: IsoDate;
  loppuu: IsoDate;
  [key: string]: unknown;
}

export type Asetukset = Record<string, string>;

/** patchAsetukset-kutsun syöte: null poistaa avaimen (kaikki backendit tukevat tätä jo). */
export type AsetuksetPatch = Record<string, string | null>;

/** The /init bootstrap bundle. `tilit` carries accounts AND headings (heading tyyppi = 'H<n>'). */
export interface InitBundle {
  asetukset: Asetukset;
  tilit: TiliData[];
  tilikaudet: Tilikausi[];
  tositesarjat: string[];
  kohdennukset: Kohdennus[]; // = getKohdennukset()
}

/** What /init PATCH merges (template re-application; user-modified rows are skipped). */
export interface InitPatch {
  asetukset?: Asetukset;
  tilit?: TiliData[];
}

/**
 * The storage port. Local (in-memory/SQLite-WASM) and cloud (Postgres) all implement this.
 * Several writers may share a book (the desktop app and `penni mcp` open the same file), so numbers
 * are never read first and written later: saveTosite / patchTositeTila allocate them inside their
 * own write transaction (TunnisteVaraus, TallennusValinnat; rules in numerovaraus.ts).
 */
export interface Storage {
  // --- vouchers ---
  getTosite(id: number): Promise<StoredTosite | null>;
  listTositteet(filter: TositeFilter): Promise<StoredTosite[]>;
  listViennit(filter: { alkupvm?: IsoDate; loppupvm?: IsoDate; tili?: number }): Promise<
    TositeVienti[]
  >;
  /**
   * Upsert (insert if no id) + append a full-snapshot audit entry. Returns the stored voucher.
   * Without `valinnat` the voucher is written verbatim, its `tunniste` included — the import path.
   */
  saveTosite(
    t: Tosite & { id?: number },
    audit: AuditCtx,
    valinnat?: TallennusValinnat,
  ): Promise<StoredTosite>;
  /** Update only tila+tunniste (a given number, or one allocated in the same transaction) +
   *  append an audit entry with the given snapshot `data`. `odotettu`: see TallennusValinnat. */
  patchTositeTila(
    id: number,
    tila: number,
    tunniste: number | TunnisteVaraus,
    audit: AuditCtx,
    data: unknown,
    odotettu?: OdotettuTila,
  ): Promise<StoredTosite>;
  /** Soft delete: set tila=0 + append an audit entry (data null). */
  softDeleteTosite(id: number, audit: AuditCtx, odotettu?: OdotettuTila): Promise<void>;
  /** MAX(tunniste) over finalized (tila>=100) vouchers in [alkaa,loppuu] and the series bucket (null = own bucket). 0 if none. */
  maxTunniste(alkaa: IsoDate, loppuu: IsoDate, sarja: string | null): Promise<number>;
  /** Raw balances (Σdebet − Σkredit cents, debit-positive) per account for the query, posted only. */
  querySaldot(q: SaldoQuery): Promise<Map<number, Cents>>;
  /** Σ(debet − kredit) per era over POSTED vouchers (tila ≥ 100); viennit without an era are
   *  skipped. Positive = still open (AR is an asset). `saldopvm` bounds by vienti.pvm ≤ saldopvm. */
  queryErat(q: { saldopvm?: IsoDate }): Promise<Map<number, Cents>>;
  getLoki(tositeId: number): Promise<AuditEntry[]>;
  /**
   * Append historical audit rows verbatim (import only, e.g. a Kitsas book's Tositeloki), in the
   * given order and with their own `aika`/`lahde`. Never touches tosite or vienti, never called
   * by the resource layer. The log stays append-only: nothing is rewritten.
   */
  tuoLoki(merkinnat: AuditEntry[]): Promise<void>;

  // --- master data (read) ---
  getChart(): Promise<Tili[]>;
  getTilikaudet(): Promise<Tilikausi[]>;
  getAsetukset(): Promise<Asetukset>;
  getInit(): Promise<InitBundle>;

  // --- master data (write) ---
  /**
   * Upsert one chart row, keyed by (numero, taso). The level is derived from `data.tyyppi`
   * via tasoTyypista — leaf accounts are level 0, a heading 'H<n>' is level n. Stamps muokattu.
   */
  putTili(numero: number, data: TiliData): Promise<void>;
  /** Delete one chart row. `taso` omitted = the leaf account (level 0). */
  deleteTili(numero: number, taso?: number): Promise<void>;
  putTilikausi(alkaa: IsoDate, kausi: Tilikausi): Promise<void>;
  deleteTilikausi(alkaa: IsoDate): Promise<void>;
  patchAsetukset(patch: AsetuksetPatch): Promise<void>; // stamps muokattu; null value deletes
  patchInit(patch: InitPatch): Promise<void>; // template merge, skips muokattu rows, does NOT stamp muokattu

  // --- kumppanit (partners) ---
  getKumppanit(): Promise<Kumppani[]>;
  /** Upsert: assigns an id on insert (like saveTosite); returns the stored partner. */
  saveKumppani(kumppani: UusiKumppani): Promise<Kumppani>;
  deleteKumppani(id: number): Promise<void>;

  // --- kohdennukset ja budjetti (master data; not in the voucher audit log) ---
  /** Stored kohdennukset (ids ≥ 1; Yleinen 0 is implicit), sorted by id. Unknown json keys round-trip. */
  getKohdennukset(): Promise<Kohdennus[]>;
  /** Upsert. An explicit id is kept (update, or the importer preserving Kitsas ids); without an
   *  id one is assigned (≥ 1, greater than any existing id). Returns the stored kohdennus. */
  saveKohdennus(k: UusiKohdennus): Promise<Kohdennus>;
  /** Raw delete (the engine checks usage first); also deletes that kohdennus's budget rows. */
  deleteKohdennus(id: number): Promise<void>;
  /** Per kohdennus id ≥ 1: viennit using it as kohdennus + tag rows, over vouchers with tila ≠ 0
   *  (drafts count). Missing key = 0. */
  laskeKohdennustenKaytto(): Promise<Map<number, number>>;
  /** The fiscal year's budget (`tilikausi` = its alkaa), sorted by kohdennus, then tili. */
  getBudjetti(tilikausi: IsoDate): Promise<BudjettiRivi[]>;
  /** Replaces the fiscal year's budget atomically; rows with sentit 0 are not stored. */
  putBudjetti(tilikausi: IsoDate, rivit: BudjettiRivi[]): Promise<void>;

  // --- tuotteet (product register) ---
  /** Nimikkeen mukaan (sitten id). */
  getTuotteet(): Promise<Tuote[]>;
  /** Upsert: id puuttuu => uusi id; annettu id siirtää juoksevaa sarjaa. */
  saveTuote(tuote: UusiTuote): Promise<Tuote>;
  deleteTuote(id: number): Promise<void>;

  // --- vakioviitteet (standing references) ---
  /** Viitteen mukaan numeerisesti (sitten merkkijonona). */
  getVakioviitteet(): Promise<Vakioviite[]>;
  /** Upsert viitteellä. */
  saveVakioviite(viite: Vakioviite): Promise<Vakioviite>;
  deleteVakioviite(viite: string): Promise<void>;

  // --- toistot (recurring-invoice schedules) ---
  /** Seuraavan eräpäivän mukaan (sitten id). */
  getToistot(): Promise<Toisto[]>;
  saveToisto(toisto: UusiToisto): Promise<Toisto>;
  deleteToisto(id: number): Promise<void>;

  // --- liitteet (attachments) ---
  getLiitteet(tosite: number): Promise<LiiteMeta[]>; // metadata only, no blob
  /** Liitteiden lukumäärä tositteittain (COUNT … GROUP BY tosite, ei blobeja). Vain tositteet,
   *  joilla on ≥ 1 liite, ovat kartassa — puuttuva avain = 0. Listojen kuittimerkintää varten
   *  (vrt. Kitsasin tositelista, kitsas-source/kitsas/sqlite/routes/tositeroute.cpp:84-86). */
  laskeLiitteet(): Promise<Map<number, number>>;
  getLiite(id: number): Promise<Liite | null>; // full record incl. data
  saveLiite(liite: UusiLiite): Promise<LiiteMeta>; // insert / upsert-by-role
  deleteLiite(id: number): Promise<void>;
}

/** Per-request environment the resource handlers need beyond storage. */
export interface ResourceEnv {
  aika: IsoDateTime;
  userId?: number;
  /** Agent/tool provenance for audit rows (e.g. "cli", "agentti:kysy"). */
  lahde?: string;
  /** Tier-0: omit -> () => false. Tier-1 wires real reported-VAT-period data. */
  onkoAlvIlmoitettu?: (pvm: IsoDate) => boolean;
}

/** A rejected operation (period lock, finalize blocked, not found, no fiscal year, ...). */
export class ResourceError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ResourceError';
  }
}
