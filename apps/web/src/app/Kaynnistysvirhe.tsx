import { Button } from '@/components/ui/button';

/** Näytetään, kun sovellus ei pääse käyntiin (kirjan tai palvelimen avaus epäonnistui). */
export function Kaynnistysvirhe() {
  return (
    <main className="mx-auto flex max-w-md flex-col gap-3 p-8 text-[13px]">
      <h1 className="text-[15px] font-[650]">Penniä ei voitu avata</h1>
      <p role="alert" className="text-[var(--text-muted)]">
        Jos Penni on auki toisessa ikkunassa tai välilehdessä, sulje se ja yritä uudelleen.
      </p>
      <div>
        <Button type="button" onClick={() => window.location.reload()}>
          Yritä uudelleen
        </Button>
      </div>
    </main>
  );
}
