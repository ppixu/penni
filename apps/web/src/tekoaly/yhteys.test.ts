import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  type Yhteys,
  claudeCodeKomento,
  codexKomento,
  jsonAsetus,
  komentorivi,
  kuorelle,
  palvelimenKomento,
} from './yhteys';

const PENNI = '/Applications/Penni.app/Contents/MacOS/Penni';
const yhteys = (muutos: Partial<Yhteys> = {}): Yhteys => ({
  komento: [PENNI],
  kirja: '/Users/a/kirja.penni',
  kansio: null,
  vainLuku: false,
  palkat: false,
  ...muutos,
});

const HANKALAT = [
  "/Users/a/Olli's kirja.penni",
  '/Users/a/"Oy" $HOME `id` \\ !.penni',
  '/Users/a/Äiti & kumpp. (2026);*.penni',
  "''",
  '',
];

describe('tekoälyn yhteyskomento', () => {
  it('jättää yksinkertaiset polut ennalleen ja lainaa muut', () => {
    expect(kuorelle('/Users/a/kirja.penni')).toBe('/Users/a/kirja.penni');
    expect(kuorelle('/Users/a/oma kirja.penni')).toBe("'/Users/a/oma kirja.penni'");
    expect(kuorelle("Olli's")).toBe("'Olli'\\''s'");
    expect(kuorelle('~/x')).toBe("'~/x'");
  });

  it('oikea kuori lukee lainatut argumentit takaisin sellaisinaan', () => {
    const komento = `printf '%s\\n' ${komentorivi(HANKALAT)}`;
    const ulos = execFileSync('/bin/sh', ['-c', komento], { encoding: 'utf8' });
    expect(ulos.split('\n').slice(0, -1)).toEqual(HANKALAT);
  });

  it('Claude Code ja Codex: komento avoimelle kirjalle ja kansiolle', () => {
    const y = yhteys({ kirja: "/Users/a/Olli's kirja.penni", kansio: '/Users/a/Kuitit' });
    const loppu = `${PENNI} mcp --kirja '/Users/a/Olli'\\''s kirja.penni' --kansio /Users/a/Kuitit`;
    expect(claudeCodeKomento(y)).toBe(`claude mcp add --scope user penni -- ${loppu}`);
    expect(codexKomento(y)).toBe(`codex mcp add penni -- ${loppu}`);
  });

  it('valinnat muuttuvat lipuiksi; vain luku ei tarvitse kansiota', () => {
    expect(palvelimenKomento(yhteys()).slice(1)).toEqual([
      'mcp',
      '--kirja',
      '/Users/a/kirja.penni',
    ]);
    const kaikki = palvelimenKomento(yhteys({ kansio: '/k', vainLuku: true, palkat: true }));
    expect(kaikki.slice(4)).toEqual(['--vain-luku', '--palkat']);
  });

  it('JSON-asetus säilyttää hankalatkin polut', () => {
    for (const kirja of HANKALAT) {
      const { mcpServers } = JSON.parse(jsonAsetus(yhteys({ kirja })));
      expect(mcpServers.penni).toEqual({ command: PENNI, args: ['mcp', '--kirja', kirja] });
    }
  });
});
