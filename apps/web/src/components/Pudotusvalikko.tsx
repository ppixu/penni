import { buttonVariants } from '@/components/ui/button';
import { type ReactNode, useEffect, useRef, useState } from 'react';

/**
 * Harvemmin tarvittavat toiminnot yhden napin takana. Natiivi <details> ei sulkeudu klikkaukseen
 * sen ulkopuolella eikä Esciin, joten ne hoidetaan tässä; valinta valikosta sulkee sen myös.
 */
export function Pudotusvalikko({
  nimi,
  koko = false,
  children,
}: {
  nimi: string;
  /** Sivupalkin pääpainike: koko leveys, korostettu, ja lista aukeaa vasemmasta reunasta. */
  koko?: boolean;
  children: ReactNode;
}) {
  const [auki, setAuki] = useState(false);
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!auki) return;
    const sulje = (e: Event) => {
      if (e.target instanceof Node && ref.current?.contains(e.target)) return;
      setAuki(false);
    };
    const nappain = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      setAuki(false);
      ref.current?.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', sulje, true);
    document.addEventListener('focusin', sulje, true);
    document.addEventListener('keydown', nappain);
    return () => {
      document.removeEventListener('pointerdown', sulje, true);
      document.removeEventListener('focusin', sulje, true);
      document.removeEventListener('keydown', nappain);
    };
  }, [auki]);
  return (
    <details
      ref={ref}
      className="relative"
      open={auki}
      onToggle={(e) => setAuki(e.currentTarget.open)}
    >
      <summary
        // biome-ignore lint/a11y/useSemanticElements: <summary> tarvitsee eksplisiittisen button-roolin, jotta se löytyy napiksi sekä avustavalle tekniikalle että testeille
        role="button"
        aria-expanded={auki}
        className={`${buttonVariants({ variant: koko ? 'pri' : 'sec', size: 'compact' })} cursor-pointer list-none [&::-webkit-details-marker]:hidden ${koko ? 'w-full py-2 puhelin:text-[14px]' : ''}`}
      >
        {koko ? nimi : `${nimi} ▾`}
      </summary>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: klikkaus tulee linkistä, jonka Enter laukaisee saman tapahtuman */}
      <div
        onClick={() => setAuki(false)}
        className={`absolute ${koko ? 'left-0' : 'right-0'} z-20 mt-1 flex w-max min-w-[170px] flex-col rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-1 shadow-[0_8px_24px_rgba(0,0,0,0.12)] [&>a:hover]:bg-[var(--track)] [&>a]:rounded-[6px] [&>a]:px-3 [&>a]:py-2 [&>a]:text-[13px]`}
      >
        {children}
      </div>
    </details>
  );
}
