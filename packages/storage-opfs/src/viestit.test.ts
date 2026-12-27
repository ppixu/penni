import { ResourceError } from '@penni/engine';
import { describe, expect, it } from 'vitest';
import { virheVastauksesta, virheVastaus } from './viestit.js';

/** Vastaus kulkee workerista sivulle rakenteellisena kloonina, joka pudottaa virheluokan. */
const sivulle = (e: unknown) => virheVastauksesta(structuredClone(virheVastaus(7, e)));

describe('workerin virhevastaus', () => {
  it('ResourceError säilyttää koodin ja viestin', () => {
    const e = sivulle(new ResourceError('MUUTTUNUT', 'Tosite muuttui'));
    expect(e).toBeInstanceOf(ResourceError);
    expect(e).toMatchObject({ code: 'MUUTTUNUT', message: 'Tosite muuttui' });
  });

  it('muu virhe on tavallinen Error ilman koodia', () => {
    for (const [virhe, viesti] of [
      [new Error('levy täynnä'), 'levy täynnä'],
      ['pelkkä teksti', 'pelkkä teksti'],
    ] as const) {
      const e = sivulle(virhe);
      expect(e).toBeInstanceOf(Error);
      expect(e).not.toBeInstanceOf(ResourceError);
      expect(e.message).toBe(viesti);
    }
  });

  it('vastaus kantaa pyynnön id:n', () => {
    expect(virheVastaus(7, new Error('x'))).toMatchObject({ id: 7, ok: false });
  });
});
