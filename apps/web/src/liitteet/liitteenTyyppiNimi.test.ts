import { describe, expect, it } from 'vitest';
import { liitteenTyyppiNimi } from './liitteenTyyppiNimi.js';

describe('liitteenTyyppiNimi', () => {
  it.each([
    ['application/pdf', 'kuitti.pdf', 'PDF'],
    ['image/jpeg', 'kuva.jpg', 'JPEG'],
    ['image/png', 'kuva.png', 'PNG'],
    ['image/webp', 'kuva.webp', 'WebP'],
    ['image/gif', 'kuva.gif', 'GIF'],
    ['image/heic', 'kuva.heic', 'HEIC'],
    ['text/plain', 'a.txt', 'Teksti'],
    ['text/html', 'a.html', 'HTML'],
    ['application/xml', 'a.xml', 'XML'],
    ['application/zip', 'a.zip', 'ZIP'],
  ])('muuttaa %s -> %s', (tyyppi, nimi, odotettu) => {
    expect(liitteenTyyppiNimi(tyyppi, nimi)).toBe(odotettu);
  });

  it('ohittaa parametrit ja kirjainkoon', () => {
    expect(liitteenTyyppiNimi('Application/PDF; charset=binary', 'x')).toBe('PDF');
  });

  it('putoaa tunnistamattomalla tyypillä tiedostopäätteeseen', () => {
    expect(liitteenTyyppiNimi('application/x-foo', 'raportti.docx')).toBe('DOCX');
    expect(liitteenTyyppiNimi('', 'raportti.Numbers')).toBe('NUMBERS');
  });

  it('ilman päätettä ja tunnettua tyyppiä palauttaa tyhjän', () => {
    expect(liitteenTyyppiNimi('application/octet-stream', 'kuitti')).toBe('');
    expect(liitteenTyyppiNimi('', '.piilo')).toBe('');
  });

  it('ei palauta Object.prototypen jäseniä MIME-tyyppinä', () => {
    for (const mime of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      const tulos = liitteenTyyppiNimi(mime, 'kuitti');
      expect(typeof tulos).toBe('string');
      expect(tulos).toBe('');
    }
    expect(liitteenTyyppiNimi('constructor', 'a.pdf')).toBe('PDF');
  });

  it('siivoaa ja rajaa tiedostopäätteen', () => {
    expect(liitteenTyyppiNimi('', 'a.verylongextension')).toBe('VERYLONG');
    expect(liitteenTyyppiNimi('', 'a.<b>x!')).toBe('BX');
    expect(liitteenTyyppiNimi('', 'a.<>')).toBe('');
  });
});
