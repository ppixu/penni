import { lueMuisti, tallennaMuisti } from '@/lib/muisti';

/** Missä käyttäjän sähköposti on: Gmailin haun voi avata, muulle kopioidaan hakusanat. */
export type Sahkoposti = 'gmail' | 'muu';

const NAKYMA = 'sahkoposti';

export function lueSahkoposti(): Sahkoposti {
  return lueMuisti(NAKYMA) === 'muu' ? 'muu' : 'gmail';
}

export function tallennaSahkoposti(s: Sahkoposti): void {
  tallennaMuisti(NAKYMA, s);
}
