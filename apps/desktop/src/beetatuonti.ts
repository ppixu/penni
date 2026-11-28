import { constants } from 'node:fs';
import { access, copyFile, readdir, realpath, rm, stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import type { BaseWindow } from 'electron';
import type { Asetusvarasto } from './asetusvarasto.js';
import type { Kansioluvat } from './kansioluvat.js';

/** Se osa Electronin dialog-moduulista, jota tuonti tarvitsee. */
export interface BeetatuontiDialogi {
  /** Isäntäikkunan kanssa: arkki ikkunassa eikä koko sovelluksen (ja pääprosessin) pysäyttävä modaali. */
  showMessageBox(
    ikkuna: BaseWindow,
    asetukset: {
      type: 'question';
      title: string;
      message: string;
      detail: string;
      buttons: string[];
      defaultId: number;
      cancelId: number;
    },
  ): Promise<{ response: number }>;
  showOpenDialog(asetukset: {
    title: string;
    message: string;
    buttonLabel: string;
    defaultPath: string;
    filters: { name: string; extensions: string[] }[];
    properties: ('openFile' | 'openDirectory')[];
  }): Promise<{ canceled: boolean; filePaths: string[] }>;
  showSaveDialog(asetukset: {
    title: string;
    message: string;
    defaultPath: string;
    filters: { name: string; extensions: string[] }[];
  }): Promise<{ canceled: boolean; filePath: string }>;
}

export interface BeetatuontiRiippuvuudet {
  varasto: Pick<Asetusvarasto, 'beetatuonti' | 'asetaBeetatuonti'>;
  dialogi: BeetatuontiDialogi;
  /** Kansioluvan varmistus ennen kirjoitusta (Task 1); säiliön ulkopuolinen kohde kysyy luvan. */
  kansioluvat: Pick<Kansioluvat, 'varmista'>;
  /** Parhaillaan avoimen kirjan polku tai null; tuonti ei koskaan kirjoita sen päälle. */
  avoinKirja: () => string | null;
  /** Säiliön oletuskirja (`userData/oletus.penni`). */
  oletusKirja: string;
  /** Vanhan asennuksen kansio (`~/Library/Application Support/Penni`), dialogin lähtöpaikka. */
  vanhaKansio: string;
  /** Tallennusdialogin lähtökansio, kun oletuskirja on jo olemassa. */
  kotikansio: string;
}

/**
 * Tuonnin lähtökansiot käyttäjän todellisen kotikansion (`os.userInfo().homedir`) alla.
 * Hiekkalaatikossa HOME, `os.homedir()` ja `app.getPath('appData' | 'documents')` osoittavat
 * säiliöön (`~/Library/Containers/pro.penni.desktop/Data/…`): vanhan asennuksen kansio olisi
 * silloin uuden asennuksen oma userData ja tallennusdialogi alkaisi säiliön piilotetusta
 * Documents-kansiosta.
 */
export function beetatuonninKansiot(todellinenKoti: string): {
  vanhaKansio: string;
  kotikansio: string;
} {
  return {
    vanhaKansio: join(todellinenKoti, 'Library', 'Application Support', 'Penni'),
    kotikansio: join(todellinenKoti, 'Documents'),
  };
}

const SUODATIN = [{ name: 'Penni-kirjanpito', extensions: ['penni'] }];
const OLETUSNIMI = 'oletus.penni';

async function onTiedosto(polku: string): Promise<boolean> {
  return stat(polku).then(
    (s) => s.isFile(),
    () => false,
  );
}

async function onKansio(polku: string): Promise<boolean> {
  return stat(polku).then(
    (s) => s.isDirectory(),
    () => false,
  );
}

const SISARUKSET = ['-wal', '-shm'];

/**
 * Onko polussa jotain. Vain ENOENT tarkoittaa "ei ole": muu virhe (hiekkalaatikon EPERM, EACCES…)
 * tulkitaan varatuksi, jottei tarkistus päästä kirjoittamaan tiedoston päälle, jota se ei nähnyt.
 */
async function onOlemassa(polku: string): Promise<boolean> {
  return stat(polku).then(
    () => true,
    (virhe: NodeJS.ErrnoException) => virhe.code !== 'ENOENT',
  );
}

/**
 * Polun kanoninen muoto symlinkit ratkaistuina. Olemattomalle tiedostolle ratkaistaan kansio
 * (esim. `/var` → `/private/var`); jos sekään ei onnistu, käytetään pelkkää resolvea.
 */
async function kanoninen(polku: string): Promise<string> {
  try {
    return await realpath(polku);
  } catch {
    try {
      return join(await realpath(dirname(polku)), basename(polku));
    } catch {
      return resolve(polku);
    }
  }
}

async function samaTiedosto(a: string, b: string): Promise<boolean> {
  return (await kanoninen(a)) === (await kanoninen(b));
}

/**
 * Kieltäytyy kohteesta, joka on avoin kirja tai jossa (tai jonka vieressä `-wal`/`-shm`) on jo
 * tiedosto: SQLite-päätiedoston korvaaminen elävien sisarusten vieressä rikkoisi kirjan.
 * Tarkistetaan ennen kansioluvan kysymistä ja uudelleen luvan saatua, ennen kuin mitään kirjoitetaan.
 */
async function varmistaVapaaKohde(kohde: string, avoin: string | null): Promise<void> {
  if (avoin !== null && (await samaTiedosto(avoin, kohde))) {
    throw new Error(
      `Kirja ${kohde} on parhaillaan auki. Tuonti ei kirjoita avoimen kirjan päälle; valitse uusi tiedostonimi.`,
    );
  }
  for (const polku of [kohde, ...SISARUKSET.map((p) => kohde + p)]) {
    if (await onOlemassa(polku)) {
      throw new Error(
        `Kohteessa ${kohde} on jo kirja tai sen SQLite-tiedosto (${basename(polku)}), tai sitä ei voitu tarkistaa. Tuonti ei korvaa olemassa olevaa kirjaa; valitse uusi tiedostonimi.`,
      );
    }
  }
}

/**
 * Kopioi kirjan ja sen SQLite-sisarukset (`-wal`, `-shm`). Puuttuva tai lukukelvoton lähteen
 * sisarus ohitetaan (hiekkalaatikko antaa yksittäisen tiedoston valinnalla pääsyn vain siihen).
 * COPYFILE_EXCL: olemassa olevaa tiedostoa ei korvata, vaikka se ilmestyisi tarkistuksen jälkeen.
 * Jos luettavan sisaruksen kopiointi epäonnistuu, jo kirjoitetut tiedostot poistetaan, jottei
 * päätiedosto jää vieraiden -wal/-shm-tiedostojen pariksi.
 */
async function kopioiKirja(lahde: string, kohde: string): Promise<void> {
  await copyFile(lahde, kohde, constants.COPYFILE_EXCL);
  const kirjoitetut = [kohde];
  for (const pääte of SISARUKSET) {
    const luettava = await access(lahde + pääte, constants.R_OK).then(
      () => true,
      () => false,
    );
    if (!luettava) continue;
    try {
      await copyFile(lahde + pääte, kohde + pääte, constants.COPYFILE_EXCL);
      kirjoitetut.push(kohde + pääte);
    } catch (virhe) {
      // EXCL takaa, että listan tiedostot ovat tämän tuonnin omia.
      await Promise.all(kirjoitetut.map((polku) => rm(polku, { force: true })));
      throw new Error(
        `Kirjan tiedoston ${basename(kohde + pääte)} kopiointi epäonnistui, joten tuonti peruttiin eikä kohteeseen jäänyt mitään: ${(virhe as Error).message}`,
      );
    }
  }
}

/**
 * Tuo aiemman (suoralatauksen) asennuksen kirjan Mac App Storen säiliöön. Käyttäjä valitsee
 * vanhan kirjan tai sen kansion. Kirja kopioidaan oletuspaikkaan, ellei siellä jo ole kirjaa;
 * muuten kohde kysytään tallennusdialogilla ja kansioon pyydetään lupa ennen kopiointia.
 * Olemassa olevaa tai avointa kirjaa ei koskaan korvata (ks. varmistaVapaaKohde).
 * Palauttaa tuodun kirjan polun tai null, jos käyttäjä perui; peruutus ei kirjoita mitään.
 */
export async function tuoBeetakirja(r: BeetatuontiRiippuvuudet): Promise<string | null> {
  const valinta = await r.dialogi.showOpenDialog({
    title: 'Tuo aiemman asennuksen kirja',
    message: 'Valitse aiemmasta Penni-asennuksesta tuotava kirja tai sen kansio.',
    buttonLabel: 'Tuo',
    defaultPath: r.vanhaKansio,
    filters: SUODATIN,
    properties: ['openFile', 'openDirectory'],
  });
  const valittu = valinta.filePaths[0];
  if (valinta.canceled || !valittu) return null;

  let lahde = valittu;
  if (await onKansio(valittu)) {
    lahde = join(valittu, OLETUSNIMI);
    if (!(await onTiedosto(lahde))) {
      const loydetyt = (await readdir(valittu).catch(() => [])).filter((n) => n.endsWith('.penni'));
      const ehdotus = loydetyt.length > 0 ? ` Valitse kirja suoraan: ${loydetyt.join(', ')}.` : '';
      throw new Error(`Kansiosta ${valittu} ei löydy kirjaa ${OLETUSNIMI}.${ehdotus}`);
    }
  }

  let kohde = r.oletusKirja;
  let kysytty = false;
  if (await onTiedosto(r.oletusKirja)) {
    const tallennus = await r.dialogi.showSaveDialog({
      title: 'Tuo kirja',
      message:
        'Penni-sovelluksen oletuskirja on jo olemassa. Valitse, minne tuotava kirja tallennetaan.',
      defaultPath: join(r.kotikansio, basename(lahde)),
      filters: SUODATIN,
    });
    if (tallennus.canceled || !tallennus.filePath) return null;
    kohde = tallennus.filePath;
    kysytty = true;
    if ((await samaTiedosto(kohde, r.oletusKirja)) || (await samaTiedosto(kohde, lahde))) {
      throw new Error(
        'Kohteeksi ei voi valita olemassa olevaa oletuskirjaa tai tuotavaa kirjaa itseään.',
      );
    }
  }
  await varmistaVapaaKohde(kohde, r.avoinKirja());
  if (kysytty) {
    // Peruutus heittää KansiolupaPeruttu ennen kuin mitään on kirjoitettu.
    await r.kansioluvat.varmista(kohde);
    // Vasta luvan kanssa kansion sisältö näkyy varmasti: tarkistetaan uudelleen.
    await varmistaVapaaKohde(kohde, r.avoinKirja());
  }
  await kopioiKirja(lahde, kohde);
  return kohde;
}

/**
 * Tarjoaa kerran vanhan kirjan tuontia, kun tuonti voi täyttää oletuskirjan: vanhan asennuksen
 * oletuskirja on olemassa, säiliön oletuskirjaa ei vielä ole eikä tarjousta ole tehty. Ilman
 * vanhaa kirjaa ei näytetä eikä merkitä mitään (valikon tuontikohta jää myöhempää varten).
 * Tarjous merkitään tehdyksi heti, joten "Ei nyt" ei kysy uudelleen itsestään ja "Älä kysy enää"
 * tallentuu hylkäyksenä. Palauttaa tuodun kirjan polun tai null.
 */
async function tarjoaBeetatuonti(
  r: BeetatuontiRiippuvuudet,
  ikkuna: BaseWindow,
): Promise<string | null> {
  if (r.varasto.beetatuonti() !== null) return null;
  if (!(await onTiedosto(join(r.vanhaKansio, OLETUSNIMI)))) return null;
  if (await onOlemassa(r.oletusKirja)) return null;
  const { response } = await r.dialogi.showMessageBox(ikkuna, {
    type: 'question',
    title: 'Tuo aiemman asennuksen kirjanpito',
    message: 'Tuodaanko aiemmin asennetun Pennin kirjanpito tähän versioon?',
    detail:
      'Tämä Mac App Store -versio säilyttää tiedot omassa säiliössään, joten aiemman asennuksen ' +
      'kirjat eivät näy täällä automaattisesti. Tuonti kopioi aiemman asennuksen oletuskirjan ' +
      'tämän version oletuskirjaksi.\n\n' +
      'Sulje ensin aiempi Penni, jos se on auki. Muissa kansioissa olevat kirjat kannattaa avata ' +
      'valikosta Tiedosto > Avaa… eikä tuoda, jotta samasta kirjasta ei synny kahta erkanevaa ' +
      'kopiota.\n\n' +
      'Voit tuoda kirjan myöhemmin valikosta Tiedosto > Tuo aiemman asennuksen kirja….',
    buttons: ['Tuo kirja…', 'Ei nyt', 'Älä kysy enää'],
    defaultId: 0,
    cancelId: 1,
  });
  r.varasto.asetaBeetatuonti(response === 2 ? 'hylatty' : 'tarjottu');
  return response === 0 ? tuoBeetakirja(r) : null;
}

/** Käynnistyksen kirja-avaukset, jotka paa.ts antaa (avaaAlkukirja, avaaKirja, virheilmoitus). */
export interface KaynnistyksenAvaus {
  /** Viimeksi avoinna ollut kirja tai oletuskirja; luo oletuskirjan, jos sitä ei ole. */
  alkukirja: () => Promise<void>;
  kirja: (polku: string) => Promise<void>;
  ilmoita: (virhe: unknown) => void;
}

/**
 * MAS-käynnistys ilman Finderista avattavaa kirjaa: tuontitarjous ensin, sitten kirja auki.
 * Järjestys on olennainen: alkukirjan avaus luo säiliön oletuskirjan, jonka jälkeen tuonti ei
 * enää voisi täyttää sitä. Onnistunut tuonti avataan suoraan (myös silloin, kun asetuksissa on
 * jo viimeksi avoinna ollut kirja); peruutus tai virhe avaa alkukirjan kuten ennenkin.
 */
export async function avaaAlkukirjaTarjoten(
  r: BeetatuontiRiippuvuudet,
  ikkuna: BaseWindow,
  avaus: KaynnistyksenAvaus,
): Promise<void> {
  let tuotu: string | null = null;
  try {
    tuotu = await tarjoaBeetatuonti(r, ikkuna);
  } catch (virhe) {
    avaus.ilmoita(virhe);
  }
  if (tuotu) {
    try {
      await avaus.kirja(tuotu);
      return;
    } catch (virhe) {
      avaus.ilmoita(virhe);
    }
  }
  await avaus.alkukirja();
}
