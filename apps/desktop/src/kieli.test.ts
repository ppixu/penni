import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SOVELLUKSEN_KIELI, asetaSovelluksenKieli } from './kieli.js';

describe('asetaSovelluksenKieli', () => {
  it('asettaa Chromiumin kieleksi suomen (päivät muodossa p.k.vvvv)', () => {
    const kutsut: [string, string | undefined][] = [];
    asetaSovelluksenKieli({
      commandLine: {
        appendSwitch: (kytkin: string, arvo?: string) => {
          kutsut.push([kytkin, arvo]);
        },
      },
    });
    expect(kutsut).toEqual([['lang', SOVELLUKSEN_KIELI]]);
  });

  // Chromium ohittaa äänettömästi kielen, jolle ei ole kielipakettia ('fi-FI'), ja käyttää
  // järjestelmän kieltä: englanninkielisellä Macilla päivät näkyivät muodossa mm/dd/yyyy.
  it('käyttää kielipaketin täsmällistä nimeä', () => {
    expect(SOVELLUKSEN_KIELI).toBe('fi');
  });

  it.runIf(process.platform === 'darwin')('kielipaketti on Electronin mukana', () => {
    const electron = dirname(createRequire(import.meta.url).resolve('electron/package.json'));
    const kehys = join(
      electron,
      'dist/Electron.app/Contents/Frameworks/Electron Framework.framework',
    );
    // Electronin binääri puuttuu asennuksista, joissa sen latausskripti on ohitettu.
    if (!existsSync(kehys)) return;
    expect(existsSync(join(kehys, 'Resources', `${SOVELLUKSEN_KIELI}.lproj`, 'locale.pak'))).toBe(
      true,
    );
  });
});
