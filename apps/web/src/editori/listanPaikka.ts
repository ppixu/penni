/** Pudotuslistan vähimmäisleveys: pitkät tilinnimet mahtuvat kapeassakin sarakkeessa. */
const MIN_LEVEYS = 340;
const MAX_KORKEUS = 220;
/** Lista ei kutistu tätä matalammaksi, vaikka tila loppuisi. */
const MIN_KORKEUS = 80;
const RAKO = 4;
const REUNAVARA = 8;

export type ListanPaikka = {
  left: number;
  width: number;
  maxHeight: number;
  /** Alaspäin avautuva lista. */
  top?: number;
  /** Ylöspäin avautuva lista: etäisyys näytön alareunasta. */
  bottom?: number;
};

/**
 * Listan paikka näytöllä (position: fixed). Kiinteä sijoitus, jottei kapea vierivä paneeli
 * (tiliotteen tuonnin oikea reuna) leikkaa kenttäänsä leveämpää listaa. Vasemmat reunat
 * kohdakkain, tai oikeat, jos lista ei muuten mahdu; alareunassa lista avautuu ylöspäin.
 */
export function listanPaikka(
  kentta: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom' | 'width'>,
  naytto: { leveys: number; korkeus: number },
): ListanPaikka {
  const width = Math.min(Math.max(kentta.width, MIN_LEVEYS), naytto.leveys - 2 * REUNAVARA);
  const viimeinenLeft = naytto.leveys - REUNAVARA - width;
  const left =
    kentta.left <= viimeinenLeft
      ? Math.max(kentta.left, REUNAVARA)
      : kentta.right - width >= REUNAVARA
        ? Math.min(kentta.right - width, viimeinenLeft)
        : viimeinenLeft;

  const alla = naytto.korkeus - kentta.bottom - RAKO - REUNAVARA;
  const ylla = kentta.top - RAKO - REUNAVARA;
  const ylos = alla < MAX_KORKEUS && ylla > alla;
  const maxHeight = Math.max(MIN_KORKEUS, Math.min(MAX_KORKEUS, ylos ? ylla : alla));
  return {
    left,
    width,
    maxHeight,
    ...(ylos ? { bottom: naytto.korkeus - kentta.top + RAKO } : { top: kentta.bottom + RAKO }),
  };
}
