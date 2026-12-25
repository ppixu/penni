export interface Alue {
  alku: string;
  loppu: string;
}

export interface KaavaTiedot {
  otsikko: boolean; // 'h'/'H' — header row (no value, not accumulated)
  naytaTyhja: boolean; // 'S' or 'H' — render even when empty
  laskeSummaan: boolean; // NOT '==' — add this row's sum to the running total
  lisaaValisumma: boolean; // '=' (and not '==') — emit the running subtotal
  naytaErittelyt: boolean; // '*' — per-account detail
  vainTulot: boolean; // '+' — income accounts only
  vainMenot: boolean; // '-' — expense accounts only
  alueet: Alue[];
}

export function jasennaKaava(kaava: string): KaavaTiedot {
  const alueet: Alue[] = [];
  for (const [, alku = '', loppu] of kaava.matchAll(/(\d{1,8})(?:\.\.(\d{0,8}))?/g)) {
    alueet.push({ alku, loppu: loppu || alku });
  }
  const laskeSummaan = !kaava.includes('==');
  return {
    otsikko: /[hH]/.test(kaava),
    naytaTyhja: /[SH]/.test(kaava),
    laskeSummaan,
    lisaaValisumma: laskeSummaan && kaava.includes('='),
    naytaErittelyt: kaava.includes('*'),
    vainTulot: kaava.includes('+'),
    vainMenot: kaava.includes('-'),
    alueet,
  };
}

export function tilitAlueille(alueet: readonly Alue[], tilit: readonly string[]): number[] {
  const osumat = new Set<number>();
  for (const tili of tilit) {
    if (
      alueet.some(
        ({ alku, loppu }) =>
          tili.slice(0, alku.length) >= alku && tili.slice(0, loppu.length) <= loppu,
      )
    ) {
      osumat.add(Number(tili));
    }
  }
  return [...osumat];
}
