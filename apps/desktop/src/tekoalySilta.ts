import { basename } from 'node:path';
import type { ClaudeTulos, ClaudeValinnat, TekoalyTiedot } from '@penni/tuonti';
import { mcpMerkinta } from '@penni/tuonti/tekoaly';
import { type MessageBoxOptions, dialog, ipcMain } from 'electron';
import { lisaaClaudeen, lueClaudeAsetukset, onPenni } from './claudeAsetukset.js';
import { type IpcLahettaja, tarkistaLahettaja } from './ipcRajaus.js';
import { muistavaDialogi } from './muistavaDialogi.js';
import type { Valitsin } from './tasmaysSilta.js';

export interface TekoalyRiippuvuudet {
  /** Avoimen kirjan paikallisen palvelimen osoite — ainoa alkuperä jolta kutsut hyväksytään. */
  annaOsoite: () => string | null | undefined;
  /** Avoimen kirjan polku, myös sisäisen oletuskirjan. */
  avoinKirja: () => string | null;
  /** Sovelluksen binääri ja kehityksessä myös skripti. */
  komento: readonly string[];
  mas: boolean;
  /** Claude Desktopin asetustiedosto. */
  claudeAsetukset: string;
  valitsin: Valitsin;
  /** Vahvistusikkuna; palauttaa painetun napin järjestysnumeron. */
  vahvistus: (asetukset: MessageBoxOptions) => Promise<{ response: number }>;
}

/** Levykuvalta tai Gatekeeperin väliaikaisesta kopiosta ajetun sovelluksen polku ei ole pysyvä. */
const katoavaSijainti = (binaari: string): boolean =>
  binaari.startsWith('/Volumes/') || binaari.includes('/AppTranslocation/');

/** Sivulta tullut syöte: täsmälleen nämä kentät ja tyypit. */
function tarkistaValinnat(syote: unknown): ClaudeValinnat {
  if (typeof syote === 'object' && syote !== null && Object.keys(syote).length === 3) {
    const { kansio, vainLuku, palkat } = syote as Record<string, unknown>;
    if (
      (kansio === null || typeof kansio === 'string') &&
      typeof vainLuku === 'boolean' &&
      typeof palkat === 'boolean'
    ) {
      return { kansio, vainLuku, palkat };
    }
  }
  throw new Error('Yhteyden valinnat eivät kelpaa.');
}

/** Vahvistusikkunan teksti: mitä lisätään ja mitä Claude sen jälkeen näkee. */
function vahvistusteksti(kirja: string, v: ClaudeValinnat, korvataan: boolean): string {
  const oikeudet = v.vainLuku
    ? 'Vain luku: Claude voi kysyä kirjanpidosta, mutta ei tee luonnoksia eikä liitä kuitteja.'
    : `Claude voi tehdä luonnoksia. ${
        v.kansio === null
          ? 'Kuittikansiota ei ole valittu, joten kuitteja ei voi liittää.'
          : `Se voi lukea ja liittää tiedostoja kansiosta ${v.kansio}.`
      }`;
  return [
    `Kirja: ${basename(kirja)}\n${kirja}`,
    oikeudet,
    v.palkat
      ? 'Claude näkee yksittäiset palkat ja yksityishenkilöiden nimet.'
      : 'Yksittäiset palkat ja yksityishenkilöiden nimet piilotetaan, mutta jotain voi jäädä näkyviin.',
    'Tiedot, jotka Claude lukee, lähtevät Anthropicille.',
    ...(korvataan ? ['Claudessa on jo penni-yhteys. Se korvataan tällä.'] : []),
  ].join('\n\n');
}

/**
 * Tekoäly-sivun IPC-käsittelijät. Sivu saa polut, joista se kokoaa kopioitavan komennon. Penni
 * muuttaa vain Claude Desktopin asetuksia ja niistä vain omaa kohtaansa, ja vasta kun käyttäjä on
 * vahvistanut sen pääprosessin ikkunassa. Muiden tekoälyohjelmien asetuksiin Penni ei koske.
 */
export function tekoalyKasittelijat(r: TekoalyRiippuvuudet) {
  /** Tämän ajon aikana valitsimella valitut kansiot: sivu ei voi antaa muita. */
  const valitutKansiot = new Set<string>();
  const este = (): TekoalyTiedot['este'] =>
    r.mas ? 'appstore' : katoavaSijainti(r.komento[0] ?? '') ? 'sijainti' : null;
  const avoinKirja = (): string => {
    const kirja = r.avoinKirja();
    if (kirja === null) throw new Error('Kirjanpitoa ei ole auki.');
    return kirja;
  };

  return {
    tiedot(tapahtuma: IpcLahettaja): TekoalyTiedot {
      tarkistaLahettaja(tapahtuma, r.annaOsoite());
      return { komento: [...r.komento], kirja: avoinKirja(), este: este() };
    },
    async valitseKansio(tapahtuma: IpcLahettaja): Promise<string | null> {
      tarkistaLahettaja(tapahtuma, r.annaOsoite());
      const valinta = await r.valitsin.showOpenDialog({
        title: 'Valitse kuittikansio tekoälylle',
        properties: ['openDirectory'],
      });
      const kansio = valinta.canceled ? null : (valinta.filePaths[0] ?? null);
      if (kansio !== null) valitutKansiot.add(kansio);
      return kansio;
    },
    async yhdistaClaude(tapahtuma: IpcLahettaja, syote: unknown): Promise<ClaudeTulos> {
      tarkistaLahettaja(tapahtuma, r.annaOsoite());
      const valinnat = tarkistaValinnat(syote);
      if (valinnat.kansio !== null && !valitutKansiot.has(valinnat.kansio)) {
        throw new Error('Valitse kuittikansio uudelleen.');
      }
      if (este() !== null) throw new Error('Tästä Pennistä ei voi antaa yhteyttä Claudelle.');
      const kirja = avoinKirja();

      const nykyiset = await lueClaudeAsetukset(r.claudeAsetukset);
      if (typeof nykyiset === 'string') return nykyiset;
      const korvataan = onPenni(nykyiset);
      const { response } = await r.vahvistus({
        type: 'question',
        message: 'Lisätäänkö Penni Claude Desktopiin?',
        detail: vahvistusteksti(kirja, valinnat, korvataan),
        buttons: ['Lisää', 'Peruuta'],
        defaultId: 0,
        cancelId: 1,
      });
      if (response !== 0) return 'peruttu';
      const merkinta = mcpMerkinta({ komento: r.komento, kirja, ...valinnat });
      try {
        return await lisaaClaudeen(r.claudeAsetukset, merkinta, korvataan);
      } catch (e) {
        // Levyvirheen (esim. kirjoitussuoja) englanninkielinen viesti ei auta käyttäjää.
        const koodi = (e as NodeJS.ErrnoException).code;
        if (koodi === undefined) throw e;
        throw new Error(`Clauden asetuksia ei voitu tallentaa (${koodi}).`);
      }
    },
  };
}

/** Rekisteröi Tekoäly-sivun IPC-kanavat. Kutsutaan kerran käynnistyksessä. */
export function rekisteroiTekoaly(r: Omit<TekoalyRiippuvuudet, 'valitsin' | 'vahvistus'>): void {
  const k = tekoalyKasittelijat({
    ...r,
    valitsin: muistavaDialogi(dialog),
    vahvistus: (asetukset) => dialog.showMessageBox(asetukset),
  });
  ipcMain.handle('tekoaly:tiedot', (t) => k.tiedot(t));
  ipcMain.handle('tekoaly:valitseKansio', (t) => k.valitseKansio(t));
  ipcMain.handle('tekoaly:yhdistaClaude', (t, valinnat) => k.yhdistaClaude(t, valinnat));
}
