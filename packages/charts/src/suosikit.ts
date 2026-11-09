import perustilit from '../../../charts/penni/perustilit.json' with { type: 'json' };

const { yhteiset, alv, toiminimi, yhtio } = perustilit.suosikit;

/**
 * Default favourites for a new book (`suosikkitilit` setting), shown on the Favourites tab of the
 * chart and the account picker: the common accounts, the VAT accounts for a VAT-registered
 * business, and either the owner's private accounts (sole trader) or the self-assessed tax
 * liability (other forms). Ascending order.
 */
export function oletusSuosikit(muoto: string, alvVelvollinen: boolean): number[] {
  return [
    ...yhteiset,
    ...(alvVelvollinen ? alv : []),
    ...(muoto === 'tmi' ? toiminimi : yhtio),
  ].sort((a, b) => a - b);
}
