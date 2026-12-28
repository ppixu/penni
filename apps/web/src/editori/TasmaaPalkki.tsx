import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { type Cents, muotoileEuro } from '@penni/euro';

/** Tier-0 drives 'tyhja' (no amounts yet, neutral), 'ok' (green) and 'block' (red); 'warn'
 *  (amber) = balanced, but debet and kredit look swapped (nurinpain). */
export type TasmaaTila = 'tyhja' | 'ok' | 'block' | 'warn';

const TYYLI: Record<TasmaaTila, string> = {
  tyhja: 'border-[var(--border)] font-medium text-[var(--text-muted)]',
  ok: 'bg-[var(--positive-soft)] border-[var(--positive-border)] text-[var(--positive)]',
  block: 'bg-[var(--danger-soft)] border-[var(--danger)] text-[var(--danger)]',
  warn: 'bg-[var(--surface)] border-[var(--warning)] text-[var(--warning)]',
};

const KESKEN = 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--text)]';

export function TasmaaPalkki({
  tila,
  erotus,
  onVaihdaPuolet,
  id,
  ohje,
  onLisaaRivi,
}: {
  tila: TasmaaTila;
  erotus: Cents;
  /** Varoituksen painike "Vaihda debet ja kredit"; puuttuu = ei painiketta. */
  onVaihdaPuolet?: (() => void) | undefined;
  /** Tallennuspainikkeet viittaavat palkkiin (aria-describedby): se kertoo, miksi ne odottavat. */
  id?: string | undefined;
  /** Mitä käyttäjän pitää vielä tehdä ("Valitse vielä, miltä tililtä maksoit."). */
  ohje?: string | undefined;
  /** Keskeneräisen kirjauksen painike "Valitse tili"; puuttuu = ei painiketta. */
  onLisaaRivi?: (() => void) | undefined;
}) {
  return (
    <div
      id={id}
      // biome-ignore lint/a11y/useSemanticElements: tyylitelty täsmäyspalkki vaatii <div>:n eikä <output>:ia
      role="status"
      aria-live="polite"
      className={cn(
        'sticky bottom-0 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-card)] border px-[14px] py-[9px] text-[12.5px] font-semibold tabular-nums',
        // Kesken oleva kirjaus ei ole virhe: punainen vain, kun summat eroavat eikä neuvoa ole.
        ohje && tila !== 'tyhja' ? KESKEN : TYYLI[tila],
      )}
    >
      {tila === 'tyhja' ? (
        <span>{ohje ?? 'Ei vielä summia'}</span>
      ) : tila === 'ok' ? (
        <>
          <span>✓ Täsmää</span>
          {ohje ? <span>{ohje}</span> : null}
        </>
      ) : tila === 'warn' ? (
        <>
          <span>Täsmää, mutta puolet näyttävät olevan väärin päin</span>
          {onVaihdaPuolet ? (
            <Button variant="sec" size="compact" type="button" onClick={onVaihdaPuolet}>
              Vaihda debet ja kredit
            </Button>
          ) : null}
        </>
      ) : (
        <>
          {ohje ? <span>{ohje}</span> : null}
          <span className="flex items-center gap-3">
            <span>Erotus {muotoileEuro(erotus)}</span>
            {onLisaaRivi ? (
              <Button variant="sec" size="compact" type="button" onClick={onLisaaRivi}>
                Valitse tili
              </Button>
            ) : null}
          </span>
        </>
      )}
    </div>
  );
}
