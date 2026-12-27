import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Tiedostodialogit } from './muistavaDialogi.js';

/** Moduulin muisti on koko sovelluksen yhteinen, joten jokainen testi lataa moduulin uudelleen. */
async function lataa() {
  vi.resetModules();
  return (await import('./muistavaDialogi.js')).muistavaDialogi;
}

const showOpenDialog = vi.fn<Tiedostodialogit['showOpenDialog']>();
const showSaveDialog = vi.fn<Tiedostodialogit['showSaveDialog']>();
const electron = { showOpenDialog, showSaveDialog };

beforeEach(() => {
  showOpenDialog.mockReset().mockResolvedValue({ canceled: false, filePaths: ['/a/tiliote.xml'] });
  showSaveDialog.mockReset().mockResolvedValue({ canceled: false, filePath: '/b/kirja.penni' });
});

describe('muistavaDialogi', () => {
  it('ensimmäinen avaus jättää oletuskansion Electronille, seuraava aukeaa edelliseen', async () => {
    const dialogi = (await lataa())(electron);
    await dialogi.showOpenDialog({ title: 'x' });
    expect(showOpenDialog).toHaveBeenLastCalledWith({ title: 'x' });
    await dialogi.showOpenDialog({ title: 'y' });
    expect(showOpenDialog).toHaveBeenLastCalledWith({ title: 'y', defaultPath: '/a/tiliote.xml' });
  });

  it('muisti on yhteinen kaikille valitsimille, myös tallennukselle', async () => {
    const muistava = await lataa();
    await muistava(electron).showSaveDialog({ defaultPath: 'kirja.penni' });
    expect(showSaveDialog).toHaveBeenLastCalledWith({ defaultPath: 'kirja.penni' });
    await muistava(electron).showOpenDialog({});
    expect(showOpenDialog).toHaveBeenLastCalledWith({ defaultPath: '/b/kirja.penni' });
  });

  it('peruutus ei muuta muistia, ja kutsujan oma oletuspolku voittaa', async () => {
    const dialogi = (await lataa())(electron);
    await dialogi.showOpenDialog({});
    showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] });
    await dialogi.showOpenDialog({ defaultPath: '/oma' });
    expect(showOpenDialog).toHaveBeenLastCalledWith({ defaultPath: '/oma' });
    await dialogi.showOpenDialog({});
    expect(showOpenDialog).toHaveBeenLastCalledWith({ defaultPath: '/a/tiliote.xml' });
  });
});
