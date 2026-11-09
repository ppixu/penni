import { oletusTilit } from '@penni/charts';
import { describe, expect, it } from 'vitest';
import { OLETUS_SYOTE, luoKirjanpidonSiemen } from './luoSiemen.js';
import { luoPaikallinenClient } from './makeClient.js';

// makeClient('local') on nyt async ja avaa OPFS-kannan Workerissa — sitä ei voi ajaa Node/jsdomissa.
// Siemen → tilikartta -käytös on kuitenkin backend-riippumaton (conformance todistaa sen memory/
// sqlite/opfs-ajureilla), joten testataan se synkronisen muistiapurin (luoPaikallinenClient) kautta.
describe('paikallinen kirjanpito (siemen)', () => {
  it('luo kirjanpidon koko Pennin tilikartalla', async () => {
    const client = luoPaikallinenClient(luoKirjanpidonSiemen(OLETUS_SYOTE));
    const init = await client.haeInit();
    // Varasto avaimittaa kartan parilla (numero, taso) (Storage-sopimus: putTili(numero, data),
    // taso johdetaan data.tyyppistä), joten tili ja eritasoinen otsikko samalla numerolla eivät
    // törmää: jokainen kartan rivi säilyy.
    expect(init.tilit).toHaveLength(oletusTilit.length);
  });

  it('siementää raporttilayoutit asetuksiin', async () => {
    const client = luoPaikallinenClient(luoKirjanpidonSiemen(OLETUS_SYOTE));
    const asetukset = await client.haeAsetukset();
    expect(asetukset.Nimi).toBe('Oma kirjanpito');
    expect(asetukset['tulos/yleinen']).toBeDefined();
  });
});
