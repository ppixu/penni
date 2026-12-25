import { describe, expect, it } from 'vitest';
import { listanPaikka } from './listanPaikka.js';

const NAYTTO = { leveys: 1200, korkeus: 800 };
const kentta = (left: number, width: number, top = 100) => ({
  left,
  right: left + width,
  top,
  bottom: top + 20,
  width,
});

describe('listanPaikka', () => {
  it('kapean sarakkeen lista on 340 px ja alkaa kentän vasemmasta reunasta', () => {
    expect(listanPaikka(kentta(200, 150), NAYTTO)).toEqual({
      left: 200,
      width: 340,
      top: 124,
      maxHeight: 220,
    });
  });

  it('leveän kentän lista on kentän levyinen', () => {
    expect(listanPaikka(kentta(200, 500), NAYTTO)).toMatchObject({ left: 200, width: 500 });
  });

  it('oikean reunan paneelissa lista tasataan kentän oikeaan reunaan', () => {
    expect(listanPaikka(kentta(898, 284), NAYTTO)).toMatchObject({ left: 842, width: 340 });
  });

  it('ei ole näyttöä leveämpi, ja pysyy näytöllä, kun kumpikaan reuna ei käy', () => {
    expect(listanPaikka(kentta(20, 150), { leveys: 320, korkeus: 800 })).toMatchObject({
      left: 8,
      width: 304,
    });
    expect(listanPaikka(kentta(100, 150), { leveys: 400, korkeus: 800 })).toMatchObject({
      left: 52,
      width: 340,
    });
  });

  it('näytön alareunassa lista avautuu ylöspäin', () => {
    expect(listanPaikka(kentta(200, 150, 700), NAYTTO)).toEqual({
      left: 200,
      width: 340,
      bottom: 104,
      maxHeight: 220,
    });
  });

  it('korkeus rajataan tilaan, kun kumpikin suunta on ahdas', () => {
    expect(listanPaikka(kentta(200, 150, 100), { leveys: 1200, korkeus: 300 })).toMatchObject({
      top: 124,
      maxHeight: 168,
    });
  });
});
