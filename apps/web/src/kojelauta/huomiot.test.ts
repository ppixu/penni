import type { Tilikausi } from '@penni/engine';
import type { Cents } from '@penni/euro';
import { describe, expect, it } from 'vitest';
import { type HuomioSyote, kojelaudanHuomiot } from './huomiot.js';

const K25 = { alkaa: '2025-01-01', loppuu: '2025-12-31' } as Tilikausi;
const K26 = { alkaa: '2026-01-01', loppuu: '2026-12-31' } as Tilikausi;

function syote(muutos: Partial<HuomioSyote> = {}): HuomioSyote {
  return {
    tanaan: '2026-10-25',
    asetukset: { AlvVelvollinen: 'false' },
    tilikaudet: [K25, K26],
    kausiKk: 3,
    alvIlmoitettuAsti: undefined,
    luonnoksia: 0,
    puuttuviaKuitteja: 0,
    vastaavaa: 100,
    vastattavaa: 100,
    ...muutos,
  };
}

const avaimet = (s: HuomioSyote) => kojelaudanHuomiot(s).map((h) => h.avain);

describe('kojelaudanHuomiot', () => {
  it('kunnossa olevassa kirjassa ei huomioita', () => {
    expect(
      avaimet(syote({ asetukset: { AlvVelvollinen: 'false', TilitPaatetty: '2025-12-31' } })),
    ).toEqual([]);
  });

  it('tase ei täsmää on virhe ja ylimpänä', () => {
    const h = kojelaudanHuomiot(syote({ vastaavaa: 100, vastattavaa: 90, luonnoksia: 2 }));
    expect(h[0]).toMatchObject({ avain: 'tase', taso: 'virhe' });
  });

  it('alv: myöhässä oleva ilmoitus on varoitus', () => {
    // Q2 2026 erääntyi 12.8.2026.
    const h = kojelaudanHuomiot(
      syote({ asetukset: { AlvVelvollinen: 'true' }, alvIlmoitettuAsti: '2026-03-31' }),
    );
    expect(h.find((x) => x.avain === 'alv')).toMatchObject({
      taso: 'varoitus',
      otsikko: 'Alv-ilmoitus on myöhässä',
    });
  });

  it('alv: kaksi viikkoa eräpäivään on vinkki, kauempana ei mitään', () => {
    // Q3 2026 erääntyy 12.11.2026.
    const alv = { asetukset: { AlvVelvollinen: 'true' }, alvIlmoitettuAsti: '2026-06-30' };
    expect(avaimet(syote({ ...alv, tanaan: '2026-11-05' }))).toContain('alv');
    expect(avaimet(syote({ ...alv, tanaan: '2026-10-25' }))).not.toContain('alv');
  });

  it('alv: erääntyvän kauden summa on mukana, kun se tiedetään', () => {
    const alv = {
      asetukset: { AlvVelvollinen: 'true' },
      alvIlmoitettuAsti: '2026-06-30',
      tanaan: '2026-11-05',
    };
    const teksti = (alvMaksettava?: Cents) =>
      kojelaudanHuomiot(syote({ ...alv, alvMaksettava })).find((x) => x.avain === 'alv')?.teksti;
    expect(teksti()).toMatch(/12\.11\.2026\.$/);
    expect(teksti(504_637 as Cents)).toMatch(/Maksettavaa kirjausten mukaan 5\s046,37\s€\.$/);
    expect(teksti(-1_000 as Cents)).toMatch(/Palautusta kirjausten mukaan 10,00\s€\.$/);
  });

  it('alv: lukittu mutta maksamaton kausi näkyy eräpäivään asti', () => {
    const maksamatonAlv = {
      kausi: { alkupvm: '2026-07-01', loppupvm: '2026-09-30' },
      maksettava: 504_637 as Cents,
    };
    const h = kojelaudanHuomiot(syote({ maksamatonAlv })).find((x) => x.avain === 'alvmaksu');
    expect(h?.otsikko).toMatch(/^Ilmoita ja maksa alv 5\s046,37\s€$/);
    expect(h?.teksti).toContain('12.11.2026');
    expect(avaimet(syote({ maksamatonAlv, tanaan: '2026-11-13' }))).not.toContain('alvmaksu');
  });

  it('alv: kesken vuotta aloitetulle ei väitetä aiempia kausia myöhästyneiksi', () => {
    const alv = { asetukset: { AlvVelvollinen: 'true' }, tilikaudet: [K26] };
    expect(avaimet(syote(alv))).toContain('alv');
    expect(avaimet(syote({ ...alv, ensimmainenKirjaus: '2026-10-05' }))).not.toContain('alv');
  });

  it('luonnokset näkyvät määränä', () => {
    expect(kojelaudanHuomiot(syote({ luonnoksia: 3 }))[0]?.otsikko).toBe(
      '3 luonnosta odottaa kirjausta',
    );
  });

  it('luonnokset ja puuttuvat kuitit vievät tarkistettaviin omille välilehdilleen', () => {
    const h = kojelaudanHuomiot(syote({ luonnoksia: 1, puuttuviaKuitteja: 4 }));
    expect(h.map((x) => [x.avain, x.taso, x.linkki])).toEqual([
      ['luonnokset', 'vinkki', { to: '/tarkistettavat', label: 'Näytä luonnokset' }],
      [
        'kuitit',
        'vinkki',
        { to: '/tarkistettavat', search: { nayta: 'kuitit' }, label: 'Etsi kuitit' },
      ],
    ]);
    expect(h[1]?.otsikko).toBe('4 kuittia puuttuu');
    expect(kojelaudanHuomiot(syote({ puuttuviaKuitteja: 1 }))[0]?.otsikko).toBe(
      'Yksi kuitti puuttuu',
    );
  });

  it('uusi tilikausi alle 30 pv ennen viimeisen kauden loppua', () => {
    expect(avaimet(syote({ tanaan: '2026-12-10' }))).toContain('uusikausi');
    expect(avaimet(syote({ tanaan: '2026-11-20' }))).not.toContain('uusikausi');
  });

  it('tilinpäätös 2 pv – 5 kk kauden jälkeen, ellei kautta ole lukittu', () => {
    expect(avaimet(syote({ tanaan: '2026-03-01' }))).toContain('tilinpaatos-2025-01-01');
    expect(
      avaimet(syote({ tanaan: '2026-03-01', asetukset: { TilitPaatetty: '2025-12-31' } })),
    ).not.toContain('tilinpaatos-2025-01-01');
    expect(avaimet(syote({ tanaan: '2026-07-01' }))).not.toContain('tilinpaatos-2025-01-01');
  });
});
