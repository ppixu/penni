import type {
  OpenDialogOptions,
  OpenDialogReturnValue,
  SaveDialogOptions,
  SaveDialogReturnValue,
} from 'electron';

/** Electronin dialog-moduulin tiedostovalitsimet ilman ikkunaan kiinnitettyjä muotoja. */
export interface Tiedostodialogit {
  showOpenDialog(asetukset: OpenDialogOptions): Promise<OpenDialogReturnValue>;
  showSaveDialog(asetukset: SaveDialogOptions): Promise<SaveDialogReturnValue>;
}

/** Edellinen valinta koko sovelluksessa: kaikki valitsimet jakavat sen, kuten macOS:llä ennenkin. */
let viimeksiValittu: string | undefined;

/**
 * Avausvalitsin, joka aukeaa edellisen valinnan kansioon. Electron 43:sta alkaen valitsin ilman
 * `defaultPath`ia aukeaa aina Lataukset-kansioon eikä käyttöjärjestelmä enää muista edellistä.
 * Muisti kestää sovelluksen ajon; ensimmäinen valitsin aukeaa Electronin oletukseen.
 *
 * Oletukseksi annetaan valittu polku eikä sen kansio: tiedostopolusta Electron avaa kansion itse,
 * myös MAS-hiekkalaatikossa, jossa kansion olemassaoloa ei välttämättä voi tarkistaa.
 */
export function muistavaDialogi(dialogi: Tiedostodialogit): Tiedostodialogit {
  return {
    async showOpenDialog(asetukset) {
      const oletus = asetukset.defaultPath ?? viimeksiValittu;
      const valinta = await dialogi.showOpenDialog(
        oletus === undefined ? asetukset : { ...asetukset, defaultPath: oletus },
      );
      if (!valinta.canceled) viimeksiValittu = valinta.filePaths[0] ?? viimeksiValittu;
      return valinta;
    },
    async showSaveDialog(asetukset) {
      const valinta = await dialogi.showSaveDialog(asetukset);
      if (!valinta.canceled) viimeksiValittu = valinta.filePath || viimeksiValittu;
      return valinta;
    },
  };
}
