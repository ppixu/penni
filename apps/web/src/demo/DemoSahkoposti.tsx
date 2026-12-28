import { Button } from '@/components/ui/button';
import type { IsoDate } from '@penni/engine';
import { type Cents, muotoileEuro, muotoilePvm } from '@penni/euro';
import { Paperclip } from 'lucide-react';
import { demonSahkoposti } from './demoKirja.js';

/**
 * Tarkistettavat-sivun sähköpostihaku demossa: keksitty viesti, jonka kuitti lisätään riville
 * samaa polkua kuin käyttäjän oma tiedosto.
 */
export function DemoSahkoposti({
  osto,
  kesken,
  onLisaa,
}: {
  osto: { pvm: IsoDate; summa: Cents; myyja: string };
  kesken: boolean;
  onLisaa: (tiedosto: File) => void;
}) {
  const { lahettaja, osoite, aihe, alv, brutto, liite } = demonSahkoposti(osto);
  return (
    <section
      aria-label="Löytynyt sähköposti"
      className="col-span-full my-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--bg-subtle)] p-3"
    >
      <div className="min-w-0">
        <p className="mb-1 text-[11.5px] text-[var(--text-muted)]">
          Esimerkki: demossa sähköposti on keksitty.
        </p>
        <p>
          <span className="font-medium">{aihe}</span>
          <span className="text-[var(--text-muted)]"> · {muotoilePvm(osto.pvm)}</span>
        </p>
        <p className="text-[var(--text-muted)]">
          {lahettaja}, {osoite}
        </p>
        <p className="flex items-center gap-1">
          <Paperclip className="size-[13px] shrink-0" aria-hidden />
          {liite.nimi} · {muotoileEuro(brutto)} · alv {String(alv).replace('.', ',')} %
        </p>
      </div>
      <Button
        size="compact"
        type="button"
        disabled={kesken}
        onClick={() =>
          onLisaa(new File([new Uint8Array(liite.data)], liite.nimi, { type: 'application/pdf' }))
        }
      >
        Lisää tämä kuitti
      </Button>
    </section>
  );
}
