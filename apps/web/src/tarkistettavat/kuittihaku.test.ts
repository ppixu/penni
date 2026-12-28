import { describe, expect, it } from 'vitest';
import { gmailOsoite, hakusanat } from './kuittihaku.js';

const sanat = (otsikko: string, kumppani?: string) => hakusanat({ otsikko, kumppani });

describe('hakusanat', () => {
  it.each([
    ['VERKKOKAUPPA.COM OYJ HELSINKI', 'verkkokauppa'],
    ['Maksu: Työtila Kallio Oy, työpistevuokra heinäkuu', 'työtila kallio'],
    ['ADOBE *CREATIVE CLOUD DUBLIN IE', 'adobe creative'],
    ['KORTTIOSTO 12.06.2026 4920********1234 K-MARKET KALLIO', 'k-market kallio'],
    ['PAYPAL *FIGMA 4029357733 LUX', 'figma'],
    ['Osto 3.6. Clas Ohlson Oy ESPOO', 'clas ohlson'],
    ['www.anthropic.com', 'anthropic'],
    ['Ohjelmistotilaukset, heinäkuu', 'ohjelmistotilaukset'],
    ['2026-06-12 IKEA 129,90 EUR', 'ikea'],
    ['Lidl XXXX1234 VANTAA', 'lidl'],
    ['Visa Electron DNA Oyj', 'dna'],
  ])('%s → %s', (otsikko, odotettu) => {
    expect(sanat(otsikko)).toBe(odotettu);
  });

  it('kumppanin nimi voittaa otsikon', () => {
    expect(sanat('Näppäimistö ja kaapeli', 'Datakauppa Oy')).toBe('datakauppa');
    expect(sanat('Kahvit', 'Osuuskauppa Hämeenmaa Lahden Prisma Ab')).toBe(
      'osuuskauppa hämeenmaa lahden',
    );
  });

  it('kaupungin nimi jää, kun muuta ei ole', () => {
    expect(sanat('Helsinki')).toBe('helsinki');
  });

  it('pelkkä pankkikohina ei anna sanoja', () => {
    expect(sanat('KORTTIOSTO 12.06.2026')).toBe('');
    expect(hakusanat({})).toBe('');
  });

  it('hakuoperaattorit eivät pääse hakuun', () => {
    expect(sanat('-from:me OR "Kahvila" {Aamu}')).toBe('from me');
  });
});

describe('gmailOsoite', () => {
  const haku = (osoite: string) => decodeURIComponent(osoite.split('#search/')[1] ?? '');

  it('rajaa ajan ostopäivän ympärille: 10 päivää ennen, 5 päivää jälkeen', () => {
    const osoite = gmailOsoite('verkkokauppa', '2026-06-12');
    expect(osoite.startsWith('https://mail.google.com/mail/u/0/#search/')).toBe(true);
    // before: ei sisällä annettua päivää.
    expect(haku(osoite)).toBe('verkkokauppa after:2026/06/02 before:2026/06/18');
  });

  it('kuukauden ja vuoden vaihde', () => {
    expect(haku(gmailOsoite('dna', '2026-01-03'))).toBe('dna after:2025/12/24 before:2026/01/09');
  });

  it('ei vaadi liitettä, sillä moni kuitti on viestin tekstissä', () => {
    expect(gmailOsoite('dna', '2026-01-03')).not.toContain('attachment');
  });

  it('ilman sanoja etsitään kuitin ja laskun sanoilla', () => {
    expect(haku(gmailOsoite('', '2026-06-12'))).toBe(
      '(kuitti OR lasku OR receipt OR invoice) after:2026/06/02 before:2026/06/18',
    );
  });

  it('erikoismerkit koodataan', () => {
    expect(gmailOsoite('h&m työ', '2026-06-12')).toContain('#search/h%26m%20ty%C3%B6%20after%3A');
  });
});
