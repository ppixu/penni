import { describe, expect, it } from 'vitest';
import { luettavaNimi } from './luettavaNimi.js';

describe('luettavaNimi', () => {
  it.each([
    ['KUVAPANKKI LUMO OY', 'Kuvapankki Lumo Oy'],
    ['PYSÄKÖINTI KESKUSTA OY', 'Pysäköinti Keskusta Oy'],
    ['VR', 'VR'],
    ['K-MARKET ÄHTÄRI', 'K-Market Ähtäri'],
    ['MUSTERFIRMA GMBH', 'Musterfirma GmbH'],
    ['Taksi Sininen', 'Taksi Sininen'],
    ['iCLOUD', 'iCLOUD'],
    ['', ''],
  ])('%s → %s', (nimi, luettava) => {
    expect(luettavaNimi(nimi)).toBe(luettava);
  });
});
