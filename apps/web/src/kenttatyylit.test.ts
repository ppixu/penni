import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** jsdom ei lataa tyylitiedostoa, joten varmistetaan, että palautussääntö on olemassa. */
describe('otsikkolabelin sisällä olevat kentät', () => {
  it('palautetaan leipätekstiksi globaalilla säännöllä', () => {
    const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8');
    const m =
      /label\[class\*="tracking-\[0\.6px\]"\] :is\(input, select, textarea\) \{([^}]*)\}/.exec(css);
    expect(m).not.toBeNull();
    const sisalto = m?.[1] ?? '';
    for (const r of [
      'color: var(--text)',
      'font-weight: 400',
      'letter-spacing: normal',
      'text-transform: none',
      'font-size: 13px',
    ])
      expect(sisalto).toContain(r);
  });

  it('otsikkoluokka on edelleen käytössä lomakkeissa, joita sääntö koskee', () => {
    const tositeEditori = readFileSync(
      join(process.cwd(), 'src/editori/TositeEditori.tsx'),
      'utf8',
    );
    expect(tositeEditori).toContain('tracking-[0.6px]');
  });
});
