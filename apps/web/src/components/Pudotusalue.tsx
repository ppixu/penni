import { cn } from '@/lib/utils';
import { ReceiptText } from 'lucide-react';
import { type DragEvent, useState } from 'react';

/**
 * Tiedostovalinta pudotusalueena: klikkaus avaa tiedostodialogin, tiedostot voi myös vetää
 * ja pudottaa. Varsinainen <input type=file> on piilotettu (sr-only), mutta saavutettava
 * `otsikko`-nimellä.
 */
export function Pudotusalue({
  otsikko,
  ohje,
  accept,
  monta = true,
  onValitse,
  className,
  korostettu = false,
}: {
  otsikko: string;
  ohje: string;
  accept?: string | undefined;
  /** Salli usean tiedoston valinta kerralla (oletus). */
  monta?: boolean;
  onValitse: (tiedostot: File[]) => void;
  className?: string | undefined;
  /** Iso, kuvakkeellinen alue, kun tiedosto on sivun luonteva aloitus. */
  korostettu?: boolean | undefined;
}) {
  const [paalla, setPaalla] = useState(false);
  const pudota = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setPaalla(false);
    const tiedostot = [...e.dataTransfer.files];
    onValitse(monta ? tiedostot : tiedostot.slice(0, 1));
  };
  return (
    <label
      onDragOver={(e) => {
        e.preventDefault();
        setPaalla(true);
      }}
      onDragLeave={() => setPaalla(false)}
      onDrop={pudota}
      className={cn(
        'flex flex-1 cursor-pointer flex-col gap-1 rounded-[10px] border border-dashed border-[var(--border-strong)] px-4 py-3 text-[12.5px]',
        'focus-within:border-[var(--accent)] focus-within:ring-[3px] focus-within:ring-[var(--focus-ring)]',
        korostettu &&
          'min-h-[200px] items-center justify-center gap-2 border-2 border-[var(--accent)] px-6 py-8 text-center text-[13px]',
        paalla && 'border-[var(--accent)] bg-[var(--accent-soft)]',
        className,
      )}
    >
      {korostettu ? <ReceiptText aria-hidden className="h-8 w-8 text-[var(--accent)]" /> : null}
      <span className={cn('font-semibold', korostettu && 'text-[15px]')}>{otsikko}</span>
      <span className="text-[var(--text-muted)]">{ohje}</span>
      <input
        type="file"
        multiple={monta}
        {...(accept !== undefined ? { accept } : {})}
        aria-label={otsikko}
        className="sr-only"
        onChange={(e) => {
          const tiedostot = [...(e.target.files ?? [])];
          e.target.value = ''; // salli saman tiedoston valinta uudelleen
          onValitse(tiedostot);
        }}
      />
    </label>
  );
}
