import { describe, expect, it } from 'vitest';
import { komentorivinArgumentit } from './komentorivi.js';

const PENNI = '/Applications/Penni.app/Contents/MacOS/Penni';
const paketti = { kehitys: false, mas: false };

describe('komentorivinArgumentit', () => {
  it('komentosana ensimmäisenä argumenttina on komentorivikäyttöä', () => {
    const argv = [PENNI, 'mcp', '--kirja', '/Users/a b/kirja.penni'];
    expect(komentorivinArgumentit(argv, paketti)).toEqual(argv.slice(1));
    expect(komentorivinArgumentit([PENNI, 'puuttuvat-kuitit'], paketti)).toEqual([
      'puuttuvat-kuitit',
    ]);
  });

  it('kehityksessä skriptin polku ohitetaan', () => {
    expect(
      komentorivinArgumentit(['electron', 'dist/kaynnistys.js', 'mcp'], {
        kehitys: true,
        mas: false,
      }),
    ).toEqual(['mcp']);
    expect(
      komentorivinArgumentit(['electron', 'dist/kaynnistys.js'], { kehitys: true, mas: false }),
    ).toBeNull();
  });

  it.each([
    [[]],
    [['-psn_0_12345']],
    [['--user-data-dir=/tmp/x', 'mcp']],
    [['/Users/a/kirja.penni']],
    [['kirja.penni']],
    [['']],
  ])('tavallinen käynnistys: %j', (argumentit) => {
    expect(komentorivinArgumentit([PENNI, ...argumentit], paketti)).toBeNull();
  });

  it('App Storen koonnissa komentoriviä ei ole', () => {
    expect(komentorivinArgumentit([PENNI, 'mcp'], { kehitys: false, mas: true })).toBeNull();
  });
});
