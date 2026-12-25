import { ResourceError } from '@penni/engine';
import { TyokaluVirhe } from '@penni/tyokalut';

/** Virhe koodiksi ja viestiksi — sama muoto komentorivin stderrissä ja MCP-vastauksissa. */
export function puraVirhe(virhe: unknown): { koodi: string; viesti: string } {
  if (virhe instanceof ResourceError) return { koodi: virhe.code, viesti: virhe.message };
  if (virhe instanceof TyokaluVirhe) return { koodi: virhe.koodi, viesti: virhe.message };
  if (virhe instanceof Error && 'issues' in virhe) return { koodi: 'SYOTE', viesti: virhe.message }; // zod validation error (v4 class names vary)
  return { koodi: 'TUNTEMATON', viesti: String(virhe) };
}
