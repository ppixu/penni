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

export function TasmaaPalkki({
  tila,
  erotus,
  onVaihdaPuolet,
}: {
  tila: TasmaaTila;
  erotus: Cents;
  /** Varoituksen painike "Vaihda debet ja kredit"; puuttuu = ei painiketta. */
  onVaihdaPuolet?: (() => void) | undefined;
}) {
  return (
    <div
      // biome-ignore lint/a11y/useSemanticElements: tyylitelty täsmäyspalkki vaatii <div>:n eikä <output>:ia
      role="status"
      aria-live="polite"
      className={cn(
        'sticky bottom-0 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-card)] border px-[14px] py-[9px] text-[12.5px] font-semibold tabular-nums',
        TYYLI[tila],
      )}
    >
      {tila === 'tyhja' ? (
        <span>Ei vielä summia</span>
      ) : tila === 'ok' ? (
        <span>✓ Täsmää</span>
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
        <span>Erotus {muotoileEuro(erotus)}</span>
      )}
    </div>
  );
}
