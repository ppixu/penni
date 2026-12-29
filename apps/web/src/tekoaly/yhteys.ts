import type { TekoalyTiedot } from '@penni/tuonti';
import { type Yhteys, mcpMerkinta, palvelimenKomento } from '@penni/tuonti/tekoaly';

export { type Yhteys, palvelimenKomento };

/** Selaimessa ja demossa näytettävät polut. */
export const ESIMERKKI: TekoalyTiedot = {
  komento: ['/Applications/Penni.app/Contents/MacOS/Penni'],
  kirja: '/Users/oma/Documents/Yritys.penni',
  este: null,
};
export const ESIMERKKIKANSIO = '/Users/oma/Documents/Kuitit';

/** Argumentti sh-, bash- ja zsh-kuorelle: heittomerkkien sisällä vain ' on erikoismerkki. */
export function kuorelle(argumentti: string): string {
  if (/^[A-Za-z0-9_/.:@%+,-]+$/.test(argumentti)) return argumentti;
  return `'${argumentti.replaceAll("'", "'\\''")}'`;
}

export function komentorivi(argumentit: readonly string[]): string {
  return argumentit.map(kuorelle).join(' ');
}

/** `--scope user`: yhteys toimii kaikissa kansioissa, ei vain siinä, jossa komento ajettiin. */
export function claudeCodeKomento(y: Yhteys): string {
  return `claude mcp add --scope user penni -- ${komentorivi(palvelimenKomento(y))}`;
}

export function codexKomento(y: Yhteys): string {
  return `codex mcp add penni -- ${komentorivi(palvelimenKomento(y))}`;
}

/** Claude Desktopin claude_desktop_config.json; sama muoto käy useimpiin muihinkin ohjelmiin. */
export function jsonAsetus(y: Yhteys): string {
  return JSON.stringify({ mcpServers: { penni: mcpMerkinta(y) } }, null, 2);
}

/** Polun viimeinen osa näytettäväksi. */
export function tiedostonNimi(polku: string): string {
  return polku.split(/[\\/]/).filter(Boolean).pop() ?? polku;
}
