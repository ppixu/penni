import { basename } from 'node:path';
import { Menu, type MenuItemConstructorOptions } from 'electron';

export interface ValikkoToiminnot {
  uusiKirja: () => void;
  avaaKirja: () => void;
  avaaViimeisin: (polku: string) => void;
  tuoKitsas: () => void;
  /** Vain MAS-koonnissa: tuo aiemman (suoralatauksen) asennuksen kirjan. */
  tuoBeetakirja?: () => void;
  varmuuskopioi: () => void;
  naytaVarmuuskopiot: () => void;
  viimeisimmat: () => string[];
}

const EROTIN: MenuItemConstructorOptions = { type: 'separator' };

/** Tiedosto-valikko: Pennin omat toiminnot, ja muualla kuin macOS:llä myös lopetus. */
function tiedostovalikko(toiminnot: ValikkoToiminnot, mac: boolean): MenuItemConstructorOptions {
  const viimeisimmat: MenuItemConstructorOptions[] = toiminnot.viimeisimmat().map((polku) => ({
    label: basename(polku),
    click: () => toiminnot.avaaViimeisin(polku),
  }));
  return {
    label: 'Tiedosto',
    submenu: [
      { label: 'Uusi kirjanpito…', accelerator: 'CmdOrCtrl+N', click: toiminnot.uusiKirja },
      { label: 'Avaa…', accelerator: 'CmdOrCtrl+O', click: toiminnot.avaaKirja },
      {
        label: 'Avaa viimeisin',
        submenu:
          viimeisimmat.length > 0 ? viimeisimmat : [{ label: '(ei kirjoja)', enabled: false }],
      },
      { type: 'separator' },
      {
        label: 'Varmuuskopioi…',
        accelerator: 'CmdOrCtrl+Shift+B',
        click: toiminnot.varmuuskopioi,
      },
      { label: 'Näytä varmuuskopiot', click: toiminnot.naytaVarmuuskopiot },
      { type: 'separator' },
      { label: 'Tuo Kitsas-kirjanpito…', click: toiminnot.tuoKitsas },
      ...(toiminnot.tuoBeetakirja
        ? [{ label: 'Tuo aiemman asennuksen kirja…', click: toiminnot.tuoBeetakirja }]
        : []),
      ...(mac ? [] : [EROTIN, { role: 'quit', label: 'Lopeta' } as const]),
    ],
  };
}

const SOVELLUSVALIKKO: MenuItemConstructorOptions = {
  label: 'Penni',
  submenu: [
    { role: 'about', label: 'Tietoja Pennistä' },
    EROTIN,
    { role: 'services', label: 'Palvelut', submenu: [] },
    EROTIN,
    { role: 'hide', label: 'Kätke Penni' },
    { role: 'hideOthers', label: 'Kätke muut' },
    { role: 'unhide', label: 'Näytä kaikki' },
    EROTIN,
    { role: 'quit', label: 'Lopeta Penni' },
  ],
};

function muokkausvalikko(mac: boolean): MenuItemConstructorOptions {
  return {
    label: 'Muokkaa',
    submenu: [
      { role: 'undo', label: 'Kumoa' },
      { role: 'redo', label: 'Tee sittenkin' },
      EROTIN,
      { role: 'cut', label: 'Leikkaa' },
      { role: 'copy', label: 'Kopioi' },
      { role: 'paste', label: 'Sijoita' },
      ...(mac ? [{ role: 'pasteAndMatchStyle', label: 'Sijoita ilman muotoiluja' } as const] : []),
      { role: 'delete', label: 'Poista' },
      { role: 'selectAll', label: 'Valitse kaikki' },
      ...(mac
        ? [
            EROTIN,
            {
              label: 'Puhe',
              submenu: [
                { role: 'startSpeaking', label: 'Aloita puhuminen' } as const,
                { role: 'stopSpeaking', label: 'Lopeta puhuminen' } as const,
              ],
            },
          ]
        : []),
    ],
  };
}

const NAYTAVALIKKO: MenuItemConstructorOptions = {
  label: 'Näytä',
  submenu: [
    { role: 'reload', label: 'Lataa uudelleen' },
    { role: 'forceReload', label: 'Lataa uudelleen ilman välimuistia' },
    { role: 'toggleDevTools', label: 'Kehittäjän työkalut' },
    EROTIN,
    { role: 'resetZoom', label: 'Todellinen koko' },
    { role: 'zoomIn', label: 'Suurenna' },
    { role: 'zoomOut', label: 'Pienennä' },
    EROTIN,
    { role: 'togglefullscreen', label: 'Koko näyttö' },
  ],
};

function ikkunavalikko(mac: boolean): MenuItemConstructorOptions {
  return {
    role: 'window',
    label: 'Ikkuna',
    submenu: [
      { role: 'minimize', label: 'Pienennä ikkuna' },
      { role: 'zoom', label: 'Zoomaa' },
      { role: 'close', label: 'Sulje ikkuna' },
      ...(mac ? [EROTIN, { role: 'front', label: 'Tuo kaikki eteen' } as const] : []),
    ],
  };
}

/**
 * Sovelluksen valikko. Jokaisella rivillä on oma suomenkielinen nimi: pelkkä rooli
 * (esim. `{ role: 'editMenu' }`) saisi Electronilta englanninkieliset tekstit.
 */
export function valikkopohja(
  toiminnot: ValikkoToiminnot,
  alusta: NodeJS.Platform,
): MenuItemConstructorOptions[] {
  const mac = alusta === 'darwin';
  return [
    ...(mac ? [SOVELLUSVALIKKO] : []),
    tiedostovalikko(toiminnot, mac),
    muokkausvalikko(mac),
    NAYTAVALIKKO,
    ikkunavalikko(mac),
  ];
}

/** Rakentaa ja asentaa sovelluksen valikon. */
export function rakennaValikko(toiminnot: ValikkoToiminnot): void {
  Menu.setApplicationMenu(Menu.buildFromTemplate(valikkopohja(toiminnot, process.platform)));
}
