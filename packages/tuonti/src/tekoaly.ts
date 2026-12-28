/**
 * Tekoälylle annettavan yhteyden kokoaminen. Sekä sivu (kopioitava asetus) että työpöydän
 * pääprosessi (Claude Desktopin asetustiedosto) käyttävät tätä, jotta ne eivät voi erota
 * toisistaan. Oma alipolku `@penni/tuonti/tekoaly`: ei riippuvuuksia, joten kelpaa selaimeen.
 */

/** Tekoälylle annettavan yhteyden asetukset. */
export interface Yhteys {
  /** Binääri ja sen kiinteät argumentit (ks. TekoalyTiedot). */
  komento: readonly string[];
  kirja: string;
  /** Kansio, josta tekoäly saa lukea tiliotteita ja kuitteja. */
  kansio: string | null;
  vainLuku: boolean;
  /** Näytä palkat ja yksityishenkilöt. */
  palkat: boolean;
}

/** MCP-palvelimen käynnistys argumentteina, ilman kuoren lainausmerkkejä. */
export function palvelimenKomento(y: Yhteys): string[] {
  return [
    ...y.komento,
    'mcp',
    '--kirja',
    y.kirja,
    // Vain luku -tilassa palvelin ei avaa tiedostoja, joten kansiota ei tarvita.
    ...(y.kansio !== null && !y.vainLuku ? ['--kansio', y.kansio] : []),
    ...(y.vainLuku ? ['--vain-luku'] : []),
    ...(y.palkat ? ['--palkat'] : []),
  ];
}

/** Asetustiedoston `mcpServers.penni`-kohta. */
export interface McpMerkinta {
  command: string;
  args: string[];
}

export function mcpMerkinta(y: Yhteys): McpMerkinta {
  const [command = '', ...args] = palvelimenKomento(y);
  return { command, args };
}
