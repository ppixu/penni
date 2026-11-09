import perustilit from '../../../charts/penni/perustilit.json' with { type: 'json' };

/**
 * `piilotilit` setting for a new sole trader's book: every leaf account of the chart except the
 * starter accounts (`perustilit.json` → `pienyrittaja`), comma-separated in ascending order.
 * Headings are never hidden. The chart itself stays complete, so report formulas keep working
 * and a hidden account can be brought back from the chart view.
 */
export function pienyrittajanPiilotilit(tilit: readonly Record<string, unknown>[]): string {
  const nakyvat = new Set(perustilit.pienyrittaja);
  return tilit
    .filter((t) => !String(t.tyyppi ?? '').startsWith('H'))
    .map((t) => Number(t.numero))
    .filter((n) => Number.isInteger(n) && n > 0 && !nakyvat.has(n))
    .sort((a, b) => a - b)
    .join(',');
}
