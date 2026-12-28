import { Menu } from 'lucide-react';
import type { ReactNode } from 'react';
import { useValikko } from './valikko.js';

export function TopBar({
  otsikko,
  alaotsikko,
  toiminnot,
}: {
  otsikko: string;
  // Explicit `| undefined` so callers may pass an optional value through under
  // exactOptionalPropertyTypes (e.g. alaotsikko={data?.asetukset.Nimi}).
  alaotsikko?: string | undefined;
  toiminnot?: ReactNode | undefined;
}) {
  const valikko = useValikko();
  return (
    <header className="print:hidden flex items-center justify-between gap-x-4 gap-y-2 border-b border-[var(--border)] px-[22px] py-[15px] puhelin:flex-wrap puhelin:py-[10px]">
      <div className="flex items-center gap-2 puhelin:min-w-0 puhelin:flex-1 puhelin:basis-[150px]">
        {valikko && (
          <button
            ref={valikko.nappi}
            type="button"
            aria-label="Avaa valikko"
            aria-expanded={valikko.auki}
            aria-controls="paavalikko"
            onClick={valikko.avaa}
            className="-ml-2 hidden h-9 w-9 shrink-0 items-center justify-center rounded-[8px] text-[var(--text-muted)] hover:bg-[var(--track)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] puhelin:flex"
          >
            <Menu className="h-5 w-5" aria-hidden />
          </button>
        )}
        <div className="puhelin:min-w-0">
          <div className="text-[16px] font-[650] tracking-[-0.3px] text-[var(--text)]">
            {otsikko}
          </div>
          {alaotsikko ? (
            <div className="mt-[2px] text-[11.5px] text-[var(--text-subtle)] puhelin:truncate">
              {alaotsikko}
            </div>
          ) : null}
        </div>
      </div>
      {toiminnot ? (
        <div className="flex flex-wrap justify-end gap-[9px] puhelin:justify-start">
          {toiminnot}
        </div>
      ) : null}
    </header>
  );
}
